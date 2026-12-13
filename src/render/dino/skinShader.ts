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

export type SkinMaterialVariant = 'skin' | 'eyelid' | 'membrane';

/**
 * Builds the Three.js r187 GLSL fragment snippet for a species's body skin, eyelid, or thin wing membrane.
 * Pure string generator (unit-testable without WebGL context).
 */
export function buildBiologicalSkinSnippet(
  profile: BiologicalSkinProfile,
  variant: SkinMaterialVariant,
): string {
  const isMembrane = variant === 'membrane';
  const isEyelid = variant === 'eyelid';

  const rawSss = isMembrane
    ? Math.min(MEMBRANE_SSS_STRENGTH_MAX, profile.membraneSssStrength ?? profile.bodySssStrength)
    : isEyelid
      ? profile.eyelidSssStrength
      : profile.bodySssStrength;
  const rawBack = isMembrane
    ? Math.min(MEMBRANE_BACK_STRENGTH_MAX, profile.membraneBackStrength ?? profile.bodyBackStrength)
    : isEyelid
      ? profile.eyelidBackStrength
      : profile.bodyBackStrength;
  const rawRim = isMembrane
    ? (profile.membraneRimStrength ?? profile.bodyRimStrength)
    : isEyelid
      ? profile.eyelidRimStrength
      : profile.bodyRimStrength;

  const sssStrength = rawSss.toFixed(3);
  const backStrength = rawBack.toFixed(3);
  const rimStrength = rawRim.toFixed(3);

  const sssTintTuple = isMembrane && profile.membraneSssTint ? profile.membraneSssTint : profile.sssTint;
  const rimTintTuple = isMembrane && profile.membraneRimTint ? profile.membraneRimTint : profile.rimTint;
  const sssRgb = `${sssTintTuple[0].toFixed(3)}, ${sssTintTuple[1].toFixed(3)}, ${sssTintTuple[2].toFixed(3)}`;
  const rimRgb = `${rimTintTuple[0].toFixed(3)}, ${rimTintTuple[1].toFixed(3)}, ${rimTintTuple[2].toFixed(3)}`;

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
  vec3 bioSssTint = mix( vec3( ${sssRgb} ), material.diffuseContribution, 0.38 );
  reflectedLight.directDiffuse += bioKeyCol * RECIPROCAL_PI * bioSssTint * material.diffuseContribution * ( bioSssBand * bioTissueMask * ${sssStrength} );

  float bioBackScatter = pow( saturate( dot( geometryViewDir, -bioKeyDir ) ), 3.0 ) * ( 0.35 + 0.65 * ( 1.0 - bioAbsNL * 0.5 ) );
  float bioGrazing = pow( 1.0 - saturate( abs( dot( geometryNormal, geometryViewDir ) ) ), 2.6 );
  vec3 bioRimTint = vec3( ${rimRgb} );
  float bioRimWrap = 0.35 + 0.45 * ( 1.0 - bioAbsNL );
  reflectedLight.directDiffuse += bioKeyCol * RECIPROCAL_PI * bioRimTint * material.diffuseContribution * ( bioBackScatter * ${backStrength} + bioGrazing * bioRimWrap * ${rimStrength} );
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

/**
 * Patches a single `THREE.MeshStandardMaterial` (or `MeshPhysicalMaterial`) with biological SSS
 * lighting, clearcoat normal/roughness binding, and deterministic shader program caching.
 */
export function patchBiologicalSkinMaterial(
  mat: THREE.MeshStandardMaterial,
  profile: BiologicalSkinProfile,
  variant: SkinMaterialVariant,
): void {
  if (mat.aoMap) mat.aoMapIntensity = profile.aoMapIntensity;
  mat.envMapIntensity = profile.envMapIntensity;

  if (mat instanceof THREE.MeshPhysicalMaterial) {
    if (mat.normalMap && mat.clearcoat > 0) {
      mat.clearcoatNormalMap = mat.normalMap;
      mat.clearcoatNormalScale.set(profile.clearcoatNormalScale, profile.clearcoatNormalScale);
    }
    if (mat.roughnessMap && mat.clearcoat > 0) {
      mat.clearcoatRoughnessMap = mat.roughnessMap;
      mat.clearcoatRoughness = profile.clearcoatRoughness;
    }
  }

  const bioSnippet = buildBiologicalSkinSnippet(profile, variant);
  const cacheVersion = variant === 'membrane' ? 'sss_v4' : 'sss_v2';
  mat.customProgramCacheKey = () => `${profile.cacheKeyPrefix}_${variant}_${cacheVersion}`;
  mat.onBeforeCompile = (shader) => {
    if (!shader.fragmentShader.includes(BIO_SKIN_LIGHTS_ANCHOR)) return;
    shader.fragmentShader = shader.fragmentShader.replace(BIO_SKIN_LIGHTS_ANCHOR, bioSnippet);
  };
  mat.needsUpdate = true;
}

/**
 * Enhances all loaded glTF materials on `modelRoot` for a given dinosaur species:
 * applies 4x anisotropy and patches registered biological skin, eyelid, and membrane materials.
 */
export function enhanceSpeciesMaterials(modelRoot: THREE.Object3D, speciesId: SpeciesId): void {
  const processed = new Set<THREE.Material>();
  const bioProfile = BIOLOGICAL_SKIN_PROFILES[speciesId];

  modelRoot.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat || processed.has(mat)) continue;
      processed.add(mat);

      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;

      if (mat.map) mat.map.anisotropy = 4;
      if (mat.normalMap) mat.normalMap.anisotropy = 4;
      if (mat.roughnessMap) mat.roughnessMap.anisotropy = 4;
      if (mat.aoMap) mat.aoMap.anisotropy = 4;

      const variant = resolveSkinMaterialVariant(bioProfile, mat.name);
      if (!variant) continue;

      patchBiologicalSkinMaterial(mat, bioProfile, variant);
    }
  });
}
