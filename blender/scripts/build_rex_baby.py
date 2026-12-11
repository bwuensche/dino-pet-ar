"""
Studio Pixar Polish — Seamless Lagoon Teal Baby T-Rex (rex_baby)
High-to-Low Cycles PBR Baked Clay Sculpt, Swept Feather Tuft, Eye-Aligned Eyelids,
Zero-Detach Claws & 3-Morph Rig (.glb).
Compliant with docs/ASSET_PIPELINE.md and .agents/skills/studio-3d-asset-workflow/SKILL.md
(Three.js WebXR + Meta Quest 3 + Godot 4 OpenXR compatible).

Run via:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/scripts/build_rex_baby.py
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
from rex_animations import (  # noqa: E402
    EYE_CENTER_L,
    EYE_CENTER_R,
    EYE_LOOK_L,
    EYE_LOOK_R,
    REQUIRED_CLIPS,
    REQUIRED_SOCKETS,
    build_all_v1_animations,
    build_armature,
)

REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_GLB = os.path.join(REPO_ROOT, "public", "assets", "models", "rex_baby.glb")
OUT_PREVIEW = os.path.join(REPO_ROOT, "blender", "work", "rex_baby_hero_preview.png")
OUT_ROAR_PREVIEW = os.path.join(REPO_ROOT, "blender", "work", "rex_baby_roar_preview.png")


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


def make_flat_material(name: str, color_hex: str, roughness: float = 0.55, metallic: float = 0.0):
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


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    if edge1 == edge0:
        return 0.0
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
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
    for i in range(rings + 1):
        t = i / rings
        center = a.lerp(b, t)
        rad = r0 * (1.0 - t) + r1 * t
        ring = []
        for j in range(seg):
            ang = (j / seg) * 2.0 * math.pi
            pt = center + (x_dir * math.cos(ang) + y_dir * math.sin(ang)) * rad
            ring.append(bm.verts.new(pt))
        ring_verts.append(ring)

    for i in range(rings):
        for j in range(seg):
            jn = (j + 1) % seg
            bm.faces.new((ring_verts[i][j], ring_verts[i][jn], ring_verts[i + 1][jn], ring_verts[i + 1][j]))

    add_sculpt_blob(bm, a, (r0, r0, r0), seg=12, rings=8)
    add_sculpt_blob(bm, b, (r1, r1, r1), seg=12, rings=8)


def add_curved_plume(bm, pts, radii, scale_xy=(0.62, 1.0), ring_seg=10):
    """Sculpts a sleek curved tapered Pixar feather-plume (no jellybean blobs!)."""
    rings = []
    n = len(pts)
    sx, sy = scale_xy
    for i, p in enumerate(pts):
        if i == 0:
            tangent = (pts[1] - pts[0]).normalized()
        elif i == n - 1:
            tangent = (pts[-1] - pts[-2]).normalized()
        else:
            tangent = (pts[i + 1] - pts[i - 1]).normalized()
        up_ref = Vector((1, 0, 0)) if abs(tangent.x) < 0.85 else Vector((0, 0, 1))
        u_dir = tangent.cross(up_ref).normalized()
        v_dir = u_dir.cross(tangent).normalized()
        r = radii[i]
        ring = []
        for j in range(ring_seg):
            ang = (j / ring_seg) * 2.0 * math.pi
            ring.append(bm.verts.new(p + (u_dir * (math.cos(ang) * sx) + v_dir * (math.sin(ang) * sy)) * r))
        rings.append(ring)
    for i in range(n - 1):
        for j in range(ring_seg):
            jn = (j + 1) % ring_seg
            bm.faces.new((rings[i][j], rings[i][jn], rings[i + 1][jn], rings[i + 1][j]))
    bm.faces.new(rings[0][::-1])
    tip_v = bm.verts.new(pts[-1] + (pts[-1] - pts[-2]).normalized() * radii[-1] * 1.4)
    for j in range(ring_seg):
        jn = (j + 1) % ring_seg
        bm.faces.new((rings[-1][j], rings[-1][jn], tip_v))


def create_mesh_object(name: str, bm):
    me = bpy.data.meshes.new(name + "_data")
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    return obj


def voxel_remesh_high(obj, voxel_size=0.0024, smooth_iters=6, smooth_factor=0.58):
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


# ==============================================================================
# 1. STAGE 2 — HIGH-RES PIXAR CLAY SCULPT (MATCHING rex_baby_turnaround.png)
# ==============================================================================
def build_seamless_body_high_and_low():
    bm = bmesh.new()

    # ---- 1. CHUNKY PEAR-SHAPED BABY TORSO & SOFT ORGANIC NECK (NO STRAIGHT TUBE!) ----
    def torso_deform(local: Vector, unit: Vector) -> Vector:
        z_norm = unit.z
        flare = 1.0 + 0.20 * max(0.0, -z_norm) - 0.20 * max(0.0, z_norm)
        local.x *= flare
        local.y *= flare
        if unit.y < 0:
            local.y -= 0.016 * (1.0 - abs(z_norm) * 0.65)
        return local

    add_sculpt_blob(bm, (0.0, 0.012, 0.160), (0.072, 0.075, 0.088), seg=24, rings=16, deform_fn=torso_deform)
    # Single smooth curved baby neck bridging chest to skull (zero horizontal collar rings!)
    add_sculpt_capsule(bm, (0.0, 0.008, 0.212), (0.0, -0.005, 0.280), 0.054, 0.044, seg=20, rings=8)

    # ---- 2. PIXAR OVERSIZED EXPRESSIVE HEAD, PLUMP CHEEKS & SMILING SNOUT ----
    def cranium_deform(local: Vector, unit: Vector) -> Vector:
        if unit.z < 0:
            local.x *= 1.0 + 0.10 * (-unit.z)
        if unit.z > 0.2:
            local.y -= 0.004 * unit.z
        return local

    add_sculpt_blob(bm, (0.0, -0.006, 0.326), (0.070, 0.066, 0.058), seg=24, rings=16, deform_fn=cranium_deform)

    def snout_deform(local: Vector, unit: Vector) -> Vector:
        if unit.y < 0:
            t = -unit.y
            local.x *= 1.0 - 0.12 * t
            local.z *= 1.0 - 0.07 * t
        else:
            local.x *= 1.0 - 0.12 * unit.y
        if unit.z < -0.18:
            # Upturned Pixar smile curve toward outer cheek corners!
            corner_lift = 0.0075 * min(1.0, abs(unit.x) * 1.15) * max(0.0, unit.y + 0.45)
            local.z = local.z * 0.66 + corner_lift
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

    # Expressive rounded brow arches + smooth forehead + soft integrated Pixar cheeks
    for sign in (1.0, -1.0):
        add_sculpt_blob(bm, (sign * 0.035, -0.034, 0.356), (0.026, 0.028, 0.016), rot=(0.05, sign * 0.05, 0.0))
        add_sculpt_blob(bm, (sign * 0.039, -0.047, 0.305), (0.023, 0.024, 0.017))
    add_sculpt_blob(bm, (0.0, -0.034, 0.354), (0.034, 0.028, 0.016))

    # ---- 3. THICK SEAMLESS UPWARD-CURLING TAIL ----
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

    # ---- 4. ADORABLE STUBBY T-REX ARMS (Clean armpit clearance for zero chest-bleed skinning!) ----
    for sign in (1.0, -1.0):
        add_sculpt_capsule(bm, (sign * 0.050, -0.016, 0.212), (sign * 0.063, -0.035, 0.198), 0.0155, 0.0125, seg=12, rings=5)
        add_sculpt_capsule(bm, (sign * 0.063, -0.035, 0.198), (sign * 0.057, -0.061, 0.186), 0.0125, 0.011, seg=12, rings=5)
        # Cute plump two-fingered stubby hand
        add_sculpt_capsule(bm, (sign * 0.059, -0.059, 0.186), (sign * 0.063, -0.073, 0.182), 0.0072, 0.0056, seg=8, rings=3)
        add_sculpt_capsule(bm, (sign * 0.053, -0.059, 0.186), (sign * 0.050, -0.073, 0.182), 0.0072, 0.0056, seg=8, rings=3)

    # ---- 5. CHUBBY HIND LEGS & STURDY 3-TOED FEET ----
    for sign in (1.0, -1.0):
        add_sculpt_blob(bm, (sign * 0.054, 0.010, 0.112), (0.036, 0.043, 0.051), rot=(-0.14, 0.0, sign * 0.06))
        add_sculpt_capsule(bm, (sign * 0.054, 0.014, 0.104), (sign * 0.055, 0.022, 0.056), 0.030, 0.021, seg=16, rings=6)
        add_sculpt_capsule(bm, (sign * 0.055, 0.022, 0.056), (sign * 0.055, 0.006, 0.018), 0.021, 0.020, seg=16, rings=6)
        add_sculpt_blob(bm, (sign * 0.055, -0.006, 0.016), (0.029, 0.040, 0.018))
        for tx, ty in ((-0.017, -0.034), (0.0, -0.040), (0.017, -0.034)):
            add_sculpt_capsule(
                bm,
                (sign * 0.055 + tx * 0.4, -0.012, 0.014),
                (sign * 0.055 + tx, ty, 0.012),
                0.0115,
                0.0092,
                seg=10,
                rings=4,
            )

    body_high = create_mesh_object("rex_body_high", bm)
    voxel_remesh_high(body_high, voxel_size=0.0024, smooth_iters=8, smooth_factor=0.60)

    # Carve generous Pixar eye sockets, gentle upper mouth cavity, nostril dimples & flat soles ON HIGH-RES!
    eye_centers = [EYE_CENTER_L, EYE_CENTER_R]
    nostril_centers = [Vector((0.016, -0.114, 0.320)), Vector((-0.016, -0.114, 0.320))]

    for v in body_high.data.vertices:
        p = v.co
        for ec in eye_centers:
            d = (p - ec).length
            if d < 0.030 and p.y < -0.024:
                push = math.exp(-((d / 0.020) ** 2)) * 0.0155
                inward = Vector((-math.copysign(0.38, ec.x), 0.92, -0.02)).normalized()
                p += inward * push

        # Smooth rounded internal upper palate cavity (hidden at rest, organic on roar/yawn!)
        if -0.098 < p.y < -0.030 and 0.278 <= p.z <= 0.305 and abs(p.x) < 0.039:
            mx = max(0.0, 1.0 - (abs(p.x) / 0.039) ** 2)
            my = max(0.0, 1.0 - ((p.y + 0.064) / 0.034) ** 2)
            mz = max(0.0, 1.0 - ((p.z - 0.290) / 0.015) ** 2)
            scoop = mx * my * mz
            if scoop > 0.0:
                p.z += scoop * 0.013

        for nc in nostril_centers:
            d = (p - nc).length
            if d < 0.0095:
                push = math.exp(-((d / 0.0052) ** 2)) * 0.0038
                p.y += push
                p.z -= push * 0.3

        if p.z < 0.0042:
            p.z = 0.0

    min_z = min(v.co.z for v in body_high.data.vertices)
    if abs(min_z) > 1e-6:
        for v in body_high.data.vertices:
            v.co.z -= min_z
    body_high.data.update()

    body_low = retopo_low_from_high(body_high, "rex_body_low", target_tris=10800)
    return body_high, body_low


def build_seamless_jaw_high_and_low():
    """Smooth rounded smiling lower jaw with organic inner tongue trough (no boxy slab!)."""
    bm = bmesh.new()
    add_sculpt_blob(bm, (0.0, -0.050, 0.285), (0.045, 0.055, 0.020), rot=(0.04, 0.0, 0.0), seg=22, rings=14)
    add_sculpt_blob(bm, (0.0, -0.075, 0.288), (0.037, 0.038, 0.017), seg=20, rings=12)

    jaw_high = create_mesh_object("rex_jaw_high", bm)
    voxel_remesh_high(jaw_high, voxel_size=0.0022, smooth_iters=5, smooth_factor=0.55)

    for v in jaw_high.data.vertices:
        if v.co.z > 0.291 and -0.095 < v.co.y < -0.028 and abs(v.co.x) < 0.034:
            mx = max(0.0, 1.0 - (abs(v.co.x) / 0.034) ** 2)
            my = max(0.0, 1.0 - ((v.co.y + 0.062) / 0.033) ** 2)
            v.co.z -= (v.co.z - 0.291) * (0.35 + 0.48 * mx * my)
    jaw_high.data.update()

    jaw_low = retopo_low_from_high(jaw_high, "rex_jaw_low", target_tris=1050)
    return jaw_high, jaw_low


# ==============================================================================
# 2. STAGE 4 — HIGH-TO-LOW CYCLES PBR BAKING (AO + MIKKTSPACE NORMAL + ORM)
# ==============================================================================
def smoothstep_np(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def eval_painterly_skin_color(px, py, pz, nx, ny, nz, scale_crown=None, scale_groove=None, cell_rand=None):
    """
    Vibrant Realistic-Cute Lagoon Teal Theropod Hide (Preset 3 — Sleek Micro-Scaled Predator):
    - Silky Lagoon Teal (#34B3A4 -> #58D0C0 sunlit mint) with subtle per-scale hue/value shimmer (`cell_rand`)
    - Scale-snapped pale-lemon ventral belly/throat/chin scutes with soft warm pleated folds (ZERO gray grout!)
    - Scale-snapped deep-teal nose-bridge stripes, dorsal/tail chevrons, cheek freckles & hip speckles
    - High-contrast biological roughness: satiny gleaming scale crowns (0.26..0.40) vs. matte crevices (0.78..0.88)
    - Moist glossy nostrils & wet coral oral cavity
    """
    c_var = (cell_rand - 0.5) if cell_rand is not None else np.zeros_like(px, dtype=np.float32)
    mottle = (
        0.5 * np.sin(px * 48.0 + py * 36.0) * np.cos(pz * 42.0)
        + 0.35 * np.sin(px * 95.0 - pz * 88.0 + py * 55.0)
    ) * 0.028

    up_light = np.clip(nz * 0.5 + 0.5, 0.0, 1.0)
    r = 0.14 + 0.14 * up_light + mottle + c_var * 0.035
    g = 0.64 + 0.18 * up_light + mottle * 1.1 + c_var * 0.045
    b = 0.58 + 0.16 * up_light + mottle * 0.9 + c_var * 0.040

    # 1. Pale-lemon belly, throat, chin & tail underside — snapped cleanly to individual scale cells!
    belly_x_limit = 0.044 + 0.015 * np.exp(-(((pz - 0.162) / 0.055) ** 2)) + c_var * 0.0055
    belly_x_mask = np.clip((belly_x_limit - np.abs(px)) / 0.015, 0.0, 1.0)
    belly_y_mask = np.clip((-py - 0.005) / 0.024, 0.0, 1.0) * np.clip((-ny + 0.10) / 0.45, 0.0, 1.0)
    belly_z_mask = np.clip((pz - 0.082) / 0.020, 0.0, 1.0) * np.clip((0.282 - pz) / 0.022, 0.0, 1.0)
    belly_mask = belly_x_mask * belly_y_mask * belly_z_mask

    jaw_mask = (
        np.clip((0.294 - pz) / 0.012, 0.0, 1.0)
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

    cream_raw = np.clip(np.maximum(np.maximum(belly_mask, jaw_mask), tail_under), 0.0, 1.0)
    cream_mask = smoothstep_np(0.24, 0.68, cream_raw + c_var * 0.22)
    # Soft horizontal pleated ventral scute bands across chest/belly
    scute_wave = 0.5 + 0.5 * np.sin((pz * 240.0 + py * 140.0) + mottle * 12.0)
    scute_crease = smoothstep_np(0.28, 0.04, scute_wave)
    v_shade = 0.98 - 0.10 * scute_crease + c_var * 0.04
    r = r * (1.0 - cream_mask) + (0.96 * v_shade + mottle * 0.4) * cream_mask
    g = g * (1.0 - cream_mask) + (0.92 * v_shade + mottle * 0.4) * cream_mask
    b = b * (1.0 - cream_mask) + (0.55 * v_shade + mottle * 0.3) * cream_mask

    # 2. Scale-snapped deep-teal nose-bridge stripes, dorsal chevrons, nostrils, freckles & hip speckles
    arch = (px * px) * 5.2
    s1 = np.exp(-((((py + 0.101 - arch) / 0.0068) ** 2))) * np.clip((0.024 - np.abs(px)) / 0.007, 0.0, 1.0)
    s2 = np.exp(-((((py + 0.082 - arch) / 0.0072) ** 2))) * np.clip((0.028 - np.abs(px)) / 0.007, 0.0, 1.0)
    snout_stripes = (
        np.clip(s1 + s2 + c_var * 0.16 * np.clip(s1 + s2, 0.0, 1.0), 0.0, 1.0)
        * np.clip((pz - 0.336) / 0.008, 0.0, 1.0)
        * np.clip(nz / 0.45, 0.0, 1.0)
        * 0.58
    )

    back_phase = np.sin((py * 1.15 - pz * 0.72) * 145.0 + c_var * 0.65)
    stripe_band = np.clip((back_phase - 0.38) / 0.22, 0.0, 1.0)
    on_back = (
        np.clip((py - 0.028) / 0.022, 0.0, 1.0)
        * np.clip((0.245 - pz) / 0.020, 0.0, 1.0)
        * np.clip((pz - 0.110) / 0.020, 0.0, 1.0)
        * np.clip((ny + nz * 0.85 + 0.22) / 0.50, 0.0, 1.0)
        * (1.0 - cream_mask)
    )
    back_stripes = stripe_band * on_back

    n_left = np.exp(-(((px - 0.016) ** 2 + (py + 0.114) ** 2 + (pz - 0.321) ** 2) / (0.0062**2)))
    n_right = np.exp(-(((px + 0.016) ** 2 + (py + 0.114) ** 2 + (pz - 0.321) ** 2) / (0.0062**2)))
    nostril_mask = np.clip((n_left + n_right) * 1.30, 0.0, 1.0)

    freckles = np.zeros_like(px)
    for fx, fy, fz, fr in [
        (0.053, -0.062, 0.309, 0.0033),
        (0.058, -0.050, 0.306, 0.0035),
        (0.049, -0.054, 0.302, 0.0029),
    ]:
        freckles += np.exp(-(((np.abs(px) - fx) ** 2 + (py - fy) ** 2 + (pz - fz) ** 2) / (fr**2)))
    freckles = np.clip(freckles, 0.0, 1.0) * 0.62

    speckles = np.zeros_like(px)
    for sx, sy, sz, sr in [
        (0.072, 0.015, 0.132, 0.0075),
        (0.076, 0.032, 0.116, 0.0065),
        (0.068, 0.002, 0.105, 0.0060),
        (0.064, 0.044, 0.142, 0.0055),
    ]:
        speckles += np.exp(-(((np.abs(px) - sx) ** 2 + (py - sy) ** 2 + (pz - sz) ** 2) / (sr**2)))
    speckles = np.clip(speckles, 0.0, 1.0) * 0.36 * (1.0 - cream_mask)

    deep_mask = np.clip(
        np.maximum(np.maximum(snout_stripes, back_stripes), np.maximum(nostril_mask, np.maximum(freckles, speckles))),
        0.0,
        1.0,
    )
    r = r * (1.0 - deep_mask) + 0.08 * deep_mask
    g = g * (1.0 - deep_mask) + 0.35 * deep_mask
    b = b * (1.0 - deep_mask) + 0.39 * deep_mask

    # 3. Warm rosy Pixar cheek blush & glossy wet coral inner mouth floor
    blush_l = np.exp(-(((px - 0.053) ** 2 + (py + 0.056) ** 2 + (pz - 0.308) ** 2) / (0.020**2)))
    blush_r = np.exp(-(((px + 0.053) ** 2 + (py + 0.056) ** 2 + (pz - 0.308) ** 2) / (0.020**2)))
    blush = np.clip(blush_l + blush_r, 0.0, 1.0) * 0.42 * (1.0 - freckles)
    r = r * (1.0 - blush) + 0.99 * blush
    g = g * (1.0 - blush) + 0.56 * blush
    b = b * (1.0 - blush) + 0.60 * blush

    inner_mouth = (
        np.clip((pz - 0.286) / 0.005, 0.0, 1.0)
        * np.clip((0.306 - pz) / 0.005, 0.0, 1.0)
        * np.clip((0.036 - np.abs(px)) / 0.006, 0.0, 1.0)
        * np.clip((-py - 0.022) / 0.010, 0.0, 1.0)
        * np.clip((py + 0.098) / 0.012, 0.0, 1.0)
        * np.clip((np.abs(nz) - 0.28) / 0.32, 0.0, 1.0)
    )
    r = r * (1.0 - inner_mouth) + 0.76 * inner_mouth
    g = g * (1.0 - inner_mouth) + 0.28 * inner_mouth
    b = b * (1.0 - inner_mouth) + 0.31 * inner_mouth

    smile_l = np.exp(-(((px - 0.044) ** 2 + (py + 0.068) ** 2 + (pz - 0.298) ** 2) / (0.0085**2)))
    smile_r = np.exp(-(((px + 0.044) ** 2 + (py + 0.068) ** 2 + (pz - 0.298) ** 2) / (0.0085**2)))
    smile_dimple = np.clip(smile_l + smile_r, 0.0, 1.0) * 0.22
    r *= 1.0 - smile_dimple
    g *= 1.0 - smile_dimple * 0.75
    b *= 1.0 - smile_dimple * 0.75

    # Base biological skin roughness (~0.46) separated strongly into gleaming scale crowns vs. matte crevices!
    rough = 0.46 + 0.04 * cream_mask + 0.24 * scute_crease * cream_mask - 0.05 * deep_mask + c_var * 0.06
    rough = rough * (1.0 - nostril_mask) + 0.66 * nostril_mask
    rough = rough * (1.0 - inner_mouth) + 0.36 * inner_mouth

    if scale_crown is not None and scale_groove is not None:
        pebble_skin = (1.0 - inner_mouth) * (1.0 - nostril_mask * 0.88)
        # Slightly gentler scale contrast on cute face so cheeks & snout stay lovable!
        face_mod = 1.0 - 0.32 * smoothstep_np(0.285, 0.345, pz) * smoothstep_np(-0.025, -0.075, py)
        groove = np.clip(scale_groove, 0.0, 1.0) * pebble_skin * face_mod
        crown = np.clip((scale_crown - 0.44) / 0.56, 0.0, 1.0) * pebble_skin * face_mod

        dorsal_g = groove * (1.0 - cream_mask)
        belly_g = groove * cream_mask
        # Deep lagoon-teal crevices on teal skin; soft warm cream-ochre folds on belly (ZERO gray grout!)
        r = np.clip(r * (1.0 - dorsal_g * 0.26 - belly_g * 0.08 + crown * 0.055), 0.0, 1.0)
        g = np.clip(g * (1.0 - dorsal_g * 0.18 - belly_g * 0.10 + crown * 0.052), 0.0, 1.0)
        b = np.clip(b * (1.0 - dorsal_g * 0.14 - belly_g * 0.15 + crown * 0.046), 0.0, 1.0)

        rough = np.clip(rough - crown * 0.16 * pebble_skin + groove * 0.36 * pebble_skin, 0.28, 0.88)

    # Subtle earthy foot patina grounding Rex's paws on real AR floors
    paw_ground = (1.0 - smoothstep_np(0.005, 0.036, pz)) * 0.18
    r = np.clip(r * (1.0 - paw_ground * 0.85) + 0.14 * paw_ground * 0.25, 0.0, 1.0)
    g = np.clip(g * (1.0 - paw_ground * 0.90) + 0.16 * paw_ground * 0.25, 0.0, 1.0)
    b = np.clip(b * (1.0 - paw_ground * 0.95) + 0.14 * paw_ground * 0.25, 0.0, 1.0)
    rough = np.clip(rough + paw_ground * 0.50, 0.26, 0.90)

    return np.clip(r, 0.0, 1.0), np.clip(g, 0.0, 1.0), np.clip(b, 0.0, 1.0), np.clip(rough, 0.26, 0.90)


def build_predator_microscale_high_material(emit_height: bool = False):
    """
    Preset 3 — Sleek Micro-Scaled Theropod Hide in 3D Object Space (ZERO UV seams!):
    - Tight interlocking plump reptilian micro-scales (Scale 165 body / 232 delicate face)
    - Sparse dorsal/thigh feature scute shields (Scale 74)
    - Supple curved horizontal leather creases + fine dry-leather micro-pore grain
    - Smooth oral-cavity bump attenuation so inner pink palate stays glossy wet flesh
    - When `emit_height=True`, packs R=scale_crown, G=scale_groove, B=per_scale_random_ID!
    """
    mat = bpy.data.materials.new("RexScaleMasks" if emit_height else "RexHighPredatorMat")
    nt = mat.node_tree
    nt.nodes.clear()

    out_n = nt.nodes.new("ShaderNodeOutputMaterial")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep_xyz = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Object"], sep_xyz.inputs["Vector"])

    warp_noise = nt.nodes.new("ShaderNodeTexNoise")
    warp_noise.inputs["Scale"].default_value = 24.0
    warp_noise.inputs["Detail"].default_value = 3.0
    warp_noise.inputs["Roughness"].default_value = 0.46
    nt.links.new(tc.outputs["Object"], warp_noise.inputs["Vector"])

    warp_mix = nt.nodes.new("ShaderNodeMix")
    warp_mix.data_type = "VECTOR"
    warp_mix.inputs["Factor"].default_value = 0.009
    nt.links.new(tc.outputs["Object"], warp_mix.inputs["A"])
    nt.links.new(warp_noise.outputs["Color"], warp_mix.inputs["B"])

    # 1. Primary Sleek Theropod Pebble Scales (Scale = 165)
    vor_edge = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_edge.feature = "DISTANCE_TO_EDGE"
    vor_edge.inputs["Scale"].default_value = 165.0
    vor_edge.inputs["Randomness"].default_value = 0.88
    nt.links.new(warp_mix.outputs["Result"], vor_edge.inputs["Vector"])

    vor_f1 = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_f1.feature = "F1"
    vor_f1.inputs["Scale"].default_value = 165.0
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
    scale_primary.inputs["Factor"].default_value = 0.54
    nt.links.new(edge_bevel.outputs["Result"], scale_primary.inputs["A"])
    nt.links.new(f1_dome.outputs["Result"], scale_primary.inputs["B"])

    # 2. Fine Delicate Facial & Snout Bead Scales (Scale = 232)
    vor_fine_edge = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_fine_edge.feature = "DISTANCE_TO_EDGE"
    vor_fine_edge.inputs["Scale"].default_value = 232.0
    vor_fine_edge.inputs["Randomness"].default_value = 0.88
    nt.links.new(warp_mix.outputs["Result"], vor_fine_edge.inputs["Vector"])

    vor_fine_f1 = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_fine_f1.feature = "F1"
    vor_fine_f1.inputs["Scale"].default_value = 232.0
    vor_fine_f1.inputs["Randomness"].default_value = 0.88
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
    scale_fine.inputs["Factor"].default_value = 0.56
    nt.links.new(fine_bevel.outputs["Result"], scale_fine.inputs["A"])
    nt.links.new(fine_dome.outputs["Result"], scale_fine.inputs["B"])

    # 3. Sparse Dorsal / Thigh Feature Scute Scales (Scale = 74)
    vor_feat = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_feat.feature = "F1"
    vor_feat.inputs["Scale"].default_value = 74.0
    vor_feat.inputs["Randomness"].default_value = 0.90
    nt.links.new(warp_mix.outputs["Result"], vor_feat.inputs["Vector"])

    feat_dome = nt.nodes.new("ShaderNodeMapRange")
    feat_dome.interpolation_type = "SMOOTHSTEP"
    feat_dome.clamp = True
    feat_dome.inputs["From Min"].default_value = 0.0
    feat_dome.inputs["From Max"].default_value = 0.42
    feat_dome.inputs["To Min"].default_value = 1.0
    feat_dome.inputs["To Max"].default_value = 0.0
    nt.links.new(vor_feat.outputs["Distance"], feat_dome.inputs["Value"])

    feat_patch = nt.nodes.new("ShaderNodeTexNoise")
    feat_patch.inputs["Scale"].default_value = 18.0
    feat_patch.inputs["Detail"].default_value = 2.0
    nt.links.new(tc.outputs["Object"], feat_patch.inputs["Vector"])

    feat_patch_mask = nt.nodes.new("ShaderNodeMapRange")
    feat_patch_mask.interpolation_type = "SMOOTHSTEP"
    feat_patch_mask.clamp = True
    feat_patch_mask.inputs["From Min"].default_value = 0.54
    feat_patch_mask.inputs["From Max"].default_value = 0.76
    feat_patch_mask.inputs["To Min"].default_value = 0.0
    feat_patch_mask.inputs["To Max"].default_value = 0.30
    nt.links.new(feat_patch.outputs["Fac"], feat_patch_mask.inputs["Value"])

    body_only_z = nt.nodes.new("ShaderNodeMapRange")
    body_only_z.interpolation_type = "SMOOTHSTEP"
    body_only_z.clamp = True
    body_only_z.inputs["From Min"].default_value = 0.25
    body_only_z.inputs["From Max"].default_value = 0.30
    body_only_z.inputs["To Min"].default_value = 1.0
    body_only_z.inputs["To Max"].default_value = 0.0
    nt.links.new(sep_xyz.outputs["Z"], body_only_z.inputs["Value"])

    feat_weight = nt.nodes.new("ShaderNodeMath")
    feat_weight.operation = "MULTIPLY"
    nt.links.new(feat_patch_mask.outputs["Result"], feat_weight.inputs[0])
    nt.links.new(body_only_z.outputs["Result"], feat_weight.inputs[1])

    # Face mask (z > 0.275 and y < -0.025 -> smooth fine facial micro-scales!)
    face_z = nt.nodes.new("ShaderNodeMapRange")
    face_z.interpolation_type = "SMOOTHSTEP"
    face_z.clamp = True
    face_z.inputs["From Min"].default_value = 0.268
    face_z.inputs["From Max"].default_value = 0.315
    face_z.inputs["To Min"].default_value = 0.0
    face_z.inputs["To Max"].default_value = 1.0
    nt.links.new(sep_xyz.outputs["Z"], face_z.inputs["Value"])

    face_y = nt.nodes.new("ShaderNodeMapRange")
    face_y.interpolation_type = "SMOOTHSTEP"
    face_y.clamp = True
    face_y.inputs["From Min"].default_value = -0.015
    face_y.inputs["From Max"].default_value = -0.068
    face_y.inputs["To Min"].default_value = 0.0
    face_y.inputs["To Max"].default_value = 1.0
    nt.links.new(sep_xyz.outputs["Y"], face_y.inputs["Value"])

    face_mask = nt.nodes.new("ShaderNodeMath")
    face_mask.operation = "MULTIPLY"
    nt.links.new(face_z.outputs["Result"], face_mask.inputs[0])
    nt.links.new(face_y.outputs["Result"], face_mask.inputs[1])

    body_vs_face_fac = nt.nodes.new("ShaderNodeMapRange")
    body_vs_face_fac.clamp = True
    body_vs_face_fac.inputs["From Min"].default_value = 0.0
    body_vs_face_fac.inputs["From Max"].default_value = 1.0
    body_vs_face_fac.inputs["To Min"].default_value = 0.16
    body_vs_face_fac.inputs["To Max"].default_value = 0.86
    nt.links.new(face_mask.outputs["Value"], body_vs_face_fac.inputs["Value"])

    scale_base = nt.nodes.new("ShaderNodeMix")
    scale_base.data_type = "FLOAT"
    nt.links.new(body_vs_face_fac.outputs["Result"], scale_base.inputs["Factor"])
    nt.links.new(scale_primary.outputs["Result"], scale_base.inputs["A"])
    nt.links.new(scale_fine.outputs["Result"], scale_base.inputs["B"])

    scale_regional = nt.nodes.new("ShaderNodeMix")
    scale_regional.data_type = "FLOAT"
    nt.links.new(feat_weight.outputs["Value"], scale_regional.inputs["Factor"])
    nt.links.new(scale_base.outputs["Result"], scale_regional.inputs["A"])
    nt.links.new(feat_dome.outputs["Result"], scale_regional.inputs["B"])

    # 4. Subtle Supple Hide Creases + Fine Dry-Leather Micro-Grain
    wave_creases = nt.nodes.new("ShaderNodeTexWave")
    wave_creases.wave_type = "BANDS"
    wave_creases.bands_direction = "Z"
    wave_creases.wave_profile = "SIN"
    wave_creases.inputs["Scale"].default_value = 36.0
    wave_creases.inputs["Distortion"].default_value = 4.0
    wave_creases.inputs["Detail"].default_value = 3.0
    wave_creases.inputs["Detail Scale"].default_value = 2.0
    nt.links.new(tc.outputs["Object"], wave_creases.inputs["Vector"])

    micro_grain = nt.nodes.new("ShaderNodeTexNoise")
    micro_grain.inputs["Scale"].default_value = 320.0
    micro_grain.inputs["Detail"].default_value = 5.0
    micro_grain.inputs["Roughness"].default_value = 0.58
    nt.links.new(tc.outputs["Object"], micro_grain.inputs["Vector"])

    mix_crease = nt.nodes.new("ShaderNodeMix")
    mix_crease.data_type = "FLOAT"
    mix_crease.inputs["Factor"].default_value = 0.12
    nt.links.new(scale_regional.outputs["Result"], mix_crease.inputs["A"])
    nt.links.new(wave_creases.outputs["Fac"], mix_crease.inputs["B"])

    height_final = nt.nodes.new("ShaderNodeMix")
    height_final.data_type = "FLOAT"
    height_final.inputs["Factor"].default_value = 0.11
    nt.links.new(mix_crease.outputs["Result"], height_final.inputs["A"])
    nt.links.new(micro_grain.outputs["Fac"], height_final.inputs["B"])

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

    # Smooth oral-cavity bump attenuation so inner mouth palate stays silky wet flesh!
    abs_x = nt.nodes.new("ShaderNodeMath")
    abs_x.operation = "ABSOLUTE"
    nt.links.new(sep_xyz.outputs["X"], abs_x.inputs[0])

    oral_x = nt.nodes.new("ShaderNodeMapRange")
    oral_x.clamp = True
    oral_x.inputs["From Min"].default_value = 0.030
    oral_x.inputs["From Max"].default_value = 0.042
    oral_x.inputs["To Min"].default_value = 1.0
    oral_x.inputs["To Max"].default_value = 0.0
    nt.links.new(abs_x.outputs["Value"], oral_x.inputs["Value"])

    oral_y_lo = nt.nodes.new("ShaderNodeMapRange")
    oral_y_lo.clamp = True
    oral_y_lo.inputs["From Min"].default_value = -0.018
    oral_y_lo.inputs["From Max"].default_value = -0.032
    oral_y_lo.inputs["To Min"].default_value = 0.0
    oral_y_lo.inputs["To Max"].default_value = 1.0
    nt.links.new(sep_xyz.outputs["Y"], oral_y_lo.inputs["Value"])

    oral_y_hi = nt.nodes.new("ShaderNodeMapRange")
    oral_y_hi.clamp = True
    oral_y_hi.inputs["From Min"].default_value = -0.094
    oral_y_hi.inputs["From Max"].default_value = -0.108
    oral_y_hi.inputs["To Min"].default_value = 1.0
    oral_y_hi.inputs["To Max"].default_value = 0.0
    nt.links.new(sep_xyz.outputs["Y"], oral_y_hi.inputs["Value"])

    oral_z_lo = nt.nodes.new("ShaderNodeMapRange")
    oral_z_lo.clamp = True
    oral_z_lo.inputs["From Min"].default_value = 0.282
    oral_z_lo.inputs["From Max"].default_value = 0.289
    oral_z_lo.inputs["To Min"].default_value = 0.0
    oral_z_lo.inputs["To Max"].default_value = 1.0
    nt.links.new(sep_xyz.outputs["Z"], oral_z_lo.inputs["Value"])

    oral_z_hi = nt.nodes.new("ShaderNodeMapRange")
    oral_z_hi.clamp = True
    oral_z_hi.inputs["From Min"].default_value = 0.304
    oral_z_hi.inputs["From Max"].default_value = 0.312
    oral_z_hi.inputs["To Min"].default_value = 1.0
    oral_z_hi.inputs["To Max"].default_value = 0.0
    nt.links.new(sep_xyz.outputs["Z"], oral_z_hi.inputs["Value"])

    om1 = nt.nodes.new("ShaderNodeMath")
    om1.operation = "MULTIPLY"
    nt.links.new(oral_x.outputs["Result"], om1.inputs[0])
    nt.links.new(oral_y_lo.outputs["Result"], om1.inputs[1])

    om2 = nt.nodes.new("ShaderNodeMath")
    om2.operation = "MULTIPLY"
    nt.links.new(oral_y_hi.outputs["Result"], om2.inputs[0])
    nt.links.new(oral_z_lo.outputs["Result"], om2.inputs[1])

    om3 = nt.nodes.new("ShaderNodeMath")
    om3.operation = "MULTIPLY"
    nt.links.new(om1.outputs["Value"], om3.inputs[0])
    nt.links.new(om2.outputs["Value"], om3.inputs[1])

    oral_cavity = nt.nodes.new("ShaderNodeMath")
    oral_cavity.operation = "MULTIPLY"
    nt.links.new(om3.outputs["Value"], oral_cavity.inputs[0])
    nt.links.new(oral_z_hi.outputs["Result"], oral_cavity.inputs[1])

    bump_str = nt.nodes.new("ShaderNodeMapRange")
    bump_str.clamp = True
    bump_str.inputs["From Min"].default_value = 0.0
    bump_str.inputs["From Max"].default_value = 1.0
    bump_str.inputs["To Min"].default_value = 0.72
    bump_str.inputs["To Max"].default_value = 0.06
    nt.links.new(oral_cavity.outputs["Value"], bump_str.inputs["Value"])

    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out_n.inputs["Surface"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Distance"].default_value = 0.0017
    nt.links.new(bump_str.outputs["Result"], bump.inputs["Strength"])
    nt.links.new(height_final.outputs["Result"], bump.inputs["Height"])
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
    bake.margin = 12
    bake.margin_type = "EXTEND"
    bake.normal_space = "TANGENT"
    bake.use_clear = True

    img = bpy.data.images.new(img_name, width=res, height=res, alpha=False, float_buffer=True)
    img.colorspace_settings.name = "Non-Color" if is_data else "sRGB"

    if high_objs:
        bake.use_selected_to_active = True
        bake.cage_extrusion = 0.015
        bake.max_ray_distance = 0.032
        for idx, (low_o, high_o) in enumerate(zip(targets, high_objs, strict=True)):
            # Exploded-isolation bake: hide BOTH non-active high AND non-active low meshes!
            for other_ho in high_objs:
                other_ho.hide_render = other_ho != high_o
            for other_lo in targets:
                other_lo.hide_render = other_lo != low_o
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


def unwrap_and_bake_painterly_cycles(low_objs, high_objs, tex_size=1024):
    """
    Studio Stage 3 & 4 Realistic Multi-Scale Predator Pipeline for rex_baby:
    - Clean multi-object UV unwrap with generous island margin & uniform texel scale
    - Headless Cycles High-to-Low Raytraced AO + 896^2 MikkTSpace Tangent Normal + 3-channel Scale Masks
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

    high_mat = build_predator_microscale_high_material(emit_height=False)
    for ho in high_objs:
        ho.data.materials.clear()
        ho.data.materials.append(high_mat)

    temp_low_mat = bpy.data.materials.new("TempBakeLowMat")
    for lo in low_objs:
        lo.data.materials.clear()
        lo.data.materials.append(temp_low_mat)

    ao_img_raw = _cycles_bake_image(low_objs, "rex_ao_tmp", tex_size, "AO", is_data=True, high_objs=high_objs, samples=26)
    nrm_img_float = _cycles_bake_image(low_objs, "rex_nrm_tmp", tex_size, "NORMAL", is_data=True, high_objs=high_objs, samples=12)

    pebble_emit_mat = build_predator_microscale_high_material(emit_height=True)
    for ho in high_objs:
        ho.data.materials[0] = pebble_emit_mat
    pebble_img = _cycles_bake_image(low_objs, "rex_pebble_tmp", tex_size, "EMIT", is_data=True, high_objs=high_objs, samples=2)

    pos_min, pos_max = -0.30, 0.50
    pos_emit_mat = _make_geom_emit_material("Position", pos_min, pos_max)
    for lo in low_objs:
        lo.data.materials[0] = pos_emit_mat
    pos_img = _cycles_bake_image(low_objs, "rex_pos_tmp", tex_size, "EMIT", is_data=True, samples=1)

    nrm_emit_mat = _make_geom_emit_material("Normal", -1.0, 1.0)
    for lo in low_objs:
        lo.data.materials[0] = nrm_emit_mat
    gnrm_img = _cycles_bake_image(low_objs, "rex_gnrm_tmp", tex_size, "EMIT", is_data=True, samples=1)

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

    r, g, b, rough_full = eval_painterly_skin_color(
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

    # Cool marine-teal hue-shifted Pixar AO bounce (keeps shadows fresh & luminous, never muddy gray!)
    ao_occ = np.clip(1.0 - ao_full, 0.0, 1.0)
    r = np.clip(r * (1.0 - ao_occ * 0.36), 0.0, 1.0)
    g = np.clip(g * (1.0 - ao_occ * 0.24), 0.0, 1.0)
    b = np.clip(b * (1.0 - ao_occ * 0.18), 0.0, 1.0)

    color_rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    color_rgba[:, :, 0] = arr_srgb_to_lin(r)
    color_rgba[:, :, 1] = arr_srgb_to_lin(g)
    color_rgba[:, :, 2] = arr_srgb_to_lin(b)

    n_size = tex_size
    n_raw = np.empty(tex_size * tex_size * 4, dtype=np.float32)
    nrm_img_float.pixels.foreach_get(n_raw)
    n_final = n_raw.reshape((tex_size, tex_size, 4)).copy()

    r_size = 512
    idx_r = np.linspace(0, tex_size - 1, r_size).astype(np.int32)
    rough_small = rough_full[idx_r[:, None], idx_r[None, :]]
    ao_small = ao_full[idx_r[:, None], idx_r[None, :]]
    orm_rgba = np.ones((r_size, r_size, 4), dtype=np.float32)
    orm_rgba[:, :, 0] = np.clip(ao_small, 0.28, 1.0)
    orm_rgba[:, :, 1] = np.clip(rough_small + (1.0 - ao_small) * 0.07, 0.26, 0.90)
    orm_rgba[:, :, 2] = 0.0

    col_img = bpy.data.images.new("rex_hero_basecolor", width=tex_size, height=tex_size, alpha=False)
    col_img.pixels.foreach_set(color_rgba.ravel())
    col_img.pack()

    nrm_img = bpy.data.images.new("rex_hero_normal", width=n_size, height=n_size, alpha=False)
    nrm_img.colorspace_settings.name = "Non-Color"
    nrm_img.pixels.foreach_set(n_final.ravel())
    nrm_img.pack()

    orm_img = bpy.data.images.new("rex_hero_orm", width=r_size, height=r_size, alpha=False)
    orm_img.colorspace_settings.name = "Non-Color"
    orm_img.pixels.foreach_set(orm_rgba.ravel())
    orm_img.pack()

    for tmp_img in (ao_img_raw, nrm_img_float, pebble_img, pos_img, gnrm_img):
        bpy.data.images.remove(tmp_img)
    for tmp_mat in (high_mat, pebble_emit_mat, temp_low_mat, pos_emit_mat, nrm_emit_mat):
        bpy.data.materials.remove(tmp_mat)

    mat = bpy.data.materials.new("mat_rex_hero_skin")
    mat.diffuse_color = hex_rgba("#226A5A")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")

    col_node = nt.nodes.new("ShaderNodeTexImage")
    col_node.image = col_img
    nt.links.new(col_node.outputs["Color"], bsdf.inputs["Base Color"])

    wire_packed_orm(nt, bsdf, orm_img)

    # Realistic living biological skin lighting response (KHR_materials_clearcoat + KHR_materials_sheen!)
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.56
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.18
        bsdf.inputs["Coat Roughness"].default_value = 0.28
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.24
        bsdf.inputs["Sheen Roughness"].default_value = 0.56
        if "Sheen Tint" in bsdf.inputs:
            bsdf.inputs["Sheen Tint"].default_value = hex_rgba("#9AEAD8")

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


def create_rex_eyelid_material(tex_size=160):
    """
    160x160 tileable micro-pebbled Lagoon Teal eyelid albedo + OpenGL Tangent Normal Map
    calibrated tightly to AO-shaded brow skin (~#226A5A) so closed lids blend seamlessly!
    """
    ys, xs = np.mgrid[0:tex_size, 0:tex_size].astype(np.float32)
    u = xs / float(tex_size)
    v = ys / float(tex_size)

    grid_n = 22
    rng = np.random.default_rng(7)
    pts_x = np.arange(grid_n, dtype=np.float32)[:, None] + 0.18 + 0.64 * rng.random((grid_n, grid_n), dtype=np.float32)
    pts_y = np.arange(grid_n, dtype=np.float32)[None, :] + 0.18 + 0.64 * rng.random((grid_n, grid_n), dtype=np.float32)

    gu = u * grid_n
    gv = v * grid_n
    iu = np.floor(gu).astype(np.int32)
    iv = np.floor(gv).astype(np.int32)

    d1 = np.full((tex_size, tex_size), 99.0, dtype=np.float32)
    d2 = np.full((tex_size, tex_size), 99.0, dtype=np.float32)
    for du in (-1, 0, 1):
        for dv in (-1, 0, 1):
            cu = (iu + du) % grid_n
            cv = (iv + dv) % grid_n
            px = pts_x[cu, cv] + np.floor((iu + du) / float(grid_n)) * grid_n
            py = pts_y[cu, cv] + np.floor((iv + dv) / float(grid_n)) * grid_n
            dist = np.sqrt((gu - px) ** 2 + (gv - py) ** 2)
            closer = dist < d1
            d2 = np.where(closer, d1, np.minimum(d2, dist))
            d1 = np.where(closer, dist, d1)

    edge_d = d2 - d1
    dome = smoothstep_np(0.68, 0.0, d1)
    bevel = smoothstep_np(0.02, 0.26, edge_d)
    pebble_h = 0.54 * dome + 0.46 * bevel
    crease = 0.5 + 0.5 * np.sin(v * math.tau * 4.0 + np.sin(u * math.tau * 2.0) * 0.4)
    height = np.clip(pebble_h * 0.86 + crease * 0.14, 0.0, 1.0)
    groove = smoothstep_np(0.14, 0.02, edge_d)

    gx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 2.4
    gy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 2.4
    nz = np.ones_like(height, dtype=np.float32)
    inv_len = 1.0 / np.sqrt(gx * gx + gy * gy + nz * nz)
    nrm_rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    nrm_rgba[:, :, 0] = np.clip((-gx * inv_len) * 0.5 + 0.5, 0.0, 1.0)
    nrm_rgba[:, :, 1] = np.clip((-gy * inv_len) * 0.5 + 0.5, 0.0, 1.0)
    nrm_rgba[:, :, 2] = np.clip((nz * inv_len) * 0.5 + 0.5, 0.0, 1.0)

    # Calibrated closely to rendered Lagoon Teal AO brow skin (same sRGB convention as rex_hero_basecolor!)
    shade = 0.96 + 0.07 * pebble_h - 0.16 * groove - 0.04 * (1.0 - crease)
    rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    rgba[:, :, 0] = np.clip(0.08 * shade, 0.0, 1.0)
    rgba[:, :, 1] = np.clip(0.46 * shade, 0.0, 1.0)
    rgba[:, :, 2] = np.clip(0.39 * shade, 0.0, 1.0)

    img = bpy.data.images.new("rex_eyelid_tex", width=tex_size, height=tex_size, alpha=False)
    img.pixels.foreach_set(rgba.ravel())
    img.pack()

    nrm_img = bpy.data.images.new("rex_eyelid_normal", width=tex_size, height=tex_size, alpha=False)
    nrm_img.colorspace_settings.name = "Non-Color"
    nrm_img.pixels.foreach_set(nrm_rgba.ravel())
    nrm_img.pack()

    mat = bpy.data.materials.new("mat_eyelid_teal")
    mat.diffuse_color = hex_rgba("#226A5A")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.44
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.56
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.18
        bsdf.inputs["Coat Roughness"].default_value = 0.28
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.28
        bsdf.inputs["Sheen Roughness"].default_value = 0.56
        if "Sheen Tint" in bsdf.inputs:
            bsdf.inputs["Sheen Tint"].default_value = hex_rgba("#C8F6EE")

    tex_node = nt.nodes.new("ShaderNodeTexImage")
    tex_node.image = img
    nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])

    nrm_node = nt.nodes.new("ShaderNodeTexImage")
    nrm_node.image = nrm_img
    nrm_map = nt.nodes.new("ShaderNodeNormalMap")
    nrm_map.inputs["Strength"].default_value = 0.48
    nt.links.new(nrm_node.outputs["Color"], nrm_map.inputs["Color"])
    nt.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


# ==============================================================================
# 3. SOULFUL PIXAR EYES, EYE-ALIGNED EYELIDS, SWEPT FEATHER TUFT & EMBEDDED CLAWS
# ==============================================================================
def create_pixar_eye_texture():
    size = 512
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    u = xx / (size - 1)
    v = yy / (size - 1)
    dx = (u - 0.5) * 2.0
    dy = (v - 0.5) * 2.0
    r = np.sqrt(dx * dx + dy * dy)
    ang = np.arctan2(dy, dx)

    rgb = np.zeros((size, size, 3), dtype=np.float32)
    rgb[:, :, 0] = 0.985
    rgb[:, :, 1] = 0.972
    rgb[:, :, 2] = 0.945

    outer_shade = np.clip((r - 0.74) / 0.28, 0.0, 1.0) * 0.14
    rgb[:, :, 0] -= outer_shade * 1.1
    rgb[:, :, 1] -= outer_shade * 0.85
    rgb[:, :, 2] -= outer_shade * 0.75

    rim_shadow = np.exp(-(((r - 0.75) / 0.065) ** 2)) * 0.12
    rgb -= rim_shadow[:, :, None]

    iris_mask = np.clip((0.725 - r) / 0.022, 0.0, 1.0)
    limbal = np.clip((r - 0.58) / 0.13, 0.0, 1.0) ** 1.25

    fibers = 0.5 + 0.5 * np.sin(ang * 32.0 + np.sin(ang * 9.0) * 1.6 + r * 6.0)
    fine_fibers = 0.5 + 0.5 * np.cos(ang * 64.0 - r * 10.0)
    gold_grad = np.clip(1.0 - (r / 0.72), 0.0, 1.0)
    lower_glow = np.clip((-dy - 0.06) * 1.35, 0.0, 1.0) * (1.0 - limbal * 0.55) * np.clip((r - 0.36) / 0.18, 0.0, 1.0)

    iris_r = 0.64 + 0.26 * gold_grad + 0.05 * fibers + 0.03 * fine_fibers + 0.20 * lower_glow - 0.46 * limbal
    iris_g = 0.34 + 0.26 * gold_grad + 0.04 * fibers + 0.02 * fine_fibers + 0.20 * lower_glow - 0.28 * limbal
    iris_b = 0.08 + 0.08 * gold_grad + 0.02 * fibers + 0.07 * lower_glow - 0.06 * limbal

    rgb[:, :, 0] = rgb[:, :, 0] * (1.0 - iris_mask) + np.clip(iris_r, 0.0, 1.0) * iris_mask
    rgb[:, :, 1] = rgb[:, :, 1] * (1.0 - iris_mask) + np.clip(iris_g, 0.0, 1.0) * iris_mask
    rgb[:, :, 2] = rgb[:, :, 2] * (1.0 - iris_mask) + np.clip(iris_b, 0.0, 1.0) * iris_mask

    pupil_mask = np.clip((0.435 - r) / 0.024, 0.0, 1.0)
    rgb[:, :, 0] = rgb[:, :, 0] * (1.0 - pupil_mask) + 0.055 * pupil_mask
    rgb[:, :, 1] = rgb[:, :, 1] * (1.0 - pupil_mask) + 0.042 * pupil_mask
    rgb[:, :, 2] = rgb[:, :, 2] * (1.0 - pupil_mask) + 0.052 * pupil_mask

    top_shadow = np.clip((dy - 0.18) / 0.55, 0.0, 1.0) * 0.26
    rgb *= 1.0 - top_shadow[:, :, None]

    w_dx = (dx + 0.20) * 0.92
    w_dy = (dy - 0.23) * 1.10
    c_main = np.clip((0.155 - np.sqrt(w_dx * w_dx + w_dy * w_dy)) / 0.024, 0.0, 1.0)
    c_dot = np.clip((0.062 - np.sqrt((dx - 0.21) ** 2 + (dy + 0.19) ** 2)) / 0.018, 0.0, 1.0) * 0.88
    c_tiny = np.clip((0.036 - np.sqrt((dx + 0.03) ** 2 + (dy - 0.34) ** 2)) / 0.014, 0.0, 1.0) * 0.65
    catch = np.clip(c_main + c_dot + c_tiny, 0.0, 1.0)
    rgb = rgb * (1.0 - catch[:, :, None]) + 1.0 * catch[:, :, None]

    rgba = np.ones((size, size, 4), dtype=np.float32)
    rgba[:, :, :3] = arr_srgb_to_lin(rgb)
    img = bpy.data.images.new("rex_pixar_eye_tex", width=size, height=size, alpha=False)
    img.pixels.foreach_set(rgba.ravel())
    img.pack()

    mat = bpy.data.materials.new("mat_rex_pixar_eye")
    mat.diffuse_color = (0.85, 0.65, 0.30, 1.0)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.09
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.65
        bsdf.inputs["Coat Roughness"].default_value = 0.04
    tex_node = nt.nodes.new("ShaderNodeTexImage")
    tex_node.image = img
    nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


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


def build_eyes_and_eyelids(mat_eye, mat_teal, mat_deep_teal):
    """
    Builds soulful glossy Pixar eyeballs (with non-degenerate back UVs -> ZERO zero-area UV tris!)
    and right-handed bone-aligned upper eyelid domes + lash-line ribbons so +68..+74deg closes 100%!
    """
    objs = []
    world_down = Vector((0.0, 0.0, -1.0))

    for side, eye_center, look_dir in [
        ("L", EYE_CENTER_L, EYE_LOOK_L),
        ("R", EYE_CENTER_R, EYE_LOOK_R),
    ]:
        # Right-handed eyelid bone frame: X = hinge, Y = look_dir, Z = z_down (det = +1!)
        x_axis = look_dir.cross(world_down).normalized()
        z_down = x_axis.cross(look_dir).normalized()
        true_up = -z_down
        basis_rh = Matrix((x_axis, look_dir, z_down)).transposed()

        # 1. Glossy Pixar eyeball — strictly circular in (Y, Z) rotation plane (0.0198m) so the concentric
        # rotating upper eyelid (0.0218m) ALWAYS has an invariant +2.0mm clearance at EVERY rotX angle!
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=22, v_segments=16, radius=1.0)
        uv_layer = bm.loops.layers.uv.new("UVMap")

        for v in bm.verts:
            scaled = Vector((v.co.x * 0.0195, v.co.y * 0.0198, v.co.z * 0.0198))
            v.co = (basis_rh @ scaled) + eye_center

        for f in bm.faces:
            f.smooth = True
            for loop in f.loops:
                rel = loop.vert.co - eye_center
                fwd = rel.dot(look_dir) / 0.0198
                lx = rel.dot(x_axis) / 0.0195
                # Slight vertical UV stretch keeps the soulful tall-oval Pixar iris silhouette!
                lz_up = rel.dot(true_up) / 0.0208
                if fwd > 0.0:
                    # Smooth tanh compress near UV border so equator tris NEVER collapse on clamp!
                    u = 0.5 + 0.49 * math.tanh(lx * 1.12)
                    v_coord = 0.5 + 0.49 * math.tanh(lz_up * 1.12)
                else:
                    # Non-degenerate tiny warm-sclera UV projection on back -> ZERO zero-area UV tris!
                    u = 0.04 + lx * 0.025
                    v_coord = 0.04 + lz_up * 0.025
                loop[uv_layer].uv = (max(0.005, min(0.995, u)), max(0.005, min(0.995, v_coord)))

        e_obj = create_mesh_object(f"rex_eyeball_{side}", bm)
        clean_mesh_geometry(e_obj)
        e_obj.data.materials.append(mat_eye)
        assign_const_or_fn_weights(e_obj, {f"eye_{side}": 1.0})
        objs.append(e_obj)

        # 2. Full hollow curved upper eyelid hood built in right-handed (X, Y=look_dir, Z=down) frame!
        # Concentric circle in (Y, Z) (R=0.0218m vs eyeball 0.0198m -> invariant +2.0mm clearance at ALL angles!)
        # Extends deep back into the brow socket (y >= -0.82) to front lip (z <= +0.34) with ZERO clipping!
        l_bm = bmesh.new()
        bmesh.ops.create_uvsphere(l_bm, u_segments=22, v_segments=14, radius=1.0)
        remove_verts = [v for v in l_bm.verts if v.co.z > 0.34 or v.co.y < -0.82]
        bmesh.ops.delete(l_bm, geom=remove_verts, context="VERTS")

        rest_open_rot = Matrix.Rotation(math.radians(-62.0), 3, "X")
        for v in l_bm.verts:
            scaled = Vector((v.co.x * 0.0214, v.co.y * 0.0218, v.co.z * 0.0218))
            v.co = (basis_rh @ (rest_open_rot @ scaled)) + eye_center

        l_obj = create_mesh_object(f"rex_eyelid_{side}", l_bm)
        clean_mesh_geometry(l_obj)
        l_obj.data.materials.append(mat_teal)
        assign_const_or_fn_weights(l_obj, {f"eyelid_{side}": 1.0})
        objs.append(l_obj)

        # 3. Continuous dark-teal Pixar lash-line arch hugging the eyelid front lip (shares mat_deep_teal!)
        # Gently arches upward in the middle so both open AND closed (tickle/pet) eyes have a warm Pixar curve!
        lash_bm = bmesh.new()
        arc_steps = 12
        pts = []
        rads = []
        for i in range(arc_steps + 1):
            t = i / arc_steps
            # Sweeps across front edge (+Y hemisphere in bone-local frame)
            theta = math.radians(-58.0 + 116.0 * t)
            arch_lift = 0.0018 * math.sin(t * math.pi)
            local_pt = Vector((
                math.sin(theta) * 0.0217,
                math.cos(theta) * 0.0221,
                0.0070 - arch_lift,
            ))
            pts.append((basis_rh @ (rest_open_rot @ local_pt)) + eye_center)
            rads.append(0.00085 + 0.00145 * math.sin(t * math.pi))
        add_swept_lash_arch(lash_bm, pts, rads, ring_seg=8)
        lash_obj = create_mesh_object(f"rex_eyelash_{side}", lash_bm)
        clean_mesh_geometry(lash_obj)
        lash_obj.data.materials.append(mat_deep_teal)
        assign_const_or_fn_weights(lash_obj, {f"eyelid_{side}": 1.0})
        objs.append(lash_obj)

    return objs


def build_detail_parts(mat_deep_teal, mat_oral, mat_teeth):
    """
    Builds swept feathery Pixar head tuft, tapered dorsal ridges, embedded toe & finger claws
    (zero detachment!), plump coral tongue, and 4 cute porcelain baby teeth.
    Consolidated into 6 total materials (<= 6 Quest 3 budget)!
    """
    detail_objs = []

    def make_detail(name, blobs, mat, bone_weights, seg=10, rings=7):
        bm = bmesh.new()
        for c, r, rot in blobs:
            add_sculpt_blob(bm, c, r, rot=rot, seg=seg, rings=rings)
        o = create_mesh_object(name, bm)
        clean_mesh_geometry(o)
        o.data.materials.append(mat)
        assign_const_or_fn_weights(o, bone_weights)
        detail_objs.append(o)
        return o

    # 1. Single seamless plump rosy-coral tongue sitting cleanly in lower jaw trough (moves with jaw!)
    t_bm = bmesh.new()

    def tongue_deform(local: Vector, unit: Vector) -> Vector:
        if unit.y < 0:
            t = -unit.y
            local.x *= 1.0 - 0.32 * t
            local.z += 0.0018 * t
        if unit.z > 0:
            local.z -= 0.0018 * math.exp(-((unit.x / 0.25) ** 2))
        return local

    add_sculpt_blob(
        t_bm,
        (0.0, -0.062, 0.2895),
        (0.023, 0.035, 0.0092),
        rot=(0.04, 0.0, 0.0),
        seg=18,
        rings=10,
        deform_fn=tongue_deform,
    )
    t_obj = create_mesh_object("rex_tongue", t_bm)
    clean_mesh_geometry(t_obj)
    t_obj.data.materials.append(mat_oral)
    assign_const_or_fn_weights(t_obj, {"jaw": 1.0})
    detail_objs.append(t_obj)

    # 2. 4 adorable blunt rounded porcelain baby teeth tucked neatly inside upper lip
    tooth_blobs = [
        ((0.011, -0.094, 0.2966), (0.0035, 0.0032, 0.0046), (0.10, 0.0, 0.0)),
        ((-0.011, -0.094, 0.2966), (0.0035, 0.0032, 0.0046), (0.10, 0.0, 0.0)),
        ((0.023, -0.085, 0.2976), (0.0033, 0.0030, 0.0042), (0.08, 0.0, 0.20)),
        ((-0.023, -0.085, 0.2976), (0.0033, 0.0030, 0.0042), (0.08, 0.0, -0.20)),
    ]
    make_detail("rex_baby_teeth", tooth_blobs, mat_teeth, {"head": 1.0}, seg=8, rings=6)

    # 3. Swept Curved Feathery Pixar Head Tuft (7 tapered curved plumes matching concept turnaround!)
    tuft_bm = bmesh.new()
    plume_specs = [
        # Center tall hero plume sweeping gracefully backward
        ([Vector((0.0, -0.022, 0.378)), Vector((0.0, -0.016, 0.396)), Vector((0.0, -0.004, 0.408)), Vector((0.0, 0.012, 0.411))], [0.0095, 0.0082, 0.0055, 0.0020]),
        # Flanking mid-tall jaunty plumes
        ([Vector((0.009, -0.016, 0.376)), Vector((0.013, -0.008, 0.392)), Vector((0.017, 0.004, 0.400)), Vector((0.020, 0.018, 0.399))], [0.0082, 0.0068, 0.0044, 0.0016]),
        ([Vector((-0.009, -0.016, 0.376)), Vector((-0.013, -0.008, 0.392)), Vector((-0.017, 0.004, 0.400)), Vector((-0.020, 0.018, 0.399))], [0.0082, 0.0068, 0.0044, 0.0016]),
        # Forward tiny cheeky cowlick curl
        ([Vector((0.002, -0.032, 0.376)), Vector((0.002, -0.036, 0.388)), Vector((0.003, -0.030, 0.396)), Vector((0.004, -0.018, 0.398))], [0.0068, 0.0056, 0.0038, 0.0015]),
        # Rear-center & side tousled tufts
        ([Vector((0.0, 0.002, 0.374)), Vector((0.0, 0.012, 0.388)), Vector((0.0, 0.024, 0.394)), Vector((0.0, 0.036, 0.392))], [0.0080, 0.0065, 0.0042, 0.0015]),
        ([Vector((0.013, 0.002, 0.372)), Vector((0.019, 0.011, 0.383)), Vector((0.024, 0.021, 0.386))], [0.0062, 0.0045, 0.0015]),
        ([Vector((-0.013, 0.002, 0.372)), Vector((-0.019, 0.011, 0.383)), Vector((-0.024, 0.021, 0.386))], [0.0062, 0.0045, 0.0015]),
    ]
    for pts, rads in plume_specs:
        add_curved_plume(tuft_bm, pts, rads, scale_xy=(0.58, 1.05), ring_seg=9)
    tuft_obj = create_mesh_object("rex_tuft", tuft_bm)
    clean_mesh_geometry(tuft_obj)
    tuft_obj.data.materials.append(mat_deep_teal)
    assign_const_or_fn_weights(tuft_obj, {"head": 1.0})
    detail_objs.append(tuft_obj)

    # 4. 9 tapered organic deep-teal dorsal ridge spines (matching concept turnaround back/side views!)
    def ridge_deform(local: Vector, unit: Vector) -> Vector:
        # Gently taper tip outward for organic Pixar spine crest feel
        if unit.y > 0:
            local.x *= 1.0 - 0.35 * unit.y
            local.z *= 1.0 - 0.25 * unit.y
        return local

    ridge_specs = [
        ((0.0, 0.053, 0.342), (0.0095, 0.016, 0.018), (0.28, 0.0, 0.0), {"head": 1.0}),
        ((0.0, 0.056, 0.303), (0.0095, 0.015, 0.016), (0.12, 0.0, 0.0), {"head": 0.85, "neck": 0.15}),
        ((0.0, 0.046, 0.262), (0.0085, 0.014, 0.014), (0.0, 0.0, 0.0), {"neck": 0.7, "chest": 0.3}),
        ((0.0, 0.066, 0.226), (0.0085, 0.014, 0.013), (-0.25, 0.0, 0.0), {"chest": 0.7, "spine": 0.3}),
        ((0.0, 0.082, 0.192), (0.0085, 0.013, 0.012), (-0.35, 0.0, 0.0), {"spine": 1.0}),
        ((0.0, 0.092, 0.160), (0.0075, 0.012, 0.011), (-0.42, 0.0, 0.0), {"hips": 0.6, "tail_01": 0.4}),
        ((0.0, 0.120, 0.148), (0.0068, 0.011, 0.010), (0.12, 0.0, 0.0), {"tail_01": 0.7, "tail_02": 0.3}),
        ((0.0, 0.154, 0.155), (0.0058, 0.010, 0.009), (0.48, 0.0, 0.0), {"tail_02": 0.8, "tail_03": 0.2}),
        ((0.0, 0.184, 0.178), (0.0048, 0.009, 0.008), (0.85, 0.0, 0.0), {"tail_03": 1.0}),
    ]
    for idx, (c, r, rot, w) in enumerate(ridge_specs):
        rbm = bmesh.new()
        add_sculpt_blob(rbm, c, r, rot=rot, seg=10, rings=7, deform_fn=ridge_deform)
        ro = create_mesh_object(f"rex_ridge_{idx}", rbm)
        clean_mesh_geometry(ro)
        ro.data.materials.append(mat_deep_teal)
        assign_const_or_fn_weights(ro, w)
        detail_objs.append(ro)

    # 5. Embedded dark-teal rounded toe claws & deeply-seated hand finger claws (ZERO floating detachment!)
    for side, sign in [("L", 1.0), ("R", -1.0)]:
        claw_blobs = []
        for tx, ty, yaw in ((-0.017, -0.042, 0.25), (0.0, -0.048, 0.0), (0.017, -0.042, -0.25)):
            claw_blobs.append(((sign * 0.055 + tx, ty, 0.0088), (0.0058, 0.0092, 0.0074), (0.15, 0.0, yaw)))
        make_detail(f"rex_claws_{side}", claw_blobs, mat_deep_teal, {f"foot_{side}": 1.0}, seg=10, rings=7)

        # Seated deeply inside the 100%-forearm-weighted finger tips so claws NEVER detach during trick_rawr!
        hand_claws = [
            ((sign * 0.063, -0.0725, 0.1818), (0.0032, 0.0048, 0.0034), (0.20, 0.0, 0.0)),
            ((sign * 0.050, -0.0725, 0.1818), (0.0032, 0.0048, 0.0034), (0.20, 0.0, 0.0)),
        ]
        make_detail(f"rex_hand_claws_{side}", hand_claws, mat_deep_teal, {f"forearm_{side}": 1.0}, seg=8, rings=6)

    return detail_objs


# ==============================================================================
# 4. STAGE 5 — CLEAN WEIGHTING (ZERO ARM/CLAW DETACHMENT, <=4 INFLUENCES) & 3 MORPHS
# ==============================================================================
def finalize_weights(obj, smooth_factor=0.42, smooth_repeat=2):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
    if smooth_repeat > 0:
        bpy.ops.object.vertex_group_smooth(group_select_mode="ALL", factor=smooth_factor, repeat=smooth_repeat)
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    bpy.ops.object.mode_set(mode="OBJECT")


def skin_seamless_body(body_obj):
    """
    Clean anatomical skinning with STRICT forearm isolation so finger tips move 100% with forearm_L/R
    (completely eliminating the floating hand-claw bug caught by QA harness in trick_rawr!).
    """
    def body_weight_fn(co: Vector):
        x, y, z = co.x, co.y, co.z
        side = "L" if x >= 0 else "R"
        ax = abs(x)

        # 1. Head region (z >= 0.278)
        if z >= 0.278:
            w_head = smoothstep(0.275, 0.296, z)
            return {"head": w_head, "neck": 1.0 - w_head}

        # 2. Stubby arms & hands (100% forearm past y <= -0.048 so hand claws NEVER separate from fingers!)
        if ax > 0.040 and y < -0.012 and 0.168 <= z <= 0.228:
            if y <= -0.048:
                return {f"forearm_{side}": 1.0}
            t_fore = smoothstep(-0.032, -0.048, y)
            t_sh = smoothstep(0.042, 0.052, ax)
            if y < -0.026:
                t_sh = max(t_sh, smoothstep(-0.026, -0.040, y))
            return {
                f"forearm_{side}": t_fore * t_sh,
                f"arm_{side}": (1.0 - t_fore) * t_sh,
                "chest": 1.0 - t_sh,
            }

        # 3. Hind legs & feet (protect center-front lower cream belly from thigh_L/R centerline pinching!)
        if z < 0.142 and y < 0.062 and (z < 0.072 or ax > 0.024):
            w_foot = 1.0 - smoothstep(0.022, 0.040, z)
            w_shin = smoothstep(0.020, 0.038, z) * (1.0 - smoothstep(0.068, 0.088, z))
            w_thigh_raw = smoothstep(0.064, 0.086, z) * (1.0 - smoothstep(0.120, 0.142, z))
            # Smooth hip/belly shield: front center belly (z >= 0.072, |x| < 0.044, y < -0.014) stays on hips!
            if z >= 0.072:
                lat_leg = smoothstep(0.026, 0.048, ax)
                belly_shield = smoothstep(-0.048, -0.016, y)
                leg_mask = max(lat_leg * (0.28 + 0.72 * belly_shield), smoothstep(0.046, 0.060, ax))
                w_thigh = w_thigh_raw * leg_mask
                w_hips = (1.0 - w_foot - w_shin) - w_thigh
                if w_hips < 0.0:
                    w_hips = 0.0
            else:
                w_thigh = w_thigh_raw
                w_hips = 0.0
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
    finalize_weights(body_obj, smooth_factor=0.42, smooth_repeat=2)

    # Re-pin distal hand/finger vertices strictly to forearm_L/R=1.0 after smoothing so claws stay 100% locked!
    for v in body_obj.data.vertices:
        if abs(v.co.x) > 0.042 and v.co.y <= -0.054 and 0.170 <= v.co.z <= 0.210:
            side = "L" if v.co.x >= 0 else "R"
            for vg in body_obj.vertex_groups:
                vg.remove([v.index])
            body_obj.vertex_groups[f"forearm_{side}"].add([v.index], 1.0, "REPLACE")


def add_rex_shape_keys(dino_mesh):
    """
    Adds 4 lightweight Pixar facial morph targets (<= 5 Quest 3 budget):
      1. happy_smile    — lifts cheek corners & plump rosy cheeks warmly upward!
      2. blink_crescent — gently lifts lower cheek rim beneath eyes into a cozy Pixar squint!
      3. puff_cheeks    — cute comedic puffed cheeks right before sneeze_puff & full-tummy decline!
      4. brow_fierce    — cute determined brow furrow for trick_rawr, BUDDY_SPAR & SNOWMAN_SMASH!
    """
    dino_mesh.shape_key_add(name="Basis", from_mix=False)
    sk_smile = dino_mesh.shape_key_add(name="happy_smile", from_mix=False)
    sk_blink = dino_mesh.shape_key_add(name="blink_crescent", from_mix=False)
    sk_puff = dino_mesh.shape_key_add(name="puff_cheeks", from_mix=False)
    sk_brow = dino_mesh.shape_key_add(name="brow_fierce", from_mix=False)

    # Restrict facial morphs strictly to the skin material so eyeballs/eyelids never deform weirdly!
    skin_mat_idx = next(
        (i for i, m in enumerate(dino_mesh.data.materials) if m and m.name == "mat_rex_hero_skin"),
        0,
    )
    skin_verts = set()
    for poly in dino_mesh.data.polygons:
        if poly.material_index == skin_mat_idx:
            for vi in poly.vertices:
                skin_verts.add(vi)

    for idx in skin_verts:
        co = dino_mesh.data.vertices[idx].co
        ax = abs(co.x)
        s = 1.0 if co.x >= 0 else -1.0

        # 1. happy_smile: warm upward lift at mouth corners & rosy cheeks
        d_smile = math.sqrt((ax - 0.048) ** 2 + (co.y + 0.062) ** 2 + (co.z - 0.302) ** 2)
        if d_smile < 0.026:
            t = (1.0 - d_smile / 0.026) ** 2
            sk_smile.data[idx].co.z += 0.0055 * t
            sk_smile.data[idx].co.x += s * 0.0022 * t
            sk_smile.data[idx].co.y += 0.0025 * t

        # 2. blink_crescent: soft lower cheek/lid lift under eyeballs during pet_purr / sleep
        d_lower = math.sqrt((ax - 0.043) ** 2 + (co.y + 0.062) ** 2 + (co.z - 0.308) ** 2)
        if d_lower < 0.024:
            t = (1.0 - d_lower / 0.024) ** 2
            sk_blink.data[idx].co.z += 0.0052 * t
            sk_blink.data[idx].co.y -= 0.0018 * t

        # 3. puff_cheeks: comedic outward puff of plump cheeks before sneeze/roar
        d_puff = math.sqrt((ax - 0.048) ** 2 + (co.y + 0.056) ** 2 + (co.z - 0.305) ** 2)
        if d_puff < 0.028:
            t = (1.0 - d_puff / 0.028) ** 2
            sk_puff.data[idx].co.x += s * 0.0085 * t
            sk_puff.data[idx].co.y -= 0.0025 * t

        # 4. brow_fierce: cute determined supraorbital brow furrow for roar, spar & smash
        d_brow = math.sqrt((ax - 0.038) ** 2 + (co.y + 0.064) ** 2 + (co.z - 0.348) ** 2)
        if d_brow < 0.024:
            t = (1.0 - d_brow / 0.024) ** 2
            sk_brow.data[idx].co.z -= 0.0048 * t
            sk_brow.data[idx].co.y -= 0.0022 * t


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


def render_eevee_studio_shot(filepath: str, cam_pos: Vector, target: Vector, lens: float = 62.0):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    scene = bpy.context.scene
    _configure_studio_render_engine(scene, cycles_samples=24)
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
    morph_names = [k.name for k in dino_mesh.data.shape_keys.key_blocks[1:]] if dino_mesh.data.shape_keys else []

    print("=== rex_baby.glb STUDIO PIXAR + CYCLES BAKE Validation ===")
    print(f"Triangles: {tri_count} (budget <= 20,000)")
    print(f"Materials: {len(dino_mesh.data.materials)} ({', '.join(m.name for m in dino_mesh.data.materials)})")
    print(f"Morphs   : {len(morph_names)} ({', '.join(morph_names)})")
    print(f"Height Z : {min_z:.4f}m .. {max_z:.4f}m (total {max_z - min_z:.4f}m, target ~0.40m)")
    print(f"Depth  Y : {min_y:.4f}m (nose, -Y) .. {max_y:.4f}m (tail, +Y)")
    print(f"Bones ({len(bone_names)}): {', '.join(bone_names)}")
    print(f"NLA Clips ({len(nla_names)}): {', '.join(nla_names)}")
    assert abs(min_z) < 0.002, f"Feet not at Z=0: {min_z}"
    assert tri_count <= 20000, f"Exceeded poly budget: {tri_count}"
    assert len(bone_names) <= 32, f"Exceeded bone budget: {len(bone_names)}"
    assert len(dino_mesh.data.materials) <= 6, f"Too many materials: {len(dino_mesh.data.materials)}"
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

    # Stage 2 & 3: High-res Pixar clay sculpt + clean low-poly retopo
    body_high, body_low = build_seamless_body_high_and_low()
    jaw_high, jaw_low = build_seamless_jaw_high_and_low()

    # Stage 4: High-to-Low Cycles Raytraced AO + 1024^2 Multi-Scale MikkTSpace Normal + 512^2 ORM PBR Bake
    unwrap_and_bake_painterly_cycles([body_low, jaw_low], [body_high, jaw_high], tex_size=1024)

    for ho in (body_high, jaw_high):
        bpy.data.objects.remove(ho, do_unlink=True)

    # Stage 5: Skinning (<= 4 influences, zero detached hand claws!)
    skin_seamless_body(body_low)
    assign_const_or_fn_weights(jaw_low, {"jaw": 1.0})

    # Consolidated <= 6 Quest 3 materials (all upgraded to realistic PBR + clearcoat/sheen!)
    mat_eye = create_pixar_eye_texture()
    mat_teal = create_rex_eyelid_material(tex_size=256)
    mat_deep_teal = make_flat_material("mat_rex_deep_teal", "#1B5B63", roughness=0.36)
    deep_bsdf = mat_deep_teal.node_tree.nodes.get("Principled BSDF")
    if deep_bsdf and "Coat Weight" in deep_bsdf.inputs:
        deep_bsdf.inputs["Coat Weight"].default_value = 0.24
        deep_bsdf.inputs["Coat Roughness"].default_value = 0.24
    mat_oral = make_flat_material("mat_rex_oral", "#E4767E", roughness=0.22)
    oral_bsdf = mat_oral.node_tree.nodes.get("Principled BSDF")
    if oral_bsdf and "Coat Weight" in oral_bsdf.inputs:
        oral_bsdf.inputs["Coat Weight"].default_value = 0.55
        oral_bsdf.inputs["Coat Roughness"].default_value = 0.09
    mat_teeth = make_flat_material("mat_baby_teeth", "#FFFBF0", roughness=0.16)
    teeth_bsdf = mat_teeth.node_tree.nodes.get("Principled BSDF")
    if teeth_bsdf and "Coat Weight" in teeth_bsdf.inputs:
        teeth_bsdf.inputs["Coat Weight"].default_value = 0.45
        teeth_bsdf.inputs["Coat Roughness"].default_value = 0.10

    eye_objs = build_eyes_and_eyelids(mat_eye, mat_teal, mat_deep_teal)
    detail_objs = build_detail_parts(mat_deep_teal, mat_oral, mat_teeth)

    # Guarantee every detail/eyelid/lash/tuft mesh has non-degenerate UVs before join (0 zero-area UV tris!)
    for obj in eye_objs + detail_objs:
        if obj.name.startswith("rex_eyeball_"):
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

    all_parts = [body_low, jaw_low] + eye_objs + detail_objs
    bpy.ops.object.select_all(action="DESELECT")
    for p in all_parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = body_low
    bpy.ops.object.join()
    dino_mesh = bpy.context.view_layer.objects.active
    dino_mesh.name = "rex_baby_mesh"
    dino_mesh.data.name = "rex_baby_mesh_data"

    min_z = min(v.co.z for v in dino_mesh.data.vertices)
    if abs(min_z) > 1e-6:
        for v in dino_mesh.data.vertices:
            v.co.z -= min_z
        dino_mesh.data.update()

    finalize_weights(dino_mesh, smooth_factor=0.0, smooth_repeat=0)
    add_rex_shape_keys(dino_mesh)

    # Stage 5 & 6: 27-Bone Armature + 21 Studio 12-Principles Clips + Synchronized Morphs
    arm_obj = build_armature()
    dino_mesh.parent = arm_obj
    mod = dino_mesh.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj

    build_all_v1_animations(arm_obj, mesh_obj=dino_mesh)
    validate_and_report(dino_mesh, arm_obj)

    export_glb(OUT_GLB)
    print(f"Exported Studio Pixar GLB: {OUT_GLB}")

    # Axis sign assertions (LEARNINGS.md guardrails!)
    def reset_arm_pose():
        for pb in arm_obj.pose.bones:
            pb.location = (0.0, 0.0, 0.0)
            pb.rotation_euler = (0.0, 0.0, 0.0)
            pb.scale = (1.0, 1.0, 1.0)
        if dino_mesh.data.shape_keys:
            for kb in dino_mesh.data.shape_keys.key_blocks[1:]:
                kb.value = 0.0

    for trk in arm_obj.animation_data.nla_tracks:
        trk.mute = True
    if dino_mesh.data.shape_keys and dino_mesh.data.shape_keys.animation_data:
        for trk in dino_mesh.data.shape_keys.animation_data.nla_tracks:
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
    lid_rest_z = arm_obj.pose.bones["eyelid_L"].tail.z
    arm_obj.pose.bones["eyelid_L"].rotation_euler = (math.radians(60), 0.0, 0.0)
    bpy.context.view_layer.update()
    lid_close_z = arm_obj.pose.bones["eyelid_L"].tail.z
    print(f"Eyelid axis verify: rest_z={lid_rest_z:.4f} -> +60deg close_z={lid_close_z:.4f}")
    assert lid_close_z < lid_rest_z - 0.012, f"Eyelid +X must close DOWNWARD! rest={lid_rest_z}, close={lid_close_z}"

    # Verify concentric eyelid-over-eyeball radial clearance (>= 1.5mm at all angles -> ZERO clipping/transparency!)
    lid_mat_idx = next(i for i, m in enumerate(dino_mesh.data.materials) if m and m.name == "mat_eyelid_teal")
    lid_verts_l = {
        vi for p in dino_mesh.data.polygons if p.material_index == lid_mat_idx for vi in p.vertices if dino_mesh.data.vertices[vi].co.x > 0
    }
    min_eye_clr = 1e9
    for deg in (0.0, 30.0, 60.0, 86.0):
        reset_arm_pose()
        arm_obj.pose.bones["eyelid_L"].rotation_euler = (math.radians(deg), 0.0, 0.0)
        bpy.context.view_layer.update()
        deps = bpy.context.evaluated_depsgraph_get()
        ev = dino_mesh.evaluated_get(deps)
        em = ev.to_mesh()
        for vi in lid_verts_l:
            d = (em.vertices[vi].co - EYE_CENTER_L).length - 0.0198
            if d < min_eye_clr:
                min_eye_clr = d
        ev.to_mesh_clear()
    print(f"Eyelid min radial clearance over eyeball across 0..86deg: {min_eye_clr * 1000:.2f} mm")
    assert min_eye_clr >= 0.0015, f"Eyelid clips into eyeball! min_clr={min_eye_clr}"

    # Render clean rest beauty preview
    reset_arm_pose()
    bpy.context.view_layer.update()
    render_eevee_studio_shot(
        OUT_PREVIEW,
        cam_pos=Vector((0.35, -0.68, 0.28)),
        target=Vector((0.0, -0.02, 0.21)),
        lens=64.0,
    )

    # Render mid-roar verification preview (trick_rawr frame 14)
    reset_arm_pose()
    for trk in arm_obj.animation_data.nla_tracks:
        trk.mute = trk.name != "trick_rawr"
    if dino_mesh.data.shape_keys and dino_mesh.data.shape_keys.animation_data:
        for trk in dino_mesh.data.shape_keys.animation_data.nla_tracks:
            trk.mute = trk.name != "trick_rawr"
    bpy.context.scene.frame_set(14)
    bpy.context.view_layer.update()
    render_eevee_studio_shot(
        OUT_ROAR_PREVIEW,
        cam_pos=Vector((0.28, -0.52, 0.32)),
        target=Vector((0.0, -0.04, 0.30)),
        lens=72.0,
    )

    # Render high-angle standing Quest 3 POV of tickle_squirm (head tilted UP + eyes closed!)
    reset_arm_pose()
    for trk in arm_obj.animation_data.nla_tracks:
        trk.mute = trk.name != "tickle_squirm"
    if dino_mesh.data.shape_keys and dino_mesh.data.shape_keys.animation_data:
        for trk in dino_mesh.data.shape_keys.animation_data.nla_tracks:
            trk.mute = trk.name != "tickle_squirm"
    bpy.context.scene.frame_set(7)
    bpy.context.view_layer.update()
    render_eevee_studio_shot(
        os.path.join(os.path.dirname(OUT_PREVIEW), "rex_baby_tickle_high_preview.png"),
        cam_pos=Vector((0.18, -0.44, 0.62)),
        target=Vector((0.0, -0.03, 0.31)),
        lens=68.0,
    )


if __name__ == "__main__":
    main()
