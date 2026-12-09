"""
Headless Blender 5.x script to build and export Milestone 4 unlockable wearables:
  public/assets/models/wearables.glb

Run via:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/scripts/build_wearables.py

Named runtime nodes inside wearables.glb (meter scale, centered cleanly for socket_hat & socket_neck):
- wearable_cozy_scarf    : Warm coral-red knitted scarf with dangling ends (attaches to socket_neck)
- wearable_explorer_hat  : Classic tan safari explorer hat with leather band (attaches to socket_hat)
- wearable_bow_tie       : Dapper crimson & gold bow tie (attaches to socket_neck)
- wearable_golden_crown  : Tiny gleaming golden crown with teal/ruby gems (attaches to socket_hat)
- wearable_santa_hat     : Festive plush red Santa hat with white fur brim & droopy pom-pom (attaches to socket_hat)
"""

import math
import os
import bpy
import bmesh
from mathutils import Vector, Euler


SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_GLB = os.path.join(REPO_ROOT, "public", "assets", "models", "wearables.glb")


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


def make_material(name, hex_color, roughness=0.55, metallic=0.0, emission_hex=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    rgba = hex_rgba(hex_color)
    mat.diffuse_color = rgba
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission_hex and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = hex_rgba(emission_hex)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def make_ellipsoid(name, center, radii, rot=(0.0, 0.0, 0.0), seg=14, rings=10, mat=None):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)
    rot_m = Euler(rot, "XYZ").to_matrix()
    c = Vector(center)
    rx, ry, rz = radii
    for v in bm.verts:
        v.co = (rot_m @ Vector((v.co.x * rx, v.co.y * ry, v.co.z * rz))) + c
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    return obj


def join_parts(parts, final_name):
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = final_name
    obj.data.name = f"{final_name}_mesh"
    return obj


def build_cozy_scarf():
    """Wraps cleanly around the dino's neck (origin = socket_neck, forward = -Y in Blender)."""
    mat_coral = make_material("mat_scarf_coral", "#E85D4A", roughness=0.82)
    mat_stripe = make_material("mat_scarf_cream", "#F8E8B0", roughness=0.82)

    parts = []
    # Cozy puffed ring of scarf segments around the neck (radius ~0.049m)
    count = 16
    for i in range(count):
        a = (i / count) * math.pi * 2
        r = 0.048
        cx = math.cos(a) * r
        cy = math.sin(a) * r + 0.008
        parts.append(make_ellipsoid(
            f"sc_seg_{i}",
            (cx, cy, 0.0),
            (0.017, 0.017, 0.015),
            rot=(0.0, 0.0, a),
            seg=10,
            rings=8,
            mat=mat_stripe if i % 4 == 0 else mat_coral,
        ))
    # Cute knotted front scarf tail draping down the chest (-Y, -Z)
    parts.append(make_ellipsoid("sc_knot", (0.018, -0.046, -0.004), (0.016, 0.015, 0.015), seg=10, rings=8, mat=mat_coral))
    parts.append(make_ellipsoid("sc_tail_1", (0.024, -0.056, -0.032), (0.014, 0.008, 0.028), rot=(0.22, -0.15, 0.1), seg=10, rings=8, mat=mat_coral))
    parts.append(make_ellipsoid("sc_tail_stripe", (0.026, -0.060, -0.048), (0.013, 0.008, 0.008), rot=(0.22, -0.15, 0.1), seg=10, rings=6, mat=mat_stripe))
    parts.append(make_ellipsoid("sc_tail_2", (0.006, -0.052, -0.024), (0.012, 0.007, 0.020), rot=(0.15, 0.25, -0.15), seg=10, rings=8, mat=mat_coral))
    return join_parts(parts, "wearable_cozy_scarf")


def build_explorer_hat():
    """Sits jauntily on top of the head (origin = socket_hat, Z=0 is crown contact)."""
    mat_tan = make_material("mat_hat_tan", "#C9A16B", roughness=0.72)
    mat_band = make_material("mat_hat_band", "#5C3A21", roughness=0.62)
    mat_buckle = make_material("mat_hat_buckle", "#F2C94C", roughness=0.25, metallic=0.8)

    parts = [
        # Wide friendly safari brim
        make_ellipsoid("eh_brim", (0.0, -0.004, 0.004), (0.072, 0.082, 0.009), rot=(-0.06, 0.0, 0.0), seg=22, rings=10, mat=mat_tan),
        # Rounded explorer dome
        make_ellipsoid("eh_crown", (0.0, 0.0, 0.026), (0.046, 0.052, 0.032), rot=(-0.06, 0.0, 0.0), seg=20, rings=12, mat=mat_tan),
        # Leather band
        make_ellipsoid("eh_band", (0.0, 0.0, 0.015), (0.048, 0.054, 0.008), rot=(-0.06, 0.0, 0.0), seg=20, rings=8, mat=mat_band),
        # Little golden explorer badge on front (-Y)
        make_ellipsoid("eh_badge", (0.0, -0.052, 0.018), (0.010, 0.005, 0.008), seg=10, rings=6, mat=mat_buckle),
    ]
    return join_parts(parts, "wearable_explorer_hat")


def build_bow_tie():
    """Dapper crimson & gold bow tie sitting neatly at the front of socket_neck (-Y)."""
    mat_red = make_material("mat_bowtie_red", "#D63B4C", roughness=0.48)
    mat_gold = make_material("mat_bowtie_gold", "#F5CB5C", roughness=0.32, metallic=0.4)

    parts = [
        # Center knot
        make_ellipsoid("bt_knot", (0.0, -0.048, -0.004), (0.010, 0.009, 0.010), seg=10, rings=8, mat=mat_gold),
        # Left & right bow wings
        make_ellipsoid("bt_wing_L", (0.022, -0.047, -0.004), (0.022, 0.007, 0.015), rot=(0.0, 0.12, -0.18), seg=12, rings=8, mat=mat_red),
        make_ellipsoid("bt_wing_R", (-0.022, -0.047, -0.004), (0.022, 0.007, 0.015), rot=(0.0, -0.12, 0.18), seg=12, rings=8, mat=mat_red),
    ]
    return join_parts(parts, "wearable_bow_tie")


def build_golden_crown():
    """Tiny gleaming golden royal crown perched on socket_hat with 5 spikes & cute gems!"""
    mat_gold = make_material("mat_crown_gold", "#F7C948", roughness=0.22, metallic=0.82, emission_hex="#D99B1E", emission_strength=0.18)
    mat_ruby = make_material("mat_crown_ruby", "#E63956", roughness=0.14, emission_hex="#FF4769", emission_strength=0.45)
    mat_teal = make_material("mat_crown_teal", "#3CE0D0", roughness=0.14, emission_hex="#47F0DE", emission_strength=0.45)

    parts = []
    # Crown base ring
    ring_n = 16
    r = 0.030
    for i in range(ring_n):
        a = (i / ring_n) * math.pi * 2
        parts.append(make_ellipsoid(
            f"cr_base_{i}",
            (math.cos(a) * r, math.sin(a) * r, 0.010),
            (0.009, 0.009, 0.012),
            seg=8,
            rings=6,
            mat=mat_gold,
        ))
    # 5 regal crown points with tiny jewel pearls on top + front gems
    pts = 5
    for i in range(pts):
        a = (i / pts) * math.pi * 2 - math.pi * 0.5
        px, py = math.cos(a) * r, math.sin(a) * r
        parts.append(make_ellipsoid(
            f"cr_spike_{i}",
            (px, py, 0.028),
            (0.007, 0.007, 0.018),
            seg=10,
            rings=6,
            mat=mat_gold,
        ))
        parts.append(make_ellipsoid(
            f"cr_tip_{i}",
            (px, py, 0.044),
            (0.0055, 0.0055, 0.0055),
            seg=8,
            rings=6,
            mat=mat_ruby if i % 2 == 0 else mat_teal,
        ))
        # Jewel inset on crown band
        parts.append(make_ellipsoid(
            f"cr_gem_{i}",
            (px * 1.15, py * 1.15, 0.012),
            (0.005, 0.005, 0.005),
            seg=8,
            rings=6,
            mat=mat_teal if i % 2 == 0 else mat_ruby,
        ))
    return join_parts(parts, "wearable_golden_crown")


def build_santa_hat():
    """Festive plush crimson Santa hat with fluffy white faux-fur brim & bouncy pom-pom (origin = socket_hat)."""
    mat_red = make_material("mat_santa_red", "#D92332", roughness=0.68, emission_hex="#8A121C", emission_strength=0.10)
    mat_fur = make_material("mat_santa_fur", "#F8FBFF", roughness=0.88, emission_hex="#DCEEFF", emission_strength=0.08)

    parts = []
    # Fluffy snow-white faux-fur brim encircling the base of the hat
    brim_n = 16
    brim_r = 0.044
    for i in range(brim_n):
        a = (i / brim_n) * math.pi * 2
        wobble = 0.0022 if i % 2 == 0 else -0.0016
        parts.append(
            make_ellipsoid(
                f"sh_fur_{i}",
                (math.cos(a) * brim_r, math.sin(a) * brim_r, 0.011 + wobble),
                (0.014, 0.014, 0.013),
                seg=10,
                rings=8,
                mat=mat_fur,
            )
        )

    # Soft curved crimson velvet cone leaning playfully backward (+Y) and slightly right (+X)
    # (Blender forward is -Y, so +Y droops cozy over the back/side of the head!)
    cone_segs = [
        ((0.000, 0.000, 0.025), (0.042, 0.043, 0.022), (0.05, 0.02, 0.0)),
        ((0.004, 0.007, 0.046), (0.036, 0.036, 0.022), (0.22, 0.12, 0.0)),
        ((0.012, 0.018, 0.066), (0.028, 0.028, 0.020), (0.48, 0.24, 0.0)),
        ((0.024, 0.033, 0.080), (0.020, 0.020, 0.018), (0.88, 0.36, 0.0)),
        ((0.038, 0.050, 0.082), (0.013, 0.013, 0.016), (1.35, 0.45, 0.0)),
        ((0.049, 0.062, 0.072), (0.009, 0.009, 0.012), (1.85, 0.52, 0.0)),
    ]
    for idx, (pos, rad, rot) in enumerate(cone_segs):
        parts.append(
            make_ellipsoid(
                f"sh_cone_{idx}",
                pos,
                rad,
                rot=rot,
                seg=16,
                rings=10,
                mat=mat_red,
            )
        )

    # Plump fluffy white pom-pom at the drooped tip
    parts.append(
        make_ellipsoid(
            "sh_pompom",
            (0.057, 0.072, 0.060),
            (0.017, 0.017, 0.017),
            seg=14,
            rings=10,
            mat=mat_fur,
        )
    )
    # Extra micro-tufts around the pom-pom for cozy plush silhouette
    for i in range(5):
        a = (i / 5.0) * math.pi * 2
        parts.append(
            make_ellipsoid(
                f"sh_pom_tuft_{i}",
                (0.057 + math.cos(a) * 0.008, 0.072 + math.sin(a) * 0.008, 0.060 + (0.005 if i % 2 == 0 else -0.005)),
                (0.010, 0.010, 0.010),
                seg=8,
                rings=6,
                mat=mat_fur,
            )
        )
    return join_parts(parts, "wearable_santa_hat")


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    build_cozy_scarf()
    build_explorer_hat()
    build_bow_tie()
    build_golden_crown()
    build_santa_hat()

    os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        export_yup=True,
    )
    print(f"Exported: {OUT_GLB}")


if __name__ == "__main__":
    main()
