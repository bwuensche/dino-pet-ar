"""
Cozy Semi-Realistic Sunset Terracotta Baby Triceratops (trike_baby) — Organic Sculpt,
Scalloped Frill, Ridged Keratin Horns & Tactile Pebbled-Skin PBR Baker (.glb).
Compliant with docs/ASSET_PIPELINE.md (Three.js WebXR + Godot 4 OpenXR compatible).

Run via:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/scripts/build_trike_baby.py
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

from trike_animations import (  # noqa: E402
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


def fbm_3d(px, py, pz):
    n1 = np.sin(px * 31.0 + py * 23.0 + pz * 29.0) * np.cos(px * 19.0 - py * 37.0 + pz * 17.0)
    n2 = np.sin(px * 67.0 - py * 53.0 + pz * 61.0) * np.cos(px * 43.0 + py * 59.0 - pz * 47.0)
    n3 = np.sin(px * 131.0 + py * 107.0 - pz * 113.0) * np.cos(px * 89.0 - py * 97.0 + pz * 103.0)
    return 0.55 * n1 + 0.30 * n2 + 0.15 * n3


def voronoi_scale_field(u, v, freq=95.0):
    """True organic Voronoi-like multi-angle pebbled ceratopsian skin (zero grid/waffle artifacts!)."""
    # Superimpose 3 rotated non-orthogonal cellular wave lattices at irrational angles so
    # zero rectangular grid ever forms — reads as organic handcrafted reptile pebbled leather!
    a1, a2, a3 = 0.0, 1.0472, 2.0944  # 0, 60, 120 deg
    w_u = 0.32 * np.sin(u * freq * 0.41 + v * freq * 0.27) + 0.18 * np.cos(v * freq * 0.63 - u * freq * 0.19)
    w_v = 0.32 * np.cos(v * freq * 0.39 - u * freq * 0.29) + 0.18 * np.sin(u * freq * 0.59 + v * freq * 0.23)
    uu = u * freq + w_u
    vv = v * freq + w_v

    p1 = np.cos((uu * math.cos(a1) + vv * math.sin(a1)) * 2.0 * math.pi)
    p2 = np.cos((uu * math.cos(a2) + vv * math.sin(a2)) * 2.0 * math.pi)
    p3 = np.cos((uu * math.cos(a3) + vv * math.sin(a3)) * 2.0 * math.pi)
    hex_domes = np.clip((p1 + p2 + p3 + 1.5) / 4.5, 0.0, 1.0)

    # Secondary offset micro-pebble layer for organic size variation
    uu2 = u * (freq * 1.47) - w_v * 0.8 + 0.37
    vv2 = v * (freq * 1.47) + w_u * 0.8 + 0.71
    q1 = np.cos((uu2 * 0.82 + vv2 * 0.57) * 2.0 * math.pi)
    q2 = np.cos((-uu2 * 0.57 + vv2 * 0.82) * 2.0 * math.pi)
    micro = np.clip((q1 * q2) * 0.5 + 0.5, 0.0, 1.0)

    return np.clip(0.72 * np.power(hex_domes, 0.75) + 0.28 * micro, 0.0, 1.0)


def height_to_tangent_normal_rgb(height: np.ndarray, strength: float = 1.6) -> np.ndarray:
    gy, gx = np.gradient(height)
    nx = -gx * strength
    ny = -gy * strength
    nz = np.ones_like(height, dtype=np.float32)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    rgba = np.ones((height.shape[0], height.shape[1], 4), dtype=np.float32)
    rgba[:, :, 0] = np.clip(nx * inv_len * 0.5 + 0.5, 0.0, 1.0)
    rgba[:, :, 1] = np.clip(ny * inv_len * 0.5 + 0.5, 0.0, 1.0)
    rgba[:, :, 2] = np.clip(nz * inv_len * 0.5 + 0.5, 0.0, 1.0)
    return rgba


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


def apply_voxel_sculpt(obj, voxel_size=0.0036, smooth_iters=5, smooth_factor=0.50, target_tris=12500):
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


def assign_const_or_fn_weights(obj, weights_or_fn):
    if callable(weights_or_fn):
        for v in obj.data.vertices:
            wdict = weights_or_fn(v.co)
            total = sum(max(0.0, w) for w in wdict.values())
            if total <= 1e-8:
                continue
            for bname, w in wdict.items():
                if w <= 1e-6:
                    continue
                vg = obj.vertex_groups.get(bname) or obj.vertex_groups.new(name=bname)
                vg.add([v.index], w / total, "REPLACE")
    else:
        for bname, w in weights_or_fn.items():
            vg = obj.vertex_groups.get(bname) or obj.vertex_groups.new(name=bname)
            vg.add(range(len(obj.data.vertices)), w, "REPLACE")


# ==============================================================================
# 1. ORGANIC CHUNKY BABY TRICERATOPS BODY, SCALLOPED FRILL, HORNS & LEGS
# ==============================================================================
def build_trike_body():
    bm = bmesh.new()

    # ---- Chunky Rounded Baby Calf Barrel Torso & Arched Back ----
    add_sculpt_blob(bm, (0.0, 0.005, 0.168), (0.095, 0.125, 0.092), rot=(math.radians(-4), 0, 0), seg=24, rings=16)
    # Cozy rounded barrel belly
    add_sculpt_blob(bm, (0.0, -0.005, 0.132), (0.088, 0.112, 0.064), seg=22, rings=14)
    # Sturdy muscular shoulders & rounded rump
    add_sculpt_blob(bm, (0.0, -0.072, 0.166), (0.086, 0.072, 0.076), seg=20, rings=14)
    add_sculpt_blob(bm, (0.0, 0.078, 0.156), (0.084, 0.072, 0.074), seg=20, rings=14)
    # Soft arched dorsal back ridge
    add_sculpt_capsule(bm, (0.0, -0.068, 0.220), (0.0, 0.074, 0.205), 0.046, 0.044, scale_xy=(1.25, 0.85))

    # ---- Short Sturdy Counter-Balancing Baby Tail (Curving Softly Up at Tip!) ----
    tail_pts = [
        ((0.0, 0.112, 0.144), 0.056),
        ((0.0, 0.165, 0.124), 0.042),
        ((0.0, 0.218, 0.108), 0.029),
        ((0.0, 0.264, 0.102), 0.018),
        ((0.0, 0.300, 0.108), 0.009),
    ]
    for i in range(len(tail_pts) - 1):
        p0, r0 = tail_pts[i]
        p1, r1 = tail_pts[i + 1]
        add_sculpt_capsule(bm, p0, p1, r0, r1, seg=14, rings=6, scale_xy=(0.94, 1.05))

    # ---- Thick Cozy Neck Blending Seamlessly Into Wide Head & Frill ----
    add_sculpt_capsule(bm, (0.0, -0.092, 0.164), (0.0, -0.145, 0.172), 0.064, 0.056, scale_xy=(1.05, 0.98))
    add_sculpt_blob(bm, (0.0, -0.118, 0.132), (0.056, 0.050, 0.044), seg=16, rings=12)  # Cozy throat dewlap

    # ---- Expressive Rounded Baby Ceratopsian Skull, Snout & Cheek Flanges ----
    add_sculpt_blob(bm, (0.0, -0.178, 0.180), (0.064, 0.062, 0.058), seg=22, rings=14)
    # Chunky tapered snout
    add_sculpt_capsule(bm, (0.0, -0.192, 0.174), (0.0, -0.246, 0.165), 0.046, 0.030, scale_xy=(0.92, 0.95))
    # Cute rounded hooked upper parrot beak tip (distinctly curving slightly down over jaw!)
    add_sculpt_blob(bm, (0.0, -0.258, 0.156), (0.025, 0.022, 0.024), rot=(math.radians(22), 0, 0), seg=16, rings=12)
    add_sculpt_capsule(bm, (0.0, -0.256, 0.155), (0.0, -0.264, 0.138), 0.017, 0.007, scale_xy=(1.05, 0.80))

    # Cheekbones, orbital brow ridges & cute tiny epijugal cheek bumps (matches turnaround!)
    for s in (1.0, -1.0):
        # Rounded friendly cheek jowl
        add_sculpt_blob(bm, (s * 0.052, -0.186, 0.160), (0.028, 0.034, 0.024), seg=14, rings=10)
        # Sculpted supraorbital brow arch framing the glossy dark-amber eyes
        add_sculpt_capsule(bm, (s * 0.046, -0.174, 0.212), (s * 0.046, -0.208, 0.205), 0.015, 0.012)
        # Subtle cute tiny cheek hornlet nub (epijugal — just ~8 mm, matching turnaround!)
        add_sculpt_capsule(bm, (s * 0.068, -0.170, 0.148), (s * 0.077, -0.170, 0.142), 0.008, 0.0035, seg=10, rings=4)

    # ---- Wide Smooth Continuous Scalloped Head Frill (Heart/Fan Shield Matching Turnaround!) ----
    # Build a dense smooth fan of 19 overlapping structural ribs so there are ZERO gaps/notches,
    # then dot 9 cute small rounded golden-ivory epoccipital bumps cleanly along the rim!
    rad_x = 0.122
    rad_z = 0.132
    for i in range(19):
        frac = -0.64 + (i / 18.0) * 1.28
        ang = frac * math.pi
        fx = math.sin(ang) * rad_x
        fz = 0.194 + math.cos(ang) * rad_z
        fy = -0.144 + math.cos(ang) * 0.044 + (abs(math.sin(ang)) ** 1.5) * 0.014

        inner_x = fx * 0.42
        inner_z = 0.194 + math.cos(ang) * rad_z * 0.42
        inner_y = -0.158 + math.cos(ang) * 0.022
        add_sculpt_capsule(bm, (inner_x, inner_y, inner_z), (fx * 0.94, fy, fz - 0.006), 0.032, 0.020, seg=12, rings=4, scale_xy=(1.15, 0.72))

    # Smooth curved outer rim ring tying the entire fan edge into a clean rounded crest
    rim_pts = []
    for i in range(25):
        frac = -0.64 + (i / 24.0) * 1.28
        ang = frac * math.pi
        fx = math.sin(ang) * rad_x * 0.95
        fz = 0.194 + math.cos(ang) * rad_z * 0.95 - 0.006
        fy = -0.144 + math.cos(ang) * 0.044 + (abs(math.sin(ang)) ** 1.5) * 0.014
        rim_pts.append((fx, fy, fz))
    for i in range(len(rim_pts) - 1):
        add_sculpt_capsule(bm, rim_pts[i], rim_pts[i + 1], 0.017, 0.017, seg=10, rings=2)

    # 9 small cute rounded scalloped epoccipital rim bumps (protruding only ~10 mm!)
    for idx in range(9):
        frac = -0.58 + (idx / 8.0) * 1.16
        ang = frac * math.pi
        fx = math.sin(ang) * rad_x * 0.96
        fz = 0.194 + math.cos(ang) * rad_z * 0.96 - 0.005
        fy = -0.144 + math.cos(ang) * 0.044 + (abs(math.sin(ang)) ** 1.5) * 0.014
        out_dir = Vector((math.sin(ang), 0.22, math.cos(ang))).normalized()
        knob_base = Vector((fx, fy, fz))
        knob_tip = knob_base + out_dir * 0.011
        add_sculpt_capsule(bm, knob_base, knob_tip, 0.0125, 0.006, seg=10, rings=3)

    # Central curved dish reinforcement so the frill back & front are smoothly sculpted
    add_sculpt_blob(bm, (0.0, -0.132, 0.242), (0.098, 0.026, 0.090), rot=(math.radians(-26), 0, 0), seg=22, rings=14)
    add_sculpt_blob(bm, (0.0, -0.144, 0.212), (0.078, 0.030, 0.064), rot=(math.radians(-20), 0, 0), seg=18, rings=12)

    # ---- Three Cute Stubby Upward-Curving Baby Horns (Matching Turnaround Proportions!) ----
    for s in (1.0, -1.0):
        add_sculpt_capsule(
            bm,
            (s * 0.042, -0.180, 0.218),
            (s * 0.053, -0.214, 0.250),
            0.0175,
            0.0105,
            seg=12,
            rings=5,
        )
        add_sculpt_capsule(
            bm,
            (s * 0.053, -0.214, 0.250),
            (s * 0.060, -0.238, 0.270),
            0.0105,
            0.0046,
            seg=12,
            rings=5,
        )
    # One cute stubby conical nasal horn on the snout
    add_sculpt_capsule(
        bm,
        (0.0, -0.236, 0.187),
        (0.0, -0.258, 0.210),
        0.0135,
        0.0052,
        seg=12,
        rings=5,
    )

    # ---- 4 Sturdy Pillar-Like Baby Quadruped Legs (Planted Flush at Z = 0.0!) ----
    for s in (1.0, -1.0):
        # Front leg (slightly splayed sturdy shoulders, cute chunky ankles & flat-planted foot pad)
        add_sculpt_blob(bm, (s * 0.068, -0.084, 0.132), (0.038, 0.042, 0.046), seg=16, rings=12)
        add_sculpt_capsule(bm, (s * 0.068, -0.086, 0.132), (s * 0.072, -0.078, 0.068), 0.035, 0.028)
        add_sculpt_capsule(bm, (s * 0.072, -0.078, 0.068), (s * 0.070, -0.095, 0.024), 0.028, 0.026)
        add_sculpt_blob(bm, (s * 0.070, -0.102, 0.020), (0.030, 0.036, 0.020), seg=16, rings=10)

        # Hind leg (thick cozy thigh & sturdy ankle pad)
        add_sculpt_blob(bm, (s * 0.068, 0.070, 0.142), (0.042, 0.050, 0.054), seg=16, rings=12)
        add_sculpt_capsule(bm, (s * 0.068, 0.068, 0.140), (s * 0.072, 0.056, 0.072), 0.040, 0.030)
        add_sculpt_capsule(bm, (s * 0.072, 0.056, 0.072), (s * 0.070, 0.074, 0.024), 0.030, 0.027)
        add_sculpt_blob(bm, (s * 0.070, 0.062, 0.020), (0.032, 0.038, 0.020), seg=16, rings=10)

    body_obj = create_mesh_object("trike_body", bm)

    # Flatten foot soles cleanly at Z = 0.000 before voxel remesh so all 4 feet stand rock-solid on AR floors!
    for v in body_obj.data.vertices:
        if v.co.z < 0.002:
            v.co.z = 0.002
    body_obj.data.update()

    apply_voxel_sculpt(body_obj, voxel_size=0.0040, smooth_iters=5, smooth_factor=0.48, target_tris=12600)

    # Carve gentle eye sockets & clean flat sole bottom post-remesh
    me = body_obj.data
    for v in me.vertices:
        if v.co.z < 0.001:
            v.co.z = 0.001
        for s in (1.0, -1.0):
            eye_c = Vector((s * 0.050, -0.194, 0.190))
            d = (v.co - eye_c).length
            if d < 0.0195:
                push = (0.0195 - d) * 0.45
                v.co.x -= s * push * 0.72
                v.co.y += push * 0.45
        # Subtle recessed nostrils on snout sides
        for s in (1.0, -1.0):
            nos = Vector((s * 0.023, -0.240, 0.172))
            dn = (v.co - nos).length
            if dn < 0.0075:
                v.co.x -= s * (0.0075 - dn) * 0.48
    me.update()
    return body_obj


def build_trike_jaw():
    """Articulated lower parrot-like baby beak & chin matching the smiling turnaround silhouette."""
    bm = bmesh.new()
    add_sculpt_capsule(bm, (0.0, -0.178, 0.146), (0.0, -0.236, 0.140), 0.034, 0.022, scale_xy=(1.04, 0.72))
    add_sculpt_blob(bm, (0.0, -0.244, 0.140), (0.019, 0.016, 0.013), seg=14, rings=10)
    jaw_obj = create_mesh_object("trike_jaw", bm)
    apply_voxel_sculpt(jaw_obj, voxel_size=0.0032, smooth_iters=4, smooth_factor=0.46, target_tris=1400)
    return jaw_obj


# ==============================================================================
# 2. COZY SEMI-REALISTIC SUNSET TERRACOTTA PBR BAKER (BaseColor + Normal + Roughness)
# ==============================================================================
def eval_trike_body_pbr(px, py, pz, nx, ny, nz):
    """
    Cozy Semi-Realistic Sunset Terracotta palette matching assets/concept/trike_baby_turnaround.png:
    - Warm Sunset Terracotta hide (#C8643E .. #DC7A50) with soft cinnamon-ochre spots on frill & back
    - Warm Buttercream belly, chest, chin & tail underside (#EEDAB0)
    - Golden-ochre scalloped frill epoccipital rim knobs (#E5B85B)
    - Softly ridged cream-ivory keratin brow horns, nose horn, cheek hornlets & baby parrot beak (#E7D4AF)
    - Rich handcrafted pebbled ceratopsian skin grain baked into Normal & Roughness maps!
    """
    ax = np.abs(px)
    n3 = fbm_3d(px, py, pz)

    # ---- Regional Masks ----
    # 1. Three Keratin Horns (2 brow horns + 1 nasal horn)
    # Brow horns emerge around (ax=0.042, y=-0.180, z=0.218) -> (0.060, -0.238, 0.270)
    brow_t = smoothstep_np(0.220, 0.234, pz) * smoothstep_np(-0.188, -0.204, py) * smoothstep_np(0.032, 0.044, ax)
    # Nasal horn sits around (ax<0.020, y<-0.232, z>0.192)
    nose_horn = (
        (1.0 - smoothstep_np(0.014, 0.022, ax))
        * smoothstep_np(-0.230, -0.242, py)
        * smoothstep_np(0.188, 0.198, pz)
    )
    # Tiny epijugal cheek hornlets ONLY on the ~8 mm cheek nub at (ax~0.077, y~-0.170, z~0.142)
    cheek_horn = (
        smoothstep_np(0.072, 0.078, ax)
        * (1.0 - smoothstep_np(0.008, 0.015, np.abs(py + 0.170)))
        * (1.0 - smoothstep_np(0.007, 0.013, np.abs(pz - 0.142)))
    )
    horn_mask = np.clip(np.maximum(np.maximum(brow_t, nose_horn), cheek_horn), 0.0, 1.0)

    # 2. Smiling Parrot-Like Keratin Beak (front tip of snout & lower beak tip)
    beak_mask = (
        smoothstep_np(-0.238, -0.250, py)
        * (1.0 - smoothstep_np(0.174, 0.186, pz))
        * (1.0 - horn_mask)
    )

    # 3. Wide Curved Scalloped Frill & Golden Rim Knobs
    frill_radial = np.sqrt((ax / 0.124) ** 2 + ((pz - 0.194) / 0.136) ** 2)
    frill_zone = (
        smoothstep_np(-0.085, -0.112, py)
        * (1.0 - smoothstep_np(-0.156, -0.175, py))
        * smoothstep_np(0.145, 0.172, pz)
        * smoothstep_np(0.50, 0.68, frill_radial)
        * (1.0 - horn_mask)
    )
    frill_rim_mask = frill_zone * smoothstep_np(0.86, 0.99, frill_radial)

    # 4. Warm Buttercream Belly, Chest, Throat & Tail Underside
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
        * (1.0 - smoothstep_np(0.148, 0.166, pz))
        * (1.0 - smoothstep_np(0.042, 0.060, ax))
        * (1.0 - beak_mask)
    )
    cream_mask = np.clip(np.maximum(np.maximum(belly_under, chest_front), chin_cream), 0.0, 1.0)

    # ---- Base Sunset Terracotta Hide ----
    r = 0.80 + 0.055 * n3
    g = 0.42 + 0.042 * n3
    b = 0.26 + 0.028 * n3

    # Subtle warm sunset-gold highlight across dorsal back, frill center & tail tip!
    dorsal_warm = smoothstep_np(0.35, 0.88, nz) * (1.0 - cream_mask) * (1.0 - horn_mask)
    r = np.clip(r + dorsal_warm * 0.07, 0.0, 1.0)
    g = np.clip(g + dorsal_warm * 0.08, 0.0, 1.0)
    b = np.clip(b + dorsal_warm * 0.02, 0.0, 1.0)

    # Warm golden tail tip matching turnaround!
    tail_tip = smoothstep_np(0.245, 0.295, py) * (1.0 - cream_mask * 0.5)
    r = r * (1.0 - tail_tip * 0.55) + 0.88 * (tail_tip * 0.55)
    g = g * (1.0 - tail_tip * 0.55) + 0.66 * (tail_tip * 0.55)
    b = b * (1.0 - tail_tip * 0.55) + 0.30 * (tail_tip * 0.55)

    # ---- Cinnamon-Ochre Leopard/Pebble Spots on Frill Face & Dorsal Back! ----
    spot_wave_back = np.sin(py * 52.0 + n3 * 1.4) * np.cos(ax * 62.0 - py * 14.0)
    back_spots = (
        smoothstep_np(0.36, 0.72, spot_wave_back + 0.22 * n3)
        * smoothstep_np(0.165, 0.198, pz)
        * smoothstep_np(-0.085, -0.050, py)
        * (1.0 - smoothstep_np(0.180, 0.240, py))
        * (1.0 - smoothstep_np(0.062, 0.085, ax))
    )

    spot_wave_frill = np.sin(ax * 58.0 + pz * 42.0 + n3 * 1.1) * np.cos(ax * 38.0 - pz * 58.0)
    frill_spots = (
        smoothstep_np(0.30, 0.68, spot_wave_frill + 0.18 * n3)
        * frill_zone
        * (1.0 - frill_rim_mask)
        * smoothstep_np(-0.10, -0.55, ny)  # Prominent on front face of frill!
    )
    spots = np.clip(np.maximum(back_spots * 0.78, frill_spots * 0.92), 0.0, 1.0)
    r = r * (1.0 - spots) + 0.58 * spots
    g = g * (1.0 - spots) + 0.25 * spots
    b = b * (1.0 - spots) + 0.14 * spots

    # Rosy warm blush on baby cheeks beneath eyes
    cheek_blush = np.exp(-(((ax - 0.048) / 0.022) ** 2 + ((py + 0.196) / 0.022) ** 2 + ((pz - 0.168) / 0.018) ** 2))
    r = r * (1.0 - cheek_blush * 0.24) + 0.92 * (cheek_blush * 0.24)
    g = g * (1.0 - cheek_blush * 0.24) + 0.42 * (cheek_blush * 0.24)
    b = b * (1.0 - cheek_blush * 0.24) + 0.34 * (cheek_blush * 0.24)

    # ---- Golden-Cream Scalloped Frill Border Knobs ----
    r = r * (1.0 - frill_rim_mask) + (0.91 + 0.03 * n3) * frill_rim_mask
    g = g * (1.0 - frill_rim_mask) + (0.74 + 0.03 * n3) * frill_rim_mask
    b = b * (1.0 - frill_rim_mask) + (0.40 + 0.02 * n3) * frill_rim_mask

    # ---- Buttercream Belly, Chest & Throat Countershading ----
    r = r * (1.0 - cream_mask) + (0.92 + 0.03 * n3) * cream_mask
    g = g * (1.0 - cream_mask) + (0.83 + 0.03 * n3) * cream_mask
    b = b * (1.0 - cream_mask) + (0.64 + 0.02 * n3) * cream_mask

    # ---- Softly Ridged Cream-Ivory Keratin Horns ----
    horn_rings = 0.5 + 0.5 * np.sin((pz * 240.0 - py * 180.0) + n3 * 1.4)
    horn_base_shade = smoothstep_np(0.220, 0.265, pz)
    hr = (0.78 + 0.14 * horn_base_shade) + 0.035 * horn_rings
    hg = (0.70 + 0.16 * horn_base_shade) + 0.030 * horn_rings
    hb = (0.52 + 0.18 * horn_base_shade) + 0.025 * horn_rings
    r = r * (1.0 - horn_mask) + np.clip(hr, 0.0, 1.0) * horn_mask
    g = g * (1.0 - horn_mask) + np.clip(hg, 0.0, 1.0) * horn_mask
    b = b * (1.0 - horn_mask) + np.clip(hb, 0.0, 1.0) * horn_mask

    # ---- Warm Sandstone-Keratin Baby Parrot Beak ----
    beak_grain = 0.5 + 0.5 * np.sin(pz * 360.0 + ax * 280.0 + n3 * 1.5)
    br = 0.80 + 0.04 * beak_grain + 0.03 * n3
    bg = 0.68 + 0.035 * beak_grain + 0.025 * n3
    bb = 0.48 + 0.025 * beak_grain + 0.02 * n3
    r = r * (1.0 - beak_mask) + np.clip(br, 0.0, 1.0) * beak_mask
    g = g * (1.0 - beak_mask) + np.clip(bg, 0.0, 1.0) * beak_mask
    b = b * (1.0 - beak_mask) + np.clip(bb, 0.0, 1.0) * beak_mask

    # Subtle dark nostril recess & warm eye socket rim
    nostril_ao = np.exp(-(((ax - 0.023) / 0.0065) ** 2 + ((py + 0.240) / 0.0075) ** 2 + ((pz - 0.172) / 0.0065) ** 2))
    eye_ao = np.exp(-(((ax - 0.049) / 0.017) ** 2 + ((py + 0.194) / 0.017) ** 2 + ((pz - 0.190) / 0.017) ** 2))
    r *= (1.0 - nostril_ao * 0.62 - eye_ao * 0.24)
    g *= (1.0 - nostril_ao * 0.65 - eye_ao * 0.28)
    b *= (1.0 - nostril_ao * 0.65 - eye_ao * 0.30)

    # Subtle cozy earthen grounding gradient at very bottom of sturdy paws
    paw_ground = (1.0 - smoothstep_np(0.008, 0.038, pz)) * 0.16
    r *= (1.0 - paw_ground)
    g *= (1.0 - paw_ground * 1.1)
    b *= (1.0 - paw_ground * 1.15)

    # ---- Tactile Handcrafted Pebbled Ceratopsian Skin Grain (Cozy Semi-Realistic Key!) ----
    # Organic multi-angle pebbles — softer micro-relief so it feels cozy handcrafted clay-leather!
    body_pebbles = voronoi_scale_field(py + px * 0.45, pz + ax * 0.35, freq=82.0)
    frill_pebbles = voronoi_scale_field(px * 0.95, pz * 0.95 + py * 0.3, freq=74.0)
    belly_pebbles = voronoi_scale_field(px * 1.2, py * 1.2, freq=108.0)

    pebble_val = (
        body_pebbles * (1.0 - frill_zone) * (1.0 - cream_mask)
        + frill_pebbles * frill_zone
        + belly_pebbles * cream_mask
    )
    skin_area = np.clip(1.0 - np.maximum(horn_mask, beak_mask), 0.0, 1.0)
    crevice_ao = 1.0 - (1.0 - pebble_val) * skin_area * 0.12
    r *= crevice_ao
    g *= crevice_ao
    b *= crevice_ao

    # Micro-relief heightfield for tangent normal map
    height = (
        pebble_val * skin_area * 0.62
        + horn_rings * horn_mask * 0.38
        + beak_grain * beak_mask * 0.18
    )

    # Warm satin-matte semi-realistic roughness (soft ceramic/leathery skin + semi-gloss keratin horns!)
    rough = (
        0.64 * skin_area
        + 0.36 * horn_mask
        + 0.42 * beak_mask
        + 0.05 * (1.0 - pebble_val) * skin_area
        + 0.04 * n3
    )

    return (
        np.clip(r, 0.0, 1.0),
        np.clip(g, 0.0, 1.0),
        np.clip(b, 0.0, 1.0),
        np.clip(height, 0.0, 1.0),
        np.clip(rough, 0.30, 0.85),
    )


def unwrap_and_bake_body_pbr(skin_objs, tex_size=1536):
    bpy.ops.object.select_all(action="DESELECT")
    for o in skin_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = skin_objs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0.024)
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

    r, g, b, height_full, rough_full = eval_trike_body_pbr(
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
    color_rgba[unpainted, 0] = srgb_to_linear(0.78)
    color_rgba[unpainted, 1] = srgb_to_linear(0.42)
    color_rgba[unpainted, 2] = srgb_to_linear(0.26)
    height_full[unpainted] = 0.5
    rough_full[unpainted] = 0.64

    cur_mask = mask_buf.copy()
    for _ in range(3):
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

    n_size = 768
    nf = tex_size // n_size
    height_n = height_full.reshape(n_size, nf, n_size, nf).mean(axis=(1, 3))
    nrm_rgba = height_to_tangent_normal_rgb(height_n, strength=1.10)

    r_size = 512
    rf = tex_size // r_size
    rough_small = rough_full.reshape(r_size, rf, r_size, rf).mean(axis=(1, 3))
    rgh_rgba = np.ones((r_size, r_size, 4), dtype=np.float32)
    rgh_rgba[:, :, 0] = rough_small
    rgh_rgba[:, :, 1] = rough_small
    rgh_rgba[:, :, 2] = rough_small

    col_img = bpy.data.images.new("trike_body_basecolor", width=tex_size, height=tex_size, alpha=True)
    col_img.pixels.foreach_set(color_rgba.ravel())
    col_img.pack()

    nrm_img = bpy.data.images.new("trike_body_normal", width=n_size, height=n_size, alpha=False)
    nrm_img.colorspace_settings.name = "Non-Color"
    nrm_img.pixels.foreach_set(nrm_rgba.ravel())
    nrm_img.pack()

    rgh_img = bpy.data.images.new("trike_body_roughness", width=r_size, height=r_size, alpha=False)
    rgh_img.colorspace_settings.name = "Non-Color"
    rgh_img.pixels.foreach_set(rgh_rgba.ravel())
    rgh_img.pack()

    mat = bpy.data.materials.new("mat_trike_body")
    mat.diffuse_color = hex_rgba("#C8643E")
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
    nrm_map.inputs["Strength"].default_value = 0.32
    nt.links.new(nrm_tex.outputs["Color"], nrm_map.inputs["Color"])
    nt.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])

    for o in skin_objs:
        o.data.materials.clear()
        o.data.materials.append(mat)
    return mat


# ==============================================================================
# 3. SOULFUL WARM DARK-AMBER EYES, HOLLOW EYELIDS, IVORY TOENAILS & TONGUE
# ==============================================================================
def create_cozy_amber_eye_material(tex_size=512):
    """512x512 soulful glossy warm dark-amber baby calf eye with crisp painted catchlights!"""
    ys, xs = np.mgrid[0:tex_size, 0:tex_size].astype(np.float32)
    u = xs / (tex_size - 1)
    v = ys / (tex_size - 1)

    dx = (u - 0.5) * 2.0
    dy = (v - 0.5) * 2.0
    r_dist = np.sqrt(dx * dx + dy * dy)
    ang = np.arctan2(dy, dx)

    # Warm soft sclera rim + large soulful dark-amber baby calf iris (matches turnaround!)
    col_r = np.full((tex_size, tex_size), 0.72, dtype=np.float32)
    col_g = np.full((tex_size, tex_size), 0.56, dtype=np.float32)
    col_b = np.full((tex_size, tex_size), 0.44, dtype=np.float32)

    # Rich chestnut-honey iris filling most of the visible eye
    fibers = 0.5 + 0.5 * np.sin(ang * 34.0 + np.sin(ang * 11.0) * 1.1 + r_dist * 10.0)
    iris_mask = r_dist < 0.86
    t_r = np.clip(r_dist / 0.86, 0.0, 1.0)

    ir_r = (0.76 - 0.34 * t_r) * (0.85 + 0.18 * fibers)
    ir_g = (0.44 - 0.24 * t_r) * (0.84 + 0.18 * fibers)
    ir_b = (0.14 - 0.08 * t_r) * (0.82 + 0.15 * fibers)

    # Lower warm honey crescent glow (gives adorable puppy-calf warmth!)
    lower_glow = np.clip(-dy * 0.85, 0.0, 1.0) * (1.0 - t_r * 0.45) * 0.34
    ir_r = np.clip(ir_r + lower_glow * 0.95, 0.0, 1.0)
    ir_g = np.clip(ir_g + lower_glow * 0.72, 0.0, 1.0)
    ir_b = np.clip(ir_b + lower_glow * 0.22, 0.0, 1.0)

    limbal = smoothstep_np(0.66, 0.85, r_dist)
    ir_r = ir_r * (1.0 - limbal * 0.86) + 0.06 * (limbal * 0.86)
    ir_g = ir_g * (1.0 - limbal * 0.86) + 0.03 * (limbal * 0.86)
    ir_b = ir_b * (1.0 - limbal * 0.86) + 0.02 * (limbal * 0.86)

    col_r = np.where(iris_mask, ir_r, col_r)
    col_g = np.where(iris_mask, ir_g, col_g)
    col_b = np.where(iris_mask, ir_b, col_b)

    # Large expressive baby pupil
    pupil_mask = smoothstep_np(0.48, 0.42, r_dist)
    col_r = col_r * (1.0 - pupil_mask) + 0.035 * pupil_mask
    col_g = col_g * (1.0 - pupil_mask) + 0.025 * pupil_mask
    col_b = col_b * (1.0 - pupil_mask) + 0.020 * pupil_mask

    # Crisp painted dual studio catchlights (Pixar-cozy sparkle!)
    hl1 = np.exp(-(((dx - 0.22) / 0.15) ** 2 + ((dy - 0.25) / 0.14) ** 2))
    hl2 = np.exp(-(((dx + 0.20) / 0.075) ** 2 + ((dy + 0.22) / 0.075) ** 2)) * 0.72
    hl = np.clip(hl1 + hl2, 0.0, 1.0)
    col_r = np.clip(col_r + hl * 0.96, 0.0, 1.0)
    col_g = np.clip(col_g + hl * 0.95, 0.0, 1.0)
    col_b = np.clip(col_b + hl * 0.92, 0.0, 1.0)

    rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    rgba[:, :, 0] = arr_srgb_to_lin(col_r)
    rgba[:, :, 1] = arr_srgb_to_lin(col_g)
    rgba[:, :, 2] = arr_srgb_to_lin(col_b)

    img = bpy.data.images.new("trike_eye_tex", width=tex_size, height=tex_size, alpha=True)
    img.pixels.foreach_set(rgba.ravel())
    img.pack()

    mat = bpy.data.materials.new("mat_trike_eye")
    mat.diffuse_color = hex_rgba("#5A3214")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.14
    tex_node = nt.nodes.new("ShaderNodeTexImage")
    tex_node.image = img
    nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def build_eyes_eyelids_nails_and_tongue(mat_eye, mat_eyelid, mat_nail, mat_tongue):
    out = []
    eye_rad = 0.0155

    # 1. Expressive Eyes + Hollow Upper Eyelid Caps (per LEARNINGS.md: zero interior disc!)
    for side, s in [("L", 1.0), ("R", -1.0)]:
        center = Vector((s * 0.050, -0.194, 0.190))
        look_dir = Vector((s * 0.56, -0.82, 0.04)).normalized()
        up_dir = Vector((0.0, 0.0, 1.0))
        right_dir = look_dir.cross(up_dir).normalized()
        true_up = right_dir.cross(look_dir).normalized()

        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=14, radius=eye_rad)
        for v in bm.verts:
            v.co += center
        uv_layer = bm.loops.layers.uv.new("UVMap")
        for f in bm.faces:
            for lp in f.loops:
                rel = (lp.vert.co - center) / eye_rad
                fwd = rel.dot(look_dir)
                if fwd > 0.0:
                    u = 0.5 + rel.dot(right_dir) * 0.56
                    v = 0.5 + rel.dot(true_up) * 0.56
                else:
                    u, v = 0.04, 0.04
                lp[uv_layer].uv = (max(0.01, min(0.99, u)), max(0.01, min(0.99, v)))
        eye_obj = create_mesh_object(f"trike_eye_{side}", bm)
        for p in eye_obj.data.polygons:
            p.use_smooth = True
        eye_obj.data.materials.append(mat_eye)
        assign_const_or_fn_weights(eye_obj, {f"eye_{side}": 1.0})
        out.append(eye_obj)

        bm_lid = bmesh.new()
        bmesh.ops.create_uvsphere(bm_lid, u_segments=18, v_segments=10, radius=eye_rad + 0.0018)
        del_verts = [v for v in bm_lid.verts if v.co.z < 0.0028 or v.co.y > 0.0040]
        bmesh.ops.delete(bm_lid, geom=del_verts, context="VERTS")
        tilt_m = Euler((math.radians(-58), 0.0, 0.0), "XYZ").to_matrix()
        for v in bm_lid.verts:
            v.co = (tilt_m @ v.co) + center
        lid_obj = create_mesh_object(f"trike_eyelid_{side}", bm_lid)
        for p in lid_obj.data.polygons:
            p.use_smooth = True
        lid_obj.data.materials.append(mat_eyelid)
        assign_const_or_fn_weights(lid_obj, {f"eyelid_{side}": 1.0})
        out.append(lid_obj)

    # 2. Cute Rounded Warm-Ivory Hoof/Toenails on all 4 Feet (3 cozy nails per foot!)
    for side, s in [("L", 1.0), ("R", -1.0)]:
        # Front foot nails
        bm_fn = bmesh.new()
        for ox, oy in ((-0.014, -0.026), (0.0, -0.030), (0.014, -0.026)):
            add_sculpt_blob(
                bm_fn,
                (s * 0.070 + ox, -0.102 + oy, 0.008),
                (0.0068, 0.0080, 0.0072),
                seg=10,
                rings=6,
            )
        fn_obj = create_mesh_object(f"trike_front_nails_{side}", bm_fn)
        for p in fn_obj.data.polygons:
            p.use_smooth = True
        fn_obj.data.materials.append(mat_nail)
        assign_const_or_fn_weights(fn_obj, {f"front_foot_{side}": 1.0})
        out.append(fn_obj)

        # Hind foot nails
        bm_hn = bmesh.new()
        for ox, oy in ((-0.015, -0.027), (0.0, -0.031), (0.015, -0.027)):
            add_sculpt_blob(
                bm_hn,
                (s * 0.070 + ox, 0.062 + oy, 0.008),
                (0.0072, 0.0085, 0.0072),
                seg=10,
                rings=6,
            )
        hn_obj = create_mesh_object(f"trike_hind_nails_{side}", bm_hn)
        for p in hn_obj.data.polygons:
            p.use_smooth = True
        hn_obj.data.materials.append(mat_nail)
        assign_const_or_fn_weights(hn_obj, {f"foot_{side}": 1.0})
        out.append(hn_obj)

    # 3. Cozy Soft Pink Tongue Tucked Inside Articulated Lower Beak
    bm_t = bmesh.new()
    add_sculpt_capsule(
        bm_t,
        (0.0, -0.188, 0.148),
        (0.0, -0.228, 0.144),
        0.013,
        0.008,
        seg=10,
        rings=4,
        scale_xy=(1.2, 0.55),
        cap_seg=6,
        cap_rings=4,
    )
    tongue_obj = create_mesh_object("trike_tongue", bm_t)
    for p in tongue_obj.data.polygons:
        p.use_smooth = True
    tongue_obj.data.materials.append(mat_tongue)
    assign_const_or_fn_weights(tongue_obj, {"jaw": 1.0})
    out.append(tongue_obj)

    return out


# ==============================================================================
# 4. RIGID SKULL/FRILL/HORNS + SMOOTH QUADRUPED SKINNING
# ==============================================================================
def skin_trike_body(body_obj):
    def body_weight_fn(co: Vector):
        x, y, z = co.x, co.y, co.z
        side = "L" if x >= 0 else "R"
        ax = abs(x)

        # 1. ENTIRE SKULL, SCALLOPED FRILL, CHEEK HORNLETS & ALL 3 HORNS -> 100% rigid "head"
        # (never stretches frill lobes or cheek bumps when head nods/tilts!)
        if y < -0.140 and z > 0.108:
            return {"head": 1.0}
        if y < -0.116 and z > 0.120 and (ax > 0.062 or z > 0.165):
            return {"head": 1.0}
        # Tall swept upper frill extends back toward y = -0.070 above z = 0.205
        if z > 0.205 and y < -0.068:
            return {"head": 1.0}

        # 2. Front legs (y in [-0.155, -0.032], z < 0.140, ax > 0.032 or z < 0.088)
        if y < -0.025 and y > -0.155 and z < 0.140 and (ax > 0.034 or z < 0.088):
            w_ffoot = 1.0 - smoothstep_scalar(0.018, 0.036, z)
            w_flow = smoothstep_scalar(0.018, 0.036, z) * (1.0 - smoothstep_scalar(0.064, 0.084, z))
            w_fup = smoothstep_scalar(0.064, 0.084, z) * (1.0 - smoothstep_scalar(0.118, 0.140, z))
            w_chest = smoothstep_scalar(0.118, 0.140, z)
            return {
                f"front_foot_{side}": w_ffoot,
                f"front_lower_{side}": w_flow,
                f"front_upper_{side}": w_fup,
                "chest": w_chest,
            }

        # 3. Hind legs (y in [0.015, 0.125], z < 0.145, ax > 0.034 or z < 0.090)
        if y > 0.015 and y < 0.130 and z < 0.148 and (ax > 0.034 or z < 0.092):
            w_foot = 1.0 - smoothstep_scalar(0.018, 0.036, z)
            w_shin = smoothstep_scalar(0.018, 0.036, z) * (1.0 - smoothstep_scalar(0.066, 0.088, z))
            w_thigh = smoothstep_scalar(0.066, 0.088, z) * (1.0 - smoothstep_scalar(0.122, 0.146, z))
            w_hips = smoothstep_scalar(0.122, 0.146, z)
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

        # 5. Core Quadruped Spine & Neck Chain (along Y from rump +0.105 to head -0.145)
        w_hips = smoothstep_scalar(0.005, 0.055, y)
        w_spine = (1.0 - smoothstep_scalar(0.005, 0.055, y)) * smoothstep_scalar(-0.062, -0.018, y)
        w_chest = (1.0 - smoothstep_scalar(-0.062, -0.018, y)) * smoothstep_scalar(-0.108, -0.072, y)
        w_neck = (1.0 - smoothstep_scalar(-0.108, -0.072, y)) * smoothstep_scalar(-0.145, -0.115, y)
        w_head = 1.0 - smoothstep_scalar(-0.145, -0.115, y)
        return {"hips": w_hips, "spine": w_spine, "chest": w_chest, "neck": w_neck, "head": w_head}

    assign_const_or_fn_weights(body_obj, body_weight_fn)
    bpy.ops.object.select_all(action="DESELECT")
    body_obj.select_set(True)
    bpy.context.view_layer.objects.active = body_obj
    bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
    bpy.ops.object.vertex_group_smooth(group_select_mode="ALL", factor=0.42, repeat=3)
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    bpy.ops.object.mode_set(mode="OBJECT")


# ==============================================================================
# 5. STUDIO EEVEE BEAUTY PREVIEW, VALIDATION & GLB EXPORT
# ==============================================================================
def render_eevee_studio_shot(filepath: str, cam_pos: Vector, target: Vector, lens: float = 60.0):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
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

    print("=== trike_baby.glb COZY SEMI-REALISTIC Validation ===")
    print(f"Triangles: {tri_count} (budget <= 20,000)")
    print(f"Materials: {len(trike_mesh.data.materials)} ({', '.join(m.name for m in trike_mesh.data.materials)})")
    print(f"Height  Z: {min_z:.4f}m .. {max_z:.4f}m (total {max_z - min_z:.4f}m)")
    print(f"Width   X: {min_x:.4f}m .. {max_x:.4f}m (frill span {max_x - min_x:.4f}m)")
    print(f"Length  Y: {min_y:.4f}m (beak, -Y) .. {max_y:.4f}m (tail, +Y)")
    print(f"Bones ({len(bone_names)}): {', '.join(bone_names)}")
    print(f"NLA Clips ({len(nla_names)}): {', '.join(nla_names)}")
    assert abs(min_z) < 0.002, f"Feet not at Z=0: {min_z}"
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

    body_obj = build_trike_body()
    jaw_obj = build_trike_jaw()
    unwrap_and_bake_body_pbr([body_obj, jaw_obj], tex_size=1536)

    skin_trike_body(body_obj)
    assign_const_or_fn_weights(jaw_obj, {"jaw": 1.0})

    mat_eye = create_cozy_amber_eye_material(tex_size=512)
    mat_eyelid = make_flat_material("mat_trike_eyelid", "#B25634", roughness=0.60)
    mat_nail = make_flat_material("mat_trike_nails", "#E8D5B0", roughness=0.38)
    mat_tongue = make_flat_material("mat_trike_tongue", "#D97570", roughness=0.40)

    detail_objs = build_eyes_eyelids_nails_and_tongue(mat_eye, mat_eyelid, mat_nail, mat_tongue)

    all_parts = [body_obj, jaw_obj] + detail_objs
    bpy.ops.object.select_all(action="DESELECT")
    for p in all_parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = body_obj
    bpy.ops.object.join()
    trike_mesh = bpy.context.view_layer.objects.active
    trike_mesh.name = "trike_baby_mesh"
    trike_mesh.data.name = "trike_baby_mesh_data"

    # Seat feet cleanly at Z = 0.000
    min_z = min(v.co.z for v in trike_mesh.data.vertices)
    if abs(min_z) > 1e-6:
        for v in trike_mesh.data.vertices:
            v.co.z -= min_z
        trike_mesh.data.update()

    arm_obj = build_armature()
    trike_mesh.parent = arm_obj
    mod = trike_mesh.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj

    build_all_trike_animations(arm_obj)
    validate_and_report(trike_mesh, arm_obj)

    export_glb(OUT_GLB)
    print(f"Exported Cozy Semi-Realistic GLB: {OUT_GLB}")

    # Reset all pose bones cleanly before EACH preview render (LEARNINGS.md guardrail!)
    def reset_arm_pose():
        for pb in arm_obj.pose.bones:
            pb.location = (0.0, 0.0, 0.0)
            pb.rotation_euler = (0.0, 0.0, 0.0)
            pb.scale = (1.0, 1.0, 1.0)

    # Verify jaw +X opens DOWNWARD and head +X pitches DOWNWARD (LEARNINGS.md guardrail!)
    for trk in arm_obj.animation_data.nla_tracks:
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

    # A. Clean Neutral 3/4 Beauty Render (all NLA muted)
    reset_arm_pose()
    bpy.context.view_layer.update()
    render_eevee_studio_shot(
        OUT_PREVIEW_REST,
        cam_pos=Vector((0.52, -0.68, 0.30)),
        target=Vector((0.0, -0.02, 0.165)),
        lens=60.0,
    )

    # B. Play-Spar Pawing Pose (spar_paw frame 7)
    reset_arm_pose()
    for trk in arm_obj.animation_data.nla_tracks:
        trk.mute = trk.name != "spar_paw"
    bpy.context.scene.frame_set(7)
    bpy.context.view_layer.update()
    render_eevee_studio_shot(
        OUT_PREVIEW_SPAR,
        cam_pos=Vector((0.46, -0.64, 0.28)),
        target=Vector((0.0, -0.05, 0.165)),
        lens=60.0,
    )

    # C. Mid-Roar / Open Beak Verify Render (trick_rawr frame 16)
    reset_arm_pose()
    for trk in arm_obj.animation_data.nla_tracks:
        trk.mute = trk.name != "trick_rawr"
    bpy.context.scene.frame_set(16)
    bpy.context.view_layer.update()
    render_eevee_studio_shot(
        OUT_PREVIEW_ROAR,
        cam_pos=Vector((0.36, -0.58, 0.25)),
        target=Vector((0.0, -0.10, 0.175)),
        lens=65.0,
    )


if __name__ == "__main__":
    main()
