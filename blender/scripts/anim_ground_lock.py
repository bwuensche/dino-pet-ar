"""
Shared Studio Floor-Contact Ground-Lock Solver for AR Dino Pet Blender Builders.

Root-cause fix for FK foot/toe/belly clipping below the floor plane (Z = 0.0):
  Stage 1 (Per-Limb Analytical Knee-Bend & Ankle-Leveling):
    On standing, walking, hopping, bowing, and stomping clips, detects any leg chain
    (hind `thigh/shin/foot_L/R` and quadruped front `front_upper/front_lower/front_foot_L/R`)
    whose evaluated skinned mesh vertices dip below Z = 0. Smoothly levels toe-dip and bends
    the upper/lower/foot chain anatomically so hips/chest keep their expressive crouch/bow
    silhouette while planted feet stay cleanly on Z = 0.
  Stage 2 (Whole-Mesh Subframe-Safe `hips` Floor Clamp):
    Evaluates the full deformed mesh at every integer frame AND half-frame (catching Bezier
    and 60 FPS Three.js SLERP chord dips) and lifts `hips` in world +Z by the exact residual
    deficit (e.g. curled `sleep_loop`, `hatch_pop`, `hand_perch`, or subtle skinning bulges),
    strictly preserving seamless loop wrap-around (`frame 1 == frame_end`) and velocity budgets.
"""

from __future__ import annotations

import math

import bpy
import numpy as np
from mathutils import Vector

# Strictly airborne clips where wingtips intentionally sweep below root in mid-air.
AIRBORNE_CLIPS = frozenset(
    {
        "fly_flap",
        "fly_glide",
        "fish_dive_stoop",
        "fish_lunge_snap",
        "fish_gulp_soar",
        "talon_snatch",
    }
)

# Clips where legs are intentionally curled/tucked or talons intentionally curled:
# skip Stage 1 knee-bend and rely on Stage 2 whole-mesh vertical seating onto Z = 0.
CURLED_OR_PERCH_CLIPS = frozenset({"sleep_loop", "hatch_pop", "hand_perch"})

# Target clearance above Z = 0.0 (meters) at 24 FPS integer frames so 60 FPS SLERP stays >= 0.0.
TARGET_CLEARANCE_M = 0.0008

# Candidate leg chains (upper, lower, foot) covering both bipeds and quadrupeds.
LEG_CHAINS = (
    ("thigh_L", "shin_L", "foot_L"),
    ("thigh_R", "shin_R", "foot_R"),
    ("front_upper_L", "front_lower_L", "front_foot_L"),
    ("front_upper_R", "front_lower_R", "front_foot_R"),
)


def _iter_action_fcurves(action, slot=None):
    if hasattr(action, "layers") and len(action.layers) > 0:
        for layer in action.layers:
            for strip in layer.strips:
                if hasattr(strip, "channelbag") and slot is not None:
                    bag = strip.channelbag(slot)
                    if bag is not None:
                        yield from bag.fcurves
                elif hasattr(strip, "channelbags"):
                    for bag in strip.channelbags:
                        yield from bag.fcurves
    elif hasattr(action, "fcurves"):
        yield from action.fcurves


def _polish_bone_fcurves(action, slot, bone_names: set[str], is_loop: bool):
    """Set smooth AUTO_CLAMPED Bezier handles (with cyclic slope match on loops) for modified bones."""
    prefixes = tuple(f'pose.bones["{b}"].' for b in bone_names)
    for fc in _iter_action_fcurves(action, slot):
        if not fc.data_path.startswith(prefixes):
            continue
        kps = fc.keyframe_points
        if len(kps) < 2:
            continue
        for kp in kps:
            kp.interpolation = "BEZIER"
            kp.handle_left_type = "AUTO_CLAMPED"
            kp.handle_right_type = "AUTO_CLAMPED"
        if is_loop and len(kps) >= 3:
            first, last = kps[0], kps[-1]
            if abs(first.co.y - last.co.y) < 1e-4:
                prev_kp = kps[-2]
                next_kp = kps[1]
                dt_prev = max(1e-3, last.co.x - prev_kp.co.x)
                dt_next = max(1e-3, next_kp.co.x - first.co.x)
                slope = ((next_kp.co.y - first.co.y) / dt_next + (last.co.y - prev_kp.co.y) / dt_prev) * 0.5
                first.handle_left_type = "ALIGNED"
                first.handle_right_type = "ALIGNED"
                last.handle_left_type = "ALIGNED"
                last.handle_right_type = "ALIGNED"
                h_in = dt_prev * 0.33
                h_out = dt_next * 0.33
                first.handle_right = (first.co.x + h_out, first.co.y + slope * h_out)
                first.handle_left = (first.co.x - h_in, first.co.y - slope * h_in)
                last.handle_left = (last.co.x - h_in, last.co.y - slope * h_in)
                last.handle_right = (last.co.x + h_out, last.co.y + slope * h_out)
        fc.update()


def _eval_mesh_world_z(mesh_obj, deps) -> np.ndarray:
    """Returns a 1D float32 array of evaluated world-space Z coordinates for every vertex."""
    deps.update()
    eo = mesh_obj.evaluated_get(deps)
    me = eo.to_mesh()
    n = len(me.vertices)
    if n == 0:
        eo.to_mesh_clear()
        return np.empty(0, dtype=np.float32)
    co = np.empty(n * 3, dtype=np.float32)
    me.vertices.foreach_get("co", co)
    eo.to_mesh_clear()
    co = co.reshape(-1, 3)
    mw = np.array(eo.matrix_world, dtype=np.float32)
    return co[:, 0] * mw[2, 0] + co[:, 1] * mw[2, 1] + co[:, 2] * mw[2, 2] + mw[2, 3]


def _get_leg_vertex_masks(mesh_obj, leg_chains: list[tuple[str, str, str]]) -> dict[str, np.ndarray]:
    """Maps each foot bone name to the boolean/index array of vertices belonging to its lower leg & foot."""
    vg_names = [vg.name for vg in mesh_obj.vertex_groups]
    chain_sets: dict[str, set[str]] = {}
    for _, lower, foot in leg_chains:
        chain_sets[foot] = {lower, foot}

    indices: dict[str, list[int]] = {foot: [] for foot in chain_sets}
    for vi, v in enumerate(mesh_obj.data.vertices):
        best_g = ""
        best_w = 0.0
        for g in v.groups:
            if g.weight > best_w and g.group < len(vg_names):
                best_w = g.weight
                best_g = vg_names[g.group]
        for foot, bset in chain_sets.items():
            if best_g in bset:
                indices[foot].append(vi)
                break

    return {foot: np.array(idx_list, dtype=np.int32) for foot, idx_list in indices.items() if idx_list}


def _probe_leg_signs(arm_obj, leg_chains: list[tuple[str, str, str]]) -> dict[str, tuple[float, float, float]]:
    """
    Auto-detects per-leg local-X rotation signs from the armature rest pose so the solver works
    identically on any bone roll convention:
      - s_upper: +1/-1 such that rotating `upper` by `s_upper * +15 deg` swings the knee/foot forward (-Y)
      - s_lower: +1/-1 such that rotating `lower` by `s_lower * +15 deg` folds the foot backward (+Y)
      - s_foot_up: +1/-1 such that rotating `foot` by `s_foot_up * +15 deg` lifts the foot's toe tip UP (+Z)
    """
    prev_action = arm_obj.animation_data.action if arm_obj.animation_data else None
    prev_slot = (
        arm_obj.animation_data.action_slot
        if (arm_obj.animation_data and hasattr(arm_obj.animation_data, "action_slot"))
        else None
    )
    if arm_obj.animation_data:
        arm_obj.animation_data.action = None

    for pb in arm_obj.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)
    bpy.context.view_layer.update()

    signs: dict[str, tuple[float, float, float]] = {}
    probe_rad = math.radians(15.0)
    for upper, lower, foot in leg_chains:
        pb_u = arm_obj.pose.bones[upper]
        pb_l = arm_obj.pose.bones[lower]
        pb_f = arm_obj.pose.bones[foot]

        # 1. Upper leg: find sign that moves foot forward (-Y)
        f0 = (arm_obj.matrix_world @ pb_f.matrix).translation.copy()
        pb_u.rotation_euler = (probe_rad, 0.0, 0.0)
        bpy.context.view_layer.update()
        f_pos = (arm_obj.matrix_world @ pb_f.matrix).translation.copy()
        pb_u.rotation_euler = (0.0, 0.0, 0.0)
        s_upper = 1.0 if (f_pos.y - f0.y) < 0.0 else -1.0

        # 2. Lower leg: find sign that folds foot backward (+Y)
        pb_l.rotation_euler = (probe_rad, 0.0, 0.0)
        bpy.context.view_layer.update()
        f_lpos = (arm_obj.matrix_world @ pb_f.matrix).translation.copy()
        pb_l.rotation_euler = (0.0, 0.0, 0.0)
        s_lower = 1.0 if (f_lpos.y - f0.y) > 0.0 else -1.0

        # 3. Foot: find sign that lifts foot tail (+Y in bone space) UPWARD (+Z world)
        tip_local = Vector((0.0, max(0.03, pb_f.bone.length), 0.0))
        bpy.context.view_layer.update()
        t0 = (arm_obj.matrix_world @ pb_f.matrix) @ tip_local
        pb_f.rotation_euler = (probe_rad, 0.0, 0.0)
        bpy.context.view_layer.update()
        t_pos = (arm_obj.matrix_world @ pb_f.matrix) @ tip_local
        pb_f.rotation_euler = (0.0, 0.0, 0.0)
        s_foot_up = 1.0 if (t_pos.z - t0.z) > 0.0 else -1.0

        signs[foot] = (s_upper, s_lower, s_foot_up)

    bpy.context.view_layer.update()
    if arm_obj.animation_data:
        arm_obj.animation_data.action = prev_action
        if prev_slot is not None and hasattr(arm_obj.animation_data, "action_slot"):
            arm_obj.animation_data.action_slot = prev_slot
    return signs


def _set_frame(arm_obj, fr: float):
    fi = int(math.floor(fr))
    bpy.context.scene.frame_set(fi, subframe=float(fr - fi))
    arm_obj.update_tag(refresh={"DATA", "TIME"})
    bpy.context.view_layer.update()


def _apply_leg_fold(
    arm_obj,
    mesh_obj,
    deps,
    mask: np.ndarray,
    pb_u,
    pb_l,
    pb_f,
    u_base: tuple[float, float, float],
    l_base: tuple[float, float, float],
    f_base: tuple[float, float, float],
    s_u: float,
    s_l: float,
    s_f: float,
    alpha_rad: float,
) -> float:
    pb_u.rotation_euler = (u_base[0] + s_u * alpha_rad, u_base[1], u_base[2])
    pb_l.rotation_euler = (l_base[0] + s_l * 1.85 * alpha_rad, l_base[1], l_base[2])
    pb_f.rotation_euler = (f_base[0] + s_f * 0.85 * alpha_rad, f_base[1], f_base[2])
    arm_obj.update_tag(refresh={"DATA", "TIME"})
    bpy.context.view_layer.update()
    return float(_eval_mesh_world_z(mesh_obj, deps)[mask].min())


def validate_clip_contract(
    arm_obj,
    action,
    clip_name: str,
    frame_end: int,
    is_loop: bool = False,
    slot=None,
) -> None:
    """
    Fast build-time animation contract checks (per `.agents/skills/dino-animation-craft/SKILL.md`):
      1. Loop-boundary completeness: every F-curve in an `is_loop=True` clip must be keyed
         identically on frame 1 and `frame_end` so secondary bones (e.g. `tail_02`) never snap
         across the loop wrap seam.
    """
    if not is_loop or action is None or frame_end < 2:
        return

    errors: list[str] = []
    for fc in _iter_action_fcurves(action, slot):
        kps = fc.keyframe_points
        if len(kps) < 2:
            continue
        first_x = float(kps[0].co.x)
        last_x = float(kps[-1].co.x)
        first_y = float(kps[0].co.y)
        last_y = float(kps[-1].co.y)
        if abs(first_x - 1.0) > 0.01 or abs(last_x - float(frame_end)) > 0.01:
            errors.append(
                f"{clip_name}: {fc.data_path}[{fc.array_index}] spans f{first_x:.1f}..f{last_x:.1f} "
                f"(loop must key both f1 and f{frame_end})"
            )
        elif abs(first_y - last_y) > 0.03:
            errors.append(
                f"{clip_name}: {fc.data_path}[{fc.array_index}] loop mismatch "
                f"f1={first_y:.4f} vs f{frame_end}={last_y:.4f}"
            )
    if errors:
        summary = "; ".join(errors[:6])
        raise ValueError(
            f"[dino-animation-craft] Loop contract violation in {arm_obj.name}:{clip_name}: {summary}"
        )


def enforce_clip_ground_contact(
    arm_obj,
    mesh_obj,
    clip_name: str,
    frame_end: int,
    is_loop: bool = False,
    slot=None,
) -> None:
    """
    Validates loop-boundary completeness AND enforces strict floor contact (min_z >= 0.0 m
    across all frames & subframes) on the currently active `arm_obj.animation_data.action`
    BEFORE it is pushed onto an NLA track.
    """
    if arm_obj is None or arm_obj.animation_data is None:
        return
    action = arm_obj.animation_data.action
    if action is None:
        return

    validate_clip_contract(arm_obj, action, clip_name, frame_end, is_loop=is_loop, slot=slot)

    if mesh_obj is None or clip_name in AIRBORNE_CLIPS or frame_end < 1:
        return

    # Temporarily mute all previously built NLA tracks so only `action` evaluates
    prev_mutes = [t.mute for t in arm_obj.animation_data.nla_tracks]
    for t in arm_obj.animation_data.nla_tracks:
        t.mute = True

    deps = bpy.context.evaluated_depsgraph_get()
    active_chains = [c for c in LEG_CHAINS if all(b in arm_obj.pose.bones for b in c)]

    try:
        # ------------------------------------------------------------------
        # Stage 1: Per-Limb Analytical Knee-Bend & Foot-Leveling
        # ------------------------------------------------------------------
        # Only runs on non-curled standing/locomotion/bow/stomp clips so
        # hips/chest keep their natural crouch height while feet plant on Z=0.
        if clip_name not in CURLED_OR_PERCH_CLIPS and active_chains:
            leg_masks = _get_leg_vertex_masks(mesh_obj, active_chains)
            leg_signs = _probe_leg_signs(arm_obj, active_chains)

            # Evaluate all integer frames first and compute minimal continuous knee-bend alpha per dipping leg
            chain_bases: dict[tuple[str, str, str], dict[int, tuple[tuple[float, float, float], tuple[float, float, float], tuple[float, float, float]]]] = {
                c: {} for c in active_chains
            }
            chain_alphas: dict[tuple[str, str, str], list[float]] = {c: [0.0] * frame_end for c in active_chains}
            chain_needed: dict[tuple[str, str, str], bool] = {c: False for c in active_chains}

            max_alpha = math.radians(32.0)

            for fr in range(1, frame_end + 1):
                _set_frame(arm_obj, float(fr))
                wz = _eval_mesh_world_z(mesh_obj, deps)
                if len(wz) == 0:
                    continue

                base_eulers = {}
                for u, l, f in active_chains:
                    base_eulers[(u, l, f)] = (
                        tuple(arm_obj.pose.bones[u].rotation_euler),
                        tuple(arm_obj.pose.bones[l].rotation_euler),
                        tuple(arm_obj.pose.bones[f].rotation_euler),
                    )
                    chain_bases[(u, l, f)][fr] = base_eulers[(u, l, f)]

                for chain in active_chains:
                    u, l, f = chain
                    mask = leg_masks.get(f)
                    if mask is None or len(mask) == 0:
                        continue
                    leg_min_z = float(wz[mask].min())
                    if leg_min_z >= TARGET_CLEARANCE_M:
                        continue

                    pb_u = arm_obj.pose.bones[u]
                    pb_l = arm_obj.pose.bones[l]
                    pb_f = arm_obj.pose.bones[f]
                    u_base, l_base, f_base = base_eulers[chain]
                    s_u, s_l, s_f = leg_signs[f]

                    # Single continuous monotonic knee-fold curve alpha in [0, max_alpha] (zero branch cliffs!)
                    z_max = _apply_leg_fold(
                        arm_obj, mesh_obj, deps, mask, pb_u, pb_l, pb_f, u_base, l_base, f_base, s_u, s_l, s_f, max_alpha
                    )
                    alpha_best = 0.0
                    if z_max > leg_min_z + 0.0015:
                        if z_max >= TARGET_CLEARANCE_M:
                            lo, hi = 0.0, max_alpha
                            for _ in range(7):
                                mid = 0.5 * (lo + hi)
                                if (
                                    _apply_leg_fold(
                                        arm_obj, mesh_obj, deps, mask, pb_u, pb_l, pb_f, u_base, l_base, f_base, s_u, s_l, s_f, mid
                                    )
                                    >= TARGET_CLEARANCE_M
                                ):
                                    hi = mid
                                else:
                                    lo = mid
                            alpha_best = hi
                        else:
                            # Clamp smoothly at max_alpha; Stage 2 cleanly handles any remaining deficit
                            alpha_best = max_alpha

                    # Restore base pose before checking next chain on this frame
                    pb_u.rotation_euler = u_base
                    pb_l.rotation_euler = l_base
                    pb_f.rotation_euler = f_base

                    if alpha_best > 1e-4:
                        chain_alphas[chain][fr - 1] = alpha_best
                        chain_needed[chain] = True

            # Smooth each modified chain's alpha(fr) with a conservative slope-limited upper envelope:
            # max |d(alpha)/d(frame)| <= 10 deg at 24 FPS (<= 7.4 deg/frame on lower leg at 60 FPS!)
            # while NEVER reducing alpha below the required anti-clipping fold.
            max_step = math.radians(10.0)
            modified_leg_bones: set[str] = set()
            for chain, needed in chain_needed.items():
                if not needed:
                    continue
                u, l, f = chain
                s_u, s_l, s_f = leg_signs[f]
                alphas = list(chain_alphas[chain])

                if is_loop and frame_end > 1:
                    # Circular 2-pass upper envelope on unique loop frames [0..frame_end-2]
                    n_uniq = frame_end - 1
                    ring = alphas[:n_uniq]
                    ring[0] = max(ring[0], alphas[frame_end - 1])
                    for _ in range(2):
                        for i in range(n_uniq):
                            prev_v = ring[(i - 1) % n_uniq]
                            if ring[i] < prev_v - max_step:
                                ring[i] = prev_v - max_step
                        for i in range(n_uniq - 1, -1, -1):
                            next_v = ring[(i + 1) % n_uniq]
                            if ring[i] < next_v - max_step:
                                ring[i] = next_v - max_step
                    alphas = ring + [ring[0]]
                else:
                    for i in range(1, frame_end):
                        if alphas[i] < alphas[i - 1] - max_step:
                            alphas[i] = alphas[i - 1] - max_step
                    for i in range(frame_end - 2, -1, -1):
                        if alphas[i] < alphas[i + 1] - max_step:
                            alphas[i] = alphas[i + 1] - max_step

                for fr in range(1, frame_end + 1):
                    if fr not in chain_bases[chain]:
                        continue
                    u_base, l_base, f_base = chain_bases[chain][fr]
                    a = alphas[fr - 1]
                    pb_u = arm_obj.pose.bones[u]
                    pb_l = arm_obj.pose.bones[l]
                    pb_f = arm_obj.pose.bones[f]
                    pb_u.rotation_euler = (u_base[0] + s_u * a, u_base[1], u_base[2])
                    pb_l.rotation_euler = (l_base[0] + s_l * 1.85 * a, l_base[1], l_base[2])
                    pb_f.rotation_euler = (f_base[0] + s_f * 0.85 * a, f_base[1], f_base[2])
                    pb_u.keyframe_insert(data_path="rotation_euler", frame=fr)
                    pb_l.keyframe_insert(data_path="rotation_euler", frame=fr)
                    pb_f.keyframe_insert(data_path="rotation_euler", frame=fr)
                modified_leg_bones.update(chain)

            if modified_leg_bones:
                _polish_bone_fcurves(action, slot, modified_leg_bones, is_loop=is_loop)

        # ------------------------------------------------------------------
        # Stage 2: Exact Whole-Mesh Subframe-Safe `hips` Floor Clamp
        # ------------------------------------------------------------------
        hips_pb = arm_obj.pose.bones.get("hips")
        if hips_pb is None:
            return

        # Run up to 2 passes (pass 2 catches any tiny Bezier overshoot introduced by pass 1)
        inv_hips_rot = hips_pb.bone.matrix_local.to_3x3().inverted()
        for _pass in range(2):
            base_hips_loc: dict[int, Vector] = {}
            lifts: dict[int, float] = {}

            for fr in range(1, frame_end + 1):
                _set_frame(arm_obj, float(fr))
                base_hips_loc[fr] = hips_pb.location.copy()
                wz = _eval_mesh_world_z(mesh_obj, deps)
                min_z = float(wz.min()) if len(wz) > 0 else 0.0
                lifts[fr] = max(0.0, TARGET_CLEARANCE_M - min_z)

            # Check mid-frames (fr + 0.5) so 60 FPS Three.js interpolation never dips below Z=0!
            for fr in range(1, frame_end):
                _set_frame(arm_obj, float(fr) + 0.5)
                wz = _eval_mesh_world_z(mesh_obj, deps)
                min_z_half = float(wz.min()) if len(wz) > 0 else 0.0
                if min_z_half < TARGET_CLEARANCE_M * 0.5:
                    extra = TARGET_CLEARANCE_M - min_z_half
                    lifts[fr] = max(lifts[fr], extra)
                    lifts[fr + 1] = max(lifts[fr + 1], extra)

            if is_loop and frame_end > 1:
                loop_lift = max(lifts[1], lifts[frame_end])
                lifts[1] = loop_lift
                lifts[frame_end] = loop_lift

            max_lift = max(lifts.values()) if lifts else 0.0
            if max_lift < 0.00015:
                break

            for fr in range(1, frame_end + 1):
                lift_z = lifts[fr]
                delta_local = inv_hips_rot @ Vector((0.0, 0.0, lift_z))
                hips_pb.location = base_hips_loc[fr] + delta_local
                hips_pb.keyframe_insert(data_path="location", frame=fr)

            _polish_bone_fcurves(action, slot, {"hips"}, is_loop=is_loop)

    finally:
        for t, m in zip(arm_obj.animation_data.nla_tracks, prev_mutes, strict=True):
            t.mute = m
