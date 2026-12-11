"""
Headless Blender 5.x script to build and export Milestone 2 tactile AR toys & treats:
  public/assets/models/toys.glb

Run via:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/scripts/build_toys.py

Named runtime nodes inside toys.glb (each centered cleanly at origin, meter scale):
- toy_berry    : Juicy glowing prehistoric berry with leafy crown (~6 cm)
- toy_biscuit  : Crunchy golden bone-shaped dino biscuit (~8 cm)
- toy_pepper   : Fiery red-orange spicy volcano pepper with curly green stem (~8 cm)
- toy_ball     : Soft Lagoon-Teal & Golden-Stripe glowing fetch ball (radius 0.046 m)
- toy_firefly   : Magical warm-gold prehistoric firefly orb with cute translucent wings (~5 cm)
- toy_snowball  : Hand-packed winter snowball with frosty ice-crystal flecks (radius 0.044 m)
- toy_xylophone : 6-bar rainbow prehistoric floor mini-xylophone with individual xylo_bar_0..5 keys (~28 cm wide)
- toy_leaf_branch : Lush emerald treetop canopy leaf-branch with golden star-fruit buds (~11 cm, Brachio favorite!)
- toy_flower_ring : Glowing pastel woven vine & blossom toss ring (radius 0.072 m, Brachio Long-Neck Ring-Toss!)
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
OUT_GLB = os.path.join(REPO_ROOT, "public", "assets", "models", "toys.glb")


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


def make_material(name, hex_color, roughness=0.45, emission_hex=None, emission_strength=0.0, metallic=0.0):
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


def build_berry():
    mat_berry = make_material("mat_berry", "#B53CA6", roughness=0.28, emission_hex="#8E2A82", emission_strength=0.35)
    mat_leaf = make_material("mat_leaf", "#45B563", roughness=0.55)
    mat_seed = make_material("mat_berry_seed", "#FCEB9D", roughness=0.35)

    parts = [make_ellipsoid("b_body", (0, 0, 0), (0.030, 0.030, 0.033), seg=16, rings=12, mat=mat_berry)]
    # Cute glossy seeds around berry
    for i in range(6):
        a = (i / 6.0) * math.pi * 2
        parts.append(make_ellipsoid(
            f"b_seed_{i}",
            (math.cos(a) * 0.028, math.sin(a) * 0.028, 0.004 * (1 if i % 2 == 0 else -1)),
            (0.004, 0.004, 0.005),
            seg=6,
            rings=5,
            mat=mat_seed,
        ))
    # 4 little crown leaves on top
    for i in range(4):
        a = (i / 4.0) * math.pi * 2 + 0.3
        parts.append(make_ellipsoid(
            f"b_leaf_{i}",
            (math.cos(a) * 0.014, math.sin(a) * 0.014, 0.032),
            (0.014, 0.007, 0.004),
            rot=(0.0, -0.25, a),
            seg=8,
            rings=6,
            mat=mat_leaf,
        ))
    return join_parts(parts, "toy_berry")


def build_biscuit():
    mat_dough = make_material("mat_biscuit", "#E3B263", roughness=0.72)
    mat_crisp = make_material("mat_biscuit_chip", "#B07A3A", roughness=0.78)
    parts = [
        # Bone shaft
        make_ellipsoid("bi_bar", (0, 0, 0), (0.034, 0.014, 0.011), seg=14, rings=10, mat=mat_dough),
        # 4 rounded bone ends
        make_ellipsoid("bi_k1", (-0.032, 0.012, 0), (0.014, 0.014, 0.011), seg=12, rings=8, mat=mat_dough),
        make_ellipsoid("bi_k2", (-0.032, -0.012, 0), (0.014, 0.014, 0.011), seg=12, rings=8, mat=mat_dough),
        make_ellipsoid("bi_k3", (0.032, 0.012, 0), (0.014, 0.014, 0.011), seg=12, rings=8, mat=mat_dough),
        make_ellipsoid("bi_k4", (0.032, -0.012, 0), (0.014, 0.014, 0.011), seg=12, rings=8, mat=mat_dough),
        # Toasty spots
        make_ellipsoid("bi_s1", (-0.010, 0.004, 0.010), (0.005, 0.004, 0.002), seg=8, rings=6, mat=mat_crisp),
        make_ellipsoid("bi_s2", (0.012, -0.004, 0.010), (0.006, 0.004, 0.002), seg=8, rings=6, mat=mat_crisp),
    ]
    return join_parts(parts, "toy_biscuit")


def build_pepper():
    mat_pepper = make_material("mat_pepper_red", "#F0442C", roughness=0.26, emission_hex="#FF5822", emission_strength=0.45)
    mat_stem = make_material("mat_pepper_stem", "#419D4F", roughness=0.58)
    # Curved plump cartoon chili pepper!
    parts = [
        make_ellipsoid("p_top", (0.0, 0.0, 0.016), (0.019, 0.019, 0.022), rot=(0.15, 0.0, 0.0), seg=14, rings=10, mat=mat_pepper),
        make_ellipsoid("p_mid", (0.0, -0.008, -0.005), (0.016, 0.016, 0.022), rot=(0.45, 0.0, 0.0), seg=14, rings=10, mat=mat_pepper),
        make_ellipsoid("p_tip", (0.0, -0.024, -0.022), (0.010, 0.010, 0.018), rot=(0.95, 0.0, 0.0), seg=12, rings=8, mat=mat_pepper),
        # Green cap + curly stem
        make_ellipsoid("p_cap", (0.0, 0.003, 0.036), (0.015, 0.015, 0.007), seg=12, rings=6, mat=mat_stem),
        make_ellipsoid("p_stem", (0.0, 0.010, 0.048), (0.0045, 0.0045, 0.014), rot=(-0.45, 0.0, 0.0), seg=8, rings=6, mat=mat_stem),
    ]
    return join_parts(parts, "toy_pepper")


def build_fetch_ball():
    mat_ball = make_material("mat_ball_teal", "#3AC2B5", roughness=0.34, emission_hex="#2D9B90", emission_strength=0.25)
    mat_stripe = make_material("mat_ball_gold", "#FFE169", roughness=0.28, emission_hex="#FFD23F", emission_strength=0.65)
    parts = [
        make_ellipsoid("ball_core", (0, 0, 0), (0.046, 0.046, 0.046), seg=20, rings=14, mat=mat_ball),
        # Glowing equator stripe + 2 playful dots so spin reads clearly when rolling!
        make_ellipsoid("ball_band", (0, 0, 0), (0.0475, 0.0475, 0.011), seg=20, rings=8, mat=mat_stripe),
        make_ellipsoid("ball_dot1", (0, 0, 0.042), (0.015, 0.015, 0.008), seg=12, rings=6, mat=mat_stripe),
        make_ellipsoid("ball_dot2", (0, 0, -0.042), (0.015, 0.015, 0.008), seg=12, rings=6, mat=mat_stripe),
    ]
    return join_parts(parts, "toy_ball")


def build_firefly():
    mat_glow = make_material("mat_firefly_glow", "#FFF29C", roughness=0.18, emission_hex="#FFD84D", emission_strength=3.0)
    mat_body = make_material("mat_firefly_head", "#2F5B61", roughness=0.45)
    mat_wing = make_material("mat_firefly_wing", "#E8FCFF", roughness=0.15, emission_hex="#A8F0F8", emission_strength=0.8)
    parts = [
        make_ellipsoid("ff_lantern", (0, 0.006, 0), (0.016, 0.020, 0.016), seg=14, rings=10, mat=mat_glow),
        make_ellipsoid("ff_head", (0, -0.014, 0.003), (0.010, 0.011, 0.010), seg=10, rings=8, mat=mat_body),
        make_ellipsoid("ff_wing_L", (0.020, 0.002, 0.014), (0.018, 0.009, 0.0025), rot=(0.2, -0.35, 0.25), seg=10, rings=6, mat=mat_wing),
        make_ellipsoid("ff_wing_R", (-0.020, 0.002, 0.014), (0.018, 0.009, 0.0025), rot=(0.2, 0.35, -0.25), seg=10, rings=6, mat=mat_wing),
    ]
    return join_parts(parts, "toy_firefly")


def build_fish():
    """Sleek glistening silvery-blue prehistoric coastal fish (~10 cm) for Pterodactyl mid-air swoop-catch!"""
    mat_silver = make_material(
        "mat_fish_silver",
        "#A9C7DC",
        roughness=0.20,
        metallic=0.68,
        emission_hex="#4682A9",
        emission_strength=0.14,
    )
    mat_dorsal = make_material("mat_fish_dorsal", "#2F5B78", roughness=0.26, metallic=0.45)
    mat_fin = make_material("mat_fish_fin", "#7DA3BD", roughness=0.35, metallic=0.25)
    mat_eye = make_material("mat_fish_eye", "#121619", roughness=0.06)

    parts = [
        # Streamlined metallic torso
        make_ellipsoid("fi_body", (0.0, -0.002, 0.0), (0.014, 0.044, 0.020), seg=16, rings=10, mat=mat_silver),
        # Darker blue-slate dorsal back stripe
        make_ellipsoid("fi_back", (0.0, -0.004, 0.009), (0.011, 0.036, 0.011), seg=14, rings=8, mat=mat_dorsal),
        # Tapered tail peduncle
        make_ellipsoid("fi_tail_base", (0.0, 0.038, 0.0), (0.006, 0.016, 0.009), seg=10, rings=6, mat=mat_silver),
        # Forked caudal tail fin (upper & lower lobes)
        make_ellipsoid("fi_tail_top", (0.0, 0.056, 0.011), (0.0025, 0.016, 0.0075), rot=(0.55, 0.0, 0.0), seg=8, rings=6, mat=mat_fin),
        make_ellipsoid("fi_tail_bot", (0.0, 0.056, -0.011), (0.0025, 0.016, 0.0075), rot=(-0.55, 0.0, 0.0), seg=8, rings=6, mat=mat_fin),
        # Dorsal fin & side pectoral fins
        make_ellipsoid("fi_dorsal_fin", (0.0, 0.006, 0.022), (0.0022, 0.015, 0.009), rot=(-0.38, 0.0, 0.0), seg=8, rings=6, mat=mat_fin),
        make_ellipsoid("fi_pec_L", (0.014, -0.010, -0.005), (0.009, 0.007, 0.002), rot=(0.0, 0.35, -0.45), seg=8, rings=5, mat=mat_fin),
        make_ellipsoid("fi_pec_R", (-0.014, -0.010, -0.005), (0.009, 0.007, 0.002), rot=(0.0, -0.35, 0.45), seg=8, rings=5, mat=mat_fin),
        # Glossy eyes
        make_ellipsoid("fi_eye_L", (0.0095, -0.028, 0.005), (0.0036, 0.0036, 0.0036), seg=8, rings=6, mat=mat_eye),
        make_ellipsoid("fi_eye_R", (-0.0095, -0.028, 0.005), (0.0036, 0.0036, 0.0036), seg=8, rings=6, mat=mat_eye),
    ]
    return join_parts(parts, "toy_fish")


def build_amber():
    """Glinting faceted golden-honey prehistoric amber stone (~6 cm) for Pterodactyl talon-scavenger fetch!"""
    mat_amber = make_material(
        "mat_amber_gold",
        "#F5A623",
        roughness=0.14,
        metallic=0.18,
        emission_hex="#E88B14",
        emission_strength=0.65,
    )
    mat_facet = make_material(
        "mat_amber_facet",
        "#FFD466",
        roughness=0.10,
        metallic=0.35,
        emission_hex="#FFBE3B",
        emission_strength=0.95,
    )
    mat_core = make_material("mat_amber_fossil", "#6E320C", roughness=0.45)

    # Faceted organic gem crystal (low-segment icosphere-like pebble with crisp flat facets)
    mesh = bpy.data.meshes.new("amber_shell")
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
    for v in bm.verts:
        v.co.x *= 0.032
        v.co.y *= 0.025
        v.co.z *= 0.036
    for f in bm.faces:
        f.smooth = False
    bm.to_mesh(mesh)
    bm.free()
    shell = bpy.data.objects.new("amber_shell", mesh)
    bpy.context.collection.objects.link(shell)
    shell.data.materials.append(mat_amber)

    parts = [
        shell,
        # Warm glowing gold rim facets & dark prehistoric fossil speck inside
        make_ellipsoid("am_glint_1", (0.015, -0.010, 0.014), (0.014, 0.012, 0.016), rot=(0.4, 0.3, 0.2), seg=8, rings=6, mat=mat_facet),
        make_ellipsoid("am_glint_2", (-0.014, 0.010, -0.012), (0.013, 0.011, 0.015), rot=(-0.3, -0.4, 0.5), seg=8, rings=6, mat=mat_facet),
        make_ellipsoid("am_core", (0.0, 0.0, 0.002), (0.010, 0.008, 0.012), seg=8, rings=6, mat=mat_core),
    ]
    return join_parts(parts, "toy_amber")


def build_fern():
    """Lush crunchy prehistoric emerald fern frond bundle (~10 cm) — Baby Triceratops favorite treat!"""
    mat_stem = make_material("mat_fern_stem", "#2E7D3E", roughness=0.58)
    mat_leaf = make_material("mat_fern_leaf", "#45B85A", roughness=0.46, emission_hex="#2E8B42", emission_strength=0.18)
    mat_tip = make_material("mat_fern_tip", "#8CE06C", roughness=0.40, emission_hex="#68C24E", emission_strength=0.25)

    parts = [
        # Arched central rachis stem
        make_ellipsoid("fe_stem_1", (0.0, 0.014, 0.0), (0.0045, 0.026, 0.0045), rot=(0.12, 0.0, 0.0), seg=10, rings=6, mat=mat_stem),
        make_ellipsoid("fe_stem_2", (0.0, -0.016, 0.005), (0.0038, 0.026, 0.0038), rot=(-0.15, 0.0, 0.0), seg=10, rings=6, mat=mat_stem),
        # Cute curled fiddlehead tip!
        make_ellipsoid("fe_curl", (0.0, -0.044, 0.010), (0.009, 0.009, 0.009), seg=10, rings=8, mat=mat_tip),
    ]
    # 5 pairs of lush symmetric fern pinnae leaflets tapering toward the fiddlehead tip
    leaflet_rows = [
        (0.028, 0.020, 0.0065, 0.002),
        (0.012, 0.026, 0.0072, 0.003),
        (-0.004, 0.025, 0.0070, 0.005),
        (-0.019, 0.020, 0.0060, 0.006),
        (-0.032, 0.014, 0.0050, 0.008),
    ]
    for idx, (ly, lspan, lw, lz) in enumerate(leaflet_rows):
        for s in (1.0, -1.0):
            parts.append(
                make_ellipsoid(
                    f"fe_lf_{idx}_{'L' if s > 0 else 'R'}",
                    (s * lspan * 0.72, ly - 0.004, lz),
                    (lspan * 0.72, lw, 0.0028),
                    rot=(0.08, s * -0.18, s * -0.32),
                    seg=8,
                    rings=5,
                    mat=mat_tip if idx >= 3 else mat_leaf,
                )
            )
    return join_parts(parts, "toy_fern")


def build_melon():
    """Plump striped prehistoric bowling gourd/melon (radius 0.062 m) for Baby Triceratops Melon Bowling!"""
    mat_rind = make_material("mat_melon_rind", "#388E4A", roughness=0.34, emission_hex="#256834", emission_strength=0.14)
    mat_stripe = make_material("mat_melon_stripe", "#A7E073", roughness=0.32, emission_hex="#7FC44E", emission_strength=0.22)
    mat_stem = make_material("mat_melon_stem", "#6D4C2F", roughness=0.72)

    parts = [
        # Slightly plump oval prehistoric melon core
        make_ellipsoid("me_body", (0.0, 0.0, 0.0), (0.062, 0.060, 0.060), seg=20, rings=14, mat=mat_rind),
        # Cute curly vine stem stub on top
        make_ellipsoid("me_stem", (0.0, 0.0, 0.064), (0.006, 0.006, 0.013), rot=(0.28, 0.22, 0.0), seg=8, rings=6, mat=mat_stem),
    ]
    # 6 bright sage-lime meridian ribs so rolling spin reads super clearly across your living room floor!
    for i in range(6):
        ang = (i / 6.0) * math.pi
        parts.append(
            make_ellipsoid(
                f"me_stripe_{i}",
                (0.0, 0.0, 0.0),
                (0.0635, 0.013, 0.0615),
                rot=(0.0, 0.0, ang),
                seg=16,
                rings=10,
                mat=mat_stripe,
            )
        )
    return join_parts(parts, "toy_melon")


def build_snowball():
    """Hand-packed winter snowball (radius 0.044 m) with subtle organic snow bumps & crystalline glints."""
    mat_snow = make_material(
        "mat_snowball_core",
        "#F2F9FF",
        roughness=0.68,
        emission_hex="#C6E7FF",
        emission_strength=0.22,
    )
    mat_frost = make_material(
        "mat_snowball_frost",
        "#D8F1FF",
        roughness=0.32,
        emission_hex="#9CE0FF",
        emission_strength=0.45,
    )
    mat_glint = make_material(
        "mat_snowball_glint",
        "#FFFFFF",
        roughness=0.14,
        metallic=0.15,
        emission_hex="#E0F7FF",
        emission_strength=0.85,
    )

    # Organic hand-packed snow core with gentle uneven lumpiness
    mesh = bpy.data.meshes.new("sb_core")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=14, radius=0.044)
    for v in bm.verts:
        nx, ny, nz = v.co.normalized()
        bump = 1.0 + 0.055 * math.sin(nx * 5.2 + ny * 3.7) * math.cos(nz * 4.8)
        v.co *= bump
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(mesh)
    bm.free()
    core = bpy.data.objects.new("sb_core", mesh)
    bpy.context.collection.objects.link(core)
    core.data.materials.append(mat_snow)

    parts = [core]
    # Soft packed snow clumps & sparkling frost crystal highlights so rolling spin reads clearly!
    clumps = [
        ((0.022, 0.018, 0.020), (0.016, 0.015, 0.014), mat_snow),
        ((-0.021, -0.016, 0.022), (0.015, 0.016, 0.014), mat_frost),
        ((0.018, -0.024, -0.016), (0.015, 0.014, 0.015), mat_frost),
        ((-0.019, 0.022, -0.018), (0.016, 0.014, 0.014), mat_snow),
    ]
    for i, (pos, rad, mat) in enumerate(clumps):
        parts.append(make_ellipsoid(f"sb_clump_{i}", pos, rad, seg=10, rings=8, mat=mat))

    # Tiny bright ice-crystal sparkles embedded on surface
    glints = [
        (0.036, 0.014, 0.018),
        (-0.032, 0.024, 0.012),
        (0.012, -0.038, 0.014),
        (-0.016, -0.020, -0.034),
        (0.020, 0.026, -0.026),
        (0.000, 0.008, 0.042),
    ]
    for i, pos in enumerate(glints):
        parts.append(make_ellipsoid(f"sb_glint_{i}", pos, (0.0055, 0.0055, 0.0055), seg=6, rings=5, mat=mat_glint))

    return join_parts(parts, "toy_snowball")


def make_rounded_box(name, center, half_extents, mat=None):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=2.0)
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.18, segments=2, affect="EDGES")
    cx, cy, cz = center
    hx, hy, hz = half_extents
    for v in bm.verts:
        v.co.x = v.co.x * hx + cx
        v.co.y = v.co.y * hy + cy
        v.co.z = v.co.z * hz + cz
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    return obj


def build_xylophone():
    """6-bar rainbow prehistoric floor Mini-Xylophone (bottom at Z=0, children xylo_frame + xylo_bar_0..5)."""
    mat_wood = make_material("mat_xylo_wood", "#C48A4E", roughness=0.58)
    mat_wood_dark = make_material("mat_xylo_wood_dark", "#8B5A2B", roughness=0.65)
    mat_pin = make_material("mat_xylo_pin", "#F5D76E", roughness=0.28, metallic=0.72)

    bar_palette = [
        ("mat_xylo_c5", "#F05454", "#C93232"),  # Coral Red (C5)
        ("mat_xylo_d5", "#FF9A3C", "#D9741A"),  # Sunset Orange (D5)
        ("mat_xylo_e5", "#FFE054", "#D9B31A"),  # Sunny Gold (E5)
        ("mat_xylo_g5", "#4CC97A", "#2A9D56"),  # Meadow Emerald (G5)
        ("mat_xylo_a5", "#45B8E6", "#238EC2"),  # Sky Cyan (A5)
        ("mat_xylo_c6", "#A774F5", "#7B46D4"),  # Starlight Lavender (C6)
    ]

    root = bpy.data.objects.new("toy_xylophone", None)
    bpy.context.collection.objects.link(root)

    # Natural honey-oak tapered wooden base frame resting cleanly at Z=0
    frame_parts = [
        # Front & back wooden resonance rails
        make_rounded_box("xy_rail_f", (0.0, -0.036, 0.017), (0.140, 0.012, 0.013), mat=mat_wood),
        make_rounded_box("xy_rail_b", (0.0, 0.036, 0.017), (0.140, 0.012, 0.013), mat=mat_wood),
        # Left & right end cheek blocks
        make_rounded_box("xy_end_l", (-0.136, 0.0, 0.020), (0.014, 0.058, 0.016), mat=mat_wood_dark),
        make_rounded_box("xy_end_r", (0.136, 0.0, 0.020), (0.014, 0.044, 0.016), mat=mat_wood_dark),
        # 4 little rounded wooden feet touching Z=0
        make_ellipsoid("xy_ft_1", (-0.128, -0.042, 0.006), (0.012, 0.012, 0.006), seg=10, rings=6, mat=mat_wood_dark),
        make_ellipsoid("xy_ft_2", (-0.128, 0.042, 0.006), (0.012, 0.012, 0.006), seg=10, rings=6, mat=mat_wood_dark),
        make_ellipsoid("xy_ft_3", (0.128, -0.036, 0.006), (0.012, 0.012, 0.006), seg=10, rings=6, mat=mat_wood_dark),
        make_ellipsoid("xy_ft_4", (0.128, 0.036, 0.006), (0.012, 0.012, 0.006), seg=10, rings=6, mat=mat_wood_dark),
    ]
    # 6 individually named rainbow pentatonic metal bars (xylo_bar_0 .. xylo_bar_5) so Three.js can bounce & glow each!
    # Keep the decorative brass mounting pins on xylo_frame so each bar is strictly 1 single primitive/draw call.
    for i, (m_name, base_hex, emit_hex) in enumerate(bar_palette):
        mat_bar = make_material(
            m_name,
            base_hex,
            roughness=0.24,
            metallic=0.35,
            emission_hex=emit_hex,
            emission_strength=0.16,
        )
        t = i / 5.0
        bx = -0.102 + t * 0.204
        half_len = 0.064 - t * 0.020  # Longer on low C5, shorter on high C6!
        frame_parts.append(
            make_ellipsoid(f"xy_pin_f_{i}", (bx, -half_len * 0.62, 0.042), (0.0038, 0.0038, 0.0025), seg=8, rings=5, mat=mat_pin)
        )
        frame_parts.append(
            make_ellipsoid(f"xy_pin_b_{i}", (bx, half_len * 0.62, 0.042), (0.0038, 0.0038, 0.0025), seg=8, rings=5, mat=mat_pin)
        )
        bar_obj = make_rounded_box(f"xylo_bar_{i}", (bx, 0.0, 0.035), (0.0165, half_len, 0.0065), mat=mat_bar)
        bar_obj.data.name = f"xylo_bar_{i}_mesh"
        bar_obj.parent = root

    frame = join_parts(frame_parts, "xylo_frame")
    frame.parent = root

    return root


def build_leaf_branch():
    """Lush emerald treetop canopy twig with golden star-fruit buds (Brachiosaurus favorite treat!)."""
    mat_twig = make_material("mat_branch_twig", "#7A5230", roughness=0.72)
    mat_leaf = make_material("mat_branch_leaf", "#3FC76B", roughness=0.44, emission_hex="#24944A", emission_strength=0.18)
    mat_leaf_tip = make_material("mat_branch_leaf_bright", "#76E284", roughness=0.40, emission_hex="#48BD5C", emission_strength=0.22)
    mat_fruit = make_material("mat_branch_starfruit", "#FFD84D", roughness=0.26, emission_hex="#FFB82E", emission_strength=0.55)

    parts = [
        # Gently arched woody canopy twig
        make_ellipsoid("lb_twig_1", (-0.026, 0.0, 0.0), (0.032, 0.0055, 0.0055), rot=(0.0, -0.18, 0.12), seg=10, rings=6, mat=mat_twig),
        make_ellipsoid("lb_twig_2", (0.018, 0.004, 0.006), (0.030, 0.0048, 0.0048), rot=(0.0, 0.14, -0.10), seg=10, rings=6, mat=mat_twig),
    ]
    # 7 plump cartoon canopy leaves fanning naturally off the branch
    leaves = [
        ((-0.024, 0.018, 0.008), (0.022, 0.011, 0.0038), (0.18, -0.15, 0.72), mat_leaf),
        ((-0.016, -0.019, 0.006), (0.022, 0.011, 0.0038), (-0.18, -0.15, -0.68), mat_leaf),
        ((0.004, 0.022, 0.014), (0.024, 0.012, 0.0038), (0.20, 0.10, 0.86), mat_leaf_tip),
        ((0.012, -0.021, 0.011), (0.023, 0.012, 0.0038), (-0.16, 0.12, -0.82), mat_leaf),
        ((0.034, 0.014, 0.014), (0.021, 0.010, 0.0036), (0.12, 0.18, 0.55), mat_leaf_tip),
        ((0.036, -0.013, 0.012), (0.020, 0.010, 0.0036), (-0.12, 0.18, -0.52), mat_leaf_tip),
        ((0.048, 0.002, 0.016), (0.021, 0.011, 0.0036), (0.0, 0.22, 0.05), mat_leaf_tip),
    ]
    for i, (pos, rad, rot, mat) in enumerate(leaves):
        parts.append(make_ellipsoid(f"lb_leaf_{i}", pos, rad, rot=rot, seg=10, rings=6, mat=mat))

    # 3 glowing golden star-fruit berry buds nestled along the branch!
    for i, pos in enumerate([(-0.004, 0.008, 0.015), (0.022, -0.006, 0.018), (0.038, 0.006, 0.020)]):
        parts.append(make_ellipsoid(f"lb_fruit_{i}", pos, (0.011, 0.011, 0.012), seg=10, rings=8, mat=mat_fruit))

    return join_parts(parts, "toy_leaf_branch")


def build_flower_ring():
    """Glowing pastel woven vine & blossom toss ring sized cleanly for Brachiosaurus's long neck (R = 0.072 m)!"""
    mat_vine = make_material("mat_ring_vine", "#4AD078", roughness=0.45, emission_hex="#2AA85A", emission_strength=0.22)
    mat_petal_pink = make_material("mat_ring_pink", "#FF8EC4", roughness=0.32, emission_hex="#FF66AE", emission_strength=0.42)
    mat_petal_sky = make_material("mat_ring_sky", "#7DC4FF", roughness=0.32, emission_hex="#54A8FF", emission_strength=0.42)
    mat_petal_gold = make_material("mat_ring_gold", "#FFE46B", roughness=0.28, emission_hex="#FFD23F", emission_strength=0.55)

    # Smooth torus vine ring in XY plane (Z-up in Blender -> lies flat horizontal in Three.js!)
    mesh = bpy.data.meshes.new("fr_torus_mesh")
    bm = bmesh.new()
    major_r = 0.072
    minor_r = 0.0115
    u_seg = 28
    v_seg = 10
    ring_verts = []
    for ui in range(u_seg):
        theta = (ui / u_seg) * math.tau
        cx, cy = math.cos(theta), math.sin(theta)
        rv = []
        for vi in range(v_seg):
            phi = (vi / v_seg) * math.tau
            r = major_r + math.cos(phi) * minor_r
            rv.append(bm.verts.new((cx * r, cy * r, math.sin(phi) * minor_r)))
        ring_verts.append(rv)
    for ui in range(u_seg):
        un = (ui + 1) % u_seg
        for vi in range(v_seg):
            vn = (vi + 1) % v_seg
            bm.faces.new([ring_verts[ui][vi], ring_verts[un][vi], ring_verts[un][vn], ring_verts[ui][vn]])
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(mesh)
    bm.free()
    torus_obj = bpy.data.objects.new("fr_torus", mesh)
    bpy.context.collection.objects.link(torus_obj)
    torus_obj.data.materials.append(mat_vine)

    parts = [torus_obj]
    # 6 glowing pastel blossoms spaced around the vine ring!
    blossom_mats = [mat_petal_pink, mat_petal_sky, mat_petal_gold]
    for i in range(6):
        ang = (i / 6.0) * math.tau
        bx = math.cos(ang) * (major_r + 0.006)
        by = math.sin(ang) * (major_r + 0.006)
        pmat = blossom_mats[i % len(blossom_mats)]
        parts.append(make_ellipsoid(f"fr_center_{i}", (bx, by, 0.010), (0.0075, 0.0075, 0.0055), seg=8, rings=6, mat=mat_petal_gold))
        for pi in range(4):
            pa = ang + (pi / 4.0) * math.tau + 0.3
            px = bx + math.cos(pa) * 0.010
            py = by + math.sin(pa) * 0.010
            parts.append(make_ellipsoid(f"fr_petal_{i}_{pi}", (px, py, 0.0085), (0.0085, 0.0062, 0.0038), rot=(0.0, 0.0, pa), seg=8, rings=6, mat=pmat))

    return join_parts(parts, "toy_flower_ring")


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    build_berry()
    build_biscuit()
    build_pepper()
    build_fetch_ball()
    build_firefly()
    build_fish()
    build_amber()
    build_fern()
    build_melon()
    build_snowball()
    build_xylophone()
    build_leaf_branch()
    build_flower_ring()

    # Keep runtime-animated materials separate (Musical Rainbow Fetch Ball + 6 glowing Xylophone bars),
    # and atlas all remaining 37 static toy/frame materials into 1 shared palette material + valid UV0!
    keep_runtime_mats = {
        "mat_ball_teal",
        "mat_ball_gold",
        "mat_xylo_c5",
        "mat_xylo_d5",
        "mat_xylo_e5",
        "mat_xylo_g5",
        "mat_xylo_a5",
        "mat_xylo_c6",
    }
    mesh_objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    bake_palette_atlas(mesh_objs, mat_name="mat_toys_atlas", skip_materials=keep_runtime_mats)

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
