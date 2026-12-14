"""
Headless Blender 5.3 Studio QA & Visual Contact-Sheet Harness for .glb Assets.

Inspects any character, prop, or wearable .glb and outputs:
  1. qa_report.json         — Quantitative geometry, UV, rig, weight, axis, and animation telemetry
  2. turnaround_sheet.png   — 2x2 grid: FRONT, SIDE, BACK, 3/4 BEAUTY (for concept comparison)
  3. topology_uv_sheet.png  — 1x2 grid: WIREFRAME TOPOLOGY + UV CHECKERBOARD
  4. pose_stress_sheet.png  — 3x2 grid: JAW OPEN, EYES CLOSED, HIGH POV TICKLE, BEND/FOLD, STRIDE, SOCKETS/WEARABLES
  5. anim_filmstrip_<c>.png — 1xN horizontal filmstrip contact sheets for requested clips

Usage:
  /Applications/Blender.app/Contents/MacOS/Blender --background \
    --python .agents/skills/studio-3d-asset-workflow/scripts/qa_inspect_glb.py \
    -- public/assets/models/trike_baby.glb \
    --out-dir blender/work/qa_trike_baby \
    --clips walk,run,idle,trick_rawr \
    --wearables public/assets/models/wearables.glb \
    --toys public/assets/models/toys.glb
"""

import argparse
import json
import math
import os
import struct
import sys
import tempfile

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

STANDARD_33_CLIPS = (
    "idle",
    "walk",
    "run",
    "happy_hop",
    "hatch_pop",
    "pet_purr",
    "tickle_squirm",
    "eat_chomp",
    "sneeze_puff",
    "stalk_crouch",
    "pounce",
    "sleep_loop",
    "jump_up",
    "jump_down",
    "trick_rawr",
    "trick_spin",
    "trick_highfive",
    "curious_tilt",
    "yawn_stretch",
    "happy_dance",
    "shy_peek",
    "wave_hello",
    "silly_wiggle",
    "tail_chase",
    "playful_bow",
    "band_jam",
    "buddy_boop",
    "buddy_cheer",
    "parade_march",
    "photo_pose",
    "startle_giggle",
    "cuddle_nuzzle",
    "pass_toss",
)
STANDARD_25_CLIPS = STANDARD_33_CLIPS[:25]
FLYING_10_CLIPS = (
    "fly_flap",
    "fly_glide",
    "takeoff",
    "land",
    "hand_perch",
    "sky_boop_hover",
    "fish_dive_stoop",
    "fish_lunge_snap",
    "fish_gulp_soar",
    "talon_snatch",
)
FLYING_9_CLIPS = FLYING_10_CLIPS[:9]
FLYING_6_CLIPS = FLYING_10_CLIPS[:6]
FLYING_5_CLIPS = FLYING_10_CLIPS[:5]
SPIN_UPRIGHT_CLIPS = ("trick_spin", "tail_chase")
PROP_PACK_POLY_BUDGETS = {
    "toys.glb": 30000,
    "living_room.glb": 30000,
    "wearables.glb": 22000,
    "species_costumes.glb": 22000,
    "egg_and_nest.glb": 18000,
    "nest_upgrades.glb": 12000,
    "band_instruments.glb": 10000,
}
LOOPING_CLIPS = {
    "idle",
    "walk",
    "run",
    "pet_purr",
    "tickle_squirm",
    "stalk_crouch",
    "sleep_loop",
    "fly_flap",
    "fly_glide",
    "hand_perch",
    "spar_paw",
    "frill_groom",
    "neck_hug",
    "table_peek",
    "stomp_dance",
    "band_jam",
    "buddy_cheer",
    "parade_march",
    "cuddle_nuzzle",
    "sky_boop_hover",
    "fish_dive_stoop",
}
THIN_DOUBLE_SIDED_KEYWORDS = (
    "membrane",
    "patagium",
    "wing_sheet",
    "leaf",
    "fern",
    "cape",
    "cloak",
    "scarf",
    "ribbon",
    "lash",
    "feather",
    "petal",
)
AIRBORNE_CLIPS = {
    "fly_flap",
    "fly_glide",
    "fish_dive_stoop",
    "fish_lunge_snap",
    "fish_gulp_soar",
    "talon_snatch",
}
MANDATORY_BONES = (
    "head",
    "neck",
    "jaw",
    "spine",
    "foot_L",
    "foot_R",
    "socket_mouth",
    "socket_hat",
    "socket_neck",
)
MANDATORY_FLYER_BONES = ("wing_upper_L", "wing_upper_R", "wing_forearm_L", "wing_forearm_R")

# Minimal 5x7 crisp bitmap font (top-to-bottom rows, 5 bits wide) for tile labels
FONT_5X7 = {
    "A": ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    "B": ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
    "C": ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    "D": ["11100", "10010", "10001", "10001", "10001", "10010", "11100"],
    "E": ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    "F": ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
    "G": ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
    "H": ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
    "I": ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
    "J": ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
    "K": ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    "L": ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    "M": ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
    "N": ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
    "O": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    "P": ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    "Q": ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
    "R": ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    "S": ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    "T": ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    "U": ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
    "V": ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
    "W": ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
    "X": ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
    "Y": ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
    "Z": ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
    "0": ["01110", "10011", "10101", "10101", "11001", "10001", "01110"],
    "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
    "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
    "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
    "6": ["01110", "10000", "11110", "10001", "10001", "10001", "01110"],
    "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    "9": ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
    "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
    "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
    "_": ["00000", "00000", "00000", "00000", "00000", "00000", "11111"],
    ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
    ":": ["00000", "01100", "01100", "00000", "01100", "01100", "00000"],
    "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
    "(": ["00010", "00100", "01000", "01000", "01000", "00100", "00010"],
    ")": ["01000", "00100", "00010", "00010", "00010", "00100", "01000"],
    " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
}


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description="Headless Blender 5.2 QA harness for .glb assets")
    parser.add_argument("glb_path", help="Path to target .glb model")
    parser.add_argument("--out-dir", default=None, help="Output directory for JSON + PNG sheets")
    parser.add_argument(
        "--clips",
        default=None,
        help="Comma-separated clip names for animation filmstrips (auto-selected if omitted)",
    )
    parser.add_argument("--wearables", default=None, help="Optional path to wearables.glb for socket fit check")
    parser.add_argument("--toys", default=None, help="Optional path to toys.glb for mouth carry check")
    parser.add_argument("--tile-size", type=int, default=480, help="Square resolution of each rendered panel")
    parser.add_argument("--filmstrip-frames", type=int, default=6, help="Frames per animation filmstrip")
    parser.add_argument("--skip-renders", action="store_true", help="Only run JSON telemetry without rendering PNGs")
    return parser.parse_args(argv)


def srgb_to_linear(c: float) -> float:
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def reset_armature_pose(arm_obj):
    if arm_obj is not None:
        if arm_obj.animation_data:
            arm_obj.animation_data.action = None
            for trk in arm_obj.animation_data.nla_tracks:
                trk.mute = True
        for pb in arm_obj.pose.bones:
            pb.location = (0.0, 0.0, 0.0)
            pb.rotation_euler = (0.0, 0.0, 0.0)
            pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
            pb.scale = (1.0, 1.0, 1.0)
        arm_obj.update_tag(refresh={"DATA", "TIME"})
    for sk in bpy.data.shape_keys:
        if sk.animation_data:
            sk.animation_data.action = None
            for trk in sk.animation_data.nla_tracks:
                trk.mute = True
        for kb in sk.key_blocks[1:]:
            kb.value = 0.0
        sk.update_tag()
    bpy.context.view_layer.update()


def activate_clip_at_frame(arm_obj, clip_name: str, frame: float):
    """Mutes all tracks except clip_name (armature + shape keys), resets pose, and flushes Blender 5.2 depsgraph."""
    reset_armature_pose(arm_obj)
    if arm_obj is None or not arm_obj.animation_data:
        return False
    found = False
    for trk in arm_obj.animation_data.nla_tracks:
        is_match = trk.name == clip_name or any(s.action and s.action.name == clip_name for s in trk.strips)
        trk.mute = not is_match
        if is_match:
            found = True
    for sk in bpy.data.shape_keys:
        if sk.animation_data:
            for trk in sk.animation_data.nla_tracks:
                is_match = trk.name == clip_name or any(s.action and s.action.name == clip_name for s in trk.strips)
                trk.mute = not is_match
            sk.update_tag()
    if not found:
        act = bpy.data.actions.get(clip_name)
        if act is not None:
            arm_obj.animation_data.action = act
            found = True
    if found:
        frame_int = int(math.floor(frame))
        subframe = float(frame - frame_int)
        bpy.context.scene.frame_set(frame_int, subframe=subframe)
        # Blender 5.2 requires explicit armature update_tag() after toggling NLA track.mute so evaluated meshes flush!
        arm_obj.update_tag(refresh={"DATA", "TIME"})
        bpy.context.view_layer.update()
    return found


def get_clip_frame_range(arm_obj, clip_name: str):
    if arm_obj and arm_obj.animation_data:
        for trk in arm_obj.animation_data.nla_tracks:
            for strip in trk.strips:
                if trk.name == clip_name or (strip.action and strip.action.name == clip_name):
                    return (float(strip.frame_start), float(strip.frame_end))
    act = bpy.data.actions.get(clip_name)
    if act is not None:
        r0, r1 = act.frame_range
        return (float(r0), float(r1))
    return (1.0, 24.0)


def list_clip_names(arm_obj):
    names = []
    seen = set()
    if arm_obj and arm_obj.animation_data:
        for trk in arm_obj.animation_data.nla_tracks:
            cname = trk.name
            if trk.strips and trk.strips[0].action:
                cname = trk.strips[0].action.name
            if cname not in seen:
                seen.add(cname)
                names.append(cname)
    for act in bpy.data.actions:
        if act.name not in seen:
            seen.add(act.name)
            names.append(act.name)
    return names


def audit_eyelid_geometry_and_color(mesh_objs, arm_obj, clip_names):
    """
    Audits eyelid-over-eyeball rotational clearance, closed-eye upper-hemisphere coverage,
    and flat-eyelid vs. baked-skin luminance parity (catching Quest 3 clipping/pale-lid bugs).
    """
    result = {}
    if arm_obj is None:
        return result

    clip_set = set(clip_names)
    bone_set = {b.name for b in arm_obj.data.bones}

    # 1. Flat eyelid material vs. textured skin luminance parity
    eyelid_lum = None
    skin_lums = []
    for obj in mesh_objs:
        for mat in obj.data.materials:
            if not mat or not mat.node_tree:
                continue
            bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if not bsdf:
                continue
            bc_inp = bsdf.inputs.get("Base Color")
            has_tex = bc_inp is not None and bc_inp.is_linked
            if "eyelid" in mat.name.lower() and not has_tex and bc_inp is not None:
                c = bc_inp.default_value
                eyelid_lum = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
            elif has_tex and "eye" not in mat.name.lower():
                tex_n = next(
                    (n for n in mat.node_tree.nodes if n.type == "TEX_IMAGE" and n.image and n.image.colorspace_settings.name == "sRGB"),
                    None,
                )
                if tex_n is not None:
                    raw = np.empty(len(tex_n.image.pixels), dtype=np.float32)
                    tex_n.image.pixels.foreach_get(raw)
                    rgb = raw.reshape((-1, 4))[::16, :3]
                    # Filter out bright pale cream/yellow bellies & near-black margins to estimate body skin tone
                    non_belly = (rgb[:, 0] < 0.72) & ((rgb[:, 0] + rgb[:, 1] + rgb[:, 2]) > 0.12)
                    if np.any(non_belly):
                        lin = np.where(rgb[non_belly] <= 0.04045, rgb[non_belly] / 12.92, ((rgb[non_belly] + 0.055) / 1.055) ** 2.4)
                        lum = 0.2126 * lin[:, 0] + 0.7152 * lin[:, 1] + 0.0722 * lin[:, 2]
                        skin_lums.append(float(np.median(lum)))

    if eyelid_lum is not None and skin_lums:
        skin_med = float(np.median(skin_lums))
        if skin_med > 1e-4:
            result["eyelid_to_skin_lum_ratio"] = round(eyelid_lum / skin_med, 3)

    # 2. Geometric BVH clearance & closed-eye upper-hemisphere coverage on L/R eye+eyelid pairs
    pairs = [(s, f"eye_{s}", f"eyelid_{s}") for s in ("L", "R") if f"eye_{s}" in bone_set and f"eyelid_{s}" in bone_set]
    if not pairs:
        return result

    # Identify static mesh vertex/triangle indices per eye and eyelid bone
    part_map = {}
    for side, eye_b, lid_b in pairs:
        eye_entries = []
        lid_entries = []
        for obj in mesh_objs:
            me = obj.data
            me.calc_loop_triangles()
            vg_eye = obj.vertex_groups.get(eye_b)
            vg_lid = obj.vertex_groups.get(lid_b)
            if vg_eye:
                e_verts = {
                    v.index for v in me.vertices if any(g.group == vg_eye.index and g.weight > 0.5 for g in v.groups)
                }
                e_tris = [
                    tuple(tri.vertices) for tri in me.loop_triangles if all(vi in e_verts for vi in tri.vertices)
                ]
                if e_verts and e_tris:
                    eye_entries.append((obj, e_verts, e_tris))
            if vg_lid:
                # Prefer eyelid skin material (exclude lash tubes if a dedicated eyelid material exists)
                lid_mat_idxs = {
                    i for i, m in enumerate(me.materials) if m and "eyelid" in m.name.lower()
                }
                l_verts = {
                    v.index for v in me.vertices if any(g.group == vg_lid.index and g.weight > 0.5 for g in v.groups)
                }
                l_tris = [
                    tuple(tri.vertices)
                    for tri in me.loop_triangles
                    if all(vi in l_verts for vi in tri.vertices)
                    and (not lid_mat_idxs or tri.material_index in lid_mat_idxs)
                ]
                if lid_mat_idxs and l_tris:
                    l_verts = {vi for tri in l_tris for vi in tri}
                if l_verts and l_tris:
                    lid_entries.append((obj, l_verts, l_tris))
        if eye_entries and lid_entries:
            part_map[side] = (eye_b, lid_b, eye_entries, lid_entries)

    if not part_map:
        return result

    def _eval_side(side):
        _, _, eye_entries, lid_entries = part_map[side]
        deps = bpy.context.evaluated_depsgraph_get()
        e_pts = []
        e_polys = []
        for obj, _, e_tris in eye_entries:
            ev = obj.evaluated_get(deps)
            em = ev.to_mesh()
            mw = ev.matrix_world
            v_map = {}
            for a, b, c in e_tris:
                tri_i = []
                for vi in (a, b, c):
                    if vi not in v_map:
                        v_map[vi] = len(e_pts)
                        e_pts.append(mw @ em.vertices[vi].co)
                    tri_i.append(v_map[vi])
                e_polys.append(tuple(tri_i))
            ev.to_mesh_clear()

        l_pts = []
        l_polys = []
        for obj, _, l_tris in lid_entries:
            ev = obj.evaluated_get(deps)
            em = ev.to_mesh()
            mw = ev.matrix_world
            v_map = {}
            for a, b, c in l_tris:
                tri_i = []
                for vi in (a, b, c):
                    if vi not in v_map:
                        v_map[vi] = len(l_pts)
                        l_pts.append(mw @ em.vertices[vi].co)
                    tri_i.append(v_map[vi])
                l_polys.append(tuple(tri_i))
            ev.to_mesh_clear()

        eye_center = sum(e_pts, Vector((0.0, 0.0, 0.0))) / max(1, len(e_pts))
        # Ensure eye triangle winding faces outward from eye_center for accurate signed normal distance
        fixed_e_polys = []
        for a, b, c in e_polys:
            va, vb, vc = e_pts[a], e_pts[b], e_pts[c]
            n = (vb - va).cross(vc - va)
            if n.dot(((va + vb + vc) / 3.0) - eye_center) < 0.0:
                fixed_e_polys.append((a, c, b))
            else:
                fixed_e_polys.append((a, b, c))

        eye_bvh = BVHTree.FromPolygons(e_pts, fixed_e_polys)
        min_clr = 1e9
        clip_cnt = 0
        for p in l_pts:
            hit_loc, hit_nrm, _, _ = eye_bvh.find_nearest(p)
            if hit_loc is None or hit_nrm is None:
                continue
            signed_d = (p - hit_loc).dot(hit_nrm)
            if signed_d < min_clr:
                min_clr = signed_d
            if signed_d < -0.00015:
                clip_cnt += 1
        return eye_center, e_pts, l_pts, l_polys, min_clr, clip_cnt

    min_clearance_m = 1e9
    max_clip_verts = 0
    closed_upper_cov_min = None

    # Pose list: rest + closed clips (pet_purr, tickle_squirm, sleep_loop)
    poses_to_check = [("rest", None, 0.0, False)]
    for cname, frac in (("pet_purr", 0.5), ("tickle_squirm", 0.3), ("sleep_loop", 0.5)):
        if cname in clip_set:
            f0, f1 = get_clip_frame_range(arm_obj, cname)
            poses_to_check.append((cname, cname, round(f0 + (f1 - f0) * frac), True))

    for _, cname, fr, check_cov in poses_to_check:
        if cname is None:
            reset_armature_pose(arm_obj)
        else:
            activate_clip_at_frame(arm_obj, cname, fr)
        for side in part_map:
            eye_b, _, _, _ = part_map[side]
            eye_center, e_pts, l_pts, l_polys, clr, clips = _eval_side(side)
            min_clearance_m = min(min_clearance_m, clr)
            max_clip_verts = max(max_clip_verts, clips)

            if check_cov and l_polys:
                lid_bvh = BVHTree.FromPolygons(l_pts, l_polys)
                # Read EVALUATED armature pose (Blender 5.2 NLA updates arm_eval.pose.bones, not unevaluated arm_obj!)
                deps = bpy.context.evaluated_depsgraph_get()
                arm_eval = arm_obj.evaluated_get(deps)
                pb_eye = arm_eval.pose.bones[eye_b]
                eye_rest_rot = (arm_eval.matrix_world @ pb_eye.bone.matrix_local).to_3x3()
                eye_cur_rot = (arm_eval.matrix_world @ pb_eye.matrix).to_3x3()
                eye_delta_rot = eye_cur_rot @ eye_rest_rot.inverted()
                head_up = (eye_delta_rot @ Vector((0.0, 0.0, 1.0))).normalized()
                # Outward gaze direction combines head forward (-Y) and lateral side (+/-X)
                lat_x = 0.45 if side == "L" else -0.45
                eye_fwd = (eye_delta_rot @ Vector((lat_x, -0.90, 0.0))).normalized()
                # Check rays from eye_center through upper-front eyeball vertices (visible from standing Quest 3 POV!)
                tested = 0
                covered = 0
                for ep in e_pts:
                    ray_d = ep - eye_center
                    rlen = ray_d.length
                    if rlen < 1e-5:
                        continue
                    ray_u = ray_d / rlen
                    # Front-upper hemisphere: facing outward along eye_fwd & above eye equator along head_up
                    if ray_u.dot(eye_fwd) > 0.35 and ray_u.dot(head_up) > 0.15:
                        tested += 1
                        # Cast from outside inward along -ray_u (hits outward-facing front faces cleanly!)
                        origin_out = eye_center + ray_u * (rlen * 2.2)
                        loc_in, _, _, _ = lid_bvh.ray_cast(origin_out, -ray_u, rlen * 2.0)
                        loc_out, _, _, _ = (
                            (loc_in, None, None, None) if loc_in is not None else lid_bvh.ray_cast(eye_center, ray_u, rlen * 2.0)
                        )
                        if loc_in is not None or loc_out is not None:
                            covered += 1
                if tested >= 6:
                    cov_pct = (covered / tested) * 100.0
                    if closed_upper_cov_min is None or cov_pct < closed_upper_cov_min:
                        closed_upper_cov_min = cov_pct

    # Also sweep eyelid_L through +30, +60, +80 deg from rest to catch mid-blink ellipsoid clipping!
    if "L" in part_map:
        for deg in (30.0, 60.0, 80.0):
            reset_armature_pose(arm_obj)
            pb = arm_obj.pose.bones["eyelid_L"]
            old_m = pb.rotation_mode
            pb.rotation_mode = "XYZ"
            pb.rotation_euler = (math.radians(deg), 0.0, 0.0)
            bpy.context.view_layer.update()
            _, _, _, _, clr, clips = _eval_side("L")
            pb.rotation_mode = old_m
            min_clearance_m = min(min_clearance_m, clr)
            max_clip_verts = max(max_clip_verts, clips)

    reset_armature_pose(arm_obj)
    if min_clearance_m < 1e8:
        result["min_clearance_mm"] = round(min_clearance_m * 1000.0, 3)
        result["max_clipping_verts"] = max_clip_verts
    if closed_upper_cov_min is not None:
        result["closed_upper_hemisphere_coverage_pct"] = round(closed_upper_cov_min, 1)
    return result


def _smoothstep(edge0: float, edge1: float, x: float) -> float:
    t = max(0.0, min(1.0, (x - edge0) / max(1e-6, edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def inspect_glb_binary_contract(glb_path: str) -> dict:
    """Inspects raw glTF 2.0 JSON chunk for KTX2-only images, TEXCOORD_0, and MikkTSpace TANGENT."""
    with open(glb_path, "rb") as f:
        header = f.read(20)
        if len(header) < 20:
            return {"non_ktx2_images": ["invalid_glb_header"], "missing_uv0_prims": 0, "missing_tangent_prims": 0}
        chunk0_len = struct.unpack_from("<I", header, 12)[0]
        raw_json = f.read(chunk0_len).decode("utf-8")
    data = json.loads(raw_json)
    non_ktx2_images = []
    for idx, img in enumerate(data.get("images", [])):
        mt = img.get("mimeType", "")
        if mt != "image/ktx2":
            non_ktx2_images.append(f"image[{idx}]:{mt or 'missing'}")
    missing_uv0_prims = 0
    missing_tangent_prims = 0
    for mesh in data.get("meshes", []):
        for prim in mesh.get("primitives", []):
            attrs = prim.get("attributes", {})
            if "TEXCOORD_0" not in attrs:
                missing_uv0_prims += 1
            if "TANGENT" not in attrs:
                missing_tangent_prims += 1
    return {
        "non_ktx2_images": non_ktx2_images,
        "missing_uv0_prims": missing_uv0_prims,
        "missing_tangent_prims": missing_tangent_prims,
    }


def _extract_membrane_mesh_data(membrane_objs, deps):
    """Returns (verts: list[Vector], polys: list[tuple[int,int,int]], normals: np.ndarray, centroids: np.ndarray)."""
    mem_verts = []
    mem_polys = []
    v_offset = 0
    for m_obj in membrane_objs:
        ev = m_obj.evaluated_get(deps)
        me = ev.to_mesh()
        me.calc_loop_triangles()
        wm = ev.matrix_world
        mem_mat_slots = {
            idx
            for idx, mat in enumerate(me.materials)
            if mat is not None and ("membrane" in mat.name.lower() or "patagium" in mat.name.lower())
        }
        for v in me.vertices:
            mem_verts.append(wm @ v.co)
        for tri in me.loop_triangles:
            if mem_mat_slots and tri.material_index not in mem_mat_slots:
                continue
            mem_polys.append((tri.vertices[0] + v_offset, tri.vertices[1] + v_offset, tri.vertices[2] + v_offset))
        v_offset += len(me.vertices)
        ev.to_mesh_clear()

    if not mem_polys:
        return mem_verts, mem_polys, np.zeros((0, 3), dtype=np.float32), np.zeros((0, 3), dtype=np.float32)

    v_arr = np.array([(v.x, v.y, v.z) for v in mem_verts], dtype=np.float32)
    p_arr = np.array(mem_polys, dtype=np.int32)
    v0 = v_arr[p_arr[:, 0]]
    v1 = v_arr[p_arr[:, 1]]
    v2 = v_arr[p_arr[:, 2]]
    cross = np.cross(v1 - v0, v2 - v0)
    lens = np.linalg.norm(cross, axis=1, keepdims=True)
    normals = np.divide(cross, np.maximum(lens, 1e-10))
    centroids = (v0 + v1 + v2) / 3.0
    return mem_verts, mem_polys, normals, centroids


def audit_wing_membrane_clearance(mesh_objs, arm_obj, clip_names):
    """
    For flyers with wing membranes:
      1. Verifies single-sheet DoubleSide membrane geometry (0 sub-mm Z-fighting duplicate layers).
      2. Casts BVH rays along upper arm & forearm against the evaluated membrane across every clip
         to guarantee 0 arm-through-wing penetrations.
      3. Verifies `wing_fold_drape` morph sync against `smoothstep(68°, 110°)` of `min(wing_hand_L, R)`.
      4. Checks rest-smooth manifold triangle pairs for dihedral normal inversions during fold/spread.
    """
    from mathutils.kdtree import KDTree

    if arm_obj is None:
        return {}
    bone_names = {b.name for b in arm_obj.data.bones}
    if not {"wing_upper_L", "wing_forearm_L", "wing_upper_R", "wing_forearm_R"}.issubset(bone_names):
        return {}

    membrane_objs = []
    single_sided_membrane_mats = []
    for obj in mesh_objs:
        has_mem_mat = False
        for m in obj.data.materials:
            if m is not None and ("membrane" in m.name.lower() or "patagium" in m.name.lower()):
                has_mem_mat = True
                if m.use_backface_culling and m.name not in single_sided_membrane_mats:
                    single_sided_membrane_mats.append(m.name)
        if has_mem_mat or "membrane" in obj.name.lower() or "patagium" in obj.name.lower():
            membrane_objs.append(obj)
    if not membrane_objs:
        return {}

    # Rest-pose single-sheet Z-fight check & smooth manifold adjacency map for inversion detection
    reset_armature_pose(arm_obj)
    rest_deps = bpy.context.evaluated_depsgraph_get()
    _rest_verts, rest_polys, rest_normals, rest_centroids = _extract_membrane_mesh_data(membrane_objs, rest_deps)
    double_layer_zfight_pairs = 0
    if len(rest_polys) > 0:
        kd = KDTree(len(rest_polys))
        for i, c in enumerate(rest_centroids):
            kd.insert(Vector((float(c[0]), float(c[1]), float(c[2]))), i)
        kd.balance()
        for i, c in enumerate(rest_centroids):
            for _co, j, _dist in kd.find_range(Vector((float(c[0]), float(c[1]), float(c[2]))), 0.0008):
                if j <= i:
                    continue
                if float(np.dot(rest_normals[i], rest_normals[j])) < -0.7:
                    double_layer_zfight_pairs += 1
    double_layer_zfight_ratio = double_layer_zfight_pairs / max(1, len(rest_polys))

    # Build smooth rest-pose shared manifold edges (dot > 0.35 in rest pose)
    edge_to_tris: dict[tuple[int, int], list[int]] = {}
    for ti, (a, b, c) in enumerate(rest_polys):
        for u, v in ((a, b), (b, c), (c, a)):
            key = (u, v) if u < v else (v, u)
            edge_to_tris.setdefault(key, []).append(ti)
    smooth_adj_a = []
    smooth_adj_b = []
    for tris in edge_to_tris.values():
        if len(tris) == 2:
            t0, t1 = tris
            if float(np.dot(rest_normals[t0], rest_normals[t1])) > 0.35:
                smooth_adj_a.append(t0)
                smooth_adj_b.append(t1)
    adj_a = np.array(smooth_adj_a, dtype=np.int32)
    adj_b = np.array(smooth_adj_b, dtype=np.int32)

    has_wing_hands = "wing_hand_L" in bone_names and "wing_hand_R" in bone_names
    drape_objs = [
        o for o in membrane_objs if o.data.shape_keys and "wing_fold_drape" in o.data.shape_keys.key_blocks
    ]

    total_hits = 0
    worst_clips = []
    frames_checked = 0
    max_drape_sync_error = 0.0
    worst_drape_clip = ""
    inverted_edge_frames = 0
    max_inverted_edges = 0
    worst_inv_clip = ""

    for cname in clip_names:
        f0, f1 = get_clip_frame_range(arm_obj, cname)
        sample_frames = sorted(
            {
                int(round(f0)),
                int(round(f0 + (f1 - f0) * 0.25)),
                int(round(f0 + (f1 - f0) * 0.5)),
                int(round(f0 + (f1 - f0) * 0.75)),
                int(round(f1)),
            }
        )
        clip_hits = 0
        for fr in sample_frames:
            activate_clip_at_frame(arm_obj, cname, float(fr))
            deps = bpy.context.evaluated_depsgraph_get()
            arm_ev = arm_obj.evaluated_get(deps)
            frames_checked += 1

            mem_verts, mem_polys, mem_normals, _centroids = _extract_membrane_mesh_data(membrane_objs, deps)
            if not mem_polys:
                continue

            # Check manifold dihedral normal flips (dot < -0.85 catches inverted PSD strips without flagging wrist creases)
            if len(adj_a) > 0 and len(mem_normals) == len(rest_polys):
                dots = np.einsum("ij,ij->i", mem_normals[adj_a], mem_normals[adj_b])
                inv_count = int(np.sum(dots < -0.85))
                if inv_count > 0:
                    inverted_edge_frames += 1
                    if inv_count > max_inverted_edges:
                        max_inverted_edges = inv_count
                        worst_inv_clip = f"{cname}@f{fr}"

            # Check wing_fold_drape morph sync against wing_hand_L/R fold angle
            if has_wing_hands and drape_objs:
                pb_hl = arm_ev.pose.bones["wing_hand_L"]
                pb_hr = arm_ev.pose.bones["wing_hand_R"]
                ang_l = math.degrees(pb_hl.matrix_basis.to_quaternion().angle)
                ang_r = math.degrees(pb_hr.matrix_basis.to_quaternion().angle)
                expected_drape = _smoothstep(68.0, 110.0, min(ang_l, ang_r))
                ev_drape_obj = drape_objs[0].evaluated_get(deps)
                actual_drape = float(ev_drape_obj.data.shape_keys.key_blocks["wing_fold_drape"].value)
                err = abs(actual_drape - expected_drape)
                if err > max_drape_sync_error:
                    max_drape_sync_error = err
                    worst_drape_clip = f"{cname}@f{fr:.1f} (actual={actual_drape:.2f}, exp={expected_drape:.2f})"

            bvh = BVHTree.FromPolygons(mem_verts, mem_polys, epsilon=1e-5)

            # Probe interior of forearm bone & carpal wrist-to-hand interior segment
            for side in ("L", "R"):
                pb_up = arm_ev.pose.bones.get(f"wing_upper_{side}")
                pb_fa = arm_ev.pose.bones.get(f"wing_forearm_{side}")
                if pb_up is None or pb_fa is None:
                    continue
                p_sh = arm_ev.matrix_world @ pb_up.head
                p_el = arm_ev.matrix_world @ pb_fa.head
                p_wr = arm_ev.matrix_world @ pb_fa.tail
                for a, b in ((p_sh, p_el), (p_el, p_wr)):
                    seg = b - a
                    seg_len = seg.length
                    if seg_len < 0.015:
                        continue
                    # Trim 14% off joint endpoints where membrane attaches to shoulder/wrist
                    p0 = a + seg * 0.14
                    p1 = b - seg * 0.14
                    d_vec = p1 - p0
                    d_len = d_vec.length
                    if d_len < 0.006:
                        continue
                    hit_loc, _norm, _idx, hit_dist = bvh.ray_cast(p0, d_vec.normalized(), d_len)
                    if hit_loc is not None and 0.002 < hit_dist < (d_len - 0.002):
                        clip_hits += 1

        if clip_hits > 0:
            total_hits += clip_hits
            worst_clips.append(f"{cname}({clip_hits})")

    reset_armature_pose(arm_obj)
    return {
        "membrane_meshes": [o.name for o in membrane_objs],
        "frames_checked": frames_checked,
        "arm_through_membrane_hits": total_hits,
        "clips_with_hits": worst_clips,
        "single_sided_membrane_mats": single_sided_membrane_mats,
        "double_layer_zfight_pairs": double_layer_zfight_pairs,
        "double_layer_zfight_ratio": round(double_layer_zfight_ratio, 4),
        "max_drape_sync_error": round(max_drape_sync_error, 4),
        "worst_drape_clip": worst_drape_clip,
        "inverted_edge_frames": inverted_edge_frames,
        "max_inverted_edges": max_inverted_edges,
        "max_inverted_edge_ratio": round(max_inverted_edges / max(1, len(adj_a)), 4),
        "worst_inverted_clip": worst_inv_clip,
    }


def _quat_angle_deg(q0, q1) -> float:
    """Shortest-path orientation difference in degrees (invariant to quaternion +/-q sign)."""
    return math.degrees(2.0 * math.acos(min(1.0, abs(float(q0.dot(q1))))))


def compute_evaluated_bbox(mesh_objs):
    deps = bpy.context.evaluated_depsgraph_get()
    mins = Vector((1e9, 1e9, 1e9))
    maxs = Vector((-1e9, -1e9, -1e9))
    found_any = False
    for obj in mesh_objs:
        eval_obj = obj.evaluated_get(deps)
        eval_mesh = eval_obj.to_mesh()
        try:
            mw = eval_obj.matrix_world
            for v in eval_mesh.vertices:
                p = mw @ v.co
                found_any = True
                mins.x = min(mins.x, p.x)
                mins.y = min(mins.y, p.y)
                mins.z = min(mins.z, p.z)
                maxs.x = max(maxs.x, p.x)
                maxs.y = max(maxs.y, p.y)
                maxs.z = max(maxs.z, p.z)
        finally:
            eval_obj.to_mesh_clear()
    if not found_any:
        return Vector((0, 0, 0)), Vector((0.4, 0.4, 0.4))
    return mins, maxs


def run_quantitative_audit(glb_path: str, mesh_objs, arm_obj):
    file_size = os.path.getsize(glb_path)
    glb_bin = inspect_glb_binary_contract(glb_path)
    tri_count = 0
    vert_count = 0
    non_finite = 0
    degen_tris = 0
    loose_verts = 0
    invalid_meshes = []
    rug_max_z_m = None
    uv_total_loops = 0
    uv_oob_loops = 0
    uv_zero_area_tris = 0
    has_uvs = False
    max_influences = 0
    unweighted_verts = 0
    unnormalized_verts = 0
    morph_names = []

    mat_names = []
    double_sided_solid_mats = []
    chalky_sheen_mats = []
    seen_mats = set()
    uses_transmission = False
    tex_info = []
    seen_imgs = set()

    reset_armature_pose(arm_obj)
    mins, maxs = compute_evaluated_bbox(mesh_objs)
    size = maxs - mins

    for obj in mesh_objs:
        me = obj.data
        if me.validate(verbose=False):
            invalid_meshes.append(obj.name)
        if obj.name.lower() == "braided_rug" or "braided_rug" in obj.name.lower():
            mw = obj.matrix_world
            if len(me.vertices) > 0:
                rug_z = max((mw @ v.co).z for v in me.vertices)
                rug_max_z_m = rug_z if rug_max_z_m is None else max(rug_max_z_m, rug_z)
        vert_count += len(me.vertices)
        me.calc_loop_triangles()
        tri_count += len(me.loop_triangles)

        # Geometry hygiene via bmesh
        bm = bmesh.new()
        bm.from_mesh(me)
        for v in bm.verts:
            if not (math.isfinite(v.co.x) and math.isfinite(v.co.y) and math.isfinite(v.co.z)):
                non_finite += 1
            if len(v.link_faces) == 0:
                loose_verts += 1
        bm.free()

        for tri in me.loop_triangles:
            if tri.area < 1e-10:
                degen_tris += 1

        # Determine which material slots actually sample image textures
        textured_mat_slots = set()
        for slot_idx, mat in enumerate(me.materials):
            if mat and mat.node_tree and any(n.type == "TEX_IMAGE" for n in mat.node_tree.nodes):
                textured_mat_slots.add(slot_idx)

        # UV hygiene (only flag zero-area UVs on textured material faces so flat-color nails/tongue don't false-positive)
        if me.uv_layers and me.uv_layers.active:
            has_uvs = True
            uv_data = me.uv_layers.active.data
            for tri in me.loop_triangles:
                if textured_mat_slots and tri.material_index not in textured_mat_slots:
                    continue
                u0, u1, u2 = (uv_data[idx].uv for idx in tri.loops)
                for u_pt in (u0, u1, u2):
                    uv_total_loops += 1
                    if u_pt.x < -0.002 or u_pt.x > 1.002 or u_pt.y < -0.002 or u_pt.y > 1.002:
                        uv_oob_loops += 1
                area2 = abs((u1.x - u0.x) * (u2.y - u0.y) - (u2.x - u0.x) * (u1.y - u0.y))
                if area2 < 1e-10:
                    uv_zero_area_tris += 1

        # Skinning weights
        if arm_obj is not None and len(obj.vertex_groups) > 0:
            bone_set = {b.name for b in arm_obj.data.bones}
            vg_is_bone = [vg.name in bone_set for vg in obj.vertex_groups]
            for v in me.vertices:
                w_list = [g.weight for g in v.groups if g.group < len(vg_is_bone) and vg_is_bone[g.group] and g.weight > 1e-5]
                if len(w_list) > max_influences:
                    max_influences = len(w_list)
                if len(w_list) == 0:
                    unweighted_verts += 1
                else:
                    w_sum = sum(w_list)
                    if abs(w_sum - 1.0) > 0.025:
                        unnormalized_verts += 1

        # Morph targets (shape keys)
        if me.shape_keys and len(me.shape_keys.key_blocks) > 1:
            for kb in me.shape_keys.key_blocks[1:]:
                if kb.name not in morph_names:
                    morph_names.append(kb.name)

        # Materials & embedded textures
        for mat in me.materials:
            if mat is None or mat.name in seen_mats:
                continue
            seen_mats.add(mat.name)
            mat_names.append(mat.name)
            mat_lower = mat.name.lower()
            if not mat.use_backface_culling and not any(kw in mat_lower for kw in THIN_DOUBLE_SIDED_KEYWORDS):
                double_sided_solid_mats.append(mat.name)
            if mat.node_tree:
                for node in mat.node_tree.nodes:
                    if node.type == "BSDF_PRINCIPLED":
                        tr = node.inputs.get("Transmission Weight") or node.inputs.get("Transmission")
                        if tr and tr.default_value > 0.01:
                            uses_transmission = True
                        # Dark-material chalky Sheen Tint washout audit (LEARNINGS / realistic-dino-skin-lighting)
                        sheen_w_in = node.inputs.get("Sheen Weight")
                        sheen_t_in = node.inputs.get("Sheen Tint")
                        base_in = node.inputs.get("Base Color")
                        if (
                            sheen_w_in
                            and sheen_t_in
                            and base_in
                            and not base_in.is_linked
                            and float(sheen_w_in.default_value) > 0.25
                        ):
                            bc = base_in.default_value
                            st = sheen_t_in.default_value
                            base_lum = 0.2126 * bc[0] + 0.7152 * bc[1] + 0.0722 * bc[2]
                            sheen_lum = 0.2126 * st[0] + 0.7152 * st[1] + 0.0722 * st[2]
                            if base_lum < 0.18 and sheen_lum > 0.75:
                                chalky_sheen_mats.append(
                                    f"{mat.name}(base_lum={base_lum:.2f},sheen_w={float(sheen_w_in.default_value):.2f},tint_lum={sheen_lum:.2f})"
                                )
                    elif node.type == "TEX_IMAGE" and node.image and node.image.name not in seen_imgs:
                        seen_imgs.add(node.image.name)
                        tex_info.append(
                            {
                                "name": node.image.name,
                                "width": int(node.image.size[0]),
                                "height": int(node.image.size[1]),
                                "colorspace": node.image.colorspace_settings.name,
                            }
                        )

    is_character = arm_obj is not None
    bone_names = [b.name for b in arm_obj.data.bones] if arm_obj else []
    bone_set = set(bone_names)
    is_flyer = any(b.startswith("wing_") for b in bone_names)

    missing_bones = []
    if is_character:
        req = list(MANDATORY_BONES) + (list(MANDATORY_FLYER_BONES) if is_flyer else [])
        missing_bones = [b for b in req if b not in bone_set]

    # Axis sign probes (use a fixed 0.06m tip along bone local +Y so glTF leaf-bone tail length never skews delta_z)
    axis_probes = {}
    if is_character:
        reset_armature_pose(arm_obj)
        probe_tip_local = Vector((0.0, 0.06, 0.0))
        for probe_bone, deg, key in [
            ("jaw", 32.0, "jaw_plus32x_delta_z"),
            ("eyelid_L", 55.0, "eyelid_L_plus55x_delta_z"),
            ("head", 24.0, "head_plus24x_delta_z"),
        ]:
            if probe_bone in arm_obj.pose.bones:
                pb = arm_obj.pose.bones[probe_bone]
                z0 = ((arm_obj.matrix_world @ pb.matrix) @ probe_tip_local).z
                old_mode = pb.rotation_mode
                pb.rotation_mode = "XYZ"
                pb.rotation_euler = (math.radians(deg), 0.0, 0.0)
                bpy.context.view_layer.update()
                z1 = ((arm_obj.matrix_world @ pb.matrix) @ probe_tip_local).z
                pb.rotation_euler = (0.0, 0.0, 0.0)
                pb.rotation_mode = old_mode
                bpy.context.view_layer.update()
                axis_probes[key] = round(z1 - z0, 5)

    # Animation audit
    clip_names = list_clip_names(arm_obj) if is_character else []
    missing_clips = []
    clips_report = {}
    worst_frame_rot_deg = 0.0
    worst_frame_rot_info = ""
    worst_ground_z_m = 1e9
    worst_ground_clip = ""
    if is_character:
        req_clips = list(STANDARD_33_CLIPS) + (list(FLYING_6_CLIPS) if is_flyer else [])
        clip_set = set(clip_names)
        missing_clips = [c for c in req_clips if c not in clip_set]
        blink_crescent_objs = [
            o for o in mesh_objs if o.data.shape_keys and "blink_crescent" in o.data.shape_keys.key_blocks
        ]
        reset_armature_pose(arm_obj)
        rest_deps = bpy.context.evaluated_depsgraph_get()
        rest_arm_ev = arm_obj.evaluated_get(rest_deps)
        rest_eye_l_q = (
            rest_arm_ev.pose.bones["eyelid_L"].matrix_basis.to_quaternion().copy()
            if "eyelid_L" in rest_arm_ev.pose.bones
            else None
        )
        rest_eye_r_q = (
            rest_arm_ev.pose.bones["eyelid_R"].matrix_basis.to_quaternion().copy()
            if "eyelid_R" in rest_arm_ev.pose.bones
            else None
        )

        for cname in clip_names:
            f0, f1 = get_clip_frame_range(arm_obj, cname)
            is_loop = cname in LOOPING_CLIPS
            entry = {
                "frame_start": round(f0, 2),
                "frame_end": round(f1, 2),
                "duration_frames": round(max(0.0, f1 - f0), 2),
                "is_loop": is_loop,
            }

            if f1 > f0:
                # Per-frame angular & linear bone velocity, spin uprightness & single-eye wink purity
                f_start_i = int(round(f0))
                f_end_i = int(round(f1))
                prev_bone_mats = None
                prev_local_quats = None
                first_bone_mats = None
                clip_max_rot = 0.0
                clip_max_rot_bone = ""
                clip_max_pos = 0.0
                spin_inverted_frames = 0
                wink_blur_max = 0.0
                wink_blur_frame = -1
                for fr_i in range(f_start_i, f_end_i + 1):
                    activate_clip_at_frame(arm_obj, cname, float(fr_i))
                    deps = bpy.context.evaluated_depsgraph_get()
                    arm_ev = arm_obj.evaluated_get(deps)
                    cur_mats = {pb.name: pb.matrix.copy() for pb in arm_ev.pose.bones}
                    cur_local_quats = {pb.name: pb.matrix_basis.to_quaternion() for pb in arm_ev.pose.bones}
                    if cname in SPIN_UPRIGHT_CLIPS and "head" in cur_mats and "hips" in cur_mats:
                        head_z = (arm_ev.matrix_world @ cur_mats["head"].translation).z
                        hips_z = (arm_ev.matrix_world @ cur_mats["hips"].translation).z
                        if head_z < hips_z:
                            spin_inverted_frames += 1
                    if rest_eye_l_q is not None and rest_eye_r_q is not None and blink_crescent_objs:
                        deg_l = _quat_angle_deg(rest_eye_l_q, cur_local_quats["eyelid_L"])
                        deg_r = _quat_angle_deg(rest_eye_r_q, cur_local_quats["eyelid_R"])
                        if abs(deg_l - deg_r) >= 35.0:
                            for bo in blink_crescent_objs:
                                bval = float(bo.evaluated_get(deps).data.shape_keys.key_blocks["blink_crescent"].value)
                                if bval > wink_blur_max:
                                    wink_blur_max = bval
                                    wink_blur_frame = fr_i
                    if first_bone_mats is None:
                        first_bone_mats = cur_mats
                    if prev_bone_mats is not None:
                        for bname, m1 in cur_mats.items():
                            m0 = prev_bone_mats[bname]
                            pos_d = (m1.translation - m0.translation).length
                            rot_d = _quat_angle_deg(prev_local_quats[bname], cur_local_quats[bname])
                            if pos_d > clip_max_pos:
                                clip_max_pos = pos_d
                            if rot_d > clip_max_rot:
                                clip_max_rot = rot_d
                                clip_max_rot_bone = bname
                    prev_bone_mats = cur_mats
                    prev_local_quats = cur_local_quats

                entry["max_frame_rot_deg"] = round(clip_max_rot, 2)
                entry["max_frame_rot_bone"] = clip_max_rot_bone
                entry["max_frame_pos_m"] = round(clip_max_pos, 5)
                if cname in SPIN_UPRIGHT_CLIPS:
                    entry["spin_inverted_frames"] = spin_inverted_frames
                if wink_blur_max > 0.0:
                    entry["wink_blur_max"] = round(wink_blur_max, 3)
                    entry["wink_blur_frame"] = wink_blur_frame
                if clip_max_rot > worst_frame_rot_deg:
                    worst_frame_rot_deg = clip_max_rot
                    worst_frame_rot_info = f"{cname}:{clip_max_rot_bone} ({clip_max_rot:.1f}deg/frame)"

                if is_loop and first_bone_mats is not None and prev_bone_mats is not None:
                    max_pos_d = 0.0
                    max_rot_d = 0.0
                    for bname, m1 in prev_bone_mats.items():
                        m0 = first_bone_mats[bname]
                        max_pos_d = max(max_pos_d, (m1.translation - m0.translation).length)
                        max_rot_d = max(
                            max_rot_d,
                            _quat_angle_deg(m0.to_quaternion(), m1.to_quaternion()),
                        )
                    entry["loop_pos_delta_m"] = round(max_pos_d, 5)
                    entry["loop_rot_delta_deg"] = round(max_rot_d, 3)

            if cname not in AIRBORNE_CLIPS and f1 > f0:
                deps = bpy.context.evaluated_depsgraph_get()
                min_clip_z = 1e9
                worst_clip_fr = f0
                activate_clip_at_frame(arm_obj, cname, f0)
                n_half_steps = max(2, int(round((f1 - f0) * 2.0)) + 1)
                for hi in range(n_half_steps):
                    fr = f0 + (f1 - f0) * (hi / max(1, n_half_steps - 1))
                    fi = int(math.floor(fr))
                    bpy.context.scene.frame_set(fi, subframe=float(fr - fi))
                    arm_obj.update_tag(refresh={"DATA", "TIME"})
                    bpy.context.view_layer.update()
                    deps.update()
                    for m_obj in mesh_objs:
                        eo = m_obj.evaluated_get(deps)
                        me = eo.to_mesh()
                        nv = len(me.vertices)
                        if nv > 0:
                            co = np.empty(nv * 3, dtype=np.float32)
                            me.vertices.foreach_get("co", co)
                            co = co.reshape(-1, 3)
                            mw = np.array(eo.matrix_world, dtype=np.float32)
                            zmin = float((co[:, 0] * mw[2, 0] + co[:, 1] * mw[2, 1] + co[:, 2] * mw[2, 2] + mw[2, 3]).min())
                            if zmin < min_clip_z:
                                min_clip_z = zmin
                                worst_clip_fr = fr
                        eo.to_mesh_clear()
                entry["min_mesh_z_m"] = round(min_clip_z, 5)
                entry["min_mesh_z_frame"] = round(worst_clip_fr, 2)
                if min_clip_z < worst_ground_z_m:
                    worst_ground_z_m = min_clip_z
                    worst_ground_clip = f"{cname}@f{worst_clip_fr:.1f}"

            clips_report[cname] = entry

        reset_armature_pose(arm_obj)

    eyelid_audit = audit_eyelid_geometry_and_color(mesh_objs, arm_obj, clip_names) if is_character else {}
    wing_clearance_audit = audit_wing_membrane_clearance(mesh_objs, arm_obj, clip_names) if is_flyer else {}

    # Evaluate Hard Failures & Warnings
    hard_failures = []
    warnings = []

    glb_basename = os.path.basename(glb_path)
    poly_budget = 20000 if is_character else PROP_PACK_POLY_BUDGETS.get(glb_basename, 10000)
    if tri_count == 0 or tri_count > poly_budget:
        hard_failures.append(f"Triangle count {tri_count} outside budget (1..{poly_budget})")
    if non_finite > 0:
        hard_failures.append(f"Found {non_finite} non-finite (NaN/Inf) vertices")
    if invalid_meshes:
        hard_failures.append(f"Invalid mesh topology (mesh.validate() failed): {', '.join(invalid_meshes)}")
    if uses_transmission:
        hard_failures.append("Material uses transmission > 0 (banned on Quest 3 stereo passthrough)")
    if glb_bin["non_ktx2_images"]:
        hard_failures.append(
            f"Found non-KTX2 embedded images (run strip_ktx2_fallback_images): {', '.join(glb_bin['non_ktx2_images'][:6])}"
        )
    if glb_bin["missing_uv0_prims"] > 0:
        hard_failures.append(f"{glb_bin['missing_uv0_prims']} primitive(s) missing TEXCOORD_0")
    if glb_bin["missing_tangent_prims"] > 0:
        hard_failures.append(
            f"{glb_bin['missing_tangent_prims']} primitive(s) missing MikkTSpace TANGENT (triangulate >4-gons before export!)"
        )
    if rug_max_z_m is not None:
        if rug_max_z_m > 0.003:
            hard_failures.append(
                f"braided_rug height {rug_max_z_m * 1000.0:.2f} mm exceeds 3.0 mm cap (buries dino feet & contact shadow!)"
            )
        elif rug_max_z_m > 0.0022:
            warnings.append(f"braided_rug height {rug_max_z_m * 1000.0:.2f} mm is close to 2.0 mm target")

    if is_character:
        if len(bone_names) == 0 or len(bone_names) > 32:
            hard_failures.append(f"Bone count {len(bone_names)} outside Quest 3 budget (1..32)")
        if missing_bones:
            hard_failures.append(f"Missing mandatory bones/sockets: {', '.join(missing_bones)}")
        if missing_clips:
            hard_failures.append(f"Missing required NLA clips: {', '.join(missing_clips)}")
        if max_influences > 4:
            hard_failures.append(f"Max bone influences/vertex is {max_influences} (must be <= 4 for WebGL/glTF)")
        if abs(mins.z) > 0.004:
            hard_failures.append(f"Rest pose feet not grounded at Z=0 (min_z={mins.z:.4f}m)")
        if "jaw_plus32x_delta_z" in axis_probes and axis_probes["jaw_plus32x_delta_z"] >= -0.012:
            hard_failures.append(f"Jaw +32deg X did not open downward (delta_z={axis_probes['jaw_plus32x_delta_z']}m)")
        if "eyelid_L_plus55x_delta_z" in axis_probes and axis_probes["eyelid_L_plus55x_delta_z"] >= -0.008:
            hard_failures.append(
                f"Eyelid +55deg X did not close downward (delta_z={axis_probes['eyelid_L_plus55x_delta_z']}m)"
            )
        if "head_plus24x_delta_z" in axis_probes and axis_probes["head_plus24x_delta_z"] >= -0.006:
            hard_failures.append(
                f"Head +24deg X did not bow downward (delta_z={axis_probes['head_plus24x_delta_z']}m — check -Y bone align_up=(0,0,-1)!)"
            )
        if "min_clearance_mm" in eyelid_audit:
            clr_mm = eyelid_audit["min_clearance_mm"]
            if clr_mm < -0.2:
                hard_failures.append(
                    f"Eyelid clips INSIDE eyeball (min_clearance={clr_mm}mm, {eyelid_audit.get('max_clipping_verts', 0)} verts — causes 'partly transparent' lid on Quest 3!)"
                )
            elif clr_mm < 0.8:
                warnings.append(
                    f"Eyelid clearance over eyeball is tight ({clr_mm}mm < 0.8mm — risk of Quest 3 stereo z-fighting)"
                )
        if "closed_upper_hemisphere_coverage_pct" in eyelid_audit and eyelid_audit["closed_upper_hemisphere_coverage_pct"] < 85.0:
            warnings.append(
                f"Closed eyelid upper-hemisphere coverage is only {eyelid_audit['closed_upper_hemisphere_coverage_pct']}% (extend hood back into brow to prevent Quest 3 high-POV top gap)"
            )
        if "eyelid_to_skin_lum_ratio" in eyelid_audit and eyelid_audit["eyelid_to_skin_lum_ratio"] > 1.65:
            warnings.append(
                f"Flat eyelid material luminance is {eyelid_audit['eyelid_to_skin_lum_ratio']}x brighter than skin texture (closed lid may read like a pale eyeball)"
            )
        if wing_clearance_audit.get("arm_through_membrane_hits", 0) > 0:
            hard_failures.append(
                f"Wing arm penetrates wing membrane ({wing_clearance_audit['arm_through_membrane_hits']} hits across "
                f"{', '.join(wing_clearance_audit.get('clips_with_hits', []))})"
            )
        if wing_clearance_audit.get("single_sided_membrane_mats"):
            hard_failures.append(
                f"Wing membrane material has backface culling enabled (must be single-sheet DoubleSide): "
                f"{', '.join(wing_clearance_audit['single_sided_membrane_mats'])}"
            )
        if wing_clearance_audit.get("double_layer_zfight_ratio", 0.0) > 0.10:
            hard_failures.append(
                f"Wing membrane has {wing_clearance_audit['double_layer_zfight_pairs']} sub-mm opposing double-layer face pairs "
                f"({wing_clearance_audit['double_layer_zfight_ratio'] * 100:.1f}% of tris — use single-sheet DoubleSide!)"
            )
        drape_err = wing_clearance_audit.get("max_drape_sync_error", 0.0)
        if drape_err > 0.15:
            hard_failures.append(
                f"wing_fold_drape morph out of sync with wrist angle (err={drape_err:.3f} @ {wing_clearance_audit.get('worst_drape_clip', '')})"
            )
        elif drape_err > 0.05:
            warnings.append(
                f"wing_fold_drape morph slight sync drift (err={drape_err:.3f} @ {wing_clearance_audit.get('worst_drape_clip', '')})"
            )
        if wing_clearance_audit.get("max_inverted_edge_ratio", 0.0) > 0.05:
            hard_failures.append(
                f"Wing membrane has {wing_clearance_audit['max_inverted_edges']} inverted dihedral edges "
                f"({wing_clearance_audit['max_inverted_edge_ratio'] * 100:.1f}% @ {wing_clearance_audit.get('worst_inverted_clip', '')} — check PSD wing_fold_drape!)"
            )
        if len(morph_names) > 5:
            warnings.append(f"{len(morph_names)} morph targets exceed recommended <= 5 Quest 3 budget")
        if unweighted_verts > 0:
            warnings.append(f"{unweighted_verts} vertices have zero bone weights")
        if unnormalized_verts > 0:
            warnings.append(f"{unnormalized_verts} vertices have unnormalized bone weights")

    if file_size > 6 * 1024 * 1024:
        hard_failures.append(f"GLB size {file_size / (1024 * 1024):.2f} MB exceeds 6.0 MB hard cap")
    elif is_character and file_size > 4 * 1024 * 1024:
        warnings.append(f"GLB size {file_size / (1024 * 1024):.2f} MB exceeds 4.0 MB hero target")

    if degen_tris > 0:
        warnings.append(f"{degen_tris} degenerate zero-area triangles detected")
    if loose_verts > 0:
        warnings.append(f"{loose_verts} loose unattached vertices detected")
    if uv_total_loops > 0 and (uv_oob_loops / uv_total_loops) > 0.01:
        warnings.append(f"{uv_oob_loops}/{uv_total_loops} UV loops fall outside [0, 1]")
    if uv_zero_area_tris > 0:
        warnings.append(f"{uv_zero_area_tris} zero-area UV triangles (can cause texture bleed/seams)")
    mat_budget = 6 if is_character else (12 if glb_basename == "toys.glb" else 6)
    if len(mat_names) > mat_budget:
        warnings.append(f"{len(mat_names)} materials (aim for <= {mat_budget} draw calls on Quest 3)")
    if double_sided_solid_mats:
        warnings.append(
            f"{len(double_sided_solid_mats)} solid material(s) exported doubleSided ({', '.join(double_sided_solid_mats[:4])}"
            f"{'...' if len(double_sided_solid_mats) > 4 else ''}) — enable backface culling for Quest 3 fill-rate savings"
        )
    if chalky_sheen_mats:
        warnings.append(
            f"Dark material(s) have pale high-weight Sheen Tint (chalky washout risk): {', '.join(chalky_sheen_mats)}"
        )

    for cname, cdata in clips_report.items():
        if cdata.get("is_loop"):
            lpos = cdata.get("loop_pos_delta_m", 0.0)
            lrot = cdata.get("loop_rot_delta_deg", 0.0)
            if lpos > 0.025 or lrot > 8.0:
                hard_failures.append(
                    f"Loop '{cname}' severe frame_start vs frame_end seam "
                    f"(pos={lpos}m, rot={lrot}deg — key EVERY animated bone identically on F1 and end_frame!)"
                )
            elif lpos > 0.012 or lrot > 2.5:
                warnings.append(
                    f"Loop '{cname}' frame_start vs frame_end mismatch (pos={lpos}m, rot={lrot}deg)"
                )
        if cdata.get("spin_inverted_frames", 0) > 0:
            hard_failures.append(
                f"Spin clip '{cname}' flipped upside down ({cdata['spin_inverted_frames']} frames with head.z < hips.z — rotate root around local +Y, not +Z!)"
            )
        if cdata.get("wink_blur_max", 0.0) > 0.05:
            hard_failures.append(
                f"Clip '{cname}' single-eye wink blurred by bilateral blink_crescent={cdata['wink_blur_max']} @ f{cdata.get('wink_blur_frame', 0)}"
            )
        max_rot = cdata.get("max_frame_rot_deg", 0.0)
        max_bone = cdata.get("max_frame_rot_bone", "")
        if max_rot > 60.0 and not max_bone.startswith("eyelid"):
            hard_failures.append(
                f"Clip '{cname}' has severe 1-frame bone pop on '{max_bone}' ({max_rot:.1f}deg/frame)"
            )
        elif max_rot > 45.0 and not max_bone.startswith("eyelid"):
            warnings.append(
                f"Clip '{cname}' has high 1-frame bone velocity on '{max_bone}' ({max_rot:.1f}deg/frame)"
            )
        if "min_mesh_z_m" in cdata:
            mz = cdata["min_mesh_z_m"]
            if mz < -0.003:
                hard_failures.append(
                    f"Clip '{cname}' penetrates floor Z=0 by {-mz * 1000.0:.2f} mm "
                    f"(min_mesh_z={mz:.5f}m @ f{cdata.get('min_mesh_z_frame', 0)} — run anim_ground_lock.py!)"
                )
            elif mz < -0.001:
                warnings.append(
                    f"Clip '{cname}' dips slightly below floor Z=0 ({mz * 1000.0:.2f} mm @ f{cdata.get('min_mesh_z_frame', 0)})"
                )

    status = "FAIL" if hard_failures else ("WARN" if warnings else "PASS")

    return {
        "model": os.path.abspath(glb_path),
        "is_character": is_character,
        "is_flyer": is_flyer,
        "status": status,
        "hard_failures": hard_failures,
        "warnings": warnings,
        "budgets": {
            "file_size_bytes": file_size,
            "file_size_mb": round(file_size / (1024 * 1024), 3),
            "mesh_count": len(mesh_objs),
            "triangle_count": tri_count,
            "triangle_budget": poly_budget,
            "vertex_count": vert_count,
            "bone_count": len(bone_names),
            "bone_budget": 32 if is_character else 0,
            "material_count": len(mat_names),
            "morph_target_count": len(morph_names),
            "max_bone_influences_per_vertex": max_influences,
        },
        "geometry": {
            "bbox_min": [round(mins.x, 4), round(mins.y, 4), round(mins.z, 4)],
            "bbox_max": [round(maxs.x, 4), round(maxs.y, 4), round(maxs.z, 4)],
            "dimensions_m": {
                "width_x": round(size.x, 4),
                "length_y": round(size.y, 4),
                "height_z": round(size.z, 4),
            },
            "rest_min_z_m": round(mins.z, 5),
            "non_finite_vertices": non_finite,
            "degenerate_triangles": degen_tris,
            "loose_vertices": loose_verts,
            "has_uvs": has_uvs,
            "uv_oob_loops": uv_oob_loops,
            "uv_zero_area_tris": uv_zero_area_tris,
        },
        "materials": {
            "names": mat_names,
            "uses_transmission": uses_transmission,
            "double_sided_solid_materials": double_sided_solid_mats,
            "textures": tex_info,
        },
        "rig": {
            "bone_names": bone_names,
            "missing_mandatory_bones": missing_bones,
            "morph_target_names": morph_names,
            "unweighted_vertices": unweighted_verts,
            "unnormalized_vertices": unnormalized_verts,
            "axis_probes": axis_probes,
            "eyelid_audit": eyelid_audit,
            "wing_clearance_audit": wing_clearance_audit,
        },
        "animations": {
            "clip_count": len(clip_names),
            "missing_required_clips": missing_clips,
            "worst_frame_rot_deg": round(worst_frame_rot_deg, 2),
            "worst_frame_rot_info": worst_frame_rot_info,
            "worst_ground_min_z_mm": round(worst_ground_z_m * 1000.0, 2) if worst_ground_z_m < 1e8 else None,
            "worst_ground_clip": worst_ground_clip,
            "clips": clips_report,
        },
    }


# ==============================================================================
# STUDIO RENDERING & PURE-NUMPY CONTACT SHEET STITCHER
# ==============================================================================
def _decode_embedded_ktx2_images() -> None:
    """Work around Blender 5.3.1 glTF importer skipping KtxDecoder on embedded .glb KTX2 bufferViews."""
    ktx2_magic = b"\xabKTX 20\xbb\r\n\x1a\n"
    ktx_images = [
        img
        for img in list(bpy.data.images)
        if img.packed_file is not None and bytes(img.packed_file.data[:12]) == ktx2_magic
    ]
    if not ktx_images:
        return
    try:
        from io_scene_gltf2.io.imp.gltf2_io_ktx import KtxDecoder
    except Exception:
        return

    class _KtxCtx:
        pass

    ctx = _KtxCtx()
    with tempfile.TemporaryDirectory() as tmpdir:
        for idx, old_img in enumerate(ktx_images):
            tmp_ktx = os.path.join(tmpdir, f"img_{idx}.ktx2")
            with open(tmp_ktx, "wb") as f:
                f.write(old_img.packed_file.data)
            width, height, pixels = KtxDecoder.decode_file(ctx, tmp_ktx)
            cs_name = old_img.colorspace_settings.name
            is_data = cs_name != "sRGB"
            new_img = bpy.data.images.new(
                f"{old_img.name}_decoded",
                width=width,
                height=height,
                alpha=True,
                float_buffer=is_data,
            )
            new_img.colorspace_settings.name = cs_name
            new_img.pixels.foreach_set(pixels)
            new_img.pack()
            new_img.update()
            for mat in bpy.data.materials:
                if not mat.node_tree:
                    continue
                for node in mat.node_tree.nodes:
                    if node.type == "TEX_IMAGE" and node.image == old_img:
                        node.image = new_img
            bpy.data.images.remove(old_img)


def _import_glb(filepath: str) -> None:
    """Import a .glb with KTX2 decoding enabled on Blender 5.3+."""
    props = bpy.ops.import_scene.gltf.get_rna_type().properties
    if "import_ktx_texture" in props:
        bpy.ops.import_scene.gltf(filepath=filepath, import_ktx_texture=True)
    else:
        bpy.ops.import_scene.gltf(filepath=filepath)
    _decode_embedded_ktx2_images()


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


def _configure_studio_render_engine(scene, cycles_samples: int = 16) -> None:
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


def build_studio_stage(bbox_min: Vector, bbox_max: Vector):
    """Creates studio world, 3-point lighting, camera, and a Z=0 floor grid reference."""
    scene = bpy.context.scene
    _configure_studio_render_engine(scene, cycles_samples=16)
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"

    world = bpy.data.worlds.new("QAStudioWorld")
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.72, 0.74, 0.76, 1.0)
        bg.inputs["Strength"].default_value = 0.72
    scene.world = world

    center = (bbox_min + bbox_max) * 0.5
    radius = max((bbox_max - bbox_min).length * 0.5, 0.15)

    # Subtle matte floor grid at Z = 0.0 so foot grounding / penetration is immediately obvious
    grid_res = 256
    yy, xx = np.mgrid[0:grid_res, 0:grid_res]
    gx = (xx % 32 == 0) | (yy % 32 == 0)
    major = (xx % 128 == 0) | (yy % 128 == 0)
    floor_arr = np.ones((grid_res, grid_res, 4), dtype=np.float32)
    base_val = srgb_to_linear(0.76)
    line_val = srgb_to_linear(0.60)
    major_val = srgb_to_linear(0.42)
    floor_arr[:, :, :3] = base_val
    floor_arr[gx, :3] = line_val
    floor_arr[major, :3] = major_val
    floor_img = bpy.data.images.new("qa_floor_grid", width=grid_res, height=grid_res, alpha=False)
    floor_img.pixels.foreach_set(floor_arr.ravel())
    floor_img.pack()

    floor_mat = bpy.data.materials.new("QAFloorMat")
    floor_mat.diffuse_color = (base_val, base_val, base_val, 1.0)
    nt = floor_mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.92
    tex_node = nt.nodes.new("ShaderNodeTexImage")
    tex_node.image = floor_img
    nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])

    bm = bmesh.new()
    s = max(radius * 4.5, 0.8)
    v0 = bm.verts.new((-s, -s, -0.0004))
    v1 = bm.verts.new((s, -s, -0.0004))
    v2 = bm.verts.new((s, s, -0.0004))
    v3 = bm.verts.new((-s, s, -0.0004))
    f = bm.faces.new((v0, v1, v2, v3))
    uv_layer = bm.loops.layers.uv.new("UVMap")
    reps = max(2.0, s * 2.5)  # ~10cm grid squares
    for loop, uv in zip(f.loops, [(0, 0), (reps, 0), (reps, reps), (0, reps)], strict=True):
        loop[uv_layer].uv = uv
    floor_mesh = bpy.data.meshes.new("QAFloorGrid")
    bm.to_mesh(floor_mesh)
    bm.free()
    floor_obj = bpy.data.objects.new("QAFloorGrid", floor_mesh)
    floor_obj.data.materials.append(floor_mat)
    bpy.context.collection.objects.link(floor_obj)

    # 3-point soft area studio rig scaled to asset radius
    lights = []
    scale_e = (radius / 0.25) ** 2
    for lname, offset, energy, color, lsize in [
        ("QAKey", Vector((1.9, -2.4, 2.3)), 46.0 * scale_e, (1.0, 0.96, 0.90), radius * 2.2),
        ("QAFill", Vector((-2.2, -1.6, 1.5)), 24.0 * scale_e, (0.86, 0.93, 1.0), radius * 3.0),
        ("QARim", Vector((0.3, 2.5, 1.8)), 34.0 * scale_e, (1.0, 0.90, 0.76), radius * 2.4),
    ]:
        ldata = bpy.data.lights.new(lname, type="AREA")
        ldata.shape = "DISK"
        ldata.energy = energy
        ldata.color = color
        ldata.size = lsize
        lobj = bpy.data.objects.new(lname, ldata)
        bpy.context.collection.objects.link(lobj)
        lobj.location = center + offset * radius
        lobj.rotation_euler = (center - lobj.location).to_track_quat("-Z", "Y").to_euler()
        lights.append(lobj)

    cam_data = bpy.data.cameras.new("QACam")
    cam_obj = bpy.data.objects.new("QACam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    return {"floor": floor_obj, "lights": lights, "camera": cam_obj, "cam_data": cam_data}


def render_tile(cam_obj, cam_data, cam_pos: Vector, target: Vector, lens: float, size: int, tmp_path: str) -> np.ndarray:
    scene = bpy.context.scene
    scene.render.resolution_x = size
    scene.render.resolution_y = size
    cam_obj.location = cam_pos
    cam_obj.rotation_euler = (target - cam_pos).to_track_quat("-Z", "Y").to_euler()
    cam_data.lens = lens
    scene.render.filepath = tmp_path
    bpy.ops.render.render(write_still=True)

    img = bpy.data.images.load(tmp_path)
    img.colorspace_settings.name = "Non-Color"
    buf = np.empty(size * size * 4, dtype=np.float32)
    img.pixels.foreach_get(buf)
    bpy.data.images.remove(img)
    # Flip vertically so row 0 is TOP of image for intuitive drawing
    return buf.reshape((size, size, 4))[::-1].copy()


def draw_label_badge(tile: np.ndarray, text: str, bg_rgb=(0.10, 0.12, 0.15), fg_rgb=(0.96, 0.97, 0.98)):
    """Draws a crisp top-left label pill onto a top-down float32 RGBA tile."""
    label = text.upper()
    scale = 2
    char_w = 6 * scale
    char_h = 7 * scale
    pad_x = 10
    pad_y = 6
    box_w = min(tile.shape[1] - 12, len(label) * char_w + pad_x * 2)
    box_h = char_h + pad_y * 2
    y0, x0 = 8, 8

    # Semi-opaque dark pill
    alpha = 0.82
    tile[y0 : y0 + box_h, x0 : x0 + box_w, 0] = tile[y0 : y0 + box_h, x0 : x0 + box_w, 0] * (1 - alpha) + bg_rgb[0] * alpha
    tile[y0 : y0 + box_h, x0 : x0 + box_w, 1] = tile[y0 : y0 + box_h, x0 : x0 + box_w, 1] * (1 - alpha) + bg_rgb[1] * alpha
    tile[y0 : y0 + box_h, x0 : x0 + box_w, 2] = tile[y0 : y0 + box_h, x0 : x0 + box_w, 2] * (1 - alpha) + bg_rgb[2] * alpha
    tile[y0 : y0 + box_h, x0 : x0 + box_w, 3] = 1.0

    cx = x0 + pad_x
    cy = y0 + pad_y
    for ch in label:
        glyph = FONT_5X7.get(ch, FONT_5X7[" "])
        if cx + 5 * scale >= tile.shape[1] - 8:
            break
        for r_idx, row_str in enumerate(glyph):
            for c_idx, bit in enumerate(row_str):
                if bit == "1":
                    tile[
                        cy + r_idx * scale : cy + (r_idx + 1) * scale,
                        cx + c_idx * scale : cx + (c_idx + 1) * scale,
                        :3,
                    ] = fg_rgb
        cx += char_w


def save_contact_sheet(tiles: list, labels: list, cols: int, out_path: str, border: int = 4):
    rows = math.ceil(len(tiles) / cols)
    th, tw, _ = tiles[0].shape
    out_h = rows * th + (rows + 1) * border
    out_w = cols * tw + (cols + 1) * border
    canvas = np.ones((out_h, out_w, 4), dtype=np.float32)
    canvas[:, :, :3] = 0.14  # Clean dark charcoal grid divider

    for idx, (tile, label) in enumerate(zip(tiles, labels, strict=True)):
        t_copy = tile.copy()
        draw_label_badge(t_copy, label)
        r = idx // cols
        c = idx % cols
        y = border + r * (th + border)
        x = border + c * (tw + border)
        canvas[y : y + th, x : x + tw] = t_copy

    # Flip back to Blender bottom-to-top image order and save raw Non-Color PNG (preserves exact render gamma)
    img = bpy.data.images.new("qa_sheet_out", width=out_w, height=out_h, alpha=True)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(canvas[::-1].ravel())
    img.filepath_raw = out_path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)


def mount_socket_props_for_check(arm_obj, wearables_path: str | None, toys_path: str | None):
    """Imports wearables & fetch ball onto upright counter-rotated sockets (mirroring DinoActor)."""
    created_objs = []
    if arm_obj is None:
        return created_objs

    def _import_named_node(glb_file: str, node_name: str):
        if not glb_file or not os.path.exists(glb_file):
            return None
        before = set(bpy.data.objects)
        _import_glb(glb_file)
        imported = [o for o in bpy.data.objects if o not in before]
        target = None
        for o in imported:
            if o.name == node_name or o.name.startswith(node_name + "."):
                target = o
                break
        if target is None:
            for o in imported:
                bpy.data.objects.remove(o, do_unlink=True)
            return None
        # Keep target & its descendants, remove unrelated props
        keep = {target}
        stack = [target]
        while stack:
            cur = stack.pop()
            for ch in cur.children:
                keep.add(ch)
                stack.append(ch)
        for o in imported:
            if o not in keep:
                bpy.data.objects.remove(o, do_unlink=True)
        return target, list(keep)

    def _attach_to_socket(root_obj, socket_name: str, scale_mult: float = 1.0):
        if socket_name not in arm_obj.pose.bones:
            return
        pb = arm_obj.pose.bones[socket_name]
        # Place upright in world space at socket bone head (mirrors DinoActor upright counter-rotation!)
        world_pos = arm_obj.matrix_world @ pb.head
        root_obj.parent = None
        root_obj.matrix_world = Matrix.Translation(world_pos) @ Matrix.Scale(scale_mult, 4)

    # Slight species scale factor matching DinoActor (flyers wear smaller 0.56x hats/scarves)
    is_flyer = any(b.name.startswith("wing_") for b in arm_obj.data.bones)
    wearable_scale = 0.56 if is_flyer else 1.0

    for glb_file, node_name, sock, sc in [
        (wearables_path, "wearable_explorer_hat", "socket_hat", wearable_scale),
        (wearables_path, "wearable_cozy_scarf", "socket_neck", wearable_scale),
        (toys_path, "toy_ball", "socket_mouth", 0.9),
    ]:
        res = _import_named_node(glb_file, node_name)
        if res is not None:
            root_obj, kept = res
            _attach_to_socket(root_obj, sock, sc)
            created_objs.extend(kept)

    bpy.context.view_layer.update()
    return created_objs


def generate_visual_sheets(args, mesh_objs, arm_obj, report, out_dir: str):
    mins = Vector(report["geometry"]["bbox_min"])
    maxs = Vector(report["geometry"]["bbox_max"])
    center = (mins + maxs) * 0.5
    size = maxs - mins
    radius = max(size.length * 0.5, 0.14)
    dist = radius * 3.15
    tile_size = args.tile_size

    stage = build_studio_stage(mins, maxs)
    cam = stage["camera"]
    cam_data = stage["cam_data"]

    with tempfile.TemporaryDirectory() as tmp_dir:
        tmp_png = os.path.join(tmp_dir, "tile.png")

        # ------------------------------------------------------------------
        # 1. TURNAROUND SHEET (Front, Side, Back, 3/4 Beauty)
        # ------------------------------------------------------------------
        reset_armature_pose(arm_obj)
        turnaround_views = [
            ("FRONT", center + Vector((0.0, -dist, size.z * 0.05)), 72.0),
            ("SIDE", center + Vector((dist, 0.0, size.z * 0.05)), 72.0),
            ("BACK", center + Vector((0.0, dist, size.z * 0.05)), 72.0),
            ("3/4 BEAUTY", center + Vector((dist * 0.62, -dist * 0.78, size.z * 0.24)), 62.0),
        ]
        t_tiles = [render_tile(cam, cam_data, pos, center, lens, tile_size, tmp_png) for _, pos, lens in turnaround_views]
        t_labels = [lbl for lbl, _, _ in turnaround_views]
        save_contact_sheet(t_tiles, t_labels, cols=2, out_path=os.path.join(out_dir, "turnaround_sheet.png"))

        # ------------------------------------------------------------------
        # 2. TOPOLOGY + UV CHECKER SHEET (1x2)
        # ------------------------------------------------------------------
        cam_34 = center + Vector((dist * 0.62, -dist * 0.78, size.z * 0.24))

        # 2A. Clay + crisp Wireframe overlay (swap slot materials in-place so polygon material_index stays intact!)
        orig_slot_mats = {}
        clay_mat = bpy.data.materials.new("QAClayMat")
        clay_mat.diffuse_color = (0.72, 0.74, 0.76, 1.0)
        clay_mat.node_tree.nodes.get("Principled BSDF").inputs["Base Color"].default_value = (0.72, 0.74, 0.76, 1.0)
        clay_mat.node_tree.nodes.get("Principled BSDF").inputs["Roughness"].default_value = 0.62

        wire_mat = bpy.data.materials.new("QAWireMat")
        wire_mat.diffuse_color = (0.04, 0.06, 0.09, 1.0)
        wire_mat.node_tree.nodes.get("Principled BSDF").inputs["Base Color"].default_value = (0.04, 0.06, 0.09, 1.0)
        wire_mat.node_tree.nodes.get("Principled BSDF").inputs["Roughness"].default_value = 0.9

        wire_overlays = []
        for obj in mesh_objs:
            if len(obj.data.materials) == 0:
                obj.data.materials.append(None)
            orig_slot_mats[obj.name] = [m for m in obj.data.materials]
            for idx in range(len(obj.data.materials)):
                obj.data.materials[idx] = clay_mat

            dup = obj.copy()
            dup.data = obj.data.copy()
            dup.data.materials.clear()
            dup.data.materials.append(wire_mat)
            bpy.context.collection.objects.link(dup)
            wf = dup.modifiers.new("QAWire", type="WIREFRAME")
            wf.thickness = max(0.00055, radius * 0.0022)
            wf.offset = 0.25
            wf.use_replace = True
            wire_overlays.append(dup)

        wire_tile = render_tile(cam, cam_data, cam_34, center, 62.0, tile_size, tmp_png)
        for dup in wire_overlays:
            bpy.data.objects.remove(dup, do_unlink=True)

        # 2B. UV Checkerboard
        uv_img = bpy.data.images.new("QAUVGrid", width=1024, height=1024)
        uv_img.generated_type = "COLOR_GRID"
        uv_mat = bpy.data.materials.new("QAUVMat")
        nt = uv_mat.node_tree
        bsdf = nt.nodes.get("Principled BSDF")
        bsdf.inputs["Roughness"].default_value = 0.75
        uv_tex = nt.nodes.new("ShaderNodeTexImage")
        uv_tex.image = uv_img
        nt.links.new(uv_tex.outputs["Color"], bsdf.inputs["Base Color"])

        for obj in mesh_objs:
            for idx in range(len(obj.data.materials)):
                obj.data.materials[idx] = uv_mat

        uv_tile = render_tile(cam, cam_data, cam_34, center, 62.0, tile_size, tmp_png)

        # Restore original slot materials in-place (preserves 100% of multi-material face assignments!)
        for obj in mesh_objs:
            for idx, m in enumerate(orig_slot_mats[obj.name]):
                obj.data.materials[idx] = m

        save_contact_sheet(
            [wire_tile, uv_tile],
            [f"WIREFRAME ({report['budgets']['triangle_count']} TRIS)", "UV CHECKERBOARD"],
            cols=2,
            out_path=os.path.join(out_dir, "topology_uv_sheet.png"),
        )

        # ------------------------------------------------------------------
        # 3. POSE STRESS & SOCKET FIT SHEET (3x2 = 6 panels, characters only)
        # ------------------------------------------------------------------
        if arm_obj is not None:
            clip_set = set(report["animations"]["clips"].keys())
            head_target = center + Vector((0.0, -size.y * 0.16, size.z * 0.18))
            if "head" in arm_obj.pose.bones:
                head_target = (arm_obj.matrix_world @ arm_obj.pose.bones["head"].head).lerp(
                    arm_obj.matrix_world @ arm_obj.pose.bones["head"].tail, 0.45
                )
            head_dist = radius * 1.95
            head_cam = head_target + Vector((head_dist * 0.52, -head_dist * 0.85, head_dist * 0.14))
            # High standing Quest 3 POV looking DOWN at the head (catches eyelid top-gap & pale-lid illusion!)
            high_pov_cam = head_target + Vector((head_dist * 0.34, -head_dist * 0.78, head_dist * 0.62))

            stress_tiles = []
            stress_labels = []

            # Panel 1: Wide Roar / Jaw Open
            roar_clip = "trick_rawr" if "trick_rawr" in clip_set else ("yawn_stretch" if "yawn_stretch" in clip_set else None)
            if roar_clip:
                f0, f1 = get_clip_frame_range(arm_obj, roar_clip)
                mid_f = round(f0 + (f1 - f0) * 0.52)
                activate_clip_at_frame(arm_obj, roar_clip, mid_f)
                stress_labels.append(f"JAW OPEN ({roar_clip} F{mid_f})")
            else:
                reset_armature_pose(arm_obj)
                if "jaw" in arm_obj.pose.bones:
                    arm_obj.pose.bones["jaw"].rotation_mode = "XYZ"
                    arm_obj.pose.bones["jaw"].rotation_euler = (math.radians(34.0), 0.0, 0.0)
                    bpy.context.view_layer.update()
                stress_labels.append("JAW OPEN (+34X)")
            stress_tiles.append(render_tile(cam, cam_data, head_cam, head_target, 68.0, tile_size, tmp_png))

            # Panel 2: Eyes Closed (Eye-Level Close-Up)
            blink_clip = "pet_purr" if "pet_purr" in clip_set else ("sleep_loop" if "sleep_loop" in clip_set else None)
            if blink_clip:
                f0, f1 = get_clip_frame_range(arm_obj, blink_clip)
                mid_f = round((f0 + f1) * 0.5)
                activate_clip_at_frame(arm_obj, blink_clip, mid_f)
                stress_labels.append(f"EYES CLOSED ({blink_clip} F{mid_f})")
            else:
                reset_armature_pose(arm_obj)
                for ename in ("eyelid_L", "eyelid_R"):
                    if ename in arm_obj.pose.bones:
                        arm_obj.pose.bones[ename].rotation_mode = "XYZ"
                        arm_obj.pose.bones[ename].rotation_euler = (math.radians(60.0), 0.0, 0.0)
                bpy.context.view_layer.update()
                stress_labels.append("EYES CLOSED (+60X)")
            stress_tiles.append(render_tile(cam, cam_data, head_cam, head_target, 68.0, tile_size, tmp_png))

            # Panel 3: Standing Quest 3 High-Angle POV (tickle_squirm looking UP with closed eyes!)
            high_clip = "tickle_squirm" if "tickle_squirm" in clip_set else blink_clip
            if high_clip:
                f0, f1 = get_clip_frame_range(arm_obj, high_clip)
                mid_f = round(f0 + (f1 - f0) * 0.30)
                activate_clip_at_frame(arm_obj, high_clip, mid_f)
                stress_labels.append(f"HIGH POV ({high_clip} F{mid_f})")
            else:
                reset_armature_pose(arm_obj)
                stress_labels.append("HIGH POV (REST)")
            stress_tiles.append(render_tile(cam, cam_data, high_pov_cam, head_target, 66.0, tile_size, tmp_png))

            # Panel 4: Extreme Joint Bend / Wing Fold
            bend_candidates = ["hand_perch", "spar_paw", "stalk_crouch", "happy_hop"]
            bend_clip = next((c for c in bend_candidates if c in clip_set), None)
            if bend_clip:
                f0, f1 = get_clip_frame_range(arm_obj, bend_clip)
                mid_f = round(f0 + (f1 - f0) * 0.35)
                activate_clip_at_frame(arm_obj, bend_clip, mid_f)
                stress_labels.append(f"BEND/FOLD ({bend_clip} F{mid_f})")
            else:
                reset_armature_pose(arm_obj)
                stress_labels.append("REST POSE")
            stress_tiles.append(render_tile(cam, cam_data, cam_34, center, 60.0, tile_size, tmp_png))

            # Panel 5: Stride Belly/Hip Stress (catches lower-belly centerline pinching!)
            stride_clip = "run" if "run" in clip_set else ("walk" if "walk" in clip_set else None)
            if stride_clip:
                f0, f1 = get_clip_frame_range(arm_obj, stride_clip)
                mid_f = round(f0 + (f1 - f0) * 0.25)
                activate_clip_at_frame(arm_obj, stride_clip, mid_f)
                stress_labels.append(f"STRIDE ({stride_clip} F{mid_f})")
            else:
                reset_armature_pose(arm_obj)
                stress_labels.append("STRIDE (REST)")
            stress_tiles.append(render_tile(cam, cam_data, cam_34, center, 60.0, tile_size, tmp_png))

            # Panel 6: Sockets & Wearables Fit Check
            reset_armature_pose(arm_obj)
            mounted = mount_socket_props_for_check(arm_obj, args.wearables, args.toys)
            lbl6 = "SOCKETS + WEARABLES" if mounted else "REST CHECK (NO PROPS)"
            stress_tiles.append(render_tile(cam, cam_data, cam_34, center + Vector((0, 0, size.z * 0.05)), 60.0, tile_size, tmp_png))
            stress_labels.append(lbl6)
            for obj in mounted:
                if obj.name in bpy.data.objects:
                    bpy.data.objects.remove(obj, do_unlink=True)

            save_contact_sheet(stress_tiles, stress_labels, cols=3, out_path=os.path.join(out_dir, "pose_stress_sheet.png"))

            # ------------------------------------------------------------------
            # 4. ANIMATION FILMSTRIP CONTACT SHEETS
            # ------------------------------------------------------------------
            if args.clips:
                target_clips = [c.strip() for c in args.clips.split(",") if c.strip()]
            else:
                auto_pool = ["walk", "run", "fly_flap", "idle", "trick_rawr", "spar_paw"]
                target_clips = [c for c in auto_pool if c in clip_set][:4]

            n_frames = max(2, args.filmstrip_frames)
            strip_tile = max(256, int(tile_size * 0.72))
            strip_cam = center + Vector((dist * 0.88, -dist * 0.56, size.z * 0.16))

            for cname in target_clips:
                if cname not in clip_set:
                    print(f"[QA] Skipping requested clip '{cname}' (not found in .glb)")
                    continue
                f0, f1 = get_clip_frame_range(arm_obj, cname)
                f_tiles = []
                f_labels = []
                for idx in range(n_frames):
                    fr = f0 + (f1 - f0) * (idx / (n_frames - 1)) if f1 > f0 else f0
                    activate_clip_at_frame(arm_obj, cname, fr)
                    f_tiles.append(render_tile(cam, cam_data, strip_cam, center, 62.0, strip_tile, tmp_png))
                    f_labels.append(f"{cname} F{int(round(fr)):02d}")
                save_contact_sheet(
                    f_tiles,
                    f_labels,
                    cols=n_frames,
                    out_path=os.path.join(out_dir, f"anim_filmstrip_{cname}.png"),
                )

        reset_armature_pose(arm_obj)


def main():
    args = parse_args()
    glb_path = os.path.abspath(args.glb_path)
    if not os.path.exists(glb_path):
        print(f"[QA] ERROR: File not found: {glb_path}", file=sys.stderr)
        sys.exit(2)

    stem = os.path.splitext(os.path.basename(glb_path))[0]
    out_dir = os.path.abspath(args.out_dir) if args.out_dir else os.path.abspath(os.path.join("blender", "work", f"qa_{stem}"))
    os.makedirs(out_dir, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    _import_glb(glb_path)

    # Filter out glTF importer helper objects (e.g. unlinked 'glTF_not_exported' bone-shape Icosphere)
    def _is_exported_scene_mesh(obj) -> bool:
        if obj.type != "MESH" or obj.hide_render:
            return False
        if not obj.users_collection:
            return False
        if any(col.name.startswith("glTF_not_exported") for col in obj.users_collection):
            return False
        return obj.name in bpy.context.view_layer.objects

    mesh_objs = [o for o in bpy.context.scene.objects if _is_exported_scene_mesh(o)]
    arm_objs = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"]
    arm_obj = arm_objs[0] if arm_objs else None

    report = run_quantitative_audit(glb_path, mesh_objs, arm_obj)

    report_path = os.path.join(out_dir, "qa_report.json")
    with open(report_path, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)

    if not args.skip_renders:
        generate_visual_sheets(args, mesh_objs, arm_obj, report, out_dir)

    print(f"\n=== STUDIO 3D QA SUMMARY: {stem}.glb [{report['status']}] ===")
    b = report["budgets"]
    print(
        f"  Tris: {b['triangle_count']}/{b['triangle_budget']} | "
        f"Bones: {b['bone_count']}/{b['bone_budget']} | "
        f"MaxWeights: {b['max_bone_influences_per_vertex']}/4 | "
        f"Mats: {b['material_count']} | Morphs: {b['morph_target_count']} | "
        f"Size: {b['file_size_mb']} MB"
    )
    dims = report["geometry"]["dimensions_m"]
    print(
        f"  Dims (WxLxH): {dims['width_x']}m x {dims['length_y']}m x {dims['height_z']}m | "
        f"Rest min_z: {report['geometry']['rest_min_z_m']}m"
    )
    ea = report["rig"].get("eyelid_audit", {})
    if ea:
        parts = []
        if "min_clearance_mm" in ea:
            parts.append(f"Clearance: {ea['min_clearance_mm']}mm ({ea.get('max_clipping_verts', 0)} clip verts)")
        if "closed_upper_hemisphere_coverage_pct" in ea:
            parts.append(f"UpperCov: {ea['closed_upper_hemisphere_coverage_pct']}%")
        if "eyelid_to_skin_lum_ratio" in ea:
            parts.append(f"Lid/Skin Lum: {ea['eyelid_to_skin_lum_ratio']}x")
        if parts:
            print(f"  Eyelid Audit: {' | '.join(parts)}")
    wc = report["rig"].get("wing_clearance_audit", {})
    if wc:
        print(
            f"  Wing Clearance: {wc.get('arm_through_membrane_hits', 0)} arm-through-membrane hits "
            f"({wc.get('frames_checked', 0)} frames audited)"
        )
    if report["animations"].get("worst_frame_rot_info"):
        print(f"  Worst Frame Vel: {report['animations']['worst_frame_rot_info']}")
    if report["hard_failures"]:
        print("  HARD FAILURES:")
        for item in report["hard_failures"]:
            print(f"    [FAIL] {item}")
    if report["warnings"]:
        print("  WARNINGS:")
        for item in report["warnings"]:
            print(f"    [WARN] {item}")
    print(f"  Report & Sheets written to: {out_dir}\n")

    if report["status"] == "FAIL":
        sys.exit(1)


if __name__ == "__main__":
    main()
