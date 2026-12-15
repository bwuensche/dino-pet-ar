"""Headless Blender 5.3 builder for the Pixar/Ghibli 3D Living Room Diorama (`living_room.glb`).

Builds a cozy, storybook cutaway living-room diorama aligned to the millimeter with
`RoomWorld.configureDesktopPlayArea()` (jumpable sofa seat `Z=0.43`, open under-table hideout
coffee table `Z=0.48`, high floating wall shelf `Z=1.50`, recessed sunlit left window, and
central braided rug for the Cozy Floor Nest).

Uses Cycles procedural 3D PBR shading baked into 2 shared KTX2 atlases + dedicated emissive
linen lamp shade & dynamic dino-portrait canvas planes, exported with MikkTSpace tangents
and KTX2 GPU texture compression (`strip_ktx2_fallback_images`).

Run:
    /Applications/Blender.app/Contents/MacOS/Blender --background \
        --python blender/scripts/build_living_room.py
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
)

REPO_ROOT = os.path.dirname(os.path.dirname(SCRIPT_DIR))
OUT_GLB = os.path.join(REPO_ROOT, "public", "assets", "models", "living_room.glb")
PREVIEW_DIR = os.path.join(REPO_ROOT, "blender", "work", "living_room_preview")


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def set_smooth(obj, smooth: bool = True) -> None:
    if obj.type != "MESH":
        return
    obj.data.polygons.foreach_set("use_smooth", [smooth] * len(obj.data.polygons))
    obj.data.update()


def create_mesh_object(name: str, bm: bmesh.types.BMesh, mat=None, smooth: bool = True):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    set_smooth(obj, smooth=smooth)
    return obj


def join_objects(objs: list, name: str, pivot: tuple[float, float, float] = (0.0, 0.0, 0.0)):
    """Join objects cleanly with applied transforms and set the final object origin to `pivot`."""
    valid = [o for o in objs if o is not None]
    if not valid:
        raise ValueError(f"join_objects({name}): empty object list")

    bpy.ops.object.select_all(action="DESELECT")
    for o in valid:
        o.select_set(True)
    bpy.context.view_layer.objects.active = valid[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(valid) > 1:
        bpy.ops.object.join()
    joined = bpy.context.active_object
    joined.name = name

    # Shift mesh vertices so object origin sits cleanly at `pivot` in world space!
    px, py, pz = pivot
    if abs(px) > 1e-6 or abs(py) > 1e-6 or abs(pz) > 1e-6:
        shift = Matrix.Translation((-px, -py, -pz))
        joined.data.transform(shift)
        joined.location = (px, py, pz)
    else:
        joined.location = (0.0, 0.0, 0.0)
    joined.data.update()
    return joined


def make_beveled_box(
    name: str,
    size: tuple[float, float, float],
    center: tuple[float, float, float],
    bevel_w: float = 0.014,
    bevel_segs: int = 2,
    mat=None,
    smooth: bool = True,
    rot_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel_w > 0.0:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=bevel_w,
            offset_type="OFFSET",
            segments=bevel_segs,
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )
    if any(abs(a) > 1e-5 for a in rot_euler):
        bmesh.ops.rotate(bm, matrix=Euler(rot_euler, "XYZ").to_matrix(), verts=bm.verts)
    bmesh.ops.translate(bm, vec=center, verts=bm.verts)
    return create_mesh_object(name, bm, mat=mat, smooth=smooth)


def make_cylinder(
    name: str,
    r_bot: float,
    r_top: float,
    height: float,
    center: tuple[float, float, float],
    segs: int = 16,
    mat=None,
    smooth: bool = True,
    rot_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
):
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=r_bot,
        radius2=r_top,
        depth=height,
    )
    if any(abs(a) > 1e-5 for a in rot_euler):
        bmesh.ops.rotate(bm, matrix=Euler(rot_euler, "XYZ").to_matrix(), verts=bm.verts)
    bmesh.ops.translate(bm, vec=center, verts=bm.verts)
    return create_mesh_object(name, bm, mat=mat, smooth=smooth)


def make_lofted_tube(
    name: str,
    points: list[Vector],
    radii: list[float],
    ring_segs: int = 10,
    mat=None,
    cap_ends: bool = True,
    smooth: bool = True,
):
    """Bishop-frame (Parallel Transport) twist-free lofted tube along 3D polyline."""
    bm = bmesh.new()
    rings = []
    prev_tang = None
    normal = Vector((1.0, 0.0, 0.0))

    for i, pt in enumerate(points):
        if i == 0:
            tang = (points[1] - points[0]).normalized()
        elif i == len(points) - 1:
            tang = (points[-1] - points[-2]).normalized()
        else:
            tang = (points[i + 1] - points[i - 1]).normalized()

        if prev_tang is None:
            ref = Vector((0.0, 0.0, 1.0)) if abs(tang.z) < 0.9 else Vector((1.0, 0.0, 0.0))
            normal = tang.cross(ref).normalized()
        else:
            rot = prev_tang.rotation_difference(tang)
            normal = (rot @ normal).normalized()
        binorm = tang.cross(normal).normalized()
        prev_tang = tang

        r = radii[i]
        ring = []
        for s in range(ring_segs):
            ang = 2.0 * math.pi * s / ring_segs
            v_pos = pt + (normal * math.cos(ang) + binorm * math.sin(ang)) * r
            ring.append(bm.verts.new(v_pos))
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for s in range(ring_segs):
            s2 = (s + 1) % ring_segs
            bm.faces.new((r0[s], r0[s2], r1[s2], r1[s]))

    if cap_ends:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])

    return create_mesh_object(name, bm, mat=mat, smooth=smooth)


# =============================================================================
# Procedural Cycles 3D PBR Source Materials (Baked to KTX2 Atlases!)
# =============================================================================


def _new_principled_mat(name: str, base_hex: str, roughness: float = 0.65, metallic: float = 0.0):
    mat = bpy.data.materials.new(name=name)
    mat.diffuse_color = hex_rgba(base_hex)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = hex_rgba(base_hex)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    return mat, nt, bsdf


def make_oak_plank_floor_mat() -> bpy.types.Material:
    """Warm Pixar/Ghibli wide-plank honey-oak flooring with subtle plank seams & wood grain."""
    mat, nt, bsdf = _new_principled_mat("src_oak_floor", "#C7996B", roughness=0.52)
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")

    # Brick texture produces clean staggered floorboards along X
    brick = nt.nodes.new("ShaderNodeTexBrick")
    brick.offset = 0.5
    brick.offset_frequency = 2
    brick.inputs["Scale"].default_value = 3.2
    brick.inputs["Mortar Size"].default_value = 0.008
    brick.inputs["Mortar Smooth"].default_value = 0.25
    brick.inputs["Bias"].default_value = 0.0
    brick.inputs["Brick Width"].default_value = 1.65
    brick.inputs["Row Height"].default_value = 0.22
    brick.inputs["Color1"].default_value = hex_rgba("#CFA274")
    brick.inputs["Color2"].default_value = hex_rgba("#B68557")
    brick.inputs["Mortar"].default_value = hex_rgba("#6E4B2E")
    nt.links.new(tex_coord.outputs["Object"], brick.inputs["Vector"])

    # Stretched wood grain noise along plank length
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (1.4, 16.0, 2.0)
    nt.links.new(tex_coord.outputs["Object"], mapping.inputs["Vector"])

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 3.6
    noise.inputs["Detail"].default_value = 8.0
    noise.inputs["Roughness"].default_value = 0.62
    noise.inputs["Distortion"].default_value = 0.45
    nt.links.new(mapping.outputs["Vector"], noise.inputs["Vector"])

    grain_ramp = nt.nodes.new("ShaderNodeValToRGB")
    grain_ramp.color_ramp.elements[0].position = 0.30
    grain_ramp.color_ramp.elements[0].color = hex_rgba("#9A6B42")
    grain_ramp.color_ramp.elements[1].position = 0.72
    grain_ramp.color_ramp.elements[1].color = hex_rgba("#DCBA93")
    nt.links.new(noise.outputs["Fac"], grain_ramp.inputs["Fac"])

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MIX"
    mix.inputs["Factor"].default_value = 0.32
    nt.links.new(brick.outputs["Color"], mix.inputs[6])
    nt.links.new(grain_ramp.outputs["Color"], mix.inputs[7])
    nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])

    # Slight satin sheen variation across grain & deeper roughness inside mortar seams
    r_map = nt.nodes.new("ShaderNodeMapRange")
    r_map.inputs["From Min"].default_value = 0.0
    r_map.inputs["From Max"].default_value = 1.0
    r_map.inputs["To Min"].default_value = 0.46
    r_map.inputs["To Max"].default_value = 0.64
    nt.links.new(noise.outputs["Fac"], r_map.inputs["Value"])
    nt.links.new(r_map.outputs["Result"], bsdf.inputs["Roughness"])

    # Combine plank bevel mortar + delicate grain bump
    b_mix = nt.nodes.new("ShaderNodeMath")
    b_mix.operation = "MULTIPLY_ADD"
    b_mix.inputs[1].default_value = 0.25
    nt.links.new(noise.outputs["Fac"], b_mix.inputs[0])
    nt.links.new(brick.outputs["Fac"], b_mix.inputs[2])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.16
    bump.inputs["Distance"].default_value = 0.008
    nt.links.new(b_mix.outputs["Value"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_wood_mat(
    name: str,
    col_light: str,
    col_dark: str,
    roughness: float = 0.56,
    scale_vec: tuple[float, float, float] = (3.5, 16.0, 4.0),
    bump_strength: float = 0.14,
) -> bpy.types.Material:
    mat, nt, bsdf = _new_principled_mat(name, col_light, roughness=roughness)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = scale_vec
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 4.2
    noise.inputs["Detail"].default_value = 7.0
    noise.inputs["Roughness"].default_value = 0.58
    noise.inputs["Distortion"].default_value = 0.55
    nt.links.new(mp.outputs["Vector"], noise.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.28
    ramp.color_ramp.elements[0].color = hex_rgba(col_dark)
    ramp.color_ramp.elements[1].position = 0.74
    ramp.color_ramp.elements[1].color = hex_rgba(col_light)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])

    rmap = nt.nodes.new("ShaderNodeMapRange")
    rmap.inputs["To Min"].default_value = max(0.25, roughness - 0.1)
    rmap.inputs["To Max"].default_value = min(0.88, roughness + 0.1)
    nt.links.new(noise.outputs["Fac"], rmap.inputs["Value"])
    nt.links.new(rmap.outputs["Result"], bsdf.inputs["Roughness"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = bump_strength
    bump.inputs["Distance"].default_value = 0.006
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_plaster_wall_mat(name: str, col_a: str, col_b: str, roughness: float = 0.88) -> bpy.types.Material:
    mat, nt, bsdf = _new_principled_mat(name, col_a, roughness=roughness)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 4.5
    noise.inputs["Detail"].default_value = 6.0
    noise.inputs["Roughness"].default_value = 0.65
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.25
    ramp.color_ramp.elements[0].color = hex_rgba(col_b)
    ramp.color_ramp.elements[1].position = 0.78
    ramp.color_ramp.elements[1].color = hex_rgba(col_a)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.07
    bump.inputs["Distance"].default_value = 0.005
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_fabric_mat(
    name: str,
    col_a: str,
    col_b: str,
    weave_scale: float = 48.0,
    roughness: float = 0.88,
    bump_strength: float = 0.22,
) -> bpy.types.Material:
    """Cozy tactile woven upholstery / knit / linen fabric material."""
    mat, nt, bsdf = _new_principled_mat(name, col_a, roughness=roughness)
    tc = nt.nodes.new("ShaderNodeTexCoord")

    wave_x = nt.nodes.new("ShaderNodeTexWave")
    wave_x.wave_type = "BANDS"
    wave_x.bands_direction = "X"
    wave_x.inputs["Scale"].default_value = weave_scale
    wave_x.inputs["Distortion"].default_value = 0.6
    nt.links.new(tc.outputs["Object"], wave_x.inputs["Vector"])

    wave_y = nt.nodes.new("ShaderNodeTexWave")
    wave_y.wave_type = "BANDS"
    wave_y.bands_direction = "Y"
    wave_y.inputs["Scale"].default_value = weave_scale
    wave_y.inputs["Distortion"].default_value = 0.6
    nt.links.new(tc.outputs["Object"], wave_y.inputs["Vector"])

    add_w = nt.nodes.new("ShaderNodeMath")
    add_w.operation = "MULTIPLY_ADD"
    add_w.inputs[1].default_value = 0.5
    nt.links.new(wave_x.outputs["Fac"], add_w.inputs[0])
    nt.links.new(wave_y.outputs["Fac"], add_w.inputs[2])

    # Macro mottled softness so cushions look warmly hand-shaded
    macro = nt.nodes.new("ShaderNodeTexNoise")
    macro.inputs["Scale"].default_value = 5.0
    macro.inputs["Detail"].default_value = 4.0
    nt.links.new(tc.outputs["Object"], macro.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.25
    ramp.color_ramp.elements[0].color = hex_rgba(col_b)
    ramp.color_ramp.elements[1].position = 0.78
    ramp.color_ramp.elements[1].color = hex_rgba(col_a)
    nt.links.new(macro.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = bump_strength
    bump.inputs["Distance"].default_value = 0.005
    nt.links.new(add_w.outputs["Value"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_metal_mat(name: str, base_hex: str, roughness: float = 0.30, metallic: float = 0.90):
    mat, nt, bsdf = _new_principled_mat(name, base_hex, roughness=roughness, metallic=metallic)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 18.0
    noise.inputs["Detail"].default_value = 5.0
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

    rmap = nt.nodes.new("ShaderNodeMapRange")
    rmap.inputs["To Min"].default_value = max(0.16, roughness - 0.07)
    rmap.inputs["To Max"].default_value = min(0.55, roughness + 0.08)
    nt.links.new(noise.outputs["Fac"], rmap.inputs["Value"])
    nt.links.new(rmap.outputs["Result"], bsdf.inputs["Roughness"])
    return mat


def make_foliage_mat(name: str, col_mid: str, col_tip: str, roughness: float = 0.56):
    mat, nt, bsdf = _new_principled_mat(name, col_mid, roughness=roughness)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 9.0
    noise.inputs["Detail"].default_value = 6.0
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.25
    ramp.color_ramp.elements[0].color = hex_rgba(col_mid)
    ramp.color_ramp.elements[1].position = 0.78
    ramp.color_ramp.elements[1].color = hex_rgba(col_tip)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.14
    bump.inputs["Distance"].default_value = 0.004
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_ceramic_mat(name: str, base_hex: str, roughness: float = 0.34):
    mat, _, _ = _new_principled_mat(name, base_hex, roughness=roughness, metallic=0.0)
    return mat


def make_braided_rug_mat() -> bpy.types.Material:
    """Concentric storybook braided oval/round rug centered at (0, -0.05) with soft sage & terracotta rings."""
    mat, nt, bsdf = _new_principled_mat("src_braided_rug", "#F0E7D8", roughness=0.92)
    tc = nt.nodes.new("ShaderNodeTexCoord")

    # Shift coordinates to rug center (0, -0.05, 0)
    sub = nt.nodes.new("ShaderNodeVectorMath")
    sub.operation = "SUBTRACT"
    sub.inputs[1].default_value = (0.0, -0.05, 0.0)
    nt.links.new(tc.outputs["Object"], sub.inputs[0])

    # Radial distance in XY
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(sub.outputs["Vector"], sep.inputs["Vector"])
    comb_xy = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(sep.outputs["X"], comb_xy.inputs["X"])
    nt.links.new(sep.outputs["Y"], comb_xy.inputs["Y"])
    radial_len = nt.nodes.new("ShaderNodeVectorMath")
    radial_len.operation = "LENGTH"
    nt.links.new(comb_xy.outputs["Vector"], radial_len.inputs[0])

    # Normalize radius by 1.36 m
    norm_r = nt.nodes.new("ShaderNodeMath")
    norm_r.operation = "DIVIDE"
    norm_r.inputs[1].default_value = 1.36
    nt.links.new(radial_len.outputs["Value"], norm_r.inputs[0])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.interpolation = "LINEAR"
    elems = ramp.color_ramp.elements
    elems[0].position = 0.0
    elems[0].color = hex_rgba("#F4ECDE")
    elems[1].position = 0.56
    elems[1].color = hex_rgba("#EDE2CE")
    e2 = ramp.color_ramp.elements.new(0.60)
    e2.color = hex_rgba("#C9D6C4")  # Soft sage band
    e3 = ramp.color_ramp.elements.new(0.71)
    e3.color = hex_rgba("#C5D2BF")
    e4 = ramp.color_ramp.elements.new(0.74)
    e4.color = hex_rgba("#EFE5D4")
    e5 = ramp.color_ramp.elements.new(0.80)
    e5.color = hex_rgba("#D6997F")  # Terracotta accent stripe
    e6 = ramp.color_ramp.elements.new(0.87)
    e6.color = hex_rgba("#CF9076")
    e7 = ramp.color_ramp.elements.new(0.90)
    e7.color = hex_rgba("#E8DAC5")  # Braided cream outer trim
    nt.links.new(norm_r.outputs["Value"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])

    # Concentric braided cord bump + subtle yarn noise
    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.wave_type = "RINGS"
    wave.rings_direction = "Z"
    wave.inputs["Scale"].default_value = 26.0
    wave.inputs["Distortion"].default_value = 1.2
    wave.inputs["Detail"].default_value = 3.0
    nt.links.new(sub.outputs["Vector"], wave.inputs["Vector"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.28
    bump.inputs["Distance"].default_value = 0.008
    nt.links.new(wave.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


# =============================================================================
# Architectural Shell + Furniture Builders (Aligned to `RoomWorld` Colliders!)
# =============================================================================


def build_room_shell_and_furniture(mats: dict) -> list:
    """Builds the static architectural shell + core furniture (baked together for real Cycles corner AO!)."""
    parts = []

    # 1. Wide-plank oak floor (4.4 x 4.4 m, top strictly at Z = 0.0)
    parts.append(
        make_beveled_box(
            "floor_slab",
            (4.44, 4.44, 0.08),
            (0.0, 0.0, -0.04),
            bevel_w=0.006,
            bevel_segs=1,
            mat=mats["oak_floor"],
            smooth=False,
        )
    )

    # 2. Storybook Cutaway Oak Diorama Outer Plinth & Framing Trim
    # Gives orbiting a luxurious Captain-Toad / Pixar miniature dollhouse finish!
    parts.append(
        make_beveled_box(
            "diorama_base",
            (4.68, 4.68, 0.12),
            (0.0, 0.0, -0.10),
            bevel_w=0.025,
            bevel_segs=2,
            mat=mats["walnut_dark"],
        )
    )
    # Front oak floor threshold lip at Y = -2.24
    parts.append(
        make_beveled_box(
            "diorama_front_lip",
            (4.62, 0.09, 0.032),
            (0.0, -2.24, -0.008),
            bevel_w=0.008,
            bevel_segs=2,
            mat=mats["walnut_dark"],
        )
    )

    # 3. Braided Cozy Flatweave Rug (flush 2.0 mm thickness so top sits at Z = +0.002 m — zero Z-fighting
    # against the Z = 0.0 oak floor, keeps DinoActor contact shadow at y = 0.003 m cleanly visible, and
    # never buries delicate Mini Pterodactyl talons or ground toys!)
    bm_rug = bmesh.new()
    bmesh.ops.create_cone(
        bm_rug,
        cap_ends=True,
        cap_tris=False,
        segments=48,
        radius1=1.38,
        radius2=1.36,
        depth=0.002,
    )
    # Soft micro-bevel on outer rim
    top_edges = [e for e in bm_rug.edges if all(v.co.z > 0.0004 for v in e.verts)]
    bmesh.ops.bevel(
        bm_rug,
        geom=top_edges,
        offset=0.0015,
        segments=2,
        profile=0.5,
        affect="EDGES",
        clamp_overlap=True,
    )
    bmesh.ops.translate(bm_rug, vec=(0.0, -0.05, 0.001), verts=bm_rug.verts)
    parts.append(create_mesh_object("braided_rug", bm_rug, mat=mats["braided_rug"], smooth=True))

    # 4. Back Wall (Y = +2.20..+2.36) + Right Wall (X = +2.20..+2.36)
    parts.append(
        make_beveled_box(
            "back_wall",
            (4.56, 0.16, 2.40),
            (0.0, 2.28, 1.20),
            bevel_w=0.006,
            bevel_segs=1,
            mat=mats["plaster"],
            smooth=False,
        )
    )
    parts.append(
        make_beveled_box(
            "right_wall",
            (0.16, 4.56, 2.40),
            (2.28, 0.0, 1.20),
            bevel_w=0.006,
            bevel_segs=1,
            mat=mats["plaster"],
            smooth=False,
        )
    )

    # 5. Left Wall (X = -2.36..-2.20) WITH TRUE 3D SEAMLESS RECESSED WINDOW CUTOUT!
    # Build the 4 surrounding boxes with bevel_w=0.0 (zero interior seam grooves!) so plaster is 100% seamless.
    # Window opening: Y in [-0.225, +0.925] (width 1.15, center Y = +0.35), Z in [0.95, 1.93] (height 0.98, center Z = 1.44)
    parts.append(
        make_beveled_box(
            "left_wall_bot",
            (0.16, 4.56, 0.95),
            (-2.28, 0.0, 0.475),
            bevel_w=0.0,
            mat=mats["plaster"],
            smooth=False,
        )
    )
    parts.append(
        make_beveled_box(
            "left_wall_top",
            (0.16, 4.56, 0.47),
            (-2.28, 0.0, 2.165),
            bevel_w=0.0,
            mat=mats["plaster"],
            smooth=False,
        )
    )
    parts.append(
        make_beveled_box(
            "left_wall_front_pier",
            (0.16, 2.055, 0.98),
            (-2.28, -1.2525, 1.44),
            bevel_w=0.0,
            mat=mats["plaster"],
            smooth=False,
        )
    )
    parts.append(
        make_beveled_box(
            "left_wall_back_pier",
            (0.16, 1.355, 0.98),
            (-2.28, 1.6025, 1.44),
            bevel_w=0.0,
            mat=mats["plaster"],
            smooth=False,
        )
    )

    # Outer Walnut Diorama Cutaway Shell Cap (clean dark oak trim along wall tops & front edges!)
    parts.append(
        make_beveled_box(
            "cutaway_top_back",
            (4.74, 0.20, 0.05),
            (0.0, 2.28, 2.42),
            bevel_w=0.01,
            bevel_segs=2,
            mat=mats["walnut_dark"],
        )
    )
    parts.append(
        make_beveled_box(
            "cutaway_top_left",
            (0.20, 4.74, 0.05),
            (-2.28, 0.0, 2.42),
            bevel_w=0.01,
            bevel_segs=2,
            mat=mats["walnut_dark"],
        )
    )
    parts.append(
        make_beveled_box(
            "cutaway_top_right",
            (0.20, 4.74, 0.05),
            (2.28, 0.0, 2.42),
            bevel_w=0.01,
            bevel_segs=2,
            mat=mats["walnut_dark"],
        )
    )
    parts.append(
        make_beveled_box(
            "cutaway_front_edge_L",
            (0.20, 0.06, 2.46),
            (-2.28, -2.28, 1.21),
            bevel_w=0.01,
            bevel_segs=2,
            mat=mats["walnut_dark"],
        )
    )
    parts.append(
        make_beveled_box(
            "cutaway_front_edge_R",
            (0.20, 0.06, 2.46),
            (2.28, -2.28, 1.21),
            bevel_w=0.01,
            bevel_segs=2,
            mat=mats["walnut_dark"],
        )
    )

    # 6. Cozy Cream Wainscoting Paneling, Chair Rails & Baseboards across all 3 walls!
    # Back wall wainscoting + chair rail + baseboard
    parts.append(
        make_beveled_box(
            "wainscot_back",
            (4.40, 0.022, 0.86),
            (0.0, 2.189, 0.43),
            bevel_w=0.004,
            bevel_segs=1,
            mat=mats["cream_trim"],
            smooth=False,
        )
    )
    parts.append(
        make_beveled_box(
            "chair_rail_back",
            (4.42, 0.042, 0.045),
            (0.0, 2.182, 0.875),
            bevel_w=0.008,
            bevel_segs=2,
            mat=mats["cream_trim"],
        )
    )
    parts.append(
        make_beveled_box(
            "baseboard_back",
            (4.42, 0.036, 0.11),
            (0.0, 2.184, 0.055),
            bevel_w=0.006,
            bevel_segs=2,
            mat=mats["cream_trim"],
        )
    )
    # Recessed decorative wainscoting stiles on back wall
    for sx in (-1.65, -0.82, 0.0, 0.82, 1.65):
        parts.append(
            make_beveled_box(
                f"stile_back_{sx:.1f}",
                (0.055, 0.016, 0.72),
                (sx, 2.176, 0.48),
                bevel_w=0.004,
                bevel_segs=1,
                mat=mats["cream_trim"],
            )
        )

    # Left & Right wall wainscoting + chair rails + baseboards + stiles
    for side_sign, tag in ((-1.0, "L"), (1.0, "R")):
        parts.append(
            make_beveled_box(
                f"wainscot_{tag}",
                (0.022, 4.40, 0.86),
                (side_sign * 2.189, 0.0, 0.43),
                bevel_w=0.004,
                bevel_segs=1,
                mat=mats["cream_trim"],
                smooth=False,
            )
        )
        parts.append(
            make_beveled_box(
                f"chair_rail_{tag}",
                (0.042, 4.42, 0.045),
                (side_sign * 2.182, 0.0, 0.875),
                bevel_w=0.008,
                bevel_segs=2,
                mat=mats["cream_trim"],
            )
        )
        parts.append(
            make_beveled_box(
                f"baseboard_{tag}",
                (0.036, 4.42, 0.11),
                (side_sign * 2.184, 0.0, 0.055),
                bevel_w=0.006,
                bevel_segs=2,
                mat=mats["cream_trim"],
            )
        )
        for sy in (-1.55, -0.55, 0.45, 1.45):
            parts.append(
                make_beveled_box(
                    f"stile_{tag}_{sy:.1f}",
                    (0.016, 0.055, 0.72),
                    (side_sign * 2.176, sy, 0.48),
                    bevel_w=0.004,
                    bevel_segs=1,
                    mat=mats["cream_trim"],
                )
            )

    # 7. Sunlit Mullioned Window Frame, Deep Sill, Brass Curtain Rod & Tiny Sill Succulent!
    # Opening centered at Y = +0.35, Z = 1.44 (W = 1.15, H = 0.98)
    parts.append(
        make_beveled_box(
            "win_sill",
            (0.26, 1.32, 0.046),
            (-2.22, 0.35, 0.945),
            bevel_w=0.010,
            bevel_segs=2,
            mat=mats["cream_trim"],
        )
    )
    parts.append(
        make_beveled_box(
            "win_top_casing",
            (0.20, 1.30, 0.068),
            (-2.24, 0.35, 1.955),
            bevel_w=0.010,
            bevel_segs=2,
            mat=mats["cream_trim"],
        )
    )
    parts.append(
        make_beveled_box(
            "win_side_front",
            (0.20, 0.068, 1.04),
            (-2.24, -0.255, 1.44),
            bevel_w=0.009,
            bevel_segs=2,
            mat=mats["cream_trim"],
        )
    )
    parts.append(
        make_beveled_box(
            "win_side_back",
            (0.20, 0.068, 1.04),
            (-2.24, 0.955, 1.44),
            bevel_w=0.009,
            bevel_segs=2,
            mat=mats["cream_trim"],
        )
    )
    # Recessed interior wooden cross mullions (offset slightly in X so cross intersection never causes dark AO z-fight!)
    parts.append(
        make_beveled_box(
            "win_mullion_v",
            (0.032, 0.032, 0.97),
            (-2.26, 0.35, 1.44),
            bevel_w=0.005,
            bevel_segs=1,
            mat=mats["cream_trim"],
        )
    )
    parts.append(
        make_beveled_box(
            "win_mullion_h",
            (0.024, 1.14, 0.030),
            (-2.268, 0.35, 1.48),
            bevel_w=0.005,
            bevel_segs=1,
            mat=mats["cream_trim"],
        )
    )
    # Brushed-brass curtain rod + end finials above window (extended cleanly for wide non-clipping drapes!)
    parts.append(
        make_cylinder(
            "curtain_rod",
            0.014,
            0.014,
            1.90,
            (-2.07, 0.35, 2.06),
            segs=12,
            mat=mats["brass"],
            rot_euler=(math.pi * 0.5, 0.0, 0.0),
        )
    )
    for fy in (-0.62, 1.32):
        bm_fin = bmesh.new()
        bmesh.ops.create_uvsphere(bm_fin, u_segments=12, v_segments=8, radius=0.028)
        bmesh.ops.translate(bm_fin, vec=(-2.07, fy, 2.06), verts=bm_fin.verts)
        parts.append(create_mesh_object(f"curtain_finial_{fy:.2f}", bm_fin, mat=mats["brass"]))
        parts.append(
            make_beveled_box(
                f"curtain_bracket_{fy:.2f}",
                (0.14, 0.022, 0.034),
                (-2.14, fy * 0.88 + 0.04, 2.06),
                bevel_w=0.004,
                bevel_segs=1,
                mat=mats["brass"],
            )
        )

    # Cute tiny terracotta succulent pot on the front end of the window sill!
    parts.append(
        make_cylinder("sill_pot", 0.034, 0.044, 0.068, (-2.16, -0.10, 1.002), segs=14, mat=mats["terracotta_pot"])
    )
    for i in range(6):
        ang = i * (2.0 * math.pi / 6.0)
        bm_leaf = bmesh.new()
        bmesh.ops.create_uvsphere(bm_leaf, u_segments=8, v_segments=6, radius=1.0)
        bmesh.ops.scale(bm_leaf, vec=(0.028, 0.016, 0.012), verts=bm_leaf.verts)
        bmesh.ops.rotate(bm_leaf, matrix=Euler((0.0, -0.35, ang), "XYZ").to_matrix(), verts=bm_leaf.verts)
        bmesh.ops.translate(
            bm_leaf,
            vec=(-2.16 + math.cos(ang) * 0.022, -0.10 + math.sin(ang) * 0.022, 1.045),
            verts=bm_leaf.verts,
        )
        parts.append(create_mesh_object(f"sill_succ_{i}", bm_leaf, mat=mats["foliage"]))

    # 8. High-Altitude Floating Oak Wall Shelf (top strictly Z = 1.50m, Y = +2.03, center X = 0)
    parts.append(
        make_beveled_box(
            "wall_shelf",
            (1.36, 0.26, 0.046),
            (0.0, 2.04, 1.477),
            bevel_w=0.010,
            bevel_segs=2,
            mat=mats["oak_furniture"],
        )
    )
    for bx in (-0.48, 0.48):
        parts.append(
            make_beveled_box(
                f"shelf_bracket_v_{bx:.2f}",
                (0.028, 0.028, 0.16),
                (bx, 2.16, 1.38),
                bevel_w=0.005,
                bevel_segs=1,
                mat=mats["brass"],
            )
        )
        parts.append(
            make_beveled_box(
                f"shelf_bracket_h_{bx:.2f}",
                (0.028, 0.20, 0.024),
                (bx, 2.07, 1.445),
                bevel_w=0.005,
                bevel_segs=1,
                mat=mats["brass"],
            )
        )
    # Cozy miniature storybooks tucked at far left of shelf (X = -0.58..-0.45 — keeps center free for Ptero roost!)
    book_specs = [
        (-0.58, 0.036, 0.16, 0.19, 0.0, mats["book_teal"]),
        (-0.535, 0.034, 0.15, 0.17, 0.04, mats["book_mustard"]),
        (-0.48, 0.032, 0.14, 0.15, -0.18, mats["book_coral"]),
    ]
    for bi, (bx, bw, bd, bh, tilt, bmat) in enumerate(book_specs):
        parts.append(
            make_beveled_box(
                f"shelf_book_{bi}",
                (bw, bd, bh),
                (bx, 2.04, 1.50 + bh * 0.5),
                bevel_w=0.005,
                bevel_segs=1,
                mat=bmat,
                rot_euler=(0.0, tilt, 0.0),
            )
        )
    # Small glazed ceramic pot + lush Ghibli trailing pothos ivy on far right of shelf (X = +0.53)
    parts.append(
        make_cylinder("shelf_pot", 0.046, 0.058, 0.095, (0.53, 2.03, 1.547), segs=14, mat=mats["ceramic_cream"])
    )
    # Crown foliage tuft inside pot
    for ci in range(5):
        cang = ci * (2.0 * math.pi / 5.0)
        bm_cl = bmesh.new()
        bmesh.ops.create_uvsphere(bm_cl, u_segments=8, v_segments=6, radius=1.0)
        bmesh.ops.scale(bm_cl, vec=(0.036, 0.026, 0.012), verts=bm_cl.verts)
        bmesh.ops.rotate(bm_cl, matrix=Euler((0.25, -0.3, cang), "XYZ").to_matrix(), verts=bm_cl.verts)
        bmesh.ops.translate(
            bm_cl,
            vec=(0.53 + math.cos(cang) * 0.035, 2.03 + math.sin(cang) * 0.035, 1.605),
            verts=bm_cl.verts,
        )
        parts.append(create_mesh_object(f"shelf_crown_leaf_{ci}", bm_cl, mat=mats["foliage"]))
    # Delicate slender trailing vines with tiny alternating heart-shaped leaves
    for ti, (vx_off, vy_off, v_drop) in enumerate([(-0.04, -0.05, 0.16), (0.02, -0.06, 0.21), (0.06, -0.03, 0.13)]):
        p0 = Vector((0.53 + vx_off * 0.5, 2.01, 1.595))
        p1 = Vector((0.53 + vx_off * 1.1, 1.92 + vy_off * 0.4, 1.53))
        p2 = Vector((0.53 + vx_off * 1.35, 1.89 + vy_off * 0.6, 1.50 - v_drop))
        parts.append(make_lofted_tube(f"shelf_vine_{ti}", [p0, p1, p2], [0.005, 0.004, 0.003], ring_segs=5, mat=mats["foliage_dark"]))
        for li in range(4):
            t = 0.25 + li * 0.24
            lp = p0.lerp(p1, min(1.0, t * 2.0)) if t < 0.5 else p1.lerp(p2, (t - 0.5) * 2.0)
            bm_vl = bmesh.new()
            bmesh.ops.create_uvsphere(bm_vl, u_segments=7, v_segments=5, radius=1.0)
            bmesh.ops.scale(bm_vl, vec=(0.022, 0.016, 0.006), verts=bm_vl.verts)
            bmesh.ops.rotate(
                bm_vl,
                matrix=Euler((0.55, 0.35 if li % 2 == 0 else -0.35, (li - 1.5) * 0.5), "XYZ").to_matrix(),
                verts=bm_vl.verts,
            )
            bmesh.ops.translate(
                bm_vl,
                vec=(lp.x + (0.015 if li % 2 == 0 else -0.015), lp.y - 0.012, lp.z),
                verts=bm_vl.verts,
            )
            parts.append(create_mesh_object(f"shelf_vine_leaf_{ti}_{li}", bm_vl, mat=mats["foliage"]))

    # 9. Plush Mid-Century Terracotta Sofa (seat top strictly Z = 0.43m, back top Z = 0.81m, Y in [1.24, 2.06])
    # 4 Tapered Mid-Century Oak Legs + Brass Feet
    for lx, ly in ((-0.84, 1.34), (0.84, 1.34), (-0.84, 1.96), (0.84, 1.96)):
        parts.append(make_cylinder(f"sofa_leg_{lx:.1f}_{ly:.1f}", 0.020, 0.030, 0.11, (lx, ly, 0.055), segs=10, mat=mats["oak_furniture"]))
        parts.append(make_cylinder(f"sofa_foot_{lx:.1f}_{ly:.1f}", 0.021, 0.022, 0.026, (lx, ly, 0.013), segs=10, mat=mats["brass"]))

    # Sculpted oak under-rail apron (sits cleanly beneath deck & armrests with zero coplanar overlap!)
    parts.append(
        make_beveled_box(
            "sofa_oak_apron",
            (1.94, 0.78, 0.055),
            (0.0, 1.65, 0.125),
            bevel_w=0.010,
            bevel_segs=2,
            mat=mats["oak_furniture"],
        )
    )
    # Softly upholstered sofa base deck (nested strictly between left/right armrests so zero dark corner AO!)
    parts.append(
        make_beveled_box(
            "sofa_deck",
            (1.68, 0.78, 0.135),
            (0.0, 1.65, 0.215),
            bevel_w=0.024,
            bevel_segs=3,
            mat=mats["sofa_terracotta"],
        )
    )
    # 2 Plump Rounded Seat Cushions (top strictly Z = 0.43m!)
    for sx, tag in ((-0.418, "L"), (0.418, "R")):
        parts.append(
            make_beveled_box(
                f"sofa_seat_{tag}",
                (0.828, 0.72, 0.165),
                (sx, 1.60, 0.3475),
                bevel_w=0.044,
                bevel_segs=3,
                mat=mats["sofa_cushion"],
            )
        )
    # Sculpted Back Frame + 2 Tufted Back Cushions (top Z = 0.81m for Ptero high roost!)
    parts.append(
        make_beveled_box(
            "sofa_back_frame",
            (1.70, 0.18, 0.56),
            (0.0, 1.98, 0.53),
            bevel_w=0.040,
            bevel_segs=3,
            mat=mats["sofa_terracotta"],
        )
    )
    for sx, tag in ((-0.415, "L"), (0.415, "R")):
        parts.append(
            make_beveled_box(
                f"sofa_back_pillow_{tag}",
                (0.815, 0.16, 0.40),
                (sx, 1.85, 0.60),
                bevel_w=0.050,
                bevel_segs=3,
                mat=mats["sofa_cushion"],
                rot_euler=(-0.10, 0.0, 0.0),
            )
        )
    # Rounded Plush Armrests (left & right, starting cleanly above oak apron at Z = 0.155!)
    for sx, tag in ((-0.92, "L"), (0.92, "R")):
        parts.append(
            make_beveled_box(
                f"sofa_arm_{tag}",
                (0.18, 0.82, 0.44),
                (sx, 1.66, 0.375),
                bevel_w=0.052,
                bevel_segs=3,
                mat=mats["sofa_terracotta"],
            )
        )
    # Cozy Folded Knitted Sage-Cream Throw Blanket draped richly over the Left Sofa Arm!
    blanket_pts = [
        Vector((-1.028, 1.44, 0.22)),
        Vector((-1.032, 1.44, 0.46)),
        Vector((-0.985, 1.44, 0.612)),
        Vector((-0.845, 1.44, 0.610)),
        Vector((-0.812, 1.44, 0.46)),
    ]
    bm_bl = bmesh.new()
    width_y = 0.42
    rings_bl = []
    for pt in blanket_pts:
        row = []
        for s in range(7):
            fy = -0.5 + s / 6.0
            ripple = 0.008 * math.sin(s * 1.7)
            row.append(bm_bl.verts.new(Vector((pt.x + ripple, pt.y + fy * width_y, pt.z))))
        rings_bl.append(row)
    for r in range(len(rings_bl) - 1):
        for s in range(6):
            bm_bl.faces.new((rings_bl[r][s], rings_bl[r][s + 1], rings_bl[r + 1][s + 1], rings_bl[r + 1][s]))
    bmesh.ops.solidify(bm_bl, geom=list(bm_bl.faces), thickness=0.022)
    parts.append(create_mesh_object("sofa_knit_blanket", bm_bl, mat=mats["knit_cream"], smooth=True))

    # 10. Sculpted Mid-Century Oak Coffee Table (top strictly Z = 0.48m, center Blender (1.44, +0.45, 0.46))
    # Open underneath for Under-Table Hideout & Peek-a-Boo!
    parts.append(
        make_beveled_box(
            "coffee_table_top",
            (0.76, 0.66, 0.044),
            (1.44, 0.45, 0.458),
            bevel_w=0.016,
            bevel_segs=3,
            mat=mats["oak_furniture"],
        )
    )
    # Recessed slender oak apron under tabletop (leaves 0.41m full head clearance under table!)
    parts.append(
        make_beveled_box(
            "coffee_table_apron",
            (0.64, 0.54, 0.026),
            (1.44, 0.45, 0.426),
            bevel_w=0.006,
            bevel_segs=1,
            mat=mats["oak_furniture"],
        )
    )
    # 4 Gently Splayed Tapered Mid-Century Legs + Brass Foot Caps
    for lx, ly, rx, ry in (
        (1.12, 0.72, -0.05, -0.05),
        (1.76, 0.72, -0.05, 0.05),
        (1.12, 0.18, 0.05, -0.05),
        (1.76, 0.18, 0.05, 0.05),
    ):
        parts.append(
            make_cylinder(
                f"table_leg_{lx:.2f}_{ly:.2f}",
                0.017,
                0.026,
                0.44,
                (lx, ly, 0.22),
                segs=10,
                mat=mats["oak_furniture"],
                rot_euler=(rx, ry, 0.0),
            )
        )
        parts.append(
            make_cylinder(
                f"table_foot_{lx:.2f}_{ly:.2f}",
                0.018,
                0.019,
                0.032,
                (lx, ly, 0.016),
                segs=10,
                mat=mats["brass"],
            )
        )
    # Cozy storybook & ceramic cocoa mug + mini biscuit plate neatly tucked on the far back-right corner of the table
    # (Leaves the whole left/center of the tabletop open for dino hops!)
    parts.append(
        make_beveled_box(
            "table_book_1",
            (0.18, 0.23, 0.024),
            (1.66, 0.61, 0.492),
            bevel_w=0.004,
            bevel_segs=1,
            mat=mats["book_teal"],
            rot_euler=(0.0, 0.0, 0.22),
        )
    )
    parts.append(
        make_cylinder("table_coaster", 0.048, 0.048, 0.006, (1.68, 0.32, 0.483), segs=16, mat=mats["walnut_dark"])
    )
    parts.append(
        make_cylinder("table_mug", 0.034, 0.038, 0.072, (1.68, 0.32, 0.522), segs=16, mat=mats["ceramic_cream"])
    )
    # Tiny glazed biscuit saucer + mini dino biscuit beside the cocoa mug
    parts.append(
        make_cylinder("table_saucer", 0.052, 0.062, 0.010, (1.53, 0.26, 0.485), segs=16, mat=mats["ceramic_cream"])
    )
    parts.append(
        make_cylinder("table_biscuit", 0.032, 0.030, 0.012, (1.53, 0.26, 0.496), segs=12, mat=mats["oak_furniture"])
    )

    # 11. Arched Brass & Oak Floor Lamp Stand (tucked cleanly into back-left corner illuminating the Record Credenza!)
    parts.append(make_cylinder("lamp_base_wood", 0.165, 0.148, 0.040, (-1.92, 1.92, 0.020), segs=20, mat=mats["walnut_dark"]))
    parts.append(make_cylinder("lamp_base_ring", 0.115, 0.098, 0.022, (-1.92, 1.92, 0.050), segs=16, mat=mats["brass"]))
    lamp_arch_pts = [
        Vector((-1.92, 1.92, 0.06)),
        Vector((-1.92, 1.92, 0.98)),
        Vector((-1.90, 1.90, 1.50)),
        Vector((-1.82, 1.80, 1.80)),
        Vector((-1.68, 1.66, 1.89)),
        Vector((-1.58, 1.56, 1.78)),
    ]
    lamp_arch_rad = [0.016, 0.014, 0.013, 0.012, 0.011, 0.010]
    parts.append(make_lofted_tube("lamp_brass_arch", lamp_arch_pts, lamp_arch_rad, ring_segs=8, mat=mats["brass"]))

    # 11B. Back-Left Vintage Oak Record Player Credenza & Vinyl Collection (-1.46, +1.88, top Z = 0.56m)
    # 4 tapered oak legs + brass feet
    for lx, ly in ((-1.71, 1.74), (-1.21, 1.74), (-1.71, 2.02), (-1.21, 2.02)):
        parts.append(make_cylinder(f"rec_leg_{lx:.2f}_{ly:.2f}", 0.014, 0.021, 0.14, (lx, ly, 0.07), segs=8, mat=mats["oak_furniture"]))
        parts.append(make_cylinder(f"rec_foot_{lx:.2f}_{ly:.2f}", 0.015, 0.016, 0.024, (lx, ly, 0.012), segs=8, mat=mats["brass"]))
    # Credenza carcass (bottom slab, top slab, back panel, side walls & center divider)
    parts.append(make_beveled_box("rec_bot", (0.60, 0.36, 0.030), (-1.46, 1.88, 0.155), bevel_w=0.006, bevel_segs=1, mat=mats["oak_furniture"]))
    parts.append(make_beveled_box("rec_top", (0.62, 0.38, 0.032), (-1.46, 1.88, 0.544), bevel_w=0.008, bevel_segs=2, mat=mats["oak_furniture"]))
    parts.append(make_beveled_box("rec_back", (0.58, 0.022, 0.38), (-1.46, 2.05, 0.35), bevel_w=0.004, bevel_segs=1, mat=mats["walnut_dark"]))
    for sx in (-1.745, -1.175):
        parts.append(make_beveled_box(f"rec_side_{sx:.2f}", (0.028, 0.35, 0.38), (sx, 1.88, 0.35), bevel_w=0.005, bevel_segs=1, mat=mats["oak_furniture"]))
    parts.append(make_beveled_box("rec_div", (0.024, 0.33, 0.36), (-1.38, 1.88, 0.35), bevel_w=0.004, bevel_segs=1, mat=mats["oak_furniture"]))
    # Cozy right-side drawer front + brass pull knob
    parts.append(make_beveled_box("rec_drawer", (0.18, 0.022, 0.15), (-1.275, 1.71, 0.25), bevel_w=0.005, bevel_segs=1, mat=mats["cream_trim"]))
    parts.append(make_cylinder("rec_knob", 0.012, 0.014, 0.022, (-1.275, 1.692, 0.25), segs=10, mat=mats["brass"], rot_euler=(math.pi * 0.5, 0.0, 0.0)))
    # Horizontal stacked storybooks in upper-right cubby
    parts.append(make_beveled_box("rec_cubby_book_1", (0.16, 0.22, 0.026), (-1.275, 1.86, 0.36), bevel_w=0.004, bevel_segs=1, mat=mats["book_coral"]))
    parts.append(make_beveled_box("rec_cubby_book_2", (0.14, 0.20, 0.024), (-1.275, 1.85, 0.387), bevel_w=0.004, bevel_segs=1, mat=mats["book_mustard"], rot_euler=(0.0, 0.0, 0.08)))
    # 6 colorful leaning vinyl LP sleeves in the left cubby!
    vinyl_specs = [
        (-1.69, 0.02, mats["book_teal"]),
        (-1.65, 0.04, mats["book_mustard"]),
        (-1.61, 0.06, mats["book_coral"]),
        (-1.57, 0.09, mats["cream_trim"]),
        (-1.52, 0.14, mats["pillow_sage"]),
        (-1.46, 0.20, mats["book_teal"]),
    ]
    for vi, (vx, vtilt, vmat) in enumerate(vinyl_specs):
        parts.append(
            make_beveled_box(
                f"rec_vinyl_{vi}",
                (0.014, 0.27, 0.28),
                (vx, 1.86, 0.312),
                bevel_w=0.003,
                bevel_segs=1,
                mat=vmat,
                rot_euler=(0.0, vtilt, 0.0),
            )
        )
    # Vintage Walnut Turntable Plinth sitting on top of the credenza (top at Z = 0.602m)
    parts.append(make_beveled_box("turntable_plinth", (0.37, 0.29, 0.042), (-1.46, 1.87, 0.581), bevel_w=0.007, bevel_segs=2, mat=mats["walnut_dark"]))
    parts.append(make_cylinder("turntable_platter", 0.122, 0.122, 0.008, (-1.49, 1.86, 0.604), segs=24, mat=mats["brass"]))
    # Front brass control dials on turntable
    for kx in (-1.33, -1.295):
        parts.append(make_cylinder(f"turntable_knob_{kx:.3f}", 0.011, 0.010, 0.014, (kx, 1.76, 0.608), segs=10, mat=mats["brass"]))
    # Small ceramic candle beside turntable on right edge of credenza
    parts.append(make_cylinder("rec_candle_jar", 0.032, 0.035, 0.062, (-1.21, 1.89, 0.591), segs=12, mat=mats["ceramic_cream"]))
    parts.append(make_cylinder("rec_candle_wax", 0.026, 0.026, 0.012, (-1.21, 1.89, 0.620), segs=10, mat=mats["pillow_mustard"]))

    # 11C. Cozy Woven Macrame Wall Hanging on Left Wall Back Pier (X = -2.16, Y = 1.68, Z = 1.52)
    parts.append(
        make_cylinder(
            "macrame_dowel",
            0.011,
            0.011,
            0.40,
            (-2.165, 1.68, 1.72),
            segs=8,
            mat=mats["oak_furniture"],
            rot_euler=(math.pi * 0.5, 0.0, 0.0),
        )
    )
    # Hanging triangular cord from brass wall pin
    parts.append(make_cylinder("macrame_pin", 0.012, 0.012, 0.018, (-2.178, 1.68, 1.84), segs=8, mat=mats["brass"], rot_euler=(0.0, math.pi * 0.5, 0.0)))
    for sy_dir in (-1.0, 1.0):
        parts.append(
            make_lofted_tube(
                f"macrame_cord_{sy_dir:.0f}",
                [Vector((-2.17, 1.68, 1.84)), Vector((-2.165, 1.68 + sy_dir * 0.16, 1.72))],
                [0.004, 0.004],
                ring_segs=5,
                mat=mats["knit_cream"],
            )
        )
    # Layered chevron tapestry cloth + terracotta woven accent band + 5 hanging fringe tassels
    parts.append(make_beveled_box("macrame_body", (0.018, 0.30, 0.34), (-2.168, 1.68, 1.53), bevel_w=0.005, bevel_segs=1, mat=mats["knit_cream"]))
    parts.append(make_beveled_box("macrame_band", (0.022, 0.28, 0.068), (-2.164, 1.68, 1.55), bevel_w=0.004, bevel_segs=1, mat=mats["sofa_terracotta"]))
    parts.append(make_beveled_box("macrame_diamond", (0.024, 0.09, 0.09), (-2.162, 1.68, 1.55), bevel_w=0.004, bevel_segs=1, mat=mats["pillow_mustard"], rot_euler=(math.pi * 0.25, 0.0, 0.0)))
    for fi in range(5):
        fy = 1.55 + fi * 0.065
        drop = 0.13 + (0.055 if fi == 2 else (0.03 if fi in (1, 3) else 0.0))
        parts.append(make_cylinder(f"macrame_fringe_{fi}", 0.007, 0.011, drop, (-2.166, fy, 1.36 - drop * 0.5), segs=6, mat=mats["knit_cream"]))

    # 11D. Sunlit Window Bench Oak Frame (under left window at X = -1.94, Y = +0.35; cushion top sits strictly at Z = 0.42m!)
    for lx, ly in ((-2.10, -0.15), (-1.78, -0.15), (-2.10, 0.85), (-1.78, 0.85)):
        parts.append(make_cylinder(f"bench_leg_{lx:.2f}_{ly:.2f}", 0.016, 0.024, 0.30, (lx, ly, 0.15), segs=8, mat=mats["oak_furniture"]))
        parts.append(make_cylinder(f"bench_foot_{lx:.2f}_{ly:.2f}", 0.017, 0.018, 0.026, (lx, ly, 0.013), segs=8, mat=mats["brass"]))
    parts.append(
        make_beveled_box(
            "window_bench_frame",
            (0.42, 1.12, 0.054),
            (-1.94, 0.35, 0.315),
            bevel_w=0.010,
            bevel_segs=2,
            mat=mats["oak_furniture"],
        )
    )
    # Lower wooden slat shelf under window bench (tidy folded blanket rolled underneath!)
    parts.append(
        make_beveled_box(
            "window_bench_shelf",
            (0.32, 0.96, 0.022),
            (-1.94, 0.35, 0.115),
            bevel_w=0.004,
            bevel_segs=1,
            mat=mats["oak_furniture"],
        )
    )
    parts.append(
        make_cylinder(
            "window_bench_roll",
            0.055,
            0.055,
            0.34,
            (-1.94, 0.58, 0.178),
            segs=12,
            mat=mats["pillow_sage"],
            rot_euler=(0.0, math.pi * 0.5, 0.12),
        )
    )

    # 11E. Cute Tiny Kid-Sized Lagoon Teal Dino Slippers neatly tucked beside the left sofa front!
    for si, (sx, sy, srot) in enumerate(((-0.68, 1.13, 0.18), (-0.56, 1.11, -0.10))):
        bm_sl = bmesh.new()
        bmesh.ops.create_uvsphere(bm_sl, u_segments=10, v_segments=8, radius=1.0)
        bmesh.ops.scale(bm_sl, vec=(0.040, 0.072, 0.028), verts=bm_sl.verts)
        bmesh.ops.rotate(bm_sl, matrix=Euler((0.0, 0.0, srot), "XYZ").to_matrix(), verts=bm_sl.verts)
        bmesh.ops.translate(bm_sl, vec=(sx, sy, 0.026), verts=bm_sl.verts)
        parts.append(create_mesh_object(f"dino_slipper_{si}", bm_sl, mat=mats["book_teal"]))

    # 12. Back-Right 3-Tier Mid-Century Curiosity Bookshelf (+1.54, +1.96, top Z = 0.90m, cleanly framed beside Monstera!)
    for lx, ly in ((1.24, 1.82), (1.84, 1.82), (1.24, 2.10), (1.84, 2.10)):
        parts.append(make_cylinder(f"shelf3_leg_{lx:.2f}_{ly:.2f}", 0.013, 0.018, 0.14, (lx, ly, 0.07), segs=8, mat=mats["oak_furniture"]))
        parts.append(make_cylinder(f"shelf3_foot_{lx:.2f}_{ly:.2f}", 0.014, 0.015, 0.022, (lx, ly, 0.011), segs=8, mat=mats["brass"]))
        # Slender vertical brass frame posts connecting all 3 oak tiers!
        parts.append(make_cylinder(f"shelf3_post_{lx:.2f}_{ly:.2f}", 0.008, 0.008, 0.78, (lx, ly, 0.52), segs=8, mat=mats["brass"]))
    for ti, tz in enumerate((0.14, 0.52, 0.90)):
        parts.append(
            make_beveled_box(
                f"curio_tier_{ti}",
                (0.68, 0.34, 0.030),
                (1.54, 1.96, tz),
                bevel_w=0.007,
                bevel_segs=2,
                mat=mats["oak_furniture"],
            )
        )
    # Tier 1 (bottom, Z=0.155): cozy wicker storage box + rolled explorer map scrolls!
    parts.append(make_beveled_box("curio_box", (0.26, 0.24, 0.19), (1.38, 1.96, 0.25), bevel_w=0.010, bevel_segs=2, mat=mats["wicker"]))
    for mi, (mx, mz) in enumerate(((1.67, 0.185), (1.74, 0.185), (1.705, 0.238))):
        parts.append(
            make_cylinder(
                f"curio_scroll_{mi}",
                0.025,
                0.025,
                0.24,
                (mx, 1.95, mz),
                segs=10,
                mat=mats["cream_trim"],
                rot_euler=(math.pi * 0.5, 0.0, 0.05 * (mi - 1)),
            )
        )
    # Tier 2 (middle, Z=0.535): 4 colorful field journals + golden Ammonite Fossil + mini ceramic dino egg!
    curio_books = [
        (1.27, 0.032, 0.18, 0.21, 0.0, mats["book_teal"]),
        (1.31, 0.030, 0.17, 0.19, 0.03, mats["book_coral"]),
        (1.35, 0.032, 0.18, 0.22, -0.02, mats["book_mustard"]),
        (1.40, 0.028, 0.16, 0.17, -0.16, mats["pillow_sage"]),
    ]
    for bi, (bx, bw, bd, bh, btilt, bmat) in enumerate(curio_books):
        parts.append(
            make_beveled_box(
                f"curio_book_{bi}",
                (bw, bd, bh),
                (bx, 1.96, 0.535 + bh * 0.5),
                bevel_w=0.004,
                bevel_segs=1,
                mat=bmat,
                rot_euler=(0.0, btilt, 0.0),
            )
        )
    # Sculpted Golden Ammonite Spiral Fossil on display stand!
    ammo_pts = []
    ammo_rad = []
    for ai in range(15):
        t = ai / 14.0
        ang = t * math.pi * 3.1
        rad = 0.010 + t * 0.044
        ammo_pts.append(Vector((1.60 + math.cos(ang) * rad, 1.95, 0.605 + math.sin(ang) * rad)))
        ammo_rad.append(0.008 + t * 0.013)
    parts.append(make_lofted_tube("curio_ammonite", ammo_pts, ammo_rad, ring_segs=7, mat=mats["brass"]))
    parts.append(make_cylinder("curio_ammo_base", 0.034, 0.028, 0.020, (1.60, 1.95, 0.545), segs=10, mat=mats["walnut_dark"]))
    # Tiny cream speckled ceramic keepsake egg on right side of middle shelf
    bm_egg = bmesh.new()
    bmesh.ops.create_uvsphere(bm_egg, u_segments=12, v_segments=10, radius=1.0)
    bmesh.ops.scale(bm_egg, vec=(0.042, 0.042, 0.058), verts=bm_egg.verts)
    bmesh.ops.translate(bm_egg, vec=(1.76, 1.95, 0.592), verts=bm_egg.verts)
    parts.append(create_mesh_object("curio_egg", bm_egg, mat=mats["ceramic_cream"]))
    # Tier 3 (top, Z=0.915): Warm glowing Amber Crystal cluster on left + brass pedestal base for Starlight Globe!
    for ci, (cx, cy, ch, cr, tilt_x, tilt_y) in enumerate(
        [
            (1.32, 1.96, 0.115, 0.026, 0.10, -0.14),
            (1.36, 1.93, 0.085, 0.020, -0.15, 0.22),
            (1.29, 1.93, 0.070, 0.018, 0.18, 0.12),
        ]
    ):
        parts.append(
            make_cylinder(
                f"curio_amber_{ci}",
                cr,
                cr * 0.28,
                ch,
                (cx, cy, 0.915 + ch * 0.45),
                segs=6,
                mat=mats["amber_gem"],
                smooth=False,
                rot_euler=(tilt_x, tilt_y, ci * 0.9),
            )
        )
    parts.append(make_cylinder("globe_stand_base", 0.072, 0.056, 0.024, (1.60, 1.94, 0.927), segs=16, mat=mats["walnut_dark"]))
    parts.append(make_cylinder("globe_stand_neck", 0.020, 0.016, 0.055, (1.60, 1.94, 0.962), segs=12, mat=mats["brass"]))

    # 12B. Terracotta Plant Pot & Oak Stand (shifted cleanly along right wall at (1.92, +1.15, 0) below the Cuckoo Clock!)
    # 3-legged oak plant stand
    for i in range(3):
        ang = i * (2.0 * math.pi / 3.0) + 0.35
        lx = 1.92 + math.cos(ang) * 0.145
        ly = 1.15 + math.sin(ang) * 0.145
        parts.append(make_cylinder(f"plant_stand_leg_{i}", 0.015, 0.018, 0.28, (lx, ly, 0.14), segs=8, mat=mats["oak_furniture"]))
    parts.append(make_cylinder("plant_stand_cross", 0.145, 0.145, 0.022, (1.92, 1.15, 0.13), segs=14, mat=mats["oak_furniture"]))
    # Ceramic ribbed planter + dark soil mound
    parts.append(make_cylinder("plant_pot_body", 0.13, 0.175, 0.28, (1.92, 1.15, 0.28), segs=20, mat=mats["terracotta_pot"]))
    parts.append(make_cylinder("plant_pot_rim", 0.184, 0.184, 0.036, (1.92, 1.15, 0.41), segs=20, mat=mats["ceramic_cream"]))
    parts.append(make_cylinder("plant_soil", 0.16, 0.155, 0.02, (1.92, 1.15, 0.405), segs=16, mat=mats["soil"]))

    return parts


# =============================================================================
# Independent Interactive Easter-Egg Meshes (Animated in Three.js!)
# =============================================================================


def build_lamp_shade(mats: dict):
    """Scalloped warm cream linen drum shade + brass finial & pull-chain bead. Pivot at top mount (-1.58, 1.56, 1.78)."""
    pivot = (-1.58, 1.56, 1.78)
    parts = []
    # Open hollow drum shade (outer + inner surface via solidify!)
    bm = bmesh.new()
    segs = 24
    r_top = 0.125
    r_bot = 0.215
    h = 0.24
    top_ring = []
    bot_ring = []
    for i in range(segs):
        ang = 2.0 * math.pi * i / segs
        scallop = 1.0 + 0.022 * math.cos(ang * 12.0)
        top_ring.append(bm.verts.new(Vector((pivot[0] + math.cos(ang) * r_top, pivot[1] + math.sin(ang) * r_top, pivot[2]))))
        bot_ring.append(
            bm.verts.new(
                Vector(
                    (
                        pivot[0] + math.cos(ang) * r_bot * scallop,
                        pivot[1] + math.sin(ang) * r_bot * scallop,
                        pivot[2] - h,
                    )
                )
            )
        )
    for i in range(segs):
        i2 = (i + 1) % segs
        bm.faces.new((top_ring[i], top_ring[i2], bot_ring[i2], bot_ring[i]))
    bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=0.010)
    parts.append(create_mesh_object("lamp_shade_drum", bm, mat=mats["lamp_linen"], smooth=True))

    # Cute brass top cap + dangling pull-chain bead inside!
    parts.append(make_cylinder("lamp_cap", 0.032, 0.018, 0.028, (pivot[0], pivot[1], pivot[2] + 0.01), segs=12, mat=mats["brass"]))
    parts.append(make_cylinder("lamp_pull_cord", 0.004, 0.004, 0.16, (pivot[0] + 0.04, pivot[1] - 0.03, pivot[2] - 0.23), segs=6, mat=mats["brass"]))
    bm_bead = bmesh.new()
    bmesh.ops.create_uvsphere(bm_bead, u_segments=10, v_segments=8, radius=0.016)
    bmesh.ops.translate(bm_bead, vec=(pivot[0] + 0.04, pivot[1] - 0.03, pivot[2] - 0.31), verts=bm_bead.verts)
    parts.append(create_mesh_object("lamp_pull_bead", bm_bead, mat=mats["brass"]))

    return join_objects(parts, "room_lamp_shade", pivot=pivot)


def build_curtain(name: str, y_center: float, side_sign: float, mats: dict):
    """Softly pleated linen curtain panel hanging cleanly in front of the window sill (X = -2.06, Z = 2.05)."""
    pivot = (-2.06, y_center, 2.05)
    bm = bmesh.new()
    rows = 12
    cols = 10
    width = 0.34
    height = 1.24
    grid = []
    for r in range(rows):
        v = r / (rows - 1)  # 0 at top rod, 1 at bottom hem
        z = pivot[2] - v * height
        # Soft tie-back hourglass gather around v = 0.62
        gather = 1.0 - 0.26 * math.exp(-((v - 0.62) / 0.24) ** 2)
        tie_shift_y = side_sign * 0.075 * math.exp(-((v - 0.62) / 0.28) ** 2)
        row = []
        for c in range(cols):
            u = c / (cols - 1) - 0.5
            pleat = 0.026 * math.sin(u * math.pi * 6.0) * (0.5 + 0.5 * v)
            x = pivot[0] + 0.02 + pleat + 0.015 * math.sin(v * math.pi)
            y = pivot[1] + u * width * gather + tie_shift_y
            row.append(bm.verts.new(Vector((x, y, z))))
        grid.append(row)
    for r in range(rows - 1):
        for c in range(cols - 1):
            bm.faces.new((grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]))
    bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=0.010)
    curtain_obj = create_mesh_object(f"{name}_cloth", bm, mat=mats["curtain_linen"], smooth=True)
    return join_objects([curtain_obj], name, pivot=pivot)


def build_plant_foliage(mats: dict):
    """Lush arched tropical Monstera/Fern fronds springing from pot soil center (1.92, 1.15, 0.40)."""
    pivot = (1.92, 1.15, 0.40)
    parts = []
    # 11 varied radiating fronds (compact lush silhouette keeping the Curiosity Bookshelf 100% clear!)
    frond_configs = [
        (0.0, 0.34, 0.35, 0.13),
        (0.95, 0.38, 0.37, 0.14),
        (1.85, 0.36, 0.34, 0.13),
        (2.85, 0.42, 0.36, 0.14),
        (3.80, 0.40, 0.34, 0.13),
        (4.75, 0.42, 0.37, 0.14),
        (5.55, 0.36, 0.33, 0.13),
        # Tall inner leaves
        (0.45, 0.26, 0.52, 0.13),
        (2.15, 0.26, 0.54, 0.14),
        (3.65, 0.28, 0.50, 0.13),
        (5.15, 0.26, 0.56, 0.14),
    ]
    for idx, (ang, reach, h_peak, leaf_w) in enumerate(frond_configs):
        dx = math.cos(ang)
        dy = math.sin(ang)
        # Stem
        p0 = Vector((pivot[0] + dx * 0.02, pivot[1] + dy * 0.02, pivot[2] - 0.01))
        p1 = Vector((pivot[0] + dx * reach * 0.42, pivot[1] + dy * reach * 0.42, pivot[2] + h_peak * 0.68))
        p2 = Vector((pivot[0] + dx * reach * 0.85, pivot[1] + dy * reach * 0.85, pivot[2] + h_peak * 0.86))
        parts.append(make_lofted_tube(f"plant_stem_{idx}", [p0, p1, p2], [0.008, 0.006, 0.004], ring_segs=6, mat=mats["foliage_dark"]))

        # Sculpted heart-shaped arched broad leaf blade at end of stem
        bm_l = bmesh.new()
        steps_u = 6
        steps_v = 5
        side_vec = Vector((-dy, dx, 0.0))
        fwd_vec = Vector((dx, dy, 0.0))
        grid = []
        for iv in range(steps_v):
            t = iv / (steps_v - 1)  # 0 at stem attach, 1 at leaf tip
            # Heart/broad-oval width profile
            w_t = leaf_w * math.sin(t * math.pi) ** 0.72 * (1.15 - 0.35 * t)
            droop = -0.10 * (t**1.8) + 0.06 * math.sin(t * math.pi)
            row = []
            for iu in range(steps_u):
                s = (iu / (steps_u - 1)) * 2.0 - 1.0  # -1..1 across leaf
                cup = 0.018 * (s * s)
                pos = p1.lerp(p2, 0.55) + fwd_vec * (t * reach * 0.58) + side_vec * (s * w_t) + Vector((0.0, 0.0, droop + cup))
                row.append(bm_l.verts.new(pos))
            grid.append(row)
        for iv in range(steps_v - 1):
            for iu in range(steps_u - 1):
                bm_l.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
        bmesh.ops.solidify(bm_l, geom=list(bm_l.faces), thickness=0.005)
        leaf_mat = mats["foliage"] if idx % 2 == 0 else mats["foliage_dark"]
        parts.append(create_mesh_object(f"plant_leaf_{idx}", bm_l, mat=leaf_mat, smooth=True))

    return join_objects(parts, "room_plant_foliage", pivot=pivot)


def build_throw_pillow(
    name: str,
    center: tuple[float, float, float],
    rot_euler: tuple[float, float, float],
    size: tuple[float, float, float],
    mat,
):
    """Plump rounded Pixar throw pillow with soft pinched corners, pivoted at its bottom resting center."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=3, use_grid_fill=True)
    sx, sy, sz = size
    for v in bm.verts:
        nx, ny, nz = v.co.x * 2.0, v.co.y * 2.0, v.co.z * 2.0
        # Spherical puff bulge in center + softly pinched cushion edges!
        puff = 1.0 - 0.42 * (nx * nx * 0.5 + nz * nz * 0.5)
        edge_taper = 0.84 + 0.16 * (1.0 - abs(ny))
        v.co.x = v.co.x * sx * edge_taper
        v.co.y = v.co.y * sy * max(0.28, puff)
        v.co.z = v.co.z * sz * edge_taper
    bmesh.ops.rotate(bm, matrix=Euler(rot_euler, "XYZ").to_matrix(), verts=bm.verts)
    bmesh.ops.translate(bm, vec=center, verts=bm.verts)
    obj = create_mesh_object(f"{name}_mesh", bm, mat=mat, smooth=True)
    pivot = (center[0], center[1], center[2] - sz * 0.42)
    return join_objects([obj], name, pivot=pivot)


def build_toy_basket(mats: dict):
    """Braided woven wicker toy basket at (1.74, -0.44, 0) with cute wooden blocks peeking out."""
    pivot = (1.74, -0.44, 0.0)
    parts = []
    # Sculpted rounded basket shell
    bm = bmesh.new()
    rings = 7
    segs = 20
    verts_grid = []
    for r in range(rings):
        t = r / (rings - 1)
        z = t * 0.27
        rad = 0.17 + 0.055 * math.sin(t * math.pi * 0.72)
        ring = []
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            wob = 0.004 * math.sin(ang * 10.0 + r * 1.5)
            ring.append(bm.verts.new(Vector((pivot[0] + math.cos(ang) * (rad + wob), pivot[1] + math.sin(ang) * (rad + wob), z))))
        verts_grid.append(ring)
    for r in range(rings - 1):
        for s in range(segs):
            s2 = (s + 1) % segs
            bm.faces.new((verts_grid[r][s], verts_grid[r][s2], verts_grid[r + 1][s2], verts_grid[r + 1][s]))
    # Close bottom
    bm.faces.new(list(reversed(verts_grid[0])))
    bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=0.018)
    parts.append(create_mesh_object("basket_body", bm, mat=mats["wicker"], smooth=True))

    # Braided rim torus
    bm_rim = bmesh.new()
    r_major = 0.212
    r_minor = 0.018
    t_rings = []
    for s in range(segs):
        ang = 2.0 * math.pi * s / segs
        cx = pivot[0] + math.cos(ang) * r_major
        cy = pivot[1] + math.sin(ang) * r_major
        ring = []
        for k in range(8):
            ka = 2.0 * math.pi * k / 8.0
            nx = math.cos(ang) * math.cos(ka) * r_minor
            ny = math.sin(ang) * math.cos(ka) * r_minor
            nz = math.sin(ka) * r_minor
            ring.append(bm_rim.verts.new(Vector((cx + nx, cy + ny, 0.272 + nz))))
        t_rings.append(ring)
    for s in range(segs):
        s2 = (s + 1) % segs
        for k in range(8):
            k2 = (k + 1) % 8
            bm_rim.faces.new((t_rings[s][k], t_rings[s2][k], t_rings[s2][k2], t_rings[s][k2]))
    parts.append(create_mesh_object("basket_rim", bm_rim, mat=mats["wicker"], smooth=True))

    # Colorful storybook wooden toy blocks + soft plush ball peeking out of the basket!
    parts.append(
        make_beveled_box(
            "basket_block_1",
            (0.088, 0.088, 0.088),
            (pivot[0] - 0.06, pivot[1] + 0.04, 0.255),
            bevel_w=0.012,
            bevel_segs=2,
            mat=mats["book_teal"],
            rot_euler=(0.25, 0.3, 0.4),
        )
    )
    parts.append(
        make_beveled_box(
            "basket_block_2",
            (0.082, 0.082, 0.082),
            (pivot[0] + 0.06, pivot[1] - 0.03, 0.25),
            bevel_w=0.012,
            bevel_segs=2,
            mat=mats["book_mustard"],
            rot_euler=(-0.18, 0.22, -0.55),
        )
    )
    bm_plush = bmesh.new()
    bmesh.ops.create_uvsphere(bm_plush, u_segments=14, v_segments=10, radius=0.068)
    bmesh.ops.translate(bm_plush, vec=(pivot[0] + 0.01, pivot[1] + 0.06, 0.285), verts=bm_plush.verts)
    parts.append(create_mesh_object("basket_plush_ball", bm_plush, mat=mats["book_coral"]))

    return join_objects(parts, "room_toy_basket", pivot=pivot)


def build_wall_clock(mats: dict):
    """Storybook carved oak & brass wall clock on Right Wall at (2.14, +1.22, 1.56) + swinging brass pendulum!"""
    pivot = (2.14, 1.22, 1.56)
    parts = []
    # Oak outer round frame (faces -X into the room)
    parts.append(
        make_cylinder(
            "clock_body",
            0.195,
            0.185,
            0.056,
            pivot,
            segs=24,
            mat=mats["oak_furniture"],
            rot_euler=(0.0, math.pi * 0.5, 0.0),
        )
    )
    # Warm brass inner bezel
    parts.append(
        make_cylinder(
            "clock_bezel",
            0.166,
            0.166,
            0.018,
            (pivot[0] - 0.025, pivot[1], pivot[2]),
            segs=24,
            mat=mats["brass"],
            rot_euler=(0.0, math.pi * 0.5, 0.0),
        )
    )
    # Cream clock dial face
    parts.append(
        make_cylinder(
            "clock_face",
            0.152,
            0.152,
            0.014,
            (pivot[0] - 0.030, pivot[1], pivot[2]),
            segs=24,
            mat=mats["ceramic_cream"],
            rot_euler=(0.0, math.pi * 0.5, 0.0),
        )
    )
    # Raised brass 12 / 3 / 6 / 9 markers + center pin + hands
    for i in range(12):
        ang = i * (2.0 * math.pi / 12.0)
        r = 0.125
        is_major = i % 3 == 0
        parts.append(
            make_beveled_box(
                f"clock_tick_{i}",
                (0.010, 0.014 if is_major else 0.008, 0.024 if is_major else 0.012),
                (pivot[0] - 0.038, pivot[1] + math.sin(ang) * r, pivot[2] + math.cos(ang) * r),
                bevel_w=0.002,
                bevel_segs=1,
                mat=mats["brass"] if is_major else mats["walnut_dark"],
                rot_euler=(-ang, 0.0, 0.0),
            )
        )
    # Hour & Minute hands (pointing to cozy 10:10!)
    parts.append(
        make_beveled_box(
            "clock_hand_hour",
            (0.008, 0.014, 0.075),
            (pivot[0] - 0.044, pivot[1] - 0.028, pivot[2] + 0.022),
            bevel_w=0.002,
            bevel_segs=1,
            mat=mats["walnut_dark"],
            rot_euler=(0.95, 0.0, 0.0),
        )
    )
    parts.append(
        make_beveled_box(
            "clock_hand_min",
            (0.008, 0.011, 0.105),
            (pivot[0] - 0.047, pivot[1] + 0.036, pivot[2] + 0.030),
            bevel_w=0.002,
            bevel_segs=1,
            mat=mats["walnut_dark"],
            rot_euler=(-0.88, 0.0, 0.0),
        )
    )
    parts.append(
        make_cylinder(
            "clock_center_pin",
            0.014,
            0.012,
            0.022,
            (pivot[0] - 0.044, pivot[1], pivot[2]),
            segs=10,
            mat=mats["brass"],
            rot_euler=(0.0, math.pi * 0.5, 0.0),
        )
    )
    # Charming carved oak storybook Cuckoo Chalet roof gable + tiny recessed bird doorway above dial!
    parts.append(
        make_beveled_box(
            "clock_cuckoo_box",
            (0.068, 0.14, 0.115),
            (pivot[0] + 0.002, pivot[1], pivot[2] + 0.215),
            bevel_w=0.006,
            bevel_segs=1,
            mat=mats["oak_furniture"],
        )
    )
    parts.append(
        make_beveled_box(
            "clock_cuckoo_door_recess",
            (0.016, 0.066, 0.074),
            (pivot[0] - 0.032, pivot[1], pivot[2] + 0.212),
            bevel_w=0.003,
            bevel_segs=1,
            mat=mats["walnut_dark"],
        )
    )
    # Peaked storybook chalet roof eaves (left & right sloped walnut planks forming a crisp ^ peak!)
    for side_y, slope in ((-0.056, 0.58), (0.056, -0.58)):
        parts.append(
            make_beveled_box(
                f"clock_roof_{side_y:.2f}",
                (0.095, 0.145, 0.018),
                (pivot[0] - 0.004, pivot[1] + side_y, pivot[2] + 0.292),
                bevel_w=0.004,
                bevel_segs=1,
                mat=mats["walnut_dark"],
                rot_euler=(slope, 0.0, 0.0),
            )
        )
    parts.append(
        make_cylinder(
            "clock_roof_finial",
            0.013,
            0.006,
            0.032,
            (pivot[0] - 0.006, pivot[1], pivot[2] + 0.342),
            segs=8,
            mat=mats["brass"],
        )
    )
    clock_obj = join_objects(parts, "room_wall_clock", pivot=pivot)

    # Independent swinging brass pendulum hanging below the clock!
    pend_pivot = (pivot[0] - 0.012, pivot[1], pivot[2] - 0.16)
    pend_parts = [
        make_cylinder("pend_rod", 0.005, 0.005, 0.17, (pend_pivot[0], pend_pivot[1], pend_pivot[2] - 0.085), segs=8, mat=mats["brass"]),
        make_cylinder(
            "pend_bob",
            0.034,
            0.034,
            0.014,
            (pend_pivot[0], pend_pivot[1], pend_pivot[2] - 0.175),
            segs=16,
            mat=mats["brass"],
            rot_euler=(0.0, math.pi * 0.5, 0.0),
        ),
    ]
    pend_obj = join_objects(pend_parts, "room_clock_pendulum", pivot=pend_pivot)

    # Cute miniature carved wooden Baby Pterodactyl Cuckoo Birdie tucked inside doorway (pops out along -X on chime!)
    bird_pivot = (pivot[0] - 0.018, pivot[1], pivot[2] + 0.210)
    bird_parts = []
    # Plump teal carved body + head + beak + crest + tiny swept wings facing -X
    bm_bb = bmesh.new()
    bmesh.ops.create_uvsphere(bm_bb, u_segments=10, v_segments=8, radius=1.0)
    bmesh.ops.scale(bm_bb, vec=(0.026, 0.018, 0.020), verts=bm_bb.verts)
    bmesh.ops.translate(bm_bb, vec=bird_pivot, verts=bm_bb.verts)
    bird_parts.append(create_mesh_object("birdie_body", bm_bb, mat=mats["book_teal"]))
    bm_bh = bmesh.new()
    bmesh.ops.create_uvsphere(bm_bh, u_segments=8, v_segments=6, radius=0.014)
    bmesh.ops.translate(bm_bh, vec=(bird_pivot[0] - 0.020, bird_pivot[1], bird_pivot[2] + 0.015), verts=bm_bh.verts)
    bird_parts.append(create_mesh_object("birdie_head", bm_bh, mat=mats["book_teal"]))
    bird_parts.append(
        make_cylinder(
            "birdie_beak",
            0.008,
            0.002,
            0.022,
            (bird_pivot[0] - 0.038, bird_pivot[1], bird_pivot[2] + 0.015),
            segs=8,
            mat=mats["book_mustard"],
            rot_euler=(0.0, -math.pi * 0.5, 0.0),
        )
    )
    bird_parts.append(
        make_cylinder(
            "birdie_crest",
            0.007,
            0.002,
            0.020,
            (bird_pivot[0] - 0.008, bird_pivot[1], bird_pivot[2] + 0.024),
            segs=6,
            mat=mats["book_coral"],
            rot_euler=(0.0, 0.85, 0.0),
        )
    )
    for wy, wrot in ((-0.024, 0.42), (0.024, -0.42)):
        bird_parts.append(
            make_beveled_box(
                f"birdie_wing_{wy:.2f}",
                (0.022, 0.036, 0.006),
                (bird_pivot[0] - 0.004, bird_pivot[1] + wy, bird_pivot[2] + 0.006),
                bevel_w=0.002,
                bevel_segs=1,
                mat=mats["book_mustard"],
                rot_euler=(wrot, 0.0, 0.0),
            )
        )
    bird_obj = join_objects(bird_parts, "room_clock_birdie", pivot=bird_pivot)
    return clock_obj, pend_obj, bird_obj


def build_record_player_parts(mats: dict):
    """Independent spinning Vinyl Record disc + pivoting brass Tonearm sitting atop the back-left credenza."""
    disc_pivot = (-1.49, 1.86, 0.610)
    disc_parts = [
        make_cylinder("vinyl_lp", 0.114, 0.114, 0.005, disc_pivot, segs=24, mat=mats["vinyl_black"]),
        make_cylinder("vinyl_label", 0.042, 0.042, 0.0065, (disc_pivot[0], disc_pivot[1], disc_pivot[2] + 0.001), segs=18, mat=mats["book_coral"]),
        # Off-center tiny mustard stripe dot on label so vinyl rotation is visibly delightful!
        make_cylinder(
            "vinyl_label_dot",
            0.011,
            0.011,
            0.0075,
            (disc_pivot[0] + 0.022, disc_pivot[1], disc_pivot[2] + 0.0015),
            segs=8,
            mat=mats["book_mustard"],
        ),
        make_cylinder("vinyl_spindle", 0.005, 0.004, 0.018, (disc_pivot[0], disc_pivot[1], disc_pivot[2] + 0.008), segs=8, mat=mats["brass"]),
    ]
    disc_obj = join_objects(disc_parts, "room_record_disc", pivot=disc_pivot)

    arm_pivot = (-1.32, 1.94, 0.614)
    arm_pts = [
        Vector((arm_pivot[0], arm_pivot[1], arm_pivot[2] + 0.018)),
        Vector((arm_pivot[0] - 0.02, arm_pivot[1] - 0.075, arm_pivot[2] + 0.018)),
        Vector((arm_pivot[0] - 0.075, arm_pivot[1] - 0.125, arm_pivot[2] + 0.010)),
    ]
    arm_parts = [
        make_cylinder("tonearm_base", 0.018, 0.015, 0.028, (arm_pivot[0], arm_pivot[1], arm_pivot[2] + 0.008), segs=10, mat=mats["brass"]),
        make_lofted_tube("tonearm_rod", arm_pts, [0.005, 0.004, 0.004], ring_segs=6, mat=mats["brass"]),
        make_beveled_box(
            "tonearm_headshell",
            (0.022, 0.014, 0.012),
            (arm_pivot[0] - 0.082, arm_pivot[1] - 0.130, arm_pivot[2] + 0.008),
            bevel_w=0.002,
            bevel_segs=1,
            mat=mats["book_coral"],
            rot_euler=(0.0, 0.0, 0.65),
        ),
    ]
    arm_obj = join_objects(arm_parts, "room_record_arm", pivot=arm_pivot)
    return disc_obj, arm_obj


def build_star_globe(mats: dict):
    """Rotating Brass & Celestial Indigo Starlight Projector Globe atop the back-right Curiosity Bookshelf."""
    pivot = (1.60, 1.94, 1.095)
    parts = []
    # Midnight-indigo celestial sphere
    bm_g = bmesh.new()
    bmesh.ops.create_icosphere(bm_g, subdivisions=2, radius=0.098)
    bmesh.ops.translate(bm_g, vec=pivot, verts=bm_g.verts)
    parts.append(create_mesh_object("star_globe_orb", bm_g, mat=mats["celestial_indigo"], smooth=True))

    # Raised golden brass equatorial band + meridian arc ring around the orb
    segs = 22
    for ring_idx, tilt_rot in enumerate(((0.0, 0.32, 0.0), (math.pi * 0.5, 0.32, 0.25))):
        bm_r = bmesh.new()
        r_maj = 0.114 if ring_idx == 1 else 0.101
        r_min = 0.0065 if ring_idx == 1 else 0.005
        t_rings = []
        rot_m = Euler(tilt_rot, "XYZ").to_matrix()
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            c_local = Vector((math.cos(ang) * r_maj, math.sin(ang) * r_maj, 0.0))
            rad_dir = Vector((math.cos(ang), math.sin(ang), 0.0))
            ring = []
            for k in range(6):
                ka = 2.0 * math.pi * k / 6.0
                off = rad_dir * (math.cos(ka) * r_min) + Vector((0.0, 0.0, math.sin(ka) * r_min))
                ring.append(bm_r.verts.new(Vector(pivot) + rot_m @ (c_local + off)))
            t_rings.append(ring)
        for s in range(segs):
            s2 = (s + 1) % segs
            for k in range(6):
                k2 = (k + 1) % 6
                bm_r.faces.new((t_rings[s][k], t_rings[s2][k], t_rings[s2][k2], t_rings[s][k2]))
        parts.append(create_mesh_object(f"star_globe_ring_{ring_idx}", bm_r, mat=mats["brass"], smooth=True))

    # Raised golden star studs twinkling around the celestial globe surface!
    star_dirs = [
        (0.55, 0.45, 0.70),
        (-0.62, 0.35, 0.70),
        (0.18, -0.82, 0.54),
        (-0.35, -0.78, -0.52),
        (0.76, -0.42, -0.49),
        (-0.78, -0.30, 0.55),
        (0.25, 0.85, -0.46),
        (-0.45, 0.65, -0.61),
        (0.86, 0.12, 0.49),
        (-0.15, -0.92, 0.36),
    ]
    for si, d in enumerate(star_dirs):
        v_dir = Vector(d).normalized()
        bm_s = bmesh.new()
        bmesh.ops.create_icosphere(bm_s, subdivisions=1, radius=0.0115)
        bmesh.ops.translate(bm_s, vec=Vector(pivot) + v_dir * 0.099, verts=bm_s.verts)
        parts.append(create_mesh_object(f"star_globe_stud_{si}", bm_s, mat=mats["amber_gem"], smooth=False))

    return join_objects(parts, "room_star_globe", pivot=pivot)


def build_window_bench_cushion(mats: dict):
    """Plush sage-cream tufted seat cushion (top strictly Z = 0.42m!) + cozy back-end star pillow on Window Bench."""
    pivot = (-1.94, 0.35, 0.345)
    parts = [
        make_beveled_box(
            "bench_seat_cushion",
            (0.41, 1.08, 0.082),
            (-1.94, 0.35, 0.379),
            bevel_w=0.024,
            bevel_segs=2,
            mat=mats["knit_cream"],
        ),
        # Cute small mustard accent pillow tucked cleanly at far back end (Y = +0.78, leaving center open for sunbathing!)
        build_throw_pillow(
            "bench_mini_pillow",
            center=(-1.98, 0.77, 0.50),
            rot_euler=(0.18, 0.24, 0.45),
            size=(0.16, 0.20, 0.20),
            mat=mats["pillow_mustard"],
        ),
    ]
    return join_objects(parts, "room_window_bench", pivot=pivot)


def build_floor_pouf(mats: dict):
    """Plump ribbed mustard-cream knitted floor pouf tucked in the front-left corner (-1.76, -0.82, 0)."""
    pivot = (-1.76, -0.82, 0.0)
    bm = bmesh.new()
    rings = 8
    segs = 20
    grid = []
    for r in range(rings):
        t = r / (rings - 1)
        z = 0.008 + t * 0.205
        # Soft pillowed ottoman profile
        rad = 0.165 + 0.062 * math.sin(t * math.pi)
        ring = []
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            rib = 0.006 * math.cos(ang * 10.0) * math.sin(t * math.pi)
            ring.append(bm.verts.new(Vector((pivot[0] + math.cos(ang) * (rad + rib), pivot[1] + math.sin(ang) * (rad + rib), z))))
        grid.append(ring)
    for r in range(rings - 1):
        for s in range(segs):
            s2 = (s + 1) % segs
            bm.faces.new((grid[r][s], grid[r][s2], grid[r + 1][s2], grid[r + 1][s]))
    bm.faces.new(list(reversed(grid[0])))
    bm.faces.new(grid[-1])
    pouf_body = create_mesh_object("pouf_knit_body", bm, mat=mats["pillow_mustard"], smooth=True)
    # Cute woven center top button
    pouf_btn = make_cylinder("pouf_button", 0.022, 0.022, 0.012, (pivot[0], pivot[1], 0.214), segs=10, mat=mats["knit_cream"])
    return join_objects([pouf_body, pouf_btn], "room_floor_pouf", pivot=pivot)


def build_corkboard(mats: dict):
    """Carved oak Kid-Art & Live Daily Stamp Corkboard on the Right Wall at (2.16, +0.14, 1.48) facing -X."""
    cx, cy, cz = 2.162, 0.14, 1.48
    pivot = (cx, cy, cz + 0.21)
    w_y, h_z = 0.54, 0.42
    bar = 0.032
    depth = 0.026
    parts = [
        make_beveled_box("cork_top", (depth, w_y, bar), (cx, cy, cz + h_z * 0.5 - bar * 0.5), bevel_w=0.005, bevel_segs=1, mat=mats["oak_furniture"]),
        make_beveled_box("cork_bot", (depth, w_y, bar), (cx, cy, cz - h_z * 0.5 + bar * 0.5), bevel_w=0.005, bevel_segs=1, mat=mats["oak_furniture"]),
        make_beveled_box("cork_l", (depth, bar, h_z - bar * 2), (cx, cy - w_y * 0.5 + bar * 0.5, cz), bevel_w=0.005, bevel_segs=1, mat=mats["oak_furniture"]),
        make_beveled_box("cork_r", (depth, bar, h_z - bar * 2), (cx, cy + w_y * 0.5 - bar * 0.5, cz), bevel_w=0.005, bevel_segs=1, mat=mats["oak_furniture"]),
        make_beveled_box("cork_backing", (0.014, w_y - bar * 1.7, h_z - bar * 1.7), (cx + 0.004, cy, cz), bevel_w=0.002, bevel_segs=1, mat=mats["cork_warm"]),
    ]
    # 3 cheerful pinned kid-art paper cards across the upper half (bottom strip left clear for 5 live Golden Stamp stars!)
    card_specs = [
        (cy - 0.14, cz + 0.065, 0.13, 0.15, 0.06, mats["cream_trim"], mats["book_teal"]),
        (cy + 0.005, cz + 0.075, 0.14, 0.15, -0.04, mats["cream_trim"], mats["book_coral"]),
        (cy + 0.15, cz + 0.060, 0.12, 0.14, 0.08, mats["cream_trim"], mats["book_mustard"]),
    ]
    for ci, (py, pz, pw, ph, prot, pmat, accent_mat) in enumerate(card_specs):
        parts.append(
            make_beveled_box(
                f"cork_card_{ci}",
                (0.006, pw, ph),
                (cx - 0.007, py, pz),
                bevel_w=0.001,
                bevel_segs=1,
                mat=pmat,
                rot_euler=(prot, 0.0, 0.0),
            )
        )
        # Cute stylized crayon art patch + brass pushpin on each card
        parts.append(
            make_beveled_box(
                f"cork_art_{ci}",
                (0.005, pw * 0.56, ph * 0.44),
                (cx - 0.011, py, pz - 0.008),
                bevel_w=0.001,
                bevel_segs=1,
                mat=accent_mat,
                rot_euler=(prot, 0.0, 0.0),
            )
        )
        parts.append(
            make_cylinder(
                f"cork_pin_{ci}",
                0.008,
                0.006,
                0.012,
                (cx - 0.013, py, pz + ph * 0.36),
                segs=8,
                mat=mats["brass"],
                rot_euler=(0.0, math.pi * 0.5, 0.0),
            )
        )
    # Neat wooden ledge rail along bottom strip framing the 5 live Golden Stamp pin slots!
    parts.append(
        make_beveled_box(
            "cork_stamp_strip",
            (0.010, 0.42, 0.062),
            (cx - 0.006, cy, cz - 0.095),
            bevel_w=0.003,
            bevel_segs=1,
            mat=mats["cream_trim"],
        )
    )
    return join_objects(parts, "room_corkboard", pivot=pivot)


def build_gallery_frame(name: str, portrait_name: str, center_x: float, mats: dict):
    """Carved oak picture frame on the back wall + dedicated UV-mapped inner canvas plane for live Dino portraits!"""
    # Back wall inner face is Y = +2.20; mount at Y = +2.165, Z = 1.50
    cx, cy, cz = center_x, 2.165, 1.50
    pivot = (cx, cy, cz + 0.24)  # Pivot at top wall nail hook so tap gives a realistic picture-frame swing!
    w, h = 0.44, 0.50
    bar = 0.038
    depth = 0.032

    frame_parts = [
        make_beveled_box(f"{name}_top", (w, depth, bar), (cx, cy, cz + h * 0.5 - bar * 0.5), bevel_w=0.006, bevel_segs=2, mat=mats["oak_furniture"]),
        make_beveled_box(f"{name}_bot", (w, depth, bar), (cx, cy, cz - h * 0.5 + bar * 0.5), bevel_w=0.006, bevel_segs=2, mat=mats["oak_furniture"]),
        make_beveled_box(f"{name}_l", (bar, depth, h - bar * 2), (cx - w * 0.5 + bar * 0.5, cy, cz), bevel_w=0.006, bevel_segs=2, mat=mats["oak_furniture"]),
        make_beveled_box(f"{name}_r", (bar, depth, h - bar * 2), (cx + w * 0.5 - bar * 0.5, cy, cz), bevel_w=0.006, bevel_segs=2, mat=mats["oak_furniture"]),
        # Cream museum mat board behind glass
        make_beveled_box(f"{name}_mat", (w - bar * 1.8, 0.012, h - bar * 1.8), (cx, cy + 0.008, cz), bevel_w=0.002, bevel_segs=1, mat=mats["ceramic_cream"]),
    ]
    frame_obj = join_objects(frame_parts, name, pivot=pivot)

    # Dedicated square inner portrait canvas plane with exact [0..1] UVs facing -Y (Three.js +Z)!
    pw, ph = 0.31, 0.31
    bm_p = bmesh.new()
    uv_layer = bm_p.loops.layers.uv.new("UVMap")
    # Local coordinates relative to frame pivot (since parented to frame_obj!)
    y_rel = -0.004
    z_rel = -0.24
    v0 = bm_p.verts.new(Vector((-pw * 0.5, y_rel, z_rel - ph * 0.5)))
    v1 = bm_p.verts.new(Vector((pw * 0.5, y_rel, z_rel - ph * 0.5)))
    v2 = bm_p.verts.new(Vector((pw * 0.5, y_rel, z_rel + ph * 0.5)))
    v3 = bm_p.verts.new(Vector((-pw * 0.5, y_rel, z_rel + ph * 0.5)))
    face = bm_p.faces.new((v0, v1, v2, v3))
    # Normal must point toward -Y (into the room)
    if face.normal.y > 0:
        face.normal_flip()
    uvs = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
    for loop, uv in zip(face.loops, uvs, strict=True):
        loop[uv_layer].uv = uv

    p_mat = bpy.data.materials.new(name=f"mat_{portrait_name}")
    p_mat.diffuse_color = hex_rgba("#F6EFE2")
    p_mat.use_backface_culling = True
    bsdf = p_mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = hex_rgba("#F6EFE2")
    bsdf.inputs["Roughness"].default_value = 0.42
    p_obj = create_mesh_object(portrait_name, bm_p, mat=p_mat, smooth=False)
    p_obj.parent = frame_obj
    return frame_obj, p_obj


def build_winter_decor(mats: dict):
    """Toggleable Winter Holiday Decor: mini snow-dusted pine tree on window sill + festive window garland!"""
    parts = []
    # Mini tabletop/sill frosted pine tree on the back side of the window sill (-2.14, +0.80, 0.97)
    tx, ty, tz = -2.14, 0.80, 0.968
    parts.append(make_cylinder("winter_tree_pot", 0.036, 0.046, 0.072, (tx, ty, tz + 0.036), segs=12, mat=mats["book_coral"]))
    for tier, (r_b, r_t, h, z_off) in enumerate(
        [(0.095, 0.025, 0.11, 0.115), (0.078, 0.018, 0.10, 0.185), (0.056, 0.005, 0.09, 0.248)]
    ):
        parts.append(make_cylinder(f"winter_pine_{tier}", r_b, r_t, h, (tx, ty, tz + z_off), segs=12, mat=mats["foliage_dark"]))
    # Tiny golden star on top of mini pine
    bm_star = bmesh.new()
    bmesh.ops.create_icosphere(bm_star, subdivisions=1, radius=0.020)
    bmesh.ops.translate(bm_star, vec=(tx, ty, tz + 0.305), verts=bm_star.verts)
    parts.append(create_mesh_object("winter_tree_star", bm_star, mat=mats["brass"]))

    # Lush pine garland draped along the top of the window curtain rod!
    garland_pts = []
    garland_rad = []
    for i in range(13):
        u = i / 12.0
        gy = -0.36 + u * 1.42
        sag = 0.065 * math.sin(u * math.pi * 2.0) ** 2
        garland_pts.append(Vector((-2.09, gy, 2.03 - sag)))
        garland_rad.append(0.034 + 0.008 * math.sin(i * 1.7))
    parts.append(make_lofted_tube("winter_garland", garland_pts, garland_rad, ring_segs=8, mat=mats["foliage_dark"]))

    # Cozy red holly berries along the garland
    for bi in range(7):
        u = 0.08 + bi * 0.14
        gy = -0.36 + u * 1.42
        sag = 0.065 * math.sin(u * math.pi * 2.0) ** 2
        bm_b = bmesh.new()
        bmesh.ops.create_uvsphere(bm_b, u_segments=8, v_segments=6, radius=0.015)
        bmesh.ops.translate(bm_b, vec=(-2.055, gy, 2.025 - sag), verts=bm_b.verts)
        parts.append(create_mesh_object(f"winter_berry_{bi}", bm_b, mat=mats["book_coral"]))

    return join_objects(parts, "room_winter_decor", pivot=(0.0, 0.0, 0.0))


def build_floor_mirror(mats: dict):
    """Arched honey-oak Storybook Floor Mirror leaning near the front-right wall (+2.00, -0.86) angled toward rug & camera."""
    cx, cy = 2.00, -0.86
    pivot = (cx, cy, 0.0)
    w, h = 0.46, 0.74
    bar = 0.036
    depth = 0.034
    lean = 0.095  # Gentle cozy lean against the right wall
    parts = [
        # Outer oak frame rails built centered at origin in local space before rotating/placing
        make_beveled_box("mirror_bot", (depth, w, bar), (0.0, 0.0, 0.04 + bar * 0.5), bevel_w=0.006, bevel_segs=1, mat=mats["oak_furniture"]),
        make_beveled_box("mirror_top", (depth, w, bar), (0.0, 0.0, 0.04 + h - bar * 0.5), bevel_w=0.008, bevel_segs=1, mat=mats["oak_furniture"]),
        make_beveled_box("mirror_l", (depth, bar, h - bar * 2), (0.0, -w * 0.5 + bar * 0.5, 0.04 + h * 0.5), bevel_w=0.006, bevel_segs=1, mat=mats["oak_furniture"]),
        make_beveled_box("mirror_r", (depth, bar, h - bar * 2), (0.0, w * 0.5 - bar * 0.5, 0.04 + h * 0.5), bevel_w=0.006, bevel_segs=1, mat=mats["oak_furniture"]),
        # Solid oak backer + recessed clean storybook mirror surface (strictly in front of backer)
        make_beveled_box("mirror_back", (0.012, w - bar * 1.4, h - bar * 1.4), (0.012, 0.0, 0.04 + h * 0.5), bevel_w=0.002, bevel_segs=1, mat=mats["walnut_dark"]),
        make_beveled_box("mirror_glass", (0.006, w - bar * 1.85, h - bar * 1.85), (-0.009, 0.0, 0.04 + h * 0.5), bevel_w=0.001, bevel_segs=1, mat=mats["ceramic_cream"]),
        # Cute brass crown finial on top center
        make_cylinder("mirror_finial_stem", 0.014, 0.008, 0.032, (0.0, 0.0, 0.04 + h + 0.016), segs=8, mat=mats["brass"]),
    ]
    bm_star = bmesh.new()
    bmesh.ops.create_icosphere(bm_star, subdivisions=1, radius=0.024)
    bmesh.ops.translate(bm_star, vec=(0.0, 0.0, 0.04 + h + 0.044), verts=bm_star.verts)
    parts.append(create_mesh_object("mirror_finial_star", bm_star, mat=mats["amber_gem"], smooth=False))

    # Apply cozy backward lean (+Y rotation tilts top toward +X wall)
    lean_mat = Euler((0.0, lean, 0.0), "XYZ").to_matrix().to_4x4()
    for p in parts:
        p.data.transform(lean_mat)

    # Rounded oak floor feet + rear kickstand strut strictly behind the mirror backer (zero glass poke!)
    parts.extend([
        make_beveled_box("mirror_foot_l", (0.14, 0.044, 0.042), (0.02, -w * 0.36, 0.021), bevel_w=0.008, bevel_segs=1, mat=mats["walnut_dark"]),
        make_beveled_box("mirror_foot_r", (0.14, 0.044, 0.042), (0.02, w * 0.36, 0.021), bevel_w=0.008, bevel_segs=1, mat=mats["walnut_dark"]),
        make_beveled_box("mirror_stand", (0.020, 0.032, 0.38), (0.105, 0.0, 0.19), bevel_w=0.003, bevel_segs=1, mat=mats["walnut_dark"], rot_euler=(0.0, -0.22, 0.0)),
    ])

    # Angle +18 deg around Z so mirror glass faces (-X, -Y) in Blender -> (-X, +Z) in Three.js straight toward rug & front camera!
    place_mat = Matrix.Translation((cx, cy, 0.0)) @ Euler((0.0, 0.0, 0.32), "XYZ").to_matrix().to_4x4()
    for p in parts:
        p.data.transform(place_mat)

    return join_objects(parts, "room_floor_mirror", pivot=pivot)


def build_block_tower(mats: dict):
    """4 independent beveled pastel wooden toy blocks stacked at the front-left rug edge (-1.05, -0.76)."""
    cx, cy = -1.05, -0.76
    specs = [
        ("room_block_0", 0.135, 0.0675, 0.04, mats["book_coral"], mats["cream_trim"]),
        ("room_block_1", 0.125, 0.1975, 0.15, mats["book_mustard"], mats["oak_furniture"]),
        ("room_block_2", 0.115, 0.3175, -0.12, mats["book_teal"], mats["cream_trim"]),
        ("room_block_3", 0.102, 0.4260, 0.08, mats["oak_furniture"], mats["amber_gem"]),
    ]
    blocks = []
    for idx, (name, sz, cz, yaw, body_mat, accent_mat) in enumerate(specs):
        parts = [
            make_beveled_box(
                f"{name}_cube",
                (sz, sz, sz),
                (cx, cy, cz),
                bevel_w=0.011,
                bevel_segs=1,
                mat=body_mat,
                rot_euler=(0.0, 0.0, yaw),
            ),
            # Cute inset storybook stripe/emblem band
            make_beveled_box(
                f"{name}_trim",
                (sz * 1.025, sz * 0.56, sz * 0.24),
                (cx, cy, cz),
                bevel_w=0.003,
                bevel_segs=1,
                mat=accent_mat,
                rot_euler=(0.0, 0.0, yaw),
            ),
        ]
        if idx == 3:
            # Tiny golden star knob atop the tower crown block!
            bm_s = bmesh.new()
            bmesh.ops.create_icosphere(bm_s, subdivisions=1, radius=0.019)
            bmesh.ops.translate(bm_s, vec=(cx, cy, cz + sz * 0.5 + 0.015), verts=bm_s.verts)
            parts.append(create_mesh_object("room_block_3_star", bm_s, mat=mats["amber_gem"], smooth=False))
        blocks.append(join_objects(parts, name, pivot=(cx, cy, cz)))
    return blocks


def build_wind_mobile(mats: dict):
    """Hanging Starlight Wind-Chime Mobile suspended from ceiling near the sunlit window (-1.34, -0.10, pivot Z = 2.38)."""
    cx, cy, top_z = -1.34, -0.10, 2.38
    pivot = (cx, cy, top_z)
    arm_z = 1.32
    parts = [
        # Brass ceiling canopy rosette + slender suspension rod down to wooden crossbars
        make_cylinder("mobile_rosette", 0.034, 0.024, 0.018, (cx, cy, top_z), segs=8, mat=mats["brass"]),
        make_cylinder("mobile_main_cord", 0.0035, 0.0035, top_z - arm_z, (cx, cy, (top_z + arm_z) * 0.5), segs=6, mat=mats["brass"]),
        make_cylinder("mobile_hub", 0.026, 0.026, 0.018, (cx, cy, arm_z), segs=10, mat=mats["brass"]),
        # Two crossed warm oak balance dowels
        make_cylinder("mobile_arm_x", 0.008, 0.008, 0.36, (cx, cy, arm_z), segs=8, mat=mats["oak_furniture"], rot_euler=(0.0, math.pi * 0.5, 0.0)),
        make_cylinder("mobile_arm_y", 0.008, 0.008, 0.36, (cx, cy, arm_z), segs=8, mat=mats["oak_furniture"], rot_euler=(math.pi * 0.5, 0.0, 0.0)),
        # Center lower golden star chime right in Brachio's nose-boop sweet spot (Z ~ 0.98m)!
        make_cylinder("mobile_center_cord", 0.003, 0.003, 0.31, (cx, cy, arm_z - 0.16), segs=6, mat=mats["brass"]),
        make_cylinder("mobile_center_chime", 0.014, 0.018, 0.068, (cx, cy, 1.01), segs=8, mat=mats["amber_gem"]),
    ]

    charm_specs = [
        (0.165, 0.0, 1.12, mats["book_teal"], "tube"),
        (-0.165, 0.0, 1.08, mats["book_coral"], "tube"),
        (0.0, 0.165, 1.14, mats["book_mustard"], "star"),
        (0.0, -0.165, 1.07, mats["celestial_indigo"], "star"),
    ]
    for ci, (dx, dy, charm_z, cmat, shape) in enumerate(charm_specs):
        cord_len = arm_z - charm_z
        parts.append(
            make_cylinder(
                f"mobile_cord_{ci}",
                0.0025,
                0.0025,
                cord_len,
                (cx + dx, cy + dy, charm_z + cord_len * 0.5),
                segs=6,
                mat=mats["brass"],
            )
        )
        if shape == "tube":
            parts.append(
                make_cylinder(
                    f"mobile_tube_{ci}",
                    0.011,
                    0.011,
                    0.095,
                    (cx + dx, cy + dy, charm_z - 0.04),
                    segs=8,
                    mat=cmat,
                )
            )
        else:
            bm_c = bmesh.new()
            bmesh.ops.create_icosphere(bm_c, subdivisions=1, radius=0.028)
            bmesh.ops.scale(bm_c, vec=(1.0, 0.48, 1.15), verts=bm_c.verts)
            bmesh.ops.translate(bm_c, vec=(cx + dx, cy + dy, charm_z - 0.02), verts=bm_c.verts)
            parts.append(create_mesh_object(f"mobile_star_{ci}", bm_c, mat=cmat, smooth=False))

    return join_objects(parts, "room_wind_mobile", pivot=pivot)


def main() -> None:
    clear_scene()

    mats = {
        "oak_floor": make_oak_plank_floor_mat(),
        "walnut_dark": make_wood_mat("src_walnut_dark", "#6E4A30", "#4A301E", roughness=0.58, bump_strength=0.14),
        "oak_furniture": make_wood_mat("src_oak_furn", "#C28C57", "#956339", roughness=0.52, bump_strength=0.16),
        "plaster": make_plaster_wall_mat("src_plaster", "#F2ECE0", "#E4DBCC", roughness=0.88),
        "cream_trim": make_plaster_wall_mat("src_cream_trim", "#F9F5EC", "#EDE6D8", roughness=0.66),
        "braided_rug": make_braided_rug_mat(),
        "sofa_terracotta": make_fabric_mat("src_sofa_base", "#C27C62", "#A46149", weave_scale=44.0, roughness=0.88),
        "sofa_cushion": make_fabric_mat("src_sofa_cush", "#CF896E", "#B26E55", weave_scale=46.0, roughness=0.90),
        "knit_cream": make_fabric_mat("src_knit_cream", "#E4E9DC", "#C8D3BE", weave_scale=28.0, roughness=0.92, bump_strength=0.30),
        "pillow_mustard": make_fabric_mat("src_pillow_mustard", "#E6B65C", "#C9933B", weave_scale=38.0, roughness=0.86),
        "pillow_sage": make_fabric_mat("src_pillow_sage", "#81AEA0", "#618B7E", weave_scale=38.0, roughness=0.86),
        "curtain_linen": make_fabric_mat("src_curtain_linen", "#F7F1E4", "#E6DCCB", weave_scale=54.0, roughness=0.88, bump_strength=0.14),
        "lamp_linen": make_fabric_mat("src_lamp_linen", "#FAF2E2", "#EDE0C8", weave_scale=62.0, roughness=0.84, bump_strength=0.16),
        "wicker": make_fabric_mat("src_wicker", "#C89864", "#986C3E", weave_scale=32.0, roughness=0.84, bump_strength=0.34),
        "brass": make_metal_mat("src_brass", "#D6AF66", roughness=0.28, metallic=0.88),
        "terracotta_pot": make_plaster_wall_mat("src_terracotta_pot", "#C97553", "#A8593B", roughness=0.72),
        "ceramic_cream": make_ceramic_mat("src_ceramic_cream", "#F5EFE4", roughness=0.34),
        "soil": make_plaster_wall_mat("src_soil", "#4B382A", "#35261B", roughness=0.94),
        "foliage": make_foliage_mat("src_foliage", "#50864B", "#78AD62", roughness=0.54),
        "foliage_dark": make_foliage_mat("src_foliage_dark", "#3C6E3B", "#5B914E", roughness=0.58),
        "book_teal": make_plaster_wall_mat("src_book_teal", "#5EA39E", "#46837F", roughness=0.68),
        "book_mustard": make_plaster_wall_mat("src_book_mustard", "#DFAC52", "#BE8B35", roughness=0.68),
        "book_coral": make_plaster_wall_mat("src_book_coral", "#D4715E", "#B25544", roughness=0.68),
        "vinyl_black": make_ceramic_mat("src_vinyl_black", "#26282E", roughness=0.28),
        "celestial_indigo": make_ceramic_mat("src_celestial_indigo", "#293968", roughness=0.24),
        "amber_gem": make_ceramic_mat("src_amber_gem", "#F2A83B", roughness=0.22),
        "cork_warm": make_plaster_wall_mat("src_cork_warm", "#C99A6B", "#AE7D4E", roughness=0.90),
    }

    print("[living_room] Building sculpted Pixar/Ghibli architectural shell & furniture...")
    arch_parts = build_room_shell_and_furniture(mats)
    room_architecture = join_objects(arch_parts, "room_architecture", pivot=(0.0, 0.0, 0.0))

    print("[living_room] Building independent interactive easter-egg meshes...")
    room_lamp_shade = build_lamp_shade(mats)
    room_curtain_L = build_curtain("room_curtain_L", y_center=-0.38, side_sign=-1.0, mats=mats)
    room_curtain_R = build_curtain("room_curtain_R", y_center=1.08, side_sign=1.0, mats=mats)
    room_plant_foliage = build_plant_foliage(mats)
    room_pillow_L = build_throw_pillow(
        "room_pillow_L",
        center=(-0.66, 1.72, 0.56),
        rot_euler=(-0.22, 0.16, 0.28),
        size=(0.30, 0.14, 0.28),
        mat=mats["pillow_mustard"],
    )
    room_pillow_R = build_throw_pillow(
        "room_pillow_R",
        center=(0.66, 1.72, 0.55),
        rot_euler=(-0.20, -0.15, -0.32),
        size=(0.28, 0.14, 0.27),
        mat=mats["pillow_sage"],
    )
    room_toy_basket = build_toy_basket(mats)
    room_wall_clock, room_clock_pendulum, room_clock_birdie = build_wall_clock(mats)
    room_record_disc, room_record_arm = build_record_player_parts(mats)
    room_star_globe = build_star_globe(mats)
    room_window_bench = build_window_bench_cushion(mats)
    room_floor_pouf = build_floor_pouf(mats)
    room_corkboard = build_corkboard(mats)
    room_frame_L, room_portrait_L = build_gallery_frame("room_frame_L", "room_portrait_L", -1.04, mats)
    room_frame_R, room_portrait_R = build_gallery_frame("room_frame_R", "room_portrait_R", 1.04, mats)
    room_winter_decor = build_winter_decor(mats)
    room_floor_mirror = build_floor_mirror(mats)
    room_blocks = build_block_tower(mats)
    room_wind_mobile = build_wind_mobile(mats)

    # Bake Atlas 1: room_architecture (1024^2 Albedo + Normal, 512^2 ORM with real Cycles corner & furniture AO!)
    print("[living_room] Baking Atlas 1: room_architecture (1024^2 PBR + real Cycles corner AO)...")
    bake_shared_pbr_atlas(
        [room_architecture],
        prefix="room_architecture",
        tex_size=1024,
        orm_size=512,
        island_margin=0.012,
        ao_tint_srgb=(0.46, 0.36, 0.27),
        ao_strength=0.44,
        ao_samples=16,
        isolate_ao_per_object=False,
        bake_metallic=True,
        sheen_weight=0.0,
        sheen_roughness=0.72,
        sheen_tint_hex="#CBBCA8",
        normal_strength=1.0,
        double_sided=False,
        unwrap=True,
    )

    # Bake Atlas 2: Interactive props (isolated AO per object so moving parts never bake wall shadows!)
    prop_objs = [
        room_curtain_L,
        room_curtain_R,
        room_plant_foliage,
        room_pillow_L,
        room_pillow_R,
        room_toy_basket,
        room_wall_clock,
        room_clock_pendulum,
        room_clock_birdie,
        room_record_disc,
        room_record_arm,
        room_star_globe,
        room_window_bench,
        room_floor_pouf,
        room_corkboard,
        room_frame_L,
        room_frame_R,
        room_winter_decor,
        room_floor_mirror,
        *room_blocks,
        room_wind_mobile,
    ]
    print("[living_room] Baking Atlas 2: room_props (1024^2 PBR + metallic)...")
    bake_shared_pbr_atlas(
        prop_objs,
        prefix="room_props",
        tex_size=1024,
        orm_size=512,
        island_margin=0.014,
        ao_tint_srgb=(0.44, 0.35, 0.26),
        ao_strength=0.40,
        ao_samples=12,
        isolate_ao_per_object=True,
        bake_metallic=True,
        sheen_weight=0.0,
        sheen_roughness=0.70,
        sheen_tint_hex="#D2C5AE",
        normal_strength=1.0,
        double_sided=False,
        unwrap=True,
    )

    # Bake Dedicated Lamp Shade Material (512^2 so Three.js can modulate warm emissive glow independently!)
    print("[living_room] Baking Atlas 3: room_lamp_shade (512^2 emissive-ready linen + brass)...")
    bake_shared_pbr_atlas(
        [room_lamp_shade],
        prefix="room_lamp_shade",
        tex_size=512,
        orm_size=256,
        island_margin=0.016,
        ao_tint_srgb=(0.55, 0.44, 0.30),
        ao_strength=0.28,
        ao_samples=12,
        isolate_ao_per_object=True,
        bake_metallic=True,
        sheen_weight=0.0,
        sheen_roughness=0.68,
        sheen_tint_hex="#F0DEC2",
        normal_strength=0.9,
        double_sided=False,
        unwrap=True,
    )

    export_objs = [
        room_architecture,
        room_lamp_shade,
        *prop_objs,
        room_portrait_L,
        room_portrait_R,
    ]

    total_tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in export_objs)
    print(f"[living_room] Exporting {len(export_objs)} objects ({total_tris:,} tris) -> {OUT_GLB}")
    before_bytes, after_bytes = export_ktx2_glb(OUT_GLB, export_objs)
    print(
        f"[living_room] Exported KTX2 GLB: {after_bytes / (1024 * 1024):.2f} MiB "
        f"(stripped {(before_bytes - after_bytes) / 1024:.1f} KiB PNG fallbacks)"
    )

    # Studio QA Renders (front 3/4 + close-up hero angle)
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    render_nest_studio_shot(
        os.path.join(PREVIEW_DIR, "living_room_hero.png"),
        cam_pos=Vector((0.25, -3.55, 2.05)),
        target=Vector((0.0, 0.45, 0.72)),
        lens=32.0,
        res=960,
        samples=24,
    )
    render_nest_studio_shot(
        os.path.join(PREVIEW_DIR, "living_room_window_side.png"),
        cam_pos=Vector((2.15, -2.55, 1.75)),
        target=Vector((-0.85, 0.65, 0.85)),
        lens=34.0,
        res=960,
        samples=24,
    )
    render_nest_studio_shot(
        os.path.join(PREVIEW_DIR, "living_room_right_side.png"),
        cam_pos=Vector((-2.05, -2.55, 1.75)),
        target=Vector((0.95, 0.72, 0.88)),
        lens=34.0,
        res=960,
        samples=24,
    )
    print(f"[living_room] QA renders written to {PREVIEW_DIR}")


if __name__ == "__main__":
    main()
