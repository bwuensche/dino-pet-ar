"""
Headless Blender 5.3 script to sculpt, Cycles-PBR-bake, and export all Lv 2–8 Cozy Floor Nest
Sanctuary upgrades, carved Heart Geodes, Starlight Prisms, Stamp Medallion Tablets, and
Keepsake Treasure Nook charms (`public/assets/models/nest_upgrades.glb`).

Run via:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/scripts/build_nest_upgrades.py

Every exported mesh is centered cleanly around its own local pivot `(0, 0, 0)` (bottom resting
at `Z = 0` for ground-mounted pieces, top hook at `Z = 0` for hanging lanterns) so Three.js
`EggNestActor` can instance, arrange, squish, bounce, and bloom-reveal them with zero offsets!
"""

from __future__ import annotations

import math
import os
import random
import sys
import bpy
import bmesh
from mathutils import Vector, Euler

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
OUT_GLB = os.path.join(REPO_ROOT, "public", "assets", "models", "nest_upgrades.glb")
BASE_NEST_GLB = os.path.join(REPO_ROOT, "public", "assets", "models", "egg_and_nest.glb")
WORK_DIR = os.path.join(REPO_ROOT, "blender", "work")


# ---------------------------------------------------------------------------
# Procedural Cycles source shaders for baking into clean KTX2 PBR atlases
# ---------------------------------------------------------------------------


def make_noise_ramp_mat(
    name: str,
    stops: list[tuple[float, str]],
    scale: float = 28.0,
    detail: float = 6.0,
    roughness: float = 0.65,
    bump_strength: float = 0.35,
    bump_dist: float = 0.003,
    emit_hex: str | None = None,
    emit_strength: float = 0.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = scale
    noise.inputs["Detail"].default_value = detail
    noise.inputs["Roughness"].default_value = 0.62
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = stops[0][0]
    ramp.color_ramp.elements[0].color = hex_rgba(stops[0][1])
    ramp.color_ramp.elements[-1].position = stops[-1][0]
    ramp.color_ramp.elements[-1].color = hex_rgba(stops[-1][1])
    for pos, col in stops[1:-1]:
        el = ramp.color_ramp.elements.new(pos)
        el.color = hex_rgba(col)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = roughness

    if bump_strength > 0.0:
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = bump_dist
        nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    if emit_hex and emit_strength > 0.0 and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = hex_rgba(emit_hex)
        bsdf.inputs["Emission Strength"].default_value = emit_strength

    return mat


def make_spotted_mushroom_cap_mat(
    name: str,
    base_dark: str,
    base_light: str,
    spot_hex: str,
    emit_hex: str,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 26.0
    noise.inputs["Detail"].default_value = 4.0
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

    base_ramp = nt.nodes.new("ShaderNodeValToRGB")
    base_ramp.color_ramp.elements[0].position = 0.25
    base_ramp.color_ramp.elements[0].color = hex_rgba(base_dark)
    base_ramp.color_ramp.elements[-1].position = 0.78
    base_ramp.color_ramp.elements[-1].color = hex_rgba(base_light)
    nt.links.new(noise.outputs["Fac"], base_ramp.inputs["Fac"])

    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.inputs["Scale"].default_value = 68.0
    vor.inputs["Randomness"].default_value = 0.85
    nt.links.new(tc.outputs["Object"], vor.inputs["Vector"])

    spots = nt.nodes.new("ShaderNodeValToRGB")
    spots.color_ramp.elements[0].position = 0.22
    spots.color_ramp.elements[0].color = (1.0, 1.0, 1.0, 1.0)
    spots.color_ramp.elements[-1].position = 0.30
    spots.color_ramp.elements[-1].color = (0.0, 0.0, 0.0, 1.0)
    nt.links.new(vor.outputs["Distance"], spots.inputs["Fac"])

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.inputs[7].default_value = hex_rgba(spot_hex)
    nt.links.new(spots.outputs["Color"], mix.inputs["Factor"])
    nt.links.new(base_ramp.outputs["Color"], mix.inputs[6])
    nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.28

    # Soft bioluminescent cap + brighter glowing spots!
    emit_mix = nt.nodes.new("ShaderNodeMix")
    emit_mix.data_type = "RGBA"
    emit_mix.inputs[6].default_value = hex_rgba(emit_hex)
    emit_mix.inputs[7].default_value = hex_rgba(spot_hex)
    nt.links.new(spots.outputs["Color"], emit_mix.inputs["Factor"])
    if "Emission Color" in bsdf.inputs:
        nt.links.new(emit_mix.outputs[2], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = 0.85

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.28
    bump.inputs["Distance"].default_value = 0.002
    nt.links.new(spots.outputs["Color"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


# ---------------------------------------------------------------------------
# Geometry Helpers
# ---------------------------------------------------------------------------


def _add_tube(
    bm: bmesh.types.BMesh,
    pts: list[Vector],
    radii: list[float],
    sides: int = 6,
    mat_idx: int = 0,
    cap_ends: bool = True,
) -> None:
    rings = []
    n_pts = len(pts)
    prev_up = Vector((0.0, 0.0, 1.0))
    for i in range(n_pts):
        if i == 0:
            tan = (pts[1] - pts[0]).normalized()
        elif i == n_pts - 1:
            tan = (pts[-1] - pts[-2]).normalized()
        else:
            tan = (pts[i + 1] - pts[i - 1]).normalized()
        if tan.length < 1e-6:
            tan = Vector((0.0, 0.0, 1.0))
        side = tan.cross(prev_up)
        if side.length < 1e-4:
            side = tan.cross(Vector((1.0, 0.0, 0.0)))
        side.normalize()
        up = side.cross(tan).normalized()
        prev_up = up

        rad = radii[i]
        ring = []
        for s in range(sides):
            ang = (s / sides) * 2.0 * math.pi
            p = pts[i] + (side * math.cos(ang) + up * math.sin(ang)) * rad
            ring.append(bm.verts.new(p))
        rings.append(ring)

    for i in range(n_pts - 1):
        for s in range(sides):
            sn = (s + 1) % sides
            f = bm.faces.new((rings[i][s], rings[i][sn], rings[i + 1][sn], rings[i + 1][s]))
            f.material_index = mat_idx
            f.smooth = True

    if cap_ends:
        f0 = bm.faces.new(list(reversed(rings[0])))
        f0.material_index = mat_idx
        f0.smooth = True
        f1 = bm.faces.new(rings[-1])
        f1.material_index = mat_idx
        f1.smooth = True


def _finalize_mesh_obj(name: str, bm: bmesh.types.BMesh, mats: list[bpy.types.Material]) -> bpy.types.Object:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for m in mats:
        obj.data.materials.append(m)
    return obj


# ---------------------------------------------------------------------------
# Lv 2: Arched Serrated Prehistoric Fern Frond & Curled Baby Fiddlehead
# ---------------------------------------------------------------------------


def build_fern_frond(mat_fern: bpy.types.Material) -> bpy.types.Object:
    """Graceful arching fern frond (`height ~0.13 m`, arches along `-Y`, pivot at base `(0,0,0)`)."""
    bm = bmesh.new()
    segs = 12
    stem_pts, stem_r = [], []
    for i in range(segs):
        t = i / (segs - 1)
        y = -0.105 * (t**1.22)
        z = 0.132 * math.sin(t * math.pi * 0.60) + 0.014 * t
        stem_pts.append(Vector((0.0, y, z)))
        stem_r.append(0.0028 * (1.0 - 0.72 * t))
    _add_tube(bm, stem_pts, stem_r, sides=4, mat_idx=0)

    # 10 lush pairs of overlapping curved prehistoric leaflets
    pairs = 10
    for pi in range(pairs):
        u = 0.15 + (pi / (pairs - 1)) * 0.78
        idx_f = u * (segs - 1)
        i0 = min(segs - 2, int(idx_f))
        frac = idx_f - i0
        base = stem_pts[i0].lerp(stem_pts[i0 + 1], frac)
        tan = (stem_pts[i0 + 1] - stem_pts[i0]).normalized()
        env = math.sin(((u - 0.10) / 0.88) * math.pi) ** 0.65
        leaf_len = 0.048 * max(0.26, env)
        leaf_wid = 0.0115 * max(0.32, env)

        for side_sign in (-1.0, 1.0):
            dir_out = (Vector((side_sign * 0.86, 0.0, 0.18)) + tan * 0.34).normalized()
            dir_w = tan.normalized()
            up_n = Vector((0.0, 0.0, 1.0))

            p0 = base
            p1a = base + dir_out * (leaf_len * 0.44) - dir_w * leaf_wid + up_n * 0.0035
            p1b = base + dir_out * (leaf_len * 0.44) + dir_w * leaf_wid + up_n * 0.0035
            p2 = base + dir_out * leaf_len - up_n * 0.005

            v0 = bm.verts.new(p0)
            va = bm.verts.new(p1a)
            vb = bm.verts.new(p1b)
            v2 = bm.verts.new(p2)
            f1 = bm.faces.new((v0, va, v2, vb) if side_sign > 0 else (v0, vb, v2, va))
            f1.material_index = 0
            f1.smooth = True

    return _finalize_mesh_obj("nest_fern_frond", bm, [mat_fern])


def build_fiddlehead(mat_fern: bpy.types.Material) -> bpy.types.Object:
    """Cute spiraled baby fern fiddlehead sprouting upward (`height ~0.075 m`)."""
    bm = bmesh.new()
    pts, radii = [], []
    # Vertical stem curving into a tight golden-ratio spiral curl at the top!
    for i in range(6):
        t = i / 5.0
        pts.append(Vector((0.0, -0.006 * t, t * 0.052)))
        radii.append(0.0042 * (1.0 - 0.25 * t))

    center = Vector((0.0, -0.020, 0.056))
    turns = 1.65
    n_spiral = 16
    for i in range(1, n_spiral + 1):
        u = i / n_spiral
        ang = u * turns * 2.0 * math.pi
        r_sp = 0.015 * (1.0 - 0.72 * u)
        y = center.y + math.cos(ang) * r_sp
        z = center.z + math.sin(ang) * r_sp
        pts.append(Vector((0.0, y, z)))
        radii.append(0.0034 * (1.0 - 0.62 * u))

    _add_tube(bm, pts, radii, sides=5, mat_idx=0)
    return _finalize_mesh_obj("nest_fiddlehead", bm, [mat_fern])


# ---------------------------------------------------------------------------
# Lv 3: Smooth Variegated River Pebble & Sculpted Spiral Ammonite Fossil
# ---------------------------------------------------------------------------


def build_river_pebble(mat_pebble: bpy.types.Material) -> bpy.types.Object:
    """Smooth water-worn river stone resting flat at Z = 0 (`~0.036 m` wide)."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=9, radius=1.0)
    for v in bm.verts:
        x = v.co.x * 0.019 * (1.0 + 0.08 * math.sin(v.co.y * 4.0))
        y = v.co.y * 0.015 * (1.0 + 0.06 * math.cos(v.co.x * 5.0))
        z = (v.co.z * 0.0085 + 0.0075)
        z = max(0.0, z)
        v.co = Vector((x, y, z))
    for f in bm.faces:
        f.material_index = 0
        f.smooth = True
    return _finalize_mesh_obj("nest_pebble", bm, [mat_pebble])


def build_ammonite_fossil(name: str, mat_fossil: bpy.types.Material, scale: float = 1.0) -> bpy.types.Object:
    """Sculpted ribbed prehistoric spiral ammonite shell resting flat at Z = 0."""
    bm = bmesh.new()
    steps = 34
    sides = 7
    rings = []
    for i in range(steps):
        u = i / (steps - 1)  # 0 inner coil -> 1 outer mouth
        theta = u * 2.45 * 2.0 * math.pi
        r_coil = (0.003 + 0.024 * (u**1.35)) * scale
        tube_r = (0.0025 + 0.0082 * (u**1.15)) * scale
        # Sculpted radial fossil ribs!
        rib = 1.0 + 0.14 * math.sin(u * 24.0 * math.pi)
        cx = math.cos(theta) * r_coil
        cy = math.sin(theta) * r_coil
        cz = tube_r * 0.72
        rad_dir = Vector((math.cos(theta), math.sin(theta), 0.0))
        up_dir = Vector((0.0, 0.0, 1.0))

        ring = []
        for s in range(sides):
            ang = (s / sides) * 2.0 * math.pi
            p = Vector((cx, cy, cz)) + rad_dir * (math.cos(ang) * tube_r * rib) + up_dir * (math.sin(ang) * tube_r * 0.78 * rib)
            p.z = max(0.0, p.z)
            ring.append(bm.verts.new(p))
        rings.append(ring)

    for i in range(steps - 1):
        for s in range(sides):
            sn = (s + 1) % sides
            f = bm.faces.new((rings[i][s], rings[i][sn], rings[i + 1][sn], rings[i + 1][s]))
            f.material_index = 0
            f.smooth = True
    bm.faces.new(rings[-1]).smooth = True
    bm.faces.new(list(reversed(rings[0]))).smooth = True
    return _finalize_mesh_obj(name, bm, [mat_fossil])


# ---------------------------------------------------------------------------
# Lv 4: Cupped Multi-Petal Prehistoric Blossoms (Coral & Buttercup)
# ---------------------------------------------------------------------------


def build_blossom(
    name: str,
    mat_petal: bpy.types.Material,
    mat_center: bpy.types.Material,
    mat_leaf: bpy.types.Material,
) -> bpy.types.Object:
    """Sculpted 5-petal cupped hibiscus/buttercup blossom with base leaves & golden stamen dome."""
    bm = bmesh.new()

    # 3 tiny base calyx leaves
    for li in range(3):
        ang = (li / 3.0) * 2.0 * math.pi + 0.4
        fwd = Vector((math.cos(ang), math.sin(ang), 0.0))
        side = Vector((-math.sin(ang), math.cos(ang), 0.0))
        v0 = bm.verts.new(Vector((0.0, 0.0, 0.004)))
        v1 = bm.verts.new(fwd * 0.015 - side * 0.007 + Vector((0, 0, 0.007)))
        v2 = bm.verts.new(fwd * 0.015 + side * 0.007 + Vector((0, 0, 0.007)))
        v3 = bm.verts.new(fwd * 0.030 + Vector((0, 0, 0.003)))
        f = bm.faces.new((v0, v1, v3, v2))
        f.material_index = 2
        f.smooth = True

    # 5 plump cupped rounded petals
    for pi in range(5):
        ang = (pi / 5.0) * 2.0 * math.pi
        fwd = Vector((math.cos(ang), math.sin(ang), 0.0))
        side = Vector((-math.sin(ang), math.cos(ang), 0.0))
        rows = []
        for si in range(5):
            t = si / 4.0
            r = 0.004 + t * 0.024
            w = 0.0115 * (math.sin(t * math.pi) ** 0.55) + 0.002 * (1.0 - t)
            z_cup = 0.008 + 0.013 * math.sin(t * math.pi * 0.72)
            vl = bm.verts.new(fwd * r - side * w + Vector((0, 0, z_cup + 0.0035 * math.sin(t * math.pi))))
            vm = bm.verts.new(fwd * r + Vector((0, 0, z_cup)))
            vr = bm.verts.new(fwd * r + side * w + Vector((0, 0, z_cup + 0.0035 * math.sin(t * math.pi))))
            rows.append((vl, vm, vr))
        for si in range(4):
            l0, m0, r0 = rows[si]
            l1, m1, r1 = rows[si + 1]
            for quad in ((l0, m0, m1, l1), (m0, r0, r1, m1)):
                f = bm.faces.new(quad)
                f.material_index = 0
                f.smooth = True

    # Warm golden pollen center dome
    ret = bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=0.0072)
    for v in ret["verts"]:
        v.co.z = v.co.z * 0.65 + 0.013
        for f in v.link_faces:
            f.material_index = 1
            f.smooth = True

    return _finalize_mesh_obj(name, bm, [mat_petal, mat_center, mat_leaf])


# ---------------------------------------------------------------------------
# Lv 5: Multi-Spire Faceted Honey-Amber Crystal Cluster
# ---------------------------------------------------------------------------


def _add_crystal_spire(
    bm: bmesh.types.BMesh,
    origin: Vector,
    rot_euler: Euler,
    rad: float,
    height: float,
    mat_idx: int,
    sides: int = 6,
) -> None:
    rot = rot_euler.to_matrix()
    r_bot, r_mid = [], []
    for s in range(sides):
        ang = (s / sides) * 2.0 * math.pi
        c, si = math.cos(ang), math.sin(ang)
        p0 = origin + rot @ Vector((c * rad * 0.85, si * rad * 0.85, 0.0))
        p1 = origin + rot @ Vector((c * rad, si * rad, height * 0.72))
        r_bot.append(bm.verts.new(p0))
        r_mid.append(bm.verts.new(p1))
    tip = bm.verts.new(origin + rot @ Vector((0.0, 0.0, height)))

    for s in range(sides):
        sn = (s + 1) % sides
        f1 = bm.faces.new((r_bot[s], r_bot[sn], r_mid[sn], r_mid[s]))
        f1.material_index = mat_idx
        f1.smooth = False  # Crisp faceted crystal planes!
        f2 = bm.faces.new((r_mid[s], r_mid[sn], tip))
        f2.material_index = mat_idx
        f2.smooth = False
    fb = bm.faces.new(list(reversed(r_bot)))
    fb.material_index = mat_idx
    fb.smooth = False


def build_amber_cluster(
    mat_amber: bpy.types.Material,
    mat_moss_base: bpy.types.Material,
) -> bpy.types.Object:
    """Multi-spire glowing honey-amber crystal cluster seated in a mossy stone collar (`height ~0.072 m`)."""
    bm = bmesh.new()

    # Mossy base stone mound
    ret = bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=1.0)
    for v in ret["verts"]:
        v.co = Vector((v.co.x * 0.028, v.co.y * 0.025, max(0.0, v.co.z * 0.012 + 0.008)))
        for f in v.link_faces:
            f.material_index = 1
            f.smooth = True

    spires = [
        (Vector((0.0, 0.0, 0.008)), Euler((0.06, -0.05, 0.2)), 0.0115, 0.068),
        (Vector((0.012, 0.005, 0.007)), Euler((0.28, 0.34, 0.8)), 0.0088, 0.052),
        (Vector((-0.012, 0.004, 0.007)), Euler((0.22, -0.38, 1.5)), 0.0082, 0.048),
        (Vector((0.003, -0.011, 0.007)), Euler((-0.34, 0.12, 2.2)), 0.0074, 0.040),
        (Vector((-0.006, 0.012, 0.007)), Euler((0.36, -0.14, 0.4)), 0.0068, 0.036),
    ]
    for orig, rot, r, h in spires:
        _add_crystal_spire(bm, orig, rot, r, h, mat_idx=0, sides=6)

    return _finalize_mesh_obj("nest_amber_cluster", bm, [mat_amber, mat_moss_base])


# ---------------------------------------------------------------------------
# Lv 6: Sculpted Bioluminescent Fairy-Ring Toadstool Mushrooms (Musical Drums!)
# ---------------------------------------------------------------------------


def build_toadstool(
    name: str,
    mat_cap: bpy.types.Material,
    mat_stem: bpy.types.Material,
    mat_gills: bpy.types.Material,
) -> bpy.types.Object:
    """Storybook toadstool with curved plump stem, fluted underside gills, and spotted dome cap."""
    bm = bmesh.new()

    # Curved plump stem (`Z = 0..0.044 m`)
    stem_pts, stem_r = [], []
    for i in range(7):
        t = i / 6.0
        x = 0.004 * math.sin(t * math.pi)
        z = t * 0.042
        r = 0.0085 * (1.0 - 0.36 * t) + 0.0022 * ((1.0 - t) ** 2.0)
        stem_pts.append(Vector((x, 0.0, z)))
        stem_r.append(r)
    _add_tube(bm, stem_pts, stem_r, sides=9, mat_idx=1)

    # Plump dome cap with delicate underside gill skirt (`cap center at (0.002, 0, 0.040)`)
    nu = 16
    cap_center = Vector((0.002, 0.0, 0.039))
    profile = [
        # (radius, dz, mat_idx_above)
        (0.006, -0.002, 2),   # Inner gill collar
        (0.017, -0.001, 2),   # Mid underside gills
        (0.025, 0.001, 2),    # Outer underside rim
        (0.026, 0.005, 0),    # Rounded cap lip
        (0.023, 0.013, 0),    # Mid cap dome
        (0.015, 0.021, 0),    # Upper cap dome
        (0.006, 0.025, 0),    # Crown ring
    ]
    rings = []
    for r_p, dz, _ in profile:
        ring = []
        for ui in range(nu):
            ang = (ui / nu) * 2.0 * math.pi
            wob = 1.0 + 0.045 * math.sin(ang * 3.0 + 0.5)
            p = cap_center + Vector((math.cos(ang) * r_p * wob, math.sin(ang) * r_p * wob, dz))
            ring.append(bm.verts.new(p))
        rings.append(ring)

    for pi in range(len(profile) - 1):
        m_idx = profile[pi][2]
        for ui in range(nu):
            un = (ui + 1) % nu
            f = bm.faces.new((rings[pi][ui], rings[pi][un], rings[pi + 1][un], rings[pi + 1][ui]))
            f.material_index = m_idx
            f.smooth = True

    top_v = bm.verts.new(cap_center + Vector((0.0, 0.0, 0.0268)))
    for ui in range(nu):
        un = (ui + 1) % nu
        f = bm.faces.new((rings[-1][ui], rings[-1][un], top_v))
        f.material_index = 0
        f.smooth = True

    return _finalize_mesh_obj(name, bm, [mat_cap, mat_stem, mat_gills])


# ---------------------------------------------------------------------------
# Lv 7: Carved Mossy Flagstone Wishing Pond Basin + Floating Lily Pad & Lotus
# ---------------------------------------------------------------------------


def build_wishing_pond_basin(
    mat_stone: bpy.types.Material,
    mat_moss: bpy.types.Material,
    mat_bed: bpy.types.Material,
) -> bpy.types.Object:
    """Carved mossy flagstone Wishing Pond basin (`radius ~0.105 m`, resting flush at `Z = 0`)."""
    rng = random.Random(7701)
    bm = bmesh.new()

    # Recessed sandy-pebble pond floor (`Z = 0.003 m`)
    nu = 20
    c_bot = bm.verts.new(Vector((0.0, 0.0, 0.004)))
    ring_bed = []
    for ui in range(nu):
        ang = (ui / nu) * 2.0 * math.pi
        ring_bed.append(bm.verts.new(Vector((math.cos(ang) * 0.102, math.sin(ang) * 0.092, 0.004))))
    for ui in range(nu):
        un = (ui + 1) % nu
        f = bm.faces.new((c_bot, ring_bed[ui], ring_bed[un]))
        f.material_index = 2
        f.smooth = True

    # 12 hand-stacked carved mossy flagstone rim blocks
    stone_count = 12
    for i in range(stone_count):
        ang = (i / stone_count) * 2.0 * math.pi
        rx_ring = 0.106
        ry_ring = 0.095
        cx = math.cos(ang) * rx_ring
        cy = math.sin(ang) * ry_ring
        sx = rng.uniform(0.026, 0.032)
        sy = rng.uniform(0.020, 0.025)
        sz = rng.uniform(0.020, 0.027)
        rot = Euler((rng.uniform(-0.06, 0.06), rng.uniform(-0.06, 0.06), ang + math.pi * 0.5)).to_matrix()

        ret = bmesh.ops.create_cube(bm, size=1.0)
        bev = bmesh.ops.bevel(
            bm,
            geom=ret["verts"] + list({e for v in ret["verts"] for e in v.link_edges}),
            offset=0.18,
            segments=2,
            affect="EDGES",
        )
        island = {v for v in bev["verts"] if v.is_valid}
        queue = list(island)
        while queue:
            cur = queue.pop()
            for e in cur.link_edges:
                ov = e.other_vert(cur)
                if ov.is_valid and ov not in island:
                    island.add(ov)
                    queue.append(ov)
        for v in island:
            p = rot @ Vector((v.co.x * sx * 2.0, v.co.y * sy * 2.0, (v.co.z + 0.5) * sz))
            p += Vector((cx, cy, 0.0))
            p.z = max(0.0, p.z)
            v.co = p
            for f in v.link_faces:
                f.material_index = 0
                f.smooth = True

        # Cute mossy tuft tucked between every other flagstone!
        if i % 2 == 0:
            m_ret = bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=5, radius=1.0)
            for v in m_ret["verts"]:
                p = Vector((cx * 0.94 + v.co.x * 0.018, cy * 0.94 + v.co.y * 0.016, max(0.008, sz + v.co.z * 0.009)))
                v.co = p
                for f in v.link_faces:
                    f.material_index = 1
                    f.smooth = True

    # 5 tiny rounded pebbles resting on the pond floor visible beneath the shimmering water!
    for pi in range(5):
        pa = (pi / 5.0) * 2.0 * math.pi + 0.5
        pr = 0.032 + (pi % 2) * 0.024
        ret = bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=5, radius=1.0)
        for v in ret["verts"]:
            v.co = Vector(
                (
                    math.cos(pa) * pr + v.co.x * 0.010,
                    math.sin(pa) * pr + v.co.y * 0.008,
                    max(0.003, 0.005 + v.co.z * 0.004),
                )
            )
            for f in v.link_faces:
                f.material_index = 2
                f.smooth = True

    return _finalize_mesh_obj("nest_pond_basin", bm, [mat_stone, mat_moss, mat_bed])


def build_lily_pad_and_lotus(
    mat_lily: bpy.types.Material,
    mat_lotus: bpy.types.Material,
    mat_center: bpy.types.Material,
) -> bpy.types.Object:
    """Floating notched emerald lily pad with a sculpted pink-cream lotus blossom (`Z = 0`)."""
    bm = bmesh.new()

    # Notched circular lily pad (leaves a cute V-slice open!)
    n_arc = 16
    c_v = bm.verts.new(Vector((0.0, 0.0, 0.002)))
    rim_v = []
    for i in range(n_arc + 1):
        ang = 0.25 + (i / n_arc) * (2.0 * math.pi - 0.50)
        r = 0.029 * (1.0 + 0.04 * math.sin(ang * 4.0))
        rim_v.append(bm.verts.new(Vector((math.cos(ang) * r, math.sin(ang) * r, 0.0038))))
    for i in range(n_arc):
        f = bm.faces.new((c_v, rim_v[i], rim_v[i + 1]))
        f.material_index = 0
        f.smooth = True

    # Two tiered rings of upright lotus petals
    for count, r_len, pitch, z_off, ang_off in (
        (6, 0.014, 0.55, 0.004, 0.0),
        (5, 0.011, 1.05, 0.006, 0.35),
    ):
        for pi in range(count):
            ang = (pi / count) * 2.0 * math.pi + ang_off
            fwd = Vector((math.cos(ang), math.sin(ang), 0.0))
            side = Vector((-math.sin(ang), math.cos(ang), 0.0))
            p0 = Vector((0.0, 0.0, z_off))
            p1 = fwd * (r_len * 0.55 * math.cos(pitch)) - side * 0.0048 + Vector((0, 0, z_off + r_len * 0.55 * math.sin(pitch)))
            p2 = fwd * (r_len * 0.55 * math.cos(pitch)) + side * 0.0048 + Vector((0, 0, z_off + r_len * 0.55 * math.sin(pitch)))
            p3 = fwd * (r_len * math.cos(pitch * 0.9)) + Vector((0, 0, z_off + r_len * math.sin(pitch * 1.15)))
            f = bm.faces.new((bm.verts.new(p0), bm.verts.new(p1), bm.verts.new(p3), bm.verts.new(p2)))
            f.material_index = 1
            f.smooth = True

    # Tiny warm golden center bud
    ret = bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=5, radius=0.0036)
    for v in ret["verts"]:
        v.co.z += 0.009
        for f in v.link_faces:
            f.material_index = 2
            f.smooth = True

    return _finalize_mesh_obj("nest_lily_pad", bm, [mat_lily, mat_lotus, mat_center])


# ---------------------------------------------------------------------------
# Lv 8: Intertwined Mossy Vine-and-Root Arch & Hanging Firefly Lanterns
# ---------------------------------------------------------------------------


def build_vine_arch(mat_vine: bpy.types.Material, mat_leaf: bpy.types.Material) -> bpy.types.Object:
    """Two graceful Ghibli-curved intertwined mossy vine branches framing the back of the nest."""
    bm = bmesh.new()

    # Sweeping organic curved arches leaning subtly outward then curving gracefully across the top!
    for side_sign, span_z, reach_x in ((-1.0, 0.275, 0.032), (1.0, 0.252, 0.052)):
        n = 18
        pts, radii = [], []
        for i in range(n):
            t = i / (n - 1)
            # Smooth sweeping storybook arch (no stiff vertical pole!)
            arc_ang = t * math.pi * 0.68
            x = side_sign * (0.215 * math.cos(arc_ang * 0.82) + 0.038 * math.sin(t * math.pi) + reach_x * (t**1.4))
            y = 0.095 + 0.072 * math.sin(t * math.pi * 0.85) + 0.018 * math.sin(t * math.pi * 2.0)
            z = 0.035 + span_z * (math.sin(t * math.pi * 0.64) ** 0.88) - 0.022 * (t**3.0)
            pts.append(Vector((x, y, z)))
            radii.append(0.0125 * ((1.0 - t) ** 0.58) + 0.0024)
        _add_tube(bm, pts, radii, sides=6, mat_idx=0)

        # Secondary entwined thinner vine spiraling softly around the main branch + cute curly tendril tip!
        tw_pts, tw_r = [], []
        for i in range(n):
            t = i / (n - 1)
            base_p = pts[i]
            ang = t * 2.8 * 2.0 * math.pi + (0.0 if side_sign < 0 else 1.6)
            off = Vector((math.cos(ang) * 0.012 * (1.0 - 0.45 * t), math.sin(ang) * 0.010, math.sin(ang) * 0.008))
            tw_pts.append(base_p + off)
            tw_r.append(0.0038 * (1.0 - 0.55 * t) + 0.0013)
        # Add cute curly spiral tendril at the tip
        tip_c = tw_pts[-1] + Vector((-side_sign * 0.016, 0.0, 0.008))
        for ci in range(1, 7):
            u = ci / 6.0
            ca = u * 1.45 * 2.0 * math.pi
            cr = 0.014 * (1.0 - 0.65 * u)
            tw_pts.append(tip_c + Vector((-side_sign * math.cos(ca) * cr, 0.0, math.sin(ca) * cr)))
            tw_r.append(0.0014 * (1.0 - 0.45 * u))
        _add_tube(bm, tw_pts, tw_r, sides=4, mat_idx=0)

        # Plump storybook vine leaves along the arch
        for li in range(3, n - 1, 2):
            p = pts[li]
            tan = (pts[li] - pts[li - 1]).normalized()
            out_dir = Vector((side_sign * 0.45, -0.35 if li % 4 == 0 else 0.35, 0.65)).normalized()
            side_v = tan.cross(out_dir)
            if side_v.length < 0.1:
                side_v = Vector((0.0, 1.0, 0.0))
            side_v.normalize()
            v0 = bm.verts.new(p)
            v1 = bm.verts.new(p + out_dir * 0.014 - side_v * 0.011)
            v2 = bm.verts.new(p + out_dir * 0.014 + side_v * 0.011)
            v3 = bm.verts.new(p + out_dir * 0.032 + Vector((0, 0, 0.003)))
            f = bm.faces.new((v0, v1, v3, v2))
            f.material_index = 1
            f.smooth = True

    return _finalize_mesh_obj("nest_vine_arch", bm, [mat_vine, mat_leaf])


def build_firefly_lantern(
    name: str,
    mat_glow: bpy.types.Material,
    mat_cap: bpy.types.Material,
    scale: float = 1.0,
    hang_pivot: bool = True,
) -> bpy.types.Object:
    """Charming teardrop glowing firefly crystal lantern with tiny woven twig cap (`~0.038 m` tall)."""
    bm = bmesh.new()
    z_shift = -0.036 * scale if hang_pivot else 0.0

    # Glowing faceted teardrop bulb
    ret = bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=6, radius=1.0)
    for v in ret["verts"]:
        taper = 0.78 if v.co.z > 0 else 1.05
        v.co = Vector((v.co.x * 0.0115 * taper * scale, v.co.y * 0.0115 * taper * scale, (v.co.z * 0.015 + 0.016) * scale + z_shift))
        for f in v.link_faces:
            f.material_index = 0
            f.smooth = True

    # Rustic twig/acorn top cap & tiny hang stem
    ret_c = bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.0125 * scale, radius2=0.0045 * scale, depth=0.009 * scale
    )
    for v in ret_c["verts"]:
        v.co.z += 0.031 * scale + z_shift
        for f in v.link_faces:
            f.material_index = 1
            f.smooth = True

    if hang_pivot:
        _add_tube(
            bm,
            [Vector((0.0, 0.0, 0.0)), Vector((0.0, 0.0, -0.008 * scale))],
            [0.0014 * scale, 0.0014 * scale],
            sides=4,
            mat_idx=1,
        )

    return _finalize_mesh_obj(name, bm, [mat_glow, mat_cap])


# ---------------------------------------------------------------------------
# Heart-Carved Geode Stones, Starlight Prisms, Carved Stamp Tablets & Keepsake Nook
# ---------------------------------------------------------------------------


def build_heart_stone(mat_stone: bpy.types.Material, mat_heart: bpy.types.Material) -> bpy.types.Object:
    """Sculpted circular mossy-stone geode with plump raised heart gem in the center (`~0.044 m` wide)."""
    bm = bmesh.new()

    # Chunky beveled octagonal river-stone bezel resting at Z = 0
    nu = 12
    r_bot, r_mid, r_top = [], [], []
    for i in range(nu):
        ang = (i / nu) * 2.0 * math.pi
        wob = 1.0 + 0.05 * math.sin(ang * 3.0)
        r_bot.append(bm.verts.new(Vector((math.cos(ang) * 0.022 * wob, math.sin(ang) * 0.021 * wob, 0.0))))
        r_mid.append(bm.verts.new(Vector((math.cos(ang) * 0.024 * wob, math.sin(ang) * 0.023 * wob, 0.011))))
        r_top.append(bm.verts.new(Vector((math.cos(ang) * 0.018 * wob, math.sin(ang) * 0.017 * wob, 0.017))))

    c_bot = bm.verts.new(Vector((0.0, 0.0, 0.0)))
    c_top = bm.verts.new(Vector((0.0, 0.0, 0.014)))
    for i in range(nu):
        inext = (i + 1) % nu
        for quad in ((r_bot[i], r_bot[inext], r_mid[inext], r_mid[i]), (r_mid[i], r_mid[inext], r_top[inext], r_top[i])):
            f = bm.faces.new(quad)
            f.material_index = 0
            f.smooth = True
        fb = bm.faces.new((c_bot, r_bot[inext], r_bot[i]))
        fb.material_index = 0
        fb.smooth = True
        ft = bm.faces.new((c_top, r_top[i], r_top[inext]))
        ft.material_index = 0
        ft.smooth = True

    # Sculpted parametric 3D Heart Gem nestled right in the stone bezel!
    nh = 20
    h_rim, h_dome = [], []
    for i in range(nh):
        t = (i / nh) * 2.0 * math.pi
        # Classic plump heart curve oriented upright along +Y (facing outward/upward)
        hx = 16.0 * (math.sin(t) ** 3) * 0.00072
        hy = (13.0 * math.cos(t) - 5.0 * math.cos(2 * t) - 2.0 * math.cos(3 * t) - math.cos(4 * t)) * 0.00072 + 0.0012
        h_rim.append(bm.verts.new(Vector((hx, hy, 0.0145))))
        h_dome.append(bm.verts.new(Vector((hx * 0.65, hy * 0.65, 0.0205))))
    h_center = bm.verts.new(Vector((0.0, 0.001, 0.0225)))

    for i in range(nh):
        inext = (i + 1) % nh
        f1 = bm.faces.new((h_rim[i], h_rim[inext], h_dome[inext], h_dome[i]))
        f1.material_index = 1
        f1.smooth = True
        f2 = bm.faces.new((h_dome[i], h_dome[inext], h_center))
        f2.material_index = 1
        f2.smooth = True

    return _finalize_mesh_obj("nest_heart_stone", bm, [mat_stone, mat_heart])


def build_starlight_prism(mat_prism: bpy.types.Material) -> bpy.types.Object:
    """Faceted lavender starlight crystal prism cluster (`~0.036 m` tall, front rim Lv 6–8!)."""
    bm = bmesh.new()
    _add_crystal_spire(bm, Vector((0.0, 0.0, 0.0)), Euler((0.05, 0.0, 0.3)), 0.011, 0.038, mat_idx=0, sides=6)
    _add_crystal_spire(bm, Vector((0.009, 0.003, 0.0)), Euler((0.28, 0.34, 1.1)), 0.007, 0.025, mat_idx=0, sides=5)
    _add_crystal_spire(bm, Vector((-0.008, -0.002, 0.0)), Euler((-0.24, -0.32, 2.0)), 0.0065, 0.022, mat_idx=0, sides=5)
    return _finalize_mesh_obj("nest_starlight_prism", bm, [mat_prism])


def build_stamp_tablet(mat_tablet: bpy.types.Material) -> bpy.types.Object:
    """Beveled rounded prehistoric stone medallion tablet (`~0.050 m` wide, flat recessed face at +Z)."""
    bm = bmesh.new()
    nu = 16
    r0, r1, r2, r3 = [], [], [], []
    for i in range(nu):
        ang = (i / nu) * 2.0 * math.pi
        # Organic rounded-rectangle / pebble tablet contour
        c, s = math.cos(ang), math.sin(ang)
        sq = 1.0 / ((abs(c) ** 2.8 + abs(s) ** 2.8) ** (1.0 / 2.8))
        rx = c * sq * 0.0235
        ry = s * sq * 0.0265
        r0.append(bm.verts.new(Vector((rx * 0.96, ry * 0.96, 0.0))))
        r1.append(bm.verts.new(Vector((rx * 1.02, ry * 1.02, 0.0065))))
        r2.append(bm.verts.new(Vector((rx * 0.90, ry * 0.90, 0.0135))))
        r3.append(bm.verts.new(Vector((rx * 0.72, ry * 0.72, 0.0120))))

    c_bot = bm.verts.new(Vector((0.0, 0.0, 0.0)))
    c_top = bm.verts.new(Vector((0.0, 0.0, 0.0122)))
    for i in range(nu):
        inext = (i + 1) % nu
        for a, b in ((r0, r1), (r1, r2), (r2, r3)):
            f = bm.faces.new((a[i], a[inext], b[inext], b[i]))
            f.material_index = 0
            f.smooth = True
        bm.faces.new((c_bot, r0[inext], r0[i])).smooth = True
        bm.faces.new((c_top, r3[i], r3[inext])).smooth = True

    return _finalize_mesh_obj("nest_stamp_tablet", bm, [mat_tablet])


def build_keepsake_nook(mat_moss: bpy.types.Material, mat_stone: bpy.types.Material) -> bpy.types.Object:
    """Open-front cozy mossy stone treasure grotto (`~0.125 m` wide) framing the 5 Keepsake charms cleanly."""
    bm = bmesh.new()

    # Wide flat stone treasure shelf resting at Z = 0..0.010 m
    ret_fl = bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=14, radius1=0.064, radius2=0.058, depth=0.010
    )
    for v in ret_fl["verts"]:
        v.co.y *= 0.88
        v.co.z += 0.005
        for f in v.link_faces:
            f.material_index = 1
            f.smooth = True

    # Wide tall open-front stone-and-moss hood curving behind & over the back half (`+Y`) so
    # all 5 miniature keepsake charms sit brightly visible in the open front alcove (`-Y`)!
    nu, nv = 12, 6
    hood_verts = []
    for vi in range(nv + 1):
        v_t = vi / nv  # 0 = back dome (+0.044), 1 = open front rim (-0.012)
        y_pos = 0.044 * (1.0 - v_t) - 0.012 * v_t
        arch_r = 0.058 * (0.68 + 0.36 * math.sin(v_t * math.pi * 0.62 + 0.25))
        arch_h = 0.066 * (0.72 + 0.32 * v_t)
        ring = []
        for ui in range(nu + 1):
            ang = (ui / nu) * math.pi
            lump = 1.0 + 0.08 * math.sin(ang * 4.0 + vi)
            x = math.cos(ang) * arch_r * lump
            z = max(0.0, math.sin(ang) * arch_h * lump + 0.006)
            ring.append(bm.verts.new(Vector((x, y_pos, z))))
        hood_verts.append(ring)

    hood_faces = []
    for vi in range(nv):
        for ui in range(nu):
            f = bm.faces.new((hood_verts[vi][ui], hood_verts[vi][ui + 1], hood_verts[vi + 1][ui + 1], hood_verts[vi + 1][ui]))
            f.material_index = 0 if (0.14 < ui / nu < 0.86) else 1
            f.smooth = True
            hood_faces.append(f)

    back_c = bm.verts.new(Vector((0.0, 0.048, 0.026)))
    for ui in range(nu):
        f = bm.faces.new((back_c, hood_verts[0][ui + 1], hood_verts[0][ui]))
        f.material_index = 1
        f.smooth = True
        hood_faces.append(f)

    bmesh.ops.solidify(bm, geom=hood_faces, thickness=-0.011)
    return _finalize_mesh_obj("nest_keepsake_nook", bm, [mat_moss, mat_stone])


def build_keepsake_painted_shell(mat_shell: bpy.types.Material) -> bpy.types.Object:
    """Mini turquoise painted cracked eggshell charm (`~0.026 m` tall) for Keepsake Nook."""
    bm = bmesh.new()
    nu, nv = 12, 6
    rings = []
    for vi in range(nv + 1):
        t = vi / nv
        theta = t * math.pi * 0.62
        z = 0.014 * (1.0 - math.cos(theta))
        r = 0.0125 * math.sin(theta)
        ring = []
        for ui in range(nu):
            ang = (ui / nu) * 2.0 * math.pi
            zig = 0.003 * (1.0 if ui % 2 == 0 else -0.5) if vi == nv else 0.0
            ring.append(bm.verts.new(Vector((math.cos(ang) * r, math.sin(ang) * r, max(0.0, z + zig)))))
        rings.append(ring)
    for vi in range(nv):
        for ui in range(nu):
            un = (ui + 1) % nu
            f = bm.faces.new((rings[vi][ui], rings[vi][un], rings[vi + 1][un], rings[vi + 1][ui]))
            f.material_index = 0
            f.smooth = True
    bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=-0.0022)
    return _finalize_mesh_obj("keepsake_shell", bm, [mat_shell])


def build_keepsake_acorn(mat_nut: bpy.types.Material, mat_cap: bpy.types.Material) -> bpy.types.Object:
    """Cute sculpted golden prehistoric acorn (`~0.025 m` tall) for Keepsake Nook."""
    bm = bmesh.new()
    ret = bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=7, radius=1.0)
    for v in ret["verts"]:
        v.co = Vector((v.co.x * 0.0095, v.co.y * 0.0095, max(0.0, v.co.z * 0.0115 + 0.011)))
        for f in v.link_faces:
            f.material_index = 0
            f.smooth = True
    ret_c = bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=5, radius=1.0)
    for v in ret_c["verts"]:
        if v.co.z < -0.1:
            v.co.z = -0.1
        v.co = Vector((v.co.x * 0.0112, v.co.y * 0.0112, v.co.z * 0.0075 + 0.0165))
        for f in v.link_faces:
            f.material_index = 1
            f.smooth = True
    return _finalize_mesh_obj("keepsake_acorn", bm, [mat_nut, mat_cap])


def build_keepsake_quartz(mat_quartz: bpy.types.Material) -> bpy.types.Object:
    """Tiny glowing starry violet-cyan quartz crystal cluster (`~0.028 m` tall) for Keepsake Nook."""
    bm = bmesh.new()
    _add_crystal_spire(bm, Vector((0.0, 0.0, 0.0)), Euler((0.05, -0.05, 0.2)), 0.0072, 0.028, mat_idx=0, sides=6)
    _add_crystal_spire(bm, Vector((0.006, 0.002, 0.0)), Euler((0.25, 0.35, 0.9)), 0.0052, 0.019, mat_idx=0, sides=5)
    return _finalize_mesh_obj("keepsake_quartz", bm, [mat_quartz])


# ---------------------------------------------------------------------------
# Build, Cycles Bake, Export KTX2 & Render Full Lv 8 Assembled Preview!
# ---------------------------------------------------------------------------


def main() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)

    # Procedural source shaders (baked cleanly into shared KTX2 PBR atlases!)
    mat_fern = make_noise_ramp_mat("src_fern", [(0.2, "#245421"), (0.58, "#4A8B34"), (0.88, "#7CC04B")], scale=36.0, roughness=0.56, bump_strength=0.38)
    mat_pebble = make_noise_ramp_mat("src_pebble", [(0.2, "#4B8E8A"), (0.55, "#74B8AE"), (0.85, "#A8D5CC")], scale=45.0, roughness=0.38, bump_strength=0.25)
    mat_fossil = make_noise_ramp_mat("src_fossil", [(0.2, "#7C664A"), (0.58, "#BCA482"), (0.88, "#DFCBB0")], scale=50.0, roughness=0.68, bump_strength=0.45)
    mat_coral = make_noise_ramp_mat("src_coral", [(0.2, "#CC4A3E"), (0.58, "#F27968"), (0.88, "#FFA994")], scale=34.0, roughness=0.48, bump_strength=0.22)
    mat_butter = make_noise_ramp_mat("src_butter", [(0.2, "#D4941A"), (0.58, "#F5C636"), (0.88, "#FFE77A")], scale=34.0, roughness=0.46, bump_strength=0.22)
    mat_pollen = make_noise_ramp_mat("src_pollen", [(0.2, "#C97A18"), (0.8, "#FFD754")], scale=65.0, roughness=0.62, bump_strength=0.35)
    mat_stone = make_noise_ramp_mat("src_stone", [(0.2, "#59605B"), (0.58, "#828A84"), (0.88, "#A6AEA7")], scale=42.0, roughness=0.78, bump_strength=0.55)
    mat_moss = make_noise_ramp_mat("src_moss_u", [(0.22, "#26431B"), (0.55, "#4E7A2E"), (0.85, "#81A943")], scale=75.0, roughness=0.90, bump_strength=0.75)
    mat_bed = make_noise_ramp_mat("src_pond_bed", [(0.2, "#2B4845"), (0.6, "#557C76"), (0.88, "#93B2A4")], scale=55.0, roughness=0.65, bump_strength=0.4)
    mat_lily = make_noise_ramp_mat("src_lily", [(0.2, "#2A6B30"), (0.6, "#4D9B45"), (0.88, "#7CC65C")], scale=40.0, roughness=0.42, bump_strength=0.25)
    mat_lotus = make_noise_ramp_mat("src_lotus", [(0.2, "#D9668E"), (0.62, "#F6A0BC"), (0.88, "#FFE4EE")], scale=36.0, roughness=0.42, bump_strength=0.18)
    mat_vine = make_noise_ramp_mat("src_vine", [(0.22, "#352214"), (0.58, "#5F3E26"), (0.86, "#7A5B36")], scale=30.0, roughness=0.82, bump_strength=0.65)
    mat_ks_shell = make_noise_ramp_mat("src_ks_shell", [(0.2, "#2F8A82"), (0.6, "#5BC7B9"), (0.88, "#A8EDE4")], scale=52.0, roughness=0.42, bump_strength=0.28)
    mat_acorn_nut = make_noise_ramp_mat("src_acorn_nut", [(0.2, "#9A5B14"), (0.6, "#D88E28"), (0.88, "#F5BE4E")], scale=48.0, roughness=0.35, bump_strength=0.2)
    mat_acorn_cap = make_noise_ramp_mat("src_acorn_cap", [(0.2, "#3D2616"), (0.7, "#6E4A2E")], scale=85.0, roughness=0.82, bump_strength=0.65)

    # Magic / Emissive source shaders
    mat_amber = make_noise_ramp_mat(
        "src_amber", [(0.2, "#B85508"), (0.58, "#F59C1A"), (0.88, "#FFE066")],
        scale=36.0, roughness=0.20, bump_strength=0.14, emit_hex="#FF9E1A", emit_strength=0.82,
    )
    mat_mush_teal = make_spotted_mushroom_cap_mat("src_mush_teal", "#1B8F8A", "#4ED9CC", "#D8FFF9", "#2AD4C6")
    mat_mush_violet = make_spotted_mushroom_cap_mat("src_mush_violet", "#6A42B8", "#AC7AF5", "#F0E0FF", "#975DF5")
    mat_mush_stem = make_noise_ramp_mat("src_mush_stem", [(0.2, "#C8B89A"), (0.75, "#F2E6CE")], scale=40.0, roughness=0.72, bump_strength=0.22)
    mat_mush_gills = make_noise_ramp_mat("src_mush_gills", [(0.2, "#8C785E"), (0.8, "#CBB698")], scale=90.0, roughness=0.82, bump_strength=0.55)
    mat_lantern_glow = make_noise_ramp_mat(
        "src_lantern_glow", [(0.2, "#E8A220"), (0.8, "#FFF4A8")],
        scale=40.0, roughness=0.22, bump_strength=0.12, emit_hex="#FFD666", emit_strength=1.45,
    )
    mat_quartz = make_noise_ramp_mat(
        "src_quartz", [(0.2, "#6E52CC"), (0.6, "#9A7CF5"), (0.88, "#C6F0FF")],
        scale=45.0, roughness=0.20, bump_strength=0.15, emit_hex="#9A7CF5", emit_strength=0.85,
    )

    # Heart stone & Tablet shaders
    mat_heart_bezel = make_noise_ramp_mat("src_heart_bezel", [(0.2, "#6A685E"), (0.6, "#959284"), (0.88, "#B8B4A4")], scale=45.0, roughness=0.76, bump_strength=0.52)
    mat_heart_gem = make_noise_ramp_mat("src_heart_gem", [(0.2, "#B8B2A4"), (0.8, "#E6E0D0")], scale=55.0, roughness=0.35, bump_strength=0.22)
    mat_tablet = make_noise_ramp_mat("src_tablet", [(0.2, "#7C7462"), (0.6, "#A69E8A"), (0.88, "#CAC2AE")], scale=46.0, roughness=0.74, bump_strength=0.48)
    mat_prism = make_noise_ramp_mat("src_prism", [(0.2, "#6A4AC2"), (0.6, "#A684F8"), (0.88, "#DFC8FF")], scale=42.0, roughness=0.22, bump_strength=0.16)

    # Build all sculpted objects!
    fern = build_fern_frond(mat_fern)
    fiddle = build_fiddlehead(mat_fern)
    pebble = build_river_pebble(mat_pebble)
    ammonite = build_ammonite_fossil("nest_ammonite", mat_fossil, scale=1.0)
    blossom_coral = build_blossom("nest_blossom_coral", mat_coral, mat_pollen, mat_fern)
    blossom_butter = build_blossom("nest_blossom_butter", mat_butter, mat_pollen, mat_fern)
    pond_basin = build_wishing_pond_basin(mat_stone, mat_moss, mat_bed)
    lily_pad = build_lily_pad_and_lotus(mat_lily, mat_lotus, mat_pollen)
    vine_arch = build_vine_arch(mat_vine, mat_fern)
    keepsake_nook = build_keepsake_nook(mat_moss, mat_stone)
    ks_ammonite = build_ammonite_fossil("keepsake_ammonite", mat_fossil, scale=0.48)
    ks_shell = build_keepsake_painted_shell(mat_ks_shell)
    ks_acorn = build_keepsake_acorn(mat_acorn_nut, mat_acorn_cap)

    amber_cluster = build_amber_cluster(mat_amber, mat_moss)
    mush_teal = build_toadstool("nest_mushroom_teal", mat_mush_teal, mat_mush_stem, mat_mush_gills)
    mush_violet = build_toadstool("nest_mushroom_violet", mat_mush_violet, mat_mush_stem, mat_mush_gills)
    lantern = build_firefly_lantern("nest_lantern", mat_lantern_glow, mat_acorn_cap, scale=1.0, hang_pivot=True)
    ks_lantern = build_firefly_lantern("keepsake_lantern", mat_lantern_glow, mat_acorn_cap, scale=0.68, hang_pivot=False)
    ks_quartz = build_keepsake_quartz(mat_quartz)

    heart_stone = build_heart_stone(mat_heart_bezel, mat_heart_gem)
    starlight_prism = build_starlight_prism(mat_prism)
    stamp_tablet = build_stamp_tablet(mat_tablet)

    nature_objs = [
        fern, fiddle, pebble, ammonite, blossom_coral, blossom_butter,
        pond_basin, lily_pad, vine_arch, keepsake_nook, ks_ammonite, ks_shell, ks_acorn,
    ]
    magic_objs = [amber_cluster, mush_teal, mush_violet, lantern, ks_lantern, ks_quartz]
    token_objs = [heart_stone, starlight_prism, stamp_tablet]

    # Spread objects briefly during baking? No — isolate_ao_per_object=True guarantees zero cross-AO shadows!
    print("Baking nest_upgrades_nature PBR atlas (1024² Albedo/Normal + 512² ORM)...")
    bake_shared_pbr_atlas(
        nature_objs,
        prefix="nest_upgrades_nature",
        tex_size=1024,
        orm_size=512,
        island_margin=0.011,
        ao_tint_srgb=(0.24, 0.20, 0.14),
        ao_strength=0.48,
        ao_samples=14,
        isolate_ao_per_object=True,
        sheen_weight=0.08,
        sheen_roughness=0.72,
        sheen_tint_hex="#68844A",
        normal_strength=1.05,
    )

    print("Baking nest_upgrades_magic PBR+Emissive atlas (1024² Albedo/Normal + 512² ORM/Emit)...")
    bake_shared_pbr_atlas(
        magic_objs,
        prefix="nest_upgrades_magic",
        tex_size=1024,
        orm_size=512,
        island_margin=0.014,
        ao_tint_srgb=(0.28, 0.22, 0.16),
        ao_strength=0.42,
        ao_samples=14,
        isolate_ao_per_object=True,
        bake_emission=True,
        emission_strength=1.0,
        coat_weight=0.28,
        coat_roughness=0.24,
        normal_strength=0.95,
    )

    # Bake heart_stone, starlight_prism, stamp_tablet individually into lean 256² maps so Three.js can
    # tint/emissive-switch them independently at runtime (unlit stone <-> glowing amber <-> starlight)!
    print("Baking carved Heart Geode, Starlight Prism & Stamp Tablet PBR maps (256²)...")
    bake_shared_pbr_atlas(
        [heart_stone],
        prefix="nest_heart_stone",
        tex_size=256,
        orm_size=256,
        island_margin=0.018,
        ao_tint_srgb=(0.35, 0.30, 0.22),
        ao_strength=0.45,
        ao_samples=12,
        coat_weight=0.22,
        coat_roughness=0.25,
    )
    bake_shared_pbr_atlas(
        [starlight_prism],
        prefix="nest_starlight_prism",
        tex_size=256,
        orm_size=256,
        island_margin=0.02,
        ao_tint_srgb=(0.32, 0.22, 0.48),
        ao_strength=0.35,
        ao_samples=12,
        coat_weight=0.40,
        coat_roughness=0.16,
    )
    bake_shared_pbr_atlas(
        [stamp_tablet],
        prefix="nest_stamp_tablet",
        tex_size=256,
        orm_size=256,
        island_margin=0.02,
        ao_tint_srgb=(0.36, 0.31, 0.22),
        ao_strength=0.45,
        ao_samples=12,
    )

    all_objs = nature_objs + magic_objs + token_objs
    total_tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in all_objs)
    print("=== nest_upgrades.glb Stats ===")
    for o in all_objs:
        tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
        print(f"  {o.name:22s}: {tris:5d} tris")
    print(f"  TOTAL ({len(all_objs)} props)   : {total_tris:5d} tris")

    export_ktx2_glb(OUT_GLB, all_objs)
    print(f"Exported: {OUT_GLB}")

    # Compose a full Lv 8 Assembled Sanctuary preview render alongside egg_and_nest.glb!
    _render_lv8_assembled_preview(all_objs)


def _render_lv8_assembled_preview(upgrade_objs: list[bpy.types.Object]) -> None:
    """Arrange all sculpted upgrades around the base nest in Blender and render an Lv 8 QA sheet."""
    by_name = {o.name: o for o in upgrade_objs}
    # Hide prototype originals at origin
    for o in upgrade_objs:
        o.hide_render = True

    def place(name: str, loc: tuple[float, float, float], rot: tuple[float, float, float] = (0, 0, 0), scale: float = 1.0):
        src = by_name[name]
        dup = bpy.data.objects.new(f"prev_{name}", src.data)
        bpy.context.collection.objects.link(dup)
        dup.location = loc
        dup.rotation_euler = rot
        dup.scale = (scale, scale, scale)
        return dup

    # Import base nest (note: we'll rebuild quickly or load its mesh? Remember KTX2 embedded importer note in LEARNINGS!)
    # Instead, let's place a quick visual stand-in ring OR just render the upgrade diorama showcase cleanly!
    # Actually let's import egg_and_nest via our KTX2-friendly render by building the showcase around a mossy ring:
    # Even better: call build_egg_and_nest's geometry? No — let's arrange all upgrades cleanly on a showcase circle
    # with the exact Lv 8 coordinates so we inspect EVERY single sculpted prop's silhouette, scale & PBR materials!

    # Note: In Blender coords: +Y is BACK, -Y is FRONT, +X is RIGHT, -X is LEFT!
    # Lv 2 Ferns & Fiddleheads (back-left & back-right framing)
    for loc, rz, sc in [
        ((-0.24, 0.14, 0.03), 2.35, 1.15),
        ((-0.27, 0.05, 0.02), 2.75, 0.95),
        ((0.24, 0.14, 0.03), -2.35, 1.15),
        ((0.27, 0.05, 0.02), -2.75, 0.95),
    ]:
        place("nest_fern_frond", loc, (0.0, 0.0, rz), sc)
    for loc, rz, sc in [((-0.26, -0.02, 0.02), 2.5, 1.0), ((0.25, 0.01, 0.02), -2.5, 0.95)]:
        place("nest_fiddlehead", loc, (0.0, 0.0, rz), sc)

    # Lv 3 Pebbles & Ammonite inside rim
    for loc, rz, sc in [
        ((-0.14, -0.02, 0.015), 0.3, 1.1),
        ((-0.11, -0.08, 0.015), 1.4, 0.85),
        ((-0.05, -0.14, 0.015), 2.1, 0.95),
        ((0.06, -0.14, 0.015), 0.7, 1.0),
    ]:
        place("nest_pebble", loc, (0.0, 0.0, rz), sc)
    place("nest_ammonite", (-0.12, -0.06, 0.018), (0.08, 0.12, 0.4), 1.05)

    # Lv 4 Blossoms
    place("nest_blossom_coral", (-0.19, 0.14, 0.062), (0.25, -0.18, 0.3), 1.15)
    place("nest_blossom_coral", (-0.16, 0.18, 0.068), (0.22, -0.10, 1.1), 0.92)
    place("nest_blossom_butter", (0.21, 0.12, 0.062), (0.22, 0.18, 0.8), 1.10)
    place("nest_blossom_butter", (0.24, 0.08, 0.058), (0.20, 0.22, 2.0), 0.90)

    # Lv 5 Amber Clusters
    place("nest_amber_cluster", (-0.21, 0.05, 0.048), (0.05, -0.10, 0.4), 1.12)
    place("nest_amber_cluster", (0.23, 0.00, 0.046), (0.06, 0.10, 2.1), 1.05)
    place("nest_amber_cluster", (-0.12, 0.12, 0.046), (0.08, -0.04, 1.2), 0.88)

    # Lv 6 Fairy-Ring Toadstools (6 playable mushrooms along right side!)
    mush_specs = [
        ("nest_mushroom_teal", (0.14, 0.06, 0.045), 0.95),
        ("nest_mushroom_violet", (0.17, 0.01, 0.045), 0.82),
        ("nest_mushroom_teal", (0.16, -0.05, 0.045), 0.92),
        ("nest_mushroom_violet", (0.13, -0.10, 0.045), 0.78),
        ("nest_mushroom_teal", (0.29, -0.02, 0.025), 1.08),
        ("nest_mushroom_violet", (0.31, -0.07, 0.020), 0.86),
    ]
    for m_name, loc, sc in mush_specs:
        place(m_name, loc, (0.05, 0.05, loc[1] * 8.0), sc)

    # Lv 7 Wishing Pond + Floating Lily Pad (front-right!)
    place("nest_pond_basin", (0.25, -0.16, 0.0), (0.0, 0.0, 0.3), 1.0)
    place("nest_lily_pad", (0.27, -0.15, 0.016), (0.0, 0.0, 0.8), 1.0)

    # Lv 8 Vine Arch + Hanging Firefly Lanterns
    place("nest_vine_arch", (0.0, 0.0, 0.0), (0.0, 0.0, 0.0), 1.0)
    place("nest_lantern", (-0.11, 0.15, 0.275), (0.0, 0.0, 0.0), 1.0)
    place("nest_lantern", (0.14, 0.15, 0.255), (0.0, 0.0, 0.0), 1.0)

    # 5 Heart Geodes + 3 Starlight Prisms along front rim (-Y)
    for i in range(5):
        t = (i - 2) / 2.0
        ang = -math.pi * 0.5 + t * 0.64
        place("nest_heart_stone", (math.cos(ang) * 0.225, math.sin(ang) * 0.225, 0.048), (0.45, 0.0, ang + math.pi * 0.5), 0.95)
    for ang in (-2.08, -1.04, -0.78):
        place("nest_starlight_prism", (math.cos(ang) * 0.245, math.sin(ang) * 0.245, 0.036), (0.25, 0.0, ang), 0.95)

    # 5 Carved Stamp Tablets arching along back rim (+Y)
    for i in range(5):
        t = (i - 2) / 2.0
        ang = math.pi * 0.5 - t * 0.64
        place("nest_stamp_tablet", (math.cos(ang) * 0.215, math.sin(ang) * 0.215, 0.056), (0.55, 0.0, -t * 0.25), 0.96)

    # Keepsake Treasure Nook (front-left) + 5 miniature charms!
    place("nest_keepsake_nook", (-0.23, -0.11, 0.016), (0.0, 0.0, -0.68), 1.0)
    place("keepsake_ammonite", (-0.245, -0.115, 0.025), (0.15, 0.0, -0.5), 1.0)
    place("keepsake_shell", (-0.22, -0.10, 0.025), (0.0, 0.0, 0.4), 1.0)
    place("keepsake_acorn", (-0.232, -0.132, 0.025), (0.0, 0.3, -0.8), 1.0)
    place("keepsake_lantern", (-0.20, -0.125, 0.025), (0.0, 0.0, 0.0), 1.0)
    place("keepsake_quartz", (-0.185, -0.102, 0.025), (0.0, 0.0, 0.3), 1.0)

    render_nest_studio_shot(
        os.path.join(WORK_DIR, "nest_upgrades_lv8_preview.png"),
        cam_pos=Vector((0.02, -0.84, 0.68)),
        target=Vector((0.02, 0.0, 0.09)),
        lens=50.0,
        res=900,
        samples=20,
    )
    print("Rendered Lv 8 upgrades preview to blender/work/nest_upgrades_lv8_preview.png")


if __name__ == "__main__":
    main()
