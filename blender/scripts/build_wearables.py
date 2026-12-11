"""Build hero-grade Cycles-baked KTX2 PBR `public/assets/models/wearables.glb` in headless Blender 5.3.

Generates all 11 unlockable wearables (plus a custom quadruped Triceratops Santa
saddle-cloak variant = 12 meshes) with continuous sculpted cloth, knitted wool,
pleated silk, plush Santa fur, beveled metal, and faceted gem geometry (zero
bead-chains!), baked into 1 unified 1024^2 KTX2 PBR atlas (albedo, MikkTSpace
tangent normal, packed ORM with per-pixel metallic separation, and selective
gem/star emission).

Run with:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/scripts/build_wearables.py
"""

from __future__ import annotations

import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from nest_bake_utils import (  # noqa: E402
    bake_shared_pbr_atlas,
    export_ktx2_glb,
    hex_rgba,
    render_nest_studio_shot,
)

REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_GLB = os.path.join(REPO_ROOT, "public", "assets", "models", "wearables.glb")
PREVIEW_PNG = os.path.join(REPO_ROOT, "blender", "work", "wearables_pbr_preview.png")


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def set_smooth(obj: bpy.types.Object) -> None:
    if obj.type != "MESH":
        return
    obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
    obj.data.update()


def new_mesh_obj(name: str, bm: bmesh.types.BMesh, mat: bpy.types.Material | None = None) -> bpy.types.Object:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    set_smooth(obj)
    return obj


def join_parts(parts: list[bpy.types.Object], final_name: str) -> bpy.types.Object:
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = final_name
    obj.data.name = f"{final_name}_mesh"
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    set_smooth(obj)
    return obj


# ---------------------------------------------------------------------------
# Procedural Cycles Source Materials (baked into 1 unified PBR atlas)
# ---------------------------------------------------------------------------


def make_proc_mat(
    name: str,
    base_hex: str,
    accent_hex: str | None = None,
    roughness: float = 0.62,
    rough_var: float = 0.14,
    metallic: float = 0.0,
    noise_scale: float = 42.0,
    bump_strength: float = 0.28,
    bump_dist: float = 0.0022,
    pattern: str = "noise",  # "noise" | "knit" | "velvet" | "leather" | "fur" | "metal" | "satin"
    emit_hex: str | None = None,
    emit_strength: float = 0.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Metallic"].default_value = metallic

    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    nt.links.new(tex_coord.outputs["Object"], mapping.inputs["Vector"])

    if pattern == "knit":
        tex = nt.nodes.new("ShaderNodeTexWave")
        tex.wave_type = "BANDS"
        tex.bands_direction = "DIAGONAL"
        tex.inputs["Scale"].default_value = noise_scale
        tex.inputs["Distortion"].default_value = 2.4
        tex.inputs["Detail"].default_value = 4.0
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        fac_out = tex.outputs["Fac"]
    elif pattern == "leather":
        tex = nt.nodes.new("ShaderNodeTexVoronoi")
        tex.inputs["Scale"].default_value = noise_scale
        tex.feature = "F1"
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        fac_out = tex.outputs["Distance"]
    elif pattern == "fur":
        tex = nt.nodes.new("ShaderNodeTexNoise")
        tex.inputs["Scale"].default_value = noise_scale
        tex.inputs["Detail"].default_value = 9.0
        tex.inputs["Roughness"].default_value = 0.78
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        fac_out = tex.outputs["Fac"]
    elif pattern == "satin":
        mapping.inputs["Scale"].default_value = (4.0, 1.0, 4.0)
        tex = nt.nodes.new("ShaderNodeTexNoise")
        tex.inputs["Scale"].default_value = noise_scale
        tex.inputs["Detail"].default_value = 4.0
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        fac_out = tex.outputs["Fac"]
    else:
        tex = nt.nodes.new("ShaderNodeTexNoise")
        tex.inputs["Scale"].default_value = noise_scale
        tex.inputs["Detail"].default_value = 6.0
        tex.inputs["Roughness"].default_value = 0.58
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        fac_out = tex.outputs["Fac"]

    mix_col = nt.nodes.new("ShaderNodeMix")
    mix_col.data_type = "RGBA"
    mix_col.inputs["A"].default_value = hex_rgba(base_hex)
    mix_col.inputs["B"].default_value = hex_rgba(accent_hex or base_hex)
    nt.links.new(fac_out, mix_col.inputs["Factor"])
    nt.links.new(mix_col.outputs["Result"], bsdf.inputs["Base Color"])

    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["To Min"].default_value = max(0.06, roughness - rough_var * 0.5)
    mr.inputs["To Max"].default_value = min(0.96, roughness + rough_var * 0.5)
    nt.links.new(fac_out, mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], bsdf.inputs["Roughness"])

    if bump_strength > 0.0:
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = bump_dist
        nt.links.new(fac_out, bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    if emit_hex is not None and emit_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = hex_rgba(emit_hex)
        bsdf.inputs["Emission Strength"].default_value = emit_strength

    return mat


# ---------------------------------------------------------------------------
# Sculpted Geometry Primitives
# ---------------------------------------------------------------------------


def make_lofted_tube(
    name: str,
    rings: list[tuple[Vector, float, float]],
    segs: int,
    mat: bpy.types.Material,
    cap_start: bool = True,
    cap_end: bool = True,
    rib_count: int = 0,
    rib_amp: float = 0.0,
) -> bpy.types.Object:
    bm = bmesh.new()
    vert_rings: list[list[bmesh.types.BMVert]] = []
    n = len(rings)

    prev_tang: Vector | None = None
    side = Vector((1.0, 0.0, 0.0))
    up = Vector((0.0, 1.0, 0.0))

    for i, (center, rx, ry) in enumerate(rings):
        if i == 0:
            tang = (rings[1][0] - center).normalized()
        elif i == n - 1:
            tang = (center - rings[i - 1][0]).normalized()
        else:
            tang = (rings[i + 1][0] - rings[i - 1][0]).normalized()

        if prev_tang is None:
            up_ref = Vector((0, 0, 1)) if abs(tang.z) < 0.90 else Vector((0, 1, 0))
            side = tang.cross(up_ref).normalized()
            up = side.cross(tang).normalized()
        else:
            # Smooth Parallel Transport (Bishop frame) — eliminates sudden 90° twists on curved cones!
            rot_q = prev_tang.rotation_difference(tang)
            side = (rot_q @ side).normalized()
            side = (side - tang * side.dot(tang)).normalized()
            up = side.cross(tang).normalized()
        prev_tang = tang

        ring_vs = []
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            rib = 1.0 + rib_amp * math.cos(rib_count * ang) if rib_count > 0 else 1.0
            p = center + side * (math.cos(ang) * rx * rib) + up * (math.sin(ang) * ry * rib)
            ring_vs.append(bm.verts.new(p))
        vert_rings.append(ring_vs)

    for i in range(n - 1):
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((vert_rings[i][s], vert_rings[i][sn], vert_rings[i + 1][sn], vert_rings[i + 1][s]))

    if cap_start:
        c0 = bm.verts.new(rings[0][0])
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((c0, vert_rings[0][sn], vert_rings[0][s]))
    if cap_end:
        c1 = bm.verts.new(rings[-1][0])
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((c1, vert_rings[-1][s], vert_rings[-1][sn]))

    return new_mesh_obj(name, bm, mat)


def make_torus_sculpt(
    name: str,
    major_r: float,
    minor_r: float,
    major_segs: int,
    minor_segs: int,
    mat: bpy.types.Material,
    center: tuple[float, float, float] = (0.0, 0.0, 0.0),
    lump_amp: float = 0.0,
    rib_freq: int = 0,
    rib_amp: float = 0.0,
    squash_z: float = 1.0,
) -> bpy.types.Object:
    bm = bmesh.new()
    cx, cy, cz = center
    rings = []
    for i in range(major_segs):
        u = 2.0 * math.pi * i / major_segs
        cu, su = math.cos(u), math.sin(u)
        ring = []
        for j in range(minor_segs):
            v = 2.0 * math.pi * j / minor_segs
            rl = minor_r
            if rib_freq > 0:
                rl *= 1.0 + rib_amp * math.cos(rib_freq * u + v)
            if lump_amp > 0.0:
                rl *= 1.0 + lump_amp * (
                    math.sin(u * 9.0 + v * 2.0) * 0.55 + math.cos(u * 13.0 - v * 3.0) * 0.45
                )
            rr = major_r + math.cos(v) * rl
            zz = math.sin(v) * rl * squash_z
            ring.append(bm.verts.new((cx + cu * rr, cy + su * rr, cz + zz)))
        rings.append(ring)

    for i in range(major_segs):
        ni = (i + 1) % major_segs
        for j in range(minor_segs):
            nj = (j + 1) % minor_segs
            bm.faces.new((rings[i][j], rings[ni][j], rings[ni][nj], rings[i][nj]))
    return new_mesh_obj(name, bm, mat)


def make_five_point_star(
    name: str,
    outer_r: float,
    inner_r: float,
    thickness: float,
    mat: bpy.types.Material,
    hollow_ratio: float = 0.0,
) -> bpy.types.Object:
    """Build a solid or hollow extruded 5-point star in the XZ plane (facing -Y)."""
    bm = bmesh.new()
    pts = []
    for i in range(10):
        ang = math.pi / 2.0 + i * (math.pi / 5.0)
        r = outer_r if i % 2 == 0 else inner_r
        pts.append((math.cos(ang) * r, math.sin(ang) * r))

    ht = thickness * 0.5
    if hollow_ratio <= 0.01:
        front_vs = [bm.verts.new((x, -ht, z)) for x, z in pts]
        back_vs = [bm.verts.new((x, ht, z)) for x, z in pts]
        cf = bm.verts.new((0.0, -ht * 1.35, 0.0))
        cb = bm.verts.new((0.0, ht * 1.35, 0.0))
        for i in range(10):
            ni = (i + 1) % 10
            bm.faces.new((cf, front_vs[ni], front_vs[i]))
            bm.faces.new((cb, back_vs[i], back_vs[ni]))
            bm.faces.new((back_vs[i], front_vs[i], front_vs[ni], back_vs[ni]))
    else:
        of = [bm.verts.new((x, -ht, z)) for x, z in pts]
        ob = [bm.verts.new((x, ht, z)) for x, z in pts]
        inf = [bm.verts.new((x * hollow_ratio, -ht, z * hollow_ratio)) for x, z in pts]
        inb = [bm.verts.new((x * hollow_ratio, ht, z * hollow_ratio)) for x, z in pts]
        for i in range(10):
            ni = (i + 1) % 10
            bm.faces.new((of[i], of[ni], inf[ni], inf[i]))
            bm.faces.new((inb[i], inb[ni], ob[ni], ob[i]))
            bm.faces.new((ob[i], of[i], of[ni], ob[ni]))
            bm.faces.new((inf[i], inf[ni], inb[ni], inb[i]))
    return new_mesh_obj(name, bm, mat)


def make_crescent_moon(
    name: str,
    outer_r: float,
    thickness: float,
    mat: bpy.types.Material,
) -> bpy.types.Object:
    """Build a crisp sculpted 3D crescent moon in XZ plane (facing -Y)."""
    bm = bmesh.new()
    segs = 14
    outer_pts = []
    inner_pts = []
    for i in range(segs + 1):
        t = i / segs
        ang = -math.pi * 0.68 + t * math.pi * 1.36
        outer_pts.append((math.cos(ang) * outer_r, math.sin(ang) * outer_r))
        # Shifted inner arc creates graceful tapered horns
        bulge = math.sin(t * math.pi)
        ir = outer_r * (1.0 - 0.56 * bulge)
        inner_pts.append((math.cos(ang) * ir + outer_r * 0.22 * bulge, math.sin(ang) * ir))

    ht = thickness * 0.5
    of = [bm.verts.new((x, -ht, z)) for x, z in outer_pts]
    ob = [bm.verts.new((x, ht, z)) for x, z in outer_pts]
    inf = [bm.verts.new((x, -ht, z)) for x, z in inner_pts]
    inb = [bm.verts.new((x, ht, z)) for x, z in inner_pts]

    for i in range(segs):
        bm.faces.new((of[i], of[i + 1], inf[i + 1], inf[i]))
        bm.faces.new((inb[i], inb[i + 1], ob[i + 1], ob[i]))
        bm.faces.new((ob[i], of[i], of[i + 1], ob[i + 1]))
        bm.faces.new((inf[i], inf[i + 1], inb[i + 1], inb[i]))

    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0002)
    return new_mesh_obj(name, bm, mat)


def make_beveled_box(
    name: str,
    sx: float,
    sy: float,
    sz: float,
    bevel: float,
    mat: bpy.types.Material,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect="EDGES")
    bmesh.ops.translate(bm, vec=loc, verts=bm.verts)
    return new_mesh_obj(name, bm, mat)


# ---------------------------------------------------------------------------
# Build All 9 Hero Wearables (Exact Socket Origins & Orientations!)
# ---------------------------------------------------------------------------


def build_cozy_scarf(mats: dict) -> bpy.types.Object:
    """Knitted ribbed scarf collar + draped tasseled chest tails (origin = socket_neck)."""
    parts = []
    # Continuous ribbed knitted torus around neck
    collar = make_torus_sculpt(
        "sc_collar",
        0.049,
        0.0155,
        32,
        14,
        mats["scarf_coral"],
        center=(0.0, 0.008, 0.0),
        rib_freq=18,
        rib_amp=0.08,
        squash_z=0.92,
    )
    parts.append(collar)

    # 3 subtle raised cream knit accent bands around collar
    for ang in (0.65, 2.35, -2.05):
        cx = math.cos(ang) * 0.049
        cy = math.sin(ang) * 0.049 + 0.008
        band = make_torus_sculpt("sc_band", 0.0162, 0.0042, 14, 8, mats["scarf_cream"])
        band.rotation_euler = (math.pi / 2.0, 0.0, ang)
        band.location = (cx, cy, 0.0)
        parts.append(band)

    # Cozy front knot
    bm_k = bmesh.new()
    bmesh.ops.create_icosphere(bm_k, subdivisions=2, radius=0.0155)
    bmesh.ops.scale(bm_k, vec=(1.08, 0.92, 0.96), verts=bm_k.verts)
    bmesh.ops.translate(bm_k, vec=(0.017, -0.045, -0.003), verts=bm_k.verts)
    parts.append(new_mesh_obj("sc_knot", bm_k, mats["scarf_coral"]))

    # Draped long front tail + shorter overlapping tail
    t1_rings = [
        (Vector((0.019, -0.048, -0.008)), 0.013, 0.0065),
        (Vector((0.023, -0.055, -0.026)), 0.015, 0.0060),
        (Vector((0.027, -0.060, -0.046)), 0.0165, 0.0055),
        (Vector((0.029, -0.063, -0.060)), 0.0175, 0.0052),
    ]
    parts.append(make_lofted_tube("sc_tail_1", t1_rings, 12, mats["scarf_coral"]))
    # Cream stripe near bottom of long tail
    st_rings = [
        (Vector((0.026, -0.059, -0.045)), 0.0172, 0.0062),
        (Vector((0.0275, -0.061, -0.053)), 0.0178, 0.0060),
    ]
    parts.append(make_lofted_tube("sc_tail_stripe", st_rings, 12, mats["scarf_cream"]))

    t2_rings = [
        (Vector((0.011, -0.047, -0.008)), 0.0115, 0.0055),
        (Vector((0.005, -0.053, -0.024)), 0.0135, 0.0052),
        (Vector((0.001, -0.056, -0.040)), 0.0145, 0.0048),
    ]
    parts.append(make_lofted_tube("sc_tail_2", t2_rings, 12, mats["scarf_coral"]))

    # Knit fringes at tail ends
    for fx_off in (-0.011, -0.004, 0.004, 0.011):
        fr = make_lofted_tube(
            f"sc_fr_{fx_off}",
            [
                (Vector((0.029 + fx_off, -0.063, -0.059)), 0.0022, 0.0022),
                (Vector((0.030 + fx_off, -0.064, -0.069)), 0.0016, 0.0016),
            ],
            6,
            mats["scarf_cream"],
        )
        parts.append(fr)

    return join_parts(parts, "wearable_cozy_scarf")


def build_explorer_hat(mats: dict) -> bpy.types.Object:
    """Pinched safari canvas explorer hat with curved upturned brim, leather band & brass buckle."""
    parts = []
    # Continuous brim + pinched expedition crown sculpted via revolved profile + thumb dents
    bm = bmesh.new()
    segs = 32
    # Profile from outer brim edge -> brim top -> crown base -> crown pinch -> crown top
    profile = [
        (0.078, 0.009),
        (0.068, 0.004),
        (0.052, 0.003),
        (0.047, 0.009),
        (0.045, 0.022),
        (0.039, 0.038),
        (0.028, 0.047),
        (0.012, 0.049),
    ]
    # Add underside of brim for solid single-sided closed mesh!
    full_profile = [
        (0.042, -0.002),
        (0.058, -0.001),
        (0.075, 0.004),
        *profile,
    ]
    rings = []
    for p_idx, (r, z) in enumerate(full_profile):
        ring = []
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            # Slightly oval front-to-back (Y longer than X)
            x = math.cos(ang) * r * 0.94
            y = math.sin(ang) * r * 1.06 - 0.002
            zz = z
            # Gentle cowboy/safari curl on side brims + downward front/back dip
            if r > 0.054:
                zz += 0.007 * (math.cos(ang) ** 2) - 0.003 * (math.sin(ang) ** 2)
            # Authentic front-side safari thumb pinch on upper crown!
            if 0.020 < z < 0.048 and y < 0.005:
                pinch = math.exp(-((abs(abs(ang) - 1.12)) ** 2) / 0.16) * math.sin((z - 0.020) / 0.028 * math.pi)
                x *= 1.0 - 0.22 * pinch
            # Slight crown top crease along Y
            if p_idx == len(full_profile) - 1:
                zz -= 0.0035 * (1.0 - abs(math.cos(ang)))
            ring.append(bm.verts.new((x, y, zz)))
        rings.append(ring)

    for i in range(len(rings) - 1):
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((rings[i][s], rings[i][sn], rings[i + 1][sn], rings[i + 1][s]))
    # Close underside & crown top
    c_bot = bm.verts.new((0.0, -0.002, -0.002))
    c_top = bm.verts.new((0.0, -0.002, 0.046))
    for s in range(segs):
        sn = (s + 1) % segs
        bm.faces.new((c_bot, rings[0][sn], rings[0][s]))
        bm.faces.new((c_top, rings[-1][s], rings[-1][sn]))
    hat_shell = new_mesh_obj("eh_shell", bm, mats["hat_canvas"])
    hat_shell.rotation_euler = (-0.06, 0.0, 0.0)
    parts.append(hat_shell)

    # Stitched leather hatband hugging crown base
    band = make_torus_sculpt("eh_band", 0.0465, 0.0055, 28, 10, mats["leather_brown"], center=(0.0, -0.002, 0.013), squash_z=1.35)
    band.scale = (0.94, 1.06, 1.0)
    band.rotation_euler = (-0.06, 0.0, 0.0)
    parts.append(band)

    # Beveled antique-brass front buckle clasp (-Y)
    buckle = make_beveled_box("eh_buckle", 0.016, 0.006, 0.014, 0.002, mats["brass_metal"], (0.0, -0.052, 0.016))
    parts.append(buckle)
    return join_parts(parts, "wearable_explorer_hat")


def build_bow_tie(mats: dict) -> bpy.types.Object:
    """Pleated crimson satin bow tie with gold center knot & snug neck ribbon."""
    parts = []
    # Subtle snug ribbon band around neck
    strap = make_torus_sculpt("bt_strap", 0.048, 0.0042, 24, 8, mats["bowtie_red"], center=(0.0, 0.008, -0.004), squash_z=1.25)
    parts.append(strap)

    # Pleated left & right satin bow wings (lofted flared hourglass!)
    for sgn in (-1.0, 1.0):
        wing_rings = [
            (Vector((sgn * 0.006, -0.048, -0.004)), 0.0055, 0.0075),
            (Vector((sgn * 0.018, -0.048, -0.004)), 0.0070, 0.0125),
            (Vector((sgn * 0.032, -0.046, -0.004)), 0.0068, 0.0175),
            (Vector((sgn * 0.040, -0.044, -0.004)), 0.0042, 0.0155),
        ]
        parts.append(make_lofted_tube(f"bt_wing_{sgn}", wing_rings, 14, mats["bowtie_red"], rib_count=3, rib_amp=0.10))

    # Wrapped gold satin center knot
    knot = make_beveled_box("bt_knot", 0.014, 0.014, 0.017, 0.0045, mats["gold_metal"], (0.0, -0.049, -0.004))
    parts.append(knot)
    return join_parts(parts, "wearable_bow_tie")


def build_golden_crown(mats: dict) -> bpy.types.Object:
    """Continuous beveled royal gold crown with 5 scalloped peaks & bezel-set faceted gems."""
    parts = []
    # Continuous undulating crown wall (5 regal peaks rising smoothly out of a solid diadem band!)
    bm = bmesh.new()
    segs = 40
    r_bot = 0.030
    r_top = 0.035
    thick = 0.0055

    o_bot, o_mid, o_top = [], [], []
    i_bot, i_mid, i_top = [], [], []
    for s in range(segs):
        ang = 2.0 * math.pi * s / segs - math.pi * 0.5
        ca, sa = math.cos(ang), math.sin(ang)
        # 5 sharp-crested regal points around the crown
        wave = max(0.0, math.cos(5.0 * (ang + math.pi * 0.5))) ** 1.7
        z_top = 0.020 + 0.022 * wave
        z_mid = 0.011

        o_bot.append(bm.verts.new((ca * r_bot, sa * r_bot, 0.001)))
        o_mid.append(bm.verts.new((ca * (r_bot + 0.002), sa * (r_bot + 0.002), z_mid)))
        o_top.append(bm.verts.new((ca * r_top, sa * r_top, z_top)))

        i_bot.append(bm.verts.new((ca * (r_bot - thick), sa * (r_bot - thick), 0.001)))
        i_mid.append(bm.verts.new((ca * (r_bot - thick + 0.0015), sa * (r_bot - thick + 0.0015), z_mid)))
        i_top.append(bm.verts.new((ca * (r_top - thick * 0.78), sa * (r_top - thick * 0.78), z_top)))

    for s in range(segs):
        sn = (s + 1) % segs
        # Outer wall
        bm.faces.new((o_bot[s], o_bot[sn], o_mid[sn], o_mid[s]))
        bm.faces.new((o_mid[s], o_mid[sn], o_top[sn], o_top[s]))
        # Inner wall
        bm.faces.new((i_bot[sn], i_bot[s], i_mid[s], i_mid[sn]))
        bm.faces.new((i_mid[sn], i_mid[s], i_top[s], i_top[sn]))
        # Top & bottom rims
        bm.faces.new((o_top[s], o_top[sn], i_top[sn], i_top[s]))
        bm.faces.new((i_bot[s], i_bot[sn], o_bot[sn], o_bot[s]))

    parts.append(new_mesh_obj("cr_diadem", bm, mats["gold_metal"]))

    # Beaded lower gold trim ring
    parts.append(make_torus_sculpt("cr_rim_bot", r_bot, 0.0032, 30, 8, mats["gold_metal"], center=(0.0, 0.0, 0.003)))

    # 5 regal pearl/gem finials at peaks + 5 inset gems around front band
    for i in range(5):
        a = (i / 5.0) * math.pi * 2.0 - math.pi * 0.5
        px, py = math.cos(a) * (r_top - 0.002), math.sin(a) * (r_top - 0.002)
        gem_mat = mats["gem_ruby"] if i % 2 == 0 else mats["gem_teal"]
        bm_tip = bmesh.new()
        bmesh.ops.create_icosphere(bm_tip, subdivisions=2, radius=0.0056)
        bmesh.ops.translate(bm_tip, vec=(px, py, 0.045), verts=bm_tip.verts)
        parts.append(new_mesh_obj(f"cr_tip_{i}", bm_tip, gem_mat))

        # Band jewel inset
        gx, gy = math.cos(a) * (r_bot + 0.0042), math.sin(a) * (r_bot + 0.0042)
        band_mat = mats["gem_teal"] if i % 2 == 0 else mats["gem_ruby"]
        bm_g = bmesh.new()
        bmesh.ops.create_icosphere(bm_g, subdivisions=1, radius=0.0052)
        bmesh.ops.scale(bm_g, vec=(1.0, 1.0, 1.2), verts=bm_g.verts)
        bmesh.ops.translate(bm_g, vec=(gx, gy, 0.011), verts=bm_g.verts)
        parts.append(new_mesh_obj(f"cr_gem_{i}", bm_g, band_mat))

    return join_parts(parts, "wearable_golden_crown")


def build_santa_hat(mats: dict) -> bpy.types.Object:
    """Continuous curved plush crimson velvet Santa hat with fluffy fur cuff & pom-pom."""
    parts = []
    # Fluffy organic faux-fur cuff torus (no individual beads!)
    cuff = make_torus_sculpt(
        "sh_fur_cuff",
        0.045,
        0.0145,
        32,
        14,
        mats["santa_fur"],
        center=(0.0, 0.0, 0.011),
        lump_amp=0.14,
        squash_z=0.92,
    )
    parts.append(cuff)

    # Smooth continuous curving crimson velvet cone drooping cozily backward (+Y) and right (+X)
    cone_rings = [
        (Vector((0.000, 0.000, 0.016)), 0.044, 0.044),
        (Vector((0.002, 0.004, 0.036)), 0.039, 0.039),
        (Vector((0.008, 0.014, 0.056)), 0.031, 0.031),
        (Vector((0.019, 0.028, 0.072)), 0.023, 0.022),
        (Vector((0.033, 0.044, 0.080)), 0.015, 0.015),
        (Vector((0.046, 0.059, 0.075)), 0.0095, 0.0095),
        (Vector((0.054, 0.068, 0.063)), 0.0055, 0.0055),
    ]
    parts.append(make_lofted_tube("sh_velvet_cone", cone_rings, 24, mats["santa_velvet"], rib_count=5, rib_amp=0.03))

    # Sculpted fluffy plush pom-pom at drooped tip
    bm_p = bmesh.new()
    bmesh.ops.create_icosphere(bm_p, subdivisions=3, radius=0.0175)
    for v in bm_p.verts:
        n = v.co.normalized()
        fluff = 1.0 + 0.14 * (math.sin(n.x * 8.0 + n.y * 6.0) * math.cos(n.z * 7.5))
        v.co *= fluff
    bmesh.ops.translate(bm_p, vec=(0.057, 0.072, 0.058), verts=bm_p.verts)
    parts.append(new_mesh_obj("sh_pompom", bm_p, mats["santa_fur"]))

    return join_parts(parts, "wearable_santa_hat")


def build_star_shades(mats: dict) -> bpy.types.Object:
    """True hollow extruded golden 5-point Star Shades with recessed glossy teal star lenses."""
    parts = []
    for idx, sx in enumerate((-0.031, 0.031)):
        # Crisp hollow 5-point gold star frame
        frame = make_five_point_star(f"ss_frame_{idx}", 0.0285, 0.0142, 0.0065, mats["gold_metal"], hollow_ratio=0.68)
        frame.location = (sx, -0.002, 0.0)
        parts.append(frame)

        # Recessed matching 5-point glossy teal lens
        lens = make_five_point_star(f"ss_lens_{idx}", 0.0205, 0.0102, 0.0032, mats["shades_lens"], hollow_ratio=0.0)
        lens.location = (sx, -0.0015, 0.0)
        parts.append(lens)

        # Sculpted curved temple arm sweeping back (+Y) with ear hook
        sgn = -1.0 if sx < 0 else 1.0
        arm_rings = [
            (Vector((sgn * 0.049, -0.001, 0.004)), 0.0028, 0.0032),
            (Vector((sgn * 0.051, 0.022, 0.005)), 0.0025, 0.0028),
            (Vector((sgn * 0.049, 0.046, 0.003)), 0.0024, 0.0025),
            (Vector((sgn * 0.046, 0.056, -0.006)), 0.0022, 0.0022),
        ]
        parts.append(make_lofted_tube(f"ss_arm_{idx}", arm_rings, 8, mats["gold_metal"]))

    # Sculpted curved nose bridge
    bridge_rings = [
        (Vector((-0.015, -0.003, 0.003)), 0.0026, 0.0026),
        (Vector((0.0, -0.005, 0.006)), 0.0028, 0.0028),
        (Vector((0.015, -0.003, 0.003)), 0.0026, 0.0026),
    ]
    parts.append(make_lofted_tube("ss_bridge", bridge_rings, 8, mats["gold_metal"]))
    return join_parts(parts, "wearable_star_shades")


def build_superhero_cape(mats: dict) -> bpy.types.Object:
    """Continuous draped pleated crimson superhero cape with golden clasp, trim & 5-point star."""
    parts = []
    # Smooth velvet neck collar + gold front clasp medallion
    collar = make_torus_sculpt("cp_collar", 0.049, 0.0095, 28, 10, mats["cape_crimson"], center=(0.0, 0.008, 0.003), squash_z=0.95)
    parts.append(collar)

    clasp = make_five_point_star("cp_clasp", 0.014, 0.0072, 0.006, mats["gold_metal"])
    clasp.location = (0.0, -0.045, 0.003)
    parts.append(clasp)

    # Continuous thickened draped cloth sheet (13 cols × 9 rows) with 3 heroic billow pleats!
    bm = bmesh.new()
    nu = 13
    nv = 9
    thick = 0.0045
    top_grid = []
    bot_grid = []

    for j in range(nv):
        v = j / (nv - 1)  # 0 = neck back, 1 = bottom flowing hem
        # Draped S-curve sweeping backward (+Y) and downward (-Z)
        y_base = 0.048 + v * 0.132
        z_base = 0.004 - (v**1.15) * 0.088 + math.sin(v * math.pi) * 0.010
        half_w = 0.040 + (v**0.82) * 0.048
        t_row, b_row = [], []
        for i in range(nu):
            u = (i / (nu - 1)) * 2.0 - 1.0  # -1..+1 across width
            x = u * half_w
            # Natural cloth pleats (amplitude grows toward free hem) + shoulder arch
            pleat = math.cos(u * math.pi * 2.5) * 0.0065 * (v**1.1)
            arch = -0.012 * (u**2) * (1.0 - 0.35 * v)
            y = y_base - 0.010 * (u**2) * (1.0 - v)
            z = z_base + pleat + arch
            t_row.append(bm.verts.new((x, y, z + thick * 0.5)))
            b_row.append(bm.verts.new((x, y, z - thick * 0.5)))
        top_grid.append(t_row)
        bot_grid.append(b_row)

    for j in range(nv - 1):
        for i in range(nu - 1):
            bm.faces.new((top_grid[j][i], top_grid[j][i + 1], top_grid[j + 1][i + 1], top_grid[j + 1][i]))
            bm.faces.new((bot_grid[j][i + 1], bot_grid[j][i], bot_grid[j + 1][i], bot_grid[j + 1][i + 1]))
    # Stitch all 4 perimeter edges for solid closed single-sided cloth!
    for i in range(nu - 1):
        bm.faces.new((bot_grid[0][i], bot_grid[0][i + 1], top_grid[0][i + 1], top_grid[0][i]))
        bm.faces.new((top_grid[-1][i], top_grid[-1][i + 1], bot_grid[-1][i + 1], bot_grid[-1][i]))
    for j in range(nv - 1):
        bm.faces.new((top_grid[j][0], top_grid[j + 1][0], bot_grid[j + 1][0], bot_grid[j][0]))
        bm.faces.new((bot_grid[j][-1], bot_grid[j + 1][-1], top_grid[j + 1][-1], top_grid[j][-1]))

    parts.append(new_mesh_obj("cp_sheet", bm, mats["cape_crimson"]))

    # Gold trim cord running neatly along the flowing lower hem
    hem_rings = []
    for i in range(nu):
        u = (i / (nu - 1)) * 2.0 - 1.0
        x = u * 0.088
        pleat = math.cos(u * math.pi * 2.5) * 0.0065
        arch = -0.012 * (u**2) * 0.65
        hem_rings.append((Vector((x, 0.181, -0.084 + pleat + arch)), 0.0036, 0.0036))
    parts.append(make_lofted_tube("cp_hem_gold", hem_rings, 8, mats["gold_metal"]))

    # Crisp 5-point gold hero star emblem lying flush on the sloped upper back of the cape
    # Star faces ±Y; rotX(+0.98) aligns +Y to (0, cos 0.98, sin 0.98) = (0, 0.56, 0.83), matching cape surface normal!
    star = make_five_point_star("cp_star", 0.022, 0.0095, 0.0045, mats["gold_glow"])
    star.rotation_euler = (0.98, 0.0, 0.0)
    star.location = (0.0, 0.118, -0.027)
    parts.append(star)

    return join_parts(parts, "wearable_superhero_cape")


def build_wizard_hat(mats: dict) -> bpy.types.Object:
    """Continuous curved midnight-indigo wizard hat with violet sash, crescent moon & 5-point stars."""
    parts = []
    # Gently wavy wide conical brim (closed single-sided mesh!)
    bm = bmesh.new()
    segs = 34
    brim_profile = [
        (0.038, 0.000),
        (0.062, -0.001),
        (0.084, 0.003),
        (0.086, 0.0065),
        (0.064, 0.0055),
        (0.044, 0.011),
    ]
    rings = []
    for r, z in brim_profile:
        ring = []
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            wave = 0.0045 * math.sin(ang * 3.0 + 0.5) if r > 0.06 else 0.0
            ring.append(bm.verts.new((math.cos(ang) * r, math.sin(ang) * r + 0.002, z + wave)))
        rings.append(ring)
    for i in range(len(rings) - 1):
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((rings[i][s], rings[i][sn], rings[i + 1][sn], rings[i + 1][s]))
    c_bot = bm.verts.new((0.0, 0.002, 0.000))
    c_top = bm.verts.new((0.0, 0.002, 0.011))
    for s in range(segs):
        sn = (s + 1) % segs
        bm.faces.new((c_bot, rings[0][sn], rings[0][s]))
        bm.faces.new((c_top, rings[-1][s], rings[-1][sn]))
    parts.append(new_mesh_obj("wh_brim", bm, mats["wiz_indigo"]))

    # Violet-silk sash band around crown base
    parts.append(make_torus_sculpt("wh_sash", 0.044, 0.0072, 28, 10, mats["wiz_sash"], center=(0.0, 0.002, 0.016), squash_z=1.35))

    # Smooth curving tall wizard cone leaning gracefully back-right (+Y, +X)
    cone_rings = [
        (Vector((0.000, 0.002, 0.012)), 0.045, 0.045),
        (Vector((0.002, 0.005, 0.036)), 0.038, 0.038),
        (Vector((0.007, 0.013, 0.064)), 0.029, 0.029),
        (Vector((0.015, 0.024, 0.090)), 0.020, 0.020),
        (Vector((0.028, 0.039, 0.109)), 0.011, 0.011),
        (Vector((0.042, 0.056, 0.114)), 0.003, 0.003),
    ]
    parts.append(make_lofted_tube("wh_cone", cone_rings, 24, mats["wiz_indigo"], rib_count=4, rib_amp=0.025))

    # Glowing 3D sculpted crescent moon on the front (-Y)
    moon = make_crescent_moon("wh_moon", 0.0135, 0.0042, mats["gold_glow"])
    moon.location = (0.0, -0.045, 0.027)
    moon.rotation_euler = (-0.22, 0.18, 0.0)
    parts.append(moon)

    # Tip star + 5 twinkling 5-point stars hugging the cone!
    tip_star = make_five_point_star("wh_tip_star", 0.0125, 0.0056, 0.0055, mats["gold_glow"])
    tip_star.location = (0.045, 0.060, 0.114)
    parts.append(tip_star)

    star_placements = [
        ((0.027, -0.025, 0.052), (-0.24, 0.0, 0.72)),
        ((-0.026, -0.022, 0.062), (-0.26, 0.0, -0.78)),
        ((0.004, -0.024, 0.082), (-0.34, 0.0, 0.12)),
        ((0.026, 0.025, 0.072), (0.30, 0.0, 2.35)),
        ((-0.024, 0.022, 0.048), (0.24, 0.0, -2.40)),
    ]
    for idx, (loc, rot) in enumerate(star_placements):
        st = make_five_point_star(f"wh_star_{idx}", 0.0085, 0.0038, 0.0035, mats["gold_glow"])
        st.location = loc
        st.rotation_euler = rot
        parts.append(st)

    return join_parts(parts, "wearable_wizard_hat")


def build_aviator_goggles(mats: dict) -> bpy.types.Object:
    """Lathed riveted antique-brass aviator goggles with cyan domed lenses & buckled leather strap."""
    parts = []
    for side_idx, sx in enumerate((-0.029, 0.029)):
        # Lathed brass bezel barrel (aligned along Y, facing -Y)
        bm = bmesh.new()
        segs = 24
        # (radius, y_pos)
        cup_prof = [
            (0.0175, 0.010),
            (0.0205, 0.008),
            (0.0205, -0.007),
            (0.0195, -0.0095),
            (0.0152, -0.0095),
            (0.0152, 0.007),
        ]
        rings = []
        for r, y in cup_prof:
            ring = []
            for s in range(segs):
                ang = 2.0 * math.pi * s / segs
                ring.append(bm.verts.new((sx + math.cos(ang) * r, y, math.sin(ang) * r)))
            rings.append(ring)
        for i in range(len(rings) - 1):
            for s in range(segs):
                sn = (s + 1) % segs
                bm.faces.new((rings[i][s], rings[i][sn], rings[i + 1][sn], rings[i + 1][s]))
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((rings[-1][s], rings[-1][sn], rings[0][sn], rings[0][s]))
        parts.append(new_mesh_obj(f"gog_cup_{side_idx}", bm, mats["brass_metal"]))

        # Cushioned leather face pad behind bezel
        pad = make_torus_sculpt(f"gog_pad_{side_idx}", 0.019, 0.0046, 22, 10, mats["leather_brown"])
        pad.rotation_euler = (math.pi / 2.0, 0.0, 0.0)
        pad.location = (sx, 0.0105, 0.0)
        parts.append(pad)

        # Domed gleaming cyan glass lens
        bm_l = bmesh.new()
        bmesh.ops.create_icosphere(bm_l, subdivisions=2, radius=0.0162)
        bmesh.ops.scale(bm_l, vec=(1.0, 0.34, 1.0), verts=bm_l.verts)
        bmesh.ops.translate(bm_l, vec=(sx, -0.0055, 0.0), verts=bm_l.verts)
        parts.append(new_mesh_obj(f"gog_lens_{side_idx}", bm_l, mats["gog_glass"]))

        # 6 tiny brass bezel rivets around front rim
        for r_i in range(6):
            a = r_i * (math.pi / 3.0)
            bm_r = bmesh.new()
            bmesh.ops.create_icosphere(bm_r, subdivisions=1, radius=0.0019)
            bmesh.ops.translate(bm_r, vec=(sx + math.cos(a) * 0.0185, -0.0098, math.sin(a) * 0.0185), verts=bm_r.verts)
            parts.append(new_mesh_obj(f"gog_riv_{side_idx}_{r_i}", bm_r, mats["gold_metal"]))

        # Side brass buckle housing where leather strap attaches
        sgn = -1.0 if sx < 0 else 1.0
        parts.append(make_beveled_box(f"gog_hinge_{side_idx}", 0.005, 0.012, 0.014, 0.0014, mats["brass_metal"], (sgn * 0.049, 0.008, 0.0)))

    # Sculpted leather nose bridge + brass stud
    parts.append(make_beveled_box("gog_bridge", 0.018, 0.007, 0.007, 0.002, mats["leather_brown"], (0.0, -0.001, 0.003)))
    bm_st = bmesh.new()
    bmesh.ops.create_icosphere(bm_st, subdivisions=1, radius=0.0032)
    bmesh.ops.translate(bm_st, vec=(0.0, -0.005, 0.003), verts=bm_st.verts)
    parts.append(new_mesh_obj("gog_bridge_stud", bm_st, mats["brass_metal"]))

    # Continuous wrap-around leather head strap curving smoothly behind (+Y)
    strap_rings = []
    for k in range(13):
        t = k / 12.0
        ang = -0.18 + t * (math.pi + 0.36)
        # Left temple (-0.049, 0.010) -> back of head (0.0, 0.072) -> right temple (+0.049, 0.010)
        x = -math.cos(ang) * 0.0495
        y = 0.010 + math.sin(ang) * 0.062
        strap_rings.append((Vector((x, y, 0.001)), 0.0032, 0.0075))
    parts.append(make_lofted_tube("gog_strap", strap_rings, 10, mats["leather_brown"]))

    return join_parts(parts, "wearable_aviator_goggles")


def build_santa_cloak(mats: dict) -> bpy.types.Object:
    """Plush crimson velvet Santa cloak with fluffy white fur collar, fur-trimmed hem, gold belt clasp & sleigh bell."""
    parts = []
    # 1. Thick fluffy snow-white faux-fur collar around neck (matching santa_hat fur!)
    collar = make_torus_sculpt(
        "sck_fur_collar",
        0.050,
        0.0155,
        28,
        12,
        mats["santa_fur"],
        center=(0.0, 0.008, 0.004),
        lump_amp=0.14,
        squash_z=0.90,
    )
    parts.append(collar)

    # 2. Cute crimson velvet chest mantle tab + Santa black-and-gold belt buckle & golden sleigh bell at front (-Y)
    bib_rings = [
        (Vector((0.0, -0.044, 0.002)), 0.028, 0.0075),
        (Vector((0.0, -0.052, -0.014)), 0.032, 0.0068),
        (Vector((0.0, -0.055, -0.028)), 0.026, 0.0058),
    ]
    parts.append(make_lofted_tube("sck_front_bib", bib_rings, 14, mats["santa_velvet"]))
    # Fluffy white fur bottom border on the front chest bib
    parts.append(
        make_lofted_tube(
            "sck_bib_fur",
            [
                (Vector((-0.025, -0.054, -0.028)), 0.0065, 0.0065),
                (Vector((0.000, -0.058, -0.031)), 0.0072, 0.0072),
                (Vector((0.025, -0.054, -0.028)), 0.0065, 0.0065),
            ],
            10,
            mats["santa_fur"],
            rib_count=5,
            rib_amp=0.08,
        )
    )
    # Mini black Santa belt strap + gold buckle frame + gleaming golden jingle bell on front chest!
    parts.append(
        make_beveled_box(
            "sck_belt_tab", 0.044, 0.006, 0.011, 0.0016, mats["santa_belt_black"], (0.0, -0.057, -0.012)
        )
    )
    parts.append(
        make_beveled_box(
            "sck_buckle_gold", 0.017, 0.0075, 0.015, 0.0020, mats["gold_metal"], (0.0, -0.0585, -0.012)
        )
    )
    # Gleaming golden sleigh bell tucked just below collar knot
    bm_bell = bmesh.new()
    bmesh.ops.create_icosphere(bm_bell, subdivisions=2, radius=0.0095)
    bmesh.ops.scale(bm_bell, vec=(1.0, 0.96, 1.04), verts=bm_bell.verts)
    bmesh.ops.translate(bm_bell, vec=(0.0, -0.062, -0.026), verts=bm_bell.verts)
    parts.append(new_mesh_obj("sck_jingle_bell", bm_bell, mats["gold_glow"]))

    # 3. Continuous thickened draped crimson velvet Santa cloak sheet (11 cols x 8 rows, closed single-sided!)
    bm = bmesh.new()
    nu = 11
    nv = 8
    thick = 0.0048
    top_grid = []
    bot_grid = []

    def cloak_pos(u: float, v: float) -> tuple[float, float, float]:
        y_base = 0.048 + v * 0.130
        z_base = 0.006 - (v**1.12) * 0.082 + math.sin(v * math.pi) * 0.011
        half_w = 0.044 + (v**0.84) * 0.046
        x = u * half_w
        pleat = math.cos(u * math.pi * 2.5) * 0.0060 * (v**1.1)
        arch = -0.014 * (u**2) * (1.0 - 0.30 * v)
        y = y_base - 0.012 * (u**2) * (1.0 - v)
        z = z_base + pleat + arch
        return x, y, z

    for j in range(nv):
        v = j / (nv - 1)
        t_row, b_row = [], []
        for i in range(nu):
            u = (i / (nu - 1)) * 2.0 - 1.0
            x, y, z = cloak_pos(u, v)
            t_row.append(bm.verts.new((x, y, z + thick * 0.5)))
            b_row.append(bm.verts.new((x, y, z - thick * 0.5)))
        top_grid.append(t_row)
        bot_grid.append(b_row)

    for j in range(nv - 1):
        for i in range(nu - 1):
            bm.faces.new((top_grid[j][i], top_grid[j][i + 1], top_grid[j + 1][i + 1], top_grid[j + 1][i]))
            bm.faces.new((bot_grid[j][i + 1], bot_grid[j][i], bot_grid[j + 1][i], bot_grid[j + 1][i + 1]))
    for i in range(nu - 1):
        bm.faces.new((bot_grid[0][i], bot_grid[0][i + 1], top_grid[0][i + 1], top_grid[0][i]))
        bm.faces.new((top_grid[-1][i], top_grid[-1][i + 1], bot_grid[-1][i + 1], bot_grid[-1][i]))
    for j in range(nv - 1):
        bm.faces.new((top_grid[j][0], top_grid[j + 1][0], bot_grid[j + 1][0], bot_grid[j][0]))
        bm.faces.new((bot_grid[j][-1], bot_grid[j + 1][-1], top_grid[j + 1][-1], top_grid[j][-1]))

    parts.append(new_mesh_obj("sck_velvet_sheet", bm, mats["santa_velvet"]))

    # 4. Plush white faux-fur trim curving along left side -> lower hem -> right side!
    trim_rings = []
    # Left side descending (u = -1, v = 0.25 -> 1.0)
    for k in range(4):
        v = 0.25 + (k / 3.0) * 0.72
        x, y, z = cloak_pos(-1.0, v)
        trim_rings.append((Vector((x, y, z)), 0.0085, 0.0085))
    # Lower hem sweeping left to right (v = 1.0, u = -1.0 -> +1.0)
    for i in range(nu):
        u = (i / (nu - 1)) * 2.0 - 1.0
        x, y, z = cloak_pos(u, 1.0)
        trim_rings.append((Vector((x, y + 0.003, z)), 0.0108, 0.0102))
    # Right side ascending (u = +1, v = 0.97 -> 0.25)
    for k in range(4):
        v = 0.97 - (k / 3.0) * 0.72
        x, y, z = cloak_pos(1.0, v)
        trim_rings.append((Vector((x, y, z)), 0.0085, 0.0085))
    parts.append(make_lofted_tube("sck_fur_trim", trim_rings, 10, mats["santa_fur"], rib_count=5, rib_amp=0.09))

    return join_parts(parts, "wearable_santa_cloak")


def build_santa_cloak_trike(mats: dict) -> bpy.types.Object:
    """Quadruped-tailored Triceratops Santa Saddle-Cloak: chest fur collar + bell & fur-trimmed back mantle behind frill."""
    parts = []
    # Coordinates are in trike_baby's neckAnchor local space (origin = socket_neck at y=-0.132, z=+0.137, scale=1.12).
    # 1. Cozy white faux-fur chest collar & crimson bell-bib visible below the frill from the front!
    front_collar_rings = []
    for k in range(9):
        t = k / 8.0
        ang = -math.pi * 0.94 + t * (math.pi * 0.88)  # sweeps across front chest (-Y) and tucks behind shoulders
        cx = math.cos(ang) * 0.072
        cy = math.sin(ang) * 0.056 + 0.012
        cz = -0.006 + abs(math.cos(ang)) * 0.044
        front_collar_rings.append((Vector((cx, cy, cz)), 0.0145, 0.0135))
    parts.append(
        make_lofted_tube("sckt_chest_fur", front_collar_rings, 12, mats["santa_fur"], rib_count=5, rib_amp=0.10)
    )

    # Front crimson velvet chest medallion + black-and-gold Santa buckle + gleaming jingle bell
    parts.append(
        make_beveled_box(
            "sckt_chest_velvet", 0.042, 0.012, 0.026, 0.004, mats["santa_velvet"], (0.0, -0.056, -0.020)
        )
    )
    parts.append(
        make_beveled_box(
            "sckt_chest_belt", 0.045, 0.006, 0.010, 0.0015, mats["santa_belt_black"], (0.0, -0.062, -0.018)
        )
    )
    parts.append(
        make_beveled_box(
            "sckt_chest_buckle", 0.018, 0.007, 0.014, 0.0020, mats["gold_metal"], (0.0, -0.0635, -0.018)
        )
    )
    bm_bell = bmesh.new()
    bmesh.ops.create_icosphere(bm_bell, subdivisions=2, radius=0.0105)
    bmesh.ops.translate(bm_bell, vec=(0.0, -0.065, -0.032), verts=bm_bell.verts)
    parts.append(new_mesh_obj("sckt_chest_bell", bm_bell, mats["gold_glow"]))

    # 2. Plush Crimson Velvet Santa Saddle-Blanket Cloak draped cleanly over Trike's broad back BEHIND the frill!
    # Trike back ridge in neckAnchor local coords: y=+0.072..+0.205, z_top=+0.108, flank x_half=0.072.
    bm = bmesh.new()
    nu = 13  # across back from left flank (-1) -> spine (0) -> right flank (+1)
    nv = 8   # front-behind-frill (0) -> rump hem (1)
    thick = 0.0052
    top_grid = []
    bot_grid = []

    def trike_saddle_pos(u: float, v: float) -> tuple[float, float, float]:
        # Sweeps smoothly over Trike's round terracotta back with 8-12 mm clearance (zero body clipping!)
        y = 0.066 + v * 0.140
        # Dome profile hugging cylindrical torso cross-section cleanly
        ang = u * 1.18  # -1.18..+1.18 rad around torso
        rx = 0.088 + 0.005 * math.sin(v * math.pi)
        rz = 0.078
        center_z = 0.036 - 0.009 * (v**1.4)
        x = math.sin(ang) * rx
        pleat = math.cos(u * math.pi * 3.0) * 0.0038 * (v**1.2)
        z = center_z + math.cos(ang) * rz + pleat
        return x, y, z

    for j in range(nv):
        v = j / (nv - 1)
        t_row, b_row = [], []
        for i in range(nu):
            u = (i / (nu - 1)) * 2.0 - 1.0
            x, y, z = trike_saddle_pos(u, v)
            # Outward normal direction approximately (sin(ang), 0, cos(ang))
            ang = u * 1.18
            nx, nz = math.sin(ang), math.cos(ang)
            t_row.append(bm.verts.new((x + nx * thick * 0.5, y, z + nz * thick * 0.5)))
            b_row.append(bm.verts.new((x - nx * thick * 0.5, y, z - nz * thick * 0.5)))
        top_grid.append(t_row)
        bot_grid.append(b_row)

    for j in range(nv - 1):
        for i in range(nu - 1):
            bm.faces.new((top_grid[j][i], top_grid[j][i + 1], top_grid[j + 1][i + 1], top_grid[j + 1][i]))
            bm.faces.new((bot_grid[j][i + 1], bot_grid[j][i], bot_grid[j + 1][i], bot_grid[j + 1][i + 1]))
    for i in range(nu - 1):
        bm.faces.new((bot_grid[0][i], bot_grid[0][i + 1], top_grid[0][i + 1], top_grid[0][i]))
        bm.faces.new((top_grid[-1][i], top_grid[-1][i + 1], bot_grid[-1][i + 1], bot_grid[-1][i]))
    for j in range(nv - 1):
        bm.faces.new((top_grid[j][0], top_grid[j + 1][0], bot_grid[j + 1][0], bot_grid[j][0]))
        bm.faces.new((bot_grid[j][-1], bot_grid[j + 1][-1], top_grid[j + 1][-1], top_grid[j][-1]))

    parts.append(new_mesh_obj("sckt_saddle_velvet", bm, mats["santa_velvet"]))

    # 3. Fluffy snow-white faux-fur border framing the entire saddle-cloak perimeter!
    # Front ridge behind frill (v = 0)
    front_trim = [
        (Vector(trike_saddle_pos((i / 10.0) * 2.0 - 1.0, 0.0)), 0.0110, 0.0105) for i in range(11)
    ]
    parts.append(make_lofted_tube("sckt_fur_front", front_trim, 10, mats["santa_fur"], rib_count=5, rib_amp=0.09))
    # Rear rump hem (v = 1)
    back_trim = [
        (Vector(trike_saddle_pos((i / 10.0) * 2.0 - 1.0, 1.0)), 0.0112, 0.0106) for i in range(11)
    ]
    parts.append(make_lofted_tube("sckt_fur_back", back_trim, 10, mats["santa_fur"], rib_count=5, rib_amp=0.09))
    # Left & right flank lower fur edges
    for side_idx, u_edge in enumerate((-1.0, 1.0)):
        flank_trim = [
            (Vector(trike_saddle_pos(u_edge, j / 6.0)), 0.0105, 0.0100) for j in range(7)
        ]
        parts.append(
            make_lofted_tube(
                f"sckt_fur_flank_{side_idx}", flank_trim, 10, mats["santa_fur"], rib_count=5, rib_amp=0.09
            )
        )

    # 4. Festive Black-and-Gold Santa Belt strap cinching across the middle of the velvet saddle!
    belt_rings = []
    for i in range(11):
        u = (i / 10.0) * 2.0 - 1.0
        x, y, z = trike_saddle_pos(u, 0.48)
        ang = u * 1.18
        belt_rings.append((Vector((x + math.sin(ang) * 0.004, y, z + math.cos(ang) * 0.004)), 0.0042, 0.0095))
    parts.append(make_lofted_tube("sckt_back_belt", belt_rings, 8, mats["santa_belt_black"]))
    bx, by, bz = trike_saddle_pos(0.0, 0.48)
    parts.append(
        make_beveled_box(
            "sckt_back_buckle", 0.022, 0.020, 0.008, 0.0022, mats["gold_metal"], (bx, by, bz + 0.007)
        )
    )

    return join_parts(parts, "wearable_santa_cloak_trike")


def build_santa_beard(mats: dict) -> bpy.types.Object:
    """Plush snow-white Santa beard & jaunty curled mustache (origin = under-chin contact on jaw upright anchor)."""
    parts = []

    # 1. Continuous pillowy sculpted Santa beard cascade (concave back hugs dino chin cleanly!)
    bm = bmesh.new()
    segs = 20
    # (z_pos, y_center, half_x, half_y_front, half_y_back, wave_amp)
    beard_levels = [
        (0.006, 0.002, 0.038, 0.014, 0.006, 0.0010),
        (-0.006, -0.003, 0.044, 0.019, 0.007, 0.0020),
        (-0.022, -0.006, 0.046, 0.022, 0.008, 0.0030),
        (-0.039, -0.009, 0.039, 0.021, 0.008, 0.0032),
        (-0.054, -0.013, 0.027, 0.017, 0.007, 0.0024),
        (-0.065, -0.017, 0.014, 0.011, 0.005, 0.0012),
    ]
    rings = []
    for z_pos, y_c, hx, hy_f, hy_b, w_amp in beard_levels:
        ring = []
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            ca, sa = math.cos(ang), math.sin(ang)
            # Front half (sa < 0 -> -Y) is plump & wavy; back half (sa > 0 -> +Y) is gently flattened/concave!
            wave = w_amp * math.cos(3.0 * ang) if sa < 0.1 else 0.0
            rx = hx + wave
            ry = (hy_f + wave * 0.8) if sa < 0 else hy_b
            # Gentle U-curve wrapping slightly back at sides (+Y) to hug the jawline
            wrap_y = 0.010 * (ca**2)
            x = ca * rx
            y = y_c + sa * ry + wrap_y
            ring.append(bm.verts.new((x, y, z_pos)))
        rings.append(ring)

    for i in range(len(rings) - 1):
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((rings[i][s], rings[i][sn], rings[i + 1][sn], rings[i + 1][s]))
    # Watertight top & fluffy rounded bottom caps
    c_top = bm.verts.new((0.0, 0.002, 0.008))
    c_bot = bm.verts.new((0.0, -0.018, -0.070))
    for s in range(segs):
        sn = (s + 1) % segs
        bm.faces.new((c_top, rings[0][sn], rings[0][s]))
        bm.faces.new((c_bot, rings[-1][s], rings[-1][sn]))
    parts.append(new_mesh_obj("sb_beard_main", bm, mats["santa_fur"]))

    # 2. Jaunty curled Santa mustache (left & right Bishop-frame lofted swirls!)
    for side_idx, sgn in enumerate((-1.0, 1.0)):
        stache_rings = [
            (Vector((sgn * 0.003, -0.014, 0.010)), 0.0085, 0.0075),
            (Vector((sgn * 0.015, -0.016, 0.010)), 0.0108, 0.0088),
            (Vector((sgn * 0.029, -0.012, 0.007)), 0.0095, 0.0078),
            (Vector((sgn * 0.041, -0.005, 0.008)), 0.0072, 0.0064),
            (Vector((sgn * 0.047, 0.002, 0.014)), 0.0048, 0.0045),
            (Vector((sgn * 0.044, 0.005, 0.018)), 0.0028, 0.0028),
        ]
        parts.append(
            make_lofted_tube(
                f"sb_mustache_{side_idx}", stache_rings, 12, mats["santa_fur"], rib_count=4, rib_amp=0.06
            )
        )

        # Cozy side cheek-whisker puff blending beard smoothly into jawline
        whisker_rings = [
            (Vector((sgn * 0.032, -0.002, 0.004)), 0.0105, 0.0090),
            (Vector((sgn * 0.040, 0.011, 0.010)), 0.0090, 0.0080),
            (Vector((sgn * 0.042, 0.022, 0.016)), 0.0060, 0.0055),
        ]
        parts.append(make_lofted_tube(f"sb_cheek_{side_idx}", whisker_rings, 10, mats["santa_fur"]))

    return join_parts(parts, "wearable_santa_beard")


# ---------------------------------------------------------------------------
# Main Build & Bake Pipeline
# ---------------------------------------------------------------------------


def main() -> None:
    reset_scene()

    mats = {
        "scarf_coral": make_proc_mat("src_sc_coral", "#E85846", "#B83426", roughness=0.84, noise_scale=65.0, bump_strength=0.42, pattern="knit"),
        "scarf_cream": make_proc_mat("src_sc_cream", "#F8E8B4", "#DEC888", roughness=0.84, noise_scale=65.0, bump_strength=0.38, pattern="knit"),
        "hat_canvas": make_proc_mat("src_eh_canvas", "#CCA36C", "#A47B46", roughness=0.76, noise_scale=88.0, bump_strength=0.32),
        "leather_brown": make_proc_mat("src_leather", "#5E3B22", "#3D2311", roughness=0.66, noise_scale=90.0, bump_strength=0.34, pattern="leather"),
        "bowtie_red": make_proc_mat("src_bt_red", "#D63447", "#9E1B2B", roughness=0.42, noise_scale=52.0, bump_strength=0.18, pattern="satin"),
        "gold_metal": make_proc_mat("src_gold", "#F7C948", "#D99C22", roughness=0.20, metallic=0.90, noise_scale=46.0, bump_strength=0.10),
        "gold_glow": make_proc_mat("src_gold_glow", "#FFE05E", "#F5B228", roughness=0.18, metallic=0.82, noise_scale=42.0, bump_strength=0.10, emit_hex="#FFC938", emit_strength=0.55),
        "brass_metal": make_proc_mat("src_brass", "#CCA04E", "#996F28", roughness=0.26, metallic=0.86, noise_scale=54.0, bump_strength=0.14),
        "gem_ruby": make_proc_mat("src_ruby", "#E83454", "#A81430", roughness=0.12, metallic=0.12, noise_scale=38.0, bump_strength=0.08, emit_hex="#FF4468", emit_strength=0.52),
        "gem_teal": make_proc_mat("src_teal", "#34E0D0", "#149C94", roughness=0.12, metallic=0.12, noise_scale=38.0, bump_strength=0.08, emit_hex="#42F0DF", emit_strength=0.52),
        "santa_velvet": make_proc_mat("src_santa_red", "#D92232", "#9A121F", roughness=0.72, noise_scale=78.0, bump_strength=0.28, emit_hex="#7A0E18", emit_strength=0.08),
        "santa_fur": make_proc_mat("src_santa_fur", "#F8FBFF", "#D9E8F6", roughness=0.90, noise_scale=95.0, bump_strength=0.42, pattern="fur", emit_hex="#DCEEFF", emit_strength=0.06),
        "santa_belt_black": make_proc_mat("src_santa_belt", "#22242A", "#14161B", roughness=0.46, noise_scale=80.0, bump_strength=0.24, pattern="leather"),
        "shades_lens": make_proc_mat("src_shades_lens", "#1A5B73", "#3CE0D0", roughness=0.08, metallic=0.48, noise_scale=34.0, bump_strength=0.06, emit_hex="#3CE0D0", emit_strength=0.30),
        "cape_crimson": make_proc_mat("src_cape_red", "#D92638", "#961422", roughness=0.62, noise_scale=72.0, bump_strength=0.26, emit_hex="#78101C", emit_strength=0.08),
        "wiz_indigo": make_proc_mat("src_wiz_ind", "#252B70", "#161B4F", roughness=0.68, noise_scale=76.0, bump_strength=0.26, emit_hex="#1B2268", emit_strength=0.12),
        "wiz_sash": make_proc_mat("src_wiz_sash", "#6438B8", "#48228E", roughness=0.46, noise_scale=52.0, bump_strength=0.20, pattern="satin", emit_hex="#7850C8", emit_strength=0.22),
        "gog_glass": make_proc_mat("src_gog_glass", "#72E6F5", "#34B8D8", roughness=0.08, metallic=0.35, noise_scale=30.0, bump_strength=0.05, emit_hex="#47D8EC", emit_strength=0.36),
    }

    wearables = [
        build_cozy_scarf(mats),
        build_explorer_hat(mats),
        build_bow_tie(mats),
        build_golden_crown(mats),
        build_santa_hat(mats),
        build_santa_cloak(mats),
        build_santa_cloak_trike(mats),
        build_santa_beard(mats),
        build_star_shades(mats),
        build_superhero_cape(mats),
        build_wizard_hat(mats),
        build_aviator_goggles(mats),
    ]

    # Bake ALL 12 wearable meshes into 1 unified Cycles KTX2 PBR atlas (metallic separated per-pixel in ORM.B!)
    bake_shared_pbr_atlas(
        wearables,
        prefix="wearables_atlas",
        tex_size=1024,
        orm_size=512,
        island_margin=0.012,
        ao_tint_srgb=(0.30, 0.24, 0.22),
        ao_strength=0.44,
        ao_samples=16,
        isolate_ao_per_object=True,
        bake_metallic=True,
        bake_emission=True,
        emission_strength=1.0,
        sheen_weight=0.10,
        sheen_roughness=0.68,
        sheen_tint_hex="#C8A298",
        normal_strength=0.95,
        double_sided=False,
    )

    raw_kb, stripped_kb = export_ktx2_glb(OUT_GLB, wearables)
    total_tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in wearables)
    print(
        f"[build_wearables] Exported {OUT_GLB} ({stripped_kb / (1024 * 1024):.2f} MiB, raw {raw_kb / (1024 * 1024):.2f} MiB, "
        f"{total_tris:,} tris, {len(wearables)} wearables)"
    )

    # Render clean studio gallery showcase of all 12 wearable meshes!
    if os.environ.get("SKIP_PREVIEW") != "1":
        layout = [
            (wearables[0], (-0.28, -0.18, 0.072)),  # cozy_scarf
            (wearables[1], (-0.09, -0.18, 0.012)),  # explorer_hat
            (wearables[2], (0.10, -0.18, 0.032)),   # bow_tie
            (wearables[3], (0.28, -0.18, 0.004)),   # golden_crown
            (wearables[4], (-0.28, 0.02, 0.008)),   # santa_hat
            (wearables[5], (-0.08, 0.06, 0.092)),   # santa_cloak
            (wearables[6], (0.12, 0.04, 0.045)),    # santa_cloak_trike
            (wearables[7], (0.30, 0.02, 0.078)),    # santa_beard
            (wearables[8], (-0.26, 0.24, 0.036)),   # star_shades
            (wearables[9], (-0.06, 0.28, 0.095)),   # superhero_cape
            (wearables[10], (0.12, 0.23, 0.006)),   # wizard_hat
            (wearables[11], (0.29, 0.22, 0.032)),   # aviator_goggles
        ]
        for obj, loc in layout:
            obj.location = loc
        # Angle Santa Cloak, Trike Saddle-Cloak & Superhero Cape so fur trim, belt & stars shine toward camera
        wearables[5].rotation_euler = (0.0, 0.0, 2.55)
        wearables[6].rotation_euler = (0.0, 0.0, 0.65)
        wearables[9].rotation_euler = (0.0, 0.0, 2.75)
        render_nest_studio_shot(
            PREVIEW_PNG,
            cam_pos=Vector((0.00, -0.94, 0.54)),
            target=Vector((0.00, 0.03, 0.05)),
            lens=42.0,
            res=1024,
            samples=20,
        )
        print(f"[build_wearables] Rendered studio preview: {PREVIEW_PNG}")


if __name__ == "__main__":
    main()
