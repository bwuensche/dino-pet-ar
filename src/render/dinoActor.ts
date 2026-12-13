import * as THREE from 'three';
import { createConfiguredGltfLoader } from './gltfLoaders.ts';
import { SmoothClipBlender } from './smoothClipBlender.ts';
import {
  computeUnderFurnitureCrouch,
  SLOW_CHEW_ANIM_SCALE,
  type BrainSnapshot,
  type DinoClipName,
  type PetZone,
} from '../core/petBrain.ts';
import { WEARABLE_CATALOG, type WearableId } from '../core/petState.ts';
import { evaluateBloomScale } from '../core/nestInteractions.ts';
import { getSpeciesConfig, type SpeciesId } from '../core/species.ts';

type WearableFlexMode =
  | 'hat_cone'
  | 'cape_sheet'
  | 'trike_saddle'
  | 'scarf_tail'
  | 'beard_flow'
  | 'beret_tassel';

interface WearableFitTransform {
  pos: readonly [number, number, number];
  rot: readonly [number, number, number];
  scl: readonly [number, number, number];
}

// Per-species Santa outfit tailoring in glTF upright anchor space (+X right, +Y up, +Z forward):
// - `santa_hat`: refined crown seating & jaunty tilt clearing Ptero's cranial crest & Trike's horns/frill
// - `santa_cloak`: Ptero narrowed between wings; Trike swaps to custom `wearable_santa_cloak_trike`
//   quadruped saddle-cloak; Brachio lifted & pitched smoothly onto its horizontal back ridge!
// - `santa_beard`: mounted on `jaw_beard_upright_anchor` (moves naturally with lower jaw!)
const SANTA_HAT_SPECIES_FIT: Record<SpeciesId, WearableFitTransform> = {
  rex_baby: { pos: [0, -0.006, 0.002], rot: [-0.06, 0, -0.05], scl: [1.02, 1.02, 1.02] },
  ptero_mini: { pos: [0, -0.005, 0.016], rot: [0.16, 0, -0.04], scl: [0.9, 0.9, 0.9] },
  trike_baby: { pos: [0, 0.002, 0.014], rot: [0.1, 0, 0], scl: [0.94, 0.94, 0.94] },
  brachio_baby: { pos: [0, -0.009, 0.004], rot: [-0.06, 0, -0.04], scl: [0.98, 0.98, 0.98] },
};

const SANTA_CLOAK_SPECIES_FIT: Record<SpeciesId, WearableFitTransform> = {
  rex_baby: { pos: [0, 0, 0], rot: [0, 0, 0], scl: [1, 1, 1] },
  ptero_mini: { pos: [0, 0.004, -0.002], rot: [0.1, 0, 0], scl: [0.7, 0.84, 0.84] },
  trike_baby: { pos: [0, 0, 0], rot: [0, 0, 0], scl: [1, 1, 1] },
  brachio_baby: { pos: [0, 0.013, 0], rot: [0.28, 0, 0], scl: [1.08, 1.0, 1.06] },
};

const SANTA_BEARD_SPECIES_FIT: Record<SpeciesId, WearableFitTransform> = {
  rex_baby: { pos: [0, -0.015, 0.064], rot: [0.08, 0, 0], scl: [0.9, 0.82, 0.88] },
  ptero_mini: { pos: [0, -0.002, 0.044], rot: [0.1, 0, 0], scl: [0.36, 0.5, 0.44] },
  trike_baby: { pos: [0, -0.018, 0.068], rot: [0.14, 0, 0], scl: [0.86, 0.82, 0.86] },
  brachio_baby: { pos: [0, -0.006, 0.054], rot: [0.06, 0, 0], scl: [0.76, 0.86, 0.78] },
};

const WEARABLE_SPECIES_VARIANT_NODES: ReadonlyArray<{
  key: string;
  nodeName: string;
}> = [{ key: 'santa_cloak:trike_baby', nodeName: 'wearable_santa_cloak_trike' }];

// Verified per-wearable fit calibration for all 12 species-tailored Lv 1 costumes
// (matches `blender/scripts/verify_species_costumes_fit.py` in glTF upright anchor space: +X right, +Y up, +Z forward)
const SPECIES_COSTUME_FIT: Partial<Record<WearableId, WearableFitTransform>> = {
  // Baby T-Rex — Rescue Rex
  rescue_helmet: { pos: [0, -0.015, 0.002], rot: [-0.05, 0, 0], scl: [1.02, 1.02, 1.02] },
  rescue_collar: { pos: [0, -0.004, 0], rot: [0, 0, 0], scl: [1, 1, 1] },
  rescue_visor: { pos: [0, 0.015, 0.02], rot: [-0.08, 0, 0], scl: [1.02, 1, 1] },
  // Mini Pterodactyl — Sky-Mail Courier
  courier_cap: { pos: [0, -0.01, 0.016], rot: [0.16, 0, 0], scl: [0.96, 0.96, 0.96] },
  courier_satchel: { pos: [0, -0.006, -0.006], rot: [0, 0, 0], scl: [0.96, 0.96, 0.96] },
  courier_specs: { pos: [0, 0.001, 0.004], rot: [0, 0, 0], scl: [1, 1, 1] },
  // Baby Triceratops — Sheriff Bumpy
  sheriff_hat: { pos: [0, -0.005, 0.012], rot: [0.08, 0, 0], scl: [0.96, 0.96, 0.96] },
  sheriff_bandana: { pos: [0, 0.004, 0.002], rot: [0, 0, 0], scl: [0.98, 0.98, 0.98] },
  sheriff_mask: { pos: [0, 0.009, 0.018], rot: [0.04, 0, 0], scl: [1.03, 1, 1] },
  // Baby Brachiosaurus — Stargazer Cloud
  stargazer_beret: { pos: [0, -0.014, 0.002], rot: [-0.04, 0, -0.04], scl: [1, 1, 1] },
  stargazer_collar: { pos: [0, -0.01, -0.006], rot: [0.14, 0, 0], scl: [0.98, 0.98, 0.98] },
  stargazer_specs: { pos: [0, 0.002, 0.002], rot: [0, 0, 0], scl: [0.98, 0.98, 0.98] },
};

interface WearableFlexUniforms {
  uFlexPhase: { value: number };
  uFlexAmp: { value: number };
  uFlexLift: { value: number };
}

/**
 * Patches a cloned MeshStandardMaterial (sharing the same GPU KTX2 textures) so only trailing
 * cloth/hat-tip vertices flex while the collar/brim stays 100% locked to the dino (zero clipping!).
 */
function installWearableFlexShader(rootObj: THREE.Object3D, mode: WearableFlexMode): WearableFlexUniforms {
  const uniforms: WearableFlexUniforms = {
    uFlexPhase: { value: 0 },
    uFlexAmp: { value: 0.004 },
    uFlexLift: { value: 0 },
  };
  const flexCode =
    mode === 'hat_cone'
      ? /* glsl */ `
        float wFlex = smoothstep(0.024, 0.088, position.y);
        transformed.x += sin(uFlexPhase) * uFlexAmp * wFlex;
        transformed.z += cos(uFlexPhase * 0.78) * uFlexAmp * 0.62 * wFlex;
      `
      : mode === 'cape_sheet'
        ? /* glsl */ `
        float wFlex = smoothstep(0.055, 0.175, -position.z);
        transformed.y += (uFlexLift + sin(uFlexPhase - position.z * 26.0) * uFlexAmp) * wFlex;
        transformed.x += cos(uFlexPhase * 0.72 - position.z * 18.0) * uFlexAmp * 0.45 * wFlex;
      `
        : mode === 'trike_saddle'
          ? /* glsl */ `
        float wFlex = smoothstep(0.145, 0.215, -position.z);
        transformed.y += (uFlexLift * 0.45 + sin(uFlexPhase - position.z * 22.0) * uFlexAmp * 0.55) * wFlex;
        transformed.x += cos(uFlexPhase * 0.72 - position.z * 16.0) * uFlexAmp * 0.30 * wFlex;
      `
          : mode === 'beard_flow'
            ? /* glsl */ `
        float wFlex = smoothstep(0.012, 0.064, -position.y);
        transformed.x += sin(uFlexPhase) * uFlexAmp * wFlex;
        transformed.z += cos(uFlexPhase * 0.82) * uFlexAmp * 0.58 * wFlex;
      `
            : mode === 'beret_tassel'
              ? /* glsl */ `
        float wFlex = smoothstep(0.056, 0.074, position.x) * smoothstep(0.022, -0.022, position.y);
        transformed.x += sin(uFlexPhase) * uFlexAmp * wFlex;
        transformed.z += cos(uFlexPhase * 0.84) * uFlexAmp * 0.65 * wFlex;
      `
              : /* glsl */ `
        float wFlex = smoothstep(0.012, 0.064, -position.y);
        transformed.x += sin(uFlexPhase) * uFlexAmp * wFlex;
        transformed.z += cos(uFlexPhase * 0.85) * uFlexAmp * 0.52 * wFlex;
      `;

  const patchMat = (m: THREE.Material): THREE.Material => {
    if (!(m instanceof THREE.MeshStandardMaterial)) return m;
    const cloned = m.clone();
    cloned.userData.isClonedWearableFlexMat = true;
    cloned.customProgramCacheKey = () => `wearable_flex_${mode}_v1`;
    cloned.onBeforeCompile = (shader) => {
      shader.uniforms.uFlexPhase = uniforms.uFlexPhase;
      shader.uniforms.uFlexAmp = uniforms.uFlexAmp;
      shader.uniforms.uFlexLift = uniforms.uFlexLift;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
            uniform float uFlexPhase;
            uniform float uFlexAmp;
            uniform float uFlexLift;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
            ${flexCode}`,
        );
    };
    return cloned;
  };

  rootObj.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    child.material = Array.isArray(child.material) ? child.material.map(patchMat) : patchMat(child.material);
  });
  return uniforms;
}

export interface DinoSockets {
  mouth: THREE.Object3D | null;
  hat: THREE.Object3D | null;
  neck: THREE.Object3D | null;
}

/**
 * Opt-in real-time biological skin PBR lighting profile for any dinosaur species
 * (see `.agents/skills/realistic-dino-skin-lighting/SKILL.md`).
 * Binds micro-scale normal/roughness maps to clearcoat and injects zero-extra-pass
 * dermal SSS terminator wrap + backlit translucent rim scatter (Quest 3 72-90 FPS safe).
 */
export interface BiologicalSkinProfile {
  cacheKeyPrefix: string;
  bodyMaterials: readonly string[];
  eyelidMaterials: readonly string[];
  /** Optional thin translucent wing/frill membrane materials receiving boosted backlit scatter. */
  membraneMaterials?: readonly string[];
  aoMapIntensity: number;
  envMapIntensity: number;
  clearcoatNormalScale: number;
  clearcoatRoughness: number;
  /** Warm subdermal blood/tissue scatter RGB tint [0..1] (linear). */
  sssTint: readonly [number, number, number];
  /** Backlit grazing translucent rim RGB tint [0..1] (linear). */
  rimTint: readonly [number, number, number];
  bodySssStrength: number;
  bodyBackStrength: number;
  bodyRimStrength: number;
  eyelidSssStrength: number;
  eyelidBackStrength: number;
  eyelidRimStrength: number;
  membraneSssTint?: readonly [number, number, number];
  membraneRimTint?: readonly [number, number, number];
  membraneSssStrength?: number;
  membraneBackStrength?: number;
  membraneRimStrength?: number;
}

export const BIOLOGICAL_SKIN_PROFILES: Partial<Record<SpeciesId, BiologicalSkinProfile>> = {
  rex_baby: {
    cacheKeyPrefix: 'rex_bio',
    bodyMaterials: ['mat_rex_hero_skin'],
    eyelidMaterials: ['mat_eyelid_teal'],
    aoMapIntensity: 1.15,
    envMapIntensity: 0.9,
    clearcoatNormalScale: 0.85,
    clearcoatRoughness: 0.88,
    // Warm sunlit teal-gold dermal scatter so shadows glow lush lagoon-emerald, never muddy gray
    sssTint: [0.58, 0.88, 0.66],
    rimTint: [0.84, 0.98, 0.86],
    bodySssStrength: 0.88,
    bodyBackStrength: 0.72,
    bodyRimStrength: 0.24,
    eyelidSssStrength: 0.72,
    eyelidBackStrength: 0.48,
    eyelidRimStrength: 0.18,
  },
  trike_baby: {
    cacheKeyPrefix: 'trike_bio',
    bodyMaterials: ['mat_trike_body'],
    eyelidMaterials: ['mat_trike_eyelid'],
    aoMapIntensity: 1.18,
    envMapIntensity: 0.86,
    clearcoatNormalScale: 0.9,
    clearcoatRoughness: 0.92,
    // Deep sunlit terracotta/sienna blood-scatter (warms armored hide & thin frill edges without peach washout)
    sssTint: [0.96, 0.44, 0.22],
    rimTint: [1.0, 0.74, 0.48],
    bodySssStrength: 0.84,
    bodyBackStrength: 0.78,
    bodyRimStrength: 0.22,
    eyelidSssStrength: 0.68,
    eyelidBackStrength: 0.48,
    eyelidRimStrength: 0.16,
  },
  ptero_mini: {
    cacheKeyPrefix: 'ptero_bio',
    bodyMaterials: ['mat_ptero_body'],
    eyelidMaterials: ['mat_ptero_dark_scales'],
    membraneMaterials: ['mat_ptero_membrane'],
    aoMapIntensity: 1.15,
    envMapIntensity: 0.86,
    clearcoatNormalScale: 0.82,
    clearcoatRoughness: 0.9,
    // Subtle earthy sunlit scatter on dark olive scales + pycnofibers
    sssTint: [0.86, 0.64, 0.38],
    rimTint: [0.94, 0.82, 0.62],
    bodySssStrength: 0.72,
    bodyBackStrength: 0.62,
    bodyRimStrength: 0.2,
    eyelidSssStrength: 0.56,
    eyelidBackStrength: 0.38,
    eyelidRimStrength: 0.14,
    // Warm sunlit honey-amber backlit translucency through thin veined leathery patagium membranes (balanced to avoid white blowout!)
    membraneSssTint: [0.96, 0.48, 0.18],
    membraneRimTint: [0.98, 0.68, 0.34],
    membraneSssStrength: 0.34,
    membraneBackStrength: 0.52,
    membraneRimStrength: 0.16,
  },
  brachio_baby: {
    cacheKeyPrefix: 'brachio_bio',
    bodyMaterials: ['mat_brachio_body'],
    eyelidMaterials: ['mat_brachio_eyelid'],
    aoMapIntensity: 1.18,
    envMapIntensity: 0.9,
    clearcoatNormalScale: 0.88,
    clearcoatRoughness: 0.85,
    sssTint: [0.9, 0.56, 0.5],
    rimTint: [0.876, 0.838, 0.814],
    bodySssStrength: 0.96,
    bodyBackStrength: 0.76,
    bodyRimStrength: 0.28,
    eyelidSssStrength: 0.78,
    eyelidBackStrength: 0.52,
    eyelidRimStrength: 0.2,
  },
};

function enableMountedPropShadows(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = false;
    }
  });
}

export const LOOPING_CLIPS = new Set<DinoClipName>([
  'idle',
  'walk',
  'run',
  'pet_purr',
  'tickle_squirm',
  'stalk_crouch',
  'sleep_loop',
  'fly_flap',
  'fly_glide',
  'hand_perch',
  'spar_paw',
  'frill_groom',
  'neck_hug',
  'table_peek',
  'stomp_dance',
  'band_jam',
  'buddy_cheer',
  'parade_march',
  'cuddle_nuzzle',
  'sky_boop_hover',
  'tug_pull',
]);

/**
 * Clips with authored single-eye winks or delicate closed-eye -> wide-eye comedy arcs where
 * random procedural ambient blinks are suppressed so the authored eye acting stays razor-sharp.
 */
export const AMBIENT_BLINK_SUPPRESSED_CLIPS = new Set<DinoClipName>([
  'photo_pose',
  'buddy_boop',
  'startle_giggle',
  'cuddle_nuzzle',
  'sky_boop_hover',
  'tug_tumble',
]);

/**
 * Loads and animates public/assets/models/rex_baby.glb.
 * Supports all 12 M1+M2 clips, bone-bound Head/Chin/Belly touch zones for petting & tickling,
 * socket_mouth/hat/neck access, soft contact shadow, and zero-allocation procedural lookAt.
 */
export class DinoActor {
  public readonly root = new THREE.Group();
  public readonly hitTarget: THREE.Mesh;

  private modelRoot: THREE.Object3D | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private readonly clipBlender = new SmoothClipBlender();
  private shadowMesh: THREE.Mesh;

  private headBone: THREE.Object3D | null = null;
  private neckBone: THREE.Object3D | null = null;
  private neck2Bone: THREE.Object3D | null = null;
  private neck3Bone: THREE.Object3D | null = null;
  private jawBone: THREE.Object3D | null = null;
  private spineBone: THREE.Object3D | null = null;
  private tailBone1: THREE.Object3D | null = null;
  private tailBone2: THREE.Object3D | null = null;
  private wingUpperL: THREE.Object3D | null = null;
  private wingUpperR: THREE.Object3D | null = null;
  private wingForearmL: THREE.Object3D | null = null;
  private wingForearmR: THREE.Object3D | null = null;
  private wingHandL: THREE.Object3D | null = null;
  private wingHandR: THREE.Object3D | null = null;
  private footL: THREE.Object3D | null = null;
  private footR: THREE.Object3D | null = null;
  private morphMeshes: Array<{
    mesh: THREE.Mesh;
    smileIdx: number;
    blinkIdx: number;
    puffIdx: number;
    fierceIdx: number;
    drapeIdx: number;
  }> = [];
  private sockets: DinoSockets = { mouth: null, hat: null, neck: null };
  private wearableMeshes = new Map<WearableId, THREE.Object3D>();
  private wearablePrototypes = new Map<WearableId, THREE.Object3D>();
  private wearableVariantPrototypes = new Map<string, THREE.Object3D>();
  private equippedHatId: WearableId | null = null;
  private currentSpeciesId: SpeciesId = 'rex_baby';
  private readonly loader = createConfiguredGltfLoader();

  // Scratch math objects reused every frame (zero GC)
  private readonly scratchTarget = new THREE.Vector3();
  private readonly scratchHeadWorld = new THREE.Vector3();
  private readonly scratchDir = new THREE.Vector3();
  private readonly scratchZone = new THREE.Vector3();
  private readonly scratchFootR = new THREE.Vector3();
  private readonly scratchSphere = new THREE.Sphere();
  // Saved post-mixer (pre-overlay) bone quaternions so procedural overlays never accumulate drift
  // WITHOUT fighting Three.js PropertyMixer's dirty-check cache (resetting to T-pose restQuat before
  // mixer.update() causes 1-frame 123-deg T-pose snaps whenever an animation holds a constant keyframe!).
  private readonly neckAnimQuat = new THREE.Quaternion();
  private readonly neck2AnimQuat = new THREE.Quaternion();
  private readonly neck3AnimQuat = new THREE.Quaternion();
  private readonly headAnimQuat = new THREE.Quaternion();
  private readonly wingUpperLAnimQuat = new THREE.Quaternion();
  private readonly wingUpperRAnimQuat = new THREE.Quaternion();
  private readonly wingForearmLAnimQuat = new THREE.Quaternion();
  private readonly wingForearmRAnimQuat = new THREE.Quaternion();
  private readonly wingHandLRestQuat = new THREE.Quaternion();
  private readonly wingHandRRestQuat = new THREE.Quaternion();
  private wingDrapeBlend = 1;
  private readonly jawAnimQuat = new THREE.Quaternion();
  private readonly tail1AnimQuat = new THREE.Quaternion();
  private readonly tail2AnimQuat = new THREE.Quaternion();
  private serenadeClock = 0;
  private lastXyloNoteNonce = 0;
  private xyloPeckTimer = 0;
  private lastBandBeatNonce = 0;
  private bandBounceTimer = 0;
  private arriveBloomTimer = 0;
  private expressionClock = 0;
  private blinkTimer = 2.6;
  private blinkProgress = 0;
  private smileBlend = 0;
  private blinkBlend = 0;
  private puffBlend = 0;
  private fierceBlend = 0;
  private moodBreathClock = 0;
  private readonly scratchLookQuat = new THREE.Quaternion();
  private readonly scratchLookEuler = new THREE.Euler();
  private hasRestQuats = false;
  private lookYaw = 0;
  private lookPitch = 0;
  private groomBlend = 0;
  private groomClock = 0;
  private wallClingBlend = 0;
  private wallClingClock = 0;
  private visualScale = -1;
  private levelUpBounceTimer = 0;
  private moodCheerTimer = 0;
  private readonly moodCheerDuration = 0.62;
  private cheerHaloTimer = 0;
  private readonly cheerHaloDuration = 0.72;
  private readonly cheerHaloMesh: THREE.Mesh;
  private readonly cheerHaloMat: THREE.MeshBasicMaterial;
  private readonly focusRingMesh: THREE.Mesh;
  private readonly focusRingMat: THREE.MeshBasicMaterial;
  private readonly highFiveRingMesh: THREE.Mesh;
  private readonly highFiveRingMat: THREE.MeshBasicMaterial;
  private focusRingTimer = 0;
  private readonly focusRingDuration = 1.2;
  private hiddenByRoster = false;
  private readonly unlockRevealGroup = new THREE.Group();
  private unlockRevealTimer = 0;
  private unlockRevealDuration = 3.0;
  private unlockRevealChild: THREE.Object3D | null = null;
  private unlockRevealOwnsFallback = false;
  private santaHatClock = 0;
  private readonly wearableFlexUniforms = new Map<WearableId, WearableFlexUniforms>();
  private readonly wearableFlexPhases = new Map<WearableId, number>();
  private readonly wearableBloomAge = new Map<WearableId, number>();
  private propPrototypes = new Map<string, THREE.Object3D>();
  private mountedSnowAnchors: THREE.Group[] = [];
  private snoutSnowMesh: THREE.Object3D | null = null;
  private hornSnowMesh: THREE.Object3D | null = null;
  private neckSnowMesh: THREE.Object3D | null = null;
  private brachioStackedRings: THREE.Object3D[] = [];

  constructor(scene: THREE.Scene) {
    this.root.name = 'rex_baby_actor_root';
    this.shadowMesh = this.createContactShadow();
    this.root.add(this.shadowMesh);

    const haloGeo = new THREE.TorusGeometry(0.11, 0.011, 10, 32);
    haloGeo.rotateX(Math.PI / 2);
    this.cheerHaloMat = new THREE.MeshBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.cheerHaloMesh = new THREE.Mesh(haloGeo, this.cheerHaloMat);
    this.cheerHaloMesh.name = 'mood_cheer_halo_3d';
    this.cheerHaloMesh.visible = false;
    this.root.add(this.cheerHaloMesh);

    const focusGeo = new THREE.RingGeometry(0.18, 0.23, 36);
    focusGeo.rotateX(-Math.PI / 2);
    this.focusRingMat = new THREE.MeshBasicMaterial({
      color: 0x62d9cb,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.focusRingMesh = new THREE.Mesh(focusGeo, this.focusRingMat);
    this.focusRingMesh.name = 'lead_dino_focus_ring_3d';
    this.focusRingMesh.position.set(0, 0.008, 0);
    this.focusRingMesh.visible = false;
    this.root.add(this.focusRingMesh);

    const hiFiveGeo = new THREE.RingGeometry(0.042, 0.064, 28);
    this.highFiveRingMat = new THREE.MeshBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.highFiveRingMesh = new THREE.Mesh(hiFiveGeo, this.highFiveRingMat);
    this.highFiveRingMesh.name = 'high_five_paw_cue_3d';
    this.highFiveRingMesh.visible = false;
    this.root.add(this.highFiveRingMesh);

    this.unlockRevealGroup.name = 'bond_unlock_reveal_3d';
    this.unlockRevealGroup.visible = false;
    this.root.add(this.unlockRevealGroup);

    const hitGeo = new THREE.CapsuleGeometry(0.14, 0.24, 6, 12);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    this.hitTarget = new THREE.Mesh(hitGeo, hitMat);
    this.hitTarget.position.set(0, 0.21, 0);
    this.hitTarget.name = 'dino_tap_collider';
    this.root.add(this.hitTarget);

    scene.add(this.root);
  }

  private createContactShadow(): THREE.Mesh {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      // Subtle feet-grounding contact AO complementing the real directional PCF cast shadow
      const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 58);
      grad.addColorStop(0.0, 'rgba(14, 22, 26, 0.28)');
      grad.addColorStop(0.55, 'rgba(14, 22, 26, 0.12)');
      grad.addColorStop(1.0, 'rgba(14, 22, 26, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
    }
    const tex = new THREE.CanvasTexture(canvas);
    const geo = new THREE.PlaneGeometry(0.36, 0.42);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, 0.003, -0.02);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.renderOrder = 1;
    mesh.name = 'dino_contact_shadow';
    return mesh;
  }

  public async load(url = 'assets/models/rex_baby.glb', speciesId: SpeciesId = 'rex_baby'): Promise<void> {
    // Load the new .glb FIRST before disposing the current model so a transient network/Wi-Fi error
    // on Quest 3 can NEVER delete your active dino and leave modelRoot = null!
    const gltf = await this.loader.loadAsync(url);
    this.disposeCurrentModel();
    this.currentSpeciesId = speciesId;
    this.modelRoot = gltf.scene;
    this.root.add(this.modelRoot);

    this.modelRoot.traverse((obj) => {
      if (obj.name === 'head') this.headBone = obj;
      if (obj.name === 'neck') this.neckBone = obj;
      if (obj.name === 'neck_02') this.neck2Bone = obj;
      if (obj.name === 'neck_03') this.neck3Bone = obj;
      if (obj.name === 'jaw') this.jawBone = obj;
      if (obj.name === 'spine') this.spineBone = obj;
      if (obj.name === 'tail_01' || obj.name === 'tail1') this.tailBone1 = obj;
      if (obj.name === 'tail_02' || obj.name === 'tail2') this.tailBone2 = obj;
      if (obj.name === 'wing_upper_L') this.wingUpperL = obj;
      if (obj.name === 'wing_upper_R') this.wingUpperR = obj;
      if (obj.name === 'wing_forearm_L') this.wingForearmL = obj;
      if (obj.name === 'wing_forearm_R') this.wingForearmR = obj;
      if (obj.name === 'wing_hand_L') this.wingHandL = obj;
      if (obj.name === 'wing_hand_R') this.wingHandR = obj;
      if (obj.name === 'foot_L') this.footL = obj;
      if (obj.name === 'foot_R') this.footR = obj;
      if (obj.name === 'socket_mouth') this.sockets.mouth = obj;
      if (obj.name === 'socket_hat') this.sockets.hat = obj;
      if (obj.name === 'socket_neck') this.sockets.neck = obj;
      if (obj instanceof THREE.Mesh) {
        // Assign a generous precomputed local bounding sphere on SkinnedMeshes so off-screen
        // Playdate companions are frustum-culled in O(1) without per-vertex CPU skinning or pop-in!
        if (obj instanceof THREE.SkinnedMesh) {
          const cullRadius =
            this.currentSpeciesId === 'ptero_mini'
              ? 1.05
              : this.currentSpeciesId === 'brachio_baby'
                ? 0.98
                : 0.85;
          obj.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.32, 0), cullRadius);
          obj.frustumCulled = true;
        } else {
          obj.frustumCulled = false;
        }
        obj.castShadow = true;
        if (obj.morphTargetDictionary && obj.morphTargetInfluences) {
          const dict = obj.morphTargetDictionary;
          const smileIdx = dict['happy_smile'] ?? -1;
          const blinkIdx = dict['blink_crescent'] ?? -1;
          const puffIdx = dict['puff_cheeks'] ?? -1;
          const fierceIdx = dict['brow_fierce'] ?? -1;
          const drapeIdx = dict['wing_fold_drape'] ?? -1;
          if (smileIdx >= 0 || blinkIdx >= 0 || puffIdx >= 0 || fierceIdx >= 0 || drapeIdx >= 0) {
            this.morphMeshes.push({ mesh: obj, smileIdx, blinkIdx, puffIdx, fierceIdx, drapeIdx });
          }
        }
        const lowerName = obj.name.toLowerCase();
        const matList = Array.isArray(obj.material) ? obj.material : [obj.material];
        const isEyeballMat = matList.some((m) => {
          const mn = (m?.name ?? '').toLowerCase();
          return (
            (mn.includes('eye') && !mn.includes('eyelid')) || mn.includes('cornea') || mn.includes('pupil')
          );
        });
        // Zero-thickness DoubleSide wing membranes cast real wing shadows onto the room/floor,
        // but skip self-shadow receiving so grazing window light never causes self-shadow acne flicker!
        const isThinMembraneMat = matList.some((m) => (m?.name ?? '').toLowerCase().includes('membrane'));
        // Self-shadow solid body/limbs/eyelids while keeping glossy eyeballs & thin membranes acne-free
        obj.receiveShadow =
          !isEyeballMat &&
          !isThinMembraneMat &&
          !(lowerName.includes('eye') && !lowerName.includes('eyelid')) &&
          !lowerName.includes('cornea') &&
          !lowerName.includes('pupil');
      }
    });

    this.enhanceSpeciesMaterials();

    // Capture initial rest-pose quaternions BEFORE playing animations!
    if (this.neckBone) this.neckAnimQuat.copy(this.neckBone.quaternion);
    if (this.neck2Bone) this.neck2AnimQuat.copy(this.neck2Bone.quaternion);
    if (this.neck3Bone) this.neck3AnimQuat.copy(this.neck3Bone.quaternion);
    if (this.headBone) this.headAnimQuat.copy(this.headBone.quaternion);
    if (this.jawBone) this.jawAnimQuat.copy(this.jawBone.quaternion);
    if (this.tailBone1) this.tail1AnimQuat.copy(this.tailBone1.quaternion);
    if (this.tailBone2) this.tail2AnimQuat.copy(this.tailBone2.quaternion);
    if (this.wingUpperL) this.wingUpperLAnimQuat.copy(this.wingUpperL.quaternion);
    if (this.wingUpperR) this.wingUpperRAnimQuat.copy(this.wingUpperR.quaternion);
    if (this.wingForearmL) this.wingForearmLAnimQuat.copy(this.wingForearmL.quaternion);
    if (this.wingForearmR) this.wingForearmRAnimQuat.copy(this.wingForearmR.quaternion);
    if (this.wingHandL) this.wingHandLRestQuat.copy(this.wingHandL.quaternion);
    if (this.wingHandR) this.wingHandRRestQuat.copy(this.wingHandR.quaternion);
    this.wingDrapeBlend = 1;
    this.hasRestQuats = true;
    this.lookYaw = 0;
    this.lookPitch = 0;

    // Fit tap/raycast collider to species silhouette (especially tall Brachiosaurus!)
    if (speciesId === 'brachio_baby') {
      this.hitTarget.scale.set(1.18, 1.48, 1.18);
      this.hitTarget.position.set(0, 0.29, 0);
    } else if (speciesId === 'ptero_mini') {
      this.hitTarget.scale.set(1.05, 0.92, 1.05);
      this.hitTarget.position.set(0, 0.19, 0);
    } else {
      this.hitTarget.scale.set(1, 1, 1);
      this.hitTarget.position.set(0, 0.21, 0);
    }

    this.mixer = new THREE.AnimationMixer(this.modelRoot);
    for (const clip of gltf.animations) {
      const action = this.mixer.clipAction(clip);
      const isLoop = LOOPING_CLIPS.has(clip.name as DinoClipName);
      action.setLoop(isLoop ? THREE.LoopRepeat : THREE.LoopOnce, isLoop ? Infinity : 1);
      action.clampWhenFinished = !isLoop;
      this.actions.set(clip.name, action);
    }
    this.clipBlender.bind(this.actions);

    // Re-mount already-loaded wearables onto the newly loaded species sockets!
    if (this.wearablePrototypes.size > 0) {
      this.mountWearablesFromPrototypes();
    }

    // Mount zero-GC winter comedy props: T-Rex snout snow puff & Trike horn snowball kebab!
    this.mountWinterSnowProps();

    this.playClip('idle', 0);
  }

  public async reloadSpecies(
    speciesId: SpeciesId,
    equippedHat: string | null,
    equippedNeck: string | null,
    equippedFace: string | null = null,
  ): Promise<void> {
    const cfg = getSpeciesConfig(speciesId);
    await this.load(cfg.modelPath, speciesId);
    this.applyWearables(equippedHat, equippedNeck, equippedFace);
  }

  public getSpeciesId(): SpeciesId {
    return this.currentSpeciesId;
  }

  /**
   * Enhances loaded glTF PBR materials for crisp grazing textures and opt-in biological skin lighting:
   * - Anisotropic filtering (4x) keeps multi-scale reptilian normals razor-sharp across all species.
   * - For any species registered in `BIOLOGICAL_SKIN_PROFILES`, binds micro-scale normal & roughness
   *   maps to clearcoat (so skin-oil specular glints hug individual 3D scale domes) and injects
   *   zero-extra-pass biological Subsurface Scattering (SSS) terminator wrap + backlit translucent
   *   rim lighting directly into Three.js's physical fragment shader (100% Quest 3 72-90 FPS safe).
   */
  private enhanceSpeciesMaterials(): void {
    if (!this.modelRoot) return;
    const processed = new Set<THREE.Material>();
    const bioProfile = BIOLOGICAL_SKIN_PROFILES[this.currentSpeciesId];

    this.modelRoot.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat || processed.has(mat)) continue;
        processed.add(mat);

        if (mat instanceof THREE.MeshStandardMaterial) {
          if (mat.map) mat.map.anisotropy = 4;
          if (mat.normalMap) mat.normalMap.anisotropy = 4;
          if (mat.roughnessMap) mat.roughnessMap.anisotropy = 4;
          if (mat.aoMap) mat.aoMap.anisotropy = 4;

          if (!bioProfile) continue;
          const isBody = bioProfile.bodyMaterials.includes(mat.name);
          const isEyelid = bioProfile.eyelidMaterials.includes(mat.name);
          const isMembrane = bioProfile.membraneMaterials?.includes(mat.name) ?? false;
          if (!isBody && !isEyelid && !isMembrane) continue;

          if (mat.aoMap) mat.aoMapIntensity = bioProfile.aoMapIntensity;
          mat.envMapIntensity = bioProfile.envMapIntensity;

          if (mat instanceof THREE.MeshPhysicalMaterial) {
            if (mat.normalMap && mat.clearcoat > 0) {
              mat.clearcoatNormalMap = mat.normalMap;
              mat.clearcoatNormalScale.set(bioProfile.clearcoatNormalScale, bioProfile.clearcoatNormalScale);
            }
            if (mat.roughnessMap && mat.clearcoat > 0) {
              mat.clearcoatRoughnessMap = mat.roughnessMap;
              mat.clearcoatRoughness = bioProfile.clearcoatRoughness;
            }
          }

          const sssStrength = (
            isMembrane
              ? (bioProfile.membraneSssStrength ?? bioProfile.bodySssStrength)
              : isEyelid
                ? bioProfile.eyelidSssStrength
                : bioProfile.bodySssStrength
          ).toFixed(3);
          const backStrength = (
            isMembrane
              ? (bioProfile.membraneBackStrength ?? bioProfile.bodyBackStrength)
              : isEyelid
                ? bioProfile.eyelidBackStrength
                : bioProfile.bodyBackStrength
          ).toFixed(3);
          const rimStrength = (
            isMembrane
              ? (bioProfile.membraneRimStrength ?? bioProfile.bodyRimStrength)
              : isEyelid
                ? bioProfile.eyelidRimStrength
                : bioProfile.bodyRimStrength
          ).toFixed(3);
          const sssRgb = (
            isMembrane && bioProfile.membraneSssTint ? bioProfile.membraneSssTint : bioProfile.sssTint
          )
            .map((c) => c.toFixed(3))
            .join(', ');
          const rimRgb = (
            isMembrane && bioProfile.membraneRimTint ? bioProfile.membraneRimTint : bioProfile.rimTint
          )
            .map((c) => c.toFixed(3))
            .join(', ');
          const variantTag = isMembrane ? 'membrane' : isEyelid ? 'eyelid' : 'skin';

          mat.customProgramCacheKey = () =>
            `${bioProfile.cacheKeyPrefix}_${variantTag}_${isMembrane ? 'sss_v4' : 'sss_v2'}`;
          mat.onBeforeCompile = (shader) => {
            const anchor = '#include <lights_fragment_begin>';
            if (!shader.fragmentShader.includes(anchor)) return;
            const bioSnippet = isMembrane
              ? `${anchor}
#if ( NUM_DIR_LIGHTS > 0 )
{
  vec3 bioKeyDir = directionalLights[ 0 ].direction;
  vec3 bioKeyCol = directionalLights[ 0 ].color;
  // Energy-conserving front/back-symmetric thin-membrane translucency (continuous across DoubleSide flips, zero white blowout!)
  float bioAbsNL = abs( dot( geometryNormal, bioKeyDir ) );
  float bioSssBand = saturate( ( 1.0 - bioAbsNL ) * 0.62 );
  float bioTissueMask = 1.0 - 0.32 * material.roughness;
  vec3 bioSssTint = mix( vec3( ${sssRgb} ), material.diffuseContribution, 0.38 );
  reflectedLight.directDiffuse += bioKeyCol * RECIPROCAL_PI * bioSssTint * material.diffuseContribution * ( bioSssBand * bioTissueMask * ${sssStrength} );

  float bioBackScatter = pow( saturate( dot( geometryViewDir, -bioKeyDir ) ), 3.0 ) * ( 0.35 + 0.65 * ( 1.0 - bioAbsNL * 0.5 ) );
  float bioGrazing = pow( 1.0 - saturate( abs( dot( geometryNormal, geometryViewDir ) ) ), 2.6 );
  vec3 bioRimTint = vec3( ${rimRgb} );
  float bioRimWrap = 0.35 + 0.45 * ( 1.0 - bioAbsNL );
  reflectedLight.directDiffuse += bioKeyCol * RECIPROCAL_PI * bioRimTint * material.diffuseContribution * ( bioBackScatter * ${backStrength} + bioGrazing * bioRimWrap * ${rimStrength} );
}
#endif`
              : `${anchor}
#if ( NUM_DIR_LIGHTS > 0 )
{
  vec3 bioKeyDir = directionalLights[ 0 ].direction;
  vec3 bioKeyCol = directionalLights[ 0 ].color;
  float bioRawNL = dot( geometryNormal, bioKeyDir );
  // Biological dermal SSS shadow-terminator wrap (warms shadow edge like living dinosaur skin)
  float bioWrapNL = saturate( ( bioRawNL + 0.42 ) / 1.42 );
  float bioSssBand = saturate( bioWrapNL - saturate( bioRawNL ) );
  float bioTissueMask = 1.12 - 0.36 * material.roughness;
  vec3 bioSssTint = mix( vec3( ${sssRgb} ), material.diffuseContribution, 0.46 );
  reflectedLight.directDiffuse += bioKeyCol * RECIPROCAL_PI * bioSssTint * material.diffuseContribution * ( bioSssBand * bioTissueMask * ${sssStrength} );

  // Backlit translucent rim scatter along thin grazing silhouettes
  vec3 bioBackDir = normalize( bioKeyDir + geometryNormal * 0.42 );
  float bioBackScatter = pow( saturate( dot( geometryViewDir, -bioBackDir ) ), 3.0 );
  float bioGrazing = pow( 1.0 - saturate( dot( geometryNormal, geometryViewDir ) ), 2.2 );
  vec3 bioRimTint = vec3( ${rimRgb} );
  float bioRimWrap = saturate( bioRawNL * 0.5 + 0.55 );
  reflectedLight.directDiffuse += bioKeyCol * RECIPROCAL_PI * bioRimTint * material.diffuseContribution * ( bioBackScatter * ${backStrength} + bioGrazing * bioRimWrap * ${rimStrength} );
}
#endif`;
            shader.fragmentShader = shader.fragmentShader.replace(anchor, bioSnippet);
          };
          mat.needsUpdate = true;
        }
      }
    });
  }

  private disposeCurrentModel(): void {
    if (this.mixer && this.modelRoot) {
      this.mixer.stopAllAction();
      this.mixer.uncacheRoot(this.modelRoot);
    }
    this.mixer = null;
    this.actions.clear();
    this.clipBlender.clear();
    this.headBone = null;
    this.neckBone = null;
    this.neck2Bone = null;
    this.neck3Bone = null;
    this.jawBone = null;
    this.spineBone = null;
    this.tailBone1 = null;
    this.tailBone2 = null;
    this.wingUpperL = null;
    this.wingUpperR = null;
    this.wingForearmL = null;
    this.wingForearmR = null;
    this.wingHandL = null;
    this.wingHandR = null;
    this.footL = null;
    this.footR = null;
    this.morphMeshes = [];
    this.wingDrapeBlend = 1;
    this.groomBlend = 0;
    this.wallClingBlend = 0;
    this.sockets = { mouth: null, hat: null, neck: null };
    this.wearableMeshes.clear();
    this.snoutSnowMesh = null;
    this.hornSnowMesh = null;
    this.neckSnowMesh = null;
    this.brachioStackedRings = [];
    this.hasRestQuats = false;

    if (this.modelRoot) {
      this.root.remove(this.modelRoot);
      this.modelRoot.traverse((obj) => {
        if (obj.userData?.isWearableInstance) {
          // Dispose ONLY per-species cloned flex materials (shared prototype geometries & KTX2 textures stay intact!)
          if (obj instanceof THREE.Mesh) {
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const m of mats) {
              if (m && m.userData?.isClonedWearableFlexMat) {
                m.dispose();
              }
            }
          }
          return;
        }
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (!m) continue;
            if ('map' in m && m.map instanceof THREE.Texture) m.map.dispose();
            if ('normalMap' in m && m.normalMap instanceof THREE.Texture) m.normalMap.dispose();
            if ('roughnessMap' in m && m.roughnessMap instanceof THREE.Texture) m.roughnessMap.dispose();
            m.dispose();
          }
        }
      });
      this.modelRoot = null;
    }
  }

  /**
   * Loads `wearables.glb` and `species_costumes.glb` in parallel and mounts each accessory
   * onto an upright counter-rotated anchor inside socket_hat, socket_neck, head, or jaw
   * so hats, collars, saddles & eyewear follow every animation cleanly regardless of Blender bone roll.
   */
  public async loadWearables(
    url = 'assets/models/wearables.glb',
    costumesUrl = 'assets/models/species_costumes.glb',
  ): Promise<void> {
    const [gltf, costumesGltf] = await Promise.all([
      this.loader.loadAsync(url),
      this.loader.loadAsync(costumesUrl).catch(() => null),
    ]);
    this.wearablePrototypes.clear();
    this.wearableVariantPrototypes.clear();
    for (const meta of WEARABLE_CATALOG) {
      const node =
        gltf.scene.getObjectByName(meta.nodeName) ??
        costumesGltf?.scene.getObjectByName(meta.nodeName) ??
        null;
      if (!node) continue;
      this.wearablePrototypes.set(meta.id, node.clone(true));
    }
    for (const variant of WEARABLE_SPECIES_VARIANT_NODES) {
      const node =
        gltf.scene.getObjectByName(variant.nodeName) ??
        costumesGltf?.scene.getObjectByName(variant.nodeName) ??
        null;
      if (!node) continue;
      this.wearableVariantPrototypes.set(variant.key, node.clone(true));
    }
    this.mountWearablesFromPrototypes();
  }

  /** Registers Cycles-baked prop prototypes from `toys.glb` for snout/horn/neck snow & Brachio flower rings. */
  public setPropMeshPrototypes(protos: Map<string, THREE.Object3D>): void {
    this.propPrototypes.clear();
    for (const [k, v] of protos.entries()) {
      this.propPrototypes.set(k, v);
    }
    this.mountWinterSnowProps();
  }

  /** Shares already-loaded wearables.glb & prop prototypes across Playdate Mode companions (zero extra fetches!). */
  public shareWearablesFrom(other: DinoActor): void {
    this.wearablePrototypes.clear();
    for (const [id, proto] of other.wearablePrototypes.entries()) {
      this.wearablePrototypes.set(id, proto);
    }
    this.wearableVariantPrototypes.clear();
    for (const [key, proto] of other.wearableVariantPrototypes.entries()) {
      this.wearableVariantPrototypes.set(key, proto);
    }
    this.propPrototypes.clear();
    for (const [id, proto] of other.propPrototypes.entries()) {
      this.propPrototypes.set(id, proto);
    }
    this.mountWearablesFromPrototypes();
    this.mountWinterSnowProps();
  }

  public hasWearablesLoaded(): boolean {
    return this.wearablePrototypes.size > 0;
  }

  public triggerArriveBloom(): void {
    this.arriveBloomTimer = 0.34;
  }

  /** Briefly pulses a soft species-tinted floor halo (1.2s) when switching Lead Dino in Playdate Mode! */
  public pulseLeadFocusHalo(accentHex: string): void {
    this.focusRingMat.color.set(accentHex);
    this.focusRingTimer = this.focusRingDuration;
    this.focusRingMesh.visible = true;
  }

  public setHiddenByRoster(hidden: boolean): void {
    this.hiddenByRoster = hidden;
    if (hidden) {
      this.root.visible = false;
    }
  }

  public isLoadedForSpecies(speciesId: SpeciesId): boolean {
    return this.modelRoot !== null && this.currentSpeciesId === speciesId;
  }

  private mountWearablesFromPrototypes(): void {
    if (!this.modelRoot) return;
    this.wearableMeshes.clear();
    this.wearableFlexUniforms.clear();
    this.wearableFlexPhases.clear();
    this.wearableBloomAge.clear();

    // Ensure rest pose matrices are current before computing bone inverse quaternions
    this.root.updateMatrixWorld(true);

    const mountSocketAnchor = (bone: THREE.Object3D | null): THREE.Group | null => {
      if (!bone) return null;
      const anchor = new THREE.Group();
      anchor.name = `${bone.name}_upright_anchor`;
      const restQuat = new THREE.Quaternion();
      bone.getWorldQuaternion(restQuat);
      const rootQuat = new THREE.Quaternion();
      this.root.getWorldQuaternion(rootQuat);
      restQuat.premultiply(rootQuat.invert());
      anchor.quaternion.copy(restQuat).invert();
      // Scale wearables cleanly per species skull/neck proportions
      if (this.currentSpeciesId === 'ptero_mini') {
        anchor.scale.setScalar(0.56);
      } else if (this.currentSpeciesId === 'trike_baby') {
        anchor.scale.setScalar(bone.name === 'socket_hat' ? 0.86 : 1.12);
      } else if (this.currentSpeciesId === 'brachio_baby') {
        anchor.scale.setScalar(bone.name === 'socket_hat' ? 0.88 : 0.96);
      }
      bone.add(anchor);
      return anchor;
    };

    const hatAnchor = mountSocketAnchor(this.sockets.hat);
    const neckAnchor = mountSocketAnchor(this.sockets.neck);

    // Calibrate per-species hat crown seating so hats rest snugly on the skull dome without floating!
    // (In upright anchor local space: +Y = up, +Z = forward toward snout; trike_baby's socket_hat bone
    // sits ~24 mm above the skull crown at y=-0.172, so seat hats snugly -28 mm down & +12 mm forward.)
    let hatSlotGroup: THREE.Group | null = hatAnchor;
    if (hatAnchor && this.currentSpeciesId === 'trike_baby') {
      const trikeHatOffset = new THREE.Group();
      trikeHatOffset.name = 'trike_hat_seat_offset';
      trikeHatOffset.position.set(0, -0.0325, 0.014);
      hatAnchor.add(trikeHatOffset);
      hatSlotGroup = trikeHatOffset;
    }

    // 3rd wearable slot (`face`: Star Shades & Aviator Goggles) mounted on upright headBone anchor
    // with exact species-calibrated eye-bridge offsets so eyewear never clips beaks, eyes, or wings!
    let faceSlotGroup: THREE.Group | null = null;
    if (this.headBone) {
      const faceAnchor = new THREE.Group();
      faceAnchor.name = 'head_face_upright_anchor';
      const restQuat = new THREE.Quaternion();
      this.headBone.getWorldQuaternion(restQuat);
      const rootQuat = new THREE.Quaternion();
      this.root.getWorldQuaternion(rootQuat);
      restQuat.premultiply(rootQuat.invert());
      faceAnchor.quaternion.copy(restQuat).invert();
      this.headBone.add(faceAnchor);

      faceSlotGroup = new THREE.Group();
      faceSlotGroup.name = 'face_slot_offset';
      if (this.currentSpeciesId === 'ptero_mini') {
        faceSlotGroup.position.set(0, 0.011, 0.036);
        faceSlotGroup.scale.setScalar(0.54);
      } else if (this.currentSpeciesId === 'trike_baby') {
        faceSlotGroup.position.set(0, 0.016, 0.072);
        faceSlotGroup.scale.setScalar(1.42);
      } else if (this.currentSpeciesId === 'brachio_baby') {
        faceSlotGroup.position.set(0, 0.022, 0.075);
        faceSlotGroup.scale.setScalar(1.06);
      } else {
        faceSlotGroup.position.set(0, 0.045, 0.068);
        faceSlotGroup.scale.setScalar(1.22);
      }
      faceAnchor.add(faceSlotGroup);
    }

    // Jaw upright anchor specifically for `santa_beard` so the fluffy beard moves naturally with
    // the lower jaw during roars, chomps, yawns, and sing-alongs (zero lower-jaw clipping!).
    let jawBeardAnchor: THREE.Group | null = null;
    if (this.jawBone) {
      jawBeardAnchor = new THREE.Group();
      jawBeardAnchor.name = 'jaw_beard_upright_anchor';
      const restQuat = new THREE.Quaternion();
      this.jawBone.getWorldQuaternion(restQuat);
      const rootQuat = new THREE.Quaternion();
      this.root.getWorldQuaternion(rootQuat);
      restQuat.premultiply(rootQuat.invert());
      jawBeardAnchor.quaternion.copy(restQuat).invert();
      this.jawBone.add(jawBeardAnchor);
    }

    for (const meta of WEARABLE_CATALOG) {
      if (meta.speciesOnly && meta.speciesOnly !== this.currentSpeciesId) continue;
      const variantKey = `${meta.id}:${this.currentSpeciesId}`;
      const proto = this.wearableVariantPrototypes.get(variantKey) ?? this.wearablePrototypes.get(meta.id);
      if (!proto) continue;
      const mounted = proto.clone(true);
      const castsSilhouetteShadow =
        meta.slot === 'hat' ||
        meta.id === 'superhero_cape' ||
        meta.id === 'santa_cloak' ||
        meta.id === 'santa_beard' ||
        meta.id === 'cozy_scarf' ||
        meta.id === 'rescue_collar' ||
        meta.id === 'courier_satchel' ||
        meta.id === 'sheriff_bandana' ||
        meta.id === 'stargazer_collar';
      mounted.traverse((child) => {
        child.userData.isWearableInstance = true;
        if (child instanceof THREE.Mesh) {
          child.castShadow = castsSilhouetteShadow;
          child.receiveShadow = false;
        }
      });
      mounted.visible = false;
      if (meta.id === 'santa_hat' || meta.id === 'wizard_hat') {
        this.wearableFlexUniforms.set(meta.id, installWearableFlexShader(mounted, 'hat_cone'));
        this.wearableFlexPhases.set(meta.id, 0);
      } else if (meta.id === 'stargazer_beret') {
        this.wearableFlexUniforms.set(meta.id, installWearableFlexShader(mounted, 'beret_tassel'));
        this.wearableFlexPhases.set(meta.id, 0);
      } else if (meta.id === 'superhero_cape') {
        this.wearableFlexUniforms.set(meta.id, installWearableFlexShader(mounted, 'cape_sheet'));
        this.wearableFlexPhases.set(meta.id, 0);
      } else if (meta.id === 'santa_cloak') {
        const cloakMode: WearableFlexMode =
          this.currentSpeciesId === 'trike_baby' ? 'trike_saddle' : 'cape_sheet';
        this.wearableFlexUniforms.set(meta.id, installWearableFlexShader(mounted, cloakMode));
        this.wearableFlexPhases.set(meta.id, 0);
      } else if (meta.id === 'sheriff_bandana') {
        this.wearableFlexUniforms.set(meta.id, installWearableFlexShader(mounted, 'trike_saddle'));
        this.wearableFlexPhases.set(meta.id, 0);
      } else if (meta.id === 'santa_beard') {
        this.wearableFlexUniforms.set(meta.id, installWearableFlexShader(mounted, 'beard_flow'));
        this.wearableFlexPhases.set(meta.id, 0);
      } else if (
        meta.id === 'cozy_scarf' ||
        meta.id === 'rescue_collar' ||
        meta.id === 'courier_satchel' ||
        meta.id === 'stargazer_collar'
      ) {
        this.wearableFlexUniforms.set(meta.id, installWearableFlexShader(mounted, 'scarf_tail'));
        this.wearableFlexPhases.set(meta.id, 0);
      }

      const fitTransform: WearableFitTransform | null =
        SPECIES_COSTUME_FIT[meta.id] ??
        (meta.id === 'santa_hat'
          ? SANTA_HAT_SPECIES_FIT[this.currentSpeciesId]
          : meta.id === 'santa_cloak'
            ? SANTA_CLOAK_SPECIES_FIT[this.currentSpeciesId]
            : meta.id === 'santa_beard'
              ? SANTA_BEARD_SPECIES_FIT[this.currentSpeciesId]
              : null);

      const parent =
        meta.id === 'santa_beard'
          ? (jawBeardAnchor ?? faceSlotGroup)
          : meta.slot === 'hat'
            ? hatSlotGroup
            : meta.slot === 'face'
              ? faceSlotGroup
              : neckAnchor;
      if (parent) {
        if (fitTransform) {
          // Wrap in a dedicated species-fit group so runtime bloom scaling on `mounted` never clobbers fit transforms!
          const fitGroup = new THREE.Group();
          fitGroup.name = `${meta.id}_species_fit`;
          fitGroup.position.set(fitTransform.pos[0], fitTransform.pos[1], fitTransform.pos[2]);
          fitGroup.rotation.set(fitTransform.rot[0], fitTransform.rot[1], fitTransform.rot[2]);
          fitGroup.scale.set(fitTransform.scl[0], fitTransform.scl[1], fitTransform.scl[2]);
          fitGroup.add(mounted);
          parent.add(fitGroup);
        } else {
          parent.add(mounted);
        }
        this.wearableMeshes.set(meta.id, mounted);
      }
    }
  }

  private mountWinterSnowProps(): void {
    for (let i = 0; i < this.mountedSnowAnchors.length; i++) {
      this.mountedSnowAnchors[i].removeFromParent();
    }
    this.mountedSnowAnchors.length = 0;
    this.snoutSnowMesh = null;
    this.hornSnowMesh = null;
    this.neckSnowMesh = null;
    this.brachioStackedRings = [];
    if (!this.modelRoot) return;
    this.root.updateMatrixWorld(true);

    const snowMat = new THREE.MeshStandardMaterial({
      color: 0xf4fbff,
      emissive: 0xc2e9ff,
      emissiveIntensity: 0.24,
      roughness: 0.62,
    });

    if (this.sockets.mouth && this.currentSpeciesId === 'rex_baby') {
      const anchor = new THREE.Group();
      anchor.name = 'rex_snout_snow_anchor';
      const restQuat = new THREE.Quaternion();
      this.sockets.mouth.getWorldQuaternion(restQuat);
      const rootQuat = new THREE.Quaternion();
      this.root.getWorldQuaternion(rootQuat);
      restQuat.premultiply(rootQuat.invert());
      anchor.quaternion.copy(restQuat).invert();
      this.sockets.mouth.add(anchor);
      this.mountedSnowAnchors.push(anchor);

      const snoutProto = this.propPrototypes.get('prop_snout_snow');
      const puff = snoutProto
        ? snoutProto.clone(true)
        : new THREE.Mesh(new THREE.IcosahedronGeometry(0.032, 1), snowMat);
      puff.name = 'rex_snout_snow_puff';
      puff.position.set(0, 0.045, 0.032);
      puff.scale.set(1.12, 0.88, 1.05);
      enableMountedPropShadows(puff);
      puff.visible = false;
      anchor.add(puff);
      this.snoutSnowMesh = puff;
    }

    if (this.headBone && this.currentSpeciesId === 'trike_baby') {
      const anchor = new THREE.Group();
      anchor.name = 'trike_horn_snow_anchor';
      const restQuat = new THREE.Quaternion();
      this.headBone.getWorldQuaternion(restQuat);
      const rootQuat = new THREE.Quaternion();
      this.root.getWorldQuaternion(rootQuat);
      restQuat.premultiply(rootQuat.invert());
      anchor.quaternion.copy(restQuat).invert();
      this.headBone.add(anchor);
      this.mountedSnowAnchors.push(anchor);

      const snowballProto = this.propPrototypes.get('toy_snowball');
      const kebab = snowballProto
        ? snowballProto.clone(true)
        : new THREE.Mesh(new THREE.IcosahedronGeometry(0.042, 1), snowMat);
      kebab.name = 'trike_horn_snowball_kebab';
      kebab.position.set(0, 0.025, 0.135);
      if (snowballProto) kebab.scale.setScalar(0.95);
      enableMountedPropShadows(kebab);
      kebab.visible = false;
      anchor.add(kebab);
      this.hornSnowMesh = kebab;
    }

    if (this.neckBone && this.currentSpeciesId === 'brachio_baby') {
      const anchor = new THREE.Group();
      anchor.name = 'brachio_neck_props_anchor';
      const restQuat = new THREE.Quaternion();
      this.neckBone.getWorldQuaternion(restQuat);
      const rootQuat = new THREE.Quaternion();
      this.root.getWorldQuaternion(rootQuat);
      restQuat.premultiply(rootQuat.invert());
      anchor.quaternion.copy(restQuat).invert();
      this.neckBone.add(anchor);
      this.mountedSnowAnchors.push(anchor);

      // Winter Frosty Snow-Ring around Brachiosaurus's long neck!
      const neckSnowProto = this.propPrototypes.get('prop_neck_snow_ring');
      let snowRing: THREE.Object3D;
      if (neckSnowProto) {
        snowRing = neckSnowProto.clone(true);
      } else {
        const fallbackSnowRing = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.016, 10, 24), snowMat);
        fallbackSnowRing.rotation.x = Math.PI * 0.5;
        snowRing = fallbackSnowRing;
      }
      snowRing.name = 'brachio_neck_snow_ring';
      snowRing.position.set(0, 0.095, 0.012);
      enableMountedPropShadows(snowRing);
      snowRing.visible = false;
      anchor.add(snowRing);
      this.neckSnowMesh = snowRing;

      // 3 Stacked Sculpted Flower Toss Rings visibly stacking up along Brachio's long neck!
      const flowerRingProto = this.propPrototypes.get('toy_flower_ring');
      const ringPalette = [0xff8ec4, 0x7dc4ff, 0xffe46b];
      for (let i = 0; i < 3; i++) {
        let ringObj: THREE.Object3D;
        if (flowerRingProto) {
          ringObj = flowerRingProto.clone(true);
          const s = 0.78 - i * 0.03;
          ringObj.scale.set(s, 0.84, s);
          ringObj.rotation.set((i - 1) * 0.08, i * 1.15, 0);
        } else {
          const mat = new THREE.MeshStandardMaterial({
            color: ringPalette[i],
            emissive: ringPalette[i],
            emissiveIntensity: 0.28,
            roughness: 0.34,
          });
          ringObj = new THREE.Mesh(new THREE.TorusGeometry(0.056 - i * 0.002, 0.0105, 10, 28), mat);
          ringObj.rotation.x = Math.PI * 0.5 + (i - 1) * 0.08;
        }
        ringObj.name = `brachio_stacked_flower_ring_${i}`;
        ringObj.position.set(0, 0.055 + i * 0.034, 0.01);
        enableMountedPropShadows(ringObj);
        ringObj.visible = false;
        anchor.add(ringObj);
        this.brachioStackedRings.push(ringObj);
      }
    }
  }

  public applyWearables(
    equippedHat: string | null,
    equippedNeck: string | null,
    equippedFace: string | null = null,
  ): void {
    this.equippedHatId = null;
    for (const [id, mesh] of this.wearableMeshes.entries()) {
      const wasVisible = mesh.visible;
      const visible = id === equippedHat || id === equippedNeck || id === equippedFace;
      mesh.visible = visible;
      if (visible && !wasVisible) {
        // Trigger damped elastic bloom pop whenever a wearable is newly equipped!
        this.wearableBloomAge.set(id, 0);
        mesh.scale.setScalar(0.01);
      } else if (!visible) {
        this.wearableBloomAge.delete(id);
        mesh.scale.setScalar(1);
      }
      if (visible && id === equippedHat) {
        this.equippedHatId = id;
      }
    }
  }

  public cloneWearableIcon(id: WearableId): THREE.Object3D | null {
    const proto = this.wearablePrototypes.get(id);
    return proto ? proto.clone(true) : null;
  }

  public getSockets(): DinoSockets {
    return this.sockets;
  }

  public getMouthWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    if (this.sockets.mouth) {
      this.sockets.mouth.getWorldPosition(out);
      return out;
    }
    return out.set(
      this.root.position.x,
      this.root.position.y + 0.28 * this.root.scale.y,
      this.root.position.z,
    );
  }

  public getHeadWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    if (this.headBone) {
      this.headBone.getWorldPosition(out);
      return out;
    }
    return out.set(
      this.root.position.x,
      this.root.position.y + 0.32 * this.root.scale.y,
      this.root.position.z,
    );
  }

  /**
   * Computes vertical clearance (meters) above headBone origin so ThoughtBubble3D floats
   * cleanly above tall species anatomy (Trike frill, Brachio dome, Ptero crest) AND tall hats!
   */
  public getThoughtBubbleClearanceMeters(dinoScale: number): number {
    const s = Math.max(0.82, dinoScale);
    const speciesBase =
      this.currentSpeciesId === 'trike_baby'
        ? 0.175
        : this.currentSpeciesId === 'brachio_baby'
          ? 0.16
          : this.currentSpeciesId === 'ptero_mini'
            ? 0.145
            : 0.14;
    let hatExtra = 0;
    if (this.equippedHatId === 'wizard_hat') hatExtra = 0.115;
    else if (this.equippedHatId === 'santa_hat') hatExtra = 0.095;
    else if (this.equippedHatId === 'rescue_helmet') hatExtra = 0.072;
    else if (this.equippedHatId === 'stargazer_beret') hatExtra = 0.068;
    else if (this.equippedHatId === 'sheriff_hat') hatExtra = 0.062;
    else if (this.equippedHatId === 'explorer_hat') hatExtra = 0.055;
    else if (this.equippedHatId === 'golden_crown') hatExtra = 0.048;
    else if (this.equippedHatId === 'courier_cap') hatExtra = 0.042;
    return (speciesBase + hatExtra) * s;
  }

  /** World-space midpoint directly beneath grasping hind talons (used for Pterodactyl amber-stone carrying!). */
  public getTalonWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    if (this.footL && this.footR) {
      this.footL.getWorldPosition(out);
      this.footR.getWorldPosition(this.scratchFootR);
      out.add(this.scratchFootR).multiplyScalar(0.5);
      out.y -= 0.025 * this.root.scale.y;
      return out;
    }
    return out.set(
      this.root.position.x,
      this.root.position.y + 0.04 * this.root.scale.y,
      this.root.position.z,
    );
  }

  public getForwardDirection(out: THREE.Vector3): THREE.Vector3 {
    return out.set(Math.sin(this.root.rotation.y), 0, Math.cos(this.root.rotation.y)).normalize();
  }

  /**
   * Tests a bare hand or controller point against bone-bound tactile zones.
   * For Mini Pterodactyl, detects Cranial Crest & Wing Shoulder grooming zones in addition to head!
   */
  public hitTestPointZone(worldPoint: THREE.Vector3): PetZone | null {
    if (!this.root.visible) return null;
    const scale = this.root.scale.y;

    if (this.currentSpeciesId === 'ptero_mini') {
      // 1. Cranial Crest zone (above & behind head)
      if (this.headBone) {
        this.headBone.getWorldPosition(this.scratchZone);
        this.scratchZone.y += 0.075 * scale;
        this.scratchZone.x -= Math.sin(this.root.rotation.y) * 0.035 * scale;
        this.scratchZone.z -= Math.cos(this.root.rotation.y) * 0.035 * scale;
        if (worldPoint.distanceTo(this.scratchZone) < 0.11 * scale) {
          return 'crest';
        }
      }
      // 2. Wing shoulder / folded wing preen zones
      for (const wb of [this.wingUpperL, this.wingUpperR, this.wingForearmL, this.wingForearmR]) {
        if (!wb) continue;
        wb.getWorldPosition(this.scratchZone);
        if (worldPoint.distanceTo(this.scratchZone) < 0.11 * scale) {
          return 'wing';
        }
      }
    }

    if (this.currentSpeciesId === 'trike_baby' && this.headBone) {
      // 1. Wide Scalloped Frill edge zone (above & behind head)
      this.headBone.getWorldPosition(this.scratchZone);
      this.scratchZone.y += 0.095 * scale;
      this.scratchZone.x -= Math.sin(this.root.rotation.y) * 0.025 * scale;
      this.scratchZone.z -= Math.cos(this.root.rotation.y) * 0.025 * scale;
      if (worldPoint.distanceTo(this.scratchZone) < 0.14 * scale) {
        return 'frill';
      }
      // 2. Brow Horn-Base zone (upper forehead & baby horns)
      this.headBone.getWorldPosition(this.scratchZone);
      this.scratchZone.y += 0.068 * scale;
      this.scratchZone.x += Math.sin(this.root.rotation.y) * 0.072 * scale;
      this.scratchZone.z += Math.cos(this.root.rotation.y) * 0.072 * scale;
      if (worldPoint.distanceTo(this.scratchZone) < 0.105 * scale) {
        return 'horns';
      }
    }

    if (this.currentSpeciesId === 'brachio_baby') {
      // 1. Iconic Smooth Forehead Dome grooming zone
      if (this.headBone) {
        this.headBone.getWorldPosition(this.scratchZone);
        this.scratchZone.y += 0.068 * scale;
        if (worldPoint.distanceTo(this.scratchZone) < 0.11 * scale) {
          return 'dome';
        }
      }
      // 2. Graceful Long-Neck sweeping hug/rub zone
      if (this.neckBone) {
        this.neckBone.getWorldPosition(this.scratchZone);
        this.scratchZone.y += 0.08 * scale;
        if (worldPoint.distanceTo(this.scratchZone) < 0.13 * scale) {
          return 'long_neck';
        }
      }
    }

    // 1. Head pat zone (top/snout)
    if (this.headBone) {
      this.headBone.getWorldPosition(this.scratchZone);
      this.scratchZone.y += 0.03 * scale;
      if (worldPoint.distanceTo(this.scratchZone) < 0.14 * scale) {
        return 'head';
      }
    }

    // 2. Chin rub zone
    if (this.jawBone) {
      this.jawBone.getWorldPosition(this.scratchZone);
      if (worldPoint.distanceTo(this.scratchZone) < 0.1 * scale) {
        return 'chin';
      }
    }

    // 3. Belly tickle zone
    if (this.spineBone) {
      this.spineBone.getWorldPosition(this.scratchZone);
      if (worldPoint.distanceTo(this.scratchZone) < 0.14 * scale) {
        return 'belly';
      }
    }

    return null;
  }

  /**
   * Desktop raycast check against tactile petting zones (Crest/Wings/Head for Pterodactyl, Head/Belly for T-Rex!).
   */
  public raycastPetZone(ray: THREE.Ray): PetZone | null {
    if (!this.root.visible) return null;
    const scale = this.root.scale.y;

    if (this.currentSpeciesId === 'ptero_mini') {
      if (this.headBone) {
        this.headBone.getWorldPosition(this.scratchZone);
        this.scratchZone.y += 0.075 * scale;
        this.scratchZone.x -= Math.sin(this.root.rotation.y) * 0.035 * scale;
        this.scratchZone.z -= Math.cos(this.root.rotation.y) * 0.035 * scale;
        this.scratchSphere.set(this.scratchZone, 0.095 * scale);
        if (ray.intersectsSphere(this.scratchSphere)) return 'crest';
      }
      for (const wb of [this.wingUpperL, this.wingUpperR, this.wingForearmL, this.wingForearmR]) {
        if (!wb) continue;
        wb.getWorldPosition(this.scratchZone);
        this.scratchSphere.set(this.scratchZone, 0.105 * scale);
        if (ray.intersectsSphere(this.scratchSphere)) return 'wing';
      }
    }

    if (this.currentSpeciesId === 'trike_baby' && this.headBone) {
      this.headBone.getWorldPosition(this.scratchZone);
      this.scratchZone.y += 0.095 * scale;
      this.scratchZone.x -= Math.sin(this.root.rotation.y) * 0.025 * scale;
      this.scratchZone.z -= Math.cos(this.root.rotation.y) * 0.025 * scale;
      this.scratchSphere.set(this.scratchZone, 0.13 * scale);
      if (ray.intersectsSphere(this.scratchSphere)) return 'frill';

      this.headBone.getWorldPosition(this.scratchZone);
      this.scratchZone.y += 0.068 * scale;
      this.scratchZone.x += Math.sin(this.root.rotation.y) * 0.072 * scale;
      this.scratchZone.z += Math.cos(this.root.rotation.y) * 0.072 * scale;
      this.scratchSphere.set(this.scratchZone, 0.095 * scale);
      if (ray.intersectsSphere(this.scratchSphere)) return 'horns';
    }

    if (this.currentSpeciesId === 'brachio_baby') {
      if (this.headBone) {
        this.headBone.getWorldPosition(this.scratchZone);
        this.scratchZone.y += 0.068 * scale;
        this.scratchSphere.set(this.scratchZone, 0.095 * scale);
        if (ray.intersectsSphere(this.scratchSphere)) return 'dome';
      }
      if (this.neckBone) {
        this.neckBone.getWorldPosition(this.scratchZone);
        this.scratchZone.y += 0.08 * scale;
        this.scratchSphere.set(this.scratchZone, 0.115 * scale);
        if (ray.intersectsSphere(this.scratchSphere)) return 'long_neck';
      }
    }

    if (this.headBone) {
      this.headBone.getWorldPosition(this.scratchZone);
      this.scratchZone.y += 0.03 * scale;
      this.scratchSphere.set(this.scratchZone, 0.125 * scale);
      if (ray.intersectsSphere(this.scratchSphere)) return 'head';
    }
    if (this.spineBone) {
      this.spineBone.getWorldPosition(this.scratchZone);
      this.scratchSphere.set(this.scratchZone, 0.125 * scale);
      if (ray.intersectsSphere(this.scratchSphere)) return 'belly';
    }
    return null;
  }

  public playClip(name: DinoClipName, fadeSec = 0.18, clipNonce = -1, forceLoop = false): void {
    if (!this.mixer) return;
    const shouldLoop = forceLoop || LOOPING_CLIPS.has(name);
    this.clipBlender.play(name, fadeSec, shouldLoop, clipNonce);
  }

  /**
   * Plays an elastic growth pop and floats a spinning 3D preview of a newly unlocked
   * wearable (or golden star) above the dino so Quest 3, Tablet, and Desktop players
   * see their reward right in the 3D room!
   */
  public triggerLevelUpReveal(unlockedWearable?: WearableId): void {
    this.levelUpBounceTimer = 0.85;
    if (this.unlockRevealChild) {
      this.unlockRevealGroup.remove(this.unlockRevealChild);
      if (this.unlockRevealOwnsFallback && this.unlockRevealChild instanceof THREE.Mesh) {
        this.unlockRevealChild.geometry.dispose();
        const mat = this.unlockRevealChild.material;
        if (Array.isArray(mat)) {
          for (const m of mat) m.dispose();
        } else {
          mat.dispose();
        }
      }
      this.unlockRevealChild = null;
      this.unlockRevealOwnsFallback = false;
    }
    const preview = unlockedWearable ? this.cloneWearableIcon(unlockedWearable) : null;
    if (preview) {
      preview.scale.setScalar(1.35);
      this.unlockRevealChild = preview;
      this.unlockRevealOwnsFallback = false;
    } else {
      const star = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.055, 0),
        new THREE.MeshStandardMaterial({
          color: 0xffd84d,
          emissive: 0xd99b1e,
          emissiveIntensity: 0.55,
          roughness: 0.22,
        }),
      );
      this.unlockRevealChild = star;
      this.unlockRevealOwnsFallback = true;
    }
    this.unlockRevealGroup.add(this.unlockRevealChild);
    this.unlockRevealGroup.visible = true;
    this.unlockRevealTimer = this.unlockRevealDuration;
  }

  /**
   * Short (~0.62s) non-interrupting procedural cheer reaction for Mood-Match XP:
   * squash-and-stretch mini-hop, playful 2-beat wiggle, Pterodactyl happy wing-flutter,
   * and an expanding golden halo ring above the dino's head (zero text!).
   */
  public triggerMoodCheer(): void {
    this.moodCheerTimer = this.moodCheerDuration;
    this.cheerHaloTimer = this.cheerHaloDuration;
    this.cheerHaloMesh.visible = true;
  }

  public resetVisualScale(): void {
    this.visualScale = -1;
    this.levelUpBounceTimer = 0;
    this.moodCheerTimer = 0;
    this.cheerHaloTimer = 0;
    this.cheerHaloMesh.visible = false;
  }

  public update(dt: number, snapshot: BrainSnapshot, playerHeadWorld: THREE.Vector3): void {
    const isVisible = !this.hiddenByRoster && snapshot.state !== 'EGG_IDLE';
    this.root.visible = isVisible;
    if (!isVisible) return;

    // Guard against any non-finite pose values so the SkinnedMesh matrix can never collapse to NaN!
    const safeX = Number.isFinite(snapshot.x) ? snapshot.x : 0;
    const safeY = Number.isFinite(snapshot.y) ? snapshot.y : 0;
    const safeZ = Number.isFinite(snapshot.z) ? snapshot.z : 0;
    const safePitch = Number.isFinite(snapshot.pitch) ? snapshot.pitch : 0;
    const safeYaw = Number.isFinite(snapshot.yaw) ? snapshot.yaw : 0;
    const safeRoll = Number.isFinite(snapshot.roll) ? snapshot.roll : 0;
    const safeScale = Number.isFinite(snapshot.scale) && snapshot.scale > 0.1 ? snapshot.scale : 1;

    // Smooth scale growth lerp + joyful elastic bounce on Bond level-up!
    if (this.visualScale <= 0) {
      this.visualScale = safeScale;
    } else {
      this.visualScale += (safeScale - this.visualScale) * (1 - Math.exp(-dt * 4.5));
    }
    let bounceMult = 1;
    if (this.levelUpBounceTimer > 0) {
      this.levelUpBounceTimer = Math.max(0, this.levelUpBounceTimer - dt);
      const u = 1 - this.levelUpBounceTimer / 0.85;
      bounceMult = 1 + Math.sin(u * Math.PI * 2.5) * 0.12 * (1 - u);
    }

    // Crisp Mood-Match procedural cheer: squash-and-stretch mini-hop + playful 2-beat wiggle!
    let cheerLiftY = 0;
    let cheerRoll = 0;
    let cheerScaleY = 1;
    let cheerScaleXZ = 1;
    let cheerPhase = 0;
    let cheerEnv = 0;
    if (this.moodCheerTimer > 0) {
      this.moodCheerTimer = Math.max(0, this.moodCheerTimer - dt);
      cheerPhase = 1 - this.moodCheerTimer / this.moodCheerDuration;
      cheerEnv = Math.sin(cheerPhase * Math.PI); // Smooth 0 -> 1 -> 0 envelope
      const hopArc = Math.sin(cheerPhase * Math.PI);
      const canLift = !snapshot.isFlying && !snapshot.isHandPerched && !snapshot.isWallClinging;
      cheerLiftY = canLift ? hopArc * 0.048 * this.visualScale : 0;
      cheerRoll = Math.sin(cheerPhase * Math.PI * 4) * 0.11 * (1 - cheerPhase * 0.65);
      cheerScaleY = 1 + Math.sin(cheerPhase * Math.PI * 2) * 0.12 * (1 - cheerPhase * 0.45);
      cheerScaleXZ = 1 / Math.sqrt(Math.max(0.75, cheerScaleY));
    }

    const hideCrouch = Number.isFinite(snapshot.underTableCrouch)
      ? Math.max(0, Math.min(1, snapshot.underTableCrouch))
      : 0;
    const isHidingOrPeeking =
      snapshot.state === 'UNDER_HIDE' ||
      snapshot.state === 'UNDER_PEEK' ||
      snapshot.state === 'HIDE_APPROACH';
    const crouchFit = computeUnderFurnitureCrouch(
      this.currentSpeciesId,
      snapshot.clip,
      this.visualScale,
      hideCrouch,
      snapshot.overheadCeilingY,
      safeY,
      this.equippedHatId,
      isHidingOrPeeking,
    );
    const effectiveBounce = crouchFit.suppressVerticalBounce ? 1 : bounceMult;
    const effectiveCheerLiftY = crouchFit.suppressVerticalBounce ? 0 : cheerLiftY;
    const effectiveCheerScaleY = crouchFit.suppressVerticalBounce ? 1 : cheerScaleY;
    const effectiveCheerScaleXZ = crouchFit.suppressVerticalBounce ? 1 : cheerScaleXZ;
    if (this.arriveBloomTimer > 0) {
      this.arriveBloomTimer = Math.max(0, this.arriveBloomTimer - dt);
    }
    const arriveMult =
      this.arriveBloomTimer > 0
        ? Math.max(
            0.05,
            1 -
              Math.exp(-8.5 * (1 - this.arriveBloomTimer / 0.34)) *
                Math.cos((1 - this.arriveBloomTimer / 0.34) * Math.PI * 2.2),
          )
        : 1;
    const farewellP = snapshot.buddyFarewellProgress01;
    const farewellMult = farewellP > 0.65 ? Math.max(0.02, 1 - (farewellP - 0.65) / 0.35) : 1;

    if (snapshot.bandBeatNonce !== this.lastBandBeatNonce) {
      this.lastBandBeatNonce = snapshot.bandBeatNonce;
      if (snapshot.state === 'BUDDY_BAND_JAM') {
        this.bandBounceTimer = 0.28;
      }
    }
    let bandScaleY = 1;
    let bandScaleXZ = 1;
    if (this.bandBounceTimer > 0) {
      this.bandBounceTimer = Math.max(0, this.bandBounceTimer - dt);
      const bp = 1 - this.bandBounceTimer / 0.28;
      const wave = Math.sin(bp * Math.PI);
      bandScaleY = 1 + wave * 0.085;
      bandScaleXZ = 1 / Math.sqrt(bandScaleY);
    }

    const baseScale = this.visualScale * effectiveBounce * arriveMult * farewellMult;
    const tugLiftY = snapshot.tugLift01 * 0.024;
    const tugLiftPitch = -snapshot.tugLift01 * 0.16;
    this.root.position.set(safeX, safeY + effectiveCheerLiftY + tugLiftY, safeZ);
    this.root.rotation.set(safePitch + tugLiftPitch, safeYaw, safeRoll + cheerRoll, 'YXZ');
    this.root.scale.set(
      baseScale * effectiveCheerScaleXZ * crouchFit.scaleXZ * bandScaleXZ,
      baseScale * effectiveCheerScaleY * crouchFit.scaleY * bandScaleY,
      baseScale * effectiveCheerScaleXZ * crouchFit.scaleXZ * bandScaleXZ,
    );

    if (this.focusRingTimer > 0) {
      this.focusRingTimer = Math.max(0, this.focusRingTimer - dt);
      const u = 1 - this.focusRingTimer / this.focusRingDuration;
      const pulse = 0.92 + u * 0.22;
      this.focusRingMesh.scale.set(pulse, 1, pulse);
      this.focusRingMat.opacity = Math.sin(Math.min(1, u) * Math.PI) * 0.65;
      this.focusRingMesh.visible = this.focusRingTimer > 0;
    } else if (this.focusRingMesh.visible) {
      this.focusRingMesh.visible = false;
    }

    if (this.cheerHaloTimer > 0) {
      this.cheerHaloTimer = Math.max(0, this.cheerHaloTimer - dt);
      const t = 1 - this.cheerHaloTimer / this.cheerHaloDuration;
      const baseH =
        this.currentSpeciesId === 'brachio_baby'
          ? 0.54
          : this.currentSpeciesId === 'ptero_mini'
            ? 0.34
            : 0.42;
      this.cheerHaloMesh.position.set(0, baseH + t * 0.14, 0);
      this.cheerHaloMesh.scale.setScalar(0.42 + t * 1.15);
      this.cheerHaloMat.opacity = Math.sin(t * Math.PI) * 0.85;
      if (this.cheerHaloTimer <= 0) {
        this.cheerHaloMesh.visible = false;
      }
    }

    if (this.unlockRevealTimer > 0) {
      this.unlockRevealTimer = Math.max(0, this.unlockRevealTimer - dt);
      const elapsed = this.unlockRevealDuration - this.unlockRevealTimer;
      const fadeIn = Math.min(1, elapsed / 0.25);
      const fadeOut = Math.min(1, this.unlockRevealTimer / 0.45);
      const popScale = Math.max(0.001, fadeIn * fadeOut);
      const baseH =
        this.currentSpeciesId === 'brachio_baby'
          ? 0.66
          : this.currentSpeciesId === 'ptero_mini'
            ? 0.46
            : 0.56;
      this.unlockRevealGroup.position.set(0, baseH + Math.sin(elapsed * 4.2) * 0.025 + elapsed * 0.02, 0);
      this.unlockRevealGroup.rotation.y = elapsed * 2.8;
      this.unlockRevealGroup.scale.setScalar(popScale);
      if (this.unlockRevealTimer <= 0) {
        this.unlockRevealGroup.visible = false;
      }
    }

    // Grounded Contact AO disc complements the real directional shadow right under the toes,
    // and fades smoothly away when flying or leaping so only the authentic directional silhouette casts below!
    const contactFade = Math.max(0, 1 - Math.max(0, snapshot.airborneHeight) / 0.26);
    const showContactAo = !snapshot.isHandPerched && !snapshot.isWallClinging && contactFade > 0.02;
    this.shadowMesh.visible = showContactAo;
    if (showContactAo) {
      const baseScaleAo =
        this.currentSpeciesId === 'brachio_baby'
          ? 1.12
          : this.currentSpeciesId === 'trike_baby'
            ? 1.06
            : this.currentSpeciesId === 'ptero_mini'
              ? 0.85
              : 1.0;
      const sleepStretch = snapshot.state === 'SLEEPING' ? 1.15 : 1.0;
      this.shadowMesh.scale.setScalar(baseScaleAo * sleepStretch * (0.85 + 0.15 * contactFade));
      this.shadowMesh.position.y = 0.003;
      const shadowMat = this.shadowMesh.material as THREE.MeshBasicMaterial;
      shadowMat.opacity = contactFade;
    }

    // Loop happy_dance seamlessly during Lv 6 trick_serenade (2.35s) so body never freezes on the final 0.85s!
    const forceLoopSerenade = snapshot.activeTrick === 'trick_serenade' && snapshot.clip === 'happy_dance';
    const clipFadeSec =
      snapshot.clip === 'hatch_pop' ? 0.0 : this.currentSpeciesId === 'ptero_mini' ? 0.22 : 0.16;
    this.playClip(snapshot.clip, clipFadeSec, snapshot.clipNonce, forceLoopSerenade);

    // Restore ONLY previous frame's post-mixer (pre-overlay) quaternions before mixer.update().
    // This undoes procedural overlays without overwriting with T-pose restQuat, so Three.js PropertyMixer's
    // dirty-check cache (skipping setValue when keyframes hold constant) NEVER snaps bones to T-pose!
    if (this.hasRestQuats) {
      if (this.neckBone) this.neckBone.quaternion.copy(this.neckAnimQuat);
      if (this.neck2Bone) this.neck2Bone.quaternion.copy(this.neck2AnimQuat);
      if (this.neck3Bone) this.neck3Bone.quaternion.copy(this.neck3AnimQuat);
      if (this.headBone) this.headBone.quaternion.copy(this.headAnimQuat);
      if (this.jawBone) this.jawBone.quaternion.copy(this.jawAnimQuat);
      if (this.tailBone1) this.tailBone1.quaternion.copy(this.tail1AnimQuat);
      if (this.tailBone2) this.tailBone2.quaternion.copy(this.tail2AnimQuat);
      if (this.wingUpperL) this.wingUpperL.quaternion.copy(this.wingUpperLAnimQuat);
      if (this.wingUpperR) this.wingUpperR.quaternion.copy(this.wingUpperRAnimQuat);
      if (this.wingForearmL) this.wingForearmL.quaternion.copy(this.wingForearmLAnimQuat);
      if (this.wingForearmR) this.wingForearmR.quaternion.copy(this.wingForearmRAnimQuat);
    }

    if (this.mixer) {
      // Visibly stretch chewing rhythm on Treat #3 slow-chew (synced with PetBrain's SLOW_CHEW_ANIM_SCALE!)
      const animDt = snapshot.isSlowChewing ? dt * SLOW_CHEW_ANIM_SCALE : dt;
      this.clipBlender.step(animDt);
      this.mixer.update(animDt);
    }

    // Snapshot post-mixer animated quaternions BEFORE layering procedural overlays
    if (this.hasRestQuats) {
      if (this.neckBone) this.neckAnimQuat.copy(this.neckBone.quaternion);
      if (this.neck2Bone) this.neck2AnimQuat.copy(this.neck2Bone.quaternion);
      if (this.neck3Bone) this.neck3AnimQuat.copy(this.neck3Bone.quaternion);
      if (this.headBone) this.headAnimQuat.copy(this.headBone.quaternion);
      if (this.jawBone) this.jawAnimQuat.copy(this.jawBone.quaternion);
      if (this.tailBone1) this.tail1AnimQuat.copy(this.tailBone1.quaternion);
      if (this.tailBone2) this.tail2AnimQuat.copy(this.tailBone2.quaternion);
      if (this.wingUpperL) this.wingUpperLAnimQuat.copy(this.wingUpperL.quaternion);
      if (this.wingUpperR) this.wingUpperRAnimQuat.copy(this.wingUpperR.quaternion);
      if (this.wingForearmL) this.wingForearmLAnimQuat.copy(this.wingForearmL.quaternion);
      if (this.wingForearmR) this.wingForearmRAnimQuat.copy(this.wingForearmR.quaternion);
    }

    // Living Mood Body Language, Procedural Blinking & Baked Morph-Target Expressions!
    this.expressionClock += dt;
    this.moodBreathClock +=
      dt * (snapshot.mood === 'sleepy' ? 0.65 : snapshot.mood === 'playful' ? 1.45 : 1.0);
    const isCalmMoodState =
      snapshot.state === 'IDLE' ||
      snapshot.state === 'WANDER' ||
      snapshot.state === 'APPROACH_PLAYER' ||
      snapshot.state === 'HIGH_ROOSTED' ||
      snapshot.state === 'HAND_PERCHED';
    const isBlissTouch =
      snapshot.state === 'PETTED' ||
      snapshot.state === 'TICKLED' ||
      snapshot.state === 'GROOMING_PREEN' ||
      snapshot.state === 'NECK_HUG';

    // Organic natural blink cycle (every ~2.8–5.0s, paused while sleeping)
    let naturalBlink = 0;
    if (snapshot.state !== 'SLEEPING') {
      if (this.blinkProgress > 0) {
        this.blinkProgress += dt / 0.17;
        if (this.blinkProgress >= 1) {
          this.blinkProgress = 0;
          this.blinkTimer = 2.6 + (Math.sin(this.expressionClock * 13.7) * 0.5 + 0.5) * 2.4;
        } else {
          naturalBlink = Math.sin(this.blinkProgress * Math.PI);
        }
      } else {
        this.blinkTimer -= dt;
        if (this.blinkTimer <= 0) {
          this.blinkProgress = 0.01;
        }
      }
    }

    // Suppress random bilateral ambient blink during authored wink/nuzzle/comedy clips!
    const suppressAmbientBlink = AMBIENT_BLINK_SUPPRESSED_CLIPS.has(snapshot.clip);
    let targetSmile = 0;
    let targetBlink = suppressAmbientBlink ? 0 : naturalBlink;
    let targetPuff = 0;
    let targetFierce = 0;

    if (snapshot.fullTummyDeclineActive) {
      targetPuff = 0.95;
      targetSmile = 0.58;
      targetBlink = Math.max(targetBlink, 0.35);
    } else if (snapshot.state === 'EATING') {
      if (snapshot.eatingTreatType === 'pepper' && snapshot.eatingBiteStage >= 1) {
        // Spicy pepper realization beat right after tip-bite before SNEEZING!
        targetFierce = 0.45;
        targetPuff = 0.35;
        targetBlink = 0;
      } else if (snapshot.eatingGulping) {
        // Blissful crescent-eye swallow settle after f35 gulp!
        targetSmile = 0.95;
        targetBlink = Math.max(targetBlink, 0.78);
        targetPuff = 0;
      } else if (snapshot.isSlowChewing) {
        const chewWave = 0.5 + 0.5 * Math.sin(this.expressionClock * 5.6); // 0.89 Hz (< 1.5 Hz safe!)
        targetSmile = 0.78;
        targetBlink = Math.max(targetBlink, 0.62);
        targetPuff = snapshot.eatingBiteStage >= 1 ? 0.55 + chewWave * 0.3 : 0.2;
      } else {
        const chewWave = 0.5 + 0.5 * Math.sin(this.expressionClock * 7.8); // 1.24 Hz (< 1.5 Hz safe!)
        targetSmile = 0.68;
        targetPuff = snapshot.eatingBiteStage >= 1 ? 0.48 + chewWave * 0.34 : 0.15;
      }
    } else if (snapshot.isSlowChewing) {
      targetSmile = 0.72;
      targetBlink = Math.max(targetBlink, 0.62);
    } else if (isBlissTouch) {
      targetSmile = 0.82;
      targetBlink = Math.max(targetBlink, 0.68);
    } else if (snapshot.sneezeInhaling) {
      // Only puff cheeks during inhale so baked cheek deflation plays cleanly on/after ACHOO blast!
      targetPuff = 0.85;
    } else if (snapshot.state === 'SNOW_REACT') {
      if (snapshot.snowReactKind === 'brain_freeze' && snapshot.snowReactPhase === 1) {
        targetFierce = 0.72;
        targetPuff = 0.55;
      } else if (snapshot.snowReactKind === 'horn_kebab' && snapshot.snowReactPhase >= 1) {
        targetFierce = 0.75;
      } else {
        targetSmile = 0.58;
      }
    } else if (snapshot.state === 'SNOWMAN_SMASH') {
      if (snapshot.snowmanSmashPhase === 'celebrate') {
        targetSmile = 0.92;
        targetBlink = Math.max(targetBlink, 0.38);
      } else {
        targetFierce = 0.88;
      }
    } else if (snapshot.state === 'TRICK') {
      if (snapshot.activeTrick === 'trick_rawr') {
        targetFierce = 0.85;
      } else if (snapshot.activeTrick === 'yawn_stretch') {
        targetBlink = Math.max(targetBlink, 0.78);
      } else if (snapshot.activeTrick === 'trick_serenade') {
        targetSmile = 0.82;
        targetBlink = Math.max(targetBlink, 0.35);
      } else if (snapshot.activeTrick === 'curious_tilt') {
        targetSmile = 0.45;
      } else {
        targetSmile = 0.86;
      }
    } else if (snapshot.state === 'TUG_PULL') {
      targetFierce = 0.72 + snapshot.tugTension01 * 0.25;
      targetSmile = 0.34;
      targetPuff = snapshot.tugTension01 * 0.24;
    } else if (snapshot.state === 'TUG_APPROACH') {
      targetFierce = 0.68;
      targetSmile = 0.42;
    } else if (
      snapshot.state === 'SPAR_PREP' ||
      snapshot.state === 'SPAR_CHARGE' ||
      snapshot.state === 'BUDDY_SPAR' ||
      snapshot.state === 'FIREFLY_STALK' ||
      snapshot.state === 'MELON_CHASE'
    ) {
      targetFierce = snapshot.state === 'FIREFLY_STALK' || snapshot.state === 'MELON_CHASE' ? 0.65 : 0.85;
    } else if (
      snapshot.state === 'HAPPY_HOP' ||
      snapshot.state === 'STOMP_DANCE' ||
      snapshot.state === 'TUG_RETURN' ||
      snapshot.state === 'BUDDY_GREET' ||
      snapshot.state === 'SPAR_BOOP' ||
      snapshot.state === 'MELON_NUDGE' ||
      snapshot.state === 'FIREFLY_POUNCE' ||
      snapshot.state === 'BUBBLE_POP' ||
      snapshot.state === 'RING_TOSS_CATCH' ||
      snapshot.state === 'XYLOPHONE_PLAY' ||
      snapshot.state === 'GIFT_BRING' ||
      snapshot.state === 'THERMAL_SOAR' ||
      snapshot.state === 'HOOP_RUN' ||
      snapshot.state === 'BUDDY_PLAY' ||
      snapshot.state === 'BUDDY_CHEER' ||
      snapshot.state === 'BUDDY_GATHER_POSE' ||
      snapshot.state === 'BUDDY_PASS' ||
      snapshot.state === 'BUDDY_CUDDLE_JOIN' ||
      snapshot.state === 'BUDDY_BAND_JAM' ||
      snapshot.state === 'BUDDY_SKY_BOOP' ||
      snapshot.state === 'BUDDY_FAREWELL' ||
      snapshot.state === 'FETCH_CHASE' ||
      snapshot.state === 'FETCH_RETURN' ||
      snapshot.state === 'SURPRISE_EMOTE' ||
      snapshot.menuAnticipationActive ||
      snapshot.waitingForHeldTreat
    ) {
      targetSmile = 0.76;
    } else if (snapshot.state === 'UNDER_PEEK' || snapshot.state === 'TABLE_PEEK') {
      targetSmile = 0.62;
    } else if (isCalmMoodState) {
      const mInt = Math.max(0.35, Math.min(1, snapshot.moodIntensity));
      if (snapshot.mood === 'affectionate') {
        targetSmile = 0.52 * mInt;
      } else if (snapshot.mood === 'playful') {
        targetSmile = 0.38 * mInt;
        targetFierce = 0.24 * mInt;
      } else if (snapshot.mood === 'sleepy') {
        targetBlink = Math.max(targetBlink, 0.42 * mInt);
      } else if (snapshot.mood === 'hungry') {
        targetSmile = 0.1;
      }
    }

    if (
      snapshot.slowPetCalm01 > 0.2 &&
      (snapshot.state === 'PETTED' || snapshot.state === 'GROOMING_PREEN')
    ) {
      targetBlink = Math.max(targetBlink, 0.35 + snapshot.slowPetCalm01 * 0.55);
      targetSmile = Math.max(targetSmile, 0.72);
    }

    const mBlend = 1 - Math.exp(-dt * 9.0);
    this.smileBlend += (targetSmile - this.smileBlend) * mBlend;
    this.blinkBlend += (targetBlink - this.blinkBlend) * (1 - Math.exp(-dt * 18.0));
    this.puffBlend += (targetPuff - this.puffBlend) * mBlend;
    this.fierceBlend += (targetFierce - this.fierceBlend) * mBlend;

    for (let i = 0; i < this.morphMeshes.length; i++) {
      const entry = this.morphMeshes[i];
      const inf = entry.mesh.morphTargetInfluences;
      if (!inf) continue;
      if (entry.smileIdx >= 0) inf[entry.smileIdx] = Math.max(inf[entry.smileIdx], this.smileBlend);
      if (entry.blinkIdx >= 0) inf[entry.blinkIdx] = Math.max(inf[entry.blinkIdx], this.blinkBlend);
      if (entry.puffIdx >= 0) inf[entry.puffIdx] = Math.max(inf[entry.puffIdx], this.puffBlend);
      if (entry.fierceIdx >= 0) inf[entry.fierceIdx] = Math.max(inf[entry.fierceIdx], this.fierceBlend);
    }

    // Mood-, anticipation-, & Playdate-sync procedural tail-wag tells (layered cleanly after mixer; <= 1.45 Hz safe!)
    if (this.tailBone1 && snapshot.state !== 'SLEEPING') {
      const isPlaydateSyncWag =
        snapshot.state === 'BUDDY_GREET' ||
        snapshot.state === 'BUDDY_CUDDLE_JOIN' ||
        snapshot.state === 'BUDDY_BAND_JAM' ||
        snapshot.state === 'BUDDY_CHEER' ||
        snapshot.state === 'BUDDY_PARADE' ||
        snapshot.state === 'BUDDY_GATHER_POSE';
      const isCalmCuddle = snapshot.state === 'BUDDY_CUDDLE_JOIN' && snapshot.slowPetCalm01 > 0.15;
      const wagSpeed = isCalmCuddle
        ? 3.2
        : isPlaydateSyncWag
          ? 7.6
          : isBlissTouch || snapshot.menuAnticipationActive || snapshot.waitingForHeldTreat
            ? 9.2
            : snapshot.mood === 'playful'
              ? 6.8
              : snapshot.mood === 'affectionate'
                ? 4.6
                : snapshot.mood === 'sleepy'
                  ? 1.5
                  : 2.6;
      const wagAmp = isCalmCuddle
        ? 0.1
        : isPlaydateSyncWag
          ? 0.14
          : isBlissTouch || snapshot.menuAnticipationActive || snapshot.waitingForHeldTreat
            ? 0.22
            : snapshot.mood === 'playful'
              ? 0.16
              : snapshot.mood === 'affectionate'
                ? 0.14
                : snapshot.mood === 'sleepy'
                  ? 0.03
                  : 0.06;
      const wagClock =
        isPlaydateSyncWag && typeof performance !== 'undefined'
          ? performance.now() * 0.001
          : this.expressionClock;
      const wag = Math.sin(wagClock * wagSpeed) * wagAmp;
      this.scratchLookEuler.set(0, wag, 0, 'YXZ');
      this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
      this.tailBone1.quaternion.multiply(this.scratchLookQuat);
      if (this.tailBone2) {
        this.scratchLookEuler.set(0, wag * 0.75, 0, 'YXZ');
        this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
        this.tailBone2.quaternion.multiply(this.scratchLookQuat);
      }
    }

    // Subtle hungry lip-lick / sniff jaw pulse OR eager held-treat beg bob!
    if (isCalmMoodState && snapshot.mood === 'hungry' && this.jawBone && !snapshot.isSlowChewing) {
      const sniffCycle = Math.sin(this.expressionClock * 2.1);
      if (sniffCycle > 0.78) {
        const lick = (sniffCycle - 0.78) * 0.45;
        this.scratchLookEuler.set(lick, 0, 0, 'XYZ');
        this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
        this.jawBone.quaternion.multiply(this.scratchLookQuat);
      }
    }
    if (
      (snapshot.waitingForHeldTreat || snapshot.menuAnticipationActive) &&
      !crouchFit.suppressVerticalBounce
    ) {
      const perkHop = Math.abs(Math.sin(this.expressionClock * 8.5)) * 0.016 * this.visualScale;
      this.root.position.y += perkHop;
    }

    // Additive procedural head/neck lookAt (tracks treats, ball, firefly, or player's eyes!)
    if (this.headBone) {
      let targetYaw = 0;
      let targetPitch = 0;
      const hasWorldFocus = snapshot.lookAtWorldPoint !== null;
      const allowTrickLook =
        snapshot.state !== 'TRICK' ||
        snapshot.activeTrick === 'trick_highfive' ||
        snapshot.activeTrick === 'curious_tilt';
      const shouldLook =
        (hasWorldFocus || snapshot.lookAtPlayer) &&
        snapshot.state !== 'SNEEZING' &&
        snapshot.state !== 'SLEEPING' &&
        allowTrickLook &&
        snapshot.state !== 'SURPRISE_EMOTE';

      if (shouldLook) {
        this.headBone.getWorldPosition(this.scratchHeadWorld);
        if (snapshot.lookAtWorldPoint) {
          this.scratchTarget.set(
            snapshot.lookAtWorldPoint.x,
            snapshot.lookAtWorldPoint.y,
            snapshot.lookAtWorldPoint.z,
          );
        } else {
          this.scratchTarget.copy(playerHeadWorld);
        }

        this.scratchDir.subVectors(this.scratchTarget, this.scratchHeadWorld);
        const horizDist = Math.hypot(this.scratchDir.x, this.scratchDir.z);

        if (horizDist > 0.08) {
          const worldYaw = Math.atan2(this.scratchDir.x, this.scratchDir.z);
          let relYaw = worldYaw - snapshot.yaw;
          while (relYaw > Math.PI) relYaw -= Math.PI * 2;
          while (relYaw < -Math.PI) relYaw += Math.PI * 2;

          const relPitch = Math.atan2(this.scratchDir.y, horizDist);
          targetYaw = Math.max(-0.55, Math.min(0.55, relYaw));
          targetPitch = Math.max(-0.22, Math.min(crouchFit.maxLookUpPitchRad, relPitch));
        }
      }

      const blend = 1 - Math.exp(-dt * 7.0);
      if (!Number.isFinite(this.lookYaw)) this.lookYaw = 0;
      if (!Number.isFinite(this.lookPitch)) this.lookPitch = 0;
      this.lookYaw += (targetYaw - this.lookYaw) * blend;
      this.lookPitch += (targetPitch - this.lookPitch) * blend;

      // Mood-flavored head tilt (curious roll, sleepy slight droop, affectionate lean)
      let moodHeadPitch = 0;
      let moodHeadRoll = 0;
      if (isCalmMoodState && snapshot.state !== 'TRICK') {
        if (snapshot.mood === 'sleepy') {
          moodHeadPitch = 0.14 * snapshot.moodIntensity;
        } else if (snapshot.mood === 'curious') {
          moodHeadRoll = Math.sin(this.expressionClock * 0.85) * 0.12;
        } else if (snapshot.mood === 'affectionate') {
          moodHeadRoll = Math.sin(this.expressionClock * 1.4) * 0.09;
        } else if (snapshot.mood === 'hungry') {
          moodHeadPitch = 0.06 + Math.sin(this.expressionClock * 2.4) * 0.04;
        }
      }
      const hasLongNeck = Boolean(this.neck2Bone && this.neck3Bone);
      // Soften additive lookAt during authored photo_pose so jaunty head tilt & single-eye wink shine cleanly!
      const poseLookDamp = snapshot.clip === 'photo_pose' ? 0.42 : 1.0;
      const headWeight = (hasLongNeck ? 0.35 : 0.65) * poseLookDamp;
      this.scratchLookEuler.set(
        -this.lookPitch * headWeight + crouchFit.headDuckPitchRad * 0.55 + moodHeadPitch,
        this.lookYaw * headWeight,
        moodHeadRoll,
        'YXZ',
      );
      this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
      this.headBone.quaternion.multiply(this.scratchLookQuat).normalize();

      if (this.neckBone) {
        const w1 = (hasLongNeck ? 0.18 : 0.35) * poseLookDamp;
        this.scratchLookEuler.set(
          -this.lookPitch * w1 + crouchFit.headDuckPitchRad * 0.45,
          this.lookYaw * w1,
          0,
          'YXZ',
        );
        this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
        this.neckBone.quaternion.multiply(this.scratchLookQuat).normalize();
      }
      if (this.neck2Bone) {
        this.scratchLookEuler.set(
          -this.lookPitch * 0.22 * poseLookDamp,
          this.lookYaw * 0.22 * poseLookDamp,
          0,
          'YXZ',
        );
        this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
        this.neck2Bone.quaternion.multiply(this.scratchLookQuat).normalize();
      }
      if (this.neck3Bone) {
        this.scratchLookEuler.set(
          -this.lookPitch * 0.25 * poseLookDamp,
          this.lookYaw * 0.25 * poseLookDamp,
          0,
          'YXZ',
        );
        this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
        this.neck3Bone.quaternion.multiply(this.scratchLookQuat).normalize();
      }
    }

    // Smooth damped procedural beak/snout-peck during Lv 8 XYLOPHONE_PLAY (replaces hard 0-frame clip restart!)
    if (snapshot.xylophoneNoteNonce !== this.lastXyloNoteNonce) {
      this.lastXyloNoteNonce = snapshot.xylophoneNoteNonce;
      if (snapshot.state === 'XYLOPHONE_PLAY') {
        this.xyloPeckTimer = 0.26;
      }
    }
    if (this.xyloPeckTimer > 0) {
      this.xyloPeckTimer = Math.max(0, this.xyloPeckTimer - dt);
      const peckPhase = 1 - this.xyloPeckTimer / 0.26;
      const peckArc = Math.sin(peckPhase * Math.PI);
      const peckPitch = peckArc * (this.currentSpeciesId === 'brachio_baby' ? 0.28 : 0.42);
      if (this.neckBone) {
        this.scratchLookEuler.set(peckPitch * 0.55, 0, 0, 'XYZ');
        this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
        this.neckBone.quaternion.multiply(this.scratchLookQuat).normalize();
      }
      if (this.headBone) {
        this.scratchLookEuler.set(peckPitch * 0.45, 0, 0, 'XYZ');
        this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
        this.headBone.quaternion.multiply(this.scratchLookQuat).normalize();
      }
    }

    // Playdate 2.0: Gentle damped musical head-nod during Dino Band Jam & calm ~0.4 Hz lullaby sway!
    if (this.bandBounceTimer > 0 && this.headBone) {
      const bp = 1 - this.bandBounceTimer / 0.28;
      const nod = Math.sin(bp * Math.PI) * 0.24;
      this.scratchLookEuler.set(nod, 0, Math.sin(bp * Math.PI) * 0.08, 'XYZ');
      this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
      this.headBone.quaternion.multiply(this.scratchLookQuat).normalize();
    } else if (snapshot.slowPetCalm01 > 0.15 && this.headBone) {
      // Strictly <= 0.45 Hz calm breathing lullaby sway (E7 Slow Light pattern)
      const sway = Math.sin(this.expressionClock * 2.5) * 0.09 * snapshot.slowPetCalm01;
      this.scratchLookEuler.set(0.08 * snapshot.slowPetCalm01, 0, sway, 'XYZ');
      this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
      this.headBone.quaternion.multiply(this.scratchLookQuat).normalize();
    }

    // Cold brain-freeze shiver & wet-dog snow shake-off overlays (strictly <= 1.45 Hz comfortable frequency!)
    if (
      snapshot.state === 'SNOW_REACT' &&
      ((snapshot.snowReactKind === 'brain_freeze' && snapshot.snowReactPhase === 1) ||
        snapshot.snowReactKind === 'buddy_shake')
    ) {
      const isFreeze = snapshot.snowReactKind === 'brain_freeze';
      const shakeFreq = isFreeze ? 8.8 : 8.6;
      const shakeAmt = isFreeze ? 0.22 : 0.34;
      const wave = Math.sin(this.expressionClock * shakeFreq) * shakeAmt;
      if (this.headBone) {
        this.scratchLookEuler.set(isFreeze ? -0.14 : 0.04, wave * 0.7, wave, 'YXZ');
        this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
        this.headBone.quaternion.multiply(this.scratchLookQuat).normalize();
      }
      if (this.neckBone) {
        this.scratchLookEuler.set(0, -wave * 0.35, -wave * 0.45, 'YXZ');
        this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
        this.neckBone.quaternion.multiply(this.scratchLookQuat).normalize();
      }
    }

    // #7 Procedural Wing-Stretch & Crest-Display Grooming overlay for Mini Pterodactyl!
    const wantGroom = snapshot.state === 'GROOMING_PREEN' && this.currentSpeciesId === 'ptero_mini';
    this.groomBlend += ((wantGroom ? 1 : 0) - this.groomBlend) * (1 - Math.exp(-dt * 6.5));
    if (this.groomBlend > 0.01) {
      this.groomClock += dt;
      const g = this.groomBlend;
      const breath = Math.sin(this.groomClock * 3.4);
      const isWing = snapshot.groomZone === 'wing';

      // Blissful affectionate crest-lean & gentle sway into the player's fingers
      if (this.headBone) {
        this.scratchLookEuler.set(
          (isWing ? 0.14 : -0.22) * g,
          Math.sin(this.groomClock * 2.2) * 0.18 * g,
          Math.cos(this.groomClock * 2.2) * 0.24 * g,
          'YXZ',
        );
        this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
        this.headBone.quaternion.multiply(this.scratchLookQuat);
      }
      // Graceful wing-shoulder flare & preening stretch!
      const flare = (isWing ? 0.48 : 0.3) * g + breath * 0.07 * g;
      if (this.wingUpperL) {
        this.scratchLookEuler.set(flare * 0.72, 0, -flare * 0.68, 'XYZ');
        this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
        this.wingUpperL.quaternion.multiply(this.scratchLookQuat);
      }
      if (this.wingUpperR) {
        this.scratchLookEuler.set(flare * 0.72, 0, flare * 0.68, 'XYZ');
        this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
        this.wingUpperR.quaternion.multiply(this.scratchLookQuat);
      }
      if (this.wingForearmL) {
        this.scratchLookEuler.set(flare * 0.28, 0, -flare * 0.45, 'XYZ');
        this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
        this.wingForearmL.quaternion.multiply(this.scratchLookQuat);
      }
      if (this.wingForearmR) {
        this.scratchLookEuler.set(flare * 0.28, 0, flare * 0.45, 'XYZ');
        this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
        this.wingForearmR.quaternion.multiply(this.scratchLookQuat);
      }
    }

    // #5 Procedural Wing-Claw Wall-Clinging Pose (splays wing-wrist claws upward & outward against wall/window!)
    const wantWallCling = snapshot.isWallClinging && this.currentSpeciesId === 'ptero_mini';
    this.wallClingBlend += ((wantWallCling ? 1 : 0) - this.wallClingBlend) * (1 - Math.exp(-dt * 8.0));
    if (this.wallClingBlend > 0.01) {
      this.wallClingClock += dt;
      const w = this.wallClingBlend;
      const scan = Math.sin(this.wallClingClock * 1.9) * 0.04 * w;
      if (this.wingUpperL) {
        this.scratchLookEuler.set(0.56 * w + scan, 0.14 * w, -0.42 * w, 'XYZ');
        this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
        this.wingUpperL.quaternion.multiply(this.scratchLookQuat);
      }
      if (this.wingUpperR) {
        this.scratchLookEuler.set(0.56 * w + scan, -0.14 * w, 0.42 * w, 'XYZ');
        this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
        this.wingUpperR.quaternion.multiply(this.scratchLookQuat);
      }
      if (this.wingForearmL) {
        this.scratchLookEuler.set(0.32 * w, 0, -0.26 * w, 'XYZ');
        this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
        this.wingForearmL.quaternion.multiply(this.scratchLookQuat);
      }
      if (this.wingForearmR) {
        this.scratchLookEuler.set(0.32 * w, 0, 0.26 * w, 'XYZ');
        this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
        this.wingForearmR.quaternion.multiply(this.scratchLookQuat);
      }
    }

    // Lv 6 Dino Sing-Along / Serenade rhythmic upward head-sway & melodic jaw singing pulse!
    if (snapshot.activeTrick === 'trick_serenade') {
      this.serenadeClock += dt;
      const sway = Math.sin(this.serenadeClock * 5.2);
      const mouthOpen = Math.max(0, Math.sin(this.serenadeClock * 11.2));
      if (this.headBone) {
        this.scratchLookEuler.set(-0.24 - mouthOpen * 0.08, sway * 0.16, sway * 0.18, 'YXZ');
        this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
        this.headBone.quaternion.multiply(this.scratchLookQuat).normalize();
      }
      if (this.jawBone) {
        this.scratchLookEuler.set(0.08 + mouthOpen * 0.38, 0, 0, 'XYZ');
        this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
        this.jawBone.quaternion.multiply(this.scratchLookQuat).normalize();
      }
    } else {
      this.serenadeClock = 0;
    }

    // Short celebratory head-bob + Pterodactyl happy wing-flutter during Mood-Match cheer!
    if (cheerEnv > 0.01) {
      const bob = Math.sin(cheerPhase * Math.PI * 4) * 0.16 * cheerEnv;
      if (this.headBone) {
        this.scratchLookEuler.set(-0.14 * cheerEnv + bob * 0.5, 0, bob, 'YXZ');
        this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
        this.headBone.quaternion.multiply(this.scratchLookQuat);
      }
      if (
        this.currentSpeciesId === 'ptero_mini' &&
        !snapshot.isFlying &&
        !snapshot.isWallClinging &&
        this.groomBlend < 0.2
      ) {
        const flutter = (0.26 + Math.sin(cheerPhase * Math.PI * 4) * 0.24) * cheerEnv;
        if (this.wingUpperL) {
          this.scratchLookEuler.set(flutter * 0.65, 0, -flutter * 0.72, 'XYZ');
          this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
          this.wingUpperL.quaternion.multiply(this.scratchLookQuat);
        }
        if (this.wingUpperR) {
          this.scratchLookEuler.set(flutter * 0.65, 0, flutter * 0.72, 'XYZ');
          this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
          this.wingUpperR.quaternion.multiply(this.scratchLookQuat);
        }
      }
    }

    // Continuously lock ptero_mini `wing_fold_drape` PSD morph to the live wrist-fold angle (1:1 with ptero_animations.py 68..110 deg!)
    if (this.currentSpeciesId === 'ptero_mini' && this.wingHandL && this.wingHandR) {
      const foldL = this.wingHandLRestQuat.angleTo(this.wingHandL.quaternion);
      const foldR = this.wingHandRRestQuat.angleTo(this.wingHandR.quaternion);
      const minFold = Math.min(foldL, foldR);
      const tFold = Math.max(0, Math.min(1, (minFold - 1.187) / (1.92 - 1.187)));
      const targetDrape = tFold * tFold * (3 - 2 * tFold);
      this.wingDrapeBlend += (targetDrape - this.wingDrapeBlend) * (1 - Math.exp(-dt * 28.0));
      for (let i = 0; i < this.morphMeshes.length; i++) {
        const entry = this.morphMeshes[i];
        const inf = entry.mesh.morphTargetInfluences;
        if (inf && entry.drapeIdx >= 0) {
          inf[entry.drapeIdx] = this.wingDrapeBlend;
        }
      }
    }

    // Advance secondary motion clock unconditionally ONCE per frame so snow props & Brachio rings never freeze or 2x!
    this.santaHatClock += dt;

    // Diegetic 3D High-Five paw-glow invite ring so pre-readers & Quest 3 players immediately see to tap the raised paw!
    if (snapshot.awaitingHighFive) {
      this.highFiveRingMesh.visible = true;
      const pawY =
        this.currentSpeciesId === 'brachio_baby'
          ? 0.34
          : this.currentSpeciesId === 'trike_baby'
            ? 0.22
            : 0.25;
      const pawZ = this.currentSpeciesId === 'brachio_baby' ? 0.24 : 0.19;
      this.highFiveRingMesh.position.set(0.06, pawY, pawZ);
      const pulse = 1.0 + Math.sin(this.santaHatClock * 6.8) * 0.14;
      this.highFiveRingMesh.scale.setScalar(pulse);
      this.highFiveRingMat.opacity = 0.56 + Math.sin(this.santaHatClock * 6.8) * 0.24;
    } else if (this.highFiveRingMesh.visible) {
      this.highFiveRingMesh.visible = false;
      this.highFiveRingMat.opacity = 0;
    }

    // Non-clipping wearable secondary motion & elastic equip blooms across all 9 wearables!
    // Flexible cloth/hat wearables bend ONLY trailing vertices via GPU vertex shader (collar/brim stays 100% locked!).
    const livelyAction =
      snapshot.state === 'HAPPY_HOP' ||
      snapshot.state === 'TRICK' ||
      snapshot.state === 'SURPRISE_EMOTE' ||
      snapshot.state === 'STOMP_DANCE' ||
      snapshot.state === 'SNOW_CHASE' ||
      snapshot.state === 'SNOW_REACT' ||
      snapshot.state === 'SNOWMAN_SMASH' ||
      snapshot.isFlying;
    const racing =
      snapshot.isFlying ||
      snapshot.state === 'FETCH_CHASE' ||
      snapshot.state === 'FETCH_RETURN' ||
      snapshot.state === 'HAPPY_HOP' ||
      snapshot.state === 'TRICK' ||
      snapshot.state === 'SURPRISE_EMOTE';

    for (const [id, mesh] of this.wearableMeshes.entries()) {
      if (!mesh.visible) continue;
      let bloomMul = 1;
      const bAge = this.wearableBloomAge.get(id);
      if (bAge !== undefined && bAge < 1) {
        const nextAge = Math.min(1, bAge + dt / 0.34);
        this.wearableBloomAge.set(id, nextAge);
        bloomMul = Math.max(0.01, evaluateBloomScale(nextAge));
      }

      if (id === 'santa_hat') {
        const u = this.wearableFlexUniforms.get(id);
        if (u) {
          // Continuous phase integration prevents frequency-change jumps (capped <= 1.15 Hz!)
          const nextPhase = (this.wearableFlexPhases.get(id) ?? 0) + dt * (livelyAction ? 7.2 : 3.2);
          this.wearableFlexPhases.set(id, nextPhase);
          u.uFlexPhase.value = nextPhase;
          u.uFlexAmp.value = livelyAction ? 0.014 : 0.0045;
        }
        mesh.scale.setScalar(bloomMul);
      } else if (id === 'wizard_hat') {
        const u = this.wearableFlexUniforms.get(id);
        if (u) {
          const nextPhase = (this.wearableFlexPhases.get(id) ?? 0) + dt * (livelyAction ? 5.6 : 2.8);
          this.wearableFlexPhases.set(id, nextPhase);
          u.uFlexPhase.value = nextPhase;
          u.uFlexAmp.value = livelyAction ? 0.012 : 0.0038;
        }
        mesh.scale.setScalar(bloomMul);
      } else if (id === 'stargazer_beret') {
        const u = this.wearableFlexUniforms.get(id);
        if (u) {
          // Gentle golden tassel swing on Brachio's velvet beret (<= 1.10 Hz!)
          const nextPhase = (this.wearableFlexPhases.get(id) ?? 0) + dt * (livelyAction ? 6.8 : 2.6);
          this.wearableFlexPhases.set(id, nextPhase);
          u.uFlexPhase.value = nextPhase;
          u.uFlexAmp.value = livelyAction ? 0.011 : 0.0032;
        }
        mesh.scale.setScalar(bloomMul);
      } else if (id === 'superhero_cape' || id === 'santa_cloak' || id === 'sheriff_bandana') {
        const u = this.wearableFlexUniforms.get(id);
        if (u) {
          // Billows & ripples ONLY the trailing cloth/saddle edge behind the collar (<= 1.19 Hz!)
          const nextPhase = (this.wearableFlexPhases.get(id) ?? 0) + dt * (racing ? 7.5 : 2.8);
          this.wearableFlexPhases.set(id, nextPhase);
          u.uFlexPhase.value = nextPhase;
          u.uFlexAmp.value = racing ? 0.018 : 0.005;
          u.uFlexLift.value = racing ? 0.022 : 0.003;
        }
        mesh.scale.setScalar(bloomMul);
      } else if (id === 'santa_beard') {
        const u = this.wearableFlexUniforms.get(id);
        if (u) {
          // Gentle jovial beard sway during hops, roars, and zoomies (<= 1.12 Hz!)
          const nextPhase = (this.wearableFlexPhases.get(id) ?? 0) + dt * (livelyAction ? 7.0 : 2.6);
          this.wearableFlexPhases.set(id, nextPhase);
          u.uFlexPhase.value = nextPhase;
          u.uFlexAmp.value = livelyAction ? 0.0085 : 0.0024;
        }
        mesh.scale.setScalar(bloomMul);
      } else if (
        id === 'cozy_scarf' ||
        id === 'rescue_collar' ||
        id === 'courier_satchel' ||
        id === 'stargazer_collar'
      ) {
        const u = this.wearableFlexUniforms.get(id);
        if (u) {
          const moving = livelyAction || snapshot.state === 'WANDER' || snapshot.state === 'FETCH_CHASE';
          const nextPhase = (this.wearableFlexPhases.get(id) ?? 0) + dt * (moving ? 6.2 : 2.6);
          this.wearableFlexPhases.set(id, nextPhase);
          u.uFlexPhase.value = nextPhase;
          u.uFlexAmp.value = moving ? (id === 'cozy_scarf' ? 0.0095 : 0.0062) : 0.0022;
        }
        mesh.scale.setScalar(bloomMul);
      } else if (id === 'bow_tie') {
        // Gentle non-clipping ribbon flutter during petting, hops, & tricks!
        const flutter =
          livelyAction || snapshot.state === 'PETTED' || snapshot.state === 'TICKLED'
            ? Math.sin(this.santaHatClock * 6.8) * 0.065
            : Math.sin(this.santaHatClock * 2.6) * 0.018;
        const sy = 1 - flutter * 0.5;
        mesh.scale.set(bloomMul * (1 + flutter), bloomMul * sy, bloomMul);
      } else if (
        id === 'explorer_hat' ||
        id === 'golden_crown' ||
        id === 'rescue_helmet' ||
        id === 'courier_cap' ||
        id === 'sheriff_hat'
      ) {
        // Strictly upward micro-bob during lively hops/tricks (never clips downward into skull!)
        const hopLift = livelyAction ? Math.abs(Math.sin(this.santaHatClock * 6.0)) * 0.0045 : 0;
        mesh.position.y = hopLift;
        mesh.scale.setScalar(bloomMul);
      } else if (
        id === 'star_shades' ||
        id === 'aviator_goggles' ||
        id === 'rescue_visor' ||
        id === 'courier_specs' ||
        id === 'sheriff_mask' ||
        id === 'stargazer_specs'
      ) {
        // Playful subtle swagger micro-tilt during tricks & surprise emotes (<= 0.035 rad, zero clip!)
        const tilt =
          snapshot.state === 'TRICK' || snapshot.state === 'SURPRISE_EMOTE' || snapshot.state === 'HAPPY_HOP'
            ? Math.sin(this.santaHatClock * 5.2) * 0.032
            : 0;
        mesh.rotation.z = tilt;
        mesh.scale.setScalar(bloomMul);
      } else {
        mesh.scale.setScalar(bloomMul);
      }
    }

    // Winter comedy snow attachments (T-Rex snout puff & Triceratops horn-kebab snowball!)
    if (this.snoutSnowMesh) {
      this.snoutSnowMesh.visible = snapshot.snoutSnowVisible;
      if (this.snoutSnowMesh.visible) {
        const pulse = 1 + Math.sin(this.santaHatClock * 7.5) * 0.06;
        this.snoutSnowMesh.scale.set(1.15 * pulse, 0.85 * pulse, 1.05 * pulse);
      }
    }
    if (this.hornSnowMesh) {
      this.hornSnowMesh.visible = snapshot.hornSnowVisible;
      if (this.hornSnowMesh.visible) {
        this.hornSnowMesh.rotation.z = Math.sin(this.santaHatClock * 8.0) * 0.14;
      }
    }
    if (this.neckSnowMesh) {
      this.neckSnowMesh.visible = snapshot.neckSnowVisible;
      if (this.neckSnowMesh.visible) {
        this.neckSnowMesh.rotation.y = Math.sin(this.santaHatClock * 7.5) * 0.18;
      }
    }
    for (let i = 0; i < this.brachioStackedRings.length; i++) {
      const rMesh = this.brachioStackedRings[i];
      rMesh.visible = i < snapshot.stackedRingsCount;
      if (rMesh.visible) {
        rMesh.rotation.z = Math.sin(this.santaHatClock * 4.5 + i * 1.4) * 0.1;
      }
    }
  }

  // ============================================================================
  // LIVE ANIMATION REVIEW STUDIO HELPERS (`?animReview=species:clip`)
  // ============================================================================

  public getAvailableClipNames(): string[] {
    return Array.from(this.actions.keys());
  }

  public getClipDuration(clipName: string): number {
    return this.actions.get(clipName)?.getClip().duration ?? 0;
  }

  public getCurrentReviewClip(): string {
    return this.clipBlender.getCurrentClip() ?? 'idle';
  }

  public setReviewClip(clipName: string, fadeSec: number, forceLoop: boolean, nonce = -1): void {
    if (!this.actions.has(clipName)) return;
    const shouldLoop = forceLoop || LOOPING_CLIPS.has(clipName as DinoClipName);
    this.clipBlender.play(clipName, fadeSec, shouldLoop, nonce);
  }

  /**
   * Advances or scrubs the real `DinoActor` rig inside `?animReview=` while preserving
   * `SmoothClipBlender` crossfades, `PropertyMixer`-safe procedural overlays, `ptero_mini`'s
   * live `wing_fold_drape` wrist lock, and wearable secondary cloth flex.
   */
  public stepReviewPlayback(
    dt: number,
    options: {
      scrubTimeSec?: number | null;
      lockWingDrape?: boolean;
      lookAtWorldPoint?: THREE.Vector3 | null;
      enableAmbientBlink?: boolean;
    } = {},
  ): {
    clipName: string;
    timeSec: number;
    durationSec: number;
    isLoop: boolean;
    activeWeights: Array<{ clip: string; weight: number }>;
    morphs: Record<string, number>;
  } {
    this.root.visible = true;
    this.shadowMesh.visible = true;
    this.shadowMesh.position.y = 0.003;

    // Undo previous frame's procedural overlays before mixer.update() (never reset to T-pose!)
    if (this.hasRestQuats) {
      if (this.neckBone) this.neckBone.quaternion.copy(this.neckAnimQuat);
      if (this.neck2Bone) this.neck2Bone.quaternion.copy(this.neck2AnimQuat);
      if (this.neck3Bone) this.neck3Bone.quaternion.copy(this.neck3AnimQuat);
      if (this.headBone) this.headBone.quaternion.copy(this.headAnimQuat);
      if (this.jawBone) this.jawBone.quaternion.copy(this.jawAnimQuat);
      if (this.tailBone1) this.tailBone1.quaternion.copy(this.tail1AnimQuat);
      if (this.tailBone2) this.tailBone2.quaternion.copy(this.tail2AnimQuat);
      if (this.wingUpperL) this.wingUpperL.quaternion.copy(this.wingUpperLAnimQuat);
      if (this.wingUpperR) this.wingUpperR.quaternion.copy(this.wingUpperRAnimQuat);
      if (this.wingForearmL) this.wingForearmL.quaternion.copy(this.wingForearmLAnimQuat);
      if (this.wingForearmR) this.wingForearmR.quaternion.copy(this.wingForearmRAnimQuat);
    }

    const activeClip = this.clipBlender.getCurrentClip() ?? 'idle';
    const activeAction = this.actions.get(activeClip);

    if (this.mixer) {
      if (options.scrubTimeSec !== undefined && options.scrubTimeSec !== null && activeAction) {
        activeAction.time = Math.max(0, Math.min(activeAction.getClip().duration, options.scrubTimeSec));
        this.mixer.update(0);
      } else {
        this.clipBlender.step(dt);
        this.mixer.update(dt);
      }
    }

    if (this.hasRestQuats) {
      if (this.neckBone) this.neckAnimQuat.copy(this.neckBone.quaternion);
      if (this.neck2Bone) this.neck2AnimQuat.copy(this.neck2Bone.quaternion);
      if (this.neck3Bone) this.neck3AnimQuat.copy(this.neck3Bone.quaternion);
      if (this.headBone) this.headAnimQuat.copy(this.headBone.quaternion);
      if (this.jawBone) this.jawAnimQuat.copy(this.jawBone.quaternion);
      if (this.tailBone1) this.tail1AnimQuat.copy(this.tailBone1.quaternion);
      if (this.tailBone2) this.tail2AnimQuat.copy(this.tailBone2.quaternion);
      if (this.wingUpperL) this.wingUpperLAnimQuat.copy(this.wingUpperL.quaternion);
      if (this.wingUpperR) this.wingUpperRAnimQuat.copy(this.wingUpperR.quaternion);
      if (this.wingForearmL) this.wingForearmLAnimQuat.copy(this.wingForearmL.quaternion);
      if (this.wingForearmR) this.wingForearmRAnimQuat.copy(this.wingForearmR.quaternion);
    }

    // Optional ambient blink check (honors AMBIENT_BLINK_SUPPRESSED_CLIPS!)
    if (options.enableAmbientBlink && !AMBIENT_BLINK_SUPPRESSED_CLIPS.has(activeClip as DinoClipName)) {
      this.blinkTimer -= dt;
      if (this.blinkTimer <= 0) {
        this.blinkProgress += dt / 0.16;
        if (this.blinkProgress >= 1) {
          this.blinkProgress = 0;
          this.blinkTimer = 2.6 + Math.random() * 2.4;
        }
      }
      const blinkCurve = this.blinkTimer <= 0 ? Math.sin(this.blinkProgress * Math.PI) : 0;
      if (blinkCurve > 0.001) {
        for (const entry of this.morphMeshes) {
          const inf = entry.mesh.morphTargetInfluences;
          if (inf && entry.blinkIdx >= 0) {
            inf[entry.blinkIdx] = Math.max(inf[entry.blinkIdx], blinkCurve);
          }
        }
      }
    }

    // Optional procedural camera lookAt overlay check
    if (options.lookAtWorldPoint && this.headBone) {
      this.headBone.getWorldPosition(this.scratchHeadWorld);
      this.scratchDir.subVectors(options.lookAtWorldPoint, this.scratchHeadWorld);
      const horizDist = Math.hypot(this.scratchDir.x, this.scratchDir.z);
      if (horizDist > 0.06) {
        const desiredWorldYaw = Math.atan2(this.scratchDir.x, this.scratchDir.z);
        let relYaw = desiredWorldYaw - this.root.rotation.y;
        while (relYaw > Math.PI) relYaw -= Math.PI * 2;
        while (relYaw < -Math.PI) relYaw += Math.PI * 2;
        const targetYaw = Math.max(-0.52, Math.min(0.52, relYaw));
        const targetPitch = Math.max(-0.28, Math.min(0.45, Math.atan2(this.scratchDir.y, horizDist)));
        const damp = activeClip === 'photo_pose' ? 0.42 : 1.0;
        const lerp = 1 - Math.exp(-Math.max(dt, 0.016) * 8.0);
        this.lookYaw += (targetYaw - this.lookYaw) * lerp;
        this.lookPitch += (targetPitch - this.lookPitch) * lerp;
        this.scratchLookEuler.set(-this.lookPitch * 0.55 * damp, this.lookYaw * 0.65 * damp, 0, 'YXZ');
        this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
        this.headBone.quaternion.multiply(this.scratchLookQuat).normalize();
        if (this.neckBone) {
          this.scratchLookEuler.set(-this.lookPitch * 0.35 * damp, this.lookYaw * 0.35 * damp, 0, 'YXZ');
          this.scratchLookQuat.setFromEuler(this.scratchLookEuler);
          this.neckBone.quaternion.multiply(this.scratchLookQuat).normalize();
        }
      }
    } else {
      this.lookYaw = 0;
      this.lookPitch = 0;
    }

    // Keep ptero_mini `wing_fold_drape` locked to live wrist angle just like gameplay!
    if (
      options.lockWingDrape !== false &&
      this.currentSpeciesId === 'ptero_mini' &&
      this.wingHandL &&
      this.wingHandR
    ) {
      const foldL = this.wingHandLRestQuat.angleTo(this.wingHandL.quaternion);
      const foldR = this.wingHandRRestQuat.angleTo(this.wingHandR.quaternion);
      const minFold = Math.min(foldL, foldR);
      const tFold = Math.max(0, Math.min(1, (minFold - 1.187) / (1.92 - 1.187)));
      const targetDrape = tFold * tFold * (3 - 2 * tFold);
      if (options.scrubTimeSec !== undefined && options.scrubTimeSec !== null) {
        this.wingDrapeBlend = targetDrape;
      } else {
        this.wingDrapeBlend +=
          (targetDrape - this.wingDrapeBlend) * (1 - Math.exp(-Math.max(dt, 0.016) * 28.0));
      }
      for (const entry of this.morphMeshes) {
        const inf = entry.mesh.morphTargetInfluences;
        if (inf && entry.drapeIdx >= 0) {
          inf[entry.drapeIdx] = this.wingDrapeBlend;
        }
      }
    }

    // Gentle idle cloth flex on any previewed wearables
    this.santaHatClock += dt;
    for (const [id, mesh] of this.wearableMeshes.entries()) {
      if (!mesh.visible) continue;
      const u = this.wearableFlexUniforms.get(id);
      if (u) {
        const nextPhase = (this.wearableFlexPhases.get(id) ?? 0) + dt * 3.0;
        this.wearableFlexPhases.set(id, nextPhase);
        u.uFlexPhase.value = nextPhase;
        u.uFlexAmp.value = 0.005;
        u.uFlexLift.value = 0.003;
      }
      mesh.scale.setScalar(1);
    }

    const morphs: Record<string, number> = {};
    for (const entry of this.morphMeshes) {
      const inf = entry.mesh.morphTargetInfluences;
      if (!inf) continue;
      if (entry.smileIdx >= 0)
        morphs.happy_smile = Math.max(morphs.happy_smile ?? 0, inf[entry.smileIdx] ?? 0);
      if (entry.blinkIdx >= 0)
        morphs.blink_crescent = Math.max(morphs.blink_crescent ?? 0, inf[entry.blinkIdx] ?? 0);
      if (entry.puffIdx >= 0) morphs.puff_cheeks = Math.max(morphs.puff_cheeks ?? 0, inf[entry.puffIdx] ?? 0);
      if (entry.fierceIdx >= 0)
        morphs.brow_fierce = Math.max(morphs.brow_fierce ?? 0, inf[entry.fierceIdx] ?? 0);
      if (entry.drapeIdx >= 0)
        morphs.wing_fold_drape = Math.max(morphs.wing_fold_drape ?? 0, inf[entry.drapeIdx] ?? 0);
    }

    return {
      clipName: activeClip,
      timeSec: activeAction?.time ?? 0,
      durationSec: activeAction?.getClip().duration ?? 0,
      isLoop: LOOPING_CLIPS.has(activeClip as DinoClipName),
      activeWeights: this.clipBlender.getActiveWeights(),
      morphs,
    };
  }
}
