"""
Photorealistic Mini Pterodactyl (ptero_mini) — Studio-Grade High-to-Low Cycles PBR Sculpt,
Cambered Non-Clipping Wing Membranes, Lateral Reptilian Eyelids & 3-Morph Rig (.glb).
Compliant with docs/ASSET_PIPELINE.md and .agents/skills/studio-3d-asset-workflow/SKILL.md
(Three.js WebXR + Meta Quest 3 + Godot 4 OpenXR compatible).

Run via:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/scripts/build_ptero_mini.py
"""

import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from glb_ktx2_strip import strip_ktx2_fallback_images  # noqa: E402
from ptero_animations import (  # noqa: E402
    EYE_CENTER_L,
    EYE_CENTER_R,
    EYE_LOOK_L,
    EYE_LOOK_R,
    REQUIRED_CLIPS,
    REQUIRED_SOCKETS,
    _folded_wings,
    build_all_ptero_animations,
    build_armature,
)

REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_GLB = os.path.join(REPO_ROOT, "public", "assets", "models", "ptero_mini.glb")
OUT_PREVIEW_PERCH = os.path.join(REPO_ROOT, "blender", "work", "ptero_mini_perch_preview.png")
OUT_PREVIEW_FLY = os.path.join(REPO_ROOT, "blender", "work", "ptero_mini_fly_preview.png")
OUT_PREVIEW_HEAD = os.path.join(REPO_ROOT, "blender", "work", "ptero_mini_head_preview.png")
OUT_PREVIEW_WING = os.path.join(REPO_ROOT, "blender", "work", "ptero_mini_wing_closeup.png")


def srgb_to_linear(c: float) -> float:
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def arr_srgb_to_lin(arr: np.ndarray) -> np.ndarray:
    a = np.clip(arr, 0.0, 1.0)
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def hex_rgba(hex_str: str, alpha: float = 1.0):
    h = hex_str.lstrip("#")
    return (
        srgb_to_linear(int(h[0:2], 16) / 255.0),
        srgb_to_linear(int(h[2:4], 16) / 255.0),
        srgb_to_linear(int(h[4:6], 16) / 255.0),
        alpha,
    )


def make_flat_material(name: str, color_hex: str, roughness: float = 0.50, metallic: float = 0.0):
    mat = bpy.data.materials.new(name=name)
    rgba = hex_rgba(color_hex)
    mat.diffuse_color = rgba
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    return mat


def get_or_create_gltf_orm_group():
    ng = bpy.data.node_groups.get("glTF Material Output")
    if ng is None:
        ng = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        ng.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    return ng


def wire_packed_orm(nt, bsdf, orm_img):
    """Wires packed ORM (R=AO, G=Roughness, B=Metallic) for glTF 2.0 + Three.js + Godot 4."""
    orm_tex = nt.nodes.new("ShaderNodeTexImage")
    orm_tex.image = orm_img
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(orm_tex.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

    gltf_out = nt.nodes.new("ShaderNodeGroup")
    gltf_out.node_tree = get_or_create_gltf_orm_group()
    nt.links.new(sep.outputs["Red"], gltf_out.inputs["Occlusion"])


def smoothstep_scalar(e0: float, e1: float, x: float) -> float:
    if e1 == e0:
        return 0.0
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


def smoothstep_np(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def clean_mesh_geometry(obj):
    """Removes degenerate zero-area faces & loose verts so QA telemetry stays 100% spotless."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.dissolve_degenerate(bm, dist=2e-5, edges=bm.edges)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    loose = [v for v in bm.verts if len(v.link_faces) == 0]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.normal_update()
    bm.to_mesh(obj.data)
    bm.free()
    for p in obj.data.polygons:
        p.use_smooth = True
    obj.data.update()


def add_sculpt_blob(bm, center, radii, rot=(0.0, 0.0, 0.0), seg=18, rings=12, deform_fn=None):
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
    vmap = [bm.verts.new(v.co) for v in tmp.verts]
    for f in tmp.faces:
        bm.faces.new([vmap[v.index] for v in f.verts])
    tmp.free()


def add_sculpt_capsule(bm, p0, p1, r0, r1, seg=14, rings=8, scale_xy=(1.0, 1.0), cap_seg=10, cap_rings=6):
    a = Vector(p0)
    b = Vector(p1)
    axis = b - a
    length = axis.length
    if length < 1e-5:
        add_sculpt_blob(bm, a, (r0, r0, r0), seg=max(6, cap_seg), rings=max(4, cap_rings))
        return
    z_dir = axis.normalized()
    up_ref = Vector((0, 0, 1)) if abs(z_dir.z) < 0.92 else Vector((1, 0, 0))
    x_dir = up_ref.cross(z_dir).normalized()
    y_dir = z_dir.cross(x_dir).normalized()

    sx, sy = scale_xy
    ring_verts = []
    for i in range(rings + 1):
        t = i / rings
        center = a.lerp(b, t)
        rad = r0 * (1.0 - t) + r1 * t
        ring = []
        for j in range(seg):
            ang = (j / seg) * 2.0 * math.pi
            pt = center + (x_dir * (math.cos(ang) * sx) + y_dir * (math.sin(ang) * sy)) * rad
            ring.append(bm.verts.new(pt))
        ring_verts.append(ring)

    for i in range(rings):
        for j in range(seg):
            jn = (j + 1) % seg
            bm.faces.new((ring_verts[i][j], ring_verts[i][jn], ring_verts[i + 1][jn], ring_verts[i + 1][j]))

    if cap_seg > 0:
        add_sculpt_blob(bm, a, (r0 * sx, r0 * sy, r0), seg=cap_seg, rings=cap_rings)
        add_sculpt_blob(bm, b, (r1 * sx, r1 * sy, r1), seg=cap_seg, rings=cap_rings)


def create_mesh_object(name: str, bm):
    me = bpy.data.meshes.new(name + "_data")
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    return obj


def voxel_remesh_high(obj, voxel_size=0.0017, smooth_iters=5, smooth_factor=0.48):
    """Creates the high-resolution clay sculpt preserved for Stage 4 Cycles High-to-Low baking."""
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    remesh = obj.modifiers.new(name="VoxelRemesh", type="REMESH")
    remesh.mode = "VOXEL"
    remesh.voxel_size = voxel_size
    remesh.use_smooth_shade = True
    bpy.ops.object.modifier_apply(modifier=remesh.name)

    sm = obj.modifiers.new(name="Smooth", type="SMOOTH")
    sm.factor = smooth_factor
    sm.iterations = smooth_iters
    bpy.ops.object.modifier_apply(modifier=sm.name)

    for p in obj.data.polygons:
        p.use_smooth = True


def retopo_low_from_high(high_obj, low_name: str, target_tris: int):
    """Duplicates high-res sculpt and decimates cleanly to low-poly runtime cage while preserving high_obj for baking."""
    low_obj = high_obj.copy()
    low_obj.data = high_obj.data.copy()
    low_obj.name = low_name
    bpy.context.collection.objects.link(low_obj)

    bpy.ops.object.select_all(action="DESELECT")
    low_obj.select_set(True)
    bpy.context.view_layer.objects.active = low_obj

    cur_tris = sum(len(p.vertices) - 2 for p in low_obj.data.polygons)
    if cur_tris > target_tris:
        dec = low_obj.modifiers.new(name="Decimate", type="DECIMATE")
        dec.ratio = max(0.03, target_tris / float(cur_tris))
        bpy.ops.object.modifier_apply(modifier=dec.name)

    clean_mesh_geometry(low_obj)
    return low_obj


# ==============================================================================
# 1. STAGE 2 — HIGH-RES WILDLIFE SCULPT (STREAMLINED CHEST, BLADE CREST, RAZOR BEAK)
# ==============================================================================
def build_ptero_body_high_and_low():
    bm = bmesh.new()

    # ---- Streamlined Keeled Avian-Reptile Torso (No Bulging Shoulder Balls!) ----
    add_sculpt_capsule(bm, (0.0, -0.022, 0.162), (0.0, 0.034, 0.088), 0.0275, 0.0185, scale_xy=(0.98, 0.96))
    # Sculpted avian pectoralis keel tapering smoothly from chest into lower neck ruff
    add_sculpt_blob(bm, (0.0, -0.016, 0.146), (0.0265, 0.032, 0.038), rot=(math.radians(30), 0, 0), seg=22, rings=16)
    add_sculpt_blob(bm, (0.0, -0.031, 0.148), (0.0205, 0.020, 0.029), rot=(math.radians(22), 0, 0), seg=18, rings=12)
    add_sculpt_blob(bm, (0.0, 0.016, 0.104), (0.022, 0.025, 0.027), rot=(math.radians(26), 0, 0), seg=20, rings=14)
    # Soft pycnofiber-fluffed chest-to-neck transition collar
    add_sculpt_blob(bm, (0.0, -0.030, 0.172), (0.0185, 0.020, 0.018), rot=(math.radians(15), 0, 0), seg=18, rings=12)

    # Compact aerodynamic tail
    add_sculpt_capsule(bm, (0.0, 0.042, 0.086), (0.0, 0.086, 0.078), 0.0138, 0.0072)
    add_sculpt_capsule(bm, (0.0, 0.086, 0.078), (0.0, 0.120, 0.074), 0.0072, 0.0026)

    # ---- Sleek S-Curved Pycnofiber Neck ----
    add_sculpt_capsule(bm, (0.0, -0.026, 0.168), (0.0, -0.044, 0.195), 0.0185, 0.0145, scale_xy=(0.90, 1.08))
    add_sculpt_capsule(bm, (0.0, -0.044, 0.195), (0.0, -0.056, 0.218), 0.0145, 0.0145, scale_xy=(0.90, 1.06))
    # Subtle throat pouch contour under jaw hinge
    add_sculpt_blob(bm, (0.0, -0.062, 0.206), (0.0110, 0.016, 0.011))

    # ---- Streamlined Cranium & Deep-Set Predatory Orbital Ridges ----
    add_sculpt_blob(bm, (0.0, -0.069, 0.222), (0.0182, 0.029, 0.0192), rot=(math.radians(-6), 0, 0), seg=24, rings=16)
    for s in (1.0, -1.0):
        # Sharp overhanging raptorial supraorbital brow ridge (hides resting eyelid cleanly!)
        add_sculpt_capsule(bm, (s * 0.0155, -0.064, 0.2325), (s * 0.0140, -0.088, 0.2295), 0.0054, 0.0044)
        # Sculpted malar cheek rim cradling the lower eyeball
        add_sculpt_capsule(bm, (s * 0.0155, -0.066, 0.2145), (s * 0.0132, -0.086, 0.2155), 0.0044, 0.0038)
        # Subtle temporal/occipital muscle ridge
        add_sculpt_capsule(bm, (s * 0.012, -0.062, 0.224), (s * 0.008, -0.048, 0.226), 0.0055, 0.0040)

    # ---- Laterally-Compressed Swept Blade Cranial Crest (Matching Concept Turnaround!) ----
    crest_pts = [
        ((0.0, -0.088, 0.231), 0.0088, 0.0125),
        ((0.0, -0.066, 0.242), 0.0076, 0.0135),
        ((0.0, -0.044, 0.254), 0.0062, 0.0128),
        ((0.0, -0.022, 0.267), 0.0048, 0.0112),
        ((0.0, -0.002, 0.279), 0.0034, 0.0088),
        ((0.0, 0.012, 0.289), 0.0020, 0.0052),
    ]
    for idx in range(len(crest_pts) - 1):
        p0, rx0, rz0 = crest_pts[idx]
        p1, rx1, rz1 = crest_pts[idx + 1]
        add_sculpt_capsule(bm, p0, p1, rz0, rz1, seg=14, rings=6, scale_xy=(rx0 / rz0, 1.10))
    # Crisp ventral keel under crest transitioning cleanly into occiput
    add_sculpt_capsule(bm, (0.0, -0.056, 0.228), (0.0, 0.004, 0.276), 0.0068, 0.0026, scale_xy=(0.55, 1.25))

    # ---- Razor-Clean Tapered Upper Beak (Slightly Longer & Sharper Raptorial Silhouette!) ----
    beak_steps = [
        (-0.074, 0.219, 0.0148, 0.0128),
        (-0.100, 0.2172, 0.0120, 0.0106),
        (-0.126, 0.2152, 0.0092, 0.0084),
        (-0.152, 0.2130, 0.0064, 0.0062),
        (-0.174, 0.2108, 0.0040, 0.0042),
        (-0.194, 0.2088, 0.0018, 0.0020),
    ]
    for i in range(len(beak_steps) - 1):
        y0, z0, rx0, rz0 = beak_steps[i]
        y1, z1, rx1, rz1 = beak_steps[i + 1]
        add_sculpt_capsule(
            bm,
            (0.0, y0, z0),
            (0.0, y1, z1),
            rz0,
            rz1,
            seg=14,
            rings=6,
            scale_xy=(rx0 / rz0, 1.0),
        )
    # Crisp dorsal culmen ridge sweeping continuously from tip to brow/crest
    add_sculpt_capsule(bm, (0.0, -0.190, 0.2102), (0.0, -0.076, 0.2312), 0.0018, 0.0070, scale_xy=(0.52, 1.08))

    # ---- Streamlined Anatomical Wing Spars (Deltoid -> Humerus -> Forearm/Metacarpus -> Carpal Knuckle -> 4th Finger) ----
    for s in (1.0, -1.0):
        # Tapered deltoid bridge from chest into lateral humerus (|x|=0.030 pivot!)
        add_sculpt_capsule(bm, (s * 0.020, -0.020, 0.158), (s * 0.044, -0.019, 0.161), 0.0155, 0.0118, scale_xy=(0.92, 0.88))
        add_sculpt_capsule(bm, (s * 0.040, -0.019, 0.161), (s * 0.088, -0.016, 0.164), 0.0118, 0.0090, scale_xy=(1.0, 0.84))
        # Refined elbow condyle
        add_sculpt_blob(bm, (s * 0.088, -0.016, 0.164), (0.0094, 0.0092, 0.0080))
        # Muscular proximal forearm tapering smoothly into slender wing metacarpus
        add_sculpt_capsule(bm, (s * 0.088, -0.016, 0.164), (s * 0.126, -0.026, 0.166), 0.0092, 0.0074, scale_xy=(1.0, 0.82))
        add_sculpt_capsule(bm, (s * 0.126, -0.026, 0.166), (s * 0.160, -0.0355, 0.168), 0.0074, 0.0064, scale_xy=(1.0, 0.82))
        # Rounded anatomical carpal wrist knuckle (clean hinge for 4th wing finger + anterior base for 3-finger hand!)
        add_sculpt_blob(bm, (s * 0.161, -0.0365, 0.168), (0.0074, 0.0078, 0.0068))
        # Elongated 4th wing finger emerging from the outer-posterior carpal socket
        add_sculpt_capsule(bm, (s * 0.164, -0.035, 0.168), (s * 0.258, -0.010, 0.172), 0.0062, 0.0042, scale_xy=(1.0, 0.76))
        add_sculpt_capsule(bm, (s * 0.258, -0.010, 0.172), (s * 0.342, 0.036, 0.170), 0.0042, 0.0018, scale_xy=(1.0, 0.74))

    # ---- Compact Raptorial Hind Legs ----
    for s in (1.0, -1.0):
        add_sculpt_capsule(bm, (s * 0.024, 0.020, 0.086), (s * 0.027, 0.016, 0.046), 0.0145, 0.0088)
        add_sculpt_capsule(bm, (s * 0.027, 0.016, 0.046), (s * 0.027, 0.025, 0.012), 0.0078, 0.0052)
        add_sculpt_blob(bm, (s * 0.027, 0.018, 0.0095), (0.0074, 0.0098, 0.0056))

    body_high = create_mesh_object("ptero_body_high", bm)
    voxel_remesh_high(body_high, voxel_size=0.00175, smooth_iters=5, smooth_factor=0.48)

    # Carve high-res anatomical recesses BEFORE retopo so Cycles bakes them into Normal & AO!
    for v in body_high.data.vertices:
        x, y, z = v.co.x, v.co.y, v.co.z
        ax = abs(x)
        # Deep-set orbital socket around EYE_CENTER (±0.0132, -0.076, 0.224)
        de = math.sqrt((ax - 0.0140) ** 2 + (y + 0.076) ** 2 + (z - 0.224) ** 2)
        if de < 0.0128:
            t = (1.0 - de / 0.0128) ** 2
            v.co.x -= math.copysign(0.0062 * t, x)
        # Crisp elongated nasoantorbital nostril slit
        dn = math.sqrt(((ax - 0.0082) / 0.0062) ** 2 + ((y + 0.122) / 0.017) ** 2 + ((z - 0.2172) / 0.0032) ** 2)
        if dn < 1.0:
            t = (1.0 - dn) ** 1.5
            v.co.x -= math.copysign(0.0036 * t, x)
        # Carved upper oral palate groove + flush occlusal rim so closed beak has zero gap
        if y < -0.076 and z < 0.2125 and ax < 0.014:
            target_bottom = 0.2082
            if v.co.z < target_bottom:
                v.co.z = v.co.z * 0.22 + target_bottom * 0.78
            if ax < 0.0065 and -0.168 < y < -0.080 and v.co.z < 0.210:
                palate_t = (1.0 - ax / 0.0065) * smoothstep_scalar(-0.168, -0.145, y)
                v.co.z += 0.0022 * palate_t
    body_high.data.update()

    body_low = retopo_low_from_high(body_high, "ptero_body_low", target_tris=8200)
    return body_high, body_low


def build_ptero_jaw_high_and_low():
    bm = bmesh.new()
    jaw_steps = [
        (-0.070, 0.2070, 0.0120, 0.0066),
        (-0.100, 0.2064, 0.0098, 0.0056),
        (-0.130, 0.2064, 0.0072, 0.0044),
        (-0.160, 0.2068, 0.0044, 0.0032),
        (-0.188, 0.2076, 0.0018, 0.0018),
    ]
    for i in range(len(jaw_steps) - 1):
        y0, z0, rx0, rz0 = jaw_steps[i]
        y1, z1, rx1, rz1 = jaw_steps[i + 1]
        add_sculpt_capsule(
            bm,
            (0.0, y0, z0),
            (0.0, y1, z1),
            rz0,
            rz1,
            seg=14,
            rings=5,
            scale_xy=(rx0 / rz0, 1.0),
        )
    add_sculpt_blob(bm, (0.0, -0.082, 0.202), (0.0102, 0.020, 0.0062))

    jaw_high = create_mesh_object("ptero_jaw_high", bm)
    voxel_remesh_high(jaw_high, voxel_size=0.0015, smooth_iters=4, smooth_factor=0.48)

    # Recessed mandibular oral groove for tongue seating
    for v in jaw_high.data.vertices:
        if -0.164 < v.co.y < -0.074 and abs(v.co.x) < 0.0078 and v.co.z > 0.2072:
            t = 1.0 - abs(v.co.x) / 0.0078
            v.co.z -= 0.0032 * t
    jaw_high.data.update()

    jaw_low = retopo_low_from_high(jaw_high, "ptero_jaw_low", target_tris=1050)
    return jaw_high, jaw_low


# ==============================================================================
# 2. PARAMETRIC CAMBERED PATAGIUM WING MEMBRANES (POSTERIOR-ATTACHED, ZERO CLIP!)
# ==============================================================================
def eval_spar_center_y(ax: float) -> float:
    """Returns rest-pose Y centerline of the wing arm/finger spar for a given |x|."""
    pts = [
        (0.030, -0.020),
        (0.088, -0.016),
        (0.162, -0.036),
        (0.258, -0.010),
        (0.342, 0.036),
    ]
    for i in range(len(pts) - 1):
        x0, y0 = pts[i]
        x1, y1 = pts[i + 1]
        if ax <= x1 or i == len(pts) - 2:
            t = max(0.0, min(1.0, (ax - x0) / max(1e-6, x1 - x0)))
            return y0 + (y1 - y0) * t
    return pts[-1][1]


def eval_leading_edge(u: float, side_sign: float) -> Vector:
    """
    Posterior dermal attachment seam of the main patagium (brachiopatagium + actinopatagium).
    Nestled strictly into the POSTERIOR (+Y) dermal margin of the humerus, forearm & 4th wing finger
    so the arm bones NEVER pass through the membrane in spread OR folded poses!
    """
    pts = [
        (0.00, Vector((side_sign * 0.032, -0.010, 0.157))),
        (0.24, Vector((side_sign * 0.088, -0.009, 0.163))),
        (0.50, Vector((side_sign * 0.162, -0.030, 0.167))),
        (0.76, Vector((side_sign * 0.258, -0.006, 0.1715))),
        (1.00, Vector((side_sign * 0.342, 0.037, 0.170))),
    ]
    for i in range(len(pts) - 1):
        u0, p0 = pts[i]
        u1, p1 = pts[i + 1]
        if u <= u1 or i == len(pts) - 2:
            t = max(0.0, min(1.0, (u - u0) / max(1e-6, u1 - u0)))
            return p0.lerp(p1, t)
    return pts[-1][1]


def eval_trailing_edge(u: float, side_sign: float) -> Vector:
    if u < 0.14:
        t = u / 0.14
        p_body = Vector((side_sign * 0.025, 0.024, 0.104))
        p_thigh = Vector((side_sign * 0.032, 0.028, 0.068))
        return p_body.lerp(p_thigh, t)

    t = (u - 0.14) / 0.86
    p0 = Vector((side_sign * 0.032, 0.028, 0.068))
    p1 = Vector((side_sign * 0.124, 0.066, 0.108))
    p2 = Vector((side_sign * 0.238, 0.066, 0.146))
    p3 = Vector((side_sign * 0.342, 0.037, 0.170))

    omt = 1.0 - t
    pos = (
        p0 * (omt**3)
        + p1 * (3.0 * (omt**2) * t)
        + p2 * (3.0 * omt * (t**2))
        + p3 * (t**3)
    )
    scallop = math.sin(t * math.pi) * 0.008
    pos.y -= scallop * (1.0 - 0.5 * t)
    return pos


def build_wing_membranes(mat_membrane):
    """
    Builds TWO anatomically separate, physically non-piercing wing membrane sheets (sharing mat_membrane):
      1. Main Patagium (`ptero_wing_membranes`): attaches strictly along the POSTERIOR (+Y) dermal seam
         of the arm & 4th wing finger and stretches cleanly to the flank/thigh trailing chord.
      2. Anterior Propatagium (`ptero_propatagium`): sleek triangular shoulder-to-forearm web attached
         strictly along the ANTERIOR (-Y) dermal margin of humerus & forearm (stopping 10mm shy of the
         3-fingered wrist hand) so it flexes in 1:1 lockstep with the arm and never pierces it!
    """
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    n_u = 28
    n_v = 12

    for s in (1.0, -1.0):
        top_grid = []
        bot_grid = []
        for iu in range(n_u + 1):
            u = iu / n_u
            lead = eval_leading_edge(u, s)
            trail = eval_trailing_edge(u, s)
            top_row = []
            bot_row = []
            for iv in range(n_v + 1):
                v = iv / n_v
                base = lead.lerp(trail, v)
                camber = math.sin(v * math.pi) * 0.0075 * (1.0 - 0.50 * u)
                half_thick = (0.00105 * (1.0 - 0.70 * v) + 0.00030) * (1.0 - 0.76 * (u**3))
                if iu == n_u:
                    half_thick = 0.00025

                top_row.append(bm.verts.new(Vector((base.x, base.y, base.z + camber + half_thick))))
                bot_row.append(bm.verts.new(Vector((base.x, base.y, base.z + camber - half_thick))))
            top_grid.append(top_row)
            bot_grid.append(bot_row)

        for iu in range(n_u):
            u0 = 0.02 + 0.96 * (iu / n_u)
            u1 = 0.02 + 0.96 * ((iu + 1) / n_u)
            for iv in range(n_v):
                v0 = 0.02 + 0.94 * (iv / n_v)
                v1 = 0.02 + 0.94 * ((iv + 1) / n_v)

                if s > 0:
                    f_top = bm.faces.new((top_grid[iu][iv], top_grid[iu][iv + 1], top_grid[iu + 1][iv + 1], top_grid[iu + 1][iv]))
                    uvs_top = ((u0, v0), (u0, v1), (u1, v1), (u1, v0))
                    f_bot = bm.faces.new((bot_grid[iu][iv], bot_grid[iu + 1][iv], bot_grid[iu + 1][iv + 1], bot_grid[iu][iv + 1]))
                    uvs_bot = ((u0, v0), (u1, v0), (u1, v1), (u0, v1))
                else:
                    f_top = bm.faces.new((top_grid[iu][iv], top_grid[iu + 1][iv], top_grid[iu + 1][iv + 1], top_grid[iu][iv + 1]))
                    uvs_top = ((u0, v0), (u1, v0), (u1, v1), (u0, v1))
                    f_bot = bm.faces.new((bot_grid[iu][iv], bot_grid[iu][iv + 1], bot_grid[iu + 1][iv + 1], bot_grid[iu + 1][iv]))
                    uvs_bot = ((u0, v0), (u0, v1), (u1, v1), (u1, v0))

                for lp, uv in zip(f_top.loops, uvs_top, strict=True):
                    lp[uv_layer].uv = uv
                for lp, uv in zip(f_bot.loops, uvs_bot, strict=True):
                    lp[uv_layer].uv = uv

        # Trailing-edge rim with proper non-zero UV strip (0.96..0.985) -> ZERO zero-area UV tris!
        for iu in range(n_u):
            u0 = 0.02 + 0.96 * (iu / n_u)
            u1 = 0.02 + 0.96 * ((iu + 1) / n_u)
            if s > 0:
                f_rim = bm.faces.new((top_grid[iu][n_v], bot_grid[iu][n_v], bot_grid[iu + 1][n_v], top_grid[iu + 1][n_v]))
                uvs_rim = ((u0, 0.96), (u0, 0.985), (u1, 0.985), (u1, 0.96))
            else:
                f_rim = bm.faces.new((top_grid[iu][n_v], top_grid[iu + 1][n_v], bot_grid[iu + 1][n_v], bot_grid[iu][n_v]))
                uvs_rim = ((u0, 0.96), (u1, 0.96), (u1, 0.985), (u0, 0.985))
            for lp, uv in zip(f_rim.loops, uvs_rim, strict=True):
                lp[uv_layer].uv = uv

    mem_obj = create_mesh_object("ptero_wing_membranes", bm)
    clean_mesh_geometry(mem_obj)
    mem_obj.data.materials.append(mat_membrane)

    # Separate anterior propatagium (strictly in front of humerus/forearm, stopping before wrist hand!)
    bm_pro = bmesh.new()
    pro_uv = bm_pro.loops.layers.uv.new("UVMap")
    for s in (1.0, -1.0):
        p_sh = Vector((s * 0.044, -0.0285, 0.1595))
        p_el = Vector((s * 0.088, -0.0235, 0.1640))
        p_wr = Vector((s * 0.150, -0.0395, 0.1672))
        p_lead_mid = Vector((s * 0.098, -0.0425, 0.1640))
        pro_top, pro_bot = [], []
        for i in range(9):
            t = i / 8.0
            inner = p_sh.lerp(p_el, t * 2.0) if t < 0.5 else p_el.lerp(p_wr, (t - 0.5) * 2.0)
            omt = 1.0 - t
            outer = p_sh * (omt * omt) + p_lead_mid * (2.0 * omt * t) + p_wr * (t * t)
            r_t, r_b = [], []
            for j in range(4):
                pt = outer.lerp(inner, j / 3.0)
                r_t.append(bm_pro.verts.new(Vector((pt.x, pt.y, pt.z + 0.00065))))
                r_b.append(bm_pro.verts.new(Vector((pt.x, pt.y, pt.z - 0.00065))))
            pro_top.append(r_t)
            pro_bot.append(r_b)

        for i in range(8):
            u0 = 0.08 + 0.38 * (i / 8.0)
            u1 = 0.08 + 0.38 * ((i + 1) / 8.0)
            for j in range(3):
                v0 = 0.03 + 0.14 * (j / 3.0)
                v1 = 0.03 + 0.14 * ((j + 1) / 3.0)
                if s > 0:
                    ft = bm_pro.faces.new((pro_top[i][j], pro_top[i][j + 1], pro_top[i + 1][j + 1], pro_top[i + 1][j]))
                    uvs_t = ((u0, v0), (u0, v1), (u1, v1), (u1, v0))
                    fb = bm_pro.faces.new((pro_bot[i][j], pro_bot[i + 1][j], pro_bot[i + 1][j + 1], pro_bot[i][j + 1]))
                    uvs_b = ((u0, v0), (u1, v0), (u1, v1), (u0, v1))
                else:
                    ft = bm_pro.faces.new((pro_top[i][j], pro_top[i + 1][j], pro_top[i + 1][j + 1], pro_top[i][j + 1]))
                    uvs_t = ((u0, v0), (u1, v0), (u1, v1), (u0, v1))
                    fb = bm_pro.faces.new((pro_bot[i][j], pro_bot[i][j + 1], pro_bot[i + 1][j + 1], pro_bot[i + 1][j]))
                    uvs_b = ((u0, v0), (u0, v1), (u1, v1), (u1, v0))
                for lp, uv in zip(ft.loops, uvs_t, strict=True):
                    lp[pro_uv].uv = uv
                for lp, uv in zip(fb.loops, uvs_b, strict=True):
                    lp[pro_uv].uv = uv

    pro_obj = create_mesh_object("ptero_propatagium", bm_pro)
    clean_mesh_geometry(pro_obj)
    pro_obj.data.materials.append(mat_membrane)
    return mem_obj, pro_obj


# ==============================================================================
# 3. STAGE 4 — HIGH-TO-LOW CYCLES PBR BAKING + PACKED ORM + WING LEATHER SHADER
# ==============================================================================
def fbm_3d(x, y, z):
    n1 = np.sin(x * 36.0 + np.cos(y * 32.0 + z * 28.0)) * np.cos(z * 40.0 - y * 29.0)
    n2 = np.sin(x * 84.0 - z * 73.0 + y * 61.0) * np.cos(y * 91.0 + x * 69.0)
    n3 = np.sin(x * 185.0 + y * 173.0 - z * 198.0) * np.cos(z * 165.0 - x * 155.0)
    return 0.50 * n1 + 0.32 * n2 + 0.18 * n3


def voronoi_scale_field(u_coord, v_coord, freq=1.0):
    x = u_coord * freq
    y = v_coord * freq
    a = np.cos(x * 6.283185) * np.cos(y * 6.283185)
    b = np.cos((x * 0.5 + y * 0.866) * 6.283185) * np.cos((x * 0.866 - y * 0.5) * 6.283185)
    domes = np.maximum(a, b)
    return np.clip(domes * 0.5 + 0.5, 0.0, 1.0) ** 0.78


def height_to_tangent_normal_rgb(height: np.ndarray, strength: float = 1.4) -> np.ndarray:
    dh_dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 0.5 * strength
    dh_dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 0.5 * strength
    nx = -dh_dx
    ny = -dh_dy
    nz = np.ones_like(height)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    rgb = np.ones((height.shape[0], height.shape[1], 4), dtype=np.float32)
    rgb[:, :, 0] = np.clip(nx * inv_len * 0.5 + 0.5, 0.0, 1.0)
    rgb[:, :, 1] = np.clip(ny * inv_len * 0.5 + 0.5, 0.0, 1.0)
    rgb[:, :, 2] = np.clip(nz * inv_len * 0.5 + 0.5, 0.0, 1.0)
    return rgb


def create_wing_membrane_material(tex_size=768):
    """
    Photorealistic warm honey-ochre / weathered parchment-leather patagium (Preset 4 — Winged Wildlife):
    - Crisp stretched directional actinofibrils + radial wrist tension pleats
    - Multi-tier branching subdermal vascular blood-vessel network (primary + fine capillaries)
    - Warm translucent sunlit honey-amber center (pairs with Three.js backlit membrane scatter!)
    - High-contrast biological ORM (384^2) + sharp 640^2 OpenGL tangent normal + Clearcoat & Sheen!
    """
    us = np.linspace(0.0, 1.0, tex_size, dtype=np.float32)[None, :]
    vs = np.linspace(0.0, 1.0, tex_size, dtype=np.float32)[:, None]

    n1 = np.sin(us * 11.0 + np.cos(vs * 9.0)) * np.cos(vs * 13.0 - us * 8.0)
    n2 = np.sin(us * 29.0 - vs * 25.0 + n1 * 1.5) * np.cos(vs * 33.0 + us * 27.0)
    n3 = np.sin(us * 77.0 + vs * 69.0 + n2 * 1.2) * np.cos(vs * 83.0 - us * 71.0)
    n4 = np.sin(us * 195.0 - vs * 180.0) * np.cos(vs * 190.0 + us * 170.0)
    mottle = 0.5 + 0.22 * n1 + 0.16 * n2 + 0.09 * n3 + 0.04 * n4

    # Stretched structural actinofibrils radiating gently across wing chord
    fiber_coord = us * 175.0 + vs * 28.0 + 1.3 * n1
    actinofibrils = 0.5 + 0.5 * np.sin(fiber_coord * 6.283185)
    fine_grain = 0.5 + 0.5 * np.sin(us * 310.0 + vs * 275.0 + n3 * 2.2) * np.cos(vs * 240.0 - us * 190.0)

    angle_wrist = np.arctan2(vs + 0.08, us - 0.46)
    tension_folds = 0.5 + 0.5 * np.sin(angle_wrist * 14.0 + n1 * 1.4)
    tension_folds *= smoothstep_np(0.08, 0.35, vs) * (1.0 - 0.50 * us)

    vein_field = np.zeros((tex_size, tex_size), dtype=np.float32)
    vessel_specs = [
        (0.16, 0.06, 0.30, 0.86, 0.0036),
        (0.28, 0.04, 0.41, 0.91, 0.0040),
        (0.42, 0.03, 0.55, 0.88, 0.0042),
        (0.53, 0.03, 0.69, 0.82, 0.0038),
        (0.66, 0.04, 0.80, 0.74, 0.0032),
        (0.78, 0.05, 0.90, 0.64, 0.0026),
        (0.35, 0.36, 0.23, 0.88, 0.0026),
        (0.49, 0.34, 0.46, 0.93, 0.0024),
        (0.61, 0.30, 0.73, 0.84, 0.0022),
        (0.44, 0.56, 0.59, 0.94, 0.0020),
        (0.72, 0.36, 0.84, 0.70, 0.0019),
        # Fine secondary capillary offshoots across thin central patagium
        (0.24, 0.42, 0.36, 0.74, 0.0017),
        (0.39, 0.26, 0.52, 0.56, 0.0016),
        (0.57, 0.46, 0.67, 0.78, 0.0015),
        (0.48, 0.62, 0.36, 0.89, 0.0015),
    ]
    for u0, v0, u1, v1, width in vessel_specs:
        du = u1 - u0
        dv = v1 - v0
        seg_len2 = du * du + dv * dv + 1e-6
        t = np.clip(((us - u0) * du + (vs - v0) * dv) / seg_len2, 0.0, 1.0)
        wiggle = 0.022 * np.sin(t * 13.0 + u0 * 27.0) * np.sin(t * math.pi)
        cu = u0 + du * t + wiggle
        cv = v0 + dv * t - wiggle * 0.45
        dist = np.sqrt((us - cu) ** 2 + (vs - cv) ** 2)
        taper_w = width * (1.0 - 0.58 * t)
        v_contrib = np.exp(-((dist / taper_w) ** 2)) * (1.0 - 0.22 * t)
        vein_field = np.maximum(vein_field, v_contrib)

    r = 0.71 + 0.14 * mottle - 0.028 * actinofibrils + 0.015 * (fine_grain - 0.5)
    g = 0.53 + 0.12 * mottle - 0.022 * actinofibrils + 0.012 * (fine_grain - 0.5)
    b = 0.28 + 0.08 * mottle - 0.014 * actinofibrils + 0.008 * (fine_grain - 0.5)

    # Warm translucent backlit thin-membrane glow in center
    thin_center = (
        smoothstep_np(0.16, 0.55, vs)
        * (1.0 - smoothstep_np(0.78, 0.98, vs))
        * smoothstep_np(0.14, 0.45, us)
        * (1.0 - smoothstep_np(0.68, 0.94, us))
    )
    r += 0.13 * thin_center
    g += 0.095 * thin_center
    b += 0.032 * thin_center

    lead_border = 1.0 - smoothstep_np(0.02, 0.22, vs)
    tip_border = smoothstep_np(0.66, 0.98, us)
    trail_border = smoothstep_np(0.86, 0.99, vs) * 0.55
    body_border = (1.0 - smoothstep_np(0.02, 0.18, us)) * 0.72
    dark_edge = np.clip(np.maximum(np.maximum(lead_border, tip_border), np.maximum(trail_border, body_border)), 0.0, 1.0)

    r = r * (1.0 - dark_edge) + (0.28 + 0.06 * mottle) * dark_edge
    g = g * (1.0 - dark_edge) + (0.26 + 0.05 * mottle) * dark_edge
    b = b * (1.0 - dark_edge) + (0.20 + 0.04 * mottle) * dark_edge

    # Rich warm mahogany-crimson subdermal vessels (read crisply when backlit!)
    vein_vis = vein_field * (1.0 - 0.45 * dark_edge) * 0.62
    r = r * (1.0 - vein_vis) + 0.34 * vein_vis
    g = g * (1.0 - vein_vis) + 0.17 * vein_vis
    b = b * (1.0 - vein_vis) + 0.09 * vein_vis

    # Subtle hue-shifted fold & root AO
    mem_ao = np.clip(1.0 - (1.0 - tension_folds) * 0.16 - body_border * 0.24 - lead_border * 0.18, 0.52, 1.0)
    r *= 0.84 + 0.16 * mem_ao
    g *= 0.78 + 0.22 * mem_ao
    b *= 0.74 + 0.26 * mem_ao

    col_rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    col_rgba[:, :, 0] = arr_srgb_to_lin(r)
    col_rgba[:, :, 1] = arr_srgb_to_lin(g)
    col_rgba[:, :, 2] = arr_srgb_to_lin(b)

    height = (
        0.14 * actinofibrils
        + 0.34 * tension_folds
        + 0.44 * vein_field
        + 0.22 * mottle
        + 0.06 * fine_grain
    )
    nrm_rgba = height_to_tangent_normal_rgb(height, strength=1.35)

    # High-contrast biological ORM (512^2): satiny stretched center (0.40) vs dry dark edges (0.78) & subtle veins (0.34)!
    r_size = 512
    rough_full = np.clip(
        0.48
        + 0.24 * dark_edge
        - 0.10 * vein_field
        - 0.06 * thin_center
        + 0.08 * (1.0 - tension_folds)
        + 0.04 * (1.0 - mottle),
        0.34,
        0.84,
    )
    idx_r = np.linspace(0, tex_size - 1, r_size).astype(np.int32)
    ao_small = mem_ao[idx_r[:, None], idx_r[None, :]]
    rough_small = rough_full[idx_r[:, None], idx_r[None, :]]
    orm_rgba = np.ones((r_size, r_size, 4), dtype=np.float32)
    orm_rgba[:, :, 0] = ao_small
    orm_rgba[:, :, 1] = rough_small
    orm_rgba[:, :, 2] = 0.0

    col_img = bpy.data.images.new("ptero_membrane_basecolor", width=tex_size, height=tex_size, alpha=False)
    col_img.pixels.foreach_set(col_rgba.ravel())
    col_img.pack()

    # Full-resolution RGB membrane tangent normal (compact under WebP!)
    mn_size = tex_size
    idx_mn = np.linspace(0, tex_size - 1, mn_size).astype(np.int32)
    nrm_small = nrm_rgba[idx_mn[:, None], idx_mn[None, :]].copy()
    nrm_img = bpy.data.images.new("ptero_membrane_normal", width=mn_size, height=mn_size, alpha=False)
    nrm_img.colorspace_settings.name = "Non-Color"
    nrm_img.pixels.foreach_set(nrm_small.ravel())
    nrm_img.pack()

    orm_img = bpy.data.images.new("ptero_membrane_orm", width=r_size, height=r_size, alpha=False)
    orm_img.colorspace_settings.name = "Non-Color"
    orm_img.pixels.foreach_set(orm_rgba.ravel())
    orm_img.pack()

    mat = bpy.data.materials.new("mat_ptero_membrane")
    mat.diffuse_color = hex_rgba("#B3884D")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")

    col_node = nt.nodes.new("ShaderNodeTexImage")
    col_node.image = col_img
    nt.links.new(col_node.outputs["Color"], bsdf.inputs["Base Color"])

    wire_packed_orm(nt, bsdf, orm_img)

    # Living leathery patagium lighting response (hue-matched rich amber sheen — never chalky white!)
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.52
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.12
        bsdf.inputs["Coat Roughness"].default_value = 0.34
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.16
        bsdf.inputs["Sheen Roughness"].default_value = 0.58
        if "Sheen Tint" in bsdf.inputs:
            bsdf.inputs["Sheen Tint"].default_value = hex_rgba("#C88A44")

    nrm_tex = nt.nodes.new("ShaderNodeTexImage")
    nrm_tex.image = nrm_img
    nrm_map = nt.nodes.new("ShaderNodeNormalMap")
    nrm_map.inputs["Strength"].default_value = 0.68
    nt.links.new(nrm_tex.outputs["Color"], nrm_map.inputs["Color"])
    nt.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def eval_ptero_body_pbr(px, py, pz, nx, ny, nz, scale_crown=None, scale_groove=None, cell_rand=None):
    """
    Photorealistic Wildlife Hide (Preset 4 — Photoreal Winged / Membrane):
    - Weathered earth-olive & umber dappled reptilian micro-scales on face, wing spars & legs (`scale_crown`/`scale_groove`)
    - Velvety directional pycnofiber downy coat across keeled breast, neck & torso
    - Banded weathered terracotta-ochre & umber keratin blade crest
    - Striated dusty bone-keratin razor beak with dark orbital shadow ring & recessed nostrils
    - High-contrast biological ORM: waxed keratin beak/crest (0.28..0.42), gleaming scale crowns (0.34..0.48),
      matte crevices (0.80..0.88), velvety pycnofibers (0.72..0.88), moist oral interior (0.34)!
    """
    ax = np.abs(px)
    n3 = fbm_3d(px, py, pz)
    c_var = (cell_rand - 0.5) if cell_rand is not None else np.zeros_like(px, dtype=np.float32)

    crest_diag = (pz - 0.230) + (py + 0.086) * 0.48
    crest_mask = smoothstep_np(0.002, 0.015, crest_diag) * smoothstep_np(0.226, 0.236, pz) * (1.0 - smoothstep_np(0.015, 0.024, ax))
    beak_mask = smoothstep_np(-0.082, -0.098, py) * smoothstep_np(0.194, 0.201, pz) * (1.0 - crest_mask)
    face_mask = smoothstep_np(0.198, 0.210, pz) * smoothstep_np(-0.052, -0.068, py) * (1.0 - beak_mask) * (1.0 - crest_mask)
    wing_spar_mask = smoothstep_np(0.036, 0.056, ax) * smoothstep_np(0.125, 0.145, pz)
    leg_scale_mask = 1.0 - smoothstep_np(0.042, 0.064, pz)
    scaly_mask = np.clip(np.maximum(face_mask, np.maximum(wing_spar_mask * 0.85, leg_scale_mask)), 0.0, 1.0)
    pycnofiber_mask = np.clip(
        1.0 - np.maximum(np.maximum(crest_mask, beak_mask), np.maximum(face_mask, np.maximum(wing_spar_mask * 0.55, leg_scale_mask))),
        0.0,
        1.0,
    )

    dapple = np.sin(py * 62.0 + pz * 54.0 + n3 * 2.4) * np.cos(ax * 60.0 - pz * 42.0)
    pycno_streaks = 0.5 + 0.5 * np.sin((px * 340.0 + py * 120.0) + n3 * 2.8) * np.cos(pz * 95.0 + n3 * 1.6)

    r = 0.36 + 0.07 * n3 + 0.045 * dapple + 0.040 * pycno_streaks * pycnofiber_mask + 0.042 * c_var * scaly_mask
    g = 0.37 + 0.07 * n3 + 0.042 * dapple + 0.038 * pycno_streaks * pycnofiber_mask + 0.040 * c_var * scaly_mask
    b = 0.27 + 0.05 * n3 + 0.028 * dapple + 0.025 * pycno_streaks * pycnofiber_mask + 0.028 * c_var * scaly_mask

    dark_spots = smoothstep_np(0.22, 0.70, dapple + 0.38 * n3 + 0.16 * c_var * scaly_mask) * (1.0 - beak_mask) * (1.0 - crest_mask) * 0.44
    r *= 1.0 - dark_spots
    g *= 1.0 - dark_spots
    b *= 1.0 - dark_spots * 0.88

    # Warm pale sandstone-cream breast, belly & throat countershading with fine pycnofiber downy strands
    front_chest = (
        smoothstep_np(-0.12, -0.62, ny)
        * smoothstep_np(0.075, 0.115, pz)
        * (1.0 - smoothstep_np(0.206, 0.220, pz))
        * (1.0 - smoothstep_np(0.022, 0.040, ax))
    )
    belly_under = smoothstep_np(-0.20, -0.75, nz) * (1.0 - wing_spar_mask) * (1.0 - beak_mask) * smoothstep_np(0.065, 0.095, pz)
    cream_mask = np.clip(np.maximum(front_chest, belly_under * 0.85), 0.0, 1.0)
    cream_r = 0.74 + 0.06 * n3 + 0.042 * pycno_streaks
    cream_g = 0.69 + 0.05 * n3 + 0.036 * pycno_streaks
    cream_b = 0.56 + 0.04 * n3 + 0.028 * pycno_streaks
    r = r * (1.0 - cream_mask) + cream_r * cream_mask
    g = g * (1.0 - cream_mask) + cream_g * cream_mask
    b = b * (1.0 - cream_mask) + cream_b * cream_mask

    # Banded weathered terracotta-ochre & umber keratin crest matching concept turnaround
    crest_u = (py + 0.088) * 0.72 + (pz - 0.230) * 0.69
    crest_band = 0.5 + 0.5 * np.sin(crest_u * 245.0 + n3 * 1.4)
    crest_grooves = 0.5 + 0.5 * np.sin((pz - py * 0.50) * 560.0 + n3 * 1.6)
    dark_band = smoothstep_np(0.40, 0.84, crest_band) * 0.62

    cr_r = (0.68 - 0.31 * dark_band) + 0.048 * crest_grooves + 0.035 * n3
    cr_g = (0.47 - 0.23 * dark_band) + 0.038 * crest_grooves + 0.025 * n3
    cr_b = (0.27 - 0.13 * dark_band) + 0.026 * crest_grooves + 0.020 * n3
    ridge_hl = smoothstep_np(0.60, 0.96, nz) * 0.06
    r = r * (1.0 - crest_mask) + np.clip(cr_r + ridge_hl, 0.0, 1.0) * crest_mask
    g = g * (1.0 - crest_mask) + np.clip(cr_g + ridge_hl * 0.85, 0.0, 1.0) * crest_mask
    b = b * (1.0 - crest_mask) + np.clip(cr_b + ridge_hl * 0.65, 0.0, 1.0) * crest_mask

    # Weathered striated bone-tan / olive-horn keratin beak
    beak_t = smoothstep_np(-0.082, -0.192, py)
    beak_striations = 0.5 + 0.5 * np.sin(pz * 780.0 + ax * 660.0 + n3 * 2.2)
    bk_r = (0.63 - 0.14 * beak_t) + 0.052 * beak_striations + 0.04 * n3
    bk_g = (0.57 - 0.15 * beak_t) + 0.045 * beak_striations + 0.035 * n3
    bk_b = (0.43 - 0.14 * beak_t) + 0.034 * beak_striations + 0.025 * n3
    tip_dark = smoothstep_np(0.74, 1.0, beak_t) * 0.32
    ridge_dark = smoothstep_np(0.70, 0.96, nz) * 0.14
    bk_r *= 1.0 - tip_dark - ridge_dark
    bk_g *= 1.0 - tip_dark - ridge_dark
    bk_b *= 1.0 - tip_dark - ridge_dark
    nostril_ao = np.exp(-(((ax - 0.0080) / 0.0055) ** 2 + ((py + 0.122) / 0.015) ** 2 + ((pz - 0.2172) / 0.0030) ** 2))
    bk_r *= 1.0 - nostril_ao * 0.74
    bk_g *= 1.0 - nostril_ao * 0.74
    bk_b *= 1.0 - nostril_ao * 0.74

    r = r * (1.0 - beak_mask) + bk_r * beak_mask
    g = g * (1.0 - beak_mask) + bk_g * beak_mask
    b = b * (1.0 - beak_mask) + bk_b * beak_mask

    # Recessed muted pink oral interior (hidden when closed)
    inner_mouth = (
        smoothstep_np(-0.072, -0.084, py)
        * (1.0 - smoothstep_np(-0.156, -0.170, py))
        * (1.0 - smoothstep_np(0.0038, 0.0058, ax))
        * smoothstep_np(0.205, 0.2072, pz)
        * (1.0 - smoothstep_np(0.2096, 0.2112, pz))
        * smoothstep_np(0.50, 0.85, np.abs(nz))
    )
    r = r * (1.0 - inner_mouth) + 0.64 * inner_mouth
    g = g * (1.0 - inner_mouth) + 0.33 * inner_mouth
    b = b * (1.0 - inner_mouth) + 0.32 * inner_mouth

    # High-contrast biological roughness: velvety matte pycnofiber coat vs gleaming scales vs waxed keratin beak/crest!
    rough = (
        0.78 * pycnofiber_mask
        + 0.52 * face_mask
        + 0.48 * leg_scale_mask
        + 0.48 * wing_spar_mask
        + 0.34 * beak_mask
        + 0.38 * crest_mask
        + 0.04 * n3
        + 0.05 * c_var * scaly_mask
    )

    # True 3D pixel-aligned Voronoi scale crevices & crowns on face, wing spars & raptorial legs (matches normal map!)
    if scale_crown is not None and scale_groove is not None:
        scale_skin = scaly_mask * (1.0 - inner_mouth) * (1.0 - beak_mask) * (1.0 - crest_mask)
        groove = np.clip(scale_groove, 0.0, 1.0) * scale_skin
        crown = np.clip((scale_crown - 0.42) / 0.58, 0.0, 1.0) * scale_skin

        # Deep warm olive-umber inter-scale crevices + subtle sunlit scale highlights
        r = np.clip(r * (1.0 - groove * 0.32 + crown * 0.08), 0.0, 1.0)
        g = np.clip(g * (1.0 - groove * 0.34 + crown * 0.08), 0.0, 1.0)
        b = np.clip(b * (1.0 - groove * 0.38 + crown * 0.06), 0.0, 1.0)

        rough = np.clip(rough - crown * 0.16 * scale_skin + groove * 0.36 * scale_skin, 0.28, 0.90)

    # Dark predatory orbital ring around golden hawk eyes
    eye_ring = np.exp(-(((ax - 0.0145) ** 2 + (py + 0.076) ** 2 + (pz - 0.224) ** 2) / (0.0115**2)))
    r = r * (1.0 - eye_ring * 0.38) + 0.13 * (eye_ring * 0.38)
    g = g * (1.0 - eye_ring * 0.38) + 0.13 * (eye_ring * 0.38)
    b = b * (1.0 - eye_ring * 0.38) + 0.10 * (eye_ring * 0.38)

    rough = rough * (1.0 - nostril_ao * 0.80) + 0.68 * (nostril_ao * 0.80)
    rough = rough * (1.0 - inner_mouth) + 0.34 * inner_mouth

    return (
        np.clip(r, 0.0, 1.0),
        np.clip(g, 0.0, 1.0),
        np.clip(b, 0.0, 1.0),
        np.clip(rough, 0.28, 0.90),
    )


def build_ptero_wildlife_high_material(emit_height: bool = False):
    """
    Preset 4 — Photoreal Winged Wildlife 3D Object-Space Material on high_obj (ZERO UV seams!):
    - Crisp reptilian micro-scales (`DISTANCE_TO_EDGE + F1`, Scale 195 wing-spars/legs, 265 fine face)
    - Directional downy pycnofiber fur micro-relief on keeled torso, chest & S-curved neck
    - Striated weathered keratin ridges across long razor beak & banded swept blade crest
    - Smooth oral-cavity bump attenuation so recessed mouth interior stays glossy wet flesh
    - When `emit_height=True`, packs R=scale_crown, G=scale_groove, B=per_scale_random_ID!
    """
    mat = bpy.data.materials.new("TempPteroScaleMasks" if emit_height else "TempPteroWildlifeBump")
    nt = mat.node_tree
    nt.nodes.clear()

    out_n = nt.nodes.new("ShaderNodeOutputMaterial")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep_xyz = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Object"], sep_xyz.inputs["Vector"])

    # Gentle organic 3D coordinate warp
    warp_noise = nt.nodes.new("ShaderNodeTexNoise")
    warp_noise.inputs["Scale"].default_value = 34.0
    warp_noise.inputs["Detail"].default_value = 3.0
    warp_noise.inputs["Roughness"].default_value = 0.48
    nt.links.new(tc.outputs["Object"], warp_noise.inputs["Vector"])

    warp_mix = nt.nodes.new("ShaderNodeMix")
    warp_mix.data_type = "VECTOR"
    warp_mix.inputs["Factor"].default_value = 0.006
    nt.links.new(tc.outputs["Object"], warp_mix.inputs["A"])
    nt.links.new(warp_noise.outputs["Color"], warp_mix.inputs["B"])

    # 1. Wing-Spar & Raptorial Leg Scales (Scale = 195)
    vor_edge = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_edge.feature = "DISTANCE_TO_EDGE"
    vor_edge.inputs["Scale"].default_value = 195.0
    vor_edge.inputs["Randomness"].default_value = 0.88
    nt.links.new(warp_mix.outputs["Result"], vor_edge.inputs["Vector"])

    vor_f1 = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_f1.feature = "F1"
    vor_f1.inputs["Scale"].default_value = 195.0
    vor_f1.inputs["Randomness"].default_value = 0.88
    nt.links.new(warp_mix.outputs["Result"], vor_f1.inputs["Vector"])

    edge_bevel = nt.nodes.new("ShaderNodeMapRange")
    edge_bevel.interpolation_type = "SMOOTHSTEP"
    edge_bevel.clamp = True
    edge_bevel.inputs["From Min"].default_value = 0.015
    edge_bevel.inputs["From Max"].default_value = 0.28
    edge_bevel.inputs["To Min"].default_value = 0.0
    edge_bevel.inputs["To Max"].default_value = 1.0
    nt.links.new(vor_edge.outputs["Distance"], edge_bevel.inputs["Value"])

    f1_dome = nt.nodes.new("ShaderNodeMapRange")
    f1_dome.interpolation_type = "SMOOTHSTEP"
    f1_dome.clamp = True
    f1_dome.inputs["From Min"].default_value = 0.0
    f1_dome.inputs["From Max"].default_value = 0.68
    f1_dome.inputs["To Min"].default_value = 1.0
    f1_dome.inputs["To Max"].default_value = 0.0
    nt.links.new(vor_f1.outputs["Distance"], f1_dome.inputs["Value"])

    scale_limb = nt.nodes.new("ShaderNodeMix")
    scale_limb.data_type = "FLOAT"
    scale_limb.inputs["Factor"].default_value = 0.38
    nt.links.new(edge_bevel.outputs["Result"], scale_limb.inputs["A"])
    nt.links.new(f1_dome.outputs["Result"], scale_limb.inputs["B"])

    # 2. Ultra-Fine Reptilian Facial & Cranial Scales (Scale = 265)
    vor_face_edge = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_face_edge.feature = "DISTANCE_TO_EDGE"
    vor_face_edge.inputs["Scale"].default_value = 265.0
    vor_face_edge.inputs["Randomness"].default_value = 0.90
    nt.links.new(warp_mix.outputs["Result"], vor_face_edge.inputs["Vector"])

    vor_face_f1 = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_face_f1.feature = "F1"
    vor_face_f1.inputs["Scale"].default_value = 265.0
    vor_face_f1.inputs["Randomness"].default_value = 0.90
    nt.links.new(warp_mix.outputs["Result"], vor_face_f1.inputs["Vector"])

    face_bevel = nt.nodes.new("ShaderNodeMapRange")
    face_bevel.interpolation_type = "SMOOTHSTEP"
    face_bevel.clamp = True
    face_bevel.inputs["From Min"].default_value = 0.015
    face_bevel.inputs["From Max"].default_value = 0.28
    face_bevel.inputs["To Min"].default_value = 0.0
    face_bevel.inputs["To Max"].default_value = 1.0
    nt.links.new(vor_face_edge.outputs["Distance"], face_bevel.inputs["Value"])

    face_dome = nt.nodes.new("ShaderNodeMapRange")
    face_dome.interpolation_type = "SMOOTHSTEP"
    face_dome.clamp = True
    face_dome.inputs["From Min"].default_value = 0.0
    face_dome.inputs["From Max"].default_value = 0.68
    face_dome.inputs["To Min"].default_value = 1.0
    face_dome.inputs["To Max"].default_value = 0.0
    nt.links.new(vor_face_f1.outputs["Distance"], face_dome.inputs["Value"])

    scale_face = nt.nodes.new("ShaderNodeMix")
    scale_face.data_type = "FLOAT"
    scale_face.inputs["Factor"].default_value = 0.38
    nt.links.new(face_bevel.outputs["Result"], scale_face.inputs["A"])
    nt.links.new(face_dome.outputs["Result"], scale_face.inputs["B"])

    # Face region (z > 0.195 and y < -0.050)
    face_z = nt.nodes.new("ShaderNodeMapRange")
    face_z.clamp = True
    face_z.inputs["From Min"].default_value = 0.192
    face_z.inputs["From Max"].default_value = 0.214
    face_z.inputs["To Min"].default_value = 0.0
    face_z.inputs["To Max"].default_value = 1.0
    nt.links.new(sep_xyz.outputs["Z"], face_z.inputs["Value"])

    face_y = nt.nodes.new("ShaderNodeMapRange")
    face_y.clamp = True
    face_y.inputs["From Min"].default_value = -0.045
    face_y.inputs["From Max"].default_value = -0.070
    face_y.inputs["To Min"].default_value = 0.0
    face_y.inputs["To Max"].default_value = 1.0
    nt.links.new(sep_xyz.outputs["Y"], face_y.inputs["Value"])

    face_fac = nt.nodes.new("ShaderNodeMath")
    face_fac.operation = "MULTIPLY"
    nt.links.new(face_z.outputs["Result"], face_fac.inputs[0])
    nt.links.new(face_y.outputs["Result"], face_fac.inputs[1])

    scale_regional = nt.nodes.new("ShaderNodeMix")
    scale_regional.data_type = "FLOAT"
    nt.links.new(face_fac.outputs["Value"], scale_regional.inputs["Factor"])
    nt.links.new(scale_limb.outputs["Result"], scale_regional.inputs["A"])
    nt.links.new(scale_face.outputs["Result"], scale_regional.inputs["B"])

    if emit_height:
        groove_limb = nt.nodes.new("ShaderNodeMapRange")
        groove_limb.interpolation_type = "SMOOTHSTEP"
        groove_limb.clamp = True
        groove_limb.inputs["From Min"].default_value = 0.01
        groove_limb.inputs["From Max"].default_value = 0.12
        groove_limb.inputs["To Min"].default_value = 1.0
        groove_limb.inputs["To Max"].default_value = 0.0
        nt.links.new(vor_edge.outputs["Distance"], groove_limb.inputs["Value"])

        groove_face = nt.nodes.new("ShaderNodeMapRange")
        groove_face.interpolation_type = "SMOOTHSTEP"
        groove_face.clamp = True
        groove_face.inputs["From Min"].default_value = 0.01
        groove_face.inputs["From Max"].default_value = 0.12
        groove_face.inputs["To Min"].default_value = 1.0
        groove_face.inputs["To Max"].default_value = 0.0
        nt.links.new(vor_face_edge.outputs["Distance"], groove_face.inputs["Value"])

        groove_reg = nt.nodes.new("ShaderNodeMix")
        groove_reg.data_type = "FLOAT"
        nt.links.new(face_fac.outputs["Value"], groove_reg.inputs["Factor"])
        nt.links.new(groove_limb.outputs["Result"], groove_reg.inputs["A"])
        nt.links.new(groove_face.outputs["Result"], groove_reg.inputs["B"])

        sep_cell = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(vor_f1.outputs["Color"], sep_cell.inputs["Color"])

        comb = nt.nodes.new("ShaderNodeCombineColor")
        nt.links.new(scale_regional.outputs["Result"], comb.inputs["Red"])
        nt.links.new(groove_reg.outputs["Result"], comb.inputs["Green"])
        nt.links.new(sep_cell.outputs["Red"], comb.inputs["Blue"])

        emit_n = nt.nodes.new("ShaderNodeEmission")
        nt.links.new(comb.outputs["Color"], emit_n.inputs["Color"])
        nt.links.new(emit_n.outputs["Emission"], out_n.inputs["Surface"])
        return mat

    # 3. Directional Pycnofiber Downy Fur Relief on Torso, Chest & Neck (stretched along flow axis!)
    pycno_map = nt.nodes.new("ShaderNodeMapping")
    pycno_map.inputs["Scale"].default_value = (4.2, 2.2, 1.0)
    nt.links.new(tc.outputs["Object"], pycno_map.inputs["Vector"])

    pycno_noise = nt.nodes.new("ShaderNodeTexNoise")
    pycno_noise.inputs["Scale"].default_value = 95.0
    pycno_noise.inputs["Detail"].default_value = 6.0
    pycno_noise.inputs["Roughness"].default_value = 0.62
    nt.links.new(pycno_map.outputs["Vector"], pycno_noise.inputs["Vector"])

    # 4. Longitudinal Striated Keratin Relief on Razor Beak & Swept Blade Crest
    keratin_wave = nt.nodes.new("ShaderNodeTexWave")
    keratin_wave.wave_type = "BANDS"
    keratin_wave.bands_direction = "Z"
    keratin_wave.wave_profile = "SIN"
    keratin_wave.inputs["Scale"].default_value = 88.0
    keratin_wave.inputs["Distortion"].default_value = 3.2
    keratin_wave.inputs["Detail"].default_value = 3.0
    nt.links.new(tc.outputs["Object"], keratin_wave.inputs["Vector"])

    micro_grain = nt.nodes.new("ShaderNodeTexNoise")
    micro_grain.inputs["Scale"].default_value = 320.0
    micro_grain.inputs["Detail"].default_value = 5.0
    micro_grain.inputs["Roughness"].default_value = 0.58
    nt.links.new(tc.outputs["Object"], micro_grain.inputs["Vector"])

    keratin_h = nt.nodes.new("ShaderNodeMix")
    keratin_h.data_type = "FLOAT"
    keratin_h.inputs["Factor"].default_value = 0.38
    nt.links.new(keratin_wave.outputs["Fac"], keratin_h.inputs["A"])
    nt.links.new(micro_grain.outputs["Fac"], keratin_h.inputs["B"])

    # Torso pycnofiber mask: |x| < 0.042, 0.055 < z < 0.205, y > -0.065
    abs_x = nt.nodes.new("ShaderNodeMath")
    abs_x.operation = "ABSOLUTE"
    nt.links.new(sep_xyz.outputs["X"], abs_x.inputs[0])

    torso_x = nt.nodes.new("ShaderNodeMapRange")
    torso_x.clamp = True
    torso_x.inputs["From Min"].default_value = 0.032
    torso_x.inputs["From Max"].default_value = 0.054
    torso_x.inputs["To Min"].default_value = 1.0
    torso_x.inputs["To Max"].default_value = 0.0
    nt.links.new(abs_x.outputs["Value"], torso_x.inputs["Value"])

    torso_z_lo = nt.nodes.new("ShaderNodeMapRange")
    torso_z_lo.clamp = True
    torso_z_lo.inputs["From Min"].default_value = 0.045
    torso_z_lo.inputs["From Max"].default_value = 0.072
    torso_z_lo.inputs["To Min"].default_value = 0.0
    torso_z_lo.inputs["To Max"].default_value = 1.0
    nt.links.new(sep_xyz.outputs["Z"], torso_z_lo.inputs["Value"])

    torso_z_hi = nt.nodes.new("ShaderNodeMapRange")
    torso_z_hi.clamp = True
    torso_z_hi.inputs["From Min"].default_value = 0.195
    torso_z_hi.inputs["From Max"].default_value = 0.214
    torso_z_hi.inputs["To Min"].default_value = 1.0
    torso_z_hi.inputs["To Max"].default_value = 0.0
    nt.links.new(sep_xyz.outputs["Z"], torso_z_hi.inputs["Value"])

    t1 = nt.nodes.new("ShaderNodeMath")
    t1.operation = "MULTIPLY"
    nt.links.new(torso_x.outputs["Result"], t1.inputs[0])
    nt.links.new(torso_z_lo.outputs["Result"], t1.inputs[1])
    pycno_region = nt.nodes.new("ShaderNodeMath")
    pycno_region.operation = "MULTIPLY"
    nt.links.new(t1.outputs["Value"], pycno_region.inputs[0])
    nt.links.new(torso_z_hi.outputs["Result"], pycno_region.inputs[1])

    # Beak & Crest keratin region (y < -0.084 OR z > 0.234)
    beak_y = nt.nodes.new("ShaderNodeMapRange")
    beak_y.clamp = True
    beak_y.inputs["From Min"].default_value = -0.080
    beak_y.inputs["From Max"].default_value = -0.098
    beak_y.inputs["To Min"].default_value = 0.0
    beak_y.inputs["To Max"].default_value = 1.0
    nt.links.new(sep_xyz.outputs["Y"], beak_y.inputs["Value"])

    crest_z = nt.nodes.new("ShaderNodeMapRange")
    crest_z.clamp = True
    crest_z.inputs["From Min"].default_value = 0.230
    crest_z.inputs["From Max"].default_value = 0.244
    crest_z.inputs["To Min"].default_value = 0.0
    crest_z.inputs["To Max"].default_value = 1.0
    nt.links.new(sep_xyz.outputs["Z"], crest_z.inputs["Value"])

    keratin_zone = nt.nodes.new("ShaderNodeMath")
    keratin_zone.operation = "MAXIMUM"
    nt.links.new(beak_y.outputs["Result"], keratin_zone.inputs[0])
    nt.links.new(crest_z.outputs["Result"], keratin_zone.inputs[1])

    # Combine scales -> pycnofibers -> keratin smoothly!
    scale_with_grain = nt.nodes.new("ShaderNodeMix")
    scale_with_grain.data_type = "FLOAT"
    scale_with_grain.inputs["Factor"].default_value = 0.12
    nt.links.new(scale_regional.outputs["Result"], scale_with_grain.inputs["A"])
    nt.links.new(micro_grain.outputs["Fac"], scale_with_grain.inputs["B"])

    scale_vs_pycno = nt.nodes.new("ShaderNodeMix")
    scale_vs_pycno.data_type = "FLOAT"
    nt.links.new(pycno_region.outputs["Value"], scale_vs_pycno.inputs["Factor"])
    nt.links.new(scale_with_grain.outputs["Result"], scale_vs_pycno.inputs["A"])
    nt.links.new(pycno_noise.outputs["Fac"], scale_vs_pycno.inputs["B"])

    height_final = nt.nodes.new("ShaderNodeMix")
    height_final.data_type = "FLOAT"
    nt.links.new(keratin_zone.outputs["Value"], height_final.inputs["Factor"])
    nt.links.new(scale_vs_pycno.outputs["Result"], height_final.inputs["A"])
    nt.links.new(keratin_h.outputs["Result"], height_final.inputs["B"])

    # Oral-cavity bump attenuation inside slender mandible trough (|x| < 0.007, -0.17 < y < -0.074, 0.204 < z < 0.212)
    oral_x = nt.nodes.new("ShaderNodeMapRange")
    oral_x.clamp = True
    oral_x.inputs["From Min"].default_value = 0.005
    oral_x.inputs["From Max"].default_value = 0.009
    oral_x.inputs["To Min"].default_value = 1.0
    oral_x.inputs["To Max"].default_value = 0.0
    nt.links.new(abs_x.outputs["Value"], oral_x.inputs["Value"])

    oral_z_lo = nt.nodes.new("ShaderNodeMapRange")
    oral_z_lo.clamp = True
    oral_z_lo.inputs["From Min"].default_value = 0.204
    oral_z_lo.inputs["From Max"].default_value = 0.2065
    oral_z_lo.inputs["To Min"].default_value = 0.0
    oral_z_lo.inputs["To Max"].default_value = 1.0
    nt.links.new(sep_xyz.outputs["Z"], oral_z_lo.inputs["Value"])

    oral_z_hi = nt.nodes.new("ShaderNodeMapRange")
    oral_z_hi.clamp = True
    oral_z_hi.inputs["From Min"].default_value = 0.2098
    oral_z_hi.inputs["From Max"].default_value = 0.2122
    oral_z_hi.inputs["To Min"].default_value = 1.0
    oral_z_hi.inputs["To Max"].default_value = 0.0
    nt.links.new(sep_xyz.outputs["Z"], oral_z_hi.inputs["Value"])

    o1 = nt.nodes.new("ShaderNodeMath")
    o1.operation = "MULTIPLY"
    nt.links.new(oral_x.outputs["Result"], o1.inputs[0])
    nt.links.new(oral_z_lo.outputs["Result"], o1.inputs[1])
    oral_mask = nt.nodes.new("ShaderNodeMath")
    oral_mask.operation = "MULTIPLY"
    nt.links.new(o1.outputs["Value"], oral_mask.inputs[0])
    nt.links.new(oral_z_hi.outputs["Result"], oral_mask.inputs[1])

    # Crisp scales (0.82), soft pycnofibers (0.58), smooth striated keratin (0.34), glossy wet oral (0.06)!
    s_vs_p_str = nt.nodes.new("ShaderNodeMix")
    s_vs_p_str.data_type = "FLOAT"
    s_vs_p_str.inputs["A"].default_value = 0.82
    s_vs_p_str.inputs["B"].default_value = 0.58
    nt.links.new(pycno_region.outputs["Value"], s_vs_p_str.inputs["Factor"])

    body_vs_ker_str = nt.nodes.new("ShaderNodeMix")
    body_vs_ker_str.data_type = "FLOAT"
    body_vs_ker_str.inputs["B"].default_value = 0.34
    nt.links.new(keratin_zone.outputs["Value"], body_vs_ker_str.inputs["Factor"])
    nt.links.new(s_vs_p_str.outputs["Result"], body_vs_ker_str.inputs["A"])

    bump_str = nt.nodes.new("ShaderNodeMix")
    bump_str.data_type = "FLOAT"
    bump_str.inputs["B"].default_value = 0.06
    nt.links.new(oral_mask.outputs["Value"], bump_str.inputs["Factor"])
    nt.links.new(body_vs_ker_str.outputs["Result"], bump_str.inputs["A"])

    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Distance"].default_value = 0.0020
    nt.links.new(bump_str.outputs["Result"], bump.inputs["Strength"])
    nt.links.new(height_final.outputs["Result"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs["BSDF"], out_n.inputs["Surface"])
    return mat


def _cycles_bake_image(targets, img_name: str, res: int, bake_type: str, is_data: bool, high_objs=None, samples: int = 16):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.use_denoising = False

    bake = scene.render.bake
    bake.margin = 12
    bake.margin_type = "EXTEND"
    bake.normal_space = "TANGENT"
    bake.use_clear = True

    img = bpy.data.images.new(img_name, width=res, height=res, alpha=False, float_buffer=True)
    img.colorspace_settings.name = "Non-Color" if is_data else "sRGB"

    if high_objs:
        bake.use_selected_to_active = True
        bake.cage_extrusion = 0.012
        bake.max_ray_distance = 0.025
        # Exploded-isolation bake so closed beak/jaw never bleeds pitch-black AO onto lower mandible!
        for idx, (low_o, high_o) in enumerate(zip(targets, high_objs, strict=True)):
            bake.use_clear = idx == 0
            for other_ho in high_objs:
                other_ho.hide_render = other_ho != high_o
            for other_lo in targets:
                other_lo.hide_render = other_lo != low_o
            mat = low_o.data.materials[0]
            nodes = mat.node_tree.nodes
            tex_node = nodes.new("ShaderNodeTexImage")
            tex_node.image = img
            nodes.active = tex_node

            bpy.ops.object.select_all(action="DESELECT")
            high_o.select_set(True)
            low_o.select_set(True)
            bpy.context.view_layer.objects.active = low_o
            bpy.ops.object.bake(type=bake_type)
            nodes.remove(tex_node)
        for other_ho in high_objs:
            other_ho.hide_render = False
        for other_lo in targets:
            other_lo.hide_render = False
    else:
        bake.use_selected_to_active = False
        for idx, low_o in enumerate(targets):
            bake.use_clear = idx == 0
            mat = low_o.data.materials[0]
            nodes = mat.node_tree.nodes
            tex_node = nodes.new("ShaderNodeTexImage")
            tex_node.image = img
            nodes.active = tex_node

            bpy.ops.object.select_all(action="DESELECT")
            low_o.select_set(True)
            bpy.context.view_layer.objects.active = low_o
            bpy.ops.object.bake(type=bake_type)
            nodes.remove(tex_node)

    return img


def _make_geom_emit_material(output_socket: str, range_min: float, range_max: float):
    """Creates a 1-sample Cycles EMIT material encoding Geometry Position or Normal into [0..1] RGB."""
    mat = bpy.data.materials.new(f"TempGeomEmit_{output_socket}")
    nt = mat.node_tree
    nt.nodes.clear()
    out_n = nt.nodes.new("ShaderNodeOutputMaterial")
    emit_n = nt.nodes.new("ShaderNodeEmission")
    geo_n = nt.nodes.new("ShaderNodeNewGeometry")
    map_n = nt.nodes.new("ShaderNodeMapRange")
    map_n.data_type = "FLOAT_VECTOR"
    map_n.clamp = True
    map_n.inputs["From Min"].default_value = (range_min, range_min, range_min)
    map_n.inputs["From Max"].default_value = (range_max, range_max, range_max)
    map_n.inputs["To Min"].default_value = (0.0, 0.0, 0.0)
    map_n.inputs["To Max"].default_value = (1.0, 1.0, 1.0)
    nt.links.new(geo_n.outputs[output_socket], map_n.inputs["Vector"])
    nt.links.new(map_n.outputs["Vector"], emit_n.inputs["Color"])
    nt.links.new(emit_n.outputs["Emission"], out_n.inputs["Surface"])
    return mat


def unwrap_and_bake_body_pbr_cycles(low_objs, high_objs, tex_size=1024):
    """
    Studio Stage 3 & 4 Realistic Winged Wildlife Pipeline for ptero_mini:
    - Clean multi-object UV unwrap with uniform texel scale
    - Headless Cycles High-to-Low Raytraced AO + 768^2 MikkTSpace Tangent Normal + 3-Channel Scale Masks
    - 768^2 RGB BaseColor + 384^2 High-Contrast Packed ORM + glTF Clearcoat & Sheen (keeps GLB <= 4.0 MiB!)
    """
    bpy.ops.object.select_all(action="DESELECT")
    for o in low_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = low_objs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.018, area_weight=0.5)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")

    high_mat = build_ptero_wildlife_high_material(emit_height=False)
    for ho in high_objs:
        ho.data.materials.clear()
        ho.data.materials.append(high_mat)

    temp_low_mat = bpy.data.materials.new("TempBakeLowMat")
    for lo in low_objs:
        lo.data.materials.clear()
        lo.data.materials.append(temp_low_mat)

    ao_img_raw = _cycles_bake_image(low_objs, "ptero_baked_ao_tmp", tex_size, "AO", is_data=True, high_objs=high_objs, samples=26)
    nrm_img_float = _cycles_bake_image(
        low_objs, "ptero_baked_nrm_tmp", tex_size, "NORMAL", is_data=True, high_objs=high_objs, samples=12
    )

    pebble_emit_mat = build_ptero_wildlife_high_material(emit_height=True)
    for ho in high_objs:
        ho.data.materials[0] = pebble_emit_mat
    pebble_img = _cycles_bake_image(low_objs, "ptero_baked_peb_tmp", tex_size, "EMIT", is_data=True, high_objs=high_objs, samples=2)

    pos_min, pos_max = -0.40, 0.40
    pos_emit_mat = _make_geom_emit_material("Position", pos_min, pos_max)
    for lo in low_objs:
        lo.data.materials[0] = pos_emit_mat
    pos_img = _cycles_bake_image(low_objs, "ptero_baked_pos_tmp", tex_size, "EMIT", is_data=True, samples=1)

    nrm_emit_mat = _make_geom_emit_material("Normal", -1.0, 1.0)
    for lo in low_objs:
        lo.data.materials[0] = nrm_emit_mat
    gnrm_img = _cycles_bake_image(low_objs, "ptero_baked_gnrm_tmp", tex_size, "EMIT", is_data=True, samples=1)

    pos_buf = np.empty(tex_size * tex_size * 4, dtype=np.float32)
    pos_img.pixels.foreach_get(pos_buf)
    pos_rgb = pos_buf.reshape((tex_size, tex_size, 4))[:, :, :3] * (pos_max - pos_min) + pos_min

    gnrm_buf = np.empty(tex_size * tex_size * 4, dtype=np.float32)
    gnrm_img.pixels.foreach_get(gnrm_buf)
    gnrm_rgb = gnrm_buf.reshape((tex_size, tex_size, 4))[:, :, :3] * 2.0 - 1.0

    pebble_buf = np.empty(tex_size * tex_size * 4, dtype=np.float32)
    pebble_img.pixels.foreach_get(pebble_buf)
    pebble_rgb = np.clip(pebble_buf.reshape((tex_size, tex_size, 4))[:, :, :3], 0.0, 1.0)
    scale_crown = pebble_rgb[:, :, 0]
    scale_groove = pebble_rgb[:, :, 1]
    cell_rand = pebble_rgb[:, :, 2]

    ao_buf = np.empty(tex_size * tex_size * 4, dtype=np.float32)
    ao_img_raw.pixels.foreach_get(ao_buf)
    ao_full = np.clip(ao_buf.reshape((tex_size, tex_size, 4))[:, :, 0], 0.0, 1.0)

    r, g, b, rough_full = eval_ptero_body_pbr(
        pos_rgb[:, :, 0],
        pos_rgb[:, :, 1],
        pos_rgb[:, :, 2],
        gnrm_rgb[:, :, 0],
        gnrm_rgb[:, :, 1],
        gnrm_rgb[:, :, 2],
        scale_crown=scale_crown,
        scale_groove=scale_groove,
        cell_rand=cell_rand,
    )

    # Warm-umber hue-shifted AO bounce (never muddy gray!)
    ao_occ = np.clip(1.0 - ao_full, 0.0, 1.0)
    r = np.clip(r * (1.0 - ao_occ * 0.28), 0.0, 1.0)
    g = np.clip(g * (1.0 - ao_occ * 0.34), 0.0, 1.0)
    b = np.clip(b * (1.0 - ao_occ * 0.40), 0.0, 1.0)

    color_rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    color_rgba[:, :, 0] = arr_srgb_to_lin(r)
    color_rgba[:, :, 1] = arr_srgb_to_lin(g)
    color_rgba[:, :, 2] = arr_srgb_to_lin(b)

    n_size = tex_size
    n_raw = np.empty(tex_size * tex_size * 4, dtype=np.float32)
    nrm_img_float.pixels.foreach_get(n_raw)
    n_final = n_raw.reshape((tex_size, tex_size, 4)).copy()

    # 512^2 packed ORM: R = Cycles AO, G = High-Contrast Biological Roughness, B = Metallic (0.0)
    r_size = 512
    idx_r = np.linspace(0, tex_size - 1, r_size).astype(np.int32)
    rough_small = rough_full[idx_r[:, None], idx_r[None, :]]
    ao_small = ao_full[idx_r[:, None], idx_r[None, :]]
    orm_rgba = np.ones((r_size, r_size, 4), dtype=np.float32)
    orm_rgba[:, :, 0] = np.clip(ao_small, 0.25, 1.0)
    orm_rgba[:, :, 1] = np.clip(rough_small + (1.0 - ao_small) * 0.07, 0.28, 0.92)
    orm_rgba[:, :, 2] = 0.0

    # Pack native RGB 8-bit PNG images (alpha=False keeps ptero_mini.glb comfortably <= 4.0 MiB!)
    col_img = bpy.data.images.new("ptero_body_basecolor", width=tex_size, height=tex_size, alpha=False)
    col_img.pixels.foreach_set(color_rgba.ravel())
    col_img.pack()

    nrm_img = bpy.data.images.new("ptero_body_normal", width=n_size, height=n_size, alpha=False)
    nrm_img.colorspace_settings.name = "Non-Color"
    nrm_img.pixels.foreach_set(n_final.ravel())
    nrm_img.pack()

    orm_img = bpy.data.images.new("ptero_body_orm", width=r_size, height=r_size, alpha=False)
    orm_img.colorspace_settings.name = "Non-Color"
    orm_img.pixels.foreach_set(orm_rgba.ravel())
    orm_img.pack()

    for tmp_img in (ao_img_raw, nrm_img_float, pebble_img, pos_img, gnrm_img):
        bpy.data.images.remove(tmp_img)
    for tmp_mat in (high_mat, pebble_emit_mat, temp_low_mat, pos_emit_mat, nrm_emit_mat):
        bpy.data.materials.remove(tmp_mat)

    mat = bpy.data.materials.new("mat_ptero_body")
    mat.diffuse_color = hex_rgba("#5A5944")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")

    col_node = nt.nodes.new("ShaderNodeTexImage")
    col_node.image = col_img
    nt.links.new(col_node.outputs["Color"], bsdf.inputs["Base Color"])

    wire_packed_orm(nt, bsdf, orm_img)

    # Living photoreal wildlife lighting response (hue-matched dark-olive velvet sheen — never chalky beige!)
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.52
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.12
        bsdf.inputs["Coat Roughness"].default_value = 0.32
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.14
        bsdf.inputs["Sheen Roughness"].default_value = 0.64
        if "Sheen Tint" in bsdf.inputs:
            bsdf.inputs["Sheen Tint"].default_value = hex_rgba("#8A7E5A")

    nrm_tex = nt.nodes.new("ShaderNodeTexImage")
    nrm_tex.image = nrm_img
    nrm_map = nt.nodes.new("ShaderNodeNormalMap")
    nrm_map.inputs["Strength"].default_value = 1.00
    nt.links.new(nrm_tex.outputs["Color"], nrm_map.inputs["Color"])
    nt.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])

    for o in low_objs:
        o.data.materials.clear()
        o.data.materials.append(mat)
    return mat


def create_ptero_dark_scales_material(tex_size=160):
    """
    Fine pebbled dark olive-charcoal reptilian scales for eyelids, wing-wrist digits & raptorial toes
    with tileable 2D Voronoi albedo + OpenGL tangent normal map + Clearcoat & Sheen!
    """
    rng = np.random.default_rng(109)
    cells = 22
    pts = rng.uniform(0.14, 0.86, size=(cells, cells, 2)).astype(np.float32)

    ys, xs = np.mgrid[0:tex_size, 0:tex_size].astype(np.float32)
    gx = (xs / tex_size) * cells
    gy = (ys / tex_size) * cells
    ix = np.floor(gx).astype(np.int32)
    iy = np.floor(gy).astype(np.int32)

    d1 = np.full((tex_size, tex_size), 1e9, dtype=np.float32)
    d2 = np.full((tex_size, tex_size), 1e9, dtype=np.float32)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            nx_i = (ix + dx) % cells
            ny_i = (iy + dy) % cells
            px = (ix + dx) + pts[ny_i, nx_i, 0]
            py = (iy + dy) + pts[ny_i, nx_i, 1]
            dist = np.sqrt((gx - px) ** 2 + (gy - py) ** 2)
            closer = dist < d1
            d2 = np.where(closer, d1, np.minimum(d2, dist))
            d1 = np.where(closer, dist, d1)

    edge = np.clip((d2 - d1) * 1.9, 0.0, 1.0)
    edge_bevel = edge * edge * (3.0 - 2.0 * edge)
    dome = np.clip(1.0 - d1 * 1.15, 0.0, 1.0)
    height = np.clip(0.62 * edge_bevel + 0.38 * dome, 0.0, 1.0)

    groove = np.clip((0.30 - edge) / 0.30, 0.0, 1.0)
    crown = np.clip((height - 0.55) / 0.45, 0.0, 1.0)
    # Matches #3B3C30 dark olive-slate eyelid/toe tone in linear-calibrated sRGB buffer
    r = np.clip(0.24 * (1.0 - groove * 0.28 + crown * 0.14), 0.0, 1.0)
    g = np.clip(0.245 * (1.0 - groove * 0.28 + crown * 0.14), 0.0, 1.0)
    b = np.clip(0.195 * (1.0 - groove * 0.32 + crown * 0.10), 0.0, 1.0)

    col_rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    col_rgba[:, :, 0] = r
    col_rgba[:, :, 1] = g
    col_rgba[:, :, 2] = b

    col_img = bpy.data.images.new("ptero_dark_scales_tex", width=tex_size, height=tex_size, alpha=False)
    col_img.pixels.foreach_set(col_rgba.ravel())
    col_img.pack()

    nrm_rgba = height_to_tangent_normal_rgb(height, strength=2.4)
    nrm_img = bpy.data.images.new("ptero_dark_scales_normal", width=tex_size, height=tex_size, alpha=False)
    nrm_img.colorspace_settings.name = "Non-Color"
    nrm_img.pixels.foreach_set(nrm_rgba.ravel())
    nrm_img.pack()

    mat = bpy.data.materials.new("mat_ptero_dark_scales")
    mat.diffuse_color = hex_rgba("#3B3C30")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.52
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.50
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.12
        bsdf.inputs["Coat Roughness"].default_value = 0.32
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.10
        bsdf.inputs["Sheen Roughness"].default_value = 0.64
        if "Sheen Tint" in bsdf.inputs:
            bsdf.inputs["Sheen Tint"].default_value = hex_rgba("#585842")

    col_node = nt.nodes.new("ShaderNodeTexImage")
    col_node.image = col_img
    nt.links.new(col_node.outputs["Color"], bsdf.inputs["Base Color"])

    nrm_tex = nt.nodes.new("ShaderNodeTexImage")
    nrm_tex.image = nrm_img
    nrm_map = nt.nodes.new("ShaderNodeNormalMap")
    nrm_map.inputs["Strength"].default_value = 0.72
    nt.links.new(nrm_tex.outputs["Color"], nrm_map.inputs["Color"])
    nt.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def create_ptero_claw_material(tex_size=160):
    """Striated smoked-obsidian horn keratin for hooked raptorial talons & wing claws."""
    ys, xs = np.mgrid[0:tex_size, 0:tex_size].astype(np.float32)
    u = xs / tex_size
    v = ys / tex_size

    striations = (
        0.52 * np.sin(u * 2.0 * math.pi * 16.0 + np.sin(v * 2.0 * math.pi * 3.0) * 0.8)
        + 0.30 * np.sin(u * 2.0 * math.pi * 34.0 - v * 2.0 * math.pi * 2.0)
        + 0.18 * np.cos(v * 2.0 * math.pi * 6.0)
    )
    height = np.clip(0.5 + 0.38 * striations, 0.0, 1.0)

    col_rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    col_rgba[:, :, 0] = np.clip(0.14 + 0.07 * (height - 0.5), 0.0, 1.0)
    col_rgba[:, :, 1] = np.clip(0.125 + 0.06 * (height - 0.5), 0.0, 1.0)
    col_rgba[:, :, 2] = np.clip(0.105 + 0.05 * (height - 0.5), 0.0, 1.0)

    col_img = bpy.data.images.new("ptero_claws_tex", width=tex_size, height=tex_size, alpha=False)
    col_img.pixels.foreach_set(col_rgba.ravel())
    col_img.pack()

    nrm_rgba = height_to_tangent_normal_rgb(height, strength=2.0)
    nrm_img = bpy.data.images.new("ptero_claws_normal", width=tex_size, height=tex_size, alpha=False)
    nrm_img.colorspace_settings.name = "Non-Color"
    nrm_img.pixels.foreach_set(nrm_rgba.ravel())
    nrm_img.pack()

    mat = bpy.data.materials.new("mat_ptero_claws")
    mat.diffuse_color = hex_rgba("#1D1B18")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.26
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.34
        bsdf.inputs["Coat Roughness"].default_value = 0.18

    col_node = nt.nodes.new("ShaderNodeTexImage")
    col_node.image = col_img
    nt.links.new(col_node.outputs["Color"], bsdf.inputs["Base Color"])

    nrm_tex = nt.nodes.new("ShaderNodeTexImage")
    nrm_tex.image = nrm_img
    nrm_map = nt.nodes.new("ShaderNodeNormalMap")
    nrm_map.inputs["Strength"].default_value = 0.58
    nt.links.new(nrm_tex.outputs["Color"], nrm_map.inputs["Color"])
    nt.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


# ==============================================================================
# 4. GOLDEN-AMBER RAPTORIAL EYES, LATERAL EYELID HOODS, ARCHED TALONS & TONGUE
# ==============================================================================
def create_realistic_raptor_eye_material(tex_size=384):
    ys, xs = np.mgrid[0:tex_size, 0:tex_size].astype(np.float32)
    u = xs / (tex_size - 1)
    v = ys / (tex_size - 1)
    dx = (u - 0.5) * 2.0
    dy = (v - 0.5) * 2.0
    r_dist = np.sqrt(dx * dx + dy * dy)
    ang = np.arctan2(dy, dx)

    col_r = np.full((tex_size, tex_size), 0.10, dtype=np.float32)
    col_g = np.full((tex_size, tex_size), 0.09, dtype=np.float32)
    col_b = np.full((tex_size, tex_size), 0.07, dtype=np.float32)

    fibers = 0.5 + 0.5 * np.sin(ang * 44.0 + np.sin(ang * 15.0) * 1.4 + r_dist * 14.0)
    fine_fibers = 0.5 + 0.5 * np.sin(ang * 98.0 - r_dist * 28.0)
    iris_mask = r_dist < 0.74
    t_r = np.clip(r_dist / 0.74, 0.0, 1.0)

    ir_r = (0.95 - 0.18 * t_r) * (0.82 + 0.20 * fibers + 0.08 * fine_fibers)
    ir_g = (0.80 - 0.22 * t_r) * (0.80 + 0.22 * fibers + 0.08 * fine_fibers)
    ir_b = (0.28 - 0.14 * t_r) * (0.75 + 0.18 * fibers)

    limbal = smoothstep_np(0.56, 0.73, r_dist)
    ir_r = ir_r * (1.0 - limbal * 0.85) + 0.04 * (limbal * 0.85)
    ir_g = ir_g * (1.0 - limbal * 0.85) + 0.03 * (limbal * 0.85)
    ir_b = ir_b * (1.0 - limbal * 0.86) + 0.02 * (limbal * 0.86)

    top_shadow = smoothstep_np(0.16, 0.65, dy) * 0.36
    ir_r *= 1.0 - top_shadow
    ir_g *= 1.0 - top_shadow
    ir_b *= 1.0 - top_shadow

    col_r = np.where(iris_mask, np.clip(ir_r, 0.0, 1.0), col_r)
    col_g = np.where(iris_mask, np.clip(ir_g, 0.0, 1.0), col_g)
    col_b = np.where(iris_mask, np.clip(ir_b, 0.0, 1.0), col_b)

    pupil_r = np.sqrt((dx * 1.04) ** 2 + (dy * 0.98) ** 2)
    pupil_edge = 1.0 - smoothstep_np(0.37, 0.41, pupil_r)
    col_r = col_r * (1.0 - pupil_edge) + 0.012 * pupil_edge
    col_g = col_g * (1.0 - pupil_edge) + 0.012 * pupil_edge
    col_b = col_b * (1.0 - pupil_edge) + 0.015 * pupil_edge

    c1 = np.exp(-(((dx + 0.18) ** 2 + (dy - 0.20) ** 2) / (0.068**2))) * 0.95
    c2 = np.exp(-(((dx - 0.18) ** 2 + (dy + 0.18) ** 2) / (0.035**2))) * 0.30
    catch = np.clip(c1 + c2, 0.0, 1.0)
    col_r = np.clip(col_r + catch, 0.0, 1.0)
    col_g = np.clip(col_g + catch, 0.0, 1.0)
    col_b = np.clip(col_b + catch, 0.0, 1.0)

    rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    rgba[:, :, 0] = arr_srgb_to_lin(col_r)
    rgba[:, :, 1] = arr_srgb_to_lin(col_g)
    rgba[:, :, 2] = arr_srgb_to_lin(col_b)

    img = bpy.data.images.new("ptero_raptor_eye", width=tex_size, height=tex_size, alpha=False)
    img.pixels.foreach_set(rgba.ravel())
    img.pack()

    mat = bpy.data.materials.new("mat_ptero_eye")
    mat.diffuse_color = hex_rgba("#D69E2E")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.08
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.70
        bsdf.inputs["Coat Roughness"].default_value = 0.04

    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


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


def build_eyes_and_eyelids(mat_eye, mat_dark_scales):
    """
    Builds glossy golden-amber eyes AND laterally-oriented hollow upper eyelid hoods
    aligned with each eye's exact `look_dir` hinge axis so +rotX closes the eyelid
    100% cleanly down across the iris on both L and R!
    """
    out = []
    eye_rad = 0.0076
    for side, center, look_dir in [
        ("L", EYE_CENTER_L, EYE_LOOK_L),
        ("R", EYE_CENTER_R, EYE_LOOK_R),
    ]:
        world_down = Vector((0.0, 0.0, -1.0))
        # Exact bone frame of eyelid_L/R: Y = look_dir, Z ≈ world_down, X = Y × Z
        x_axis = look_dir.cross(world_down).normalized()
        z_down = x_axis.cross(look_dir).normalized()
        true_up = -z_down

        # Glossy eyeball with Azimuthal Equidistant Polar spherical UVs (0 zero-area UV tris & circular iris!)
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=22, v_segments=16, radius=eye_rad)
        uv_layer = bm.loops.layers.uv.new("UVMap")
        for v in bm.verts:
            v.co += center
        for f in bm.faces:
            for lp in f.loops:
                rel = (lp.vert.co - center).normalized()
                fwd = rel.dot(look_dir)
                lx = rel.dot(x_axis)
                ly = rel.dot(true_up)
                ang = math.atan2(ly, lx)
                theta = math.acos(max(-1.0, min(1.0, fwd)))
                if theta <= math.pi * 0.52:
                    r_uv = 0.485 * (theta / (math.pi * 0.52))
                    u = 0.5 + math.cos(ang) * r_uv
                    v_uv = 0.5 + math.sin(ang) * r_uv
                else:
                    # Smooth non-degenerate dark-sclera projection on back hemisphere
                    back_t = (theta - math.pi * 0.52) / (math.pi * 0.48)
                    r_back = 0.012 + 0.018 * (1.0 - back_t)
                    u = 0.04 + math.cos(ang) * r_back
                    v_uv = 0.04 + math.sin(ang) * r_back
                lp[uv_layer].uv = (u, v_uv)
        eye_obj = create_mesh_object(f"ptero_eye_{side}", bm)
        clean_mesh_geometry(eye_obj)
        eye_obj.data.materials.append(mat_eye)
        assign_const_or_fn_weights(eye_obj, {f"eye_{side}": 1.0})
        out.append(eye_obj)

        # Full lateral reptilian upper eyelid dome built in RIGHT-HANDED bone frame (x_axis, look_dir, z_down)!
        # Here +Y = look_dir, +Z = DOWN, -Z = UP, and det(basis) = +1.
        # Strictly concentric 1.75mm radial offset (~1.0mm+ Quest 3 stereo clearance) & deep rear hood (-0.85R)
        # tucked inside the brow at rest (-54deg around +X), so +66..+70deg bone rotX seals 100% cleanly downward!
        bm_lid = bmesh.new()
        lid_rad = eye_rad + 0.00175
        bmesh.ops.create_uvsphere(bm_lid, u_segments=24, v_segments=16, radius=lid_rad)
        del_verts = [v for v in bm_lid.verts if v.co.z > 0.0014 or v.co.y < -lid_rad * 0.85]
        bmesh.ops.delete(bm_lid, geom=del_verts, context="VERTS")

        basis_rh = Matrix((x_axis, look_dir, z_down)).transposed()
        rest_open_rot = Matrix.Rotation(math.radians(-54.0), 3, "X")
        for v in bm_lid.verts:
            p_tilted = rest_open_rot @ v.co
            v.co = (basis_rh @ p_tilted) + center

        lid_obj = create_mesh_object(f"ptero_eyelid_{side}", bm_lid)
        clean_mesh_geometry(lid_obj)
        lid_obj.data.materials.append(mat_dark_scales)
        assign_const_or_fn_weights(lid_obj, {f"eyelid_{side}": 1.0})
        out.append(lid_obj)
    return out


def build_claws_talons_and_tongue(mat_claws, mat_dark_scales, mat_tongue):
    """Sculpts anatomical hooked wing-wrist claws, arched 4-toed raptorial feet & tucked tongue."""
    out = []

    # 1. Articulated 3-fingered pterosaur hand (carpal palm pad + graduated phalanges + curved obsidian claws)
    #    Pinned 100% to wing_forearm_{side} (carpal/metacarpal wrist end) so folding the 4th wing finger NEVER
    #    shrinks, twists, or drags the hand into the wing membrane!
    for side, s in [("L", 1.0), ("R", -1.0)]:
        bm_dig = bmesh.new()
        bm_cl = bmesh.new()
        # Anterior-ventral face of the carpal wrist knuckle (strictly in front of wing spar & membrane!)
        wrist = Vector((s * 0.161, -0.0405, 0.1668))
        # Subtle sculpted carpal hand pad fusing the 3 fingers seamlessly into the front of the wrist
        add_sculpt_blob(bm_dig, wrist + Vector((0.0, 0.0015, -0.0005)), (0.0056, 0.0046, 0.0042), seg=8, rings=6)
        # (base, knuckle_mid, distal_tip, claw_tip) — delicate graduated digits I-III curving forward-outward-down
        # In rest/flight they sweep cleanly forward-outward off the wrist bend; when perched they curl gracefully
        # forward-and-downward in front of the wing membrane!
        finger_specs = [
            # Digit I (inner, shortest climbing finger)
            (
                Vector((s * -0.0028, -0.0018, -0.0008)),
                Vector((s * 0.0010, -0.0074, -0.0036)),
                Vector((s * 0.0036, -0.0114, -0.0064)),
                Vector((s * 0.0044, -0.0134, -0.0102)),
            ),
            # Digit II (middle climbing finger)
            (
                Vector((s * 0.0008, -0.0022, -0.0008)),
                Vector((s * 0.0058, -0.0086, -0.0038)),
                Vector((s * 0.0094, -0.0134, -0.0070)),
                Vector((s * 0.0106, -0.0156, -0.0112)),
            ),
            # Digit III (outer, longest climbing finger)
            (
                Vector((s * 0.0042, -0.0014, -0.0005)),
                Vector((s * 0.0098, -0.0078, -0.0034)),
                Vector((s * 0.0138, -0.0124, -0.0064)),
                Vector((s * 0.0152, -0.0144, -0.0104)),
            ),
        ]
        for p0, p1, p2, p3 in finger_specs:
            add_sculpt_capsule(bm_dig, wrist + p0, wrist + p1, 0.0020, 0.0015, seg=7, rings=2, cap_seg=6, cap_rings=4)
            add_sculpt_blob(bm_dig, wrist + p1, (0.0017, 0.0018, 0.0016), seg=7, rings=4)
            add_sculpt_capsule(bm_dig, wrist + p1, wrist + p2, 0.00145, 0.0011, seg=7, rings=2, cap_seg=6, cap_rings=4)
            add_sculpt_capsule(bm_cl, wrist + p2 * 0.96, wrist + p3, 0.0011, 0.00036, seg=6, rings=2, cap_seg=5, cap_rings=3)
        dig_obj = create_mesh_object(f"ptero_wing_digits_{side}", bm_dig)
        clean_mesh_geometry(dig_obj)
        dig_obj.data.materials.append(mat_dark_scales)
        assign_const_or_fn_weights(dig_obj, {f"wing_forearm_{side}": 1.0})
        out.append(dig_obj)

        cl_obj = create_mesh_object(f"ptero_wing_claws_{side}", bm_cl)
        clean_mesh_geometry(cl_obj)
        cl_obj.data.materials.append(mat_claws)
        assign_const_or_fn_weights(cl_obj, {f"wing_forearm_{side}": 1.0})
        out.append(cl_obj)

    # 2. Anatomical arched 4-toed raptorial feet with phalanx knuckles & curved talons emerging organically!
    for side, s in [("L", 1.0), ("R", -1.0)]:
        ankle = Vector((s * 0.027, 0.017, 0.0095))
        bm_toes = bmesh.new()
        bm_talons = bmesh.new()
        # Foot pad arch under ankle
        add_sculpt_blob(bm_toes, ankle + Vector((0.0, -0.004, -0.002)), (0.0072, 0.0085, 0.0044), seg=10, rings=6)
        toe_defs = [
            # (knuckle1, knuckle2, talon_mid, talon_tip)
            (
                Vector((s * -0.008, -0.015, -0.001)),
                Vector((s * -0.010, -0.028, -0.0045)),
                Vector((s * -0.0105, -0.034, -0.0055)),
                Vector((s * -0.011, -0.037, -0.0085)),
            ),
            (
                Vector((s * 0.000, -0.017, -0.0005)),
                Vector((s * 0.000, -0.033, -0.0045)),
                Vector((s * 0.000, -0.039, -0.0055)),
                Vector((s * 0.000, -0.043, -0.0085)),
            ),
            (
                Vector((s * 0.008, -0.015, -0.001)),
                Vector((s * 0.010, -0.027, -0.0045)),
                Vector((s * 0.0105, -0.033, -0.0055)),
                Vector((s * 0.011, -0.036, -0.0085)),
            ),
            # Rear grasping hallux
            (
                Vector((s * -0.002, 0.012, -0.002)),
                Vector((s * -0.002, 0.021, -0.0048)),
                Vector((s * -0.002, 0.025, -0.0062)),
                Vector((s * -0.002, 0.028, -0.0085)),
            ),
        ]
        for k1, k2, t_mid, tip in toe_defs:
            p_base = ankle + Vector((k1.x * 0.25, k1.y * 0.25, -0.0018))
            add_sculpt_capsule(bm_toes, p_base, ankle + k1, 0.0036, 0.0029, seg=8, rings=2, cap_seg=6, cap_rings=4)
            add_sculpt_blob(bm_toes, ankle + k1, (0.0031, 0.0033, 0.0029), seg=8, rings=5)
            add_sculpt_capsule(bm_toes, ankle + k1, ankle + k2, 0.0028, 0.0022, seg=8, rings=2, cap_seg=6, cap_rings=4)
            # Curved hooked talon emerging from inside knuckle 2 tip
            add_sculpt_capsule(bm_talons, ankle + k2 * 0.96, ankle + t_mid, 0.0020, 0.0013, seg=7, rings=2, cap_seg=5, cap_rings=3)
            add_sculpt_capsule(bm_talons, ankle + t_mid, ankle + tip, 0.0013, 0.00045, seg=7, rings=2, cap_seg=5, cap_rings=3)

        toes_obj = create_mesh_object(f"ptero_toes_{side}", bm_toes)
        clean_mesh_geometry(toes_obj)
        toes_obj.data.materials.append(mat_dark_scales)
        assign_const_or_fn_weights(toes_obj, {f"foot_{side}": 1.0})
        out.append(toes_obj)

        talons_obj = create_mesh_object(f"ptero_talons_{side}", bm_talons)
        clean_mesh_geometry(talons_obj)
        talons_obj.data.materials.append(mat_claws)
        assign_const_or_fn_weights(talons_obj, {f"foot_{side}": 1.0})
        out.append(talons_obj)

    # 3. Slender realistic tongue tucked inside lower mandible
    bm_t = bmesh.new()
    add_sculpt_capsule(
        bm_t, (0.0, -0.084, 0.2068), (0.0, -0.150, 0.2065), 0.0038, 0.0013, seg=8, rings=4, scale_xy=(1.1, 0.55), cap_seg=6, cap_rings=4
    )
    tongue_obj = create_mesh_object("ptero_tongue", bm_t)
    clean_mesh_geometry(tongue_obj)
    tongue_obj.data.materials.append(mat_tongue)
    assign_const_or_fn_weights(tongue_obj, {"jaw": 1.0})
    out.append(tongue_obj)

    return out


# ==============================================================================
# 5. STAGE 5 — CLEAN ANATOMICAL SKINNING (<=4 INFLUENCES) & 3 LIGHTWEIGHT MORPHS
# ==============================================================================
def finalize_weights(obj, smooth_factor=0.42, smooth_repeat=2):
    """Smooths weights, enforces WebGL/glTF <= 4 bone influences/vertex, and normalizes."""
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
    if smooth_repeat > 0:
        bpy.ops.object.vertex_group_smooth(group_select_mode="ALL", factor=smooth_factor, repeat=smooth_repeat)
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    bpy.ops.object.mode_set(mode="OBJECT")


def skin_ptero_body(body_obj):
    def body_weight_fn(co: Vector):
        x, y, z = co.x, co.y, co.z
        side = "L" if x >= 0 else "R"
        ax = abs(x)

        # 1. ENTIRE SKULL, BLADE CREST & UPPER BEAK -> 100% rigid "head"
        if (y < -0.064 and z > 0.188) or z >= 0.214:
            if y >= -0.068 and z < 0.222:
                w_head = smoothstep_scalar(0.204, 0.220, z)
                return {"head": w_head, "neck": 1.0 - w_head}
            return {"head": 1.0}

        # 2. Outstretched wing spars (strict lateral guard |x| > 0.032 and z > 0.132 prevents neck/torso spikes!)
        #    Crisp elbow & carpal wrist hinge falloffs so 132deg wing folds never collapse or shear the wrist!
        if ax > 0.032 and z > 0.132:
            w_chest = 1.0 - smoothstep_scalar(0.032, 0.050, ax)
            w_up = smoothstep_scalar(0.032, 0.050, ax) * (1.0 - smoothstep_scalar(0.080, 0.096, ax))
            w_fo = smoothstep_scalar(0.080, 0.096, ax) * (1.0 - smoothstep_scalar(0.156, 0.168, ax))
            w_ha = smoothstep_scalar(0.156, 0.168, ax) * (1.0 - smoothstep_scalar(0.246, 0.270, ax))
            w_ti = smoothstep_scalar(0.246, 0.270, ax)
            return {
                "chest": w_chest,
                f"wing_upper_{side}": w_up,
                f"wing_forearm_{side}": w_fo,
                f"wing_hand_{side}": w_ha,
                f"wing_tip_{side}": w_ti,
            }

        # 3. Hind legs
        if z < 0.092 and y < 0.052 and (z < 0.068 or ax > 0.016):
            w_foot = 1.0 - smoothstep_scalar(0.010, 0.022, z)
            w_shin = smoothstep_scalar(0.010, 0.022, z) * (1.0 - smoothstep_scalar(0.040, 0.054, z))
            w_thigh = smoothstep_scalar(0.040, 0.054, z) * (1.0 - smoothstep_scalar(0.074, 0.092, z))
            w_hips = smoothstep_scalar(0.074, 0.092, z)
            return {
                f"foot_{side}": w_foot,
                f"shin_{side}": w_shin,
                f"thigh_{side}": w_thigh,
                "hips": w_hips,
            }

        # 4. Short aerodynamic tail
        if y > 0.040 and z < 0.125:
            w_hips = 1.0 - smoothstep_scalar(0.038, 0.062, y)
            w_t1 = smoothstep_scalar(0.038, 0.062, y) * (1.0 - smoothstep_scalar(0.082, 0.104, y))
            w_t2 = smoothstep_scalar(0.082, 0.104, y)
            return {"hips": w_hips, "tail_01": w_t1, "tail_02": w_t2}

        # 5. Core spine & S-curved neck
        w_hips = 1.0 - smoothstep_scalar(0.098, 0.126, z)
        w_spine = smoothstep_scalar(0.094, 0.122, z) * (1.0 - smoothstep_scalar(0.136, 0.158, z))
        w_chest = smoothstep_scalar(0.132, 0.154, z) * (1.0 - smoothstep_scalar(0.168, 0.184, z))
        w_neck = smoothstep_scalar(0.166, 0.184, z) * (1.0 - smoothstep_scalar(0.204, 0.220, z))
        w_head = smoothstep_scalar(0.204, 0.220, z)
        return {"hips": w_hips, "spine": w_spine, "chest": w_chest, "neck": w_neck, "head": w_head}

    assign_const_or_fn_weights(body_obj, body_weight_fn)
    finalize_weights(body_obj, smooth_factor=0.38, smooth_repeat=2)

    # Re-pin rigid anterior carpal knuckle & 4th wing-finger shaft after smoothing so wrist bends crisply!
    for v in body_obj.data.vertices:
        ax = abs(v.co.x)
        if v.co.z <= 0.132:
            continue
        side = "L" if v.co.x >= 0 else "R"
        # Anterior wrist knuckle (where 3-fingered hand attaches) stays 100% wing_forearm
        if 0.140 <= ax <= 0.162 and v.co.y < -0.0365:
            for vg in body_obj.vertex_groups:
                vg.remove([v.index])
            body_obj.vertex_groups[f"wing_forearm_{side}"].add([v.index], 1.0, "REPLACE")
        # Rigid 4th wing-finger shaft stays cleanly on wing_hand (zero forearm bleed!)
        elif 0.172 <= ax <= 0.242:
            for vg in body_obj.vertex_groups:
                vg.remove([v.index])
            body_obj.vertex_groups[f"wing_hand_{side}"].add([v.index], 1.0, "REPLACE")


def skin_propatagium(pro_obj):
    """
    1:1 arm-matched skinning for the anterior propatagium (shoulder -> elbow -> distal forearm).
    ZERO wing_hand weight so it folds cleanly inside the anterior elbow crook and never pierces the arm!
    """
    def pro_weight_fn(co: Vector):
        side = "L" if co.x >= 0 else "R"
        ax = abs(co.x)
        w_chest = 1.0 - smoothstep_scalar(0.036, 0.056, ax)
        w_up = smoothstep_scalar(0.036, 0.056, ax) * (1.0 - smoothstep_scalar(0.080, 0.098, ax))
        w_fo = smoothstep_scalar(0.080, 0.098, ax)
        return {
            "chest": w_chest,
            f"wing_upper_{side}": w_up,
            f"wing_forearm_{side}": w_fo,
        }

    assign_const_or_fn_weights(pro_obj, pro_weight_fn)
    finalize_weights(pro_obj, smooth_factor=0.30, smooth_repeat=1)


def skin_wing_membranes(mem_obj):
    """
    Physically-based chordwise (u, v) membrane skinning:
    - Leading edge (v = 0) matches the posterior spar bones 1:1 (zero tearing or arm penetration).
    - Elastic trailing edge (v -> 1) NEVER cantilevers rigidly perpendicular off wing_hand (which would swing
      132deg forward straight through the forearm when folded!); instead, trailing outer chord smoothly shares
      weight with wing_forearm/hips/thigh, tapering back to 100% wing_tip at the wingtip (u -> 1.0)!
    """
    uv_layer = mem_obj.data.uv_layers.active.data
    vert_uv = {}
    for poly in mem_obj.data.polygons:
        for vi, li in zip(poly.vertices, poly.loop_indices, strict=True):
            if vi not in vert_uv:
                uv = uv_layer[li].uv
                u = max(0.0, min(1.0, (uv.x - 0.02) / 0.96))
                v = max(0.0, min(1.0, (uv.y - 0.02) / 0.94))
                vert_uv[vi] = (u, v)

    groups = {}
    for v_obj in mem_obj.data.vertices:
        idx = v_obj.index
        co = v_obj.co
        side = "L" if co.x >= 0 else "R"
        u, v = vert_uv.get(idx, (0.5, 0.5))

        # 1. Exact spar-matched weights along the leading edge (v = 0)
        ax = abs(co.x)
        w_chest_le = 1.0 - smoothstep_scalar(0.032, 0.052, ax)
        w_up_le = smoothstep_scalar(0.032, 0.052, ax) * (1.0 - smoothstep_scalar(0.078, 0.098, ax))
        w_fo_le = smoothstep_scalar(0.078, 0.098, ax) * (1.0 - smoothstep_scalar(0.154, 0.170, ax))
        w_ha_le = smoothstep_scalar(0.154, 0.170, ax) * (1.0 - smoothstep_scalar(0.246, 0.272, ax))
        w_ti_le = smoothstep_scalar(0.246, 0.272, ax)

        # 2. Elastic trailing-edge anchor weights (v = 1)
        #    - Inner (u < 0.25): anchored to thigh / hips / chest
        #    - Mid (0.25..0.68): bridges smoothly from thigh/hips into elbow/forearm (stays strictly BEHIND arm!)
        #    - Outer (0.68..1.0): bridges smoothly into wing_tip as chord tapers to the wingtip!
        w_thigh_te = 1.0 - smoothstep_scalar(0.12, 0.44, u)
        w_hips_te = smoothstep_scalar(0.06, 0.24, u) * (1.0 - smoothstep_scalar(0.46, 0.72, u))
        w_fo_te = smoothstep_scalar(0.24, 0.50, u) * (1.0 - smoothstep_scalar(0.74, 0.94, u))
        w_ha_te = smoothstep_scalar(0.62, 0.80, u) * (1.0 - smoothstep_scalar(0.86, 0.98, u))
        w_ti_te = smoothstep_scalar(0.76, 0.96, u)

        # Smooth chordwise blend (keep leading 12% locked tightly to spar bones so zero gap!)
        v_blend = smoothstep_scalar(0.06, 0.88, v)
        # Near the very root (u < 0.12), let flank anchor cleanly to chest/hips/thigh
        root_body = 1.0 - smoothstep_scalar(0.02, 0.14, u)

        wdict = {
            f"thigh_{side}": (1.0 - v_blend) * (root_body * (1.0 - smoothstep_scalar(0.074, 0.114, co.z))) + v_blend * w_thigh_te,
            "hips": (1.0 - v_blend) * (root_body * smoothstep_scalar(0.074, 0.114, co.z) * (1.0 - smoothstep_scalar(0.114, 0.148, co.z))) + v_blend * w_hips_te,
            "chest": (1.0 - v_blend) * max(w_chest_le, root_body * smoothstep_scalar(0.114, 0.148, co.z)),
            f"wing_upper_{side}": (1.0 - v_blend) * w_up_le * (1.0 - root_body * 0.5),
            f"wing_forearm_{side}": (1.0 - v_blend) * w_fo_le + v_blend * w_fo_te,
            f"wing_hand_{side}": (1.0 - v_blend) * w_ha_le + v_blend * w_ha_te,
            f"wing_tip_{side}": (1.0 - v_blend) * w_ti_le + v_blend * w_ti_te,
        }
        # Keep top 4 influences cleanly before normalization
        top4 = sorted(((k, val) for k, val in wdict.items() if val > 1e-4), key=lambda kv: kv[1], reverse=True)[:4]
        total = sum(val for _, val in top4)
        if total <= 0:
            continue
        for bname, val in top4:
            if bname not in groups:
                groups[bname] = mem_obj.vertex_groups.get(bname) or mem_obj.vertex_groups.new(name=bname)
            groups[bname].add([idx], val / total, "REPLACE")

    finalize_weights(mem_obj, smooth_factor=0.38, smooth_repeat=2)


def _eval_folded_trailing_curve(u: float, side_sign: float, p_ti: Vector) -> Vector:
    """
    Anatomical perched folded trailing-edge curve in posed world space (hand_perch f1).
    Runs strictly POSTERIOR (+Y >= +0.022) to the humerus, elbow, forearm & 3-fingered hand,
    sweeping cleanly from the thigh up behind the rising 4th wing finger to the wingtip!
    """
    pts = [
        (0.00, Vector((side_sign * 0.026, 0.022, 0.104))),
        (0.14, Vector((side_sign * 0.032, 0.028, 0.068))),
        (0.36, Vector((side_sign * 0.056, 0.036, 0.056))),
        (0.56, Vector((side_sign * 0.074, 0.034, 0.078))),
        (0.78, Vector((side_sign * 0.088, 0.048, 0.138))),
        (1.00, p_ti.copy()),
    ]
    for i in range(len(pts) - 1):
        u0, p0 = pts[i]
        u1, p1 = pts[i + 1]
        if u <= u1 or i == len(pts) - 2:
            t = max(0.0, min(1.0, (u - u0) / max(1e-6, u1 - u0)))
            return p0.lerp(p1, t)
    return pts[-1][1]


def add_ptero_shape_keys(ptero_mesh, arm_obj):
    """
    Adds 5 lightweight glTF Morph Targets (<= 5 Quest 3 budget):
      1. wing_fold_drape — exact inverse-skinned Pose-Space Deformation (PSD) sculpting the folded
                           patagium into a sleek pleated pouch strictly BEHIND the arm & 3-fingered hand!
      2. blink_crescent  — warm relaxed lower-cheek lift during pet_purr & sleep_loop
      3. brow_fierce     — subtle predatory brow furrow during trick_rawr & stalk_crouch
      4. happy_smile     — warm cheek/beak-corner lift for joy, singing & grooming!
      5. puff_cheeks     — cute puffed cheek/gular pouch for full-tummy decline & sneeze inhale!
    """
    ptero_mesh.shape_key_add(name="Basis", from_mix=False)
    sk_drape = ptero_mesh.shape_key_add(name="wing_fold_drape", from_mix=False)
    sk_blink = ptero_mesh.shape_key_add(name="blink_crescent", from_mix=False)
    sk_brow = ptero_mesh.shape_key_add(name="brow_fierce", from_mix=False)
    sk_smile = ptero_mesh.shape_key_add(name="happy_smile", from_mix=False)
    sk_puff = ptero_mesh.shape_key_add(name="puff_cheeks", from_mix=False)

    # Identify vertices belonging to mat_ptero_membrane & mat_ptero_body (never distort rigid eyeballs/eyelids!)
    mem_mat_idx = next(
        (i for i, m in enumerate(ptero_mesh.data.materials) if m and m.name == "mat_ptero_membrane"),
        -1,
    )
    body_mat_idx = next(
        (i for i, m in enumerate(ptero_mesh.data.materials) if m and m.name == "mat_ptero_body"),
        -1,
    )
    uv_layer = ptero_mesh.data.uv_layers.active.data
    mem_vert_uv = {}
    body_verts = set()
    for poly in ptero_mesh.data.polygons:
        if poly.material_index == mem_mat_idx:
            for vi, li in zip(poly.vertices, poly.loop_indices, strict=True):
                if vi not in mem_vert_uv:
                    uv = uv_layer[li].uv
                    u = max(0.0, min(1.0, (uv.x - 0.02) / 0.96))
                    v = max(0.0, min(1.0, (uv.y - 0.02) / 0.94))
                    mem_vert_uv[vi] = (u, v)
        elif poly.material_index == body_mat_idx:
            body_verts.update(poly.vertices)

    # Pose armature temporarily to canonical perched hand_perch f1 pose to solve exact PSD morph deltas!
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)
    arm_obj.pose.bones["hips"].rotation_euler = (math.radians(2.0), 0.0, 0.0)
    arm_obj.pose.bones["spine"].rotation_euler = (math.radians(3.0), 0.0, 0.0)
    fold_pose = _folded_wings(0.97)
    for bname, vals in fold_pose.items():
        if bname in arm_obj.pose.bones and "rot" in vals:
            rx, ry, rz = vals["rot"]
            arm_obj.pose.bones[bname].rotation_euler = (math.radians(rx), math.radians(ry), math.radians(rz))
    bpy.context.view_layer.update()

    bone_mats = {
        pb.name: (pb.matrix @ pb.bone.matrix_local.inverted())
        for pb in arm_obj.pose.bones
    }
    vg_names = {vg.index: vg.name for vg in ptero_mesh.vertex_groups}

    def eval_lbs_matrix(vert) -> Matrix:
        m = Matrix(((0.0, 0.0, 0.0, 0.0), (0.0, 0.0, 0.0, 0.0), (0.0, 0.0, 0.0, 0.0), (0.0, 0.0, 0.0, 0.0)))
        w_sum = 0.0
        for g in vert.groups:
            bn = vg_names.get(g.group)
            if bn in bone_mats and g.weight > 0.0:
                m += bone_mats[bn] * g.weight
                w_sum += g.weight
        if w_sum < 1e-6:
            return Matrix.Identity(4)
        if abs(w_sum - 1.0) > 1e-5:
            m *= 1.0 / w_sum
        return m

    # Sample exact posed leading-edge polyline (from v <= 0.04 main-patagium verts) per side!
    lead_samples = {1.0: [], -1.0: []}
    for idx, (u, v) in mem_vert_uv.items():
        co = ptero_mesh.data.vertices[idx].co
        # Skip anterior propatagium (sits strictly in front of wing spar centerline)
        if co.y < eval_spar_center_y(abs(co.x)):
            continue
        if v <= 0.045:
            s = 1.0 if co.x >= 0 else -1.0
            m_skin = eval_lbs_matrix(ptero_mesh.data.vertices[idx])
            lead_samples[s].append((u, m_skin @ co))
    for s in (1.0, -1.0):
        lead_samples[s].sort(key=lambda item: item[0])

    def lookup_posed_lead(u_q: float, s: float) -> Vector:
        arr = lead_samples[s]
        if not arr:
            return eval_leading_edge(u_q, s)
        # Interpolate nearest u bracket
        for i in range(len(arr) - 1):
            u0, p0 = arr[i]
            u1, p1 = arr[i + 1]
            if u_q <= u1 or i == len(arr) - 2:
                du = max(1e-6, u1 - u0)
                t = max(0.0, min(1.0, (u_q - u0) / du))
                return p0.lerp(p1, t)
        return arr[-1][1]

    p_ti_by_side = {
        1.0: arm_obj.pose.bones["wing_tip_L"].tail.copy(),
        -1.0: arm_obj.pose.bones["wing_tip_R"].tail.copy(),
    }

    for idx, v_obj in enumerate(ptero_mesh.data.vertices):
        co = v_obj.co
        ax = abs(co.x)
        s = 1.0 if co.x >= 0 else -1.0

        # 1. wing_fold_drape: exact inverse-skinned PSD shaping the folded main patagium cleanly behind the arm!
        if idx in mem_vert_uv and co.y >= eval_spar_center_y(ax):
            u, v = mem_vert_uv[idx]
            blend_env = smoothstep_scalar(0.018, 0.14, v) * smoothstep_scalar(0.05, 0.14, u) * (1.0 - smoothstep_scalar(0.93, 0.995, u))
            if blend_env > 1e-4:
                m_skin = eval_lbs_matrix(v_obj)
                if abs(m_skin.determinant()) > 0.015:
                    p_lbs = m_skin @ co
                    p_lead = lookup_posed_lead(u, s)
                    p_trail = _eval_folded_trailing_curve(u, s, p_ti_by_side[s])
                    # Preserve tiny top/bottom membrane sheet separation so double-sided faces never z-fight!
                    rest_mid_z = (
                        eval_leading_edge(u, s).lerp(eval_trailing_edge(u, s), v).z
                        + math.sin(v * math.pi) * 0.0075 * (1.0 - 0.50 * u)
                    )
                    sheet_sign = 1.0 if co.z >= rest_mid_z else -1.0
                    pleat = math.sin(u * math.pi * 6.0) * 0.0012 * math.sin(v * math.pi)
                    # Extra gentle aft clearance right behind wrist fold (u ~ 0.44..0.60) so deep torso pitch (sleep_loop) stays 100% clear!
                    wrist_aft = math.exp(-(((u - 0.52) / 0.08) ** 2)) * 0.0065 * smoothstep_scalar(0.018, 0.16, v)
                    p_target = p_lead.lerp(p_trail, v)
                    # Gentle outward bow + delicate pterosaur fold pleats + 0.45mm top/bottom sheet offset
                    p_target.x += s * (0.0030 * math.sin(v * math.pi) + pleat + 0.00045 * sheet_sign)
                    p_target.y += 0.0055 * math.sin(v * math.pi) + wrist_aft + 0.00025 * sheet_sign
                    p_goal = p_lbs.lerp(p_target, blend_env)
                    p_rest_goal = m_skin.inverted() @ p_goal
                    delta = p_rest_goal - co
                    # Generous safety clamp avoids artificial fold-tab clipping while guarding against singular matrices
                    max_delta = 0.16
                    if delta.length > max_delta:
                        delta = delta.normalized() * max_delta
                    sk_drape.data[idx].co = co + delta

        # 2. blink_crescent: soft upward lift on lower malar cheek rim under eyes (body skin only!)
        if idx in body_verts:
            d_cheek = math.sqrt((ax - 0.015) ** 2 + (co.y + 0.076) ** 2 + (co.z - 0.215) ** 2)
            if d_cheek < 0.012:
                t = (1.0 - d_cheek / 0.012) ** 2
                sk_blink.data[idx].co.z += 0.0024 * t

            # 3. brow_fierce: subtle inner supraorbital brow furrow for fierce shriek/stalking (body skin only!)
            d_brow = math.sqrt((ax - 0.0145) ** 2 + (co.y + 0.080) ** 2 + (co.z - 0.2315) ** 2)
            if d_brow < 0.013:
                t = (1.0 - d_brow / 0.013) ** 2
                sk_brow.data[idx].co.z -= 0.0020 * t
                sk_brow.data[idx].co.y -= 0.0012 * t

            # 4. happy_smile: warm upward lift at malar cheek & beak-corner base
            d_smile = math.sqrt((ax - 0.016) ** 2 + (co.y + 0.082) ** 2 + (co.z - 0.210) ** 2)
            if d_smile < 0.014:
                t = (1.0 - d_smile / 0.014) ** 2
                sk_smile.data[idx].co.z += 0.0032 * t
                sk_smile.data[idx].co.x += s * 0.0014 * t
                sk_smile.data[idx].co.y += 0.0014 * t

            # 5. puff_cheeks: cute outward cheek & gular-pouch puff for full-tummy & sneeze inhale
            d_puff = math.sqrt((ax - 0.016) ** 2 + (co.y + 0.072) ** 2 + (co.z - 0.208) ** 2)
            if d_puff < 0.016:
                t = (1.0 - d_puff / 0.016) ** 2
                sk_puff.data[idx].co.x += s * 0.0046 * t
                sk_puff.data[idx].co.y -= 0.0014 * t

    # Reset armature cleanly back to rest pose!
    for pb in arm_obj.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)
    bpy.context.view_layer.update()


# ==============================================================================
# 6. STUDIO EEVEE BEAUTY PREVIEW, VALIDATION & GLB EXPORT
# ==============================================================================
def _has_metal_gpu() -> bool:
    """Return True if a Metal GPU device is available (avoids SIGSEGV in sandboxed macOS EEVEE)."""
    if sys.platform != "darwin":
        return True
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.refresh_devices()
        return any(d.type == "METAL" for d in prefs.devices)
    except Exception:
        return False


def _configure_studio_render_engine(scene, cycles_samples: int = 24) -> None:
    if os.environ.get("BLENDER_STUDIO_CPU") != "1" and _has_metal_gpu():
        scene.render.engine = "BLENDER_EEVEE"
    else:
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = cycles_samples
        scene.cycles.use_adaptive_sampling = True
        scene.cycles.use_denoising = True
        scene.cycles.max_bounces = 4
        scene.cycles.diffuse_bounces = 2
        scene.cycles.glossy_bounces = 2
        scene.cycles.transmission_bounces = 0
        scene.cycles.volume_bounces = 0
        scene.cycles.transparent_max_bounces = 4


def render_eevee_studio_shot(filepath: str, cam_pos: Vector, target: Vector, lens: float = 65.0):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    scene = bpy.context.scene
    _configure_studio_render_engine(scene, cycles_samples=24)
    scene.render.resolution_x = 960
    scene.render.resolution_y = 960
    scene.render.film_transparent = False

    world = bpy.data.worlds.new("PteroPreviewWorld")
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.36, 0.37, 0.38, 1.0)
        bg.inputs["Strength"].default_value = 0.85
    scene.world = world

    lights = []
    for lname, loc, energy, color, size in [
        ("KeySun", (0.75, -0.95, 0.95), 48.0, (1.0, 0.95, 0.88), 0.75),
        ("FillSky", (-0.85, -0.65, 0.60), 22.0, (0.86, 0.93, 1.0), 1.0),
        ("WarmBackRim", (0.05, 0.92, 0.55), 32.0, (1.0, 0.86, 0.65), 0.85),
    ]:
        ldata = bpy.data.lights.new(lname, type="AREA")
        ldata.shape = "DISK"
        ldata.energy = energy
        ldata.color = color
        ldata.size = size
        lobj = bpy.data.objects.new(lname, ldata)
        bpy.context.collection.objects.link(lobj)
        lobj.location = loc
        direction = target - Vector(loc)
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        lights.append((lobj, ldata))

    cam_data = bpy.data.cameras.new("PteroPreviewCam")
    cam_obj = bpy.data.objects.new("PteroPreviewCam", cam_data)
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


def validate_and_report(ptero_mesh, arm_obj):
    verts = [v.co for v in ptero_mesh.data.vertices]
    min_z = min(v.z for v in verts)
    max_z = max(v.z for v in verts)
    min_x = min(v.x for v in verts)
    max_x = max(v.x for v in verts)
    min_y = min(v.y for v in verts)
    max_y = max(v.y for v in verts)
    tri_count = sum(len(p.vertices) - 2 for p in ptero_mesh.data.polygons)
    bone_names = [b.name for b in arm_obj.data.bones]
    nla_names = [t.name for t in arm_obj.animation_data.nla_tracks]
    morph_names = [k.name for k in ptero_mesh.data.shape_keys.key_blocks[1:]] if ptero_mesh.data.shape_keys else []

    print("=== ptero_mini.glb STUDIO PBR + CYCLES BAKE Validation ===")
    print(f"Triangles: {tri_count} (budget <= 20,000)")
    print(f"Materials: {len(ptero_mesh.data.materials)} ({', '.join(m.name for m in ptero_mesh.data.materials)})")
    print(f"Morphs   : {len(morph_names)} ({', '.join(morph_names)})")
    print(f"Height  Z: {min_z:.4f}m .. {max_z:.4f}m (total {max_z - min_z:.4f}m)")
    print(f"Span    X: {min_x:.4f}m .. {max_x:.4f}m (wingspan {max_x - min_x:.4f}m)")
    print(f"Length  Y: {min_y:.4f}m (beak, -Y) .. {max_y:.4f}m (tail, +Y)")
    print(f"Bones ({len(bone_names)}): {', '.join(bone_names)}")
    print(f"NLA Clips ({len(nla_names)}): {', '.join(nla_names)}")
    assert abs(min_z) < 0.002, f"Talons not at Z=0: {min_z}"
    assert tri_count <= 20000, f"Exceeded poly budget: {tri_count}"
    assert len(bone_names) <= 32, f"Exceeded bone budget: {len(bone_names)}"
    assert len(ptero_mesh.data.materials) <= 6, f"Too many materials: {len(ptero_mesh.data.materials)}"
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
        export_tangents=True,
        export_apply=False,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=True,
        export_anim_slide_to_zero=True,
        export_force_sampling=True,
        export_skins=True,
        export_morph=True,
        export_morph_normal=False,
        export_morph_animation=True,
        export_image_format="AUTO",
        export_image_add_compressed_images=True,
        export_compressed_images_type="KTX2",
        export_compressed_images_fallback=False,
        export_use_ktx_compression=True,
        export_ktx_zstd_level=15,
        export_image_quality=92,
    )
    strip_ktx2_fallback_images(filepath)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)

    # Stage 2 & 3: High-res sculpt + clean low-poly retopo
    body_high, body_low = build_ptero_body_high_and_low()
    jaw_high, jaw_low = build_ptero_jaw_high_and_low()

    # Stage 4: High-to-Low Cycles AO, 1024^2 Multi-Scale Wildlife Normal & 512^2 Packed ORM (WebP)
    unwrap_and_bake_body_pbr_cycles([body_low, jaw_low], [body_high, jaw_high], tex_size=1024)

    # Remove high-res sculpt meshes so only clean runtime geometry is exported
    for ho in (body_high, jaw_high):
        bpy.data.objects.remove(ho, do_unlink=True)

    mat_membrane = create_wing_membrane_material(tex_size=1024)
    mem_obj, pro_obj = build_wing_membranes(mat_membrane)

    # Stage 5: Skinning (<= 4 influences) & Consolidated <= 6 Materials
    skin_ptero_body(body_low)
    assign_const_or_fn_weights(jaw_low, {"jaw": 1.0})
    skin_wing_membranes(mem_obj)
    skin_propatagium(pro_obj)

    mat_eye = create_realistic_raptor_eye_material(tex_size=512)
    mat_dark_scales = create_ptero_dark_scales_material(tex_size=256)
    mat_claws = create_ptero_claw_material(tex_size=256)
    mat_tongue = make_flat_material("mat_ptero_tongue", "#A65C59", roughness=0.34)
    tongue_bsdf = mat_tongue.node_tree.nodes.get("Principled BSDF")
    if "Coat Weight" in tongue_bsdf.inputs:
        tongue_bsdf.inputs["Coat Weight"].default_value = 0.50
        tongue_bsdf.inputs["Coat Roughness"].default_value = 0.14

    eye_objs = build_eyes_and_eyelids(mat_eye, mat_dark_scales)
    detail_objs = build_claws_talons_and_tongue(mat_claws, mat_dark_scales, mat_tongue)

    # Unwrap eyelids, digits, toes, talons & tongue so pebbled scale & keratin normal maps map cleanly!
    for obj in eye_objs + detail_objs:
        if obj.name.startswith("ptero_eye_"):
            continue
        if not obj.data.uv_layers:
            obj.data.uv_layers.new(name="UVMap")
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.02)
        bpy.ops.object.mode_set(mode="OBJECT")

    all_parts = [body_low, jaw_low, mem_obj, pro_obj] + eye_objs + detail_objs
    bpy.ops.object.select_all(action="DESELECT")
    for p in all_parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = body_low
    bpy.ops.object.join()
    ptero_mesh = bpy.context.view_layer.objects.active
    ptero_mesh.name = "ptero_mini_mesh"
    ptero_mesh.data.name = "ptero_mini_mesh_data"

    # Seat arched talons flush at Z = 0.000
    min_z = min(v.co.z for v in ptero_mesh.data.vertices)
    if abs(min_z) > 1e-6:
        for v in ptero_mesh.data.vertices:
            v.co.z -= min_z
        ptero_mesh.data.update()

    # Final <=4 influence enforcement across joined mesh
    finalize_weights(ptero_mesh, smooth_factor=0.0, smooth_repeat=0)

    # Stage 5 & 6: Armature + Exact PSD Morph Targets + 30 Studio 12-Principles NLA Clips
    arm_obj = build_armature()
    ptero_mesh.parent = arm_obj
    mod = ptero_mesh.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj

    # Add 5 lightweight glTF morph targets (wing_fold_drape solved via exact inverse-skinning!)
    add_ptero_shape_keys(ptero_mesh, arm_obj)

    build_all_ptero_animations(arm_obj, mesh_obj=ptero_mesh)
    validate_and_report(ptero_mesh, arm_obj)

    export_glb(OUT_GLB)
    print(f"Exported Studio Photorealistic GLB: {OUT_GLB}")

    # Axis sign verification (LEARNINGS.md guardrails)
    def reset_arm_pose():
        for pb in arm_obj.pose.bones:
            pb.location = (0.0, 0.0, 0.0)
            pb.rotation_euler = (0.0, 0.0, 0.0)
            pb.scale = (1.0, 1.0, 1.0)
        if ptero_mesh.data.shape_keys:
            for kb in ptero_mesh.data.shape_keys.key_blocks[1:]:
                kb.value = 0.0

    for trk in arm_obj.animation_data.nla_tracks:
        trk.mute = True
    if ptero_mesh.data.shape_keys and ptero_mesh.data.shape_keys.animation_data:
        for trk in ptero_mesh.data.shape_keys.animation_data.nla_tracks:
            trk.mute = True
    reset_arm_pose()
    bpy.context.view_layer.update()

    jaw_rest_z = arm_obj.pose.bones["jaw"].tail.z
    arm_obj.pose.bones["jaw"].rotation_euler = (math.radians(30), 0.0, 0.0)
    bpy.context.view_layer.update()
    jaw_open_z = arm_obj.pose.bones["jaw"].tail.z
    print(f"Jaw axis verify: rest_z={jaw_rest_z:.4f} -> +30deg open_z={jaw_open_z:.4f}")
    assert jaw_open_z < jaw_rest_z - 0.02, f"Jaw +X must open DOWNWARD! rest={jaw_rest_z}, open={jaw_open_z}"

    reset_arm_pose()
    bpy.context.view_layer.update()
    lid_rest_z = arm_obj.pose.bones["eyelid_L"].tail.z
    arm_obj.pose.bones["eyelid_L"].rotation_euler = (math.radians(60), 0.0, 0.0)
    bpy.context.view_layer.update()
    lid_close_z = arm_obj.pose.bones["eyelid_L"].tail.z
    print(f"Eyelid axis verify: rest_z={lid_rest_z:.4f} -> +60deg close_z={lid_close_z:.4f}")
    assert lid_close_z < lid_rest_z - 0.008, f"Eyelid +X must close DOWNWARD! rest={lid_rest_z}, close={lid_close_z}"

    def _activate_preview_clip(cname: str, frame: int):
        reset_arm_pose()
        for trk in arm_obj.animation_data.nla_tracks:
            trk.mute = trk.name != cname
        if ptero_mesh.data.shape_keys and ptero_mesh.data.shape_keys.animation_data:
            for trk in ptero_mesh.data.shape_keys.animation_data.nla_tracks:
                trk.mute = trk.name != cname
        bpy.context.scene.frame_set(frame)
        bpy.context.view_layer.update()

    # A. Mid-Flight Soaring Pose (fly_flap frame 6)
    _activate_preview_clip("fly_flap", 6)
    render_eevee_studio_shot(
        OUT_PREVIEW_FLY,
        cam_pos=Vector((0.46, -0.66, 0.34)),
        target=Vector((0.0, -0.02, 0.165)),
        lens=58.0,
    )

    # B. Perched / Hand-Perch Folded Pose (hand_perch frame 1)
    _activate_preview_clip("hand_perch", 1)
    render_eevee_studio_shot(
        OUT_PREVIEW_PERCH,
        cam_pos=Vector((0.32, -0.46, 0.20)),
        target=Vector((0.0, -0.02, 0.145)),
        lens=64.0,
    )

    # C. Macro Head & Eye Portrait (hand_perch frame 1)
    render_eevee_studio_shot(
        OUT_PREVIEW_HEAD,
        cam_pos=Vector((0.20, -0.25, 0.235)),
        target=Vector((0.0, -0.095, 0.222)),
        lens=80.0,
    )

    # D. Macro Folded Wing Arm, Wrist & 3-Fingered Hand Verification (hand_perch frame 1)
    render_eevee_studio_shot(
        OUT_PREVIEW_WING,
        cam_pos=Vector((0.26, -0.24, 0.13)),
        target=Vector((0.065, -0.020, 0.090)),
        lens=72.0,
    )

    # Automated Arm-Through-Wing Zero-Clipping Verification across key poses!
    from mathutils.bvhtree import BVHTree

    mem_mat_i = next(i for i, m in enumerate(ptero_mesh.data.materials) if m and m.name == "mat_ptero_membrane")
    for cname, fr in [
        ("hand_perch", 1),
        ("idle", 1),
        ("walk", 7),
        ("pet_purr", 18),
        ("sleep_loop", 1),
        ("fly_flap", 6),
        ("fly_glide", 1),
        ("trick_rawr", 17),
        ("trick_highfive", 10),
        ("wave_hello", 13),
        ("shy_peek", 15),
    ]:
        _activate_preview_clip(cname, fr)
        deps = bpy.context.evaluated_depsgraph_get()
        eval_obj = ptero_mesh.evaluated_get(deps)
        eval_me = eval_obj.to_mesh()
        verts_w = [eval_obj.matrix_world @ v.co for v in eval_me.vertices]
        tris = []
        for poly in eval_me.polygons:
            if poly.material_index == mem_mat_i:
                vs = list(poly.vertices)
                for k in range(1, len(vs) - 1):
                    tris.append((vs[0], vs[k], vs[k + 1]))
        bvh = BVHTree.FromPolygons(verts_w, tris)
        clips = []
        for side in ("L", "R"):
            p_sh = arm_obj.matrix_world @ arm_obj.pose.bones[f"wing_upper_{side}"].head
            p_el = arm_obj.matrix_world @ arm_obj.pose.bones[f"wing_forearm_{side}"].head
            p_wr = arm_obj.matrix_world @ arm_obj.pose.bones[f"wing_forearm_{side}"].tail
            p_ha = arm_obj.matrix_world @ arm_obj.pose.bones[f"wing_hand_{side}"].tail
            for seg_name, a, b in [
                (f"humerus_{side}", p_sh.lerp(p_el, 0.15), p_sh.lerp(p_el, 0.85)),
                (f"forearm_{side}", p_el.lerp(p_wr, 0.15), p_el.lerp(p_wr, 0.85)),
                (f"hand_{side}", p_wr.lerp(p_ha, 0.15), p_wr.lerp(p_ha, 0.85)),
            ]:
                d = b - a
                if d.length > 1e-4:
                    hit = bvh.ray_cast(a, d.normalized(), d.length)
                    if hit[0] is not None:
                        clips.append(seg_name)
        eval_obj.to_mesh_clear()
        print(f"Wing-Arm Clearance [{cname:14s} f{fr:2d}]: {'PASS (0 hits)' if not clips else f'FAIL {clips}'}")
        assert not clips, f"Arm/hand clipped wing membrane in {cname} f{fr}: {clips}"


if __name__ == "__main__":
    main()
