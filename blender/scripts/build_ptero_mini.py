"""
Photorealistic Mini Pterodactyl (ptero_mini) — Wildlife-Grade Sculpt, Cambered Wing Membranes & PBR Baker (.glb)
Compliant with docs/ASSET_PIPELINE.md (Three.js WebXR + Godot 4 OpenXR compatible).

Run via:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/scripts/build_ptero_mini.py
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

from ptero_animations import (  # noqa: E402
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


def smoothstep_scalar(e0: float, e1: float, x: float) -> float:
    if e1 == e0:
        return 0.0
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


def smoothstep_np(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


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


def apply_voxel_sculpt(obj, voxel_size=0.0020, smooth_iters=5, smooth_factor=0.50, target_tris=9600):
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

    cur_tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    if cur_tris > target_tris:
        dec = obj.modifiers.new(name="Decimate", type="DECIMATE")
        dec.ratio = max(0.04, target_tris / float(cur_tris))
        bpy.ops.object.modifier_apply(modifier=dec.name)

    for p in obj.data.polygons:
        p.use_smooth = True


def create_mesh_object(name: str, bm):
    me = bpy.data.meshes.new(name + "_data")
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    return obj


# ==============================================================================
# 1. ORGANIC BODY, SKULL, SWEPT CRANIAL CREST, SLEEK UPPER BEAK, WING SPARS & LEGS
# ==============================================================================
def build_ptero_body():
    bm = bmesh.new()

    # ---- Sleek Keeled Avian-Reptile Torso (Continuous Aerodynamic Dorsal Contour) ----
    add_sculpt_capsule(bm, (0.0, -0.022, 0.160), (0.0, 0.036, 0.088), 0.029, 0.019, scale_xy=(1.02, 0.92))
    add_sculpt_blob(bm, (0.0, -0.014, 0.148), (0.030, 0.033, 0.038), rot=(math.radians(32), 0, 0), seg=22, rings=16)
    add_sculpt_blob(bm, (0.0, -0.030, 0.144), (0.022, 0.021, 0.031), rot=(math.radians(24), 0, 0), seg=18, rings=12)
    add_sculpt_blob(bm, (0.0, 0.018, 0.104), (0.023, 0.026, 0.028), rot=(math.radians(28), 0, 0), seg=20, rings=14)

    # Short tapered pterosaur tail (matches concept art — compact stubby aerodynamic tail!)
    add_sculpt_capsule(bm, (0.0, 0.042, 0.086), (0.0, 0.086, 0.078), 0.014, 0.0075)
    add_sculpt_capsule(bm, (0.0, 0.086, 0.078), (0.0, 0.118, 0.074), 0.0075, 0.0028)

    # ---- Slender S-Curved Neck ----
    add_sculpt_capsule(bm, (0.0, -0.026, 0.166), (0.0, -0.044, 0.194), 0.019, 0.0145, scale_xy=(0.88, 1.08))
    add_sculpt_capsule(bm, (0.0, -0.044, 0.194), (0.0, -0.056, 0.218), 0.0145, 0.0145, scale_xy=(0.88, 1.06))
    add_sculpt_blob(bm, (0.0, -0.060, 0.207), (0.0115, 0.016, 0.012))

    # ---- Streamlined Cranium & Deep-Set Predatory Orbital Ridges ----
    add_sculpt_blob(bm, (0.0, -0.069, 0.222), (0.0185, 0.029, 0.0195), rot=(math.radians(-6), 0, 0), seg=22, rings=14)
    for s in (1.0, -1.0):
        # Sculpted overhanging avian-reptile supraorbital brow ridge
        add_sculpt_capsule(bm, (s * 0.0155, -0.064, 0.232), (s * 0.0142, -0.087, 0.229), 0.0052, 0.0044)
        # Lower malar / scaly cheek rim framing the eye snugly
        add_sculpt_capsule(bm, (s * 0.0155, -0.066, 0.214), (s * 0.0132, -0.086, 0.215), 0.0044, 0.0038)

    # ---- Compact, Broad-Based Swept Cranial Crest (Matches Concept Turnaround Proportions!) ----
    crest_pts = [
        ((0.0, -0.084, 0.232), (0.0115, 0.015, 0.011)),
        ((0.0, -0.064, 0.242), (0.0102, 0.017, 0.012)),
        ((0.0, -0.044, 0.252), (0.0084, 0.017, 0.0115)),
        ((0.0, -0.024, 0.263), (0.0066, 0.015, 0.0105)),
        ((0.0, -0.006, 0.273), (0.0048, 0.012, 0.0085)),
        ((0.0, 0.006, 0.281), (0.0032, 0.008, 0.0058)),
    ]
    for idx in range(len(crest_pts) - 1):
        p0, r0 = crest_pts[idx]
        p1, r1 = crest_pts[idx + 1]
        add_sculpt_capsule(bm, p0, p1, r0[2], r1[2], seg=14, rings=6, scale_xy=(r0[0] / r0[2], 1.15))
    # Smooth muscular occipital transition under crest
    add_sculpt_capsule(bm, (0.0, -0.056, 0.228), (0.0, -0.004, 0.268), 0.0080, 0.0038, scale_xy=(0.72, 1.25))

    # ---- Sleek Tapered Upper Beak (Unified Triangular Keratin Profile) ----
    beak_steps = [
        (-0.074, 0.219, 0.0150, 0.0130),
        (-0.098, 0.217, 0.0124, 0.0108),
        (-0.122, 0.215, 0.0096, 0.0086),
        (-0.146, 0.213, 0.0068, 0.0064),
        (-0.168, 0.211, 0.0044, 0.0044),
        (-0.186, 0.209, 0.0022, 0.0024),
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
    # Smooth dorsal rostrum ridge blending cleanly into brow & crest
    add_sculpt_capsule(bm, (0.0, -0.182, 0.211), (0.0, -0.076, 0.231), 0.0020, 0.0074, scale_xy=(0.60, 1.05))

    # ---- Wing Spars (Outstretched Rest Pose: X = -0.344 .. +0.344m) ----
    for s in (1.0, -1.0):
        add_sculpt_blob(bm, (s * 0.030, -0.022, 0.160), (0.021, 0.019, 0.018))
        add_sculpt_capsule(bm, (s * 0.024, -0.024, 0.160), (s * 0.086, -0.018, 0.164), 0.0138, 0.0100, scale_xy=(1.0, 0.85))
        add_sculpt_blob(bm, (s * 0.086, -0.016, 0.164), (0.0105, 0.0105, 0.0090))
        add_sculpt_capsule(bm, (s * 0.086, -0.018, 0.164), (s * 0.160, -0.038, 0.168), 0.0100, 0.0080, scale_xy=(1.0, 0.82))
        add_sculpt_blob(bm, (s * 0.160, -0.039, 0.168), (0.0090, 0.0095, 0.0080))
        add_sculpt_capsule(bm, (s * 0.160, -0.038, 0.168), (s * 0.256, -0.012, 0.172), 0.0074, 0.0048, scale_xy=(1.0, 0.78))
        add_sculpt_capsule(bm, (s * 0.256, -0.012, 0.172), (s * 0.342, 0.036, 0.170), 0.0048, 0.0022, scale_xy=(1.0, 0.75))

    # ---- Compact Raptorial Hind Legs ----
    for s in (1.0, -1.0):
        add_sculpt_capsule(bm, (s * 0.024, 0.020, 0.086), (s * 0.027, 0.016, 0.046), 0.0145, 0.0090)
        add_sculpt_capsule(bm, (s * 0.027, 0.016, 0.046), (s * 0.027, 0.024, 0.012), 0.0080, 0.0052)
        add_sculpt_blob(bm, (s * 0.027, 0.017, 0.010), (0.0072, 0.0095, 0.0055))

    body_obj = create_mesh_object("ptero_body_sculpt", bm)
    apply_voxel_sculpt(body_obj, voxel_size=0.0020, smooth_iters=5, smooth_factor=0.50, target_tris=9400)

    # Carve subtle anatomical recesses AFTER voxel remesh (deep eye sockets + slit nostrils + flush upper beak seam)
    for v in body_obj.data.vertices:
        x, y, z = v.co.x, v.co.y, v.co.z
        ax = abs(x)
        # Deep-set orbital socket around (±0.0135, -0.076, 0.224)
        de = math.sqrt((ax - 0.014) ** 2 + (y + 0.076) ** 2 + (z - 0.224) ** 2)
        if de < 0.0125:
            t = (1.0 - de / 0.0125) ** 2
            v.co.x -= math.copysign(0.0058 * t, x)
        # Elongated slit-like nasoantorbital nostril depressions midway along beak
        dn = math.sqrt(((ax - 0.0085) / 0.0065) ** 2 + ((y + 0.118) / 0.016) ** 2 + ((z - 0.217) / 0.0034) ** 2)
        if dn < 1.0:
            t = (1.0 - dn) ** 1.6
            v.co.x -= math.copysign(0.0032 * t, x)
        # Clean flush lower occlusal rim on upper beak so lower mandible seats tightly with zero gap!
        if y < -0.076 and z < 0.212 and ax < 0.014:
            target_bottom = 0.2082
            if v.co.z < target_bottom:
                v.co.z = v.co.z * 0.25 + target_bottom * 0.75
    body_obj.data.update()
    return body_obj


def build_ptero_jaw():
    bm = bmesh.new()
    # Sleek lower mandible that closes flush against the upper beak at z ~ 0.208!
    jaw_steps = [
        (-0.070, 0.207, 0.0122, 0.0068),
        (-0.098, 0.2065, 0.0100, 0.0058),
        (-0.126, 0.2065, 0.0074, 0.0046),
        (-0.154, 0.2068, 0.0046, 0.0034),
        (-0.180, 0.2075, 0.0020, 0.0020),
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
    add_sculpt_blob(bm, (0.0, -0.082, 0.202), (0.0105, 0.020, 0.0065))

    jaw_obj = create_mesh_object("ptero_jaw_sculpt", bm)
    apply_voxel_sculpt(jaw_obj, voxel_size=0.0018, smooth_iters=4, smooth_factor=0.50, target_tris=1100)

    for v in jaw_obj.data.vertices:
        if -0.158 < v.co.y < -0.074 and abs(v.co.x) < 0.0080 and v.co.z > 0.2075:
            t = 1.0 - abs(v.co.x) / 0.0080
            v.co.z -= 0.0028 * t
    jaw_obj.data.update()
    return jaw_obj


# ==============================================================================
# 2. PARAMETRIC CAMBERED PATAGIUM WING MEMBRANES
# ==============================================================================
def eval_leading_edge(u: float, side_sign: float) -> Vector:
    pts = [
        (0.0, Vector((side_sign * 0.024, -0.020, 0.158))),
        (0.24, Vector((side_sign * 0.086, -0.016, 0.163))),
        (0.50, Vector((side_sign * 0.160, -0.036, 0.168))),
        (0.76, Vector((side_sign * 0.256, -0.012, 0.172))),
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
        p_body = Vector((side_sign * 0.020, 0.026, 0.098))
        p_thigh = Vector((side_sign * 0.030, 0.028, 0.064))
        return p_body.lerp(p_thigh, t)

    t = (u - 0.14) / 0.86
    p0 = Vector((side_sign * 0.030, 0.028, 0.064))
    p1 = Vector((side_sign * 0.122, 0.066, 0.106))
    p2 = Vector((side_sign * 0.236, 0.066, 0.146))
    p3 = Vector((side_sign * 0.342, 0.036, 0.170))

    omt = 1.0 - t
    pos = (
        p0 * (omt ** 3)
        + p1 * (3.0 * (omt ** 2) * t)
        + p2 * (3.0 * omt * (t ** 2))
        + p3 * (t ** 3)
    )
    scallop = math.sin(t * math.pi) * 0.008
    pos.y -= scallop * (1.0 - 0.5 * t)
    return pos


def build_wing_membranes(mat_membrane):
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    n_u = 26
    n_v = 11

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
                camber = math.sin(v * math.pi) * 0.008 * (1.0 - 0.55 * u)
                half_thick = (0.0014 * (1.0 - 0.72 * v) + 0.00028) * (1.0 - 0.82 * (u ** 3))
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
                v0 = 0.02 + 0.96 * (iv / n_v)
                v1 = 0.02 + 0.96 * ((iv + 1) / n_v)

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

        for iu in range(n_u):
            u0 = 0.02 + 0.96 * (iu / n_u)
            if s > 0:
                f_rim = bm.faces.new((top_grid[iu][n_v], bot_grid[iu][n_v], bot_grid[iu + 1][n_v], top_grid[iu + 1][n_v]))
            else:
                f_rim = bm.faces.new((top_grid[iu][n_v], top_grid[iu + 1][n_v], bot_grid[iu + 1][n_v], bot_grid[iu][n_v]))
            for lp in f_rim.loops:
                lp[uv_layer].uv = (u0, 0.98)

        # Propatagium (subtle leading-edge membrane from shoulder to wrist)
        p_sh = Vector((s * 0.032, -0.026, 0.160))
        p_el = Vector((s * 0.086, -0.018, 0.164))
        p_wr = Vector((s * 0.158, -0.038, 0.168))
        p_lead_mid = Vector((s * 0.094, -0.042, 0.164))
        pro_top, pro_bot = [], []
        for i in range(9):
            t = i / 8.0
            inner = p_sh.lerp(p_el, t * 2.0) if t < 0.5 else p_el.lerp(p_wr, (t - 0.5) * 2.0)
            omt = 1.0 - t
            outer = p_sh * (omt * omt) + p_lead_mid * (2.0 * omt * t) + p_wr * (t * t)
            r_t, r_b = [], []
            for j in range(4):
                pt = outer.lerp(inner, j / 3.0)
                r_t.append(bm.verts.new(Vector((pt.x, pt.y, pt.z + 0.0008))))
                r_b.append(bm.verts.new(Vector((pt.x, pt.y, pt.z - 0.0008))))
            pro_top.append(r_t)
            pro_bot.append(r_b)

        for i in range(8):
            u0 = 0.06 + 0.42 * (i / 8.0)
            u1 = 0.06 + 0.42 * ((i + 1) / 8.0)
            for j in range(3):
                v0 = 0.03 + 0.16 * (j / 3.0)
                v1 = 0.03 + 0.16 * ((j + 1) / 3.0)
                if s > 0:
                    ft = bm.faces.new((pro_top[i][j], pro_top[i][j + 1], pro_top[i + 1][j + 1], pro_top[i + 1][j]))
                    fb = bm.faces.new((pro_bot[i][j], pro_bot[i + 1][j], pro_bot[i + 1][j + 1], pro_bot[i][j + 1]))
                else:
                    ft = bm.faces.new((pro_top[i][j], pro_top[i + 1][j], pro_top[i + 1][j + 1], pro_top[i][j + 1]))
                    fb = bm.faces.new((pro_bot[i][j], pro_bot[i][j + 1], pro_bot[i + 1][j + 1], pro_bot[i + 1][j]))
                for lp in ft.loops:
                    lp[uv_layer].uv = (u0, v0)
                for lp in fb.loops:
                    lp[uv_layer].uv = (u1, v1)

    mem_obj = create_mesh_object("ptero_wing_membranes", bm)
    for p in mem_obj.data.polygons:
        p.use_smooth = True
    mem_obj.data.materials.append(mat_membrane)
    return mem_obj


# ==============================================================================
# 3. NATURALISTIC PHOTOREALISTIC PBR BAKERS (EARTHY TONES + SUBTLE NORMAL RELIEF!)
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
    Photorealistic warm golden-ochre / weathered parchment-leather patagium matching concept art:
    - Smooth translucent honey-amber & dusty sandstone-ochre leather (NO heavy corrugated stripes!)
    - Subtle organic branching subdermal veins & fine skin micro-grain
    - Weathered dark slate-olive leading edge & wingtip transition
    """
    us = np.linspace(0.0, 1.0, tex_size, dtype=np.float32)[None, :]
    vs = np.linspace(0.0, 1.0, tex_size, dtype=np.float32)[:, None]

    # Smooth multi-scale organic leathery variation (natural blotches, subtle parchment patina)
    n1 = np.sin(us * 11.0 + np.cos(vs * 9.0)) * np.cos(vs * 13.0 - us * 8.0)
    n2 = np.sin(us * 29.0 - vs * 25.0 + n1 * 1.5) * np.cos(vs * 33.0 + us * 27.0)
    n3 = np.sin(us * 77.0 + vs * 69.0 + n2 * 1.2) * np.cos(vs * 83.0 - us * 71.0)
    n4 = np.sin(us * 190.0 - vs * 175.0) * np.cos(vs * 185.0 + us * 165.0)
    mottle = 0.5 + 0.22 * n1 + 0.16 * n2 + 0.09 * n3 + 0.04 * n4

    # Ultra-delicate parallel actinofibril micro-lines (very subtle — never looks like woodgrain!)
    fiber_coord = us * 165.0 + vs * 26.0 + 1.2 * n1
    actinofibrils = 0.5 + 0.5 * np.sin(fiber_coord * 6.283185)

    # Gentle soft leathery tension creases fanning from wrist/elbow
    angle_wrist = np.arctan2(vs + 0.08, us - 0.46)
    tension_folds = 0.5 + 0.5 * np.sin(angle_wrist * 14.0 + n1 * 1.4)
    tension_folds *= smoothstep_np(0.08, 0.35, vs) * (1.0 - 0.50 * us)

    # Delicate branching subdermal vascular veins (matching concept art!)
    vein_field = np.zeros((tex_size, tex_size), dtype=np.float32)
    vessel_specs = [
        (0.16, 0.06, 0.30, 0.86, 0.0032),
        (0.28, 0.04, 0.41, 0.91, 0.0036),
        (0.42, 0.03, 0.55, 0.88, 0.0038),
        (0.53, 0.03, 0.69, 0.82, 0.0034),
        (0.66, 0.04, 0.80, 0.74, 0.0028),
        (0.78, 0.05, 0.90, 0.64, 0.0022),
        # Organic secondary forks
        (0.35, 0.36, 0.23, 0.88, 0.0022),
        (0.49, 0.34, 0.46, 0.93, 0.0020),
        (0.61, 0.30, 0.73, 0.84, 0.0019),
        (0.44, 0.56, 0.59, 0.94, 0.0017),
        (0.72, 0.36, 0.84, 0.70, 0.0016),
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
        v_contrib = np.exp(-((dist / taper_w) ** 2)) * (1.0 - 0.28 * t)
        vein_field = np.maximum(vein_field, v_contrib)

    # Warm translucent honey-ochre / golden-sandstone patagium (natural, earthy — NOT neon orange!)
    r = 0.68 + 0.14 * mottle - 0.02 * actinofibrils
    g = 0.52 + 0.12 * mottle - 0.015 * actinofibrils
    b = 0.30 + 0.08 * mottle - 0.01 * actinofibrils

    # Warm subtle backlit glow in thinner mid-membrane region
    thin_center = smoothstep_np(0.16, 0.55, vs) * (1.0 - smoothstep_np(0.78, 0.98, vs)) * smoothstep_np(0.14, 0.45, us) * (1.0 - smoothstep_np(0.68, 0.94, us))
    r += 0.10 * thin_center
    g += 0.08 * thin_center
    b += 0.03 * thin_center

    # Soft dark weathered olive-umber leading edge, wingtip & trailing hem
    lead_border = 1.0 - smoothstep_np(0.02, 0.22, vs)
    tip_border = smoothstep_np(0.66, 0.98, us)
    trail_border = smoothstep_np(0.86, 0.99, vs) * 0.52
    body_border = (1.0 - smoothstep_np(0.02, 0.18, us)) * 0.70
    dark_edge = np.clip(np.maximum(np.maximum(lead_border, tip_border), np.maximum(trail_border, body_border)), 0.0, 1.0)

    r = r * (1.0 - dark_edge) + (0.29 + 0.06 * mottle) * dark_edge
    g = g * (1.0 - dark_edge) + (0.27 + 0.05 * mottle) * dark_edge
    b = b * (1.0 - dark_edge) + (0.21 + 0.04 * mottle) * dark_edge

    # Subtle subdermal warm umber-sienna veins
    vein_vis = vein_field * (1.0 - 0.55 * dark_edge) * 0.46
    r = r * (1.0 - vein_vis) + 0.38 * vein_vis
    g = g * (1.0 - vein_vis) + 0.23 * vein_vis
    b = b * (1.0 - vein_vis) + 0.13 * vein_vis

    fold_ao = 1.0 - (1.0 - tension_folds) * 0.09
    r *= fold_ao
    g *= fold_ao
    b *= fold_ao

    col_rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    col_rgba[:, :, 0] = arr_srgb_to_lin(r)
    col_rgba[:, :, 1] = arr_srgb_to_lin(g)
    col_rgba[:, :, 2] = arr_srgb_to_lin(b)

    # Gentle organic leather normal relief (smooth taut skin + subtle raised veins + delicate fibers)
    height = (
        0.10 * actinofibrils
        + 0.28 * tension_folds
        + 0.42 * vein_field
        + 0.25 * mottle
        + 0.06 * n4
    )
    nrm_rgba = height_to_tangent_normal_rgb(height, strength=1.15)

    r_size = 512
    rough_full = np.clip(0.56 + 0.12 * dark_edge - 0.06 * vein_field + 0.05 * (1.0 - mottle), 0.44, 0.78)
    factor = tex_size // r_size
    rough_small = rough_full.reshape(r_size, factor, r_size, factor).mean(axis=(1, 3))
    rgh_rgba = np.ones((r_size, r_size, 4), dtype=np.float32)
    rgh_rgba[:, :, 0] = rough_small
    rgh_rgba[:, :, 1] = rough_small
    rgh_rgba[:, :, 2] = rough_small

    col_img = bpy.data.images.new("ptero_membrane_basecolor", width=tex_size, height=tex_size, alpha=True)
    col_img.pixels.foreach_set(col_rgba.ravel())
    col_img.pack()

    nrm_img = bpy.data.images.new("ptero_membrane_normal", width=tex_size, height=tex_size, alpha=False)
    nrm_img.colorspace_settings.name = "Non-Color"
    nrm_img.pixels.foreach_set(nrm_rgba.ravel())
    nrm_img.pack()

    rgh_img = bpy.data.images.new("ptero_membrane_roughness", width=r_size, height=r_size, alpha=False)
    rgh_img.colorspace_settings.name = "Non-Color"
    rgh_img.pixels.foreach_set(rgh_rgba.ravel())
    rgh_img.pack()

    mat = bpy.data.materials.new("mat_ptero_membrane")
    mat.diffuse_color = hex_rgba("#B3884D")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.58

    col_node = nt.nodes.new("ShaderNodeTexImage")
    col_node.image = col_img
    nt.links.new(col_node.outputs["Color"], bsdf.inputs["Base Color"])

    rgh_node = nt.nodes.new("ShaderNodeTexImage")
    rgh_node.image = rgh_img
    nt.links.new(rgh_node.outputs["Color"], bsdf.inputs["Roughness"])

    nrm_tex = nt.nodes.new("ShaderNodeTexImage")
    nrm_tex.image = nrm_img
    nrm_map = nt.nodes.new("ShaderNodeNormalMap")
    nrm_map.inputs["Strength"].default_value = 0.42
    nt.links.new(nrm_tex.outputs["Color"], nrm_map.inputs["Color"])
    nt.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def eval_ptero_body_pbr(px, py, pz, nx, ny, nz):
    """
    Photorealistic weathered earth-olive, sandstone-cream, dusty bone-keratin beak & muted terracotta-ochre crest
    matching assets/concept/ptero_mini_turnaround.png!
    """
    ax = np.abs(px)
    n3 = fbm_3d(px, py, pz)

    # Regional masks
    crest_diag = (pz - 0.230) + (py + 0.084) * 0.48
    crest_mask = smoothstep_np(0.002, 0.015, crest_diag) * smoothstep_np(0.226, 0.236, pz) * (1.0 - smoothstep_np(0.015, 0.026, ax))
    beak_mask = smoothstep_np(-0.082, -0.098, py) * smoothstep_np(0.194, 0.201, pz) * (1.0 - crest_mask)
    face_mask = smoothstep_np(0.198, 0.210, pz) * smoothstep_np(-0.052, -0.068, py) * (1.0 - beak_mask) * (1.0 - crest_mask)
    wing_spar_mask = smoothstep_np(0.038, 0.058, ax) * smoothstep_np(0.125, 0.145, pz)
    leg_scale_mask = 1.0 - smoothstep_np(0.042, 0.064, pz)
    pycnofiber_mask = np.clip(1.0 - np.maximum(np.maximum(crest_mask, beak_mask), np.maximum(face_mask, np.maximum(wing_spar_mask * 0.55, leg_scale_mask))), 0.0, 1.0)

    # ---- Natural Weathered Slate-Olive & Moss-Umber Dappled Body ----
    dapple = np.sin(py * 62.0 + pz * 54.0 + n3 * 2.4) * np.cos(ax * 60.0 - pz * 42.0)
    pycno_streaks = 0.5 + 0.5 * np.sin((px * 310.0 + py * 110.0) + n3 * 2.6) * np.cos(pz * 85.0 + n3 * 1.5)

    r = 0.34 + 0.07 * n3 + 0.045 * dapple + 0.028 * pycno_streaks * pycnofiber_mask
    g = 0.35 + 0.07 * n3 + 0.042 * dapple + 0.026 * pycno_streaks * pycnofiber_mask
    b = 0.26 + 0.05 * n3 + 0.028 * dapple + 0.018 * pycno_streaks * pycnofiber_mask

    dark_spots = smoothstep_np(0.24, 0.72, dapple + 0.38 * n3) * (1.0 - beak_mask) * (1.0 - crest_mask) * 0.42
    r *= (1.0 - dark_spots)
    g *= (1.0 - dark_spots)
    b *= (1.0 - dark_spots * 0.88)

    # ---- Warm Pale Sandstone-Cream Breast, Belly & Throat Countershading ----
    front_chest = smoothstep_np(-0.12, -0.64, ny) * smoothstep_np(0.075, 0.115, pz) * (1.0 - smoothstep_np(0.206, 0.220, pz)) * (1.0 - smoothstep_np(0.022, 0.042, ax))
    belly_under = smoothstep_np(-0.20, -0.75, nz) * (1.0 - wing_spar_mask) * (1.0 - beak_mask) * smoothstep_np(0.065, 0.095, pz)
    cream_mask = np.clip(np.maximum(front_chest, belly_under * 0.85), 0.0, 1.0)
    cream_r = 0.72 + 0.06 * n3 + 0.03 * pycno_streaks
    cream_g = 0.67 + 0.05 * n3 + 0.025 * pycno_streaks
    cream_b = 0.56 + 0.04 * n3 + 0.02 * pycno_streaks
    r = r * (1.0 - cream_mask) + cream_r * cream_mask
    g = g * (1.0 - cream_mask) + cream_g * cream_mask
    b = b * (1.0 - cream_mask) + cream_b * cream_mask

    # ---- Naturalistic Weathered Ochre, Earthy Sienna & Soft Umber Banded Crest! ----
    crest_u = (py + 0.084) * 0.72 + (pz - 0.230) * 0.69
    crest_band = 0.5 + 0.5 * np.sin(crest_u * 235.0 + n3 * 1.4)
    crest_grooves = 0.5 + 0.5 * np.sin((pz - py * 0.50) * 520.0 + n3 * 1.4)
    dark_band = smoothstep_np(0.42, 0.84, crest_band) * 0.58

    cr_r = (0.64 - 0.30 * dark_band) + 0.045 * crest_grooves + 0.04 * n3
    cr_g = (0.47 - 0.22 * dark_band) + 0.035 * crest_grooves + 0.03 * n3
    cr_b = (0.29 - 0.14 * dark_band) + 0.025 * crest_grooves + 0.02 * n3
    ridge_hl = smoothstep_np(0.50, 0.92, nz) * 0.14
    cr_r = np.clip(cr_r + ridge_hl, 0.0, 1.0)
    cr_g = np.clip(cr_g + ridge_hl * 0.90, 0.0, 1.0)
    cr_b = np.clip(cr_b + ridge_hl * 0.65, 0.0, 1.0)
    r = r * (1.0 - crest_mask) + cr_r * crest_mask
    g = g * (1.0 - crest_mask) + cr_g * crest_mask
    b = b * (1.0 - crest_mask) + cr_b * crest_mask

    # ---- Weathered Dusty Bone-Tan / Olive-Ochre Keratin Beak (Matching Concept Art!) ----
    beak_t = smoothstep_np(-0.082, -0.184, py)
    beak_striations = 0.5 + 0.5 * np.sin(pz * 760.0 + ax * 640.0 + n3 * 2.0)
    # Pale dusty horn-tan near base blending gently to warm weathered olive-brown toward tip
    bk_r = (0.61 - 0.13 * beak_t) + 0.045 * beak_striations + 0.04 * n3
    bk_g = (0.55 - 0.14 * beak_t) + 0.040 * beak_striations + 0.035 * n3
    bk_b = (0.42 - 0.13 * beak_t) + 0.030 * beak_striations + 0.025 * n3
    # Subtle dark horn tip & dorsal culmen ridge
    tip_dark = smoothstep_np(0.78, 1.0, beak_t) * 0.28
    ridge_dark = smoothstep_np(0.70, 0.96, nz) * 0.12
    bk_r *= (1.0 - tip_dark - ridge_dark)
    bk_g *= (1.0 - tip_dark - ridge_dark)
    bk_b *= (1.0 - tip_dark - ridge_dark)
    # Dark nostril fenestra recess shadow
    nostril_ao = np.exp(-(((ax - 0.0082) / 0.0055) ** 2 + ((py + 0.118) / 0.014) ** 2 + ((pz - 0.217) / 0.0030) ** 2))
    bk_r *= (1.0 - nostril_ao * 0.72)
    bk_g *= (1.0 - nostril_ao * 0.72)
    bk_b *= (1.0 - nostril_ao * 0.72)

    r = r * (1.0 - beak_mask) + bk_r * beak_mask
    g = g * (1.0 - beak_mask) + bk_g * beak_mask
    b = b * (1.0 - beak_mask) + bk_b * beak_mask

    # Subtle muted pink-flesh inner oral cavity (recessed strictly inside beak so closed seam stays dark keratin!)
    inner_mouth = (
        smoothstep_np(-0.072, -0.084, py)
        * (1.0 - smoothstep_np(-0.150, -0.164, py))
        * (1.0 - smoothstep_np(0.0036, 0.0056, ax))
        * smoothstep_np(0.205, 0.2072, pz)
        * (1.0 - smoothstep_np(0.2092, 0.2108, pz))
        * smoothstep_np(0.55, 0.85, nz)
    )
    r = r * (1.0 - inner_mouth) + 0.62 * inner_mouth
    g = g * (1.0 - inner_mouth) + 0.36 * inner_mouth
    b = b * (1.0 - inner_mouth) + 0.35 * inner_mouth

    # ---- Polygonal Reptilian Cheek/Snout Scales & Scaled Shins ----
    face_scales = voronoi_scale_field(py + px * 0.35, pz, freq=260.0)
    leg_scales = voronoi_scale_field(px + py * 0.7, pz * 1.2, freq=195.0)
    wing_scales = voronoi_scale_field(px * 0.8, py + pz * 0.7, freq=160.0)

    crevice_dark = 1.0 - np.clip(
        (1.0 - face_scales) * face_mask * 0.24
        + (1.0 - leg_scales) * leg_scale_mask * 0.26
        + (1.0 - wing_scales) * wing_spar_mask * 0.15,
        0.0,
        0.38,
    )
    r *= crevice_dark
    g *= crevice_dark
    b *= crevice_dark

    # Naturalistic dark scaly orbital ring framing the golden-amber eye
    eye_ring = np.exp(-(((ax - 0.0145) ** 2 + (py + 0.076) ** 2 + (pz - 0.224) ** 2) / (0.0115 ** 2)))
    r = r * (1.0 - eye_ring * 0.35) + 0.14 * (eye_ring * 0.35)
    g = g * (1.0 - eye_ring * 0.35) + 0.14 * (eye_ring * 0.35)
    b = b * (1.0 - eye_ring * 0.35) + 0.11 * (eye_ring * 0.35)

    # Subtle natural micro-relief heightfield
    height = (
        face_scales * face_mask * 0.72
        + leg_scales * leg_scale_mask * 0.75
        + wing_scales * wing_spar_mask * 0.40
        + beak_striations * beak_mask * 0.35
        + crest_grooves * crest_mask * 0.38
        + pycno_streaks * pycnofiber_mask * 0.34
    )

    # Physically plausible matte-to-satin organic roughness (NO shiny plastic look!)
    rough = (
        0.82 * pycnofiber_mask
        + 0.60 * face_mask
        + 0.56 * leg_scale_mask
        + 0.54 * wing_spar_mask
        + 0.46 * beak_mask
        + 0.48 * crest_mask
        + 0.05 * n3
    )

    return (
        np.clip(r, 0.0, 1.0),
        np.clip(g, 0.0, 1.0),
        np.clip(b, 0.0, 1.0),
        np.clip(height, 0.0, 1.0),
        np.clip(rough, 0.36, 0.92),
    )


def unwrap_and_bake_body_pbr(skin_objs, tex_size=1536):
    bpy.ops.object.select_all(action="DESELECT")
    for o in skin_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = skin_objs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0.012)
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
            uv0, uv1, uv2 = uv_data[l0].uv, uv_data[l1].uv, uv_data[l2].uv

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

            w0i, w1i, w2i = w0[inside][:, None], w1[inside][:, None], w2[inside][:, None]
            sub_pos = pos_buf[min_y : max_y + 1, min_x : max_x + 1]
            sub_nrm = nrm_buf[min_y : max_y + 1, min_x : max_x + 1]
            sub_msk = mask_buf[min_y : max_y + 1, min_x : max_x + 1]

            sub_pos[inside] = w0i * p0 + w1i * p1 + w2i * p2
            sub_nrm[inside] = w0i * n0 + w1i * n1 + w2i * n2
            sub_msk[inside] = True

    r, g, b, height_full, rough_full = eval_ptero_body_pbr(
        pos_buf[:, :, 0],
        pos_buf[:, :, 1],
        pos_buf[:, :, 2],
        nrm_buf[:, :, 0],
        nrm_buf[:, :, 1],
        nrm_buf[:, :, 2],
    )

    color_rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    color_rgba[:, :, 0] = arr_srgb_to_lin(r)
    color_rgba[:, :, 1] = arr_srgb_to_lin(g)
    color_rgba[:, :, 2] = arr_srgb_to_lin(b)

    unpainted = ~mask_buf
    color_rgba[unpainted, 0] = srgb_to_linear(0.35)
    color_rgba[unpainted, 1] = srgb_to_linear(0.35)
    color_rgba[unpainted, 2] = srgb_to_linear(0.26)
    height_full[unpainted] = 0.5
    rough_full[unpainted] = 0.65

    cur_mask = mask_buf.copy()
    for _ in range(4):
        dilated_c = color_rgba.copy()
        dilated_h = height_full.copy()
        dilated_r = rough_full.copy()
        new_mask = cur_mask.copy()
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            shifted_m = np.roll(cur_mask, shift=(dy, dx), axis=(0, 1))
            fill = (~new_mask) & shifted_m
            if np.any(fill):
                dilated_c[fill] = np.roll(color_rgba, shift=(dy, dx), axis=(0, 1))[fill]
                dilated_h[fill] = np.roll(height_full, shift=(dy, dx), axis=(0, 1))[fill]
                dilated_r[fill] = np.roll(rough_full, shift=(dy, dx), axis=(0, 1))[fill]
                new_mask[fill] = True
        color_rgba = dilated_c
        height_full = dilated_h
        rough_full = dilated_r
        cur_mask = new_mask

    # Crisp 768x768 Normal Map & 512x512 Roughness Map (lean .glb + photographic scale relief!)
    n_size = 768
    nf = tex_size // n_size
    height_n = height_full.reshape(n_size, nf, n_size, nf).mean(axis=(1, 3))
    nrm_rgba = height_to_tangent_normal_rgb(height_n, strength=1.7)

    r_size = 512
    rf = tex_size // r_size
    rough_small = rough_full.reshape(r_size, rf, r_size, rf).mean(axis=(1, 3))
    rgh_rgba = np.ones((r_size, r_size, 4), dtype=np.float32)
    rgh_rgba[:, :, 0] = rough_small
    rgh_rgba[:, :, 1] = rough_small
    rgh_rgba[:, :, 2] = rough_small

    col_img = bpy.data.images.new("ptero_body_basecolor", width=tex_size, height=tex_size, alpha=True)
    col_img.pixels.foreach_set(color_rgba.ravel())
    col_img.pack()

    nrm_img = bpy.data.images.new("ptero_body_normal", width=n_size, height=n_size, alpha=False)
    nrm_img.colorspace_settings.name = "Non-Color"
    nrm_img.pixels.foreach_set(nrm_rgba.ravel())
    nrm_img.pack()

    rgh_img = bpy.data.images.new("ptero_body_roughness", width=r_size, height=r_size, alpha=False)
    rgh_img.colorspace_settings.name = "Non-Color"
    rgh_img.pixels.foreach_set(rgh_rgba.ravel())
    rgh_img.pack()

    mat = bpy.data.materials.new("mat_ptero_body")
    mat.diffuse_color = hex_rgba("#5A5944")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")

    col_node = nt.nodes.new("ShaderNodeTexImage")
    col_node.image = col_img
    nt.links.new(col_node.outputs["Color"], bsdf.inputs["Base Color"])

    rgh_node = nt.nodes.new("ShaderNodeTexImage")
    rgh_node.image = rgh_img
    nt.links.new(rgh_node.outputs["Color"], bsdf.inputs["Roughness"])

    nrm_tex = nt.nodes.new("ShaderNodeTexImage")
    nrm_tex.image = nrm_img
    nrm_map = nt.nodes.new("ShaderNodeNormalMap")
    nrm_map.inputs["Strength"].default_value = 0.60
    nt.links.new(nrm_tex.outputs["Color"], nrm_map.inputs["Color"])
    nt.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])

    for o in skin_objs:
        o.data.materials.clear()
        o.data.materials.append(mat)
    return mat


# ==============================================================================
# 4. GOLDEN-AMBER RAPTORIAL EYES, EYELIDS, CURVED WING CLAWS, TALONS & TONGUE
# ==============================================================================
def create_realistic_raptor_eye_material(tex_size=512):
    """512x512 golden-honey avian-reptile iris with dark limbal ring, keen pupil & wet cornea."""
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

    fibers = 0.5 + 0.5 * np.sin(ang * 42.0 + np.sin(ang * 15.0) * 1.4 + r_dist * 14.0)
    fine_fibers = 0.5 + 0.5 * np.sin(ang * 98.0 - r_dist * 28.0)
    iris_mask = r_dist < 0.74
    t_r = np.clip(r_dist / 0.74, 0.0, 1.0)

    # True golden-honey / amber hawk eye (rich warm gold, NOT reddish-orange!)
    ir_r = (0.94 - 0.18 * t_r) * (0.82 + 0.20 * fibers + 0.08 * fine_fibers)
    ir_g = (0.82 - 0.22 * t_r) * (0.80 + 0.22 * fibers + 0.08 * fine_fibers)
    ir_b = (0.30 - 0.14 * t_r) * (0.75 + 0.18 * fibers)

    limbal = smoothstep_np(0.56, 0.73, r_dist)
    ir_r = ir_r * (1.0 - limbal * 0.84) + 0.04 * (limbal * 0.84)
    ir_g = ir_g * (1.0 - limbal * 0.84) + 0.03 * (limbal * 0.84)
    ir_b = ir_b * (1.0 - limbal * 0.86) + 0.02 * (limbal * 0.86)

    top_shadow = smoothstep_np(0.16, 0.65, dy) * 0.36
    ir_r *= (1.0 - top_shadow)
    ir_g *= (1.0 - top_shadow)
    ir_b *= (1.0 - top_shadow)

    col_r = np.where(iris_mask, np.clip(ir_r, 0.0, 1.0), col_r)
    col_g = np.where(iris_mask, np.clip(ir_g, 0.0, 1.0), col_g)
    col_b = np.where(iris_mask, np.clip(ir_b, 0.0, 1.0), col_b)

    # Keen glossy dark avian pupil
    pupil_r = np.sqrt((dx * 1.04) ** 2 + (dy * 0.98) ** 2)
    pupil_edge = 1.0 - smoothstep_np(0.38, 0.42, pupil_r)
    col_r = col_r * (1.0 - pupil_edge) + 0.012 * pupil_edge
    col_g = col_g * (1.0 - pupil_edge) + 0.012 * pupil_edge
    col_b = col_b * (1.0 - pupil_edge) + 0.015 * pupil_edge

    # Crisp pinpoint daylight corneal reflection
    c1 = np.exp(-(((dx + 0.18) ** 2 + (dy - 0.20) ** 2) / (0.068 ** 2))) * 0.95
    c2 = np.exp(-(((dx - 0.18) ** 2 + (dy + 0.18) ** 2) / (0.035 ** 2))) * 0.30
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
    bsdf.inputs["Roughness"].default_value = 0.04
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.85
        bsdf.inputs["Coat Roughness"].default_value = 0.03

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


def build_eyes_and_eyelids(mat_eye, mat_eyelid):
    out = []
    eye_rad = 0.0076  # Slightly deeper-set, natural predatory proportion (not cartoonishly bulging!)
    for side, s in [("L", 1.0), ("R", -1.0)]:
        center = Vector((s * 0.0130, -0.076, 0.2235))
        look_dir = Vector((s * 0.78, -0.62, 0.02)).normalized()
        up_dir = Vector((0.0, 0.0, 1.0))
        right_dir = look_dir.cross(up_dir).normalized()
        true_up = right_dir.cross(look_dir).normalized()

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
                    u = 0.5 + rel.dot(right_dir) * 0.54
                    v = 0.5 + rel.dot(true_up) * 0.54
                else:
                    u, v = 0.04, 0.04
                lp[uv_layer].uv = (max(0.01, min(0.99, u)), max(0.01, min(0.99, v)))
        eye_obj = create_mesh_object(f"ptero_eye_{side}", bm)
        for p in eye_obj.data.polygons:
            p.use_smooth = True
        eye_obj.data.materials.append(mat_eye)
        assign_const_or_fn_weights(eye_obj, {f"eye_{side}": 1.0})
        out.append(eye_obj)

        bm_lid = bmesh.new()
        bmesh.ops.create_uvsphere(bm_lid, u_segments=18, v_segments=10, radius=eye_rad + 0.0007)
        del_verts = [v for v in bm_lid.verts if v.co.z < 0.0022 or v.co.y > 0.0028]
        bmesh.ops.delete(bm_lid, geom=del_verts, context="VERTS")
        tilt_m = Euler((math.radians(-62), 0.0, 0.0), "XYZ").to_matrix()
        for v in bm_lid.verts:
            v.co = (tilt_m @ v.co) + center
        lid_obj = create_mesh_object(f"ptero_eyelid_{side}", bm_lid)
        for p in lid_obj.data.polygons:
            p.use_smooth = True
        lid_obj.data.materials.append(mat_eyelid)
        assign_const_or_fn_weights(lid_obj, {f"eyelid_{side}": 1.0})
        out.append(lid_obj)
    return out


def build_claws_talons_and_tongue(mat_claws, mat_foot_skin, mat_tongue):
    out = []

    # 1. Delicate naturally curved hooked wing-wrist claws (3 tiny fingers + hooked tips!)
    for side, s in [("L", 1.0), ("R", -1.0)]:
        bm_dig = bmesh.new()
        bm_cl = bmesh.new()
        wrist = Vector((s * 0.160, -0.040, 0.168))
        claw_specs = [
            (Vector((s * -0.004, -0.003, -0.001)), Vector((s * -0.007, -0.012, -0.004)), Vector((s * -0.008, -0.015, -0.010))),
            (Vector((s * 0.000, -0.004, -0.001)), Vector((s * -0.001, -0.015, -0.004)), Vector((s * -0.001, -0.018, -0.011))),
            (Vector((s * 0.004, -0.003, 0.000)), Vector((s * 0.004, -0.013, -0.003)), Vector((s * 0.004, -0.016, -0.009))),
        ]
        for p0, p1, p2 in claw_specs:
            add_sculpt_capsule(bm_dig, wrist + p0, wrist + p1, 0.0022, 0.0015, seg=6, rings=2, cap_seg=6, cap_rings=4)
            add_sculpt_capsule(bm_cl, wrist + p1, wrist + p2, 0.0014, 0.0005, seg=6, rings=2, cap_seg=5, cap_rings=3)
        dig_obj = create_mesh_object(f"ptero_wing_digits_{side}", bm_dig)
        for p in dig_obj.data.polygons:
            p.use_smooth = True
        dig_obj.data.materials.append(mat_foot_skin)
        assign_const_or_fn_weights(dig_obj, {f"wing_forearm_{side}": 0.65, f"wing_hand_{side}": 0.35})
        out.append(dig_obj)

        cl_obj = create_mesh_object(f"ptero_wing_claws_{side}", bm_cl)
        for p in cl_obj.data.polygons:
            p.use_smooth = True
        cl_obj.data.materials.append(mat_claws)
        assign_const_or_fn_weights(cl_obj, {f"wing_forearm_{side}": 0.65, f"wing_hand_{side}": 0.35})
        out.append(cl_obj)

    # 2. Articulated 4-toed arched raptorial feet & curved talons planted squarely at Z = 0.0!
    for side, s in [("L", 1.0), ("R", -1.0)]:
        ankle = Vector((s * 0.027, 0.016, 0.009))
        bm_toes = bmesh.new()
        bm_talons = bmesh.new()
        toe_defs = [
            (Vector((s * -0.008, -0.015, -0.002)), Vector((s * -0.010, -0.029, -0.005)), Vector((s * -0.011, -0.036, -0.008))),
            (Vector((s * 0.000, -0.017, -0.002)), Vector((s * 0.000, -0.034, -0.005)), Vector((s * 0.000, -0.042, -0.008))),
            (Vector((s * 0.008, -0.015, -0.002)), Vector((s * 0.010, -0.028, -0.005)), Vector((s * 0.011, -0.035, -0.008))),
            (Vector((s * -0.002, 0.012, -0.003)), Vector((s * -0.002, 0.022, -0.005)), Vector((s * -0.002, 0.028, -0.008))),
        ]
        for k1, k2, tip in toe_defs:
            p_base = ankle + Vector((k1.x * 0.25, k1.y * 0.25, -0.002))
            add_sculpt_capsule(bm_toes, p_base, ankle + k1, 0.0034, 0.0028, seg=6, rings=2, cap_seg=6, cap_rings=4)
            add_sculpt_capsule(bm_toes, ankle + k1, ankle + k2, 0.0028, 0.0022, seg=6, rings=2, cap_seg=6, cap_rings=4)
            add_sculpt_capsule(bm_talons, ankle + k2, ankle + tip, 0.0020, 0.0006, seg=6, rings=2, cap_seg=5, cap_rings=3)

        toes_obj = create_mesh_object(f"ptero_toes_{side}", bm_toes)
        for p in toes_obj.data.polygons:
            p.use_smooth = True
        toes_obj.data.materials.append(mat_foot_skin)
        assign_const_or_fn_weights(toes_obj, {f"foot_{side}": 1.0})
        out.append(toes_obj)

        talons_obj = create_mesh_object(f"ptero_talons_{side}", bm_talons)
        for p in talons_obj.data.polygons:
            p.use_smooth = True
        talons_obj.data.materials.append(mat_claws)
        assign_const_or_fn_weights(talons_obj, {f"foot_{side}": 1.0})
        out.append(talons_obj)

    # 3. Slender realistic tongue tucked inside lower mandible
    bm_t = bmesh.new()
    add_sculpt_capsule(bm_t, (0.0, -0.084, 0.207), (0.0, -0.146, 0.2065), 0.0038, 0.0014, seg=8, rings=4, scale_xy=(1.1, 0.55), cap_seg=6, cap_rings=4)
    tongue_obj = create_mesh_object("ptero_tongue", bm_t)
    for p in tongue_obj.data.polygons:
        p.use_smooth = True
    tongue_obj.data.materials.append(mat_tongue)
    assign_const_or_fn_weights(tongue_obj, {"jaw": 1.0})
    out.append(tongue_obj)

    return out


# ==============================================================================
# 5. RIGID HEAD/BEAK + CONTINUOUS ANATOMICAL BODY & WING MEMBRANE SKINNING
# ==============================================================================
def skin_ptero_body(body_obj):
    def body_weight_fn(co: Vector):
        x, y, z = co.x, co.y, co.z
        side = "L" if x >= 0 else "R"
        ax = abs(x)

        # 1. ENTIRE SKULL, CRANIAL CREST & LONG UPPER BEAK -> 100% rigid "head" (NEVER splits beak tip!)
        if (y < -0.064 and z > 0.188) or z >= 0.214:
            if y >= -0.068 and z < 0.222:
                w_head = smoothstep_scalar(0.204, 0.220, z)
                return {"head": w_head, "neck": 1.0 - w_head}
            return {"head": 1.0}

        # 2. Outstretched wing spars (|x| > 0.034 and z > 0.125)
        if ax > 0.034 and z > 0.125:
            w_chest = 1.0 - smoothstep_scalar(0.032, 0.052, ax)
            w_up = smoothstep_scalar(0.032, 0.052, ax) * (1.0 - smoothstep_scalar(0.074, 0.098, ax))
            w_fo = smoothstep_scalar(0.074, 0.098, ax) * (1.0 - smoothstep_scalar(0.146, 0.172, ax))
            w_ha = smoothstep_scalar(0.146, 0.172, ax) * (1.0 - smoothstep_scalar(0.240, 0.268, ax))
            w_ti = smoothstep_scalar(0.240, 0.268, ax)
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

        # 4. Short tail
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
    bpy.ops.object.select_all(action="DESELECT")
    body_obj.select_set(True)
    bpy.context.view_layer.objects.active = body_obj
    bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
    bpy.ops.object.vertex_group_smooth(group_select_mode="ALL", factor=0.45, repeat=3)
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    bpy.ops.object.mode_set(mode="OBJECT")


def skin_wing_membranes(mem_obj):
    def mem_weight_fn(co: Vector):
        x, z = co.x, co.z
        side = "L" if x >= 0 else "R"
        ax = abs(x)

        w_body = 1.0 - smoothstep_scalar(0.028, 0.080, ax)
        w_thigh = w_body * (1.0 - smoothstep_scalar(0.072, 0.115, z))
        w_hips = w_body * smoothstep_scalar(0.072, 0.115, z) * (1.0 - smoothstep_scalar(0.115, 0.150, z))
        w_chest = w_body * smoothstep_scalar(0.115, 0.150, z)

        w_wing = 1.0 - w_body
        w_up = w_wing * (1.0 - smoothstep_scalar(0.072, 0.115, ax))
        w_fo = w_wing * smoothstep_scalar(0.072, 0.115, ax) * (1.0 - smoothstep_scalar(0.145, 0.188, ax))
        w_ha = w_wing * smoothstep_scalar(0.145, 0.188, ax) * (1.0 - smoothstep_scalar(0.238, 0.278, ax))
        w_ti = w_wing * smoothstep_scalar(0.238, 0.278, ax)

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
    bpy.ops.object.select_all(action="DESELECT")
    mem_obj.select_set(True)
    bpy.context.view_layer.objects.active = mem_obj
    bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
    bpy.ops.object.vertex_group_smooth(group_select_mode="ALL", factor=0.5, repeat=3)
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    bpy.ops.object.mode_set(mode="OBJECT")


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

    print("=== ptero_mini.glb PHOTOREALISTIC Validation ===")
    print(f"Triangles: {tri_count} (budget <= 20,000)")
    print(f"Materials: {len(ptero_mesh.data.materials)} ({', '.join(m.name for m in ptero_mesh.data.materials)})")
    print(f"Height  Z: {min_z:.4f}m .. {max_z:.4f}m (total {max_z - min_z:.4f}m)")
    print(f"Span    X: {min_x:.4f}m .. {max_x:.4f}m (wingspan {max_x - min_x:.4f}m)")
    print(f"Length  Y: {min_y:.4f}m (beak, -Y) .. {max_y:.4f}m (tail, +Y)")
    print(f"Bones ({len(bone_names)}): {', '.join(bone_names)}")
    print(f"NLA Clips ({len(nla_names)}): {', '.join(nla_names)}")
    assert abs(min_z) < 0.002, f"Talons not at Z=0: {min_z}"
    assert tri_count <= 20000, f"Exceeded poly budget: {tri_count}"
    assert len(bone_names) <= 32, f"Exceeded bone budget: {len(bone_names)}"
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

    body_obj = build_ptero_body()
    jaw_obj = build_ptero_jaw()
    unwrap_and_bake_body_pbr([body_obj, jaw_obj], tex_size=1536)

    mat_membrane = create_wing_membrane_material(tex_size=1024)
    mem_obj = build_wing_membranes(mat_membrane)

    skin_ptero_body(body_obj)
    assign_const_or_fn_weights(jaw_obj, {"jaw": 1.0})
    skin_wing_membranes(mem_obj)

    mat_eye = create_realistic_raptor_eye_material(tex_size=512)
    mat_eyelid = make_flat_material("mat_ptero_eyelid", "#2C2E24", roughness=0.62)
    mat_claws = make_flat_material("mat_ptero_claws", "#1D1B18", roughness=0.28)
    mat_foot_skin = make_flat_material("mat_ptero_foot_skin", "#4C4A3B", roughness=0.56)
    mat_tongue = make_flat_material("mat_ptero_tongue", "#A65C59", roughness=0.40)

    eye_objs = build_eyes_and_eyelids(mat_eye, mat_eyelid)
    detail_objs = build_claws_talons_and_tongue(mat_claws, mat_foot_skin, mat_tongue)

    all_parts = [body_obj, jaw_obj, mem_obj] + eye_objs + detail_objs
    bpy.ops.object.select_all(action="DESELECT")
    for p in all_parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = body_obj
    bpy.ops.object.join()
    ptero_mesh = bpy.context.view_layer.objects.active
    ptero_mesh.name = "ptero_mini_mesh"
    ptero_mesh.data.name = "ptero_mini_mesh_data"

    min_z = min(v.co.z for v in ptero_mesh.data.vertices)
    if abs(min_z) > 1e-6:
        for v in ptero_mesh.data.vertices:
            v.co.z -= min_z
        ptero_mesh.data.update()

    arm_obj = build_armature()
    ptero_mesh.parent = arm_obj
    mod = ptero_mesh.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj

    build_all_ptero_animations(arm_obj)
    validate_and_report(ptero_mesh, arm_obj)

    export_glb(OUT_GLB)
    print(f"Exported Photorealistic GLB: {OUT_GLB}")

    # Reset all pose bones cleanly before EACH preview render so export_glb never leaves stale jaw/eyelid angles!
    def reset_arm_pose():
        for pb in arm_obj.pose.bones:
            pb.location = (0.0, 0.0, 0.0)
            pb.rotation_euler = (0.0, 0.0, 0.0)
            pb.scale = (1.0, 1.0, 1.0)

    # Verify jaw +X opens DOWNWARD and eyelid +X closes DOWNWARD (LEARNINGS.md guardrail!)
    for trk in arm_obj.animation_data.nla_tracks:
        trk.mute = True
    reset_arm_pose()
    bpy.context.view_layer.update()
    jaw_rest_z = arm_obj.pose.bones["jaw"].tail.z
    arm_obj.pose.bones["jaw"].rotation_euler = (math.radians(30), 0.0, 0.0)
    bpy.context.view_layer.update()
    jaw_open_z = arm_obj.pose.bones["jaw"].tail.z
    print(f"Jaw axis verify: rest_z={jaw_rest_z:.4f} -> +30deg open_z={jaw_open_z:.4f}")
    assert jaw_open_z < jaw_rest_z - 0.02, f"Jaw +X must open DOWNWARD! rest={jaw_rest_z}, open={jaw_open_z}"

    # A. Mid-Flight Soaring Pose (fly_flap frame 5)
    reset_arm_pose()
    for trk in arm_obj.animation_data.nla_tracks:
        trk.mute = trk.name != "fly_flap"
    bpy.context.scene.frame_set(5)
    bpy.context.view_layer.update()
    render_eevee_studio_shot(
        OUT_PREVIEW_FLY,
        cam_pos=Vector((0.46, -0.66, 0.34)),
        target=Vector((0.0, -0.02, 0.165)),
        lens=58.0,
    )

    # B. Perched / Hand-Perch Folded Pose (hand_perch frame 1)
    reset_arm_pose()
    for trk in arm_obj.animation_data.nla_tracks:
        trk.mute = trk.name != "hand_perch"
    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()
    render_eevee_studio_shot(
        OUT_PREVIEW_PERCH,
        cam_pos=Vector((0.32, -0.46, 0.20)),
        target=Vector((0.0, -0.02, 0.145)),
        lens=64.0,
    )

    # C. Macro Head & Eye Portrait (hand_perch frame 1 with clean closed beak!)
    render_eevee_studio_shot(
        OUT_PREVIEW_HEAD,
        cam_pos=Vector((0.20, -0.25, 0.235)),
        target=Vector((0.0, -0.095, 0.222)),
        lens=80.0,
    )


if __name__ == "__main__":
    main()
