/**
 * Wearable Mounting, GPU Cloth Flex & Winter/Ring Prop Attachments (`src/render/dino/wearableMount.ts`).
 * Owns rest-pose upright anchors, exhaustive per-species render profiles (`<= 1.5 Hz`), and GPU cleanup.
 */

import * as THREE from 'three';
import { evaluateBloomScale } from '../../core/gameplay/nestInteractions.ts';
import type { BrainSnapshot } from '../../core/brain/types.ts';
import {
  getWearableAnchorBone,
  isValidWearableId,
  WEARABLE_BY_ID,
  type WearableId,
} from '../../core/domain/wearables.ts';
import type { SpeciesId } from '../../core/domain/species.ts';
import { createGpuDisposalRegistry, disposeObject3DTree } from '../scene/gltfLoaders.ts';
import type { SharedPrototypeRegistry } from '../scene/sharedPrototypeRegistry.ts';
import { getSpeciesRenderProfile } from './speciesRenderProfiles.ts';

const TWO_PI = Math.PI * 2;
const scratchAnchorRestQuat = new THREE.Quaternion();
const scratchAnchorRootQuat = new THREE.Quaternion();

/** Photosensitive safety ceiling (Hz) for all rhythmic wearable & prop oscillations. */
export const WEARABLE_MAX_OSC_FREQ_HZ = 1.5;

export type WearableFlexMode =
  | 'hat_cone'
  | 'cape_sheet'
  | 'trike_saddle'
  | 'scarf_tail'
  | 'beard_flow'
  | 'beret_tassel';

export interface WearableFitTransform {
  readonly pos: readonly [number, number, number];
  readonly rot: readonly [number, number, number];
  readonly scl: readonly [number, number, number];
}

export type WearableSecondaryMotion =
  | {
      readonly kind: 'gpu_flex';
      readonly trigger: 'lively' | 'racing' | 'moving';
      readonly activeFreqHz: number;
      readonly idleFreqHz: number;
      readonly activeAmp: number;
      readonly idleAmp: number;
      readonly activeLift?: number;
      readonly idleLift?: number;
    }
  | {
      readonly kind: 'ribbon_flutter';
      readonly activeFreqHz: number;
      readonly idleFreqHz: number;
      readonly activeAmp: number;
      readonly idleAmp: number;
    }
  | {
      readonly kind: 'hat_bob';
      readonly activeFreqHz: number;
      readonly liftM: number;
    }
  | {
      readonly kind: 'eyewear_tilt';
      readonly activeFreqHz: number;
      readonly maxTiltRad: number;
    };

export interface WearableRenderProfile {
  readonly castsSilhouetteShadow: boolean;
  /** Optional GPU vertex-flex mode applied to trailing cloth/tassel/brim vertices. */
  readonly flexMode?: WearableFlexMode;
  /** Optional per-species override for GPU vertex-flex mode (e.g. Trike saddle-cloak). */
  readonly flexModeBySpecies?: Partial<Record<SpeciesId, WearableFlexMode>>;
  /** Universal fit transform in glTF upright anchor space (+X right, +Y up, +Z forward). */
  readonly fit?: WearableFitTransform;
  /** Per-species fit transform in glTF upright anchor space (+X right, +Y up, +Z forward). */
  readonly fitBySpecies?: Partial<Record<SpeciesId, WearableFitTransform>>;
  readonly secondaryMotion: WearableSecondaryMotion;
}

/** Mounted winter comedy & Brachiosaurus ring frequencies (Hz, strictly <= 1.5 Hz). */
export const MOUNTED_PROP_ANIM_FREQ_HZ = {
  snoutSnowHz: 1.19,
  hornSnowHz: 1.27,
  neckSnowHz: 1.19,
  brachioRingHz: 0.72,
} as const;

const RIGID_HAT_BOB_MOTION: WearableSecondaryMotion = {
  kind: 'hat_bob',
  activeFreqHz: 1.25,
  liftM: 0.0045,
};

const EYEWEAR_TILT_MOTION: WearableSecondaryMotion = {
  kind: 'eyewear_tilt',
  activeFreqHz: 0.83,
  maxTiltRad: 0.032,
};

const CAPE_SHEET_MOTION: WearableSecondaryMotion = {
  kind: 'gpu_flex',
  trigger: 'racing',
  activeFreqHz: 1.19,
  idleFreqHz: 0.45,
  activeAmp: 0.018,
  idleAmp: 0.005,
  activeLift: 0.022,
  idleLift: 0.003,
};

const COSTUME_COLLAR_MOTION: WearableSecondaryMotion = {
  kind: 'gpu_flex',
  trigger: 'moving',
  activeFreqHz: 0.99,
  idleFreqHz: 0.41,
  activeAmp: 0.0062,
  idleAmp: 0.0022,
};

/**
 * Exhaustive Three.js presentation, calibration, shadow, and secondary-motion registry for all
 * 23 wearables. Adding a new `WearableId` fails `tsc` until calibrated here!
 */
export const WEARABLE_RENDER_PROFILES: Record<WearableId, WearableRenderProfile> = {
  // === Species-tailored Lv 1 Signature Costumes ===
  // Baby T-Rex — Rescue Rex
  rescue_helmet: {
    castsSilhouetteShadow: true,
    fit: { pos: [0, -0.015, 0.002], rot: [-0.05, 0, 0], scl: [1.02, 1.02, 1.02] },
    secondaryMotion: RIGID_HAT_BOB_MOTION,
  },
  rescue_collar: {
    castsSilhouetteShadow: true,
    flexMode: 'scarf_tail',
    fit: { pos: [0, -0.004, 0], rot: [0, 0, 0], scl: [1, 1, 1] },
    secondaryMotion: COSTUME_COLLAR_MOTION,
  },
  rescue_visor: {
    castsSilhouetteShadow: false,
    fit: { pos: [0, 0.015, 0.02], rot: [-0.08, 0, 0], scl: [1.02, 1, 1] },
    secondaryMotion: EYEWEAR_TILT_MOTION,
  },

  // Mini Pterodactyl — Sky-Mail Courier
  courier_cap: {
    castsSilhouetteShadow: true,
    fit: { pos: [0, -0.01, 0.016], rot: [0.16, 0, 0], scl: [0.96, 0.96, 0.96] },
    secondaryMotion: RIGID_HAT_BOB_MOTION,
  },
  courier_satchel: {
    castsSilhouetteShadow: true,
    flexMode: 'scarf_tail',
    fit: { pos: [0, -0.006, -0.006], rot: [0, 0, 0], scl: [0.96, 0.96, 0.96] },
    secondaryMotion: COSTUME_COLLAR_MOTION,
  },
  courier_specs: {
    castsSilhouetteShadow: false,
    fit: { pos: [0, 0.001, 0.004], rot: [0, 0, 0], scl: [1, 1, 1] },
    secondaryMotion: EYEWEAR_TILT_MOTION,
  },

  // Baby Triceratops — Sheriff Bumpy
  sheriff_hat: {
    castsSilhouetteShadow: true,
    fit: { pos: [0, -0.005, 0.012], rot: [0.08, 0, 0], scl: [0.96, 0.96, 0.96] },
    secondaryMotion: RIGID_HAT_BOB_MOTION,
  },
  sheriff_bandana: {
    castsSilhouetteShadow: true,
    flexMode: 'trike_saddle',
    fit: { pos: [0, 0.004, 0.002], rot: [0, 0, 0], scl: [0.98, 0.98, 0.98] },
    secondaryMotion: CAPE_SHEET_MOTION,
  },
  sheriff_mask: {
    castsSilhouetteShadow: false,
    fit: { pos: [0, 0.009, 0.018], rot: [0.04, 0, 0], scl: [1.03, 1, 1] },
    secondaryMotion: EYEWEAR_TILT_MOTION,
  },

  // Baby Brachiosaurus — Stargazer Cloud
  stargazer_beret: {
    castsSilhouetteShadow: true,
    flexMode: 'beret_tassel',
    fit: { pos: [0, -0.014, 0.002], rot: [-0.04, 0, -0.04], scl: [1, 1, 1] },
    secondaryMotion: {
      kind: 'gpu_flex',
      trigger: 'lively',
      activeFreqHz: 1.08,
      idleFreqHz: 0.41,
      activeAmp: 0.011,
      idleAmp: 0.0032,
    },
  },
  stargazer_collar: {
    castsSilhouetteShadow: true,
    flexMode: 'scarf_tail',
    fit: { pos: [0, -0.01, -0.006], rot: [0.14, 0, 0], scl: [0.98, 0.98, 0.98] },
    secondaryMotion: COSTUME_COLLAR_MOTION,
  },
  stargazer_specs: {
    castsSilhouetteShadow: false,
    fit: { pos: [0, 0.002, 0.002], rot: [0, 0, 0], scl: [0.98, 0.98, 0.98] },
    secondaryMotion: EYEWEAR_TILT_MOTION,
  },

  // === Universal Shared Wearables (Bond Lv 2..8) ===
  cozy_scarf: {
    castsSilhouetteShadow: true,
    flexMode: 'scarf_tail',
    secondaryMotion: {
      kind: 'gpu_flex',
      trigger: 'moving',
      activeFreqHz: 0.99,
      idleFreqHz: 0.41,
      activeAmp: 0.0095,
      idleAmp: 0.0022,
    },
  },
  explorer_hat: {
    castsSilhouetteShadow: true,
    secondaryMotion: RIGID_HAT_BOB_MOTION,
  },
  bow_tie: {
    castsSilhouetteShadow: false,
    secondaryMotion: {
      kind: 'ribbon_flutter',
      activeFreqHz: 1.08,
      idleFreqHz: 0.41,
      activeAmp: 0.065,
      idleAmp: 0.018,
    },
  },
  golden_crown: {
    castsSilhouetteShadow: true,
    secondaryMotion: RIGID_HAT_BOB_MOTION,
  },
  star_shades: {
    castsSilhouetteShadow: false,
    secondaryMotion: EYEWEAR_TILT_MOTION,
  },
  superhero_cape: {
    castsSilhouetteShadow: true,
    flexMode: 'cape_sheet',
    secondaryMotion: CAPE_SHEET_MOTION,
  },
  wizard_hat: {
    castsSilhouetteShadow: true,
    flexMode: 'hat_cone',
    secondaryMotion: {
      kind: 'gpu_flex',
      trigger: 'lively',
      activeFreqHz: 0.89,
      idleFreqHz: 0.45,
      activeAmp: 0.012,
      idleAmp: 0.0038,
    },
  },
  aviator_goggles: {
    castsSilhouetteShadow: false,
    secondaryMotion: EYEWEAR_TILT_MOTION,
  },

  // === Seasonal Winter Santa Outfit (Lv 1, Dec-Feb / ?winter=1) ===
  santa_hat: {
    castsSilhouetteShadow: true,
    flexMode: 'hat_cone',
    fitBySpecies: {
      rex_baby: { pos: [0, -0.006, 0.002], rot: [-0.06, 0, -0.05], scl: [1.02, 1.02, 1.02] },
      ptero_mini: { pos: [0, -0.005, 0.016], rot: [0.16, 0, -0.04], scl: [0.9, 0.9, 0.9] },
      trike_baby: { pos: [0, 0.002, 0.014], rot: [0.1, 0, 0], scl: [0.94, 0.94, 0.94] },
      brachio_baby: { pos: [0, -0.009, 0.004], rot: [-0.06, 0, -0.04], scl: [0.98, 0.98, 0.98] },
    },
    secondaryMotion: {
      kind: 'gpu_flex',
      trigger: 'lively',
      activeFreqHz: 1.15,
      idleFreqHz: 0.51,
      activeAmp: 0.014,
      idleAmp: 0.0045,
    },
  },
  santa_cloak: {
    castsSilhouetteShadow: true,
    flexMode: 'cape_sheet',
    flexModeBySpecies: {
      trike_baby: 'trike_saddle',
    },
    fitBySpecies: {
      rex_baby: { pos: [0, 0, 0], rot: [0, 0, 0], scl: [1, 1, 1] },
      ptero_mini: { pos: [0, 0.004, -0.002], rot: [0.1, 0, 0], scl: [0.7, 0.84, 0.84] },
      trike_baby: { pos: [0, 0, 0], rot: [0, 0, 0], scl: [1, 1, 1] },
      brachio_baby: { pos: [0, 0.013, 0], rot: [0.28, 0, 0], scl: [1.08, 1.0, 1.06] },
    },
    secondaryMotion: CAPE_SHEET_MOTION,
  },
  santa_beard: {
    castsSilhouetteShadow: true,
    flexMode: 'beard_flow',
    fitBySpecies: {
      rex_baby: { pos: [0, -0.015, 0.064], rot: [0.08, 0, 0], scl: [0.9, 0.82, 0.88] },
      ptero_mini: { pos: [0, -0.002, 0.044], rot: [0.1, 0, 0], scl: [0.36, 0.5, 0.44] },
      trike_baby: { pos: [0, -0.018, 0.068], rot: [0.14, 0, 0], scl: [0.86, 0.82, 0.86] },
      brachio_baby: { pos: [0, -0.006, 0.054], rot: [0.06, 0, 0], scl: [0.76, 0.86, 0.78] },
    },
    secondaryMotion: {
      kind: 'gpu_flex',
      trigger: 'lively',
      activeFreqHz: 1.11,
      idleFreqHz: 0.41,
      activeAmp: 0.0085,
      idleAmp: 0.0024,
    },
  },
};

export interface WearableFlexUniforms {
  uFlexPhase: { value: number };
  uFlexAmp: { value: number };
  uFlexLift: { value: number };
}

export interface WearableMountBones {
  readonly headBone: THREE.Object3D | null;
  readonly neckBone: THREE.Object3D | null;
  readonly jawBone: THREE.Object3D | null;
  readonly socketMouth: THREE.Object3D | null;
  readonly socketHat: THREE.Object3D | null;
  readonly socketNeck: THREE.Object3D | null;
}

interface MountedWearableEntry {
  readonly id: WearableId;
  readonly mesh: THREE.Object3D;
  readonly profile: WearableRenderProfile;
  readonly flexUniforms: WearableFlexUniforms | null;
  flexPhase: number;
  bloomAge: number;
}

/**
 * Creates a counter-rotated upright child anchor on `bone` relative to `actorRoot`'s rest pose
 * (`+X right, +Y up, +Z forward`), eliminating Blender bone-roll tilt across all socket mounts.
 * Caller must ensure `actorRoot.updateMatrixWorld(true)` was called in rest pose beforehand.
 */
export function createUprightBoneAnchor(
  bone: THREE.Object3D,
  actorRoot: THREE.Object3D,
  name: string,
  scale = 1,
): THREE.Group {
  const anchor = new THREE.Group();
  anchor.name = name;
  bone.getWorldQuaternion(scratchAnchorRestQuat);
  actorRoot.getWorldQuaternion(scratchAnchorRootQuat);
  scratchAnchorRestQuat.premultiply(scratchAnchorRootQuat.invert());
  anchor.quaternion.copy(scratchAnchorRestQuat).invert();
  if (scale !== 1) {
    anchor.scale.setScalar(scale);
  }
  bone.add(anchor);
  return anchor;
}

function getFlexVertexGlsl(mode: WearableFlexMode): string {
  switch (mode) {
    case 'hat_cone':
      return /* glsl */ `
        float wFlex = smoothstep(0.024, 0.088, position.y);
        transformed.x += sin(uFlexPhase) * uFlexAmp * wFlex;
        transformed.z += cos(uFlexPhase * 0.78) * uFlexAmp * 0.62 * wFlex;
      `;
    case 'cape_sheet':
      return /* glsl */ `
        float wFlex = smoothstep(0.055, 0.175, -position.z);
        transformed.y += (uFlexLift + sin(uFlexPhase - position.z * 26.0) * uFlexAmp) * wFlex;
        transformed.x += cos(uFlexPhase * 0.72 - position.z * 18.0) * uFlexAmp * 0.45 * wFlex;
      `;
    case 'trike_saddle':
      return /* glsl */ `
        float wFlex = smoothstep(0.145, 0.215, -position.z);
        transformed.y += (uFlexLift * 0.45 + sin(uFlexPhase - position.z * 22.0) * uFlexAmp * 0.55) * wFlex;
        transformed.x += cos(uFlexPhase * 0.72 - position.z * 16.0) * uFlexAmp * 0.30 * wFlex;
      `;
    case 'beard_flow':
      return /* glsl */ `
        float wFlex = smoothstep(0.012, 0.064, -position.y);
        transformed.x += sin(uFlexPhase) * uFlexAmp * wFlex;
        transformed.z += cos(uFlexPhase * 0.82) * uFlexAmp * 0.58 * wFlex;
      `;
    case 'beret_tassel':
      return /* glsl */ `
        float wFlex = smoothstep(0.056, 0.074, position.x) * smoothstep(0.022, -0.022, position.y);
        transformed.x += sin(uFlexPhase) * uFlexAmp * wFlex;
        transformed.z += cos(uFlexPhase * 0.84) * uFlexAmp * 0.65 * wFlex;
      `;
    case 'scarf_tail':
      return /* glsl */ `
        float wFlex = smoothstep(0.012, 0.064, -position.y);
        transformed.x += sin(uFlexPhase) * uFlexAmp * wFlex;
        transformed.z += cos(uFlexPhase * 0.85) * uFlexAmp * 0.52 * wFlex;
      `;
  }
}

/**
 * Patches cloned `MeshStandardMaterial`s (sharing the same GPU KTX2 textures) so only trailing
 * cloth/hat-tip vertices flex while the collar/brim stays 100% locked to the dino (zero clipping!).
 */
export function installWearableFlexShader(
  rootObj: THREE.Object3D,
  mode: WearableFlexMode,
): WearableFlexUniforms {
  const uniforms: WearableFlexUniforms = {
    uFlexPhase: { value: 0 },
    uFlexAmp: { value: 0.004 },
    uFlexLift: { value: 0 },
  };
  const flexCode = getFlexVertexGlsl(mode);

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

function setObjectCastShadow(obj: THREE.Object3D | null, cast: boolean): void {
  obj?.traverse((c) => {
    if (c instanceof THREE.Mesh) c.castShadow = cast;
  });
}

function enableMountedPropShadows(obj: THREE.Object3D, isShared: boolean, cast = true): void {
  obj.traverse((child) => {
    if (isShared) child.userData.isSharedPropInstance = true;
    if (child instanceof THREE.Mesh) {
      child.castShadow = cast;
      child.receiveShadow = false;
    }
  });
}

/** Manages mounted wearables, GPU flex shaders, winter snow props & Brachio flower rings. */
export class WearableMountController {
  private readonly prototypes: SharedPrototypeRegistry | null;
  private readonly mountedEntries: MountedWearableEntry[] = [];
  private readonly mountedById = new Map<WearableId, MountedWearableEntry>();
  private readonly mountedWearableAnchors: THREE.Group[] = [];
  private accessoryShadowsEnabled = true;
  private wearableAnchorState: {
    speciesId: SpeciesId;
    hatSlotGroup: THREE.Group | null;
    neckAnchor: THREE.Group | null;
    faceSlotGroup: THREE.Group | null;
    jawBeardAnchor: THREE.Group | null;
  } | null = null;
  private equippedHatId: WearableId | null = null;

  private readonly mountedSnowAnchors: THREE.Group[] = [];
  private readonly ownedFallbackMeshes: THREE.Mesh[] = [];
  private snoutSnowMesh: THREE.Object3D | null = null;
  private hornSnowMesh: THREE.Object3D | null = null;
  private neckSnowMesh: THREE.Object3D | null = null;
  private readonly brachioStackedRings: THREE.Object3D[] = [];

  constructor(prototypes?: SharedPrototypeRegistry) {
    this.prototypes = prototypes ?? null;
  }

  public hasWearablesLoaded(): boolean {
    return this.prototypes?.hasWearablesLoaded() ?? false;
  }

  public getEquippedHatId(): WearableId | null {
    return this.equippedHatId;
  }

  /** Detaches all mounted wearable upright anchors and disposes cloned flex shader materials. */
  private clearMountedWearables(): void {
    const registry = createGpuDisposalRegistry();
    for (let i = 0; i < this.mountedWearableAnchors.length; i++) {
      disposeObject3DTree(this.mountedWearableAnchors[i], {
        detachFromParent: true,
        registry,
        shouldSkipGeometry: () => true,
        shouldSkipMaterial: (mat) => !mat.userData?.isClonedWearableFlexMat,
        shouldSkipTexture: () => true,
      });
    }
    this.mountedWearableAnchors.length = 0;
    this.mountedEntries.length = 0;
    this.mountedById.clear();
    this.wearableAnchorState = null;
  }

  /** Clears references to mounted instances before `modelRoot` is detached/disposed. */
  public clearMounted(): void {
    this.clearMountedWearables();
    this.disposeOwnedFallbackMeshes();
    for (let i = 0; i < this.mountedSnowAnchors.length; i++) {
      this.mountedSnowAnchors[i].removeFromParent();
    }
    this.mountedSnowAnchors.length = 0;
    this.snoutSnowMesh = null;
    this.hornSnowMesh = null;
    this.neckSnowMesh = null;
    this.brachioStackedRings.length = 0;
  }

  /** Disposes mounted per-actor flex materials & fallback meshes without touching shared prototypes. */
  public dispose(): void {
    this.clearMounted();
  }

  private disposeOwnedFallbackMeshes(): void {
    if (this.ownedFallbackMeshes.length === 0) return;
    const registry = createGpuDisposalRegistry();
    for (let i = 0; i < this.ownedFallbackMeshes.length; i++) {
      disposeObject3DTree(this.ownedFallbackMeshes[i], { registry });
    }
    this.ownedFallbackMeshes.length = 0;
  }

  public mountWearables(actorRoot: THREE.Object3D, speciesId: SpeciesId, bones: WearableMountBones): void {
    this.clearMountedWearables();
    // Always build upright socket anchors in rest pose (even before deferred wearables.glb resolves!)
    actorRoot.updateMatrixWorld(true);

    const speciesRender = getSpeciesRenderProfile(speciesId);
    const hatAnchor = bones.socketHat
      ? createUprightBoneAnchor(
          bones.socketHat,
          actorRoot,
          'socket_hat_upright_anchor',
          speciesRender.hatSocketScale,
        )
      : null;
    if (hatAnchor) this.mountedWearableAnchors.push(hatAnchor);
    const neckAnchor = bones.socketNeck
      ? createUprightBoneAnchor(
          bones.socketNeck,
          actorRoot,
          'socket_neck_upright_anchor',
          speciesRender.neckSocketScale,
        )
      : null;
    if (neckAnchor) this.mountedWearableAnchors.push(neckAnchor);

    let hatSlotGroup: THREE.Group | null = hatAnchor;
    if (hatAnchor && speciesRender.hatSeatOffset) {
      const hatOffset = new THREE.Group();
      hatOffset.name = `${speciesId}_hat_seat_offset`;
      hatOffset.position.set(...speciesRender.hatSeatOffset);
      hatAnchor.add(hatOffset);
      hatSlotGroup = hatOffset;
    }
    let faceSlotGroup: THREE.Group | null = null;
    if (bones.headBone) {
      const faceAnchor = createUprightBoneAnchor(bones.headBone, actorRoot, 'head_face_upright_anchor');
      this.mountedWearableAnchors.push(faceAnchor);
      faceSlotGroup = new THREE.Group();
      faceSlotGroup.name = 'face_slot_offset';
      faceSlotGroup.position.set(...speciesRender.faceSlot.pos);
      faceSlotGroup.scale.setScalar(speciesRender.faceSlot.scale);
      faceAnchor.add(faceSlotGroup);
    }
    const jawBeardAnchor = bones.jawBone
      ? createUprightBoneAnchor(bones.jawBone, actorRoot, 'jaw_beard_upright_anchor')
      : null;
    if (jawBeardAnchor) this.mountedWearableAnchors.push(jawBeardAnchor);
    this.wearableAnchorState = { speciesId, hatSlotGroup, neckAnchor, faceSlotGroup, jawBeardAnchor };
  }

  public setAccessoryShadowsEnabled(enabled: boolean): void {
    if (this.accessoryShadowsEnabled === enabled) return;
    this.accessoryShadowsEnabled = enabled;
    for (let i = 0; i < this.mountedEntries.length; i++) {
      setObjectCastShadow(
        this.mountedEntries[i].mesh,
        enabled && this.mountedEntries[i].profile.castsSilhouetteShadow,
      );
    }
    setObjectCastShadow(this.snoutSnowMesh, enabled);
    setObjectCastShadow(this.hornSnowMesh, enabled);
    setObjectCastShadow(this.neckSnowMesh, enabled);
    for (let i = 0; i < this.brachioStackedRings.length; i++) {
      setObjectCastShadow(this.brachioStackedRings[i], enabled);
    }
  }

  private ensureWearableMounted(wearableId: string | null): void {
    if (!wearableId || !this.wearableAnchorState || !this.prototypes?.hasWearablesLoaded()) return;
    if (!isValidWearableId(wearableId)) return;
    if (this.mountedById.has(wearableId)) return;
    const { speciesId, hatSlotGroup, neckAnchor, faceSlotGroup, jawBeardAnchor } = this.wearableAnchorState;
    const meta = WEARABLE_BY_ID[wearableId];
    if (meta.speciesOnly && meta.speciesOnly !== speciesId) return;
    const profile = WEARABLE_RENDER_PROFILES[meta.id];
    const proto = this.prototypes.getWearablePrototype(meta.id, speciesId);
    if (!proto) return;

    const anchorBone = getWearableAnchorBone(meta);
    const parent =
      anchorBone === 'jaw_beard'
        ? (jawBeardAnchor ?? faceSlotGroup)
        : anchorBone === 'socket_hat'
          ? hatSlotGroup
          : anchorBone === 'face_bridge'
            ? faceSlotGroup
            : neckAnchor;
    if (!parent) return;

    const mounted = proto.clone(true);
    mounted.traverse((child) => {
      child.userData.isWearableInstance = true;
      if (child instanceof THREE.Mesh) {
        child.castShadow = this.accessoryShadowsEnabled && profile.castsSilhouetteShadow;
        child.receiveShadow = false;
      }
    });
    mounted.visible = false;

    const resolvedFlexMode = profile.flexModeBySpecies?.[speciesId] ?? profile.flexMode;
    const flexUniforms = resolvedFlexMode ? installWearableFlexShader(mounted, resolvedFlexMode) : null;

    const fitTransform = profile.fitBySpecies?.[speciesId] ?? profile.fit ?? null;
    if (fitTransform) {
      // Isolate per-species calibration inside a parent `fitGroup` so runtime blooms on `mounted` never clobber fit!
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

    const entry: MountedWearableEntry = {
      id: meta.id,
      mesh: mounted,
      profile,
      flexUniforms,
      flexPhase: 0,
      bloomAge: 1,
    };
    this.mountedEntries.push(entry);
    this.mountedById.set(meta.id, entry);
  }

  public mountWinterSnowProps(
    actorRoot: THREE.Object3D,
    speciesId: SpeciesId,
    bones: WearableMountBones,
  ): void {
    this.disposeOwnedFallbackMeshes();
    for (let i = 0; i < this.mountedSnowAnchors.length; i++) {
      this.mountedSnowAnchors[i].removeFromParent();
    }
    this.mountedSnowAnchors.length = 0;
    this.snoutSnowMesh = null;
    this.hornSnowMesh = null;
    this.neckSnowMesh = null;
    this.brachioStackedRings.length = 0;

    actorRoot.updateMatrixWorld(true);

    let fallbackSnowMat: THREE.MeshStandardMaterial | null = null;
    const getFallbackSnowMat = (): THREE.MeshStandardMaterial => {
      if (!fallbackSnowMat) {
        fallbackSnowMat = new THREE.MeshStandardMaterial({
          color: 0xf4fbff,
          emissive: 0xc2e9ff,
          emissiveIntensity: 0.24,
          roughness: 0.62,
        });
      }
      return fallbackSnowMat;
    };

    const mountPropOrFallback = (protoName: string, makeFallback: () => THREE.Mesh): THREE.Object3D => {
      const proto = this.prototypes?.getPropPrototype(protoName);
      if (proto) {
        const cloned = proto.clone(true);
        enableMountedPropShadows(cloned, true, this.accessoryShadowsEnabled);
        return cloned;
      }
      const fb = makeFallback();
      this.ownedFallbackMeshes.push(fb);
      enableMountedPropShadows(fb, false, this.accessoryShadowsEnabled);
      return fb;
    };

    switch (speciesId) {
      case 'rex_baby': {
        if (!bones.socketMouth) break;
        const anchor = createUprightBoneAnchor(bones.socketMouth, actorRoot, 'rex_snout_snow_anchor');
        this.mountedSnowAnchors.push(anchor);
        const puff = mountPropOrFallback(
          'prop_snout_snow',
          () => new THREE.Mesh(new THREE.IcosahedronGeometry(0.032, 1), getFallbackSnowMat()),
        );
        puff.name = 'rex_snout_snow_puff';
        puff.position.set(0, 0.045, 0.032);
        puff.scale.set(1.12, 0.88, 1.05);
        puff.visible = false;
        anchor.add(puff);
        this.snoutSnowMesh = puff;
        break;
      }
      case 'trike_baby': {
        if (!bones.headBone) break;
        const anchor = createUprightBoneAnchor(bones.headBone, actorRoot, 'trike_horn_snow_anchor');
        this.mountedSnowAnchors.push(anchor);
        const kebab = mountPropOrFallback(
          'toy_snowball',
          () => new THREE.Mesh(new THREE.IcosahedronGeometry(0.042, 1), getFallbackSnowMat()),
        );
        if (this.prototypes?.getPropPrototype('toy_snowball')) kebab.scale.setScalar(0.95);
        kebab.name = 'trike_horn_snowball_kebab';
        kebab.position.set(0, 0.025, 0.135);
        kebab.visible = false;
        anchor.add(kebab);
        this.hornSnowMesh = kebab;
        break;
      }
      case 'brachio_baby': {
        if (!bones.neckBone) break;
        const anchor = createUprightBoneAnchor(bones.neckBone, actorRoot, 'brachio_neck_props_anchor');
        this.mountedSnowAnchors.push(anchor);
        const snowRing = mountPropOrFallback('prop_neck_snow_ring', () => {
          const r = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.016, 10, 24), getFallbackSnowMat());
          r.rotation.x = Math.PI * 0.5;
          return r;
        });
        snowRing.name = 'brachio_neck_snow_ring';
        snowRing.position.set(0, 0.095, 0.012);
        snowRing.visible = false;
        anchor.add(snowRing);
        this.neckSnowMesh = snowRing;

        // 3 Stacked Sculpted Flower Toss Rings along Brachio's long neck
        const hasFlowerProto = Boolean(this.prototypes?.getPropPrototype('toy_flower_ring'));
        const ringPalette = [0xff8ec4, 0x7dc4ff, 0xffe46b];
        for (let i = 0; i < 3; i++) {
          const ringObj = mountPropOrFallback('toy_flower_ring', () => {
            const mat = new THREE.MeshStandardMaterial({
              color: ringPalette[i],
              emissive: ringPalette[i],
              emissiveIntensity: 0.28,
              roughness: 0.34,
            });
            const fb = new THREE.Mesh(new THREE.TorusGeometry(0.056 - i * 0.002, 0.0105, 10, 28), mat);
            fb.rotation.x = Math.PI * 0.5 + (i - 1) * 0.08;
            return fb;
          });
          if (hasFlowerProto) {
            const s = 0.78 - i * 0.03;
            ringObj.scale.set(s, 0.84, s);
            ringObj.rotation.set((i - 1) * 0.08, i * 1.15, 0);
          }
          ringObj.name = `brachio_stacked_flower_ring_${i}`;
          ringObj.position.set(0, 0.055 + i * 0.034, 0.01);
          ringObj.visible = false;
          anchor.add(ringObj);
          this.brachioStackedRings.push(ringObj);
        }
        break;
      }
      case 'ptero_mini':
        break;
    }
  }

  /** Upgrades fallback winter snow / Brachio ring meshes in place once deferred `toys.glb` loads. */
  public upgradeWinterSnowPrototypes(): void {
    if (!this.prototypes?.hasToysLoaded() || this.ownedFallbackMeshes.length === 0) return;
    const swap = (cur: THREE.Object3D | null, name: string, post?: (o: THREE.Object3D) => void) => {
      const proto = cur?.parent ? this.prototypes?.getPropPrototype(name) : undefined;
      if (!cur || !cur.parent || !proto) return cur;
      const next = proto.clone(true);
      enableMountedPropShadows(next, true, this.accessoryShadowsEnabled);
      next.name = cur.name;
      next.position.copy(cur.position);
      next.rotation.copy(cur.rotation);
      next.scale.copy(cur.scale);
      next.visible = cur.visible;
      post?.(next);
      cur.parent.add(next);
      cur.removeFromParent();
      return next;
    };
    this.snoutSnowMesh = swap(this.snoutSnowMesh, 'prop_snout_snow');
    this.hornSnowMesh = swap(this.hornSnowMesh, 'toy_snowball', (o) => o.scale.setScalar(0.95));
    this.neckSnowMesh = swap(this.neckSnowMesh, 'prop_neck_snow_ring', (o) => o.rotation.set(0, 0, 0));
    for (let i = 0; i < this.brachioStackedRings.length; i++) {
      const s = 0.78 - i * 0.03;
      const next = swap(this.brachioStackedRings[i], 'toy_flower_ring', (o) => {
        o.scale.set(s, 0.84, s);
        o.rotation.set((i - 1) * 0.08, i * 1.15, 0);
      });
      if (next) this.brachioStackedRings[i] = next;
    }
    this.disposeOwnedFallbackMeshes();
  }

  public applyWearables(
    equippedHat: string | null,
    equippedNeck: string | null,
    equippedFace: string | null = null,
  ): void {
    this.ensureWearableMounted(equippedHat);
    this.ensureWearableMounted(equippedNeck);
    this.ensureWearableMounted(equippedFace);
    this.equippedHatId = null;
    for (let i = 0; i < this.mountedEntries.length; i++) {
      const entry = this.mountedEntries[i];
      const wasVisible = entry.mesh.visible;
      const visible = entry.id === equippedHat || entry.id === equippedNeck || entry.id === equippedFace;
      entry.mesh.visible = visible;
      if (visible && !wasVisible) {
        // Trigger damped elastic bloom pop whenever a wearable is newly equipped
        entry.bloomAge = 0;
        entry.mesh.scale.setScalar(0.01);
      } else if (!visible) {
        entry.bloomAge = 1;
        entry.mesh.scale.setScalar(1);
      }
      if (visible && entry.id === equippedHat) {
        this.equippedHatId = entry.id;
      }
    }
  }

  /**
   * Zero-GC per-frame update for wearable elastic blooms, GPU vertex-flex uniforms,
   * rigid/ribbon/eyewear secondary motion, winter snow props, and Brachio stacked rings.
   */
  public update(dt: number, elapsedSec: number, snapshot: BrainSnapshot): void {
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
    const moving = livelyAction || snapshot.state === 'WANDER' || snapshot.state === 'FETCH_CHASE';
    const trickSwagger =
      snapshot.state === 'TRICK' || snapshot.state === 'SURPRISE_EMOTE' || snapshot.state === 'HAPPY_HOP';
    const ribbonActive = livelyAction || snapshot.state === 'PETTED' || snapshot.state === 'TICKLED';

    for (let i = 0; i < this.mountedEntries.length; i++) {
      const entry = this.mountedEntries[i];
      const mesh = entry.mesh;
      if (!mesh.visible) continue;

      let bloomMul = 1;
      if (entry.bloomAge < 1) {
        entry.bloomAge = Math.min(1, entry.bloomAge + dt / 0.34);
        bloomMul = Math.max(0.01, evaluateBloomScale(entry.bloomAge));
      }

      const motion = entry.profile.secondaryMotion;
      switch (motion.kind) {
        case 'gpu_flex': {
          if (entry.flexUniforms) {
            const isActive =
              motion.trigger === 'racing' ? racing : motion.trigger === 'moving' ? moving : livelyAction;
            const freqHz = isActive ? motion.activeFreqHz : motion.idleFreqHz;
            entry.flexPhase += dt * freqHz * TWO_PI;
            entry.flexUniforms.uFlexPhase.value = entry.flexPhase;
            entry.flexUniforms.uFlexAmp.value = isActive ? motion.activeAmp : motion.idleAmp;
            if (motion.activeLift !== undefined || motion.idleLift !== undefined) {
              entry.flexUniforms.uFlexLift.value = isActive
                ? (motion.activeLift ?? 0)
                : (motion.idleLift ?? 0);
            }
          }
          mesh.scale.setScalar(bloomMul);
          break;
        }
        case 'ribbon_flutter': {
          const freqHz = ribbonActive ? motion.activeFreqHz : motion.idleFreqHz;
          const amp = ribbonActive ? motion.activeAmp : motion.idleAmp;
          const flutter = Math.sin(elapsedSec * freqHz * TWO_PI) * amp;
          mesh.scale.set(bloomMul * (1 + flutter), bloomMul * (1 - flutter * 0.5), bloomMul);
          break;
        }
        case 'hat_bob': {
          // Smooth upward-only micro-bob (0..liftM at exact activeFreqHz <= 1.5 Hz, never clips skull!)
          const hopLift = livelyAction
            ? (0.5 - 0.5 * Math.cos(elapsedSec * motion.activeFreqHz * TWO_PI)) * motion.liftM
            : 0;
          mesh.position.y = hopLift;
          mesh.scale.setScalar(bloomMul);
          break;
        }
        case 'eyewear_tilt': {
          mesh.rotation.z = trickSwagger
            ? Math.sin(elapsedSec * motion.activeFreqHz * TWO_PI) * motion.maxTiltRad
            : 0;
          mesh.scale.setScalar(bloomMul);
          break;
        }
      }
    }

    // Winter comedy snow attachments & Brachiosaurus stacked flower rings (all strictly <= 1.5 Hz!)
    if (this.snoutSnowMesh) {
      this.snoutSnowMesh.visible = snapshot.snoutSnowVisible;
      if (this.snoutSnowMesh.visible) {
        const pulse = 1 + Math.sin(elapsedSec * MOUNTED_PROP_ANIM_FREQ_HZ.snoutSnowHz * TWO_PI) * 0.06;
        this.snoutSnowMesh.scale.set(1.15 * pulse, 0.85 * pulse, 1.05 * pulse);
      }
    }
    if (this.hornSnowMesh) {
      this.hornSnowMesh.visible = snapshot.hornSnowVisible;
      if (this.hornSnowMesh.visible) {
        this.hornSnowMesh.rotation.z =
          Math.sin(elapsedSec * MOUNTED_PROP_ANIM_FREQ_HZ.hornSnowHz * TWO_PI) * 0.14;
      }
    }
    if (this.neckSnowMesh) {
      this.neckSnowMesh.visible = snapshot.neckSnowVisible;
      if (this.neckSnowMesh.visible) {
        this.neckSnowMesh.rotation.y =
          Math.sin(elapsedSec * MOUNTED_PROP_ANIM_FREQ_HZ.neckSnowHz * TWO_PI) * 0.18;
      }
    }
    for (let i = 0; i < this.brachioStackedRings.length; i++) {
      const rMesh = this.brachioStackedRings[i];
      rMesh.visible = i < snapshot.stackedRingsCount;
      if (rMesh.visible) {
        rMesh.rotation.z =
          Math.sin(elapsedSec * MOUNTED_PROP_ANIM_FREQ_HZ.brachioRingHz * TWO_PI + i * 1.4) * 0.1;
      }
    }
  }

  /** Gentle idle cloth flex for `?animReview=` studio preview (zero-GC). */
  public stepReviewFlex(dt: number): void {
    for (let i = 0; i < this.mountedEntries.length; i++) {
      const entry = this.mountedEntries[i];
      if (!entry.mesh.visible) continue;
      if (entry.flexUniforms) {
        entry.flexPhase += dt * 3.0;
        entry.flexUniforms.uFlexPhase.value = entry.flexPhase;
        entry.flexUniforms.uFlexAmp.value = 0.005;
        entry.flexUniforms.uFlexLift.value = 0.003;
      }
      entry.mesh.scale.setScalar(1);
    }
  }
}
