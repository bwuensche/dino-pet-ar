"""
Headless Blender 5.x script to build and export the Speckled Prehistoric Egg & Cozy Floor Nest
(public/assets/models/egg_and_nest.glb).

Run via:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/scripts/build_egg_and_nest.py

Named runtime nodes inside egg_and_nest.glb:
- nest_moss_ring : Persistent cozy ring of warm twigs & sage moss on floor (Z = 0)
- egg_bottom     : Speckled lower eggshell half (stays behind as the Cozy Floor Nest!)
- egg_top        : Matching speckled upper eggshell dome (pops open & hides on hatch)
- egg_cracks     : Glowing amber-gold zig-zag crack ring revealed progressively as user taps egg
"""

import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)
from palette_atlas import bake_palette_atlas  # noqa: E402

REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_GLB = os.path.join(REPO_ROOT, "public", "assets", "models", "egg_and_nest.glb")


def srgb_to_linear(c: float) -> float:
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_rgba(hex_str: str, alpha: float = 1.0):
    h = hex_str.lstrip("#")
    return (
        srgb_to_linear(int(h[0:2], 16) / 255.0),
        srgb_to_linear(int(h[2:4], 16) / 255.0),
        srgb_to_linear(int(h[4:6], 16) / 255.0),
        alpha,
    )


def make_material(name, hex_color, roughness=0.65, emission_hex=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    rgba = hex_rgba(hex_color)
    mat.diffuse_color = rgba
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    if emission_hex and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = hex_rgba(emission_hex)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def egg_surface_point(u_angle: float, v_norm: float, scale_r: float = 1.0) -> Vector:
    """Parametric cozy dino egg: v_norm in [0, 1], height ~0.23m, radius ~0.095m."""
    # Egg height z from 0.015m to 0.245m
    z = 0.015 + 0.230 * v_norm
    # Asymmetric egg radius profile (fatter lower half, cute tapered top)
    profile = math.sin(v_norm * math.pi)
    taper = 1.0 - 0.24 * (v_norm - 0.35)
    r = 0.098 * profile * max(0.2, taper) * scale_r
    return Vector((r * math.cos(u_angle), r * math.sin(u_angle), z))


def seam_v(angle: float) -> float:
    """Cute zig-zag crack line around the egg equator (v ~ 0.44 +- 0.065)."""
    teeth = 8
    phase = (angle / (2.0 * math.pi)) * teeth
    frac = phase - math.floor(phase)
    tri = 2.0 * frac if frac < 0.5 else 2.0 * (1.0 - frac)  # 0..1
    return 0.40 + 0.09 * tri


def build_shell_half(name: str, is_top: bool, mat_shell, mat_speckle):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()

    u_steps = 32
    v_steps = 12
    thickness = 0.008

    outer_rings = []
    inner_rings = []

    for vi in range(v_steps + 1):
        t = vi / v_steps  # 0 at pole, 1 at seam
        o_ring = []
        i_ring = []
        for ui in range(u_steps):
            ang = (ui / u_steps) * 2.0 * math.pi
            sv = seam_v(ang)
            if is_top:
                v_val = 0.995 * (1.0 - t) + sv * t
            else:
                v_val = 0.005 * (1.0 - t) + sv * t

            p_out = egg_surface_point(ang, v_val, 1.0)
            p_in = egg_surface_point(ang, v_val, 1.0 - thickness / 0.095)
            # Nudge inner pole slightly up/down so shell has thickness
            if vi == 0:
                p_in.z += -thickness if is_top else thickness
            o_ring.append(bm.verts.new(p_out))
            i_ring.append(bm.verts.new(p_in))
        outer_rings.append(o_ring)
        inner_rings.append(i_ring)

    # Outer & inner faces
    for vi in range(v_steps):
        for ui in range(u_steps):
            un = (ui + 1) % u_steps
            if is_top:
                bm.faces.new((outer_rings[vi][ui], outer_rings[vi + 1][ui], outer_rings[vi + 1][un], outer_rings[vi][un]))
                bm.faces.new((inner_rings[vi][ui], inner_rings[vi][un], inner_rings[vi + 1][un], inner_rings[vi + 1][ui]))
            else:
                bm.faces.new((outer_rings[vi][ui], outer_rings[vi][un], outer_rings[vi + 1][un], outer_rings[vi + 1][ui]))
                bm.faces.new((inner_rings[vi][ui], inner_rings[vi + 1][ui], inner_rings[vi + 1][un], inner_rings[vi][un]))

    # Rim bridge connecting outer & inner seam edge
    for ui in range(u_steps):
        un = (ui + 1) % u_steps
        if is_top:
            bm.faces.new((outer_rings[v_steps][ui], inner_rings[v_steps][ui], inner_rings[v_steps][un], outer_rings[v_steps][un]))
        else:
            bm.faces.new((outer_rings[v_steps][ui], outer_rings[v_steps][un], inner_rings[v_steps][un], inner_rings[v_steps][ui]))

    # Cap pole cleanly
    pole_out = bm.verts.new(egg_surface_point(0.0, 1.0 if is_top else 0.0, 1.0))
    pole_in = bm.verts.new(egg_surface_point(0.0, 1.0 if is_top else 0.0, 0.92) + Vector((0, 0, -thickness if is_top else thickness)))
    for ui in range(u_steps):
        un = (ui + 1) % u_steps
        if is_top:
            bm.faces.new((pole_out, outer_rings[0][ui], outer_rings[0][un]))
            bm.faces.new((pole_in, inner_rings[0][un], inner_rings[0][ui]))
        else:
            bm.faces.new((pole_out, outer_rings[0][un], outer_rings[0][ui]))
            bm.faces.new((pole_in, inner_rings[0][ui], inner_rings[0][un]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        f.smooth = True

    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_shell)

    # Add cute Lagoon Teal speckles onto the shell half
    speckle_specs = (
        [(0.4, 0.65, 0.017), (1.3, 0.78, 0.014), (2.2, 0.62, 0.019), (3.1, 0.72, 0.015), (4.2, 0.66, 0.018), (5.3, 0.76, 0.013), (5.8, 0.58, 0.015)]
        if is_top
        else [(0.2, 0.28, 0.016), (1.1, 0.22, 0.018), (2.4, 0.30, 0.015), (3.6, 0.24, 0.019), (4.8, 0.29, 0.015)]
    )
    speckle_objs = []
    for idx, (ang, v_val, rad) in enumerate(speckle_specs):
        s_mesh = bpy.data.meshes.new(f"{name}_sp_{idx}")
        s_bm = bmesh.new()
        bmesh.ops.create_uvsphere(s_bm, u_segments=10, v_segments=8, radius=1.0)
        p = egg_surface_point(ang, v_val, 1.005)
        n = Vector((p.x, p.y, (p.z - 0.12) * 0.55)).normalized()
        rot = n.to_track_quat("Z", "Y").to_matrix()
        for v in s_bm.verts:
            local = Vector((v.co.x * rad, v.co.y * rad * 0.85, v.co.z * 0.004))
            v.co = p + (rot @ local)
        for f in s_bm.faces:
            f.smooth = True
        s_bm.to_mesh(s_mesh)
        s_bm.free()
        so = bpy.data.objects.new(f"{name}_sp_{idx}", s_mesh)
        bpy.context.collection.objects.link(so)
        so.data.materials.append(mat_speckle)
        speckle_objs.append(so)

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    for so in speckle_objs:
        so.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.join()
    return obj


def build_glowing_cracks(mat_glow):
    mesh = bpy.data.meshes.new("egg_cracks")
    bm = bmesh.new()
    steps = 48
    tube_r = 0.0045
    ring_verts = []

    for i in range(steps):
        ang = (i / steps) * 2.0 * math.pi
        sv = seam_v(ang)
        p = egg_surface_point(ang, sv, 1.012)
        n = Vector((math.cos(ang), math.sin(ang), 0.0))
        up = Vector((0.0, 0.0, 1.0))
        ring = []
        for j in range(6):
            a = (j / 6.0) * 2.0 * math.pi
            off = n * (math.cos(a) * tube_r) + up * (math.sin(a) * tube_r)
            ring.append(bm.verts.new(p + off))
        ring_verts.append(ring)

    for i in range(steps):
        inext = (i + 1) % steps
        for j in range(6):
            jnext = (j + 1) % 6
            bm.faces.new((ring_verts[i][j], ring_verts[inext][j], ring_verts[inext][jnext], ring_verts[i][jnext]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new("egg_cracks", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_glow)
    return obj


def build_cozy_nest(mat_moss, mat_twig, mat_cushion):
    parts = []

    # Soft central mossy cushion pad sitting flush at Z = 0
    pad_mesh = bpy.data.meshes.new("nest_pad")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=12, radius=1.0)
    for v in bm.verts:
        x = v.co.x * 0.21
        y = v.co.y * 0.21
        z = max(0.0, v.co.z * 0.022 + 0.016)
        v.co = Vector((x, y, z))
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(pad_mesh)
    bm.free()
    pad = bpy.data.objects.new("nest_pad", pad_mesh)
    bpy.context.collection.objects.link(pad)
    pad.data.materials.append(mat_cushion)
    parts.append(pad)

    # Cozy woven twig & moss rim ring around perimeter
    rim_count = 16
    for i in range(rim_count):
        ang = (i / rim_count) * 2.0 * math.pi
        r = 0.205 + (0.012 if i % 2 == 0 else -0.008)
        cx, cy = r * math.cos(ang), r * math.sin(ang)
        cz = 0.028 + (0.006 if i % 2 == 0 else 0.0)
        m = bpy.data.meshes.new(f"nest_puff_{i}")
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=1.0)
        rot = Euler((0.15 if i % 2 == 0 else -0.1, 0.0, ang + math.pi * 0.5), "XYZ").to_matrix()
        rx, ry, rz = (0.048, 0.032, 0.024) if i % 3 != 0 else (0.056, 0.020, 0.016)
        for v in bm.verts:
            p = (rot @ Vector((v.co.x * rx, v.co.y * ry, v.co.z * rz))) + Vector((cx, cy, cz))
            p.z = max(0.0, p.z)
            v.co = p
        for f in bm.faces:
            f.smooth = True
        bm.to_mesh(m)
        bm.free()
        o = bpy.data.objects.new(f"nest_puff_{i}", m)
        bpy.context.collection.objects.link(o)
        o.data.materials.append(mat_twig if i % 3 == 0 else mat_moss)
        parts.append(o)

    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    nest = bpy.context.view_layer.objects.active
    nest.name = "nest_moss_ring"
    return nest


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)

    mat_shell = make_material("mat_egg_cream", "#F6EED4", roughness=0.45)
    mat_speckle = make_material("mat_egg_speckle", "#3DAFA3", roughness=0.48)
    mat_glow = make_material("mat_egg_crack_glow", "#FFE380", roughness=0.2, emission_hex="#FFD24C", emission_strength=2.2)
    mat_moss = make_material("mat_nest_moss", "#6CA368", roughness=0.82)
    mat_twig = make_material("mat_nest_twig", "#8B6342", roughness=0.86)
    mat_cushion = make_material("mat_nest_cushion", "#9BC27B", roughness=0.85)

    nest = build_cozy_nest(mat_moss, mat_twig, mat_cushion)
    egg_bottom = build_shell_half("egg_bottom", is_top=False, mat_shell=mat_shell, mat_speckle=mat_speckle)
    egg_top = build_shell_half("egg_top", is_top=True, mat_shell=mat_shell, mat_speckle=mat_speckle)
    cracks = build_glowing_cracks(mat_glow)

    # Atlas the static moss/twig/cushion nest ring into 1 material while keeping egg shell tint & crack glow live!
    bake_palette_atlas(
        [nest, egg_bottom, egg_top, cracks],
        mat_name="mat_nest_atlas",
        skip_materials={"mat_egg_cream", "mat_egg_speckle", "mat_egg_crack_glow"},
    )

    os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        export_yup=True,
        export_image_format="WEBP",
        export_image_quality=100,
    )
    print(f"Exported: {OUT_GLB}")


if __name__ == "__main__":
    main()
