# Sculpting, Retopology, Clean UVs & High-to-Low Cycles PBR Baking

Use this reference during **Stages 2–4** of `studio-3d-asset-workflow` to turn
either a procedural headless Blender sculpt or an external/AI-generated high-poly
mesh into a clean, seam-free, Pixar-/AAA-quality real-time `.glb` mesh.

---

## 1. Stage 2 — Track A: Headless Blender `bpy` High-Res Sculpt

Build the **sculpt mesh** at high resolution (`voxel_size = 0.0020–0.0028`,
yielding `80k–180k` tris) and **preserve a duplicate (`high_obj`)** before
retopologizing so Stage 4 can bake crisp micro-forms, cavity shading, and AO!

### Anatomical Integration Checklist (Avoid "Primitive Glue-On" Look)
- **Eyes & Concentric Eyelid Hoods (Critical Quest 3 Rule):** Carve deep orbital
  eye sockets into the high-res skull with an organic fleshy brow ridge and
  lower cheek rim wrapping smoothly around the eyeball. Keep glossy eyeballs and
  hollow curved upper eyelid hoods separate with **zero internal flat disc** AND
  enforce **strictly concentric circles in the `(Y, Z)` rotation plane** (e.g.,
  eyeball `R_y = R_z = 19.8 mm`, eyelid `R_y = R_z = 21.8 mm` → invariant
  `+2.0 mm` clearance at every `rotX` angle; achieve a tall-oval iris look via
  UV stretch instead of scaling the 3D eyeball taller than the rotating eyelid!).
  *Why:* An oval eyelid rotating around `X` over a taller oval eyeball swings
  its short axis *inside* the eyeball top, causing sclera bleed-through that
  reads as a "partly transparent" eyelid on Meta Quest 3. Also extend the upper
  eyelid hood deep back into the brow (`y >= -0.82` in local eye space) so
  looking down at an upward-tilted dino (`tickle_squirm`) never exposes an upper
  eyeball gap.
- **Organic Neck & Silhouettes:** Bridge chest-to-head with a single tapered
  curved neck capsule rather than stacked spheres (avoids horizontal "collar
  ring" bumps), and sculpt curved tapered feather-plumes / ridges rather than
  jellybean blobs.
- **Mouth Cavity:** Carve a genuine recessed oral cavity (upper palate + soft
  cheek commissures + gum ridge) into the upper skull and lower jaw so wide
  roars/yawns never look like a flat red polygon slab. Tuck sculpted teeth and a
  curved, grooved tongue neatly inside the gumline.
- **Toes, Claws & Hoof Nails:** Sculpt fleshy toe pads and recessed nail beds
  directly into the foot volume so keratin nails/claws emerge **from inside**
  the toe tips (never floating spheres glued onto a stump).
- **Horns, Frills, Crests & Plumes:** Blend bone/keratin bases smoothly into
  sculpted skin collars (`collar fold` + subtle scale transition) and vary tip
  taper, asymmetry, and slight organic curvature so silhouettes read alive.
- **Wing Membranes (Flyers):** Author patagium membranes as clean **parametric
  cambered quad grids** with slightly thickened leading/trailing edges and subtle
  branching ridge relief—never voxel-remesh ultra-thin membranes.

---

## 2. Stage 2 — Track B: External / Image-to-3D Mesh Drop-In

When importing a high-poly sculpt from ZBrush, Blender UI sculpt mode, Tripo,
Meshy, Rodin, or Hunyuan3D:
1. Import via `bpy.ops.import_scene.gltf` / `wm.obj_import` / `import_scene.fbx`.
2. Join body shell parts (keep glossy eyeballs, eyelids, and tongue separate if
   possible, or replace them with clean riggable eye/lid assemblies so blinking
   and catchlights stay razor-sharp).
3. **Normalize Orientation & Real-World Scale:**
   - Rotate so the face/snout points along **`-Y`** (exports as **`+Z`** in glTF).
   - Scale uniformly to exact neutral species height (`0.40 m` for `rex_baby`,
     `0.285 m` perched for `ptero_mini`, `0.36 m` to frill for `trike_baby`).
   - Translate so `min_z == 0.0` directly between feet and `X = 0` is centered.
   - Apply all transforms: `bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)`.
4. **Geometry Repair:** Run `bmesh.ops.remove_doubles(..., dist=1e-5)`, fix
   normals (`recalc_face_normals`), fill stray holes, and verify watertight
   manifoldness before retopology.
5. Keep the cleaned high-poly mesh as `high_obj` (with its imported albedo if
   re-baking color!) and generate `low_obj` in Stage 3.

---

## 3. Stage 3 — Deformation-Ready Retopology

Why raw `DECIMATE` (collapse) fails on animated characters:
- Collapse decimation creates irregular star poles and long skinny triangles
  across shoulders, hips, knees, neck, and wings—causing faceted silhouettes and
  harsh crease collapse when bent.

### Recommended Headless Retopo Strategy (Blender 5.2)
1. **Primary Body Shell — Quadriflow Remesh:**
   Duplicate `high_obj` → `low_obj`, then run:
   ```python
   bpy.ops.object.select_all(action="DESELECT")
   low_obj.select_set(True)
   bpy.context.view_layer.objects.active = low_obj
   bpy.ops.object.quadriflow_remesh(
       use_mesh_symmetry=True,
       use_preserve_sharp=True,
       use_preserve_boundary=True,
       smooth_normals=True,
       mode="FACES",
       target_faces=6500,  # ~13,000 tris after glTF triangulation; leaves budget for head/eyes/wings
   )
   ```
   - Follow with a gentle `SHRINKWRAP` (`wrap_method='NEAREST_SURFACEPOINT'`)
     targeting `high_obj` + apply modifier so the quad cage hugs the sculpt
     silhouette tightly!
   - Keep eyes, eyelids, teeth, nails, and parametric wing membranes as clean
     structured quad meshes (`target_tris_total <= 20,000`).
2. **Silhouette Density Priority:** Spend higher triangle density on the
   **face/snout/eyes/frill/hands/feet** (where Quest 3 players look up close at
   30–50 cm!) and lower density on the belly/underside.

---

## 4. Stage 3 — Clean UV Unwrapping & Zero-Seam Hygiene

Never rely on raw `smart_project` + a custom `numpy` triangle rasterizer that
skips sub-pixel triangles (`abs(denom) < 1e-6`) or computes 2D UV-space normal
gradients across arbitrarily rotated islands.

### Studio UV Rules
1. **Intentional Seams (Preferred for Quad Meshes):**
   Mark UV seams programmatically in `bmesh` along hidden anatomical lines before
   calling `bpy.ops.uv.unwrap(method='ANGLE_BASED', margin=0.018)`:
   - Ventral midline (under chin → chest/belly center → underside of tail)
   - Inner leg seams (groin → inner thigh → inner ankle → sole border)
   - Base rings around separate head/jaw/wing attachments
   - Call `bpy.ops.uv.average_islands_scale()` and `bpy.ops.uv.pack_islands(margin=0.018)`
     so texel density is uniform across the entire character!
2. **Fallback Smart Project (If Complex Unseamed Topology):**
   If using `smart_project`, use `angle_limit=math.radians(66)`,
   `island_margin=0.02`, `area_weight=0.5`, **followed by Cycles baking** (never
   custom barycentric rasterization) with `bake.margin = 16` and
   `bake.margin_type = 'EXTEND'` so every mipmap level stays seam-free.
3. **Zero-Area UV Hygiene (Eyeballs & Custom `bmesh` Details):**
   - On front-hemisphere eyeballs, project UVs via **Azimuthal Equidistant Polar
     coordinates** (`r_uv = 0.49 * math.acos(fwd) / (math.pi * 0.5)` — see
     `realistic-dino-skin-lighting/references/blender-skin-recipe.md` §8) rather
     than Cartesian `tanh` or hard `clamp()` (which pinch irises into diamonds at
     3/4 angles or collapse equator tris), and assign a small non-degenerate
     sclera patch (`u = 0.04 + lx * 0.025`) to back-facing vertices instead of
     collapsing them to a single point.
   - Always UV-unwrap custom procedural `bmesh` detail objects (feathers, tufts,
     eyelids, lash arches) before `bpy.ops.object.join()` so every triangle has
     valid non-zero UV area.
4. **Verify on `topology_uv_sheet.png` & `qa_report.json`:**
   - Every UV coordinate lies in `[0, 1]`, **`uv_zero_area_tris == 0`**.
   - Zero overlapping UV islands (unless intentionally mirrored and handled).
   - Checkerboard squares look roughly equal-sized on head, torso, and limbs.

---

## 5. Stage 4 — Headless Cycles High-to-Low PBR Baking (Blender 5.2)

Baking real raytraced **Normal + Ambient Occlusion + Diffuse/Roughness** from
`high_obj` (or procedural 3D Blender shader nodes on `high_obj`) onto `low_obj`
gives instant Pixar/AAA depth at **zero runtime GPU cost**.

### Verified Headless Cycles Bake Pattern (Blender 5.2.2 LTS)
```python
def bake_high_to_low_maps(high_obj, low_obj, size=1536, cage_extrusion=0.015):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24  # 16–32 samples is crisp for AO & clean for Normal
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.use_denoising = False  # Keep normal vectors exact

    bake = scene.render.bake
    bake.use_selected_to_active = True
    bake.cage_extrusion = cage_extrusion
    bake.max_ray_distance = cage_extrusion * 2.5
    bake.margin = 16
    bake.margin_type = "EXTEND"
    bake.normal_space = "TANGENT"

    # Target material on low_obj must have an active ShaderNodeTexImage
    mat = low_obj.data.materials[0]
    nodes = mat.node_tree.nodes
    bake_node = nodes.new("ShaderNodeTexImage")
    nodes.active = bake_node

    def _run_bake(img_name, bake_type, is_data, res):
        img = bpy.data.images.new(img_name, width=res, height=res, alpha=False)
        img.colorspace_settings.name = "Non-Color" if is_data else "sRGB"
        bake_node.image = img
        bpy.ops.object.select_all(action="DESELECT")
        high_obj.select_set(True)
        low_obj.select_set(True)
        bpy.context.view_layer.objects.active = low_obj
        if bake_type == "DIFFUSE":
            bake.use_pass_direct = False
            bake.use_pass_indirect = False
            bake.use_pass_color = True
        bpy.ops.object.bake(type=bake_type)
        return img

    nrm_img = _run_bake("baked_normal", "NORMAL", is_data=True, res=1024)
    ao_img = _run_bake("baked_ao", "AO", is_data=True, res=1024)
    col_img = _run_bake("baked_basecolor", "DIFFUSE", is_data=False, res=size)
    nodes.remove(bake_node)
    return col_img, nrm_img, ao_img
```

> **Tip (Procedural 3D Skin Detail Without UV Seams):** Build micro-scales,
> Voronoi pebbles, pycnofiber fur streaks, stripes, and keratin horn ridges as
> **3D Object-Space Blender Shader Nodes** (`TexCoord → Object` → `Voronoi` /
> `Noise` → `Bump` → `Principled BSDF`) on `high_obj`, then bake `DIFFUSE`,
> `ROUGHNESS`, `NORMAL`, and `AO` directly onto `low_obj`! Cycles projects true
> 3D-continuous bump into MikkTSpace tangent normals with **zero island seams**.

---

## 6. Look-Dev Polish Recipes (Pixar / Cozy Semi-Real / Photoreal)

### Colored Ambient Occlusion (Never Muddy Gray!)
After baking `ao_img`, composite a **subtle hue-shifted AO bounce** into
`BaseColor` in NumPy (in linear space!) while also storing raw AO in the ORM Red channel:
- **Warm species (`trike_baby`):** shift occluded crevices toward deeper warm
  burnt-sienna / plum-brown (increase saturation slightly as AO drops).
- **Cool species (`rex_baby`):** shift occluded crevices toward deep marine teal-indigo.
- **Natural species (`ptero_mini`):** shift occluded crevices toward warm umber / olive shadow.
- Keep `BaseColor` AO bake subtle (`strength ~0.25–0.35`) so real-time Three.js
  `RoomEnvironment` IBL + `aoMap` still react naturally to room lighting.

### ORM Channel Packing (glTF 2.0 + Three.js + Godot 4 Native)
Pack **`R = AO`**, **`G = Roughness`**, **`B = Metallic`** into a single `512²–1024²`
Non-Color image (`orm_img`):
- Connect `Separate Color → Green` to `Principled BSDF.Roughness` and `Blue` to `Metallic`.
- Connect `Separate Color → Red` to a `glTF Material Output` node group's `Occlusion`
  socket so Blender's glTF exporter embeds the shared `occlusionTexture` +
  `metallicRoughnessTexture` as **one single packed image** (saves VRAM and download size!).

### Material Roughness Hierarchy (Makes Models Feel Tactile Under IBL)
| Surface | Target Roughness | Notes |
| :--- | :---: | :--- |
| Glossy Eyeballs | `0.12–0.16` | Painted crisp catchlights; avoid mirror-0.0 blocky area reflections |
| Wet Nose / Tongue / Inner Mouth | `0.26–0.38` | Subtle specular life during roars & yawns |
| Keratin Horns / Beak / Claws / Nails | `0.34–0.46` | Slight sheen along ridges, rougher at skin base |
| Stylized Pixar Skin (`rex_baby`) | `0.52–0.64` | Soft velvety peach-fuzz clay feel + gentle rosy cheek warmth |
| Pebbled Semi-Real Skin (`trike_baby`) | `0.58–0.74` | Matte crevices (`+0.08` roughness in valleys), satin scale crowns |
| Pycnofiber Fur & Wing Membrane (`ptero_mini`) | `0.62–0.82` | Matte fur; slightly translucent-feeling warm rim color on thin membrane |

### Blender 5.3 Guardrails Reminder
- Write **direct sRGB `[0..1]`** values into 8-bit `sRGB` `bpy.data.images.new(..., float_buffer=False)` `img.pixels` buffers (apply `srgb_to_linear` ONLY for `float_buffer=True` images; writing linear into 8-bit sRGB double-gamma-darkens warm palettes `~4×`).
- **Flat-Material vs. Baked-Skin Color Calibration:** When a separate flat-color
  material (`mat_eyelid_*`) sits directly against a Cycles-baked `sRGB` skin
  texture (which also carries baked AO), match the flat material's actual
  rendered linear RGB & matte clay roughness (`0.60–0.68`) to the brow-socket
  skin—otherwise the flat eyelid will render ~1.5–2× brighter than the brow and
  read as a pale blank eyeball when closed!
- Always set `mat.diffuse_color = rgba` alongside `Principled BSDF` Base Color.
- Never set `mat.use_nodes = True` (deprecated in Blender 5.x/6.0).
- Never use `transmission > 0` on Quest 3 stereo assets.
