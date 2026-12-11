"""Build hero-grade Cycles-baked KTX2 PBR `public/assets/models/species_costumes.glb` in headless Blender 5.3.

Generates 4 species-tailored 3-slot costumes (12 continuous sculpted meshes, unlocked at Lv 1 year-round):
  - Baby T-Rex (`rex_baby`) — Rescue Rex:
      `wearable_rescue_helmet` (hat), `wearable_rescue_collar` (neck), `wearable_rescue_visor` (face)
  - Mini Pterodactyl (`ptero_mini`) — Sky-Mail Courier:
      `wearable_courier_cap` (hat), `wearable_courier_satchel` (neck), `wearable_courier_specs` (face)
  - Baby Triceratops (`trike_baby`) — Sheriff Bumpy:
      `wearable_sheriff_hat` (hat), `wearable_sheriff_bandana` (neck), `wearable_sheriff_mask` (face)
  - Baby Brachiosaurus (`brachio_baby`) — Stargazer Cloud:
      `wearable_stargazer_beret` (hat), `wearable_stargazer_collar` (neck), `wearable_stargazer_specs` (face)

All 12 meshes share 1 unified 1024^2 Cycles KTX2 PBR atlas (BaseColor, MikkTSpace Tangent Normal,
512^2 packed ORM with per-pixel metallic separation, and selective star/badge emission), strictly
watertight (`doubleSided: false`) and within <= 18,000 tris / <= 2.0 MiB Quest 3 budgets.

Run with:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/scripts/build_species_costumes.py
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

REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_GLB = os.path.join(REPO_ROOT, "public", "assets", "models", "species_costumes.glb")
PREVIEW_PNG = os.path.join(REPO_ROOT, "blender", "work", "species_costumes_pbr_preview.png")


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
    obj.data.validate(verbose=False)
    set_smooth(obj)
    return obj


# ---------------------------------------------------------------------------
# Procedural Cycles Source Materials (baked into 1 unified PBR atlas)
# ---------------------------------------------------------------------------


def make_proc_mat(
    name: str,
    base_hex: str,
    accent_hex: str | None = None,
    roughness: float = 0.58,
    rough_var: float = 0.14,
    metallic: float = 0.0,
    noise_scale: float = 42.0,
    bump_strength: float = 0.26,
    bump_dist: float = 0.0020,
    pattern: str = "noise",  # "noise" | "leather" | "velvet" | "canvas" | "paisley" | "metal" | "gloss"
    emit_hex: str | None = None,
    emit_strength: float = 0.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_backface_culling = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Metallic"].default_value = metallic

    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    nt.links.new(tex_coord.outputs["Object"], mapping.inputs["Vector"])

    if pattern == "leather":
        tex = nt.nodes.new("ShaderNodeTexVoronoi")
        tex.inputs["Scale"].default_value = noise_scale
        tex.feature = "F1"
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        fac_out = tex.outputs["Distance"]
    elif pattern == "canvas":
        tex = nt.nodes.new("ShaderNodeTexWave")
        tex.wave_type = "BANDS"
        tex.bands_direction = "DIAGONAL"
        tex.inputs["Scale"].default_value = noise_scale
        tex.inputs["Distortion"].default_value = 1.2
        tex.inputs["Detail"].default_value = 3.0
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        fac_out = tex.outputs["Fac"]
    elif pattern == "paisley":
        tex = nt.nodes.new("ShaderNodeTexVoronoi")
        tex.inputs["Scale"].default_value = noise_scale
        tex.feature = "F1"
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.18
        ramp.color_ramp.elements[0].color = (1.0, 1.0, 1.0, 1.0)
        ramp.color_ramp.elements[1].position = 0.30
        ramp.color_ramp.elements[1].color = (0.0, 0.0, 0.0, 1.0)
        nt.links.new(tex.outputs["Distance"], ramp.inputs["Fac"])
        fac_out = ramp.outputs["Color"]
    elif pattern == "gloss":
        tex = nt.nodes.new("ShaderNodeTexNoise")
        tex.inputs["Scale"].default_value = noise_scale
        tex.inputs["Detail"].default_value = 3.0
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


def build_materials() -> dict[str, bpy.types.Material]:
    return {
        # Rescue Rex (Fire-Rescue Chief)
        "rescue_red": make_proc_mat(
            "m_rescue_red", "#D72B27", "#A81B18", roughness=0.22, rough_var=0.08, noise_scale=35, bump_strength=0.06, pattern="gloss"
        ),
        "rescue_cloth": make_proc_mat(
            "m_rescue_cloth", "#C82723", "#981917", roughness=0.66, rough_var=0.14, noise_scale=78, bump_strength=0.28, pattern="canvas"
        ),
        "rescue_yellow": make_proc_mat(
            "m_rescue_yellow", "#F5C632", "#E2A61E", roughness=0.26, rough_var=0.08, noise_scale=30, bump_strength=0.08, pattern="gloss"
        ),
        "rescue_cream": make_proc_mat(
            "m_rescue_cream", "#F4EAD8", "#DECDB2", roughness=0.32, rough_var=0.10, noise_scale=40, bump_strength=0.08, pattern="gloss"
        ),
        "rescue_amber": make_proc_mat(
            "m_rescue_amber", "#F2A83B", "#D97F24", roughness=0.18, rough_var=0.08, noise_scale=34, bump_strength=0.06, pattern="gloss", emit_hex="#FFB94A", emit_strength=0.18
        ),
        # Sky-Mail Courier (Pterodactyl)
        "courier_blue": make_proc_mat(
            "m_courier_blue", "#3F6286", "#2A4563", roughness=0.72, rough_var=0.14, noise_scale=95, bump_strength=0.34, pattern="canvas"
        ),
        "courier_visor": make_proc_mat(
            "m_courier_visor", "#26282E", "#17191E", roughness=0.24, rough_var=0.08, noise_scale=44, bump_strength=0.10, pattern="leather"
        ),
        "courier_leather": make_proc_mat(
            "m_courier_leather", "#804926", "#582F16", roughness=0.52, rough_var=0.16, noise_scale=110, bump_strength=0.36, pattern="leather"
        ),
        "courier_leather_dark": make_proc_mat(
            "m_courier_leather_dark", "#5C3218", "#3E1F0D", roughness=0.48, rough_var=0.14, noise_scale=120, bump_strength=0.34, pattern="leather"
        ),
        "parchment": make_proc_mat(
            "m_parchment", "#EFE0BC", "#D8C294", roughness=0.76, rough_var=0.14, noise_scale=72, bump_strength=0.24
        ),
        # Sheriff Bumpy (Triceratops)
        "sheriff_suede": make_proc_mat(
            "m_sheriff_suede", "#AE7443", "#88542B", roughness=0.78, rough_var=0.14, noise_scale=120, bump_strength=0.34
        ),
        "sheriff_indigo": make_proc_mat(
            "m_sheriff_indigo", "#2D477B", "#D8E4F8", roughness=0.72, rough_var=0.12, noise_scale=72, bump_strength=0.26, pattern="paisley"
        ),
        "sheriff_turquoise": make_proc_mat(
            "m_sheriff_turquoise", "#2C8798", "#1C6273", roughness=0.46, rough_var=0.14, noise_scale=96, bump_strength=0.32, pattern="leather"
        ),
        "sheriff_turq_stud": make_proc_mat(
            "m_sheriff_turq_stud", "#59D3DA", "#2AA6B5", roughness=0.20, rough_var=0.08, noise_scale=42, bump_strength=0.08, pattern="gloss"
        ),
        # Stargazer Cloud (Brachiosaurus)
        "star_velvet": make_proc_mat(
            "m_star_velvet", "#33316B", "#1F1D48", roughness=0.80, rough_var=0.12, noise_scale=115, bump_strength=0.26
        ),
        "star_cream": make_proc_mat(
            "m_star_cream", "#F4E8C6", "#DFCCA0", roughness=0.58, rough_var=0.14, noise_scale=80, bump_strength=0.22, pattern="canvas"
        ),
        # Shared Metals (baked cleanly via bake_metallic=True)
        "gold_metal": make_proc_mat(
            "m_gold_metal", "#F4C244", "#D89A22", roughness=0.22, rough_var=0.08, metallic=0.92, noise_scale=52, bump_strength=0.10
        ),
        "brass_metal": make_proc_mat(
            "m_brass_metal", "#CE9B46", "#9A6C26", roughness=0.28, rough_var=0.10, metallic=0.88, noise_scale=60, bump_strength=0.14
        ),
        "gold_glow": make_proc_mat(
            "m_gold_glow", "#FFD863", "#F0B636", roughness=0.22, rough_var=0.08, metallic=0.82, noise_scale=48, bump_strength=0.08, emit_hex="#FFCF52", emit_strength=0.45
        ),
    }


# ---------------------------------------------------------------------------
# Continuous Sculpted Geometry Primitives (Bishop Frames, Zero Bead-Chains)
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
        if tang.length < 1e-6:
            tang = Vector((0.0, 0.0, 1.0))

        if prev_tang is None:
            ref = Vector((0.0, 1.0, 0.0)) if abs(tang.y) < 0.92 else Vector((1.0, 0.0, 0.0))
            side = tang.cross(ref).normalized()
            up = side.cross(tang).normalized()
        else:
            rot_q = prev_tang.rotation_difference(tang)
            side = (rot_q @ side).normalized()
            side = (side - tang * side.dot(tang)).normalized()
            up = side.cross(tang).normalized()
        prev_tang = tang

        ring_verts = []
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            rib = 1.0 + rib_amp * math.sin(ang * rib_count) if rib_count > 0 else 1.0
            pt = center + side * (math.cos(ang) * rx * rib) + up * (math.sin(ang) * ry * rib)
            ring_verts.append(bm.verts.new(pt))
        vert_rings.append(ring_verts)

    for i in range(n - 1):
        r0, r1 = vert_rings[i], vert_rings[i + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))

    if cap_start:
        c0 = bm.verts.new(rings[0][0])
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((vert_rings[0][sn], vert_rings[0][s], c0))
    if cap_end:
        ce = bm.verts.new(rings[-1][0])
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((vert_rings[-1][s], vert_rings[-1][sn], ce))

    return new_mesh_obj(name, bm, mat)


def make_torus_sculpt(
    name: str,
    major_r: float,
    minor_r: float,
    major_segs: int,
    minor_segs: int,
    mat: bpy.types.Material,
    oval_x: float = 1.0,
    oval_y: float = 1.0,
    minor_z_scale: float = 1.0,
    rib_count: int = 0,
    rib_amp: float = 0.0,
) -> bpy.types.Object:
    bm = bmesh.new()
    rings = []
    for i in range(major_segs):
        theta = 2.0 * math.pi * i / major_segs
        ct, st = math.cos(theta), math.sin(theta)
        cx, cy = ct * major_r * oval_x, st * major_r * oval_y
        radial = Vector((ct, st, 0.0)).normalized()
        rib_mul = 1.0 + rib_amp * math.sin(theta * rib_count) if rib_count > 0 else 1.0
        ring = []
        for j in range(minor_segs):
            phi = 2.0 * math.pi * j / minor_segs
            cp, sp = math.cos(phi), math.sin(phi)
            mr = minor_r * rib_mul
            p = Vector((cx, cy, 0.0)) + radial * (cp * mr) + Vector((0.0, 0.0, sp * mr * minor_z_scale))
            ring.append(bm.verts.new(p))
        rings.append(ring)

    for i in range(major_segs):
        inext = (i + 1) % major_segs
        for j in range(minor_segs):
            jnext = (j + 1) % minor_segs
            bm.faces.new((rings[i][j], rings[inext][j], rings[inext][jnext], rings[i][jnext]))
    return new_mesh_obj(name, bm, mat)


def make_beveled_box(
    name: str,
    sx: float,
    sy: float,
    sz: float,
    bevel: float,
    mat: bpy.types.Material,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect="EDGES", clamp_overlap=True)
    obj = new_mesh_obj(name, bm, mat)
    obj.location = loc
    obj.rotation_euler = rot
    return obj


def make_five_point_star(
    name: str,
    r_outer: float,
    r_inner: float,
    depth: float,
    mat: bpy.types.Material,
) -> bpy.types.Object:
    bm = bmesh.new()
    front_ring = []
    back_ring = []
    for k in range(10):
        ang = math.pi / 2.0 + k * (math.pi / 5.0)
        r = r_outer if k % 2 == 0 else r_inner
        x = math.cos(ang) * r
        z = math.sin(ang) * r
        front_ring.append(bm.verts.new((x, -depth * 0.5, z)))
        back_ring.append(bm.verts.new((x, depth * 0.5, z)))
    fc = bm.verts.new((0.0, -depth * 0.85, 0.0))
    bc = bm.verts.new((0.0, depth * 0.60, 0.0))
    for k in range(10):
        kn = (k + 1) % 10
        bm.faces.new((front_ring[k], front_ring[kn], fc))
        bm.faces.new((back_ring[kn], back_ring[k], bc))
        bm.faces.new((front_ring[k], back_ring[k], back_ring[kn], front_ring[kn]))
    return new_mesh_obj(name, bm, mat)


def make_crescent_moon(
    name: str,
    radius: float,
    thickness: float,
    mat: bpy.types.Material,
) -> bpy.types.Object:
    bm = bmesh.new()
    segs = 12
    front_out, front_in, back_out, back_in = [], [], [], []
    for i in range(segs + 1):
        t = i / segs
        ang = -math.pi * 0.72 + t * (math.pi * 1.44)
        w = math.sin(t * math.pi)
        ro = radius
        ri = radius * (1.0 - 0.44 * w)
        front_out.append(bm.verts.new((math.cos(ang) * ro, -thickness * 0.5, math.sin(ang) * ro)))
        front_in.append(bm.verts.new((math.cos(ang) * ri, -thickness * 0.5, math.sin(ang) * ri)))
        back_out.append(bm.verts.new((math.cos(ang) * ro, thickness * 0.5, math.sin(ang) * ro)))
        back_in.append(bm.verts.new((math.cos(ang) * ri, thickness * 0.5, math.sin(ang) * ri)))
    for i in range(segs):
        bm.faces.new((front_in[i], front_out[i], front_out[i + 1], front_in[i + 1]))
        bm.faces.new((back_out[i], back_in[i], back_in[i + 1], back_out[i + 1]))
        bm.faces.new((front_out[i], back_out[i], back_out[i + 1], front_out[i + 1]))
        bm.faces.new((back_in[i], front_in[i], front_in[i + 1], back_in[i + 1]))
    return new_mesh_obj(name, bm, mat)


def make_thick_sheet(
    name: str,
    pos_fn,
    norm_fn,
    nu: int,
    nv: int,
    thick: float,
    mat: bpy.types.Material,
    wrap_u: bool = False,
) -> bpy.types.Object:
    """Watertight thickened curved cloth/leather sheet with stitched perimeter edges."""
    bm = bmesh.new()
    top_grid: list[list[bmesh.types.BMVert]] = []
    bot_grid: list[list[bmesh.types.BMVert]] = []
    for j in range(nv):
        v = j / (nv - 1)
        t_row, b_row = [], []
        for i in range(nu):
            u = (i / nu) if wrap_u else ((i / (nu - 1)) * 2.0 - 1.0)
            p = Vector(pos_fn(u, v))
            n = Vector(norm_fn(u, v)).normalized()
            t_row.append(bm.verts.new(p + n * (thick * 0.5)))
            b_row.append(bm.verts.new(p - n * (thick * 0.5)))
        top_grid.append(t_row)
        bot_grid.append(b_row)

    u_count = nu if wrap_u else (nu - 1)
    for j in range(nv - 1):
        for i in range(u_count):
            inext = (i + 1) % nu
            bm.faces.new((top_grid[j][i], top_grid[j][inext], top_grid[j + 1][inext], top_grid[j + 1][i]))
            bm.faces.new((bot_grid[j][inext], bot_grid[j][i], bot_grid[j + 1][i], bot_grid[j + 1][inext]))

    for i in range(u_count):
        inext = (i + 1) % nu
        bm.faces.new((bot_grid[0][i], bot_grid[0][inext], top_grid[0][inext], top_grid[0][i]))
        bm.faces.new((top_grid[-1][i], top_grid[-1][inext], bot_grid[-1][inext], bot_grid[-1][i]))

    if not wrap_u:
        for j in range(nv - 1):
            bm.faces.new((top_grid[j][0], top_grid[j + 1][0], bot_grid[j + 1][0], bot_grid[j][0]))
            bm.faces.new((bot_grid[j][-1], bot_grid[j + 1][-1], top_grid[j + 1][-1], top_grid[j][-1]))

    return new_mesh_obj(name, bm, mat)


# ===========================================================================
# 1. BABY T-REX (`rex_baby`) — RESCUE REX (Little Fire-Rescue Chief)
# ===========================================================================


def build_rescue_helmet(mats: dict) -> bpy.types.Object:
    """Glossy crimson fire-chief helmet with yellow flared brim, central comb ridge & brass dino-paw shield."""
    parts = []
    segs = 28

    # 1. Glossy crimson dome crown (sits cleanly over Rex's head tuft at Z=0..0.068)
    dome_prof = [
        (0.058, 0.002),
        (0.060, 0.012),
        (0.058, 0.028),
        (0.052, 0.044),
        (0.041, 0.057),
        (0.025, 0.066),
        (0.008, 0.070),
    ]
    bm = bmesh.new()
    rings = []
    for r, z in dome_prof:
        ring = []
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            # Slightly longer front-to-back to hug Rex's skull
            x = math.cos(ang) * r * 0.98
            y = math.sin(ang) * r * 1.12 + 0.004
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)
    for i in range(len(rings) - 1):
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((rings[i][s], rings[i][sn], rings[i + 1][sn], rings[i + 1][s]))
    top_c = bm.verts.new((0.0, 0.004, 0.0715))
    bot_c = bm.verts.new((0.0, 0.004, 0.002))
    for s in range(segs):
        sn = (s + 1) % segs
        bm.faces.new((rings[-1][s], rings[-1][sn], top_c))
        bm.faces.new((rings[0][sn], rings[0][s], bot_c))
    parts.append(new_mesh_obj("rh_dome", bm, mats["rescue_red"]))

    # 2. Classic fire-helmet ribbed crown comb running front (-Y) to back (+Y)
    comb_rings = []
    for k in range(11):
        t = k / 10.0
        ang = -math.pi * 0.42 + t * (math.pi * 0.88)
        y = math.sin(ang) * 0.056 + 0.004
        z = 0.018 + math.cos(ang) * 0.054
        w = 0.0105 * (0.72 + 0.35 * math.sin(t * math.pi))
        h = 0.0115 * (0.65 + 0.45 * math.sin(t * math.pi))
        comb_rings.append((Vector((0.0, y, z)), w, h))
    parts.append(make_lofted_tube("rh_comb", comb_rings, 10, mats["rescue_red"]))

    # 3. Sculpted fire-helmet brim (short curved peak in front, protective sloped neck guard in back!)
    def brim_pos(u: float, v: float) -> tuple[float, float, float]:
        ang = u * 2.0 * math.pi
        ct, st = math.cos(ang), math.sin(ang)
        # st < 0 is front (-Y), st > 0 is back (+Y)
        back_flare = max(0.0, st) ** 1.3
        front_peak = max(0.0, -st) ** 1.4
        r_in = 0.055
        r_out = 0.073 + back_flare * 0.022 + front_peak * 0.006
        r = r_in + (r_out - r_in) * v
        x = ct * r * 0.99
        y = st * r * 1.12 + 0.004
        z = 0.008 - v * (0.006 + back_flare * 0.014) + front_peak * v * 0.003
        return x, y, z

    def brim_norm(_u: float, _v: float) -> tuple[float, float, float]:
        return (0.0, 0.0, 1.0)

    parts.append(make_thick_sheet("rh_brim_red", brim_pos, brim_norm, 28, 4, 0.0065, mats["rescue_red"], wrap_u=True))

    # Bright butter-yellow outer safety rim piping around entire brim edge!
    rim_pts = []
    for s in range(29):
        u = s / 28.0
        rim_pts.append((Vector(brim_pos(u, 1.0)), 0.0042, 0.0042))
    parts.append(make_lofted_tube("rh_yellow_rim", rim_pts, 8, mats["rescue_yellow"], cap_start=False, cap_end=False))

    # 4. Gleaming brass front fire-chief shield crest + adorable embossed dino paw!
    shield = make_beveled_box(
        "rh_shield_plate", 0.032, 0.008, 0.036, 0.0032, mats["gold_metal"], (0.0, -0.062, 0.034), (0.20, 0.0, 0.0)
    )
    parts.append(shield)
    # Recessed inner badge panel
    parts.append(
        make_beveled_box(
            "rh_shield_inner", 0.023, 0.005, 0.025, 0.0022, mats["gold_glow"], (0.0, -0.0655, 0.0345), (0.20, 0.0, 0.0)
        )
    )
    # Cute embossed 3-toe dino paw on shield (palm pad + 3 toes)
    bm_p = bmesh.new()
    bmesh.ops.create_icosphere(bm_p, subdivisions=1, radius=0.0055)
    bmesh.ops.scale(bm_p, vec=(1.1, 0.45, 0.9), verts=bm_p.verts)
    bmesh.ops.translate(bm_p, vec=(0.0, -0.0685, 0.031), verts=bm_p.verts)
    parts.append(new_mesh_obj("rh_paw_pad", bm_p, mats["brass_metal"]))
    for ti, (tx, tz) in enumerate(((-0.0052, 0.0385), (0.0, 0.0405), (0.0052, 0.0385))):
        bm_t = bmesh.new()
        bmesh.ops.create_icosphere(bm_t, subdivisions=1, radius=0.0024)
        bmesh.ops.scale(bm_t, vec=(0.95, 0.5, 1.15), verts=bm_t.verts)
        bmesh.ops.translate(bm_t, vec=(tx, -0.0682, tz), verts=bm_t.verts)
        parts.append(new_mesh_obj(f"rh_paw_toe_{ti}", bm_t, mats["brass_metal"]))

    return join_parts(parts, "wearable_rescue_helmet")


def build_rescue_collar(mats: dict) -> bpy.types.Object:
    """High-vis crimson fire-rescue shoulder capelet with double reflective yellow stripes & brass clasps."""
    parts = []
    # 1. Snug standing crimson rescue collar around Rex's neck (neck_slice at z=0: x=+-0.050, y=[-0.033,+0.086])
    collar = make_torus_sculpt(
        "rc_neck_band", 0.055, 0.012, 24, 10, mats["rescue_cloth"], oval_x=1.06, oval_y=1.18, minor_z_scale=1.25
    )
    collar.location = (0.0, 0.018, 0.004)
    parts.append(collar)

    # 2. Flared crimson rescue-coat shoulder capelet draping cleanly over Rex's chest & back
    # (Rex chest_front_y=-0.055 at z=-0.04, back y=+0.106 at z=-0.04, shoulders x=+-0.075)
    def coat_pos(u: float, v: float) -> tuple[float, float, float]:
        # Wrap almost 360 around torso with tiny front split at ang = -pi/2
        ang = -math.pi * 0.45 + (u + 1.0) * 0.5 * (math.pi * 1.90)
        ct, st = math.cos(ang), math.sin(ang)
        rx = 0.058 + v * 0.038
        ry_f = 0.055 + v * 0.025
        ry_b = 0.072 + v * 0.046
        ry = ry_b if st >= 0 else ry_f
        x = ct * rx
        y = 0.018 + st * ry
        z = 0.002 - v * 0.056 - max(0.0, st) * v * 0.014
        return x, y, z

    def coat_norm(u: float, _v: float) -> tuple[float, float, float]:
        ang = -math.pi * 0.45 + (u + 1.0) * 0.5 * (math.pi * 1.90)
        return (math.cos(ang), math.sin(ang), 0.35)

    parts.append(make_thick_sheet("rc_capelet", coat_pos, coat_norm, 22, 6, 0.0055, mats["rescue_cloth"]))

    # 3. High-visibility butter-yellow reflective double-stripe hem piping!
    for stripe_idx, sv in enumerate((0.68, 0.94)):
        s_rings = []
        for k in range(21):
            u = (k / 20.0) * 2.0 - 1.0
            p = Vector(coat_pos(u, sv))
            n = Vector(coat_norm(u, sv)).normalized()
            s_rings.append((p + n * 0.0032, 0.0036, 0.0046))
        parts.append(make_lofted_tube(f"rc_stripe_{stripe_idx}", s_rings, 8, mats["rescue_yellow"]))

    # 4. Twin gleaming brass front firefighter coat clasps + leather latch straps
    for ci, cz in enumerate((-0.014, -0.036)):
        parts.append(make_beveled_box(f"rc_clasp_strap_{ci}", 0.026, 0.007, 0.007, 0.0018, mats["rescue_yellow"], (0.0, -0.050 - ci * 0.007, cz)))
        parts.append(make_beveled_box(f"rc_clasp_metal_{ci}", 0.012, 0.009, 0.010, 0.0020, mats["gold_metal"], (0.0, -0.052 - ci * 0.007, cz)))

    return join_parts(parts, "wearable_rescue_collar")


def build_rescue_visor(mats: dict) -> bpy.types.Object:
    """Glossy cream-and-yellow curved open-frame fire-rescue visor goggles with red side temples (eyes 100% visible!)."""
    parts = []
    # Rex eyes in faceSlotGroup local: L=(-0.0336, 0.0164, 0), R=(+0.0336, 0.0164, 0), min_y=+0.0003
    # Build a bold continuous curved goggle visor frame wrapping smoothly around both eyes at y=-0.010..+0.012!
    frame_pts: list[tuple[Vector, float, float]] = []
    # Continuous rounded panoramic loop around (-0.050..+0.050, z=-0.017..+0.021) curved along snout/face
    n_loop = 28
    for k in range(n_loop + 1):
        ang = 2.0 * math.pi * k / n_loop
        # Squircle panoramic contour with gentle nose-bridge notch at bottom center (ang = -pi/2)
        ca, sa = math.cos(ang), math.sin(ang)
        sx = math.copysign(abs(ca) ** 0.72, ca) * 0.052
        sz = math.copysign(abs(sa) ** 0.78, sa) * 0.021
        if sa < -0.25 and abs(ca) < 0.42:
            # Gentle ergonomic nose bridge arch above snout
            sz += 0.0075 * (1.0 - abs(ca) / 0.42)
        # Curve smoothly backward along X so the outer edges hug Rex's temples cleanly!
        sy = -0.011 + (sx / 0.052) ** 2 * 0.022
        frame_pts.append((Vector((sx, sy, sz + 0.002)), 0.0046, 0.0048))
    parts.append(make_lofted_tube("rv_outer_frame", frame_pts, 10, mats["rescue_yellow"], cap_start=False, cap_end=False))

    # Sleek inner cream gasket rim right behind outer yellow frame
    inner_pts = [
        (Vector((p.x * 0.96, p.y + 0.005, p.z)), 0.0038, 0.0040) for p, _, _ in frame_pts
    ]
    parts.append(make_lofted_tube("rv_inner_gasket", inner_pts, 8, mats["rescue_cream"], cap_start=False, cap_end=False))

    # Glossy amber-tinted upper anti-glare brow visor lip (sits along top rim only so eyes stay 100% open & bright!)
    def brow_pos(u: float, v: float) -> tuple[float, float, float]:
        x = u * 0.044
        y = -0.013 + (u**2) * 0.019 - v * 0.007
        z = 0.021 - (u**2) * 0.004 - v * 0.004
        return x, y, z

    def brow_norm(_u: float, _v: float) -> tuple[float, float, float]:
        return (0.0, -0.35, 0.94)

    parts.append(make_thick_sheet("rv_amber_brow", brow_pos, brow_norm, 12, 3, 0.0028, mats["rescue_amber"]))

    # Chunky crimson side hinge blocks & wrap-around elastic helmet strap
    for si, sgn in enumerate((-1.0, 1.0)):
        parts.append(
            make_beveled_box(
                f"rv_hinge_{si}", 0.008, 0.014, 0.015, 0.0022, mats["rescue_red"], (sgn * 0.053, 0.013, 0.002)
            )
        )
        parts.append(
            make_beveled_box(
                f"rv_stud_{si}", 0.004, 0.005, 0.005, 0.0010, mats["gold_metal"], (sgn * 0.057, 0.013, 0.002)
            )
        )

    strap_rings = []
    for k in range(13):
        t = k / 12.0
        ang = -0.14 + t * (math.pi + 0.28)
        x = -math.cos(ang) * 0.056
        y = 0.015 + math.sin(ang) * 0.066
        strap_rings.append((Vector((x, y, 0.002)), 0.0032, 0.0072))
    parts.append(make_lofted_tube("rv_strap", strap_rings, 8, mats["rescue_red"]))

    return join_parts(parts, "wearable_rescue_visor")


# ===========================================================================
# 2. MINI PTERODACTYL (`ptero_mini`) — SKY-MAIL COURIER
# ===========================================================================


def build_courier_cap(mats: dict) -> bpy.types.Object:
    """Vintage slate-blue woven canvas winged postman kepi cap perched cleanly ahead of Ptero's cranial crest."""
    parts = []
    segs = 24

    # Ptero socket_hat is scaled 0.56; cap sits cleanly on forehead (y shifted forward -0.012 so crest pokes out back!)
    cap_prof = [
        (0.044, 0.000),
        (0.046, 0.010),
        (0.048, 0.026),
        (0.052, 0.040),
        (0.046, 0.049),
        (0.028, 0.053),
    ]
    bm = bmesh.new()
    rings = []
    for r, z in cap_prof:
        ring = []
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            x = math.cos(ang) * r * 0.94
            # Slight backward lean of the crown so it kisses the crest base naturally
            y = math.sin(ang) * r * 1.08 - 0.012 + z * 0.14
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)
    for i in range(len(rings) - 1):
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((rings[i][s], rings[i][sn], rings[i + 1][sn], rings[i + 1][s]))
    top_c = bm.verts.new((0.0, -0.004, 0.054))
    bot_c = bm.verts.new((0.0, -0.012, 0.000))
    for s in range(segs):
        sn = (s + 1) % segs
        bm.faces.new((rings[-1][s], rings[-1][sn], top_c))
        bm.faces.new((rings[0][sn], rings[0][s], bot_c))
    parts.append(new_mesh_obj("cc_crown", bm, mats["courier_blue"]))

    # Crisp navy-charcoal band + braided gold postman chinstrap cord across front brow
    band = make_torus_sculpt("cc_band", 0.045, 0.0055, 22, 8, mats["courier_visor"], oval_x=0.95, oval_y=1.08, minor_z_scale=1.35)
    band.location = (0.0, -0.011, 0.008)
    parts.append(band)

    cord_rings = []
    for k in range(11):
        t = k / 10.0
        ang = -math.pi * 0.88 + t * (math.pi * 0.76)
        x = math.cos(ang) * 0.046
        y = math.sin(ang) * 0.050 - 0.011
        cord_rings.append((Vector((x, y, 0.013)), 0.0032, 0.0032))
    parts.append(make_lofted_tube("cc_gold_cord", cord_rings, 8, mats["gold_metal"], rib_count=5, rib_amp=0.12))

    # Glossy charcoal-leather curved front visor peak projecting toward -Y
    def peak_pos(u: float, v: float) -> tuple[float, float, float]:
        ang = -math.pi * 0.5 + u * (math.pi * 0.40)
        r_in = 0.042
        r_out = 0.044 + 0.036 * (1.0 - (u**2) * 0.65)
        r = r_in + (r_out - r_in) * v
        x = math.cos(ang) * r * 0.96
        y = math.sin(ang) * r * 1.08 - 0.012
        z = 0.006 - v * 0.009 + (u**2) * v * 0.003
        return x, y, z

    def peak_norm(_u: float, _v: float) -> tuple[float, float, float]:
        return (0.0, -0.22, 0.97)

    parts.append(make_thick_sheet("cc_visor_peak", peak_pos, peak_norm, 12, 4, 0.0042, mats["courier_visor"]))

    # Sculpted antique-brass winged-mail badge on front of cap!
    bm_c = bmesh.new()
    bmesh.ops.create_icosphere(bm_c, subdivisions=1, radius=0.0068)
    bmesh.ops.scale(bm_c, vec=(1.0, 0.45, 1.0), verts=bm_c.verts)
    bmesh.ops.translate(bm_c, vec=(0.0, -0.062, 0.029), verts=bm_c.verts)
    parts.append(new_mesh_obj("cc_badge_center", bm_c, mats["gold_glow"]))
    for si, sgn in enumerate((-1.0, 1.0)):
        wing_rings = [
            (Vector((sgn * 0.006, -0.061, 0.029)), 0.0038, 0.0024),
            (Vector((sgn * 0.014, -0.059, 0.032)), 0.0048, 0.0022),
            (Vector((sgn * 0.022, -0.055, 0.035)), 0.0032, 0.0016),
            (Vector((sgn * 0.027, -0.052, 0.037)), 0.0014, 0.0010),
        ]
        parts.append(make_lofted_tube(f"cc_badge_wing_{si}", wing_rings, 8, mats["gold_metal"]))

    return join_parts(parts, "wearable_courier_cap")


def build_courier_satchel(mats: dict) -> bpy.types.Object:
    """Stitched chestnut-leather neck collar harness with miniature buckled mail pouch & rolled scroll (clears wings!)."""
    parts = []
    # Ptero neck slice at z=+0.02 is x=+-0.037, y=[-0.010, +0.089] (folded wing knuckles sit way out at x=+-0.137!)
    # 1. Snug stitched leather collar band around slender pterosaur neck
    collar = make_torus_sculpt(
        "cs_collar", 0.044, 0.0095, 22, 10, mats["courier_leather"], oval_x=1.02, oval_y=1.22, minor_z_scale=1.30
    )
    collar.location = (0.0, 0.034, 0.014)
    parts.append(collar)

    # Brass collar buckle on side + chest D-ring connector
    parts.append(make_beveled_box("cs_collar_buckle", 0.010, 0.014, 0.016, 0.0022, mats["brass_metal"], (0.044, 0.016, 0.014)))
    ring = make_torus_sculpt("cs_chest_ring", 0.009, 0.0028, 14, 8, mats["brass_metal"])
    ring.rotation_euler = (math.pi / 2.0, 0.0, 0.0)
    ring.location = (0.0, -0.018, 0.002)
    parts.append(ring)

    # Vertical leather suspension strap from collar down to chest mail pouch
    strap = make_lofted_tube(
        "cs_pouch_strap",
        [
            (Vector((0.0, -0.016, 0.012)), 0.0075, 0.0032),
            (Vector((0.0, -0.022, -0.010)), 0.0080, 0.0032),
            (Vector((0.0, -0.024, -0.028)), 0.0085, 0.0032),
        ],
        8,
        mats["courier_leather_dark"],
    )
    parts.append(strap)

    # 2. Adorable miniature buckled leather mail pouch sitting cleanly on Ptero's keeled chest (-Y, -Z)
    # Compact width (0.056m in 0.56-scaled local -> ~3.1 cm real world) so folded wing knuckles never touch it!
    parts.append(make_beveled_box("cs_pouch_body", 0.054, 0.028, 0.046, 0.0065, mats["courier_leather"], (0.0, -0.030, -0.044), (0.14, 0.0, 0.0)))
    # Overlapping stitched saddle flap on top/front
    parts.append(make_beveled_box("cs_pouch_flap", 0.058, 0.032, 0.022, 0.0055, mats["courier_leather_dark"], (0.0, -0.033, -0.031), (0.16, 0.0, 0.0)))
    # Vertical buckle strap + gleaming brass buckle clasp on pouch front
    parts.append(make_beveled_box("cs_flap_strap", 0.011, 0.006, 0.030, 0.0018, mats["courier_leather_dark"], (0.0, -0.048, -0.044), (0.14, 0.0, 0.0)))
    parts.append(make_beveled_box("cs_flap_buckle", 0.015, 0.007, 0.014, 0.0020, mats["gold_metal"], (0.0, -0.050, -0.046), (0.14, 0.0, 0.0)))

    # 3. Rolled cream parchment sky-mail scroll tucked neatly horizontally under the flap!
    scroll = make_lofted_tube(
        "cs_scroll",
        [
            (Vector((-0.046, -0.033, -0.021)), 0.0072, 0.0072),
            (Vector((-0.024, -0.034, -0.021)), 0.0075, 0.0075),
            (Vector((0.024, -0.034, -0.021)), 0.0075, 0.0075),
            (Vector((0.046, -0.033, -0.021)), 0.0072, 0.0072),
        ],
        12,
        mats["parchment"],
    )
    parts.append(scroll)
    # Tiny crimson wax-seal ribbon tied around scroll
    seal = make_torus_sculpt("cs_scroll_tie", 0.0080, 0.0020, 12, 8, mats["rescue_red"])
    seal.rotation_euler = (0.0, math.pi / 2.0, 0.0)
    seal.location = (-0.034, -0.033, -0.021)
    parts.append(seal)

    return join_parts(parts, "wearable_courier_satchel")


def build_courier_specs(mats: dict) -> bpy.types.Object:
    """Delicate antique-brass round navigator spectacles with a charming secondary flip-down monocle loupe ring."""
    parts = []
    # Ptero eyes in faceSlotGroup local: L=(-0.0237, 0.0394, 0.0066), R=(+0.0252, 0.0393, 0.0066), min_y=+0.0253
    # Sit frames cleanly in front of golden eyes at y=+0.014, z=+0.007 (100% open frames so hawk eyes shine!)
    ey = 0.014
    ez = 0.007
    for si, sx in enumerate((-0.0255, 0.0255)):
        rim = make_torus_sculpt(f"csp_rim_{si}", 0.0165, 0.0028, 22, 8, mats["brass_metal"])
        # Angle lenses gently outward (~14 deg) to follow Ptero's narrow raptor skull!
        rim.rotation_euler = (math.pi / 2.0, 0.0, -0.22 if sx < 0 else 0.22)
        rim.location = (sx, ey + 0.003, ez)
        parts.append(rim)

        # Delicate swept brass temple arm curving cleanly behind the eye socket
        sgn = -1.0 if sx < 0 else 1.0
        arm_rings = [
            (Vector((sgn * 0.041, ey + 0.007, ez + 0.001)), 0.0020, 0.0020),
            (Vector((sgn * 0.044, ey + 0.030, ez + 0.002)), 0.0020, 0.0020),
            (Vector((sgn * 0.039, ey + 0.058, ez + 0.000)), 0.0022, 0.0022),
            (Vector((sgn * 0.034, ey + 0.068, ez - 0.007)), 0.0020, 0.0020),
        ]
        parts.append(make_lofted_tube(f"csp_arm_{si}", arm_rings, 8, mats["brass_metal"]))

    # Arched antique-brass nose bridge clearing the top ridge of Ptero's beak
    bridge = make_lofted_tube(
        "csp_bridge",
        [
            (Vector((-0.010, ey + 0.001, ez + 0.003)), 0.0020, 0.0020),
            (Vector((0.0, ey - 0.004, ez + 0.008)), 0.0022, 0.0022),
            (Vector((0.010, ey + 0.001, ez + 0.003)), 0.0020, 0.0020),
        ],
        8,
        mats["brass_metal"],
    )
    parts.append(bridge)

    # Signature navigator detail: tiny offset secondary brass loupe-ring clipped neatly on the right lens outer rim!
    loupe = make_torus_sculpt("csp_loupe_ring", 0.0105, 0.0024, 18, 8, mats["gold_metal"])
    loupe.rotation_euler = (math.pi / 2.0, 0.0, 0.34)
    loupe.location = (0.041, ey - 0.004, ez + 0.001)
    parts.append(loupe)
    parts.append(make_beveled_box("csp_loupe_hinge", 0.005, 0.006, 0.006, 0.0012, mats["gold_metal"], (0.036, ey, ez + 0.008)))

    return join_parts(parts, "wearable_courier_specs")


# ===========================================================================
# 3. BABY TRICERATOPS (`trike_baby`) — SHERIFF BUMPY
# ===========================================================================


def build_sheriff_hat(mats: dict) -> bpy.types.Object:
    """Curled-brim warm caramel-suede cowboy sheriff hat with braided hatband & gleaming gold star (fits between horns!)."""
    parts = []
    segs = 28

    # Trike hatSlotGroup sits right between brow horns & frill (crown_z=0.0035, horn spacing allows ~0.056m crown / 0.088m brim)
    # 1. Pinched teardrop cowboy crown with authentic center crease!
    crown_prof = [
        (0.046, -0.004),
        (0.048, 0.010),
        (0.045, 0.028),
        (0.039, 0.044),
        (0.030, 0.056),
        (0.016, 0.059),
    ]
    bm = bmesh.new()
    rings = []
    for li, (r, z) in enumerate(crown_prof):
        ring = []
        top_t = li / (len(crown_prof) - 1)
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            ct, st = math.cos(ang), math.sin(ang)
            # Subtle cowboy front-side pinch near top of crown
            pinch = 1.0 - 0.16 * (top_t**1.4) * (abs(ct) ** 1.8) * (1.0 if st < 0.2 else 0.4)
            x = ct * r * 0.96 * pinch
            y = st * r * 1.12
            # Classic center-ridge cowboy crease dip along X=0 at the very top
            crease = -0.009 * (top_t**2.2) * max(0.0, 1.0 - abs(ct) * 2.2)
            ring.append(bm.verts.new((x, y, z + crease)))
        rings.append(ring)
    for i in range(len(rings) - 1):
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((rings[i][s], rings[i][sn], rings[i + 1][sn], rings[i + 1][s]))
    top_c = bm.verts.new((0.0, 0.0, 0.051))
    bot_c = bm.verts.new((0.0, 0.0, -0.004))
    for s in range(segs):
        sn = (s + 1) % segs
        bm.faces.new((rings[-1][s], rings[-1][sn], top_c))
        bm.faces.new((rings[0][sn], rings[0][s], bot_c))
    parts.append(new_mesh_obj("sh_crown", bm, mats["sheriff_suede"]))

    # 2. Classic upturned-side curled cowboy brim (curls UP on left/right so it clears Trike's brow horns cleanly!)
    def brim_pos(u: float, v: float) -> tuple[float, float, float]:
        ang = u * 2.0 * math.pi
        ct, st = math.cos(ang), math.sin(ang)
        r_in = 0.044
        r_out = 0.078 + abs(st) * 0.007
        r = r_in + (r_out - r_in) * v
        x = ct * r * 0.98
        y = st * r * 1.06
        # Iconic cowboy side-curl UP on +-X, gentle downward dip in front (-Y) and slight curl back (+Y)
        side_curl = (ct**2) * (v**1.6) * 0.024
        front_dip = max(0.0, -st) * (v**1.3) * 0.007
        z = 0.002 + side_curl - front_dip
        return x, y, z

    def brim_norm(u: float, v: float) -> tuple[float, float, float]:
        ang = u * 2.0 * math.pi
        ct = math.cos(ang)
        return (-ct * 0.35 * v, 0.0, 1.0)

    parts.append(make_thick_sheet("sh_brim", brim_pos, brim_norm, 28, 5, 0.0052, mats["sheriff_suede"], wrap_u=True))

    # 3. Braided dark-leather hatband + gleaming 5-point gold Sheriff Star on the front!
    band = make_torus_sculpt(
        "sh_band", 0.047, 0.0052, 24, 8, mats["courier_leather_dark"], oval_x=0.96, oval_y=1.12, rib_count=16, rib_amp=0.14
    )
    band.location = (0.0, 0.0, 0.008)
    parts.append(band)

    star = make_five_point_star("sh_star", 0.0155, 0.0068, 0.0055, mats["gold_glow"])
    star.location = (0.0, -0.052, 0.022)
    star.rotation_euler = (0.14, 0.0, 0.0)
    parts.append(star)

    return join_parts(parts, "wearable_sheriff_hat")


def build_sheriff_bandana(mats: dict) -> bpy.types.Object:
    """Indigo paisley cowboy bandana at Trike's chest + tooled leather ranch saddle-collar with gold stars behind frill!"""
    parts = []
    # Coordinates in trike_baby's neckAnchor local space (same proven quadruped geometry as `wearable_santa_cloak_trike`!)

    # 1. Rolled indigo paisley bandana collar wrapping below the frill across the front chest (-Y)
    band_rings = []
    for k in range(11):
        t = k / 10.0
        ang = -math.pi * 0.92 + t * (math.pi * 0.84)
        cx = math.cos(ang) * 0.078
        cy = math.sin(ang) * 0.058 + 0.010
        cz = -0.008 + abs(math.cos(ang)) * 0.042
        band_rings.append((Vector((cx, cy, cz)), 0.0125, 0.0110))
    parts.append(make_lofted_tube("sb_neck_roll", band_rings, 10, mats["sheriff_indigo"], rib_count=4, rib_amp=0.06))

    # Triangular folded paisley cowboy bandana hanging cleanly over Trike's buttercream chest!
    def bandana_pos(u: float, v: float) -> tuple[float, float, float]:
        # u in [-1, 1] tapers to a sharp-rounded cowboy point at v = 1
        half_w = 0.066 * (1.0 - v * 0.88)
        x = u * half_w
        # Hugs curved chest front cleanly at y ~ -0.064..-0.074 (zero chest clip!)
        y = -0.056 - (1.0 - (u**2) * 0.55) * 0.016 - v * 0.008
        z = -0.008 - v * 0.068 + (u**2) * 0.012 * (1.0 - v)
        return x, y, z

    def bandana_norm(u: float, _v: float) -> tuple[float, float, float]:
        return (u * 0.35, -0.94, -0.15)

    parts.append(make_thick_sheet("sb_triangle", bandana_pos, bandana_norm, 11, 7, 0.0052, mats["sheriff_indigo"]))

    # Gold turquoise bolo-tie clasp at top of bandana
    parts.append(make_beveled_box("sb_bolo_gold", 0.016, 0.007, 0.016, 0.0028, mats["gold_metal"], (0.0, -0.074, -0.016)))
    bm_tq = bmesh.new()
    bmesh.ops.create_icosphere(bm_tq, subdivisions=1, radius=0.0055)
    bmesh.ops.scale(bm_tq, vec=(1.0, 0.5, 1.0), verts=bm_tq.verts)
    bmesh.ops.translate(bm_tq, vec=(0.0, -0.078, -0.016), verts=bm_tq.verts)
    parts.append(new_mesh_obj("sb_bolo_turq", bm_tq, mats["sheriff_turq_stud"]))

    # 2. Quadruped Tooled-Leather Ranch Saddle draped cleanly over Trike's broad back BEHIND the frill!
    def trike_saddle_pos(u: float, v: float) -> tuple[float, float, float]:
        y = 0.068 + v * 0.132
        ang = u * 1.15
        rx = 0.089 + 0.004 * math.sin(v * math.pi)
        rz = 0.079
        center_z = 0.036 - 0.009 * (v**1.4)
        x = math.sin(ang) * rx
        z = center_z + math.cos(ang) * rz
        return x, y, z

    def trike_saddle_norm(u: float, _v: float) -> tuple[float, float, float]:
        ang = u * 1.15
        return (math.sin(ang), 0.0, math.cos(ang))

    # Indigo saddle-blanket underlay peeking out around the leather saddle
    parts.append(make_thick_sheet("sb_under_blanket", trike_saddle_pos, trike_saddle_norm, 13, 7, 0.0046, mats["sheriff_indigo"]))

    # Tooled chestnut-leather Western saddle pad layered snugly on top of the blanket
    def leather_pad_pos(u: float, v: float) -> tuple[float, float, float]:
        p = Vector(trike_saddle_pos(u * 0.86, 0.10 + v * 0.80))
        n = Vector(trike_saddle_norm(u * 0.86, 0.10 + v * 0.80)).normalized()
        return tuple(p + n * 0.0042)

    parts.append(make_thick_sheet("sb_leather_saddle", leather_pad_pos, trike_saddle_norm, 11, 6, 0.0052, mats["courier_leather"]))

    # Cute miniature Western saddle pommel horn at front center + raised cantle lip at back!
    px, py, pz = trike_saddle_pos(0.0, 0.18)
    pommel = make_lofted_tube(
        "sb_pommel",
        [
            (Vector((px, py, pz + 0.004)), 0.011, 0.011),
            (Vector((px, py - 0.002, pz + 0.018)), 0.007, 0.007),
            (Vector((px, py - 0.003, pz + 0.024)), 0.012, 0.012),
        ],
        10,
        mats["courier_leather_dark"],
    )
    parts.append(pommel)

    # Raised curved cantle backrest at rear of saddle
    cantle_rings = [
        (Vector(trike_saddle_pos(u, 0.84)) + Vector((0.0, 0.0, 0.010)), 0.0065, 0.011)
        for u in (-0.42, -0.22, 0.0, 0.22, 0.42)
    ]
    parts.append(make_lofted_tube("sb_cantle", cantle_rings, 8, mats["courier_leather_dark"]))

    # Twin gleaming gold Sheriff Stars pinned cleanly onto left & right saddle flanks!
    for si, u_side in enumerate((-0.72, 0.72)):
        sx, sy, sz = trike_saddle_pos(u_side, 0.48)
        nx, _, nz = trike_saddle_norm(u_side, 0.48)
        st = make_five_point_star(f"sb_flank_star_{si}", 0.0145, 0.0064, 0.0048, mats["gold_glow"])
        st.location = (sx + nx * 0.009, sy, sz + nz * 0.009)
        st.rotation_euler = (0.0, math.pi / 2.0 - (u_side * 1.15), math.pi / 2.0 if u_side > 0 else -math.pi / 2.0)
        parts.append(st)

    return join_parts(parts, "wearable_sheriff_bandana")


def build_sheriff_mask(mats: dict) -> bpy.types.Object:
    """Stitched indigo-and-turquoise studded leather ranger domino mask framing Trike's eyes cleanly above nose horn."""
    parts = []
    # Trike eyes in faceSlotGroup local: L=(-0.0349, 0.0140, -0.0018), R=(+0.0355, 0.0140, -0.0018), min_y=+0.0034
    # Build two sculpted figure-8 mask eye-rings bridged seamlessly across the brow so both amber eyes shine through!
    ey = 0.002
    ez = -0.001
    for si, sx in enumerate((-0.0355, 0.0355)):
        # Sculpted thick contoured domino mask eye-surround ring (wider on outer wing, arched above eye)
        bm = bmesh.new()
        segs = 22
        r_in_x, r_in_z = 0.0155, 0.0135
        r_out_x, r_out_z = 0.0255, 0.0215
        thick = 0.0052
        f_in, f_out, b_in, b_out = [], [], [], []
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            ca, sa = math.cos(ang), math.sin(ang)
            # Winged flare toward outer temple
            wing = 1.0 + (0.16 if (ca * sx > 0) else 0.0)
            ix = sx + ca * r_in_x
            iz = ez + sa * r_in_z
            ox = sx + ca * r_out_x * wing
            oz = ez + sa * r_out_z
            # Curve smoothly back along Trike's rounded cheek/temple
            iy = ey + ((ix / 0.048) ** 2) * 0.018
            oy = ey + ((ox / 0.048) ** 2) * 0.018
            f_in.append(bm.verts.new((ix, iy - thick * 0.5, iz)))
            f_out.append(bm.verts.new((ox, oy - thick * 0.5, oz)))
            b_in.append(bm.verts.new((ix, iy + thick * 0.5, iz)))
            b_out.append(bm.verts.new((ox, oy + thick * 0.5, oz)))
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((f_in[s], f_out[s], f_out[sn], f_in[sn]))
            bm.faces.new((b_out[s], b_in[s], b_in[sn], b_out[sn]))
            bm.faces.new((f_out[s], b_out[s], b_out[sn], f_out[sn]))
            bm.faces.new((b_in[s], f_in[s], f_in[sn], b_in[sn]))
        parts.append(new_mesh_obj(f"sm_eye_ring_{si}", bm, mats["sheriff_turquoise"]))

        # Decorative gleaming turquoise & gold border studs along outer wing
        sgn = -1.0 if sx < 0 else 1.0
        for di, (dx, dz) in enumerate(((sgn * 0.056, 0.006), (sgn * 0.059, -0.002), (sgn * 0.054, -0.010))):
            bm_d = bmesh.new()
            bmesh.ops.create_icosphere(bm_d, subdivisions=1, radius=0.0026)
            dy = ey + ((dx / 0.048) ** 2) * 0.018 - 0.003
            bmesh.ops.translate(bm_d, vec=(dx, dy, ez + dz), verts=bm_d.verts)
            parts.append(new_mesh_obj(f"sm_stud_{si}_{di}", bm_d, mats["sheriff_turq_stud"] if di == 1 else mats["gold_metal"]))

    # Sculpted curved domino bridge arching cleanly ABOVE Trike's stubby nose horn!
    def bridge_pos(u: float, v: float) -> tuple[float, float, float]:
        x = u * 0.024
        z = ez + 0.002 + v * 0.017 - (u**2) * 0.003
        y = ey - 0.004 + (u**2) * 0.008
        return x, y, z

    def bridge_norm(_u: float, _v: float) -> tuple[float, float, float]:
        return (0.0, -1.0, 0.15)

    parts.append(make_thick_sheet("sm_bridge", bridge_pos, bridge_norm, 9, 4, 0.0052, mats["sheriff_turquoise"]))

    # Center turquoise cabochon jewel & gold trim on brow bridge
    bm_j = bmesh.new()
    bmesh.ops.create_icosphere(bm_j, subdivisions=2, radius=0.0048)
    bmesh.ops.scale(bm_j, vec=(1.0, 0.5, 1.2), verts=bm_j.verts)
    bmesh.ops.translate(bm_j, vec=(0.0, ey - 0.007, ez + 0.010), verts=bm_j.verts)
    parts.append(new_mesh_obj("sm_center_jewel", bm_j, mats["sheriff_turq_stud"]))

    # Soft indigo braided tie-cord wrapping back around Trike's skull behind the eyes
    cord_rings = []
    for k in range(13):
        t = k / 12.0
        ang = -0.10 + t * (math.pi + 0.20)
        x = -math.cos(ang) * 0.058
        y = 0.022 + math.sin(ang) * 0.068
        cord_rings.append((Vector((x, y, ez + 0.002)), 0.0028, 0.0042))
    parts.append(make_lofted_tube("sm_tie_cord", cord_rings, 8, mats["sheriff_indigo"]))

    return join_parts(parts, "wearable_sheriff_mask")


# ===========================================================================
# 4. BABY BRACHIOSAURUS (`brachio_baby`) — STARGAZER CLOUD
# ===========================================================================


def build_stargazer_beret(mats: dict) -> bpy.types.Object:
    """Plush midnight-indigo velvet astronomer beret with embroidered golden crescent moon, stars & dangling gold tassel."""
    parts = []
    segs = 28

    # Brachio hatSlotGroup sits on top of its smooth forehead dome (crown_z=+0.0099)
    # 1. Snug tucked velvet headband hugging Brachio's dome cleanly
    band = make_torus_sculpt("sgb_band", 0.044, 0.0068, 24, 10, mats["star_velvet"], oval_x=0.98, oval_y=1.08, minor_z_scale=1.15)
    band.location = (0.0, 0.004, 0.004)
    parts.append(band)

    # 2. Lush puffy tilted velvet astronomer beret puff (jauntily tilted slightly right & back like a Parisian/storybook beret!)
    beret_prof = [
        (0.044, 0.004),
        (0.062, 0.016),
        (0.072, 0.030),
        (0.068, 0.046),
        (0.052, 0.058),
        (0.028, 0.064),
    ]
    bm = bmesh.new()
    rings = []
    tilt_mat = Euler((0.14, 0.16, 0.0), "XYZ").to_matrix()
    for li, (r, z) in enumerate(beret_prof):
        ring = []
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            # Subtle organic velvet softness folds
            fold = 1.0 + 0.032 * math.sin(ang * 5.0 + li * 0.4)
            local_p = Vector((math.cos(ang) * r * fold * 1.04, math.sin(ang) * r * fold * 1.08, z))
            p = tilt_mat @ local_p + Vector((0.006, 0.006, 0.002))
            ring.append(bm.verts.new(p))
        rings.append(ring)
    for i in range(len(rings) - 1):
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((rings[i][s], rings[i][sn], rings[i + 1][sn], rings[i + 1][s]))
    top_c = bm.verts.new(tilt_mat @ Vector((0.0, 0.0, 0.066)) + Vector((0.006, 0.006, 0.002)))
    bot_c = bm.verts.new((0.0, 0.004, 0.004))
    for s in range(segs):
        sn = (s + 1) % segs
        bm.faces.new((rings[-1][s], rings[-1][sn], top_c))
        bm.faces.new((rings[0][sn], rings[0][s], bot_c))
    parts.append(new_mesh_obj("sgb_puff", bm, mats["star_velvet"]))

    # Cute classic beret center stem nub on top
    stem = make_lofted_tube(
        "sgb_stem",
        [
            (tilt_mat @ Vector((0.0, 0.0, 0.063)) + Vector((0.006, 0.006, 0.002)), 0.0045, 0.0045),
            (tilt_mat @ Vector((0.004, 0.004, 0.075)) + Vector((0.006, 0.006, 0.002)), 0.0035, 0.0035),
        ],
        8,
        mats["gold_metal"],
    )
    parts.append(stem)

    # 3. Gleaming embroidered golden crescent moon + 3 tiny star pins on front-left of beret!
    moon = make_crescent_moon("sgb_moon", 0.0155, 0.0045, mats["gold_glow"])
    moon.location = (-0.014, -0.062, 0.036)
    moon.rotation_euler = (0.28, -0.18, -0.22)
    parts.append(moon)

    for si, (sloc, srot) in enumerate(
        (
            ((0.018, -0.062, 0.044), (0.32, 0.14, 0.25)),
            ((-0.044, -0.042, 0.030), (0.22, -0.45, -0.65)),
            ((0.046, -0.036, 0.046), (0.35, 0.42, 0.62)),
        )
    ):
        st = make_five_point_star(f"sgb_star_{si}", 0.0072, 0.0032, 0.0035, mats["gold_glow"])
        st.location = sloc
        st.rotation_euler = srot
        parts.append(st)

    # 4. Dangling braided gold tassel draping gracefully down the right edge (+X) of the beret!
    tassel_cord = make_lofted_tube(
        "sgb_tassel_cord",
        [
            (Vector((0.064, 0.004, 0.032)), 0.0028, 0.0028),
            (Vector((0.074, 0.002, 0.016)), 0.0026, 0.0026),
            (Vector((0.076, 0.000, -0.006)), 0.0026, 0.0026),
        ],
        8,
        mats["gold_metal"],
    )
    parts.append(tassel_cord)
    # Sculpted flared tassel skirt
    tassel_bell = make_lofted_tube(
        "sgb_tassel_bell",
        [
            (Vector((0.076, 0.000, -0.006)), 0.0042, 0.0042),
            (Vector((0.077, 0.000, -0.015)), 0.0075, 0.0075),
            (Vector((0.078, 0.000, -0.029)), 0.0098, 0.0098),
        ],
        12,
        mats["gold_metal"],
        rib_count=6,
        rib_amp=0.14,
    )
    parts.append(tassel_bell)

    return join_parts(parts, "wearable_stargazer_beret")


def build_stargazer_collar(mats: dict) -> bpy.types.Object:
    """Twilight-indigo & buttercream pleated ruffled astronomer collar with dangling star & ringed-planet charms."""
    parts = []
    # Brachio neckAnchor at lower neck base: neck_slice z=0 is x=+-0.042, y=[-0.044, +0.099]; z=+0.02 is x=+-0.039, y=+-0.044
    # Center collar cleanly around (0, 0.012, 0.005) — keeps Brachio's tall upper neck 100% free for Flower Rings!

    # 1. Gold-braided upper neckband
    band = make_torus_sculpt(
        "sgc_gold_band", 0.048, 0.0068, 26, 10, mats["gold_metal"], oval_x=1.02, oval_y=1.18, rib_count=18, rib_amp=0.10
    )
    band.location = (0.0, 0.012, 0.012)
    parts.append(band)

    # 2. Lush pleated midnight-indigo ruffled collar flaring gently over Brachio's shoulders
    def ruffle_pos(u: float, v: float) -> tuple[float, float, float]:
        ang = u * 2.0 * math.pi
        ct, st = math.cos(ang), math.sin(ang)
        r_in = 0.046
        r_out = 0.098
        r = r_in + (r_out - r_in) * v
        # 12 crisp accordion storybook pleats deepening toward outer hem!
        pleat_z = math.sin(ang * 12.0) * 0.0065 * (v**1.2)
        pleat_r = 1.0 + math.cos(ang * 12.0) * 0.035 * v
        x = ct * r * pleat_r * 1.02
        y = 0.012 + st * r * pleat_r * 1.15
        z = 0.010 - v * 0.034 + pleat_z
        return x, y, z

    def ruffle_norm(_u: float, _v: float) -> tuple[float, float, float]:
        return (0.0, 0.0, 1.0)

    parts.append(make_thick_sheet("sgc_ruffle_indigo", ruffle_pos, ruffle_norm, 36, 5, 0.0046, mats["star_velvet"], wrap_u=True))

    # 3. Buttercream scalloped under-ruffle peeking cleanly beneath the indigo hem!
    def under_pos(u: float, v: float) -> tuple[float, float, float]:
        x, y, z = ruffle_pos(u, 0.52 + v * 0.56)
        return x * 1.03, y * 1.03, z - 0.0065

    parts.append(make_thick_sheet("sgc_ruffle_cream", under_pos, ruffle_norm, 36, 4, 0.0038, mats["star_cream"], wrap_u=True))

    # 4. Gold hem piping hugging outer indigo ruffle border
    hem_pts = [(Vector(ruffle_pos(s / 36.0, 0.98)) + Vector((0.0, 0.0, 0.003)), 0.0024, 0.0024) for s in range(37)]
    parts.append(make_lofted_tube("sgc_gold_hem", hem_pts, 6, mats["gold_metal"], cap_start=False, cap_end=False))

    # 5. Dangling golden celestial charms around the front/side hem (central ringed Saturn planet + 4 stars + crescent!)
    # Front center ringed Saturn charm at ang = -pi/2 (u = 0.75)
    px, py, pz = ruffle_pos(0.75, 1.0)
    bm_sat = bmesh.new()
    bmesh.ops.create_icosphere(bm_sat, subdivisions=2, radius=0.0095)
    bmesh.ops.translate(bm_sat, vec=(px, py - 0.004, pz - 0.017), verts=bm_sat.verts)
    parts.append(new_mesh_obj("sgc_saturn_ball", bm_sat, mats["gold_glow"]))
    sat_ring = make_torus_sculpt("sgc_saturn_ring", 0.0155, 0.0022, 18, 6, mats["gold_metal"], minor_z_scale=0.45)
    sat_ring.location = (px, py - 0.004, pz - 0.017)
    sat_ring.rotation_euler = (0.45, 0.25, 0.0)
    parts.append(sat_ring)

    # Flanking golden stars & tiny crescent hanging from front/sides of collar
    for ci, u_pos in enumerate((0.63, 0.69, 0.81, 0.87)):
        cx, cy, cz = ruffle_pos(u_pos, 1.0)
        st = make_five_point_star(f"sgc_charm_star_{ci}", 0.0082, 0.0036, 0.0035, mats["gold_glow"])
        st.location = (cx, cy - 0.002, cz - 0.016)
        st.rotation_euler = (0.0, 0.0, (u_pos - 0.75) * 2.0 * math.pi)
        parts.append(st)

    return join_parts(parts, "wearable_stargazer_collar")


def build_stargazer_specs(mats: dict) -> bpy.types.Object:
    """Delicate slim gleaming gold round stargazer spectacles with dainty crescent-moon temple accents."""
    parts = []
    # Brachio eyes in faceSlotGroup local: L=(-0.0253, 0.0307, 0.0091), R=(+0.0285, 0.0306, 0.0091), min_y=+0.0160
    # Open circular frames at y=+0.006, z=+0.009 so Brachio's huge honey-amber Pixar eyes & rosy cheeks shine 100%!
    ey = 0.006
    ez = 0.009
    for si, sx in enumerate((-0.0275, 0.0275)):
        rim = make_torus_sculpt(f"sgs_rim_{si}", 0.0175, 0.0024, 24, 8, mats["gold_metal"])
        rim.rotation_euler = (math.pi / 2.0, 0.0, -0.14 if sx < 0 else 0.14)
        rim.location = (sx, ey + 0.002, ez)
        parts.append(rim)

        # Tiny sculpted gold star accent on outer top temple corner
        sgn = -1.0 if sx < 0 else 1.0
        st = make_five_point_star(f"sgs_corner_star_{si}", 0.0052, 0.0023, 0.0024, mats["gold_glow"])
        st.location = (sgn * 0.044, ey + 0.004, ez + 0.008)
        st.rotation_euler = (0.0, 0.0, -sgn * 0.28)
        parts.append(st)

        # Slender swept gold temple arm curving back behind Brachio's cheeks
        arm_rings = [
            (Vector((sgn * 0.045, ey + 0.005, ez + 0.003)), 0.0018, 0.0018),
            (Vector((sgn * 0.048, ey + 0.028, ez + 0.003)), 0.0018, 0.0018),
            (Vector((sgn * 0.044, ey + 0.056, ez + 0.001)), 0.0019, 0.0019),
            (Vector((sgn * 0.039, ey + 0.068, ez - 0.006)), 0.0018, 0.0018),
        ]
        parts.append(make_lofted_tube(f"sgs_arm_{si}", arm_rings, 8, mats["gold_metal"]))

    # Dainty curved gold double-arch bridge across Brachio's snout
    bridge = make_lofted_tube(
        "sgs_bridge",
        [
            (Vector((-0.010, ey + 0.001, ez + 0.002)), 0.0018, 0.0018),
            (Vector((0.0, ey - 0.003, ez + 0.006)), 0.0020, 0.0020),
            (Vector((0.010, ey + 0.001, ez + 0.002)), 0.0018, 0.0018),
        ],
        8,
        mats["gold_metal"],
    )
    parts.append(bridge)

    return join_parts(parts, "wearable_stargazer_specs")


def main() -> None:
    reset_scene()
    mats = build_materials()

    wearables = [
        # Rescue Rex
        build_rescue_helmet(mats),
        build_rescue_collar(mats),
        build_rescue_visor(mats),
        # Sky-Mail Courier (Ptero)
        build_courier_cap(mats),
        build_courier_satchel(mats),
        build_courier_specs(mats),
        # Sheriff Bumpy (Trike)
        build_sheriff_hat(mats),
        build_sheriff_bandana(mats),
        build_sheriff_mask(mats),
        # Stargazer Cloud (Brachio)
        build_stargazer_beret(mats),
        build_stargazer_collar(mats),
        build_stargazer_specs(mats),
    ]

    total_tris = 0
    for obj in wearables:
        tris = sum(max(0, len(p.vertices) - 2) for p in obj.data.polygons)
        total_tris += tris
        print(f"  {obj.name}: {tris} tris")
    print(f"Total species_costumes tris: {total_tris} (budget <= 18,000)")

    # Bake 1 unified 1024^2 Cycles PBR atlas (per-pixel metallic + selective star/badge emission!)
    bake_shared_pbr_atlas(
        wearables,
        prefix="species_costumes_atlas",
        tex_size=1024,
        orm_size=512,
        isolate_ao_per_object=True,
        bake_metallic=True,
        bake_emission=True,
        sheen_weight=0.10,
        sheen_tint_hex="#C8A89E",
        double_sided=False,
    )

    # Export KTX2-compressed GLB with precomputed MikkTSpace TANGENTs
    raw_bytes, stripped_bytes = export_ktx2_glb(OUT_GLB, wearables)
    print(
        f"[build_species_costumes] Exported {OUT_GLB} "
        f"({stripped_bytes / (1024 * 1024):.2f} MiB, raw {raw_bytes / (1024 * 1024):.2f} MiB, "
        f"{total_tris:,} tris, {len(wearables)} wearables)"
    )

    # Arrange in a clean 4-row x 3-col gallery (1 row per dinosaur!) for visual studio inspection
    if os.environ.get("SKIP_PREVIEW") != "1":
        saved_locs = [obj.location.copy() for obj in wearables]
        grid_pos = [
            # Row 0 (top-back): Rescue Rex
            (-0.22, 0.24, 0.02),
            (0.0, 0.24, 0.06),
            (0.22, 0.24, 0.04),
            # Row 1: Sky-Mail Courier
            (-0.22, 0.08, 0.02),
            (0.0, 0.08, 0.07),
            (0.22, 0.08, 0.04),
            # Row 2: Sheriff Bumpy
            (-0.22, -0.08, 0.02),
            (0.0, -0.08, 0.05),
            (0.22, -0.08, 0.04),
            # Row 3 (front): Stargazer Cloud
            (-0.22, -0.24, 0.02),
            (0.0, -0.24, 0.05),
            (0.22, -0.24, 0.04),
        ]
        for obj, pos in zip(wearables, grid_pos, strict=True):
            obj.location = pos
        # Angle Sheriff Bandana/Saddle slightly so both bandana & saddle stars shine toward camera
        wearables[7].rotation_euler = (0.0, 0.0, 0.55)

        os.makedirs(os.path.dirname(PREVIEW_PNG), exist_ok=True)
        render_nest_studio_shot(
            PREVIEW_PNG,
            cam_pos=Vector((0.0, -0.92, 0.62)),
            target=Vector((0.0, 0.0, 0.04)),
            lens=44.0,
            res=1024,
            samples=20,
        )
        for obj, loc in zip(wearables, saved_locs, strict=True):
            obj.location = loc
        print(f"[build_species_costumes] Rendered studio preview: {PREVIEW_PNG}")


if __name__ == "__main__":
    main()
