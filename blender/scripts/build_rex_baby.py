"""
Hero Cute Polish — Seamless Pixar-Sculpted Lagoon Teal Baby T-Rex (.glb)
Compliant with docs/ASSET_PIPELINE.md (Three.js WebXR + Godot 4 OpenXR compatible).

Run via:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/scripts/build_rex_baby.py

Key features:
- Unified Voxel-Remeshed + Laplacian-Smoothed organic clay body (zero segmented seams!)
- Recessed eye sockets, smooth happy forehead bridge, plump rosy cheeks, dimpled nostrils
- Carved upper mouth cavity + coral inner palate + 4 tiny rounded porcelain baby teeth
- Articulated smiling lower jaw + plump rounded coral tongue (verified +X downward opening!)
- Large soulful 512x512 glossy Pixar eyes (big warm amber-honey iris, deep pupil, soft upper shadow,
  dual catchlights) + hollow curved upper eyelids with expressive dark-teal lash-line rim
- 7-plume fluffy tousled deep-teal head tuft + 9 graduated dorsal ridges + cute rounded claws
- Vectorized numpy-baked 1536x1536 painterly Lagoon Teal BaseColor + 512x512 Roughness PBR
  (airbrushed pale-lemon belly/jaw/tail underside, nose-bridge stripes, cheek blush & freckles,
  delicate hip speckles, smile dimples, back/tail chevrons)
- Smooth distance-blended + vertex-group-smoothed skinning onto exact 27-bone Armature & 21 NLA clips
"""

import math
import os
import sys
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from rex_animations import (  # noqa: E402
    REQUIRED_CLIPS,
    REQUIRED_SOCKETS,
    build_all_v1_animations,
    build_armature,
)

REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_GLB = os.path.join(REPO_ROOT, "public", "assets", "models", "rex_baby.glb")
OUT_PREVIEW = os.path.join(REPO_ROOT, "blender", "work", "rex_baby_hero_preview.png")
OUT_ROAR_PREVIEW = os.path.join(REPO_ROOT, "blender", "work", "rex_baby_roar_preview.png")
TEX_DIR = os.path.join(REPO_ROOT, "blender", "work")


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


def make_flat_material(name: str, color_hex: str, roughness: float = 0.55, metallic: float = 0.0):
    mat = bpy.data.materials.new(name=name)
    rgba = hex_rgba(color_hex)
    mat.diffuse_color = rgba
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    return mat


def add_sculpt_blob(bm, center, radii, rot=(0.0, 0.0, 0.0), seg=20, rings=14, deform_fn=None):
    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=seg, v_segments=rings, radius=1.0)
    rot_m = Euler(rot, "XYZ").to_matrix()
    c = Vector(center)
    rx, ry, rz = radii
    for v in tmp.verts:
        local = Vector((v.co.x * rx, v.co.y * ry, v.co.z * rz))
        if deform_fn is not None:
            local = deform_fn(local, v.co.copy())
        v.co = (rot_m @ local) + c

    vert_map = [bm.verts.new(v.co) for v in tmp.verts]
    for f in tmp.faces:
        bm.faces.new([vert_map[v.index] for v in f.verts])
    tmp.free()


def add_sculpt_capsule(bm, p0, p1, r0, r1, seg=16, rings=10):
    """Smooth tapered capsule bridging p0 -> p1 with rounded end caps."""
    a = Vector(p0)
    b = Vector(p1)
    axis = b - a
    length = axis.length
    if length < 1e-5:
        add_sculpt_blob(bm, a, (r0, r0, r0), seg=seg, rings=rings)
        return
    z_dir = axis.normalized()
    up_ref = Vector((0, 0, 1)) if abs(z_dir.z) < 0.9 else Vector((1, 0, 0))
    x_dir = up_ref.cross(z_dir).normalized()
    y_dir = z_dir.cross(x_dir).normalized()

    ring_verts = []
    steps = rings
    for i in range(steps + 1):
        t = i / steps
        center = a.lerp(b, t)
        rad = r0 * (1.0 - t) + r1 * t
        ring = []
        for j in range(seg):
            ang = (j / seg) * 2.0 * math.pi
            pt = center + (x_dir * math.cos(ang) + y_dir * math.sin(ang)) * rad
            ring.append(bm.verts.new(pt))
        ring_verts.append(ring)

    for i in range(steps):
        for j in range(seg):
            jn = (j + 1) % seg
            bm.faces.new((ring_verts[i][j], ring_verts[i][jn], ring_verts[i + 1][jn], ring_verts[i + 1][j]))

    add_sculpt_blob(bm, a, (r0, r0, r0), seg=14, rings=10)
    add_sculpt_blob(bm, b, (r1, r1, r1), seg=14, rings=10)


def apply_voxel_sculpt(obj, voxel_size=0.0038, smooth_iters=6, smooth_factor=0.62, target_tris=11200):
    """Voxel-remesh overlapping blobs into ONE seamless organic clay sculpture, smooth, and decimate cleanly."""
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    remesh = obj.modifiers.new(name="VoxelRemesh", type="REMESH")
    remesh.mode = "VOXEL"
    remesh.voxel_size = voxel_size
    remesh.use_smooth_shade = True
    bpy.ops.object.modifier_apply(modifier=remesh.name)

    smooth = obj.modifiers.new(name="ClaySmooth", type="SMOOTH")
    smooth.factor = smooth_factor
    smooth.iterations = smooth_iters
    bpy.ops.object.modifier_apply(modifier=smooth.name)

    cur_tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    if cur_tris > target_tris:
        dec = obj.modifiers.new(name="HeroDecimate", type="DECIMATE")
        dec.decimate_type = "COLLAPSE"
        dec.ratio = max(0.08, min(1.0, target_tris / float(cur_tris)))
        dec.use_collapse_triangulate = False
        bpy.ops.object.modifier_apply(modifier=dec.name)

    for p in obj.data.polygons:
        p.use_smooth = True
    obj.data.update()


def build_seamless_body():
    """Builds the unified, Pixar-smooth Lagoon Teal body matching rex_baby_turnaround.png."""
    mesh = bpy.data.meshes.new("rex_body_raw")
    bm = bmesh.new()

    # ---- 1. CHUNKY PEAR-SHAPED TORSO & NECK ----
    def torso_deform(local: Vector, unit: Vector) -> Vector:
        z_norm = unit.z
        flare = 1.0 + 0.18 * max(0.0, -z_norm) - 0.22 * max(0.0, z_norm)
        local.x *= flare
        local.y *= flare
        if unit.y < 0:
            local.y -= 0.014 * (1.0 - abs(z_norm) * 0.7)
        return local

    add_sculpt_blob(bm, (0.0, 0.012, 0.162), (0.072, 0.074, 0.086), seg=24, rings=16, deform_fn=torso_deform)
    add_sculpt_capsule(bm, (0.0, 0.002, 0.220), (0.0, -0.008, 0.282), 0.048, 0.044)

    # ---- 2. PIXAR OVERSIZED EXPRESSIVE HEAD & PLUMP SMILING SNOUT ----
    def cranium_deform(local: Vector, unit: Vector) -> Vector:
        if unit.z < 0:
            local.x *= 1.0 + 0.09 * (-unit.z)
        if unit.z > 0.2:
            # Slightly fuller rounded baby forehead dome
            local.y -= 0.004 * unit.z
        return local

    add_sculpt_blob(bm, (0.0, -0.006, 0.326), (0.070, 0.066, 0.058), seg=24, rings=16, deform_fn=cranium_deform)

    # Plump rounded upper snout extending forward (-Y) with gentle smiling lip line
    def snout_deform(local: Vector, unit: Vector) -> Vector:
        if unit.y < 0:
            t = -unit.y
            local.x *= (1.0 - 0.14 * t)
            local.z *= (1.0 - 0.08 * t)
        else:
            # Gently narrow upper-rear snout bridge so both big Pixar eyes shine unobstructed!
            local.x *= (1.0 - 0.12 * unit.y)
        if unit.z < -0.20:
            local.z *= 0.68
        return local

    add_sculpt_blob(
        bm,
        (0.0, -0.062, 0.313),
        (0.053, 0.063, 0.039),
        rot=(-0.03, 0.0, 0.0),
        seg=24,
        rings=16,
        deform_fn=snout_deform,
    )

    # Soft friendly twin brow arches + smooth forehead bridge (zero frown crease!) + smooth plump cheeks
    for sign in (1.0, -1.0):
        add_sculpt_blob(bm, (sign * 0.034, -0.032, 0.357), (0.027, 0.029, 0.018), rot=(0.06, sign * 0.05, 0.0))
        add_sculpt_blob(bm, (sign * 0.039, -0.044, 0.303), (0.022, 0.023, 0.016))
    add_sculpt_blob(bm, (0.0, -0.034, 0.355), (0.034, 0.029, 0.018))

    # ---- 3. THICK SEAMLESS CURVED TAIL (sweeping gracefully up at the tip!) ----
    tail_pts = [
        ((0.0, 0.048, 0.130), 0.056),
        ((0.0, 0.088, 0.120), 0.044),
        ((0.0, 0.128, 0.119), 0.035),
        ((0.0, 0.164, 0.132), 0.026),
        ((0.0, 0.194, 0.158), 0.018),
        ((0.0, 0.212, 0.194), 0.011),
        ((0.0, 0.218, 0.222), 0.006),
    ]
    for i in range(len(tail_pts) - 1):
        (p0, r0), (p1, r1) = tail_pts[i], tail_pts[i + 1]
        add_sculpt_capsule(bm, p0, p1, r0, r1, seg=16, rings=6)

    # ---- 4. ADORABLE STUBBY T-REX ARMS (clear of belly so voxel remesh keeps clean armpits!) ----
    for sign in (1.0, -1.0):
        add_sculpt_capsule(bm, (sign * 0.048, -0.014, 0.212), (sign * 0.062, -0.034, 0.198), 0.0155, 0.0125, seg=12, rings=5)
        add_sculpt_capsule(bm, (sign * 0.062, -0.034, 0.198), (sign * 0.056, -0.060, 0.186), 0.0125, 0.011, seg=12, rings=5)
        # Cute plump two-fingered stubby hand
        add_sculpt_capsule(bm, (sign * 0.058, -0.058, 0.186), (sign * 0.063, -0.072, 0.182), 0.0070, 0.0054, seg=8, rings=3)
        add_sculpt_capsule(bm, (sign * 0.052, -0.058, 0.186), (sign * 0.049, -0.072, 0.182), 0.0070, 0.0054, seg=8, rings=3)

    # ---- 5. CHUBBY HIND LEGS & STURDY 3-TOED FEET ----
    for sign in (1.0, -1.0):
        add_sculpt_blob(bm, (sign * 0.054, 0.010, 0.112), (0.035, 0.042, 0.050), rot=(-0.14, 0.0, sign * 0.06))
        add_sculpt_capsule(bm, (sign * 0.054, 0.014, 0.104), (sign * 0.055, 0.022, 0.056), 0.030, 0.021, seg=16, rings=6)
        add_sculpt_capsule(bm, (sign * 0.055, 0.022, 0.056), (sign * 0.055, 0.006, 0.018), 0.021, 0.020, seg=16, rings=6)
        add_sculpt_blob(bm, (sign * 0.055, -0.006, 0.016), (0.029, 0.040, 0.018))
        for tx, ty in ((-0.017, -0.034), (0.0, -0.040), (0.017, -0.034)):
            add_sculpt_capsule(
                bm,
                (sign * 0.055 + tx * 0.4, -0.012, 0.014),
                (sign * 0.055 + tx, ty, 0.012),
                0.011,
                0.009,
                seg=10,
                rings=4,
            )

    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new("rex_body_sculpt", mesh)
    bpy.context.collection.objects.link(obj)

    apply_voxel_sculpt(obj, voxel_size=0.0038, smooth_iters=6, smooth_factor=0.62, target_tris=10200)

    # Sculpt generous recessed Pixar eye sockets (matching bone coords), cute nostril dimples,
    # an internal upper mouth cavity (hidden when closed, visible on roar/yawn!), and flush flat soles at Z = 0.0
    eye_centers = [Vector((0.041, -0.056, 0.330)), Vector((-0.041, -0.056, 0.330))]
    nostril_centers = [Vector((0.016, -0.114, 0.320)), Vector((-0.016, -0.114, 0.320))]

    for v in obj.data.vertices:
        p = v.co
        # Smooth generous eye sockets so huge soulful Pixar eyes nest neatly inside head without side bulge
        for ec in eye_centers:
            diff = p - ec
            d = diff.length
            if d < 0.029 and p.y < -0.026:
                push = math.exp(-((d / 0.019) ** 2)) * 0.0145
                inward = Vector((-math.copysign(0.38, ec.x), 0.92, -0.02)).normalized()
                p += inward * push

        # Internal upper mouth cavity ONLY tucked inside lip rim (|x| < 0.038, y in -0.098..-0.032)
        # so the closed rest-pose smile stays clean & sealed while open roars show coral mouth interior!
        if -0.098 < p.y < -0.032 and 0.280 <= p.z <= 0.304 and abs(p.x) < 0.038:
            mx = max(0.0, 1.0 - (abs(p.x) / 0.038) ** 2)
            my = max(0.0, 1.0 - ((p.y + 0.064) / 0.034) ** 2)
            mz = max(0.0, 1.0 - ((p.z - 0.290) / 0.014) ** 2)
            scoop = mx * my * mz
            if scoop > 0.0:
                p.z += scoop * 0.011

        # Cute gentle nostril dimples on upper snout tip
        for nc in nostril_centers:
            d = (p - nc).length
            if d < 0.009:
                push = math.exp(-((d / 0.005) ** 2)) * 0.0034
                p.y += push
                p.z -= push * 0.3

        # Flatten feet soles cleanly onto floor plane
        if p.z < 0.0045:
            p.z = 0.0

    min_z = min(v.co.z for v in obj.data.vertices)
    if abs(min_z) > 1e-6:
        for v in obj.data.vertices:
            v.co.z -= min_z

    obj.data.update()
    return obj


def build_seamless_jaw():
    """Separate sculpted smiling lower jaw nested cleanly against upper lip at rest, with inner tongue trough."""
    mesh = bpy.data.meshes.new("rex_jaw_raw")
    bm = bmesh.new()
    add_sculpt_blob(bm, (0.0, -0.050, 0.285), (0.046, 0.056, 0.020), rot=(0.04, 0.0, 0.0), seg=20, rings=12)
    add_sculpt_blob(bm, (0.0, -0.074, 0.288), (0.038, 0.038, 0.017), seg=18, rings=10)
    bm.to_mesh(mesh)
    bm.free()

    jaw_obj = bpy.data.objects.new("rex_jaw_sculpt", mesh)
    bpy.context.collection.objects.link(jaw_obj)
    apply_voxel_sculpt(jaw_obj, voxel_size=0.0042, smooth_iters=4, smooth_factor=0.55, target_tris=950)

    # Gently scoop inner trough of lower jaw so pink tongue hides cleanly at rest & pops out on roar/yawn!
    for v in jaw_obj.data.vertices:
        if v.co.z > 0.292 and -0.095 < v.co.y < -0.030 and abs(v.co.x) < 0.034:
            mx = max(0.0, 1.0 - (abs(v.co.x) / 0.034) ** 2)
            v.co.z -= (v.co.z - 0.292) * (0.35 + 0.40 * mx)
    jaw_obj.data.update()
    return jaw_obj


def build_detail_parts(mat_deep_teal, mat_mouth, mat_tongue, mat_teeth):
    """Builds 7-plume fluffy head tuft, 9 dorsal ridges, claws, coral mouth roof, plump tongue & 4 tiny baby teeth."""
    detail_objs = []

    def make_detail(name, blobs, mat, bone_weights, seg=10, rings=7):
        mesh = bpy.data.meshes.new(name)
        bm = bmesh.new()
        for c, r, rot in blobs:
            add_sculpt_blob(bm, c, r, rot=rot, seg=seg, rings=rings)
        for f in bm.faces:
            f.smooth = True
        bm.to_mesh(mesh)
        bm.free()
        o = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(o)
        o.data.materials.append(mat)
        assign_const_or_fn_weights(o, bone_weights)
        detail_objs.append(o)
        return o

    # 1. Cozy coral inner upper palate (tucked cleanly inside upper snout; hidden when closed, visible on roar/yawn!)
    make_detail(
        "rex_mouth_roof",
        [((0.0, -0.060, 0.299), (0.031, 0.036, 0.009), (0.04, 0.0, 0.0))],
        mat_mouth,
        {"head": 1.0},
        seg=12,
        rings=7,
    )

    # 2. Single seamless plump rosy-coral tongue sitting cleanly in lower jaw trough (moves with jaw!)
    tongue_mesh = bpy.data.meshes.new("rex_tongue")
    t_bm = bmesh.new()
    def tongue_deform(local: Vector, unit: Vector) -> Vector:
        # Taper gently toward front tip (-Y) with a soft central dimple groove
        if unit.y < 0:
            t = -unit.y
            local.x *= (1.0 - 0.30 * t)
            local.z += 0.0015 * t
        if unit.z > 0:
            local.z -= 0.0016 * math.exp(-((unit.x / 0.25) ** 2))
        return local
    add_sculpt_blob(t_bm, (0.0, -0.062, 0.290), (0.024, 0.036, 0.0095), rot=(0.04, 0.0, 0.0), seg=18, rings=10, deform_fn=tongue_deform)
    for f in t_bm.faces:
        f.smooth = True
    t_bm.to_mesh(tongue_mesh)
    t_bm.free()
    t_obj = bpy.data.objects.new("rex_tongue", tongue_mesh)
    bpy.context.collection.objects.link(t_obj)
    t_obj.data.materials.append(mat_tongue)
    assign_const_or_fn_weights(t_obj, {"jaw": 1.0})
    detail_objs.append(t_obj)

    # 3. 4 adorable tiny blunt rounded porcelain baby teeth tucked neatly INSIDE upper front lip!
    # Hidden cleanly at rest for a gentle closed smile; peek out charmingly during Tiny Rawr, Yawn Stretch & Happy Dance!
    tooth_blobs = [
        ((0.011, -0.095, 0.2968), (0.0035, 0.0032, 0.0046), (0.10, 0.0, 0.0)),
        ((-0.011, -0.095, 0.2968), (0.0035, 0.0032, 0.0046), (0.10, 0.0, 0.0)),
        ((0.023, -0.086, 0.2978), (0.0033, 0.0030, 0.0042), (0.08, 0.0, 0.20)),
        ((-0.023, -0.086, 0.2978), (0.0033, 0.0030, 0.0042), (0.08, 0.0, -0.20)),
    ]
    make_detail("rex_baby_teeth", tooth_blobs, mat_teeth, {"head": 1.0}, seg=8, rings=6)

    # 4. Fluffy tousled deep-teal head tuft (7 expressive jaunty feather-plumes!)
    tuft_blobs = [
        ((0.0, -0.018, 0.391), (0.0075, 0.021, 0.020), (0.36, 0.0, 0.0)),
        ((0.011, -0.009, 0.388), (0.0068, 0.019, 0.017), (0.44, 0.30, -0.24)),
        ((-0.011, -0.010, 0.387), (0.0068, 0.018, 0.016), (0.42, -0.30, 0.24)),
        ((0.003, 0.006, 0.386), (0.0078, 0.020, 0.017), (0.68, 0.08, 0.0)),
        ((-0.007, 0.011, 0.382), (0.0062, 0.017, 0.014), (0.78, -0.18, 0.14)),
        ((0.015, 0.004, 0.381), (0.0058, 0.015, 0.013), (0.62, 0.42, -0.32)),
        ((-0.015, 0.003, 0.380), (0.0058, 0.015, 0.013), (0.60, -0.42, 0.32)),
    ]
    make_detail("rex_tuft", tuft_blobs, mat_deep_teal, {"head": 1.0}, seg=12, rings=8)

    # 5. 9 smooth graduated deep-teal dorsal ridges along head, spine & tail
    ridge_specs = [
        ((0.0, 0.053, 0.342), (0.010, 0.015, 0.018), (0.28, 0.0, 0.0), {"head": 1.0}),
        ((0.0, 0.056, 0.303), (0.010, 0.014, 0.016), (0.12, 0.0, 0.0), {"head": 0.85, "neck": 0.15}),
        ((0.0, 0.045, 0.262), (0.009, 0.013, 0.014), (0.0, 0.0, 0.0), {"neck": 0.7, "chest": 0.3}),
        ((0.0, 0.066, 0.226), (0.009, 0.013, 0.013), (-0.25, 0.0, 0.0), {"chest": 0.7, "spine": 0.3}),
        ((0.0, 0.082, 0.192), (0.009, 0.012, 0.012), (-0.35, 0.0, 0.0), {"spine": 1.0}),
        ((0.0, 0.092, 0.160), (0.008, 0.011, 0.011), (-0.42, 0.0, 0.0), {"hips": 0.6, "tail_01": 0.4}),
        ((0.0, 0.120, 0.148), (0.007, 0.010, 0.010), (0.12, 0.0, 0.0), {"tail_01": 0.7, "tail_02": 0.3}),
        ((0.0, 0.154, 0.155), (0.006, 0.009, 0.009), (0.48, 0.0, 0.0), {"tail_02": 0.8, "tail_03": 0.2}),
        ((0.0, 0.184, 0.178), (0.005, 0.008, 0.008), (0.85, 0.0, 0.0), {"tail_03": 1.0}),
    ]
    for idx, (c, r, rot, w) in enumerate(ridge_specs):
        make_detail(f"rex_ridge_{idx}", [(c, r, rot)], mat_deep_teal, w, seg=10, rings=7)

    # 6. 6 cute rounded dark-teal toe claws sitting flush at Z >= 0.001 + tiny adorable finger claws
    for side, sign in [("L", 1.0), ("R", -1.0)]:
        claw_blobs = []
        for tx, ty, yaw in ((-0.017, -0.044, 0.25), (0.0, -0.050, 0.0), (0.017, -0.044, -0.25)):
            claw_blobs.append(((sign * 0.055 + tx, ty, 0.0085), (0.0058, 0.0088, 0.0072), (0.15, 0.0, yaw)))
        make_detail(f"rex_claws_{side}", claw_blobs, mat_deep_teal, {f"foot_{side}": 1.0}, seg=10, rings=7)

        # Tiny stubby rounded finger tips (tucked flush into fingertips)
        hand_claws = [
            ((sign * 0.063, -0.0725, 0.1815), (0.0030, 0.0042, 0.0032), (0.20, 0.0, 0.0)),
            ((sign * 0.049, -0.0725, 0.1815), (0.0030, 0.0042, 0.0032), (0.20, 0.0, 0.0)),
        ]
        make_detail(f"rex_hand_claws_{side}", hand_claws, mat_deep_teal, {f"forearm_{side}": 1.0}, seg=8, rings=6)

    return detail_objs


def create_pixar_eye_texture():
    """
    Generates a lush 512x512 soulful Pixar baby-dino eye PNG:
    - Large warm amber-honey / rich chestnut iris (r = 0.72)
    - Big expressive glossy dark pupil (r = 0.43) so only a sweet rim of warm sclera shows
    - Soft upper eyelid ambient shadow + warm golden lower iris crescent glow
    - Crisp dual Pixar specular catchlights (generous window highlight + lower sparkle)
    """
    size = 512
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    u = xx / (size - 1)
    v = yy / (size - 1)
    dx = (u - 0.5) * 2.0
    dy = (v - 0.5) * 2.0  # +dy is TOP of eyeball, -dy is BOTTOM of eyeball
    r = np.sqrt(dx * dx + dy * dy)
    ang = np.arctan2(dy, dx)

    # Warm creamy porcelain sclera base (never harsh sterile white)
    rgb = np.zeros((size, size, 3), dtype=np.float32)
    rgb[:, :, 0] = 0.985
    rgb[:, :, 1] = 0.972
    rgb[:, :, 2] = 0.945

    # Soft warm-teal sclera shading near outer edge & subtle rim shadow around iris
    outer_shade = np.clip((r - 0.74) / 0.28, 0.0, 1.0) * 0.14
    rgb[:, :, 0] -= outer_shade * 1.1
    rgb[:, :, 1] -= outer_shade * 0.85
    rgb[:, :, 2] -= outer_shade * 0.75

    rim_shadow = np.exp(-(((r - 0.75) / 0.065) ** 2)) * 0.12
    rgb -= rim_shadow[:, :, None]

    # Huge soulful iris (r <= 0.72) with rich dark-espresso limbal ring (0.59..0.72)
    iris_mask = np.clip((0.725 - r) / 0.022, 0.0, 1.0)
    limbal = np.clip((r - 0.58) / 0.13, 0.0, 1.0) ** 1.25

    # Luminous warm amber-honey radial iris fibers + delicate concentric sparkle rings
    fibers = 0.5 + 0.5 * np.sin(ang * 32.0 + np.sin(ang * 9.0) * 1.6 + r * 6.0)
    fine_fibers = 0.5 + 0.5 * np.cos(ang * 64.0 - r * 10.0)
    gold_grad = np.clip(1.0 - (r / 0.72), 0.0, 1.0)

    # Classic Pixar lower-iris golden crescent glow (makes eyes look liquid, warm & alive!)
    lower_glow = np.clip((-dy - 0.06) * 1.35, 0.0, 1.0) * (1.0 - limbal * 0.55) * np.clip((r - 0.36) / 0.18, 0.0, 1.0)

    iris_r = 0.64 + 0.26 * gold_grad + 0.05 * fibers + 0.03 * fine_fibers + 0.20 * lower_glow - 0.46 * limbal
    iris_g = 0.34 + 0.26 * gold_grad + 0.04 * fibers + 0.02 * fine_fibers + 0.20 * lower_glow - 0.28 * limbal
    iris_b = 0.08 + 0.08 * gold_grad + 0.02 * fibers + 0.07 * lower_glow - 0.06 * limbal

    rgb[:, :, 0] = rgb[:, :, 0] * (1.0 - iris_mask) + np.clip(iris_r, 0.0, 1.0) * iris_mask
    rgb[:, :, 1] = rgb[:, :, 1] * (1.0 - iris_mask) + np.clip(iris_g, 0.0, 1.0) * iris_mask
    rgb[:, :, 2] = rgb[:, :, 2] * (1.0 - iris_mask) + np.clip(iris_b, 0.0, 1.0) * iris_mask

    # Big liquid soulful baby-animal pupil (r <= 0.43) — rich velvety dark espresso-navy!
    pupil_mask = np.clip((0.435 - r) / 0.024, 0.0, 1.0)
    rgb[:, :, 0] = rgb[:, :, 0] * (1.0 - pupil_mask) + 0.055 * pupil_mask
    rgb[:, :, 1] = rgb[:, :, 1] * (1.0 - pupil_mask) + 0.042 * pupil_mask
    rgb[:, :, 2] = rgb[:, :, 2] * (1.0 - pupil_mask) + 0.052 * pupil_mask

    # Soft upper-eyelid cast shadow across the top of the eye (eliminates startled stare!)
    top_shadow = np.clip((dy - 0.18) / 0.55, 0.0, 1.0) * 0.26
    rgb *= (1.0 - top_shadow[:, :, None])

    # Lush Pixar specular catchlights (drawn OVER upper shadow so eyes sparkle brightly!):
    # 1) Generous soft-oval studio window catchlight (upper-left)
    w_dx = (dx + 0.20) * 0.92
    w_dy = (dy - 0.23) * 1.10
    c_main = np.clip((0.155 - np.sqrt(w_dx * w_dx + w_dy * w_dy)) / 0.024, 0.0, 1.0)
    # 2) Crisp secondary sparkle dot (lower-right)
    c_dot = np.clip((0.062 - np.sqrt((dx - 0.21) ** 2 + (dy + 0.19) ** 2)) / 0.018, 0.0, 1.0) * 0.88
    # 3) Tiny delicate accent glint near main window
    c_tiny = np.clip((0.036 - np.sqrt((dx + 0.03) ** 2 + (dy - 0.34) ** 2)) / 0.014, 0.0, 1.0) * 0.65
    catch = np.clip(c_main + c_dot + c_tiny, 0.0, 1.0)
    rgb = rgb * (1.0 - catch[:, :, None]) + 1.0 * catch[:, :, None]

    # Convert sRGB iris colors -> linear floats for Blender image buffer
    rgb_c = np.clip(rgb, 0.0, 1.0)
    rgb_lin = np.where(rgb_c <= 0.04045, rgb_c / 12.92, ((rgb_c + 0.055) / 1.055) ** 2.4)
    rgba = np.ones((size, size, 4), dtype=np.float32)
    rgba[:, :, :3] = rgb_lin
    img = bpy.data.images.new("rex_pixar_eye_tex", width=size, height=size, alpha=True)
    img.pixels.foreach_set(rgba.ravel())
    img.pack()

    mat = bpy.data.materials.new("mat_rex_pixar_eye")
    mat.diffuse_color = (0.85, 0.65, 0.30, 1.0)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    # Soft satin specular (0.14) avoids boxy area-light reflections while keeping painted Pixar catchlights sparkling!
    bsdf.inputs["Roughness"].default_value = 0.14
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.35
        bsdf.inputs["Coat Roughness"].default_value = 0.09
    tex_node = nt.nodes.new("ShaderNodeTexImage")
    tex_node.image = img
    nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def add_swept_lash_arch(bm, pts, radii, ring_seg=8):
    """Builds a sleek, ultra-clean low-poly continuous curved lash-line tube along `pts` (zero bead look!)."""
    rings = []
    n = len(pts)
    for i, p in enumerate(pts):
        if i == 0:
            tangent = (pts[1] - pts[0]).normalized()
        elif i == n - 1:
            tangent = (pts[-1] - pts[-2]).normalized()
        else:
            tangent = (pts[i + 1] - pts[i - 1]).normalized()
        up_ref = Vector((0, 0, 1)) if abs(tangent.z) < 0.9 else Vector((0, -1, 0))
        u_dir = tangent.cross(up_ref).normalized()
        v_dir = u_dir.cross(tangent).normalized()
        r = radii[i]
        ring = []
        for j in range(ring_seg):
            ang = (j / ring_seg) * 2.0 * math.pi
            ring.append(bm.verts.new(p + (u_dir * math.cos(ang) + v_dir * math.sin(ang)) * r))
        rings.append(ring)
    for i in range(n - 1):
        for j in range(ring_seg):
            jn = (j + 1) % ring_seg
            bm.faces.new((rings[i][j], rings[i][jn], rings[i + 1][jn], rings[i + 1][j]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])


def build_eyes_and_eyelids(mat_eye, mat_teal, mat_lash):
    objs = []
    for side, sign in [("L", 1.0), ("R", -1.0)]:
        # Closer, deeply nestled forward-facing puppy-eye placement (matches rex_animations.py bones!)
        eye_center = Vector((sign * 0.041, -0.056, 0.330))
        eye_fwd = Vector((sign * 0.35, -0.935, 0.02)).normalized()
        rot_m = eye_fwd.to_track_quat("-Y", "Z").to_matrix()

        # Huge tall-oval glossy Pixar eyeball with planar front-projected UVs centered on iris
        e_mesh = bpy.data.meshes.new(f"rex_eyeball_{side}")
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=22, v_segments=16, radius=1.0)
        uv_layer = bm.loops.layers.uv.new("UVMap")

        for v in bm.verts:
            unit = v.co.copy()
            scaled = Vector((unit.x * 0.0195, unit.y * 0.0195, unit.z * 0.0210))
            v.co = (rot_m @ scaled) + eye_center

        inv_rot = rot_m.inverted()
        for f in bm.faces:
            f.smooth = True
            for loop in f.loops:
                local = inv_rot @ (loop.vert.co - eye_center)
                local_n = local.normalized()
                if local_n.y < 0.0:
                    u = 0.5 + local_n.x * 0.54
                    v_coord = 0.5 + local_n.z * 0.54
                else:
                    u = 0.04
                    v_coord = 0.04
                loop[uv_layer].uv = (max(0.01, min(0.99, u)), max(0.01, min(0.99, v_coord)))

        bm.to_mesh(e_mesh)
        bm.free()
        e_obj = bpy.data.objects.new(f"rex_eyeball_{side}", e_mesh)
        bpy.context.collection.objects.link(e_obj)
        e_obj.data.materials.append(mat_eye)
        assign_const_or_fn_weights(e_obj, {f"eye_{side}": 1.0})
        objs.append(e_obj)

        # True hollow curved upper-hemisphere eyelid shell (tilted -0.78 rad so top of eyeball is 100% framed!)
        lid_rot = Euler((-0.78, 0.0, 0.0), "XYZ").to_matrix()
        l_mesh = bpy.data.meshes.new(f"rex_eyelid_{side}")
        l_bm = bmesh.new()
        bmesh.ops.create_uvsphere(l_bm, u_segments=20, v_segments=12, radius=1.0)
        remove_verts = [v for v in l_bm.verts if v.co.z < 0.02]
        bmesh.ops.delete(l_bm, geom=remove_verts, context="VERTS")
        for v in l_bm.verts:
            scaled = Vector((v.co.x * 0.0216, v.co.y * 0.0216, v.co.z * 0.0230))
            v.co = (lid_rot @ scaled) + eye_center
        for f in l_bm.faces:
            f.smooth = True
        l_bm.to_mesh(l_mesh)
        l_bm.free()
        l_obj = bpy.data.objects.new(f"rex_eyelid_{side}", l_mesh)
        bpy.context.collection.objects.link(l_obj)
        l_obj.data.materials.append(mat_teal)
        assign_const_or_fn_weights(l_obj, {f"eyelid_{side}": 1.0})
        objs.append(l_obj)

        # Smooth continuous Pixar upper lash-line ribbon hugging the eyelid front edge!
        lash_mesh = bpy.data.meshes.new(f"rex_eyelash_{side}")
        lash_bm = bmesh.new()
        arc_steps = 12
        pts = []
        rads = []
        for i in range(arc_steps + 1):
            t = i / arc_steps
            theta = math.radians(-148.0 + 116.0 * t)
            local_pt = Vector((
                math.cos(theta) * 0.0219,
                math.sin(theta) * 0.0219,
                0.0010,
            ))
            pts.append((lid_rot @ local_pt) + eye_center)
            rads.append(0.0008 + 0.0015 * math.sin(t * math.pi))
        add_swept_lash_arch(lash_bm, pts, rads, ring_seg=8)
        for f in lash_bm.faces:
            f.smooth = True
        lash_bm.to_mesh(lash_mesh)
        lash_bm.free()
        lash_obj = bpy.data.objects.new(f"rex_eyelash_{side}", lash_mesh)
        bpy.context.collection.objects.link(lash_obj)
        lash_obj.data.materials.append(mat_lash)
        assign_const_or_fn_weights(lash_obj, {f"eyelid_{side}": 1.0})
        objs.append(lash_obj)

    return objs


def eval_painterly_skin_color(px, py, pz, nx, ny, nz):
    """
    Vectorized 3D world-space painterly Lagoon Teal shader matching rex_baby_turnaround.png!
    Includes warm rosy Pixar cheeks, 3 cute cheek freckles per side, forward nose-bridge stripes,
    delicate thigh speckles, gentle smile-corner warmth, and silky pale-lemon belly/jaw/tail underside.
    Returns (sRGB R, G, B, Roughness) arrays in [0, 1].
    """
    # Subtle multi-frequency painterly watercolor micro-variation
    mottle = (
        0.5 * np.sin(px * 48.0 + py * 36.0) * np.cos(pz * 42.0)
        + 0.35 * np.sin(px * 95.0 - pz * 88.0 + py * 55.0)
    ) * 0.030

    # Vibrant Lagoon Teal (#34B3A4 -> #58D0C0 top sunlit mint)
    up_light = np.clip(nz * 0.5 + 0.5, 0.0, 1.0)
    r = 0.14 + 0.14 * up_light + mottle
    g = 0.63 + 0.18 * up_light + mottle * 1.1
    b = 0.57 + 0.16 * up_light + mottle * 0.9

    # ---- 1. AIRBRUSHED PALE-LEMON BELLY, THROAT, LOWER JAW & TAIL UNDERSIDE (#F3EB8C) ----
    belly_x_limit = 0.044 + 0.014 * np.exp(-(((pz - 0.165) / 0.055) ** 2))
    belly_x_mask = np.clip((belly_x_limit - np.abs(px)) / 0.015, 0.0, 1.0)
    belly_y_mask = np.clip((-py - 0.005) / 0.024, 0.0, 1.0) * np.clip((-ny + 0.10) / 0.45, 0.0, 1.0)
    belly_z_mask = np.clip((pz - 0.085) / 0.020, 0.0, 1.0) * np.clip((0.282 - pz) / 0.022, 0.0, 1.0)
    belly_mask = belly_x_mask * belly_y_mask * belly_z_mask

    jaw_mask = (
        np.clip((0.295 - pz) / 0.012, 0.0, 1.0)
        * np.clip((pz - 0.255) / 0.012, 0.0, 1.0)
        * np.clip((-py - 0.015) / 0.020, 0.0, 1.0)
        * np.clip((0.054 - np.abs(px)) / 0.015, 0.0, 1.0)
    )

    tail_under = (
        np.clip((py - 0.042) / 0.030, 0.0, 1.0)
        * np.clip((-nz - 0.10) / 0.40, 0.0, 1.0)
        * np.clip((0.038 - np.abs(px)) / 0.014, 0.0, 1.0)
        * np.clip((0.22 - pz) / 0.04, 0.0, 1.0)
    )

    cream_mask = np.clip(np.maximum(np.maximum(belly_mask, jaw_mask), tail_under), 0.0, 1.0)
    cream_r = 0.96 + mottle * 0.4
    cream_g = 0.92 + mottle * 0.4
    cream_b = 0.54 + mottle * 0.3
    r = r * (1.0 - cream_mask) + cream_r * cream_mask
    g = g * (1.0 - cream_mask) + cream_g * cream_mask
    b = b * (1.0 - cream_mask) + cream_b * cream_mask

    # ---- 2. CRISP PAINTERLY DEEP-TEAL STRIPES (#1B5E66) ON NOSE BRIDGE, BACK & TAIL ----
    # Positioned forward on nose bridge with a subtle friendly backward arch (never looks like a brow furrow!)
    arch = (px * px) * 5.2
    s1 = np.exp(-((((py + 0.098 - arch) / 0.0075) ** 2))) * np.clip((0.025 - np.abs(px)) / 0.007, 0.0, 1.0)
    s2 = np.exp(-((((py + 0.074 - arch) / 0.0082) ** 2))) * np.clip((0.031 - np.abs(px)) / 0.007, 0.0, 1.0)
    snout_stripes = (
        np.clip(s1 + s2, 0.0, 1.0)
        * np.clip((pz - 0.334) / 0.009, 0.0, 1.0)
        * np.clip(nz / 0.42, 0.0, 1.0)
    )

    back_phase = np.sin((py * 1.15 - pz * 0.72) * 145.0)
    stripe_band = np.clip((back_phase - 0.38) / 0.24, 0.0, 1.0)
    on_back = (
        np.clip((py - 0.030) / 0.022, 0.0, 1.0)
        * np.clip((0.240 - pz) / 0.020, 0.0, 1.0)
        * np.clip((pz - 0.110) / 0.020, 0.0, 1.0)
        * np.clip((ny + nz * 0.85 + 0.22) / 0.50, 0.0, 1.0)
        * (1.0 - cream_mask)
    )
    back_stripes = stripe_band * on_back

    # Crisp dark-teal nostril dimples
    n_left = np.exp(-(((px - 0.016) ** 2 + (py + 0.114) ** 2 + (pz - 0.321) ** 2) / (0.0064 ** 2)))
    n_right = np.exp(-(((px + 0.016) ** 2 + (py + 0.114) ** 2 + (pz - 0.321) ** 2) / (0.0064 ** 2)))
    nostril_mask = np.clip((n_left + n_right) * 1.25, 0.0, 1.0)

    # 3 adorable cute cheek freckles right on the plump cheek surface under each eye!
    freckles = np.zeros_like(px)
    for fx, fy, fz, fr in [
        (0.052, -0.062, 0.309, 0.0034),
        (0.057, -0.050, 0.306, 0.0036),
        (0.048, -0.054, 0.302, 0.0030),
    ]:
        freckles += np.exp(-(((np.abs(px) - fx) ** 2 + (py - fy) ** 2 + (pz - fz) ** 2) / (fr ** 2)))
    freckles = np.clip(freckles, 0.0, 1.0) * 0.65

    # Delicate hand-painted hip & outer-thigh baby dino speckles!
    speckles = np.zeros_like(px)
    for sx, sy, sz, sr in [
        (0.072, 0.015, 0.132, 0.0075),
        (0.076, 0.032, 0.116, 0.0065),
        (0.068, 0.002, 0.105, 0.0060),
        (0.064, 0.044, 0.142, 0.0055),
    ]:
        speckles += np.exp(-(((np.abs(px) - sx) ** 2 + (py - sy) ** 2 + (pz - sz) ** 2) / (sr ** 2)))
    speckles = np.clip(speckles, 0.0, 1.0) * 0.32 * (1.0 - cream_mask)

    deep_mask = np.clip(
        np.maximum(np.maximum(snout_stripes, back_stripes), np.maximum(nostril_mask, np.maximum(freckles, speckles))),
        0.0,
        1.0,
    )
    r = r * (1.0 - deep_mask) + 0.08 * deep_mask
    g = g * (1.0 - deep_mask) + 0.35 * deep_mask
    b = b * (1.0 - deep_mask) + 0.39 * deep_mask

    # ---- 3. SOFT ROSY PIXAR CHEEK BLUSH, COZY CORAL INNER MOUTH FLOOR & SOCKET AO ----
    # Warm rosy-peach Pixar baby blush right under the eyes on the sculpted outer cheeks!
    blush_l = np.exp(-(((px - 0.052) ** 2 + (py + 0.056) ** 2 + (pz - 0.308) ** 2) / (0.019 ** 2)))
    blush_r = np.exp(-(((px + 0.052) ** 2 + (py + 0.056) ** 2 + (pz - 0.308) ** 2) / (0.019 ** 2)))
    blush = np.clip(blush_l + blush_r, 0.0, 1.0) * 0.44 * (1.0 - freckles)
    r = r * (1.0 - blush) + 0.99 * blush
    g = g * (1.0 - blush) + 0.56 * blush
    b = b * (1.0 - blush) + 0.60 * blush

    # Paint the scooped inner lower-jaw mouth floor warm deep coral so wide roars/yawns look 100% Pixar!
    inner_mouth_floor = (
        np.clip((pz - 0.289) / 0.005, 0.0, 1.0)
        * np.clip((0.302 - pz) / 0.005, 0.0, 1.0)
        * np.clip((0.036 - np.abs(px)) / 0.006, 0.0, 1.0)
        * np.clip((-py - 0.022) / 0.010, 0.0, 1.0)
        * np.clip((py + 0.098) / 0.012, 0.0, 1.0)
        * np.clip((nz - 0.30) / 0.30, 0.0, 1.0)
    )
    r = r * (1.0 - inner_mouth_floor) + 0.72 * inner_mouth_floor
    g = g * (1.0 - inner_mouth_floor) + 0.28 * inner_mouth_floor
    b = b * (1.0 - inner_mouth_floor) + 0.33 * inner_mouth_floor

    # Subtle gentle happy smile-corner dimple tint so closed mouth always reads cheerful!
    smile_l = np.exp(-(((px - 0.044) ** 2 + (py + 0.070) ** 2 + (pz - 0.296) ** 2) / (0.0085 ** 2)))
    smile_r = np.exp(-(((px + 0.044) ** 2 + (py + 0.070) ** 2 + (pz - 0.296) ** 2) / (0.0085 ** 2)))
    smile_dimple = np.clip(smile_l + smile_r, 0.0, 1.0) * 0.20
    r *= (1.0 - smile_dimple)
    g *= (1.0 - smile_dimple * 0.75)
    b *= (1.0 - smile_dimple * 0.75)

    # Subtle ambient occlusion darkening in eye sockets (matched to eye coords!) for rich 3D depth
    eye_l_ao = np.exp(-(((px - 0.040) ** 2 + (py + 0.056) ** 2 + (pz - 0.330) ** 2) / (0.022 ** 2)))
    eye_r_ao = np.exp(-(((px + 0.040) ** 2 + (py + 0.056) ** 2 + (pz - 0.330) ** 2) / (0.022 ** 2)))
    ao = 1.0 - np.clip(eye_l_ao + eye_r_ao, 0.0, 1.0) * 0.16
    r *= ao
    g *= ao
    b *= ao

    # Soft tactile matte Pixar skin roughness (0.50..0.64)
    rough = 0.53 + 0.07 * cream_mask - 0.05 * deep_mask - 0.04 * blush + mottle * 0.4
    return np.clip(r, 0.0, 1.0), np.clip(g, 0.0, 1.0), np.clip(b, 0.0, 1.0), np.clip(rough, 0.35, 0.85)


def unwrap_and_bake_painterly_texture(skin_objs, tex_size=1536):
    """
    UV-unwraps the seamless body + jaw together and rasterizes a crisp 1536x1536 painterly
    Lagoon Teal BaseColor PNG + compact 512x512 Roughness PNG in vectorized numpy (< 2s!).
    """
    bpy.ops.object.select_all(action="DESELECT")
    for o in skin_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = skin_objs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.015)
    bpy.ops.object.mode_set(mode="OBJECT")

    pos_buf = np.zeros((tex_size, tex_size, 3), dtype=np.float32)
    nrm_buf = np.zeros((tex_size, tex_size, 3), dtype=np.float32)
    mask_buf = np.zeros((tex_size, tex_size), dtype=np.bool_)

    for o in skin_objs:
        me = o.data
        me.calc_loop_triangles()
        uv_data = me.uv_layers.active.data
        verts = me.vertices

        for tri in me.loop_triangles:
            l0, l1, l2 = tri.loops
            uv0 = uv_data[l0].uv
            uv1 = uv_data[l1].uv
            uv2 = uv_data[l2].uv

            x0, y0 = uv0.x * (tex_size - 1), uv0.y * (tex_size - 1)
            x1, y1 = uv1.x * (tex_size - 1), uv1.y * (tex_size - 1)
            x2, y2 = uv2.x * (tex_size - 1), uv2.y * (tex_size - 1)

            min_x = max(0, int(math.floor(min(x0, x1, x2))))
            max_x = min(tex_size - 1, int(math.ceil(max(x0, x1, x2))))
            min_y = max(0, int(math.floor(min(y0, y1, y2))))
            max_y = min(tex_size - 1, int(math.ceil(max(y0, y1, y2))))
            if max_x < min_x or max_y < min_y:
                continue

            denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
            if abs(denom) < 1e-6:
                continue
            inv_d = 1.0 / denom

            xs = np.arange(min_x, max_x + 1, dtype=np.float32)[None, :]
            ys = np.arange(min_y, max_y + 1, dtype=np.float32)[:, None]

            w0 = ((y1 - y2) * (xs - x2) + (x2 - x1) * (ys - y2)) * inv_d
            w1 = ((y2 - y0) * (xs - x2) + (x0 - x2) * (ys - y2)) * inv_d
            w2 = 1.0 - w0 - w1

            inside = (w0 >= -0.002) & (w1 >= -0.002) & (w2 >= -0.002)
            if not np.any(inside):
                continue

            v0 = verts[tri.vertices[0]]
            v1 = verts[tri.vertices[1]]
            v2 = verts[tri.vertices[2]]

            p0 = np.array(v0.co, dtype=np.float32)
            p1 = np.array(v1.co, dtype=np.float32)
            p2 = np.array(v2.co, dtype=np.float32)
            n0 = np.array(v0.normal, dtype=np.float32)
            n1 = np.array(v1.normal, dtype=np.float32)
            n2 = np.array(v2.normal, dtype=np.float32)

            w0i = w0[inside][:, None]
            w1i = w1[inside][:, None]
            w2i = w2[inside][:, None]

            sub_pos = pos_buf[min_y : max_y + 1, min_x : max_x + 1]
            sub_nrm = nrm_buf[min_y : max_y + 1, min_x : max_x + 1]
            sub_msk = mask_buf[min_y : max_y + 1, min_x : max_x + 1]

            sub_pos[inside] = w0i * p0 + w1i * p1 + w2i * p2
            sub_nrm[inside] = w0i * n0 + w1i * n1 + w2i * n2
            sub_msk[inside] = True

    r, g, b, rough = eval_painterly_skin_color(
        pos_buf[:, :, 0],
        pos_buf[:, :, 1],
        pos_buf[:, :, 2],
        nrm_buf[:, :, 0],
        nrm_buf[:, :, 1],
        nrm_buf[:, :, 2],
    )

    def arr_srgb_to_lin(arr):
        return np.where(arr <= 0.04045, arr / 12.92, ((arr + 0.055) / 1.055) ** 2.4)

    color_rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    color_rgba[:, :, 0] = arr_srgb_to_lin(r)
    color_rgba[:, :, 1] = arr_srgb_to_lin(g)
    color_rgba[:, :, 2] = arr_srgb_to_lin(b)
    unpainted = ~mask_buf
    color_rgba[unpainted, 0] = srgb_to_linear(0.22)
    color_rgba[unpainted, 1] = srgb_to_linear(0.70)
    color_rgba[unpainted, 2] = srgb_to_linear(0.64)

    rough_full = rough.copy()
    rough_full[unpainted] = 0.56

    # 4-pass UV island margin dilation bleed so mipmapping never shows dark seams!
    cur_mask = mask_buf.copy()
    for _ in range(4):
        dilated_c = color_rgba.copy()
        dilated_r = rough_full.copy()
        new_mask = cur_mask.copy()
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            shifted_m = np.roll(cur_mask, shift=(dy, dx), axis=(0, 1))
            fill = (~new_mask) & shifted_m
            if np.any(fill):
                dilated_c[fill] = np.roll(color_rgba, shift=(dy, dx), axis=(0, 1))[fill]
                dilated_r[fill] = np.roll(rough_full, shift=(dy, dx), axis=(0, 1))[fill]
                new_mask[fill] = True
        color_rgba = dilated_c
        rough_full = dilated_r
        cur_mask = new_mask

    # Downsample Roughness cleanly to 512x512 (keeps .glb lean while BaseColor stays crisp 1536x1536!)
    r_size = 512
    factor = tex_size // r_size
    if factor > 1 and tex_size % r_size == 0:
        rough_small = rough_full.reshape(r_size, factor, r_size, factor).mean(axis=(1, 3))
    else:
        r_size = tex_size
        rough_small = rough_full

    rough_rgba = np.ones((r_size, r_size, 4), dtype=np.float32)
    rough_rgba[:, :, 0] = rough_small
    rough_rgba[:, :, 1] = rough_small
    rough_rgba[:, :, 2] = rough_small

    col_img = bpy.data.images.new("rex_hero_basecolor", width=tex_size, height=tex_size, alpha=True)
    col_img.pixels.foreach_set(color_rgba.ravel())
    col_img.pack()

    rgh_img = bpy.data.images.new("rex_hero_roughness", width=r_size, height=r_size, alpha=False)
    rgh_img.colorspace_settings.name = "Non-Color"
    rgh_img.pixels.foreach_set(rough_rgba.ravel())
    rgh_img.pack()

    mat = bpy.data.materials.new("mat_rex_hero_skin")
    mat.diffuse_color = hex_rgba("#48BCAE")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")

    col_node = nt.nodes.new("ShaderNodeTexImage")
    col_node.image = col_img
    nt.links.new(col_node.outputs["Color"], bsdf.inputs["Base Color"])

    rgh_node = nt.nodes.new("ShaderNodeTexImage")
    rgh_node.image = rgh_img
    nt.links.new(rgh_node.outputs["Color"], bsdf.inputs["Roughness"])

    for o in skin_objs:
        o.data.materials.clear()
        o.data.materials.append(mat)
    return mat


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    if edge1 == edge0:
        return 0.0
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def assign_const_or_fn_weights(obj, weight_map):
    if callable(weight_map):
        groups = {}
        for v in obj.data.vertices:
            wdict = weight_map(v.co)
            total = sum(w for w in wdict.values() if w > 0)
            if total <= 0:
                continue
            for bname, w in wdict.items():
                if w <= 0:
                    continue
                if bname not in groups:
                    groups[bname] = obj.vertex_groups.get(bname) or obj.vertex_groups.new(name=bname)
                groups[bname].add([v.index], w / total, "REPLACE")
    else:
        total = sum(weight_map.values())
        all_idx = [v.index for v in obj.data.vertices]
        for bname, w in weight_map.items():
            if w <= 0:
                continue
            vg = obj.vertex_groups.get(bname) or obj.vertex_groups.new(name=bname)
            vg.add(all_idx, w / total, "REPLACE")


def skin_seamless_body(body_obj):
    """Assigns clean region-aware continuous bone weights to the unified clay body + smooths joints!"""
    def body_weight_fn(co: Vector):
        x, y, z = co.x, co.y, co.z
        side = "L" if x >= 0 else "R"
        ax = abs(x)

        # 1. Head region (z >= 0.278)
        if z >= 0.278:
            w_head = smoothstep(0.275, 0.296, z)
            return {"head": w_head, "neck": 1.0 - w_head}

        # 2. Stubby arms (lateral chest protrusion)
        if ax > 0.046 and y < -0.008 and 0.168 <= z <= 0.228:
            t_fore = smoothstep(-0.036, -0.056, y)
            t_sh = smoothstep(0.045, 0.056, ax)
            return {
                f"forearm_{side}": t_fore * t_sh,
                f"arm_{side}": (1.0 - t_fore) * t_sh,
                "chest": 1.0 - t_sh,
            }

        # 3. Hind legs & feet
        if z < 0.138 and y < 0.062 and (z < 0.095 or ax > 0.032):
            w_foot = 1.0 - smoothstep(0.024, 0.042, z)
            w_shin = smoothstep(0.022, 0.040, z) * (1.0 - smoothstep(0.068, 0.088, z))
            w_thigh = smoothstep(0.064, 0.086, z) * (1.0 - smoothstep(0.118, 0.140, z))
            w_hips = smoothstep(0.112, 0.138, z) * (1.0 - smoothstep(0.032, 0.052, ax))
            return {
                f"foot_{side}": w_foot,
                f"shin_{side}": w_shin,
                f"thigh_{side}": w_thigh,
                "hips": w_hips,
            }

        # 4. Curved tail
        if y > 0.058 and z < 0.235:
            w_hips = 1.0 - smoothstep(0.056, 0.092, y)
            w1 = smoothstep(0.052, 0.088, y) * (1.0 - smoothstep(0.126, 0.162, y))
            w2 = smoothstep(0.116, 0.152, y) * (1.0 - smoothstep(0.172, 0.202, y))
            w3 = smoothstep(0.165, 0.195, y)
            return {"hips": w_hips, "tail_01": w1, "tail_02": w2, "tail_03": w3}

        # 5. Main spine chain
        w_hips = 1.0 - smoothstep(0.125, 0.168, z)
        w_spine = smoothstep(0.120, 0.162, z) * (1.0 - smoothstep(0.190, 0.228, z))
        w_chest = smoothstep(0.182, 0.220, z) * (1.0 - smoothstep(0.242, 0.268, z))
        w_neck = smoothstep(0.235, 0.265, z) * (1.0 - smoothstep(0.272, 0.290, z))
        w_head = smoothstep(0.270, 0.290, z)
        return {"hips": w_hips, "spine": w_spine, "chest": w_chest, "neck": w_neck, "head": w_head}

    assign_const_or_fn_weights(body_obj, body_weight_fn)

    bpy.ops.object.select_all(action="DESELECT")
    body_obj.select_set(True)
    bpy.context.view_layer.objects.active = body_obj
    bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
    bpy.ops.object.vertex_group_smooth(group_select_mode="ALL", factor=0.5, repeat=4)
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    bpy.ops.object.mode_set(mode="OBJECT")


def render_eevee_studio_shot(filepath: str, cam_pos: Vector, target: Vector, lens: float = 62.0):
    """Renders a clean studio EEVEE beauty preview without leaving camera/lights in the scene."""
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 900
    scene.render.resolution_y = 900
    scene.render.film_transparent = False

    world = bpy.data.worlds.new("HeroPreviewWorld")
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.87, 0.86, 0.83, 1.0)
        bg.inputs["Strength"].default_value = 0.88
    scene.world = world

    lights = []
    for lname, loc, energy, color in [
        ("KeyLight", (0.65, -1.05, 0.90), 42.0, (1.0, 0.96, 0.90)),
        ("FillLight", (-0.85, -0.75, 0.55), 20.0, (0.88, 0.96, 1.0)),
        ("RimLight", (0.0, 0.90, 0.72), 24.0, (0.85, 1.0, 0.98)),
    ]:
        ldata = bpy.data.lights.new(lname, type="AREA")
        ldata.shape = "DISK"
        ldata.energy = energy
        ldata.color = color
        ldata.size = 0.8
        lobj = bpy.data.objects.new(lname, ldata)
        bpy.context.collection.objects.link(lobj)
        lobj.location = loc
        direction = Vector((0.0, 0.0, 0.22)) - Vector(loc)
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        lights.append((lobj, ldata))

    cam_data = bpy.data.cameras.new("HeroPreviewCam")
    cam_obj = bpy.data.objects.new("HeroPreviewCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    cam_obj.location = cam_pos
    cam_obj.rotation_euler = (target - cam_pos).to_track_quat("-Z", "Y").to_euler()
    cam_data.lens = lens

    scene.render.filepath = filepath
    bpy.ops.render.render(write_still=True)

    bpy.data.objects.remove(cam_obj, do_unlink=True)
    bpy.data.cameras.remove(cam_data, do_unlink=True)
    for lobj, ldata in lights:
        bpy.data.objects.remove(lobj, do_unlink=True)
        bpy.data.lights.remove(ldata, do_unlink=True)


def validate_and_report(dino_mesh, arm_obj):
    verts = [v.co for v in dino_mesh.data.vertices]
    min_z = min(v.z for v in verts)
    max_z = max(v.z for v in verts)
    min_y = min(v.y for v in verts)
    max_y = max(v.y for v in verts)
    tri_count = sum(len(p.vertices) - 2 for p in dino_mesh.data.polygons)
    bone_names = [b.name for b in arm_obj.data.bones]
    nla_names = [t.name for t in arm_obj.animation_data.nla_tracks]

    print("=== rex_baby.glb HERO Validation ===")
    print(f"Triangles: {tri_count} (budget <= 20,000)")
    print(f"Materials: {len(dino_mesh.data.materials)} ({', '.join(m.name for m in dino_mesh.data.materials)})")
    print(f"Height Z:  {min_z:.4f}m .. {max_z:.4f}m (total {max_z - min_z:.4f}m, target ~0.40m)")
    print(f"Depth  Y:  {min_y:.4f}m (nose, -Y) .. {max_y:.4f}m (tail, +Y)")
    print(f"Bones ({len(bone_names)}): {', '.join(bone_names)}")
    print(f"NLA Clips ({len(nla_names)}): {', '.join(nla_names)}")
    assert abs(min_z) < 0.002, f"Feet not at Z=0: {min_z}"
    assert tri_count <= 20000, f"Exceeded poly budget: {tri_count}"
    for req_socket in REQUIRED_SOCKETS:
        assert req_socket in bone_names, f"Missing socket: {req_socket}"
    for req_clip in REQUIRED_CLIPS:
        assert req_clip in nla_names, f"Missing clip: {req_clip}"


def export_glb(filepath: str):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=True,
        export_anim_slide_to_zero=True,
        export_skins=True,
        export_image_format="AUTO",
    )


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)

    # 1. Build seamless organic sculpted body & smiling lower jaw
    body_obj = build_seamless_body()
    jaw_obj = build_seamless_jaw()

    # 2. Unwrap & bake 1536x1536 painterly Lagoon Teal BaseColor + 512x512 Roughness PBR textures
    unwrap_and_bake_painterly_texture([body_obj, jaw_obj], tex_size=1536)

    # 3. Skin seamless body & jaw cleanly
    skin_seamless_body(body_obj)
    assign_const_or_fn_weights(jaw_obj, {"jaw": 1.0})

    # 4. Build soulful Pixar eyes, eyelids + lash-line, 7-plume tuft, ridges, claws, tongue & baby teeth
    mat_eye = create_pixar_eye_texture()
    mat_teal = make_flat_material("mat_eyelid_teal", "#34B3A4", roughness=0.52)
    mat_deep_teal = make_flat_material("mat_deep_teal_accents", "#1D6169", roughness=0.45)
    mat_lash = make_flat_material("mat_eyelash_teal", "#13424A", roughness=0.38)
    mat_mouth = make_flat_material("mat_mouth_inner", "#B9525E", roughness=0.68)
    mat_tongue = make_flat_material("mat_tongue_coral", "#E87D84", roughness=0.48)
    mat_teeth = make_flat_material("mat_baby_teeth", "#FFFBF0", roughness=0.22)

    eye_objs = build_eyes_and_eyelids(mat_eye, mat_teal, mat_lash)
    detail_objs = build_detail_parts(mat_deep_teal, mat_mouth, mat_tongue, mat_teeth)

    # 5. Join all hero parts into one lean skinned mesh (minimal draw calls!)
    all_parts = [body_obj, jaw_obj] + eye_objs + detail_objs
    bpy.ops.object.select_all(action="DESELECT")
    for p in all_parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = body_obj
    bpy.ops.object.join()
    dino_mesh = bpy.context.view_layer.objects.active
    dino_mesh.name = "rex_baby_mesh"
    dino_mesh.data.name = "rex_baby_mesh_data"

    # Guarantee feet flush at Z = 0.0
    min_z = min(v.co.z for v in dino_mesh.data.vertices)
    if abs(min_z) > 1e-6:
        for v in dino_mesh.data.vertices:
            v.co.z -= min_z
        dino_mesh.data.update()

    # 6. Bind to locked 27-bone Armature
    arm_obj = build_armature()
    dino_mesh.parent = arm_obj
    mod = dino_mesh.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj

    # 7. Render EEVEE studio beauty preview in rest pose BEFORE adding NLA tracks!
    render_eevee_studio_shot(
        OUT_PREVIEW,
        cam_pos=Vector((0.32, -0.56, 0.26)),
        target=Vector((0.0, -0.02, 0.215)),
        lens=60.0,
    )
    print(f"Hero EEVEE rest preview rendered: {OUT_PREVIEW}")

    # 8. Build all 21 NLA animation clips & validate contract
    build_all_v1_animations(arm_obj)
    validate_and_report(dino_mesh, arm_obj)

    # 9. Export compact embedded-texture .glb BEFORE evaluating roar preview pose!
    export_glb(OUT_GLB)
    print(f"Exported Hero GLB: {OUT_GLB}")

    # 10. Render mid-roar close-up EEVEE check (frame 15 of trick_rawr) to verify open mouth, tongue & baby teeth!
    for trk in arm_obj.animation_data.nla_tracks:
        trk.mute = trk.name != "trick_rawr"
    bpy.context.scene.frame_set(15)
    bpy.context.view_layer.update()
    render_eevee_studio_shot(
        OUT_ROAR_PREVIEW,
        cam_pos=Vector((0.18, -0.42, 0.31)),
        target=Vector((0.0, -0.04, 0.305)),
        lens=68.0,
    )
    print(f"Hero EEVEE roar preview rendered: {OUT_ROAR_PREVIEW}")


if __name__ == "__main__":
    main()
