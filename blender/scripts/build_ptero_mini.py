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

from ptero_animations import (  # noqa: E402
    EYE_CENTER_L,
    EYE_CENTER_R,
    EYE_LOOK_L,
    EYE_LOOK_R,
    REQUIRED_CLIPS,
    REQUIRED_SOCKETS,
    build_all_ptero_animations,
    build_armature,
)

REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_GLB = os.path.join(REPO_ROOT, "public", "assets", "models", "ptero_mini.glb")
OUT_PREVIEW_PERCH = os.path.join(REPO_ROOT, "blender", "work", "ptero_mini_perch_preview.png")
OUT_PREVIEW_FLY = os.path.join(REPO_ROOT, "blender", "work", "ptero_mini_fly_preview.png")
OUT_PREVIEW_HEAD = os.path.join(REPO_ROOT, "blender", "work", "ptero_mini_head_preview.png")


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

    # ---- Streamlined Wing Spars (Smooth Shoulder Integration, Zero Bulky Spheres!) ----
    for s in (1.0, -1.0):
        # Tapered deltoid bridge from chest into lateral humerus (|x|=0.030 pivot!)
        add_sculpt_capsule(bm, (s * 0.020, -0.020, 0.158), (s * 0.044, -0.019, 0.161), 0.0160, 0.0122, scale_xy=(0.92, 0.88))
        add_sculpt_capsule(bm, (s * 0.040, -0.019, 0.161), (s * 0.088, -0.016, 0.164), 0.0122, 0.0094, scale_xy=(1.0, 0.84))
        add_sculpt_blob(bm, (s * 0.088, -0.016, 0.164), (0.0098, 0.0098, 0.0084))
        add_sculpt_capsule(bm, (s * 0.088, -0.016, 0.164), (s * 0.162, -0.036, 0.168), 0.0094, 0.0076, scale_xy=(1.0, 0.80))
        add_sculpt_blob(bm, (s * 0.162, -0.037, 0.168), (0.0084, 0.0088, 0.0076))
        add_sculpt_capsule(bm, (s * 0.162, -0.036, 0.168), (s * 0.258, -0.010, 0.172), 0.0070, 0.0046, scale_xy=(1.0, 0.76))
        add_sculpt_capsule(bm, (s * 0.258, -0.010, 0.172), (s * 0.342, 0.036, 0.170), 0.0046, 0.0020, scale_xy=(1.0, 0.74))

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

    body_low = retopo_low_from_high(body_high, "ptero_body_low", target_tris=9300)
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
# 2. PARAMETRIC CAMBERED PATAGIUM WING MEMBRANES (ZERO ZERO-AREA UVs!)
# ==============================================================================
def eval_leading_edge(u: float, side_sign: float) -> Vector:
    pts = [
        (0.0, Vector((side_sign * 0.028, -0.018, 0.158))),
        (0.24, Vector((side_sign * 0.088, -0.016, 0.164))),
        (0.50, Vector((side_sign * 0.162, -0.036, 0.168))),
        (0.76, Vector((side_sign * 0.258, -0.010, 0.172))),
        (1.00, Vector((side_sign * 0.342, 0.036, 0.170))),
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
    p3 = Vector((side_sign * 0.342, 0.036, 0.170))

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
                camber = math.sin(v * math.pi) * 0.0085 * (1.0 - 0.55 * u)
                half_thick = (0.0014 * (1.0 - 0.72 * v) + 0.00032) * (1.0 - 0.78 * (u**3))
                if iu == n_u:
                    half_thick = 0.00028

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

        # Leading-edge propatagium (mid-humerus to wrist — stays 100% on wing arm so zero shoulder spike!)
        p_sh = Vector((s * 0.054, -0.018, 0.162))
        p_el = Vector((s * 0.088, -0.016, 0.164))
        p_wr = Vector((s * 0.160, -0.036, 0.168))
        p_lead_mid = Vector((s * 0.104, -0.036, 0.164))
        pro_top, pro_bot = [], []
        for i in range(9):
            t = i / 8.0
            inner = p_sh.lerp(p_el, t * 2.0) if t < 0.5 else p_el.lerp(p_wr, (t - 0.5) * 2.0)
            omt = 1.0 - t
            outer = p_sh * (omt * omt) + p_lead_mid * (2.0 * omt * t) + p_wr * (t * t)
            r_t, r_b = [], []
            for j in range(4):
                pt = outer.lerp(inner, j / 3.0)
                r_t.append(bm.verts.new(Vector((pt.x, pt.y, pt.z + 0.00075))))
                r_b.append(bm.verts.new(Vector((pt.x, pt.y, pt.z - 0.00075))))
            pro_top.append(r_t)
            pro_bot.append(r_b)

        for i in range(8):
            u0 = 0.08 + 0.40 * (i / 8.0)
            u1 = 0.08 + 0.40 * ((i + 1) / 8.0)
            for j in range(3):
                v0 = 0.03 + 0.14 * (j / 3.0)
                v1 = 0.03 + 0.14 * ((j + 1) / 3.0)
                if s > 0:
                    ft = bm.faces.new((pro_top[i][j], pro_top[i][j + 1], pro_top[i + 1][j + 1], pro_top[i + 1][j]))
                    uvs_t = ((u0, v0), (u0, v1), (u1, v1), (u1, v0))
                    fb = bm.faces.new((pro_bot[i][j], pro_bot[i + 1][j], pro_bot[i + 1][j + 1], pro_bot[i][j + 1]))
                    uvs_b = ((u0, v0), (u1, v0), (u1, v1), (u0, v1))
                else:
                    ft = bm.faces.new((pro_top[i][j], pro_top[i + 1][j], pro_top[i + 1][j + 1], pro_top[i][j + 1]))
                    uvs_t = ((u0, v0), (u1, v0), (u1, v1), (u0, v1))
                    fb = bm.faces.new((pro_bot[i][j], pro_bot[i][j + 1], pro_bot[i + 1][j + 1], pro_bot[i + 1][j]))
                    uvs_b = ((u0, v0), (u0, v1), (u1, v1), (u1, v0))
                for lp, uv in zip(ft.loops, uvs_t, strict=True):
                    lp[uv_layer].uv = uv
                for lp, uv in zip(fb.loops, uvs_b, strict=True):
                    lp[uv_layer].uv = uv

    mem_obj = create_mesh_object("ptero_wing_membranes", bm)
    clean_mesh_geometry(mem_obj)
    mem_obj.data.materials.append(mat_membrane)
    return mem_obj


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


def create_wing_membrane_material(tex_size=1024):
    """
    Photorealistic warm honey-ochre / weathered parchment-leather patagium with
    subdermal vascular branching veins, subtle backlit center warmth, and packed ORM!
    """
    us = np.linspace(0.0, 1.0, tex_size, dtype=np.float32)[None, :]
    vs = np.linspace(0.0, 1.0, tex_size, dtype=np.float32)[:, None]

    n1 = np.sin(us * 11.0 + np.cos(vs * 9.0)) * np.cos(vs * 13.0 - us * 8.0)
    n2 = np.sin(us * 29.0 - vs * 25.0 + n1 * 1.5) * np.cos(vs * 33.0 + us * 27.0)
    n3 = np.sin(us * 77.0 + vs * 69.0 + n2 * 1.2) * np.cos(vs * 83.0 - us * 71.0)
    n4 = np.sin(us * 190.0 - vs * 175.0) * np.cos(vs * 185.0 + us * 165.0)
    mottle = 0.5 + 0.22 * n1 + 0.16 * n2 + 0.09 * n3 + 0.04 * n4

    fiber_coord = us * 170.0 + vs * 26.0 + 1.2 * n1
    actinofibrils = 0.5 + 0.5 * np.sin(fiber_coord * 6.283185)

    angle_wrist = np.arctan2(vs + 0.08, us - 0.46)
    tension_folds = 0.5 + 0.5 * np.sin(angle_wrist * 14.0 + n1 * 1.4)
    tension_folds *= smoothstep_np(0.08, 0.35, vs) * (1.0 - 0.50 * us)

    vein_field = np.zeros((tex_size, tex_size), dtype=np.float32)
    vessel_specs = [
        (0.16, 0.06, 0.30, 0.86, 0.0034),
        (0.28, 0.04, 0.41, 0.91, 0.0038),
        (0.42, 0.03, 0.55, 0.88, 0.0040),
        (0.53, 0.03, 0.69, 0.82, 0.0036),
        (0.66, 0.04, 0.80, 0.74, 0.0030),
        (0.78, 0.05, 0.90, 0.64, 0.0024),
        (0.35, 0.36, 0.23, 0.88, 0.0024),
        (0.49, 0.34, 0.46, 0.93, 0.0022),
        (0.61, 0.30, 0.73, 0.84, 0.0020),
        (0.44, 0.56, 0.59, 0.94, 0.0018),
        (0.72, 0.36, 0.84, 0.70, 0.0017),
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
        taper_w = width * (1.0 - 0.60 * t)
        v_contrib = np.exp(-((dist / taper_w) ** 2)) * (1.0 - 0.25 * t)
        vein_field = np.maximum(vein_field, v_contrib)

    r = 0.70 + 0.14 * mottle - 0.02 * actinofibrils
    g = 0.53 + 0.12 * mottle - 0.015 * actinofibrils
    b = 0.29 + 0.08 * mottle - 0.01 * actinofibrils

    # Warm translucent backlit thin-membrane glow in center
    thin_center = (
        smoothstep_np(0.16, 0.55, vs)
        * (1.0 - smoothstep_np(0.78, 0.98, vs))
        * smoothstep_np(0.14, 0.45, us)
        * (1.0 - smoothstep_np(0.68, 0.94, us))
    )
    r += 0.11 * thin_center
    g += 0.085 * thin_center
    b += 0.03 * thin_center

    lead_border = 1.0 - smoothstep_np(0.02, 0.22, vs)
    tip_border = smoothstep_np(0.66, 0.98, us)
    trail_border = smoothstep_np(0.86, 0.99, vs) * 0.55
    body_border = (1.0 - smoothstep_np(0.02, 0.18, us)) * 0.72
    dark_edge = np.clip(np.maximum(np.maximum(lead_border, tip_border), np.maximum(trail_border, body_border)), 0.0, 1.0)

    r = r * (1.0 - dark_edge) + (0.28 + 0.06 * mottle) * dark_edge
    g = g * (1.0 - dark_edge) + (0.26 + 0.05 * mottle) * dark_edge
    b = b * (1.0 - dark_edge) + (0.20 + 0.04 * mottle) * dark_edge

    vein_vis = vein_field * (1.0 - 0.50 * dark_edge) * 0.52
    r = r * (1.0 - vein_vis) + 0.36 * vein_vis
    g = g * (1.0 - vein_vis) + 0.21 * vein_vis
    b = b * (1.0 - vein_vis) + 0.12 * vein_vis

    # Subtle hue-shifted fold & root AO
    mem_ao = np.clip(1.0 - (1.0 - tension_folds) * 0.14 - body_border * 0.22 - lead_border * 0.16, 0.55, 1.0)
    r *= 0.85 + 0.15 * mem_ao
    g *= 0.80 + 0.20 * mem_ao
    b *= 0.76 + 0.24 * mem_ao

    col_rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    col_rgba[:, :, 0] = arr_srgb_to_lin(r)
    col_rgba[:, :, 1] = arr_srgb_to_lin(g)
    col_rgba[:, :, 2] = arr_srgb_to_lin(b)

    height = 0.10 * actinofibrils + 0.30 * tension_folds + 0.45 * vein_field + 0.25 * mottle + 0.06 * n4
    nrm_rgba = height_to_tangent_normal_rgb(height, strength=1.20)

    # Packed ORM (R = AO, G = Roughness, B = Metallic 0)
    r_size = 512
    rough_full = np.clip(0.56 + 0.14 * dark_edge - 0.06 * vein_field + 0.05 * (1.0 - mottle), 0.44, 0.80)
    factor = tex_size // r_size
    ao_small = mem_ao.reshape(r_size, factor, r_size, factor).mean(axis=(1, 3))
    rough_small = rough_full.reshape(r_size, factor, r_size, factor).mean(axis=(1, 3))
    orm_rgba = np.ones((r_size, r_size, 4), dtype=np.float32)
    orm_rgba[:, :, 0] = ao_small
    orm_rgba[:, :, 1] = rough_small
    orm_rgba[:, :, 2] = 0.0

    col_img = bpy.data.images.new("ptero_membrane_basecolor", width=tex_size, height=tex_size, alpha=True)
    col_img.pixels.foreach_set(col_rgba.ravel())
    col_img.pack()

    # Lean 512x512 membrane tangent normal (keeps GLB well under 4.0 MB hero target!)
    mn_size = 512
    mn_f = tex_size // mn_size
    nrm_small = nrm_rgba.reshape(mn_size, mn_f, mn_size, mn_f, 4).mean(axis=(1, 3))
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

    nrm_tex = nt.nodes.new("ShaderNodeTexImage")
    nrm_tex.image = nrm_img
    nrm_map = nt.nodes.new("ShaderNodeNormalMap")
    nrm_map.inputs["Strength"].default_value = 0.45
    nt.links.new(nrm_tex.outputs["Color"], nrm_map.inputs["Color"])
    nt.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def eval_ptero_body_pbr(px, py, pz, nx, ny, nz):
    """Photorealistic weathered earth-olive, sandstone-cream, dusty bone-keratin beak & banded ochre crest."""
    ax = np.abs(px)
    n3 = fbm_3d(px, py, pz)

    crest_diag = (pz - 0.230) + (py + 0.086) * 0.48
    crest_mask = smoothstep_np(0.002, 0.015, crest_diag) * smoothstep_np(0.226, 0.236, pz) * (1.0 - smoothstep_np(0.015, 0.024, ax))
    beak_mask = smoothstep_np(-0.082, -0.098, py) * smoothstep_np(0.194, 0.201, pz) * (1.0 - crest_mask)
    face_mask = smoothstep_np(0.198, 0.210, pz) * smoothstep_np(-0.052, -0.068, py) * (1.0 - beak_mask) * (1.0 - crest_mask)
    wing_spar_mask = smoothstep_np(0.036, 0.056, ax) * smoothstep_np(0.125, 0.145, pz)
    leg_scale_mask = 1.0 - smoothstep_np(0.042, 0.064, pz)
    pycnofiber_mask = np.clip(
        1.0 - np.maximum(np.maximum(crest_mask, beak_mask), np.maximum(face_mask, np.maximum(wing_spar_mask * 0.55, leg_scale_mask))),
        0.0,
        1.0,
    )

    dapple = np.sin(py * 62.0 + pz * 54.0 + n3 * 2.4) * np.cos(ax * 60.0 - pz * 42.0)
    pycno_streaks = 0.5 + 0.5 * np.sin((px * 310.0 + py * 110.0) + n3 * 2.6) * np.cos(pz * 85.0 + n3 * 1.5)

    r = 0.35 + 0.07 * n3 + 0.045 * dapple + 0.032 * pycno_streaks * pycnofiber_mask
    g = 0.36 + 0.07 * n3 + 0.042 * dapple + 0.030 * pycno_streaks * pycnofiber_mask
    b = 0.27 + 0.05 * n3 + 0.028 * dapple + 0.020 * pycno_streaks * pycnofiber_mask

    dark_spots = smoothstep_np(0.24, 0.72, dapple + 0.38 * n3) * (1.0 - beak_mask) * (1.0 - crest_mask) * 0.42
    r *= 1.0 - dark_spots
    g *= 1.0 - dark_spots
    b *= 1.0 - dark_spots * 0.88

    # Warm pale sandstone-cream breast, belly & throat countershading
    front_chest = (
        smoothstep_np(-0.12, -0.62, ny)
        * smoothstep_np(0.075, 0.115, pz)
        * (1.0 - smoothstep_np(0.206, 0.220, pz))
        * (1.0 - smoothstep_np(0.022, 0.040, ax))
    )
    belly_under = smoothstep_np(-0.20, -0.75, nz) * (1.0 - wing_spar_mask) * (1.0 - beak_mask) * smoothstep_np(0.065, 0.095, pz)
    cream_mask = np.clip(np.maximum(front_chest, belly_under * 0.85), 0.0, 1.0)
    cream_r = 0.74 + 0.06 * n3 + 0.03 * pycno_streaks
    cream_g = 0.69 + 0.05 * n3 + 0.025 * pycno_streaks
    cream_b = 0.57 + 0.04 * n3 + 0.02 * pycno_streaks
    r = r * (1.0 - cream_mask) + cream_r * cream_mask
    g = g * (1.0 - cream_mask) + cream_g * cream_mask
    b = b * (1.0 - cream_mask) + cream_b * cream_mask

    # Banded weathered terracotta-ochre & umber crest matching concept turnaround
    crest_u = (py + 0.088) * 0.72 + (pz - 0.230) * 0.69
    crest_band = 0.5 + 0.5 * np.sin(crest_u * 245.0 + n3 * 1.4)
    crest_grooves = 0.5 + 0.5 * np.sin((pz - py * 0.50) * 540.0 + n3 * 1.4)
    dark_band = smoothstep_np(0.42, 0.84, crest_band) * 0.60

    cr_r = (0.66 - 0.30 * dark_band) + 0.040 * crest_grooves + 0.035 * n3
    cr_g = (0.46 - 0.22 * dark_band) + 0.032 * crest_grooves + 0.025 * n3
    cr_b = (0.27 - 0.13 * dark_band) + 0.022 * crest_grooves + 0.020 * n3
    ridge_hl = smoothstep_np(0.62, 0.96, nz) * 0.05
    r = r * (1.0 - crest_mask) + np.clip(cr_r + ridge_hl, 0.0, 1.0) * crest_mask
    g = g * (1.0 - crest_mask) + np.clip(cr_g + ridge_hl * 0.85, 0.0, 1.0) * crest_mask
    b = b * (1.0 - crest_mask) + np.clip(cr_b + ridge_hl * 0.65, 0.0, 1.0) * crest_mask

    # Weathered bone-tan / olive-horn keratin beak
    beak_t = smoothstep_np(-0.082, -0.192, py)
    beak_striations = 0.5 + 0.5 * np.sin(pz * 760.0 + ax * 640.0 + n3 * 2.0)
    bk_r = (0.62 - 0.14 * beak_t) + 0.045 * beak_striations + 0.04 * n3
    bk_g = (0.56 - 0.15 * beak_t) + 0.040 * beak_striations + 0.035 * n3
    bk_b = (0.43 - 0.14 * beak_t) + 0.030 * beak_striations + 0.025 * n3
    tip_dark = smoothstep_np(0.76, 1.0, beak_t) * 0.30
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
    r = r * (1.0 - inner_mouth) + 0.62 * inner_mouth
    g = g * (1.0 - inner_mouth) + 0.35 * inner_mouth
    b = b * (1.0 - inner_mouth) + 0.34 * inner_mouth

    face_scales = voronoi_scale_field(py + px * 0.35, pz, freq=265.0)
    leg_scales = voronoi_scale_field(px + py * 0.7, pz * 1.2, freq=200.0)
    wing_scales = voronoi_scale_field(px * 0.8, py + pz * 0.7, freq=165.0)

    crevice_dark = 1.0 - np.clip(
        (1.0 - face_scales) * face_mask * 0.26
        + (1.0 - leg_scales) * leg_scale_mask * 0.28
        + (1.0 - wing_scales) * wing_spar_mask * 0.16,
        0.0,
        0.40,
    )
    r *= crevice_dark
    g *= crevice_dark
    b *= crevice_dark

    eye_ring = np.exp(-(((ax - 0.0145) ** 2 + (py + 0.076) ** 2 + (pz - 0.224) ** 2) / (0.0115**2)))
    r = r * (1.0 - eye_ring * 0.38) + 0.13 * (eye_ring * 0.38)
    g = g * (1.0 - eye_ring * 0.38) + 0.13 * (eye_ring * 0.38)
    b = b * (1.0 - eye_ring * 0.38) + 0.10 * (eye_ring * 0.38)

    rough = (
        0.84 * pycnofiber_mask
        + 0.62 * face_mask
        + 0.58 * leg_scale_mask
        + 0.58 * wing_spar_mask
        + 0.52 * beak_mask
        + 0.55 * crest_mask
        + 0.04 * n3
    )
    rough = rough * (1.0 - inner_mouth) + 0.34 * inner_mouth

    return (
        np.clip(r, 0.0, 1.0),
        np.clip(g, 0.0, 1.0),
        np.clip(b, 0.0, 1.0),
        np.clip(rough, 0.32, 0.90),
    )


def build_high_microbump_material():
    """3D Object-space procedural micro-bump shader on high_obj baked via Cycles into MikkTSpace tangent normals!"""
    mat = bpy.data.materials.new("TempHighMicroBumpMat")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")

    tc = nt.nodes.new("ShaderNodeTexCoord")
    # Fine reptilian Voronoi scale micro-relief (3D object space = zero UV seams!)
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.feature = "F1"
    vor.inputs["Scale"].default_value = 340.0
    nt.links.new(tc.outputs["Object"], vor.inputs["Vector"])

    # Organic pycnofiber & beak grain noise
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 180.0
    noise.inputs["Detail"].default_value = 6.0
    noise.inputs["Roughness"].default_value = 0.65
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "FLOAT"
    mix.inputs["Factor"].default_value = 0.45
    nt.links.new(vor.outputs["Distance"], mix.inputs["A"])
    nt.links.new(noise.outputs["Fac"], mix.inputs["B"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.30
    bump.inputs["Distance"].default_value = 0.0012
    nt.links.new(mix.outputs["Result"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def _cycles_bake_image(targets, img_name: str, res: int, bake_type: str, is_data: bool, high_objs=None, samples: int = 16):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.use_denoising = False

    bake = scene.render.bake
    bake.margin = 16
    bake.margin_type = "EXTEND"
    bake.normal_space = "TANGENT"
    bake.use_clear = True

    img = bpy.data.images.new(img_name, width=res, height=res, alpha=False, float_buffer=True)
    img.colorspace_settings.name = "Non-Color" if is_data else "sRGB"

    if high_objs:
        bake.use_selected_to_active = True
        bake.cage_extrusion = 0.012
        bake.max_ray_distance = 0.025
        for idx, (low_o, high_o) in enumerate(zip(targets, high_objs, strict=True)):
            bake.use_clear = idx == 0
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


def unwrap_and_bake_body_pbr_cycles(low_objs, high_objs, tex_size=1536):
    """
    Studio Stage 3 & 4 Pipeline:
    1. Clean multi-object UV unwrap with generous island margin & uniform texel scale.
    2. Cycles High-to-Low Raytraced AO bake (1024^2, EXTEND 16px).
    3. Cycles High-to-Low MikkTSpace Tangent Normal bake (1024^2, EXTEND 16px) incl. 3D micro-scales!
    4. Cycles 1-sample EMIT Position & Normal rasterization (1536^2, zero skipped sub-pixel tris!)
       -> evaluates rich art-directed PBR BaseColor + Warm-Umber Hue-Shifted AO + Packed ORM!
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

    # Assign 3D procedural micro-bump material to high_objs for MikkTSpace tangent normal transfer
    high_mat = build_high_microbump_material()
    for ho in high_objs:
        ho.data.materials.clear()
        ho.data.materials.append(high_mat)

    # Temp bake target material on low_objs
    temp_low_mat = bpy.data.materials.new("TempBakeLowMat")
    for lo in low_objs:
        lo.data.materials.clear()
        lo.data.materials.append(temp_low_mat)

    # Pass A: Real Raytraced Ambient Occlusion (High -> Low)
    ao_img_raw = _cycles_bake_image(low_objs, "ptero_baked_ao_tmp", 1024, "AO", is_data=True, high_objs=high_objs, samples=24)

    # Pass B: True MikkTSpace Tangent-Space Normal Map (High + 3D Micro-Bump -> Low)
    nrm_img_float = _cycles_bake_image(
        low_objs, "ptero_baked_nrm_tmp", 1024, "NORMAL", is_data=True, high_objs=high_objs, samples=8
    )

    # Pass C: Exact Cycles EMIT Position & Normal Rasterization (zero skipped triangles, 16px EXTEND bleed!)
    pos_min, pos_max = -0.40, 0.40
    pos_emit_mat = _make_geom_emit_material("Position", pos_min, pos_max)
    for lo in low_objs:
        lo.data.materials[0] = pos_emit_mat
    pos_img = _cycles_bake_image(low_objs, "ptero_baked_pos_tmp", tex_size, "EMIT", is_data=True, samples=1)

    nrm_emit_mat = _make_geom_emit_material("Normal", -1.0, 1.0)
    for lo in low_objs:
        lo.data.materials[0] = nrm_emit_mat
    gnrm_img = _cycles_bake_image(low_objs, "ptero_baked_gnrm_tmp", tex_size, "EMIT", is_data=True, samples=1)

    # Read baked buffers into NumPy
    pos_buf = np.empty(tex_size * tex_size * 4, dtype=np.float32)
    pos_img.pixels.foreach_get(pos_buf)
    pos_rgb = pos_buf.reshape((tex_size, tex_size, 4))[:, :, :3] * (pos_max - pos_min) + pos_min

    gnrm_buf = np.empty(tex_size * tex_size * 4, dtype=np.float32)
    gnrm_img.pixels.foreach_get(gnrm_buf)
    gnrm_rgb = gnrm_buf.reshape((tex_size, tex_size, 4))[:, :, :3] * 2.0 - 1.0

    ao_buf = np.empty(1024 * 1024 * 4, dtype=np.float32)
    ao_img_raw.pixels.foreach_get(ao_buf)
    ao_1024 = np.clip(ao_buf.reshape((1024, 1024, 4))[:, :, 0], 0.0, 1.0)

    # Upsample 1024 AO smoothly to 1536 for warm-umber hue-shifted crevice bounce in BaseColor
    idx_up = np.linspace(0, 1023, tex_size).astype(np.int32)
    ao_1536 = ao_1024[idx_up[:, None], idx_up[None, :]]

    r, g, b, rough_full = eval_ptero_body_pbr(
        pos_rgb[:, :, 0],
        pos_rgb[:, :, 1],
        pos_rgb[:, :, 2],
        gnrm_rgb[:, :, 0],
        gnrm_rgb[:, :, 1],
        gnrm_rgb[:, :, 2],
    )

    # Warm-umber hue-shifted AO bounce (never muddy gray!)
    ao_occ = np.clip(1.0 - ao_1536, 0.0, 1.0)
    r = np.clip(r * (1.0 - ao_occ * 0.28), 0.0, 1.0)
    g = np.clip(g * (1.0 - ao_occ * 0.34), 0.0, 1.0)
    b = np.clip(b * (1.0 - ao_occ * 0.40), 0.0, 1.0)

    color_rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    color_rgba[:, :, 0] = arr_srgb_to_lin(r)
    color_rgba[:, :, 1] = arr_srgb_to_lin(g)
    color_rgba[:, :, 2] = arr_srgb_to_lin(b)

    # Downsample baked MikkTSpace normal from 1024 -> 640 for crisp detail & lean <=4MB GLB size
    n_raw = np.empty(1024 * 1024 * 4, dtype=np.float32)
    nrm_img_float.pixels.foreach_get(n_raw)
    n_1024 = n_raw.reshape((1024, 1024, 4))
    n_size = 640
    idx_n = np.linspace(0, 1023, n_size).astype(np.int32)
    n_640 = n_1024[idx_n[:, None], idx_n[None, :]].copy()

    # Pack ORM (512^2): R = Cycles AO, G = Roughness, B = Metallic (0.0)
    r_size = 512
    idx_r = np.linspace(0, tex_size - 1, r_size).astype(np.int32)
    rough_small = rough_full[idx_r[:, None], idx_r[None, :]]
    ao_small = ao_1024.reshape(r_size, 2, r_size, 2).mean(axis=(1, 3))
    orm_rgba = np.ones((r_size, r_size, 4), dtype=np.float32)
    orm_rgba[:, :, 0] = np.clip(ao_small, 0.25, 1.0)
    orm_rgba[:, :, 1] = np.clip(rough_small + (1.0 - ao_small) * 0.08, 0.36, 0.94)
    orm_rgba[:, :, 2] = 0.0

    # Pack final 8-bit PNG images for compact glTF export
    col_img = bpy.data.images.new("ptero_body_basecolor", width=tex_size, height=tex_size, alpha=True)
    col_img.pixels.foreach_set(color_rgba.ravel())
    col_img.pack()

    nrm_img = bpy.data.images.new("ptero_body_normal", width=n_size, height=n_size, alpha=False)
    nrm_img.colorspace_settings.name = "Non-Color"
    nrm_img.pixels.foreach_set(n_640.ravel())
    nrm_img.pack()

    orm_img = bpy.data.images.new("ptero_body_orm", width=r_size, height=r_size, alpha=False)
    orm_img.colorspace_settings.name = "Non-Color"
    orm_img.pixels.foreach_set(orm_rgba.ravel())
    orm_img.pack()

    # Clean up temporary bake images & materials
    for tmp_img in (ao_img_raw, nrm_img_float, pos_img, gnrm_img):
        bpy.data.images.remove(tmp_img)
    for tmp_mat in (high_mat, temp_low_mat, pos_emit_mat, nrm_emit_mat):
        bpy.data.materials.remove(tmp_mat)

    mat = bpy.data.materials.new("mat_ptero_body")
    mat.diffuse_color = hex_rgba("#5A5944")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")

    col_node = nt.nodes.new("ShaderNodeTexImage")
    col_node.image = col_img
    nt.links.new(col_node.outputs["Color"], bsdf.inputs["Base Color"])

    wire_packed_orm(nt, bsdf, orm_img)

    nrm_tex = nt.nodes.new("ShaderNodeTexImage")
    nrm_tex.image = nrm_img
    nrm_map = nt.nodes.new("ShaderNodeNormalMap")
    nrm_map.inputs["Strength"].default_value = 0.65
    nt.links.new(nrm_tex.outputs["Color"], nrm_map.inputs["Color"])
    nt.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])

    for o in low_objs:
        o.data.materials.clear()
        o.data.materials.append(mat)
    return mat


# ==============================================================================
# 4. GOLDEN-AMBER RAPTORIAL EYES, LATERAL EYELID HOODS, ARCHED TALONS & TONGUE
# ==============================================================================
def create_realistic_raptor_eye_material(tex_size=512):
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

    img = bpy.data.images.new("ptero_raptor_eye", width=tex_size, height=tex_size, alpha=True)
    img.pixels.foreach_set(rgba.ravel())
    img.pack()

    mat = bpy.data.materials.new("mat_ptero_eye")
    mat.diffuse_color = hex_rgba("#D69E2E")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    # Roughness ~0.12 preserves painted catchlights without blocky Quest 3 area-light glare
    bsdf.inputs["Roughness"].default_value = 0.12
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.65
        bsdf.inputs["Coat Roughness"].default_value = 0.08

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

        # Glossy eyeball
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=14, radius=eye_rad)
        uv_layer = bm.loops.layers.uv.new("UVMap")
        for v in bm.verts:
            v.co += center
        for f in bm.faces:
            for lp in f.loops:
                rel = (lp.vert.co - center) / eye_rad
                fwd = rel.dot(look_dir)
                if fwd > 0.0:
                    u = 0.5 + rel.dot(x_axis) * 0.54
                    v_uv = 0.5 + rel.dot(true_up) * 0.54
                else:
                    # Non-degenerate tiny dark-sclera projection on back hemisphere -> ZERO zero-area UV tris!
                    u = 0.035 + rel.dot(x_axis) * 0.022
                    v_uv = 0.035 + rel.dot(true_up) * 0.022
                lp[uv_layer].uv = (max(0.005, min(0.995, u)), max(0.005, min(0.995, v_uv)))
        eye_obj = create_mesh_object(f"ptero_eye_{side}", bm)
        clean_mesh_geometry(eye_obj)
        eye_obj.data.materials.append(mat_eye)
        assign_const_or_fn_weights(eye_obj, {f"eye_{side}": 1.0})
        out.append(eye_obj)

        # Full lateral reptilian upper eyelid dome built in RIGHT-HANDED bone frame (x_axis, look_dir, z_down)!
        # Here +Y = look_dir, +Z = DOWN, -Z = UP, and det(basis) = +1.
        # Closed dome covers front upper hemisphere (y >= -0.001, z <= +0.0012); rotating -54deg around +X
        # lifts it UP behind the supraorbital brow ridge at rest, so +66..+70deg bone rotX sweeps it DOWN
        # cleanly across the entire golden iris!
        bm_lid = bmesh.new()
        lid_rad = eye_rad + 0.00095
        bmesh.ops.create_uvsphere(bm_lid, u_segments=20, v_segments=12, radius=lid_rad)
        del_verts = [v for v in bm_lid.verts if v.co.z > 0.0012 or v.co.y < -0.0010]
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

    # 1. Hooked wing-wrist digits + glossy curved claws
    for side, s in [("L", 1.0), ("R", -1.0)]:
        bm_dig = bmesh.new()
        bm_cl = bmesh.new()
        wrist = Vector((s * 0.162, -0.038, 0.168))
        claw_specs = [
            (Vector((s * -0.004, -0.002, -0.001)), Vector((s * -0.007, -0.012, -0.004)), Vector((s * -0.008, -0.015, -0.010))),
            (Vector((s * 0.000, -0.003, -0.001)), Vector((s * -0.001, -0.015, -0.004)), Vector((s * -0.001, -0.018, -0.011))),
            (Vector((s * 0.004, -0.002, 0.000)), Vector((s * 0.004, -0.013, -0.003)), Vector((s * 0.004, -0.016, -0.009))),
        ]
        for p0, p1, p2 in claw_specs:
            add_sculpt_capsule(bm_dig, wrist + p0, wrist + p1, 0.0023, 0.0015, seg=6, rings=2, cap_seg=6, cap_rings=4)
            add_sculpt_capsule(bm_cl, wrist + p1, wrist + p2, 0.0014, 0.00045, seg=6, rings=2, cap_seg=5, cap_rings=3)
        dig_obj = create_mesh_object(f"ptero_wing_digits_{side}", bm_dig)
        clean_mesh_geometry(dig_obj)
        dig_obj.data.materials.append(mat_dark_scales)
        assign_const_or_fn_weights(dig_obj, {f"wing_forearm_{side}": 0.65, f"wing_hand_{side}": 0.35})
        out.append(dig_obj)

        cl_obj = create_mesh_object(f"ptero_wing_claws_{side}", bm_cl)
        clean_mesh_geometry(cl_obj)
        cl_obj.data.materials.append(mat_claws)
        assign_const_or_fn_weights(cl_obj, {f"wing_forearm_{side}": 0.65, f"wing_hand_{side}": 0.35})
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
        if ax > 0.032 and z > 0.132:
            w_chest = 1.0 - smoothstep_scalar(0.032, 0.052, ax)
            w_up = smoothstep_scalar(0.032, 0.052, ax) * (1.0 - smoothstep_scalar(0.076, 0.100, ax))
            w_fo = smoothstep_scalar(0.076, 0.100, ax) * (1.0 - smoothstep_scalar(0.148, 0.174, ax))
            w_ha = smoothstep_scalar(0.148, 0.174, ax) * (1.0 - smoothstep_scalar(0.242, 0.270, ax))
            w_ti = smoothstep_scalar(0.242, 0.270, ax)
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
    finalize_weights(body_obj, smooth_factor=0.42, smooth_repeat=2)


def skin_wing_membranes(mem_obj):
    """
    Smooth anatomical membrane weighting:
    - Inner flank trails smoothly from chest/hips/thigh so folding arms never twist membrane through ribcage!
    - Leading edge tracks wing spars tightly; distal membrane blends cleanly across forearm -> hand -> tip.
    """
    def mem_weight_fn(co: Vector):
        x, y, z = co.x, co.y, co.z
        side = "L" if x >= 0 else "R"
        ax = abs(x)

        # Trailing vertices (higher y / lower z) stay anchored slightly further out to torso/hips for clean umbrella fold
        trail_bias = smoothstep_scalar(-0.010, 0.055, y)
        body_end_x = 0.072 + 0.032 * trail_bias
        w_body = 1.0 - smoothstep_scalar(0.028, body_end_x, ax)

        w_thigh = w_body * (1.0 - smoothstep_scalar(0.074, 0.114, z))
        w_hips = w_body * smoothstep_scalar(0.074, 0.114, z) * (1.0 - smoothstep_scalar(0.114, 0.148, z))
        w_chest = w_body * smoothstep_scalar(0.114, 0.148, z)

        w_wing = 1.0 - w_body
        w_up = w_wing * (1.0 - smoothstep_scalar(0.074, 0.116, ax))
        w_fo = w_wing * smoothstep_scalar(0.074, 0.116, ax) * (1.0 - smoothstep_scalar(0.148, 0.190, ax))
        w_ha = w_wing * smoothstep_scalar(0.148, 0.190, ax) * (1.0 - smoothstep_scalar(0.242, 0.280, ax))
        w_ti = w_wing * smoothstep_scalar(0.242, 0.280, ax)

        return {
            f"thigh_{side}": w_thigh,
            "hips": w_hips,
            "chest": w_chest,
            f"wing_upper_{side}": w_up,
            f"wing_forearm_{side}": w_fo,
            f"wing_hand_{side}": w_ha,
            f"wing_tip_{side}": w_ti,
        }

    assign_const_or_fn_weights(mem_obj, mem_weight_fn)
    finalize_weights(mem_obj, smooth_factor=0.50, smooth_repeat=3)


def add_ptero_shape_keys(ptero_mesh):
    """
    Adds 3 lightweight glTF Morph Targets (<= 5 Quest 3 budget):
      1. wing_fold_drape — softly pushes inner mid-patagium outward & pleated when folded (zero torso clipping!)
      2. blink_crescent  — warm relaxed lower-cheek lift during pet_purr & sleep_loop
      3. brow_fierce     — subtle predatory brow furrow during trick_rawr & stalk_crouch
    """
    ptero_mesh.shape_key_add(name="Basis", from_mix=False)
    sk_drape = ptero_mesh.shape_key_add(name="wing_fold_drape", from_mix=False)
    sk_smile = ptero_mesh.shape_key_add(name="blink_crescent", from_mix=False)
    sk_brow = ptero_mesh.shape_key_add(name="brow_fierce", from_mix=False)

    # Identify vertices belonging to mat_ptero_membrane for clean wing-fold draping
    mem_mat_idx = next(
        (i for i, m in enumerate(ptero_mesh.data.materials) if m and m.name == "mat_ptero_membrane"),
        -1,
    )
    mem_verts = set()
    if mem_mat_idx >= 0:
        for poly in ptero_mesh.data.polygons:
            if poly.material_index == mem_mat_idx:
                for vi in poly.vertices:
                    mem_verts.add(vi)

    for idx, v in enumerate(ptero_mesh.data.vertices):
        co = v.co
        ax = abs(co.x)
        s = 1.0 if co.x >= 0 else -1.0

        # 1. wing_fold_drape: gently drapes mid-inner membrane slightly outward (+|x|) & aft (+y)
        if idx in mem_verts and 0.032 < ax < 0.210:
            span_env = smoothstep_scalar(0.032, 0.080, ax) * (1.0 - smoothstep_scalar(0.145, 0.210, ax))
            trail_env = smoothstep_scalar(-0.015, 0.045, co.y)
            pleat = math.sin(ax * 95.0) * 0.0022 * span_env * trail_env
            p = sk_drape.data[idx].co
            p.x += s * (0.010 * span_env * trail_env + pleat)
            p.y += 0.006 * span_env * trail_env
            p.z += 0.003 * span_env * trail_env

        # 2. blink_crescent: soft upward lift on lower malar cheek rim under eyes
        d_cheek = math.sqrt((ax - 0.015) ** 2 + (co.y + 0.076) ** 2 + (co.z - 0.215) ** 2)
        if d_cheek < 0.012:
            t = (1.0 - d_cheek / 0.012) ** 2
            sk_smile.data[idx].co.z += 0.0024 * t

        # 3. brow_fierce: subtle inner supraorbital brow furrow for fierce shriek/stalking
        d_brow = math.sqrt((ax - 0.0145) ** 2 + (co.y + 0.080) ** 2 + (co.z - 0.2315) ** 2)
        if d_brow < 0.013:
            t = (1.0 - d_brow / 0.013) ** 2
            sk_brow.data[idx].co.z -= 0.0020 * t
            sk_brow.data[idx].co.y -= 0.0012 * t


# ==============================================================================
# 6. STUDIO EEVEE BEAUTY PREVIEW, VALIDATION & GLB EXPORT
# ==============================================================================
def render_eevee_studio_shot(filepath: str, cam_pos: Vector, target: Vector, lens: float = 65.0):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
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
    )


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)

    # Stage 2 & 3: High-res sculpt + clean low-poly retopo
    body_high, body_low = build_ptero_body_high_and_low()
    jaw_high, jaw_low = build_ptero_jaw_high_and_low()

    # Stage 4: High-to-Low Cycles AO, MikkTSpace Normal & ORM PBR Baking (1280^2 -> sharp & <=4MB GLB!)
    unwrap_and_bake_body_pbr_cycles([body_low, jaw_low], [body_high, jaw_high], tex_size=1280)

    # Remove high-res sculpt meshes so only clean runtime geometry is exported
    for ho in (body_high, jaw_high):
        bpy.data.objects.remove(ho, do_unlink=True)

    mat_membrane = create_wing_membrane_material(tex_size=1024)
    mem_obj = build_wing_membranes(mat_membrane)

    # Stage 5: Skinning (<= 4 influences) & Consolidated <= 6 Materials
    skin_ptero_body(body_low)
    assign_const_or_fn_weights(jaw_low, {"jaw": 1.0})
    skin_wing_membranes(mem_obj)

    mat_eye = create_realistic_raptor_eye_material(tex_size=512)
    mat_dark_scales = make_flat_material("mat_ptero_dark_scales", "#3B3C30", roughness=0.58)
    mat_claws = make_flat_material("mat_ptero_claws", "#1D1B18", roughness=0.28)
    mat_tongue = make_flat_material("mat_ptero_tongue", "#A65C59", roughness=0.38)

    eye_objs = build_eyes_and_eyelids(mat_eye, mat_dark_scales)
    detail_objs = build_claws_talons_and_tongue(mat_claws, mat_dark_scales, mat_tongue)

    all_parts = [body_low, jaw_low, mem_obj] + eye_objs + detail_objs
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

    # Add 3 lightweight glTF morph targets
    add_ptero_shape_keys(ptero_mesh)

    # Stage 5 & 6: Armature + 26 Studio 12-Principles NLA Clips
    arm_obj = build_armature()
    ptero_mesh.parent = arm_obj
    mod = ptero_mesh.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj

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


if __name__ == "__main__":
    main()
