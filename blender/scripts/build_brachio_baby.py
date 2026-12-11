"""
Studio Stylized Pixar Polish — Sky Periwinkle Baby Brachiosaurus (brachio_baby)
High-to-Low Cycles PBR Baked Pixar Clay Sculpt, Graceful 3-Segment Long Neck,
Iconic Forehead Dome, Concentric Eye-Aligned Eyelids, Sculpted Oral Cavity,
Zero-Detach Cream Toenails & 3-Morph 31-Bone Rig (.glb).
Compliant with docs/ASSET_PIPELINE.md and .agents/skills/studio-3d-asset-workflow/SKILL.md
(Three.js WebXR + Meta Quest 3 + Godot 4 OpenXR compatible).

Run via:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/scripts/build_brachio_baby.py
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
from brachio_animations import (  # noqa: E402
    EYE_CENTER_L,
    EYE_CENTER_R,
    EYE_LOOK_L,
    EYE_LOOK_R,
    REQUIRED_CLIPS,
    REQUIRED_SOCKETS,
    build_all_brachio_animations,
    build_armature,
)

REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_GLB = os.path.join(REPO_ROOT, "public", "assets", "models", "brachio_baby.glb")
OUT_PREVIEW_REST = os.path.join(REPO_ROOT, "blender", "work", "brachio_baby_rest_preview.png")
OUT_PREVIEW_STRETCH = os.path.join(REPO_ROOT, "blender", "work", "brachio_baby_stretch_preview.png")
OUT_PREVIEW_ROAR = os.path.join(REPO_ROOT, "blender", "work", "brachio_baby_roar_preview.png")
OUT_PREVIEW_TICKLE = os.path.join(REPO_ROOT, "blender", "work", "brachio_baby_tickle_high_preview.png")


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


def create_mesh_object(name: str, bm):
    mesh = bpy.data.meshes.new(f"{name}_mesh")
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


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
    up_ref = Vector((0.0, 0.0, 1.0)) if abs(z_dir.z) < 0.92 else Vector((1.0, 0.0, 0.0))
    x_dir = up_ref.cross(z_dir).normalized()
    y_dir = z_dir.cross(x_dir).normalized()

    sx, sy = scale_xy
    ring_verts = []
    for ri in range(rings + 1):
        t = ri / rings
        c = a.lerp(b, t)
        rad = r0 * (1.0 - t) + r1 * t
        rv = []
        for si in range(seg):
            ang = (si / seg) * math.tau
            p = c + x_dir * (math.cos(ang) * rad * sx) + y_dir * (math.sin(ang) * rad * sy)
            rv.append(bm.verts.new(p))
        ring_verts.append(rv)

    for ri in range(rings):
        for si in range(seg):
            sn = (si + 1) % seg
            bm.faces.new([ring_verts[ri][si], ring_verts[ri][sn], ring_verts[ri + 1][sn], ring_verts[ri + 1][si]])

    # Rounded end caps
    for end_pt, end_rad, ring_row, flip in ((a, r0, ring_verts[0], True), (b, r1, ring_verts[-1], False)):
        sign = -1.0 if flip else 1.0
        pole = bm.verts.new(end_pt + z_dir * (sign * end_rad * 0.65))
        for si in range(seg):
            sn = (si + 1) % seg
            if flip:
                bm.faces.new([ring_row[sn], ring_row[si], pole])
            else:
                bm.faces.new([ring_row[si], ring_row[sn], pole])


def add_swept_tube(bm, points, radii_xy, seg=20):
    """Smooth watertight swept tube along a 3D spine curve (zero stacked-sphere creases!)."""
    n = len(points)
    ring_verts = []
    prev_x = Vector((1.0, 0.0, 0.0))
    for i, pt in enumerate(points):
        p = Vector(pt)
        if i == 0:
            tang = (Vector(points[1]) - p).normalized()
        elif i == n - 1:
            tang = (p - Vector(points[i - 1])).normalized()
        else:
            tang = (Vector(points[i + 1]) - Vector(points[i - 1])).normalized()
        # Keep x_dir cleanly aligned to world +X for symmetric sagittal tubes
        x_dir = prev_x - tang * prev_x.dot(tang)
        if x_dir.length < 1e-4:
            x_dir = Vector((1.0, 0.0, 0.0))
        x_dir.normalize()
        y_dir = tang.cross(x_dir).normalized()
        prev_x = x_dir

        rx, ry = radii_xy[i]
        rv = []
        for si in range(seg):
            ang = (si / seg) * math.tau
            v_pos = p + x_dir * (math.cos(ang) * rx) + y_dir * (math.sin(ang) * ry)
            rv.append(bm.verts.new(v_pos))
        ring_verts.append(rv)

    for i in range(n - 1):
        for si in range(seg):
            sn = (si + 1) % seg
            bm.faces.new([ring_verts[i][si], ring_verts[i][sn], ring_verts[i + 1][sn], ring_verts[i + 1][si]])

    # End caps
    c0 = bm.verts.new(Vector(points[0]))
    c1 = bm.verts.new(Vector(points[-1]))
    for si in range(seg):
        sn = (si + 1) % seg
        bm.faces.new([ring_verts[0][sn], ring_verts[0][si], c0])
        bm.faces.new([ring_verts[-1][si], ring_verts[-1][sn], c1])


def add_swept_lash_arch(bm, pts, rads, ring_seg=8):
    n = len(pts)
    rings = []
    for i in range(n):
        p = pts[i]
        tang = (pts[min(n - 1, i + 1)] - pts[max(0, i - 1)]).normalized()
        ref = Vector((0.0, 0.0, 1.0)) if abs(tang.z) < 0.9 else Vector((1.0, 0.0, 0.0))
        u_dir = ref.cross(tang).normalized()
        v_dir = tang.cross(u_dir).normalized()
        r = rads[i]
        ring = []
        for s in range(ring_seg):
            a = (s / ring_seg) * math.tau
            ring.append(bm.verts.new(p + (u_dir * math.cos(a) + v_dir * math.sin(a)) * r))
        rings.append(ring)
    for i in range(n - 1):
        for s in range(ring_seg):
            sn = (s + 1) % ring_seg
            bm.faces.new([rings[i][s], rings[i][sn], rings[i + 1][sn], rings[i + 1][s]])
    p0 = bm.verts.new(pts[0])
    p1 = bm.verts.new(pts[-1])
    for s in range(ring_seg):
        sn = (s + 1) % ring_seg
        bm.faces.new([rings[0][sn], rings[0][s], p0])
        bm.faces.new([rings[-1][s], rings[-1][sn], p1])


def assign_const_or_fn_weights(obj, spec):
    obj.vertex_groups.clear()
    if isinstance(spec, dict):
        for bname, w in spec.items():
            vg = obj.vertex_groups.new(name=bname)
            vg.add([v.index for v in obj.data.vertices], float(w), "REPLACE")
        return
    groups = {}
    for v in obj.data.vertices:
        wmap = spec(v.co)
        total = sum(max(0.0, float(val)) for val in wmap.values())
        if total <= 1e-8:
            continue
        for bname, w in wmap.items():
            wf = max(0.0, float(w)) / total
            if wf <= 1e-5:
                continue
            if bname not in groups:
                groups[bname] = obj.vertex_groups.new(name=bname)
            groups[bname].add([v.index], wf, "REPLACE")


# ==============================================================================
# 1. STAGE 2 & 3 — HIGH-RES PIXAR CLAY SCULPT & CLEAN LOW-POLY RETOPO
# ==============================================================================
def _carve_brachio_facial_details(obj):
    """Carves deep orbital eye sockets, nasal-arch nostrils, nasal bridge swoop, temporal/ear hollows, lip line & flat soles."""
    for v in obj.data.vertices:
        p = v.co.copy()
        ax = abs(p.x)

        # 1. Snugly nestled elliptical orbital sockets around EYE_CENTER_L/R (centered pupils, ZERO bug-eye bulge!)
        for eye_c in (EYE_CENTER_L, EYE_CENTER_R):
            rel = p - eye_c
            d_eye = math.sqrt(rel.x * rel.x + rel.y * rel.y + (rel.z / 1.08) ** 2)
            if d_eye < 0.0241:
                push = smoothstep_scalar(0.0241, 0.0131, d_eye)
                inward = Vector((-0.44 if eye_c.x > 0 else 0.44, 0.89, -0.02)).normalized()
                p += inward * (0.0135 * push)

        # 2. Cute sculpted Brachiosaurus high nasal-arch nostrils (gentle natural openings, zero harsh dots!)
        for sx in (-1.0, 1.0):
            nos = Vector((sx * 0.0155, -0.156, 0.405))
            dn = (p - nos).length
            if dn < 0.0072:
                dp = smoothstep_scalar(0.0072, 0.0018, dn)
                p += Vector((-sx * 0.34, 0.84, -0.32)).normalized() * (0.0044 * dp)

        # 2b. Subtle anatomical concave nasal-bridge saddle between the high crest and the rounded herbivore muzzle!
        if p.y < -0.150 and p.y > -0.184 and p.z > 0.388 and p.z < 0.422 and ax < 0.025:
            t_sad = (
                math.sin(smoothstep_scalar(-0.150, -0.184, p.y) * math.pi)
                * (1.0 - smoothstep_scalar(0.008, 0.025, ax))
                * smoothstep_scalar(0.388, 0.402, p.z)
            )
            p.z -= 0.0040 * t_sad

        # 2c. Subtle cranial temporal hollow & tympanic ear dimple behind jaw hinge (real dinosaur skull structure!)
        for sx in (-1.0, 1.0):
            # Temporal hollow behind upper brow
            tmp_c = Vector((sx * 0.044, -0.098, 0.414))
            dt = (p - tmp_c).length
            if dt < 0.018:
                p.x -= sx * 0.0036 * smoothstep_scalar(0.018, 0.004, dt)
            # Subtle tympanic ear dimple behind jaw corner
            ear_c = Vector((sx * 0.042, -0.094, 0.388))
            de = (p - ear_c).length
            if de < 0.0085:
                p.x -= sx * 0.0038 * smoothstep_scalar(0.0085, 0.0020, de)

        # 3. Sculpted anatomical horizontal elephantine ankle/wrist & knee/elbow skin folds on all 4 legs!
        if 0.020 < p.z < 0.090 and ax > 0.025 and (p.y < -0.022 or p.y > 0.022):
            leg_cx = 0.055 if p.x >= 0 else -0.055
            leg_cy = -0.068 if p.y < 0 else 0.066
            rad_v = Vector((p.x - leg_cx, p.y - leg_cy, 0.0))
            if rad_v.length > 1e-4:
                # Ankle cuff creases (z = 0.022..0.064)
                t_ank = smoothstep_scalar(0.020, 0.032, p.z) * (1.0 - smoothstep_scalar(0.052, 0.064, p.z))
                ank_wave = math.sin((p.z - 0.020) * 320.0 + p.y * 18.0) * t_ank
                # Subtle knee/elbow joint flex folds (z = 0.064..0.088)
                t_jnt = smoothstep_scalar(0.062, 0.070, p.z) * (1.0 - smoothstep_scalar(0.082, 0.090, p.z))
                jnt_wave = math.sin((p.z - 0.062) * 240.0) * t_jnt * 0.65
                p += rad_v.normalized() * (0.0014 * (ank_wave + jnt_wave))

        # 4. Soft organic curved throat & neck-flex leather skin rings (strictly on neck width, ZERO shoulder cut!)
        if 0.172 < p.z < 0.340 and p.y < -0.055 and ax < 0.044:
            t_nf_z = smoothstep_scalar(0.172, 0.200, p.z) * (1.0 - smoothstep_scalar(0.312, 0.340, p.z))
            t_nf_y = smoothstep_scalar(-0.055, -0.082, p.y)
            t_nf_x = 1.0 - smoothstep_scalar(0.022, 0.044, ax)
            neck_fold = math.sin((p.z - 0.172 + ax * 0.16) * 215.0) * t_nf_z * t_nf_y * t_nf_x
            p.y -= 0.0011 * neck_fold
            p.x *= 1.0 + 0.015 * neck_fold

        # 5. Recessed upper oral cavity & warm unmistakable upturned Pixar-friendly smile curve!
        if p.y < -0.120 and p.z > 0.344 and p.z < 0.384 and ax < 0.042:
            smile_y = 0.362 + 0.0185 * smoothstep_scalar(0.010, 0.035, ax)
            if p.z < smile_y and p.y < -0.128:
                t_mouth = smoothstep_scalar(-0.128, -0.182, p.y) * smoothstep_scalar(0.040, 0.016, ax)
                p.z += 0.0135 * t_mouth * smoothstep_scalar(0.348, smile_y, p.z)

        # 6. Crisp flat grounded elephantine foot soles at Z = 0.000
        if p.z < 0.005:
            p.z = max(0.0, p.z * 0.32)

        v.co = p
    obj.data.update()


def build_brachio_body_high_and_low():
    """Builds unified high-detail realistic-cute Baby Brachiosaurus body, nasal arch, dorsal ridge & elephantine legs."""
    bm = bmesh.new()

    # A. Anatomical baby sauropod torso (high Brachiosaurus shoulders sloping to muscular hips & ribcage!)
    add_sculpt_blob(bm, (0.0, 0.006, 0.146), (0.077, 0.112, 0.069), rot=(-0.12, 0.0, 0.0), seg=26, rings=18)
    add_sculpt_blob(bm, (0.0, -0.058, 0.162), (0.072, 0.070, 0.066), seg=24, rings=16)
    add_sculpt_blob(bm, (0.0, 0.064, 0.136), (0.071, 0.068, 0.061), seg=24, rings=16)
    # Soft chest brisket & rounded ribcage/belly transition
    add_sculpt_blob(bm, (0.0, -0.072, 0.124), (0.058, 0.056, 0.044), seg=20, rings=14)
    # Sculpted muscular scapula (shoulder blades) & pelvic haunches for lifelike form!
    for sx in (-1.0, 1.0):
        add_sculpt_blob(bm, (sx * 0.048, -0.058, 0.162), (0.032, 0.044, 0.044), rot=(0.18, sx * -0.14, 0.0), seg=16, rings=12)
        add_sculpt_blob(bm, (sx * 0.052, 0.062, 0.144), (0.033, 0.044, 0.038), rot=(-0.12, sx * 0.12, 0.0), seg=16, rings=12)

    # B. Graceful curving 3-segment baby long neck (continuous swept tube -> zero creases!)
    neck_pts = [
        (0.0, -0.066, 0.160),
        (0.0, -0.082, 0.194),
        (0.0, -0.094, 0.232),
        (0.0, -0.099, 0.270),
        (0.0, -0.098, 0.308),
        (0.0, -0.094, 0.344),
        (0.0, -0.092, 0.376),
    ]
    neck_rads = [
        (0.055, 0.060),
        (0.045, 0.050),
        (0.038, 0.042),
        (0.034, 0.038),
        (0.032, 0.035),
        (0.031, 0.033),
        (0.033, 0.034),
    ]
    add_swept_tube(bm, neck_pts, neck_rads, seg=24)

    # C. Option A (Pixar Cozy) Head: Smooth Cranial Dome + Nestled Temples + Sleek Muzzle + Smiling Cheeks!
    # 1. Full rounded cranial vault & dome (smooth crown Z ~ 0.464, wraps seamlessly around nestled eyes!)
    add_sculpt_blob(bm, (0.0, -0.104, 0.412), (0.048, 0.054, 0.044), seg=26, rings=18)
    add_sculpt_blob(bm, (0.0, -0.108, 0.436), (0.040, 0.046, 0.027), rot=(0.08, 0.0, 0.0), seg=24, rings=16)
    # 2. Iconic Brachiosaurus forward-sweeping rounded nasal crest arch
    add_sculpt_blob(bm, (0.0, -0.126, 0.440), (0.026, 0.036, 0.025), rot=(0.24, 0.0, 0.0), seg=22, rings=14)
    add_sculpt_blob(bm, (0.0, -0.145, 0.425), (0.019, 0.026, 0.020), rot=(0.50, 0.0, 0.0), seg=18, rings=12)
    # 3. Graceful sleek lower-set herbivore muzzle (keeps full round centered irises 100% clear above cheeks!)
    add_sculpt_blob(bm, (0.0, -0.156, 0.382), (0.034, 0.038, 0.019), rot=(0.05, 0.0, 0.0), seg=22, rings=14)
    add_sculpt_blob(bm, (0.0, -0.181, 0.381), (0.027, 0.024, 0.015), rot=(0.04, 0.0, 0.0), seg=20, rings=14)
    # 4. Outer orbital temple cradle + smooth dome brows + smiling cheek-apples cleanly below eye rim!
    for sx in (-1.0, 1.0):
        # Smooth lateral temple wrap cradling outside of eyeball (eliminates frog-eye side bulge!)
        add_sculpt_blob(bm, (sx * 0.039, -0.120, 0.410), (0.015, 0.023, 0.020), rot=(0.0, 0.0, sx * -0.16), seg=16, rings=10)
        # Cheerful upturned smiling upper lip corner
        add_sculpt_blob(bm, (sx * 0.027, -0.156, 0.378), (0.0115, 0.024, 0.0086), rot=(-0.18, 0.0, sx * -0.22), seg=12, rings=8)
        # Soft gentle arched brow smoothly blended into cranial dome (ZERO lumpy forehead knobs!)
        add_sculpt_blob(bm, (sx * 0.027, -0.123, 0.432), (0.015, 0.020, 0.0070), rot=(-0.05, sx * -0.06, sx * 0.03), seg=16, rings=10)
        # Soft nostril rim arch framing each high nasal-arch nostril
        add_sculpt_blob(bm, (sx * 0.0155, -0.156, 0.408), (0.0055, 0.0085, 0.0060), rot=(0.32, 0.0, sx * 0.22), seg=12, rings=8)
        # Warm smiling cheek-apple seated cleanly BELOW the lower eye rim (smiles upward without clipping pupil!)
        add_sculpt_blob(bm, (sx * 0.034, -0.135, 0.382), (0.0175, 0.0215, 0.0125), rot=(-0.08, sx * -0.06, sx * -0.08), seg=16, rings=10)
        # Muscular jaw-hinge / masseter cheek plane flowing smoothly back toward ear & neck
        add_sculpt_blob(bm, (sx * 0.036, -0.108, 0.386), (0.016, 0.022, 0.017), seg=14, rings=10)
    # Soft throat / gular transition under chin flowing into the long neck
    add_sculpt_blob(bm, (0.0, -0.108, 0.365), (0.028, 0.026, 0.018), seg=16, rings=10)

    # D. Anatomical Elephantine Sauropod Legs (deltoid/thigh muscle, knee/elbow taper, flared cushioned foot pads!)
    for sx in (-1.0, 1.0):
        # Front leg: muscular shoulder -> tapered forearm -> subtle wrist -> flared elephantine foot pad
        add_sculpt_blob(bm, (sx * 0.044, -0.066, 0.134), (0.041, 0.044, 0.044), seg=18, rings=12)
        add_sculpt_capsule(bm, (sx * 0.049, -0.065, 0.136), (sx * 0.055, -0.062, 0.072), 0.035, 0.028, seg=18, rings=8)
        # Subtle elbow joint bulge on back of front leg
        add_sculpt_blob(bm, (sx * 0.055, -0.056, 0.076), (0.022, 0.020, 0.022), seg=12, rings=8)
        add_sculpt_capsule(bm, (sx * 0.055, -0.064, 0.072), (sx * 0.056, -0.070, 0.024), 0.028, 0.025, seg=18, rings=8)
        # Flared cushioned elephantine front foot pad
        add_sculpt_blob(bm, (sx * 0.056, -0.074, 0.016), (0.032, 0.036, 0.018), seg=18, rings=10)

        # Hind leg: muscular haunch/thigh -> distinct knee -> tapered shin -> flared cushioned hind foot pad
        add_sculpt_blob(bm, (sx * 0.047, 0.064, 0.128), (0.044, 0.048, 0.044), seg=18, rings=12)
        add_sculpt_capsule(bm, (sx * 0.050, 0.065, 0.130), (sx * 0.056, 0.058, 0.070), 0.037, 0.029, seg=18, rings=8)
        # Subtle forward knee contour
        add_sculpt_blob(bm, (sx * 0.056, 0.054, 0.074), (0.023, 0.021, 0.022), seg=12, rings=8)
        add_sculpt_capsule(bm, (sx * 0.056, 0.062, 0.070), (sx * 0.056, 0.070, 0.024), 0.029, 0.025, seg=18, rings=8)
        # Flared cushioned hind foot pad
        add_sculpt_blob(bm, (sx * 0.056, 0.066, 0.016), (0.033, 0.037, 0.018), seg=18, rings=10)

    # E. Graceful Slightly Longer Tapering Sauropod Tail (natural living S-curve!)
    tail_pts = [
        (0.0, 0.095, 0.132),
        (0.0, 0.138, 0.120),
        (0.0, 0.184, 0.115),
        (0.0, 0.228, 0.122),
        (0.0, 0.266, 0.138),
        (0.0, 0.294, 0.158),
    ]
    tail_rads = [
        (0.048, 0.046),
        (0.036, 0.034),
        (0.026, 0.025),
        (0.018, 0.017),
        (0.011, 0.011),
        (0.0055, 0.0055),
    ]
    add_swept_tube(bm, tail_pts, tail_rads, seg=18)

    # F. Subtle Sculpted Dorsal Osteoderm / Pebble Ridge Tubercles down Back of Neck, Spine & Tail!
    dorsal_nodes = [
        # Back of long neck
        ((0.0, -0.064, 0.354), (0.0075, 0.0095, 0.0095)),
        ((0.0, -0.065, 0.324), (0.0085, 0.0110, 0.0105)),
        ((0.0, -0.066, 0.292), (0.0095, 0.0120, 0.0115)),
        ((0.0, -0.064, 0.258), (0.0105, 0.0130, 0.0125)),
        ((0.0, -0.058, 0.224), (0.0115, 0.0145, 0.0135)),
        # High Brachiosaurus shoulder hump & spine
        ((0.0, -0.044, 0.214), (0.0130, 0.0165, 0.0130)),
        ((0.0, -0.012, 0.212), (0.0135, 0.0175, 0.0125)),
        ((0.0, 0.022, 0.206), (0.0130, 0.0170, 0.0120)),
        ((0.0, 0.056, 0.197), (0.0120, 0.0160, 0.0115)),
        ((0.0, 0.088, 0.184), (0.0105, 0.0145, 0.0105)),
        # Tail ridge taper
        ((0.0, 0.120, 0.163), (0.0090, 0.0130, 0.0095)),
        ((0.0, 0.154, 0.146), (0.0075, 0.0115, 0.0082)),
        ((0.0, 0.188, 0.137), (0.0062, 0.0100, 0.0070)),
        ((0.0, 0.222, 0.138), (0.0050, 0.0085, 0.0058)),
    ]
    for dpos, drad in dorsal_nodes:
        add_sculpt_blob(bm, dpos, drad, seg=12, rings=8)

    body_high = create_mesh_object("brachio_body_high", bm)

    # High-res seamless Voxel Remesh (0.0040m captures brow arches, dorsal pebbles & ankle folds crisply!)
    bpy.context.view_layer.objects.active = body_high
    mod_rem = body_high.modifiers.new(name="VoxelHigh", type="REMESH")
    mod_rem.mode = "VOXEL"
    mod_rem.voxel_size = 0.0040
    mod_rem.use_smooth_shade = True
    bpy.ops.object.modifier_apply(modifier=mod_rem.name)

    mod_sm = body_high.modifiers.new(name="SmoothHigh", type="SMOOTH")
    mod_sm.factor = 0.54
    mod_sm.iterations = 7
    bpy.ops.object.modifier_apply(modifier=mod_sm.name)

    _carve_brachio_facial_details(body_high)

    mod_sm2 = body_high.modifiers.new(name="SmoothCarve", type="SMOOTH")
    mod_sm2.factor = 0.45
    mod_sm2.iterations = 3
    bpy.ops.object.modifier_apply(modifier=mod_sm2.name)
    clean_mesh_geometry(body_high)

    # Stage 3: Clean low-poly copy (~13,400 tris for body so total stays ~17,500 <= 20,000!)
    body_low = body_high.copy()
    body_low.data = body_high.data.copy()
    body_low.name = "brachio_body_low"
    bpy.context.collection.objects.link(body_low)
    bpy.context.view_layer.objects.active = body_low

    cur_tris = sum(len(p.vertices) - 2 for p in body_low.data.polygons)
    target_tris = 13400
    if cur_tris > target_tris:
        mod_dec = body_low.modifiers.new(name="DecimateLow", type="DECIMATE")
        mod_dec.decimate_type = "COLLAPSE"
        mod_dec.ratio = max(0.08, min(1.0, target_tris / float(cur_tris)))
        mod_dec.use_collapse_triangulate = False
        bpy.ops.object.modifier_apply(modifier=mod_dec.name)
    clean_mesh_geometry(body_low)

    return body_high, body_low


def build_brachio_jaw_high_and_low():
    """Builds sleek articulated smiling herbivore lower jaw & chin snugly seated under snout."""
    bm = bmesh.new()
    add_sculpt_blob(bm, (0.0, -0.152, 0.366), (0.028, 0.033, 0.010), rot=(0.04, 0.0, 0.0), seg=18, rings=12)
    add_sculpt_blob(bm, (0.0, -0.178, 0.368), (0.022, 0.020, 0.0085), seg=16, rings=10)
    jaw_high = create_mesh_object("brachio_jaw_high", bm)

    bpy.context.view_layer.objects.active = jaw_high
    mod_rem = jaw_high.modifiers.new(name="VoxelJaw", type="REMESH")
    mod_rem.mode = "VOXEL"
    mod_rem.voxel_size = 0.0036
    mod_rem.use_smooth_shade = True
    bpy.ops.object.modifier_apply(modifier=mod_rem.name)

    mod_sm = jaw_high.modifiers.new(name="SmoothJaw", type="SMOOTH")
    mod_sm.factor = 0.50
    mod_sm.iterations = 3
    bpy.ops.object.modifier_apply(modifier=mod_sm.name)

    # Subtle interior dish so coral palate & tongue sit cleanly inside when open!
    for v in jaw_high.data.vertices:
        p = v.co
        if p.z > 0.364 and abs(p.x) < 0.026 and p.y < -0.125 and p.y > -0.168:
            p.z -= 0.0045 * smoothstep_scalar(0.026, 0.010, abs(p.x))
    jaw_high.data.update()
    clean_mesh_geometry(jaw_high)

    jaw_low = jaw_high.copy()
    jaw_low.data = jaw_high.data.copy()
    jaw_low.name = "brachio_jaw_low"
    bpy.context.collection.objects.link(jaw_low)
    bpy.context.view_layer.objects.active = jaw_low

    cur_tris = sum(len(p.vertices) - 2 for p in jaw_low.data.polygons)
    target_tris = 950
    if cur_tris > target_tris:
        mod_dec = jaw_low.modifiers.new(name="DecimateJaw", type="DECIMATE")
        mod_dec.ratio = max(0.10, min(1.0, target_tris / float(cur_tris)))
        bpy.ops.object.modifier_apply(modifier=mod_dec.name)
    clean_mesh_geometry(jaw_low)

    return jaw_high, jaw_low


# ==============================================================================
# 2. STAGE 4 — CYCLES HIGH-TO-LOW PBR BAKING (REALISTIC POLYGONAL SAUROPOD HIDE!)
# ==============================================================================
def build_sauropod_pebbled_high_material(emit_height: bool = False):
    """
    Studio Realistic Multi-Scale Living Sauropod Hide in 3D Object Space (ZERO UV seams!):
    - Fine, supple interlocking reptilian tubercle scales via Voronoi `DISTANCE_TO_EDGE` + plump `F1` domes:
      * Primary body/neck/leg dermal pebbles (Scale = 148 -> ~6.7 mm living baby scales, ZERO cracked flagstones!)
      * Fine delicate facial/snout/brow micro-scales (Scale = 215 -> ~4.6 mm!)
      * Sparse authentic sauropod dorsal/flank osteoderm feature scales (Scale = 66, organically scattered along back/shoulders!)
      * Supple curved horizontal leather hide creases + fine dry-leather micro-pore grain inside every scale dome!
      * Smooth mucosal mouth-cavity attenuation so the inner pink palate stays glossy & soft (ZERO bumpy inner mouth!)
    - When `emit_height=True`, packs 3 pixel-aligned masks into RGB for Cycles bake:
      * R = plump scale crown height [0..1]
      * G = fine inter-scale crevice gutter [0..1]
      * B = per-scale constant random ID [0..1] (for natural scale-by-scale pigment & marking shimmer!)
    """
    mat = bpy.data.materials.new("BrachioScaleMasks" if emit_height else "BrachioHighSauropodMat")
    nt = mat.node_tree
    nt.nodes.clear()

    out_n = nt.nodes.new("ShaderNodeOutputMaterial")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep_xyz = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Object"], sep_xyz.inputs["Vector"])

    # Gentle organic domain-warp so scales flow naturally around anatomy instead of rigid tiling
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

    # 1. Primary Fine Living Dermal Pebble Scales (Scale = 148 -> organic baby sauropod hide!)
    vor_edge = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_edge.feature = "DISTANCE_TO_EDGE"
    vor_edge.inputs["Scale"].default_value = 148.0
    vor_edge.inputs["Randomness"].default_value = 0.88
    nt.links.new(warp_mix.outputs["Result"], vor_edge.inputs["Vector"])

    vor_f1 = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_f1.feature = "F1"
    vor_f1.inputs["Scale"].default_value = 148.0
    vor_f1.inputs["Randomness"].default_value = 0.88
    nt.links.new(warp_mix.outputs["Result"], vor_f1.inputs["Vector"])

    # Soft, plump living tubercle profile (NOT sharp cracked ceramic tiles!)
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

    # 52% plump dome + 48% beveled edge -> tactile living reptile pebbles!
    scale_primary = nt.nodes.new("ShaderNodeMix")
    scale_primary.data_type = "FLOAT"
    scale_primary.inputs["Factor"].default_value = 0.52
    nt.links.new(edge_bevel.outputs["Result"], scale_primary.inputs["A"])
    nt.links.new(f1_dome.outputs["Result"], scale_primary.inputs["B"])

    # 2. Fine Delicate Facial & Ventral Bead Scales (Scale = 215 -> smooth cute snout, brow & soft throat!)
    vor_fine_edge = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_fine_edge.feature = "DISTANCE_TO_EDGE"
    vor_fine_edge.inputs["Scale"].default_value = 215.0
    vor_fine_edge.inputs["Randomness"].default_value = 0.88
    nt.links.new(warp_mix.outputs["Result"], vor_fine_edge.inputs["Vector"])

    vor_fine_f1 = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_fine_f1.feature = "F1"
    vor_fine_f1.inputs["Scale"].default_value = 215.0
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
    scale_fine.inputs["Factor"].default_value = 0.54
    nt.links.new(fine_bevel.outputs["Result"], scale_fine.inputs["A"])
    nt.links.new(fine_dome.outputs["Result"], scale_fine.inputs["B"])

    # 3. Sparse Authentic Sauropod Feature Tubercles (Scale = 68, scattered gently on dorsal back/flanks/shoulders!)
    vor_feat = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_feat.feature = "F1"
    vor_feat.inputs["Scale"].default_value = 68.0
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

    # Patch noise so feature tubercles appear organically in scattered clusters, not everywhere
    feat_patch = nt.nodes.new("ShaderNodeTexNoise")
    feat_patch.inputs["Scale"].default_value = 16.0
    feat_patch.inputs["Detail"].default_value = 2.0
    nt.links.new(tc.outputs["Object"], feat_patch.inputs["Vector"])

    feat_patch_mask = nt.nodes.new("ShaderNodeMapRange")
    feat_patch_mask.interpolation_type = "SMOOTHSTEP"
    feat_patch_mask.clamp = True
    feat_patch_mask.inputs["From Min"].default_value = 0.52
    feat_patch_mask.inputs["From Max"].default_value = 0.74
    feat_patch_mask.inputs["To Min"].default_value = 0.0
    feat_patch_mask.inputs["To Max"].default_value = 0.34
    nt.links.new(feat_patch.outputs["Fac"], feat_patch_mask.inputs["Value"])

    # Keep feature tubercles off the face (z < 0.34)
    body_only_z = nt.nodes.new("ShaderNodeMapRange")
    body_only_z.interpolation_type = "SMOOTHSTEP"
    body_only_z.clamp = True
    body_only_z.inputs["From Min"].default_value = 0.32
    body_only_z.inputs["From Max"].default_value = 0.37
    body_only_z.inputs["To Min"].default_value = 1.0
    body_only_z.inputs["To Max"].default_value = 0.0
    nt.links.new(sep_xyz.outputs["Z"], body_only_z.inputs["Value"])

    feat_weight = nt.nodes.new("ShaderNodeMath")
    feat_weight.operation = "MULTIPLY"
    nt.links.new(feat_patch_mask.outputs["Result"], feat_weight.inputs[0])
    nt.links.new(body_only_z.outputs["Result"], feat_weight.inputs[1])

    # Face mask (z > 0.350 and y < -0.095 -> blend smoothly into finer delicate facial micro-scales!)
    face_z = nt.nodes.new("ShaderNodeMapRange")
    face_z.interpolation_type = "SMOOTHSTEP"
    face_z.clamp = True
    face_z.inputs["From Min"].default_value = 0.345
    face_z.inputs["From Max"].default_value = 0.388
    face_z.inputs["To Min"].default_value = 0.0
    face_z.inputs["To Max"].default_value = 1.0
    nt.links.new(sep_xyz.outputs["Z"], face_z.inputs["Value"])

    face_y = nt.nodes.new("ShaderNodeMapRange")
    face_y.interpolation_type = "SMOOTHSTEP"
    face_y.clamp = True
    face_y.inputs["From Min"].default_value = -0.095
    face_y.inputs["From Max"].default_value = -0.145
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
    body_vs_face_fac.inputs["To Max"].default_value = 0.85
    nt.links.new(face_mask.outputs["Value"], body_vs_face_fac.inputs["Value"])

    scale_base = nt.nodes.new("ShaderNodeMix")
    scale_base.data_type = "FLOAT"
    nt.links.new(body_vs_face_fac.outputs["Result"], scale_base.inputs["Factor"])
    nt.links.new(scale_primary.outputs["Result"], scale_base.inputs["A"])
    nt.links.new(scale_fine.outputs["Result"], scale_base.inputs["B"])

    # Layer subtle larger feature tubercles smoothly on top of ground pebble scales!
    scale_regional = nt.nodes.new("ShaderNodeMix")
    scale_regional.data_type = "FLOAT"
    nt.links.new(feat_weight.outputs["Value"], scale_regional.inputs["Factor"])
    nt.links.new(scale_base.outputs["Result"], scale_regional.inputs["A"])
    nt.links.new(feat_dome.outputs["Result"], scale_regional.inputs["B"])

    # 4. Supple Organic Horizontal Leather Hide Creases + Fine Dry-Leather Micro-Pore Grain!
    wave_creases = nt.nodes.new("ShaderNodeTexWave")
    wave_creases.wave_type = "BANDS"
    wave_creases.bands_direction = "Z"
    wave_creases.wave_profile = "SIN"
    wave_creases.inputs["Scale"].default_value = 34.0
    wave_creases.inputs["Distortion"].default_value = 4.2
    wave_creases.inputs["Detail"].default_value = 3.0
    wave_creases.inputs["Detail Scale"].default_value = 2.0
    nt.links.new(tc.outputs["Object"], wave_creases.inputs["Vector"])

    micro_grain = nt.nodes.new("ShaderNodeTexNoise")
    micro_grain.inputs["Scale"].default_value = 310.0
    micro_grain.inputs["Detail"].default_value = 5.0
    micro_grain.inputs["Roughness"].default_value = 0.58
    nt.links.new(tc.outputs["Object"], micro_grain.inputs["Vector"])

    mix_crease = nt.nodes.new("ShaderNodeMix")
    mix_crease.data_type = "FLOAT"
    mix_crease.inputs["Factor"].default_value = 0.14
    nt.links.new(scale_regional.outputs["Result"], mix_crease.inputs["A"])
    nt.links.new(wave_creases.outputs["Fac"], mix_crease.inputs["B"])

    height_final = nt.nodes.new("ShaderNodeMix")
    height_final.data_type = "FLOAT"
    height_final.inputs["Factor"].default_value = 0.11
    nt.links.new(mix_crease.outputs["Result"], height_final.inputs["A"])
    nt.links.new(micro_grain.outputs["Fac"], height_final.inputs["B"])

    if emit_height:
        # Clean narrow inter-scale crevice mask (soft living seams, NOT thick tile mortar!)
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

        # Per-scale constant random ID from Voronoi Color R channel (unique flat ID per scale!)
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

    # Smooth oral-cavity bump attenuation so pink palate & inner jaw are smooth wet flesh, NOT scaly!
    abs_x = nt.nodes.new("ShaderNodeMath")
    abs_x.operation = "ABSOLUTE"
    nt.links.new(sep_xyz.outputs["X"], abs_x.inputs[0])

    oral_x = nt.nodes.new("ShaderNodeMapRange")
    oral_x.clamp = True
    oral_x.inputs["From Min"].default_value = 0.018
    oral_x.inputs["From Max"].default_value = 0.028
    oral_x.inputs["To Min"].default_value = 1.0
    oral_x.inputs["To Max"].default_value = 0.0
    nt.links.new(abs_x.outputs["Value"], oral_x.inputs["Value"])

    oral_y_lo = nt.nodes.new("ShaderNodeMapRange")
    oral_y_lo.clamp = True
    oral_y_lo.inputs["From Min"].default_value = -0.122
    oral_y_lo.inputs["From Max"].default_value = -0.135
    oral_y_lo.inputs["To Min"].default_value = 0.0
    oral_y_lo.inputs["To Max"].default_value = 1.0
    nt.links.new(sep_xyz.outputs["Y"], oral_y_lo.inputs["Value"])

    oral_y_hi = nt.nodes.new("ShaderNodeMapRange")
    oral_y_hi.clamp = True
    oral_y_hi.inputs["From Min"].default_value = -0.172
    oral_y_hi.inputs["From Max"].default_value = -0.184
    oral_y_hi.inputs["To Min"].default_value = 1.0
    oral_y_hi.inputs["To Max"].default_value = 0.0
    nt.links.new(sep_xyz.outputs["Y"], oral_y_hi.inputs["Value"])

    oral_z_lo = nt.nodes.new("ShaderNodeMapRange")
    oral_z_lo.clamp = True
    oral_z_lo.inputs["From Min"].default_value = 0.358
    oral_z_lo.inputs["From Max"].default_value = 0.365
    oral_z_lo.inputs["To Min"].default_value = 0.0
    oral_z_lo.inputs["To Max"].default_value = 1.0
    nt.links.new(sep_xyz.outputs["Z"], oral_z_lo.inputs["Value"])

    oral_z_hi = nt.nodes.new("ShaderNodeMapRange")
    oral_z_hi.clamp = True
    oral_z_hi.inputs["From Min"].default_value = 0.373
    oral_z_hi.inputs["From Max"].default_value = 0.382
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

    # Tactile living dermal bump for crisp MikkTSpace tangent-space normal baking!
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Distance"].default_value = 0.0018
    nt.links.new(bump_str.outputs["Result"], bump.inputs["Strength"])
    nt.links.new(height_final.outputs["Result"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def _cycles_bake_image(targets, name: str, size: int, bake_type: str, is_data=True, high_objs=None, samples=16):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False

    img = bpy.data.images.new(name, width=size, height=size, alpha=True, float_buffer=is_data)
    if is_data:
        img.colorspace_settings.name = "Non-Color"

    bake = scene.render.bake
    bake.margin = 12
    bake.margin_type = "EXTEND"
    bake.use_pass_direct = False
    bake.use_pass_indirect = False

    if high_objs is not None:
        bake.use_selected_to_active = True
        bake.cage_extrusion = 0.014
        bake.max_ray_distance = 0.035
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


def eval_brachio_body_color_rough(
    px,
    py,
    pz,
    nx,
    ny,
    nz,
    scale_crown=None,
    scale_groove=None,
    cell_rand=None,
):
    """
    Studio Photorealistic-Cute Living Sky-Periwinkle Sauropod Hide:
    - Natural dusty sky-cerulean / slate-periwinkle reptilian hide with subtle scale-by-scale
      hue & value variation (`cell_rand`), dorsal countershading & warm subdermal undertones
    - Crisp inter-scale crevice shading (`scale_groove`) + waxy biological scale-crown luster
      (`rough = 0.34..0.44` on scale crowns vs `0.80..0.90` matte dry crevices!)
    - Scale-snapped twilight-indigo dappled rosettes with pale cerulean drybrush halos
    - Realistic parchment-cream ventral throat, chest & belly plates with horizontal pleated scute folds
    - Subtle warm subdermal cheek blush, moist recessed nostrils, weathered earthen ankles & coral palate
    """
    ax = np.abs(px)
    n_macro = fbm_3d(px * 4.2, py * 4.2, pz * 4.2)
    n_med = fbm_3d(px * 11.5, py * 11.5, pz * 11.5)
    n_fine = fbm_3d(px * 26.0, py * 26.0, pz * 26.0)
    c_var = (cell_rand - 0.5) if cell_rand is not None else np.zeros_like(px, dtype=np.float32)

    # 1. Rich Living Sky-Periwinkle / Dusty Cerulean Reptilian Base with Organic Mottling + Per-Scale Shimmer
    mottle = n_macro * 0.046 + n_med * 0.024
    r = np.clip(0.28 + mottle + c_var * 0.045, 0.0, 1.0)
    g = np.clip(0.49 + mottle * 0.88 + c_var * 0.048, 0.0, 1.0)
    b = np.clip(0.77 + mottle * 0.48 + c_var * 0.036, 0.0, 1.0)
    # Biological living skin base roughness (~0.46, then strongly separated by scale crown vs crevice!)
    rough = np.clip(0.47 + n_med * 0.05 + c_var * 0.07, 0.32, 0.78)

    # 2. Realistic Wildlife Dorsal Countershading (deeper slate-cobalt along dome, neck back, shoulders & spine!)
    dorsal_back = (
        smoothstep_np(0.24, 0.86, nz) * (1.0 - smoothstep_np(0.052, 0.094, ax))
        + smoothstep_np(0.15, 0.38, pz) * smoothstep_np(0.20, 0.78, ny) * (1.0 - smoothstep_np(0.022, 0.046, ax))
    )
    dorsal_m = np.clip(dorsal_back + c_var * 0.14, 0.0, 1.0)
    r = r * (1.0 - dorsal_m * 0.48) + 0.14 * (dorsal_m * 0.48)
    g = g * (1.0 - dorsal_m * 0.40) + 0.28 * (dorsal_m * 0.40)
    b = b * (1.0 - dorsal_m * 0.24) + 0.56 * (dorsal_m * 0.24)
    # Slightly glossier keratinized dorsal scales catching top skylight!
    rough = np.clip(rough - dorsal_m * 0.06, 0.30, 0.88)

    # Pale cerulean-silver drybrush crown tint along dorsal osteoderm ridge pebbles so they catch rim light!
    dorsal_ridge = (
        (1.0 - smoothstep_np(0.008, 0.018, ax))
        * np.clip(
            smoothstep_np(0.18, 0.21, pz) * smoothstep_np(0.52, 0.90, nz)
            + smoothstep_np(0.20, 0.36, pz) * smoothstep_np(0.52, 0.90, ny),
            0.0,
            1.0,
        )
    )
    r = np.clip(r + dorsal_ridge * 0.075, 0.0, 1.0)
    g = np.clip(g + dorsal_ridge * 0.085, 0.0, 1.0)
    b = np.clip(b + dorsal_ridge * 0.095, 0.0, 1.0)
    rough = np.clip(rough - dorsal_ridge * 0.08, 0.28, 0.88)

    # 3. Natural Sandstone-Parchment Ventral Neck, Chest, Belly & Under-Tail + Crisp Pleated Scute Plates!
    neck_front_mask = (
        smoothstep_np(0.14, 0.18, pz)
        * (1.0 - smoothstep_np(0.354, 0.374, pz))
        * smoothstep_np(-0.085, -0.108, py)
        * (1.0 - smoothstep_np(0.018, 0.031, ax))
        * smoothstep_np(-0.18, -0.56, ny)
    )
    belly_mask = (
        (1.0 - smoothstep_np(0.105, 0.150, pz))
        * smoothstep_np(0.066, 0.092, pz)
        * (1.0 - smoothstep_np(0.038, 0.062, ax))
        * smoothstep_np(0.10, -0.45, nz)
    )
    chest_patch = (
        smoothstep_np(0.080, 0.112, pz)
        * (1.0 - smoothstep_np(0.165, 0.195, pz))
        * smoothstep_np(-0.082, -0.110, py)
        * (1.0 - smoothstep_np(0.032, 0.052, ax))
    )
    tail_under = (
        smoothstep_np(0.095, 0.135, py)
        * (1.0 - smoothstep_np(0.022, 0.038, ax))
        * smoothstep_np(0.05, -0.50, nz)
    )
    # Break belly border cleanly ALONG REAL INDIVIDUAL SCALES (`c_var`) so it looks like living reptile scales!
    raw_ventral = np.maximum.reduce([neck_front_mask, belly_mask, chest_patch, tail_under])
    cream_m = smoothstep_np(0.28, 0.68, raw_ventral + n_med * 0.08 + c_var * 0.26)
    # Crisp horizontal pleated ventral scute plates with dark recessed creases between plates!
    scute_phase = (pz * 255.0 + py * 175.0) + n_med * 1.6
    scute_wave = 0.5 + 0.5 * np.sin(scute_phase)
    scute_crease = smoothstep_np(0.30, 0.04, scute_wave)
    v_shade = 0.96 - 0.16 * scute_crease + c_var * 0.05
    r = r * (1.0 - cream_m) + np.clip(0.84 * v_shade + n_macro * 0.03, 0.0, 1.0) * cream_m
    g = g * (1.0 - cream_m) + np.clip(0.77 * v_shade + n_macro * 0.024, 0.0, 1.0) * cream_m
    b = b * (1.0 - cream_m) + np.clip(0.58 * v_shade + n_macro * 0.018, 0.0, 1.0) * cream_m
    rough = rough * (1.0 - cream_m) + np.clip(0.46 + scute_crease * 0.34, 0.34, 0.88) * cream_m

    # 4. Scale-Snapped Twilight-Indigo Dappled Wildlife Rosettes (snapped organically to polygonal scale cells!)
    spots_spec = [
        # Neck back & upper flanks
        (0.000, -0.066, 0.305, 0.014, 0.014, 0.018),
        (0.000, -0.064, 0.258, 0.017, 0.017, 0.020),
        (0.000, -0.060, 0.214, 0.016, 0.016, 0.018),
        (0.000, 0.018, 0.208, 0.028, 0.031, 0.022),
        (0.000, 0.078, 0.192, 0.023, 0.025, 0.020),
        (0.000, 0.145, 0.156, 0.017, 0.020, 0.016),
        # Symmetric mottled flank, shoulder, thigh & tail rosettes
        (0.022, -0.072, 0.282, 0.011, 0.011, 0.014),
        (0.026, -0.068, 0.236, 0.013, 0.013, 0.015),
        (0.044, -0.022, 0.194, 0.018, 0.020, 0.017),
        (0.058, 0.018, 0.174, 0.021, 0.023, 0.019),
        (0.056, 0.066, 0.156, 0.019, 0.021, 0.018),
        (0.062, 0.088, 0.116, 0.013, 0.014, 0.014),
        (0.052, -0.056, 0.114, 0.012, 0.012, 0.013),
        (0.064, -0.064, 0.088, 0.009, 0.009, 0.010),
        (0.024, 0.156, 0.136, 0.013, 0.015, 0.012),
        (0.016, 0.215, 0.136, 0.010, 0.012, 0.010),
    ]
    spot_core = np.zeros_like(px, dtype=np.float32)
    spot_halo = np.zeros_like(px, dtype=np.float32)
    # Snap rosette edges to individual polygonal scales via `c_var`!
    edge_warp = n_med * 0.18 + n_fine * 0.06 + c_var * 0.34
    for sx, sy, sz, rx, ry, rz in spots_spec:
        d = np.sqrt(((ax - sx) / rx) ** 2 + ((py - sy) / ry) ** 2 + ((pz - sz) / rz) ** 2) + edge_warp
        spot_core = np.maximum(spot_core, smoothstep_np(1.02, 0.56, d))
        spot_halo = np.maximum(spot_halo, smoothstep_np(1.30, 0.96, d) * smoothstep_np(0.66, 1.04, d))

    spot_core = spot_core * (1.0 - cream_m * 0.92)
    spot_halo = spot_halo * (1.0 - cream_m * 0.92) * (1.0 - spot_core)
    # Soft pale sky-mist rosette rim (authentic living sauropod/giraffe pattern!)
    r = np.clip(r + spot_halo * 0.065, 0.0, 1.0)
    g = np.clip(g + spot_halo * 0.075, 0.0, 1.0)
    b = np.clip(b + spot_halo * 0.055, 0.0, 1.0)
    # Rich deep twilight slate-indigo rosette core
    r = r * (1.0 - spot_core * 0.86) + 0.14 * (spot_core * 0.86)
    g = g * (1.0 - spot_core * 0.86) + 0.19 * (spot_core * 0.86)
    b = b * (1.0 - spot_core * 0.86) + 0.48 * (spot_core * 0.86)
    # Slightly glossier dark-pigmented scales
    rough = np.clip(rough - spot_core * 0.04, 0.30, 0.88)

    # Fine natural flank/neck micro-speckles
    speckle = smoothstep_np(0.46, 0.78, n_fine) * (1.0 - cream_m) * (1.0 - smoothstep_np(0.36, 0.42, pz))
    r = np.clip(r * (1.0 - speckle * 0.14), 0.0, 1.0)
    g = np.clip(g * (1.0 - speckle * 0.12), 0.0, 1.0)
    b = np.clip(b * (1.0 - speckle * 0.06), 0.0, 1.0)

    # 5. Lifelike Facial Shading: Subtle Outer-Orbital Depth, Ear Dimple, Warm Subdermal Blush & Moist Nostrils!
    d_orb = np.sqrt(((ax - 0.032) / 0.022) ** 2 + ((py + 0.132) / 0.022) ** 2 + ((pz - 0.410) / 0.021) ** 2)
    orb_ring = (
        smoothstep_np(1.15, 0.86, d_orb)
        * smoothstep_np(0.60, 0.92, d_orb)
        * (1.0 - smoothstep_np(0.418, 0.432, pz))
        * 0.16
    )
    r = r * (1.0 - orb_ring) + 0.16 * orb_ring
    g = g * (1.0 - orb_ring) + 0.28 * orb_ring
    b = b * (1.0 - orb_ring) + 0.54 * orb_ring

    # Subtle tympanic ear dimple shading behind jaw corner
    d_ear = np.sqrt(((ax - 0.042) / 0.0075) ** 2 + ((py + 0.094) / 0.0075) ** 2 + ((pz - 0.388) / 0.0075) ** 2)
    ear_m = smoothstep_np(1.0, 0.20, d_ear) * 0.48
    r = r * (1.0 - ear_m) + 0.12 * ear_m
    g = g * (1.0 - ear_m) + 0.22 * ear_m
    b = b * (1.0 - ear_m) + 0.44 * ear_m

    # Warm subdermal peach cheek blush right on the Option A smiling cheek-apples!
    d_cheek = np.sqrt(((ax - 0.036) / 0.019) ** 2 + ((py + 0.136) / 0.021) ** 2 + ((pz - 0.383) / 0.014) ** 2)
    blush_m = smoothstep_np(1.06, 0.18, d_cheek) * 0.44
    r = r * (1.0 - blush_m) + 0.86 * blush_m
    g = g * (1.0 - blush_m) + 0.56 * blush_m
    b = b * (1.0 - blush_m) + 0.58 * blush_m

    # Delicate natural freckles along the sleek herbivore snout bridge
    snout_freck = (
        smoothstep_np(0.56, 0.82, n_fine)
        * smoothstep_np(-0.142, -0.172, py)
        * smoothstep_np(0.374, 0.390, pz)
        * (1.0 - smoothstep_np(0.404, 0.420, pz))
    )
    r = np.clip(r * (1.0 - snout_freck * 0.18), 0.0, 1.0)
    g = np.clip(g * (1.0 - snout_freck * 0.14), 0.0, 1.0)
    b = np.clip(b * (1.0 - snout_freck * 0.08), 0.0, 1.0)

    # 6. Realistic Moist High Nasal-Arch Nostrils (deep glossy twilight recess)
    d_nos = np.sqrt(((ax - 0.0155) / 0.0068) ** 2 + ((py + 0.156) / 0.0072) ** 2 + ((pz - 0.405) / 0.0068) ** 2)
    nos_m = smoothstep_np(1.0, 0.22, d_nos) * 0.76
    r = r * (1.0 - nos_m) + 0.08 * nos_m
    g = g * (1.0 - nos_m) + 0.17 * nos_m
    b = b * (1.0 - nos_m) + 0.34 * nos_m
    rough = rough * (1.0 - nos_m) + 0.22 * nos_m

    # 7. Warm Moist Coral Recessed Mouth Interior (strictly inside mouth cavity!)
    oral_mask = (
        smoothstep_np(-0.124, -0.136, py)
        * (1.0 - smoothstep_np(-0.170, -0.180, py))
        * (1.0 - smoothstep_np(0.016, 0.023, ax))
        * smoothstep_np(0.358, 0.364, pz)
        * (1.0 - smoothstep_np(0.371, 0.377, pz))
    )
    r = r * (1.0 - oral_mask) + 0.78 * oral_mask
    g = g * (1.0 - oral_mask) + 0.33 * oral_mask
    b = b * (1.0 - oral_mask) + 0.37 * oral_mask
    rough = rough * (1.0 - oral_mask) + 0.22 * oral_mask

    # 8. Pixel-Aligned Scale-Crevice Shading & High-Contrast Biological Specular Roughness!
    if scale_crown is not None and scale_groove is not None:
        pebble_skin = 1.0 - oral_mask
        # Gentler scale contrast on cute face & warm cream belly so there is ZERO dirty tile grout!
        face_mod = 1.0 - 0.36 * smoothstep_np(0.360, 0.415, pz) * smoothstep_np(-0.105, -0.145, py)
        groove = np.clip(scale_groove, 0.0, 1.0) * pebble_skin * face_mod
        crown = np.clip((scale_crown - 0.44) / 0.56, 0.0, 1.0) * pebble_skin * face_mod

        # Color-accurate organic crevice shading:
        # - Sky-periwinkle dorsal/flank hide -> subtle cool deep-indigo seam shadow
        # - Warm parchment-cream throat/belly -> soft warm sandy-cream fold shadow (ZERO gray grout!)
        dorsal_g = groove * (1.0 - cream_m)
        belly_g = groove * cream_m
        r = np.clip(r * (1.0 - dorsal_g * 0.22 - belly_g * 0.09 + crown * 0.065), 0.0, 1.0)
        g = np.clip(g * (1.0 - dorsal_g * 0.19 - belly_g * 0.11 + crown * 0.062), 0.0, 1.0)
        b = np.clip(b * (1.0 - dorsal_g * 0.12 - belly_g * 0.14 + crown * 0.048), 0.0, 1.0)

        # HIGH-CONTRAST BIOLOGICAL ROUGHNESS:
        # Satiny-waxy scale domes (~0.28..0.40) catch crisp directional room light & window reflections,
        # while inter-scale micro-crevices (~0.78..0.88) stay velvety matte!
        rough = np.clip(rough - crown * 0.15 * pebble_skin + groove * 0.34 * pebble_skin, 0.26, 0.88)

    # 9. Organic Ankle & Neck Fold Crease Shading + Dusty Earthen Foot Patina (anchors feet into real AR floors!)
    ankle_folds = (
        smoothstep_np(0.020, 0.032, pz)
        * (1.0 - smoothstep_np(0.056, 0.068, pz))
        * smoothstep_np(0.024, 0.036, ax)
        * smoothstep_np(0.25, -0.75, np.sin((pz - 0.020) * 320.0 + py * 18.0))
        * 0.16
    )
    neck_folds = (
        smoothstep_np(0.174, 0.202, pz)
        * (1.0 - smoothstep_np(0.305, 0.335, pz))
        * smoothstep_np(-0.058, -0.085, py)
        * (1.0 - smoothstep_np(0.022, 0.044, ax))
        * smoothstep_np(0.30, -0.75, np.sin((pz - 0.172 + ax * 0.16) * 215.0))
        * 0.13
    )
    fold_dark = np.clip(ankle_folds + neck_folds, 0.0, 0.24)
    r = np.clip(r * (1.0 - fold_dark * 0.92), 0.0, 1.0)
    g = np.clip(g * (1.0 - fold_dark * 0.88), 0.0, 1.0)
    b = np.clip(b * (1.0 - fold_dark * 0.78), 0.0, 1.0)
    rough = np.clip(rough + fold_dark * 0.42, 0.26, 0.90)

    paw_ground = (1.0 - smoothstep_np(0.006, 0.046, pz)) * 0.24
    r = np.clip(r * (1.0 - paw_ground * 0.95) + 0.16 * paw_ground * 0.30, 0.0, 1.0)
    g = np.clip(g * (1.0 - paw_ground * 0.98) + 0.14 * paw_ground * 0.30, 0.0, 1.0)
    b = np.clip(b * (1.0 - paw_ground * 1.08) + 0.11 * paw_ground * 0.30, 0.0, 1.0)
    rough = np.clip(rough + paw_ground * 0.55, 0.26, 0.92)

    return r, g, b, rough


def unwrap_and_bake_brachio_cycles(low_objs, high_objs, tex_size=1024):
    bpy.ops.object.select_all(action="DESELECT")
    for o in low_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = low_objs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.018, area_weight=0.5)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")

    high_mat = build_sauropod_pebbled_high_material(emit_height=False)
    for ho in high_objs:
        ho.data.materials.clear()
        ho.data.materials.append(high_mat)

    temp_low_mat = bpy.data.materials.new("TempBakeLowMat")
    for lo in low_objs:
        lo.data.materials.clear()
        lo.data.materials.append(temp_low_mat)

    ao_img_raw = _cycles_bake_image(low_objs, "brachio_ao_tmp", tex_size, "AO", is_data=True, high_objs=high_objs, samples=28)
    nrm_img_float = _cycles_bake_image(low_objs, "brachio_nrm_tmp", tex_size, "NORMAL", is_data=True, high_objs=high_objs, samples=12)

    # Bake pixel-aligned 3-channel living scale masks (R=crown, G=groove, B=per-scale random ID)!
    pebble_emit_mat = build_sauropod_pebbled_high_material(emit_height=True)
    for ho in high_objs:
        ho.data.materials[0] = pebble_emit_mat
    pebble_img = _cycles_bake_image(low_objs, "brachio_pebble_tmp", tex_size, "EMIT", is_data=True, high_objs=high_objs, samples=2)

    pos_min, pos_max = -0.35, 0.55
    pos_emit_mat = _make_geom_emit_material("Position", pos_min, pos_max)
    for lo in low_objs:
        lo.data.materials[0] = pos_emit_mat
    pos_img = _cycles_bake_image(low_objs, "brachio_pos_tmp", tex_size, "EMIT", is_data=True, samples=1)

    nrm_emit_mat = _make_geom_emit_material("Normal", -1.0, 1.0)
    for lo in low_objs:
        lo.data.materials[0] = nrm_emit_mat
    gnrm_img = _cycles_bake_image(low_objs, "brachio_gnrm_tmp", tex_size, "EMIT", is_data=True, samples=1)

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

    r, g, b, rough_full = eval_brachio_body_color_rough(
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

    # Cool twilight-indigo hue-shifted AO bounce (deepens crevices & folds richly without muddy gray!)
    ao_occ = np.clip(1.0 - ao_full, 0.0, 1.0)
    r = np.clip(r * (1.0 - ao_occ * 0.42), 0.0, 1.0)
    g = np.clip(g * (1.0 - ao_occ * 0.34), 0.0, 1.0)
    b = np.clip(b * (1.0 - ao_occ * 0.20), 0.0, 1.0)

    # Direct sRGB [0..1] into 8-bit sRGB RGB buffer (alpha=False saves ~25% PNG bytes with zero quality loss!)
    color_rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    color_rgba[:, :, 0] = r
    color_rgba[:, :, 1] = g
    color_rgba[:, :, 2] = b

    # Crisp native tex_size^2 MikkTSpace Tangent Normal Map (zero resampling blur!)
    n_size = tex_size
    n_raw = np.empty(tex_size * tex_size * 4, dtype=np.float32)
    nrm_img_float.pixels.foreach_get(n_raw)
    n_final = n_raw.reshape((tex_size, tex_size, 4)).copy()

    r_size = 512
    idx_r = np.linspace(0, tex_size - 1, r_size).astype(np.int32)
    rough_small = rough_full[idx_r[:, None], idx_r[None, :]]
    ao_small = ao_full[idx_r[:, None], idx_r[None, :]]
    orm_rgba = np.ones((r_size, r_size, 4), dtype=np.float32)
    orm_rgba[:, :, 0] = np.clip(ao_small, 0.26, 1.0)
    orm_rgba[:, :, 1] = np.clip(rough_small + (1.0 - ao_small) * 0.08, 0.26, 0.90)
    orm_rgba[:, :, 2] = 0.0

    col_img = bpy.data.images.new("brachio_body_basecolor", width=tex_size, height=tex_size, alpha=False)
    col_img.pixels.foreach_set(color_rgba.ravel())
    col_img.pack()

    nrm_img = bpy.data.images.new("brachio_body_normal", width=n_size, height=n_size, alpha=False)
    nrm_img.colorspace_settings.name = "Non-Color"
    nrm_img.pixels.foreach_set(n_final.ravel())
    nrm_img.pack()

    orm_img = bpy.data.images.new("brachio_body_orm", width=r_size, height=r_size, alpha=False)
    orm_img.colorspace_settings.name = "Non-Color"
    orm_img.pixels.foreach_set(orm_rgba.ravel())
    orm_img.pack()

    for tmp_img in (ao_img_raw, nrm_img_float, pebble_img, pos_img, gnrm_img):
        bpy.data.images.remove(tmp_img)
    for tmp_mat in (high_mat, pebble_emit_mat, temp_low_mat, pos_emit_mat, nrm_emit_mat):
        bpy.data.materials.remove(tmp_mat)

    mat = bpy.data.materials.new("mat_brachio_body")
    mat.diffuse_color = hex_rgba("#467DC4")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")

    col_node = nt.nodes.new("ShaderNodeTexImage")
    col_node.image = col_img
    nt.links.new(col_node.outputs["Color"], bsdf.inputs["Base Color"])

    wire_packed_orm(nt, bsdf, orm_img)

    # Realistic living biological skin lighting response (exports via glTF KHR_materials_clearcoat/sheen/specular!)
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.58
    if "Coat Weight" in bsdf.inputs:
        # Subtle biological skin-oil micro-sheen over scale crowns under real directional sunlight!
        bsdf.inputs["Coat Weight"].default_value = 0.24
        bsdf.inputs["Coat Roughness"].default_value = 0.26
    if "Sheen Weight" in bsdf.inputs:
        # Soft epidermal grazing rim-scatter matching real backlit living dinosaur skin!
        bsdf.inputs["Sheen Weight"].default_value = 0.34
        bsdf.inputs["Sheen Roughness"].default_value = 0.54
        if "Sheen Tint" in bsdf.inputs:
            bsdf.inputs["Sheen Tint"].default_value = hex_rgba("#D8EBFF")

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


def create_textured_eyelid_material(tex_size=160):
    """
    160x160 tileable micro-pebbled albedo + OpenGL Tangent-Space Normal Map for eyelids!
    Makes closed eyelids during tickles/blinks/sleep look like supple pebbled reptilian skin
    seamlessly continuous with the brow (ZERO smooth plastic balls, passes luminance parity!).
    """
    ys, xs = np.mgrid[0:tex_size, 0:tex_size].astype(np.float32)
    u = xs / float(tex_size)
    v = ys / float(tex_size)

    # Tileable 2D Voronoi cellular micro-pebbles (22x22 periodic grid -> fine facial-matched eyelid beads!)
    grid_n = 22
    rng = np.random.default_rng(42)
    pts_x = (np.arange(grid_n, dtype=np.float32)[:, None] + 0.18 + 0.64 * rng.random((grid_n, grid_n), dtype=np.float32))
    pts_y = (np.arange(grid_n, dtype=np.float32)[None, :] + 0.18 + 0.64 * rng.random((grid_n, grid_n), dtype=np.float32))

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
    # Subtle horizontal eyelid flex fold
    crease = 0.5 + 0.5 * np.sin(v * math.tau * 4.0 + np.sin(u * math.tau * 2.0) * 0.4)
    height = np.clip(pebble_h * 0.86 + crease * 0.14, 0.0, 1.0)
    groove = smoothstep_np(0.14, 0.02, edge_d)

    # Synthesize crisp OpenGL Tangent-Space Normal Map via periodic central differences
    gx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 2.4
    gy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 2.4
    nz = np.ones_like(height, dtype=np.float32)
    inv_len = 1.0 / np.sqrt(gx * gx + gy * gy + nz * nz)
    nrm_rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    nrm_rgba[:, :, 0] = np.clip((-gx * inv_len) * 0.5 + 0.5, 0.0, 1.0)
    nrm_rgba[:, :, 1] = np.clip((-gy * inv_len) * 0.5 + 0.5, 0.0, 1.0)
    nrm_rgba[:, :, 2] = np.clip((nz * inv_len) * 0.5 + 0.5, 0.0, 1.0)

    # Calibrated tightly to AO-shaded brow skin (~#3666B0) with subtle scale shading!
    shade = 0.96 + 0.07 * pebble_h - 0.16 * groove - 0.04 * (1.0 - crease)
    rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    rgba[:, :, 0] = np.clip(0.22 * shade, 0.0, 1.0)
    rgba[:, :, 1] = np.clip(0.41 * shade, 0.0, 1.0)
    rgba[:, :, 2] = np.clip(0.69 * shade, 0.0, 1.0)

    img = bpy.data.images.new("brachio_eyelid_tex", width=tex_size, height=tex_size, alpha=False)
    img.pixels.foreach_set(rgba.ravel())
    img.pack()

    nrm_img = bpy.data.images.new("brachio_eyelid_normal", width=tex_size, height=tex_size, alpha=False)
    nrm_img.colorspace_settings.name = "Non-Color"
    nrm_img.pixels.foreach_set(nrm_rgba.ravel())
    nrm_img.pack()

    mat = bpy.data.materials.new("mat_brachio_eyelid")
    mat.diffuse_color = hex_rgba("#3868B0")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.42
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.56
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.20
        bsdf.inputs["Coat Roughness"].default_value = 0.28
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.30
        bsdf.inputs["Sheen Roughness"].default_value = 0.56
        if "Sheen Tint" in bsdf.inputs:
            bsdf.inputs["Sheen Tint"].default_value = hex_rgba("#D8EBFF")

    tex_node = nt.nodes.new("ShaderNodeTexImage")
    tex_node.image = img
    nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])

    nrm_node = nt.nodes.new("ShaderNodeTexImage")
    nrm_node.image = nrm_img
    nrm_map = nt.nodes.new("ShaderNodeNormalMap")
    nrm_map.inputs["Strength"].default_value = 0.50
    nt.links.new(nrm_node.outputs["Color"], nrm_map.inputs["Color"])
    nt.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def create_keratin_nail_material(tex_size=256):
    """
    256x256 weathered striated sauropod keratin hoof-nail material (vertical growth ridges, darker
    cuticle root & warm ivory tip with satin keratin specular sheen — zero flat plastic pills!).
    """
    ys, xs = np.mgrid[0:tex_size, 0:tex_size].astype(np.float32)
    u = xs / (tex_size - 1)
    v = ys / (tex_size - 1)

    ridges = 0.5 + 0.32 * np.sin(u * 95.0 + np.sin(v * 14.0) * 1.1) + 0.18 * np.sin(u * 190.0 - v * 12.0)
    growth_bands = 0.5 + 0.5 * np.sin(v * 42.0 + np.sin(u * 16.0) * 0.7)
    root_dark = smoothstep_np(0.55, 0.05, v) * 0.28

    tone = (0.88 + 0.10 * ridges - 0.05 * (1.0 - growth_bands)) * (1.0 - root_dark)
    rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    rgba[:, :, 0] = np.clip(0.88 * tone, 0.0, 1.0)
    rgba[:, :, 1] = np.clip(0.80 * tone, 0.0, 1.0)
    rgba[:, :, 2] = np.clip(0.64 * tone, 0.0, 1.0)

    img = bpy.data.images.new("brachio_nail_keratin", width=tex_size, height=tex_size, alpha=False)
    img.pixels.foreach_set(rgba.ravel())
    img.pack()

    mat = bpy.data.materials.new("mat_brachio_nails")
    mat.diffuse_color = hex_rgba("#D9C5A0")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.30
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.24
        bsdf.inputs["Coat Roughness"].default_value = 0.22
    tex_node = nt.nodes.new("ShaderNodeTexImage")
    tex_node.image = img
    nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


# ==============================================================================
# 3. SOULFUL WARM HONEY-AMBER PIXAR EYES, CONCENTRIC EYELIDS, TOENAILS & TONGUE
# ==============================================================================
def _crisp_eye_disc(dx, dy, cx, cy, rx, ry, softness=0.14):
    d = np.sqrt(((dx - cx) / rx) ** 2 + ((dy - cy) / ry) ** 2)
    return smoothstep_np(1.0 + softness, 1.0 - softness, d)


def create_pixar_honey_eye_material(tex_size=384):
    """
    Option A (Pixar Cozy — Concept-Art Faithful) Azimuthal Polar Eye Texture:
    Rich caramel-chestnut radial iris stroma + big soulful warm espresso-black baby pupil +
    crisp glossy Disney/Pixar twin catchlights (calibrated for polar spherical UVs -> 100% circular!).
    """
    ys, xs = np.mgrid[0:tex_size, 0:tex_size].astype(np.float32)
    u = xs / (tex_size - 1)
    v = ys / (tex_size - 1)

    dx = (u - 0.5) * 2.0
    dy = (v - 0.5) * 2.0
    r_dist = np.sqrt(dx * dx + dy * dy)
    ang = np.arctan2(dy, dx)

    # Clean warm-ivory sclera with whisper-light edge shading
    upper_shadow = smoothstep_np(0.32, 0.85, dy) * 0.05 + smoothstep_np(0.66, 0.95, r_dist) * 0.07
    col_r = np.clip(0.98 - upper_shadow * 0.78, 0.0, 1.0)
    col_g = np.clip(0.97 - upper_shadow * 0.80, 0.0, 1.0)
    col_b = np.clip(0.96 - upper_shadow * 0.70, 0.0, 1.0)

    # Layered realistic radial iris stroma fibers + golden collarette ring (polar r = angle / 90deg)
    fibers1 = 0.5 + 0.5 * np.sin(ang * 48.0 + np.sin(ang * 13.0) * 1.4 + r_dist * 16.0)
    fibers2 = 0.5 + 0.5 * np.cos(ang * 80.0 - r_dist * 22.0 + np.sin(ang * 9.0) * 0.9)
    fibers = 0.62 * fibers1 + 0.38 * fibers2
    iris_rad = 0.56
    iris_mask = r_dist < iris_rad
    t_r = np.clip(r_dist / iris_rad, 0.0, 1.0)

    # Rich warm caramel-chestnut Pixar iris (cozy & soulful, matches brachio_baby_turnaround.png!)
    collarette = np.exp(-(((t_r - 0.66) / 0.14) ** 2))
    ir_r = (0.76 - 0.28 * t_r) * (0.86 + 0.18 * fibers) + collarette * 0.14
    ir_g = (0.41 - 0.20 * t_r) * (0.84 + 0.18 * fibers) + collarette * 0.10
    ir_b = (0.12 - 0.07 * t_r) * (0.80 + 0.16 * fibers) + collarette * 0.03

    # Warm sunlit amber bounce glow in lower iris
    lower_glow = np.clip(-dy / iris_rad * 0.95 + 0.08, 0.0, 1.0) * (1.0 - t_r * 0.24) * 0.42
    ir_r = np.clip(ir_r + lower_glow * 0.95, 0.0, 1.0)
    ir_g = np.clip(ir_g + lower_glow * 0.68, 0.0, 1.0)
    ir_b = np.clip(ir_b + lower_glow * 0.18, 0.0, 1.0)

    # Soft rich espresso limbal ring
    limbal = smoothstep_np(iris_rad * 0.82, iris_rad, r_dist)
    ir_r = ir_r * (1.0 - limbal * 0.80) + 0.09 * (limbal * 0.80)
    ir_g = ir_g * (1.0 - limbal * 0.80) + 0.05 * (limbal * 0.80)
    ir_b = ir_b * (1.0 - limbal * 0.80) + 0.03 * (limbal * 0.80)

    col_r = np.where(iris_mask, ir_r, col_r)
    col_g = np.where(iris_mask, ir_g, col_g)
    col_b = np.where(iris_mask, ir_b, col_b)

    # Big warm soulful espresso-black Pixar baby pupil!
    pupil_mask = smoothstep_np(0.37, 0.33, r_dist)
    col_r = col_r * (1.0 - pupil_mask) + 0.030 * pupil_mask
    col_g = col_g * (1.0 - pupil_mask) + 0.018 * pupil_mask
    col_b = col_b * (1.0 - pupil_mask) + 0.015 * pupil_mask

    # Crisp glossy twin Pixar catchlights (clean sharp discs, zero hazy cloudiness!)
    hl1 = _crisp_eye_disc(dx, dy, 0.16, 0.16, 0.105, 0.11, softness=0.14)
    hl2 = _crisp_eye_disc(dx, dy, -0.15, -0.13, 0.048, 0.048, softness=0.18) * 0.88
    hl = np.clip(hl1 + hl2, 0.0, 1.0)
    col_r = col_r * (1.0 - hl) + 1.0 * hl
    col_g = col_g * (1.0 - hl) + 1.0 * hl
    col_b = col_b * (1.0 - hl) + 0.99 * hl

    rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    rgba[:, :, 0] = col_r
    rgba[:, :, 1] = col_g
    rgba[:, :, 2] = col_b

    img = bpy.data.images.new("brachio_eye_tex", width=tex_size, height=tex_size, alpha=False)
    img.pixels.foreach_set(rgba.ravel())
    img.pack()

    mat = bpy.data.materials.new("mat_brachio_eye")
    mat.diffuse_color = hex_rgba("#6E3E16")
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
    Studio Stage 5 Eye/Eyelid Assembly (Option A — Pixar Cozy):
    - Strictly concentric spherical eyeballs (15.6 mm) & full-hemisphere upper eyelid hoods (17.6 mm)
      in right-handed (x_axis, look_dir, z_down) frame (det == +1) -> invariant +2.0 mm clearance!
    - Azimuthal Equidistant Polar Spherical eyeball UVs -> 100% circular irises, ZERO diamond distortion
      and ZERO zero-area UV triangles!
    """
    out = []
    eye_rad = 0.0156
    lid_rad = 0.0176
    world_down = Vector((0.0, 0.0, -1.0))

    for side, eye_center, look_dir in [
        ("L", EYE_CENTER_L, EYE_LOOK_L),
        ("R", EYE_CENTER_R, EYE_LOOK_R),
    ]:
        x_axis = look_dir.cross(world_down).normalized()
        z_down = x_axis.cross(look_dir).normalized()
        true_up = -z_down
        basis_rh = Matrix((x_axis, look_dir, z_down)).transposed()

        # 1. Glossy soulful caramel-amber Pixar eyeball with Azimuthal Equidistant Polar UVs!
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=26, v_segments=18, radius=eye_rad)
        for v in bm.verts:
            v.co = (basis_rh @ v.co) + eye_center
        uv_layer = bm.loops.layers.uv.new("UVMap")
        for f in bm.faces:
            f.smooth = True
            for lp in f.loops:
                rel = (lp.vert.co - eye_center).normalized()
                fwd = rel.dot(look_dir)
                lx = rel.dot(x_axis)
                lz_up = rel.dot(true_up)
                if fwd > 0.0:
                    ang_from_fwd = math.acos(max(-1.0, min(1.0, fwd)))
                    rad_2d = math.sqrt(lx * lx + lz_up * lz_up)
                    r_uv = 0.49 * (ang_from_fwd / (math.pi * 0.5))
                    if rad_2d > 1e-6:
                        u = 0.5 + (lx / rad_2d) * r_uv
                        v_c = 0.5 + (lz_up / rad_2d) * r_uv
                    else:
                        u, v_c = 0.5, 0.5
                else:
                    u = 0.04 + lx * 0.025
                    v_c = 0.04 + lz_up * 0.025
                lp[uv_layer].uv = (max(0.005, min(0.995, u)), max(0.005, min(0.995, v_c)))
        eye_obj = create_mesh_object(f"brachio_eye_{side}", bm)
        clean_mesh_geometry(eye_obj)
        eye_obj.data.materials.append(mat_eye)
        assign_const_or_fn_weights(eye_obj, {f"eye_{side}": 1.0})
        out.append(eye_obj)

        # 2. Concentric full-hemisphere upper eyelid hood (wide-open cozy rest -74deg, 100% sealed when closed!)
        bm_lid = bmesh.new()
        bmesh.ops.create_uvsphere(bm_lid, u_segments=22, v_segments=14, radius=1.0)
        del_verts = [v for v in bm_lid.verts if v.co.z > 0.36 or v.co.y < -0.82]
        bmesh.ops.delete(bm_lid, geom=del_verts, context="VERTS")

        rest_open_rot = Matrix.Rotation(math.radians(-74.0), 3, "X")
        for v in bm_lid.verts:
            scaled = Vector((v.co.x * lid_rad, v.co.y * lid_rad, v.co.z * lid_rad))
            v.co = (basis_rh @ (rest_open_rot @ scaled)) + eye_center

        lid_obj = create_mesh_object(f"brachio_eyelid_{side}", bm_lid)
        clean_mesh_geometry(lid_obj)
        lid_obj.data.materials.append(mat_eyelid)
        assign_const_or_fn_weights(lid_obj, {f"eyelid_{side}": 1.0})
        out.append(lid_obj)

        # 3. Soft cozy Pixar upper lash-line arch (gently lifted outer wing -> ZERO sad puppy droop!)
        lash_bm = bmesh.new()
        arc_steps = 12
        pts = []
        rads = []
        lat_sign = 1.0 if side == "L" else -1.0
        for i in range(arc_steps + 1):
            t = i / arc_steps
            theta = math.radians(-46.0 + 92.0 * t)
            arch_lift = 0.0018 * math.sin(t * math.pi)
            lat = lat_sign * math.sin(theta)
            outer_lift = 0.0018 * (max(0.0, lat) ** 1.35)
            local_pt = Vector((
                math.sin(theta) * (lid_rad + 0.0002),
                math.cos(theta) * (lid_rad + 0.0002),
                0.0052 - arch_lift - outer_lift,
            ))
            pts.append((basis_rh @ (rest_open_rot @ local_pt)) + eye_center)
            rads.append(0.00072 * (0.45 + 0.85 * math.sin(t * math.pi)))
        add_swept_lash_arch(lash_bm, pts, rads, ring_seg=8)
        lash_obj = create_mesh_object(f"brachio_eyelash_{side}", lash_bm)
        clean_mesh_geometry(lash_obj)
        lash_obj.data.materials.append(mat_lash)
        assign_const_or_fn_weights(lash_obj, {f"eyelid_{side}": 1.0})
        out.append(lash_obj)

    # 4. Sculpted Arched Keratin Sauropod Hoof-Nails on all 4 Feet (3 distinct embedded nails/foot, zero detachment!)
    def nail_deform(local: Vector, unit: Vector) -> Vector:
        # Taper and arch the front tip downward like a real elephantine sauropod hoof-nail
        if unit.y < 0.0:
            t = -unit.y
            local.x *= 1.0 - 0.28 * t
            local.z -= 0.0022 * (t ** 1.6)
        if unit.z < 0.0:
            local.z *= 0.65
        return local

    for side, s in [("L", 1.0), ("R", -1.0)]:
        bm_fn = bmesh.new()
        for ox, oy, yaw_n, sc in ((-0.0145, -0.0275, 0.28, 0.92), (0.0, -0.0325, 0.0, 1.08), (0.0145, -0.0275, -0.28, 0.92)):
            add_sculpt_blob(
                bm_fn,
                (s * 0.056 + ox, -0.072 + oy, 0.0085),
                (0.0072 * sc, 0.0095 * sc, 0.0078 * sc),
                rot=(0.14, 0.0, yaw_n),
                seg=12,
                rings=8,
                deform_fn=nail_deform,
            )
        fn_obj = create_mesh_object(f"brachio_front_nails_{side}", bm_fn)
        clean_mesh_geometry(fn_obj)
        fn_obj.data.materials.append(mat_nail)
        assign_const_or_fn_weights(fn_obj, {f"front_foot_{side}": 1.0})
        out.append(fn_obj)

        bm_hn = bmesh.new()
        for ox, oy, yaw_n, sc in ((-0.0148, -0.0280, 0.28, 0.92), (0.0, -0.0330, 0.0, 1.08), (0.0148, -0.0280, -0.28, 0.92)):
            add_sculpt_blob(
                bm_hn,
                (s * 0.056 + ox, 0.066 + oy, 0.0085),
                (0.0074 * sc, 0.0098 * sc, 0.0078 * sc),
                rot=(0.14, 0.0, yaw_n),
                seg=12,
                rings=8,
                deform_fn=nail_deform,
            )
        hn_obj = create_mesh_object(f"brachio_hind_nails_{side}", bm_hn)
        clean_mesh_geometry(hn_obj)
        hn_obj.data.materials.append(mat_nail)
        assign_const_or_fn_weights(hn_obj, {f"foot_{side}": 1.0})
        out.append(hn_obj)

    # 4b. Tiny Cute Herbivore Peg-Teeth tucked cleanly inside the refined upper mouth arch (visible during yawns/roars!)
    bm_teeth = bmesh.new()
    for tx, ty in ((-0.013, -0.171), (-0.008, -0.177), (-0.003, -0.180), (0.003, -0.180), (0.008, -0.177), (0.013, -0.171)):
        add_sculpt_blob(bm_teeth, (tx, ty, 0.3725), (0.0020, 0.0017, 0.0030), seg=8, rings=6)
    teeth_obj = create_mesh_object("brachio_teeth", bm_teeth)
    clean_mesh_geometry(teeth_obj)
    teeth_obj.data.materials.append(mat_nail)
    assign_const_or_fn_weights(teeth_obj, {"head": 1.0})
    out.append(teeth_obj)

    # 5. Cozy Grooved Soft Coral Tongue Tucked Inside Articulated Lower Jaw
    bm_t = bmesh.new()

    def tongue_deform(local: Vector, unit: Vector) -> Vector:
        if unit.y < 0:
            t = -unit.y
            local.x *= 1.0 - 0.25 * t
            local.z += 0.0012 * t
        if unit.z > 0:
            local.z -= 0.0012 * math.exp(-((unit.x / 0.25) ** 2))
        return local

    add_sculpt_blob(
        bm_t,
        (0.0, -0.156, 0.367),
        (0.014, 0.021, 0.0050),
        rot=(0.04, 0.0, 0.0),
        seg=14,
        rings=8,
        deform_fn=tongue_deform,
    )
    tongue_obj = create_mesh_object("brachio_tongue", bm_t)
    clean_mesh_geometry(tongue_obj)
    tongue_obj.data.materials.append(mat_tongue)
    assign_const_or_fn_weights(tongue_obj, {"jaw": 1.0})
    out.append(tongue_obj)

    return out


# ==============================================================================
# 4. STAGE 5 — SMOOTH 3-SEGMENT LONG-NECK & QUADRUPED SKINNING + 3 MORPHS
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


def skin_brachio_body(body_obj):
    def body_weight_fn(co: Vector):
        x, y, z = co.x, co.y, co.z
        side = "L" if x >= 0 else "R"
        ax = abs(x)

        # 1. ENTIRE PIXAR HEAD & FOREHEAD DOME -> 100% rigid "head"
        if z > 0.372:
            return {"head": 1.0}
        if z > 0.354 and y < -0.120:
            return {"head": 1.0}

        # 2. Smooth 3-Segment Curving Baby Long Neck (z = 0.185 .. 0.372)
        if z > 0.185 and y < -0.025:
            w_chest = 1.0 - smoothstep_scalar(0.185, 0.215, z)
            w_n1 = smoothstep_scalar(0.185, 0.215, z) * (1.0 - smoothstep_scalar(0.242, 0.272, z))
            w_n2 = smoothstep_scalar(0.242, 0.272, z) * (1.0 - smoothstep_scalar(0.308, 0.336, z))
            w_n3 = smoothstep_scalar(0.308, 0.336, z) * (1.0 - smoothstep_scalar(0.354, 0.374, z))
            w_head = smoothstep_scalar(0.354, 0.374, z)
            return {"chest": w_chest, "neck": w_n1, "neck_02": w_n2, "neck_03": w_n3, "head": w_head}

        # 3. Chunky Front Legs (protect lower center chest belly from L/R leg centerline split!)
        if y < -0.015 and y > -0.130 and z < 0.145 and (ax > 0.026 or z < 0.068):
            w_ffoot = 1.0 - smoothstep_scalar(0.018, 0.036, z)
            w_flow = smoothstep_scalar(0.018, 0.036, z) * (1.0 - smoothstep_scalar(0.064, 0.084, z))
            w_fup_raw = smoothstep_scalar(0.064, 0.084, z) * (1.0 - smoothstep_scalar(0.120, 0.145, z))
            lat_leg = smoothstep_scalar(0.024, 0.044, ax) if z >= 0.068 else 1.0
            w_fup = w_fup_raw * lat_leg
            w_chest = max(0.0, (1.0 - w_ffoot - w_flow) - w_fup)
            return {
                f"front_foot_{side}": w_ffoot,
                f"front_lower_{side}": w_flow,
                f"front_upper_{side}": w_fup,
                "chest": w_chest,
            }

        # 4. Chunky Hind Legs (protect lower center belly from L/R thigh split!)
        if y > 0.015 and y < 0.125 and z < 0.142 and (ax > 0.026 or z < 0.068):
            w_foot = 1.0 - smoothstep_scalar(0.018, 0.036, z)
            w_shin = smoothstep_scalar(0.018, 0.036, z) * (1.0 - smoothstep_scalar(0.062, 0.082, z))
            w_thigh_raw = smoothstep_scalar(0.062, 0.082, z) * (1.0 - smoothstep_scalar(0.118, 0.142, z))
            lat_leg = smoothstep_scalar(0.024, 0.044, ax) if z >= 0.068 else 1.0
            w_thigh = w_thigh_raw * lat_leg
            w_hips = max(0.0, (1.0 - w_foot - w_shin) - w_thigh)
            return {
                f"foot_{side}": w_foot,
                f"shin_{side}": w_shin,
                f"thigh_{side}": w_thigh,
                "hips": w_hips,
            }

        # 5. Playful Baby Tail (y > 0.102)
        if y > 0.102:
            w_hips = 1.0 - smoothstep_scalar(0.102, 0.132, y)
            w_t1 = smoothstep_scalar(0.102, 0.132, y) * (1.0 - smoothstep_scalar(0.160, 0.188, y))
            w_t2 = smoothstep_scalar(0.160, 0.188, y) * (1.0 - smoothstep_scalar(0.214, 0.240, y))
            w_t3 = smoothstep_scalar(0.214, 0.240, y)
            return {"hips": w_hips, "tail_01": w_t1, "tail_02": w_t2, "tail_03": w_t3}

        # 6. Core Quadruped Spine & Chest
        w_hips = smoothstep_scalar(0.005, 0.055, y)
        w_spine = (1.0 - smoothstep_scalar(0.005, 0.055, y)) * smoothstep_scalar(-0.055, -0.012, y)
        w_chest = 1.0 - smoothstep_scalar(-0.055, -0.012, y)
        return {"hips": w_hips, "spine": w_spine, "chest": w_chest}

    assign_const_or_fn_weights(body_obj, body_weight_fn)
    finalize_weights(body_obj, smooth_factor=0.42, smooth_repeat=2)

    # Post-smooth rigid re-pinning of distal feet (locks cream toenails 100%!) & forehead dome!
    for v in body_obj.data.vertices:
        p = v.co
        side = "L" if p.x >= 0 else "R"
        if p.z <= 0.022 and abs(p.x) > 0.024:
            target_b = f"front_foot_{side}" if p.y < 0.0 else f"foot_{side}"
            for vg in body_obj.vertex_groups:
                vg.remove([v.index])
            body_obj.vertex_groups[target_b].add([v.index], 1.0, "REPLACE")
        elif p.z > 0.378:
            for vg in body_obj.vertex_groups:
                vg.remove([v.index])
            body_obj.vertex_groups["head"].add([v.index], 1.0, "REPLACE")


def add_brachio_shape_keys(brachio_mesh):
    """
    Adds 4 lightweight Pixar facial morph targets (<= 5 Quest 3 budget) restricted to mat_brachio_body:
      1. happy_smile    — lifts rosy baby cheeks & smiling mouth corners upward
      2. blink_crescent — lifts lower cheek rim softly under eyes during pet_purr / neck_hug / sleep
      3. puff_cheeks    — puffs chubby cheeks outward when blowing giant soap bubbles or nibbling leaves!
      4. brow_fierce    — cute determined brow furrow for trick_rawr, BUDDY_SPAR & SNOWMAN_SMASH!
    """
    brachio_mesh.shape_key_add(name="Basis", from_mix=False)
    sk_smile = brachio_mesh.shape_key_add(name="happy_smile", from_mix=False)
    sk_blink = brachio_mesh.shape_key_add(name="blink_crescent", from_mix=False)
    sk_puff = brachio_mesh.shape_key_add(name="puff_cheeks", from_mix=False)
    sk_brow = brachio_mesh.shape_key_add(name="brow_fierce", from_mix=False)

    skin_mat_idx = next(
        (i for i, m in enumerate(brachio_mesh.data.materials) if m and m.name == "mat_brachio_body"),
        0,
    )
    skin_verts = {vi for poly in brachio_mesh.data.polygons if poly.material_index == skin_mat_idx for vi in poly.vertices}

    for idx in skin_verts:
        co = brachio_mesh.data.vertices[idx].co
        ax = abs(co.x)
        s = 1.0 if co.x >= 0 else -1.0

        # 1. happy_smile: warm upward lift at rosy cheeks & smiling mouth corners
        d_smile = math.sqrt((ax - 0.044) ** 2 + (co.y + 0.140) ** 2 + (co.z - 0.376) ** 2)
        if d_smile < 0.028:
            t = (1.0 - d_smile / 0.028) ** 2
            sk_smile.data[idx].co.z += 0.0052 * t
            sk_smile.data[idx].co.x += s * 0.0022 * t
            sk_smile.data[idx].co.y += 0.0020 * t

        # 2. blink_crescent: cozy lower cheek lift under eyes during neck_hug & pet_purr
        d_lower = math.sqrt((ax - 0.040) ** 2 + (co.y + 0.142) ** 2 + (co.z - 0.386) ** 2)
        if d_lower < 0.024:
            t = (1.0 - d_lower / 0.024) ** 2
            sk_blink.data[idx].co.z += 0.0046 * t
            sk_blink.data[idx].co.x += s * 0.0014 * t

        # 3. puff_cheeks: puffs cheeks outward for blowing giant soap bubbles & chewing leaves!
        d_puff = math.sqrt((ax - 0.046) ** 2 + (co.y + 0.138) ** 2 + (co.z - 0.378) ** 2)
        if d_puff < 0.028:
            t = (1.0 - d_puff / 0.028) ** 2
            sk_puff.data[idx].co.x += s * 0.0072 * t
            sk_puff.data[idx].co.y -= 0.0028 * t

        # 4. brow_fierce: gentle determined supraorbital brow furrow for roar, spar & smash
        d_brow = math.sqrt((ax - 0.038) ** 2 + (co.y + 0.145) ** 2 + (co.z - 0.418) ** 2)
        if d_brow < 0.024:
            t = (1.0 - d_brow / 0.024) ** 2
            sk_brow.data[idx].co.z -= 0.0045 * t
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


def render_eevee_studio_shot(filepath: str, cam_pos: Vector, target: Vector, lens: float = 58.0):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    scene = bpy.context.scene
    _configure_studio_render_engine(scene, cycles_samples=24)
    scene.render.resolution_x = 960
    scene.render.resolution_y = 960
    scene.render.film_transparent = False

    world = bpy.data.worlds.new("BrachioPreviewWorld")
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.80, 0.84, 0.90, 1.0)
        bg.inputs["Strength"].default_value = 0.80
    scene.world = world

    lights = []
    for lname, loc, energy, color, size in [
        ("KeySun", (0.78, -1.05, 1.05), 55.0, (1.0, 0.97, 0.92), 0.80),
        ("FillSky", (-0.85, -0.65, 0.65), 26.0, (0.86, 0.93, 1.0), 1.05),
        ("WarmBackRim", (0.08, 0.92, 0.68), 36.0, (1.0, 0.92, 0.78), 0.85),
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

    cam_data = bpy.data.cameras.new("BrachioPreviewCam")
    cam_obj = bpy.data.objects.new("BrachioPreviewCam", cam_data)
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


def validate_and_report(brachio_mesh, arm_obj):
    verts = [v.co for v in brachio_mesh.data.vertices]
    min_z = min(v.z for v in verts)
    max_z = max(v.z for v in verts)
    min_x = min(v.x for v in verts)
    max_x = max(v.x for v in verts)
    min_y = min(v.y for v in verts)
    max_y = max(v.y for v in verts)
    tri_count = sum(len(p.vertices) - 2 for p in brachio_mesh.data.polygons)
    bone_names = [b.name for b in arm_obj.data.bones]
    nla_names = [t.name for t in arm_obj.animation_data.nla_tracks]
    morph_names = [k.name for k in brachio_mesh.data.shape_keys.key_blocks[1:]] if brachio_mesh.data.shape_keys else []

    print("=== brachio_baby.glb STUDIO CYCLES BAKE Validation ===")
    print(f"Triangles: {tri_count} (budget <= 20,000)")
    print(f"Materials: {len(brachio_mesh.data.materials)} ({', '.join(m.name for m in brachio_mesh.data.materials)})")
    print(f"Morphs   : {len(morph_names)} ({', '.join(morph_names)})")
    print(f"Height  Z: {min_z:.4f}m .. {max_z:.4f}m (total {max_z - min_z:.4f}m)")
    print(f"Width   X: {min_x:.4f}m .. {max_x:.4f}m (total {max_x - min_x:.4f}m)")
    print(f"Length  Y: {min_y:.4f}m (snout, -Y) .. {max_y:.4f}m (tail, +Y)")
    print(f"Bones ({len(bone_names)}): {', '.join(bone_names)}")
    print(f"NLA Clips ({len(nla_names)}): {', '.join(nla_names)}")
    assert abs(min_z) < 0.002, f"Feet not at Z=0: {min_z}"
    assert tri_count <= 20000, f"Exceeded poly budget: {tri_count}"
    assert len(bone_names) <= 32, f"Exceeded bone budget: {len(bone_names)}"
    assert len(brachio_mesh.data.materials) <= 6, f"Too many materials: {len(brachio_mesh.data.materials)}"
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

    # Stage 2 & 3: High-res Pixar clay baby Brachiosaurus sculpt + clean low-poly retopo
    body_high, body_low = build_brachio_body_high_and_low()
    jaw_high, jaw_low = build_brachio_jaw_high_and_low()

    # Stage 4: High-to-Low Cycles Raytraced AO + 1024^2 MikkTSpace Multi-Scale Normal + 1024^2 RGB BaseColor + 512^2 Packed ORM!
    unwrap_and_bake_brachio_cycles([body_low, jaw_low], [body_high, jaw_high], tex_size=1024)

    for ho in (body_high, jaw_high):
        bpy.data.objects.remove(ho, do_unlink=True)

    # Stage 5: Skinning (<= 4 influences, rigid head/dome/toenails, smooth 3-segment long neck!)
    skin_brachio_body(body_low)
    assign_const_or_fn_weights(jaw_low, {"jaw": 1.0})

    # Consolidated <= 6 Quest 3 materials (all upgraded to realistic textured PBR + clearcoat/sheen!)
    mat_eye = create_pixar_honey_eye_material(tex_size=512)
    mat_eyelid = create_textured_eyelid_material(tex_size=256)
    mat_lash = make_flat_material("mat_brachio_lash", "#1B294A", roughness=0.40)
    mat_nail = create_keratin_nail_material(tex_size=256)
    mat_tongue = make_flat_material("mat_brachio_tongue", "#D45C66", roughness=0.22)
    tongue_bsdf = mat_tongue.node_tree.nodes.get("Principled BSDF")
    if tongue_bsdf and "Coat Weight" in tongue_bsdf.inputs:
        tongue_bsdf.inputs["Coat Weight"].default_value = 0.55
        tongue_bsdf.inputs["Coat Roughness"].default_value = 0.09

    detail_objs = build_eyes_eyelids_nails_and_tongue(mat_eye, mat_eyelid, mat_lash, mat_nail, mat_tongue)

    # Unwrap all non-eyeball detail objects before join so zero-area UV tris == 0!
    for obj in detail_objs:
        if obj.name.startswith("brachio_eye_"):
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
    brachio_mesh = bpy.context.view_layer.objects.active
    brachio_mesh.name = "brachio_baby_mesh"
    brachio_mesh.data.name = "brachio_baby_mesh_data"
    brachio_mesh.data.validate(verbose=False)

    # Seat feet cleanly at Z = 0.000
    min_z = min(v.co.z for v in brachio_mesh.data.vertices)
    if abs(min_z) > 1e-6:
        for v in brachio_mesh.data.vertices:
            v.co.z -= min_z
        brachio_mesh.data.update()

    finalize_weights(brachio_mesh, smooth_factor=0.0, smooth_repeat=0)
    add_brachio_shape_keys(brachio_mesh)

    # Stage 5 & 6: 31-Bone Armature + 30 Studio Clips + Synchronized Morphs
    arm_obj = build_armature()
    brachio_mesh.parent = arm_obj
    mod = brachio_mesh.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj

    build_all_brachio_animations(arm_obj, mesh_obj=brachio_mesh)
    validate_and_report(brachio_mesh, arm_obj)

    export_glb(OUT_GLB)
    print(f"Exported Studio Cycles-Baked GLB: {OUT_GLB}")

    # Mandatory build-time axis & concentric eyelid clearance assertions!
    def reset_arm_pose():
        for pb in arm_obj.pose.bones:
            pb.location = (0.0, 0.0, 0.0)
            pb.rotation_euler = (0.0, 0.0, 0.0)
            pb.scale = (1.0, 1.0, 1.0)
        if brachio_mesh.data.shape_keys:
            for kb in brachio_mesh.data.shape_keys.key_blocks[1:]:
                kb.value = 0.0
        arm_obj.update_tag(refresh={"DATA", "TIME"})

    for trk in arm_obj.animation_data.nla_tracks:
        trk.mute = True
    if brachio_mesh.data.shape_keys and brachio_mesh.data.shape_keys.animation_data:
        for trk in brachio_mesh.data.shape_keys.animation_data.nla_tracks:
            trk.mute = True
    reset_arm_pose()
    bpy.context.view_layer.update()

    jaw_rest_z = arm_obj.pose.bones["jaw"].tail.z
    arm_obj.pose.bones["jaw"].rotation_euler = (math.radians(32), 0.0, 0.0)
    bpy.context.view_layer.update()
    jaw_open_z = arm_obj.pose.bones["jaw"].tail.z
    print(f"Jaw axis verify: rest_z={jaw_rest_z:.4f} -> +32deg open_z={jaw_open_z:.4f}")
    assert jaw_open_z < jaw_rest_z - 0.015, f"Jaw +X must open DOWNWARD! rest={jaw_rest_z}, open={jaw_open_z}"

    reset_arm_pose()
    bpy.context.view_layer.update()
    head_rest_z = arm_obj.pose.bones["head"].tail.z
    arm_obj.pose.bones["head"].rotation_euler = (math.radians(24), 0.0, 0.0)
    bpy.context.view_layer.update()
    head_bow_z = arm_obj.pose.bones["head"].tail.z
    print(f"Head axis verify: rest_z={head_rest_z:.4f} -> +24deg bow_z={head_bow_z:.4f}")
    assert head_bow_z < head_rest_z - 0.018, f"Head +X must bow DOWNWARD! rest={head_rest_z}, bow={head_bow_z}"

    reset_arm_pose()
    bpy.context.view_layer.update()
    neck_rest_y = arm_obj.pose.bones["neck"].tail.y
    arm_obj.pose.bones["neck"].rotation_euler = (math.radians(24), 0.0, 0.0)
    bpy.context.view_layer.update()
    neck_fwd_y = arm_obj.pose.bones["neck"].tail.y
    print(f"Neck axis verify: rest_y={neck_rest_y:.4f} -> +24deg fwd_y={neck_fwd_y:.4f}")
    assert neck_fwd_y < neck_rest_y - 0.015, f"Neck +X must bend FORWARD (-Y)! rest={neck_rest_y}, fwd={neck_fwd_y}"

    reset_arm_pose()
    bpy.context.view_layer.update()
    lid_rest_z = arm_obj.pose.bones["eyelid_L"].tail.z
    arm_obj.pose.bones["eyelid_L"].rotation_euler = (math.radians(60), 0.0, 0.0)
    bpy.context.view_layer.update()
    lid_close_z = arm_obj.pose.bones["eyelid_L"].tail.z
    print(f"Eyelid axis verify: rest_z={lid_rest_z:.4f} -> +60deg close_z={lid_close_z:.4f}")
    assert lid_close_z < lid_rest_z - 0.012, f"Eyelid +X must close DOWNWARD! rest={lid_rest_z}, close={lid_close_z}"

    # Concentric eyelid radial clearance assertion across 0..86 deg!
    lid_mat_idx = next(i for i, m in enumerate(brachio_mesh.data.materials) if m and m.name == "mat_brachio_eyelid")
    lid_verts_l = {
        vi
        for p in brachio_mesh.data.polygons
        if p.material_index == lid_mat_idx
        for vi in p.vertices
        if brachio_mesh.data.vertices[vi].co.x > 0
    }
    min_eye_clr = 1e9
    for deg in (0.0, 30.0, 60.0, 86.0):
        reset_arm_pose()
        arm_obj.pose.bones["eyelid_L"].rotation_euler = (math.radians(deg), 0.0, 0.0)
        bpy.context.view_layer.update()
        deps = bpy.context.evaluated_depsgraph_get()
        ev = brachio_mesh.evaluated_get(deps)
        em = ev.to_mesh()
        for vi in lid_verts_l:
            d = (em.vertices[vi].co - EYE_CENTER_L).length - 0.0156
            if d < min_eye_clr:
                min_eye_clr = d
        ev.to_mesh_clear()
    print(f"Eyelid min radial clearance over eyeball across 0..86deg: {min_eye_clr * 1000:.2f} mm")
    assert min_eye_clr >= 0.0015, f"Eyelid clips into eyeball! min_clr={min_eye_clr}"

    def _activate_preview_clip(cname: str, frame: int):
        reset_arm_pose()
        for trk in arm_obj.animation_data.nla_tracks:
            trk.mute = trk.name != cname
        if brachio_mesh.data.shape_keys and brachio_mesh.data.shape_keys.animation_data:
            for trk in brachio_mesh.data.shape_keys.animation_data.nla_tracks:
                trk.mute = trk.name != cname
        bpy.context.scene.frame_set(frame)
        arm_obj.update_tag(refresh={"DATA", "TIME"})
        bpy.context.view_layer.update()

    # A. Clean Neutral 3/4 Beauty Render
    reset_arm_pose()
    bpy.context.view_layer.update()
    render_eevee_studio_shot(
        OUT_PREVIEW_REST,
        cam_pos=Vector((0.58, -0.78, 0.34)),
        target=Vector((0.0, 0.0, 0.22)),
        lens=56.0,
    )

    # B. Tall Treetop Leaf-Branch Stretch Pose (neck_stretch frame 12)
    _activate_preview_clip("neck_stretch", 12)
    render_eevee_studio_shot(
        OUT_PREVIEW_STRETCH,
        cam_pos=Vector((0.58, -0.82, 0.38)),
        target=Vector((0.0, -0.02, 0.24)),
        lens=54.0,
    )

    # C. Mid-Roar / Open Jaw Verify Render (trick_rawr frame 16)
    _activate_preview_clip("trick_rawr", 16)
    render_eevee_studio_shot(
        OUT_PREVIEW_ROAR,
        cam_pos=Vector((0.36, -0.56, 0.44)),
        target=Vector((0.0, -0.10, 0.39)),
        lens=64.0,
    )

    # D. Standing Quest 3 High-Angle Tickle POV (verifies 100% sealed brow-matched eyelids!)
    _activate_preview_clip("tickle_squirm", 10)
    render_eevee_studio_shot(
        OUT_PREVIEW_TICKLE,
        cam_pos=Vector((0.26, -0.46, 0.72)),
        target=Vector((0.0, -0.10, 0.39)),
        lens=66.0,
    )


if __name__ == "__main__":
    main()
