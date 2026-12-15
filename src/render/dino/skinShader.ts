/**
 * Biological Multi-Scale Dinosaur Skin & Thin Membrane Shader Patcher (`src/render/dino/skinShader.ts`).
 *
 * Extracted from `DinoActor`:
 * - Enables 4x anisotropic filtering across PBR texture maps for crisp grazing reptilian normals.
 * - Binds micro-scale normal & roughness maps to clearcoat on `MeshPhysicalMaterial` (so oil
 *   specular glints hug individual 3D scale domes).
 * - Injects zero-extra-pass biological Subsurface Scattering (SSS) terminator wrap + backlit
 *   translucent rim lighting into Three.js r187's `#include <lights_fragment_begin>` anchor using
 *   `material.diffuseContribution` (Quest 3 72-90 FPS stereo safe, zero `diffuseRoughness`!).
 * - Enforces energy-conserving front/back-symmetric thin-membrane ceilings
 *   (`membraneSssStrength <= 0.35`, `membraneBackStrength <= 0.55`).
 */

import * as THREE from 'three';
import type { SpeciesId } from '../../core/domain/species.ts';
import { BIOLOGICAL_SKIN_PROFILES, type BiologicalSkinProfile } from './speciesRenderProfiles.ts';

export const MEMBRANE_SSS_STRENGTH_MAX = 0.35;
export const MEMBRANE_BACK_STRENGTH_MAX = 0.55;
export const BIO_SKIN_LIGHTS_ANCHOR = '#include <lights_fragment_begin>';
export const BIO_SKIN_UNIFORM_ANCHOR = '#include <common>';

export type SkinMaterialVariant = 'skin' | 'eyelid' | 'membrane';

export interface BiologicalSkinUniformValues {
  readonly sssStrength: number;
  readonly backStrength: number;
  readonly rimStrength: number;
  readonly sssTint: readonly [number, number, number];
  readonly rimTint: readonly [number, number, number];
}

/**
 * Resolves clamped per-material biological SSS uniform values for a species & variant.
 * Keeping parameters in uniforms lets all 4 dinosaur species share just 2 compiled GLSL programs
 * (`bio_skin_sss_v3` and `bio_membrane_sss_v5`) instead of compiling 9 separate physical shaders!
 */
export function resolveBiologicalSkinUniformValues(
  profile: BiologicalSkinProfile,
  variant: SkinMaterialVariant,
): BiologicalSkinUniformValues {
  const isMembrane = variant === 'membrane';
  const isEyelid = variant === 'eyelid';

  const sssStrength = isMembrane
    ? Math.min(MEMBRANE_SSS_STRENGTH_MAX, profile.membraneSssStrength ?? profile.bodySssStrength)
    : isEyelid
      ? profile.eyelidSssStrength
      : profile.bodySssStrength;
  const backStrength = isMembrane
    ? Math.min(MEMBRANE_BACK_STRENGTH_MAX, profile.membraneBackStrength ?? profile.bodyBackStrength)
    : isEyelid
      ? profile.eyelidBackStrength
      : profile.bodyBackStrength;
  const rimStrength = isMembrane
    ? (profile.membraneRimStrength ?? profile.bodyRimStrength)
    : isEyelid
      ? profile.eyelidRimStrength
      : profile.bodyRimStrength;

  const sssTint = isMembrane && profile.membraneSssTint ? profile.membraneSssTint : profile.sssTint;
  const rimTint = isMembrane && profile.membraneRimTint ? profile.membraneRimTint : profile.rimTint;

  return { sssStrength, backStrength, rimStrength, sssTint, rimTint };
}

const BIO_SKIN_UNIFORM_DECLS = `${BIO_SKIN_UNIFORM_ANCHOR}
uniform float uBioSssStrength;
uniform float uBioBackStrength;
uniform float uBioRimStrength;
uniform vec3 uBioSssTint;
uniform vec3 uBioRimTint;`;

/**
 * Builds the Three.js r187 GLSL fragment snippet for a species's body skin, eyelid, or thin wing membrane.
 * Driven by per-material uniforms so all 4 species share 2 compiled programs instead of 9.
 */
export function buildBiologicalSkinSnippet(
  _profile: BiologicalSkinProfile,
  variant: SkinMaterialVariant,
): string {
  const isMembrane = variant === 'membrane';

  if (isMembrane) {
    return `${BIO_SKIN_LIGHTS_ANCHOR}
#if ( NUM_DIR_LIGHTS > 0 )
{
  vec3 bioKeyDir = directionalLights[ 0 ].direction;
  vec3 bioKeyCol = directionalLights[ 0 ].color;
  // Energy-conserving front/back-symmetric thin-membrane translucency (continuous across DoubleSide flips, zero white blowout!)
  float bioAbsNL = abs( dot( geometryNormal, bioKeyDir ) );
  float bioSssBand = saturate( ( 1.0 - bioAbsNL ) * 0.62 );
  float bioTissueMask = 1.0 - 0.32 * material.roughness;
  vec3 bioSssTint = mix( uBioSssTint, material.diffuseContribution, 0.38 );
  reflectedLight.directDiffuse += bioKeyCol * RECIPROCAL_PI * bioSssTint * material.diffuseContribution * ( bioSssBand * bioTissueMask * uBioSssStrength );

  float bioBackScatter = pow( saturate( dot( geometryViewDir, -bioKeyDir ) ), 3.0 ) * ( 0.35 + 0.65 * ( 1.0 - bioAbsNL * 0.5 ) );
  float bioGrazing = pow( 1.0 - saturate( abs( dot( geometryNormal, geometryViewDir ) ) ), 2.6 );
  float bioRimWrap = 0.35 + 0.45 * ( 1.0 - bioAbsNL );
  reflectedLight.directDiffuse += bioKeyCol * RECIPROCAL_PI * uBioRimTint * material.diffuseContribution * ( bioBackScatter * uBioBackStrength + bioGrazing * bioRimWrap * uBioRimStrength );
}
#endif`;
  }

  return `${BIO_SKIN_LIGHTS_ANCHOR}
#if ( NUM_DIR_LIGHTS > 0 )
{
  vec3 bioKeyDir = directionalLights[ 0 ].direction;
  vec3 bioKeyCol = directionalLights[ 0 ].color;
  float bioRawNL = dot( geometryNormal, bioKeyDir );
  // Biological dermal SSS shadow-terminator wrap (warms shadow edge like living dinosaur skin)
  float bioWrapNL = saturate( ( bioRawNL + 0.42 ) / 1.42 );
  float bioSssBand = saturate( bioWrapNL - saturate( bioRawNL ) );
  float bioTissueMask = 1.12 - 0.36 * material.roughness;
  vec3 bioSssTint = mix( uBioSssTint, material.diffuseContribution, 0.46 );
  reflectedLight.directDiffuse += bioKeyCol * RECIPROCAL_PI * bioSssTint * material.diffuseContribution * ( bioSssBand * bioTissueMask * uBioSssStrength );

  // Backlit translucent rim scatter along thin grazing silhouettes
  vec3 bioBackDir = normalize( bioKeyDir + geometryNormal * 0.42 );
  float bioBackScatter = pow( saturate( dot( geometryViewDir, -bioBackDir ) ), 3.0 );
  float bioGrazing = pow( 1.0 - saturate( dot( geometryNormal, geometryViewDir ) ), 2.2 );
  float bioRimWrap = saturate( bioRawNL * 0.5 + 0.55 );
  reflectedLight.directDiffuse += bioKeyCol * RECIPROCAL_PI * uBioRimTint * material.diffuseContribution * ( bioBackScatter * uBioBackStrength + bioGrazing * bioRimWrap * uBioRimStrength );
}
#endif`;
}

/**
 * Classifies a glTF material name against a species's `BiologicalSkinProfile` (or null if non-skin).
 */
export function resolveSkinMaterialVariant(
  profile: BiologicalSkinProfile,
  materialName: string,
): SkinMaterialVariant | null {
  if (profile.membraneMaterials?.includes(materialName)) return 'membrane';
  if (profile.eyelidMaterials.includes(materialName)) return 'eyelid';
  if (profile.bodyMaterials.includes(materialName)) return 'skin';
  return null;
}

export interface BiologicalSkinPatchOptions {
  /**
   * Handheld mobile/tablet balanced mode: keeps full biological SSS terminator wrap, backlit rim
   * scatter, base normal map, ORM roughness, and clearcoat specular shine, while dropping redundant
   * secondary `clearcoatNormalMap`/`clearcoatRoughnessMap` fetches, 3rd-lobe `sheen`, and `4x -> 2x`
   * anisotropy to cut mobile tile-GPU fragment ALU by ~30-40%. Desktop & Quest 3 stay `false`.
   */
  readonly mobileBalanced?: boolean;
}

/**
 * Patches a single `THREE.MeshStandardMaterial` (or `MeshPhysicalMaterial`) with biological SSS
 * lighting, clearcoat normal/roughness binding, and deterministic shader program caching.
 */
export function patchBiologicalSkinMaterial(
  mat: THREE.MeshStandardMaterial,
  profile: BiologicalSkinProfile,
  variant: SkinMaterialVariant,
  opts?: BiologicalSkinPatchOptions,
): void {
  const mobileBalanced = opts?.mobileBalanced ?? false;
  if (mat.aoMap) mat.aoMapIntensity = profile.aoMapIntensity;
  mat.envMapIntensity = profile.envMapIntensity;

  if (mat instanceof THREE.MeshPhysicalMaterial) {
    if (mobileBalanced) {
      mat.clearcoatNormalMap = null;
      mat.clearcoatRoughnessMap = null;
      if (mat.clearcoat > 0) {
        mat.clearcoatRoughness = Math.max(0.32, profile.clearcoatRoughness);
      }
      mat.sheen = 0;
    } else {
      if (mat.normalMap && mat.clearcoat > 0) {
        mat.clearcoatNormalMap = mat.normalMap;
        mat.clearcoatNormalScale.set(profile.clearcoatNormalScale, profile.clearcoatNormalScale);
      }
      if (mat.roughnessMap && mat.clearcoat > 0) {
        mat.clearcoatRoughnessMap = mat.roughnessMap;
        mat.clearcoatRoughness = profile.clearcoatRoughness;
      }
    }
  }

  const bioValues = resolveBiologicalSkinUniformValues(profile, variant);
  const bioSnippet = buildBiologicalSkinSnippet(profile, variant);
  const sssTintVec = new THREE.Vector3(bioValues.sssTint[0], bioValues.sssTint[1], bioValues.sssTint[2]);
  const rimTintVec = new THREE.Vector3(bioValues.rimTint[0], bioValues.rimTint[1], bioValues.rimTint[2]);
  const programKey = variant === 'membrane' ? 'bio_membrane_sss_v5' : 'bio_skin_sss_v3';
  mat.customProgramCacheKey = () => programKey;
  mat.onBeforeCompile = (shader) => {
    if (!shader.fragmentShader.includes(BIO_SKIN_LIGHTS_ANCHOR)) return;
    shader.uniforms.uBioSssStrength = { value: bioValues.sssStrength };
    shader.uniforms.uBioBackStrength = { value: bioValues.backStrength };
    shader.uniforms.uBioRimStrength = { value: bioValues.rimStrength };
    shader.uniforms.uBioSssTint = { value: sssTintVec };
    shader.uniforms.uBioRimTint = { value: rimTintVec };
    shader.fragmentShader = shader.fragmentShader
      .replace(BIO_SKIN_UNIFORM_ANCHOR, BIO_SKIN_UNIFORM_DECLS)
      .replace(BIO_SKIN_LIGHTS_ANCHOR, bioSnippet);
  };
  mat.needsUpdate = true;
}

/**
 * Enhances all loaded glTF materials on `modelRoot` for a given dinosaur species:
 * applies 4x anisotropy and patches registered biological skin, eyelid, and membrane materials.
 */
export function enhanceSpeciesMaterials(
  modelRoot: THREE.Object3D,
  speciesId: SpeciesId,
  opts?: BiologicalSkinPatchOptions,
): void {
  const processed = new Set<THREE.Material>();
  const bioProfile = BIOLOGICAL_SKIN_PROFILES[speciesId];
  const mobileBalanced = opts?.mobileBalanced ?? false;
  const targetAnisotropy = mobileBalanced ? 2 : 4;

  modelRoot.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat || processed.has(mat)) continue;
      processed.add(mat);

      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;

      if (mat.map) mat.map.anisotropy = targetAnisotropy;
      if (mat.normalMap) mat.normalMap.anisotropy = targetAnisotropy;
      if (mat.roughnessMap) mat.roughnessMap.anisotropy = targetAnisotropy;
      if (mat.aoMap) mat.aoMap.anisotropy = targetAnisotropy;

      const variant = resolveSkinMaterialVariant(bioProfile, mat.name);
      if (!variant) {
        if (mobileBalanced && mat instanceof THREE.MeshPhysicalMaterial) {
          mat.sheen = 0;
        }
        continue;
      }

      patchBiologicalSkinMaterial(mat, bioProfile, variant, opts);
    }
  });
}

let sharedContactShadowTex: THREE.Texture | null = null;

/** Shared static 128² radial foot-grounding contact shadow texture reused across all DinoActor instances. */
export function getSharedContactShadowTexture(): THREE.Texture | null {
  if (sharedContactShadowTex) return sharedContactShadowTex;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 58);
    grad.addColorStop(0.0, 'rgba(14, 22, 26, 0.28)');
    grad.addColorStop(0.55, 'rgba(14, 22, 26, 0.12)');
    grad.addColorStop(1.0, 'rgba(14, 22, 26, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  sharedContactShadowTex = new THREE.CanvasTexture(canvas);
  return sharedContactShadowTex;
}

export function isSharedContactShadowTexture(tex: THREE.Texture): boolean {
  return sharedContactShadowTex !== null && tex === sharedContactShadowTex;
}

function matchesNonSilhouetteName(s: string): boolean {
  return (
    (s.includes('eye') && !s.includes('eyelid')) ||
    s.includes('cornea') ||
    s.includes('pupil') ||
    s.includes('lash') ||
    s.includes('tooth') ||
    s.includes('teeth') ||
    s.includes('tongue') ||
    s.includes('oral') ||
    s.includes('mouth_in') ||
    s.includes('mouth_cavity')
  );
}

/** True for interior/tiny sub-meshes (eyes, teeth, tongue, oral cavity, lashes) that do not contribute to ground shadow silhouettes. */
export function isNonSilhouetteSubmesh(meshNameLower: string, matNamesLower: readonly string[]): boolean {
  if (matchesNonSilhouetteName(meshNameLower)) return true;
  for (let i = 0; i < matNamesLower.length; i++) {
    if (matchesNonSilhouetteName(matNamesLower[i])) return true;
  }
  return false;
}

/**
 * Toggles secondary sub-mesh shadow casting on a loaded dinosaur rig. When `reduced === true`
 * (Adaptive Quality Tier >= 1), only the species' primary `bodyMaterials` and `membraneMaterials`
 * cast directional shadows (`5` skinned shadow draws total across all 4 Playdate dinos!).
 */
export function applyDinoShadowDetail(
  modelRoot: THREE.Object3D,
  speciesId: SpeciesId,
  reduced: boolean,
): void {
  const bioProfile = BIOLOGICAL_SKIN_PROFILES[speciesId];
  modelRoot.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const lowerName = obj.name.toLowerCase();
    const matList = Array.isArray(obj.material) ? obj.material : [obj.material];
    const matNamesLower = matList.map((m) => (m?.name ?? '').toLowerCase());
    if (isNonSilhouetteSubmesh(lowerName, matNamesLower)) {
      obj.castShadow = false;
      return;
    }
    if (!reduced) {
      obj.castShadow = true;
      return;
    }
    let isPrimary = false;
    for (let i = 0; i < matList.length && !isPrimary; i++) {
      const mName = matList[i]?.name ?? '';
      if (
        bioProfile.bodyMaterials.includes(mName) ||
        Boolean(bioProfile.membraneMaterials?.includes(mName))
      ) {
        isPrimary = true;
      }
    }
    obj.castShadow = isPrimary;
  });
}

/**
 * Strips Blender's dummy 1-vertex all-zero morph targets from non-deforming dino sub-meshes
 * (eyes, teeth, tongue, claws, nails, lashes) and prunes their redundant `*.morphTargetInfluences`
 * tracks from loaded clips so Three.js never compiles `USE_MORPHTARGETS` shaders or allocates
 * wasted `DataArrayTexture`s for meshes that never deform.
 */
export function stripZeroDeltaMorphTargets(
  modelRoot: THREE.Object3D,
  animations: readonly THREE.AnimationClip[],
): number {
  const strippedNames = new Set<string>();
  modelRoot.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const morphAttrs = obj.geometry?.morphAttributes;
    if (!morphAttrs || (!obj.morphTargetDictionary && !obj.morphTargetInfluences)) return;
    const lists = [morphAttrs.position, morphAttrs.normal, morphAttrs.tangent];
    let hasAnyList = false;
    for (let k = 0; k < lists.length; k++) {
      const list = lists[k];
      if (!list || list.length === 0) continue;
      hasAnyList = true;
      for (let t = 0; t < list.length; t++) {
        const arr = list[t].array;
        for (let i = 0; i < arr.length; i++) {
          if (Math.abs(arr[i]) > 1e-6) return;
        }
      }
    }
    if (!hasAnyList) return;
    delete morphAttrs.position;
    delete morphAttrs.normal;
    delete morphAttrs.tangent;
    obj.morphTargetDictionary = undefined;
    obj.morphTargetInfluences = undefined;
    strippedNames.add(obj.name || obj.uuid);
  });

  if (strippedNames.size > 0) {
    const suffix = '.morphTargetInfluences';
    for (let c = 0; c < animations.length; c++) {
      const clip = animations[c];
      clip.tracks = clip.tracks.filter(
        (tr) => !tr.name.endsWith(suffix) || !strippedNames.has(tr.name.slice(0, -suffix.length)),
      );
    }
  }
  return strippedNames.size;
}
