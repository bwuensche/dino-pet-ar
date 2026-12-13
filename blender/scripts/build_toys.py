"""Build hero-grade Cycles-baked KTX2 PBR `public/assets/models/toys.glb` in headless Blender 5.3.

Generates all 13 interactive toy/treat nodes + 10 sculpted bite-stage treat props
+ 10 sculpted runtime props (bowling pin, 4 species welcome gifts, 3-stage mini
snowman, and 2 dino-mounted snow attachments) with sculpted organic/hard-surface
geometry, procedural Cycles PBR materials baked to 2 crisp 1024^2 KTX2 atlases
(albedo, MikkTSpace normal, packed ORM with per-pixel metallic, and selective
emission) plus runtime-animatable PBR materials for the Lv 7 Musical Rainbow
Fetch Ball and Lv 8 Floor Mini-Xylophone bars.

Run with:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/scripts/build_toys.py
"""

from __future__ import annotations

import math
import os
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from nest_bake_utils import (  # noqa: E402
    bake_shared_pbr_atlas,
    export_ktx2_glb,
    hex_rgba,
    render_nest_studio_shot,
    smart_unwrap_objects,
)

ROOT_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_GLB = os.path.join(ROOT_DIR, "public", "assets", "models", "toys.glb")
PREVIEW_PNG = os.path.join(ROOT_DIR, "blender", "work", "toys_pbr_preview.png")


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def set_smooth(obj: bpy.types.Object) -> None:
    if obj.type != "MESH":
        return
    obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
    obj.data.update()


def set_flat(obj: bpy.types.Object) -> None:
    if obj.type != "MESH":
        return
    obj.data.polygons.foreach_set("use_smooth", [False] * len(obj.data.polygons))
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


def join_objects(name: str, objs: list[bpy.types.Object], smooth: bool = True) -> bpy.types.Object:
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    res = bpy.context.active_object
    res.name = name
    res.data.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if smooth:
        set_smooth(res)
    return res


# ---------------------------------------------------------------------------
# Procedural Cycles Source Materials (baked into KTX2 atlases)
# ---------------------------------------------------------------------------


def make_proc_mat(
    name: str,
    base_hex: str,
    accent_hex: str | None = None,
    roughness: float = 0.52,
    rough_var: float = 0.14,
    metallic: float = 0.0,
    noise_scale: float = 28.0,
    noise_detail: float = 6.0,
    bump_strength: float = 0.25,
    bump_dist: float = 0.0025,
    pattern: str = "noise",  # "noise" | "voronoi" | "wood" | "wave" | "knit" | "melon_stripes" | "scales"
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

    c1 = hex_rgba(base_hex)
    c2 = hex_rgba(accent_hex or base_hex)

    if pattern == "voronoi":
        tex = nt.nodes.new("ShaderNodeTexVoronoi")
        tex.inputs["Scale"].default_value = noise_scale
        tex.feature = "F1"
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        fac_out = tex.outputs["Distance"]
    elif pattern == "scales":
        mapping.inputs["Scale"].default_value = (1.6, 1.0, 1.3)
        tex = nt.nodes.new("ShaderNodeTexVoronoi")
        tex.inputs["Scale"].default_value = noise_scale
        tex.feature = "F1"
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        fac_out = tex.outputs["Distance"]
    elif pattern == "wood":
        mapping.inputs["Scale"].default_value = (1.0, 6.0, 1.0)
        tex = nt.nodes.new("ShaderNodeTexNoise")
        tex.inputs["Scale"].default_value = noise_scale
        tex.inputs["Detail"].default_value = noise_detail
        tex.inputs["Distortion"].default_value = 1.4
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        fac_out = tex.outputs["Fac"]
    elif pattern == "wave":
        tex = nt.nodes.new("ShaderNodeTexWave")
        tex.wave_type = "BANDS"
        tex.bands_direction = "Z"
        tex.inputs["Scale"].default_value = noise_scale
        tex.inputs["Distortion"].default_value = 3.2
        tex.inputs["Detail"].default_value = 4.0
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        fac_out = tex.outputs["Fac"]
    elif pattern == "knit":
        tex = nt.nodes.new("ShaderNodeTexWave")
        tex.wave_type = "BANDS"
        tex.bands_direction = "DIAGONAL"
        tex.inputs["Scale"].default_value = noise_scale
        tex.inputs["Distortion"].default_value = 1.8
        tex.inputs["Detail"].default_value = 3.0
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        fac_out = tex.outputs["Fac"]
    elif pattern == "melon_stripes":
        # Radial azimuth stripes around Z axis!
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        nt.links.new(tex_coord.outputs["Object"], sep.inputs["Vector"])
        atan = nt.nodes.new("ShaderNodeMath")
        atan.operation = "ARCTAN2"
        nt.links.new(sep.outputs["Y"], atan.inputs[0])
        nt.links.new(sep.outputs["X"], atan.inputs[1])
        mult = nt.nodes.new("ShaderNodeMath")
        mult.operation = "MULTIPLY"
        mult.inputs[1].default_value = 9.0
        nt.links.new(atan.outputs["Value"], mult.inputs[0])
        # Perturb angle with noise for authentic hand-painted organic melon stripes
        n_wob = nt.nodes.new("ShaderNodeTexNoise")
        n_wob.inputs["Scale"].default_value = 18.0
        n_wob.inputs["Detail"].default_value = 4.0
        nt.links.new(tex_coord.outputs["Object"], n_wob.inputs["Vector"])
        wob_s = nt.nodes.new("ShaderNodeMath")
        wob_s.operation = "MULTIPLY"
        wob_s.inputs[1].default_value = 2.4
        nt.links.new(n_wob.outputs["Fac"], wob_s.inputs[0])
        add = nt.nodes.new("ShaderNodeMath")
        add.operation = "ADD"
        nt.links.new(mult.outputs["Value"], add.inputs[0])
        nt.links.new(wob_s.outputs["Value"], add.inputs[1])
        sin_n = nt.nodes.new("ShaderNodeMath")
        sin_n.operation = "SINE"
        nt.links.new(add.outputs["Value"], sin_n.inputs[0])
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.35
        ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
        ramp.color_ramp.elements[1].position = 0.65
        ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
        nt.links.new(sin_n.outputs["Value"], ramp.inputs["Fac"])
        fac_out = ramp.outputs["Color"]
    else:
        tex = nt.nodes.new("ShaderNodeTexNoise")
        tex.inputs["Scale"].default_value = noise_scale
        tex.inputs["Detail"].default_value = noise_detail
        tex.inputs["Roughness"].default_value = 0.58
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        fac_out = tex.outputs["Fac"]

    mix_col = nt.nodes.new("ShaderNodeMix")
    mix_col.data_type = "RGBA"
    mix_col.inputs["A"].default_value = c1
    mix_col.inputs["B"].default_value = c2
    nt.links.new(fac_out, mix_col.inputs["Factor"])
    nt.links.new(mix_col.outputs["Result"], bsdf.inputs["Base Color"])

    # Roughness variation
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["To Min"].default_value = max(0.06, roughness - rough_var * 0.5)
    mr.inputs["To Max"].default_value = min(0.96, roughness + rough_var * 0.5)
    nt.links.new(fac_out, mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], bsdf.inputs["Roughness"])

    # Procedural bump -> baked MikkTSpace normal!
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


def make_runtime_pbr_mat(
    name: str,
    base_hex: str,
    roughness: float = 0.34,
    metallic: float = 0.08,
    emit_hex: str | None = None,
    emit_strength: float = 0.0,
    coat_weight: float = 0.25,
) -> bpy.types.Material:
    """Clean standalone glTF PBR material for runtime-animated props (rainbow ball, xylophone bars)."""
    mat = bpy.data.materials.new(name)
    mat.use_backface_culling = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = hex_rgba(base_hex)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if coat_weight > 0.0 and "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat_weight
        bsdf.inputs["Coat Roughness"].default_value = 0.18
    if emit_hex is not None and emit_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = hex_rgba(emit_hex)
        bsdf.inputs["Emission Strength"].default_value = emit_strength
    mat.diffuse_color = hex_rgba(base_hex)
    return mat


# ---------------------------------------------------------------------------
# Geometry Helpers (Lofting, Sculpted Organic Primitives, Curved Tubes)
# ---------------------------------------------------------------------------


def make_lofted_tube(
    name: str,
    rings: list[tuple[Vector, float, float, Vector | None]],
    segs: int,
    mat: bpy.types.Material,
    cap_start: bool = True,
    cap_end: bool = True,
    rib_count: int = 0,
    rib_amp: float = 0.0,
) -> bpy.types.Object:
    """Build a smooth lofted organic tube/body along center points.

    Each ring entry is (center, rx, ry, optional_tangent_override).
    """
    bm = bmesh.new()
    vert_rings: list[list[bmesh.types.BMVert]] = []
    n = len(rings)

    for i, (center, rx, ry, t_override) in enumerate(rings):
        if t_override is not None:
            tang = t_override.normalized()
        elif i == 0:
            tang = (rings[1][0] - center).normalized()
        elif i == n - 1:
            tang = (center - rings[i - 1][0]).normalized()
        else:
            tang = (rings[i + 1][0] - rings[i - 1][0]).normalized()

        up_ref = Vector((0, 0, 1)) if abs(tang.z) < 0.92 else Vector((1, 0, 0))
        side = tang.cross(up_ref).normalized()
        up = side.cross(tang).normalized()

        ring_vs = []
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            rib = 1.0 + rib_amp * math.cos(rib_count * ang) if rib_count > 0 else 1.0
            p = center + side * (math.cos(ang) * rx * rib) + up * (math.sin(ang) * ry * rib)
            ring_vs.append(bm.verts.new(p))
        vert_rings.append(ring_vs)

    for i in range(n - 1):
        r0 = vert_rings[i]
        r1 = vert_rings[i + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))

    if cap_start:
        c_start = bm.verts.new(rings[0][0])
        r0 = vert_rings[0]
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((c_start, r0[sn], r0[s]))
    if cap_end:
        c_end = bm.verts.new(rings[-1][0])
        rn = vert_rings[-1]
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((c_end, rn[s], rn[sn]))

    return new_mesh_obj(name, bm, mat)


def make_bishop_tube(
    name: str,
    centers: list[Vector],
    radius: float,
    segs: int,
    mat: bpy.types.Material,
    closed: bool = False,
    cap_start: bool = True,
    cap_end: bool = True,
    taper_end: float = 1.0,
) -> bpy.types.Object:
    """Build a twist-free curved tube via Parallel Transport (Bishop frame)."""
    bm = bmesh.new()
    n = len(centers)
    vert_rings: list[list[bmesh.types.BMVert]] = []

    def tangent_at(idx: int) -> Vector:
        if closed:
            return (centers[(idx + 1) % n] - centers[(idx - 1) % n]).normalized()
        if idx == 0:
            return (centers[1] - centers[0]).normalized()
        if idx == n - 1:
            return (centers[-1] - centers[-2]).normalized()
        return (centers[idx + 1] - centers[idx - 1]).normalized()

    prev_tang = tangent_at(0)
    up_init = Vector((0.0, 0.0, 1.0)) if abs(prev_tang.z) < 0.90 else Vector((1.0, 0.0, 0.0))
    normal = prev_tang.cross(up_init).normalized()

    for i in range(n):
        tang = tangent_at(i)
        if i > 0:
            rot_q = prev_tang.rotation_difference(tang)
            normal = (rot_q @ normal).normalized()
            normal = (normal - tang * normal.dot(tang)).normalized()
            prev_tang = tang
        binorm = tang.cross(normal).normalized()
        t = i / max(1, n - 1)
        rad = radius * (1.0 + (taper_end - 1.0) * t)
        ring: list[bmesh.types.BMVert] = []
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            p = centers[i] + (normal * math.cos(ang) + binorm * math.sin(ang)) * rad
            ring.append(bm.verts.new(p))
        vert_rings.append(ring)

    ring_count = n if closed else n - 1
    for i in range(ring_count):
        r0 = vert_rings[i]
        r1 = vert_rings[(i + 1) % n]
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))

    if not closed and cap_start:
        c0 = bm.verts.new(centers[0])
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((c0, vert_rings[0][sn], vert_rings[0][s]))
    if not closed and cap_end:
        c1 = bm.verts.new(centers[-1])
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((c1, vert_rings[-1][s], vert_rings[-1][sn]))

    return new_mesh_obj(name, bm, mat)


def make_lathe(
    name: str,
    profile: list[tuple[float, float]],
    segs: int,
    mat: bpy.types.Material,
    rib_count: int = 0,
    rib_amp: float = 0.0,
    cap_bottom: bool = True,
    cap_top: bool = True,
) -> bpy.types.Object:
    """Revolve a (radius, z) profile around +Z."""
    bm = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for r, z in profile:
        vs = []
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            rib = 1.0 + rib_amp * math.cos(rib_count * ang) if rib_count > 0 else 1.0
            vs.append(bm.verts.new((math.cos(ang) * r * rib, math.sin(ang) * r * rib, z)))
        rings.append(vs)

    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))

    if cap_bottom and profile[0][0] > 1e-5:
        c0 = bm.verts.new((0.0, 0.0, profile[0][1]))
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((c0, rings[0][sn], rings[0][s]))
    if cap_top and profile[-1][0] > 1e-5:
        c1 = bm.verts.new((0.0, 0.0, profile[-1][1]))
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((c1, rings[-1][s], rings[-1][sn]))

    return new_mesh_obj(name, bm, mat)


def make_sculpted_leaf(
    name: str,
    length: float,
    width: float,
    thickness: float,
    arch: float,
    mat: bpy.types.Material,
) -> bpy.types.Object:
    """Build a solid thickened arched botanical leaf (base at origin, tip along +Y)."""
    bm = bmesh.new()
    steps = 7
    top_l, top_c, top_r = [], [], []
    bot_l, bot_c, bot_r = [], [], []

    for i in range(steps):
        t = i / (steps - 1)
        y = t * length
        w = width * math.sin(math.pi * (t**0.72))
        z_arch = math.sin(t * math.pi) * arch
        z_cup = w * 0.16
        th = thickness * (1.0 - 0.55 * t)

        top_l.append(bm.verts.new((-w, y, z_arch + z_cup + th * 0.5)))
        top_c.append(bm.verts.new((0.0, y, z_arch + th * 0.55)))
        top_r.append(bm.verts.new((w, y, z_arch + z_cup + th * 0.5)))

        bot_l.append(bm.verts.new((-w * 0.94, y, z_arch + z_cup - th * 0.5)))
        bot_c.append(bm.verts.new((0.0, y, z_arch - th * 0.65)))
        bot_r.append(bm.verts.new((w * 0.94, y, z_arch + z_cup - th * 0.5)))

    for i in range(steps - 1):
        # Top surface
        bm.faces.new((top_l[i], top_c[i], top_c[i + 1], top_l[i + 1]))
        bm.faces.new((top_c[i], top_r[i], top_r[i + 1], top_c[i + 1]))
        # Bottom surface
        bm.faces.new((bot_c[i], bot_l[i], bot_l[i + 1], bot_c[i + 1]))
        bm.faces.new((bot_r[i], bot_c[i], bot_c[i + 1], bot_r[i + 1]))
        # Thick edges
        bm.faces.new((bot_l[i], top_l[i], top_l[i + 1], bot_l[i + 1]))
        bm.faces.new((top_r[i], bot_r[i], bot_r[i + 1], top_r[i + 1]))

    # Close base & tip
    bm.faces.new((bot_l[0], bot_c[0], top_c[0], top_l[0]))
    bm.faces.new((bot_c[0], bot_r[0], top_r[0], top_c[0]))
    bm.faces.new((top_l[-1], top_c[-1], bot_c[-1], bot_l[-1]))
    bm.faces.new((top_c[-1], top_r[-1], bot_r[-1], bot_c[-1]))

    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0002)
    return new_mesh_obj(name, bm, mat)


def make_organic_snow_ball(
    name: str,
    radius: float,
    mat: bpy.types.Material,
    subdiv: int = 3,
    lump_amp: float = 0.065,
    squash_z: float = 0.96,
    seed_offset: float = 0.0,
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=radius)
    for v in bm.verts:
        p = v.co
        n = p.normalized()
        bump = (
            math.sin(n.x * 5.2 + seed_offset) * math.cos(n.y * 4.7 - seed_offset * 0.7) * 0.55
            + math.sin(n.z * 6.4 + n.x * 3.1 + seed_offset) * 0.45
        )
        r_scale = 1.0 + lump_amp * bump
        v.co = Vector((p.x * r_scale, p.y * r_scale, p.z * r_scale * squash_z))
    return new_mesh_obj(name, bm, mat)


def make_five_point_star(
    name: str,
    outer_r: float,
    inner_r: float,
    thickness: float,
    mat: bpy.types.Material,
) -> bpy.types.Object:
    """Build a crisp extruded 5-point beveled star centered at origin in XY plane."""
    bm = bmesh.new()
    pts = []
    for i in range(10):
        ang = math.pi / 2.0 + i * (math.pi / 5.0)
        r = outer_r if i % 2 == 0 else inner_r
        pts.append((math.cos(ang) * r, math.sin(ang) * r))

    half_t = thickness * 0.5
    top_vs = [bm.verts.new((x, y, half_t)) for x, y in pts]
    bot_vs = [bm.verts.new((x, y, -half_t)) for x, y in pts]
    c_top = bm.verts.new((0.0, 0.0, half_t * 1.38))
    c_bot = bm.verts.new((0.0, 0.0, -half_t * 1.38))

    for i in range(10):
        ni = (i + 1) % 10
        bm.faces.new((c_top, top_vs[i], top_vs[ni]))
        bm.faces.new((c_bot, bot_vs[ni], bot_vs[i]))
        bm.faces.new((bot_vs[i], bot_vs[ni], top_vs[ni], top_vs[i]))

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


def make_torus_sculpt(
    name: str,
    major_r: float,
    minor_r: float,
    major_segs: int,
    minor_segs: int,
    mat: bpy.types.Material,
    lump_amp: float = 0.0,
    twist_freq: int = 0,
    twist_amp: float = 0.0,
) -> bpy.types.Object:
    bm = bmesh.new()
    rings = []
    for i in range(major_segs):
        u = 2.0 * math.pi * i / major_segs
        cu, su = math.cos(u), math.sin(u)
        ring = []
        for j in range(minor_segs):
            v = 2.0 * math.pi * j / minor_segs
            r_local = minor_r
            if twist_freq > 0:
                r_local *= 1.0 + twist_amp * math.cos(twist_freq * u + 2.0 * v)
            if lump_amp > 0.0:
                r_local *= 1.0 + lump_amp * (
                    math.sin(u * 7.0 + v * 2.0) * 0.55 + math.cos(u * 11.0 - v * 3.0) * 0.45
                )
            rr = major_r + math.cos(v) * r_local
            zz = math.sin(v) * r_local
            ring.append(bm.verts.new((cu * rr, su * rr, zz)))
        rings.append(ring)

    for i in range(major_segs):
        ni = (i + 1) % major_segs
        for j in range(minor_segs):
            nj = (j + 1) % minor_segs
            bm.faces.new((rings[i][j], rings[ni][j], rings[ni][nj], rings[i][nj]))
    return new_mesh_obj(name, bm, mat)


# ---------------------------------------------------------------------------
# Build Individual Hero Props
# ---------------------------------------------------------------------------


def build_berry(mats: dict) -> bpy.types.Object:
    parts = []
    # Plump gently lobular berry body (height ~0.062 m, radius ~0.032 m)
    profile = [
        (0.004, -0.032),
        (0.017, -0.026),
        (0.028, -0.014),
        (0.032, 0.002),
        (0.029, 0.016),
        (0.020, 0.026),
        (0.008, 0.029),
    ]
    body = make_lathe("berry_body", profile, 24, mats["berry_skin"], rib_count=5, rib_amp=0.045)
    parts.append(body)

    # 5 arched leafy calyx sepals on top
    for i in range(5):
        ang = i * (2.0 * math.pi / 5.0) + 0.18
        lf = make_sculpted_leaf(f"berry_sepal_{i}", 0.022, 0.0075, 0.0022, 0.0045, mats["berry_leaf"])
        lf.location = (math.cos(ang) * 0.003, math.sin(ang) * 0.003, 0.027)
        lf.rotation_euler = (-0.28, 0.0, ang - math.pi / 2.0)
        parts.append(lf)

    # Curved woody stem
    stem_rings = [
        (Vector((0.0, 0.0, 0.026)), 0.0034, 0.0034, None),
        (Vector((0.002, 0.001, 0.035)), 0.0028, 0.0028, None),
        (Vector((0.006, 0.002, 0.043)), 0.0022, 0.0022, None),
    ]
    parts.append(make_lofted_tube("berry_stem", stem_rings, 10, mats["wood_dark"]))
    return join_objects("toy_berry", parts)


def apply_bite_boolean(
    target: bpy.types.Object,
    cutter: bpy.types.Object,
    inner_mat: bpy.types.Material,
) -> None:
    """Carve a crisp watertight cartoon bite out of `target` using `cutter`, painting inner faces `inner_mat`."""
    if inner_mat.name not in [m.name for m in target.data.materials]:
        target.data.materials.append(inner_mat)
    cutter.data.materials.clear()
    cutter.data.materials.append(inner_mat)
    bpy.context.view_layer.update()

    mod = target.modifiers.new("BiteBool", "BOOLEAN")
    mod.operation = "DIFFERENCE"
    mod.solver = "EXACT"
    mod.object = cutter
    bpy.ops.object.select_all(action="DESELECT")
    target.select_set(True)
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.data.objects.remove(cutter, do_unlink=True)

    # Clean up any degenerate micro-edges and triangulate n-gons from the boolean cut
    bm = bmesh.new()
    bm.from_mesh(target.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.00025)
    ngons = [f for f in bm.faces if len(f.verts) > 4]
    if ngons:
        bmesh.ops.triangulate(bm, faces=ngons)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(target.data)
    bm.free()
    target.data.update()
    set_smooth(target)


def build_berry_bites(mats: dict) -> list[bpy.types.Object]:
    """Build 2 sculpted bite-stage meshes for `toy_berry`: crisp Pixar bite scoop & final leafy nub."""
    # --- Stage 1: Half-eaten berry with crisp scalloped cartoon bite revealing juicy pink flesh ---
    s1_parts = []
    profile = [
        (0.004, -0.032),
        (0.017, -0.026),
        (0.028, -0.014),
        (0.032, 0.002),
        (0.029, 0.016),
        (0.020, 0.026),
        (0.008, 0.029),
    ]
    body = make_lathe("berry_b1_body", profile, 28, mats["berry_skin"], rib_count=5, rib_amp=0.045)

    # Smooth 3-tooth scalloped spherical bite cutter on the front-right side!
    bm_cut = bmesh.new()
    bmesh.ops.create_uvsphere(bm_cut, u_segments=24, v_segments=16, radius=0.0285)
    for v in bm_cut.verts:
        ang = math.atan2(v.co.z, v.co.y)
        scallop = 1.0 + 0.065 * math.cos(ang * 3.0)
        v.co = Vector((v.co.x * 1.10 * scallop, v.co.y * 0.96 * scallop, v.co.z * 0.92 * scallop))
    bmesh.ops.translate(bm_cut, vec=(0.023, -0.018, -0.004), verts=bm_cut.verts)
    cutter = new_mesh_obj("berry_b1_cutter", bm_cut, mats["berry_flesh"])
    apply_bite_boolean(body, cutter, mats["berry_flesh"])
    s1_parts.append(body)

    for i in range(5):
        ang = i * (2.0 * math.pi / 5.0) + 0.18
        lf = make_sculpted_leaf(f"berry_b1_sep_{i}", 0.022, 0.0075, 0.0022, 0.0045, mats["berry_leaf"])
        lf.location = (math.cos(ang) * 0.003, math.sin(ang) * 0.003, 0.027)
        lf.rotation_euler = (-0.28, 0.0, ang - math.pi / 2.0)
        s1_parts.append(lf)

    stem_rings = [
        (Vector((0.0, 0.0, 0.026)), 0.0034, 0.0034, None),
        (Vector((0.002, 0.001, 0.035)), 0.0028, 0.0028, None),
        (Vector((0.006, 0.002, 0.043)), 0.0022, 0.0022, None),
    ]
    s1_parts.append(make_lofted_tube("berry_b1_stem", stem_rings, 10, mats["wood_dark"]))
    bite1 = join_objects("toy_berry_bite_1", s1_parts)

    # --- Stage 2: Last juicy morsel — leafy berry crown with bitten rose-pink underside! ---
    s2_parts = []
    cap_profile = [
        (0.020, 0.011),
        (0.025, 0.016),
        (0.019, 0.026),
        (0.008, 0.029),
    ]
    cap = make_lathe(
        "berry_b2_cap",
        cap_profile,
        20,
        mats["berry_skin"],
        rib_count=5,
        rib_amp=0.05,
        cap_bottom=True,
        cap_top=True,
    )
    cap.data.materials.append(mats["berry_flesh"])
    bm2 = bmesh.new()
    bm2.from_mesh(cap.data)
    for v in bm2.verts:
        if v.co.z <= 0.012:
            if math.hypot(v.co.x, v.co.y) < 0.004:
                v.co.z = 0.014
            else:
                ang = math.atan2(v.co.y, v.co.x)
                v.co.z += 0.0022 * math.sin(ang * 4.0)
    for f in bm2.faces:
        if f.calc_center_median().z <= 0.0142:
            f.material_index = 1
    bmesh.ops.recalc_face_normals(bm2, faces=bm2.faces)
    bm2.to_mesh(cap.data)
    bm2.free()
    cap.data.update()
    s2_parts.append(cap)

    for i in range(5):
        ang = i * (2.0 * math.pi / 5.0) + 0.18
        lf = make_sculpted_leaf(f"berry_b2_sep_{i}", 0.022, 0.0075, 0.0022, 0.0045, mats["berry_leaf"])
        lf.location = (math.cos(ang) * 0.003, math.sin(ang) * 0.003, 0.027)
        lf.rotation_euler = (-0.28, 0.0, ang - math.pi / 2.0)
        s2_parts.append(lf)

    s2_parts.append(make_lofted_tube("berry_b2_stem", stem_rings, 10, mats["wood_dark"]))
    bite2 = join_objects("toy_berry_bite_2", s2_parts)
    return [bite1, bite2]


def build_biscuit(mats: dict) -> bpy.types.Object:
    parts = []
    # Smooth beveled bone-biscuit shaft
    shaft = make_beveled_box("bisc_shaft", 0.062, 0.026, 0.018, 0.0055, mats["biscuit_base"])
    parts.append(shaft)

    # 4 plump rounded bone-end knobs
    for sx in (-0.033, 0.033):
        for sy in (-0.012, 0.012):
            bm = bmesh.new()
            bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.0145)
            bmesh.ops.scale(bm, vec=(1.05, 1.0, 0.72), verts=bm.verts)
            bmesh.ops.translate(bm, vec=(sx, sy, 0.0), verts=bm.verts)
            parts.append(new_mesh_obj(f"bisc_knob_{sx}_{sy}", bm, mats["biscuit_base"]))

    # Raised embossed paw print on top & bottom for clear silhouette + AO!
    for side_z in (0.009, -0.009):
        bm_pad = bmesh.new()
        bmesh.ops.create_icosphere(bm_pad, subdivisions=2, radius=0.0068)
        bmesh.ops.scale(bm_pad, vec=(1.15, 0.92, 0.32), verts=bm_pad.verts)
        bmesh.ops.translate(bm_pad, vec=(0.0, -0.002, side_z), verts=bm_pad.verts)
        parts.append(new_mesh_obj(f"bisc_pad_{side_z}", bm_pad, mats["biscuit_crust"]))
        for tx, ty in ((-0.008, 0.0055), (0.0, 0.008), (0.008, 0.0055)):
            bm_t = bmesh.new()
            bmesh.ops.create_icosphere(bm_t, subdivisions=1, radius=0.0032)
            bmesh.ops.scale(bm_t, vec=(1.0, 1.1, 0.35), verts=bm_t.verts)
            bmesh.ops.translate(bm_t, vec=(tx, ty, side_z), verts=bm_t.verts)
            parts.append(new_mesh_obj(f"bisc_toe_{tx}_{side_z}", bm_t, mats["biscuit_crust"]))

    return join_objects("toy_biscuit", parts)


def build_biscuit_bites(mats: dict) -> list[bpy.types.Object]:
    """Build 2 sculpted crunchy bite-stage meshes for `toy_biscuit`: classic curved bite-arc & final bone stub."""

    def make_bitten_biscuit_shaft(name: str, x_min: float, x_max: float) -> bpy.types.Object:
        sx = x_max - x_min + 0.014
        cx = 0.5 * (x_min + x_max + 0.014)
        shaft = make_beveled_box(name, sx, 0.026, 0.018, 0.0048, mats["biscuit_base"], (cx, 0.0, 0.0))
        # Carve a crisp cartoon semicircular bite-arc (3 subtle tooth scallops!) out of the +X end
        bm_c = bmesh.new()
        bmesh.ops.create_cone(bm_c, cap_ends=True, cap_tris=False, segments=24, radius1=0.018, radius2=0.018, depth=0.042)
        for v in bm_c.verts:
            ang = math.atan2(v.co.y, v.co.x)
            r_sc = 1.0 + 0.08 * math.cos(ang * 5.0)
            v.co.x *= r_sc
            v.co.y *= r_sc
        bmesh.ops.translate(bm_c, vec=(x_max + 0.015, 0.0, 0.0), verts=bm_c.verts)
        cutter = new_mesh_obj(f"{name}_cut", bm_c, mats["biscuit_crumb"])
        apply_bite_boolean(shaft, cutter, mats["biscuit_crumb"])
        return shaft

    # Stage 1: Left half + half of embossed paw print + curved cartoon bite-arc!
    s1_parts = [make_bitten_biscuit_shaft("bisc_b1_shaft", -0.032, 0.008)]
    for sy in (-0.012, 0.012):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.0145)
        bmesh.ops.scale(bm, vec=(1.05, 1.0, 0.72), verts=bm.verts)
        bmesh.ops.translate(bm, vec=(-0.033, sy, 0.0), verts=bm.verts)
        s1_parts.append(new_mesh_obj(f"bisc_b1_knob_{sy}", bm, mats["biscuit_base"]))
    for side_z in (0.009, -0.009):
        bm_pad = bmesh.new()
        bmesh.ops.create_icosphere(bm_pad, subdivisions=1, radius=0.0062)
        bmesh.ops.scale(bm_pad, vec=(0.95, 0.88, 0.32), verts=bm_pad.verts)
        bmesh.ops.translate(bm_pad, vec=(-0.004, -0.002, side_z), verts=bm_pad.verts)
        s1_parts.append(new_mesh_obj(f"bisc_b1_pad_{side_z}", bm_pad, mats["biscuit_crust"]))
        bm_t = bmesh.new()
        bmesh.ops.create_icosphere(bm_t, subdivisions=1, radius=0.0032)
        bmesh.ops.scale(bm_t, vec=(1.0, 1.1, 0.35), verts=bm_t.verts)
        bmesh.ops.translate(bm_t, vec=(-0.010, 0.0055, side_z), verts=bm_t.verts)
        s1_parts.append(new_mesh_obj(f"bisc_b1_toe_{side_z}", bm_t, mats["biscuit_crust"]))
    bite1 = join_objects("toy_biscuit_bite_1", s1_parts)

    # Stage 2: Final chunky left bone-end stub with curved bite-arc!
    s2_parts = [make_bitten_biscuit_shaft("bisc_b2_shaft", -0.032, -0.014)]
    for sy in (-0.012, 0.012):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.0140)
        bmesh.ops.scale(bm, vec=(1.02, 0.98, 0.72), verts=bm.verts)
        bmesh.ops.translate(bm, vec=(-0.033, sy, 0.0), verts=bm.verts)
        s2_parts.append(new_mesh_obj(f"bisc_b2_knob_{sy}", bm, mats["biscuit_base"]))
    bite2 = join_objects("toy_biscuit_bite_2", s2_parts)
    return [bite1, bite2]


def build_pepper(mats: dict) -> bpy.types.Object:
    parts = []
    # Smooth curved tapered chili pepper (continuous lofted curve!)
    curve_specs = [
        (0.0, 0.004, 0.018, 0.014, 0.014),
        (0.012, 0.002, 0.015, 0.018, 0.0175),
        (0.028, 0.000, 0.008, 0.0165, 0.016),
        (0.044, -0.002, -0.002, 0.0135, 0.013),
        (0.058, -0.003, -0.015, 0.0095, 0.0095),
        (0.068, -0.004, -0.028, 0.0055, 0.0055),
        (0.072, -0.004, -0.038, 0.0020, 0.0020),
    ]
    rings = [(Vector((x - 0.032, y, z)), rx, ry, None) for x, y, z, rx, ry in curve_specs]
    parts.append(make_lofted_tube("pepper_body", rings, 18, mats["pepper_skin"], rib_count=3, rib_amp=0.04))

    # Scalloped green calyx cap
    calyx_rings = [
        (Vector((-0.037, 0.004, 0.020)), 0.0085, 0.0085, None),
        (Vector((-0.030, 0.004, 0.018)), 0.0152, 0.0152, None),
    ]
    parts.append(make_lofted_tube("pepper_calyx", calyx_rings, 14, mats["berry_leaf"], rib_count=5, rib_amp=0.14))

    # Curved green stem
    stem_rings = [
        (Vector((-0.036, 0.004, 0.020)), 0.0036, 0.0036, None),
        (Vector((-0.046, 0.004, 0.027)), 0.0028, 0.0028, None),
        (Vector((-0.052, 0.004, 0.035)), 0.0022, 0.0022, None),
    ]
    parts.append(make_lofted_tube("pepper_stem", stem_rings, 10, mats["berry_leaf"]))
    return join_objects("toy_pepper", parts)


def build_pepper_bite(mats: dict) -> bpy.types.Object:
    """Build 1 cheeky bite-stage for `toy_pepper`: fiery tip chomped off exposing bright orange core & seeds!"""
    parts = []
    # Upper 60% of the curved chili pepper up to the bitten tip
    curve_specs = [
        (0.0, 0.004, 0.018, 0.014, 0.014),
        (0.012, 0.002, 0.015, 0.018, 0.0175),
        (0.028, 0.000, 0.008, 0.0165, 0.016),
        (0.042, -0.002, -0.001, 0.0138, 0.0132),
    ]
    rings = [(Vector((x - 0.032, y, z)), rx, ry, None) for x, y, z, rx, ry in curve_specs]
    body = make_lofted_tube("pepper_b1_body", rings, 18, mats["pepper_skin"], cap_end=False, rib_count=3, rib_amp=0.04)
    parts.append(body)

    # Exposed fiery-orange inner chili cut face + 4 glowing yellow seeds!
    cut_pos = Vector((0.010, -0.002, -0.001))
    bm_cap = bmesh.new()
    bmesh.ops.create_icosphere(bm_cap, subdivisions=2, radius=0.0132)
    bmesh.ops.scale(bm_cap, vec=(0.38, 0.96, 0.96), verts=bm_cap.verts)
    bmesh.ops.rotate(bm_cap, matrix=Euler((0.0, 0.52, 0.0), "XYZ").to_matrix(), verts=bm_cap.verts)
    bmesh.ops.translate(bm_cap, vec=cut_pos, verts=bm_cap.verts)
    parts.append(new_mesh_obj("pepper_b1_core", bm_cap, mats["pepper_inside"]))

    seed_offsets = [
        (0.004, 0.0045, 0.003),
        (0.004, -0.0045, 0.002),
        (0.003, 0.0022, -0.0045),
        (0.003, -0.0030, -0.0040),
    ]
    for idx, off in enumerate(seed_offsets):
        bm_s = bmesh.new()
        bmesh.ops.create_icosphere(bm_s, subdivisions=1, radius=0.0026)
        bmesh.ops.scale(bm_s, vec=(0.75, 1.0, 1.15), verts=bm_s.verts)
        bmesh.ops.translate(bm_s, vec=cut_pos + Vector(off), verts=bm_s.verts)
        parts.append(new_mesh_obj(f"pepper_b1_seed_{idx}", bm_s, mats["gold_glow"]))

    # Scalloped green calyx cap + curved stem
    calyx_rings = [
        (Vector((-0.037, 0.004, 0.020)), 0.0085, 0.0085, None),
        (Vector((-0.030, 0.004, 0.018)), 0.0152, 0.0152, None),
    ]
    parts.append(make_lofted_tube("pepper_b1_calyx", calyx_rings, 14, mats["berry_leaf"], rib_count=5, rib_amp=0.14))
    stem_rings = [
        (Vector((-0.036, 0.004, 0.020)), 0.0036, 0.0036, None),
        (Vector((-0.046, 0.004, 0.027)), 0.0028, 0.0028, None),
        (Vector((-0.052, 0.004, 0.035)), 0.0022, 0.0022, None),
    ]
    parts.append(make_lofted_tube("pepper_b1_stem", stem_rings, 10, mats["berry_leaf"]))
    return join_objects("toy_pepper_bite_1", parts)


def build_ball(mat_teal: bpy.types.Material, mat_gold: bpy.types.Material) -> bpy.types.Object:
    """Keep mat_ball_teal and mat_ball_gold distinct for Lv 7 Musical Rainbow Fetch Ball!"""
    r = 0.048
    parts = []
    # Main sculpted sphere with subtle stitched seam groove
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=28, v_segments=18, radius=r)
    for v in bm.verts:
        # Subtle recessed equatorial channel where gold band sits
        if abs(v.co.z) < 0.0055:
            v.co.x *= 0.985
            v.co.y *= 0.985
    core = new_mesh_obj("ball_core", bm, mat_teal)
    parts.append(core)

    # Raised glowing golden equatorial belt + polar star medallions
    belt = make_torus_sculpt("ball_belt", r * 0.975, 0.0062, 32, 12, mat_gold)
    parts.append(belt)

    for sign in (1.0, -1.0):
        star = make_five_point_star(f"ball_star_{sign}", 0.017, 0.008, 0.0045, mat_gold)
        star.location = (0.0, 0.0, sign * (r - 0.001))
        if sign < 0:
            star.rotation_euler = (math.pi, 0.0, 0.0)
        parts.append(star)

    ball = join_objects("toy_ball", parts)
    smart_unwrap_objects([ball], island_margin=0.02)
    return ball


def build_firefly(mats: dict) -> tuple[bpy.types.Object, list[bpy.types.Object]]:
    """Build parent `toy_firefly` with separate `firefly_body`, `firefly_wing_L`, `firefly_wing_R`."""
    parent = bpy.data.objects.new("toy_firefly", None)
    bpy.context.collection.objects.link(parent)

    body_parts = []
    # Cute head + thorax
    bm_head = bmesh.new()
    bmesh.ops.create_icosphere(bm_head, subdivisions=2, radius=0.0085)
    bmesh.ops.translate(bm_head, vec=(0.0, -0.017, 0.003), verts=bm_head.verts)
    body_parts.append(new_mesh_obj("ff_head", bm_head, mats["firefly_shell"]))

    for sx in (-0.0055, 0.0055):
        bm_eye = bmesh.new()
        bmesh.ops.create_icosphere(bm_eye, subdivisions=1, radius=0.0032)
        bmesh.ops.translate(bm_eye, vec=(sx, -0.023, 0.005), verts=bm_eye.verts)
        body_parts.append(new_mesh_obj(f"ff_eye_{sx}", bm_eye, mats["coal_glossy"]))
        ant_rings = [
            (Vector((sx * 0.55, -0.022, 0.008)), 0.0012, 0.0012, None),
            (Vector((sx * 1.15, -0.028, 0.015)), 0.0009, 0.0009, None),
            (Vector((sx * 1.55, -0.032, 0.019)), 0.0015, 0.0015, None),
        ]
        body_parts.append(make_lofted_tube(f"ff_ant_{sx}", ant_rings, 6, mats["firefly_shell"]))

    bm_thorax = bmesh.new()
    bmesh.ops.create_icosphere(bm_thorax, subdivisions=2, radius=0.0105)
    bmesh.ops.scale(bm_thorax, vec=(0.95, 1.1, 0.85), verts=bm_thorax.verts)
    bmesh.ops.translate(bm_thorax, vec=(0.0, -0.005, 0.002), verts=bm_thorax.verts)
    body_parts.append(new_mesh_obj("ff_thorax", bm_thorax, mats["firefly_shell"]))

    # Glowing segmented lantern abdomen
    abd_rings = [
        (Vector((0.0, 0.003, 0.001)), 0.0095, 0.0088, None),
        (Vector((0.0, 0.012, 0.000)), 0.0145, 0.0135, None),
        (Vector((0.0, 0.022, -0.001)), 0.0148, 0.0138, None),
        (Vector((0.0, 0.031, -0.002)), 0.0105, 0.0098, None),
        (Vector((0.0, 0.037, -0.002)), 0.0032, 0.0030, None),
    ]
    body_parts.append(make_lofted_tube("ff_lantern", abd_rings, 18, mats["firefly_glow"]))
    body = join_objects("firefly_body", body_parts)
    body.parent = parent

    # Independent sculpted curved wings pivoted at shoulder root!
    wings = []
    for side, sgn in (("L", -1.0), ("R", 1.0)):
        wing = make_sculpted_leaf(f"firefly_wing_{side}", 0.032, 0.0115, 0.0016, 0.0032, mats["firefly_wing"])
        # Rotate leaf geometry into wing sweep (+X / -X and slightly backward +Y) while keeping pivot at root (0,0,0)!
        rot = Euler((0.18, 0.0, sgn * (-math.pi * 0.42)), "XYZ").to_matrix().to_4x4()
        wing.data.transform(rot)
        wing.data.update()
        wing.location = (sgn * 0.006, -0.003, 0.008)
        wing.parent = parent
        wings.append(wing)

    return parent, [body, *wings]


def build_fish(mats: dict) -> bpy.types.Object:
    parts = []
    # Streamlined lofted coastal fish body (nose at -Y, tail at +Y)
    body_specs = [
        (-0.048, 0.001, 0.0028, 0.0040),
        (-0.038, 0.001, 0.0095, 0.0135),
        (-0.020, 0.0015, 0.0148, 0.0215),
        (0.000, 0.001, 0.0142, 0.0205),
        (0.020, 0.000, 0.0095, 0.0135),
        (0.034, 0.000, 0.0045, 0.0068),
        (0.040, 0.000, 0.0028, 0.0045),
    ]
    rings = [(Vector((0.0, y, z)), rx, rz, Vector((0.0, 1.0, 0.0))) for y, z, rx, rz in body_specs]
    parts.append(make_lofted_tube("fish_body", rings, 20, mats["fish_scales"]))

    # Forked sculpted tail fin (upper & lower lobes)
    for lobe_name, tilt_x, z_off in (("up", 0.42, 0.004), ("dn", -0.42, -0.004)):
        fin = make_sculpted_leaf(f"fish_tail_{lobe_name}", 0.026, 0.0095, 0.0022, 0.002, mats["fish_fin"])
        fin.location = (0.0, 0.036, z_off)
        fin.rotation_euler = (tilt_x, math.pi / 2.0, 0.0)
        parts.append(fin)

    # Dorsal fin
    dorsal = make_sculpted_leaf("fish_dorsal", 0.028, 0.010, 0.0022, 0.002, mats["fish_fin"])
    dorsal.location = (0.0, -0.010, 0.019)
    dorsal.rotation_euler = (0.52, math.pi / 2.0, 0.0)
    parts.append(dorsal)

    # Pectoral side fins
    for sx in (-1.0, 1.0):
        pec = make_sculpted_leaf(f"fish_pec_{sx}", 0.017, 0.0065, 0.0018, 0.002, mats["fish_fin"])
        pec.location = (sx * 0.012, -0.016, -0.006)
        pec.rotation_euler = (-0.28, sx * 0.55, sx * -0.45)
        parts.append(pec)

        # Glossy fish eyes with golden ring
        bm_ring = bmesh.new()
        bmesh.ops.create_icosphere(bm_ring, subdivisions=1, radius=0.0044)
        bmesh.ops.scale(bm_ring, vec=(0.55, 1.0, 1.0), verts=bm_ring.verts)
        bmesh.ops.translate(bm_ring, vec=(sx * 0.0096, -0.031, 0.0045), verts=bm_ring.verts)
        parts.append(new_mesh_obj(f"fish_eye_ring_{sx}", bm_ring, mats["gold_metal"]))

        bm_p = bmesh.new()
        bmesh.ops.create_icosphere(bm_p, subdivisions=1, radius=0.0028)
        bmesh.ops.scale(bm_p, vec=(0.6, 1.0, 1.0), verts=bm_p.verts)
        bmesh.ops.translate(bm_p, vec=(sx * 0.0112, -0.0315, 0.0048), verts=bm_p.verts)
        parts.append(new_mesh_obj(f"fish_eye_p_{sx}", bm_p, mats["coal_glossy"]))

    return join_objects("toy_fish", parts)


def build_fish_bite(mats: dict) -> bpy.types.Object:
    """Build 1 sculpted bite-stage for `toy_fish`: rear silvery tail-half with salmon fillet bite face!"""
    parts = []
    # Rear half of streamlined fish body (y = -0.002 .. +0.040)
    body_specs = [
        (-0.002, 0.001, 0.0138, 0.0198),
        (0.010, 0.0005, 0.0122, 0.0172),
        (0.022, 0.000, 0.0088, 0.0126),
        (0.034, 0.000, 0.0045, 0.0068),
        (0.040, 0.000, 0.0028, 0.0045),
    ]
    rings = [(Vector((0.0, y, z)), rx, rz, Vector((0.0, 1.0, 0.0))) for y, z, rx, rz in body_specs]
    parts.append(make_lofted_tube("fish_b1_body", rings, 18, mats["fish_scales"], cap_start=False))

    # Bright salmon-pink bitten fillet face at front cut (slight overlap seals rim seamlessly!)
    bm_cut = bmesh.new()
    bmesh.ops.create_icosphere(bm_cut, subdivisions=2, radius=1.0)
    for v in bm_cut.verts:
        v.co = Vector((v.co.x * 0.0144, v.co.y * 0.0046 - 0.0018, v.co.z * 0.0206 + 0.001))
    parts.append(new_mesh_obj("fish_b1_fillet", bm_cut, mats["fish_fillet"]))

    # Forked sculpted tail fin (still wiggles hilariously!)
    for lobe_name, tilt_x, z_off in (("up", 0.42, 0.004), ("dn", -0.42, -0.004)):
        fin = make_sculpted_leaf(f"fish_b1_tail_{lobe_name}", 0.026, 0.0095, 0.0022, 0.002, mats["fish_fin"])
        fin.location = (0.0, 0.036, z_off)
        fin.rotation_euler = (tilt_x, math.pi / 2.0, 0.0)
        parts.append(fin)

    return join_objects("toy_fish_bite_1", parts)


def build_amber(mats: dict) -> bpy.types.Object:
    """Faceted beveled prehistoric amber gemstone with crisp bevel highlights."""
    bm = bmesh.new()
    # Hexagonal bipyramid gemstone profile with flat girdle
    profile = [
        (0.002, -0.036),
        (0.025, -0.016),
        (0.031, -0.002),
        (0.029, 0.010),
        (0.018, 0.028),
        (0.002, 0.036),
    ]
    segs = 7
    rings = []
    for idx, (r, z) in enumerate(profile):
        twist = 0.24 if idx in (2, 3) else 0.0
        ring = []
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs + twist
            asym = 1.0 + 0.08 * math.sin(ang * 2.0 + 0.6)
            ring.append(bm.verts.new((math.cos(ang) * r * asym, math.sin(ang) * r * asym, z)))
        rings.append(ring)

    for i in range(len(rings) - 1):
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((rings[i][s], rings[i][sn], rings[i + 1][sn], rings[i + 1][s]))
    # Cap poles
    c0 = bm.verts.new((0.0, 0.0, -0.037))
    c1 = bm.verts.new((0.0, 0.0, 0.037))
    for s in range(segs):
        sn = (s + 1) % segs
        bm.faces.new((c0, rings[0][sn], rings[0][s]))
        bm.faces.new((c1, rings[-1][s], rings[-1][sn]))

    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.0018, segments=1, affect="EDGES")
    obj = new_mesh_obj("toy_amber", bm, mats["amber_gem"])
    set_flat(obj)
    return obj


def build_fern(mats: dict) -> bpy.types.Object:
    parts = []
    # Arched central rachis stem
    stem_rings = [
        (Vector((0.0, -0.044, -0.004)), 0.0026, 0.0024, None),
        (Vector((0.0, -0.018, 0.002)), 0.0022, 0.0020, None),
        (Vector((0.0, 0.012, 0.004)), 0.0018, 0.0016, None),
        (Vector((0.0, 0.040, -0.002)), 0.0012, 0.0011, None),
    ]
    parts.append(make_lofted_tube("fern_stem", stem_rings, 8, mats["fern_stem"]))

    # 6 pairs of sculpted thick arched pinnae leaflets
    for i in range(6):
        t = i / 5.0
        y_pos = -0.032 + t * 0.064
        z_pos = math.sin(t * math.pi) * 0.0045
        size = 0.032 * (1.0 - 0.58 * abs(t - 0.34))
        for sgn in (-1.0, 1.0):
            lf = make_sculpted_leaf(f"fern_lf_{i}_{sgn}", size, size * 0.28, 0.0022, 0.0032, mats["fern_leaf"])
            lf.location = (sgn * 0.0015, y_pos, z_pos)
            lf.rotation_euler = (-0.08, sgn * 0.14, sgn * (-math.pi * 0.36 - t * 0.18))
            parts.append(lf)

    tip = make_sculpted_leaf("fern_tip", 0.020, 0.006, 0.0020, 0.002, mats["fern_leaf"])
    tip.location = (0.0, 0.036, -0.001)
    tip.rotation_euler = (-0.18, 0.0, 0.0)
    parts.append(tip)
    return join_objects("toy_fern", parts)


def build_fern_bites(mats: dict) -> list[bpy.types.Object]:
    """Build 2 sculpted bite-stage meshes for `toy_fern`: half-munched frond & bare stem + 1 leaflet!"""
    # Stage 1: Half-eaten fern (3 lower leaflet pairs remaining + chomped stem)
    s1_parts = []
    s1_stem = [
        (Vector((0.0, -0.044, -0.004)), 0.0026, 0.0024, None),
        (Vector((0.0, -0.018, 0.002)), 0.0022, 0.0020, None),
        (Vector((0.0, 0.008, 0.003)), 0.0019, 0.0017, None),
    ]
    s1_parts.append(make_lofted_tube("fern_b1_stem", s1_stem, 8, mats["fern_stem"]))
    for i in range(3):
        t = i / 5.0
        y_pos = -0.032 + t * 0.064
        z_pos = math.sin(t * math.pi) * 0.0045
        size = 0.032 * (1.0 - 0.58 * abs(t - 0.34))
        for sgn in (-1.0, 1.0):
            lf = make_sculpted_leaf(f"fern_b1_lf_{i}_{sgn}", size, size * 0.28, 0.0022, 0.0032, mats["fern_leaf"])
            lf.location = (sgn * 0.0015, y_pos, z_pos)
            lf.rotation_euler = (-0.08, sgn * 0.14, sgn * (-math.pi * 0.36 - t * 0.18))
            s1_parts.append(lf)
    bite1 = join_objects("toy_fern_bite_1", s1_parts)

    # Stage 2: Almost bare stem with 1 cheeky lone leaflet left!
    s2_parts = []
    s2_stem = [
        (Vector((0.0, -0.044, -0.004)), 0.0026, 0.0024, None),
        (Vector((0.0, -0.024, 0.001)), 0.0022, 0.0020, None),
        (Vector((0.0, -0.008, 0.002)), 0.0019, 0.0017, None),
    ]
    s2_parts.append(make_lofted_tube("fern_b2_stem", s2_stem, 8, mats["fern_stem"]))
    lone = make_sculpted_leaf("fern_b2_lone", 0.025, 0.0072, 0.0022, 0.0032, mats["fern_leaf"])
    lone.location = (0.0015, -0.028, 0.0005)
    lone.rotation_euler = (-0.08, 0.14, -math.pi * 0.36)
    s2_parts.append(lone)
    bite2 = join_objects("toy_fern_bite_2", s2_parts)
    return [bite1, bite2]


def build_melon(mats: dict) -> bpy.types.Object:
    parts = []
    # Ribbed prehistoric bowling watermelon (r = 0.068 m matches MELON_RADIUS!)
    r = 0.068
    profile = []
    steps = 15
    for i in range(steps):
        th = -math.pi / 2.0 + math.pi * (i / (steps - 1))
        rad = max(0.002, math.cos(th) * r * 1.02)
        z = math.sin(th) * r * 0.96
        profile.append((rad, z))
    parts.append(make_lathe("melon_body", profile, 32, mats["melon_rind"], rib_count=10, rib_amp=0.024))

    # Curly woody vine stem on top
    stem_rings = [
        (Vector((0.0, 0.0, r * 0.93)), 0.0065, 0.0065, None),
        (Vector((0.003, 0.002, r * 1.04)), 0.0048, 0.0048, None),
        (Vector((0.011, 0.005, r * 1.11)), 0.0038, 0.0038, None),
        (Vector((0.018, 0.001, r * 1.08)), 0.0030, 0.0030, None),
    ]
    parts.append(make_lofted_tube("melon_stem", stem_rings, 10, mats["wood_dark"]))
    return join_objects("toy_melon", parts)


def build_snowball(mats: dict) -> bpy.types.Object:
    return make_organic_snow_ball("toy_snowball", 0.044, mats["snow_packed"], subdiv=3, lump_amp=0.075, seed_offset=1.2)


def build_xylophone(
    mats: dict,
    bar_mats: list[bpy.types.Material],
) -> tuple[bpy.types.Object, bpy.types.Object, list[bpy.types.Object]]:
    """Build `toy_xylophone` parent with Cycles-baked `xylo_frame` and 6 bar meshes `xylo_bar_0..5`.

    Mounting brass rivets live directly on each bar mesh (not the static frame) so when
    `toys.ts` bounces and scales struck bars, pins move cleanly with the bar (zero clipping!).
    """
    parent = bpy.data.objects.new("toy_xylophone", None)
    bpy.context.collection.objects.link(parent)

    frame_parts = []
    # 2 angled carved wooden side rails + soft felt cushion strips + rounded end braces
    for side_y, r_angle in ((-0.056, -0.075), (0.056, 0.075)):
        rail = make_beveled_box(f"xylo_rail_{side_y}", 0.258, 0.019, 0.022, 0.0035, mats["wood_oak"], (0.0, side_y, 0.011))
        rail.rotation_euler = (0.0, 0.0, r_angle)
        frame_parts.append(rail)

        felt = make_beveled_box(f"xylo_felt_{side_y}", 0.246, 0.009, 0.005, 0.0015, mats["felt_cream"], (0.0, side_y, 0.0235))
        felt.rotation_euler = (0.0, 0.0, r_angle)
        frame_parts.append(felt)

    # Front/back cross-braces
    for sx, span_y in ((-0.122, 0.140), (0.122, 0.106)):
        brace = make_beveled_box(f"xylo_brace_{sx}", 0.018, span_y, 0.018, 0.0035, mats["wood_dark"], (sx, 0.0, 0.009))
        frame_parts.append(brace)

    # 4 cute rubberized feet underneath
    for sx, sy in ((-0.115, -0.064), (-0.115, 0.064), (0.115, -0.048), (0.115, 0.048)):
        bm_f = bmesh.new()
        bmesh.ops.create_cone(bm_f, cap_ends=True, cap_tris=False, segments=12, radius1=0.009, radius2=0.008, depth=0.006)
        bmesh.ops.translate(bm_f, vec=(sx, sy, 0.003), verts=bm_f.verts)
        frame_parts.append(new_mesh_obj(f"xylo_foot_{sx}_{sy}", bm_f, mats["wood_dark"]))

    frame = join_objects("xylo_frame", frame_parts)
    frame.parent = parent

    # 6 beveled pentatonic rainbow bars with integrated recessed dome rivets!
    bar_objs: list[bpy.types.Object] = []
    for i in range(6):
        x = -0.10 + i * 0.040
        length = 0.146 - i * 0.0095
        bar_parts = []
        bar = make_beveled_box(f"xylo_bar_core_{i}", 0.031, length, 0.011, 0.0026, bar_mats[i])
        bar_parts.append(bar)
        # Integrated dome caps on bar (same bar material -> 1 primitive per bar, zero static-pin clipping!)
        for pin_y in (-length * 0.34, length * 0.34):
            bm_p = bmesh.new()
            bmesh.ops.create_icosphere(bm_p, subdivisions=1, radius=0.0036)
            bmesh.ops.scale(bm_p, vec=(1.0, 1.0, 0.45), verts=bm_p.verts)
            bmesh.ops.translate(bm_p, vec=(0.0, pin_y, 0.0058), verts=bm_p.verts)
            bar_parts.append(new_mesh_obj(f"xylo_riv_{i}_{pin_y}", bm_p, bar_mats[i]))
        b_obj = join_objects(f"xylo_bar_{i}", bar_parts)
        b_obj.location = (x, 0.0, 0.0315)
        b_obj.parent = parent
        smart_unwrap_objects([b_obj], island_margin=0.02)
        bar_objs.append(b_obj)

    return parent, frame, bar_objs


def build_leaf_branch(mats: dict) -> bpy.types.Object:
    parts = []
    # Main curved woody twig
    main_rings = [
        (Vector((0.0, -0.058, -0.004)), 0.0052, 0.0048, None),
        (Vector((0.002, -0.025, 0.001)), 0.0044, 0.0040, None),
        (Vector((-0.001, 0.012, 0.005)), 0.0036, 0.0032, None),
        (Vector((0.002, 0.048, 0.002)), 0.0024, 0.0022, None),
        (Vector((0.004, 0.068, -0.002)), 0.0014, 0.0014, None),
    ]
    parts.append(make_lofted_tube("branch_main", main_rings, 10, mats["wood_dark"]))

    # Side fork twig
    fork_rings = [
        (Vector((0.001, -0.006, 0.003)), 0.0034, 0.0030, None),
        (Vector((0.018, 0.012, 0.007)), 0.0025, 0.0023, None),
        (Vector((0.032, 0.028, 0.005)), 0.0016, 0.0015, None),
    ]
    parts.append(make_lofted_tube("branch_fork", fork_rings, 8, mats["wood_dark"]))

    # 7 sculpted sunlit canopy leaves
    leaf_specs = [
        ((-0.002, -0.020, 0.002), (-0.12, 0.16, 1.05), 0.044, 0.019, mats["canopy_leaf"]),
        ((0.003, -0.012, 0.002), (-0.10, -0.18, -0.95), 0.042, 0.018, mats["fern_leaf"]),
        ((-0.001, 0.014, 0.006), (-0.08, 0.14, 0.88), 0.046, 0.020, mats["canopy_leaf"]),
        ((0.020, 0.014, 0.007), (-0.14, -0.12, -0.62), 0.040, 0.018, mats["fern_leaf"]),
        ((0.031, 0.028, 0.005), (-0.18, -0.08, -0.35), 0.036, 0.016, mats["canopy_leaf"]),
        ((0.001, 0.042, 0.003), (-0.12, 0.15, 0.65), 0.038, 0.017, mats["fern_leaf"]),
        ((0.004, 0.064, -0.001), (-0.18, 0.0, -0.08), 0.038, 0.017, mats["canopy_leaf"]),
    ]
    for idx, (loc, rot, ln, wd, m) in enumerate(leaf_specs):
        lf = make_sculpted_leaf(f"branch_lf_{idx}", ln, wd, 0.0028, 0.005, m)
        lf.location = loc
        lf.rotation_euler = rot
        parts.append(lf)

    # Tiny bright blossom bud for extra kid appeal
    bm_bud = bmesh.new()
    bmesh.ops.create_icosphere(bm_bud, subdivisions=2, radius=0.0075)
    bmesh.ops.translate(bm_bud, vec=(0.012, 0.006, 0.010), verts=bm_bud.verts)
    parts.append(new_mesh_obj("branch_bud", bm_bud, mats["flower_pink"]))
    return join_objects("toy_leaf_branch", parts)


def build_leaf_branch_bites(mats: dict) -> list[bpy.types.Object]:
    """Build 2 sculpted bite-stage meshes for `toy_leaf_branch`: half-stripped & bare twig + 1 leaf!"""
    main_rings = [
        (Vector((0.0, -0.058, -0.004)), 0.0052, 0.0048, None),
        (Vector((0.002, -0.025, 0.001)), 0.0044, 0.0040, None),
        (Vector((-0.001, 0.012, 0.005)), 0.0036, 0.0032, None),
        (Vector((0.002, 0.048, 0.002)), 0.0024, 0.0022, None),
        (Vector((0.004, 0.064, -0.002)), 0.0015, 0.0015, None),
    ]
    fork_rings = [
        (Vector((0.001, -0.006, 0.003)), 0.0034, 0.0030, None),
        (Vector((0.018, 0.012, 0.007)), 0.0025, 0.0023, None),
        (Vector((0.030, 0.026, 0.005)), 0.0016, 0.0015, None),
    ]

    # Stage 1: Half-stripped branch (top 4 canopy leaves munched off, 3 lower leaves + pink bud remain!)
    s1_parts = [
        make_lofted_tube("br_b1_main", main_rings, 10, mats["wood_dark"]),
        make_lofted_tube("br_b1_fork", fork_rings, 8, mats["wood_dark"]),
    ]
    s1_leaves = [
        ((-0.002, -0.020, 0.002), (-0.12, 0.16, 1.05), 0.044, 0.019, mats["canopy_leaf"]),
        ((0.003, -0.012, 0.002), (-0.10, -0.18, -0.95), 0.042, 0.018, mats["fern_leaf"]),
        ((0.020, 0.014, 0.007), (-0.14, -0.12, -0.62), 0.040, 0.018, mats["fern_leaf"]),
    ]
    for idx, (loc, rot, ln, wd, m) in enumerate(s1_leaves):
        lf = make_sculpted_leaf(f"br_b1_lf_{idx}", ln, wd, 0.0028, 0.005, m)
        lf.location = loc
        lf.rotation_euler = rot
        s1_parts.append(lf)
    bm_bud = bmesh.new()
    bmesh.ops.create_icosphere(bm_bud, subdivisions=2, radius=0.0075)
    bmesh.ops.translate(bm_bud, vec=(0.012, 0.006, 0.010), verts=bm_bud.verts)
    s1_parts.append(new_mesh_obj("br_b1_bud", bm_bud, mats["flower_pink"]))
    bite1 = join_objects("toy_leaf_branch_bite_1", s1_parts)

    # Stage 2: Comedic almost-bare woody twig with 1 lone fluttering leaf left!
    s2_parts = [
        make_lofted_tube("br_b2_main", main_rings[:4], 8, mats["wood_dark"]),
        make_lofted_tube("br_b2_fork", fork_rings, 6, mats["wood_dark"]),
    ]
    lone_lf = make_sculpted_leaf("br_b2_lone", 0.036, 0.016, 0.0026, 0.0045, mats["canopy_leaf"])
    lone_lf.location = (-0.002, -0.020, 0.002)
    lone_lf.rotation_euler = (-0.12, 0.16, 1.05)
    s2_parts.append(lone_lf)
    bite2 = join_objects("toy_leaf_branch_bite_2", s2_parts)
    return [bite1, bite2]


def make_cupped_blossom(
    prefix: str,
    petal_mat: bpy.types.Material,
    center_mat: bpy.types.Material,
    petal_len: float = 0.017,
    petal_w: float = 0.0075,
    petal_count: int = 5,
    loc: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> list[bpy.types.Object]:
    out = []
    rot_m = Euler(rot, "XYZ").to_matrix().to_4x4()
    origin = Vector(loc)

    bm_c = bmesh.new()
    bmesh.ops.create_icosphere(bm_c, subdivisions=1, radius=petal_len * 0.30)
    bmesh.ops.scale(bm_c, vec=(1.0, 1.0, 0.58), verts=bm_c.verts)
    bmesh.ops.transform(bm_c, matrix=Matrix.Translation(origin) @ rot_m, verts=bm_c.verts)
    out.append(new_mesh_obj(f"{prefix}_ctr", bm_c, center_mat))

    for p in range(petal_count):
        ang = p * (2.0 * math.pi / petal_count)
        pet = make_sculpted_leaf(f"{prefix}_pet_{p}", petal_len, petal_w, 0.0022, 0.0034, petal_mat)
        local_m = Euler((0.28, 0.0, ang), "XYZ").to_matrix().to_4x4()
        pet.data.transform(Matrix.Translation(origin) @ rot_m @ local_m)
        pet.data.update()
        out.append(pet)
    return out


def build_flower_ring(mats: dict) -> bpy.types.Object:
    """Woven vine ring (R=0.072 m, horizontal in Blender XY -> horizontal in glTF XZ) with 6 pastel blossoms."""
    parts = []
    vine = make_torus_sculpt("ring_vine", 0.072, 0.0112, 36, 12, mats["fern_stem"], twist_freq=10, twist_amp=0.14)
    parts.append(vine)

    flower_mats = [mats["flower_pink"], mats["flower_gold"], mats["flower_blue"], mats["flower_peach"]]
    for i in range(6):
        ang = i * (math.pi / 3.0)
        cx, cy = math.cos(ang) * 0.075, math.sin(ang) * 0.075
        out_tilt = Euler((0.25 * math.sin(ang), -0.25 * math.cos(ang), ang), "XYZ")
        parts.extend(
            make_cupped_blossom(
                f"ring_fl_{i}",
                flower_mats[i % len(flower_mats)],
                mats["flower_gold"],
                petal_len=0.016,
                petal_w=0.0068,
                petal_count=5,
                loc=(cx, cy, 0.009),
                rot=(out_tilt.x, out_tilt.y, out_tilt.z),
            )
        )
        # Small paired leaves flanking each blossom
        for side in (-1.0, 1.0):
            lf = make_sculpted_leaf(f"ring_lf_{i}_{side}", 0.022, 0.0075, 0.0022, 0.003, mats["canopy_leaf"])
            lf.location = (math.cos(ang + side * 0.22) * 0.073, math.sin(ang + side * 0.22) * 0.073, 0.004)
            lf.rotation_euler = (0.12, 0.0, ang + side * 0.65)
            parts.append(lf)

    return join_objects("toy_flower_ring", parts)


# ---------------------------------------------------------------------------
# 10 New Sculpted Hero Props (Replacing Crude Three.js Primitives!)
# ---------------------------------------------------------------------------


def build_bowling_pin(mats: dict) -> bpy.types.Object:
    """Carved prehistoric wooden totem bowling pin (height = 0.145 m, centered at Z=0)."""
    parts = []
    # Classic friendly bowling pin silhouette from z=-0.0725 to z=+0.0725
    profile = [
        (0.032, -0.0725),
        (0.037, -0.064),
        (0.043, -0.038),
        (0.041, -0.010),
        (0.031, 0.014),
        (0.021, 0.032),
        (0.020, 0.044),
        (0.027, 0.056),
        (0.025, 0.066),
        (0.013, 0.0725),
    ]
    parts.append(make_lathe("pin_body", profile, 24, mats["wood_oak"], rib_count=8, rib_amp=0.014))

    # 2 painted prehistoric coral & gold neck bands
    parts.append(make_torus_sculpt("pin_stripe_1", 0.0212, 0.0038, 22, 10, mats["scarf_red"]))
    parts[-1].location = (0.0, 0.0, 0.036)
    parts.append(make_torus_sculpt("pin_stripe_2", 0.0235, 0.0032, 22, 10, mats["gold_metal"]))
    parts[-1].location = (0.0, 0.0, 0.026)

    # Carved decorative belly emblem (dino paw medallion facing -Y)
    bm_m = bmesh.new()
    bmesh.ops.create_icosphere(bm_m, subdivisions=2, radius=0.014)
    bmesh.ops.scale(bm_m, vec=(1.0, 0.35, 1.0), verts=bm_m.verts)
    bmesh.ops.translate(bm_m, vec=(0.0, -0.0415, -0.024), verts=bm_m.verts)
    parts.append(new_mesh_obj("pin_badge", bm_m, mats["scarf_red"]))

    return join_objects("toy_bowling_pin", parts)


def build_gift_star_pebble(mats: dict) -> bpy.types.Object:
    """Rex Welcome Gift: polished starry amber river pebble with embossed golden star."""
    parts = []
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.030)
    for v in bm.verts:
        p = v.co
        v.co = Vector((p.x * 1.12, p.y * 0.72, p.z * 1.02))
    parts.append(new_mesh_obj("pebble_body", bm, mats["amber_gem"]))

    for sy in (-0.020, 0.020):
        st = make_five_point_star(f"pebble_star_{sy}", 0.019, 0.0085, 0.005, mats["gold_glow"])
        st.rotation_euler = (math.pi / 2.0, 0.0, 0.0)
        st.location = (0.0, sy, 0.0)
        parts.append(st)

    return join_objects("gift_star_pebble", parts)


def build_gift_meadow_blossom(mats: dict) -> bpy.types.Object:
    """Trike Welcome Gift: lush cupped coral-rose prehistoric wildflower blossom."""
    parts = []
    # Outer 6 coral petals + inner 5 peach petals + glowing golden stamen dome
    parts.extend(
        make_cupped_blossom(
            "gmb_outer",
            mats["flower_pink"],
            mats["gold_glow"],
            petal_len=0.032,
            petal_w=0.0135,
            petal_count=6,
            loc=(0.0, 0.0, 0.0),
            rot=(0.15, 0.0, 0.0),
        )
    )
    parts.extend(
        make_cupped_blossom(
            "gmb_inner",
            mats["flower_peach"],
            mats["gold_glow"],
            petal_len=0.021,
            petal_w=0.009,
            petal_count=5,
            loc=(0.0, 0.0, 0.004),
            rot=(0.35, 0.0, 0.31),
        )
    )
    # 3 emerald sepal leaves underneath
    for i in range(3):
        ang = i * (2.0 * math.pi / 3.0) + 0.4
        lf = make_sculpted_leaf(f"gmb_sep_{i}", 0.028, 0.011, 0.0025, 0.003, mats["canopy_leaf"])
        lf.location = (0.0, 0.0, -0.004)
        lf.rotation_euler = (-0.18, 0.0, ang)
        parts.append(lf)

    return join_objects("gift_meadow_blossom", parts)


def build_gift_sky_feather(mats: dict) -> bpy.types.Object:
    """Ptero Welcome Gift: sculpted curved iridescent sky-blue feather with golden quill."""
    parts = []
    # Curved central quill shaft
    quill_rings = [
        (Vector((0.0, 0.0, -0.040)), 0.0022, 0.0022, None),
        (Vector((0.0, 0.001, -0.018)), 0.0024, 0.0022, None),
        (Vector((0.0, 0.004, 0.008)), 0.0020, 0.0018, None),
        (Vector((0.0, 0.009, 0.034)), 0.0014, 0.0012, None),
        (Vector((0.0, 0.012, 0.044)), 0.0008, 0.0008, None),
    ]
    parts.append(make_lofted_tube("fth_quill", quill_rings, 8, mats["gold_glow"]))

    # Sculpted curved vane body (layered barbs!)
    vane = make_sculpted_leaf("fth_vane", 0.068, 0.020, 0.0035, 0.009, mats["sky_feather"])
    vane.location = (0.0, 0.0, -0.022)
    vane.rotation_euler = (math.pi / 2.0, 0.0, 0.0)
    parts.append(vane)

    # Glowing iridescent tip plume
    tip = make_sculpted_leaf("fth_tip", 0.028, 0.012, 0.0030, 0.004, mats["sky_feather_tip"])
    tip.location = (0.0, 0.007, 0.016)
    tip.rotation_euler = (math.pi / 2.0 - 0.12, 0.0, 0.0)
    parts.append(tip)
    return join_objects("gift_sky_feather", parts)


def build_gift_cloud_blossom(mats: dict) -> bpy.types.Object:
    """Brachio Welcome Gift: fluffy sculpted periwinkle-cream cloud cradling a star blossom."""
    parts = []
    puffs = [
        ((0.0, 0.0, 0.0), 0.021),
        ((-0.019, 0.002, -0.003), 0.016),
        ((0.019, -0.002, -0.003), 0.016),
        ((-0.009, 0.005, 0.012), 0.014),
        ((0.010, -0.004, 0.011), 0.0135),
        ((0.0, -0.012, -0.002), 0.013),
    ]
    for idx, (loc, rad) in enumerate(puffs):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=rad)
        bmesh.ops.translate(bm, vec=loc, verts=bm.verts)
        parts.append(new_mesh_obj(f"gcb_puff_{idx}", bm, mats["cloud_cream"]))

    # Tiny glowing golden star perched on top!
    st = make_five_point_star("gcb_star", 0.015, 0.0068, 0.0055, mats["gold_glow"])
    st.location = (0.0, -0.004, 0.024)
    st.rotation_euler = (math.pi / 2.0 - 0.18, 0.0, 0.0)
    parts.append(st)
    return join_objects("gift_cloud_blossom", parts)


def build_snowman_stages(mats: dict) -> list[bpy.types.Object]:
    """3-stage sculpted Mini AR Snowman (grounded at Z=0, facing -Y = glTF +Z!)."""
    # Stage 1: Plump packed-snow base mound + soft floor snow-drift skirt
    s1_parts = []
    base = make_organic_snow_ball("sm_base_ball", 0.112, mats["snow_packed"], subdiv=3, lump_amp=0.055, squash_z=0.84, seed_offset=0.4)
    base.location = (0.0, 0.0, 0.092)
    s1_parts.append(base)
    skirt = make_torus_sculpt("sm_base_skirt", 0.088, 0.026, 26, 10, mats["snow_packed"], lump_amp=0.14)
    skirt.scale = (1.0, 1.0, 0.45)
    skirt.location = (0.0, 0.0, 0.012)
    s1_parts.append(skirt)
    stage1 = join_objects("snowman_stage_1", s1_parts)

    # Stage 2: Mid snow torso + 2 coal buttons + forked twig arms + draped red knitted scarf
    s2_parts = []
    torso = make_organic_snow_ball("sm_mid_ball", 0.083, mats["snow_packed"], subdiv=3, lump_amp=0.055, squash_z=0.92, seed_offset=2.1)
    torso.location = (0.0, 0.0, 0.208)
    s2_parts.append(torso)

    for bz, by in ((0.228, -0.078), (0.190, -0.081)):
        bm_b = bmesh.new()
        bmesh.ops.create_icosphere(bm_b, subdivisions=1, radius=0.0115)
        bmesh.ops.scale(bm_b, vec=(1.0, 0.65, 1.0), verts=bm_b.verts)
        bmesh.ops.translate(bm_b, vec=(0.0, by, bz), verts=bm_b.verts)
        s2_parts.append(new_mesh_obj(f"sm_btn_{bz}", bm_b, mats["coal_glossy"]))

    # Forked wooden twig arms
    for sgn in (-1.0, 1.0):
        arm_rings = [
            (Vector((sgn * 0.068, 0.0, 0.218)), 0.0075, 0.0070, None),
            (Vector((sgn * 0.118, -0.008, 0.242)), 0.0055, 0.0052, None),
            (Vector((sgn * 0.165, -0.016, 0.268)), 0.0035, 0.0035, None),
        ]
        s2_parts.append(make_lofted_tube(f"sm_arm_{sgn}", arm_rings, 8, mats["wood_dark"]))
        twig_rings = [
            (Vector((sgn * 0.132, -0.010, 0.250)), 0.0040, 0.0038, None),
            (Vector((sgn * 0.155, -0.014, 0.285)), 0.0024, 0.0024, None),
        ]
        s2_parts.append(make_lofted_tube(f"sm_twig_{sgn}", twig_rings, 6, mats["wood_dark"]))

    # Ribbed red knitted collar scarf + draped tail
    scarf_collar = make_torus_sculpt("sm_scarf_collar", 0.064, 0.0165, 26, 12, mats["scarf_red"], twist_freq=14, twist_amp=0.08)
    scarf_collar.location = (0.0, 0.0, 0.273)
    s2_parts.append(scarf_collar)

    tail_rings = [
        (Vector((0.036, -0.056, 0.270)), 0.014, 0.0075, None),
        (Vector((0.044, -0.065, 0.238)), 0.0155, 0.0070, None),
        (Vector((0.050, -0.068, 0.206)), 0.017, 0.0065, None),
    ]
    s2_parts.append(make_lofted_tube("sm_scarf_tail", tail_rings, 10, mats["scarf_red"]))
    stage2 = join_objects("snowman_stage_2", s2_parts)

    # Stage 3: Smiling head + coal eyes/smile + ribbed sculpted carrot nose + holly sprig
    s3_parts = []
    head = make_organic_snow_ball("sm_head_ball", 0.062, mats["snow_packed"], subdiv=3, lump_amp=0.048, squash_z=0.95, seed_offset=4.2)
    head.location = (0.0, 0.0, 0.326)
    s3_parts.append(head)

    # Sculpted ribbed carrot nose pointing forward (-Y in Blender = +Z in glTF!)
    carrot_rings = [
        (Vector((0.0, -0.054, 0.323)), 0.012, 0.012, None),
        (Vector((0.0, -0.072, 0.322)), 0.0092, 0.0092, None),
        (Vector((0.0, -0.092, 0.320)), 0.0055, 0.0055, None),
        (Vector((0.0, -0.108, 0.319)), 0.0018, 0.0018, None),
    ]
    s3_parts.append(make_lofted_tube("sm_carrot", carrot_rings, 14, mats["carrot_orange"]))

    # Coal eyes
    for sx in (-0.022, 0.022):
        bm_e = bmesh.new()
        bmesh.ops.create_icosphere(bm_e, subdivisions=1, radius=0.0082)
        bmesh.ops.translate(bm_e, vec=(sx, -0.054, 0.341), verts=bm_e.verts)
        s3_parts.append(new_mesh_obj(f"sm_eye_{sx}", bm_e, mats["coal_glossy"]))

    # 5 cheerful coal smile pebbles
    for i in range(-2, 3):
        bm_s = bmesh.new()
        bmesh.ops.create_icosphere(bm_s, subdivisions=1, radius=0.0054)
        bmesh.ops.translate(bm_s, vec=(i * 0.011, -0.057 + abs(i) * 0.0032, 0.303 + i * i * 0.0018), verts=bm_s.verts)
        s3_parts.append(new_mesh_obj(f"sm_smile_{i}", bm_s, mats["coal_glossy"]))

    # Cute festive holly leaves + berry on head crown
    for sgn in (-1.0, 1.0):
        hl = make_sculpted_leaf(f"sm_holly_{sgn}", 0.028, 0.011, 0.0025, 0.004, mats["berry_leaf"])
        hl.location = (0.012, -0.010, 0.382)
        hl.rotation_euler = (-0.20, 0.0, sgn * 0.68 + 0.4)
        s3_parts.append(hl)
    bm_hb = bmesh.new()
    bmesh.ops.create_icosphere(bm_hb, subdivisions=1, radius=0.0068)
    bmesh.ops.translate(bm_hb, vec=(0.012, -0.012, 0.386), verts=bm_hb.verts)
    s3_parts.append(new_mesh_obj("sm_holly_berry", bm_hb, mats["berry_skin"]))

    stage3 = join_objects("snowman_stage_3", s3_parts)
    return [stage1, stage2, stage3]


def build_mounted_snow_props(mats: dict) -> list[bpy.types.Object]:
    """Sculpted dino-mounted snow props replacing crude Icosahedron/Torus in DinoActor."""
    snout = make_organic_snow_ball(
        "prop_snout_snow",
        0.032,
        mats["snow_packed"],
        subdiv=3,
        lump_amp=0.11,
        squash_z=0.78,
        seed_offset=3.7,
    )
    neck_ring = make_torus_sculpt(
        "prop_neck_snow_ring",
        0.056,
        0.017,
        30,
        12,
        mats["snow_packed"],
        lump_amp=0.16,
    )
    return [snout, neck_ring]


def build_tambourine(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Build sculpted Prehistoric Amber-Jingle Dino Tambourine (`toy_tambourine`, ~680 tris).

    Centered at (0, 0, 0) with drumhead facing +Z (Three.js +Y):
    - Beveled carved oak wooden hoop with outer jingle groove
    - Slightly domed taut cream parchment drumhead
    - Raised glowing amber 3-toe dino-paw emblem on top
    - 6 pairs of metallic golden jingle zills + brass pins around the rim
    """
    parts: list[bpy.types.Object] = []

    # 1. Carved oak hoop (revolved profile with rounded rims & recessed outer jingle channel)
    hoop_bm = bmesh.new()
    segs = 16
    # Profile points (radius, z) in CCW order for outward-facing normals
    profile = [
        (0.068, -0.017),
        (0.082, -0.016),
        (0.080, -0.008),
        (0.080, 0.008),
        (0.082, 0.016),
        (0.068, 0.017),
    ]
    n_p = len(profile)
    ring_verts: list[list[bmesh.types.BMVert]] = []
    for i in range(segs):
        ang = (i / segs) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        col = [hoop_bm.verts.new((r * ca, r * sa, z)) for (r, z) in profile]
        ring_verts.append(col)
    for i in range(segs):
        ni = (i + 1) % segs
        for p in range(n_p):
            np_idx = (p + 1) % n_p
            hoop_bm.faces.new((
                ring_verts[i][p],
                ring_verts[ni][p],
                ring_verts[ni][np_idx],
                ring_verts[i][np_idx],
            ))
    bmesh.ops.recalc_face_normals(hoop_bm, faces=hoop_bm.faces)
    parts.append(new_mesh_obj("tamb_hoop", hoop_bm, mats["wood_oak"]))

    # 2. Inner dark-oak trim ring framing the drumhead cleanly
    trim_bm = bmesh.new()
    bmesh.ops.create_cone(
        trim_bm,
        cap_ends=True,
        cap_tris=False,
        segments=16,
        radius1=0.0715,
        radius2=0.0715,
        depth=0.006,
    )
    bmesh.ops.translate(trim_bm, verts=trim_bm.verts, vec=Vector((0.0, 0.0, 0.012)))
    parts.append(new_mesh_obj("tamb_trim", trim_bm, mats["wood_dark"]))

    # 3. Taut cream parchment drumhead (gently domed on top, clean solid back)
    head_bm = bmesh.new()
    bmesh.ops.create_cone(
        head_bm,
        cap_ends=True,
        cap_tris=False,
        segments=16,
        radius1=0.0695,
        radius2=0.0695,
        depth=0.012,
    )
    for v in head_bm.verts:
        r_xy = math.hypot(v.co.x, v.co.y)
        if v.co.z > 0.0:
            dome = max(0.0, 1.0 - (r_xy / 0.070) ** 2) * 0.0032
            v.co.z = 0.0155 + dome
        else:
            v.co.z = 0.004
    bmesh.ops.recalc_face_normals(head_bm, faces=head_bm.faces)
    parts.append(new_mesh_obj("tamb_head", head_bm, mats["felt_cream"]))

    # 4. Sculpted raised glowing amber 3-toe dino-paw emblem on the drumhead (compact bevelled domes)
    def add_paw_pad(name: str, cx: float, cy: float, rx: float, ry: float, rz: float, yaw: float = 0.0) -> None:
        bm = bmesh.new()
        bmesh.ops.create_cone(
            bm,
            cap_ends=True,
            cap_tris=False,
            segments=8,
            radius1=1.0,
            radius2=0.72,
            depth=1.0,
        )
        rot_m = Matrix.Rotation(yaw, 4, "Z")
        for v in bm.verts:
            p = Vector((v.co.x * rx, v.co.y * ry, (v.co.z + 0.5) * rz))
            p = rot_m @ p
            v.co = Vector((p.x + cx, p.y + cy, p.z + 0.0168))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        parts.append(new_mesh_obj(name, bm, mats["amber_gem"]))

    add_paw_pad("tamb_paw_heel", 0.0, -0.011, 0.019, 0.015, 0.0042, 0.0)
    add_paw_pad("tamb_paw_toe_l", -0.019, 0.012, 0.0075, 0.011, 0.0038, 0.28)
    add_paw_pad("tamb_paw_toe_c", 0.0, 0.019, 0.0080, 0.012, 0.0040, 0.0)
    add_paw_pad("tamb_paw_toe_r", 0.019, 0.012, 0.0075, 0.011, 0.0038, -0.28)

    # 5. 6 pairs of shiny metallic golden jingle zills + brass pins + rim rivets
    zill_count = 6
    for idx in range(zill_count):
        ang = (idx / zill_count) * math.tau + math.pi / 6.0
        ca, sa = math.cos(ang), math.sin(ang)
        zx = ca * 0.0815
        zy = sa * 0.0815

        # Vertical brass pin holding each zill pair inside the rim groove
        pin_bm = bmesh.new()
        bmesh.ops.create_cone(
            pin_bm,
            cap_ends=False,
            segments=5,
            radius1=0.0022,
            radius2=0.0022,
            depth=0.024,
        )
        bmesh.ops.translate(pin_bm, verts=pin_bm.verts, vec=Vector((zx, zy, 0.0)))
        parts.append(new_mesh_obj(f"tamb_pin_{idx}", pin_bm, mats["gold_metal"]))

        # Upper and lower cupped brass jingle zills
        for pair_i, z_off in enumerate((-0.0036, 0.0036)):
            z_bm = bmesh.new()
            bmesh.ops.create_cone(
                z_bm,
                cap_ends=True,
                cap_tris=False,
                segments=8,
                radius1=0.0135,
                radius2=0.0115,
                depth=0.0028,
            )
            bmesh.ops.translate(z_bm, verts=z_bm.verts, vec=Vector((zx, zy, z_off)))
            parts.append(
                new_mesh_obj(
                    f"tamb_zill_{idx}_{pair_i}",
                    z_bm,
                    mats["gold_glow"] if pair_i == 1 else mats["gold_metal"],
                )
            )

        # Decorative golden drumhead stud between zills on the upper wood rim
        stud_ang = ang + math.pi / zill_count
        sx = math.cos(stud_ang) * 0.0755
        sy = math.sin(stud_ang) * 0.0755
        stud_bm = bmesh.new()
        bmesh.ops.create_cone(
            stud_bm,
            cap_ends=True,
            cap_tris=False,
            segments=6,
            radius1=0.0038,
            radius2=0.0024,
            depth=0.0028,
        )
        bmesh.ops.translate(stud_bm, verts=stud_bm.verts, vec=Vector((sx, sy, 0.0185)))
        parts.append(new_mesh_obj(f"tamb_stud_{idx}", stud_bm, mats["gold_metal"]))

    return join_objects("toy_tambourine", parts)


def _build_tug_knot_parts(
    prefix: str,
    mats: dict[str, bpy.types.Material],
) -> list[bpy.types.Object]:
    """Build one sculpted monkey-fist braided knot + woven collar + leaf/cord tassels along +Z."""
    parts: list[bpy.types.Object] = []

    # Woven golden twine collar ring seated at Z = 0..0.010
    collar_profile = [
        (0.0125, -0.003),
        (0.0158, 0.000),
        (0.0168, 0.004),
        (0.0152, 0.009),
        (0.0120, 0.011),
    ]
    parts.append(make_lathe(f"{prefix}_collar", collar_profile, segs=10, mat=mats["gold_metal"]))

    # Chunky 3-loop woven monkey-fist knot centered around (0, 0, 0.024)
    knot_center = Vector((0.0, 0.0, 0.024))
    knot_specs = [
        (mats["rope_coral"], Euler((0.18, 0.0, 0.0)), 0.0155, 0.0145),
        (mats["rope_hemp"], Euler((math.pi * 0.5, 0.22, math.pi / 3.0)), 0.0158, 0.0140),
        (mats["rope_teal"], Euler((math.pi * 0.5, -0.22, -math.pi / 3.0)), 0.0152, 0.0146),
    ]
    for idx, (kmat, eul, rx, ry) in enumerate(knot_specs):
        rot_m = eul.to_matrix()
        loop_pts: list[Vector] = []
        steps = 9
        for i in range(steps):
            ang = 2.0 * math.pi * i / steps
            wob = 0.0022 * math.sin(2.0 * ang)
            local = Vector((math.cos(ang) * rx, math.sin(ang) * ry, wob))
            loop_pts.append(knot_center + rot_m @ local)
        parts.append(
            make_bishop_tube(
                f"{prefix}_knot_loop_{idx}",
                loop_pts,
                radius=0.0074,
                segs=5,
                mat=kmat,
                closed=True,
                cap_start=False,
                cap_end=False,
            )
        )

    # 3 sculpted thickened emerald jungle leaf tassels flaring from the knot tip
    for i in range(3):
        az = i * (2.0 * math.pi / 3.0) + 0.35
        leaf = make_sculpted_leaf(
            f"{prefix}_leaf_{i}",
            length=0.038,
            width=0.0145,
            thickness=0.0032,
            arch=0.0075,
            mat=mats["canopy_leaf"],
        )
        # Rotate leaf from +Y up toward +Z with cheerful outward flare
        leaf.rotation_euler = (math.radians(58.0), 0.0, az)
        leaf.location = (math.cos(az) * 0.007, math.sin(az) * 0.007, 0.036)
        parts.append(leaf)

    # 3 short braided cord fringe tips nestled between the leaves
    fringe_mats = [mats["rope_hemp"], mats["rope_coral"], mats["rope_teal"]]
    for i in range(3):
        az = i * (2.0 * math.pi / 3.0) + math.pi / 3.0 + 0.35
        dx = math.cos(az)
        dy = math.sin(az)
        pts = [
            Vector((dx * 0.005, dy * 0.005, 0.034)),
            Vector((dx * 0.013, dy * 0.013, 0.044)),
            Vector((dx * 0.022, dy * 0.022, 0.052)),
            Vector((dx * 0.029, dy * 0.029, 0.056)),
        ]
        parts.append(
            make_bishop_tube(
                f"{prefix}_fringe_{i}",
                pts,
                radius=0.0046,
                segs=5,
                mat=fringe_mats[i],
                closed=False,
                taper_end=0.55,
            )
        )

    return parts


def build_tug_knot(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Single sculpted tug-rope knot cap (origin at collar, knot/tassels along +Z) for live flexing rope."""
    parts = _build_tug_knot_parts("tug_knot_cap", mats)
    return join_objects("toy_tug_knot", parts)


def build_tug_rope(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Sculpted full braided prehistoric vine Tug-of-War Rope aligned along X (for floor/mouth/Quick Ring)."""
    parts: list[bpy.types.Object] = []

    # 3 intertwined helical braided strands spanning x = -0.090 .. +0.090 with a playful S-curve
    strand_mats = [mats["rope_hemp"], mats["rope_coral"], mats["rope_teal"]]
    steps = 16
    half_len = 0.090
    for s_idx, smat in enumerate(strand_mats):
        phase = s_idx * (2.0 * math.pi / 3.0)
        pts: list[Vector] = []
        for i in range(steps):
            t = i / (steps - 1)
            x = -half_len + t * (2.0 * half_len)
            s_curve_y = 0.011 * math.sin(t * math.pi * 2.0)
            s_curve_z = 0.003 * math.sin(t * math.pi)
            ang = phase + t * (2.0 * math.pi * 2.4)
            hr = 0.0054
            pts.append(Vector((x, s_curve_y + math.cos(ang) * hr, s_curve_z + math.sin(ang) * hr)))
        parts.append(
            make_bishop_tube(
                f"tug_strand_{s_idx}",
                pts,
                radius=0.0058,
                segs=5,
                mat=smat,
                closed=False,
            )
        )

    # Left & Right knotted tassel ends aligned along -X and +X
    for side_label, sign in (("R", 1.0), ("L", -1.0)):
        end_parts = _build_tug_knot_parts(f"tug_end_{side_label}", mats)
        end_joined = join_objects(f"tug_end_tmp_{side_label}", end_parts)
        end_joined.rotation_euler = (0.0, sign * math.pi * 0.5, 0.0)
        end_joined.location = (sign * 0.088, 0.0, 0.0)
        parts.append(end_joined)

    return join_objects("toy_tug_rope", parts)


# ---------------------------------------------------------------------------
# Main Build & Bake Pipeline
# ---------------------------------------------------------------------------


def main() -> None:
    reset_scene()

    # Procedural Cycles source materials
    mats = {
        "berry_skin": make_proc_mat("src_berry", "#E83462", "#B51842", roughness=0.28, noise_scale=68.0, bump_strength=0.24, pattern="voronoi"),
        "berry_flesh": make_proc_mat("src_berry_flesh", "#FFC7D6", "#FF8FB0", roughness=0.22, noise_scale=90.0, bump_strength=0.18, pattern="voronoi"),
        "berry_leaf": make_proc_mat("src_berry_leaf", "#2B8A42", "#4DC462", roughness=0.52, noise_scale=36.0, bump_strength=0.22),
        "biscuit_base": make_proc_mat("src_biscuit", "#E3AA56", "#C88736", roughness=0.78, noise_scale=95.0, bump_strength=0.38, pattern="voronoi"),
        "biscuit_crumb": make_proc_mat("src_biscuit_crumb", "#F7DA9C", "#E0B362", roughness=0.86, noise_scale=130.0, bump_strength=0.45, pattern="voronoi"),
        "biscuit_crust": make_proc_mat("src_biscuit_c", "#B8722B", "#8F511A", roughness=0.82, noise_scale=72.0, bump_strength=0.32),
        "pepper_skin": make_proc_mat("src_pepper", "#EB2B20", "#FF681E", roughness=0.20, noise_scale=24.0, bump_strength=0.12, emit_hex="#FF4818", emit_strength=0.18),
        "pepper_inside": make_proc_mat("src_pepper_in", "#FF9A36", "#FF5E14", roughness=0.30, noise_scale=48.0, bump_strength=0.22, emit_hex="#FF821C", emit_strength=0.35),
        "wood_oak": make_proc_mat("src_wood_oak", "#B67C46", "#87532A", roughness=0.60, noise_scale=24.0, bump_strength=0.34, pattern="wood"),
        "wood_dark": make_proc_mat("src_wood_dark", "#6E4424", "#4A2A14", roughness=0.70, noise_scale=28.0, bump_strength=0.38, pattern="wood"),
        "felt_cream": make_proc_mat("src_felt", "#EDE0C8", "#D7C4A3", roughness=0.88, noise_scale=85.0, bump_strength=0.26),
        "firefly_shell": make_proc_mat("src_ff_shell", "#28362F", "#3D5548", roughness=0.34, metallic=0.15, noise_scale=44.0, bump_strength=0.16),
        "firefly_glow": make_proc_mat("src_ff_glow", "#FFE86E", "#FFBD38", roughness=0.26, noise_scale=30.0, bump_strength=0.15, emit_hex="#FFE258", emit_strength=1.4),
        "firefly_wing": make_proc_mat("src_ff_wing", "#D4F7EF", "#9AE6DC", roughness=0.20, metallic=0.22, noise_scale=40.0, bump_strength=0.14, emit_hex="#B4F5EB", emit_strength=0.28),
        "fish_scales": make_proc_mat("src_fish", "#7BC2E6", "#BFE8F7", roughness=0.22, metallic=0.68, noise_scale=110.0, bump_strength=0.34, pattern="scales"),
        "fish_fin": make_proc_mat("src_fish_fin", "#55A8D8", "#9AE0F5", roughness=0.32, metallic=0.38, noise_scale=48.0, bump_strength=0.22, pattern="wave"),
        "fish_fillet": make_proc_mat("src_fish_fillet", "#FF9680", "#FFC2B0", roughness=0.28, noise_scale=64.0, bump_strength=0.18, pattern="wave"),
        "amber_gem": make_proc_mat("src_amber", "#F79E16", "#BD5406", roughness=0.14, metallic=0.22, noise_scale=32.0, bump_strength=0.14, emit_hex="#F79E16", emit_strength=0.42),
        "fern_leaf": make_proc_mat("src_fern", "#39A84E", "#7EE068", roughness=0.48, noise_scale=42.0, bump_strength=0.26, pattern="wave"),
        "fern_stem": make_proc_mat("src_fern_stem", "#2C7D3A", "#4A9E48", roughness=0.62, noise_scale=34.0, bump_strength=0.28, pattern="wood"),
        "canopy_leaf": make_proc_mat("src_canopy", "#3EC265", "#94EC68", roughness=0.44, noise_scale=36.0, bump_strength=0.24, pattern="wave"),
        "melon_rind": make_proc_mat("src_melon", "#54A850", "#1E592C", roughness=0.34, noise_scale=42.0, bump_strength=0.20, pattern="melon_stripes"),
        "snow_packed": make_proc_mat("src_snow", "#F2FAFF", "#CDE8FA", roughness=0.66, noise_scale=95.0, bump_strength=0.34, emit_hex="#C8EAFF", emit_strength=0.16),
        "coal_glossy": make_proc_mat("src_coal", "#1A2029", "#2D3644", roughness=0.32, noise_scale=52.0, bump_strength=0.22),
        "carrot_orange": make_proc_mat("src_carrot", "#FF7B26", "#D95110", roughness=0.44, noise_scale=38.0, bump_strength=0.30, pattern="wave", emit_hex="#FF6A1A", emit_strength=0.14),
        "scarf_red": make_proc_mat("src_scarf", "#D92334", "#9E1422", roughness=0.80, noise_scale=62.0, bump_strength=0.40, pattern="knit"),
        "gold_metal": make_proc_mat("src_gold", "#F5C84B", "#D99C24", roughness=0.22, metallic=0.88, noise_scale=45.0, bump_strength=0.12),
        "gold_glow": make_proc_mat("src_gold_glow", "#FFE266", "#F5AE26", roughness=0.20, metallic=0.72, noise_scale=38.0, bump_strength=0.14, emit_hex="#FFD84A", emit_strength=0.75),
        "flower_pink": make_proc_mat("src_fl_pink", "#FF84BC", "#E34B91", roughness=0.42, noise_scale=36.0, bump_strength=0.18, emit_hex="#FF75B5", emit_strength=0.15),
        "flower_gold": make_proc_mat("src_fl_gold", "#FFE46B", "#F5B82E", roughness=0.38, noise_scale=36.0, bump_strength=0.18, emit_hex="#FFDC52", emit_strength=0.20),
        "flower_blue": make_proc_mat("src_fl_blue", "#86B8FF", "#578CE8", roughness=0.42, noise_scale=36.0, bump_strength=0.18, emit_hex="#7DB3FF", emit_strength=0.16),
        "flower_peach": make_proc_mat("src_fl_peach", "#FFB07A", "#E87A48", roughness=0.42, noise_scale=36.0, bump_strength=0.18, emit_hex="#FFA062", emit_strength=0.15),
        "sky_feather": make_proc_mat("src_sky_fth", "#58DCF0", "#2E8BE0", roughness=0.26, metallic=0.52, noise_scale=52.0, bump_strength=0.28, pattern="wave", emit_hex="#4ED8F5", emit_strength=0.35),
        "sky_feather_tip": make_proc_mat("src_sky_tip", "#B8F8FF", "#5CDCF2", roughness=0.20, metallic=0.65, noise_scale=42.0, bump_strength=0.22, emit_hex="#8CF2FF", emit_strength=0.58),
        "cloud_cream": make_proc_mat("src_cloud", "#EBF3FF", "#A8C7FF", roughness=0.56, noise_scale=48.0, bump_strength=0.24, emit_hex="#A8CBFF", emit_strength=0.22),
        "rope_hemp": make_proc_mat("src_rope_hemp", "#E6B56A", "#B9803A", roughness=0.80, noise_scale=78.0, bump_strength=0.42, pattern="knit"),
        "rope_coral": make_proc_mat("src_rope_coral", "#EB654B", "#B83B24", roughness=0.76, noise_scale=78.0, bump_strength=0.40, pattern="knit"),
        "rope_teal": make_proc_mat("src_rope_teal", "#42BEB0", "#1F867C", roughness=0.76, noise_scale=78.0, bump_strength=0.40, pattern="knit"),
    }

    # Runtime-animated standalone PBR materials (kept separate for Three.js live tint/emissive!)
    mat_ball_teal = make_runtime_pbr_mat("mat_ball_teal", "#3AC2B5", roughness=0.28, metallic=0.08, emit_hex="#2D9B90", emit_strength=0.22, coat_weight=0.35)
    mat_ball_gold = make_runtime_pbr_mat("mat_ball_gold", "#FFE169", roughness=0.22, metallic=0.24, emit_hex="#FFD23F", emit_strength=0.58, coat_weight=0.35)
    xylo_bar_mats = [
        make_runtime_pbr_mat("mat_xylo_c5", "#F05454", roughness=0.26, metallic=0.16, emit_hex="#F05454", emit_strength=0.16, coat_weight=0.30),
        make_runtime_pbr_mat("mat_xylo_d5", "#FF9A3C", roughness=0.26, metallic=0.16, emit_hex="#FF9A3C", emit_strength=0.16, coat_weight=0.30),
        make_runtime_pbr_mat("mat_xylo_e5", "#FFE054", roughness=0.26, metallic=0.16, emit_hex="#FFE054", emit_strength=0.16, coat_weight=0.30),
        make_runtime_pbr_mat("mat_xylo_g5", "#4CC97A", roughness=0.26, metallic=0.16, emit_hex="#4CC97A", emit_strength=0.16, coat_weight=0.30),
        make_runtime_pbr_mat("mat_xylo_a5", "#45B8E6", roughness=0.26, metallic=0.16, emit_hex="#45B8E6", emit_strength=0.16, coat_weight=0.30),
        make_runtime_pbr_mat("mat_xylo_c6", "#A774F5", roughness=0.26, metallic=0.16, emit_hex="#A774F5", emit_strength=0.16, coat_weight=0.30),
    ]

    # Build all 13 core toy/treat props + 10 sculpted bite-stage props (all 6 treats!)
    berry = build_berry(mats)
    berry_bites = build_berry_bites(mats)
    biscuit = build_biscuit(mats)
    biscuit_bites = build_biscuit_bites(mats)
    pepper = build_pepper(mats)
    pepper_bite = build_pepper_bite(mats)
    ball = build_ball(mat_ball_teal, mat_ball_gold)
    firefly_parent, firefly_meshes = build_firefly(mats)
    fish = build_fish(mats)
    fish_bite = build_fish_bite(mats)
    amber = build_amber(mats)
    fern = build_fern(mats)
    fern_bites = build_fern_bites(mats)
    melon = build_melon(mats)
    snowball = build_snowball(mats)
    xylo_parent, xylo_frame, xylo_bars = build_xylophone(mats, xylo_bar_mats)
    leaf_branch = build_leaf_branch(mats)
    leaf_branch_bites = build_leaf_branch_bites(mats)
    flower_ring = build_flower_ring(mats)

    treat_bite_objs = [
        *berry_bites,
        *biscuit_bites,
        pepper_bite,
        fish_bite,
        *fern_bites,
        *leaf_branch_bites,
    ]

    # Build 10 new sculpted runtime props
    bowling_pin = build_bowling_pin(mats)
    gift_star = build_gift_star_pebble(mats)
    gift_meadow = build_gift_meadow_blossom(mats)
    gift_feather = build_gift_sky_feather(mats)
    gift_cloud = build_gift_cloud_blossom(mats)
    snowman_stages = build_snowman_stages(mats)
    snow_props = build_mounted_snow_props(mats)
    tambourine = build_tambourine(mats)
    tug_rope = build_tug_rope(mats)
    tug_knot = build_tug_knot(mats)

    # Bake Atlas 1: Core Toys & Treats (+ 10 sculpted bite-stage treat props sharing the same 1024^2 KTX2 atlas!)
    core_atlas_objs = [
        berry,
        *berry_bites,
        biscuit,
        *biscuit_bites,
        pepper,
        pepper_bite,
        *firefly_meshes,
        fish,
        fish_bite,
        amber,
        fern,
        *fern_bites,
        melon,
        snowball,
        xylo_frame,
        leaf_branch,
        *leaf_branch_bites,
        flower_ring,
    ]
    bake_shared_pbr_atlas(
        core_atlas_objs,
        prefix="toys_core",
        tex_size=1024,
        orm_size=512,
        island_margin=0.014,
        ao_tint_srgb=(0.38, 0.30, 0.24),
        ao_strength=0.42,
        ao_samples=16,
        isolate_ao_per_object=True,
        bake_metallic=True,
        bake_emission=True,
        emission_strength=1.0,
        normal_strength=0.95,
        coat_weight=0.0,
        double_sided=False,
    )

    # Bake Atlas 2: Sculpted World, Playdate & Winter Props (Bowling Pin, 4 Welcome Gifts, 3-Stage Snowman, 2 Snow Props, Dino Tambourine)
    world_atlas_objs = [
        bowling_pin,
        gift_star,
        gift_meadow,
        gift_feather,
        gift_cloud,
        *snowman_stages,
        *snow_props,
        tambourine,
        tug_rope,
        tug_knot,
    ]
    bake_shared_pbr_atlas(
        world_atlas_objs,
        prefix="toys_world",
        tex_size=1024,
        orm_size=512,
        island_margin=0.014,
        ao_tint_srgb=(0.45, 0.56, 0.68),
        ao_strength=0.38,
        ao_samples=16,
        isolate_ao_per_object=True,
        bake_metallic=True,
        bake_emission=True,
        emission_strength=1.0,
        normal_strength=0.95,
        coat_weight=0.0,
        double_sided=False,
    )

    # Export all objects cleanly at origin (0,0,0) with KTX2 + MikkTSpace tangents!
    export_objs = [
        berry,
        *treat_bite_objs,
        biscuit,
        pepper,
        ball,
        firefly_parent,
        *firefly_meshes,
        fish,
        amber,
        fern,
        melon,
        snowball,
        xylo_parent,
        xylo_frame,
        *xylo_bars,
        leaf_branch,
        flower_ring,
        bowling_pin,
        gift_star,
        gift_meadow,
        gift_feather,
        gift_cloud,
        *snowman_stages,
        *snow_props,
        tambourine,
        tug_rope,
        tug_knot,
    ]
    raw_kb, stripped_kb = export_ktx2_glb(OUT_GLB, export_objs)

    total_tris = sum(
        sum(len(p.vertices) - 2 for p in o.data.polygons) for o in export_objs if o.type == "MESH"
    )
    print(
        f"[build_toys] Exported {OUT_GLB} ({stripped_kb / (1024 * 1024):.2f} MiB, raw {raw_kb / (1024 * 1024):.2f} MiB, "
        f"{total_tris:,} tris, {len(export_objs)} nodes)"
    )

    # Arrange a clean gallery shelf for a single studio visual QA sheet!
    if os.environ.get("SKIP_PREVIEW") != "1":
        gallery_layout: list[tuple[bpy.types.Object, tuple[float, float, float]]] = [
            # Front row: Treats & Fetch toys
            (berry, (-0.36, -0.20, 0.035)),
            (biscuit, (-0.24, -0.20, 0.015)),
            (pepper, (-0.12, -0.20, 0.042)),
            (fish, (0.00, -0.20, 0.025)),
            (amber, (0.11, -0.20, 0.040)),
            (fern, (0.23, -0.20, 0.015)),
            (leaf_branch, (0.37, -0.20, 0.018)),
            # Middle row: Ball, Firefly, Melon, Snowball, Flower Ring, Bowling Pin, Xylophone
            (ball, (-0.38, -0.02, 0.048)),
            (firefly_parent, (-0.26, -0.02, 0.055)),
            (melon, (-0.13, -0.02, 0.068)),
            (snowball, (0.00, -0.02, 0.044)),
            (flower_ring, (0.14, -0.02, 0.016)),
            (bowling_pin, (0.28, -0.02, 0.073)),
            (xylo_parent, (0.48, 0.00, 0.000)),
            # Back row: 4 Welcome Gifts + Snowman + Mounted Snow Props
            (gift_star, (-0.36, 0.18, 0.036)),
            (gift_meadow, (-0.24, 0.18, 0.028)),
            (gift_feather, (-0.12, 0.18, 0.045)),
            (gift_cloud, (0.00, 0.18, 0.032)),
            (snow_props[0], (0.12, 0.18, 0.030)),
            (snow_props[1], (0.24, 0.18, 0.018)),
            (tambourine, (-0.48, 0.18, 0.025)),
            (tug_rope, (-0.04, -0.34, 0.026)),
            (tug_knot, (0.20, -0.34, 0.024)),
            (snowman_stages[0], (0.42, 0.24, 0.000)),
            (snowman_stages[1], (0.42, 0.24, 0.000)),
            (snowman_stages[2], (0.42, 0.24, 0.000)),
        ]
        # Hide bite stages during full gallery shot, then render a dedicated close-up bite-stages QA sheet!
        for bt in treat_bite_objs:
            bt.hide_render = True
        for obj, loc in gallery_layout:
            obj.location = loc
        render_nest_studio_shot(
            PREVIEW_PNG,
            cam_pos=Vector((0.05, -1.16, 0.66)),
            target=Vector((0.05, 0.02, 0.11)),
            lens=38.0,
            res=1024,
            samples=20,
        )
        print(f"[build_toys] Rendered studio preview: {PREVIEW_PNG}")

        # Dedicated close-up QA sheet showing Whole -> Bite 1 -> Bite 2 for all 6 treats!
        for o in export_objs:
            o.hide_render = True
        bites_preview_png = os.path.join(ROOT_DIR, "blender", "work", "treat_bites_preview.png")
        bite_rows: list[tuple[list[bpy.types.Object], float]] = [
            ([berry, *berry_bites], -0.22),
            ([biscuit, *biscuit_bites], -0.13),
            ([pepper, pepper_bite], -0.04),
            ([fish, fish_bite], 0.05),
            ([fern, *fern_bites], 0.14),
            ([leaf_branch, *leaf_branch_bites], 0.23),
        ]
        for row_objs, x_pos in bite_rows:
            for col_idx, obj in enumerate(row_objs):
                obj.hide_render = False
                obj.location = (x_pos, -0.09 + col_idx * 0.11, 0.036)
                obj.rotation_euler = (0.28, 0.0, -0.35 if obj.name.startswith("toy_berry") else 0.0)
        render_nest_studio_shot(
            bites_preview_png,
            cam_pos=Vector((0.01, -0.58, 0.36)),
            target=Vector((0.01, 0.02, 0.035)),
            lens=46.0,
            res=1024,
            samples=20,
        )
        print(f"[build_toys] Rendered treat bite-stages preview: {bites_preview_png}")


if __name__ == "__main__":
    main()
