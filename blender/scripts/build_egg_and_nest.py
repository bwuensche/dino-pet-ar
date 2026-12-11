"""
Headless Blender 5.3 script to sculpt, Cycles-PBR-bake, and export the Pixar/Ghibli
Storybook Realism Speckled Prehistoric Egg & Cozy Floor Nest
(public/assets/models/egg_and_nest.glb).

Run via:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/scripts/build_egg_and_nest.py

Named runtime nodes inside egg_and_nest.glb:
- nest_moss_ring : Woven bark-textured twigs + velvety moss rim cushions + lush radial leaf bedding (Z = 0)
- egg_bottom     : Calcium-pored speckled lower eggshell bowl with beveled jagged rim (stays behind on hatch!)
- egg_top        : Matching upper speckled eggshell dome (pops open & hides on hatch)
- egg_cracks     : Glowing warm golden-amber zig-zag & branching fracture veins
"""

from __future__ import annotations

import math
import os
import random
import sys
import bpy
import bmesh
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
OUT_GLB = os.path.join(REPO_ROOT, "public", "assets", "models", "egg_and_nest.glb")
WORK_DIR = os.path.join(REPO_ROOT, "blender", "work")


# ---------------------------------------------------------------------------
# Procedural Cycles source shaders (baked down into 1024² KTX2 PBR atlases!)
# ---------------------------------------------------------------------------


def make_bark_source_material() -> bpy.types.Material:
    """Rich roasted-walnut & chestnut wood bark with anisotropic fiber ridges."""
    mat = bpy.data.materials.new("src_bark_twig")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")

    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (18.0, 18.0, 44.0)
    nt.links.new(tex_coord.outputs["Object"], mapping.inputs["Vector"])

    noise_bark = nt.nodes.new("ShaderNodeTexNoise")
    noise_bark.inputs["Scale"].default_value = 5.2
    noise_bark.inputs["Detail"].default_value = 9.0
    noise_bark.inputs["Roughness"].default_value = 0.68
    noise_bark.inputs["Distortion"].default_value = 0.8
    nt.links.new(mapping.outputs["Vector"], noise_bark.inputs["Vector"])

    noise_macro = nt.nodes.new("ShaderNodeTexNoise")
    noise_macro.inputs["Scale"].default_value = 11.0
    noise_macro.inputs["Detail"].default_value = 3.0
    nt.links.new(tex_coord.outputs["Object"], noise_macro.inputs["Vector"])

    mix_fac = nt.nodes.new("ShaderNodeMix")
    mix_fac.data_type = "FLOAT"
    mix_fac.inputs["Factor"].default_value = 0.32
    nt.links.new(noise_bark.outputs["Fac"], mix_fac.inputs[2])
    nt.links.new(noise_macro.outputs["Fac"], mix_fac.inputs[3])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.25
    ramp.color_ramp.elements[0].color = hex_rgba("#2B1A10")
    e_mid = ramp.color_ramp.elements.new(0.54)
    e_mid.color = hex_rgba("#543521")
    ramp.color_ramp.elements[-1].position = 0.82
    ramp.color_ramp.elements[-1].color = hex_rgba("#7E5538")
    nt.links.new(mix_fac.outputs[0], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])

    rough_ramp = nt.nodes.new("ShaderNodeMapRange")
    rough_ramp.inputs["From Min"].default_value = 0.2
    rough_ramp.inputs["From Max"].default_value = 0.85
    rough_ramp.inputs["To Min"].default_value = 0.90
    rough_ramp.inputs["To Max"].default_value = 0.74
    nt.links.new(noise_bark.outputs["Fac"], rough_ramp.inputs["Value"])
    nt.links.new(rough_ramp.outputs["Result"], bsdf.inputs["Roughness"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.68
    bump.inputs["Distance"].default_value = 0.005
    nt.links.new(noise_bark.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_moss_source_material() -> bpy.types.Material:
    """Deep velvety forest-emerald & sunlit chartreuse-tipped organic moss."""
    mat = bpy.data.materials.new("src_velvet_moss")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")

    tex_coord = nt.nodes.new("ShaderNodeTexCoord")

    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.inputs["Scale"].default_value = 145.0
    nt.links.new(tex_coord.outputs["Object"], vor.inputs["Vector"])

    noise_fine = nt.nodes.new("ShaderNodeTexNoise")
    noise_fine.inputs["Scale"].default_value = 82.0
    noise_fine.inputs["Detail"].default_value = 11.0
    noise_fine.inputs["Roughness"].default_value = 0.76
    nt.links.new(tex_coord.outputs["Object"], noise_fine.inputs["Vector"])

    noise_patch = nt.nodes.new("ShaderNodeTexNoise")
    noise_patch.inputs["Scale"].default_value = 14.0
    noise_patch.inputs["Detail"].default_value = 4.0
    nt.links.new(tex_coord.outputs["Object"], noise_patch.inputs["Vector"])

    mix_col = nt.nodes.new("ShaderNodeMix")
    mix_col.data_type = "FLOAT"
    mix_col.inputs["Factor"].default_value = 0.42
    nt.links.new(noise_patch.outputs["Fac"], mix_col.inputs[2])
    nt.links.new(noise_fine.outputs["Fac"], mix_col.inputs[3])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.24
    ramp.color_ramp.elements[0].color = hex_rgba("#233E1A")
    e_mid = ramp.color_ramp.elements.new(0.55)
    e_mid.color = hex_rgba("#4A742B")
    ramp.color_ramp.elements[-1].position = 0.84
    ramp.color_ramp.elements[-1].color = hex_rgba("#7EA63F")
    nt.links.new(mix_col.outputs[0], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])

    bsdf.inputs["Roughness"].default_value = 0.92

    mix_h = nt.nodes.new("ShaderNodeMix")
    mix_h.data_type = "FLOAT"
    mix_h.inputs["Factor"].default_value = 0.50
    nt.links.new(noise_fine.outputs["Fac"], mix_h.inputs[2])
    nt.links.new(vor.outputs["Distance"], mix_h.inputs[3])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.85
    bump.inputs["Distance"].default_value = 0.005
    nt.links.new(mix_h.outputs[0], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_bedding_leaf_source_material() -> bpy.types.Material:
    """Lush woodland green bedding leaves with subtle organic mottled veins."""
    mat = bpy.data.materials.new("src_bedding_leaf")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")

    tex_coord = nt.nodes.new("ShaderNodeTexCoord")

    # Organic leaf mottling + fine fibrous leaf grain (no concentric rings!)
    noise_mottle = nt.nodes.new("ShaderNodeTexNoise")
    noise_mottle.inputs["Scale"].default_value = 18.0
    noise_mottle.inputs["Detail"].default_value = 6.0
    noise_mottle.inputs["Roughness"].default_value = 0.58
    nt.links.new(tex_coord.outputs["Object"], noise_mottle.inputs["Vector"])

    vor_cells = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_cells.feature = "DISTANCE_TO_EDGE"
    vor_cells.inputs["Scale"].default_value = 48.0
    nt.links.new(tex_coord.outputs["Object"], vor_cells.inputs["Vector"])

    vein_ramp = nt.nodes.new("ShaderNodeMapRange")
    vein_ramp.inputs["From Min"].default_value = 0.0
    vein_ramp.inputs["From Max"].default_value = 0.14
    vein_ramp.inputs["To Min"].default_value = 0.18
    vein_ramp.inputs["To Max"].default_value = 0.0
    nt.links.new(vor_cells.outputs["Distance"], vein_ramp.inputs["Value"])

    # Combine radial depth darkening near center + mottled sunlit leaf tips
    vec_len = nt.nodes.new("ShaderNodeVectorMath")
    vec_len.operation = "LENGTH"
    nt.links.new(tex_coord.outputs["Object"], vec_len.inputs[0])

    rad_map = nt.nodes.new("ShaderNodeMapRange")
    rad_map.inputs["From Min"].default_value = 0.04
    rad_map.inputs["From Max"].default_value = 0.17
    rad_map.inputs["To Min"].default_value = 0.25
    rad_map.inputs["To Max"].default_value = 0.78
    nt.links.new(vec_len.outputs["Value"], rad_map.inputs["Value"])

    mix_f = nt.nodes.new("ShaderNodeMix")
    mix_f.data_type = "FLOAT"
    mix_f.inputs["Factor"].default_value = 0.35
    nt.links.new(rad_map.outputs["Result"], mix_f.inputs[2])
    nt.links.new(noise_mottle.outputs["Fac"], mix_f.inputs[3])

    add_vein = nt.nodes.new("ShaderNodeMath")
    add_vein.operation = "ADD"
    add_vein.use_clamp = True
    nt.links.new(mix_f.outputs[0], add_vein.inputs[0])
    nt.links.new(vein_ramp.outputs["Result"], add_vein.inputs[1])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.20
    ramp.color_ramp.elements[0].color = hex_rgba("#274E20")
    e_mid = ramp.color_ramp.elements.new(0.55)
    e_mid.color = hex_rgba("#4A8031")
    ramp.color_ramp.elements[-1].position = 0.88
    ramp.color_ramp.elements[-1].color = hex_rgba("#76AD43")
    nt.links.new(add_vein.outputs["Value"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])

    bsdf.inputs["Roughness"].default_value = 0.54

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.30
    bump.inputs["Distance"].default_value = 0.0025
    nt.links.new(vein_ramp.outputs["Result"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_earth_base_source_material() -> bpy.types.Material:
    mat = bpy.data.materials.new("src_nest_earth")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 38.0
    noise.inputs["Detail"].default_value = 8.0
    nt.links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.25
    ramp.color_ramp.elements[0].color = hex_rgba("#231910")
    ramp.color_ramp.elements[-1].position = 0.80
    ramp.color_ramp.elements[-1].color = hex_rgba("#3D2D1D")
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.94

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.55
    bump.inputs["Distance"].default_value = 0.004
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_eggshell_source_material() -> bpy.types.Material:
    """Warm cream-ivory calcium-pored eggshell with painterly lagoon-teal speckles (species-tintable!)."""
    mat = bpy.data.materials.new("src_eggshell_outer")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")

    tex_coord = nt.nodes.new("ShaderNodeTexCoord")

    noise_base = nt.nodes.new("ShaderNodeTexNoise")
    noise_base.inputs["Scale"].default_value = 12.0
    noise_base.inputs["Detail"].default_value = 5.0
    nt.links.new(tex_coord.outputs["Object"], noise_base.inputs["Vector"])

    base_ramp = nt.nodes.new("ShaderNodeValToRGB")
    base_ramp.color_ramp.elements[0].position = 0.22
    base_ramp.color_ramp.elements[0].color = hex_rgba("#E4D5B2")
    base_ramp.color_ramp.elements[-1].position = 0.78
    base_ramp.color_ramp.elements[-1].color = hex_rgba("#F7EED5")
    nt.links.new(noise_base.outputs["Fac"], base_ramp.inputs["Fac"])

    distort = nt.nodes.new("ShaderNodeTexNoise")
    distort.inputs["Scale"].default_value = 28.0
    distort.inputs["Detail"].default_value = 3.0
    nt.links.new(tex_coord.outputs["Object"], distort.inputs["Vector"])

    mix_vec = nt.nodes.new("ShaderNodeMix")
    mix_vec.data_type = "VECTOR"
    mix_vec.inputs["Factor"].default_value = 0.055
    nt.links.new(tex_coord.outputs["Object"], mix_vec.inputs[4])
    nt.links.new(distort.outputs["Color"], mix_vec.inputs[5])

    vor_big = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_big.inputs["Scale"].default_value = 28.0
    vor_big.inputs["Randomness"].default_value = 0.94
    nt.links.new(mix_vec.outputs[1], vor_big.inputs["Vector"])

    spot_big = nt.nodes.new("ShaderNodeValToRGB")
    spot_big.color_ramp.elements[0].position = 0.14
    spot_big.color_ramp.elements[0].color = (1.0, 1.0, 1.0, 1.0)
    spot_big.color_ramp.elements[-1].position = 0.23
    spot_big.color_ramp.elements[-1].color = (0.0, 0.0, 0.0, 1.0)
    nt.links.new(vor_big.outputs["Distance"], spot_big.inputs["Fac"])

    vor_small = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_small.inputs["Scale"].default_value = 66.0
    vor_small.inputs["Randomness"].default_value = 0.96
    nt.links.new(mix_vec.outputs[1], vor_small.inputs["Vector"])

    spot_small = nt.nodes.new("ShaderNodeValToRGB")
    spot_small.color_ramp.elements[0].position = 0.13
    spot_small.color_ramp.elements[0].color = (0.78, 0.78, 0.78, 1.0)
    spot_small.color_ramp.elements[-1].position = 0.22
    spot_small.color_ramp.elements[-1].color = (0.0, 0.0, 0.0, 1.0)
    nt.links.new(vor_small.outputs["Distance"], spot_small.inputs["Fac"])

    spot_max = nt.nodes.new("ShaderNodeMath")
    spot_max.operation = "MAXIMUM"
    nt.links.new(spot_big.outputs["Color"], spot_max.inputs[0])
    nt.links.new(spot_small.outputs["Color"], spot_max.inputs[1])

    mix_speckle = nt.nodes.new("ShaderNodeMix")
    mix_speckle.data_type = "RGBA"
    mix_speckle.inputs[7].default_value = hex_rgba("#469588")
    nt.links.new(spot_max.outputs["Value"], mix_speckle.inputs["Factor"])
    nt.links.new(base_ramp.outputs["Color"], mix_speckle.inputs[6])
    nt.links.new(mix_speckle.outputs[2], bsdf.inputs["Base Color"])

    pores = nt.nodes.new("ShaderNodeTexNoise")
    pores.inputs["Scale"].default_value = 160.0
    pores.inputs["Detail"].default_value = 6.0
    pores.inputs["Roughness"].default_value = 0.62
    nt.links.new(tex_coord.outputs["Object"], pores.inputs["Vector"])

    rough_map = nt.nodes.new("ShaderNodeMapRange")
    rough_map.inputs["From Min"].default_value = 0.25
    rough_map.inputs["From Max"].default_value = 0.75
    rough_map.inputs["To Min"].default_value = 0.60
    rough_map.inputs["To Max"].default_value = 0.46
    nt.links.new(pores.outputs["Fac"], rough_map.inputs["Value"])
    nt.links.new(rough_map.outputs["Result"], bsdf.inputs["Roughness"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.24
    bump.inputs["Distance"].default_value = 0.002
    nt.links.new(pores.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_eggshell_inner_material() -> bpy.types.Material:
    mat = bpy.data.materials.new("src_eggshell_inner")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = hex_rgba("#F5E8C8")
    bsdf.inputs["Roughness"].default_value = 0.42
    return mat


def make_crack_glow_material() -> bpy.types.Material:
    mat = bpy.data.materials.new("mat_egg_crack_glow")
    rgba = hex_rgba("#FFF2A8")
    mat.diffuse_color = rgba
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = 0.16
    if "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = hex_rgba("#FFAD1F")
        bsdf.inputs["Emission Strength"].default_value = 4.2
    return mat


# ---------------------------------------------------------------------------
# Sculpted Cozy Nest Geometry (Rich Woven Twig Basket + Selective Velvet Moss)
# ---------------------------------------------------------------------------


def _add_swept_tube(
    bm: bmesh.types.BMesh,
    pts: list[Vector],
    radii: list[float],
    sides: int = 5,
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
            tan = Vector((1.0, 0.0, 0.0))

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
            wob = 1.0 + 0.11 * math.sin(ang * 2.0 + i * 1.3)
            p = pts[i] + (side * math.cos(ang) + up * math.sin(ang)) * (rad * wob)
            p.z = max(0.0, p.z)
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


def _add_organic_moss_pad(
    bm: bmesh.types.BMesh,
    ang: float,
    rad: float,
    zb: float,
    lt: float,
    wr: float,
    hh: float,
    tilt: float,
    seed: int,
) -> None:
    """Sculpt a lush, smoothly subdivided organic mossy blanket hugging the woven twig rim."""
    nu, nv = 18, 8
    m_verts = []
    for vi in range(nv + 1):
        v_lat = (vi / nv) * (math.pi * 0.64)
        sin_v = math.sin(v_lat)
        cos_v = math.cos(v_lat)
        ring = []
        for ui in range(nu):
            u_ang = (ui / nu) * 2.0 * math.pi
            cu, su = math.cos(u_ang), math.sin(u_ang)
            # Multi-octave scalloped pillow lumps (looks like natural pillow moss!)
            lump_xy = (
                1.0
                + 0.18 * math.sin(u_ang * 3.0 + seed * 1.9)
                + 0.11 * math.cos(u_ang * 5.0 - seed * 1.3)
                + 0.06 * math.sin(u_ang * 7.0 + vi * 0.7)
            )
            lump_z = (
                1.0
                + 0.24 * math.sin(u_ang * 3.0 + seed * 2.3) * sin_v
                + 0.14 * math.cos(u_ang * 5.0 + v_lat * 2.5 + seed) * sin_v
            )
            lx = cu * sin_v * lt * lump_xy
            ly = su * sin_v * wr * lump_xy
            lz = cos_v * hh * lump_z
            arc_ang = ang + lx / max(0.14, rad)
            p_rad = rad + ly
            p = Vector((math.cos(arc_ang) * p_rad, math.sin(arc_ang) * p_rad, zb + lz - ly * tilt))
            p.z = max(0.010, p.z)
            ring.append(bm.verts.new(p))
        m_verts.append(ring)

    top_pole = bm.verts.new(
        Vector((math.cos(ang) * rad, math.sin(ang) * rad, zb + hh * 1.06))
    )
    for ui in range(nu):
        un = (ui + 1) % nu
        f = bm.faces.new((top_pole, m_verts[1][ui], m_verts[1][un]))
        f.material_index = 1
        f.smooth = True
    for vi in range(1, nv):
        for ui in range(nu):
            un = (ui + 1) % nu
            f = bm.faces.new((m_verts[vi][ui], m_verts[vi + 1][ui], m_verts[vi + 1][un], m_verts[vi][un]))
            f.material_index = 1
            f.smooth = True
    for v in m_verts[0]:
        bm.verts.remove(v)


def build_cozy_nest_mesh(
    mat_bark: bpy.types.Material,
    mat_moss: bpy.types.Material,
    mat_leaf: bpy.types.Material,
    mat_earth: bpy.types.Material,
) -> bpy.types.Object:
    """Build cohesive woven twig basket + selective velvety moss pads + radial leaf bedding."""
    rng = random.Random(4207)
    mesh = bpy.data.meshes.new("nest_moss_ring")
    bm = bmesh.new()

    # Material slots: 0 = bark, 1 = moss, 2 = leaf, 3 = earth
    # 1. Subtle recessed dark earthy nest floor (sits flush at Z = 0, hidden under twigs & leaves)
    u_seg, r_seg = 24, 4
    base_rings = []
    center_top = bm.verts.new(Vector((0.0, 0.0, 0.013)))
    center_bot = bm.verts.new(Vector((0.0, 0.0, 0.0)))
    for ri in range(1, r_seg + 1):
        t = ri / r_seg
        rad = 0.232 * t
        z_top = 0.013 + (0.018 * (t**2.0) if t < 0.86 else 0.008)
        ring_t, ring_b = [], []
        for ui in range(u_seg):
            ang = (ui / u_seg) * 2.0 * math.pi
            rr = rad * (1.0 + 0.02 * math.sin(ang * 5.0 + ri))
            ring_t.append(bm.verts.new(Vector((math.cos(ang) * rr, math.sin(ang) * rr, z_top))))
            ring_b.append(bm.verts.new(Vector((math.cos(ang) * rr, math.sin(ang) * rr, 0.0))))
        base_rings.append((ring_t, ring_b))

    for ui in range(u_seg):
        un = (ui + 1) % u_seg
        ft = bm.faces.new((center_top, base_rings[0][0][ui], base_rings[0][0][un]))
        ft.material_index = 3
        ft.smooth = True
        fb = bm.faces.new((center_bot, base_rings[0][1][un], base_rings[0][1][ui]))
        fb.material_index = 3
        fb.smooth = True
    for ri in range(r_seg - 1):
        rt0, rb0 = base_rings[ri]
        rt1, rb1 = base_rings[ri + 1]
        for ui in range(u_seg):
            un = (ui + 1) % u_seg
            ft = bm.faces.new((rt0[ui], rt1[ui], rt1[un], rt0[un]))
            ft.material_index = 3
            ft.smooth = True
            fb = bm.faces.new((rb0[ui], rb0[un], rb1[un], rb1[ui]))
            fb.material_index = 3
            fb.smooth = True
    rt_out, rb_out = base_rings[-1]
    for ui in range(u_seg):
        un = (ui + 1) % u_seg
        fw = bm.faces.new((rb_out[ui], rb_out[un], rt_out[un], rt_out[ui]))
        fw.material_index = 3
        fw.smooth = True

    # 2. Rich Interwoven Gnarled Twig Basket (56 layered curving branches!)
    # Clearly visible on the outer silhouette AND woven inside the cozy bowl rim!
    tiers = [
        # (count, base_r, base_z, span, r_lo, r_hi, amp_r, amp_z, splay_chance)
        (16, 0.242, 0.014, 1.32, 0.0068, 0.0102, 0.016, 0.009, 0.55),  # Sturdy outer base weave
        (16, 0.228, 0.032, 1.42, 0.0058, 0.0090, 0.019, 0.012, 0.50),  # Mid diagonal outer wall
        (14, 0.205, 0.048, 1.38, 0.0050, 0.0078, 0.018, 0.011, 0.35),  # Upper braided rim
        (12, 0.168, 0.028, 1.52, 0.0046, 0.0068, 0.016, 0.009, 0.0),   # Inner cozy basket lining
        (8, 0.138, 0.017, 1.58, 0.0040, 0.0058, 0.014, 0.005, 0.0),    # Woven floor cradle under leaves
    ]
    for tier_idx, (count, base_r, base_z, span, r_lo, r_hi, amp_r, amp_z, splay_p) in enumerate(tiers):
        for i in range(count):
            a0 = (i / count) * 2.0 * math.pi + tier_idx * 0.24 + rng.uniform(-0.10, 0.10)
            a_span = span * rng.uniform(0.84, 1.18)
            segs = 10
            pts, radii = [], []
            phase_r = rng.uniform(0, 6.28)
            phase_z = rng.uniform(0, 6.28)
            thickness = rng.uniform(r_lo, r_hi)
            splay_end = rng.uniform(0.018, 0.042) if rng.random() < splay_p else 0.005
            splay_start = rng.uniform(0.010, 0.025) if (tier_idx < 2 and i % 3 == 0) else 0.0
            for s in range(segs):
                u = s / (segs - 1)
                ang = a0 + u * a_span
                rr = (
                    base_r
                    + math.sin(u * math.pi * 2.1 + phase_r) * amp_r
                    + (u**2.5) * splay_end
                    + ((1.0 - u) ** 2.6) * splay_start
                )
                zz = (
                    base_z
                    + math.sin(u * math.pi * 1.9 + phase_z) * amp_z
                    + math.sin(u * math.pi) * 0.008
                    + (u**2.4) * (0.014 if splay_end > 0.02 else 0.0)
                )
                pts.append(Vector((math.cos(ang) * rr, math.sin(ang) * rr, max(0.004, zz))))
                taper = math.sin(u * math.pi) ** 0.38
                radii.append(max(0.0020, thickness * (0.34 + 0.66 * taper)))
            _add_swept_tube(bm, pts, radii, sides=5, mat_idx=0, cap_ends=True)

            # Delicate forked twig shoots sticking naturally out of outer rim
            if tier_idx < 2 and i % 4 == 0:
                fork_start = pts[5]
                fork_ang = a0 + 0.55 * a_span + rng.uniform(0.16, 0.36)
                f_pts = [
                    fork_start,
                    fork_start + Vector((math.cos(fork_ang) * 0.026, math.sin(fork_ang) * 0.026, 0.011)),
                    fork_start + Vector((math.cos(fork_ang + 0.12) * 0.052, math.sin(fork_ang + 0.12) * 0.052, 0.018)),
                ]
                _add_swept_tube(bm, f_pts, [0.0046, 0.0032, 0.0016], sides=4, mat_idx=0, cap_ends=True)

    # 3. Selective Plush Velvet Moss Cushions draped artfully along the top rim!
    # Leaves generous stretches of rich dark-brown woven twigs visible around the outer sides & inner bowl!
    moss_pads = [
        # (angle_rad, radius, z_base, len_tang, width_rad, height, tilt_out)
        (1.57, 0.214, 0.048, 0.118, 0.042, 0.024, 0.18),   # Back-top mossy ledge (cradles stamp tablets)
        (2.38, 0.218, 0.046, 0.088, 0.044, 0.026, 0.22),   # Back-left lush moss drape
        (0.76, 0.218, 0.046, 0.086, 0.042, 0.025, 0.22),   # Back-right moss drape
        (-2.22, 0.222, 0.045, 0.078, 0.042, 0.024, 0.24),  # Front-left mossy pillow (keepsake alcove base)
        (-1.57, 0.218, 0.045, 0.110, 0.040, 0.022, 0.22),  # Front-center mossy bed (cradles heart geodes!)
        (-0.88, 0.220, 0.045, 0.072, 0.040, 0.023, 0.24),  # Front-right moss tuft
    ]
    for idx, (ang, rad, zb, lt, wr, hh, tilt) in enumerate(moss_pads):
        _add_organic_moss_pad(bm, ang, rad, zb, lt, wr, hh, tilt, seed=idx + 3)

    # 4. Lush Radial Woodland Bedding Leaves cradling the egg inside the cozy basket center!
    leaf_count = 18
    for li in range(leaf_count):
        ang = (li / leaf_count) * 2.0 * math.pi + (0.12 if li % 2 else 0.0) + rng.uniform(-0.04, 0.04)
        layer = li % 2
        l_len = rng.uniform(0.128, 0.156) if layer == 0 else rng.uniform(0.102, 0.128)
        l_wid = rng.uniform(0.028, 0.038)
        z_lift = 0.015 + layer * 0.006 + rng.uniform(-0.0015, 0.0015)

        cos_a, sin_a = math.cos(ang), math.sin(ang)
        fwd = Vector((cos_a, sin_a, 0.0))
        right = Vector((-sin_a, cos_a, 0.0))

        n_len = 7
        rows = []
        for si in range(n_len + 1):
            t = si / n_len
            # Sculpted notched leaf silhouette (organic slight serration along edge!)
            serr = 1.0 + 0.12 * math.sin(t * math.pi * 5.0)
            w = l_wid * (math.sin(t * math.pi) ** 0.68) * serr
            r_pos = 0.022 + t * l_len
            z_curve = z_lift + 0.032 * (t**1.8) - 0.008 * (t**3.4)
            v_left = bm.verts.new(fwd * r_pos - right * w + Vector((0, 0, z_curve + w * 0.16)))
            v_mid = bm.verts.new(fwd * r_pos + Vector((0, 0, z_curve)))
            v_right = bm.verts.new(fwd * r_pos + right * w + Vector((0, 0, z_curve + w * 0.16)))
            rows.append((v_left, v_mid, v_right))

        for si in range(n_len):
            l0, m0, r0 = rows[si]
            l1, m1, r1 = rows[si + 1]
            for quad in ((l0, m0, m1, l1), (m0, r0, r1, m1)):
                f = bm.faces.new(quad)
                f.material_index = 2
                f.smooth = True

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new("nest_moss_ring", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_bark)
    obj.data.materials.append(mat_moss)
    obj.data.materials.append(mat_leaf)
    obj.data.materials.append(mat_earth)
    return obj


# ---------------------------------------------------------------------------
# Smooth Rounded Prehistoric Egg (Spherical Polar — Zero Pointy Tip!)
# ---------------------------------------------------------------------------


def egg_surface_point(u_angle: float, v_norm: float, scale_r: float = 1.0) -> Vector:
    """True spherical-polar cozy dino egg: height ~0.230 m, smooth rounded top dome & plump bottom."""
    theta = max(0.0, min(1.0, v_norm)) * math.pi  # 0 = bottom pole, pi = top pole
    cos_t = math.cos(theta)
    sin_t = math.sin(theta)
    # Smooth egg oval: cos_t = +1 at bottom (fatter), cos_t = -1 at top (gracefully tapered rounded dome)
    z = 0.018 + 0.115 * (1.0 - cos_t)
    r = 0.095 * sin_t * (1.0 + 0.16 * cos_t) * scale_r
    return Vector((r * math.cos(u_angle), r * math.sin(u_angle), z))


def seam_v(angle: float) -> float:
    """Organic irregular zig-zag prehistoric eggshell fracture seam around the equator."""
    a = angle % (2.0 * math.pi)
    teeth = 7.0
    phase = (a / (2.0 * math.pi)) * teeth
    frac = phase - math.floor(phase)
    tri = 2.0 * frac if frac < 0.5 else 2.0 * (1.0 - frac)
    asym = 0.022 * math.sin(a * 2.0 + 0.6) + 0.015 * math.cos(a * 3.0 - 0.4)
    return 0.43 + 0.088 * tri + asym


def build_shell_half(
    name: str,
    is_top: bool,
    mat_outer: bpy.types.Material,
    mat_inner: bpy.types.Material,
) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()

    u_steps = 40
    v_steps = 12
    thickness = 0.0078
    bevel_h = 0.0020

    outer_rings = []
    inner_rings = []
    for vi in range(v_steps + 1):
        # Ease pole spacing so the rounded crown has dense clean rings
        t = vi / v_steps
        t_pole = 0.025 + 0.975 * t
        o_ring, i_ring = [], []
        for ui in range(u_steps):
            ang = (ui / u_steps) * 2.0 * math.pi
            sv = seam_v(ang)
            v_val = (1.0 * (1.0 - t_pole) + sv * t_pole) if is_top else (0.0 * (1.0 - t_pole) + sv * t_pole)
            p_out = egg_surface_point(ang, v_val, 1.0)
            p_in = egg_surface_point(ang, v_val, 1.0 - thickness / 0.095)
            # Push inner surface slightly along pole normal
            p_in.z += (-thickness * 0.7 if is_top else thickness * 0.7) * (1.0 - t)
            o_ring.append(bm.verts.new(p_out))
            i_ring.append(bm.verts.new(p_in))
        outer_rings.append(o_ring)
        inner_rings.append(i_ring)

    for vi in range(v_steps):
        for ui in range(u_steps):
            un = (ui + 1) % u_steps
            if is_top:
                fo = bm.faces.new((outer_rings[vi][ui], outer_rings[vi + 1][ui], outer_rings[vi + 1][un], outer_rings[vi][un]))
                fi = bm.faces.new((inner_rings[vi][ui], inner_rings[vi][un], inner_rings[vi + 1][un], inner_rings[vi + 1][ui]))
            else:
                fo = bm.faces.new((outer_rings[vi][ui], outer_rings[vi][un], outer_rings[vi + 1][un], outer_rings[vi + 1][ui]))
                fi = bm.faces.new((inner_rings[vi][ui], inner_rings[vi + 1][ui], inner_rings[vi + 1][un], inner_rings[vi][un]))
            fo.material_index = 0
            fo.smooth = True
            fi.material_index = 1
            fi.smooth = True

    mid_ring = []
    for ui in range(u_steps):
        p_o = outer_rings[v_steps][ui].co
        p_i = inner_rings[v_steps][ui].co
        p_mid = (p_o + p_i) * 0.5 + Vector((0.0, 0.0, -bevel_h if is_top else bevel_h))
        mid_ring.append(bm.verts.new(p_mid))

    for ui in range(u_steps):
        un = (ui + 1) % u_steps
        if is_top:
            f1 = bm.faces.new((outer_rings[v_steps][ui], mid_ring[ui], mid_ring[un], outer_rings[v_steps][un]))
            f2 = bm.faces.new((mid_ring[ui], inner_rings[v_steps][ui], inner_rings[v_steps][un], mid_ring[un]))
        else:
            f1 = bm.faces.new((outer_rings[v_steps][ui], outer_rings[v_steps][un], mid_ring[un], mid_ring[ui]))
            f2 = bm.faces.new((mid_ring[ui], mid_ring[un], inner_rings[v_steps][un], inner_rings[v_steps][ui]))
        f1.material_index = 1
        f1.smooth = True
        f2.material_index = 1
        f2.smooth = True

    pole_out = bm.verts.new(egg_surface_point(0.0, 1.0 if is_top else 0.0, 1.0))
    pole_in = bm.verts.new(
        egg_surface_point(0.0, 1.0 if is_top else 0.0, 1.0) + Vector((0, 0, -thickness if is_top else thickness))
    )
    for ui in range(u_steps):
        un = (ui + 1) % u_steps
        if is_top:
            fo = bm.faces.new((pole_out, outer_rings[0][ui], outer_rings[0][un]))
            fi = bm.faces.new((pole_in, inner_rings[0][un], inner_rings[0][ui]))
        else:
            fo = bm.faces.new((pole_out, outer_rings[0][un], outer_rings[0][ui]))
            fi = bm.faces.new((pole_in, inner_rings[0][ui], inner_rings[0][un]))
        fo.material_index = 0
        fo.smooth = True
        fi.material_index = 1
        fi.smooth = True

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_outer)
    obj.data.materials.append(mat_inner)
    return obj


def build_glowing_cracks(mat_glow: bpy.types.Material) -> bpy.types.Object:
    """Crisp glowing amber zig-zag fracture seam + delicate branching hairline cracks."""
    mesh = bpy.data.meshes.new("egg_cracks")
    bm = bmesh.new()

    steps = 56
    pts, radii = [], []
    for i in range(steps + 1):
        ang = (i / steps) * 2.0 * math.pi
        sv = seam_v(ang)
        pts.append(egg_surface_point(ang, sv, 1.008))
        radii.append(0.0024 + 0.0011 * abs(math.sin(ang * 3.5)))
    _add_swept_tube(bm, pts, radii, sides=5, mat_idx=0, cap_ends=False)

    fork_specs = [
        (-1.55, 0.13, 0.10),
        (-1.12, -0.10, -0.08),
        (-2.02, 0.12, -0.09),
        (0.55, 0.10, 0.08),
        (2.35, -0.09, 0.07),
    ]
    for a0, dv, da in fork_specs:
        sv0 = seam_v(a0)
        f_pts = [
            egg_surface_point(a0, sv0, 1.008),
            egg_surface_point(a0 + da * 0.45, sv0 + dv * 0.48, 1.006),
            egg_surface_point(a0 + da, sv0 + dv, 1.004),
        ]
        _add_swept_tube(bm, f_pts, [0.0024, 0.0015, 0.0007], sides=4, mat_idx=0, cap_ends=True)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new("egg_cracks", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_glow)
    return obj


def main() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)

    mat_bark = make_bark_source_material()
    mat_moss = make_moss_source_material()
    mat_leaf = make_bedding_leaf_source_material()
    mat_earth = make_earth_base_source_material()
    mat_egg_out = make_eggshell_source_material()
    mat_egg_in = make_eggshell_inner_material()
    mat_glow = make_crack_glow_material()

    nest = build_cozy_nest_mesh(mat_bark, mat_moss, mat_leaf, mat_earth)
    egg_bottom = build_shell_half("egg_bottom", is_top=False, mat_outer=mat_egg_out, mat_inner=mat_egg_in)
    egg_top = build_shell_half("egg_top", is_top=True, mat_outer=mat_egg_out, mat_inner=mat_egg_in)
    cracks = build_glowing_cracks(mat_glow)

    print("Baking nest_moss_ring PBR atlas (1024² Albedo/Normal + 512² ORM)...")
    bake_shared_pbr_atlas(
        [nest],
        prefix="nest_base",
        tex_size=1024,
        orm_size=512,
        island_margin=0.011,
        ao_tint_srgb=(0.18, 0.14, 0.09),
        ao_strength=0.62,
        ao_samples=16,
        sheen_weight=0.10,
        sheen_roughness=0.72,
        sheen_tint_hex="#5E7A44",
        normal_strength=1.15,
    )

    print("Baking speckled eggshell PBR atlas (512² Albedo/Normal/ORM)...")
    bake_shared_pbr_atlas(
        [egg_bottom, egg_top],
        prefix="egg_shell",
        tex_size=512,
        orm_size=512,
        island_margin=0.015,
        ao_tint_srgb=(0.54, 0.46, 0.34),
        ao_strength=0.38,
        ao_samples=16,
        isolate_ao_per_object=True,
        coat_weight=0.14,
        coat_roughness=0.36,
        normal_strength=0.90,
    )

    bpy.ops.object.select_all(action="DESELECT")
    cracks.select_set(True)
    bpy.context.view_layer.objects.active = cracks
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(island_margin=0.02, scale_to_bounds=True)
    bpy.ops.object.mode_set(mode="OBJECT")

    all_objs = [nest, egg_bottom, egg_top, cracks]
    total_tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in all_objs)
    print("=== egg_and_nest.glb Stats ===")
    for o in all_objs:
        tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
        print(f"  {o.name:16s}: {tris:5d} tris, mats={[m.name for m in o.data.materials]}")
    print(f"  TOTAL           : {total_tris:5d} tris")

    export_ktx2_glb(OUT_GLB, all_objs)
    print(f"Exported: {OUT_GLB}")

    render_nest_studio_shot(
        os.path.join(WORK_DIR, "egg_and_nest_lv1.png"),
        cam_pos=Vector((0.0, -0.68, 0.56)),
        target=Vector((0.0, 0.0, 0.08)),
        lens=52.0,
        res=800,
        samples=20,
    )
    egg_top.hide_render = True
    cracks.hide_render = True
    render_nest_studio_shot(
        os.path.join(WORK_DIR, "egg_and_nest_hatched.png"),
        cam_pos=Vector((0.0, -0.68, 0.56)),
        target=Vector((0.0, 0.0, 0.07)),
        lens=52.0,
        res=800,
        samples=20,
    )
    print("Rendered verification previews to blender/work/")


if __name__ == "__main__":
    main()
