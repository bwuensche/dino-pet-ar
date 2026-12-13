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
  TugRopeStimulus,
  WelcomeGiftKind,
  XylophoneStimulus,
} from '../core/petBrain.ts';
import {
  sampleTugRopeCurve,
  TUG_CURVE_SEGMENTS,
  TugRopeSim,
  type TugRopeEvent,
  type TugRopeMode,
} from '../core/tugRope.ts';
import { clampToPlayArea, type RoomPlayArea } from '../core/roomGraph.ts';
import { evaluateBloomScale } from '../core/nestInteractions.ts';
import {
  BOWLING_MELON_RADIUS,
  computeGroundedSphereVisualY,
  FETCH_BALL_RADIUS,
  resolveToyRoomCollision,
  type ToyBounceResult,
} from '../core/toyPhysics.ts';
import type { SpeciesId } from '../core/species.ts';
import { getFavoriteTreatForSpecies } from '../core/playdateDirector.ts';

const MAX_STOMP_RIPPLES = 4;

/** 1-draw-call swirling gossamer wind-ribbon shader for Pterodactyl Thermal Updrafts. */
function createThermalWindRibbonMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;

      void main() {
        vUv = uv;
        vec3 p = position;
        float h = uv.y;
        float breeze = sin(h * 6.2831 - uTime * 3.4 + uv.x * 6.2831) * 0.028 * sin(h * 3.14159);
        p.x += normal.x * breeze;
        p.z += normal.z * breeze;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;

      void main() {
        float h = vUv.y;
        float theta = vUv.x * 6.2831853;
        // Dual counter-phased ascending helical silk wind ribbons (<= 1.0 Hz rhythmic drift)
        float helixA = sin(theta * 2.0 - h * 11.5 + uTime * 4.4);
        float helixB = sin(theta * 3.0 - h * 15.0 + uTime * 5.2 + 1.8);
        float ribbonA = smoothstep(0.45, 0.96, helixA);
        float ribbonB = smoothstep(0.58, 0.98, helixB) * 0.72;
        float wisps = max(ribbonA, ribbonB);

        float edgeFade = smoothstep(0.0, 0.16, h) * (1.0 - smoothstep(0.76, 1.0, h));
        float softMist = 0.14 * edgeFade;
        vec3 col = mix(vec3(0.55, 0.96, 0.91), vec3(1.0, 0.90, 0.62), smoothstep(0.3, 0.95, ribbonB));
        float alpha = (softMist + wisps * 0.46 * edgeFade) * uOpacity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.72));
      }
    `,
  });
}

/** 1-draw-call Fresnel golden-cyan shimmer ring shader for Floating Sky Hoops. */
function createSkyHoopShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0 },
      uPassBlend: { value: 0 },
      uOpacity: { value: 0.94 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uPassBlend;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewDir);
        float fresnel = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 1.85);
        // Flowing golden-cyan energy wave circling the hoop smoothly (<= 0.95 Hz)
        float flow = 0.5 + 0.5 * sin(vUv.x * 18.8495 - uTime * 4.2);
        vec3 goldCol = vec3(0.95, 0.74, 0.30);
        vec3 cyanCol = vec3(0.50, 0.96, 0.90);
        vec3 passCol = vec3(0.74, 1.0, 0.94);

        vec3 baseCol = mix(goldCol, cyanCol, fresnel * 0.65 + flow * 0.25);
        baseCol = mix(baseCol, passCol, uPassBlend);
        baseCol += vec3(0.28, 0.34, 0.32) * fresnel;
        float alpha = clamp((0.68 + 0.30 * fresnel + 0.08 * flow) * uOpacity, 0.0, 0.96);
        gl_FragColor = vec4(baseCol, alpha);
      }
    `,
  });
}

/** 1-draw-call Instanced pastel starlight caustic floor ripples for Brachio Stomp Dance. */
function createInstancedStompRippleMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute float aProgress;
      varying vec2 vUv;
      varying float vProgress;
      varying vec3 vColorTint;

      void main() {
        vUv = uv;
        vProgress = aProgress;
        #ifdef USE_INSTANCING_COLOR
          vColorTint = instanceColor;
        #else
          vColorTint = vec3(0.65, 0.78, 1.0);
        #endif
        vec4 worldPos = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          worldPos = instanceMatrix * worldPos;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying float vProgress;
      varying vec3 vColorTint;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;

        float ang = atan(p.y, p.x);
        // Primary expanding ring + softer inner echo ring + 6-point starlight rays!
        float ring1 = exp(-pow((r - 0.80) / 0.11, 2.0));
        float ring2 = exp(-pow((r - 0.52) / 0.085, 2.0)) * 0.55;
        float starRays = pow(0.5 + 0.5 * cos(ang * 6.0 - vProgress * 2.2 + uTime * 1.4), 3.0);
        float glow = ring1 * (0.78 + 0.38 * starRays) + ring2;

        float fade = (1.0 - vProgress) * smoothstep(0.0, 0.10, vProgress);
        vec3 col = mix(vColorTint, vec3(1.0, 0.98, 0.90), starRays * 0.42);
        float alpha = clamp(glow * fade * 0.88, 0.0, 0.92);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

function rollObjectByVelocity(
  obj: THREE.Object3D,
  vx: number,
  vz: number,
  dt: number,
  radius: number,
  scratchAxis: THREE.Vector3,
  scratchQuat: THREE.Quaternion,
): void {
  const speed = Math.hypot(vx, vz);
  if (speed <= 0.015) return;
  const angle = (speed * dt) / Math.max(0.02, radius);
  scratchAxis.set(vz / speed, 0, -vx / speed);
  scratchQuat.setFromAxisAngle(scratchAxis, angle);
  obj.quaternion.premultiply(scratchQuat);
}

function upgradeToIridescentPhysical(
  mat: THREE.MeshStandardMaterial,
  iridescence: number,
  iridescenceIOR: number,
  thicknessMin: number,
  thicknessMax: number,
): THREE.MeshPhysicalMaterial {
  const phys = new THREE.MeshPhysicalMaterial();
  THREE.MeshStandardMaterial.prototype.copy.call(phys, mat);
  phys.iridescence = iridescence;
  phys.iridescenceIOR = iridescenceIOR;
  phys.iridescenceThicknessMinimum = thicknessMin;
  phys.iridescenceThicknessMaximum = thicknessMax;
  return phys;
}

function applyIridescenceToObject(
  rootObj: THREE.Object3D,
  iridescence: number,
  iridescenceIOR: number,
  thicknessMin: number,
  thicknessMax: number,
): void {
  rootObj.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map((m) =>
        m instanceof THREE.MeshStandardMaterial
          ? upgradeToIridescentPhysical(m, iridescence, iridescenceIOR, thicknessMin, thicknessMax)
          : m,
      );
    } else if (obj.material instanceof THREE.MeshStandardMaterial) {
      obj.material = upgradeToIridescentPhysical(
        obj.material,
        iridescence,
        iridescenceIOR,
        thicknessMin,
        thicknessMax,
      );
    }
  });
}

function enableCastShadow(rootObj: THREE.Object3D, receive = false): void {
  rootObj.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = receive;
    }
  });
}

export interface BandInstrumentStageTarget {
  speciesId: SpeciesId;
  slotX: number;
  slotZ: number;
  faceX: number;
  faceZ: number;
  scale: number;
}

export interface BandInstrumentLivePose {
  speciesId: SpeciesId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  arrived: boolean;
  mouthWorldPos: THREE.Vector3 | null;
}

interface BandInstrumentEntry {
  speciesId: SpeciesId;
  root: THREE.Group;
  mesh: THREE.Object3D | null;
  rippleMesh: THREE.Mesh;
  rippleMat: THREE.ShaderMaterial;
  active: boolean;
  revealed: boolean;
  pos: THREE.Vector3;
  baseYaw: number;
  scale: number;
  bloomAge: number;
  bounce: number;
  rippleAge: number;
  hitOffsetY: number;
  hitRadius: number;
}

const BAND_INSTRUMENT_NODES: Record<SpeciesId, string> = {
  rex_baby: 'inst_rex_bongo',
  trike_baby: 'inst_trike_tambourine',
  brachio_baby: 'inst_brachio_chimes',
  ptero_mini: 'inst_ptero_panflute',
};

const BAND_SPECIES_ORDER: readonly SpeciesId[] = ['rex_baby', 'trike_baby', 'brachio_baby', 'ptero_mini'];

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

const MAX_INDOOR_THROW_SPEED = 4.4;
const GRAVITY = -7.8;
const FISH_GRAVITY = -4.0; // Floaty cinematic hangtime so Mini Pterodactyl can intercept mid-air!
const THERMAL_DURATION_SEC = 8.5;
const MAX_SKY_HOOPS = 3;
const SKY_HOOP_RADIUS = 0.34;
const MAX_BOWLING_BLOCKS = 3;
const MAX_ACTIVE_TREATS = 4;
const MELON_RADIUS = BOWLING_MELON_RADIUS;

interface TreatSlot {
  id: number;
  active: boolean;
  held: boolean;
  airborne: boolean;
  type: TreatType;
  preferredSpeciesId: SpeciesId | null;
  preferredTimer: number;
  /** Non-null while a dino is actively munching through this treat's bite stages! */
  beingEatenBy: SpeciesId | null;
  /** Current sculpted bite-stage index: 0 = whole, 1 = half-eaten, 2 = last morsel / bare stem. */
  biteStage: number;
  /** True once Bite #1 lifts a floor/released treat to track right in front of `socket_mouth`. */
  eatenAttachedToMouth: boolean;
  /** Elastic bite-jolt squash (1 -> 0) fired on every chomp snap! */
  biteBounce: number;
  /** Countdown (s) for Pterodactyl's comedic mid-air fish-tail-in-beak gulp flash. */
  midAirSwallowTimer: number;
  bloomAge: number;
  squash: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  fishTrailTimer: number;
  group: THREE.Group;
  meshes: Map<TreatType, THREE.Object3D>;
  /** Sculpted bite-stage mesh arrays `[whole, bite_1, bite_2?]` per TreatType (zero extra draw calls!). */
  biteMeshes: Map<TreatType, THREE.Object3D[]>;
  /** Per-slot reusable stimulus object (zero per-frame GC, safe across multi-dino Playdate!). */
  stim: TreatStimulus;
}

const TREAT_BITE_STAGE_NODES: Record<TreatType, readonly string[]> = {
  berry: ['toy_berry_bite_1', 'toy_berry_bite_2'],
  biscuit: ['toy_biscuit_bite_1', 'toy_biscuit_bite_2'],
  pepper: ['toy_pepper_bite_1'],
  fish: ['toy_fish_bite_1'],
  fern: ['toy_fern_bite_1', 'toy_fern_bite_2'],
  leaf_branch: ['toy_leaf_branch_bite_1', 'toy_leaf_branch_bite_2'],
};

interface BowlingBlockSlot {
  active: boolean;
  knocked: boolean;
  fadeTimer: number;
  bloomAge: number;
  bloomDelay: number;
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
  bloomAge: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  group: THREE.Group;
  ringMesh: THREE.Mesh;
  ringMat: THREE.ShaderMaterial;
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

  // Active rising Thermal Updraft column (1-draw-call gossamer swirling wind-ribbon shader!)
  private thermalGroup = new THREE.Group();
  private thermalColumnMesh: THREE.Mesh;
  private thermalColumnMat: THREE.ShaderMaterial;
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
  private readonly scratchRollAxis = new THREE.Vector3();
  private readonly scratchRollQuat = new THREE.Quaternion();

  // Active fetch ball instance (+ Lv 7 Musical Rainbow Fetch Ball mode!)
  // `ballRoot` stays unrotated (world-space position + squash/stretch/bloom scale) while inner
  // `ballMesh` carries ONLY the rolling quaternion so squash NEVER twists downward into the floor!
  private readonly ballRoot = new THREE.Group();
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
  private ballBloomAge = 1;
  private ballSquash = 0;
  private ballPos = new THREE.Vector3();
  private ballVel = new THREE.Vector3();
  private readonly ballRadius = FETCH_BALL_RADIUS;
  private readonly scratchRayDiff = new THREE.Vector3();
  private readonly scratchScale = new THREE.Vector3();
  private readonly scratchBounce: ToyBounceResult = {
    bounced: false,
    impactSpeed: 0,
    onSurfaceTop: false,
  };

  // Baby T-Rex signature Dino Tug-of-War Rope (zero-GC sculpted prop + live flexing braided catenary cord!)
  private readonly tugSim = new TugRopeSim();
  private readonly tugPropRoot = new THREE.Group();
  private tugPropMesh: THREE.Object3D | null = null;
  private readonly tugLiveGroup = new THREE.Group();
  private tugKnotA: THREE.Object3D | null = null;
  private tugKnotB: THREE.Object3D | null = null;
  private tugTubeGeo: THREE.BufferGeometry;
  private tugTubePosAttr: THREE.BufferAttribute;
  private tugTubeMesh: THREE.Mesh;
  private tugBloomAge = 0.45;
  private tugFloorHighlighted = false;
  /** True only after an explicit player floor drop so Playdate Dino-vs-Dino tug runs at most once per drop! */
  private tugBuddyEligible = false;
  private readonly tugCurveFlat = new Float32Array((TUG_CURVE_SEGMENTS + 1) * 3);
  private readonly tugScratchP0 = new THREE.Vector3();
  private readonly tugScratchP1 = new THREE.Vector3();
  private readonly tugScratchTang = new THREE.Vector3();
  private readonly tugScratchPrevTang = new THREE.Vector3();
  private readonly tugScratchNorm = new THREE.Vector3();
  private readonly tugScratchBinorm = new THREE.Vector3();
  private readonly tugScratchQuat = new THREE.Quaternion();
  private readonly tugScratchZAxis = new THREE.Vector3(0, 0, 1);
  private readonly tugScratchSphere = new THREE.Sphere();
  private readonly scratchTugStim: TugRopeStimulus = {
    active: false,
    mode: 'floor_rest',
    x: 0,
    y: 0,
    z: 0,
    playerEndX: 0,
    playerEndY: 0,
    playerEndZ: 0,
    tension01: 0,
    liftFactor01: 0,
    isBuddyTug: false,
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
  private fireflyBloomAge = 1;
  private trailTimer = 0;

  // #3 Floating Sky Hoops pool (zero GC!)
  private readonly skyHoops: SkyHoopSlot[] = [];
  private nextHoopId = 1;
  private hoopClock = 0;
  private readonly hoopStimBuf: HoopStimulus[] = [];
  private readonly hoopStimPool: HoopStimulus[] = Array.from({ length: MAX_SKY_HOOPS }, () => ({
    id: 0,
    x: 0,
    y: 0,
    z: 0,
    nx: 0,
    ny: 0,
    nz: 1,
    radius: SKY_HOOP_RADIUS,
    passed: false,
  }));

  // Reusable zero-GC singleton stimulus objects (populated in place by get*Stimulus getters!)
  private readonly scratchThermalStim: ThermalStimulus = {
    active: true,
    x: 0,
    z: 0,
    baseY: 0,
    topY: 0,
    radius: 0.56,
  };
  private readonly scratchTreasureStim: TreasureStimulus = {
    active: true,
    carriedByTalons: false,
    heldByUser: false,
    x: 0,
    y: 0,
    z: 0,
  };
  private readonly scratchBallStim: BallStimulus = {
    active: true,
    carried: false,
    x: 0,
    y: 0,
    z: 0,
  };
  private readonly scratchFireflyStim: FireflyStimulus = {
    active: true,
    x: 0,
    y: 0,
    z: 0,
  };
  private readonly scratchXylophoneStim: XylophoneStimulus = {
    active: true,
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
  };
  private readonly scratchFlowerRingStim: FlowerRingStimulus = {
    id: 0,
    active: true,
    heldByUser: false,
    x: 0,
    y: 0,
    z: 0,
  };
  private readonly scratchMelonStim: MelonStimulus = {
    active: true,
    heldByUser: false,
    x: 0,
    y: 0,
    z: 0,
    moving: false,
    targetBlockX: undefined,
    targetBlockZ: undefined,
  };
  private readonly scratchRingLaunchVel = new THREE.Vector3();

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
  private amberBloomAge = 1;

  // Baby Triceratops Prehistoric Melon Bowling + 3 Soft Prehistoric Blocks (zero GC!)
  // `melonRoot` stays unrotated (world-space position + squash/bloom scale) while inner `melonMesh` rolls.
  private readonly melonRoot = new THREE.Group();
  private melonMesh: THREE.Object3D | null = null;
  private melonActive = false;
  private melonHeldByUser = false;
  private melonBloomAge = 1;
  private melonSquash = 0;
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
  private xyloBloomAge = 1;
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
  private welcomeGiftBloomAge = 1;
  private readonly welcomeGiftPos = new THREE.Vector3();
  private welcomeGiftCarrierIsFlying = false;

  // Baby Brachiosaurus Long-Neck Flower Ring-Toss prop & Stomp Dance expanding floor ripples (zero-GC!)
  private flowerRingMesh: THREE.Object3D | null = null;
  // Playdate 2.0 Prehistoric Amber-Jingle Dino Tambourine (`toy_tambourine`)
  private readonly tambourineRoot = new THREE.Group();
  private tambourineMesh: THREE.Object3D | null = null;
  private tambourineActive = false;
  private tambourineHeld = false;
  private tambourinePos = new THREE.Vector3();
  private tambourineBaseYaw = 0;
  private tambourineBloomAge = 1;
  private tambourineBounce = 0;
  private tambourineClock = 0;
  private tambourineRippleAge = 1;
  private readonly tambourineRippleMesh: THREE.Mesh;
  private readonly tambourineRippleMat: THREE.ShaderMaterial;
  private readonly tambourineHitSphere = new THREE.Sphere(new THREE.Vector3(), 0.16);
  // Playdate 2.0 4-Piece Dino Orchestra (lazy-loaded `band_instruments.glb`, zero-GC!)
  private bandInstrumentsLoaded = false;
  private bandInstrumentsLoadPromise: Promise<void> | null = null;
  private readonly bandInstruments = new Map<SpeciesId, BandInstrumentEntry>();
  private bandInstrumentsClock = 0;
  private readonly scratchBandHitSphere = new THREE.Sphere(new THREE.Vector3(), 0.17);
  private readonly scratchPassPos = new THREE.Vector3();
  private readonly scratchPassVel = new THREE.Vector3();
  private flowerRingActive = false;
  private flowerRingHeld = false;
  private flowerRingId = 0;
  private nextFlowerRingId = 1;
  private readonly flowerRingPos = new THREE.Vector3();
  private readonly flowerRingVel = new THREE.Vector3();
  private flowerRingAge = 0;
  private flowerRingBloomAge = 1;
  private readonly stompRipples: Array<{
    active: boolean;
    timer: number;
    x: number;
    y: number;
    z: number;
  }> = [];
  private readonly stompInstanced: THREE.InstancedMesh;
  private readonly stompMat: THREE.ShaderMaterial;
  private readonly stompProgressAttr: THREE.InstancedBufferAttribute;
  private readonly stompDummy = new THREE.Object3D();
  private readonly stompZeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  private stompClock = 0;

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
        beingEatenBy: null,
        biteStage: 0,
        eatenAttachedToMouth: false,
        biteBounce: 0,
        midAirSwallowTimer: 0,
        bloomAge: 1,
        squash: 0,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        fishTrailTimer: 0,
        group,
        meshes: new Map<TreatType, THREE.Object3D>(),
        biteMeshes: new Map<TreatType, THREE.Object3D[]>(),
        stim: {
          id: 0,
          type: 'berry',
          x: 0,
          y: 0,
          z: 0,
          held: false,
          airborne: false,
          vx: 0,
          vy: 0,
          vz: 0,
        },
      });
    }

    // Gentle decay = 1.0 prevents extreme 1/d^2 near-field pure-white wing blowout when a dino walks past the firefly or amber stone!
    this.fireflyLight = new THREE.PointLight(0xffe478, 0.34, 1.35, 1.0);
    this.fireflyLight.visible = false;
    this.scene.add(this.fireflyLight);

    this.amberLight = new THREE.PointLight(0xffbf47, 0.3, 1.2, 1.0);
    this.amberLight.visible = false;
    this.scene.add(this.amberLight);

    // Playdate 2.0 Dino Tambourine wrapper + 1-draw-call expanding musical pulse ring shader!
    this.tambourineRoot.name = 'playdate_tambourine_root';
    this.tambourineRoot.visible = false;
    this.scene.add(this.tambourineRoot);
    this.tambourineRippleMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uProgress: { value: 1 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uProgress;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          float ringR = mix(0.28, 0.94, uProgress);
          float band = smoothstep(ringR - 0.11, ringR, r) * (1.0 - smoothstep(ringR, ringR + 0.11, r));
          float ang = atan(p.y, p.x);
          float shimmer = 0.72 + 0.28 * sin(ang * 6.0 + uProgress * 6.2831);
          vec3 col = mix(vec3(1.0, 0.85, 0.36), vec3(0.54, 0.92, 0.96), 0.5 + 0.5 * sin(ang * 2.0));
          float alpha = band * shimmer * (1.0 - uProgress) * 0.82;
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    const tambRingGeo = new THREE.PlaneGeometry(0.56, 0.56);
    tambRingGeo.rotateX(-Math.PI / 2);
    this.tambourineRippleMesh = new THREE.Mesh(tambRingGeo, this.tambourineRippleMat);
    this.tambourineRippleMesh.visible = false;
    this.tambourineRoot.add(this.tambourineRippleMesh);

    // Pre-allocate zero-GC wrappers for the 4-piece Dino Band Orchestra instruments!
    const bandRingGeo = new THREE.PlaneGeometry(0.46, 0.46);
    bandRingGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < BAND_SPECIES_ORDER.length; i++) {
      const sid = BAND_SPECIES_ORDER[i];
      const root = new THREE.Group();
      root.name = `band_instrument_${sid}`;
      root.visible = false;
      this.scene.add(root);
      const rippleMat = this.tambourineRippleMat.clone();
      rippleMat.uniforms = { uProgress: { value: 1 } };
      const rippleMesh = new THREE.Mesh(bandRingGeo, rippleMat);
      rippleMesh.position.y = sid === 'ptero_mini' ? 0 : 0.012;
      rippleMesh.visible = false;
      root.add(rippleMesh);
      this.bandInstruments.set(sid, {
        speciesId: sid,
        root,
        mesh: null,
        rippleMesh,
        rippleMat,
        active: false,
        revealed: false,
        pos: new THREE.Vector3(),
        baseYaw: 0,
        scale: 1,
        bloomAge: 1,
        bounce: 0,
        rippleAge: 1,
        hitOffsetY:
          sid === 'brachio_baby' ? 0.26 : sid === 'trike_baby' ? 0.16 : sid === 'rex_baby' ? 0.11 : 0,
        hitRadius: sid === 'brachio_baby' ? 0.21 : sid === 'ptero_mini' ? 0.16 : 0.18,
      });
    }

    // Zero-GC Baby T-Rex Tug-of-War Rope: resting/carried sculpted mesh + live 14-segment braided catenary cord!
    this.tugPropRoot.name = 'tug_rope_prop_root';
    this.tugPropRoot.visible = false;
    this.scene.add(this.tugPropRoot);

    this.tugLiveGroup.name = 'tug_rope_live_group';
    this.tugLiveGroup.visible = false;
    this.scene.add(this.tugLiveGroup);

    const radialSegs = 6;
    const ringCount = TUG_CURVE_SEGMENTS + 1;
    const vertCount = ringCount * radialSegs;
    const positions = new Float32Array(vertCount * 3);
    const colors = new Float32Array(vertCount * 3);
    const indices: number[] = [];
    // Spiral 3-strand braided hemp / coral / teal vertex colors matching sculpted toy_tug_rope!
    const strandCols = [
      [0.9, 0.71, 0.42], // hemp gold
      [0.92, 0.4, 0.29], // coral
      [0.26, 0.75, 0.69], // lagoon teal
    ];
    for (let i = 0; i < ringCount; i++) {
      for (let s = 0; s < radialSegs; s++) {
        const vi = i * radialSegs + s;
        const stripeIdx = (((s + Math.floor(i * 0.65)) % 3) + 3) % 3;
        const c = strandCols[stripeIdx];
        colors[vi * 3] = c[0];
        colors[vi * 3 + 1] = c[1];
        colors[vi * 3 + 2] = c[2];
      }
      if (i < TUG_CURVE_SEGMENTS) {
        for (let s = 0; s < radialSegs; s++) {
          const sn = (s + 1) % radialSegs;
          const a = i * radialSegs + s;
          const b = i * radialSegs + sn;
          const c = (i + 1) * radialSegs + sn;
          const d = (i + 1) * radialSegs + s;
          indices.push(a, b, c, a, c, d);
        }
      }
    }
    this.tugTubeGeo = new THREE.BufferGeometry();
    this.tugTubePosAttr = new THREE.BufferAttribute(positions, 3);
    this.tugTubePosAttr.setUsage(THREE.DynamicDrawUsage);
    this.tugTubeGeo.setAttribute('position', this.tugTubePosAttr);
    this.tugTubeGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.tugTubeGeo.setIndex(indices);
    const tugTubeMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.04,
    });
    this.tugTubeMesh = new THREE.Mesh(this.tugTubeGeo, tugTubeMat);
    this.tugTubeMesh.name = 'tug_rope_live_cord';
    this.tugTubeMesh.castShadow = true;
    this.tugTubeMesh.receiveShadow = false;
    this.tugTubeMesh.frustumCulled = false;
    this.tugLiveGroup.add(this.tugTubeMesh);

    // Build zero-GC pool of 3 glowing Floating Sky Hoops (1 Fresnel shimmer shader mesh per hoop!)
    const hoopGeo = new THREE.TorusGeometry(SKY_HOOP_RADIUS, 0.02, 14, 48);
    for (let i = 0; i < MAX_SKY_HOOPS; i++) {
      const group = new THREE.Group();
      group.name = `sky_hoop_${i}`;
      group.visible = false;
      const ringMat = createSkyHoopShaderMaterial();
      const ringMesh = new THREE.Mesh(hoopGeo, ringMat);
      group.add(ringMesh);
      this.scene.add(group);
      this.skyHoops.push({
        id: 0,
        active: false,
        passed: false,
        passFade: 0,
        bloomAge: 1,
        x: 0,
        y: 1.2,
        z: 0,
        nx: 0,
        ny: 0,
        nz: 1,
        group,
        ringMesh,
        ringMat,
      });
    }

    // Build 1-draw-call swirling gossamer Thermal Updraft wind-ribbon column!
    this.thermalGroup.name = 'thermal_updraft_column';
    this.thermalGroup.visible = false;
    const thermalGeo = new THREE.CylinderGeometry(
      this.thermalRadius * 1.08,
      this.thermalRadius * 0.76,
      1.0,
      32,
      14,
      true,
    );
    thermalGeo.translate(0, 0.5, 0);
    this.thermalColumnMat = createThermalWindRibbonMaterial();
    this.thermalColumnMesh = new THREE.Mesh(thermalGeo, this.thermalColumnMat);
    this.thermalColumnMesh.name = 'thermal_updraft_ribbon';
    this.thermalGroup.add(this.thermalColumnMesh);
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
        bloomAge: 1,
        bloomDelay: i * 0.06,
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

    // 1-draw-call InstancedMesh of 4 expanding pastel starlight stomp-dance floor ripples!
    const stompGeo = new THREE.PlaneGeometry(0.32, 0.32);
    stompGeo.rotateX(-Math.PI * 0.5);
    const progArr = new Float32Array(MAX_STOMP_RIPPLES);
    this.stompProgressAttr = new THREE.InstancedBufferAttribute(progArr, 1);
    this.stompProgressAttr.setUsage(THREE.DynamicDrawUsage);
    stompGeo.setAttribute('aProgress', this.stompProgressAttr);
    this.stompMat = createInstancedStompRippleMaterial();
    this.stompInstanced = new THREE.InstancedMesh(stompGeo, this.stompMat, MAX_STOMP_RIPPLES);
    this.stompInstanced.name = 'stomp_ripples_instanced';
    this.stompInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.stompInstanced.frustumCulled = false;
    this.stompInstanced.visible = false;
    const rippleColors = [0x7db3ff, 0xa78bfa, 0xfde047, 0xf472b6];
    const tmpColor = new THREE.Color();
    for (let i = 0; i < MAX_STOMP_RIPPLES; i++) {
      this.stompInstanced.setMatrixAt(i, this.stompZeroMat);
      tmpColor.setHex(rippleColors[i % rippleColors.length]);
      this.stompInstanced.setColorAt(i, tmpColor);
      this.stompRipples.push({ active: false, timer: 0, x: 0, y: 0, z: 0 });
    }
    this.stompInstanced.instanceMatrix.needsUpdate = true;
    if (this.stompInstanced.instanceColor) {
      this.stompInstanced.instanceColor.needsUpdate = true;
    }
    this.scene.add(this.stompInstanced);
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
          if (t === 'fish') {
            applyIridescenceToObject(clone, 0.72, 1.35, 160, 420);
          }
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

        // Populate sculpted bite-stage meshes `[whole, bite_1, bite_2?]` sharing the same KTX2 atlas!
        const wholeMesh = slot.meshes.get(t);
        if (wholeMesh) {
          const stages: THREE.Object3D[] = [wholeMesh];
          const biteNames = TREAT_BITE_STAGE_NODES[t];
          for (let b = 0; b < biteNames.length; b++) {
            const biteProto = this.extraPrototypes.get(biteNames[b]);
            if (biteProto) {
              const biteClone = biteProto.clone(true);
              enableCastShadow(biteClone);
              biteClone.visible = false;
              slot.group.add(biteClone);
              stages.push(biteClone);
            }
          }
          slot.biteMeshes.set(t, stages);
        }
      }
    }

    const ballProto = this.prototypes.get('ball');
    if (ballProto) {
      this.ballMesh = ballProto.clone(true);
      this.ballBaseScale.copy(this.ballMesh.scale);
      this.ballMesh.scale.setScalar(1);
      this.ballMesh.position.set(0, 0, 0);
      this.ballMesh.visible = true;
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
      this.ballRoot.clear();
      this.ballRoot.scale.copy(this.ballBaseScale);
      this.ballRoot.visible = false;
      this.ballRoot.add(this.ballMesh);
      this.scene.add(this.ballRoot);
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
            const physBar = upgradeToIridescentPhysical(barObj.material, 0.38, 1.33, 180, 440);
            barObj.material = physBar;
            this.xyloBarMats.push(physBar);
          } else if (Array.isArray(barObj.material)) {
            const clonedArr = barObj.material.map((m) =>
              m instanceof THREE.MeshStandardMaterial
                ? upgradeToIridescentPhysical(m, 0.38, 1.33, 180, 440)
                : m,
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

    const tambProto = this.prototypes.get('tambourine');
    if (tambProto) {
      this.tambourineMesh = tambProto.clone(true);
    } else {
      this.tambourineMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.082, 0.082, 0.032, 18),
        new THREE.MeshStandardMaterial({ color: 0xb67c46, roughness: 0.55 }),
      );
    }
    enableCastShadow(this.tambourineMesh);
    this.tambourineRoot.add(this.tambourineMesh);

    const amberProto = this.prototypes.get('amber');
    if (amberProto) {
      this.amberMesh = amberProto.clone(true);
      applyIridescenceToObject(this.amberMesh, 0.55, 1.48, 200, 460);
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
    this.melonMesh.position.set(0, 0, 0);
    this.melonMesh.scale.setScalar(1);
    this.melonMesh.visible = true;
    this.melonRoot.clear();
    this.melonRoot.visible = false;
    this.melonRoot.add(this.melonMesh);
    this.scene.add(this.melonRoot);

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

    // Mount sculpted Cycles PBR Tug-of-War Rope & Twin Live Knot Caps!
    const tugRopeProto = this.prototypes.get('tug_rope');
    if (tugRopeProto) {
      this.tugPropMesh = tugRopeProto.clone(true);
      this.tugPropMesh.name = 'toy_tug_rope_prop';
      enableCastShadow(this.tugPropMesh);
      this.tugPropRoot.clear();
      this.tugPropRoot.add(this.tugPropMesh);
    }
    const tugKnotProto = this.extraPrototypes.get('toy_tug_knot');
    if (tugKnotProto) {
      this.tugKnotA = tugKnotProto.clone(true);
      this.tugKnotA.name = 'toy_tug_knot_a';
      enableCastShadow(this.tugKnotA);
      this.tugLiveGroup.add(this.tugKnotA);
      this.tugKnotB = tugKnotProto.clone(true);
      this.tugKnotB.name = 'toy_tug_knot_b';
      enableCastShadow(this.tugKnotB);
      this.tugLiveGroup.add(this.tugKnotB);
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
      s.beingEatenBy = null;
      s.biteStage = 0;
      s.eatenAttachedToMouth = false;
      s.biteBounce = 0;
      s.midAirSwallowTimer = 0;
      s.group.visible = false;
    }
  }

  public holdTreat(type: TreatType, worldPos: THREE.Vector3, dt = 0): void {
    this.clearExtraTreatSlots();
    const slot = this.treatSlots[0];
    // If a dino is already finishing this treat detached at its mouth, don't yank it back into the hand!
    if (slot.active && slot.beingEatenBy !== null && slot.eatenAttachedToMouth) {
      return;
    }
    const wasActiveAndSame = slot.active && slot.type === type;
    if (!wasActiveAndSame) {
      slot.id = this.nextTreatId++;
      slot.bloomAge = 0;
      slot.squash = 0;
      slot.beingEatenBy = null;
      slot.biteStage = 0;
      slot.eatenAttachedToMouth = false;
      slot.biteBounce = 0;
      slot.midAirSwallowTimer = 0;
    }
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
    return slot.active && !slot.held && slot.beingEatenBy === null;
  }

  public getActiveTreatType(): TreatType {
    return this.treatSlots[0].type;
  }

  public getTreatPosition(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.treatSlots[0].pos);
  }

  public hitTestTreatPoint(worldPoint: THREE.Vector3, radius = 0.18): boolean {
    const slot = this.treatSlots[0];
    return (
      slot.active && !slot.held && slot.beingEatenBy === null && worldPoint.distanceTo(slot.pos) <= radius
    );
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
    slot.beingEatenBy = null;
    slot.biteStage = 0;
    slot.eatenAttachedToMouth = false;
    slot.biteBounce = 0;
    slot.midAirSwallowTimer = 0;
    slot.bloomAge = 0;
    slot.squash = 0;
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
    slot.beingEatenBy = null;
    slot.biteStage = 0;
    slot.eatenAttachedToMouth = false;
    slot.biteBounce = 0;
    slot.midAirSwallowTimer = 0;
    slot.bloomAge = 0;
    slot.squash = 0;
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
    slot.beingEatenBy = null;
    slot.biteStage = 0;
    slot.eatenAttachedToMouth = false;
    slot.biteBounce = 0;
    slot.midAirSwallowTimer = 0;
    slot.bloomAge = 0;
    slot.squash = 0;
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
        slot.beingEatenBy = null;
        slot.biteStage = 0;
        slot.eatenAttachedToMouth = false;
        slot.biteBounce = 0;
        slot.midAirSwallowTimer = 0;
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
      slot.beingEatenBy = null;
      slot.biteStage = 0;
      slot.eatenAttachedToMouth = false;
      slot.biteBounce = 0;
      slot.midAirSwallowTimer = 0;
      slot.bloomAge = 0;
      slot.squash = 0;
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

  /**
   * Claims an active treat for phased eating (keeps it visible through Bite #1 -> Bite #2 -> Final Gulp
   * instead of vanishing on frame 0, while hiding it from other Playdate buddies!).
   */
  public claimTreatForEating(treatId: number | undefined, speciesId: SpeciesId, keepHeld = false): boolean {
    const slot = this.findTreatSlot(treatId);
    if (!slot || !slot.active) return false;
    slot.beingEatenBy = speciesId;
    slot.biteStage = 0;
    slot.eatenAttachedToMouth = false;
    slot.biteBounce = 0;
    slot.midAirSwallowTimer = 0;
    slot.airborne = false;
    slot.vel.set(0, 0, 0);
    if (!keepHeld) {
      slot.held = false;
    }
    this.syncTreatSlotVisibility(slot);
    return true;
  }

  /**
   * Advances a claimed treat to its next sculpted bite mesh (`1 = half-eaten`, `2 = last morsel`)
   * with a juicy elastic bite-jolt squash!
   */
  public advanceTreatBite(treatId: number | undefined, biteStage: number, attachToMouth: boolean): boolean {
    const slot = this.findTreatSlot(treatId);
    if (!slot || !slot.active) return false;
    const stages = slot.biteMeshes.get(slot.type);
    const maxStage = stages ? Math.max(0, stages.length - 1) : 0;
    slot.biteStage = Math.max(0, Math.min(maxStage, biteStage));
    slot.biteBounce = 1.0;
    slot.squash = 0.24;
    if (attachToMouth && !slot.held) {
      slot.eatenAttachedToMouth = true;
    }
    this.syncTreatSlotVisibility(slot);
    return true;
  }

  /**
   * Mid-air Pterodactyl fish catch gag: snaps the silvery tail-half (`toy_fish_bite_1`) into
   * `socket_mouth` for 0.45s so kids see the fish tail wiggling out of its beak before it gulps!
   */
  public startMidAirFishSwallow(treatId: number | undefined, speciesId: SpeciesId): boolean {
    const slot = this.findTreatSlot(treatId);
    if (!slot || !slot.active) return false;
    slot.beingEatenBy = speciesId;
    slot.held = false;
    slot.airborne = false;
    slot.vel.set(0, 0, 0);
    slot.biteStage = 1;
    slot.eatenAttachedToMouth = true;
    slot.biteBounce = 1.0;
    slot.midAirSwallowTimer = 0.45;
    this.syncTreatSlotVisibility(slot);
    return true;
  }

  /**
   * Keeps any bitten treat smoothly anchored at the dino's mouth (or in the player's hand during
   * Quest 3 hand-feeding, gracefully detaching to the mouth if the player pulls their hand away!).
   */
  public syncEatenTreatMouthAnchor(
    speciesId: SpeciesId,
    mouthPos: THREE.Vector3,
    forwardDir: THREE.Vector3,
    dt: number,
  ): void {
    for (let i = 0; i < this.treatSlots.length; i++) {
      const slot = this.treatSlots[i];
      if (!slot.active || slot.beingEatenBy !== speciesId) continue;

      if (slot.midAirSwallowTimer > 0) {
        slot.midAirSwallowTimer -= dt;
        if (slot.midAirSwallowTimer <= 0) {
          this.resetTreatSlot(slot);
          continue;
        }
      }

      // If hand-fed treat is pulled > 48cm away mid-eat, seamlessly finish the bite at the dino's mouth!
      if (slot.held && slot.pos.distanceTo(mouthPos) > 0.48) {
        slot.held = false;
        slot.eatenAttachedToMouth = true;
      }

      if (slot.eatenAttachedToMouth && !slot.held) {
        const fwdOffset = slot.midAirSwallowTimer > 0 ? 0.042 : 0.032;
        const targetX = mouthPos.x + forwardDir.x * fwdOffset;
        const targetY = mouthPos.y + forwardDir.y * fwdOffset - 0.008;
        const targetZ = mouthPos.z + forwardDir.z * fwdOffset;
        const k = 1 - Math.exp(-dt * 26);
        slot.pos.set(
          slot.pos.x + (targetX - slot.pos.x) * k,
          slot.pos.y + (targetY - slot.pos.y) * k,
          slot.pos.z + (targetZ - slot.pos.z) * k,
        );
        slot.group.position.copy(slot.pos);
        const yaw = Math.atan2(forwardDir.x, forwardDir.z);
        if (slot.midAirSwallowTimer > 0) {
          // Cheeky wiggling fish tail sticking out of beak!
          const wiggle = Math.sin(slot.midAirSwallowTimer * 44) * 0.28;
          slot.group.rotation.set(0.18, yaw + wiggle, wiggle * 0.5);
        } else {
          slot.group.rotation.set(0, yaw + 0.35, 0);
        }
      }
    }
  }

  /** Cleans up any treat still owned by `speciesId` (e.g. Pepper before SNEEZING, or bedtime/reset). */
  public finishEatenTreatsBy(speciesId: SpeciesId, includeMidAirSwallow = false): void {
    for (let i = 0; i < this.treatSlots.length; i++) {
      const slot = this.treatSlots[i];
      if (!slot.active || slot.beingEatenBy !== speciesId) continue;
      if (!includeMidAirSwallow && slot.midAirSwallowTimer > 0) continue;
      this.resetTreatSlot(slot);
    }
  }

  private findTreatSlot(treatId?: number): TreatSlot | null {
    if (treatId !== undefined) {
      for (let i = 0; i < this.treatSlots.length; i++) {
        if (this.treatSlots[i].id === treatId) return this.treatSlots[i];
      }
      return null;
    }
    for (let i = 0; i < this.treatSlots.length; i++) {
      if (this.treatSlots[i].active) return this.treatSlots[i];
    }
    return null;
  }

  private resetTreatSlot(slot: TreatSlot): void {
    slot.active = false;
    slot.held = false;
    slot.airborne = false;
    slot.preferredSpeciesId = null;
    slot.preferredTimer = 0;
    slot.beingEatenBy = null;
    slot.biteStage = 0;
    slot.eatenAttachedToMouth = false;
    slot.biteBounce = 0;
    slot.midAirSwallowTimer = 0;
    slot.group.visible = false;
  }

  public consumeTreat(treatId?: number): void {
    if (treatId !== undefined) {
      for (let i = 0; i < this.treatSlots.length; i++) {
        const slot = this.treatSlots[i];
        if (slot.active && slot.id === treatId) {
          this.resetTreatSlot(slot);
          return;
        }
      }
      return;
    }
    for (let i = 0; i < this.treatSlots.length; i++) {
      this.resetTreatSlot(this.treatSlots[i]);
    }
  }

  public getActiveTreatCount(): number {
    let n = 0;
    for (let i = 0; i < this.treatSlots.length; i++) {
      if (this.treatSlots[i].active && this.treatSlots[i].beingEatenBy === null) n++;
    }
    return n;
  }

  private syncTreatSlotVisibility(slot: TreatSlot): void {
    slot.group.visible = slot.active;
    for (const [t, stages] of slot.biteMeshes.entries()) {
      const isType = t === slot.type;
      const clampedStage = Math.max(0, Math.min(stages.length - 1, slot.biteStage));
      for (let s = 0; s < stages.length; s++) {
        stages[s].visible = isType && s === clampedStage;
      }
    }
    // Fallback if a treat type didn't register in biteMeshes
    if (!slot.biteMeshes.has(slot.type)) {
      for (const [t, mesh] of slot.meshes.entries()) {
        mesh.visible = t === slot.type;
      }
    }
    slot.group.position.copy(slot.pos);
  }

  private buildTreatStimulus(slot: TreatSlot): TreatStimulus {
    const stim = slot.stim;
    stim.id = slot.id;
    stim.type = slot.type;
    stim.x = slot.pos.x;
    stim.y = slot.pos.y;
    stim.z = slot.pos.z;
    stim.held = slot.held;
    stim.airborne = slot.airborne;
    stim.vx = slot.vel.x;
    stim.vy = slot.vel.y;
    stim.vz = slot.vel.z;
    return stim;
  }

  public getTreatStimulus(): TreatStimulus | null {
    for (let i = 0; i < this.treatSlots.length; i++) {
      if (this.treatSlots[i].active && this.treatSlots[i].beingEatenBy === null) {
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
      if (slot.active && slot.beingEatenBy === null && slot.preferredSpeciesId === speciesId) {
        return this.buildTreatStimulus(slot);
      }
    }
    for (let i = 0; i < this.treatSlots.length; i++) {
      const slot = this.treatSlots[i];
      if (
        slot.active &&
        slot.beingEatenBy === null &&
        (slot.preferredSpeciesId === null || slot.preferredTimer <= 0)
      ) {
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
    this.scratchThermalStim.active = true;
    this.scratchThermalStim.x = this.thermalX;
    this.scratchThermalStim.z = this.thermalZ;
    this.scratchThermalStim.baseY = this.thermalBaseY;
    this.scratchThermalStim.topY = this.thermalTopY;
    this.scratchThermalStim.radius = this.thermalRadius;
    return this.scratchThermalStim;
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
    slot.bloomAge = 0;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.nx = Math.sin(facingYaw);
    slot.ny = 0;
    slot.nz = Math.cos(facingYaw);
    slot.group.position.set(x, y, z);
    slot.group.rotation.set(0, facingYaw, 0);
    slot.group.scale.setScalar(0.01);
    slot.group.visible = true;
    slot.ringMat.uniforms.uPassBlend.value = 0;
    slot.ringMat.uniforms.uOpacity.value = 0.95;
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
    slot.ringMat.uniforms.uPassBlend.value = 1;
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
    let count = 0;
    for (let i = 0; i < this.skyHoops.length; i++) {
      const s = this.skyHoops[i];
      if (!s.active) continue;
      const out = this.hoopStimPool[count++];
      out.id = s.id;
      out.x = s.x;
      out.y = s.y;
      out.z = s.z;
      out.nx = s.nx;
      out.ny = s.ny;
      out.nz = s.nz;
      out.radius = SKY_HOOP_RADIUS;
      out.passed = s.passed;
      this.hoopStimBuf.push(out);
    }
    return this.hoopStimBuf;
  }

  // ---- #6 Glinting Prehistoric Amber Treasure Stone (Talon Fetch!) ----
  public holdTreasure(worldPos: THREE.Vector3, dt = 0): void {
    const wasActive = this.amberActive;
    if (!wasActive) this.amberBloomAge = 0;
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
    this.amberBloomAge = 0;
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
    this.amberLight.visible = false;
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
    this.scratchTreasureStim.active = this.amberActive;
    this.scratchTreasureStim.carriedByTalons = this.amberCarriedByTalons;
    this.scratchTreasureStim.heldByUser = this.amberHeldByUser;
    this.scratchTreasureStim.x = this.amberPos.x;
    this.scratchTreasureStim.y = this.amberPos.y;
    this.scratchTreasureStim.z = this.amberPos.z;
    return this.scratchTreasureStim;
  }

  // ---- Room-Bouncing Fetch Ball ----
  public holdBall(worldPos: THREE.Vector3, dt = 0): void {
    const wasActive = this.ballActive;
    if (!wasActive) {
      this.ballBloomAge = 0;
      this.ballSquash = 0;
    }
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
      this.ballRoot.visible = true;
      this.ballRoot.position.copy(this.ballPos);
    }
  }

  /**
   * Playdate 2.0 — Dino Pass-Around Fetch: launches the Fetch Ball directly toward a buddy
   * with a species-authentic arc (`bat`, `nudge`, `arc`, `aerial`)!
   */
  public launchBuddyPassBall(
    fromX: number,
    fromY: number,
    fromZ: number,
    toX: number,
    toZ: number,
    passStyle: 'bat' | 'nudge' | 'arc' | 'aerial',
  ): void {
    const dx = toX - fromX;
    const dz = toZ - fromZ;
    const horizDist = Math.max(0.35, Math.hypot(dx, dz));
    const baseTime = Math.max(0.46, Math.min(0.84, horizDist / 2.15));
    const flightTime =
      passStyle === 'nudge'
        ? baseTime * 0.88
        : passStyle === 'arc'
          ? baseTime * 1.15
          : passStyle === 'aerial'
            ? baseTime * 0.96
            : baseTime;
    const vx = dx / flightTime;
    const vz = dz / flightTime;
    const vy =
      passStyle === 'nudge'
        ? 0.95
        : passStyle === 'arc'
          ? Math.min(3.2, 0.5 * Math.abs(GRAVITY) * flightTime * 0.95)
          : passStyle === 'aerial'
            ? 2.15
            : Math.min(2.6, 0.5 * Math.abs(GRAVITY) * flightTime * 0.78);
    this.scratchPassPos.set(fromX, fromY + (passStyle === 'arc' ? 0.28 : 0.14), fromZ);
    this.scratchPassVel.set(vx, vy, vz);
    // Keep pass gentle and indoor-friendly regardless of room width
    const speed = Math.hypot(vx, vz);
    if (speed > 2.95) {
      const mul = 2.95 / speed;
      this.scratchPassVel.x *= mul;
      this.scratchPassVel.z *= mul;
    }
    this.throwBall(this.scratchPassPos, this.scratchPassVel);
    this.ballSquash = 0.24;
  }

  public spawnTambourine(pos: THREE.Vector3, yaw = 0, held = false): void {
    this.tambourineActive = true;
    this.tambourineHeld = held;
    this.tambourinePos.copy(pos);
    this.tambourineBaseYaw = yaw;
    this.tambourineBloomAge = 0;
    this.tambourineBounce = 0.35;
    this.tambourineRippleAge = 0;
    this.tambourineRoot.visible = true;
    this.tambourineRoot.position.copy(pos);
    this.tambourineRoot.rotation.set(0.36, yaw, 0, 'YXZ');
    this.tambourineRippleMesh.visible = true;
  }

  public setTambourinePose(pos: THREE.Vector3, yaw: number): void {
    if (!this.tambourineActive) return;
    this.tambourineHeld = true;
    this.tambourinePos.copy(pos);
    this.tambourineBaseYaw = yaw;
  }

  public hideTambourine(): void {
    this.tambourineActive = false;
    this.tambourineHeld = false;
    this.tambourineRoot.visible = false;
    this.tambourineRippleMesh.visible = false;
  }

  public isTambourineActive(): boolean {
    return this.tambourineActive;
  }

  public getTambourinePosition(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.tambourinePos);
  }

  public hitTestTambourine(ray: THREE.Ray): boolean {
    if (!this.tambourineActive) return false;
    this.tambourineHitSphere.center.copy(this.tambourinePos);
    this.tambourineHitSphere.radius = 0.17;
    return ray.intersectsSphere(this.tambourineHitSphere);
  }

  public triggerTambourineBeat(accent = false): void {
    if (!this.tambourineActive) return;
    this.tambourineBounce = accent ? 0.55 : 0.38;
    this.tambourineRippleAge = 0;
    this.tambourineRippleMesh.visible = true;
  }

  /**
   * Lazy-loads `public/assets/models/band_instruments.glb` on first Dino Band Jam so startup stays fast.
   */
  public ensureBandInstrumentsLoaded(url = 'assets/models/band_instruments.glb'): Promise<void> {
    if (this.bandInstrumentsLoaded) return Promise.resolve();
    if (this.bandInstrumentsLoadPromise) return this.bandInstrumentsLoadPromise;
    const loader = createConfiguredGltfLoader();
    this.bandInstrumentsLoadPromise = new Promise<void>((resolve) => {
      loader.load(
        url,
        (gltf) => {
          for (let i = 0; i < BAND_SPECIES_ORDER.length; i++) {
            const sid = BAND_SPECIES_ORDER[i];
            const entry = this.bandInstruments.get(sid);
            if (!entry || entry.mesh) continue;
            const node = gltf.scene.getObjectByName(BAND_INSTRUMENT_NODES[sid]);
            if (node) {
              const mesh = node.clone(true);
              mesh.position.set(0, 0, 0);
              mesh.rotation.set(0, 0, 0);
              mesh.scale.setScalar(1);
              enableCastShadow(mesh, false);
              entry.mesh = mesh;
              entry.root.add(mesh);
            }
          }
          this.bandInstrumentsLoaded = true;
          resolve();
        },
        undefined,
        () => {
          // Graceful geometric fallback if GLB fails to fetch
          for (let i = 0; i < BAND_SPECIES_ORDER.length; i++) {
            const sid = BAND_SPECIES_ORDER[i];
            const entry = this.bandInstruments.get(sid);
            if (!entry || entry.mesh) continue;
            const fallback = new THREE.Mesh(
              new THREE.CylinderGeometry(0.06, 0.065, 0.14, 12),
              new THREE.MeshStandardMaterial({ color: 0xd49c54, roughness: 0.45 }),
            );
            fallback.position.y = sid === 'ptero_mini' ? 0 : 0.07;
            enableCastShadow(fallback, false);
            entry.mesh = fallback;
            entry.root.add(fallback);
          }
          this.bandInstrumentsLoaded = true;
          resolve();
        },
      );
    });
    return this.bandInstrumentsLoadPromise;
  }

  /**
   * Spawns grounded floor instruments right at each ground dino's stage spot and arms Ptero's beak pan-flute.
   */
  public spawnBandInstruments(targets: readonly BandInstrumentStageTarget[], floorY: number): void {
    this.hideBandInstruments();
    this.bandInstrumentsClock = 0;
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      const entry = this.bandInstruments.get(t.speciesId);
      if (!entry) continue;
      const yaw = Math.atan2(t.faceX - t.slotX, t.faceZ - t.slotZ);
      entry.active = true;
      entry.scale = t.scale;
      entry.bloomAge = 0;
      entry.bounce = 0.34;
      entry.rippleAge = 0;
      if (t.speciesId === 'ptero_mini') {
        // Wait to reveal Ptero's pan-flute until Ptero arrives at its hover spot (zero floating empty prop!)
        entry.revealed = false;
        entry.root.visible = false;
        entry.rippleMesh.visible = false;
      } else {
        this.computeGroundInstrumentPose(t.speciesId, t.slotX, t.slotZ, yaw, t.scale, floorY, entry.pos);
        entry.baseYaw = this.computeGroundInstrumentYaw(t.speciesId, yaw);
        entry.revealed = true;
        entry.root.position.copy(entry.pos);
        entry.root.rotation.set(0, entry.baseYaw, 0, 'YXZ');
        entry.root.visible = true;
        entry.rippleMesh.visible = true;
      }
    }
  }

  public hideBandInstrumentForSpecies(speciesId: SpeciesId): void {
    const entry = this.bandInstruments.get(speciesId);
    if (!entry) return;
    entry.active = false;
    entry.revealed = false;
    entry.root.visible = false;
    entry.rippleMesh.visible = false;
  }

  public hideBandInstruments(): void {
    for (let i = 0; i < BAND_SPECIES_ORDER.length; i++) {
      const entry = this.bandInstruments.get(BAND_SPECIES_ORDER[i]);
      if (!entry) continue;
      entry.active = false;
      entry.revealed = false;
      entry.root.visible = false;
      entry.rippleMesh.visible = false;
    }
  }

  public hasActiveBandInstruments(): boolean {
    for (let i = 0; i < BAND_SPECIES_ORDER.length; i++) {
      if (this.bandInstruments.get(BAND_SPECIES_ORDER[i])?.active) return true;
    }
    return false;
  }

  public pulseBandInstrument(speciesId: SpeciesId | null, accent = false): void {
    for (let i = 0; i < BAND_SPECIES_ORDER.length; i++) {
      const sid = BAND_SPECIES_ORDER[i];
      if (speciesId !== null && sid !== speciesId) continue;
      const entry = this.bandInstruments.get(sid);
      if (!entry || !entry.active || !entry.revealed) continue;
      entry.bounce = accent ? 0.56 : 0.34;
      entry.rippleAge = 0;
      entry.rippleMesh.visible = true;
    }
  }

  public getBandInstrumentPosition(speciesId: SpeciesId, out: THREE.Vector3): boolean {
    const entry = this.bandInstruments.get(speciesId);
    if (!entry || !entry.active || !entry.revealed) return false;
    out.set(entry.pos.x, entry.pos.y + entry.hitOffsetY * entry.scale, entry.pos.z);
    return true;
  }

  public hitTestBandInstrument(ray: THREE.Ray): SpeciesId | null {
    let bestSid: SpeciesId | null = null;
    let bestDistSq = Infinity;
    for (let i = 0; i < BAND_SPECIES_ORDER.length; i++) {
      const sid = BAND_SPECIES_ORDER[i];
      const entry = this.bandInstruments.get(sid);
      if (!entry || !entry.active || !entry.revealed) continue;
      this.scratchBandHitSphere.center.set(
        entry.pos.x,
        entry.pos.y + entry.hitOffsetY * entry.scale,
        entry.pos.z,
      );
      this.scratchBandHitSphere.radius = entry.hitRadius * Math.max(0.85, entry.scale);
      if (ray.intersectsSphere(this.scratchBandHitSphere)) {
        const dSq = ray.origin.distanceToSquared(this.scratchBandHitSphere.center);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestSid = sid;
        }
      }
    }
    return bestSid;
  }

  /**
   * Synchronizes every active dino's instrument pose, rhythmic 120 BPM groove, elastic bloom & hit ripples (zero-GC).
   */
  public syncBandInstruments(dt: number, poses: readonly BandInstrumentLivePose[], floorY: number): void {
    if (!this.hasActiveBandInstruments()) return;
    this.bandInstrumentsClock += dt;
    const groovePhase = this.bandInstrumentsClock * Math.PI * 2; // 1.00 s = 120 BPM matching `band_jam` clips!
    const followBlend = 1 - Math.exp(-dt * 9.0);

    for (let i = 0; i < poses.length; i++) {
      const p = poses[i];
      const entry = this.bandInstruments.get(p.speciesId);
      if (!entry || !entry.active) continue;
      entry.scale = p.scale;

      if (p.speciesId === 'ptero_mini') {
        if (!p.arrived) {
          entry.revealed = false;
          entry.root.visible = false;
          continue;
        }
        if (!entry.revealed) {
          entry.revealed = true;
          entry.bloomAge = 0;
          entry.bounce = 0.36;
          entry.rippleAge = 0;
          entry.root.visible = true;
          entry.rippleMesh.visible = true;
        }
        const fx = Math.sin(p.yaw);
        const fz = Math.cos(p.yaw);
        const rx = fz;
        const rz = -fx;
        const swayAcrossPipes = Math.sin(groovePhase) * 0.022 * p.scale;
        if (p.mouthWorldPos) {
          entry.pos.set(
            p.mouthWorldPos.x + fx * 0.016 * p.scale + rx * swayAcrossPipes,
            p.mouthWorldPos.y - 0.044 * p.scale,
            p.mouthWorldPos.z + fz * 0.016 * p.scale + rz * swayAcrossPipes,
          );
        } else {
          entry.pos.set(
            p.x + fx * 0.16 * p.scale + rx * swayAcrossPipes,
            p.y + 0.15 * p.scale,
            p.z + fz * 0.16 * p.scale + rz * swayAcrossPipes,
          );
        }
        entry.baseYaw = p.yaw;
      } else {
        entry.revealed = true;
        entry.root.visible = true;
        if (p.arrived) {
          this.computeGroundInstrumentPose(
            p.speciesId,
            p.x,
            p.z,
            p.yaw,
            p.scale,
            floorY,
            this.scratchPassPos,
          );
          entry.pos.lerp(this.scratchPassPos, followBlend);
          entry.pos.y = floorY;
          const targetYaw = this.computeGroundInstrumentYaw(p.speciesId, p.yaw);
          const dYaw = Math.atan2(Math.sin(targetYaw - entry.baseYaw), Math.cos(targetYaw - entry.baseYaw));
          entry.baseYaw += dYaw * followBlend;
        } else {
          entry.pos.y = floorY;
        }
      }

      if (entry.bloomAge < 0.45) {
        entry.bloomAge = Math.min(0.45, entry.bloomAge + dt);
      }
      if (entry.bounce > 0) {
        entry.bounce = Math.max(0, entry.bounce - dt * 2.5);
      }

      const bloom = Math.max(0.01, evaluateBloomScale(entry.bloomAge));
      const groovePulse = p.arrived ? Math.abs(Math.sin(groovePhase)) : 0;
      const bounceWave = Math.sin(entry.bounce * Math.PI * 2.0);
      const sy = Math.max(0.82, Math.min(1.22, 1 - entry.bounce * 0.18 - groovePulse * 0.032));
      const sxz = 1 / Math.sqrt(sy);
      const instScale = Math.max(0.88, Math.min(1.22, p.scale));

      entry.root.position.copy(entry.pos);
      if (p.speciesId === 'ptero_mini') {
        entry.root.rotation.set(
          0.12 + bounceWave * 0.12,
          entry.baseYaw + Math.sin(groovePhase) * 0.14,
          Math.cos(groovePhase) * 0.12 + bounceWave * 0.14,
          'YXZ',
        );
      } else if (p.speciesId === 'brachio_baby') {
        // Subtle chime-tree resonance sway on beat hits (stays planted firmly on floorY!)
        entry.root.rotation.set(
          bounceWave * 0.045,
          entry.baseYaw,
          Math.sin(groovePhase) * (p.arrived ? 0.035 : 0) + bounceWave * 0.06,
          'YXZ',
        );
      } else if (p.speciesId === 'rex_baby') {
        // Lively left-right bongo drumming wobble anchored cleanly at floorY!
        entry.root.rotation.set(
          bounceWave * 0.055,
          entry.baseYaw,
          Math.sin(groovePhase * 2) * (p.arrived ? 0.045 : 0) + bounceWave * 0.07,
          'YXZ',
        );
      } else {
        // Trike tripod tambourine stand — crisp boop kickback rock anchored at floorY!
        entry.root.rotation.set(
          bounceWave * 0.075,
          entry.baseYaw,
          Math.sin(groovePhase) * (p.arrived ? 0.025 : 0) + bounceWave * 0.05,
          'YXZ',
        );
      }

      if (entry.mesh) {
        entry.mesh.scale.set(bloom * sxz * instScale, bloom * sy * instScale, bloom * sxz * instScale);
      }

      if (entry.rippleAge < 0.56) {
        entry.rippleAge = Math.min(0.56, entry.rippleAge + dt);
        const u = entry.rippleAge / 0.56;
        entry.rippleMat.uniforms.uProgress.value = u;
        entry.rippleMesh.visible = u < 0.99;
      } else if (entry.rippleMesh.visible) {
        entry.rippleMesh.visible = false;
      }
    }
  }

  private computeGroundInstrumentPose(
    speciesId: SpeciesId,
    x: number,
    z: number,
    yaw: number,
    scale: number,
    floorY: number,
    out: THREE.Vector3,
  ): THREE.Vector3 {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const rx = fz;
    const rz = -fx;
    let fwd = 0.22 * scale;
    let right = 0;
    if (speciesId === 'trike_baby') {
      fwd = 0.31 * scale;
    } else if (speciesId === 'brachio_baby') {
      fwd = 0.25 * scale;
      right = 0.045 * scale;
    }
    return out.set(x + fx * fwd + rx * right, floorY, z + fz * fwd + rz * right);
  }

  private computeGroundInstrumentYaw(speciesId: SpeciesId, dinoYaw: number): number {
    if (speciesId === 'trike_baby') {
      // Face the +34° tilted tambourine drumhead back toward Trike with a slight stage angle for the camera!
      return dinoYaw + Math.PI - 0.28;
    }
    if (speciesId === 'brachio_baby') {
      return dinoYaw + 0.16;
    }
    return dinoYaw;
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
    if (!this.ballActive) this.ballBloomAge = 0;
    this.ballSquash = 0;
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
      this.ballRoot.visible = true;
      this.ballRoot.position.copy(this.ballPos);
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
    this.ballRoot.visible = false;
  }

  public getBallStimulus(): BallStimulus | null {
    if (!this.ballActive || this.ballHeldByUser || (!this.ballFetchable && !this.ballCarried)) return null;
    this.scratchBallStim.active = this.ballActive;
    this.scratchBallStim.carried = this.ballCarried;
    this.scratchBallStim.x = this.ballPos.x;
    this.scratchBallStim.y = this.ballPos.y;
    this.scratchBallStim.z = this.ballPos.z;
    return this.scratchBallStim;
  }

  public isBallActive(): boolean {
    return this.ballActive;
  }

  // ---- Floating Prehistoric Firefly ----
  public setFireflyActive(active: boolean, initialPos?: THREE.Vector3): void {
    if (active && !this.fireflyActive) {
      this.fireflyBloomAge = 0;
    }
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
    this.scratchFireflyStim.active = true;
    this.scratchFireflyStim.x = this.fireflyPos.x;
    this.scratchFireflyStim.y = this.fireflyPos.y;
    this.scratchFireflyStim.z = this.fireflyPos.z;
    return this.scratchFireflyStim;
  }

  public getFireflyPosition(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.fireflyPos);
  }

  // ---- Baby Triceratops Prehistoric Melon Bowling & Soft Blocks ----
  public holdMelon(worldPos: THREE.Vector3): void {
    if (!this.melonActive) this.melonBloomAge = 0;
    this.melonSquash = 0;
    this.melonActive = true;
    this.melonHeldByUser = true;
    this.melonIdleTimer = 0;
    this.melonPos.copy(worldPos);
    this.melonVel.set(0, 0, 0);
    if (this.melonMesh) {
      this.melonRoot.visible = true;
      this.melonRoot.position.copy(worldPos);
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
      this.melonRoot.visible = true;
      this.melonRoot.position.copy(origin);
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
    this.melonBloomAge = 0;
    this.melonSquash = 0;
    this.melonIdleTimer = 0;
    this.melonPos.set(melonPt.x, area.floorY + MELON_RADIUS, melonPt.z);
    this.melonVel.set(0, 0, 0);
    if (this.melonMesh) {
      this.melonRoot.visible = true;
      this.melonRoot.position.copy(this.melonPos);
      this.melonRoot.scale.setScalar(0.01);
      this.melonMesh.quaternion.identity();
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
      slot.bloomAge = 0;
      slot.bloomDelay = i * 0.06;
      slot.pos.set(cx + rightX * ox + dirX * oz, floorY + 0.0745, cz + rightZ * ox + dirZ * oz);
      slot.vel.set(0, 0, 0);
      slot.rotVel.set(0, 0, 0);
      slot.mesh.position.copy(slot.pos);
      slot.mesh.rotation.set(0, i * 0.4, 0);
      slot.mesh.scale.setScalar(0.01);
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
    this.melonSquash = 0.16;
    this.melonIdleTimer = 0;
  }

  public clearMelonBowling(): void {
    this.melonActive = false;
    this.melonHeldByUser = false;
    this.melonVel.set(0, 0, 0);
    this.melonRoot.visible = false;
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

  public hasStandingBowlingBlocks(): boolean {
    for (let i = 0; i < this.bowlingBlocks.length; i++) {
      if (this.bowlingBlocks[i].active && !this.bowlingBlocks[i].knocked) return true;
    }
    return false;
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
    this.xyloBloomAge = 0;
    this.xyloPos.set(clamped.x, area.floorY + 0.002, clamped.z);
    this.xyloYaw = faceYaw;
    if (this.xyloRoot) {
      this.xyloRoot.visible = true;
      this.xyloRoot.position.copy(this.xyloPos);
      this.xyloRoot.rotation.set(0, faceYaw, 0);
      this.xyloRoot.scale.setScalar(0.01);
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
    this.scratchXylophoneStim.active = true;
    this.scratchXylophoneStim.x = this.xyloPos.x;
    this.scratchXylophoneStim.y = this.xyloPos.y;
    this.scratchXylophoneStim.z = this.xyloPos.z;
    this.scratchXylophoneStim.yaw = this.xyloYaw;
    return this.scratchXylophoneStim;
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
    this.welcomeGiftBloomAge = 0;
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

  public clearWelcomeGift(): void {
    this.welcomeGiftState = 'hidden';
    this.welcomeGiftFloorTimer = 0;
    this.welcomeGiftGroup.visible = false;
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
    this.flowerRingBloomAge = 0;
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
    if (this.flowerRingBloomAge >= 1) this.flowerRingBloomAge = 0.25;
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
    this.scratchRingLaunchVel.set(vx, vy, vz);
    this.releaseFlowerRing(origin, this.scratchRingLaunchVel);
  }

  public clearFlowerRing(): void {
    this.flowerRingActive = false;
    this.flowerRingHeld = false;
    if (this.flowerRingMesh) this.flowerRingMesh.visible = false;
  }

  public getFlowerRingStimulus(): FlowerRingStimulus | null {
    if (!this.flowerRingActive) return null;
    this.scratchFlowerRingStim.id = this.flowerRingId;
    this.scratchFlowerRingStim.active = true;
    this.scratchFlowerRingStim.heldByUser = this.flowerRingHeld;
    this.scratchFlowerRingStim.x = this.flowerRingPos.x;
    this.scratchFlowerRingStim.y = this.flowerRingPos.y;
    this.scratchFlowerRingStim.z = this.flowerRingPos.z;
    return this.scratchFlowerRingStim;
  }

  public spawnStompRipple(x: number, floorY: number, z: number): void {
    const slot = this.stompRipples.find((r) => !r.active) ?? this.stompRipples[0];
    slot.active = true;
    slot.timer = 0.88;
    slot.x = x;
    slot.y = floorY + 0.012;
    slot.z = z;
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
    // Resting melon with zero standing pins never re-triggers Trike chase/nudge loops!
    if (standing === 0) return null;
    const speed = Math.hypot(this.melonVel.x, this.melonVel.z);
    this.scratchMelonStim.active = true;
    this.scratchMelonStim.heldByUser = this.melonHeldByUser;
    this.scratchMelonStim.x = this.melonPos.x;
    this.scratchMelonStim.y = this.melonPos.y;
    this.scratchMelonStim.z = this.melonPos.z;
    this.scratchMelonStim.moving = speed > 0.22;
    this.scratchMelonStim.targetBlockX = sumX / standing;
    this.scratchMelonStim.targetBlockZ = sumZ / standing;
    return this.scratchMelonStim;
  }

  public update(
    dt: number,
    area: RoomPlayArea,
    dinoMouthWorld: THREE.Vector3,
    dinoTalonWorld?: THREE.Vector3,
  ): void {
    // 1. Update Treat pool physics (up to 4 simultaneous Picnic Scatter treats, elastic bloom + bounce squash!)
    for (let i = 0; i < this.treatSlots.length; i++) {
      const slot = this.treatSlots[i];
      if (!slot.active) continue;
      if (slot.preferredTimer > 0) {
        slot.preferredTimer = Math.max(0, slot.preferredTimer - dt);
      }
      if (slot.bloomAge < 1) {
        slot.bloomAge = Math.min(1, slot.bloomAge + dt / 0.3);
      }
      if (slot.squash > 0.001) {
        slot.squash *= Math.exp(-dt * 12);
      } else {
        slot.squash = 0;
      }
      if (slot.biteBounce > 0.001) {
        slot.biteBounce *= Math.exp(-dt * 14);
      } else {
        slot.biteBounce = 0;
      }
      if (!slot.held && !slot.eatenAttachedToMouth) {
        const g = slot.type === 'fish' ? FISH_GRAVITY : GRAVITY;
        slot.vel.y += g * dt;
        slot.pos.addScaledVector(slot.vel, dt);
        const minY = area.floorY + 0.036;
        if (slot.pos.y < minY) {
          slot.pos.y = minY;
          const impact = Math.abs(slot.vel.y);
          if (impact > 0.35) {
            slot.squash = Math.min(0.28, impact * 0.09);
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
      const tBloom = evaluateBloomScale(slot.bloomAge);
      const bitePulse = 1 + Math.sin(slot.biteBounce * Math.PI) * 0.14;
      const sy = Math.max(0.65, 1 - slot.squash);
      const sxz = 1 / Math.sqrt(sy);
      slot.group.scale.set(tBloom * bitePulse * sxz, tBloom * bitePulse * sy, tBloom * bitePulse * sxz);
      if (slot.eatenAttachedToMouth) {
        // Orientation is driven directly by syncEatenTreatMouthAnchor()
      } else if (slot.type === 'fish' && slot.airborne) {
        slot.group.rotation.y += dt * 4.5;
        slot.group.rotation.x += dt * 3.8;
      } else {
        slot.group.rotation.x *= Math.exp(-dt * 10);
        slot.group.rotation.y += dt * (slot.beingEatenBy ? 0.6 : 1.8);
      }
    }

    // 2. Update Fetch Ball physics (world-axis quaternion roll + volume-preserving bounce squash + bloom!)
    if (this.ballActive && this.ballMesh) {
      if (this.ballBloomAge < 1) {
        this.ballBloomAge = Math.min(1, this.ballBloomAge + dt / 0.3);
      }
      if (this.ballSquash > 0.001) {
        this.ballSquash *= Math.exp(-dt * 13);
      } else {
        this.ballSquash = 0;
      }
      let ballSupportY = area.floorY;
      if (this.ballCarried) {
        this.ballPos.copy(dinoMouthWorld);
      } else if (!this.ballHeldByUser) {
        this.ballVel.y += GRAVITY * dt;
        this.ballPos.addScaledVector(this.ballVel, dt);

        // Floor bounce with volume-preserving world-space squash!
        const minY = area.floorY + this.ballRadius;
        if (this.ballPos.y < minY) {
          this.ballPos.y = minY;
          const impact = Math.abs(this.ballVel.y);
          if (impact > 0.45) {
            this.ballSquash = Math.min(0.32, impact * 0.085);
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
        if (this.scratchBounce.onSurfaceTop) {
          ballSupportY = this.ballPos.y - this.ballRadius;
        }

        // Exact no-slip world-axis quaternion rolling on INNER `ballMesh` (zero squash twist!)
        rollObjectByVelocity(
          this.ballMesh,
          this.ballVel.x,
          this.ballVel.z,
          dt,
          this.ballRadius,
          this.scratchRollAxis,
          this.scratchRollQuat,
        );
      }

      // Apply elastic bloom, highlight pop, and volume-preserving squash-and-stretch on UNROTATED `ballRoot`!
      const bBloom = evaluateBloomScale(this.ballBloomAge);
      const targetMul = (this.ballHighlighted ? 1.15 : 1.0) * bBloom;
      const airStretch =
        !this.ballCarried && !this.ballHeldByUser ? Math.min(0.11, Math.abs(this.ballVel.y) * 0.025) : 0;
      const sy = Math.max(0.66, 1 - this.ballSquash + airStretch);
      const sxz = 1 / Math.sqrt(sy);
      this.scratchScale.set(
        this.ballBaseScale.x * targetMul * sxz,
        this.ballBaseScale.y * targetMul * sy,
        this.ballBaseScale.z * targetMul * sxz,
      );
      this.ballRoot.scale.lerp(this.scratchScale, 1 - Math.exp(-dt * 18));
      const actualBallScaleY = this.ballRoot.scale.y / Math.max(1e-4, this.ballBaseScale.y);
      this.ballRoot.position.set(
        this.ballPos.x,
        computeGroundedSphereVisualY(this.ballPos.y, ballSupportY, this.ballRadius, actualBallScaleY),
        this.ballPos.z,
      );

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
      if (this.fireflyBloomAge < 1) {
        this.fireflyBloomAge = Math.min(1, this.fireflyBloomAge + dt / 0.32);
      }
      this.fireflyMesh.scale.setScalar(Math.max(0.01, evaluateBloomScale(this.fireflyBloomAge)));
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

    // 4. Update 1-Draw-Call Swirling Gossamer Thermal Updraft Wind-Ribbon Column
    if (this.thermalActive) {
      this.thermalTimer -= dt;
      this.thermalClock += dt;
      if (this.thermalTimer <= 0) {
        this.clearThermal();
      } else {
        const lifeFade = Math.min(1, this.thermalTimer / 1.1) * Math.min(1, this.thermalClock / 0.35);
        const spanH = Math.max(0.6, this.thermalTopY - this.thermalBaseY);
        const bloom = evaluateBloomScale(Math.min(1, this.thermalClock / 0.42));
        this.thermalColumnMesh.position.y = 0.06;
        this.thermalColumnMesh.scale.set(bloom, spanH * Math.min(1, this.thermalClock / 0.32), bloom);
        this.thermalColumnMat.uniforms.uTime.value = this.thermalClock;
        this.thermalColumnMat.uniforms.uOpacity.value = lifeFade;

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

    // 5. Update Floating Sky Hoops (elastic bloom + Fresnel shimmer shader + pass-burst fade)
    this.hoopClock += dt;
    for (let i = 0; i < this.skyHoops.length; i++) {
      const s = this.skyHoops[i];
      if (!s.active) continue;
      s.ringMat.uniforms.uTime.value = this.hoopClock + i * 1.1;
      if (s.passed) {
        s.passFade += dt;
        const t = Math.min(1, s.passFade / 0.55);
        const popScale = 1 + Math.sin(t * Math.PI) * 0.24 - t * 0.95;
        s.group.scale.setScalar(Math.max(0.01, popScale));
        s.ringMat.uniforms.uPassBlend.value = 1;
        s.ringMat.uniforms.uOpacity.value = Math.max(0, (1 - t) * 0.95);
        if (t >= 1) {
          s.active = false;
          s.group.visible = false;
        }
      } else {
        if (s.bloomAge < 1) {
          s.bloomAge = Math.min(1, s.bloomAge + dt / 0.36);
        }
        const hBloom = evaluateBloomScale(s.bloomAge, i * 0.08);
        s.group.scale.setScalar(Math.max(0.01, hBloom));
        s.group.position.y = s.y + Math.sin(this.hoopClock * 2.4 + i * 1.3) * 0.024;
      }
    }

    // 6. Update Glinting Amber Treasure Stone (talon-carried or bouncing in the room!)
    if (this.amberActive && this.amberMesh) {
      if (this.amberBloomAge < 1) {
        this.amberBloomAge = Math.min(1, this.amberBloomAge + dt / 0.3);
      }
      this.amberMesh.scale.setScalar(Math.max(0.01, evaluateBloomScale(this.amberBloomAge)));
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
      const amberLive = this.amberFetchable || this.amberCarriedByTalons || this.amberHeldByUser;
      this.amberLight.visible = amberLive;
      if (amberLive) {
        this.amberLight.position.copy(this.amberPos);
        this.amberGlintTimer += dt;
        if (this.amberGlintTimer >= 0.42) {
          this.amberGlintTimer = 0;
          this.onAmberGlint?.(this.amberPos);
        }
      }
    }

    // 7. Update Baby Triceratops Prehistoric Bowling Melon & Soft Pins (world-axis roll + elastic bloom + squash!)
    let melonSupportY = area.floorY;
    if (this.melonActive && this.melonMesh) {
      if (this.melonBloomAge < 1) {
        this.melonBloomAge = Math.min(1, this.melonBloomAge + dt / 0.34);
      }
      if (this.melonSquash > 0.001) {
        this.melonSquash *= Math.exp(-dt * 11);
      } else {
        this.melonSquash = 0;
      }
      if (!this.melonHeldByUser) {
        this.melonVel.y += GRAVITY * dt;
        this.melonPos.addScaledVector(this.melonVel, dt);
        const minY = area.floorY + MELON_RADIUS;
        if (this.melonPos.y < minY) {
          this.melonPos.y = minY;
          const impact = Math.abs(this.melonVel.y);
          if (impact > 0.35) {
            this.melonSquash = Math.min(0.24, impact * 0.075);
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
        if (this.scratchBounce.onSurfaceTop) {
          melonSupportY = this.melonPos.y - MELON_RADIUS;
        }
        // Exact world-axis quaternion rolling on INNER `melonMesh` (zero squash twist!)
        rollObjectByVelocity(
          this.melonMesh,
          this.melonVel.x,
          this.melonVel.z,
          dt,
          MELON_RADIUS,
          this.scratchRollAxis,
          this.scratchRollQuat,
        );
      }
      const mBloom = evaluateBloomScale(this.melonBloomAge);
      const mSy = Math.max(0.72, 1 - this.melonSquash);
      const mSxz = 1 / Math.sqrt(mSy);
      const melonScaleY = mBloom * mSy;
      this.melonRoot.scale.set(mBloom * mSxz, melonScaleY, mBloom * mSxz);
      this.melonRoot.position.set(
        this.melonPos.x,
        computeGroundedSphereVisualY(this.melonPos.y, melonSupportY, MELON_RADIUS, melonScaleY),
        this.melonPos.z,
      );
    }
    if (this.melonActive && this.melonMesh && !this.melonHeldByUser) {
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
      if (!block.active) continue;
      if (block.bloomAge < 1) {
        block.bloomAge = Math.min(1, block.bloomAge + dt / 0.36);
        const s = evaluateBloomScale(block.bloomAge, block.bloomDelay);
        block.mesh.scale.setScalar(Math.max(0.01, s));
      }
      if (!block.knocked) continue;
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

    // 8. Update Lv 8 Interactive Floor Mini-Xylophone elastic spawn bloom + bar bounce & glow
    if (this.xyloActive && this.xyloRoot) {
      this.xyloIdleTimer += dt;
      if (this.xyloBloomAge < 1) {
        this.xyloBloomAge = Math.min(1, this.xyloBloomAge + dt / 0.36);
        this.xyloRoot.scale.setScalar(Math.max(0.01, evaluateBloomScale(this.xyloBloomAge)));
      }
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

    // 9. Update Lv 7+ Welcome-Home Gift Bringer visual (with elastic spawn bloom!)
    if (this.welcomeGiftState !== 'hidden') {
      this.welcomeGiftClock += dt;
      if (this.welcomeGiftBloomAge < 1) {
        this.welcomeGiftBloomAge = Math.min(1, this.welcomeGiftBloomAge + dt / 0.34);
      }
      const gBloom = evaluateBloomScale(this.welcomeGiftBloomAge);
      if (this.welcomeGiftState === 'carried') {
        const anchor = this.welcomeGiftCarrierIsFlying && dinoTalonWorld ? dinoTalonWorld : dinoMouthWorld;
        this.welcomeGiftPos.copy(anchor);
        this.welcomeGiftGroup.position.copy(this.welcomeGiftPos);
        this.welcomeGiftGroup.rotation.y = this.welcomeGiftClock * 3.2;
        this.welcomeGiftGroup.scale.setScalar(Math.max(0.01, gBloom));
      } else {
        this.welcomeGiftFloorTimer -= dt;
        this.welcomeGiftGroup.position.set(
          this.welcomeGiftPos.x,
          this.welcomeGiftPos.y + Math.sin(this.welcomeGiftClock * 3.4) * 0.014,
          this.welcomeGiftPos.z,
        );
        this.welcomeGiftGroup.rotation.y = this.welcomeGiftClock * 2.2;
        const fadeMul =
          this.welcomeGiftFloorTimer <= 1.2 ? Math.max(0.01, this.welcomeGiftFloorTimer / 1.2) : 1;
        this.welcomeGiftGroup.scale.setScalar(Math.max(0.01, gBloom * fadeMul));
        if (this.welcomeGiftFloorTimer <= 0) {
          this.welcomeGiftState = 'hidden';
          this.welcomeGiftGroup.visible = false;
        }
      }
    }

    // 10. Update Baby Brachiosaurus Flower Ring-Toss flight, bloom & spin
    if (this.flowerRingActive && this.flowerRingMesh) {
      if (this.flowerRingBloomAge < 1) {
        this.flowerRingBloomAge = Math.min(1, this.flowerRingBloomAge + dt / 0.3);
      }
      this.flowerRingMesh.scale.setScalar(Math.max(0.01, evaluateBloomScale(this.flowerRingBloomAge)));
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

    // 11. Update 1-Draw-Call Instanced Baby Brachiosaurus Stomp Dance starlight floor ripples
    this.stompClock += dt;
    this.stompMat.uniforms.uTime.value = this.stompClock;
    let anyStomp = false;
    for (let i = 0; i < this.stompRipples.length; i++) {
      const r = this.stompRipples[i];
      if (!r.active) {
        this.stompInstanced.setMatrixAt(i, this.stompZeroMat);
        this.stompProgressAttr.setX(i, 1);
        continue;
      }
      r.timer -= dt;
      if (r.timer <= 0) {
        r.active = false;
        this.stompInstanced.setMatrixAt(i, this.stompZeroMat);
        this.stompProgressAttr.setX(i, 1);
        continue;
      }
      anyStomp = true;
      const u = 1 - r.timer / 0.88;
      const scale = 0.65 + u * 4.4;
      this.stompDummy.position.set(r.x, r.y, r.z);
      this.stompDummy.rotation.set(0, i * 0.78, 0);
      this.stompDummy.scale.set(scale, 1, scale);
      this.stompDummy.updateMatrix();
      this.stompInstanced.setMatrixAt(i, this.stompDummy.matrix);
      this.stompProgressAttr.setX(i, u);
    }
    this.stompInstanced.visible = anyStomp;
    if (anyStomp) {
      this.stompInstanced.instanceMatrix.needsUpdate = true;
      this.stompProgressAttr.needsUpdate = true;
    }

    // 12. Update Playdate 2.0 Prehistoric Dino Tambourine (elastic bloom, squash-jingle bounce & pulse ring!)
    if (this.tambourineActive) {
      this.tambourineClock += dt;
      if (this.tambourineBloomAge < 0.45) {
        this.tambourineBloomAge = Math.min(0.45, this.tambourineBloomAge + dt);
      }
      if (this.tambourineBounce > 0) {
        this.tambourineBounce = Math.max(0, this.tambourineBounce - dt * 2.6);
      }
      const bloom = Math.max(0.01, evaluateBloomScale(this.tambourineBloomAge));
      const hoverY = this.tambourineHeld ? 0 : Math.sin(this.tambourineClock * 2.8) * 0.022;
      const bounceWave = Math.sin(this.tambourineBounce * Math.PI * 2.2);
      const sy = Math.max(0.76, Math.min(1.26, 1 - this.tambourineBounce * 0.24));
      const sxz = 1 / Math.sqrt(sy);
      this.tambourineRoot.position.set(
        this.tambourinePos.x,
        this.tambourinePos.y + hoverY + this.tambourineBounce * 0.032,
        this.tambourinePos.z,
      );
      this.tambourineRoot.rotation.set(
        0.34 + bounceWave * 0.22,
        this.tambourineBaseYaw + Math.sin(this.tambourineClock * 1.4) * 0.12,
        bounceWave * 0.18,
        'YXZ',
      );
      if (this.tambourineMesh) {
        this.tambourineMesh.scale.set(bloom * sxz * 0.88, bloom * sy * 0.88, bloom * sxz * 0.88);
      }
      if (this.tambourineRippleAge < 0.58) {
        this.tambourineRippleAge = Math.min(0.58, this.tambourineRippleAge + dt);
        const u = this.tambourineRippleAge / 0.58;
        this.tambourineRippleMat.uniforms.uProgress.value = u;
        this.tambourineRippleMesh.visible = u < 0.99;
      } else if (this.tambourineRippleMesh.visible) {
        this.tambourineRippleMesh.visible = false;
      }
    }
  }

  // ---- Baby T-Rex Dino Tug-of-War Rope ----

  public startTugInvite(worldPos: THREE.Vector3, floorY: number): void {
    const wasInactive = !this.tugSim.isActive();
    this.tugBuddyEligible = false;
    this.tugSim.startPlayerInvite(worldPos, floorY);
    if (wasInactive) this.tugBloomAge = 0;
  }

  public updateTugPlayerAnchor(worldPos: THREE.Vector3, floorY: number): void {
    this.tugSim.setPlayerAnchor(worldPos, floorY);
  }

  public placeTugOnFloor(
    worldPos: THREE.Vector3,
    floorY: number,
    yaw = 0,
    allowPlaydateBuddyTug = false,
  ): void {
    const wasInactive = !this.tugSim.isActive();
    this.tugBuddyEligible = allowPlaydateBuddyTug;
    this.tugSim.placeOnFloor(worldPos, floorY, yaw);
    if (wasInactive) this.tugBloomAge = 0;
  }

  public startTugPlayerPull(rexMouth: THREE.Vector3): void {
    this.tugBuddyEligible = false;
    this.tugSim.startPlayerTug(rexMouth);
  }

  public startTugBuddyPull(
    rexMouth: THREE.Vector3,
    buddyMouth: THREE.Vector3,
    buddySpecies: SpeciesId,
    durationSec = 4.0,
  ): void {
    this.tugBuddyEligible = false;
    this.tugSim.startBuddyTug(rexMouth, buddyMouth, buddySpecies, durationSec);
  }

  public startTugRexCarry(rexMouth: THREE.Vector3): void {
    this.tugBuddyEligible = false;
    this.tugSim.startRexCarry(rexMouth);
  }

  public releaseTugPlayer(floorY: number, dropYaw = 0): 'rex_tumble_win' | 'dropped' | 'none' {
    const res = this.tugSim.releasePlayerHold(floorY, dropYaw);
    // Allow at most one autonomous Playdate Dino-vs-Dino tug if the player drops the rope cleanly on the floor
    this.tugBuddyEligible = res === 'dropped';
    return res;
  }

  public hideTugRope(): void {
    this.tugSim.reset();
    this.tugPropRoot.visible = false;
    this.tugLiveGroup.visible = false;
    this.tugFloorHighlighted = false;
    this.tugBuddyEligible = false;
  }

  public isTugBuddyEligible(): boolean {
    return this.tugBuddyEligible && this.tugSim.mode === 'floor_rest';
  }

  public getTugFloorPosition(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.tugSim.floorPos.x, this.tugSim.floorPos.y, this.tugSim.floorPos.z);
  }

  public getTugRopeMode(): TugRopeMode {
    return this.tugSim.mode;
  }

  public isTugRopeActive(): boolean {
    return this.tugSim.isActive();
  }

  public getTugTension01(): number {
    return this.tugSim.tension01;
  }

  public getTugPullMeter01(): number {
    return this.tugSim.pullMeter01;
  }

  public getTugBuddySpecies(): SpeciesId | null {
    return this.tugSim.buddySpecies;
  }

  public setFloorTugRopeHighlighted(highlighted: boolean): void {
    this.tugFloorHighlighted = highlighted;
  }

  public hitTestFloorTugRope(ray: THREE.Ray, radius = 0.2): boolean {
    if (this.tugSim.mode !== 'floor_rest' && this.tugSim.mode !== 'tug_buddy') return false;
    const cx =
      this.tugSim.mode === 'floor_rest'
        ? this.tugSim.floorPos.x
        : (this.tugSim.endA.x + this.tugSim.endB.x) * 0.5;
    const cy =
      this.tugSim.mode === 'floor_rest'
        ? this.tugSim.floorPos.y + 0.04
        : (this.tugSim.endA.y + this.tugSim.endB.y) * 0.5;
    const cz =
      this.tugSim.mode === 'floor_rest'
        ? this.tugSim.floorPos.z
        : (this.tugSim.endA.z + this.tugSim.endB.z) * 0.5;
    this.tugScratchSphere.center.set(cx, cy, cz);
    this.tugScratchSphere.radius = radius;
    return ray.intersectsSphere(this.tugScratchSphere);
  }

  public getTugRopeStimulus(): TugRopeStimulus | null {
    // Resting floor ropes stay visible for player re-grab without re-triggering Rex chase/pickup loops!
    if (!this.tugSim.isActive() || this.tugSim.mode === 'floor_rest') return null;
    this.scratchTugStim.active = true;
    this.scratchTugStim.mode = this.tugSim.mode as TugRopeStimulus['mode'];
    this.scratchTugStim.x = this.tugSim.endA.x;
    this.scratchTugStim.y = this.tugSim.endA.y;
    this.scratchTugStim.z = this.tugSim.endA.z;
    this.scratchTugStim.playerEndX = this.tugSim.endB.x;
    this.scratchTugStim.playerEndY = this.tugSim.endB.y;
    this.scratchTugStim.playerEndZ = this.tugSim.endB.z;
    this.scratchTugStim.tension01 = this.tugSim.tension01;
    this.scratchTugStim.liftFactor01 = this.tugSim.liftFactor01;
    this.scratchTugStim.isBuddyTug = this.tugSim.mode === 'tug_buddy';
    return this.scratchTugStim;
  }

  /**
   * Advances the Tug-of-War Rope simulation and updates either the sculpted resting/carried prop
   * or the live zero-GC 14-segment Bishop-frame braided catenary cord & twin knot caps!
   */
  public updateTugRope(
    dt: number,
    floorY: number,
    rexMouth: THREE.Vector3 | null,
    rexYaw: number,
    buddyMouth: THREE.Vector3 | null,
  ): TugRopeEvent[] {
    if (!this.tugSim.isActive()) {
      this.tugPropRoot.visible = false;
      this.tugLiveGroup.visible = false;
      return [];
    }
    if (this.tugBloomAge < 0.42) {
      this.tugBloomAge = Math.min(0.42, this.tugBloomAge + dt);
    }
    const bloom = Math.max(0.01, evaluateBloomScale(this.tugBloomAge));
    const events = this.tugSim.update(dt, floorY, rexMouth, buddyMouth);

    if (this.tugSim.mode === 'floor_rest' || this.tugSim.mode === 'carried_rex') {
      this.tugLiveGroup.visible = false;
      this.tugPropRoot.visible = true;
      const highlightMul = this.tugSim.mode === 'floor_rest' && this.tugFloorHighlighted ? 1.14 : 1.0;
      this.tugPropRoot.scale.setScalar(bloom * highlightMul);
      if (this.tugSim.mode === 'floor_rest') {
        this.tugPropRoot.position.set(this.tugSim.floorPos.x, this.tugSim.floorPos.y, this.tugSim.floorPos.z);
        this.tugPropRoot.rotation.set(0, this.tugSim.floorYaw, 0);
      } else if (rexMouth) {
        // Carried sideways in Rex's jaws so both chunky knotted tassels stick out adorably!
        this.tugPropRoot.position.copy(rexMouth);
        this.tugPropRoot.rotation.set(0.12, rexYaw, 0.08, 'YXZ');
      }
      return events;
    }

    // Live catenary / taut braided cord rendering for held_invite, tug_player, and tug_buddy!
    this.tugPropRoot.visible = false;
    this.tugLiveGroup.visible = true;
    sampleTugRopeCurve(
      this.tugSim.endA,
      this.tugSim.endB,
      this.tugSim.tension01,
      floorY,
      this.tugSim.twangPhase,
      this.tugSim.twangAmp,
      this.tugCurveFlat,
      TUG_CURVE_SEGMENTS,
    );
    this.rebuildLiveTugTube(bloom);
    return events;
  }

  private rebuildLiveTugTube(bloom: number): void {
    const radialSegs = 6;
    const ringCount = TUG_CURVE_SEGMENTS + 1;
    // Slight volume-preserving thinning when pulled super taut!
    const radius = 0.0108 * (1 - this.tugSim.tension01 * 0.16) * bloom;
    const posArr = this.tugTubePosAttr.array as Float32Array;
    const flat = this.tugCurveFlat;

    // Initial Bishop frame tangent & normal
    this.tugScratchP0.set(flat[0], flat[1], flat[2]);
    this.tugScratchP1.set(flat[3], flat[4], flat[5]);
    this.tugScratchPrevTang.subVectors(this.tugScratchP1, this.tugScratchP0);
    if (this.tugScratchPrevTang.lengthSq() < 1e-8) {
      this.tugScratchPrevTang.set(0, 1, 0);
    } else {
      this.tugScratchPrevTang.normalize();
    }
    if (Math.abs(this.tugScratchPrevTang.y) < 0.9) {
      this.tugScratchNorm.set(0, 1, 0).cross(this.tugScratchPrevTang).normalize();
    } else {
      this.tugScratchNorm.set(1, 0, 0).cross(this.tugScratchPrevTang).normalize();
    }

    for (let i = 0; i < ringCount; i++) {
      const bi = i * 3;
      const cx = flat[bi];
      const cy = flat[bi + 1];
      const cz = flat[bi + 2];

      if (i === 0) {
        this.tugScratchTang.set(flat[3] - cx, flat[4] - cy, flat[5] - cz);
      } else if (i === ringCount - 1) {
        const pi = (i - 1) * 3;
        this.tugScratchTang.set(cx - flat[pi], cy - flat[pi + 1], cz - flat[pi + 2]);
      } else {
        const pi = (i - 1) * 3;
        const ni = (i + 1) * 3;
        this.tugScratchTang.set(
          flat[ni] - flat[pi],
          flat[ni + 1] - flat[pi + 1],
          flat[ni + 2] - flat[pi + 2],
        );
      }
      if (this.tugScratchTang.lengthSq() < 1e-8) {
        this.tugScratchTang.copy(this.tugScratchPrevTang);
      } else {
        this.tugScratchTang.normalize();
      }

      if (i > 0) {
        this.tugScratchQuat.setFromUnitVectors(this.tugScratchPrevTang, this.tugScratchTang);
        this.tugScratchNorm.applyQuaternion(this.tugScratchQuat);
        const dot = this.tugScratchNorm.dot(this.tugScratchTang);
        this.tugScratchNorm.addScaledVector(this.tugScratchTang, -dot);
        if (this.tugScratchNorm.lengthSq() > 1e-8) {
          this.tugScratchNorm.normalize();
        }
        this.tugScratchPrevTang.copy(this.tugScratchTang);
      }
      this.tugScratchBinorm.crossVectors(this.tugScratchTang, this.tugScratchNorm).normalize();

      for (let s = 0; s < radialSegs; s++) {
        const ang = (s / radialSegs) * Math.PI * 2;
        const ca = Math.cos(ang) * radius;
        const sa = Math.sin(ang) * radius;
        const vi = (i * radialSegs + s) * 3;
        posArr[vi] = cx + this.tugScratchNorm.x * ca + this.tugScratchBinorm.x * sa;
        posArr[vi + 1] = cy + this.tugScratchNorm.y * ca + this.tugScratchBinorm.y * sa;
        posArr[vi + 2] = cz + this.tugScratchNorm.z * ca + this.tugScratchBinorm.z * sa;
      }
    }
    this.tugTubePosAttr.needsUpdate = true;
    this.tugTubeGeo.computeVertexNormals();

    // Orient both sculpted monkey-fist knot caps cleanly outward from the rope ends!
    if (this.tugKnotA) {
      this.tugKnotA.position.set(flat[0], flat[1], flat[2]);
      this.tugScratchTang.set(flat[0] - flat[3], flat[1] - flat[4], flat[2] - flat[5]);
      if (this.tugScratchTang.lengthSq() > 1e-8) {
        this.tugScratchTang.normalize();
        this.tugKnotA.quaternion.setFromUnitVectors(this.tugScratchZAxis, this.tugScratchTang);
      }
      this.tugKnotA.scale.setScalar(bloom);
    }
    if (this.tugKnotB) {
      const li = (ringCount - 1) * 3;
      const pi = (ringCount - 2) * 3;
      this.tugKnotB.position.set(flat[li], flat[li + 1], flat[li + 2]);
      this.tugScratchTang.set(flat[li] - flat[pi], flat[li + 1] - flat[pi + 1], flat[li + 2] - flat[pi + 2]);
      if (this.tugScratchTang.lengthSq() > 1e-8) {
        this.tugScratchTang.normalize();
        this.tugKnotB.quaternion.setFromUnitVectors(this.tugScratchZAxis, this.tugScratchTang);
      }
      this.tugKnotB.scale.setScalar(bloom);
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
