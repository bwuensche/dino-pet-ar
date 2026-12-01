"""
Milestone 5 Hero Upgrade — Seamless Pixar-Sculpted Lagoon Teal Baby T-Rex (.glb)
Compliant with docs/ASSET_PIPELINE.md (Three.js WebXR + Godot 4 OpenXR compatible).

Run via:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/scripts/build_rex_baby.py

Key upgrades over v0.1:
- Unified Voxel-Remeshed + Laplacian-Smoothed organic clay body (zero segmented seams!)
- Sculpted recessed eye sockets + curved brow domes + dimpled nostrils
- Separate articulated smiling Lower Jaw + cozy inner mouth/tongue
- High-craft glossy multi-layer Pixar eyes (procedural painted hazel-gold iris + dual catchlights)
- Vectorized numpy-baked 1024x1024 painterly Lagoon Teal PBR BaseColor + Roughness texture
  (airbrushed pale-lemon belly/jaw/tail underside, crisp snout/back/tail stripes, cheek warmth, subtle AO)
- Smooth distance-blended + vertex-group-smoothed skinning onto the exact 27-bone Armature & 17 NLA clips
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
    # 2 cap rings at start, body rings, 2 cap rings at end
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

    # Rounded end caps via overlapping spheres (cleaned up seamlessly by Voxel Remesh!)
    add_sculpt_blob(bm, a, (r0, r0, r0), seg=14, rings=10)
    add_sculpt_blob(bm, b, (r1, r1, r1), seg=14, rings=10)


def apply_voxel_sculpt(obj, voxel_size=0.0040, smooth_iters=6, smooth_factor=0.62, target_tris=10800):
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

    # Compute exact decimate ratio to hit target triangle budget cleanly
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
    # Tapered organic neck bridging chest -> skull seamlessly
    add_sculpt_capsule(bm, (0.0, 0.002, 0.220), (0.0, -0.008, 0.282), 0.048, 0.044)

    # ---- 2. PIXAR OVERSIZED EXPRESSIVE HEAD & PLUMP SNOUT ----
    def cranium_deform(local: Vector, unit: Vector) -> Vector:
        if unit.z < 0:
            local.x *= 1.0 + 0.08 * (-unit.z)
        return local

    add_sculpt_blob(bm, (0.0, -0.006, 0.324), (0.068, 0.064, 0.056), seg=24, rings=16, deform_fn=cranium_deform)

    # Plump rounded upper snout extending forward (-Y) with gentle flat underside for smile
    def snout_deform(local: Vector, unit: Vector) -> Vector:
        if unit.y < 0:
            t = -unit.y
            local.x *= (1.0 - 0.12 * t)
            local.z *= (1.0 - 0.08 * t)
        if unit.z < -0.25:
            local.z *= 0.68
        return local

    add_sculpt_blob(bm, (0.0, -0.062, 0.314), (0.055, 0.064, 0.041), rot=(-0.04, 0.0, 0.0), seg=24, rings=16, deform_fn=snout_deform)

    # Friendly soft twin brow arches + gentle smiling cheeks (joyful Pixar expression, no frown crease!)
    for sign in (1.0, -1.0):
        add_sculpt_blob(bm, (sign * 0.032, -0.032, 0.354), (0.026, 0.028, 0.018), rot=(0.08, sign * 0.06, 0.0))
        add_sculpt_blob(bm, (sign * 0.042, -0.042, 0.300), (0.023, 0.024, 0.018))
    # Smooth forehead bridge between brows so there is zero frown furrow
    add_sculpt_blob(bm, (0.0, -0.034, 0.352), (0.028, 0.026, 0.017))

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
        # Shoulder -> elbow -> wrist
        add_sculpt_capsule(bm, (sign * 0.048, -0.014, 0.212), (sign * 0.062, -0.034, 0.198), 0.0155, 0.0125, seg=12, rings=5)
        add_sculpt_capsule(bm, (sign * 0.062, -0.034, 0.198), (sign * 0.056, -0.060, 0.186), 0.0125, 0.011, seg=12, rings=5)
        # Cute plump two-fingered stubby hand
        add_sculpt_capsule(bm, (sign * 0.058, -0.058, 0.186), (sign * 0.063, -0.072, 0.182), 0.0068, 0.0052, seg=8, rings=3)
        add_sculpt_capsule(bm, (sign * 0.052, -0.058, 0.186), (sign * 0.049, -0.072, 0.182), 0.0068, 0.0052, seg=8, rings=3)

    # ---- 5. CHUBBY HIND LEGS & STURDY 3-TOED FEET ----
    for sign in (1.0, -1.0):
        # Plump rounded thigh flowing out of hips
        add_sculpt_blob(bm, (sign * 0.054, 0.010, 0.112), (0.035, 0.042, 0.050), rot=(-0.14, 0.0, sign * 0.06))
        # Smooth thigh -> knee -> ankle bridge
        add_sculpt_capsule(bm, (sign * 0.054, 0.014, 0.104), (sign * 0.055, 0.022, 0.056), 0.030, 0.021, seg=16, rings=6)
        add_sculpt_capsule(bm, (sign * 0.055, 0.022, 0.056), (sign * 0.055, 0.006, 0.018), 0.021, 0.020, seg=16, rings=6)
        # Wide flat-bottomed foot pad
        add_sculpt_blob(bm, (sign * 0.055, -0.006, 0.016), (0.029, 0.040, 0.018))
        # 3 adorable rounded toes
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

    # Voxel-remesh into ONE seamless organic clay sculpt!
    apply_voxel_sculpt(obj, voxel_size=0.0040, smooth_iters=6, smooth_factor=0.62, target_tris=10800)

    # Sculpt generous recessed Pixar eye sockets, cute nostril dimples, and flush flat soles at Z = 0.0
    eye_centers = [Vector((0.043, -0.060, 0.326)), Vector((-0.043, -0.060, 0.326))]
    nostril_centers = [Vector((0.017, -0.114, 0.320)), Vector((-0.017, -0.114, 0.320))]

    for v in obj.data.vertices:
        p = v.co
        # Smooth generous eye sockets so HUGE glossy Pixar eyes shine completely unobstructed!
        for ec in eye_centers:
            diff = p - ec
            d = diff.length
            if d < 0.030 and p.y < -0.032:
                push = math.exp(-((d / 0.019) ** 2)) * 0.016
                inward = Vector((-math.copysign(0.45, ec.x), 0.88, -0.04)).normalized()
                p += inward * push

        # Cute gentle nostril dimples on upper snout tip
        for nc in nostril_centers:
            d = (p - nc).length
            if d < 0.009:
                push = math.exp(-((d / 0.005) ** 2)) * 0.0035
                p.y += push
                p.z -= push * 0.3

        # Flatten feet soles cleanly onto floor plane
        if p.z < 0.0045:
            p.z = 0.0

    # Ensure exact floor flushness (min_z == 0.0)
    min_z = min(v.co.z for v in obj.data.vertices)
    if abs(min_z) > 1e-6:
        for v in obj.data.vertices:
            v.co.z -= min_z

    obj.data.update()
    return obj


def build_seamless_jaw():
    """Separate sculpted smiling lower jaw + cozy warm coral inner mouth/tongue."""
    mesh = bpy.data.meshes.new("rex_jaw_raw")
    bm = bmesh.new()
    add_sculpt_blob(bm, (0.0, -0.050, 0.282), (0.050, 0.058, 0.022), rot=(0.04, 0.0, 0.0), seg=20, rings=12)
    add_sculpt_blob(bm, (0.0, -0.072, 0.285), (0.041, 0.038, 0.018), seg=18, rings=10)
    bm.to_mesh(mesh)
    bm.free()

    jaw_obj = bpy.data.objects.new("rex_jaw_sculpt", mesh)
    bpy.context.collection.objects.link(jaw_obj)
    apply_voxel_sculpt(jaw_obj, voxel_size=0.0045, smooth_iters=4, smooth_factor=0.55, target_tris=1100)

    # Gently scoop top of lower jaw so mouth interior looks natural when open
    for v in jaw_obj.data.vertices:
        if v.co.z > 0.292 and v.co.y < -0.032:
            v.co.z -= (v.co.z - 0.292) * 0.45
    jaw_obj.data.update()
    return jaw_obj


def build_detail_parts(mat_deep_teal, mat_mouth):
    """Builds sculpted dorsal ridges, fluffy tousled head tuft, rounded claws, and cozy pink tongue."""
    detail_objs = []

    def make_detail(name, blobs, mat, bone_weights):
        mesh = bpy.data.meshes.new(name)
        bm = bmesh.new()
        for c, r, rot in blobs:
            add_sculpt_blob(bm, c, r, rot=rot, seg=12, rings=8)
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

    # Cozy coral inner tongue (moves with jaw)
    make_detail(
        "rex_tongue",
        [((0.0, -0.056, 0.291), (0.033, 0.042, 0.010), (0.0, 0.0, 0.0))],
        mat_mouth,
        {"jaw": 1.0},
    )

    # Fluffy tousled deep-teal head tuft (5 jaunty feather-plumes matching turnaround!)
    tuft_blobs = [
        ((0.0, -0.014, 0.386), (0.008, 0.020, 0.019), (0.40, 0.0, 0.0)),
        ((0.010, -0.005, 0.383), (0.007, 0.018, 0.016), (0.48, 0.28, -0.25)),
        ((-0.010, -0.006, 0.382), (0.007, 0.017, 0.015), (0.45, -0.28, 0.25)),
        ((0.002, 0.009, 0.380), (0.008, 0.018, 0.015), (0.72, 0.08, 0.0)),
        ((-0.005, 0.014, 0.376), (0.006, 0.015, 0.012), (0.85, -0.15, 0.12)),
    ]
    make_detail("rex_tuft", tuft_blobs, mat_deep_teal, {"head": 1.0})

    # 8 smooth rounded deep-teal dorsal ridges along head, spine & tail
    ridge_specs = [
        ((0.0, 0.052, 0.340), (0.010, 0.015, 0.018), (0.28, 0.0, 0.0), {"head": 1.0}),
        ((0.0, 0.055, 0.302), (0.010, 0.014, 0.016), (0.12, 0.0, 0.0), {"head": 0.85, "neck": 0.15}),
        ((0.0, 0.045, 0.262), (0.009, 0.013, 0.014), (0.0, 0.0, 0.0), {"neck": 0.7, "chest": 0.3}),
        ((0.0, 0.066, 0.226), (0.009, 0.013, 0.013), (-0.25, 0.0, 0.0), {"chest": 0.7, "spine": 0.3}),
        ((0.0, 0.082, 0.192), (0.009, 0.012, 0.012), (-0.35, 0.0, 0.0), {"spine": 1.0}),
        ((0.0, 0.092, 0.160), (0.008, 0.011, 0.011), (-0.42, 0.0, 0.0), {"hips": 0.6, "tail_01": 0.4}),
        ((0.0, 0.120, 0.148), (0.007, 0.010, 0.010), (0.12, 0.0, 0.0), {"tail_01": 0.7, "tail_02": 0.3}),
        ((0.0, 0.154, 0.155), (0.006, 0.009, 0.009), (0.48, 0.0, 0.0), {"tail_02": 0.8, "tail_03": 0.2}),
        ((0.0, 0.184, 0.178), (0.005, 0.008, 0.008), (0.85, 0.0, 0.0), {"tail_03": 1.0}),
    ]
    for idx, (c, r, rot, w) in enumerate(ridge_specs):
        make_detail(f"rex_ridge_{idx}", [(c, r, rot)], mat_deep_teal, w)

    # 6 cute rounded dark-teal toe claws sitting flush at Z >= 0.001
    for side, sign in [("L", 1.0), ("R", -1.0)]:
        claw_blobs = []
        for tx, ty, yaw in ((-0.017, -0.044, 0.25), (0.0, -0.050, 0.0), (0.017, -0.044, -0.25)):
            claw_blobs.append(((sign * 0.055 + tx, ty, 0.0085), (0.0058, 0.0088, 0.0072), (0.15, 0.0, yaw)))
        make_detail(f"rex_claws_{side}", claw_blobs, mat_deep_teal, {f"foot_{side}": 1.0})

    return detail_objs


def create_pixar_eye_texture():
    """Generates a lush 256x256 glossy Pixar hazel-gold iris PNG with radial fibers & dual catchlights."""
    size = 256
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    # UV mapping: center of iris at (u=0.5, v=0.5) where front of eyeball faces
    u = xx / (size - 1)
    v = yy / (size - 1)
    dx = (u - 0.5) * 2.0
    dy = (v - 0.5) * 2.0
    r = np.sqrt(dx * dx + dy * dy)
    ang = np.arctan2(dy, dx)

    # Warm porcelain sclera base
    rgb = np.zeros((size, size, 3), dtype=np.float32)
    rgb[:, :, 0] = 0.98
    rgb[:, :, 1] = 0.97
    rgb[:, :, 2] = 0.94

    # Subtle soft sclera shadow around iris rim
    rim_shadow = np.exp(-(((r - 0.56) / 0.08) ** 2)) * 0.10
    rgb -= rim_shadow[:, :, None]

    # Rich dark-chestnut limbal ring (r in 0.43..0.54)
    iris_mask = np.clip((0.53 - r) / 0.025, 0.0, 1.0)
    limbal = np.clip((r - 0.42) / 0.09, 0.0, 1.0)

    # Luminous warm hazel-gold radial fibers!
    fibers = 0.5 + 0.5 * np.sin(ang * 24.0 + np.sin(ang * 7.0) * 1.4)
    gold_grad = np.clip(1.0 - (r / 0.52), 0.0, 1.0)
    # Warm lower honey crescent glow (classic Pixar lit-eye bounce!)
    lower_glow = np.clip((-dy - 0.05) * 1.4, 0.0, 1.0) * (1.0 - limbal * 0.6)

    iris_r = 0.72 + 0.22 * gold_grad + 0.06 * fibers + 0.14 * lower_glow - 0.42 * limbal
    iris_g = 0.44 + 0.24 * gold_grad + 0.05 * fibers + 0.14 * lower_glow - 0.30 * limbal
    iris_b = 0.09 + 0.08 * gold_grad + 0.04 * lower_glow - 0.06 * limbal

    rgb[:, :, 0] = rgb[:, :, 0] * (1 - iris_mask) + np.clip(iris_r, 0, 1) * iris_mask
    rgb[:, :, 1] = rgb[:, :, 1] * (1 - iris_mask) + np.clip(iris_g, 0, 1) * iris_mask
    rgb[:, :, 2] = rgb[:, :, 2] * (1 - iris_mask) + np.clip(iris_b, 0, 1) * iris_mask

    # Deep velvety pupil (r < 0.27)
    pupil_mask = np.clip((0.28 - r) / 0.022, 0.0, 1.0)
    rgb[:, :, 0] = rgb[:, :, 0] * (1 - pupil_mask) + 0.06 * pupil_mask
    rgb[:, :, 1] = rgb[:, :, 1] * (1 - pupil_mask) + 0.045 * pupil_mask
    rgb[:, :, 2] = rgb[:, :, 2] * (1 - pupil_mask) + 0.04 * pupil_mask

    # Crisp dual Pixar specular catchlights!
    c1 = np.clip((0.105 - np.sqrt((dx + 0.16) ** 2 + (dy - 0.18) ** 2)) / 0.018, 0.0, 1.0)
    c2 = np.clip((0.045 - np.sqrt((dx - 0.15) ** 2 + (dy + 0.15) ** 2)) / 0.015, 0.0, 1.0) * 0.78
    catch = np.clip(c1 + c2, 0.0, 1.0)
    rgb = rgb * (1.0 - catch[:, :, None]) + 1.0 * catch[:, :, None]

    # Convert sRGB iris colors -> linear floats for Blender's image buffer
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
    bsdf.inputs["Roughness"].default_value = 0.04
    tex_node = nt.nodes.new("ShaderNodeTexImage")
    tex_node.image = img
    nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def build_eyes_and_eyelids(mat_eye, mat_teal):
    objs = []
    for side, sign in [("L", 1.0), ("R", -1.0)]:
        eye_center = Vector((sign * 0.043, -0.060, 0.326))
        eye_fwd = Vector((sign * 0.42, -0.90, 0.04)).normalized()
        rot_m = eye_fwd.to_track_quat("-Y", "Z").to_matrix()

        # Huge glossy Pixar eyeball with planar front-projected UVs centered on iris!
        e_mesh = bpy.data.meshes.new(f"rex_eyeball_{side}")
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=22, v_segments=16, radius=1.0)
        uv_layer = bm.loops.layers.uv.new("UVMap")

        for v in bm.verts:
            unit = v.co.copy()
            scaled = Vector((unit.x * 0.0205, unit.y * 0.0205, unit.z * 0.0215))
            v.co = (rot_m @ scaled) + eye_center

        # Assign planar iris UVs in eyeball's local front (-Y) frame
        inv_rot = rot_m.inverted()
        for f in bm.faces:
            f.smooth = True
            for loop in f.loops:
                local = inv_rot @ (loop.vert.co - eye_center)
                local_n = local.normalized()
                if local_n.y < 0.0:
                    u = 0.5 + local_n.x * 0.50
                    v_coord = 0.5 + local_n.z * 0.50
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

        # True hollow curved upper-hemisphere eyelid shell (zero clipping disk!)
        l_mesh = bpy.data.meshes.new(f"rex_eyelid_{side}")
        l_bm = bmesh.new()
        bmesh.ops.create_uvsphere(l_bm, u_segments=20, v_segments=14, radius=1.0)
        # Keep ONLY the upper curved dome (z >= 0.08) so open eyelid frames eye smoothly like Pixar!
        remove_verts = [v for v in l_bm.verts if v.co.z < 0.08]
        bmesh.ops.delete(l_bm, geom=remove_verts, context="VERTS")
        # Tilt BACKWARD (-X moves +Z toward +Y) so open eyelid tucks cleanly into upper brow!
        lid_rot = Euler((-0.95, 0.0, 0.0), "XYZ").to_matrix()
        for v in l_bm.verts:
            scaled = Vector((v.co.x * 0.0216, v.co.y * 0.0216, v.co.z * 0.0224))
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

    return objs


def eval_painterly_skin_color(px, py, pz, nx, ny, nz):
    """
    Vectorized 3D world-space painterly Lagoon Teal shader matching rex_baby_turnaround.png!
    Returns (sRGB R, G, B, Roughness) arrays in [0, 1].
    """
    # Subtle multi-frequency painterly watercolor micro-variation
    mottle = (
        0.5 * np.sin(px * 48.0 + py * 36.0) * np.cos(pz * 42.0)
        + 0.35 * np.sin(px * 95.0 - pz * 88.0 + py * 55.0)
    ) * 0.035

    # Rich vibrant Lagoon Teal (#34B3A4 -> #58D0C0 top mint) calibrated for sRGB PNG encoding!
    up_light = np.clip(nz * 0.5 + 0.5, 0.0, 1.0)
    r = 0.14 + 0.14 * up_light + mottle
    g = 0.62 + 0.18 * up_light + mottle * 1.1
    b = 0.56 + 0.16 * up_light + mottle * 0.9

    # ---- 1. AIRBRUSHED PALE-LEMON BELLY, THROAT, LOWER JAW & TAIL UNDERSIDE (#F3EB8C) ----
    belly_x_limit = 0.044 + 0.014 * np.exp(-(((pz - 0.165) / 0.055) ** 2))
    belly_x_mask = np.clip((belly_x_limit - np.abs(px)) / 0.015, 0.0, 1.0)
    belly_y_mask = np.clip((-py - 0.005) / 0.024, 0.0, 1.0) * np.clip((-ny + 0.10) / 0.45, 0.0, 1.0)
    belly_z_mask = np.clip((pz - 0.085) / 0.020, 0.0, 1.0) * np.clip((0.282 - pz) / 0.022, 0.0, 1.0)
    belly_mask = belly_x_mask * belly_y_mask * belly_z_mask

    jaw_mask = (
        np.clip((0.296 - pz) / 0.012, 0.0, 1.0)
        * np.clip((pz - 0.256) / 0.012, 0.0, 1.0)
        * np.clip((-py - 0.015) / 0.020, 0.0, 1.0)
        * np.clip((0.056 - np.abs(px)) / 0.015, 0.0, 1.0)
    )

    tail_under = (
        np.clip((py - 0.042) / 0.030, 0.0, 1.0)
        * np.clip((-nz - 0.10) / 0.40, 0.0, 1.0)
        * np.clip((0.038 - np.abs(px)) / 0.014, 0.0, 1.0)
        * np.clip((0.22 - pz) / 0.04, 0.0, 1.0)
    )

    cream_mask = np.clip(np.maximum(np.maximum(belly_mask, jaw_mask), tail_under), 0.0, 1.0)
    cream_r = 0.95 + mottle * 0.4
    cream_g = 0.91 + mottle * 0.4
    cream_b = 0.52 + mottle * 0.3
    r = r * (1.0 - cream_mask) + cream_r * cream_mask
    g = g * (1.0 - cream_mask) + cream_g * cream_mask
    b = b * (1.0 - cream_mask) + cream_b * cream_mask

    # ---- 2. CRISP PAINTERLY DEEP-TEAL STRIPES (#1B5E66) ON SNOUT, BACK & TAIL ----
    s1 = np.exp(-(((py + 0.090) / 0.008) ** 2)) * np.clip((0.028 - np.abs(px)) / 0.007, 0.0, 1.0)
    s2 = np.exp(-(((py + 0.065) / 0.009) ** 2)) * np.clip((0.035 - np.abs(px)) / 0.007, 0.0, 1.0)
    snout_stripes = np.clip(s1 + s2, 0.0, 1.0) * np.clip((pz - 0.332) / 0.010, 0.0, 1.0) * np.clip(nz / 0.35, 0.0, 1.0)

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
    n_left = np.exp(-(((px - 0.017) ** 2 + (py + 0.114) ** 2 + (pz - 0.320) ** 2) / (0.0068 ** 2)))
    n_right = np.exp(-(((px + 0.017) ** 2 + (py + 0.114) ** 2 + (pz - 0.320) ** 2) / (0.0068 ** 2)))
    nostril_mask = np.clip((n_left + n_right) * 1.25, 0.0, 1.0)

    deep_mask = np.clip(np.maximum(np.maximum(snout_stripes, back_stripes), nostril_mask), 0.0, 1.0)
    r = r * (1.0 - deep_mask) + 0.08 * deep_mask
    g = g * (1.0 - deep_mask) + 0.34 * deep_mask
    b = b * (1.0 - deep_mask) + 0.38 * deep_mask

    # ---- 3. SOFT PIXAR CHEEK WARMTH & SUBTLE CAVITY AO ----
    # Gentle sunlit mint highlight on cheeks & nose bridge
    cheek_l = np.exp(-(((px - 0.044) ** 2 + (py + 0.048) ** 2 + (pz - 0.304) ** 2) / (0.022 ** 2)))
    cheek_r = np.exp(-(((px + 0.044) ** 2 + (py + 0.048) ** 2 + (pz - 0.304) ** 2) / (0.022 ** 2)))
    cheek_glow = np.clip(cheek_l + cheek_r, 0.0, 1.0) * 0.10
    r += cheek_glow * 0.9
    g += cheek_glow * 1.1
    b += cheek_glow * 0.8

    # Subtle ambient occlusion darkening in under-chin & eye sockets for rich 3D depth!
    eye_l_ao = np.exp(-(((px - 0.039) ** 2 + (py + 0.056) ** 2 + (pz - 0.328) ** 2) / (0.024 ** 2)))
    eye_r_ao = np.exp(-(((px + 0.039) ** 2 + (py + 0.056) ** 2 + (pz - 0.328) ** 2) / (0.024 ** 2)))
    ao = 1.0 - np.clip(eye_l_ao + eye_r_ao, 0.0, 1.0) * 0.18
    r *= ao
    g *= ao
    b *= ao

    # Soft matte tactile Pixar skin roughness (0.52..0.64)
    rough = 0.54 + 0.07 * cream_mask - 0.05 * deep_mask + mottle * 0.4
    return np.clip(r, 0.0, 1.0), np.clip(g, 0.0, 1.0), np.clip(b, 0.0, 1.0), np.clip(rough, 0.35, 0.85)


def unwrap_and_bake_painterly_texture(skin_objs, tex_size=1024):
    """
    UV-unwraps the seamless body + jaw together and rasterizes a 1024x1024 painterly
    Lagoon Teal BaseColor PNG + Roughness PNG in vectorized numpy (< 1s, zero Cycles needed!).
    """
    # Smart UV Project across body + jaw cleanly
    bpy.ops.object.select_all(action="DESELECT")
    for o in skin_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = skin_objs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.015)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Rasterize world-space (x,y,z) and normals across UV triangles into 1024x1024 buffers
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

    # Evaluate painterly shader across all painted pixels
    r, g, b, rough = eval_painterly_skin_color(
        pos_buf[:, :, 0],
        pos_buf[:, :, 1],
        pos_buf[:, :, 2],
        nrm_buf[:, :, 0],
        nrm_buf[:, :, 1],
        nrm_buf[:, :, 2],
    )

    # Convert sRGB painterly colors -> linear floats for Blender image buffer (glTF saves back to sRGB PNG!)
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

    rough_rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    rough_rgba[:, :, 0] = rough
    rough_rgba[:, :, 1] = rough
    rough_rgba[:, :, 2] = rough
    rough_rgba[unpainted, :3] = 0.56

    # 3-pass UV island margin dilation bleed so mipmapping never shows dark seams!
    cur_mask = mask_buf.copy()
    for _ in range(3):
        dilated_c = color_rgba.copy()
        dilated_r = rough_rgba.copy()
        new_mask = cur_mask.copy()
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            shifted_m = np.roll(cur_mask, shift=(dy, dx), axis=(0, 1))
            fill = (~new_mask) & shifted_m
            if np.any(fill):
                dilated_c[fill] = np.roll(color_rgba, shift=(dy, dx), axis=(0, 1))[fill]
                dilated_r[fill] = np.roll(rough_rgba, shift=(dy, dx), axis=(0, 1))[fill]
                new_mask[fill] = True
        color_rgba = dilated_c
        rough_rgba = dilated_r
        cur_mask = new_mask

    # Pack images cleanly into Blender (exported directly inside .glb!)
    col_img = bpy.data.images.new("rex_hero_basecolor", width=tex_size, height=tex_size, alpha=True)
    col_img.pixels.foreach_set(color_rgba.ravel())
    col_img.pack()

    rgh_img = bpy.data.images.new("rex_hero_roughness", width=tex_size, height=tex_size, alpha=False)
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

        # 2. Stubby arms (lateral chest protrusion: ax > 0.046, y < -0.008, z in 0.168..0.228)
        if ax > 0.046 and y < -0.008 and 0.168 <= z <= 0.228:
            t_fore = smoothstep(-0.036, -0.056, y)
            t_sh = smoothstep(0.045, 0.056, ax)
            return {
                f"forearm_{side}": t_fore * t_sh,
                f"arm_{side}": (1.0 - t_fore) * t_sh,
                "chest": 1.0 - t_sh,
            }

        # 3. Hind legs & feet (below hips z < 0.138 and lateral/front of tail)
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

        # 4. Curved tail (y > 0.058, z < 0.235)
        if y > 0.058 and z < 0.235:
            w_hips = 1.0 - smoothstep(0.056, 0.092, y)
            w1 = smoothstep(0.052, 0.088, y) * (1.0 - smoothstep(0.126, 0.162, y))
            w2 = smoothstep(0.116, 0.152, y) * (1.0 - smoothstep(0.172, 0.202, y))
            w3 = smoothstep(0.165, 0.195, y)
            return {"hips": w_hips, "tail_01": w1, "tail_02": w2, "tail_03": w3}

        # 5. Main spine chain: hips -> spine -> chest -> neck -> head
        w_hips = 1.0 - smoothstep(0.125, 0.168, z)
        w_spine = smoothstep(0.120, 0.162, z) * (1.0 - smoothstep(0.190, 0.228, z))
        w_chest = smoothstep(0.182, 0.220, z) * (1.0 - smoothstep(0.242, 0.268, z))
        w_neck = smoothstep(0.235, 0.265, z) * (1.0 - smoothstep(0.272, 0.290, z))
        w_head = smoothstep(0.270, 0.290, z)
        return {"hips": w_hips, "spine": w_spine, "chest": w_chest, "neck": w_neck, "head": w_head}

    assign_const_or_fn_weights(body_obj, body_weight_fn)

    # Smooth vertex weights natively in Blender for creamy Pixar joint deformation!
    bpy.ops.object.select_all(action="DESELECT")
    body_obj.select_set(True)
    bpy.context.view_layer.objects.active = body_obj
    bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
    bpy.ops.object.vertex_group_smooth(group_select_mode="ALL", factor=0.5, repeat=4)
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    bpy.ops.object.mode_set(mode="OBJECT")


def render_eevee_hero_preview(filepath: str):
    """Renders a clean studio EEVEE beauty preview so we can verify textures, glossy eyes & sculpt!"""
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 900
    scene.render.resolution_y = 900
    scene.render.film_transparent = False

    world = bpy.data.worlds.new("HeroPreviewWorld")
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.86, 0.85, 0.82, 1.0)
        bg.inputs["Strength"].default_value = 0.85
    scene.world = world

    # Soft 3-point Pixar studio lighting
    lights = []
    for lname, loc, energy, color in [
        ("KeyLight", (0.7, -1.1, 0.9), 42.0, (1.0, 0.96, 0.90)),
        ("FillLight", (-0.9, -0.7, 0.5), 18.0, (0.88, 0.96, 1.0)),
        ("RimLight", (0.0, 0.9, 0.7), 22.0, (0.85, 1.0, 0.98)),
    ]:
        ldata = bpy.data.lights.new(lname, type="AREA")
        ldata.energy = energy
        ldata.color = color
        ldata.size = 0.8
        lobj = bpy.data.objects.new(lname, ldata)
        bpy.context.collection.objects.link(lobj)
        lobj.location = loc
        direction = Vector((0.0, 0.0, 0.20)) - Vector(loc)
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        lights.append((lobj, ldata))

    cam_data = bpy.data.cameras.new("HeroPreviewCam")
    cam_obj = bpy.data.objects.new("HeroPreviewCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    cam_pos = Vector((0.40, -0.60, 0.23))
    target = Vector((0.0, -0.01, 0.205))
    cam_obj.location = cam_pos
    cam_obj.rotation_euler = (target - cam_pos).to_track_quat("-Z", "Y").to_euler()
    cam_data.lens = 58

    scene.render.filepath = filepath
    bpy.ops.render.render(write_still=True)

    # Clean up temporary preview rig so exported .glb contains ONLY dino + armature!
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

    # 2. Unwrap & bake 1024x1024 painterly Lagoon Teal PBR BaseColor + Roughness textures
    unwrap_and_bake_painterly_texture([body_obj, jaw_obj], tex_size=1024)

    # 3. Skin seamless body & jaw cleanly
    skin_seamless_body(body_obj)
    assign_const_or_fn_weights(jaw_obj, {"jaw": 1.0})

    # 4. Build glossy multi-layer Pixar eyes, sleek eyelids, fluffy tuft, dorsal ridges & claws
    mat_eye = create_pixar_eye_texture()
    mat_teal = make_flat_material("mat_eyelid_teal", "#34B3A4", roughness=0.55)
    mat_deep_teal = make_flat_material("mat_deep_teal_accents", "#1D6169", roughness=0.46)
    mat_mouth = make_flat_material("mat_mouth_inner", "#CE6D72", roughness=0.64)

    eye_objs = build_eyes_and_eyelids(mat_eye, mat_teal)
    detail_objs = build_detail_parts(mat_deep_teal, mat_mouth)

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
    render_eevee_hero_preview(OUT_PREVIEW)
    print(f"Hero EEVEE preview rendered: {OUT_PREVIEW}")

    # 8. Build all 17 v1 NLA animation clips & validate contract
    build_all_v1_animations(arm_obj)
    validate_and_report(dino_mesh, arm_obj)

    # 9. Export compact embedded-texture .glb
    export_glb(OUT_GLB)
    print(f"Exported Hero GLB: {OUT_GLB}")


if __name__ == "__main__":
    main()
