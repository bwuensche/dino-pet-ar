import * as THREE from 'three';
import { createConfiguredGltfLoader } from './gltfLoaders.ts';
import {
  getLivingRoomAtmosphere,
  type LivingRoomAtmosphere,
  type LivingRoomController,
  type LivingRoomHotspotKind,
} from '../core/livingRoom.ts';
import { getSpeciesConfig, type SpeciesId } from '../core/species.ts';

export interface LivingRoomHotspotHit {
  kind: LivingRoomHotspotKind;
  variant: 'left' | 'right';
  worldPoint: THREE.Vector3;
}

const LIVING_ROOM_MODEL_URL = './assets/models/living_room.glb';
const DUST_MOTE_COUNT = 44;
const FAIRY_BULB_COUNT = 18;

const WINDOW_SKY_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const WINDOW_SKY_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uBreeze;
  uniform float uWinter;
  uniform float uNight;
  uniform float uCelestialY;
  uniform vec3 uSkyTop;
  uniform vec3 uSkyHorizon;
  uniform vec3 uHillsColor;
  uniform vec3 uCelestialColor;
  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float cloudShape(vec2 uv, float shift) {
    vec2 p = vec2(fract(uv.x + shift) * 2.4 - 1.2, uv.y);
    float d1 = length((p - vec2(-0.22, 0.72)) * vec2(1.0, 2.5));
    float d2 = length((p - vec2(0.02, 0.76)) * vec2(0.95, 2.2));
    float d3 = length((p - vec2(0.24, 0.72)) * vec2(1.1, 2.6));
    float c = 1.0 - smoothstep(0.16, 0.28, min(d1, min(d2, d3)));
    vec2 p2 = vec2(fract(uv.x + shift * 0.68 + 0.46) * 2.6 - 1.3, uv.y);
    float e1 = length((p2 - vec2(-0.14, 0.56)) * vec2(1.0, 2.7));
    float e2 = length((p2 - vec2(0.08, 0.59)) * vec2(1.0, 2.4));
    float c2 = 1.0 - smoothstep(0.13, 0.25, min(e1, e2));
    return clamp(c + c2 * 0.8, 0.0, 1.0);
  }

  void main() {
    vec2 uv = vUv;
    // Smooth sky gradient
    float grad = smoothstep(0.08, 0.96, uv.y);
    vec3 col = mix(uSkyHorizon, uSkyTop, grad);

    // Sun or Crescent Moon
    vec2 celPos = vec2(0.32, uCelestialY);
    vec2 dCel = (uv - celPos) * vec2(1.17, 1.0);
    float rCel = length(dCel);
    float halo = exp(-rCel * (uNight > 0.5 ? 6.5 : 4.2)) * (uNight > 0.5 ? 0.45 : 0.72);
    col += uCelestialColor * halo;

    float disc = 1.0 - smoothstep(0.085, 0.098, rCel);
    if (uNight > 0.2) {
      float bite = 1.0 - smoothstep(0.078, 0.092, length(dCel - vec2(0.044, 0.022)));
      float crescent = clamp(disc - bite * uNight, 0.0, 1.0);
      col = mix(col, uCelestialColor, crescent);
    } else {
      col = mix(col, uCelestialColor, disc);
    }

    // Twinkling stars at Cozy Night (strictly <= 0.8 Hz)
    if (uNight > 0.02 && uv.y > 0.28) {
      vec2 grid = floor(uv * vec2(18.0, 14.0));
      vec2 cell = fract(uv * vec2(18.0, 14.0)) - 0.5;
      float rnd = hash21(grid);
      if (rnd > 0.80) {
        float twinkle = 0.55 + 0.45 * sin(uTime * (1.8 + rnd * 2.2) + rnd * 19.0);
        float star = (1.0 - smoothstep(0.04, 0.14, length(cell))) * twinkle * uNight;
        col += vec3(1.0, 0.96, 0.84) * star;
      }
    }

    // Soft storybook drifting clouds
    float cloudShift = uTime * 0.018 + uBreeze * 0.08;
    float clouds = cloudShape(uv, cloudShift);
    vec3 cloudTint = mix(vec3(1.0, 0.98, 0.95), vec3(0.42, 0.48, 0.66), uNight);
    col = mix(col, cloudTint, clouds * (0.72 - uNight * 0.35));

    // Distant rolling storybook hills + pine silhouettes
    float hillFar = 0.24 + 0.055 * sin(uv.x * 5.2 + 0.6) + 0.025 * cos(uv.x * 11.0);
    float hillNear = 0.16 + 0.045 * sin(uv.x * 7.8 + 2.4) + 0.018 * sin(uv.x * 24.0);
    vec3 farCol = mix(uHillsColor, uSkyHorizon, 0.36);
    col = mix(col, farCol, 1.0 - smoothstep(hillFar - 0.008, hillFar + 0.008, uv.y));
    col = mix(col, uHillsColor, 1.0 - smoothstep(hillNear - 0.008, hillNear + 0.008, uv.y));

    // Gentle falling Winter snowflakes & frosted glass corner vignette!
    if (uWinter > 0.5) {
      float snowAcc = 0.0;
      for (int layer = 0; layer < 2; layer++) {
        float fl = float(layer);
        float scale = 11.0 + fl * 7.0;
        vec2 drift = vec2(-uTime * (0.12 + uBreeze * 0.28 + fl * 0.05), uTime * (0.34 + fl * 0.16));
        vec2 sp = uv * scale + drift;
        vec2 gid = floor(sp);
        vec2 fuv = fract(sp) - 0.5;
        float h = hash21(gid + fl * 31.7);
        if (h > 0.68) {
          vec2 jitter = vec2(sin(uTime * 1.4 + h * 12.0) * 0.18, (h - 0.8) * 0.3);
          float flake = 1.0 - smoothstep(0.06, 0.17, length(fuv - jitter));
          snowAcc += flake * (0.65 - fl * 0.2);
        }
      }
      col = mix(col, vec3(0.97, 0.99, 1.0), clamp(snowAcc, 0.0, 0.85));
      float cornerFrost = smoothstep(0.56, 0.92, length((uv - 0.5) * vec2(1.45, 1.35)));
      col = mix(col, vec3(0.88, 0.95, 1.0), cornerFrost * 0.32);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

const SUNBEAM_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SUNBEAM_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uTime;
  varying vec2 vUv;

  void main() {
    // Soft feathered shaft fading out smoothly at top window edge, floor end, and sides
    float sideFade = sin(vUv.x * 3.14159265);
    sideFade = sideFade * sideFade;
    float lengthFade = smoothstep(0.0, 0.18, vUv.y) * (1.0 - smoothstep(0.52, 1.0, vUv.y));
    float shimmer = 0.88 + 0.12 * sin(vUv.x * 9.0 + uTime * 0.7);
    float alpha = sideFade * lengthFade * shimmer * uOpacity;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

const DUST_VERT = /* glsl */ `
  attribute float aPhase;
  attribute float aSize;
  uniform float uTime;
  uniform float uBreeze;
  uniform float uPixelRatio;
  varying float vAlpha;

  void main() {
    vec3 pos = position;
    float t = uTime * 0.42 + aPhase * 6.2831;
    pos.x += sin(t * 0.9) * 0.09 + uBreeze * 0.22 * sin(t * 1.9);
    pos.y += cos(t * 0.7) * 0.08 + 0.04 * sin(t * 1.1);
    pos.z += sin(t * 0.6 + 1.4) * 0.09;
    vAlpha = 0.45 + 0.55 * sin(t * 1.3);
    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = aSize * uPixelRatio * (6.2 / max(1.0, -mvPos.z));
  }
`;

const DUST_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlpha;

  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    float soft = 1.0 - smoothstep(0.10, 0.50, d);
    gl_FragColor = vec4(uColor, soft * soft * vAlpha * uOpacity);
  }
`;

/**
 * Generates a warm sunlit living-room PMREM environment map (bright sunlit left window,
 * warm honey-oak floor bounce, soft cream ceiling, terracotta back-wall warmth) so dinos'
 * eyes, glossy scales, and wearables reflect the actual storybook living room!
 */
export function createWarmLivingRoomEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0xdfd6c7);

  // Bright warm sunlit window light panel on -X
  const winPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(3.6, 3.0),
    new THREE.MeshBasicMaterial({ color: 0xfff4da, side: THREE.DoubleSide }),
  );
  winPanel.position.set(-4.0, 1.8, -0.4);
  winPanel.rotation.y = Math.PI * 0.5;
  envScene.add(winPanel);

  // Soft warm amber corner lamp accent panel at back-left
  const lampPanel = new THREE.Mesh(
    new THREE.SphereGeometry(0.95, 12, 10),
    new THREE.MeshBasicMaterial({ color: 0xffd59c }),
  );
  lampPanel.position.set(-2.6, 2.4, -2.6);
  envScene.add(lampPanel);

  // Warm honey-oak floor bounce
  const floorBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(10, 10),
    new THREE.MeshBasicMaterial({ color: 0xc29263, side: THREE.DoubleSide }),
  );
  floorBounce.position.set(0, -2.2, 0);
  floorBounce.rotation.x = -Math.PI * 0.5;
  envScene.add(floorBounce);

  // Soft cream ceiling fill
  const ceilFill = new THREE.Mesh(
    new THREE.PlaneGeometry(10, 10),
    new THREE.MeshBasicMaterial({ color: 0xf7f1e6, side: THREE.DoubleSide }),
  );
  ceilFill.position.set(0, 4.2, 0);
  ceilFill.rotation.x = Math.PI * 0.5;
  envScene.add(ceilFill);

  // Cozy terracotta back wall bounce + cool sky fill on right
  const backBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 5),
    new THREE.MeshBasicMaterial({ color: 0xd0a28c, side: THREE.DoubleSide }),
  );
  backBounce.position.set(0, 1.0, -4.4);
  envScene.add(backBounce);

  const rightSkyFill = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 4),
    new THREE.MeshBasicMaterial({ color: 0xd9e8f0, side: THREE.DoubleSide }),
  );
  rightSkyFill.position.set(4.4, 1.6, 0.5);
  rightSkyFill.rotation.y = -Math.PI * 0.5;
  envScene.add(rightSkyFill);

  const tex = pmrem.fromScene(envScene, 0.045).texture;
  pmrem.dispose();
  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
  });
  return tex;
}

/**
 * Runtime renderer for the Cycles-baked Pixar/Ghibli 3D Living Room (`living_room.glb`),
 * Time-of-Day atmosphere (window vista, volumetric sunbeams, dust motes, fairy lights,
 * floor lamp warmth), dynamic dino portrait frames, and interactive Easter Eggs.
 */
export class LivingRoomActor {
  public readonly root = new THREE.Group();

  private loaded = false;
  private loadingPromise: Promise<void> | null = null;
  private onLoadedCallback: (() => void) | null = null;

  // Loaded named interactive meshes
  private lampShadeObj: THREE.Object3D | null = null;
  private lampShadeMat: THREE.MeshStandardMaterial | null = null;
  private curtainLObj: THREE.Object3D | null = null;
  private curtainRObj: THREE.Object3D | null = null;
  private plantFoliageObj: THREE.Object3D | null = null;
  private pillowLObj: THREE.Object3D | null = null;
  private pillowRObj: THREE.Object3D | null = null;
  private frameLObj: THREE.Object3D | null = null;
  private frameRObj: THREE.Object3D | null = null;
  private portraitLMesh: THREE.Mesh | null = null;
  private portraitRMesh: THREE.Mesh | null = null;
  private toyBasketObj: THREE.Object3D | null = null;
  private wallClockObj: THREE.Object3D | null = null;
  private clockPendulumObj: THREE.Object3D | null = null;
  private winterDecorObj: THREE.Object3D | null = null;

  // Rest transforms captured right after GLB load (zero drift!)
  private readonly restRotations = new Map<THREE.Object3D, THREE.Euler>();
  private readonly restPositions = new Map<THREE.Object3D, THREE.Vector3>();
  private readonly restScales = new Map<THREE.Object3D, THREE.Vector3>();

  // Raycast interactive meshes + lookup metadata
  private readonly interactiveMeshes: THREE.Object3D[] = [];
  private readonly hotspotLookup = new Map<
    THREE.Object3D,
    { kind: LivingRoomHotspotKind; variant: 'left' | 'right' }
  >();

  // Custom atmospheric effects (zero transmission, minimal draw calls!)
  private readonly windowSkyUniforms: {
    uTime: { value: number };
    uBreeze: { value: number };
    uWinter: { value: number };
    uNight: { value: number };
    uCelestialY: { value: number };
    uSkyTop: { value: THREE.Color };
    uSkyHorizon: { value: THREE.Color };
    uHillsColor: { value: THREE.Color };
    uCelestialColor: { value: THREE.Color };
  };
  private readonly sunbeamUniforms: {
    uColor: { value: THREE.Color };
    uOpacity: { value: number };
    uTime: { value: number };
  };
  private readonly dustUniforms: {
    uTime: { value: number };
    uBreeze: { value: number };
    uPixelRatio: { value: number };
    uColor: { value: THREE.Color };
    uOpacity: { value: number };
  };

  private readonly windowSkyMesh: THREE.Mesh;
  private readonly sunbeamGroup = new THREE.Group();
  private readonly dustPoints: THREE.Points;
  private readonly lampLight: THREE.PointLight;
  private readonly lampHaloMesh: THREE.Mesh;
  private readonly lampHaloMat: THREE.MeshBasicMaterial;
  private readonly fairyGroup = new THREE.Group();
  private readonly frameOutput: {
    bgColor: THREE.Color;
    envIntensity: number;
    targetAtmosphere: LivingRoomAtmosphere;
  };
  private readonly fairyBulbInst: THREE.InstancedMesh;
  private readonly fairyBulbMat: THREE.MeshBasicMaterial;
  private readonly fairyBasePositions: THREE.Vector3[] = [];
  private readonly fairyTempMatrix = new THREE.Matrix4();
  private readonly fairyTempPos = new THREE.Vector3();
  private readonly fairyTempQuat = new THREE.Quaternion();
  private readonly fairyTempScale = new THREE.Vector3();

  // Dynamic Portrait Texture Cache
  private readonly textureLoader = new THREE.TextureLoader();
  private readonly portraitTextureCache = new Map<string, THREE.Texture>();
  private currentPortraitKeyL = '';
  private currentPortraitKeyR = '';
  private customPhotoTexture: THREE.Texture | null = null;

  // Smooth color interpolation scratch colors (zero per-frame GC!)
  private readonly curSkyTop = new THREE.Color(0x6cb8eb);
  private readonly curSkyHorizon = new THREE.Color(0xeaf6fb);
  private readonly curHills = new THREE.Color(0x7eb078);
  private readonly curCelestial = new THREE.Color(0xfff9dd);
  private readonly curSunbeam = new THREE.Color(0xfff3cf);
  private readonly curBgColor = new THREE.Color(0xdbe8e6);
  private readonly targetColorScratch = new THREE.Color();
  private readonly scratchHitPoint = new THREE.Vector3();

  private currentEnvIntensity = 0.5;
  private currentSunbeamOpacity = 0.3;
  private currentDustOpacity = 0.65;
  private currentFairyGlow = 0;
  private currentLampPointIntensity = 0.35;
  private currentCelestialY = 0.68;

  constructor() {
    this.root.name = 'pixar_living_room_diorama';

    // 1. Animated Window Sky & Storybook Vista Plane (recessed cleanly inside left window frame)
    this.windowSkyUniforms = {
      uTime: { value: 0 },
      uBreeze: { value: 0 },
      uWinter: { value: 0 },
      uNight: { value: 0 },
      uCelestialY: { value: 0.68 },
      uSkyTop: { value: this.curSkyTop },
      uSkyHorizon: { value: this.curSkyHorizon },
      uHillsColor: { value: this.curHills },
      uCelestialColor: { value: this.curCelestial },
    };
    const skyMat = new THREE.ShaderMaterial({
      vertexShader: WINDOW_SKY_VERT,
      fragmentShader: WINDOW_SKY_FRAG,
      uniforms: this.windowSkyUniforms,
      depthWrite: true,
    });
    this.windowSkyMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.22, 1.04), skyMat);
    this.windowSkyMesh.name = 'room_window_vista';
    this.windowSkyMesh.rotation.y = Math.PI * 0.5;
    this.windowSkyMesh.position.set(-2.33, 1.44, -0.35);
    this.root.add(this.windowSkyMesh);
    this.registerHotspotObject(this.windowSkyMesh, 'window', 'left');

    // 2. Volumetric Sunbeam Shafts pouring diagonally from the sunlit left window onto the rug!
    this.sunbeamUniforms = {
      uColor: { value: this.curSunbeam },
      uOpacity: { value: 0.28 },
      uTime: { value: 0 },
    };
    const sunbeamMat = new THREE.ShaderMaterial({
      vertexShader: SUNBEAM_VERT,
      fragmentShader: SUNBEAM_FRAG,
      uniforms: this.sunbeamUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const shaftSpecs = [
      { pos: [-1.36, 0.96, -0.52], rotY: 0.1, rotZ: -0.96, w: 0.66, h: 2.35 },
      { pos: [-1.3, 0.94, -0.2], rotY: -0.1, rotZ: -0.98, w: 0.62, h: 2.35 },
      { pos: [-1.4, 0.98, -0.36], rotY: 0.34, rotZ: -0.94, w: 0.56, h: 2.2 },
    ];
    for (const spec of shaftSpecs) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(spec.w, spec.h), sunbeamMat);
      m.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
      m.rotation.set(0, spec.rotY, spec.rotZ);
      m.renderOrder = 2;
      this.sunbeamGroup.add(m);
    }
    this.root.add(this.sunbeamGroup);

    // 3. Floating Golden Dust Motes drifting lazily through the window light cone
    const dustGeo = new THREE.BufferGeometry();
    const dustPos = new Float32Array(DUST_MOTE_COUNT * 3);
    const dustPhase = new Float32Array(DUST_MOTE_COUNT);
    const dustSize = new Float32Array(DUST_MOTE_COUNT);
    for (let i = 0; i < DUST_MOTE_COUNT; i++) {
      // Deterministic golden-ratio scatter inside sunlit left-to-center volume
      const f1 = (i * 0.6180339887) % 1;
      const f2 = (i * 0.3819660113 + 0.17) % 1;
      const f3 = (i * 0.7548776662 + 0.31) % 1;
      dustPos[i * 3 + 0] = -2.02 + f1 * 2.55;
      dustPos[i * 3 + 1] = 0.22 + f2 * 1.52;
      dustPos[i * 3 + 2] = -1.25 + f3 * 1.95;
      dustPhase[i] = f1;
      dustSize[i] = 2.8 + f3 * 4.2;
    }
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    dustGeo.setAttribute('aPhase', new THREE.BufferAttribute(dustPhase, 1));
    dustGeo.setAttribute('aSize', new THREE.BufferAttribute(dustSize, 1));
    this.dustUniforms = {
      uTime: { value: 0 },
      uBreeze: { value: 0 },
      uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio, 2) : 1 },
      uColor: { value: new THREE.Color(0xfff4d4) },
      uOpacity: { value: 0.62 },
    };
    const dustMat = new THREE.ShaderMaterial({
      vertexShader: DUST_VERT,
      fragmentShader: DUST_FRAG,
      uniforms: this.dustUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.dustPoints = new THREE.Points(dustGeo, dustMat);
    this.dustPoints.renderOrder = 3;
    this.root.add(this.dustPoints);

    // 4. Warm Arched Floor Lamp Point Light + Soft Additive Glow Halo inside shade
    // Shade top mount in Blender (-1.48, +1.48, 1.78) -> Three.js (-1.48, 1.78, -1.48)
    this.lampLight = new THREE.PointLight(0xffca7a, 0.35, 4.8, 1.55);
    this.lampLight.position.set(-1.48, 1.58, -1.48);
    this.lampLight.castShadow = false;
    this.root.add(this.lampLight);

    this.lampHaloMat = new THREE.MeshBasicMaterial({
      color: 0xffd28a,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.lampHaloMesh = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), this.lampHaloMat);
    this.lampHaloMesh.position.set(-1.48, 1.6, -1.48);
    this.lampHaloMesh.renderOrder = 2;
    this.root.add(this.lampHaloMesh);

    // 5. Warm Fairy String Lights draped gracefully above the window and floating wall shelf!
    const fairyCordMat = new THREE.MeshBasicMaterial({ color: 0x5c4a3c });
    // Segment A: along left window top (z from -1.04 to +0.34, y ~ 2.02)
    // Segment B: along back wall above shelf (x from -0.82 to +0.82, y ~ 1.98)
    const bulbGeo = new THREE.SphereGeometry(0.018, 8, 6);
    this.fairyBulbMat = new THREE.MeshBasicMaterial({
      color: 0xffe49e,
      transparent: true,
      opacity: 0.0,
    });
    this.fairyBulbInst = new THREE.InstancedMesh(bulbGeo, this.fairyBulbMat, FAIRY_BULB_COUNT);
    this.fairyBulbInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const cordPtsA: THREE.Vector3[] = [];
    for (let i = 0; i < 9; i++) {
      const u = i / 8;
      const z = -1.02 + u * 1.34;
      const sag = Math.sin(u * Math.PI * 2) * Math.sin(u * Math.PI * 2) * 0.075;
      const p = new THREE.Vector3(-2.09, 2.02 - sag, z);
      cordPtsA.push(p);
      this.fairyBasePositions.push(p.clone());
    }
    const cordPtsB: THREE.Vector3[] = [];
    for (let i = 0; i < 9; i++) {
      const u = i / 8;
      const x = -0.78 + u * 1.56;
      const sag = Math.sin(u * Math.PI) * 0.11;
      const p = new THREE.Vector3(x, 1.96 - sag, -2.14);
      cordPtsB.push(p);
      this.fairyBasePositions.push(p.clone());
    }

    const tubeA = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cordPtsA), 20, 0.004, 5, false),
      fairyCordMat,
    );
    const tubeB = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cordPtsB), 20, 0.004, 5, false),
      fairyCordMat,
    );
    this.fairyGroup.add(tubeA, tubeB, this.fairyBulbInst);
    this.root.add(this.fairyGroup);
    this.frameOutput = {
      bgColor: this.curBgColor,
      envIntensity: this.currentEnvIntensity,
      targetAtmosphere: getLivingRoomAtmosphere('morning', false, false),
    };
  }

  public isLoaded(): boolean {
    return this.loaded;
  }

  public setOnLoaded(cb: () => void): void {
    this.onLoadedCallback = cb;
    if (this.loaded) cb();
  }

  /** Lazy-loads `living_room.glb` only when 3D Living Room mode is active (zero AR overhead!). */
  public ensureLoaded(): Promise<void> {
    if (this.loaded) return Promise.resolve();
    if (this.loadingPromise) return this.loadingPromise;

    const loader = createConfiguredGltfLoader();
    const pending = loader
      .loadAsync(LIVING_ROOM_MODEL_URL)
      .then((gltf) => {
        const scene = gltf.scene;
        scene.name = 'living_room_glb_root';

        scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.receiveShadow = true;
            // Architecture floor/walls receive shadows cleanly; props & furniture also cast soft shadows
            obj.castShadow = obj.name !== 'room_portrait_L' && obj.name !== 'room_portrait_R';
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const m of mats) {
              if (m instanceof THREE.MeshStandardMaterial) {
                m.envMapIntensity = 0.85;
              }
            }
          }
        });

        this.lampShadeObj = scene.getObjectByName('room_lamp_shade') ?? null;
        this.curtainLObj = scene.getObjectByName('room_curtain_L') ?? null;
        this.curtainRObj = scene.getObjectByName('room_curtain_R') ?? null;
        this.plantFoliageObj = scene.getObjectByName('room_plant_foliage') ?? null;
        this.pillowLObj = scene.getObjectByName('room_pillow_L') ?? null;
        this.pillowRObj = scene.getObjectByName('room_pillow_R') ?? null;
        this.frameLObj = scene.getObjectByName('room_frame_L') ?? null;
        this.frameRObj = scene.getObjectByName('room_frame_R') ?? null;
        this.portraitLMesh = (scene.getObjectByName('room_portrait_L') as THREE.Mesh | undefined) ?? null;
        this.portraitRMesh = (scene.getObjectByName('room_portrait_R') as THREE.Mesh | undefined) ?? null;
        this.toyBasketObj = scene.getObjectByName('room_toy_basket') ?? null;
        this.wallClockObj = scene.getObjectByName('room_wall_clock') ?? null;
        this.clockPendulumObj = scene.getObjectByName('room_clock_pendulum') ?? null;
        this.winterDecorObj = scene.getObjectByName('room_winter_decor') ?? null;

        // Capture rest transforms for clean additive spring animations
        for (const obj of [
          this.lampShadeObj,
          this.curtainLObj,
          this.curtainRObj,
          this.plantFoliageObj,
          this.pillowLObj,
          this.pillowRObj,
          this.frameLObj,
          this.frameRObj,
          this.toyBasketObj,
          this.wallClockObj,
          this.clockPendulumObj,
        ]) {
          if (obj) {
            this.restRotations.set(obj, obj.rotation.clone());
            this.restPositions.set(obj, obj.position.clone());
            this.restScales.set(obj, obj.scale.clone());
          }
        }

        // Capture dedicated emissive material on the floor lamp shade
        if (this.lampShadeObj) {
          this.lampShadeObj.traverse((child) => {
            if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshStandardMaterial) {
              this.lampShadeMat = child.material;
              this.lampShadeMat.emissive.setHex(0xffb95e);
              this.lampShadeMat.emissiveIntensity = 0.25;
            }
          });
        }

        // Register interactive Easter-Egg raycast hotspots
        if (this.lampShadeObj) this.registerHotspotObject(this.lampShadeObj, 'lamp', 'left');
        if (this.curtainLObj) this.registerHotspotObject(this.curtainLObj, 'window', 'left');
        if (this.curtainRObj) this.registerHotspotObject(this.curtainRObj, 'window', 'right');
        if (this.plantFoliageObj) this.registerHotspotObject(this.plantFoliageObj, 'plant', 'right');
        if (this.pillowLObj) this.registerHotspotObject(this.pillowLObj, 'cushion', 'left');
        if (this.pillowRObj) this.registerHotspotObject(this.pillowRObj, 'cushion', 'right');
        if (this.frameLObj) this.registerHotspotObject(this.frameLObj, 'portrait_frame', 'left');
        if (this.frameRObj) this.registerHotspotObject(this.frameRObj, 'portrait_frame', 'right');
        if (this.toyBasketObj) this.registerHotspotObject(this.toyBasketObj, 'toy_basket', 'right');
        if (this.wallClockObj) this.registerHotspotObject(this.wallClockObj, 'wall_clock', 'right');
        if (this.clockPendulumObj) this.registerHotspotObject(this.clockPendulumObj, 'wall_clock', 'right');

        this.root.add(scene);
        this.loaded = true;

        // Re-apply pending portraits immediately upon load
        if (this.currentPortraitKeyL) {
          const kL = this.currentPortraitKeyL;
          const kR = this.currentPortraitKeyR;
          this.currentPortraitKeyL = '';
          this.currentPortraitKeyR = '';
          this.applyPortraitsByKey(kL, kR);
        }

        this.onLoadedCallback?.();
      })
      .catch((err: unknown) => {
        console.warn('[LivingRoomActor] Failed to load living_room.glb — keeping fallback room.', err);
        this.loadingPromise = null;
      });

    this.loadingPromise = pending;
    return pending;
  }

  /** Updates the 2 framed oak wall pictures with the player's hatched dinos (or latest Save Photo snapshot!). */
  public setPortraitSpecies(leadSpeciesId: SpeciesId, buddySpeciesId: SpeciesId): void {
    const leftKey = getSpeciesConfig(leadSpeciesId).portraitPath;
    const rightKey = this.customPhotoTexture
      ? '__custom_photo__'
      : getSpeciesConfig(buddySpeciesId).portraitPath;
    this.applyPortraitsByKey(leftKey, rightKey);
  }

  /** Displays a player-captured living-room photo snapshot right inside the right-hand oak gallery frame! */
  public setCapturedPhotoSnapshot(dataUrl: string): void {
    this.textureLoader.load(dataUrl, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.flipY = false;
      tex.center.set(0.5, 0.5);
      // Center-crop landscape photos cleanly to square frame aspect
      const img = tex.image as HTMLImageElement | undefined;
      if (img && img.width > 0 && img.height > 0) {
        const aspect = img.width / img.height;
        if (aspect > 1) {
          tex.repeat.set(1 / aspect, 1);
        } else {
          tex.repeat.set(1, aspect);
        }
      }
      if (this.customPhotoTexture) this.customPhotoTexture.dispose();
      this.customPhotoTexture = tex;
      this.currentPortraitKeyR = '__custom_photo__';
      this.assignTextureToMesh(this.portraitRMesh, tex);
    });
  }

  private applyPortraitsByKey(leftKey: string, rightKey: string): void {
    if (leftKey !== this.currentPortraitKeyL) {
      this.currentPortraitKeyL = leftKey;
      this.loadAndAssignPortrait(this.portraitLMesh, leftKey);
    }
    if (rightKey !== this.currentPortraitKeyR) {
      this.currentPortraitKeyR = rightKey;
      if (rightKey === '__custom_photo__' && this.customPhotoTexture) {
        this.assignTextureToMesh(this.portraitRMesh, this.customPhotoTexture);
      } else {
        this.loadAndAssignPortrait(this.portraitRMesh, rightKey);
      }
    }
  }

  private loadAndAssignPortrait(mesh: THREE.Mesh | null, url: string): void {
    if (!mesh || !url || url === '__custom_photo__') return;
    const cached = this.portraitTextureCache.get(url);
    if (cached) {
      this.assignTextureToMesh(mesh, cached);
      return;
    }
    this.textureLoader.load(url, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.flipY = false;
      tex.anisotropy = 4;
      this.portraitTextureCache.set(url, tex);
      this.assignTextureToMesh(mesh, tex);
    });
  }

  private assignTextureToMesh(mesh: THREE.Mesh | null, tex: THREE.Texture): void {
    if (!mesh) return;
    const mat = mesh.material;
    if (mat instanceof THREE.MeshStandardMaterial) {
      mat.map = tex;
      mat.color.setHex(0xffffff);
      mat.roughness = 0.48;
      mat.needsUpdate = true;
    }
  }

  /** Raycasts interactive Easter-Egg props inside the 3D Living Room (lamp, window, plant, pillows, frames, basket, clock). */
  public hitTestHotspot(raycaster: THREE.Raycaster): LivingRoomHotspotHit | null {
    if (!this.root.visible || this.interactiveMeshes.length === 0) return null;
    const hits = raycaster.intersectObjects(this.interactiveMeshes, false);
    if (hits.length === 0) return null;
    const top = hits[0];
    const meta = this.hotspotLookup.get(top.object);
    if (!meta) return null;
    this.scratchHitPoint.copy(top.point);
    return { kind: meta.kind, variant: meta.variant, worldPoint: this.scratchHitPoint };
  }

  /**
   * Per-frame zero-GC update of Time-of-Day window sky, sunbeams, dust motes, fairy lights,
   * floor lamp warmth, and elastic Easter-Egg animations. Returns the smoothed backdrop color & env intensity.
   */
  public update(
    dt: number,
    elapsedSec: number,
    controller: LivingRoomController,
    winter: boolean,
  ): { bgColor: THREE.Color; envIntensity: number; targetAtmosphere: LivingRoomAtmosphere } {
    const safeDt = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0.016;
    const atmo = getLivingRoomAtmosphere(controller.timeOfDay, controller.lampOn, winter);
    const blend = 1 - Math.exp(-safeDt * 4.2);

    // Smoothly blend sky, backdrop, sunbeam & lighting accents
    this.targetColorScratch.setHex(atmo.skyTopHex);
    this.curSkyTop.lerp(this.targetColorScratch, blend);
    this.targetColorScratch.setHex(atmo.skyHorizonHex);
    this.curSkyHorizon.lerp(this.targetColorScratch, blend);
    this.targetColorScratch.setHex(atmo.skyHillsHex);
    this.curHills.lerp(this.targetColorScratch, blend);
    this.targetColorScratch.setHex(atmo.celestialHex);
    this.curCelestial.lerp(this.targetColorScratch, blend);
    this.targetColorScratch.setHex(atmo.sunbeamHex);
    this.curSunbeam.lerp(this.targetColorScratch, blend);
    this.targetColorScratch.setHex(atmo.bgColorHex);
    this.curBgColor.lerp(this.targetColorScratch, blend);

    this.currentEnvIntensity += (atmo.envIntensity - this.currentEnvIntensity) * blend;
    this.currentSunbeamOpacity += (atmo.sunbeamOpacity - this.currentSunbeamOpacity) * blend;
    this.currentDustOpacity += (atmo.dustOpacity - this.currentDustOpacity) * blend;
    this.currentFairyGlow += (atmo.fairyGlow - this.currentFairyGlow) * blend;
    this.currentLampPointIntensity += (atmo.lampPointIntensity - this.currentLampPointIntensity) * blend;
    this.currentCelestialY += (atmo.celestialElevation - this.currentCelestialY) * blend;

    const breeze01 = Math.min(1, controller.breezeTimer / 1.4);

    // Update shaders
    this.windowSkyUniforms.uTime.value = elapsedSec;
    this.windowSkyUniforms.uBreeze.value = breeze01;
    this.windowSkyUniforms.uWinter.value = winter ? 1.0 : 0.0;
    this.windowSkyUniforms.uNight.value = controller.nightFactor01;
    this.windowSkyUniforms.uCelestialY.value = this.currentCelestialY;

    this.sunbeamUniforms.uTime.value = elapsedSec;
    this.sunbeamUniforms.uOpacity.value = this.currentSunbeamOpacity * (1.0 + breeze01 * 0.14);
    this.sunbeamGroup.visible = this.currentSunbeamOpacity > 0.01;

    this.dustUniforms.uTime.value = elapsedSec;
    this.dustUniforms.uBreeze.value = breeze01;
    this.dustUniforms.uOpacity.value = this.currentDustOpacity;
    this.dustUniforms.uColor.value.copy(this.curSunbeam);

    // Update Floor Lamp warm glow & emissive shade
    this.lampLight.intensity = this.currentLampPointIntensity;
    this.lampHaloMesh.visible = controller.lampGlow01 > 0.03;
    this.lampHaloMat.opacity = controller.lampGlow01 * 0.36;
    if (this.lampShadeMat) {
      this.lampShadeMat.emissiveIntensity = controller.lampGlow01 * 1.25;
    }

    // Update Fairy String Lights (gentle twinkle <= 0.9 Hz!)
    const showFairies = this.currentFairyGlow > 0.03 || winter;
    this.fairyGroup.visible = showFairies;
    if (showFairies) {
      this.fairyBulbMat.opacity = Math.min(1, 0.18 + this.currentFairyGlow * 0.82);
      for (let i = 0; i < FAIRY_BULB_COUNT; i++) {
        const base = this.fairyBasePositions[i];
        const pulse = 0.84 + 0.28 * Math.sin(elapsedSec * (2.6 + (i % 3) * 0.9) + i * 1.15);
        const s = (0.7 + this.currentFairyGlow * 0.55) * pulse;
        this.fairyTempPos.copy(base);
        this.fairyTempScale.setScalar(s);
        this.fairyTempMatrix.compose(this.fairyTempPos, this.fairyTempQuat, this.fairyTempScale);
        this.fairyBulbInst.setMatrixAt(i, this.fairyTempMatrix);
      }
      this.fairyBulbInst.instanceMatrix.needsUpdate = true;
    }

    // Toggle Winter decor cleanly
    if (this.winterDecorObj) {
      this.winterDecorObj.visible = winter;
    }

    // --- Interactive Easter-Egg Spring Animations (all smooth & <= 1.4 Hz!) ---

    // 1. Pleated Curtains: gentle ambient draft + playful window breeze billow
    const idleDraft = Math.sin(elapsedSec * 1.1) * 0.018;
    const breezeWave = breeze01 * Math.sin(elapsedSec * 5.2) * 0.11;
    if (this.curtainLObj) {
      const rr = this.restRotations.get(this.curtainLObj)!;
      this.curtainLObj.rotation.set(rr.x, rr.y, rr.z + idleDraft + breezeWave + breeze01 * 0.08);
    }
    if (this.curtainRObj) {
      const rr = this.restRotations.get(this.curtainRObj)!;
      this.curtainRObj.rotation.set(rr.x, rr.y, rr.z - idleDraft + breezeWave * 0.92 + breeze01 * 0.09);
    }

    // 2. Floor Lamp Shade: pull-chain elastic bounce & gentle swing
    if (this.lampShadeObj) {
      const rr = this.restRotations.get(this.lampShadeObj)!;
      const rs = this.restScales.get(this.lampShadeObj)!;
      if (controller.lampClickTimer > 0) {
        const p = 1 - controller.lampClickTimer / 0.65;
        const osc = Math.exp(-5.0 * p) * Math.sin(p * Math.PI * 3.0);
        this.lampShadeObj.rotation.set(rr.x + osc * 0.11, rr.y, rr.z + osc * 0.09);
        this.lampShadeObj.scale.set(
          rs.x * (1 + osc * 0.06),
          rs.y * (1 - osc * 0.08),
          rs.z * (1 + osc * 0.06),
        );
      } else {
        this.lampShadeObj.rotation.copy(rr);
        this.lampShadeObj.scale.copy(rs);
      }
    }

    // 3. Potted Monstera/Fern: elastic leafy rustle
    if (this.plantFoliageObj) {
      const rr = this.restRotations.get(this.plantFoliageObj)!;
      const rs = this.restScales.get(this.plantFoliageObj)!;
      if (controller.plantRustleTimer > 0) {
        const p = 1 - controller.plantRustleTimer / 1.15;
        const damp = Math.exp(-3.6 * p);
        const swayX = damp * Math.sin(p * Math.PI * 4.5) * 0.12;
        const swayZ = damp * Math.cos(p * Math.PI * 3.5) * 0.1;
        const puff = 1 + damp * Math.sin(p * Math.PI * 3.0) * 0.07;
        this.plantFoliageObj.rotation.set(rr.x + swayX, rr.y, rr.z + swayZ);
        this.plantFoliageObj.scale.set(rs.x * puff, rs.y * (2 - puff), rs.z * puff);
      } else {
        // Subtle living breath sway when breeze blows
        this.plantFoliageObj.rotation.set(
          rr.x + breeze01 * Math.sin(elapsedSec * 4.2) * 0.04,
          rr.y,
          rr.z + Math.sin(elapsedSec * 0.9) * 0.008,
        );
        this.plantFoliageObj.scale.copy(rs);
      }
    }

    // 4. Sofa Throw Pillows: squishy squash-and-stretch bounce
    this.animateSquishProp(this.pillowLObj, controller.pillowBounceTimerL, 0.8, 0.18, 0.045);
    this.animateSquishProp(this.pillowRObj, controller.pillowBounceTimerR, 0.8, 0.18, 0.045);

    // 5. Oak Gallery Portrait Frames: cheerful wall-nail pendulum tilt
    this.animateFrameWiggle(this.frameLObj, controller.frameSparkleTimerL, 0.95);
    this.animateFrameWiggle(this.frameRObj, controller.frameSparkleTimerR, 0.95);

    // 6. Woven Toy Basket: bouncy wiggle on the floor
    this.animateSquishProp(this.toyBasketObj, controller.basketWiggleTimer, 0.85, 0.14, 0.0);

    // 7. Storybook Wall Clock & Continuous Brass Pendulum Swing!
    if (this.clockPendulumObj) {
      const rr = this.restRotations.get(this.clockPendulumObj)!;
      const boost = controller.clockChimeTimer > 0 ? 1 + (controller.clockChimeTimer / 0.95) * 1.4 : 1;
      // Smooth 0.75 Hz soothing clock pendulum swing around X (clock faces -X on right wall)
      this.clockPendulumObj.rotation.set(rr.x + Math.sin(elapsedSec * 4.6) * 0.14 * boost, rr.y, rr.z);
    }
    if (this.wallClockObj) {
      const rr = this.restRotations.get(this.wallClockObj)!;
      const rs = this.restScales.get(this.wallClockObj)!;
      if (controller.clockChimeTimer > 0) {
        const p = 1 - controller.clockChimeTimer / 0.95;
        const osc = Math.exp(-4.2 * p) * Math.sin(p * Math.PI * 4.0);
        this.wallClockObj.rotation.set(rr.x + osc * 0.12, rr.y, rr.z);
        const sc = 1 + Math.abs(osc) * 0.08;
        this.wallClockObj.scale.set(rs.x * sc, rs.y * sc, rs.z * sc);
      } else {
        this.wallClockObj.rotation.copy(rr);
        this.wallClockObj.scale.copy(rs);
      }
    }

    this.frameOutput.bgColor = this.curBgColor;
    this.frameOutput.envIntensity = this.currentEnvIntensity;
    this.frameOutput.targetAtmosphere = atmo;
    return this.frameOutput;
  }

  private animateSquishProp(
    obj: THREE.Object3D | null,
    timer: number,
    duration: number,
    strength: number,
    hopHeight: number,
  ): void {
    if (!obj) return;
    const rs = this.restScales.get(obj)!;
    const rp = this.restPositions.get(obj)!;
    const rr = this.restRotations.get(obj)!;
    if (timer > 0) {
      const p = 1 - timer / duration;
      const damp = Math.exp(-4.8 * p);
      const osc = damp * Math.sin(p * Math.PI * 3.5);
      const sy = Math.max(0.72, 1 - osc * strength);
      const sxz = 1 / Math.sqrt(sy);
      obj.scale.set(rs.x * sxz, rs.y * sy, rs.z * sxz);
      obj.position.set(rp.x, rp.y + Math.max(0, Math.sin(p * Math.PI) * hopHeight * damp), rp.z);
      obj.rotation.set(rr.x, rr.y, rr.z + osc * 0.09);
    } else {
      obj.scale.copy(rs);
      obj.position.copy(rp);
      obj.rotation.copy(rr);
    }
  }

  private animateFrameWiggle(obj: THREE.Object3D | null, timer: number, duration: number): void {
    if (!obj) return;
    const rr = this.restRotations.get(obj)!;
    if (timer > 0) {
      const p = 1 - timer / duration;
      const osc = Math.exp(-4.0 * p) * Math.sin(p * Math.PI * 4.0);
      obj.rotation.set(rr.x, rr.y, rr.z + osc * 0.14);
    } else {
      obj.rotation.copy(rr);
    }
  }

  private registerHotspotObject(
    obj: THREE.Object3D,
    kind: LivingRoomHotspotKind,
    variant: 'left' | 'right',
  ): void {
    obj.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        this.interactiveMeshes.push(child);
        this.hotspotLookup.set(child, { kind, variant });
      }
    });
  }
}
