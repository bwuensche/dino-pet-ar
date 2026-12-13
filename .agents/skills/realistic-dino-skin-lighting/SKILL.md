---
name: realistic-dino-skin-lighting
description: >-
  Reusable workflow and reference recipes for applying realistic multi-scale
  reptilian dinosaur skin textures (Blender 5.2 Cycles PBR + normal-mapped
  pebbled eyelids + striated keratin + glTF clearcoat/sheen) and real-time
  Three.js biological lighting (micro-scale clearcoat normal/roughness binding,
  subsurface scattering shadow-terminator wrap, and backlit translucent rim
  scatter) to any existing or new dinosaur species in AR Dino Pet while staying
  within Meta Quest 3 stereo 72-90 FPS and <= 4.0 MiB .glb budgets. Use whenever
  the user wants to upgrade an existing dino's skin/lighting realism or enable
  this look as an option on another species.
---

# Realistic Dinosaur Skin & Biological Lighting Option

A repeatable, budget-safe upgrade recipe pioneered on **Sky Periwinkle Baby Brachiosaurus (`brachio_baby`)** that replaces flat/fuzzy clay skin with tactile multi-scale dinosaur hide and real-time biological skin lighting — usable as an opt-in material & lighting tier for **any existing species (`rex_baby`, `trike_baby`, `ptero_mini`) or new species**.

> **Before starting:** Read [`docs/LEARNINGS.md`](../../../docs/LEARNINGS.md) and [`docs/ASSET_PIPELINE.md`](../../../docs/ASSET_PIPELINE.md).

---

## 1. Choose a Species Skin & Lighting Preset

Pick (or blend) the preset that best matches the target dinosaur's art style before editing Blender or TypeScript:

| Preset | Best For | Scale Hierarchy (`Voronoi Scale`) | Surface Finish & Real-Time Biological Lighting |
| :--- | :--- | :--- | :--- |
| **1. Living Stylized-Real** *(Brachio Reference)* | `brachio_baby`, gentle herbivores, Pixar-meets-real pets | Body `148` · Face `215` · Sparse dorsal feature tubercles `68` | Plump pebbled hide (`0.26–0.40` satiny crowns vs `0.78–0.88` matte crevices), `Coat 0.24`, `Sheen 0.34`, warm peach-rose SSS terminator wrap (`0.96`) + sky-peach backlit rim (`0.76`). |
| **2. Rugged Armored Semi-Real** | `trike_baby`, Stegosaurus, Ankylosaurus | Body `132` · Face `200` · Flank/frill osteoderms `58` | Deeper warm-umber/terracotta crevices, rougher matte armor ridges vs. glossy horn/frill keratin (`Coat 0.28`), warm amber-sienna SSS wrap (`0.88`) + frill-edge rim scatter (`0.82`). |
| **3. Sleek Micro-Scaled Predator** | `rex_baby`, Velociraptor, Spinosaurus | Body `168` · Face `235` · Dorsal spine scutes `72` | Tight supple predator scales with scale-snapped stripes/mottling, glossy damp snout/lip rim, `Coat 0.22`, cool-to-warm subdermal SSS wrap (`0.90`). |
| **4. Photoreal Winged / Membrane** | `ptero_mini`, feathered/gliding flyers | Limbs/neck `195` · Face `250` · Wing patagium veins + pycnofibers | Matte downy fur (`Roughness 0.62–0.82`) + high-contrast leathery wing membranes with **strong warm backlit wing translucency** (`backStrength 1.15–1.35`, **zero** `transmission` shaders!). |

---

## 2. Five-Step Production Workflow

### Step 1 — Upgrade Blender 5.3 High-to-Low Multi-Scale PBR Bake
Read [references/blender-skin-recipe.md](./references/blender-skin-recipe.md) for full copy-ready code patterns.
1. **3D Object-Space Multi-Scale Hide (Zero UV Seams):**
   - Replace blurry `SMOOTH_F1` shaders with `DISTANCE_TO_EDGE` + plump `F1` dome scales (`~52%` dome / `48%` bevel) plus subtle organic domain warp, curved horizontal hide folds, and fine leather micro-pore grain.
   - Blend regionally between body scales, finer facial bead scales, and sparse dorsal/flank feature tubercles.
   - **Oral-Cavity Bump Mask:** Smoothly attenuate bump to `~0.06` inside the recessed mouth cavity so the inner palate stays smooth, glossy wet flesh (never bumpy scales).
2. **Pixel-Aligned 3-Channel `EMIT` Mask Bake:**
   - Pack `R = scale_crown`, `G = scale_groove`, `B = per_scale_random_ID` (`Voronoi F1 Color.R`) at the same resolution as `BaseColor`.
   - Use `cell_rand` to snap markings (spots, stripes, rosettes, belly borders) organically to real scale boundaries.
   - Tint inter-scale crevices accurately by region: cool/deep shadowed hue on dorsal hide, **gentle warm sandy/cream tint on light bellies** (never dark gray grout!).
3. **High-Contrast Biological Roughness (`ORM`) + glTF Extensions:**
   - Separate satiny scale crowns (`0.28–0.44`, or `0.36–0.48` for dry sun-baked desert hides) from velvety matte crevices (`0.78–0.88`) in the packed ORM Green channel, with raw Cycles AO in Red (`Metallic = 0` in Blue). Keep dark recessed nostrils **velvety matte (`0.64–0.68`)** with muted scale crowns inside the pit so they never catch bright specular speckles.
   - Enable `Specular IOR Level ≈ 0.52–0.58`, `Coat Weight ≈ 0.12–0.24 / Coat Roughness ≈ 0.26–0.34` (`KHR_materials_clearcoat`), and **hue-matched** `Sheen` (`KHR_materials_sheen`): pale hides (`brachio_baby`) tolerate `Sheen 0.34`, while dark/saturated hides (`ptero_mini`, `trike_baby`, `rex_baby`) MUST use a darker hue-matched `Sheen Tint` (`#8A7E5A`, `#E88A4C`, `#9AEAD8`) at `Sheen Weight 0.14–0.24` so bright studio/AR domes never wash out dark skin into chalky beige or milky peach!
   - **NEVER** use `Transmission > 0` (banned on Meta Quest 3 stereo passthrough).
4. **Upgrade Secondary Materials (Zero Smooth Plastic Parts):**
   - **Eyelids (`mat_<species>_eyelid`):** Replace flat color with a tileable `256²` NumPy 2D Voronoi micro-pebble albedo + OpenGL Tangent-Space Normal Map matched to AO-shaded brow luminance, plus matching `Coat` and `Sheen`.
   - **Nails / Claws / Horns / Beak:** Replace flat colors with a `256²` striated keratin texture (vertical growth ridges, darker cuticle root, subtle `Coat 0.24–0.32`).
   - **Eyes & Tongue:** Glossy clearcoat (`Eye: 512², Roughness 0.08, Coat 0.65–0.85`; `Tongue: Roughness 0.22, Coat 0.55`).
5. **Respect File Size, Quest 3 VRAM & Zero-Bleed Bake Hygiene:**
   - Export power-of-two GPU-compressed KTX2 textures (`export_image_format="AUTO", export_image_add_compressed_images=True, export_compressed_images_type="KTX2", export_compressed_images_fallback=False, export_use_ktx_compression=True, export_ktx_zstd_level=15, export_image_quality=92`, `alpha=False`: `1024²` BaseColor + `1024²` Normal + `512²` ORM + `512²` Eye + `256²` Eyelid Albedo/Normal + `256²` Keratin) and call `strip_ktx2_fallback_images(filepath)` from `blender/scripts/glb_ktx2_strip.py` so hero `.glb` stays **`~2.3–3.3 MiB`** (`≤ 4.0 MiB`, `4–6×` less Quest 3 ASTC VRAM, native Three.js `KTX2Loader` + Godot 4 support).
   - Keep Cycles `bake.margin <= floor(tex_size * island_margin * 0.7)` (e.g. `12 px` at `1024²` with `island_margin=0.018`) so pink mouth islands never bleed onto facial UV islands.
   - *(Optional Eye Polish):* When upgrading eyes at the same time, ensure eye centers sit clearly above the cheek/muzzle silhouette with lateral temple wraps and use **Azimuthal Equidistant Polar spherical UVs** so circular irises never diamond-pinch.

### Step 2 — Enable Real-Time Biological Skin Lighting in Three.js
Read [references/threejs-bio-lighting.md](./references/threejs-bio-lighting.md) for shader details and tuning parameters.
1. Open [`src/render/dino/speciesRenderProfiles.ts`](../../../src/render/dino/speciesRenderProfiles.ts) (re-exported by [`src/render/dino/dinoActor.ts`](../../../src/render/dino/dinoActor.ts), shader patching in [`src/render/dino/skinShader.ts`](../../../src/render/dino/skinShader.ts)) and add (or tune) the species entry in `BIOLOGICAL_SKIN_PROFILES`:
   - Lists `bodyMaterials`, `eyelidMaterials`, and optional `membraneMaterials` (for thin translucent patagium wing membranes with boosted backlit scatter — e.g. `ptero_mini`'s `mat_ptero_membrane`).
   - Sets `aoMapIntensity`, `envMapIntensity`, `clearcoatNormalScale`, `clearcoatRoughness`, `sssTint`, `rimTint`, and per-part `sssStrength` / `backStrength` / `rimStrength`.
2. `DinoActor.enhanceSpeciesMaterials()` automatically applies:
   - `4×` anisotropic filtering on all maps (`map`, `normalMap`, `roughnessMap`, `aoMap`).
   - Micro-scale clearcoat binding (`mat.clearcoatNormalMap = mat.normalMap`, `mat.clearcoatRoughnessMap = mat.roughnessMap`) so epidermal oil highlights hug individual 3D scales instead of floating like smooth cellophane.
   - Zero-extra-pass, Quest 3 stereo-safe GLSL biological SSS shadow-terminator wrap + backlit translucent rim scatter anchored at `#include <lights_fragment_begin>` with a unique `customProgramCacheKey`.
   - Eyeball exclusion on `receiveShadow` (keeping eyelids self-shadowed while glossy eyeballs stay bright and acne-free).

### Step 3 — Rebuild `.glb` & Pass Blender Studio QA Harness
1. Rebuild the model in headless Blender 5.3:
   ```bash
   /Applications/Blender.app/Contents/MacOS/Blender --background \
     --python blender/scripts/build_<species_id>.py
   ```
2. Run the automated Studio QA harness:
   ```bash
   /Applications/Blender.app/Contents/MacOS/Blender --background \
     --python .agents/skills/studio-3d-asset-workflow/scripts/qa_inspect_glb.py \
     -- public/assets/models/<species_id>.glb \
     --out-dir blender/work/qa_<species_id> \
     --clips walk,run,idle,trick_rawr \
     --wearables public/assets/models/wearables.glb \
     --toys public/assets/models/toys.glb
   ```
3. **Mandatory Visual Audit:** Open and inspect `qa_report.json` (`status: "PASS"`, `hard_failures: []`, `warnings: []`, `file_size_mb <= 4.0`, `uses_transmission: false`, `uv_zero_area_tris: 0`) AND visually inspect `turnaround_sheet.png`, `pose_stress_sheet.png`, `topology_uv_sheet.png`, and close-up previews (check open eyes, closed eyelids, inner mouth smoothness, belly crevice tone, and scale size).

### Step 4 — Live WebGL2 Visual Verification
1. Start the local HTTP dev server (`pnpm run dev:http`, port `5175`) and inspect the species live in both the sunlit **Desktop 3D Living Room** and **Photo Playroom** (`?photoRoom=1&tabletUi=1`).
2. Confirm:
   - `0` console / WebGL / GLSL shader compilation errors.
   - Individual scale highlights glint cleanly under directional room light (no smooth plastic film).
   - Shadow terminator shows warm living subdermal scatter and silhouettes catch subtle backlit window rim light alongside realistic cast shadows.

### Step 5 — Guardrail Tests & Documentation Sync
1. Extend the PBR/clearcoat/sheen + `≤ 4.0 MiB` + zero-transmission guardrail check in [`tests/guardrails/assetContracts.test.ts`](../../../tests/guardrails/assetContracts.test.ts) to cover the newly upgraded species.
2. Update [`docs/SPECIES.md`](../../../docs/SPECIES.md), [`docs/ASSET_PIPELINE.md`](../../../docs/ASSET_PIPELINE.md), and (if tri count changed) [`AGENTS.md`](../../../AGENTS.md). Append any newly discovered pitfall to [`docs/LEARNINGS.md`](../../../docs/LEARNINGS.md).
3. Run the full quality gate before declaring done:
   ```bash
   ruff check blender/scripts
   pnpm run check
   ```

---

## Reference Library

- **Blender 5.2 Multi-Scale Skin, Mask Bake, Pebbled Eyelids & Keratin Recipes:** [references/blender-skin-recipe.md](./references/blender-skin-recipe.md)
- **Three.js r187 Micro-Scale Clearcoat & Biological SSS Lighting Reference:** [references/threejs-bio-lighting.md](./references/threejs-bio-lighting.md)
- **Shipped Reference Implementation:** [`blender/scripts/build_brachio_baby.py`](../../../blender/scripts/build_brachio_baby.py), [`src/render/dino/speciesRenderProfiles.ts`](../../../src/render/dino/speciesRenderProfiles.ts) & [`src/render/dino/skinShader.ts`](../../../src/render/dino/skinShader.ts)
