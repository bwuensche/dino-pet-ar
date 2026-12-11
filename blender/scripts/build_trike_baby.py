"""
Studio Cozy Semi-Realistic Polish — Sunset Terracotta Baby Triceratops (trike_baby)
High-to-Low Cycles PBR Baked Pebbled Hide, Crisp Scalloped Frill, Concentric Eye-Aligned Eyelids,
Sculpted Oral Cavity, Zero-Detach Hoof Nails & 3-Morph Rig (.glb).
Compliant with docs/ASSET_PIPELINE.md and .agents/skills/studio-3d-asset-workflow/SKILL.md
(Three.js WebXR + Meta Quest 3 + Godot 4 OpenXR compatible).

Run via:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/scripts/build_trike_baby.py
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
from trike_animations import (  # noqa: E402
    EYE_CENTER_L,
    EYE_CENTER_R,
    EYE_LOOK_L,
    EYE_LOOK_R,
    REQUIRED_CLIPS,
    REQUIRED_SOCKETS,
    build_all_trike_animations,
    build_armature,
)

REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_GLB = os.path.join(REPO_ROOT, "public", "assets", "models", "trike_baby.glb")
OUT_PREVIEW_REST = os.path.join(REPO_ROOT, "blender", "work", "trike_baby_rest_preview.png")
OUT_PREVIEW_SPAR = os.path.join(REPO_ROOT, "blender", "work", "trike_baby_spar_preview.png")
OUT_PREVIEW_ROAR = os.path.join(REPO_ROOT, "blender", "work", "trike_baby_roar_preview.png")
OUT_PREVIEW_TICKLE = os.path.join(REPO_ROOT, "blender", "work", "trike_baby_tickle_high_preview.png")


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


def fbm_3d(px, py, pz):
    n1 = np.sin(px * 31.0 + py * 23.0 + pz * 29.0) * np.cos(px * 19.0 - py * 37.0 + pz * 17.0)
    n2 = np.sin(px * 67.0 - py * 53.0 + pz * 61.0) * np.cos(px * 43.0 + py * 59.0 - pz * 47.0)
    n3 = np.sin(px * 131.0 + py * 107.0 - pz * 113.0) * np.cos(px * 89.0 - py * 97.0 + pz * 103.0)
    return 0.55 * n1 + 0.30 * n2 + 0.15 * n3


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


def add_sculpt_frill_dish(bm):
    """
    Smooth watertight parametric curved ceratopsian frill dish (polar grid with tapered thickness).
    Avoids capsule-frame twisting along horizontal sides so the frill has ZERO radial slits,
    ZERO invalid faces, and a sleek sculpted silhouette matching assets/concept/trike_baby_turnaround.png!
    """
    n_ang = 32
    n_rad = 10
    rad_x = 0.122
    rad_z = 0.136

    front_grid = []
    back_grid = []
    for ir in range(n_rad):
        v = 0.18 + (ir / (n_rad - 1)) * 0.78  # 0.18 (skull core) .. 0.96 (outer rim)
        # Smooth dome thickness: thicker at skull core (24 mm), sleek at outer rim (13 mm)
        half_t = 0.0125 * (1.0 - 0.45 * ((v - 0.18) / 0.78))
        # Slight rounding right at outer edge so rim isn't sharp
        if ir == n_rad - 1:
            half_t *= 0.65
        row_f = []
        row_b = []
        for ia in range(n_ang):
            frac = -0.63 + (ia / (n_ang - 1)) * 1.26
            ang = frac * math.pi
            px = math.sin(ang) * rad_x * v
            pz = 0.194 + math.cos(ang) * rad_z * v - 0.004 * v
            # Graceful backward sweep at top crown + gentle cheek cup on sides
            py = -0.158 + (math.cos(ang) * 0.062 + (abs(math.sin(ang)) ** 1.4) * 0.012) * (v ** 1.15)
            # Dish normal tilts gently backward with the frill sweep
            ny = -0.92
            nz = 0.38 * max(0.0, math.cos(ang))
            n_vec = Vector((0.0, ny, nz)).normalized()
            center = Vector((px, py, pz))
            row_f.append(bm.verts.new(center + n_vec * half_t))
            row_b.append(bm.verts.new(center - n_vec * half_t))
        front_grid.append(row_f)
        back_grid.append(row_b)

    # Front & back smooth quad sheets
    for ir in range(n_rad - 1):
        for ia in range(n_ang - 1):
            bm.faces.new((front_grid[ir][ia], front_grid[ir][ia + 1], front_grid[ir + 1][ia + 1], front_grid[ir + 1][ia]))
            bm.faces.new((back_grid[ir][ia], back_grid[ir + 1][ia], back_grid[ir + 1][ia + 1], back_grid[ir][ia + 1]))

    # Stitch outer rim (ir = n_rad - 1) and inner cap (ir = 0)
    for ia in range(n_ang - 1):
        bm.faces.new((front_grid[-1][ia], front_grid[-1][ia + 1], back_grid[-1][ia + 1], back_grid[-1][ia]))
        bm.faces.new((front_grid[0][ia], back_grid[0][ia], back_grid[0][ia + 1], front_grid[0][ia + 1]))

    # Stitch left & right lower cheek edges (ia = 0 and ia = n_ang - 1)
    for ir in range(n_rad - 1):
        bm.faces.new((front_grid[ir][0], front_grid[ir + 1][0], back_grid[ir + 1][0], back_grid[ir][0]))
        bm.faces.new((front_grid[ir][-1], back_grid[ir][-1], back_grid[ir + 1][-1], front_grid[ir + 1][-1]))

    # Smooth rounded outer rim bead
    for ia in range(n_ang - 1):
        p0 = (front_grid[-1][ia].co + back_grid[-1][ia].co) * 0.5
        p1 = (front_grid[-1][ia + 1].co + back_grid[-1][ia + 1].co) * 0.5
        add_sculpt_capsule(bm, p0, p1, 0.0115, 0.0115, seg=10, rings=2)

    # 11 distinct rounded-triangular golden-ivory scalloped epoccipital rim knobs (matches turnaround!)
    for idx in range(11):
        frac = -0.58 + (idx / 10.0) * 1.16
        ang = frac * math.pi
        v = 0.96
        kx = math.sin(ang) * rad_x * v
        kz = 0.194 + math.cos(ang) * rad_z * v - 0.004 * v
        ky = -0.158 + (math.cos(ang) * 0.062 + (abs(math.sin(ang)) ** 1.4) * 0.012) * (v ** 1.15)
        out_dir = Vector((math.sin(ang), math.cos(ang) * 0.38, math.cos(ang))).normalized()
        knob_base = Vector((kx, ky, kz))
        knob_tip = knob_base + out_dir * 0.0165
        add_sculpt_capsule(bm, knob_base, knob_tip, 0.0115, 0.0045, seg=10, rings=3)


def add_swept_lash_arch(bm, pts, radii, ring_seg=8):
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


def create_mesh_object(name: str, bm):
    me = bpy.data.meshes.new(name + "_data")
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    return obj


def voxel_remesh_high(obj, voxel_size=0.0028, smooth_iters=6, smooth_factor=0.52):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    remesh = obj.modifiers.new(name="VoxelRemesh", type="REMESH")
    remesh.mode = "VOXEL"
    remesh.voxel_size = voxel_size
    remesh.use_smooth_shade = True
    bpy.ops.object.modifier_apply(modifier=remesh.name)

    sm = obj.modifiers.new(name="ClaySmooth", type="SMOOTH")
    sm.factor = smooth_factor
    sm.iterations = smooth_iters
    bpy.ops.object.modifier_apply(modifier=sm.name)

    for p in obj.data.polygons:
        p.use_smooth = True


def retopo_low_from_high(high_obj, low_name: str, target_tris: int):
    low_obj = high_obj.copy()
    low_obj.data = high_obj.data.copy()
    low_obj.name = low_name
    bpy.context.collection.objects.link(low_obj)

    bpy.ops.object.select_all(action="DESELECT")
    low_obj.select_set(True)
    bpy.context.view_layer.objects.active = low_obj

    cur_tris = sum(len(p.vertices) - 2 for p in low_obj.data.polygons)
    if cur_tris > target_tris:
        dec = low_obj.modifiers.new(name="HeroDecimate", type="DECIMATE")
        dec.decimate_type = "COLLAPSE"
        dec.ratio = max(0.04, min(1.0, target_tris / float(cur_tris)))
        dec.use_collapse_triangulate = False
        bpy.ops.object.modifier_apply(modifier=dec.name)

    clean_mesh_geometry(low_obj)
    return low_obj


def assign_const_or_fn_weights(obj, weights_or_fn):
    if callable(weights_or_fn):
        groups = {}
        for v in obj.data.vertices:
            wdict = weights_or_fn(v.co)
            total = sum(max(0.0, w) for w in wdict.values())
            if total <= 1e-8:
                continue
            for bname, w in wdict.items():
                if w <= 1e-6:
                    continue
                if bname not in groups:
                    groups[bname] = obj.vertex_groups.get(bname) or obj.vertex_groups.new(name=bname)
                groups[bname].add([v.index], w / total, "REPLACE")
    else:
        total = sum(weights_or_fn.values())
        all_idx = [v.index for v in obj.data.vertices]
        for bname, w in weights_or_fn.items():
            if w <= 0:
                continue
            vg = obj.vertex_groups.get(bname) or obj.vertex_groups.new(name=bname)
            vg.add(all_idx, w / total, "REPLACE")


# ==============================================================================
# 1. STAGE 2 & 3 — HIGH-RES BABY TRICERATOPS SCULPT + CLEAN RETOPO
# ==============================================================================
def build_trike_body_high_and_low():
    bm = bmesh.new()

    # ---- Chunky Rounded Baby Calf Barrel Torso & Arched Back ----
    add_sculpt_blob(bm, (0.0, 0.005, 0.168), (0.094, 0.124, 0.090), rot=(math.radians(-4), 0, 0), seg=24, rings=16)
    add_sculpt_blob(bm, (0.0, -0.005, 0.132), (0.086, 0.110, 0.062), seg=22, rings=14)
    add_sculpt_blob(bm, (0.0, -0.072, 0.166), (0.084, 0.072, 0.075), seg=20, rings=14)
    add_sculpt_blob(bm, (0.0, 0.078, 0.156), (0.082, 0.072, 0.073), seg=20, rings=14)
    add_sculpt_capsule(bm, (0.0, -0.068, 0.218), (0.0, 0.074, 0.204), 0.044, 0.042, scale_xy=(1.25, 0.85))

    # ---- Short Sturdy Counter-Balancing Baby Tail (Curving Softly Up at Tip!) ----
    tail_pts = [
        ((0.0, 0.112, 0.144), 0.055),
        ((0.0, 0.165, 0.124), 0.041),
        ((0.0, 0.218, 0.108), 0.028),
        ((0.0, 0.264, 0.102), 0.017),
        ((0.0, 0.300, 0.108), 0.0085),
    ]
    for i in range(len(tail_pts) - 1):
        p0, r0 = tail_pts[i]
        p1, r1 = tail_pts[i + 1]
        add_sculpt_capsule(bm, p0, p1, r0, r1, seg=14, rings=6, scale_xy=(0.94, 1.05))

    # ---- Thick Cozy Neck Blending Seamlessly Into Wide Head & Frill ----
    add_sculpt_capsule(bm, (0.0, -0.090, 0.164), (0.0, -0.146, 0.172), 0.062, 0.054, scale_xy=(1.04, 0.96))
    add_sculpt_blob(bm, (0.0, -0.118, 0.132), (0.054, 0.048, 0.042), seg=16, rings=12)

    # ---- Expressive Rounded Baby Ceratopsian Skull, Snout & Cheek Flanges ----
    add_sculpt_blob(bm, (0.0, -0.178, 0.180), (0.064, 0.062, 0.058), seg=22, rings=14)
    add_sculpt_capsule(bm, (0.0, -0.192, 0.174), (0.0, -0.246, 0.165), 0.045, 0.029, scale_xy=(0.92, 0.94))
    # Cute rounded hooked upper parrot beak tip (distinctly curving slightly down over jaw!)
    add_sculpt_blob(bm, (0.0, -0.258, 0.156), (0.024, 0.021, 0.023), rot=(math.radians(22), 0, 0), seg=16, rings=12)
    add_sculpt_capsule(bm, (0.0, -0.256, 0.155), (0.0, -0.264, 0.137), 0.016, 0.0065, scale_xy=(1.02, 0.78))

    # Cheekbones, orbital brow ridges & cute tiny epijugal cheek bumps (matches turnaround!)
    for s in (1.0, -1.0):
        add_sculpt_blob(bm, (s * 0.051, -0.186, 0.160), (0.027, 0.033, 0.023), seg=14, rings=10)
        add_sculpt_capsule(bm, (s * 0.046, -0.174, 0.212), (s * 0.046, -0.208, 0.205), 0.0145, 0.0115)
        add_sculpt_capsule(bm, (s * 0.068, -0.170, 0.148), (s * 0.078, -0.170, 0.142), 0.0082, 0.0032, seg=10, rings=4)

    # ---- Sleek Sculpted Scalloped Head Frill (Watertight Curved Dish + 11 Rim Knobs!) ----
    add_sculpt_frill_dish(bm)

    # ---- Three Cute Stubby Upward-Curving Baby Horns (Matching Turnaround Proportions!) ----
    for s in (1.0, -1.0):
        add_sculpt_capsule(bm, (s * 0.042, -0.180, 0.218), (s * 0.053, -0.214, 0.250), 0.0175, 0.0102, seg=12, rings=5)
        add_sculpt_capsule(bm, (s * 0.053, -0.214, 0.250), (s * 0.061, -0.240, 0.272), 0.0102, 0.0042, seg=12, rings=5)
    add_sculpt_capsule(bm, (0.0, -0.236, 0.187), (0.0, -0.260, 0.212), 0.0132, 0.0046, seg=12, rings=5)

    # ---- 4 Sturdy Pillar-Like Baby Quadruped Legs (Planted Flush at Z = 0.0!) ----
    for s in (1.0, -1.0):
        add_sculpt_blob(bm, (s * 0.068, -0.084, 0.132), (0.037, 0.041, 0.045), seg=16, rings=12)
        add_sculpt_capsule(bm, (s * 0.068, -0.086, 0.132), (s * 0.072, -0.078, 0.068), 0.034, 0.027)
        add_sculpt_capsule(bm, (s * 0.072, -0.078, 0.068), (s * 0.070, -0.095, 0.024), 0.027, 0.025)
        add_sculpt_blob(bm, (s * 0.070, -0.102, 0.020), (0.029, 0.035, 0.020), seg=16, rings=10)

        add_sculpt_blob(bm, (s * 0.068, 0.070, 0.142), (0.041, 0.049, 0.053), seg=16, rings=12)
        add_sculpt_capsule(bm, (s * 0.068, 0.068, 0.140), (s * 0.072, 0.056, 0.072), 0.039, 0.029)
        add_sculpt_capsule(bm, (s * 0.072, 0.056, 0.072), (s * 0.070, 0.074, 0.024), 0.029, 0.026)
        add_sculpt_blob(bm, (s * 0.070, 0.062, 0.020), (0.031, 0.037, 0.020), seg=16, rings=10)

    body_high = create_mesh_object("trike_body_high", bm)
    for v in body_high.data.vertices:
        if v.co.z < 0.002:
            v.co.z = 0.002
    body_high.data.update()

    voxel_remesh_high(body_high, voxel_size=0.0028, smooth_iters=6, smooth_factor=0.52)

    # Carve generous eye sockets, recessed upper oral palate, nostrils & flat soles ON HIGH-RES!
    eye_centers = [(1.0, EYE_CENTER_L), (-1.0, EYE_CENTER_R)]
    for v in body_high.data.vertices:
        p = v.co
        if p.z < 0.003:
            p.z = 0.0
        for s, ec in eye_centers:
            d = (p - ec).length
            if d < 0.0215:
                push = math.exp(-((d / 0.015) ** 2)) * 0.0105
                p.x -= s * push * 0.72
                p.y += push * 0.48
        # Recessed upper oral cavity (hidden at rest, rich coral palate during roar/yawn!)
        if -0.246 < p.y < -0.174 and 0.140 <= p.z <= 0.166 and abs(p.x) < 0.029:
            mx = max(0.0, 1.0 - (abs(p.x) / 0.029) ** 2)
            my = max(0.0, 1.0 - ((p.y + 0.210) / 0.036) ** 2)
            mz = max(0.0, 1.0 - ((p.z - 0.152) / 0.014) ** 2)
            scoop = mx * my * mz
            if scoop > 0.0:
                p.z += scoop * 0.012
        # Subtle recessed nostrils on snout sides
        for s in (1.0, -1.0):
            nos = Vector((s * 0.023, -0.240, 0.172))
            dn = (p - nos).length
            if dn < 0.0080:
                p.x -= s * (0.0080 - dn) * 0.52

    min_z = min(v.co.z for v in body_high.data.vertices)
    if abs(min_z) > 1e-6:
        for v in body_high.data.vertices:
            v.co.z -= min_z
    body_high.data.update()

    body_low = retopo_low_from_high(body_high, "trike_body_low", target_tris=11800)
    return body_high, body_low


def build_trike_jaw_high_and_low():
    """Articulated lower parrot beak & chin with organic recessed tongue trough."""
    bm = bmesh.new()
    add_sculpt_capsule(bm, (0.0, -0.178, 0.146), (0.0, -0.236, 0.140), 0.034, 0.022, scale_xy=(1.04, 0.72))
    add_sculpt_blob(bm, (0.0, -0.244, 0.140), (0.019, 0.016, 0.013), seg=14, rings=10)
    jaw_high = create_mesh_object("trike_jaw_high", bm)
    voxel_remesh_high(jaw_high, voxel_size=0.0024, smooth_iters=5, smooth_factor=0.50)

    for v in jaw_high.data.vertices:
        if v.co.z > 0.147 and -0.238 < v.co.y < -0.176 and abs(v.co.x) < 0.024:
            mx = max(0.0, 1.0 - (abs(v.co.x) / 0.024) ** 2)
            my = max(0.0, 1.0 - ((v.co.y + 0.207) / 0.031) ** 2)
            v.co.z -= (v.co.z - 0.147) * (0.35 + 0.45 * mx * my)
    jaw_high.data.update()

    jaw_low = retopo_low_from_high(jaw_high, "trike_jaw_low", target_tris=1150)
    return jaw_high, jaw_low


# ==============================================================================
# 2. STAGE 4 — HIGH-TO-LOW CYCLES PBR BAKING (3D VORONOI PEBBLES + AO + ORM)
# ==============================================================================
def eval_trike_body_color_rough(px, py, pz, nx, ny, nz, scale_crown=None, scale_groove=None, cell_rand=None):
    """
    Realistic Multi-Scale Ceratopsian Hide (Preset 2 — Rugged Armored Semi-Real):
    - Deep Warm Sunset Terracotta clay hide (#C25E24 .. #D4702C) with per-scale hue/value shimmer (`cell_rand`)
    - Pixel-aligned 3D Voronoi plump pebble + osteoderm rosette shading & scale-snapped cinnamon spots
    - Warm Buttercream belly, chest, chin & tail underside (#EEDAB0) with soft warm crevices (ZERO gray grout!)
    - 11 crisp individual Golden-Ivory scalloped epoccipital rim knobs (#EBD08A)
    - Striated cream-ivory keratin brow horns, nose horn, cheek hornlets & baby parrot beak (#E7D4AF)
    - High-contrast biological roughness: gleaming scale crowns (0.30..0.44) vs. dusty matte crevices (0.78..0.88)
    """
    ax = np.abs(px)
    n3 = fbm_3d(px, py, pz)
    c_var = (cell_rand - 0.5) if cell_rand is not None else np.zeros_like(px, dtype=np.float32)

    # 1. Three Keratin Horns (2 brow horns + 1 nasal horn + tiny epijugal cheek nubs)
    brow_t = smoothstep_np(0.220, 0.234, pz) * smoothstep_np(-0.188, -0.204, py) * smoothstep_np(0.032, 0.044, ax)
    nose_horn = (
        (1.0 - smoothstep_np(0.014, 0.022, ax))
        * smoothstep_np(-0.230, -0.242, py)
        * smoothstep_np(0.188, 0.198, pz)
    )
    cheek_horn = (
        smoothstep_np(0.070, 0.076, ax)
        * (1.0 - smoothstep_np(0.008, 0.015, np.abs(py + 0.170)))
        * (1.0 - smoothstep_np(0.007, 0.013, np.abs(pz - 0.142)))
    )
    horn_mask = np.clip(np.maximum(np.maximum(brow_t, nose_horn), cheek_horn), 0.0, 1.0)

    # 2. Smiling Parrot-Like Keratin Beak
    beak_mask = (
        smoothstep_np(-0.238, -0.250, py)
        * (1.0 - smoothstep_np(0.173, 0.184, pz))
        * (1.0 - horn_mask)
    )

    # 3. Wide Curved Scalloped Frill & 11 Individual Epoccipital Rim Knobs (Matches Concept Turnaround!)
    frill_radial = np.sqrt((ax / 0.122) ** 2 + ((pz - 0.194) / 0.136) ** 2)
    frill_zone = (
        smoothstep_np(-0.075, -0.105, py)
        * (1.0 - smoothstep_np(-0.156, -0.175, py))
        * smoothstep_np(0.145, 0.172, pz)
        * smoothstep_np(0.48, 0.65, frill_radial)
        * (1.0 - horn_mask)
    )
    knob_mask = np.zeros_like(px)
    v_rim = 0.96
    for idx in range(11):
        frac = -0.58 + (idx / 10.0) * 1.16
        ang = frac * math.pi
        kx = abs(math.sin(ang) * 0.122 * v_rim)
        kz = 0.194 + math.cos(ang) * 0.136 * v_rim - 0.004 * v_rim
        ky = -0.158 + (math.cos(ang) * 0.062 + (abs(math.sin(ang)) ** 1.4) * 0.012) * (v_rim ** 1.15)
        out_x = abs(math.sin(ang))
        out_y = math.cos(ang) * 0.38
        out_z = math.cos(ang)
        olen = math.sqrt(out_x * out_x + out_y * out_y + out_z * out_z)
        tx = kx + (out_x / olen) * 0.0125
        ty = ky + (out_y / olen) * 0.0125
        tz = kz + (out_z / olen) * 0.0125
        dk = np.sqrt((ax - tx) ** 2 + (py - ty) ** 2 + (pz - tz) ** 2)
        knob_mask = np.maximum(knob_mask, 1.0 - smoothstep_np(0.010, 0.0175, dk))
    frill_rim_mask = np.clip(frill_zone * knob_mask, 0.0, 1.0)

    # 4. Warm Buttercream Belly, Chest, Throat & Tail Underside (scale-snapped edge!)
    belly_under = (
        smoothstep_np(-0.05, -0.58, nz)
        * (1.0 - smoothstep_np(0.068, 0.095, ax))
        * smoothstep_np(0.060, 0.095, pz)
        * (1.0 - frill_zone)
    )
    chest_front = (
        smoothstep_np(-0.15, -0.68, ny)
        * (1.0 - smoothstep_np(0.155, 0.178, pz))
        * smoothstep_np(0.080, 0.112, pz)
        * (1.0 - smoothstep_np(0.052, 0.075, ax))
        * smoothstep_np(-0.065, -0.105, py)
    )
    chin_cream = (
        smoothstep_np(-0.135, -0.165, py)
        * (1.0 - smoothstep_np(0.146, 0.162, pz))
        * (1.0 - smoothstep_np(0.042, 0.060, ax))
        * (1.0 - beak_mask)
    )
    cream_raw = np.clip(np.maximum(np.maximum(belly_under, chest_front), chin_cream), 0.0, 1.0)
    cream_mask = smoothstep_np(0.22, 0.72, cream_raw + c_var * 0.22)

    # ---- Rich Toasted Sunset Terracotta Clay Hide with Per-Scale Natural Variation! ----
    # Deep saturated burnt-clay base so specular/clearcoat micro-glints never wash out into milky peach!
    r = 0.57 + 0.044 * n3 + c_var * 0.048
    g = 0.225 + 0.026 * n3 + c_var * 0.028
    b = 0.070 + 0.012 * n3 + c_var * 0.014

    # Subtle deeper roasted-clay richness on frill back & lower limbs
    frill_back = frill_zone * smoothstep_np(0.10, 0.65, ny) * (1.0 - frill_rim_mask)
    r = np.clip(r * (1.0 - frill_back * 0.16), 0.0, 1.0)
    g = np.clip(g * (1.0 - frill_back * 0.20), 0.0, 1.0)
    b = np.clip(b * (1.0 - frill_back * 0.24), 0.0, 1.0)

    # Warm sunlit honey-ochre glow along arched dorsal back & upper cheeks
    dorsal_warm = smoothstep_np(0.30, 0.88, nz) * (1.0 - cream_mask) * (1.0 - horn_mask)
    r = np.clip(r + dorsal_warm * 0.06, 0.0, 1.0)
    g = np.clip(g + dorsal_warm * 0.075, 0.0, 1.0)
    b = np.clip(b + dorsal_warm * 0.012, 0.0, 1.0)

    # Warm golden tail tip matching turnaround!
    tail_tip = smoothstep_np(0.245, 0.295, py) * (1.0 - cream_mask * 0.5)
    r = r * (1.0 - tail_tip * 0.58) + 0.80 * (tail_tip * 0.58)
    g = g * (1.0 - tail_tip * 0.58) + 0.55 * (tail_tip * 0.58)
    b = b * (1.0 - tail_tip * 0.58) + 0.18 * (tail_tip * 0.58)

    # ---- Scale-Snapped Cinnamon-Chestnut Oval Dappled Spots on Frill & Arched Back ----
    frill_spots = np.zeros_like(px)
    for sx, sz, rx_s, rz_s in [
        (0.000, 0.292, 0.017, 0.015),
        (0.046, 0.280, 0.016, 0.014),
        (0.082, 0.248, 0.015, 0.014),
        (0.092, 0.205, 0.013, 0.012),
        (0.034, 0.244, 0.013, 0.011),
        (0.068, 0.184, 0.011, 0.010),
    ]:
        d2 = ((ax - sx) / rx_s) ** 2 + ((pz - sz) / rz_s) ** 2
        frill_spots = np.maximum(frill_spots, np.clip((1.0 - d2 + c_var * 0.18) / 0.32, 0.0, 1.0))
    frill_spots *= frill_zone * (1.0 - frill_rim_mask) * smoothstep_np(-0.08, -0.45, ny)

    back_spots = np.zeros_like(px)
    for sx, sy, rx_s, ry_s in [
        (0.028, -0.025, 0.018, 0.022),
        (0.045, 0.025, 0.020, 0.024),
        (0.022, 0.070, 0.018, 0.022),
        (0.056, -0.002, 0.014, 0.016),
        (0.052, 0.065, 0.015, 0.018),
        (0.018, 0.125, 0.014, 0.018),
        (0.036, 0.162, 0.011, 0.015),
    ]:
        d2 = ((ax - sx) / rx_s) ** 2 + ((py - sy) / ry_s) ** 2
        back_spots = np.maximum(back_spots, np.clip((1.0 - d2 + c_var * 0.20) / 0.34, 0.0, 1.0))
    back_spots *= smoothstep_np(0.155, 0.195, pz) * (1.0 - frill_zone) * (1.0 - cream_mask)

    spots = np.clip(np.maximum(frill_spots * 0.90, back_spots * 0.85), 0.0, 1.0)
    r = r * (1.0 - spots) + (0.29 + c_var * 0.030) * spots
    g = g * (1.0 - spots) + (0.105 + c_var * 0.018) * spots
    b = b * (1.0 - spots) + (0.032 + c_var * 0.010) * spots

    # Warm apricot cheek highlight beneath eyes (cohesive earthy warmth, no salmon pink!)
    cheek_warm = np.exp(-(((ax - 0.048) / 0.020) ** 2 + ((py + 0.196) / 0.020) ** 2 + ((pz - 0.168) / 0.016) ** 2))
    r = r * (1.0 - cheek_warm * 0.18) + 0.78 * (cheek_warm * 0.18)
    g = g * (1.0 - cheek_warm * 0.18) + 0.40 * (cheek_warm * 0.18)
    b = b * (1.0 - cheek_warm * 0.18) + 0.15 * (cheek_warm * 0.18)

    # ---- Individual Golden-Ivory Scalloped Frill Rim Knobs with Subtle Keratin Sheen ----
    knob_grain = 0.5 + 0.5 * np.sin((ax * 380.0 + pz * 320.0) + n3 * 2.0)
    r = r * (1.0 - frill_rim_mask) + (0.84 + 0.045 * knob_grain + 0.025 * n3) * frill_rim_mask
    g = g * (1.0 - frill_rim_mask) + (0.71 + 0.040 * knob_grain + 0.025 * n3) * frill_rim_mask
    b = b * (1.0 - frill_rim_mask) + (0.40 + 0.030 * knob_grain + 0.020 * n3) * frill_rim_mask

    # ---- Buttercream Belly, Chest & Throat Countershading (Gentle Ribbed Ventral Folds!) ----
    belly_fold = 0.5 + 0.5 * np.sin((py * 175.0 - pz * 95.0) + n3 * 1.4)
    belly_crease = smoothstep_np(0.28, 0.04, belly_fold)
    v_shade = 0.98 - 0.07 * belly_crease + c_var * 0.03
    r = r * (1.0 - cream_mask) + (0.86 * v_shade + 0.025 * n3) * cream_mask
    g = g * (1.0 - cream_mask) + (0.75 * v_shade + 0.025 * n3) * cream_mask
    b = b * (1.0 - cream_mask) + (0.49 * v_shade + 0.020 * n3) * cream_mask

    # ---- Striated Weathered Cream-Ivory Keratin Horns with Darkened Dermal Base Collar ----
    horn_rings = 0.5 + 0.5 * np.sin((pz * 280.0 - py * 210.0) + n3 * 1.6)
    horn_fibers = 0.5 + 0.5 * np.sin((ax * 520.0 + np.arctan2(pz - 0.21, px + 1e-4) * 26.0) + n3 * 1.2)
    horn_tip = smoothstep_np(0.222, 0.268, pz)
    horn_collar = (1.0 - smoothstep_np(0.222, 0.242, pz)) * horn_mask
    hr = (0.73 + 0.14 * horn_tip) + 0.036 * horn_rings + 0.028 * horn_fibers - 0.11 * horn_collar
    hg = (0.65 + 0.15 * horn_tip) + 0.030 * horn_rings + 0.024 * horn_fibers - 0.12 * horn_collar
    hb = (0.45 + 0.16 * horn_tip) + 0.022 * horn_rings + 0.018 * horn_fibers - 0.11 * horn_collar
    r = r * (1.0 - horn_mask) + np.clip(hr, 0.0, 1.0) * horn_mask
    g = g * (1.0 - horn_mask) + np.clip(hg, 0.0, 1.0) * horn_mask
    b = b * (1.0 - horn_mask) + np.clip(hb, 0.0, 1.0) * horn_mask

    # ---- Striated Warm Sandstone-Keratin Baby Parrot Beak ----
    beak_grain = 0.5 + 0.5 * np.sin(pz * 390.0 + ax * 310.0 + n3 * 1.6)
    beak_edge = smoothstep_np(-0.252, -0.266, py)
    br = (0.74 - 0.08 * beak_edge) + 0.048 * beak_grain + 0.03 * n3
    bg = (0.61 - 0.09 * beak_edge) + 0.040 * beak_grain + 0.025 * n3
    bb = (0.39 - 0.08 * beak_edge) + 0.030 * beak_grain + 0.02 * n3
    r = r * (1.0 - beak_mask) + np.clip(br, 0.0, 1.0) * beak_mask
    g = g * (1.0 - beak_mask) + np.clip(bg, 0.0, 1.0) * beak_mask
    b = b * (1.0 - beak_mask) + np.clip(bb, 0.0, 1.0) * beak_mask

    # ---- Warm Coral Recessed Oral Cavity (Visible During Roars & Yawns!) ----
    inner_mouth = (
        smoothstep_np(0.143, 0.148, pz)
        * (1.0 - smoothstep_np(0.158, 0.164, pz))
        * (1.0 - smoothstep_np(0.024, 0.030, ax))
        * smoothstep_np(-0.244, -0.232, py)
        * (1.0 - smoothstep_np(-0.184, -0.172, py))
        * smoothstep_np(0.28, 0.55, np.abs(nz))
    )
    r = r * (1.0 - inner_mouth) + 0.78 * inner_mouth
    g = g * (1.0 - inner_mouth) + 0.32 * inner_mouth
    b = b * (1.0 - inner_mouth) + 0.34 * inner_mouth

    # Subtle dark nostril recess & earthen paw grounding
    nostril_ao = np.exp(-(((ax - 0.023) / 0.0062) ** 2 + ((py + 0.240) / 0.0072) ** 2 + ((pz - 0.172) / 0.0062) ** 2))
    paw_ground = (1.0 - smoothstep_np(0.008, 0.040, pz)) * 0.18

    # Pixel-aligned 3D Voronoi plump pebble + osteoderm crevice shading (matches normal map 1:1!)
    skin_area = np.clip(1.0 - np.maximum(np.maximum(horn_mask, beak_mask), frill_rim_mask), 0.0, 1.0)
    pebble_skin = skin_area * (1.0 - inner_mouth) * (1.0 - nostril_ao * 0.85)
    # High-contrast tactile roughness hierarchy (keratin horns 0.30, beak 0.36, sun-baked waxy scale crowns 0.38..0.48 vs matte crevices 0.86!)
    rough = (
        0.58 * skin_area
        + 0.04 * cream_mask
        + 0.30 * horn_mask
        + 0.36 * beak_mask
        + 0.38 * frill_rim_mask
        + 0.05 * c_var * skin_area
        + 0.03 * n3
    )

    if scale_crown is not None and scale_groove is not None:
        face_mod = 1.0 - 0.24 * smoothstep_np(-0.165, -0.220, py) * (1.0 - frill_zone)
        groove = np.clip(scale_groove, 0.0, 1.0) * pebble_skin * face_mod
        crown = np.clip((scale_crown - 0.44) / 0.56, 0.0, 1.0) * pebble_skin * face_mod

        terra_g = groove * (1.0 - cream_mask)
        belly_g = groove * cream_mask
        # Deep roasted burnt-sienna crevices on terracotta; soft warm cream crevices on belly (ZERO gray grout!)
        r = np.clip(r * (1.0 - terra_g * 0.28 - belly_g * 0.08 + crown * 0.055), 0.0, 1.0)
        g = np.clip(g * (1.0 - terra_g * 0.35 - belly_g * 0.11 + crown * 0.048), 0.0, 1.0)
        b = np.clip(b * (1.0 - terra_g * 0.40 - belly_g * 0.16 + crown * 0.032), 0.0, 1.0)

        rough = np.clip(rough - crown * 0.18 * pebble_skin + groove * 0.30 * pebble_skin, 0.36, 0.88)

    r *= 1.0 - nostril_ao * 0.62 - paw_ground * 0.85
    g *= 1.0 - nostril_ao * 0.65 - paw_ground * 0.95
    b *= 1.0 - nostril_ao * 0.65 - paw_ground * 1.05
    rough = rough * (1.0 - nostril_ao * 0.80) + 0.68 * (nostril_ao * 0.80)
    rough = rough * (1.0 - inner_mouth) + 0.34 * inner_mouth
    rough = np.clip(rough + paw_ground * 0.65, 0.26, 0.90)

    return np.clip(r, 0.0, 1.0), np.clip(g, 0.0, 1.0), np.clip(b, 0.0, 1.0), np.clip(rough, 0.26, 0.90)


def build_ceratopsian_hide_high_material(emit_height: bool = False):
    """
    Preset 2 — Rugged Armored Semi-Real Ceratopsian Hide in 3D Object Space (ZERO UV seams!):
    - Primary plump beveled polygonal ceratopsian scales (`DISTANCE_TO_EDGE + F1`, Scale = 138)
    - Fine facial scales across snout & cheeks (Scale = 212)
    - Sparse raised polygonal osteoderm rosettes across arched back, flanks & scalloped frill (Scale = 58)
    - Supple limb/neck hide creases + dry-leather micro-pore grain
    - Anatomical bump masking: striated longitudinal keratin ridges on horns & parrot beak, smooth wet oral palate!
    - When `emit_height=True`, outputs 3-channel mask: R=scale_crown, G=scale_groove, B=per_scale_random_ID!
    """
    mat = bpy.data.materials.new("TempTrikeScaleMasks" if emit_height else "TempTrikeCeratopsianBump")
    nt = mat.node_tree
    nt.nodes.clear()

    out_n = nt.nodes.new("ShaderNodeOutputMaterial")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep_xyz = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Object"], sep_xyz.inputs["Vector"])

    # Gentle organic 3D coordinate warp so scale rows flow naturally over frill, barrel torso & pillar legs
    warp_noise = nt.nodes.new("ShaderNodeTexNoise")
    warp_noise.inputs["Scale"].default_value = 22.0
    warp_noise.inputs["Detail"].default_value = 3.0
    warp_noise.inputs["Roughness"].default_value = 0.48
    nt.links.new(tc.outputs["Object"], warp_noise.inputs["Vector"])

    warp_mix = nt.nodes.new("ShaderNodeMix")
    warp_mix.data_type = "VECTOR"
    warp_mix.inputs["Factor"].default_value = 0.010
    nt.links.new(tc.outputs["Object"], warp_mix.inputs["A"])
    nt.links.new(warp_noise.outputs["Color"], warp_mix.inputs["B"])

    # 1. Primary Plump Ceratopsian Scales (Scale = 138)
    vor_edge = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_edge.feature = "DISTANCE_TO_EDGE"
    vor_edge.inputs["Scale"].default_value = 138.0
    vor_edge.inputs["Randomness"].default_value = 0.88
    nt.links.new(warp_mix.outputs["Result"], vor_edge.inputs["Vector"])

    vor_f1 = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_f1.feature = "F1"
    vor_f1.inputs["Scale"].default_value = 138.0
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

    scale_primary = nt.nodes.new("ShaderNodeMix")
    scale_primary.data_type = "FLOAT"
    scale_primary.inputs["Factor"].default_value = 0.38
    nt.links.new(edge_bevel.outputs["Result"], scale_primary.inputs["A"])
    nt.links.new(f1_dome.outputs["Result"], scale_primary.inputs["B"])

    # 2. Fine Snout & Cheek Scales (Scale = 212)
    vor_fine_edge = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_fine_edge.feature = "DISTANCE_TO_EDGE"
    vor_fine_edge.inputs["Scale"].default_value = 212.0
    vor_fine_edge.inputs["Randomness"].default_value = 0.90
    nt.links.new(warp_mix.outputs["Result"], vor_fine_edge.inputs["Vector"])

    vor_fine_f1 = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_fine_f1.feature = "F1"
    vor_fine_f1.inputs["Scale"].default_value = 212.0
    vor_fine_f1.inputs["Randomness"].default_value = 0.90
    nt.links.new(warp_mix.outputs["Result"], vor_fine_f1.inputs["Vector"])

    fine_bevel = nt.nodes.new("ShaderNodeMapRange")
    fine_bevel.interpolation_type = "SMOOTHSTEP"
    fine_bevel.clamp = True
    fine_bevel.inputs["From Min"].default_value = 0.015
    fine_bevel.inputs["From Max"].default_value = 0.28
    fine_bevel.inputs["To Min"].default_value = 0.0
    fine_bevel.inputs["To Max"].default_value = 1.0
    nt.links.new(vor_fine_edge.outputs["Distance"], fine_bevel.inputs["Value"])

    fine_dome = nt.nodes.new("ShaderNodeMapRange")
    fine_dome.interpolation_type = "SMOOTHSTEP"
    fine_dome.clamp = True
    fine_dome.inputs["From Min"].default_value = 0.0
    fine_dome.inputs["From Max"].default_value = 0.68
    fine_dome.inputs["To Min"].default_value = 1.0
    fine_dome.inputs["To Max"].default_value = 0.0
    nt.links.new(vor_fine_f1.outputs["Distance"], fine_dome.inputs["Value"])

    scale_fine = nt.nodes.new("ShaderNodeMix")
    scale_fine.data_type = "FLOAT"
    scale_fine.inputs["Factor"].default_value = 0.38
    nt.links.new(fine_bevel.outputs["Result"], scale_fine.inputs["A"])
    nt.links.new(fine_dome.outputs["Result"], scale_fine.inputs["B"])

    # 3. Authentic Triceratops Scattered Osteoderm Rosettes (Scale = 58) on back, upper flanks & frill!
    vor_feat = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_feat.feature = "F1"
    vor_feat.inputs["Scale"].default_value = 58.0
    vor_feat.inputs["Randomness"].default_value = 0.92
    nt.links.new(warp_mix.outputs["Result"], vor_feat.inputs["Vector"])

    feat_dome = nt.nodes.new("ShaderNodeMapRange")
    feat_dome.interpolation_type = "SMOOTHSTEP"
    feat_dome.clamp = True
    feat_dome.inputs["From Min"].default_value = 0.0
    feat_dome.inputs["From Max"].default_value = 0.38
    feat_dome.inputs["To Min"].default_value = 1.0
    feat_dome.inputs["To Max"].default_value = 0.0
    nt.links.new(vor_feat.outputs["Distance"], feat_dome.inputs["Value"])

    # Regional rosette mask: strong on back/flanks/frill (z > 0.14 and y > -0.17), attenuated on face & paws
    rosette_z = nt.nodes.new("ShaderNodeMapRange")
    rosette_z.clamp = True
    rosette_z.inputs["From Min"].default_value = 0.115
    rosette_z.inputs["From Max"].default_value = 0.185
    rosette_z.inputs["To Min"].default_value = 0.0
    rosette_z.inputs["To Max"].default_value = 1.0
    nt.links.new(sep_xyz.outputs["Z"], rosette_z.inputs["Value"])

    rosette_y = nt.nodes.new("ShaderNodeMapRange")
    rosette_y.clamp = True
    rosette_y.inputs["From Min"].default_value = -0.185
    rosette_y.inputs["From Max"].default_value = -0.125
    rosette_y.inputs["To Min"].default_value = 0.0
    rosette_y.inputs["To Max"].default_value = 1.0
    nt.links.new(sep_xyz.outputs["Y"], rosette_y.inputs["Value"])

    rosette_region = nt.nodes.new("ShaderNodeMath")
    rosette_region.operation = "MULTIPLY"
    nt.links.new(rosette_z.outputs["Result"], rosette_region.inputs[0])
    nt.links.new(rosette_y.outputs["Result"], rosette_region.inputs[1])

    rosette_weight = nt.nodes.new("ShaderNodeMath")
    rosette_weight.operation = "MULTIPLY"
    rosette_weight.inputs[1].default_value = 0.34
    nt.links.new(rosette_region.outputs["Value"], rosette_weight.inputs[0])

    # Face mask: snout & cheeks (y < -0.168 and z < 0.228)
    face_y = nt.nodes.new("ShaderNodeMapRange")
    face_y.clamp = True
    face_y.inputs["From Min"].default_value = -0.155
    face_y.inputs["From Max"].default_value = -0.215
    face_y.inputs["To Min"].default_value = 0.0
    face_y.inputs["To Max"].default_value = 1.0
    nt.links.new(sep_xyz.outputs["Y"], face_y.inputs["Value"])

    face_z = nt.nodes.new("ShaderNodeMapRange")
    face_z.clamp = True
    face_z.inputs["From Min"].default_value = 0.215
    face_z.inputs["From Max"].default_value = 0.245
    face_z.inputs["To Min"].default_value = 1.0
    face_z.inputs["To Max"].default_value = 0.0
    nt.links.new(sep_xyz.outputs["Z"], face_z.inputs["Value"])

    face_mask = nt.nodes.new("ShaderNodeMath")
    face_mask.operation = "MULTIPLY"
    nt.links.new(face_y.outputs["Result"], face_mask.inputs[0])
    nt.links.new(face_z.outputs["Result"], face_mask.inputs[1])

    body_vs_face_fac = nt.nodes.new("ShaderNodeMapRange")
    body_vs_face_fac.clamp = True
    body_vs_face_fac.inputs["From Min"].default_value = 0.0
    body_vs_face_fac.inputs["From Max"].default_value = 1.0
    body_vs_face_fac.inputs["To Min"].default_value = 0.14
    body_vs_face_fac.inputs["To Max"].default_value = 0.85
    nt.links.new(face_mask.outputs["Value"], body_vs_face_fac.inputs["Value"])

    scale_base = nt.nodes.new("ShaderNodeMix")
    scale_base.data_type = "FLOAT"
    nt.links.new(body_vs_face_fac.outputs["Result"], scale_base.inputs["Factor"])
    nt.links.new(scale_primary.outputs["Result"], scale_base.inputs["A"])
    nt.links.new(scale_fine.outputs["Result"], scale_base.inputs["B"])

    scale_regional = nt.nodes.new("ShaderNodeMix")
    scale_regional.data_type = "FLOAT"
    nt.links.new(rosette_weight.outputs["Value"], scale_regional.inputs["Factor"])
    nt.links.new(scale_base.outputs["Result"], scale_regional.inputs["A"])
    nt.links.new(feat_dome.outputs["Result"], scale_regional.inputs["B"])

    # 4. Anatomical Hide Creases (pillar legs/neck/flanks) + Fine Leathery Micro-Pores
    wave_creases = nt.nodes.new("ShaderNodeTexWave")
    wave_creases.wave_type = "BANDS"
    wave_creases.bands_direction = "Z"
    wave_creases.wave_profile = "SIN"
    wave_creases.inputs["Scale"].default_value = 32.0
    wave_creases.inputs["Distortion"].default_value = 4.2
    wave_creases.inputs["Detail"].default_value = 3.0
    wave_creases.inputs["Detail Scale"].default_value = 2.0
    nt.links.new(tc.outputs["Object"], wave_creases.inputs["Vector"])

    micro_grain = nt.nodes.new("ShaderNodeTexNoise")
    micro_grain.inputs["Scale"].default_value = 310.0
    micro_grain.inputs["Detail"].default_value = 5.0
    micro_grain.inputs["Roughness"].default_value = 0.60
    nt.links.new(tc.outputs["Object"], micro_grain.inputs["Vector"])

    mix_crease = nt.nodes.new("ShaderNodeMix")
    mix_crease.data_type = "FLOAT"
    mix_crease.inputs["Factor"].default_value = 0.14
    nt.links.new(scale_regional.outputs["Result"], mix_crease.inputs["A"])
    nt.links.new(wave_creases.outputs["Fac"], mix_crease.inputs["B"])

    skin_height = nt.nodes.new("ShaderNodeMix")
    skin_height.data_type = "FLOAT"
    skin_height.inputs["Factor"].default_value = 0.11
    nt.links.new(mix_crease.outputs["Result"], skin_height.inputs["A"])
    nt.links.new(micro_grain.outputs["Fac"], skin_height.inputs["B"])

    if emit_height:
        groove_mask = nt.nodes.new("ShaderNodeMapRange")
        groove_mask.interpolation_type = "SMOOTHSTEP"
        groove_mask.clamp = True
        groove_mask.inputs["From Min"].default_value = 0.01
        groove_mask.inputs["From Max"].default_value = 0.11
        groove_mask.inputs["To Min"].default_value = 1.0
        groove_mask.inputs["To Max"].default_value = 0.0
        nt.links.new(vor_edge.outputs["Distance"], groove_mask.inputs["Value"])

        fine_groove = nt.nodes.new("ShaderNodeMapRange")
        fine_groove.interpolation_type = "SMOOTHSTEP"
        fine_groove.clamp = True
        fine_groove.inputs["From Min"].default_value = 0.01
        fine_groove.inputs["From Max"].default_value = 0.11
        fine_groove.inputs["To Min"].default_value = 1.0
        fine_groove.inputs["To Max"].default_value = 0.0
        nt.links.new(vor_fine_edge.outputs["Distance"], fine_groove.inputs["Value"])

        groove_regional = nt.nodes.new("ShaderNodeMix")
        groove_regional.data_type = "FLOAT"
        nt.links.new(body_vs_face_fac.outputs["Result"], groove_regional.inputs["Factor"])
        nt.links.new(groove_mask.outputs["Result"], groove_regional.inputs["A"])
        nt.links.new(fine_groove.outputs["Result"], groove_regional.inputs["B"])

        sep_cell = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(vor_f1.outputs["Color"], sep_cell.inputs["Color"])

        comb = nt.nodes.new("ShaderNodeCombineColor")
        nt.links.new(scale_regional.outputs["Result"], comb.inputs["Red"])
        nt.links.new(groove_regional.outputs["Result"], comb.inputs["Green"])
        nt.links.new(sep_cell.outputs["Red"], comb.inputs["Blue"])

        emit_n = nt.nodes.new("ShaderNodeEmission")
        nt.links.new(comb.outputs["Color"], emit_n.inputs["Color"])
        nt.links.new(emit_n.outputs["Emission"], out_n.inputs["Surface"])
        return mat

    # 5. Striated Keratin Ridge Micro-Relief for Horns & Parrot Beak (replaces reptilian pebbles on keratin!)
    keratin_wave = nt.nodes.new("ShaderNodeTexWave")
    keratin_wave.wave_type = "BANDS"
    keratin_wave.bands_direction = "DIAGONAL"
    keratin_wave.wave_profile = "SIN"
    keratin_wave.inputs["Scale"].default_value = 82.0
    keratin_wave.inputs["Distortion"].default_value = 3.2
    keratin_wave.inputs["Detail"].default_value = 3.0
    nt.links.new(tc.outputs["Object"], keratin_wave.inputs["Vector"])

    keratin_height = nt.nodes.new("ShaderNodeMix")
    keratin_height.data_type = "FLOAT"
    keratin_height.inputs["Factor"].default_value = 0.45
    nt.links.new(keratin_wave.outputs["Fac"], keratin_height.inputs["A"])
    nt.links.new(micro_grain.outputs["Fac"], keratin_height.inputs["B"])

    # Approximate keratin zones in 3D space (brow horns + nose horn + parrot beak tip)
    brow_z = nt.nodes.new("ShaderNodeMapRange")
    brow_z.clamp = True
    brow_z.inputs["From Min"].default_value = 0.218
    brow_z.inputs["From Max"].default_value = 0.236
    brow_z.inputs["To Min"].default_value = 0.0
    brow_z.inputs["To Max"].default_value = 1.0
    nt.links.new(sep_xyz.outputs["Z"], brow_z.inputs["Value"])

    brow_y = nt.nodes.new("ShaderNodeMapRange")
    brow_y.clamp = True
    brow_y.inputs["From Min"].default_value = -0.186
    brow_y.inputs["From Max"].default_value = -0.205
    brow_y.inputs["To Min"].default_value = 0.0
    brow_y.inputs["To Max"].default_value = 1.0
    nt.links.new(sep_xyz.outputs["Y"], brow_y.inputs["Value"])

    brow_mask = nt.nodes.new("ShaderNodeMath")
    brow_mask.operation = "MULTIPLY"
    nt.links.new(brow_z.outputs["Result"], brow_mask.inputs[0])
    nt.links.new(brow_y.outputs["Result"], brow_mask.inputs[1])

    beak_y = nt.nodes.new("ShaderNodeMapRange")
    beak_y.clamp = True
    beak_y.inputs["From Min"].default_value = -0.234
    beak_y.inputs["From Max"].default_value = -0.250
    beak_y.inputs["To Min"].default_value = 0.0
    beak_y.inputs["To Max"].default_value = 1.0
    nt.links.new(sep_xyz.outputs["Y"], beak_y.inputs["Value"])

    keratin_zone = nt.nodes.new("ShaderNodeMath")
    keratin_zone.operation = "MAXIMUM"
    nt.links.new(brow_mask.outputs["Value"], keratin_zone.inputs[0])
    nt.links.new(beak_y.outputs["Result"], keratin_zone.inputs[1])

    height_blended = nt.nodes.new("ShaderNodeMix")
    height_blended.data_type = "FLOAT"
    nt.links.new(keratin_zone.outputs["Value"], height_blended.inputs["Factor"])
    nt.links.new(skin_height.outputs["Result"], height_blended.inputs["A"])
    nt.links.new(keratin_height.outputs["Result"], height_blended.inputs["B"])

    # 6. Oral-Cavity Bump Masking so inner coral palate stays silky wet flesh!
    abs_x = nt.nodes.new("ShaderNodeMath")
    abs_x.operation = "ABSOLUTE"
    nt.links.new(sep_xyz.outputs["X"], abs_x.inputs[0])

    oral_x = nt.nodes.new("ShaderNodeMapRange")
    oral_x.clamp = True
    oral_x.inputs["From Min"].default_value = 0.024
    oral_x.inputs["From Max"].default_value = 0.032
    oral_x.inputs["To Min"].default_value = 1.0
    oral_x.inputs["To Max"].default_value = 0.0
    nt.links.new(abs_x.outputs["Value"], oral_x.inputs["Value"])

    oral_y_lo = nt.nodes.new("ShaderNodeMapRange")
    oral_y_lo.clamp = True
    oral_y_lo.inputs["From Min"].default_value = -0.246
    oral_y_lo.inputs["From Max"].default_value = -0.232
    oral_y_lo.inputs["To Min"].default_value = 0.0
    oral_y_lo.inputs["To Max"].default_value = 1.0
    nt.links.new(sep_xyz.outputs["Y"], oral_y_lo.inputs["Value"])

    oral_y_hi = nt.nodes.new("ShaderNodeMapRange")
    oral_y_hi.clamp = True
    oral_y_hi.inputs["From Min"].default_value = -0.184
    oral_y_hi.inputs["From Max"].default_value = -0.172
    oral_y_hi.inputs["To Min"].default_value = 1.0
    oral_y_hi.inputs["To Max"].default_value = 0.0
    nt.links.new(sep_xyz.outputs["Y"], oral_y_hi.inputs["Value"])

    oral_z_lo = nt.nodes.new("ShaderNodeMapRange")
    oral_z_lo.clamp = True
    oral_z_lo.inputs["From Min"].default_value = 0.141
    oral_z_lo.inputs["From Max"].default_value = 0.148
    oral_z_lo.inputs["To Min"].default_value = 0.0
    oral_z_lo.inputs["To Max"].default_value = 1.0
    nt.links.new(sep_xyz.outputs["Z"], oral_z_lo.inputs["Value"])

    oral_z_hi = nt.nodes.new("ShaderNodeMapRange")
    oral_z_hi.clamp = True
    oral_z_hi.inputs["From Min"].default_value = 0.158
    oral_z_hi.inputs["From Max"].default_value = 0.165
    oral_z_hi.inputs["To Min"].default_value = 1.0
    oral_z_hi.inputs["To Max"].default_value = 0.0
    nt.links.new(sep_xyz.outputs["Z"], oral_z_hi.inputs["Value"])

    o1 = nt.nodes.new("ShaderNodeMath")
    o1.operation = "MULTIPLY"
    nt.links.new(oral_x.outputs["Result"], o1.inputs[0])
    nt.links.new(oral_y_lo.outputs["Result"], o1.inputs[1])
    o2 = nt.nodes.new("ShaderNodeMath")
    o2.operation = "MULTIPLY"
    nt.links.new(o1.outputs["Value"], o2.inputs[0])
    nt.links.new(oral_y_hi.outputs["Result"], o2.inputs[1])
    o3 = nt.nodes.new("ShaderNodeMath")
    o3.operation = "MULTIPLY"
    nt.links.new(o2.outputs["Value"], o3.inputs[0])
    nt.links.new(oral_z_lo.outputs["Result"], o3.inputs[1])
    oral_mask = nt.nodes.new("ShaderNodeMath")
    oral_mask.operation = "MULTIPLY"
    nt.links.new(o3.outputs["Value"], oral_mask.inputs[0])
    nt.links.new(oral_z_hi.outputs["Result"], oral_mask.inputs[1])

    # Smooth subtly striated keratin (0.24) & near-zero inside mouth (0.06) vs crisp skin (0.86)!
    bump_skin_vs_keratin = nt.nodes.new("ShaderNodeMix")
    bump_skin_vs_keratin.data_type = "FLOAT"
    bump_skin_vs_keratin.inputs["A"].default_value = 0.86
    bump_skin_vs_keratin.inputs["B"].default_value = 0.24
    nt.links.new(keratin_zone.outputs["Value"], bump_skin_vs_keratin.inputs["Factor"])

    bump_strength = nt.nodes.new("ShaderNodeMix")
    bump_strength.data_type = "FLOAT"
    bump_strength.inputs["B"].default_value = 0.06
    nt.links.new(oral_mask.outputs["Value"], bump_strength.inputs["Factor"])
    nt.links.new(bump_skin_vs_keratin.outputs["Result"], bump_strength.inputs["A"])

    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Distance"].default_value = 0.0032
    nt.links.new(bump_strength.outputs["Result"], bump.inputs["Strength"])
    nt.links.new(height_blended.outputs["Result"], bump.inputs["Height"])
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
        bake.cage_extrusion = 0.016
        bake.max_ray_distance = 0.036
        # Exploded-isolation bake: hide BOTH non-active high_objs AND non-active low targets
        # so closed-mouth contact never casts pitch-black AO onto the articulated lower beak tip!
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


def unwrap_and_bake_trike_cycles(low_objs, high_objs, tex_size=1024):
    """
    Studio Stage 3 & 4 Realistic Multi-Scale Ceratopsian Pipeline for trike_baby:
    - Clean multi-object UV unwrap with uniform texel scale
    - Headless Cycles High-to-Low Raytraced AO + 896^2 MikkTSpace Tangent Normal + 3-Channel Scale Masks
    - 896^2 RGB BaseColor + 384^2 High-Contrast Packed ORM + glTF Clearcoat & Sheen (<= 4.0 MiB!)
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

    high_mat = build_ceratopsian_hide_high_material(emit_height=False)
    for ho in high_objs:
        ho.data.materials.clear()
        ho.data.materials.append(high_mat)

    temp_low_mat = bpy.data.materials.new("TempBakeLowMat")
    for lo in low_objs:
        lo.data.materials.clear()
        lo.data.materials.append(temp_low_mat)

    ao_img_raw = _cycles_bake_image(low_objs, "trike_ao_tmp", tex_size, "AO", is_data=True, high_objs=high_objs, samples=26)
    nrm_img_float = _cycles_bake_image(low_objs, "trike_nrm_tmp", tex_size, "NORMAL", is_data=True, high_objs=high_objs, samples=12)

    # Bake 3-channel Voronoi scale mask (R=crown, G=groove, B=cell_rand) from high_objs for 1:1 albedo alignment!
    peb_emit_mat = build_ceratopsian_hide_high_material(emit_height=True)
    for ho in high_objs:
        ho.data.materials[0] = peb_emit_mat
    peb_img = _cycles_bake_image(low_objs, "trike_peb_tmp", tex_size, "EMIT", is_data=True, high_objs=high_objs, samples=2)

    pos_min, pos_max = -0.35, 0.45
    pos_emit_mat = _make_geom_emit_material("Position", pos_min, pos_max)
    for lo in low_objs:
        lo.data.materials[0] = pos_emit_mat
    pos_img = _cycles_bake_image(low_objs, "trike_pos_tmp", tex_size, "EMIT", is_data=True, samples=1)

    nrm_emit_mat = _make_geom_emit_material("Normal", -1.0, 1.0)
    for lo in low_objs:
        lo.data.materials[0] = nrm_emit_mat
    gnrm_img = _cycles_bake_image(low_objs, "trike_gnrm_tmp", tex_size, "EMIT", is_data=True, samples=1)

    pos_buf = np.empty(tex_size * tex_size * 4, dtype=np.float32)
    pos_img.pixels.foreach_get(pos_buf)
    pos_rgb = pos_buf.reshape((tex_size, tex_size, 4))[:, :, :3] * (pos_max - pos_min) + pos_min

    gnrm_buf = np.empty(tex_size * tex_size * 4, dtype=np.float32)
    gnrm_img.pixels.foreach_get(gnrm_buf)
    gnrm_rgb = gnrm_buf.reshape((tex_size, tex_size, 4))[:, :, :3] * 2.0 - 1.0

    peb_buf = np.empty(tex_size * tex_size * 4, dtype=np.float32)
    peb_img.pixels.foreach_get(peb_buf)
    peb_rgb = np.clip(peb_buf.reshape((tex_size, tex_size, 4))[:, :, :3], 0.0, 1.0)
    scale_crown = peb_rgb[:, :, 0]
    scale_groove = peb_rgb[:, :, 1]
    cell_rand = peb_rgb[:, :, 2]

    ao_buf = np.empty(tex_size * tex_size * 4, dtype=np.float32)
    ao_img_raw.pixels.foreach_get(ao_buf)
    ao_full = np.clip(ao_buf.reshape((tex_size, tex_size, 4))[:, :, 0], 0.0, 1.0)

    r, g, b, rough_full = eval_trike_body_color_rough(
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

    # Warm burnt-sienna / plum-brown hue-shifted AO bounce (keeps shadows rich & velvety, never muddy gray!)
    ao_occ = np.clip(1.0 - ao_full, 0.0, 1.0)
    r = np.clip(r * (1.0 - ao_occ * 0.24), 0.0, 1.0)
    g = np.clip(g * (1.0 - ao_occ * 0.36), 0.0, 1.0)
    b = np.clip(b * (1.0 - ao_occ * 0.42), 0.0, 1.0)

    # Store direct sRGB [0..1] into 8-bit sRGB image (Blender 5.2 Image.pixels on 8-bit sRGB buffers
    # is sRGB-encoded; applying arr_srgb_to_lin here would double-gamma-darken orange into brick-red!).
    color_rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    color_rgba[:, :, 0] = r
    color_rgba[:, :, 1] = g
    color_rgba[:, :, 2] = b

    n_size = tex_size
    n_raw = np.empty(tex_size * tex_size * 4, dtype=np.float32)
    nrm_img_float.pixels.foreach_get(n_raw)
    n_final = n_raw.reshape((tex_size, tex_size, 4)).copy()

    r_size = 512
    idx_r = np.linspace(0, tex_size - 1, r_size).astype(np.int32)
    rough_small = rough_full[idx_r[:, None], idx_r[None, :]]
    ao_small = ao_full[idx_r[:, None], idx_r[None, :]]
    orm_rgba = np.ones((r_size, r_size, 4), dtype=np.float32)
    orm_rgba[:, :, 0] = np.clip(ao_small, 0.30, 1.0)
    orm_rgba[:, :, 1] = np.clip(rough_small + (1.0 - ao_small) * 0.07, 0.26, 0.90)
    orm_rgba[:, :, 2] = 0.0

    col_img = bpy.data.images.new("trike_body_basecolor", width=tex_size, height=tex_size, alpha=False)
    col_img.pixels.foreach_set(color_rgba.ravel())
    col_img.pack()

    nrm_img = bpy.data.images.new("trike_body_normal", width=n_size, height=n_size, alpha=False)
    nrm_img.colorspace_settings.name = "Non-Color"
    nrm_img.pixels.foreach_set(n_final.ravel())
    nrm_img.pack()

    orm_img = bpy.data.images.new("trike_body_orm", width=r_size, height=r_size, alpha=False)
    orm_img.colorspace_settings.name = "Non-Color"
    orm_img.pixels.foreach_set(orm_rgba.ravel())
    orm_img.pack()

    for tmp_img in (ao_img_raw, nrm_img_float, peb_img, pos_img, gnrm_img):
        bpy.data.images.remove(tmp_img)
    for tmp_mat in (high_mat, temp_low_mat, peb_emit_mat, pos_emit_mat, nrm_emit_mat):
        bpy.data.materials.remove(tmp_mat)

    mat = bpy.data.materials.new("mat_trike_body")
    mat.diffuse_color = hex_rgba("#C25E24")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")

    col_node = nt.nodes.new("ShaderNodeTexImage")
    col_node.image = col_img
    nt.links.new(col_node.outputs["Color"], bsdf.inputs["Base Color"])

    wire_packed_orm(nt, bsdf, orm_img)

    # Realistic living ceratopsian skin lighting response (KHR_materials_clearcoat + KHR_materials_sheen!)
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.52
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.14
        bsdf.inputs["Coat Roughness"].default_value = 0.34
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.16
        bsdf.inputs["Sheen Roughness"].default_value = 0.62
        if "Sheen Tint" in bsdf.inputs:
            bsdf.inputs["Sheen Tint"].default_value = hex_rgba("#E88A4C")

    nrm_tex = nt.nodes.new("ShaderNodeTexImage")
    nrm_tex.image = nrm_img
    nrm_map = nt.nodes.new("ShaderNodeNormalMap")
    nrm_map.inputs["Strength"].default_value = 1.05
    nt.links.new(nrm_tex.outputs["Color"], nrm_map.inputs["Color"])
    nt.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])

    for o in low_objs:
        o.data.materials.clear()
        o.data.materials.append(mat)
    return mat


def create_trike_eyelid_material(tex_size=160):
    """
    Micro-pebbled Sunset Terracotta eyelid material matched to AO-shaded brow skin (#9C4518),
    with tileable 2D Voronoi albedo + OpenGL tangent normal map + Clearcoat & Sheen!
    """
    rng = np.random.default_rng(77)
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

    # Calibrated direct-sRGB Sunset Terracotta brow luminance matching toasted clay brow!
    groove = np.clip((0.30 - edge) / 0.30, 0.0, 1.0)
    crown = np.clip((height - 0.55) / 0.45, 0.0, 1.0)
    col_rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    col_rgba[:, :, 0] = np.clip(0.52 * (1.0 - groove * 0.26 + crown * 0.05), 0.0, 1.0)
    col_rgba[:, :, 1] = np.clip(0.20 * (1.0 - groove * 0.32 + crown * 0.04), 0.0, 1.0)
    col_rgba[:, :, 2] = np.clip(0.062 * (1.0 - groove * 0.38 + crown * 0.03), 0.0, 1.0)

    col_img = bpy.data.images.new("trike_eyelid_tex", width=tex_size, height=tex_size, alpha=False)
    col_img.pixels.foreach_set(col_rgba.ravel())
    col_img.pack()

    dx_h = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 2.5
    dy_h = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 2.5
    nz_v = np.ones_like(height)
    inv_l = 1.0 / np.sqrt(dx_h * dx_h + dy_h * dy_h + nz_v * nz_v)
    nrm_rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    nrm_rgba[:, :, 0] = (-dx_h * inv_l) * 0.5 + 0.5
    nrm_rgba[:, :, 1] = (-dy_h * inv_l) * 0.5 + 0.5
    nrm_rgba[:, :, 2] = (nz_v * inv_l) * 0.5 + 0.5

    nrm_img = bpy.data.images.new("trike_eyelid_normal", width=tex_size, height=tex_size, alpha=False)
    nrm_img.colorspace_settings.name = "Non-Color"
    nrm_img.pixels.foreach_set(nrm_rgba.ravel())
    nrm_img.pack()

    mat = bpy.data.materials.new("mat_trike_eyelid")
    mat.diffuse_color = hex_rgba("#9C4518")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.56
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.56
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.12
        bsdf.inputs["Coat Roughness"].default_value = 0.34
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.14
        bsdf.inputs["Sheen Roughness"].default_value = 0.62
        if "Sheen Tint" in bsdf.inputs:
            bsdf.inputs["Sheen Tint"].default_value = hex_rgba("#E88A4C")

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


def create_trike_nail_material(tex_size=192):
    """Striated weathered ivory keratin hoof-nails with subtle growth ridges & OpenGL tangent normal map."""
    ys, xs = np.mgrid[0:tex_size, 0:tex_size].astype(np.float32)
    u = xs / tex_size
    v = ys / tex_size

    striations = (
        0.52 * np.sin(u * 2.0 * math.pi * 16.0 + np.sin(v * 2.0 * math.pi * 3.0) * 0.9)
        + 0.30 * np.sin(u * 2.0 * math.pi * 34.0 - v * 2.0 * math.pi * 2.0)
        + 0.18 * np.cos(v * 2.0 * math.pi * 7.0)
    )
    height = np.clip(0.5 + 0.38 * striations, 0.0, 1.0)
    patina = 0.5 + 0.5 * np.sin(v * 2.0 * math.pi * 2.0 + u * 2.0 * math.pi * 3.0)

    col_rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    col_rgba[:, :, 0] = np.clip(0.84 - 0.08 * patina + 0.06 * (height - 0.5), 0.0, 1.0)
    col_rgba[:, :, 1] = np.clip(0.75 - 0.09 * patina + 0.05 * (height - 0.5), 0.0, 1.0)
    col_rgba[:, :, 2] = np.clip(0.56 - 0.10 * patina + 0.04 * (height - 0.5), 0.0, 1.0)

    col_img = bpy.data.images.new("trike_nail_tex", width=tex_size, height=tex_size, alpha=False)
    col_img.pixels.foreach_set(col_rgba.ravel())
    col_img.pack()

    dx_h = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 2.0
    dy_h = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 2.0
    nz_v = np.ones_like(height)
    inv_l = 1.0 / np.sqrt(dx_h * dx_h + dy_h * dy_h + nz_v * nz_v)
    nrm_rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    nrm_rgba[:, :, 0] = (-dx_h * inv_l) * 0.5 + 0.5
    nrm_rgba[:, :, 1] = (-dy_h * inv_l) * 0.5 + 0.5
    nrm_rgba[:, :, 2] = (nz_v * inv_l) * 0.5 + 0.5

    nrm_img = bpy.data.images.new("trike_nail_normal", width=tex_size, height=tex_size, alpha=False)
    nrm_img.colorspace_settings.name = "Non-Color"
    nrm_img.pixels.foreach_set(nrm_rgba.ravel())
    nrm_img.pack()

    mat = bpy.data.materials.new("mat_trike_nails")
    mat.diffuse_color = hex_rgba("#E2CCA0")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.36
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.28
        bsdf.inputs["Coat Roughness"].default_value = 0.24

    col_node = nt.nodes.new("ShaderNodeTexImage")
    col_node.image = col_img
    nt.links.new(col_node.outputs["Color"], bsdf.inputs["Base Color"])

    nrm_tex = nt.nodes.new("ShaderNodeTexImage")
    nrm_tex.image = nrm_img
    nrm_map = nt.nodes.new("ShaderNodeNormalMap")
    nrm_map.inputs["Strength"].default_value = 0.55
    nt.links.new(nrm_tex.outputs["Color"], nrm_map.inputs["Color"])
    nt.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


# ==============================================================================
# 3. SOULFUL WARM DARK-AMBER EYES, CONCENTRIC EYELID HOODS, HOOF NAILS & TONGUE
# ==============================================================================
def create_cozy_amber_eye_material(tex_size=384):
    """384x384 soulful wet-cornea warm dark-amber baby calf eye with crisp painted catchlights!"""
    ys, xs = np.mgrid[0:tex_size, 0:tex_size].astype(np.float32)
    u = xs / (tex_size - 1)
    v = ys / (tex_size - 1)

    dx = (u - 0.5) * 2.0
    dy = (v - 0.5) * 2.0
    r_dist = np.sqrt(dx * dx + dy * dy)
    ang = np.arctan2(dy, dx)

    col_r = np.full((tex_size, tex_size), 0.78, dtype=np.float32)
    col_g = np.full((tex_size, tex_size), 0.64, dtype=np.float32)
    col_b = np.full((tex_size, tex_size), 0.50, dtype=np.float32)

    fibers = 0.5 + 0.5 * np.sin(ang * 34.0 + np.sin(ang * 11.0) * 1.1 + r_dist * 10.0)
    iris_mask = r_dist < 0.84
    t_r = np.clip(r_dist / 0.84, 0.0, 1.0)

    ir_r = (0.78 - 0.34 * t_r) * (0.85 + 0.18 * fibers)
    ir_g = (0.45 - 0.24 * t_r) * (0.84 + 0.18 * fibers)
    ir_b = (0.14 - 0.08 * t_r) * (0.82 + 0.15 * fibers)

    lower_glow = np.clip(-dy * 0.85, 0.0, 1.0) * (1.0 - t_r * 0.45) * 0.36
    ir_r = np.clip(ir_r + lower_glow * 0.95, 0.0, 1.0)
    ir_g = np.clip(ir_g + lower_glow * 0.72, 0.0, 1.0)
    ir_b = np.clip(ir_b + lower_glow * 0.22, 0.0, 1.0)

    limbal = smoothstep_np(0.65, 0.83, r_dist)
    ir_r = ir_r * (1.0 - limbal * 0.86) + 0.06 * (limbal * 0.86)
    ir_g = ir_g * (1.0 - limbal * 0.86) + 0.03 * (limbal * 0.86)
    ir_b = ir_b * (1.0 - limbal * 0.86) + 0.02 * (limbal * 0.86)

    col_r = np.where(iris_mask, ir_r, col_r)
    col_g = np.where(iris_mask, ir_g, col_g)
    col_b = np.where(iris_mask, ir_b, col_b)

    pupil_mask = smoothstep_np(0.47, 0.41, r_dist)
    col_r = col_r * (1.0 - pupil_mask) + 0.035 * pupil_mask
    col_g = col_g * (1.0 - pupil_mask) + 0.025 * pupil_mask
    col_b = col_b * (1.0 - pupil_mask) + 0.020 * pupil_mask

    hl1 = np.exp(-(((dx - 0.22) / 0.15) ** 2 + ((dy - 0.25) / 0.14) ** 2))
    hl2 = np.exp(-(((dx + 0.20) / 0.075) ** 2 + ((dy + 0.22) / 0.075) ** 2)) * 0.75
    hl = np.clip(hl1 + hl2, 0.0, 1.0)
    col_r = np.clip(col_r + hl * 0.96, 0.0, 1.0)
    col_g = np.clip(col_g + hl * 0.95, 0.0, 1.0)
    col_b = np.clip(col_b + hl * 0.92, 0.0, 1.0)

    rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    rgba[:, :, 0] = col_r
    rgba[:, :, 1] = col_g
    rgba[:, :, 2] = col_b

    img = bpy.data.images.new("trike_eye_tex", width=tex_size, height=tex_size, alpha=False)
    img.pixels.foreach_set(rgba.ravel())
    img.pack()

    mat = bpy.data.materials.new("mat_trike_eye")
    mat.diffuse_color = hex_rgba("#5A3214")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.08
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.65
        bsdf.inputs["Coat Roughness"].default_value = 0.04
    tex_node = nt.nodes.new("ShaderNodeTexImage")
    tex_node.image = img
    nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def build_eyes_eyelids_nails_and_tongue(mat_eye, mat_eyelid, mat_lash, mat_nail, mat_tongue):
    """
    Studio Stage 5 Eye/Eyelid Assembly (per studio-3d-asset-workflow skill!):
    - Strictly concentric spherical eyeballs (15.2 mm) & full-hemisphere upper eyelid hoods (17.2 mm)
      in right-handed (x_axis, look_dir, z_down) frame (det == +1) -> invariant +2.0 mm clearance!
    - Smooth math.tanh eyeball UVs + non-degenerate back UVs -> ZERO zero-area UV triangles!
    """
    out = []
    eye_rad = 0.0152
    lid_rad = 0.0172
    world_down = Vector((0.0, 0.0, -1.0))

    for side, eye_center, look_dir in [
        ("L", EYE_CENTER_L, EYE_LOOK_L),
        ("R", EYE_CENTER_R, EYE_LOOK_R),
    ]:
        x_axis = look_dir.cross(world_down).normalized()
        z_down = x_axis.cross(look_dir).normalized()
        true_up = -z_down
        basis_rh = Matrix((x_axis, look_dir, z_down)).transposed()

        # 1. Glossy soulful warm-amber eyeball
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=22, v_segments=16, radius=eye_rad)
        for v in bm.verts:
            v.co = (basis_rh @ v.co) + eye_center
        uv_layer = bm.loops.layers.uv.new("UVMap")
        for f in bm.faces:
            f.smooth = True
            for lp in f.loops:
                rel = (lp.vert.co - eye_center) / eye_rad
                fwd = rel.dot(look_dir)
                lx = rel.dot(x_axis)
                lz_up = rel.dot(true_up)
                if fwd > 0.0:
                    u = 0.5 + 0.49 * math.tanh(lx * 1.12)
                    v_c = 0.5 + 0.49 * math.tanh(lz_up * 1.12)
                else:
                    u = 0.04 + lx * 0.025
                    v_c = 0.04 + lz_up * 0.025
                lp[uv_layer].uv = (max(0.005, min(0.995, u)), max(0.005, min(0.995, v_c)))
        eye_obj = create_mesh_object(f"trike_eye_{side}", bm)
        clean_mesh_geometry(eye_obj)
        eye_obj.data.materials.append(mat_eye)
        assign_const_or_fn_weights(eye_obj, {f"eye_{side}": 1.0})
        out.append(eye_obj)

        # 2. Concentric full-hemisphere upper eyelid hood (y >= -0.82, z <= +0.34 -> 100% sealed, 0 top gap!)
        bm_lid = bmesh.new()
        bmesh.ops.create_uvsphere(bm_lid, u_segments=22, v_segments=14, radius=1.0)
        del_verts = [v for v in bm_lid.verts if v.co.z > 0.34 or v.co.y < -0.82]
        bmesh.ops.delete(bm_lid, geom=del_verts, context="VERTS")

        rest_open_rot = Matrix.Rotation(math.radians(-62.0), 3, "X")
        for v in bm_lid.verts:
            scaled = Vector((v.co.x * lid_rad, v.co.y * lid_rad, v.co.z * lid_rad))
            v.co = (basis_rh @ (rest_open_rot @ scaled)) + eye_center

        lid_obj = create_mesh_object(f"trike_eyelid_{side}", bm_lid)
        clean_mesh_geometry(lid_obj)
        lid_obj.data.materials.append(mat_eyelid)
        assign_const_or_fn_weights(lid_obj, {f"eyelid_{side}": 1.0})
        out.append(lid_obj)

        # 3. Subtle dark-cinnamon curved lash-line arch hugging eyelid front rim
        lash_bm = bmesh.new()
        arc_steps = 12
        pts = []
        rads = []
        for i in range(arc_steps + 1):
            t = i / arc_steps
            theta = math.radians(-58.0 + 116.0 * t)
            arch_lift = 0.0014 * math.sin(t * math.pi)
            local_pt = Vector((
                math.sin(theta) * (lid_rad + 0.0003),
                math.cos(theta) * (lid_rad + 0.0003),
                0.0056 - arch_lift,
            ))
            pts.append((basis_rh @ (rest_open_rot @ local_pt)) + eye_center)
            rads.append(0.0007 + 0.0011 * math.sin(t * math.pi))
        add_swept_lash_arch(lash_bm, pts, rads, ring_seg=8)
        lash_obj = create_mesh_object(f"trike_eyelash_{side}", lash_bm)
        clean_mesh_geometry(lash_obj)
        lash_obj.data.materials.append(mat_lash)
        assign_const_or_fn_weights(lash_obj, {f"eyelid_{side}": 1.0})
        out.append(lash_obj)

    # 4. Cute Embedded Warm-Ivory Hoof/Toenails on all 4 Feet (3 cozy nails per foot, zero detachment!)
    for side, s in [("L", 1.0), ("R", -1.0)]:
        bm_fn = bmesh.new()
        for ox, oy in ((-0.0135, -0.0245), (0.0, -0.0285), (0.0135, -0.0245)):
            add_sculpt_blob(bm_fn, (s * 0.070 + ox, -0.102 + oy, 0.0078), (0.0066, 0.0080, 0.0070), seg=10, rings=6)
        fn_obj = create_mesh_object(f"trike_front_nails_{side}", bm_fn)
        clean_mesh_geometry(fn_obj)
        fn_obj.data.materials.append(mat_nail)
        assign_const_or_fn_weights(fn_obj, {f"front_foot_{side}": 1.0})
        out.append(fn_obj)

        bm_hn = bmesh.new()
        for ox, oy in ((-0.0145, -0.0255), (0.0, -0.0295), (0.0145, -0.0255)):
            add_sculpt_blob(bm_hn, (s * 0.070 + ox, 0.062 + oy, 0.0078), (0.0070, 0.0084, 0.0070), seg=10, rings=6)
        hn_obj = create_mesh_object(f"trike_hind_nails_{side}", bm_hn)
        clean_mesh_geometry(hn_obj)
        hn_obj.data.materials.append(mat_nail)
        assign_const_or_fn_weights(hn_obj, {f"foot_{side}": 1.0})
        out.append(hn_obj)

    # 5. Cozy Grooved Soft Coral Tongue Tucked Inside Articulated Lower Beak
    bm_t = bmesh.new()

    def tongue_deform(local: Vector, unit: Vector) -> Vector:
        if unit.y < 0:
            t = -unit.y
            local.x *= 1.0 - 0.30 * t
            local.z += 0.0014 * t
        if unit.z > 0:
            local.z -= 0.0014 * math.exp(-((unit.x / 0.25) ** 2))
        return local

    add_sculpt_blob(
        bm_t,
        (0.0, -0.203, 0.143),
        (0.0155, 0.022, 0.0062),
        rot=(0.04, 0.0, 0.0),
        seg=16,
        rings=10,
        deform_fn=tongue_deform,
    )
    tongue_obj = create_mesh_object("trike_tongue", bm_t)
    clean_mesh_geometry(tongue_obj)
    tongue_obj.data.materials.append(mat_tongue)
    assign_const_or_fn_weights(tongue_obj, {"jaw": 1.0})
    out.append(tongue_obj)

    return out


# ==============================================================================
# 4. STAGE 5 — RIGID SKULL/FRILL/NAILS + SMOOTH QUADRUPED SKINNING & 3 MORPHS
# ==============================================================================
def finalize_weights(obj, smooth_factor=0.40, smooth_repeat=2):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
    if smooth_repeat > 0:
        bpy.ops.object.vertex_group_smooth(group_select_mode="ALL", factor=smooth_factor, repeat=smooth_repeat)
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    bpy.ops.object.mode_set(mode="OBJECT")


def skin_trike_body(body_obj):
    def body_weight_fn(co: Vector):
        x, y, z = co.x, co.y, co.z
        side = "L" if x >= 0 else "R"
        ax = abs(x)

        # 1. ENTIRE SKULL, SCALLOPED FRILL, CHEEK HORNLETS & ALL 3 HORNS -> 100% rigid "head"
        if y < -0.140 and z > 0.108:
            return {"head": 1.0}
        if y < -0.116 and z > 0.120 and (ax > 0.062 or z > 0.165):
            return {"head": 1.0}
        if z > 0.205 and y < -0.064:
            return {"head": 1.0}

        # 2. Front legs (protect lower center chest belly from L/R leg centerline split!)
        if y < -0.025 and y > -0.155 and z < 0.142 and (ax > 0.032 or z < 0.072):
            w_ffoot = 1.0 - smoothstep_scalar(0.018, 0.036, z)
            w_flow = smoothstep_scalar(0.018, 0.036, z) * (1.0 - smoothstep_scalar(0.064, 0.084, z))
            w_fup_raw = smoothstep_scalar(0.064, 0.084, z) * (1.0 - smoothstep_scalar(0.118, 0.142, z))
            lat_leg = smoothstep_scalar(0.030, 0.052, ax) if z >= 0.072 else 1.0
            w_fup = w_fup_raw * lat_leg
            w_chest = max(0.0, (1.0 - w_ffoot - w_flow) - w_fup)
            return {
                f"front_foot_{side}": w_ffoot,
                f"front_lower_{side}": w_flow,
                f"front_upper_{side}": w_fup,
                "chest": w_chest,
            }

        # 3. Hind legs (protect lower center belly from L/R thigh centerline split!)
        if y > 0.015 and y < 0.130 and z < 0.148 and (ax > 0.032 or z < 0.072):
            w_foot = 1.0 - smoothstep_scalar(0.018, 0.036, z)
            w_shin = smoothstep_scalar(0.018, 0.036, z) * (1.0 - smoothstep_scalar(0.066, 0.088, z))
            w_thigh_raw = smoothstep_scalar(0.066, 0.088, z) * (1.0 - smoothstep_scalar(0.122, 0.148, z))
            lat_leg = smoothstep_scalar(0.030, 0.052, ax) if z >= 0.072 else 1.0
            w_thigh = w_thigh_raw * lat_leg
            w_hips = max(0.0, (1.0 - w_foot - w_shin) - w_thigh)
            return {
                f"foot_{side}": w_foot,
                f"shin_{side}": w_shin,
                f"thigh_{side}": w_thigh,
                "hips": w_hips,
            }

        # 4. Chunky Baby Tail (y > 0.105)
        if y > 0.105:
            w_hips = 1.0 - smoothstep_scalar(0.105, 0.138, y)
            w_t1 = smoothstep_scalar(0.105, 0.138, y) * (1.0 - smoothstep_scalar(0.165, 0.195, y))
            w_t2 = smoothstep_scalar(0.165, 0.195, y) * (1.0 - smoothstep_scalar(0.225, 0.255, y))
            w_t3 = smoothstep_scalar(0.225, 0.255, y)
            return {"hips": w_hips, "tail_01": w_t1, "tail_02": w_t2, "tail_03": w_t3}

        # 5. Core Quadruped Spine & Neck Chain
        w_hips = smoothstep_scalar(0.005, 0.055, y)
        w_spine = (1.0 - smoothstep_scalar(0.005, 0.055, y)) * smoothstep_scalar(-0.062, -0.018, y)
        w_chest = (1.0 - smoothstep_scalar(-0.062, -0.018, y)) * smoothstep_scalar(-0.108, -0.072, y)
        w_neck = (1.0 - smoothstep_scalar(-0.108, -0.072, y)) * smoothstep_scalar(-0.145, -0.115, y)
        w_head = 1.0 - smoothstep_scalar(-0.145, -0.115, y)
        return {"hips": w_hips, "spine": w_spine, "chest": w_chest, "neck": w_neck, "head": w_head}

    assign_const_or_fn_weights(body_obj, body_weight_fn)
    finalize_weights(body_obj, smooth_factor=0.40, smooth_repeat=2)

    # Post-smooth rigid re-pinning of distal feet (locks hoof nails 100% to foot pads!) & upper frill/horns!
    for v in body_obj.data.vertices:
        p = v.co
        side = "L" if p.x >= 0 else "R"
        if p.z <= 0.022 and abs(p.x) > 0.030:
            target_b = f"front_foot_{side}" if p.y < -0.02 else f"foot_{side}"
            for vg in body_obj.vertex_groups:
                vg.remove([v.index])
            body_obj.vertex_groups[target_b].add([v.index], 1.0, "REPLACE")
        elif p.z > 0.210 and p.y < -0.068:
            for vg in body_obj.vertex_groups:
                vg.remove([v.index])
            body_obj.vertex_groups["head"].add([v.index], 1.0, "REPLACE")


def add_trike_shape_keys(trike_mesh):
    """
    Adds 4 lightweight facial morph targets (<= 5 Quest 3 budget) restricted to mat_trike_body:
      1. happy_smile    — lifts warm baby cheeks & smiling beak corners upward
      2. blink_crescent — lifts lower cheek rim softly under eyes during pet_purr / frill_groom / sleep
      3. brow_fierce    — cute determined brow furrow during spar_paw / spar_boop / trick_rawr!
      4. puff_cheeks    — cute puffed cheeks for full-tummy decline & Spicy Pepper sneeze inhale!
    """
    trike_mesh.shape_key_add(name="Basis", from_mix=False)
    sk_smile = trike_mesh.shape_key_add(name="happy_smile", from_mix=False)
    sk_blink = trike_mesh.shape_key_add(name="blink_crescent", from_mix=False)
    sk_brow = trike_mesh.shape_key_add(name="brow_fierce", from_mix=False)
    sk_puff = trike_mesh.shape_key_add(name="puff_cheeks", from_mix=False)

    skin_mat_idx = next(
        (i for i, m in enumerate(trike_mesh.data.materials) if m and m.name == "mat_trike_body"),
        0,
    )
    skin_verts = {vi for poly in trike_mesh.data.polygons if poly.material_index == skin_mat_idx for vi in poly.vertices}

    for idx in skin_verts:
        co = trike_mesh.data.vertices[idx].co
        ax = abs(co.x)
        s = 1.0 if co.x >= 0 else -1.0

        # 1. happy_smile: warm upward lift at cheeks & smiling beak corners
        d_smile = math.sqrt((ax - 0.046) ** 2 + (co.y + 0.210) ** 2 + (co.z - 0.160) ** 2)
        if d_smile < 0.026:
            t = (1.0 - d_smile / 0.026) ** 2
            sk_smile.data[idx].co.z += 0.0048 * t
            sk_smile.data[idx].co.x += s * 0.0020 * t
            sk_smile.data[idx].co.y += 0.0020 * t

        # 2. blink_crescent: cozy lower cheek lift under eyes during pet_purr & frill_groom
        d_lower = math.sqrt((ax - 0.050) ** 2 + (co.y + 0.198) ** 2 + (co.z - 0.174) ** 2)
        if d_lower < 0.022:
            t = (1.0 - d_lower / 0.022) ** 2
            sk_blink.data[idx].co.z += 0.0044 * t
            sk_blink.data[idx].co.x += s * 0.0012 * t

        # 3. brow_fierce: cute determined supraorbital brow furrow during spar_paw & spar_boop
        d_brow = math.sqrt((ax - 0.044) ** 2 + (co.y + 0.198) ** 2 + (co.z - 0.208) ** 2)
        if d_brow < 0.022:
            t = (1.0 - d_brow / 0.022) ** 2
            sk_brow.data[idx].co.z -= 0.0046 * t
            sk_brow.data[idx].co.y -= 0.0024 * t

        # 4. puff_cheeks: comedic outward puff of baby cheeks for full-tummy & sneeze inhale
        d_puff = math.sqrt((ax - 0.048) ** 2 + (co.y + 0.206) ** 2 + (co.z - 0.163) ** 2)
        if d_puff < 0.026:
            t = (1.0 - d_puff / 0.026) ** 2
            sk_puff.data[idx].co.x += s * 0.0076 * t
            sk_puff.data[idx].co.y -= 0.0022 * t


# ==============================================================================
# 5. STUDIO EEVEE BEAUTY PREVIEW, VALIDATION & GLB EXPORT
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


def render_eevee_studio_shot(filepath: str, cam_pos: Vector, target: Vector, lens: float = 60.0):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    scene = bpy.context.scene
    _configure_studio_render_engine(scene, cycles_samples=24)
    scene.render.resolution_x = 960
    scene.render.resolution_y = 960
    scene.render.film_transparent = False

    world = bpy.data.worlds.new("TrikePreviewWorld")
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.78, 0.72, 0.64, 1.0)
        bg.inputs["Strength"].default_value = 0.78
    scene.world = world

    lights = []
    for lname, loc, energy, color, size in [
        ("KeySun", (0.78, -0.95, 0.92), 52.0, (1.0, 0.95, 0.88), 0.75),
        ("FillSky", (-0.85, -0.60, 0.58), 24.0, (0.88, 0.94, 1.0), 1.0),
        ("WarmBackRim", (0.08, 0.90, 0.58), 34.0, (1.0, 0.86, 0.64), 0.85),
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

    cam_data = bpy.data.cameras.new("TrikePreviewCam")
    cam_obj = bpy.data.objects.new("TrikePreviewCam", cam_data)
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


def validate_and_report(trike_mesh, arm_obj):
    verts = [v.co for v in trike_mesh.data.vertices]
    min_z = min(v.z for v in verts)
    max_z = max(v.z for v in verts)
    min_x = min(v.x for v in verts)
    max_x = max(v.x for v in verts)
    min_y = min(v.y for v in verts)
    max_y = max(v.y for v in verts)
    tri_count = sum(len(p.vertices) - 2 for p in trike_mesh.data.polygons)
    bone_names = [b.name for b in arm_obj.data.bones]
    nla_names = [t.name for t in arm_obj.animation_data.nla_tracks]
    morph_names = [k.name for k in trike_mesh.data.shape_keys.key_blocks[1:]] if trike_mesh.data.shape_keys else []

    print("=== trike_baby.glb STUDIO CYCLES BAKE Validation ===")
    print(f"Triangles: {tri_count} (budget <= 20,000)")
    print(f"Materials: {len(trike_mesh.data.materials)} ({', '.join(m.name for m in trike_mesh.data.materials)})")
    print(f"Morphs   : {len(morph_names)} ({', '.join(morph_names)})")
    print(f"Height  Z: {min_z:.4f}m .. {max_z:.4f}m (total {max_z - min_z:.4f}m)")
    print(f"Width   X: {min_x:.4f}m .. {max_x:.4f}m (frill span {max_x - min_x:.4f}m)")
    print(f"Length  Y: {min_y:.4f}m (beak, -Y) .. {max_y:.4f}m (tail, +Y)")
    print(f"Bones ({len(bone_names)}): {', '.join(bone_names)}")
    print(f"NLA Clips ({len(nla_names)}): {', '.join(nla_names)}")
    assert abs(min_z) < 0.002, f"Feet not at Z=0: {min_z}"
    assert tri_count <= 20000, f"Exceeded poly budget: {tri_count}"
    assert len(bone_names) <= 32, f"Exceeded bone budget: {len(bone_names)}"
    assert len(trike_mesh.data.materials) <= 6, f"Too many materials: {len(trike_mesh.data.materials)}"
    for req_socket in REQUIRED_SOCKETS:
        assert req_socket in bone_names, f"Missing socket: {req_socket}"
    for req_clip in REQUIRED_CLIPS:
        assert req_clip in nla_names, f"Missing clip: {req_clip}"


def export_glb(filepath: str):
    # Triangulate any >4-sided n-gon faces in Edit Mode (preserves shape keys & vertex weights)
    # so Blender's MikkTSpace tangent calculation succeeds on every primitive.
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH" and any(len(p.vertices) > 4 for p in obj.data.polygons):
            bpy.ops.object.select_all(action="DESELECT")
            obj.select_set(True)
            bpy.context.view_layer.objects.active = obj
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.mesh.select_all(action="DESELECT")
            bpy.ops.mesh.select_mode(type="FACE")
            bpy.ops.mesh.select_face_by_sides(number=4, type="GREATER")
            bpy.ops.mesh.quads_convert_to_tris()
            bpy.ops.object.mode_set(mode="OBJECT")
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

    # Stage 2 & 3: High-res pebbled baby calf sculpt + clean low-poly retopo
    body_high, body_low = build_trike_body_high_and_low()
    jaw_high, jaw_low = build_trike_jaw_high_and_low()

    # Stage 4: High-to-Low Cycles Raytraced AO + 1024^2 3D Multi-Scale Ceratopsian Normal + 512^2 Packed ORM!
    unwrap_and_bake_trike_cycles([body_low, jaw_low], [body_high, jaw_high], tex_size=1024)

    for ho in (body_high, jaw_high):
        bpy.data.objects.remove(ho, do_unlink=True)

    # Stage 5: Skinning (<= 4 influences, rigid skull/frill/nails, smooth quadruped torso!)
    skin_trike_body(body_low)
    assign_const_or_fn_weights(jaw_low, {"jaw": 1.0})

    # Consolidated <= 6 Quest 3 materials!
    # Micro-pebbled eyelids matched to AO-shaded brow skin + striated keratin hoof nails + wet cornea & tongue!
    mat_eye = create_cozy_amber_eye_material(tex_size=512)
    mat_eyelid = create_trike_eyelid_material(tex_size=256)
    mat_lash = make_flat_material("mat_trike_lash", "#4B1E0D", roughness=0.48)
    if "Coat Weight" in mat_lash.node_tree.nodes.get("Principled BSDF").inputs:
        mat_lash.node_tree.nodes.get("Principled BSDF").inputs["Coat Weight"].default_value = 0.12
    mat_nail = create_trike_nail_material(tex_size=256)
    mat_tongue = make_flat_material("mat_trike_tongue", "#D16462", roughness=0.34)
    tongue_bsdf = mat_tongue.node_tree.nodes.get("Principled BSDF")
    if "Coat Weight" in tongue_bsdf.inputs:
        tongue_bsdf.inputs["Coat Weight"].default_value = 0.52
        tongue_bsdf.inputs["Coat Roughness"].default_value = 0.14

    detail_objs = build_eyes_eyelids_nails_and_tongue(mat_eye, mat_eyelid, mat_lash, mat_nail, mat_tongue)

    # Unwrap all non-eyeball detail objects before join so zero-area UV tris == 0!
    for obj in detail_objs:
        if obj.name.startswith("trike_eye_"):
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

    all_parts = [body_low, jaw_low] + detail_objs
    bpy.ops.object.select_all(action="DESELECT")
    for p in all_parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = body_low
    bpy.ops.object.join()
    trike_mesh = bpy.context.view_layer.objects.active
    trike_mesh.name = "trike_baby_mesh"
    trike_mesh.data.name = "trike_baby_mesh_data"
    trike_mesh.data.validate(verbose=False)

    # Seat feet cleanly at Z = 0.000
    min_z = min(v.co.z for v in trike_mesh.data.vertices)
    if abs(min_z) > 1e-6:
        for v in trike_mesh.data.vertices:
            v.co.z -= min_z
        trike_mesh.data.update()

    finalize_weights(trike_mesh, smooth_factor=0.0, smooth_repeat=0)
    add_trike_shape_keys(trike_mesh)

    # Stage 5 & 6: 29-Bone Armature + 24 Studio Clips + Synchronized Morphs
    arm_obj = build_armature()
    trike_mesh.parent = arm_obj
    mod = trike_mesh.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj

    build_all_trike_animations(arm_obj, mesh_obj=trike_mesh)
    validate_and_report(trike_mesh, arm_obj)

    export_glb(OUT_GLB)
    print(f"Exported Studio Cycles-Baked GLB: {OUT_GLB}")

    # Mandatory build-time axis & concentric eyelid clearance assertions (studio-3d-asset-workflow!)
    def reset_arm_pose():
        for pb in arm_obj.pose.bones:
            pb.location = (0.0, 0.0, 0.0)
            pb.rotation_euler = (0.0, 0.0, 0.0)
            pb.scale = (1.0, 1.0, 1.0)
        if trike_mesh.data.shape_keys:
            for kb in trike_mesh.data.shape_keys.key_blocks[1:]:
                kb.value = 0.0
        arm_obj.update_tag(refresh={"DATA", "TIME"})

    for trk in arm_obj.animation_data.nla_tracks:
        trk.mute = True
    if trike_mesh.data.shape_keys and trike_mesh.data.shape_keys.animation_data:
        for trk in trike_mesh.data.shape_keys.animation_data.nla_tracks:
            trk.mute = True
    reset_arm_pose()
    bpy.context.view_layer.update()

    jaw_rest_z = arm_obj.pose.bones["jaw"].tail.z
    arm_obj.pose.bones["jaw"].rotation_euler = (math.radians(32), 0.0, 0.0)
    bpy.context.view_layer.update()
    jaw_open_z = arm_obj.pose.bones["jaw"].tail.z
    print(f"Jaw axis verify: rest_z={jaw_rest_z:.4f} -> +32deg open_z={jaw_open_z:.4f}")
    assert jaw_open_z < jaw_rest_z - 0.02, f"Jaw +X must open DOWNWARD! rest={jaw_rest_z}, open={jaw_open_z}"

    reset_arm_pose()
    bpy.context.view_layer.update()
    head_rest_z = arm_obj.pose.bones["head"].tail.z
    arm_obj.pose.bones["head"].rotation_euler = (math.radians(24), 0.0, 0.0)
    bpy.context.view_layer.update()
    head_bow_z = arm_obj.pose.bones["head"].tail.z
    print(f"Head axis verify: rest_z={head_rest_z:.4f} -> +24deg bow_z={head_bow_z:.4f}")
    assert head_bow_z < head_rest_z - 0.02, f"Head +X must bow DOWNWARD! rest={head_rest_z}, bow={head_bow_z}"

    reset_arm_pose()
    bpy.context.view_layer.update()
    lid_rest_z = arm_obj.pose.bones["eyelid_L"].tail.z
    arm_obj.pose.bones["eyelid_L"].rotation_euler = (math.radians(60), 0.0, 0.0)
    bpy.context.view_layer.update()
    lid_close_z = arm_obj.pose.bones["eyelid_L"].tail.z
    print(f"Eyelid axis verify: rest_z={lid_rest_z:.4f} -> +60deg close_z={lid_close_z:.4f}")
    assert lid_close_z < lid_rest_z - 0.012, f"Eyelid +X must close DOWNWARD! rest={lid_rest_z}, close={lid_close_z}"

    # Concentric eyelid radial clearance assertion across 0..86 deg (prevents "partly transparent" lid!)
    lid_mat_idx = next(i for i, m in enumerate(trike_mesh.data.materials) if m and m.name == "mat_trike_eyelid")
    lid_verts_l = {
        vi
        for p in trike_mesh.data.polygons
        if p.material_index == lid_mat_idx
        for vi in p.vertices
        if trike_mesh.data.vertices[vi].co.x > 0
    }
    min_eye_clr = 1e9
    for deg in (0.0, 30.0, 60.0, 86.0):
        reset_arm_pose()
        arm_obj.pose.bones["eyelid_L"].rotation_euler = (math.radians(deg), 0.0, 0.0)
        bpy.context.view_layer.update()
        deps = bpy.context.evaluated_depsgraph_get()
        ev = trike_mesh.evaluated_get(deps)
        em = ev.to_mesh()
        for vi in lid_verts_l:
            d = (em.vertices[vi].co - EYE_CENTER_L).length - 0.0152
            if d < min_eye_clr:
                min_eye_clr = d
        ev.to_mesh_clear()
    print(f"Eyelid min radial clearance over eyeball across 0..86deg: {min_eye_clr * 1000:.2f} mm")
    assert min_eye_clr >= 0.0015, f"Eyelid clips into eyeball! min_clr={min_eye_clr}"

    def _activate_preview_clip(cname: str, frame: int):
        reset_arm_pose()
        for trk in arm_obj.animation_data.nla_tracks:
            trk.mute = trk.name != cname
        if trike_mesh.data.shape_keys and trike_mesh.data.shape_keys.animation_data:
            for trk in trike_mesh.data.shape_keys.animation_data.nla_tracks:
                trk.mute = trk.name != cname
        bpy.context.scene.frame_set(frame)
        arm_obj.update_tag(refresh={"DATA", "TIME"})
        bpy.context.view_layer.update()

    # A. Clean Neutral 3/4 Beauty Render
    reset_arm_pose()
    bpy.context.view_layer.update()
    render_eevee_studio_shot(
        OUT_PREVIEW_REST,
        cam_pos=Vector((0.52, -0.68, 0.30)),
        target=Vector((0.0, -0.02, 0.165)),
        lens=60.0,
    )

    # B. Play-Spar Pawing Pose (spar_paw frame 7)
    _activate_preview_clip("spar_paw", 7)
    render_eevee_studio_shot(
        OUT_PREVIEW_SPAR,
        cam_pos=Vector((0.46, -0.64, 0.28)),
        target=Vector((0.0, -0.05, 0.165)),
        lens=60.0,
    )

    # C. Mid-Roar / Open Beak Verify Render (trick_rawr frame 16)
    _activate_preview_clip("trick_rawr", 16)
    render_eevee_studio_shot(
        OUT_PREVIEW_ROAR,
        cam_pos=Vector((0.36, -0.58, 0.25)),
        target=Vector((0.0, -0.10, 0.175)),
        lens=65.0,
    )

    # D. Standing Quest 3 High-Angle Tickle POV (verifies 100% sealed brow-matched eyelids!)
    _activate_preview_clip("tickle_squirm", 10)
    render_eevee_studio_shot(
        OUT_PREVIEW_TICKLE,
        cam_pos=Vector((0.26, -0.50, 0.56)),
        target=Vector((0.0, -0.14, 0.18)),
        lens=66.0,
    )


if __name__ == "__main__":
    main()
