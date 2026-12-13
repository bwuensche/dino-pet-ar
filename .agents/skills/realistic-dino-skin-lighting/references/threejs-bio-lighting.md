# Three.js r187 Real-Time Biological Skin Lighting Reference

How [`src/render/dino/skinShader.ts`](../../../../src/render/dino/skinShader.ts) and [`src/render/dino/dinoActor.ts`](../../../../src/render/dino/dinoActor.ts) bring Cycles-baked dinosaur skin to life at **72–90 FPS on Meta Quest 3 stereo**, Android/iOS AR, Photo Playroom, and Desktop Preview with **zero extra render passes** and **zero `transmission` shaders**.

---

## 1. Why Three.js Needs Micro-Scale Clearcoat Binding

When Blender exports `KHR_materials_clearcoat`, Three.js `GLTFLoader` creates a `THREE.MeshPhysicalMaterial` with `mat.clearcoat > 0`, **but leaves `mat.clearcoatNormalMap = null` and `mat.clearcoatRoughnessMap = null`**.
- **Problem:** Clearcoat reflects off the smooth un-bumped mesh geometry, creating a uniform shiny plastic film floating *above* the baked scale normals!
- **Studio Fix (Zero Extra VRAM):**
  ```ts
  if (mat instanceof THREE.MeshPhysicalMaterial) {
    if (mat.normalMap && mat.clearcoat > 0) {
      mat.clearcoatNormalMap = mat.normalMap;
      mat.clearcoatNormalScale.set(profile.clearcoatNormalScale, profile.clearcoatNormalScale);
    }
    if (mat.roughnessMap && mat.clearcoat > 0) {
      mat.clearcoatRoughnessMap = mat.roughnessMap; // reads .g channel of packed ORM!
      mat.clearcoatRoughness = profile.clearcoatRoughness; // e.g. 0.85 -> 0.22..0.34 on crowns, ~0.75 in crevices!
    }
  }
  ```
  Because glTF packed ORM stores `Roughness` in `.g` (the exact channel Three.js reads for `clearcoatRoughnessMap`), raised scale domes catch crisp directional window/sun specular glints while inter-scale crevices drop cleanly to matte.

---

## 2. Zero-Extra-Pass Biological SSS & Backlit Rim Shader Hook

Anchored safely immediately after `#include <lights_fragment_begin>` inside `MeshPhysicalMaterial`'s fragment shader (guarded by `shader.fragmentShader.includes(anchor)` and regression-tested in `tests/guardrails/assetContracts.test.ts`):

1. **Pre-Integrated-Style Dermal SSS Terminator Wrap:**
   - Computes `bioWrapNL = saturate((dot(geometryNormal, bioKeyDir) + 0.42) / 1.42)` and isolates the terminator transition band `bioSssBand = saturate(bioWrapNL - saturate(bioRawNL))`.
   - Peaks **only** right across the shadow terminator (`N·L ≈ 0`), staying `0` in full sun (never blows out highlights) and `0` in deep shadow (never glows in the dark).
   - Multiplied by `RECIPROCAL_PI` for full PBR energy conservation and scaled by `(1.12 - 0.36 * material.roughness)` so thin smooth crowns scatter slightly more warmly than deep dry crevices.
2. **Backlit Translucent Rim Scatter:**
   - Perturbs key light vector through the surface normal (`bioBackDir = normalize(bioKeyDir + geometryNormal * 0.42)`), evaluating `pow(saturate(dot(geometryViewDir, -bioBackDir)), 3.0)` plus a subtle grazing view Fresnel wrap `pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 2.2)`.
   - Automatically tracks whatever light source drives `directionalLights[0]` (Desktop sunlit window, Photo Playroom peak-cluster window/lamp + draggable `☀️ Light` handle, live Camera AR estimator, or WebXR `XRLightProbe`)!

---

## 3. Declarative `BIOLOGICAL_SKIN_PROFILES` Config (`src/render/dino/speciesRenderProfiles.ts`)

Enabling realistic biological skin lighting for another species requires **zero GLSL duplication** — simply add a profile entry to `BIOLOGICAL_SKIN_PROFILES` in `src/render/dino/speciesRenderProfiles.ts` (re-exported by `src/render/dino/dinoActor.ts`):

```ts
export interface BiologicalSkinProfile {
  cacheKeyPrefix: string;
  bodyMaterials: readonly string[];
  eyelidMaterials: readonly string[];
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
}
```

### Recommended Tuning Starting Points by Species Archetype

| Archetype | `sssTint` (Linear RGB) | `rimTint` (Linear RGB) | `bodySss` / `bodyBack` / `bodyRim` | Notes |
| :--- | :---: | :---: | :---: | :--- |
| **Sky Periwinkle Sauropod** (`brachio_baby`, shipped) | `[0.90, 0.56, 0.50]` | `[0.88, 0.84, 0.81]` *(blended warm/sky)* | `0.96 / 0.76 / 0.28` | Soft cool-warm living dermal balance |
| **Sunset Terracotta Ceratopsian** (`trike_baby`) | `[0.96, 0.52, 0.34]` | `[1.00, 0.78, 0.54]` | `0.88 / 0.82 / 0.26` | Warm sunlit terracotta glow along scalloped frill rim |
| **Lagoon Teal Theropod** (`rex_baby`) | `[0.84, 0.62, 0.52]` | `[0.76, 0.94, 0.88]` | `0.90 / 0.72 / 0.26` | Subtle jade-peach dermal wrap |
| **Photoreal Winged Flyer** (`ptero_mini`) | `[0.94, 0.56, 0.36]` | `[1.00, 0.76, 0.48]` | `0.82 / 1.25 / 0.32` | Strong translucent sunlit wing-membrane backscatter |

---

## 4. Non-Negotiable Runtime Guardrails
- **Unique `customProgramCacheKey`:** Always set a distinct cache key (`${profile.cacheKeyPrefix}_body_v1` / `_eyelid_v1`) so Three.js never reuses a modified program on unrelated `MeshPhysicalMaterial`s.
- **Zero Per-Frame Allocations:** Everything runs purely inside existing WebGL2 uniforms (`directionalLights[0]`, `geometryNormal`, `geometryViewDir`, `material`) — `0` extra JS work in `requestAnimationFrame`.
- **Keep Eyeballs Bright:** Exclude eyeball materials (`eye` without `eyelid`, `cornea`, `pupil`) from `obj.receiveShadow` so glossy catchlights stay crisp and free of shadow acne while eyelids and body self-shadow cleanly.
- **Keep `anisotropy = 4`:** Applied across all loaded species textures for razor-sharp scales at oblique viewing angles.
