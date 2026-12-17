"""Headless Blender 5.3 script to sculpt, Cycles-bake, and export:
  public/assets/models/toy_basket.glb

Builds the portable Storybook Woven Toy Basket and 4 kid-delighting interactive
basket toys packed into 1 unified 1024^2 KTX2 PBR atlas (bake_metallic=True,
precomputed MikkTSpace TANGENTs, doubleSided=False, 9 primitives / 1 material):

  1. `toy_basket_shell`   — Woven wicker basket + quilted cream liner + braided handles (Z=0)
  2. `toy_squeaky_duck`   — Plump sunny-yellow Pixar rubber duck with glossy button eyes (Z=0)
  3. `toy_jack_box_base`  — Painted wooden Jack-in-the-Box cube with golden star crests (Z=0)
  4. `toy_jack_crank`     — Brass side crank handle + coral knob pivoted at spindle (0,0,0)
  5. `toy_jack_box_lid`   — Hinged wooden lid with gold finial pivoted at rear hinge (0,0,0)
  6. `toy_jack_puppet`    — Coiled brass spring + smiling starburst puppet pivoted at base (0,0,0)
  7. `toy_keepy_balloon`  — Glossy coral-sky star-embossed Keepy-Uppy balloon (knot at Z=0)
  8. `toy_balloon_weight` — Chunky golden wooden 5-point star tether weight (Z=0)
  9. `toy_cuddle_plush`   — Knitted periwinkle mini dino-bear cuddle plushie with heart belly (Z=0)

Run:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/scripts/build_toy_basket.py
"""

from __future__ import annotations

import math
import os
import sys

import bmesh
import bpy
from mathutils import Euler, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from nest_bake_utils import (  # noqa: E402
    bake_shared_pbr_atlas,
    export_ktx2_glb,
    hex_rgba,
    render_nest_studio_shot,
)

ROOT_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_GLB = os.path.join(ROOT_DIR, "public", "assets", "models", "toy_basket.glb")
PREVIEW_PNG = os.path.join(ROOT_DIR, "blender", "work", "toy_basket_preview.png")


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_proc_mat(
    name: str,
    hex_a: str,
    hex_b: str,
    roughness: float = 0.50,
    metallic: float = 0.0,
    noise_scale: float = 30.0,
    bump_strength: float = 0.20,
    pattern: str = "noise",
    coat_weight: float = 0.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_backface_culling = True
    c1 = hex_rgba(hex_a)
    c2 = hex_rgba(hex_b)
    mat.diffuse_color = c1

    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Metallic"].default_value = metallic
    if "Coat Weight" in bsdf.inputs and coat_weight > 0.0:
        bsdf.inputs["Coat Weight"].default_value = coat_weight
        bsdf.inputs["Coat Roughness"].default_value = 0.14

    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    nt.links.new(tex_coord.outputs["Object"], mapping.inputs["Vector"])

    if pattern == "wicker":
        mapping.inputs["Scale"].default_value = (14.0, 14.0, 26.0)
        tex = nt.nodes.new("ShaderNodeTexWave")
        tex.wave_type = "BANDS"
        tex.bands_direction = "DIAGONAL"
        tex.inputs["Scale"].default_value = 4.2
        tex.inputs["Distortion"].default_value = 2.4
        tex.inputs["Detail"].default_value = 3.0
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        fac_out = tex.outputs["Fac"]
    elif pattern == "knit":
        mapping.inputs["Scale"].default_value = (24.0, 24.0, 24.0)
        tex = nt.nodes.new("ShaderNodeTexVoronoi")
        tex.inputs["Scale"].default_value = 4.0
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        fac_out = tex.outputs["Distance"]
    elif pattern == "wood":
        mapping.inputs["Scale"].default_value = (1.0, 1.0, 4.0)
        tex = nt.nodes.new("ShaderNodeTexWave")
        tex.wave_type = "RINGS"
        tex.rings_direction = "Z"
        tex.inputs["Scale"].default_value = noise_scale * 0.35
        tex.inputs["Distortion"].default_value = 3.8
        tex.inputs["Detail"].default_value = 4.0
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        fac_out = tex.outputs["Fac"]
    else:
        tex = nt.nodes.new("ShaderNodeTexNoise")
        tex.inputs["Scale"].default_value = noise_scale
        tex.inputs["Detail"].default_value = 4.5
        tex.inputs["Roughness"].default_value = 0.52
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        fac_out = tex.outputs["Fac"]

    mix_col = nt.nodes.new("ShaderNodeMix")
    mix_col.data_type = "RGBA"
    mix_col.inputs["A"].default_value = c1
    mix_col.inputs["B"].default_value = c2
    nt.links.new(fac_out, mix_col.inputs["Factor"])
    nt.links.new(mix_col.outputs["Result"], bsdf.inputs["Base Color"])

    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["To Min"].default_value = max(0.08, roughness - 0.07)
    mr.inputs["To Max"].default_value = min(0.95, roughness + 0.07)
    nt.links.new(fac_out, mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], bsdf.inputs["Roughness"])

    if bump_strength > 0.0:
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = 0.0022
        nt.links.new(fac_out, bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def new_mesh_obj(name: str, bm: bmesh.types.BMesh, mat: bpy.types.Material, smooth: bool = True) -> bpy.types.Object:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = smooth
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def join_objects(name: str, objs: list[bpy.types.Object], smooth: bool = True) -> bpy.types.Object:
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = name
    joined.data.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # Clean any zero-area / degenerate triangles before UV unwrap & Cycles bake
    bm = bmesh.new()
    bm.from_mesh(joined.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0003)
    bmesh.ops.dissolve_degenerate(bm, dist=0.0003, edges=bm.edges)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(joined.data)
    bm.free()
    if smooth:
        for poly in joined.data.polygons:
            poly.use_smooth = True
    joined.data.validate(verbose=False)
    return joined


def make_beveled_box(
    name: str,
    size_xyz: tuple[float, float, float],
    center: tuple[float, float, float],
    bevel_w: float,
    mat: bpy.types.Material,
    rot_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size_xyz), verts=bm.verts)
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel_w, segments=2, affect="EDGES")
    if any(abs(a) > 1e-6 for a in rot_euler):
        rot_m = Euler(rot_euler, "XYZ").to_matrix().to_4x4()
        bmesh.ops.transform(bm, matrix=rot_m, verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(center), verts=bm.verts)
    return new_mesh_obj(name, bm, mat)


def make_bishop_tube(
    name: str,
    pts: list[Vector],
    radii: list[float],
    sides: int,
    mat: bpy.types.Material,
    cap_ends: bool = True,
) -> bpy.types.Object:
    """Swept closed tube using Bishop-frame parallel transport (zero mid-curve twist!)."""
    bm = bmesh.new()
    n = len(pts)
    rings: list[list[bmesh.types.BMVert]] = []

    tang0 = (pts[1] - pts[0]).normalized()
    ref = Vector((0.0, 0.0, 1.0)) if abs(tang0.z) < 0.9 else Vector((1.0, 0.0, 0.0))
    u = ref.cross(tang0).normalized()
    v = tang0.cross(u).normalized()
    prev_tang = tang0

    for i in range(n):
        if i == 0:
            tang = (pts[1] - pts[0]).normalized()
        elif i == n - 1:
            tang = (pts[-1] - pts[-2]).normalized()
        else:
            tang = (pts[i + 1] - pts[i - 1]).normalized()
            if tang.length < 1e-6:
                tang = prev_tang
        rot_q = prev_tang.rotation_difference(tang)
        u = (rot_q @ u).normalized()
        v = tang.cross(u).normalized()
        prev_tang = tang

        r = radii[i]
        ring = []
        for s in range(sides):
            ang = (s / sides) * math.tau
            p = pts[i] + (u * math.cos(ang) + v * math.sin(ang)) * r
            ring.append(bm.verts.new(p))
        rings.append(ring)

    for i in range(n - 1):
        for s in range(sides):
            s2 = (s + 1) % sides
            bm.faces.new((rings[i][s], rings[i][s2], rings[i + 1][s2], rings[i + 1][s]))

    if cap_ends:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])

    return new_mesh_obj(name, bm, mat)


def make_star_prism(
    name: str,
    outer_r: float,
    inner_r: float,
    thickness: float,
    center: Vector,
    mat: bpy.types.Material,
    rot_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    """Watertight 5-pointed storybook star medal/weight."""
    bm = bmesh.new()
    top_v: list[bmesh.types.BMVert] = []
    bot_v: list[bmesh.types.BMVert] = []
    half_t = thickness * 0.5
    for k in range(10):
        ang = math.pi * 0.5 + (k / 10.0) * math.tau
        rad = outer_r if k % 2 == 0 else inner_r
        px = math.cos(ang) * rad
        py = math.sin(ang) * rad
        top_v.append(bm.verts.new((px, py, half_t)))
        bot_v.append(bm.verts.new((px, py, -half_t)))

    top_c = bm.verts.new((0.0, 0.0, half_t + thickness * 0.22))
    bot_c = bm.verts.new((0.0, 0.0, -half_t - thickness * 0.22))
    for k in range(10):
        k2 = (k + 1) % 10
        bm.faces.new((top_c, top_v[k], top_v[k2]))
        bm.faces.new((bot_c, bot_v[k2], bot_v[k]))
        bm.faces.new((bot_v[k], bot_v[k2], top_v[k2], top_v[k]))

    if any(abs(a) > 1e-6 for a in rot_euler):
        rot_m = Euler(rot_euler, "XYZ").to_matrix().to_4x4()
        bmesh.ops.transform(bm, matrix=rot_m, verts=bm.verts)
    bmesh.ops.translate(bm, vec=center, verts=bm.verts)
    return new_mesh_obj(name, bm, mat)


def make_ellipsoid(
    name: str,
    radii: tuple[float, float, float],
    center: tuple[float, float, float],
    mat: bpy.types.Material,
    u_segs: int = 16,
    v_segs: int = 12,
    rot_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(
        bm,
        u_segments=max(6, round(u_segs * 0.72)),
        v_segments=max(5, round(v_segs * 0.72)),
        radius=1.0,
    )
    bmesh.ops.scale(bm, vec=Vector(radii), verts=bm.verts)
    if any(abs(a) > 1e-6 for a in rot_euler):
        rot_m = Euler(rot_euler, "XYZ").to_matrix().to_4x4()
        bmesh.ops.transform(bm, matrix=rot_m, verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(center), verts=bm.verts)
    return new_mesh_obj(name, bm, mat)


# ---------------------------------------------------------------------------
# 1. Portable Woven Toy Basket (`toy_basket_shell`)
# ---------------------------------------------------------------------------


def build_basket_shell(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    parts: list[bpy.types.Object] = []

    # Sculpted rounded wicker belly (watertight solidified shell grounded at Z=0)
    bm = bmesh.new()
    rings = 7
    segs = 20
    grid: list[list[bmesh.types.BMVert]] = []
    for r in range(rings):
        t = r / (rings - 1)
        z = 0.008 + t * 0.254
        rad = 0.165 + 0.056 * math.sin(t * math.pi * 0.72)
        ring: list[bmesh.types.BMVert] = []
        for s in range(segs):
            ang = (s / segs) * math.tau
            wob = 0.0038 * math.sin(ang * 12.0 + r * 1.6)
            ring.append(bm.verts.new((math.cos(ang) * (rad + wob), math.sin(ang) * (rad + wob), z)))
        grid.append(ring)
    for r in range(rings - 1):
        for s in range(segs):
            s2 = (s + 1) % segs
            bm.faces.new((grid[r][s], grid[r][s2], grid[r + 1][s2], grid[r + 1][s]))
    bm.faces.new(list(reversed(grid[0])))
    bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=0.017)
    parts.append(new_mesh_obj("basket_wicker_body", bm, mats["wicker"]))

    # Braided top rim torus
    rim_pts: list[Vector] = []
    rim_rad: list[float] = []
    rim_segs = 22
    for s in range(rim_segs + 1):
        ang = (s / rim_segs) * math.tau
        r_maj = 0.208 + 0.003 * math.sin(ang * 12.0)
        rim_pts.append(Vector((math.cos(ang) * r_maj, math.sin(ang) * r_maj, 0.264)))
        rim_rad.append(0.017 + 0.002 * math.cos(ang * 12.0))
    parts.append(make_bishop_tube("basket_rim", rim_pts, rim_rad, 8, mats["wicker_dark"], cap_ends=False))

    # Warm quilted cream cloth inner cuff & recessed bottom pad
    liner_bm = bmesh.new()
    l_segs = 18
    l_prof = [
        (0.148, 0.025),
        (0.186, 0.145),
        (0.194, 0.252),
        (0.214, 0.278),
        (0.228, 0.258),
        (0.224, 0.215),
    ]
    l_grid: list[list[bmesh.types.BMVert]] = []
    for rad, z in l_prof:
        ring = []
        for s in range(l_segs):
            ang = (s / l_segs) * math.tau
            scallop = 0.005 * math.sin(ang * 8.0) if z < 0.23 and rad > 0.21 else 0.0
            ring.append(liner_bm.verts.new((math.cos(ang) * rad, math.sin(ang) * rad, z + scallop)))
        l_grid.append(ring)
    for r in range(len(l_prof) - 1):
        for s in range(l_segs):
            s2 = (s + 1) % l_segs
            liner_bm.faces.new((l_grid[r][s], l_grid[r][s2], l_grid[r + 1][s2], l_grid[r + 1][s]))
    liner_bm.faces.new(l_grid[0])
    bmesh.ops.solidify(liner_bm, geom=list(liner_bm.faces), thickness=0.006)
    parts.append(new_mesh_obj("basket_cloth_liner", liner_bm, mats["cream_cloth"]))

    # Two braided side arch handles (Bishop-frame loops)
    for side in (-1.0, 1.0):
        h_pts: list[Vector] = []
        h_rad: list[float] = []
        for k in range(11):
            t = k / 10.0
            ang = (t - 0.5) * 0.72
            r_arch = 0.215 + 0.012 * math.sin(t * math.pi)
            z_arch = 0.256 + 0.056 * math.sin(t * math.pi)
            h_pts.append(Vector((side * math.cos(ang) * r_arch, math.sin(ang) * r_arch, z_arch)))
            h_rad.append(0.0115)
        parts.append(make_bishop_tube(f"basket_handle_{int(side)}", h_pts, h_rad, 8, mats["wicker_dark"]))

    # Cute coral-teal-gold storybook decorative stripe band around belly
    band_pts: list[Vector] = []
    band_rad: list[float] = []
    for s in range(23):
        ang = (s / 22.0) * math.tau
        band_pts.append(Vector((math.cos(ang) * 0.222, math.sin(ang) * 0.222, 0.145)))
        band_rad.append(0.0075)
    parts.append(make_bishop_tube("basket_stripe_band", band_pts, band_rad, 6, mats["teal_paint"], cap_ends=False))

    return join_objects("toy_basket_shell", parts)


# ---------------------------------------------------------------------------
# 2. Squeaky Rubber Duck (`toy_squeaky_duck`) — grounded at Z=0, facing -Y
# ---------------------------------------------------------------------------


def build_squeaky_duck(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    parts: list[bpy.types.Object] = []

    # Plump rubber duck body (slightly flattened base on Z=0, jaunty tail at +Y)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=14, radius=1.0)
    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        x *= 0.044
        y *= 0.056
        z *= 0.036
        # Upturned jaunty tail flick at +Y
        if y > 0.018:
            tail_t = (y - 0.018) / 0.038
            z += 0.022 * (tail_t ** 1.7)
            x *= max(0.32, 1.0 - 0.58 * tail_t)
        # Flatten belly gently at floor contact
        z += 0.033
        if z < 0.004:
            z = 0.002 + (z - 0.004) * 0.12
        v.co = Vector((x, y, max(0.0, z)))
    parts.append(new_mesh_obj("duck_body", bm, mats["duck_yellow"]))

    # Rounded sunny head & cozy neck bridge (facing -Y)
    parts.append(make_ellipsoid("duck_neck", (0.024, 0.024, 0.024), (0.0, -0.024, 0.068), mats["duck_yellow"], 14, 10))
    parts.append(make_ellipsoid("duck_head", (0.033, 0.034, 0.032), (0.0, -0.028, 0.092), mats["duck_yellow"], 18, 14))
    # Cute head feather tuft
    parts.append(make_ellipsoid("duck_tuft_1", (0.008, 0.012, 0.010), (0.0, -0.024, 0.124), mats["duck_yellow"], 10, 8, (0.35, 0.0, 0.0)))
    parts.append(make_ellipsoid("duck_tuft_2", (0.006, 0.009, 0.008), (0.005, -0.018, 0.121), mats["duck_yellow"], 8, 6, (0.55, 0.25, 0.0)))

    # Sculpted cozy folded teardrop wings on both flanks
    for side in (-1.0, 1.0):
        parts.append(
            make_ellipsoid(
                f"duck_wing_{int(side)}",
                (0.014, 0.033, 0.021),
                (side * 0.040, 0.005, 0.044),
                mats["duck_yellow_warm"],
                14,
                10,
                (0.18, side * 0.22, -side * 0.16),
            )
        )

    # Cheerful plump coral-orange duck bill (upper + lower lip for cute smile)
    parts.append(make_ellipsoid("duck_bill_top", (0.021, 0.022, 0.009), (0.0, -0.063, 0.089), mats["duck_orange"], 14, 10, (-0.12, 0.0, 0.0)))
    parts.append(make_ellipsoid("duck_bill_bot", (0.017, 0.018, 0.007), (0.0, -0.060, 0.081), mats["duck_orange"], 12, 8, (0.14, 0.0, 0.0)))

    # Glossy dark button eyes + crisp white specular catchlight beads + rosy cheeks
    for side in (-1.0, 1.0):
        parts.append(
            make_ellipsoid(
                f"duck_eye_{int(side)}",
                (0.0068, 0.0068, 0.0074),
                (side * 0.0185, -0.0525, 0.100),
                mats["glossy_eye"],
                12,
                10,
            )
        )
        parts.append(
            make_ellipsoid(
                f"duck_glint_{int(side)}",
                (0.0024, 0.0024, 0.0024),
                (side * 0.0195 + 0.0018, -0.0582, 0.103),
                mats["white_glint"],
                8,
                6,
            )
        )
        parts.append(
            make_ellipsoid(
                f"duck_blush_{int(side)}",
                (0.008, 0.004, 0.005),
                (side * 0.026, -0.046, 0.088),
                mats["coral_paint"],
                10,
                8,
            )
        )

    return join_objects("toy_squeaky_duck", parts)


# ---------------------------------------------------------------------------
# 3-6. Musical Jack-in-the-Box (`toy_jack_box_base`, `toy_jack_crank`, `toy_jack_box_lid`, `toy_jack_puppet`)
# ---------------------------------------------------------------------------


def build_jack_in_the_box(mats: dict[str, bpy.types.Material]) -> list[bpy.types.Object]:
    # A. Base wooden cube (0.114m wide, 0.106m tall, grounded at Z=0)
    base_parts: list[bpy.types.Object] = []
    # Outer beveled cube + carved recess inside top so puppet springs out cleanly
    base_parts.append(make_beveled_box("jb_body", (0.114, 0.114, 0.104), (0.0, 0.0, 0.052), 0.008, mats["teal_paint"]))
    base_parts.append(make_beveled_box("jb_inner_well", (0.088, 0.088, 0.010), (0.0, 0.0, 0.102), 0.002, mats["wood_dark"]))
    # Bottom walnut trim plinth & top rim trim
    base_parts.append(make_beveled_box("jb_plinth", (0.122, 0.122, 0.014), (0.0, 0.0, 0.007), 0.003, mats["wood_warm"]))
    base_parts.append(make_beveled_box("jb_rim", (0.120, 0.120, 0.011), (0.0, 0.0, 0.099), 0.003, mats["coral_paint"]))
    # Four warm golden star medallions around the 4 sides
    star_configs = [
        (Vector((0.0, -0.058, 0.052)), (math.pi * 0.5, 0.0, 0.0)),
        (Vector((0.0, 0.058, 0.052)), (-math.pi * 0.5, 0.0, 0.0)),
        (Vector((-0.058, 0.0, 0.052)), (math.pi * 0.5, 0.0, math.pi * 0.5)),
        (Vector((0.058, 0.0, 0.052)), (math.pi * 0.5, 0.0, -math.pi * 0.5)),
    ]
    for idx, (pos, rot) in enumerate(star_configs):
        base_parts.append(make_star_prism(f"jb_star_{idx}", 0.025, 0.011, 0.006, pos, mats["gold_brass"], rot))
    # Rear brass hinge barrels on +Y rim
    for side in (-0.028, 0.028):
        base_parts.append(
            make_ellipsoid(f"jb_hinge_{side:.2f}", (0.011, 0.007, 0.007), (side, 0.059, 0.105), mats["gold_brass"], 10, 8)
        )
    jack_base = join_objects("toy_jack_box_base", base_parts)

    # B. Side crank handle pivoted at spindle (0, 0, 0) — mounted at (+0.058, 0, 0.056) at runtime!
    crank_parts: list[bpy.types.Object] = []
    crank_pts = [
        Vector((0.0, 0.0, 0.0)),
        Vector((0.018, 0.0, 0.0)),
        Vector((0.022, 0.0, 0.028)),
        Vector((0.040, 0.0, 0.030)),
    ]
    crank_parts.append(make_bishop_tube("jb_crank_arm", crank_pts, [0.0048, 0.0044, 0.0044, 0.0044], 8, mats["gold_brass"]))
    crank_parts.append(make_ellipsoid("jb_crank_knob", (0.013, 0.011, 0.011), (0.044, 0.0, 0.030), mats["coral_paint"], 12, 10))
    jack_crank = join_objects("toy_jack_crank", crank_parts)

    # C. Hinged lid pivoted at rear hinge (0, 0, 0) extending along -Y (0..-0.118)
    lid_parts: list[bpy.types.Object] = []
    lid_parts.append(make_beveled_box("jb_lid_slab", (0.120, 0.120, 0.016), (0.0, -0.059, 0.008), 0.004, mats["coral_paint"]))
    lid_parts.append(make_star_prism("jb_lid_star", 0.026, 0.012, 0.007, Vector((0.0, -0.059, 0.019)), mats["gold_brass"]))
    jack_lid = join_objects("toy_jack_box_lid", lid_parts)

    # D. Spring-mounted joyful sun-star / mini-jester puppet pivoted at spring base (0, 0, 0)
    pup_parts: list[bpy.types.Object] = []
    spring_pts: list[Vector] = []
    spring_rad: list[float] = []
    coil_steps = 26
    turns = 3.25
    for k in range(coil_steps + 1):
        t = k / coil_steps
        ang = t * turns * math.tau
        r_coil = 0.020 * (1.0 - 0.18 * t)
        spring_pts.append(Vector((math.cos(ang) * r_coil, math.sin(ang) * r_coil, 0.004 + t * 0.088)))
        spring_rad.append(0.0038)
    pup_parts.append(make_bishop_tube("jb_spring", spring_pts, spring_rad, 6, mats["gold_brass"]))

    # Puppet ruffle collar + sunny round head + rosy cheeks + eyes + cute twin-tip jester cap
    pup_parts.append(make_star_prism("jb_ruffle", 0.038, 0.024, 0.009, Vector((0.0, 0.0, 0.095)), mats["teal_paint"]))
    pup_parts.append(make_ellipsoid("jb_head", (0.034, 0.032, 0.033), (0.0, 0.0, 0.128), mats["duck_yellow"], 18, 14))
    for side in (-1.0, 1.0):
        pup_parts.append(make_ellipsoid(f"jb_eye_{int(side)}", (0.0058, 0.0058, 0.0064), (side * 0.013, -0.029, 0.134), mats["glossy_eye"], 10, 8))
        pup_parts.append(make_ellipsoid(f"jb_glint_{int(side)}", (0.002, 0.002, 0.002), (side * 0.014, -0.034, 0.136), mats["white_glint"], 8, 6))
        pup_parts.append(make_ellipsoid(f"jb_blush_{int(side)}", (0.007, 0.004, 0.005), (side * 0.021, -0.025, 0.123), mats["coral_paint"], 8, 6))
        # Curved twin jester cap horns with golden jingle bells!
        horn_pts = [
            Vector((side * 0.008, 0.0, 0.155)),
            Vector((side * 0.024, 0.003, 0.178)),
            Vector((side * 0.044, 0.005, 0.172)),
        ]
        horn_mat = mats["coral_paint"] if side < 0 else mats["plush_periwinkle"]
        pup_parts.append(make_bishop_tube(f"jb_cap_{int(side)}", horn_pts, [0.015, 0.010, 0.005], 8, horn_mat))
        pup_parts.append(make_ellipsoid(f"jb_bell_{int(side)}", (0.0085, 0.0085, 0.0085), (side * 0.048, 0.005, 0.168), mats["gold_brass"], 10, 8))
    # Big happy coral nose bead
    pup_parts.append(make_ellipsoid("jb_nose", (0.0085, 0.0085, 0.0075), (0.0, -0.034, 0.126), mats["coral_paint"], 10, 8))
    jack_puppet = join_objects("toy_jack_puppet", pup_parts)

    return [jack_base, jack_crank, jack_lid, jack_puppet]


# ---------------------------------------------------------------------------
# 7-8. Keepy-Uppy Balloon (`toy_keepy_balloon`) & Star Weight (`toy_balloon_weight`)
# ---------------------------------------------------------------------------


def build_keepy_balloon(mats: dict[str, bpy.types.Material]) -> list[bpy.types.Object]:
    # Balloon dome with pinched knot cleanly at Z=0
    b_parts: list[bpy.types.Object] = []
    bm = bmesh.new()
    rings = 13
    segs = 18
    grid: list[list[bmesh.types.BMVert]] = []
    for r in range(1, rings):
        theta = (r / rings) * math.pi  # 0=bottom knot, pi=top crown (spherical polar!)
        # Teardrop modulation: fuller near upper dome, tapered smoothly down to knot
        sin_t = math.sin(theta)
        cos_t = math.cos(theta)
        taper = 0.72 + 0.34 * ((1.0 - cos_t) * 0.5)
        rad = 0.072 * sin_t * taper
        z = 0.014 + 0.088 * (1.0 - cos_t)
        ring: list[bmesh.types.BMVert] = []
        for s in range(segs):
            ang = (s / segs) * math.tau
            ring.append(bm.verts.new((math.cos(ang) * rad, math.sin(ang) * rad, z)))
        grid.append(ring)
    bot_pole = bm.verts.new((0.0, 0.0, 0.012))
    top_pole = bm.verts.new((0.0, 0.0, 0.190))
    for s in range(segs):
        s2 = (s + 1) % segs
        bm.faces.new((bot_pole, grid[0][s2], grid[0][s]))
        bm.faces.new((top_pole, grid[-1][s], grid[-1][s2]))
    for r in range(len(grid) - 1):
        for s in range(segs):
            s2 = (s + 1) % segs
            bm.faces.new((grid[r][s], grid[r][s2], grid[r + 1][s2], grid[r + 1][s]))
    b_parts.append(new_mesh_obj("balloon_bulb", bm, mats["balloon_coral"]))

    # Tied balloon neck flare & knot collar at Z=0..0.014
    k_bm = bmesh.new()
    bmesh.ops.create_cone(k_bm, cap_ends=True, cap_tris=False, segments=12, radius1=0.011, radius2=0.0055, depth=0.014)
    bmesh.ops.translate(k_bm, vec=Vector((0.0, 0.0, 0.007)), verts=k_bm.verts)
    b_parts.append(new_mesh_obj("balloon_knot", k_bm, mats["balloon_coral"]))

    # Embossed golden star emblem on front & back of the balloon
    b_parts.append(make_star_prism("balloon_star_f", 0.028, 0.013, 0.006, Vector((0.0, -0.070, 0.118)), mats["duck_yellow"], (math.pi * 0.5, 0.0, 0.0)))
    b_parts.append(make_star_prism("balloon_star_b", 0.028, 0.013, 0.006, Vector((0.0, 0.070, 0.118)), mats["duck_yellow"], (-math.pi * 0.5, 0.0, 0.0)))
    balloon_obj = join_objects("toy_keepy_balloon", b_parts)

    # Chunky golden wooden star anchor weight grounded at Z=0
    w_parts: list[bpy.types.Object] = []
    w_parts.append(make_star_prism("weight_star", 0.034, 0.016, 0.014, Vector((0.0, 0.0, 0.010)), mats["gold_brass"]))
    ring_pts = [Vector((0.0, math.cos(a) * 0.007, 0.022 + math.sin(a) * 0.007)) for a in [k / 10.0 * math.tau for k in range(11)]]
    w_parts.append(make_bishop_tube("weight_eyelet", ring_pts, [0.0022] * len(ring_pts), 6, mats["gold_brass"], cap_ends=False))
    weight_obj = join_objects("toy_balloon_weight", w_parts)

    return [balloon_obj, weight_obj]


# ---------------------------------------------------------------------------
# 9. Cozy Snuggle Plushie (`toy_cuddle_plush`) — grounded at Z=0, facing -Y
# ---------------------------------------------------------------------------


def build_cuddle_plush(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    parts: list[bpy.types.Object] = []

    # Chubby knitted sitting plushie torso
    parts.append(make_ellipsoid("plush_body", (0.042, 0.038, 0.046), (0.0, 0.0, 0.044), mats["plush_periwinkle"], 18, 14))
    # Soft cream tummy patch + stitched coral heart on belly
    parts.append(make_ellipsoid("plush_belly", (0.027, 0.016, 0.030), (0.0, -0.028, 0.043), mats["cream_cloth"], 14, 10))
    parts.append(make_ellipsoid("plush_heart_L", (0.009, 0.006, 0.011), (-0.006, -0.041, 0.047), mats["coral_paint"], 10, 8, (0.0, 0.38, 0.0)))
    parts.append(make_ellipsoid("plush_heart_R", (0.009, 0.006, 0.011), (0.006, -0.041, 0.047), mats["coral_paint"], 10, 8, (0.0, -0.38, 0.0)))

    # Cute oversized round plushie head
    parts.append(make_ellipsoid("plush_head", (0.041, 0.038, 0.036), (0.0, -0.004, 0.104), mats["plush_periwinkle"], 18, 14))
    parts.append(make_ellipsoid("plush_snout", (0.018, 0.015, 0.013), (0.0, -0.037, 0.096), mats["cream_cloth"], 14, 10))
    parts.append(make_ellipsoid("plush_nose", (0.0065, 0.005, 0.0048), (0.0, -0.050, 0.099), mats["coral_paint"], 10, 8))

    # Floppy round teddy-dino ears & mini buttercup spine tuft
    for side in (-1.0, 1.0):
        parts.append(
            make_ellipsoid(
                f"plush_ear_{int(side)}",
                (0.016, 0.011, 0.019),
                (side * 0.033, 0.002, 0.131),
                mats["plush_periwinkle"],
                12,
                10,
                (0.15, side * 0.55, 0.0),
            )
        )
        parts.append(
            make_ellipsoid(
                f"plush_ear_in_{int(side)}",
                (0.009, 0.006, 0.011),
                (side * 0.032, -0.005, 0.130),
                mats["duck_yellow_warm"],
                10,
                8,
                (0.15, side * 0.55, 0.0),
            )
        )
        # Stubby huggable plush arms & sitting paws
        parts.append(
            make_ellipsoid(
                f"plush_arm_{int(side)}",
                (0.014, 0.018, 0.022),
                (side * 0.044, -0.014, 0.056),
                mats["plush_periwinkle"],
                12,
                10,
                (0.45, side * 0.35, 0.0),
            )
        )
        parts.append(
            make_ellipsoid(
                f"plush_foot_{int(side)}",
                (0.018, 0.025, 0.016),
                (side * 0.026, -0.028, 0.015),
                mats["plush_periwinkle"],
                12,
                10,
                (0.0, 0.0, side * 0.25),
            )
        )
        parts.append(
            make_ellipsoid(
                f"plush_paw_{int(side)}",
                (0.011, 0.006, 0.010),
                (side * 0.028, -0.050, 0.015),
                mats["cream_cloth"],
                10,
                8,
            )
        )
        # Glossy stitched button eyes + glint
        parts.append(
            make_ellipsoid(
                f"plush_eye_{int(side)}",
                (0.0058, 0.0058, 0.0062),
                (side * 0.0155, -0.037, 0.109),
                mats["glossy_eye"],
                10,
                8,
            )
        )
        parts.append(
            make_ellipsoid(
                f"plush_glint_{int(side)}",
                (0.0021, 0.0021, 0.0021),
                (side * 0.0165, -0.042, 0.111),
                mats["white_glint"],
                8,
                6,
            )
        )

    # Cute stubby plush tail & 2 sunny yellow baby-dino back crests
    parts.append(make_ellipsoid("plush_tail", (0.016, 0.026, 0.016), (0.0, 0.042, 0.024), mats["plush_periwinkle"], 12, 10, (0.28, 0.0, 0.0)))
    parts.append(make_ellipsoid("plush_crest_1", (0.008, 0.011, 0.010), (0.0, 0.028, 0.124), mats["duck_yellow"], 8, 6))
    parts.append(make_ellipsoid("plush_crest_2", (0.008, 0.011, 0.010), (0.0, 0.036, 0.095), mats["duck_yellow"], 8, 6))

    return join_objects("toy_cuddle_plush", parts)


def main() -> None:
    reset_scene()

    mats = {
        "wicker": make_proc_mat("tb_wicker", "#C99357", "#9C6934", roughness=0.72, noise_scale=28.0, bump_strength=0.42, pattern="wicker"),
        "wicker_dark": make_proc_mat("tb_wicker_dark", "#A36E38", "#784D22", roughness=0.76, noise_scale=32.0, bump_strength=0.44, pattern="wicker"),
        "cream_cloth": make_proc_mat("tb_cream_cloth", "#F9EFE0", "#E8D8BE", roughness=0.84, noise_scale=40.0, bump_strength=0.22, pattern="knit"),
        "duck_yellow": make_proc_mat("tb_duck_yellow", "#FFD43B", "#F2B61D", roughness=0.26, noise_scale=26.0, bump_strength=0.05, coat_weight=0.35),
        "duck_yellow_warm": make_proc_mat("tb_duck_warm", "#F9C528", "#E3A412", roughness=0.28, noise_scale=28.0, bump_strength=0.06, coat_weight=0.3),
        "duck_orange": make_proc_mat("tb_duck_orange", "#FF7F32", "#E25C16", roughness=0.30, noise_scale=30.0, bump_strength=0.06),
        "glossy_eye": make_proc_mat("tb_eye", "#1E1916", "#0E0C0B", roughness=0.12, noise_scale=20.0, bump_strength=0.02, coat_weight=0.7),
        "white_glint": make_proc_mat("tb_glint", "#FFFFFF", "#F4F6FA", roughness=0.10, noise_scale=16.0, bump_strength=0.0),
        "teal_paint": make_proc_mat("tb_teal", "#34BFB3", "#1F968E", roughness=0.38, noise_scale=26.0, bump_strength=0.10, pattern="wood"),
        "coral_paint": make_proc_mat("tb_coral", "#F26B5B", "#D1493B", roughness=0.38, noise_scale=26.0, bump_strength=0.10, pattern="wood"),
        "wood_warm": make_proc_mat("tb_wood_warm", "#B87A42", "#875227", roughness=0.58, noise_scale=24.0, bump_strength=0.24, pattern="wood"),
        "wood_dark": make_proc_mat("tb_wood_dark", "#4E2F1B", "#311C0E", roughness=0.68, noise_scale=24.0, bump_strength=0.20, pattern="wood"),
        "gold_brass": make_proc_mat("tb_gold", "#F6CA4F", "#D69A22", roughness=0.22, metallic=0.88, noise_scale=34.0, bump_strength=0.08),
        "balloon_coral": make_proc_mat("tb_balloon", "#FF7896", "#F24D74", roughness=0.16, noise_scale=20.0, bump_strength=0.03, coat_weight=0.8),
        "plush_periwinkle": make_proc_mat("tb_plush", "#95A8F2", "#758BE0", roughness=0.88, noise_scale=36.0, bump_strength=0.34, pattern="knit"),
    }

    basket_shell = build_basket_shell(mats)
    squeaky_duck = build_squeaky_duck(mats)
    jack_base, jack_crank, jack_lid, jack_puppet = build_jack_in_the_box(mats)
    keepy_balloon, balloon_weight = build_keepy_balloon(mats)
    cuddle_plush = build_cuddle_plush(mats)

    export_objs = [
        basket_shell,
        squeaky_duck,
        jack_base,
        jack_crank,
        jack_lid,
        jack_puppet,
        keepy_balloon,
        balloon_weight,
        cuddle_plush,
    ]

    bake_shared_pbr_atlas(
        export_objs,
        prefix="toy_basket",
        tex_size=1024,
        orm_size=512,
        island_margin=0.015,
        ao_tint_srgb=(0.46, 0.36, 0.28),
        ao_strength=0.36,
        ao_samples=16,
        isolate_ao_per_object=True,
        bake_metallic=True,
        bake_emission=False,
        normal_strength=0.92,
        coat_weight=0.0,
        double_sided=False,
    )

    raw_kb, stripped_kb = export_ktx2_glb(OUT_GLB, export_objs)
    total_tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in export_objs)
    print(
        f"[build_toy_basket] Exported {OUT_GLB} "
        f"({stripped_kb / (1024 * 1024):.2f} MiB, raw {raw_kb / (1024 * 1024):.2f} MiB, "
        f"{total_tris:,} tris, {len(export_objs)} nodes)"
    )

    if os.environ.get("SKIP_PREVIEW") != "1":
        # Arrange studio diorama shot showing the basket & all 4 toys cleanly!
        basket_shell.location = (-0.26, 0.04, 0.0)
        squeaky_duck.location = (0.04, -0.06, 0.0)
        jack_base.location = (0.22, 0.02, 0.0)
        jack_crank.location = (0.22 + 0.058, 0.02, 0.056)
        jack_lid.location = (0.22, 0.02 + 0.059, 0.105)
        jack_lid.rotation_euler = (math.radians(102.0), 0.0, 0.0)
        jack_puppet.location = (0.22, 0.02, 0.092)
        keepy_balloon.location = (0.42, 0.0, 0.14)
        balloon_weight.location = (0.42, 0.0, 0.0)
        cuddle_plush.location = (-0.01, 0.12, 0.0)
        render_nest_studio_shot(
            PREVIEW_PNG,
            cam_pos=Vector((0.08, -1.05, 0.36)),
            target=Vector((0.08, 0.02, 0.15)),
            lens=42.0,
            res=1024,
            samples=20,
        )
        print(f"[build_toy_basket] Rendered studio preview: {PREVIEW_PNG}")


if __name__ == "__main__":
    main()
