---
name: studio-3d-asset-workflow
description: >-
  Studio-grade 7-stage workflow for creating, upgrading, retopologizing, baking,
  rigging, animating, and QA-inspecting 3D character models, props, wearables,
  and glTF (.glb) animations in headless Blender 5.2 for Three.js WebXR
  (Meta Quest 3, Android/iOS AR, Desktop) and Godot 4 OpenXR. Use whenever
  improving existing species models/animations, authoring a new dinosaur species
  or prop, fixing UV/skinning/clipping defects, or auditing any .glb asset.
---

# Studio 3D Asset & Animation Workflow

A repeatable, stage-gated production pipeline that turns concept sheets (or
external sculpts) into Pixar-/AAA-polished, deformation-clean, 72–90 FPS `.glb`
assets verified by automated visual contact sheets and JSON telemetry.

> **Before starting any asset task:** Read `docs/LEARNINGS.md` and
> `docs/ASSET_PIPELINE.md` so no previously solved Blender 5.2, Three.js r170,
> or Quest 3 guardrail is violated.

---

## The 7-Stage Production Pipeline

Advance to the next stage **only after passing the current stage's Quality Gate**.

### Stage 1 — Brief, Concept & Proportion Lock
1. Inspect `assets/concept/<species_id>_turnaround.png` (or generate palette
   variants + orthographic turnaround first for new species).
2. Extract numeric ratios before modeling: total height in meters, head-to-body
   ratio, limb proportions, eye diameter/spacing, snout/beak/crest/frill angles.
3. Lock target style (`stylized-pixar`, `cozy-semi-real`, or `photorealistic`),
   locomotion mode (`ground` | `flying`), and strict budgets:
   - **Triangles:** `≤ 20,000` (target `12,000–18,000` for hero characters)
   - **Bones:** `≤ 32` (including `socket_mouth`, `socket_hat`, `socket_neck`)
   - **Max influences/vertex:** `≤ 4`
   - **Morph targets (optional):** `≤ 5` lightweight facial/corrective shape keys
   - **File size:** target `≤ 4.0 MB` per hero `.glb` (`≤ 250 KB` props/wearables)

**Gate 1:** Written proportion & budget checklist matching `SPECIES_REGISTRY`.

---

### Stage 2 — High-Res Sculpt (Dual Track)
Read [references/sculpt-retopo-bake.md](./references/sculpt-retopo-bake.md) for
full recipes. Choose the appropriate source track:
- **Track A (Headless `bpy` Procedural Sculpt):** Build an `80k–180k` tri
  high-res sculpt with deeply nestled eye sockets, continuous brow/cheek forms
  (prefer smooth curved neck capsules over stacked spheres), sculpted mouth
  cavity/palate/tongue/teeth, and anatomically embedded claws/toes (never
  detached floating spheres or flat mouth slabs). Keep eyeballs and rotating
  upper eyelids **strictly concentric circles in the `(Y, Z)` rotation plane**
  (`≥ 1.6 mm` invariant radial clearance, hood extending to `y >= -0.82` inside
  the brow) so closed lids never clip into the eyeball or expose top gaps.
- **Track B (External / Image-to-3D Drop-In):** Import external `.glb`/`.fbx`/`.obj`
  high-poly mesh, orient front to `-Y` (`+Z` in glTF), ground feet to `Z = 0.0`,
  scale to exact real-world meters, apply all transforms (`Scale = 1,1,1`), and
  separate glossy eyeballs / hollow curved eyelids / tongue if monolithic.

**Gate 2:** 4-view clay silhouette check (`Front / Side / Back / 3/4`) compared
directly against `assets/concept/<species_id>_turnaround.png`. Fix silhouette
and proportion drift **before** retopology or texturing.

---

### Stage 3 — Deformation-Ready Retopo & Clean UVs
Read [references/sculpt-retopo-bake.md](./references/sculpt-retopo-bake.md) (Sections 3–4).
1. Retopologize the high-res sculpt to `10k–18k` tris using **Quadriflow**
   (`bpy.ops.object.quadriflow_remesh`) or structured quad grids (especially for
   cambered wing membranes and limb joints) rather than raw collapse decimation
   on heavy-bending regions.
2. Unwrap with **intentional seam placement** (belly midline, inner limbs, under
   jaw/tail) or clean non-overlapping UV islands with uniform texel density and
   generous island margin (`>= 0.015`). Unwrap all custom `bmesh` details
   (plumes, lashes, eyelids) before `join()` and compress planar eyeball UVs
   smoothly with `math.tanh` + non-degenerate back projection for **`0` zero-area
   UV triangles**.

**Gate 3:** Inspect `topology_uv_sheet.png` (wireframe + UV checkerboard) from
the QA harness: clean edge flow at neck/hips/shoulders/wings, uniform checkers,
zero visible face/back UV seams.

---

### Stage 4 — High-to-Low Cycles PBR Baking & Look-Dev
Read [references/sculpt-retopo-bake.md](./references/sculpt-retopo-bake.md) (Sections 5–6).
1. Run headless **Cycles High-to-Low Baking** (`use_selected_to_active=True`,
   tuned `cage_extrusion`, `margin=16`, `margin_type='EXTEND'`):
   - **Tangent-Space Normal Map** (MikkTSpace — never UV-space `np.gradient`
     across rotated islands!)
   - **Raytraced Ambient Occlusion (AO)** baked from high-res crevices
   - **Curvature / Cavity & Thickness** masks for hand-painted warmth and thin-edge
     backscatter feel (frill rim, wing membranes, snout tip)
2. Author PBR maps respecting Blender 5.3 color-space rules (write direct sRGB
   `[0..1]` into 8-bit `sRGB` `float_buffer=False` `BaseColor` images — apply
   `srgb_to_linear` ONLY when writing to `float_buffer=True` images; use
   `Non-Color` for Normal/ORM; keep `mat.diffuse_color` synced):
   - Shift crevice AO toward **warm/cool shadowed hue** (never muddy gray).
   - Pack **ORM** (`R = AO`, `G = Roughness`, `B = Metallic`) for compact glTF
     memory & Godot 4 compatibility.
   - Establish crisp **Roughness material separation**: glossy wet eyes
     (`Roughness ≈ 0.14`, painted catchlights), damp nose/mouth (`0.28–0.38`),
     satin keratin horns/beak/claws (`0.35–0.45`), velvety/pebbled skin (`0.58–0.78`).
   - Match flat-color eyelid materials to the **actual rendered linear tone** of
     the AO-shaded brow skin (and matte clay roughness `0.60–0.68`) so closed
     eyelids never glow lighter than the surrounding face or read like a pale
     eyeball.
   - *(Optional Upgrade — Realistic Multi-Scale Hide & Biological Lighting):*
     When targeting tactile living dinosaur skin (as shipped on `brachio_baby`),
     follow [`realistic-dino-skin-lighting`](../realistic-dino-skin-lighting/SKILL.md)
     for 3D `DISTANCE_TO_EDGE + F1` multi-scale hide, oral-cavity bump masking,
     tileable micro-pebbled normal-mapped eyelids (`160²`), striated keratin
     nails (`192²`), glTF `clearcoat`/`sheen`, and `BIOLOGICAL_SKIN_PROFILES`
     micro-scale clearcoat + biological SSS wrap/rim lighting in `DinoActor`.

**Gate 4:** Inspect `turnaround_sheet.png` (Front, Side, Back, 3/4) + close-up
head shot. Zero UV bleed patches, clean eye sockets, clear AO grounding in folds.

---

### Stage 5 — Rigging, Weighting, Optional Morphs & Pose Stress Test
Read [references/rigging-skinning-qa.md](./references/rigging-skinning-qa.md).
1. Build/reuse the locked Armature (`≤ 32` bones) with mandatory nodes (`head`,
   `neck`, `jaw`, `spine`, `foot_L`, `foot_R`, `socket_mouth`, `socket_hat`,
   `socket_neck`, plus `wing_upper/forearm_L/R` for flyers).
2. Align `-Y`-facing axial, `jaw`, and eye-directed `eyelid_L/R` bones with
   `align_up=(0, 0, -1)` (and build eyelid geometry in a right-handed
   `(x_axis, look_dir, z_down)` frame with `det == +1`), then run programmatic
   assertions for `jaw_open_z`, `eyelid_close_z`, `head_bow_z`, and minimum
   eyelid-over-eyeball radial clearance (`≥ 1.5 mm` across `0°..86°`).
3. Weight with clean anatomical masks (rigid skull/frill/horns/claws, smooth
   joint falloffs), **re-pin rigid distal attachment zones** (e.g., stubby
   fingertips to `1.0 forearm`) after smoothing so claws never detach, shield
   bipedal lower-front bellies onto `hips` so thighs never pinch the centerline,
   then enforce **≤ 4 influences/vertex**
   (`vertex_group_limit_total(limit=4)`) + `vertex_group_normalize_all`.
4. *(Optional)* Add `3–5` lightweight **Shape Keys** (`happy_smile`,
   `blink_crescent`, `brow_curious`, `puff_cheeks`, `wing_fold_corrective`)
   exported with `export_morph=True` (and `export_morph_animation=True` via
   matching `id_type="KEY"` NLA track names) for Pixar-grade expression and
   clean wing folds.

**Gate 5:** Inspect the **6-panel** `pose_stress_sheet.png` from the QA harness:
wide roar, eye-level closed eyes, **Quest 3 high-angle `tickle_squirm` POV**,
deep crouch/wing fold, stride belly/hip deformation, and **live-mounted
`wearables.glb` + fetch ball** (`socket_hat`, `socket_neck`, `socket_mouth`),
plus zero eyelid clipping/coverage failures in `qa_report.json`. Zero wing/chest
self-intersection, zero floating claws, zero pale/clipping eyelids, zero tilted
wearables.

---

### Stage 6 — 12-Principles Animation Craft
Read [`dino-animation-craft`](../dino-animation-craft/SKILL.md) (authoritative animation recipes, per-species rig cheat sheets, `DinoActor` overlay rules, and automated animation guardrails) and [references/animation-principles.md](./references/animation-principles.md).
1. Author all required NLA clips (standard + species specials) using Blender 5.3 slotted `Action`s (`id_type="OBJECT"`) routed through `enforce_clip_ground_contact()` (`blender/scripts/anim_ground_lock.py`), which enforces loop-boundary keyframe completeness, wink purity, and subframe-safe floor contact automatically.
2. Apply studio 12-principles craft (anticipation, overlapping follow-through, living holds, elastic recoil, `<= 1.45 Hz` comfort cap, seamless loops) per [`dino-animation-craft`](../dino-animation-craft/SKILL.md).

**Gate 6:** Inspect multi-frame `anim_filmstrip_<clip>.png` contact sheets for `walk`, `run`, `idle`, and every newly authored/edited clip, and verify zero loop continuity, hover, frill-pitch, wink-purity, or floor-clipping failures in `qa_report.json` and `tests/guardrails/animationQuality.test.ts`.

---

### Stage 7 — Automated QA Harness & Runtime Verification
Read [references/gltf-runtime-contract.md](./references/gltf-runtime-contract.md).
1. Run the reusable headless Blender QA harness on the exported `.glb` (checks geometry/UV/weights, eyelid clearance, flyer BVH arm-through-membrane clearance across all clips, per-clip local-bone angular velocity & loop seams, and solid-material `doubleSided` hygiene):
   ```bash
   /Applications/Blender.app/Contents/MacOS/Blender --background \
     --python .agents/skills/studio-3d-asset-workflow/scripts/qa_inspect_glb.py \
     -- public/assets/models/<species_id>.glb \
     --out-dir blender/work/qa_<species_id> \
     --clips walk,run,idle,trick_rawr
   ```
   *(Add `--wearables public/assets/models/wearables.glb --toys public/assets/models/toys.glb` to auto-verify sockets, or run `pnpm run assets:qa:all` for a fast quantitative `--skip-renders` sweep across all 4 species!)*
2. Visually inspect **every generated sheet** (`turnaround_sheet.png`,
   `topology_uv_sheet.png`, `pose_stress_sheet.png`, `anim_filmstrip_*.png`)
   and review `qa_report.json` until **all hard checks PASS** and warnings are
   understood or resolved.
3. Run repo verification (includes `tests/guardrails/animationQuality.test.ts` 60 FPS Three.js `AnimationMixer` + `SmoothClipBlender` rapid-crossfade regression suite across all species):
   ```bash
   pnpm run lint:py
   pnpm run check
   ```
4. Live-verify in **Desktop Preview** (`pnpm run dev:http`, both default view
   and `?tabletUi=1`) checking Three.js `RoomEnvironment` IBL look-dev, `lookAt`,
   crossfades, wearables, and zero console/WebGL errors.
5. Sync `docs/ASSET_PIPELINE.md`, `docs/SPECIES.md`, and append any newly
   discovered Blender/glTF/Three.js gotcha to `docs/LEARNINGS.md`.

---

## Cycles-Baked KTX2 Prop & Diorama Pack Pattern (`nest_bake_utils.py`)

Use this fast, draw-call-frugal pattern whenever upgrading or creating rich multi-prop `.glb` packs (Cozy Floor Nest, `egg_and_nest.glb`, `nest_upgrades.glb`, future upgraded toys/wearables, or seasonal dioramas) so non-character props match the tactile Pixar/Ghibli craft of our 4 hero dinosaurs:

1. **Shared Cycles PBR Atlas (`blender/scripts/nest_bake_utils.py` → `bake_shared_pbr_atlas()`):**
   - Author procedural 3D object-space Cycles source shaders (bark ridges, velvet moss tufts, veined foliage, weathered flagstone, spotted bioluminescent toadstools, amber crystals), then bake groups of props into **1–2 shared `1024²` KTX2 Albedo + `1024²` MikkTSpace Tangent Normal + `512²` Packed ORM (+ optional `512²` Emissive)** atlases.
   - Always set `isolate_ao_per_object=True` when baking multiple standalone props sitting at `(0, 0, 0)` so props never cast dark cross-AO shadows onto one another.
   - Keep `bake.margin <= floor(tex_size * island_margin * 0.65)` to prevent island color bleed; write direct sRGB `[0..1]` into 8-bit `sRGB` `BaseColor` buffers.
2. **Sculpting & Material Guardrails (Lessons Learned):**
   - **Spherical-Polar Domes & Eggs:** Parameterize eggs and rounded domes in spherical polar coordinates (`z ∝ 1 - cos(θ)`, `r ∝ sin(θ)`) — never linear `z(v)` paired with `sin(v·π)`, which creates a sharp conical onion point at the pole.
   - **Dark Wood / Moss Sheen Discipline:** Keep `KHR_materials_sheen` subtle (`Sheen Weight ≤ 0.10`) with a dark hue-matched `Sheen Tint` (e.g. `#5E7A44`) on shared bark/moss atlases so bright AR/studio domes never wash dark walnut twigs or forest moss into chalky pastel.
   - **Post-Bevel `bmesh` Vertices:** `bmesh.ops.bevel()` invalidates original corner `BMVert` handles; always seed subsequent transforms/BFS from `bev["verts"]` filtered by `v.is_valid`.
   - **Runtime Pivot Convention:** Ground every standalone prop cleanly at `Z = 0` (or top hang hook at `Z = 0` for swinging lanterns) so Three.js `InstancedMesh` placement, elastic bloom sprouting, and per-instance squash-and-stretch need zero manual offsets.
3. **KTX2 Export, Tangents & Quest 3 Runtime Shaders:**
   - Call `export_ktx2_glb()` (`triangulate_ngons()` + `export_tangents=True` + Blender 5.3 KTX2 + `strip_ktx2_fallback_images()`), targeting `≤ 2.0–2.5 MiB` per pack and `≤ 28` total draw calls at full Lv 8 evolution.
   - Replace `transmission` shaders with lightweight custom `ShaderMaterial`s (`transparent: true, depthWrite: false` — e.g. procedural aqua caustic water + interactive splash ripples, additive gossamer aurora silk ribbons) and animate repeated props via per-instance `InstancedMesh` matrices.
   - Lock node names, `KHR_texture_basisu`, `TANGENT`, `TEXCOORD_0`, zero `KHR_materials_transmission`, triangle budget, and byte cap in `tests/guardrails/assetContracts.test.ts`.

---

## Reference Library & Tools

- **Sculpt, Retopo, UV & Cycles PBR Baking:** [references/sculpt-retopo-bake.md](./references/sculpt-retopo-bake.md)
- **Rigging, Weighting, Morph Targets & Pose QA:** [references/rigging-skinning-qa.md](./references/rigging-skinning-qa.md)
- **12-Principles Animation & F-Curve Craft:** [`dino-animation-craft`](../dino-animation-craft/SKILL.md) & [references/animation-principles.md](./references/animation-principles.md)
- **Realistic Multi-Scale Skin & Biological Lighting Option:** [`realistic-dino-skin-lighting`](../realistic-dino-skin-lighting/SKILL.md)
- **Three.js r170, Quest 3 & Godot 4 Contract:** [references/gltf-runtime-contract.md](./references/gltf-runtime-contract.md)
- **Headless QA & Contact-Sheet Harness:** [scripts/qa_inspect_glb.py](./scripts/qa_inspect_glb.py)
