# Blender 5.2 Realistic Multi-Scale Dinosaur Skin & PBR Bake Recipes

Concrete, battle-tested headless `bpy` recipes extracted from [`blender/scripts/build_brachio_baby.py`](../../../../blender/scripts/build_brachio_baby.py).

---

## 1. Scale Size Calibration Rule (~6–9 Texels per Scale)

Scale clarity depends on texel density across the body UV map (`~1.2–1.4 texels/mm` at `896²` on a `0.35–0.46 m` baby dino):
- **Too coarse (`Scale <= 105`):** Produces `~10 mm` chunky flagstones / cracked bathroom tiles on necks and bellies.
- **Too fine with `SMOOTH_F1` (`Scale >= 210`):** Blurs into 2–3 px felt/sponge static noise.
- **Studio Sweet Spot (`DISTANCE_TO_EDGE` + plump `F1` dome):**
  - **Primary Body / Neck / Legs / Tail:** `Scale = 140–168` (`~6–7 mm` crisp, organic scales = `~8 texels` wide).
  - **Delicate Face / Snout / Brow:** `Scale = 200–235` (`~4.5 mm` fine bead scales).
  - **Sparse Dorsal / Flank Feature Tubercles:** `Scale = 58–72`, gated by low-frequency `Noise` (`Scale = 16`, `0.52..0.74 -> 0.0..0.34`) and masked off the face so larger osteoderm scales appear naturally in organic clusters.

---

## 2. 3D Object-Space Multi-Scale Hide & 3-Channel `EMIT` Mask Node Pattern

Use `TexCoord.Object` with gentle domain warp (`Noise Scale = 22`, `Factor = 0.010`) so scales flow continuously across UV island boundaries with **zero seams**:

1. **Plump Living Scale Profile (Not Cracked Tiles):**
   - `vor_edge` (`DISTANCE_TO_EDGE`, `Randomness = 0.88`) → `MapRange(SMOOTHSTEP, 0.015..0.28 -> 0..1)`
   - `vor_f1` (`F1`, `Randomness = 0.88`) → `MapRange(SMOOTHSTEP, 0.0..0.68 -> 1..0)`
   - Blend **`52%` `f1_dome` + `48%` `edge_bevel`** so every scale reads as plump living dermal skin.
2. **Regional Blending + Hide Creases + Micro-Grain:**
   - Blend body vs. fine facial scales via smooth `Z`/`Y` face mask (`0.16` body baseline → `0.85` face).
   - Layer sparse feature tubercles (`feat_dome`, `0.0..0.42 -> 1..0`) gated by `feat_patch_mask * body_only_z`.
   - Mix `14%` distorted `Wave` bands (`Scale = 34`, `Distortion = 4.2`) for supple skin creases + `11%` `Noise` (`Scale = 310`) for dry-leather micro-pore grain.
3. **Oral-Cavity Bump Attenuation:**
   - Compute a smooth 3D bounding mask (`oral_cavity` in `Object` space) around the recessed mouth roof/floor and map `oral_cavity 0..1 -> Bump Strength 0.72..0.06` (`Distance = 0.0018`).
   - Result: crisp scaly skin outside the lips, smooth wet glossy tissue inside the mouth!
4. **3-Channel `EMIT` Mask Bake (`emit_height=True`):**
   - `Red` = `scale_regional` (beveled scale crown height `[0..1]`)
   - `Green` = narrow inter-scale groove (`MapRange(0.01..0.11 -> 1..0)` blended body/face)
   - `Blue` = `SeparateColor(vor_f1.Color).Red` (constant flat random ID per polygonal scale!)

---

## 3. Color-Accurate Crevice Shading & High-Contrast Biological ORM

In NumPy after baking `Position`, `Normal`, `AO`, `NORMAL`, and the 3-channel `EMIT` mask:

```python
c_var = cell_rand - 0.5  # [-0.5 .. +0.5] constant per scale!

# 1. Snap belly borders & markings (spots/stripes/rosettes) onto real scale cells:
cream_m = smoothstep_np(0.28, 0.68, raw_ventral + n_med * 0.08 + c_var * 0.26)
edge_warp = n_med * 0.18 + n_fine * 0.06 + c_var * 0.34

# 2. Region-aware crevice darkening (NEVER put dark gray grout on light cream bellies!):
pebble_skin = 1.0 - oral_mask
groove = np.clip(scale_groove, 0.0, 1.0) * pebble_skin * face_mod
crown = np.clip((scale_crown - 0.44) / 0.56, 0.0, 1.0) * pebble_skin * face_mod

dorsal_g = groove * (1.0 - cream_m)
belly_g = groove * cream_m
# Cool-shifted or hue-matched dorsal crevices + soft warm sandy belly folds:
r = np.clip(r * (1.0 - dorsal_g * 0.22 - belly_g * 0.09 + crown * 0.065), 0.0, 1.0)
g = np.clip(g * (1.0 - dorsal_g * 0.19 - belly_g * 0.11 + crown * 0.062), 0.0, 1.0)
b = np.clip(b * (1.0 - dorsal_g * 0.12 - belly_g * 0.14 + crown * 0.048), 0.0, 1.0)

# 3. High-contrast biological roughness (gleaming scale domes vs. matte crevices!):
rough = np.clip(rough - crown * 0.15 * pebble_skin + groove * 0.34 * pebble_skin, 0.26, 0.88)
```

> **Blender 5.2 sRGB Buffer Rule:** Write direct sRGB `[0..1]` arrays into 8-bit `sRGB` images (`alpha=False`, `float_buffer=False`) — do NOT double-gamma-convert with `srgb_to_linear`! Keep `Non-Color` on `normal` and `orm` images.

---

## 4. Principled BSDF & glTF 2.0 Extension Settings

On `mat_<species>_body`:
```python
if "Specular IOR Level" in bsdf.inputs:
    bsdf.inputs["Specular IOR Level"].default_value = 0.58
if "Coat Weight" in bsdf.inputs:
    bsdf.inputs["Coat Weight"].default_value = 0.24   # exports KHR_materials_clearcoat
    bsdf.inputs["Coat Roughness"].default_value = 0.26
if "Sheen Weight" in bsdf.inputs:
    bsdf.inputs["Sheen Weight"].default_value = 0.34  # exports KHR_materials_sheen
    bsdf.inputs["Sheen Roughness"].default_value = 0.54
    if "Sheen Tint" in bsdf.inputs:
        bsdf.inputs["Sheen Tint"].default_value = hex_rgba("#D8EBFF")  # species-tinted rim!
nrm_map.inputs["Strength"].default_value = 1.05
```

---

## 5. Tileable Micro-Pebbled Eyelids (`160²` Albedo + Tangent Normal)

Never leave closed eyelids as smooth untextured spheres beside a pebbled brow! Generate a periodic `22×22` 2D Voronoi height field in NumPy (`< 15 ms`), synthesize an OpenGL Tangent-Space Normal Map via periodic central differences (`R = 0.5 - gx/len`, `G = 0.5 - gy/len`, `B = 0.5 + nz/len`), and match the albedo RGB tightly to the rendered AO-shaded brow skin:
- Wire `brachio_eyelid_tex` (`sRGB`, `alpha=False`) → `Base Color`
- Wire `brachio_eyelid_normal` (`Non-Color`, `alpha=False`) → `Normal Map (Strength = 0.50)` → `Normal`
- Set `Roughness = 0.42`, `Coat Weight = 0.20 / 0.28`, `Sheen Weight = 0.30 / 0.56`
- Always UV-unwrap eyelid meshes (`smart_project`) before `bpy.ops.object.join()` so `uv_zero_area_tris == 0`.

---

## 6. Striated Keratin Hoof-Nails / Claws / Horns (`192²`)

Synthesize vertical growth ridges (`sin(u * 95) + sin(u * 190)`), subtle horizontal growth bands (`sin(v * 42)`), and cuticle-root darkening (`smoothstep(0.55, 0.05, v)`) into a `192²` RGB image (`alpha=False`) with `Roughness = 0.30` and `Coat Weight = 0.24 / 0.22`.

---

## 7. `≤ 4.0 MiB` Texture Resolution & Bake Margin Budget Table

| Embedded Image | Resolution | Color Space | Alpha | Typical PNG Size |
| :--- | :---: | :---: | :---: | :---: |
| `<species>_body_normal` | `896×896` | `Non-Color` | `False` | `~950–1,050 KB` |
| `<species>_body_basecolor` | `896×896` | `sRGB` | `False` | `~820–910 KB` |
| `<species>_body_orm` | `384×384` | `Non-Color` | `False` | `~190–220 KB` |
| `<species>_eye_tex` | `384×384` | `sRGB` | `False` | `~85–100 KB` |
| `<species>_eyelid_normal` | `160×160` | `Non-Color` | `False` | `~55–65 KB` |
| `<species>_eyelid_tex` | `160×160` | `sRGB` | `False` | `~28–35 KB` |
| `<species>_nail_keratin` | `192×192` | `sRGB` | `False` | `~28–35 KB` |
| **Total Textures** | — | — | — | **`~2.15–2.35 MiB`** |

With `~1.5 MiB` for a `17k–19.8k` tri mesh + `25–30` NLA clips, total `.glb` lands cleanly at **`3.70–3.95 MiB ≤ 4.0 MiB`** (`0` QA warnings).

> **Zero-Bleed Margin Rule:** Keep `bake.margin = 10` when `tex_size = 896` and `smart_project(..., island_margin=0.018)` (`10 / 896 = 1.12% < 1.8%`) so high-contrast pink mouth islands can never bleed across seams onto facial triangles.

---

## 8. Bonus: Azimuthal Polar Spherical Eye UVs (Zero Diamond Iris Pinch)

When authoring or upgrading eyes alongside skin, replace independent Cartesian `tanh(lx), tanh(lz_up)` eyeball UVs with **Azimuthal Equidistant Polar coordinates** so circular irises never pinch into diamonds at wide 3/4 angles:

```python
rel = (lp.vert.co - eye_center).normalized()
fwd = rel.dot(look_dir)
lx = rel.dot(x_axis)
lz_up = rel.dot(true_up)
if fwd > 0.0:
    ang = math.acos(max(-1.0, min(1.0, fwd)))
    rad_2d = math.sqrt(lx * lx + lz_up * lz_up)
    r_uv = 0.49 * (ang / (math.pi * 0.5))
    u = 0.5 + (lx / rad_2d) * r_uv if rad_2d > 1e-6 else 0.5
    v_c = 0.5 + (lz_up / rad_2d) * r_uv if rad_2d > 1e-6 else 0.5
else:
    u = 0.04 + lx * 0.025
    v_c = 0.04 + lz_up * 0.025
```

Also seat `EYE_CENTER.z` clearly above the cheek/muzzle silhouette (`eye_z >= cheek_top_z + 0.45 * eye_rad`) with lateral temple cradles wrapping behind the outer eye rim, and lift outer brow/lash wings upward (never downward outer roll `/ \`) so pupils stay centered and expressions stay warm rather than sad or bug-eyed.
