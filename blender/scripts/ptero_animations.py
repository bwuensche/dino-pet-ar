"""
30-bone Pterosaur Armature & 30-clip Studio NLA Animation Contract for
Photorealistic Mini Pterodactyl (ptero_mini).
Strictly compliant with docs/ASSET_PIPELINE.md and studio-3d-asset-workflow
(Three.js WebXR + Meta Quest 3 + Godot 4 OpenXR compatible).

Verified bone roll conventions:
- Wing bones (`wing_upper/forearm/hand/tip_L/R`) use `align_up=(0, 0, 1)`:
    * +rotX = upstroke, -rotX = downstroke on BOTH L and R.
    * +rotZ (L) / -rotZ (R) sweeps wing BACKWARD (folding); opposite sweeps FORWARD.
    * +rotY (L) / -rotY (R) pitches leading edge UP (supination/pronation).
- `jaw` uses `align_up=(0, 0, -1)` so +rotX opens lower mandible DOWNWARD.
- `eyelid_L/R` point directly along each eye's lateral `look_dir` with `align_up=(0, 0, -1)`
  so +rotX sweeps the reptilian upper eyelid straight DOWNWARD across the golden iris!
"""

import math

import bpy
from anim_ground_lock import enforce_clip_ground_contact
from mathutils import Vector

REQUIRED_SOCKETS = ("socket_mouth", "socket_hat", "socket_neck")
REQUIRED_CLIPS = (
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
    # Rare spontaneous kid-delight surprise emotes:
    "wave_hello",
    "silly_wiggle",
    "playful_bow",
    "tail_chase",
    # Dedicated flight & falconry hand-perching clips:
    "fly_flap",
    "fly_glide",
    "takeoff",
    "land",
    "hand_perch",
    "band_jam",
    # Dedicated Playdate Joy Pack social clips:
    "buddy_boop",
    "buddy_cheer",
    "parade_march",
    "photo_pose",
    "startle_giggle",
    "cuddle_nuzzle",
    "pass_toss",
    "sky_boop_hover",
    # Dedicated situational mid-air fish-catching & aerial stunt clips:
    "fish_dive_stoop",
    "fish_lunge_snap",
    "fish_gulp_soar",
    "talon_snatch",
    # Living Room Block Tower wing-gust & beak-poke bash clip:
    "tower_bash",
)

EYE_CENTER_L = Vector((0.0132, -0.076, 0.2240))
EYE_LOOK_L = Vector((0.76, -0.65, 0.02)).normalized()
EYE_CENTER_R = Vector((-0.0132, -0.076, 0.2240))
EYE_LOOK_R = Vector((-0.76, -0.65, 0.02)).normalized()


def build_armature():
    arm_data = bpy.data.armatures.new("ptero_mini_armature_data")
    arm_obj = bpy.data.objects.new("ptero_mini_armature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    eb = arm_data.edit_bones

    def add_bone(name, head, tail, parent=None, connect=False, align_up=None):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        if parent:
            b.parent = eb[parent]
            b.use_connect = connect
        if align_up is not None:
            b.align_roll(Vector(align_up))
        return b

    # 30-bone photorealistic pterosaur hierarchy (<= 32 Quest 3 GPU skinning budget!)
    add_bone("root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.04))
    add_bone("hips", (0.0, 0.022, 0.088), (0.0, 0.008, 0.114), parent="root")
    add_bone("spine", (0.0, 0.008, 0.114), (0.0, -0.014, 0.144), parent="hips", connect=True)
    add_bone("chest", (0.0, -0.014, 0.144), (0.0, -0.034, 0.172), parent="spine", connect=True)
    add_bone("neck", (0.0, -0.034, 0.172), (0.0, -0.054, 0.214), parent="chest", connect=True)
    add_bone("head", (0.0, -0.054, 0.214), (0.0, -0.106, 0.220), parent="neck", connect=True)

    # Articulated mandible & laterally-aligned predatory reptilian eyes/eyelids
    # Note: align_up=(0, 0, -1) ensures local +X = horizontal hinge axis so +rotX opens jaw
    # DOWNWARD and sweeps each lateral upper eyelid cleanly DOWNWARD across its own iris!
    add_bone("jaw", (0.0, -0.072, 0.207), (0.0, -0.178, 0.203), parent="head", align_up=(0.0, 0.0, -1.0))
    add_bone("eye_L", EYE_CENTER_L, EYE_CENTER_L + EYE_LOOK_L * 0.014, parent="head")
    add_bone("eye_R", EYE_CENTER_R, EYE_CENTER_R + EYE_LOOK_R * 0.014, parent="head")
    add_bone(
        "eyelid_L",
        EYE_CENTER_L,
        EYE_CENTER_L + EYE_LOOK_L * 0.016,
        parent="head",
        align_up=(0.0, 0.0, -1.0),
    )
    add_bone(
        "eyelid_R",
        EYE_CENTER_R,
        EYE_CENTER_R + EYE_LOOK_R * 0.016,
        parent="head",
        align_up=(0.0, 0.0, -1.0),
    )

    # Mandatory attachment sockets
    add_bone("socket_mouth", (0.0, -0.154, 0.208), (0.0, -0.178, 0.208), parent="head")
    add_bone("socket_hat", (0.0, -0.062, 0.242), (0.0, -0.062, 0.268), parent="head")
    add_bone("socket_neck", (0.0, -0.044, 0.178), (0.0, -0.068, 0.178), parent="chest")

    # 4-segment pterosaur wings — lateral shoulder pivot (|x|=0.030) for clean, non-clipping folds!
    for side, s in [("L", 1.0), ("R", -1.0)]:
        add_bone(
            f"wing_upper_{side}",
            (s * 0.030, -0.020, 0.160),
            (s * 0.088, -0.016, 0.164),
            parent="chest",
            align_up=(0.0, 0.0, 1.0),
        )
        add_bone(
            f"wing_forearm_{side}",
            (s * 0.088, -0.016, 0.164),
            (s * 0.162, -0.036, 0.168),
            parent=f"wing_upper_{side}",
            connect=True,
            align_up=(0.0, 0.0, 1.0),
        )
        add_bone(
            f"wing_hand_{side}",
            (s * 0.162, -0.036, 0.168),
            (s * 0.258, -0.010, 0.172),
            parent=f"wing_forearm_{side}",
            connect=True,
            align_up=(0.0, 0.0, 1.0),
        )
        add_bone(
            f"wing_tip_{side}",
            (s * 0.258, -0.010, 0.172),
            (s * 0.342, 0.036, 0.170),
            parent=f"wing_hand_{side}",
            connect=True,
            align_up=(0.0, 0.0, 1.0),
        )

    # Short aerodynamic tail
    add_bone("tail_01", (0.0, 0.044, 0.086), (0.0, 0.088, 0.078), parent="hips")
    add_bone("tail_02", (0.0, 0.088, 0.078), (0.0, 0.130, 0.074), parent="tail_01", connect=True)

    # Compact raptorial hind legs & grasping talons
    for side, s in [("L", 1.0), ("R", -1.0)]:
        add_bone(f"thigh_{side}", (s * 0.025, 0.020, 0.084), (s * 0.027, 0.016, 0.044), parent="hips")
        add_bone(
            f"shin_{side}",
            (s * 0.027, 0.016, 0.044),
            (s * 0.027, 0.026, 0.011),
            parent=f"thigh_{side}",
            connect=True,
        )
        add_bone(
            f"foot_{side}",
            (s * 0.027, 0.026, 0.011),
            (s * 0.027, -0.018, 0.005),
            parent=f"shin_{side}",
            connect=True,
        )

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def _wings_sym(
    upper_flap=0.0,
    upper_sweep=0.0,
    upper_twist=0.0,
    fore_flap=0.0,
    fore_sweep=0.0,
    fore_twist=0.0,
    hand_flap=0.0,
    hand_sweep=0.0,
    hand_twist=0.0,
    tip_flap=0.0,
    tip_sweep=0.0,
    tip_twist=0.0,
):
    """
    Symmetrical L/R wing bone rotations:
    - flap > 0 = UP, flap < 0 = DOWN (same sign on L and R)
    - sweep > 0 = BACKWARD (fold toward tail), sweep < 0 = FORWARD (mirrored on R)
    - twist > 0 = leading edge pitches UP (mirrored on R)
    """
    return {
        "wing_upper_L": {"rot": (upper_flap, upper_twist, upper_sweep)},
        "wing_upper_R": {"rot": (upper_flap, -upper_twist, -upper_sweep)},
        "wing_forearm_L": {"rot": (fore_flap, fore_twist, fore_sweep)},
        "wing_forearm_R": {"rot": (fore_flap, -fore_twist, -fore_sweep)},
        "wing_hand_L": {"rot": (hand_flap, hand_twist, hand_sweep)},
        "wing_hand_R": {"rot": (hand_flap, -hand_twist, -hand_sweep)},
        "wing_tip_L": {"rot": (tip_flap, tip_twist, tip_sweep)},
        "wing_tip_R": {"rot": (tip_flap, -tip_twist, -tip_sweep)},
    }


def _folded_wings(tuck=1.0, droop=0.0, sway=0.0):
    """
    Anatomical perched pterosaur folded-wing posture (matching assets/concept/ptero_mini_turnaround.png):
    - Humerus angles down-and-back outside the ribcage (clearing chest & wearables!)
    - Forearm sweeps forward-and-down bringing the carpal wrist & 3 clawed fingers cleanly in front of the wing
    - Elongated 4th wing finger folds sleekly back-and-UP outside/behind the elbow as twin V-fins,
      leaving the entire patagium tucked behind the arm with zero arm-through-wing clipping!
    """
    return _wings_sym(
        upper_flap=-64.0 * tuck + droop,
        upper_sweep=32.0 * tuck,
        upper_twist=6.0 * tuck + sway,
        fore_flap=-24.0 * tuck,
        fore_sweep=-52.0 * tuck,
        fore_twist=24.0 * tuck,
        hand_flap=25.0 * tuck,
        hand_sweep=132.0 * tuck,
        hand_twist=4.0 * tuck,
        tip_flap=8.0 * tuck,
        tip_sweep=8.0 * tuck,
        tip_twist=0.0,
    )


def _merge(*dicts):
    out = {}
    for d in dicts:
        for k, v in d.items():
            out[k] = v
    return out


def _reset_pose(arm_obj):
    for pb in arm_obj.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)


def _iter_action_fcurves(action, slot=None):
    """Blender 5.2 slotted-action safe F-curve iterator."""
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


def _polish_action_fcurves(action, slot, is_loop: bool):
    """Applies clean Bezier handle interpolation & cyclic tangent continuity for smooth loops."""
    for fc in _iter_action_fcurves(action, slot):
        kps = fc.keyframe_points
        if len(kps) < 2:
            continue
        for kp in kps:
            kp.interpolation = "BEZIER"
            kp.handle_left_type = "AUTO_CLAMPED"
            kp.handle_right_type = "AUTO_CLAMPED"
        if is_loop and len(kps) >= 3:
            # Match wrap-around tangent across frame_end -> frame_1 for hitch-free loops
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


def _key_pose_bones(arm_obj, frame: int, pose_dict: dict):
    for bname, vals in pose_dict.items():
        if bname not in arm_obj.pose.bones:
            continue
        pb = arm_obj.pose.bones[bname]
        if "rot" in vals:
            rx, ry, rz = vals["rot"]
            pb.rotation_euler = (math.radians(rx), math.radians(ry), math.radians(rz))
            pb.keyframe_insert(data_path="rotation_euler", frame=frame)
        if "loc" in vals:
            # Convert world-space (x, y, z) offset into bone-local space (vertical hips bone has local +Y = world +Z!)
            pb.location = pb.bone.matrix_local.to_3x3().inverted() @ Vector(vals["loc"])
            pb.keyframe_insert(data_path="location", frame=frame)


def _smoothstep(e0: float, e1: float, x: float) -> float:
    if e1 == e0:
        return 0.0
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


def _sample_wing_fold_drape(arm_obj, frame_end: int) -> list[tuple[int, float]]:
    """
    Samples the exact evaluated `wing_hand_L/R` local fold rotation angle across frames 1..frame_end
    of the currently active armature action, returning a frame-accurate `wing_fold_drape` curve
    (`0.0` when wings are open/spreading <= 68 deg, smoothly rising to `1.0` at folded >= 110 deg).
    Matches `DinoActor.ts`'s live `wingHandL/R` angle mapping 1:1 so baked glTF & Three.js stay locked!
    """
    prev_mutes = [t.mute for t in arm_obj.animation_data.nla_tracks]
    for t in arm_obj.animation_data.nla_tracks:
        t.mute = True

    samples = []
    pb_ha_l = arm_obj.pose.bones["wing_hand_L"]
    pb_ha_r = arm_obj.pose.bones["wing_hand_R"]

    for fr in range(1, frame_end + 1):
        bpy.context.scene.frame_set(fr)
        bpy.context.view_layer.update()
        ang_l = math.degrees(pb_ha_l.rotation_euler.to_quaternion().angle)
        ang_r = math.degrees(pb_ha_r.rotation_euler.to_quaternion().angle)
        fold_deg = min(ang_l, ang_r)
        samples.append((fr, _smoothstep(68.0, 110.0, fold_deg)))

    for t, m in zip(arm_obj.animation_data.nla_tracks, prev_mutes, strict=True):
        t.mute = m
    return samples


def _build_clip(
    arm_obj,
    clip_name: str,
    frame_end: int,
    keyframes: list,
    is_loop: bool = False,
    mesh_obj=None,
    morph_keys: list | None = None,
):
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()

    action = bpy.data.actions.new(name=clip_name)
    action.use_fake_user = True
    arm_obj.animation_data.action = action
    slot = None
    if hasattr(action, "slots") and len(action.slots) == 0:
        slot = action.slots.new(id_type="OBJECT", name=arm_obj.name)
        arm_obj.animation_data.action_slot = slot

    _reset_pose(arm_obj)
    for frame, pose_dict in keyframes:
        _reset_pose(arm_obj)
        _key_pose_bones(arm_obj, frame, pose_dict)

    _polish_action_fcurves(action, slot, is_loop=is_loop)
    enforce_clip_ground_contact(arm_obj, mesh_obj, clip_name, frame_end, is_loop=is_loop, slot=slot)

    # Sample exact frame-by-frame wing_fold_drape directly from the evaluated wing bones
    # BEFORE clearing the active action so morph and skeleton stay 100% locked together!
    drape_samples = (
        _sample_wing_fold_drape(arm_obj, frame_end)
        if (mesh_obj is not None and mesh_obj.data.shape_keys is not None)
        else []
    )

    track = arm_obj.animation_data.nla_tracks.new()
    track.name = clip_name
    strip = track.strips.new(name=clip_name, start=1, action=action)
    strip.action_frame_start = 1
    strip.action_frame_end = frame_end
    strip.frame_end = frame_end
    arm_obj.animation_data.action = None
    _reset_pose(arm_obj)

    # Synchronized Shape-Key morph animation pushed onto a matching NLA track name
    if mesh_obj is not None and mesh_obj.data.shape_keys is not None and (morph_keys or drape_samples):
        sk_data = mesh_obj.data.shape_keys
        if sk_data.animation_data is None:
            sk_data.animation_data_create()
        sk_action = bpy.data.actions.new(name=f"{clip_name}_morph")
        sk_action.use_fake_user = True
        sk_data.animation_data.action = sk_action
        sk_slot = None
        if hasattr(sk_action, "slots") and len(sk_action.slots) == 0:
            sk_slot = sk_action.slots.new(id_type="KEY", name=sk_data.name)
            sk_data.animation_data.action_slot = sk_slot

        # Reset all shape keys before keying
        for kb in sk_data.key_blocks[1:]:
            kb.value = 0.0

        # 1. Key frame-exact wing_fold_drape derived directly from evaluated wing bones
        kb_drape = sk_data.key_blocks.get("wing_fold_drape")
        if kb_drape is not None and drape_samples:
            for fr, dv in drape_samples:
                kb_drape.value = dv
                kb_drape.keyframe_insert(data_path="value", frame=fr)

        # 2. Key all facial expression morphs from morph_keys
        if morph_keys:
            for frame, mdict in morph_keys:
                for kb in sk_data.key_blocks[1:]:
                    if kb.name == "wing_fold_drape":
                        continue
                    kb.value = float(mdict.get(kb.name, 0.0))
                    kb.keyframe_insert(data_path="value", frame=frame)

        _polish_action_fcurves(sk_action, sk_slot, is_loop=is_loop)
        sk_track = sk_data.animation_data.nla_tracks.new()
        sk_track.name = clip_name  # Exact same NLA track name merges into the same glTF clip!
        sk_strip = sk_track.strips.new(name=clip_name, start=1, action=sk_action)
        sk_strip.action_frame_start = 1
        sk_strip.action_frame_end = frame_end
        sk_strip.frame_end = frame_end
        sk_data.animation_data.action = None
        for kb in sk_data.key_blocks[1:]:
            kb.value = 0.0


def _sample_fly_flap_frames(frame_end: int = 16):
    """
    12-Principles Figure-8 Pterosaur Wingbeat with true distal phase lag:
      wing_upper (0.0f) -> wing_forearm (+1.6f) -> wing_hand (+3.0f) -> wing_tip (+4.2f)
    Body heaves UP during power downstroke thrust & dips slightly on upstroke recovery!
    """
    frames = []
    n_steps = 8  # Sample every 2 frames for silky-smooth figure-8 arcs
    for idx in range(n_steps + 1):
        fr = 1 + round((frame_end - 1) * (idx / n_steps))
        phase = (idx / n_steps) * 2.0 * math.pi  # 0..2pi (0=upstroke peak, pi=downstroke bottom)

        def _wave(lag_rad: float, ph: float = phase):
            return math.cos(ph - lag_rad)

        def _dwave(lag_rad: float, ph: float = phase):
            return -math.sin(ph - lag_rad)

        lag_u = 0.0
        lag_f = 0.55
        lag_h = 1.05
        lag_t = 1.48

        # Primary flap + figure-8 sweep (forward during power downstroke, swept back during recovery upstroke)
        u_flap = 35.0 * _wave(lag_u) - 2.0
        u_sweep = 10.0 * _wave(lag_u - 0.55) + 3.0
        u_twist = 16.0 * _wave(lag_u + 0.35)

        # Forearm lags & tucks slightly during upstroke to cut drag
        upstroke_tuck = max(0.0, -_dwave(lag_f))
        f_flap = 18.0 * _wave(lag_f) - 2.0
        f_sweep = 6.0 * _wave(lag_f - 0.4) + 10.0 * upstroke_tuck
        f_twist = 9.0 * _wave(lag_f + 0.3)

        # Hand & tip whip gracefully behind the forearm (classic follow-through!)
        h_flap = 15.0 * _wave(lag_h) - 6.0
        h_sweep = 10.0 + 12.0 * upstroke_tuck + 5.0 * _wave(lag_h)
        t_flap = 16.0 * _wave(lag_t) - 4.0
        t_sweep = 10.0 + 8.0 * upstroke_tuck

        # Counter-phase vertical body thrust: highest just after power downstroke!
        thrust_z = 0.005 - 0.014 * math.cos(phase - 0.45)
        body_pitch = 51.0 - 4.0 * math.cos(phase - 0.35)
        spine_p = 12.0 + 2.5 * math.cos(phase - 0.70)
        neck_p = -(body_pitch + spine_p - 15.0)  # Gaze stabilization!
        head_p = -15.0 - 2.0 * math.cos(phase - 1.0)
        tail_p = -5.0 + 7.0 * math.cos(phase - 1.15)

        frames.append(
            (
                fr,
                _merge(
                    _wings_sym(
                        upper_flap=u_flap,
                        upper_sweep=u_sweep,
                        upper_twist=u_twist,
                        fore_flap=f_flap,
                        fore_sweep=f_sweep,
                        fore_twist=f_twist,
                        hand_flap=h_flap,
                        hand_sweep=h_sweep,
                        tip_flap=t_flap,
                        tip_sweep=t_sweep,
                    ),
                    {
                        "hips": {"loc": (0.0, 0.0, thrust_z), "rot": (body_pitch, 0.0, 0.0)},
                        "spine": {"rot": (spine_p, 0.0, 0.0)},
                        "chest": {"rot": (6.0 + 2.0 * math.cos(phase - 0.9), 0.0, 0.0)},
                        "neck": {"rot": (neck_p, 0.0, 0.0)},
                        "head": {"rot": (head_p, 0.0, 0.0)},
                        "thigh_L": {"rot": (54.0 - 3.5 * math.cos(phase - 0.8), 0.0, 0.0)},
                        "thigh_R": {"rot": (54.0 - 3.5 * math.cos(phase - 0.8), 0.0, 0.0)},
                        "shin_L": {"rot": (-20.0, 0.0, 0.0)},
                        "shin_R": {"rot": (-20.0, 0.0, 0.0)},
                        "foot_L": {"rot": (24.0, 0.0, 0.0)},
                        "foot_R": {"rot": (24.0, 0.0, 0.0)},
                        "tail_01": {"rot": (tail_p, 0.0, 0.0)},
                        "tail_02": {"rot": (tail_p * 1.25, 0.0, 0.0)},
                    },
                ),
            )
        )
    return frames


def build_all_ptero_animations(arm_obj, mesh_obj=None):
    bpy.context.scene.render.fps = 24
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"

    fold_m = lambda v: {"wing_fold_drape": v}  # noqa: E731

    # 1. idle (60f / 2.50s) — Living asymmetric perched idle: staggered breath, alert raptor glances, crisp double-blink!
    _build_clip(
        arm_obj,
        "idle",
        60,
        [
            (1, _merge(_folded_wings(0.96), {"hips": {"loc": (0, 0, 0.0), "rot": (2, 0, 0)}, "spine": {"rot": (3, 0, 0)}, "chest": {"rot": (1, 0, 0)}, "neck": {"rot": (-5, 0, 0)}, "head": {"rot": (3, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (14, _merge(_folded_wings(0.93, droop=3), {"hips": {"loc": (0, 0, 0.003), "rot": (3, 0, 1.5)}, "spine": {"rot": (5, 0, -1)}, "chest": {"rot": (3, 0, 0)}, "neck": {"rot": (-3, 7, 4)}, "head": {"rot": (1, 11, 6)}, "tail_01": {"rot": (3, 0, 4)}, "tail_02": {"rot": (5, 0, 6)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (18, _merge(_folded_wings(0.93, droop=2), {"head": {"rot": (1, 12, 7)}, "eyelid_L": {"rot": (66, 0, 0)}, "eyelid_R": {"rot": (66, 0, 0)}})),
            (21, _merge(_folded_wings(0.94, droop=1), {"head": {"rot": (1, 11, 6)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (31, _merge(_folded_wings(0.96), {"hips": {"loc": (0, 0, -0.001), "rot": (1.5, 0, 0)}, "spine": {"rot": (2.5, 0, 0)}, "chest": {"rot": (0.5, 0, 0)}, "neck": {"rot": (-5, -2, 0)}, "head": {"rot": (3, -2, -1)}, "tail_01": {"rot": (-1, 0, -2)}, "tail_02": {"rot": (-2, 0, -3)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (44, _merge(_folded_wings(0.93, droop=2), {"hips": {"loc": (0, 0, 0.002), "rot": (3, 0, -1.5)}, "spine": {"rot": (4.5, 0, 1)}, "chest": {"rot": (2.5, 0, 0)}, "neck": {"rot": (-4, -8, -4)}, "head": {"rot": (2, -10, -5)}, "tail_01": {"rot": (2, 0, -4)}, "tail_02": {"rot": (4, 0, -6)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (49, _merge(_folded_wings(0.95), {"eyelid_L": {"rot": (66, 0, 0)}, "eyelid_R": {"rot": (66, 0, 0)}, "head": {"rot": (2, -5, -2)}})),
            (52, _merge(_folded_wings(0.96), {"eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "head": {"rot": (3, -2, 0)}})),
            (60, _merge(_folded_wings(0.96), {"hips": {"loc": (0, 0, 0.0), "rot": (2, 0, 0)}, "spine": {"rot": (3, 0, 0)}, "chest": {"rot": (1, 0, 0)}, "neck": {"rot": (-5, 0, 0)}, "head": {"rot": (3, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, fold_m(1.0)), (31, fold_m(1.0)), (60, fold_m(1.0))],
    )

    # 2. walk (24f / 1.00s) — Grounded avian-pterosaur stalk with lateral weight shift, foot-arc lift & gaze-stabilized head bob!
    _build_clip(
        arm_obj,
        "walk",
        24,
        [
            # L contact, R push-off
            (1, _merge(_folded_wings(0.88, sway=3), {"hips": {"loc": (0.003, 0, 0.012), "rot": (11, 0, -4)}, "spine": {"rot": (9, 0, 3)}, "neck": {"rot": (-13, 0, 0)}, "head": {"rot": (-3, 0, 2)}, "thigh_L": {"rot": (-18, 0, 0)}, "shin_L": {"rot": (14, 0, 0)}, "foot_L": {"rot": (4, 0, 0)}, "thigh_R": {"rot": (16, 0, 0)}, "shin_R": {"rot": (-4, 0, 0)}, "foot_R": {"rot": (-10, 0, 0)}, "tail_01": {"rot": (-2, 0, 5)}, "tail_02": {"rot": (-3, 0, 8)}})),
            # L full stance weight-shift, R passing high
            (7, _merge(_folded_wings(0.84, droop=6, sway=0), {"hips": {"loc": (0.006, 0, 0.016), "rot": (13, 0, -6)}, "spine": {"rot": (11, 0, 4)}, "neck": {"rot": (-16, 0, 0)}, "head": {"rot": (-1, 3, 2)}, "thigh_L": {"rot": (2, 0, 0)}, "shin_L": {"rot": (-2, 0, 0)}, "foot_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (-20, 0, 0)}, "shin_R": {"rot": (28, 0, 0)}, "foot_R": {"rot": (12, 0, 0)}, "tail_01": {"rot": (3, 0, 2)}, "tail_02": {"rot": (4, 0, 5)}})),
            # R contact, L push-off
            (13, _merge(_folded_wings(0.88, sway=-3), {"hips": {"loc": (-0.003, 0, 0.012), "rot": (11, 0, 4)}, "spine": {"rot": (9, 0, -3)}, "neck": {"rot": (-13, 0, 0)}, "head": {"rot": (-3, 0, -2)}, "thigh_L": {"rot": (16, 0, 0)}, "shin_L": {"rot": (-4, 0, 0)}, "foot_L": {"rot": (-10, 0, 0)}, "thigh_R": {"rot": (-18, 0, 0)}, "shin_R": {"rot": (14, 0, 0)}, "foot_R": {"rot": (4, 0, 0)}, "tail_01": {"rot": (-2, 0, -5)}, "tail_02": {"rot": (-3, 0, -8)}})),
            # R full stance weight-shift, L passing high
            (19, _merge(_folded_wings(0.84, droop=6, sway=0), {"hips": {"loc": (-0.006, 0, 0.016), "rot": (13, 0, 6)}, "spine": {"rot": (11, 0, -4)}, "neck": {"rot": (-16, 0, 0)}, "head": {"rot": (-1, -3, -2)}, "thigh_L": {"rot": (-20, 0, 0)}, "shin_L": {"rot": (28, 0, 0)}, "foot_L": {"rot": (12, 0, 0)}, "thigh_R": {"rot": (2, 0, 0)}, "shin_R": {"rot": (-2, 0, 0)}, "foot_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (3, 0, -2)}, "tail_02": {"rot": (4, 0, -5)}})),
            (24, _merge(_folded_wings(0.88, sway=3), {"hips": {"loc": (0.003, 0, 0.012), "rot": (11, 0, -4)}, "spine": {"rot": (9, 0, 3)}, "neck": {"rot": (-13, 0, 0)}, "head": {"rot": (-3, 0, 2)}, "thigh_L": {"rot": (-18, 0, 0)}, "shin_L": {"rot": (14, 0, 0)}, "foot_L": {"rot": (4, 0, 0)}, "thigh_R": {"rot": (16, 0, 0)}, "shin_R": {"rot": (-4, 0, 0)}, "foot_R": {"rot": (-10, 0, 0)}, "tail_01": {"rot": (-2, 0, 5)}, "tail_02": {"rot": (-3, 0, 8)}})),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, fold_m(0.85)), (13, fold_m(0.85)), (24, fold_m(0.85))],
    )

    # 3. run (14f / 0.58s) — Wing-assisted bounding raptor sprint with phase-lagged balance flaps!
    _build_clip(
        arm_obj,
        "run",
        14,
        [
            (1, _merge(_wings_sym(upper_flap=14, upper_sweep=14, fore_flap=4, fore_sweep=10, hand_flap=-6, hand_sweep=30), {"hips": {"loc": (0, 0, 0.015), "rot": (18, 0, -4)}, "spine": {"rot": (12, 0, 3)}, "neck": {"rot": (-18, 0, 0)}, "head": {"rot": (-5, 0, 0)}, "thigh_L": {"rot": (-28, 0, 0)}, "shin_L": {"rot": (22, 0, 0)}, "thigh_R": {"rot": (22, 0, 0)}, "shin_R": {"rot": (-8, 0, 0)}, "tail_01": {"rot": (-6, 0, 6)}})),
            (4, _merge(_wings_sym(upper_flap=-12, upper_sweep=16, fore_flap=8, fore_sweep=14, hand_flap=-4, hand_sweep=26), {"hips": {"loc": (0, 0, 0.022), "rot": (15, 0, 0)}, "spine": {"rot": (10, 0, 0)}, "neck": {"rot": (-16, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (2, 0, 0)}, "thigh_R": {"rot": (-24, 0, 0)}, "shin_R": {"rot": (30, 0, 0)}, "tail_01": {"rot": (4, 0, 0)}})),
            (8, _merge(_wings_sym(upper_flap=-24, upper_sweep=18, fore_flap=-14, fore_sweep=14, hand_flap=-10, hand_sweep=28), {"hips": {"loc": (0, 0, 0.015), "rot": (18, 0, 4)}, "spine": {"rot": (12, 0, -3)}, "neck": {"rot": (-18, 0, 0)}, "head": {"rot": (-5, 0, 0)}, "thigh_L": {"rot": (22, 0, 0)}, "shin_L": {"rot": (-8, 0, 0)}, "thigh_R": {"rot": (-28, 0, 0)}, "shin_R": {"rot": (22, 0, 0)}, "tail_01": {"rot": (-6, 0, -6)}})),
            (11, _merge(_wings_sym(upper_flap=6, upper_sweep=12, fore_flap=-8, fore_sweep=12, hand_flap=-12, hand_sweep=34), {"hips": {"loc": (0, 0, 0.022), "rot": (15, 0, 0)}, "spine": {"rot": (10, 0, 0)}, "neck": {"rot": (-16, 0, 0)}, "thigh_L": {"rot": (-24, 0, 0)}, "shin_L": {"rot": (30, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (2, 0, 0)}, "tail_01": {"rot": (4, 0, 0)}})),
            (14, _merge(_wings_sym(upper_flap=14, upper_sweep=14, fore_flap=4, fore_sweep=10, hand_flap=-6, hand_sweep=30), {"hips": {"loc": (0, 0, 0.015), "rot": (18, 0, -4)}, "spine": {"rot": (12, 0, 3)}, "neck": {"rot": (-18, 0, 0)}, "head": {"rot": (-5, 0, 0)}, "thigh_L": {"rot": (-28, 0, 0)}, "shin_L": {"rot": (22, 0, 0)}, "thigh_R": {"rot": (22, 0, 0)}, "shin_R": {"rot": (-8, 0, 0)}, "tail_01": {"rot": (-6, 0, 6)}})),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, fold_m(0.25)), (14, fold_m(0.25))],
    )

    # 4. fly_flap (16f / 0.67s) — True phase-lagged figure-8 pterosaur wingbeat!
    _build_clip(
        arm_obj,
        "fly_flap",
        16,
        _sample_fly_flap_frames(16),
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, fold_m(0.0)), (16, fold_m(0.0))],
    )

    # 5. fly_glide (44f / 1.83s) — Majestic thermal soar with gentle wingtip micro-feathering & hawk scan
    _build_clip(
        arm_obj,
        "fly_glide",
        44,
        [
            (1, _merge(_wings_sym(upper_flap=8, upper_sweep=6, upper_twist=-3, fore_flap=3, fore_sweep=4, hand_flap=-2, hand_sweep=6, tip_flap=6, tip_sweep=6), {"hips": {"loc": (0, 0, 0.0), "rot": (52, 0, -2)}, "spine": {"rot": (12, 0, 0)}, "neck": {"rot": (-48, 4, 2)}, "head": {"rot": (-16, 6, 3)}, "thigh_L": {"rot": (58, 0, 0)}, "thigh_R": {"rot": (58, 0, 0)}, "shin_L": {"rot": (-22, 0, 0)}, "shin_R": {"rot": (-22, 0, 0)}, "foot_L": {"rot": (28, 0, 0)}, "foot_R": {"rot": (28, 0, 0)}, "tail_01": {"rot": (-4, 0, -3)}})),
            (12, _merge(_wings_sym(upper_flap=11, upper_sweep=7, upper_twist=-2, fore_flap=4, fore_sweep=5, hand_flap=0, hand_sweep=7, tip_flap=9, tip_sweep=8), {"hips": {"loc": (0, 0, 0.005), "rot": (50, 0, 2)}, "spine": {"rot": (11, 0, 0)}, "neck": {"rot": (-46, -2, -2)}, "head": {"rot": (-13, -4, -3)}, "thigh_L": {"rot": (58, 0, 0)}, "thigh_R": {"rot": (58, 0, 0)}, "shin_L": {"rot": (-22, 0, 0)}, "shin_R": {"rot": (-22, 0, 0)}, "foot_L": {"rot": (28, 0, 0)}, "foot_R": {"rot": (28, 0, 0)}, "tail_01": {"rot": (-2, 0, 2)}})),
            (23, _merge(_wings_sym(upper_flap=13, upper_sweep=8, upper_twist=-1, fore_flap=6, fore_sweep=6, hand_flap=2, hand_sweep=8, tip_flap=12, tip_sweep=9), {"hips": {"loc": (0, 0, 0.009), "rot": (49, 0, 3)}, "spine": {"rot": (10, 0, 0)}, "neck": {"rot": (-45, -6, -3)}, "head": {"rot": (-14, -8, -4)}, "thigh_L": {"rot": (58, 0, 0)}, "thigh_R": {"rot": (58, 0, 0)}, "shin_L": {"rot": (-22, 0, 0)}, "shin_R": {"rot": (-22, 0, 0)}, "foot_L": {"rot": (28, 0, 0)}, "foot_R": {"rot": (28, 0, 0)}, "tail_01": {"rot": (0, 0, 4)}})),
            (34, _merge(_wings_sym(upper_flap=9, upper_sweep=7, upper_twist=-2, fore_flap=4, fore_sweep=5, hand_flap=-1, hand_sweep=7, tip_flap=8, tip_sweep=7), {"hips": {"loc": (0, 0, 0.004), "rot": (51, 0, 0)}, "spine": {"rot": (11, 0, 0)}, "neck": {"rot": (-47, 1, 0)}, "head": {"rot": (-15, 2, 1)}, "thigh_L": {"rot": (58, 0, 0)}, "thigh_R": {"rot": (58, 0, 0)}, "shin_L": {"rot": (-22, 0, 0)}, "shin_R": {"rot": (-22, 0, 0)}, "foot_L": {"rot": (28, 0, 0)}, "foot_R": {"rot": (28, 0, 0)}, "tail_01": {"rot": (-3, 0, 0)}})),
            (44, _merge(_wings_sym(upper_flap=8, upper_sweep=6, upper_twist=-3, fore_flap=3, fore_sweep=4, hand_flap=-2, hand_sweep=6, tip_flap=6, tip_sweep=6), {"hips": {"loc": (0, 0, 0.0), "rot": (52, 0, -2)}, "spine": {"rot": (12, 0, 0)}, "neck": {"rot": (-48, 4, 2)}, "head": {"rot": (-16, 6, 3)}, "thigh_L": {"rot": (58, 0, 0)}, "thigh_R": {"rot": (58, 0, 0)}, "shin_L": {"rot": (-22, 0, 0)}, "shin_R": {"rot": (-22, 0, 0)}, "foot_L": {"rot": (28, 0, 0)}, "foot_R": {"rot": (28, 0, 0)}, "tail_01": {"rot": (-4, 0, -3)}})),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, fold_m(0.0)), (44, fold_m(0.0))],
    )

    # 6. takeoff (20f / 0.83s) — Crouch anticipation -> smooth unfurl breakdown -> vault spread -> power downstroke!
    _build_clip(
        arm_obj,
        "takeoff",
        20,
        [
            (1, _merge(_folded_wings(0.95), {"hips": {"loc": (0, 0, 0.0), "rot": (4, 0, 0)}, "neck": {"rot": (-6, 0, 0)}})),
            (5, _merge(_folded_wings(0.78, droop=10), {"hips": {"loc": (0, 0, -0.024), "rot": (22, 0, 0)}, "spine": {"rot": (12, 0, 0)}, "thigh_L": {"rot": (-30, 0, 0)}, "thigh_R": {"rot": (-30, 0, 0)}, "shin_L": {"rot": (34, 0, 0)}, "shin_R": {"rot": (34, 0, 0)}, "neck": {"rot": (-22, 0, 0)}, "head": {"rot": (-8, 0, 0)}})),
            (8, _merge(_wings_sym(upper_flap=-4, upper_sweep=14, upper_twist=10, fore_flap=4, fore_sweep=-12, hand_flap=10, hand_sweep=56), {"hips": {"loc": (0, 0, 0.002), "rot": (26, 0, 0)}, "spine": {"rot": (13, 0, 0)}, "thigh_L": {"rot": (4, 0, 0)}, "thigh_R": {"rot": (4, 0, 0)}, "neck": {"rot": (-26, 0, 0)}, "head": {"rot": (-9, 0, 0)}})),
            (11, _merge(_wings_sym(upper_flap=42, upper_sweep=6, upper_twist=18, fore_flap=18, fore_sweep=4, hand_flap=-6, hand_sweep=10, tip_flap=-10), {"hips": {"loc": (0, 0, 0.022), "rot": (32, 0, 0)}, "spine": {"rot": (14, 0, 0)}, "thigh_L": {"rot": (28, 0, 0)}, "thigh_R": {"rot": (28, 0, 0)}, "neck": {"rot": (-30, 0, 0)}, "head": {"rot": (-10, 0, 0)}})),
            (16, _merge(_wings_sym(upper_flap=-34, upper_sweep=-10, upper_twist=-14, fore_flap=-16, hand_flap=-6, tip_flap=12), {"hips": {"loc": (0, 0, 0.038), "rot": (46, 0, 0)}, "spine": {"rot": (12, 0, 0)}, "thigh_L": {"rot": (50, 0, 0)}, "thigh_R": {"rot": (50, 0, 0)}, "shin_L": {"rot": (-18, 0, 0)}, "shin_R": {"rot": (-18, 0, 0)}, "neck": {"rot": (-40, 0, 0)}, "head": {"rot": (-14, 0, 0)}})),
            (20, _merge(_wings_sym(upper_flap=26, upper_sweep=8, upper_twist=12, fore_flap=14, hand_flap=-12, hand_sweep=12, tip_flap=-16), {"hips": {"loc": (0, 0, 0.010), "rot": (50, 0, 0)}, "spine": {"rot": (14, 0, 0)}, "thigh_L": {"rot": (54, 0, 0)}, "thigh_R": {"rot": (54, 0, 0)}, "neck": {"rot": (-46, 0, 0)}, "head": {"rot": (-15, 0, 0)}})),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, fold_m(1.0)), (11, fold_m(0.0)), (20, fold_m(0.0))],
    )

    # 7. land (20f / 0.83s) — Falcon air-brake wing flare, reaching talons, cushioned touch & damped tuck!
    _build_clip(
        arm_obj,
        "land",
        20,
        [
            (1, _merge(_wings_sym(upper_flap=28, upper_sweep=-18, upper_twist=24, fore_flap=12, fore_sweep=-10, hand_flap=6, hand_sweep=-6), {"hips": {"loc": (0, 0, 0.026), "rot": (18, 0, 0)}, "spine": {"rot": (-6, 0, 0)}, "neck": {"rot": (-10, 0, 0)}, "head": {"rot": (6, 0, 0)}, "thigh_L": {"rot": (-34, 0, 0)}, "thigh_R": {"rot": (-34, 0, 0)}, "shin_L": {"rot": (14, 0, 0)}, "shin_R": {"rot": (14, 0, 0)}, "foot_L": {"rot": (-16, 0, 0)}, "foot_R": {"rot": (-16, 0, 0)}})),
            (7, _merge(_wings_sym(upper_flap=44, upper_sweep=-8, upper_twist=18, fore_flap=14, hand_flap=10, hand_sweep=14), {"hips": {"loc": (0, 0, -0.016), "rot": (8, 0, 0)}, "spine": {"rot": (6, 0, 0)}, "neck": {"rot": (-6, 0, 0)}, "thigh_L": {"rot": (-22, 0, 0)}, "thigh_R": {"rot": (-22, 0, 0)}, "shin_L": {"rot": (26, 0, 0)}, "shin_R": {"rot": (26, 0, 0)}, "foot_L": {"rot": (0, 0, 0)}, "foot_R": {"rot": (0, 0, 0)}})),
            (12, _merge(_folded_wings(0.68, droop=12), {"hips": {"loc": (0, 0, -0.008), "rot": (5, 0, 0)}, "spine": {"rot": (5, 0, 0)}, "thigh_L": {"rot": (-10, 0, 0)}, "thigh_R": {"rot": (-10, 0, 0)}, "shin_L": {"rot": (10, 0, 0)}, "shin_R": {"rot": (10, 0, 0)}})),
            (16, _merge(_folded_wings(0.98, droop=-2), {"hips": {"loc": (0, 0, 0.003), "rot": (1, 0, 0)}, "spine": {"rot": (2, 0, 0)}, "neck": {"rot": (-3, 0, 0)}, "head": {"rot": (2, 0, 0)}})),
            (20, _merge(_folded_wings(0.96), {"hips": {"loc": (0, 0, 0.0), "rot": (2, 0, 0)}, "spine": {"rot": (3, 0, 0)}, "neck": {"rot": (-5, 0, 0)}, "head": {"rot": (3, 0, 0)}})),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, fold_m(0.0)), (8, fold_m(0.15)), (14, fold_m(0.9)), (20, fold_m(1.0))],
    )

    # 8. hand_perch (64f / 2.67s) — Alert hawk-like falconry perch on palm! Clean folded V-wings, gripping talons, lively glances!
    _build_clip(
        arm_obj,
        "hand_perch",
        64,
        [
            (1, _merge(_folded_wings(0.97), {"hips": {"loc": (0, 0, 0.0), "rot": (2, 0, 0)}, "spine": {"rot": (3, 0, 0)}, "neck": {"rot": (-6, 0, 0)}, "head": {"rot": (4, 0, 0)}, "foot_L": {"rot": (8, 0, 0)}, "foot_R": {"rot": (8, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (15, _merge(_folded_wings(0.93, droop=4, sway=2), {"hips": {"loc": (0, 0, 0.003), "rot": (4, 0, 2)}, "spine": {"rot": (5, 0, -2)}, "neck": {"rot": (-4, 8, 5)}, "head": {"rot": (2, 13, 9)}, "foot_L": {"rot": (8, 0, 0)}, "foot_R": {"rot": (8, 0, 0)}, "tail_01": {"rot": (3, 0, 4)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (27, _merge(_folded_wings(0.88, droop=10, sway=-2), {"hips": {"loc": (0, 0, 0.005), "rot": (1, 0, -3)}, "spine": {"rot": (2, 0, 3)}, "neck": {"rot": (-7, -4, -3)}, "head": {"rot": (4, -6, -4)}, "foot_L": {"rot": (10, 0, 0)}, "foot_R": {"rot": (10, 0, 0)}, "tail_01": {"rot": (-2, 0, -3)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (32, _merge(_folded_wings(0.96), {"eyelid_L": {"rot": (66, 0, 0)}, "eyelid_R": {"rot": (66, 0, 0)}, "head": {"rot": (4, -4, 0)}, "foot_L": {"rot": (8, 0, 0)}, "foot_R": {"rot": (8, 0, 0)}})),
            (35, _merge(_folded_wings(0.97), {"eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "head": {"rot": (4, -1, 0)}, "foot_L": {"rot": (8, 0, 0)}, "foot_R": {"rot": (8, 0, 0)}})),
            (49, _merge(_folded_wings(0.94, droop=2), {"hips": {"loc": (0, 0, 0.002), "rot": (3, 0, 0)}, "spine": {"rot": (4, 0, 0)}, "neck": {"rot": (-5, -8, -4)}, "head": {"rot": (1, -12, -7)}, "foot_L": {"rot": (8, 0, 0)}, "foot_R": {"rot": (8, 0, 0)}, "tail_01": {"rot": (2, 0, -4)}})),
            (64, _merge(_folded_wings(0.97), {"hips": {"loc": (0, 0, 0.0), "rot": (2, 0, 0)}, "spine": {"rot": (3, 0, 0)}, "neck": {"rot": (-6, 0, 0)}, "head": {"rot": (4, 0, 0)}, "foot_L": {"rot": (8, 0, 0)}, "foot_R": {"rot": (8, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, fold_m(1.0)), (32, fold_m(1.0)), (64, fold_m(1.0))],
    )

    # 9. happy_hop (22f / 0.92s) — Anticipation dip -> smooth unfurl -> joyous flutter-hop -> damped fold!
    _build_clip(
        arm_obj,
        "happy_hop",
        22,
        [
            (1, _merge(_folded_wings(0.96), {"hips": {"loc": (0, 0, 0.0)}})),
            (4, _merge(_folded_wings(0.88, droop=8), {"hips": {"loc": (0, 0, -0.022), "rot": (14, 0, 0)}, "thigh_L": {"rot": (-24, 0, 0)}, "thigh_R": {"rot": (-24, 0, 0)}, "shin_L": {"rot": (28, 0, 0)}, "shin_R": {"rot": (28, 0, 0)}})),
            (6, _merge(_wings_sym(upper_flap=-8, upper_sweep=18, upper_twist=5, fore_flap=-2, fore_sweep=-18, hand_flap=10, hand_sweep=64), {"hips": {"loc": (0, 0, 0.018), "rot": (2, 0, 0)}, "neck": {"rot": (-8, 0, 0)}, "head": {"rot": (-4, 0, 0)}, "jaw": {"rot": (12, 0, 0)}})),
            (8, _merge(_wings_sym(upper_flap=36, upper_sweep=10, fore_flap=12, hand_sweep=18), {"hips": {"loc": (0, 0, 0.056), "rot": (-10, 0, 0)}, "neck": {"rot": (-14, 0, 0)}, "head": {"rot": (-8, 0, 0)}, "jaw": {"rot": (26, 0, 0)}})),
            (13, _merge(_wings_sym(upper_flap=-18, upper_sweep=16, fore_flap=-8, hand_sweep=30), {"hips": {"loc": (0, 0, 0.026), "rot": (4, 0, 0)}, "jaw": {"rot": (10, 0, 0)}})),
            (15, _merge(_wings_sym(upper_flap=-34, upper_sweep=22, upper_twist=4, fore_flap=-14, fore_sweep=-24, hand_flap=14, hand_sweep=76), {"hips": {"loc": (0, 0, 0.004), "rot": (6, 0, 0)}, "jaw": {"rot": (4, 0, 0)}})),
            (17, _merge(_folded_wings(0.86, droop=10), {"hips": {"loc": (0, 0, -0.010), "rot": (8, 0, 0)}, "jaw": {"rot": (0, 0, 0)}})),
            (22, _merge(_folded_wings(0.96), {"hips": {"loc": (0, 0, 0.0), "rot": (2, 0, 0)}})),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, fold_m(1.0)), (7, fold_m(0.0)), (16, fold_m(0.8)), (22, fold_m(1.0))],
    )

    # 10. hatch_pop (38f / 1.58s) — Unfurling out of the egg shell & proudly stretching brand-new wings!
    _build_clip(
        arm_obj,
        "hatch_pop",
        38,
        [
            (1, _merge(_folded_wings(1.02), {"hips": {"loc": (0, 0, -0.044), "rot": (24, 0, 0)}, "neck": {"rot": (26, 0, 0)}, "head": {"rot": (18, 0, 0)}, "eyelid_L": {"rot": (66, 0, 0)}, "eyelid_R": {"rot": (66, 0, 0)}})),
            (11, _merge(_wings_sym(upper_flap=30, upper_sweep=8, fore_flap=14, hand_sweep=22), {"hips": {"loc": (0, 0, 0.032), "rot": (-8, 0, 0)}, "neck": {"rot": (-14, 0, 0)}, "head": {"rot": (-10, 0, 0)}, "jaw": {"rot": (28, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (22, _merge(_wings_sym(upper_flap=12, upper_sweep=6, fore_flap=4, hand_sweep=14), {"hips": {"loc": (0, 0, 0.004)}, "neck": {"rot": (-6, 12, 8)}, "head": {"rot": (2, 16, 14)}, "jaw": {"rot": (0, 0, 0)}})),
            (30, _merge(_folded_wings(0.86, droop=6), {"hips": {"loc": (0, 0, -0.004)}, "neck": {"rot": (-5, -6, -4)}, "head": {"rot": (2, -8, -6)}})),
            (38, _merge(_folded_wings(0.96), {"hips": {"loc": (0, 0, 0.0)}, "neck": {"rot": (-5, 0, 0)}, "head": {"rot": (3, 0, 0)}})),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"wing_fold_drape": 1.0, "blink_crescent": 0.8}), (10, fold_m(0.0)), (32, fold_m(0.9)), (38, fold_m(1.0))],
    )

    # 11. pet_purr (36f / 1.50s) — Blissful FULLY closed eyes + warm cheek crescent lean into hand!
    _build_clip(
        arm_obj,
        "pet_purr",
        36,
        [
            (1, _merge(_folded_wings(0.94, droop=-3), {"hips": {"loc": (0, 0, -0.008)}, "spine": {"rot": (-6, 0, 0)}, "neck": {"rot": (-10, 0, 4)}, "head": {"rot": (-10, 4, 9)}, "eyelid_L": {"rot": (68, 0, 0)}, "eyelid_R": {"rot": (68, 0, 0)}})),
            (18, _merge(_folded_wings(0.92, droop=-6), {"hips": {"loc": (0, 0, -0.012)}, "spine": {"rot": (-8, 0, 0)}, "neck": {"rot": (-12, 0, -4)}, "head": {"rot": (-14, -4, -9)}, "eyelid_L": {"rot": (70, 0, 0)}, "eyelid_R": {"rot": (70, 0, 0)}})),
            (36, _merge(_folded_wings(0.94, droop=-3), {"hips": {"loc": (0, 0, -0.008)}, "spine": {"rot": (-6, 0, 0)}, "neck": {"rot": (-10, 0, 4)}, "head": {"rot": (-10, 4, 9)}, "eyelid_L": {"rot": (68, 0, 0)}, "eyelid_R": {"rot": (68, 0, 0)}})),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"wing_fold_drape": 1.0, "blink_crescent": 1.0}),
            (18, {"wing_fold_drape": 1.0, "blink_crescent": 1.0}),
            (36, {"wing_fold_drape": 1.0, "blink_crescent": 1.0}),
        ],
    )

    # 12. tickle_squirm (24f / 1.00s) — Playful wing-ruffle giggle wiggle!
    _build_clip(
        arm_obj,
        "tickle_squirm",
        24,
        [
            (1, _merge(_folded_wings(0.84, droop=12), {"hips": {"rot": (0, 10, 8)}, "spine": {"rot": (0, -6, 4)}, "head": {"rot": (4, -10, 10)}, "jaw": {"rot": (16, 0, 0)}, "eyelid_L": {"rot": (66, 0, 0)}, "eyelid_R": {"rot": (66, 0, 0)}})),
            (8, _merge(_folded_wings(0.78, droop=20), {"hips": {"rot": (0, -10, -8)}, "spine": {"rot": (0, 6, -4)}, "head": {"rot": (6, 10, -10)}, "jaw": {"rot": (22, 0, 0)}, "eyelid_L": {"rot": (68, 0, 0)}, "eyelid_R": {"rot": (68, 0, 0)}})),
            (16, _merge(_folded_wings(0.84, droop=12), {"hips": {"rot": (0, 10, 8)}, "spine": {"rot": (0, -6, 4)}, "head": {"rot": (4, -10, 10)}, "jaw": {"rot": (14, 0, 0)}, "eyelid_L": {"rot": (66, 0, 0)}, "eyelid_R": {"rot": (66, 0, 0)}})),
            (24, _merge(_folded_wings(0.84, droop=12), {"hips": {"rot": (0, 10, 8)}, "spine": {"rot": (0, -6, 4)}, "head": {"rot": (4, -10, 10)}, "jaw": {"rot": (16, 0, 0)}, "eyelid_L": {"rot": (66, 0, 0)}, "eyelid_R": {"rot": (66, 0, 0)}})),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"wing_fold_drape": 0.75, "blink_crescent": 0.6}), (24, {"wing_fold_drape": 0.75, "blink_crescent": 0.6})],
    )

    # 13. eat_chomp (48f / 2.00s) — 3 snappy raptor beak-snaps at f8/f19/f31, skyward bird gulp toss at f35 & satisfied settle!
    _build_clip(
        arm_obj,
        "eat_chomp",
        48,
        [
            (1, _merge(_folded_wings(0.95), {"neck": {"rot": (6, 0, 0)}, "head": {"rot": (4, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            # Bite #1 wide beak snap (f5 -> f8) + nibble bob (f12)
            (5, _merge(_folded_wings(0.86, droop=7), {"neck": {"rot": (18, 0, 0)}, "head": {"rot": (12, 0, 0)}, "jaw": {"rot": (38, 0, 0)}})),
            (8, _merge(_folded_wings(0.92), {"neck": {"rot": (14, 0, 0)}, "head": {"rot": (8, 0, -4)}, "jaw": {"rot": (0, 0, 0)}})),
            (12, _merge(_folded_wings(0.94), {"neck": {"rot": (4, 0, 0)}, "head": {"rot": (-2, 0, 5)}, "jaw": {"rot": (8, 0, 0)}})),
            # Bite #2 beak snap (f16 -> f19) + pleased head-tilt chew (f24)
            (16, _merge(_folded_wings(0.88, droop=6), {"neck": {"rot": (15, 0, 0)}, "head": {"rot": (10, 0, 4)}, "jaw": {"rot": (34, 0, 0)}})),
            (19, _merge(_folded_wings(0.93), {"neck": {"rot": (11, 0, 0)}, "head": {"rot": (6, 0, -5)}, "jaw": {"rot": (0, 0, 0)}})),
            (24, _merge(_folded_wings(0.95), {"neck": {"rot": (2, 0, 0)}, "head": {"rot": (-4, 0, 5)}, "jaw": {"rot": (7, 0, 0)}})),
            # Bite #3 final snap (f28 -> f31) -> dramatic skyward raptor gulp toss (f35)!
            (28, _merge(_folded_wings(0.87, droop=6), {"neck": {"rot": (14, 0, 0)}, "head": {"rot": (9, 0, -3)}, "jaw": {"rot": (32, 0, 0)}})),
            (31, _merge(_folded_wings(0.92), {"neck": {"rot": (8, 0, 0)}, "head": {"rot": (4, 0, 0)}, "jaw": {"rot": (0, 0, 0)}})),
            (35, _merge(_folded_wings(0.89, droop=-4), {"neck": {"rot": (-20, 0, 0)}, "head": {"rot": (-22, 0, 0)}, "jaw": {"rot": (4, 0, 0)}, "eyelid_L": {"rot": (36, 0, 0)}, "eyelid_R": {"rot": (36, 0, 0)}})),
            # Happy blinking wing-ruffle settle (f41 -> f48)
            (41, _merge(_folded_wings(0.96), {"neck": {"rot": (-4, 0, 0)}, "head": {"rot": (4, 0, 6)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (68, 0, 0)}, "eyelid_R": {"rot": (68, 0, 0)}})),
            (48, _merge(_folded_wings(0.96), {"neck": {"rot": (-5, 0, 0)}, "head": {"rot": (3, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {**fold_m(1.0), "happy_smile": 0.25, "puff_cheeks": 0.0}),
            (8, {**fold_m(1.0), "happy_smile": 0.50, "puff_cheeks": 0.55}),
            (13, {**fold_m(1.0), "happy_smile": 0.60, "puff_cheeks": 0.72}),
            (19, {**fold_m(1.0), "happy_smile": 0.65, "puff_cheeks": 0.62}),
            (25, {**fold_m(1.0), "happy_smile": 0.72, "puff_cheeks": 0.78}),
            (31, {**fold_m(1.0), "happy_smile": 0.80, "puff_cheeks": 0.65}),
            (35, {**fold_m(1.0), "happy_smile": 0.90, "puff_cheeks": 0.0, "blink_crescent": 0.40}),
            (41, {**fold_m(1.0), "happy_smile": 0.95, "puff_cheeks": 0.0, "blink_crescent": 0.88}),
            (48, {**fold_m(1.0), "happy_smile": 0.25, "puff_cheeks": 0.0, "blink_crescent": 0.0}),
        ],
    )

    # 14. sneeze_puff (36f / 1.50s) — Freeze -> inhale wing-flare -> snappy ACHOO recoil -> smooth fold & head shake!
    _build_clip(
        arm_obj,
        "sneeze_puff",
        36,
        [
            (1, _merge(_folded_wings(0.96), {"head": {"rot": (3, 0, 0)}})),
            (7, _merge(_wings_sym(upper_flap=-14, upper_sweep=22, upper_twist=5, fore_flap=-6, fore_sweep=-22, hand_flap=12, hand_sweep=72), {"hips": {"loc": (0, 0, 0.004), "rot": (-4, 0, 0)}, "neck": {"rot": (-10, 0, 0)}, "head": {"rot": (-10, 0, 0)}, "jaw": {"rot": (8, 0, 0)}})),
            (13, _merge(_wings_sym(upper_flap=26, upper_sweep=16, fore_flap=10, hand_sweep=38), {"hips": {"loc": (0, 0, 0.010), "rot": (-10, 0, 0)}, "neck": {"rot": (-22, 0, 0)}, "head": {"rot": (-24, 0, 0)}, "jaw": {"rot": (22, 0, 0)}})),
            (18, _merge(_wings_sym(upper_flap=-10, upper_sweep=20, fore_flap=-4, hand_sweep=42), {"hips": {"loc": (0, 0.026, 0.022), "rot": (24, 0, 0)}, "neck": {"rot": (32, 0, 0)}, "head": {"rot": (26, 0, 0)}, "jaw": {"rot": (38, 0, 0)}, "eyelid_L": {"rot": (68, 0, 0)}, "eyelid_R": {"rot": (68, 0, 0)}})),
            (22, _merge(_wings_sym(upper_flap=-34, upper_sweep=24, upper_twist=5, fore_flap=-12, fore_sweep=-26, hand_flap=14, hand_sweep=84), {"hips": {"loc": (0, 0.015, 0.008), "rot": (10, 0, 0)}, "neck": {"rot": (12, 8, 0)}, "head": {"rot": (10, -8, 5)}, "jaw": {"rot": (12, 0, 0)}, "eyelid_L": {"rot": (28, 0, 0)}, "eyelid_R": {"rot": (28, 0, 0)}})),
            (25, _merge(_folded_wings(0.90), {"hips": {"loc": (0, 0.008, 0.0)}, "neck": {"rot": (0, 14, 0)}, "head": {"rot": (2, -16, 10)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (30, _merge(_folded_wings(0.94), {"hips": {"loc": (0, 0.002, 0.0)}, "neck": {"rot": (-2, -10, 0)}, "head": {"rot": (3, 12, -8)}})),
            (36, _merge(_folded_wings(0.96), {"hips": {"loc": (0, 0, 0.0)}, "neck": {"rot": (-5, 0, 0)}, "head": {"rot": (3, 0, 0)}})),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"wing_fold_drape": 1.0, "puff_cheeks": 0.0}),
            (13, {"wing_fold_drape": 0.1, "puff_cheeks": 0.95}),
            (18, {"wing_fold_drape": 0.2, "puff_cheeks": 0.0, "blink_crescent": 0.9}),
            (26, {"wing_fold_drape": 0.9, "happy_smile": 0.35}),
            (36, {"wing_fold_drape": 1.0, "happy_smile": 0.25}),
        ],
    )

    # 15. stalk_crouch (24f / 1.00s) — Low predatory crouch with subtle tail anticipation sway
    _build_clip(
        arm_obj,
        "stalk_crouch",
        24,
        [
            (1, _merge(_folded_wings(0.84, droop=12), {"hips": {"loc": (0, 0, 0.012), "rot": (20, 0, 4)}, "spine": {"rot": (15, 0, -3)}, "neck": {"rot": (-24, 0, 0)}, "head": {"rot": (-12, 0, -2)}, "thigh_L": {"rot": (-28, 0, 0)}, "thigh_R": {"rot": (-28, 0, 0)}, "shin_L": {"rot": (30, 0, 0)}, "shin_R": {"rot": (30, 0, 0)}, "tail_01": {"rot": (6, 0, -8)}, "tail_02": {"rot": (8, 0, -14)}})),
            (12, _merge(_folded_wings(0.82, droop=14), {"hips": {"loc": (0, 0, 0.010), "rot": (22, 0, -4)}, "spine": {"rot": (15, 0, 3)}, "neck": {"rot": (-26, 0, 0)}, "head": {"rot": (-12, 0, 2)}, "thigh_L": {"rot": (-30, 0, 0)}, "thigh_R": {"rot": (-30, 0, 0)}, "shin_L": {"rot": (32, 0, 0)}, "shin_R": {"rot": (32, 0, 0)}, "tail_01": {"rot": (6, 0, 8)}, "tail_02": {"rot": (8, 0, 14)}})),
            (24, _merge(_folded_wings(0.84, droop=12), {"hips": {"loc": (0, 0, 0.012), "rot": (20, 0, 4)}, "spine": {"rot": (15, 0, -3)}, "neck": {"rot": (-24, 0, 0)}, "head": {"rot": (-12, 0, -2)}, "thigh_L": {"rot": (-28, 0, 0)}, "thigh_R": {"rot": (-28, 0, 0)}, "shin_L": {"rot": (30, 0, 0)}, "shin_R": {"rot": (30, 0, 0)}, "tail_01": {"rot": (6, 0, -8)}, "tail_02": {"rot": (8, 0, -14)}})),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"wing_fold_drape": 0.85, "brow_fierce": 0.8}),
            (24, {"wing_fold_drape": 0.85, "brow_fierce": 0.8}),
        ],
    )

    # 16. pounce (22f / 0.92s) — Wing-assisted swooping strike!
    _build_clip(
        arm_obj,
        "pounce",
        22,
        [
            (1, _merge(_folded_wings(0.86), {"hips": {"loc": (0, 0, -0.022), "rot": (22, 0, 0)}})),
            (7, _merge(_wings_sym(upper_flap=24, upper_sweep=6, fore_flap=10, hand_sweep=16), {"hips": {"loc": (0, -0.022, 0.044), "rot": (12, 0, 0)}, "neck": {"rot": (-18, 0, 0)}, "jaw": {"rot": (28, 0, 0)}})),
            (15, _merge(_folded_wings(0.88, droop=8), {"hips": {"loc": (0, 0, -0.010), "rot": (12, 0, 0)}, "jaw": {"rot": (0, 0, 0)}})),
            (22, _merge(_folded_wings(0.96), {"hips": {"loc": (0, 0, 0.0), "rot": (2, 0, 0)}})),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"wing_fold_drape": 0.85, "brow_fierce": 1.0}), (7, {"wing_fold_drape": 0.0, "brow_fierce": 1.0}), (22, fold_m(1.0))],
    )

    # 17. sleep_loop (72f / 3.00s) — Cozy roosting sleep with fully closed eyes & slow breathing
    _build_clip(
        arm_obj,
        "sleep_loop",
        72,
        [
            (1, _merge(_folded_wings(1.00), {"hips": {"loc": (0, 0, -0.030), "rot": (18, 0, 0)}, "spine": {"rot": (10, 0, 0)}, "neck": {"rot": (18, 16, 0)}, "head": {"rot": (22, 18, 10)}, "thigh_L": {"rot": (-34, 0, 0)}, "thigh_R": {"rot": (-34, 0, 0)}, "shin_L": {"rot": (38, 0, 0)}, "shin_R": {"rot": (38, 0, 0)}, "eyelid_L": {"rot": (70, 0, 0)}, "eyelid_R": {"rot": (70, 0, 0)}})),
            (36, _merge(_folded_wings(0.98, droop=2), {"hips": {"loc": (0, 0, -0.026), "rot": (16, 0, 0)}, "spine": {"rot": (8, 0, 0)}, "neck": {"rot": (16, 16, 0)}, "head": {"rot": (20, 18, 10)}, "thigh_L": {"rot": (-34, 0, 0)}, "thigh_R": {"rot": (-34, 0, 0)}, "shin_L": {"rot": (38, 0, 0)}, "shin_R": {"rot": (38, 0, 0)}, "eyelid_L": {"rot": (70, 0, 0)}, "eyelid_R": {"rot": (70, 0, 0)}})),
            (72, _merge(_folded_wings(1.00), {"hips": {"loc": (0, 0, -0.030), "rot": (18, 0, 0)}, "spine": {"rot": (10, 0, 0)}, "neck": {"rot": (18, 16, 0)}, "head": {"rot": (22, 18, 10)}, "thigh_L": {"rot": (-34, 0, 0)}, "thigh_R": {"rot": (-34, 0, 0)}, "shin_L": {"rot": (38, 0, 0)}, "shin_R": {"rot": (38, 0, 0)}, "eyelid_L": {"rot": (70, 0, 0)}, "eyelid_R": {"rot": (70, 0, 0)}})),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"wing_fold_drape": 1.0, "blink_crescent": 0.9}),
            (72, {"wing_fold_drape": 1.0, "blink_crescent": 0.9}),
        ],
    )

    # 18. jump_up (18f / 0.75s)
    _build_clip(
        arm_obj,
        "jump_up",
        18,
        [
            (1, _merge(_folded_wings(0.92), {"hips": {"loc": (0, 0, -0.022)}})),
            (4, _merge(_wings_sym(upper_flap=-10, upper_sweep=18, upper_twist=5, fore_flap=-2, fore_sweep=-18, hand_flap=10, hand_sweep=64), {"hips": {"loc": (0, 0, 0.004), "rot": (-4, 0, 0)}, "thigh_L": {"rot": (10, 0, 0)}, "thigh_R": {"rot": (10, 0, 0)}})),
            (7, _merge(_wings_sym(upper_flap=36, upper_sweep=8, fore_flap=14, hand_sweep=14), {"hips": {"loc": (0, 0, 0.026), "rot": (-10, 0, 0)}, "thigh_L": {"rot": (34, 0, 0)}, "thigh_R": {"rot": (34, 0, 0)}})),
            (13, _merge(_wings_sym(upper_flap=-28, upper_sweep=-4, fore_flap=-12, hand_sweep=12), {"hips": {"loc": (0, 0, 0.018), "rot": (8, 0, 0)}, "thigh_L": {"rot": (-18, 0, 0)}, "thigh_R": {"rot": (-18, 0, 0)}})),
            (16, _merge(_wings_sym(upper_flap=-40, upper_sweep=22, upper_twist=5, fore_flap=-16, fore_sweep=-28, hand_flap=16, hand_sweep=84), {"hips": {"loc": (0, 0, 0.005), "rot": (3, 0, 0)}})),
            (18, _merge(_folded_wings(0.96), {"hips": {"loc": (0, 0, 0.0)}})),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, fold_m(0.9)), (7, fold_m(0.0)), (18, fold_m(1.0))],
    )

    # 19. jump_down (16f / 0.67s)
    _build_clip(
        arm_obj,
        "jump_down",
        16,
        [
            (1, _merge(_wings_sym(upper_flap=30, upper_sweep=-6, upper_twist=18, fore_flap=10, hand_sweep=8), {"hips": {"loc": (0, 0, 0.016), "rot": (12, 0, 0)}, "thigh_L": {"rot": (-24, 0, 0)}, "thigh_R": {"rot": (-24, 0, 0)}})),
            (10, _merge(_wings_sym(upper_flap=38, upper_sweep=10, fore_flap=8, hand_sweep=26), {"hips": {"loc": (0, 0, -0.012), "rot": (6, 0, 0)}})),
            (13, _merge(_wings_sym(upper_flap=-16, upper_sweep=20, upper_twist=5, fore_flap=-8, fore_sweep=-22, hand_flap=12, hand_sweep=76), {"hips": {"loc": (0, 0, -0.005), "rot": (3, 0, 0)}})),
            (16, _merge(_folded_wings(0.96), {"hips": {"loc": (0, 0, 0.0)}})),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, fold_m(0.0)), (16, fold_m(1.0))],
    )

    # 20. trick_rawr (32f / 1.33s) — Crouch anticipation -> smooth unfurl -> dramatic full wingspan flare & proud shriek -> settle!
    _build_clip(
        arm_obj,
        "trick_rawr",
        32,
        [
            (1, _merge(_folded_wings(0.96), {"hips": {"loc": (0, 0, 0.0)}, "jaw": {"rot": (0, 0, 0)}})),
            (5, _merge(_folded_wings(0.86, droop=8), {"hips": {"loc": (0, 0, -0.014), "rot": (10, 0, 0)}, "neck": {"rot": (8, 0, 0)}, "head": {"rot": (6, 0, 0)}, "jaw": {"rot": (4, 0, 0)}})),
            (8, _merge(_wings_sym(upper_flap=-10, upper_sweep=14, upper_twist=10, fore_flap=2, fore_sweep=-16, hand_flap=10, hand_sweep=58), {"hips": {"loc": (0, 0, 0.002), "rot": (-2, 0, 0)}, "spine": {"rot": (-4, 0, 0)}, "neck": {"rot": (-6, 0, 0)}, "head": {"rot": (-4, 0, 0)}, "jaw": {"rot": (22, 0, 0)}})),
            (11, _merge(_wings_sym(upper_flap=26, upper_sweep=-10, upper_twist=18, fore_flap=14, hand_flap=6, hand_sweep=6), {"hips": {"loc": (0, 0, 0.016), "rot": (-14, 0, 0)}, "spine": {"rot": (-10, 0, 0)}, "neck": {"rot": (-16, 0, 0)}, "head": {"rot": (-14, 0, 0)}, "jaw": {"rot": (40, 0, 0)}})),
            (17, _merge(_wings_sym(upper_flap=34, upper_sweep=-14, upper_twist=22, fore_flap=16, hand_flap=10, hand_sweep=2), {"hips": {"loc": (0, 0, 0.020), "rot": (-18, 0, 0)}, "spine": {"rot": (-12, 0, 0)}, "neck": {"rot": (-20, 0, 0)}, "head": {"rot": (-18, 0, 0)}, "jaw": {"rot": (44, 0, 0)}})),
            (24, _merge(_wings_sym(upper_flap=12, upper_sweep=8, fore_flap=4, hand_sweep=28), {"hips": {"loc": (0, 0, 0.005), "rot": (-4, 0, 0)}, "jaw": {"rot": (10, 0, 0)}})),
            (28, _merge(_wings_sym(upper_flap=-26, upper_sweep=22, upper_twist=5, fore_flap=-12, fore_sweep=-24, hand_flap=14, hand_sweep=78), {"hips": {"loc": (0, 0, 0.002), "rot": (-1, 0, 0)}, "neck": {"rot": (-4, 0, 0)}, "head": {"rot": (2, 0, 0)}, "jaw": {"rot": (3, 0, 0)}})),
            (32, _merge(_folded_wings(0.96), {"hips": {"loc": (0, 0, 0.0)}, "neck": {"rot": (-5, 0, 0)}, "head": {"rot": (3, 0, 0)}, "jaw": {"rot": (0, 0, 0)}})),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"wing_fold_drape": 1.0, "brow_fierce": 0.0}),
            (10, {"wing_fold_drape": 0.0, "brow_fierce": 1.0}),
            (18, {"wing_fold_drape": 0.0, "brow_fierce": 1.0}),
            (28, {"wing_fold_drape": 0.9, "brow_fierce": 0.2}),
            (32, {"wing_fold_drape": 1.0, "brow_fierce": 0.0}),
        ],
    )

    # 21. trick_spin (27f / 1.12s) — Joyful upright 360-degree wing-flourish pirouette on vertical root local +Y!
    _build_clip(
        arm_obj,
        "trick_spin",
        27,
        [
            (1, _merge(_folded_wings(0.96), {"root": {"rot": (0, 0, 0)}})),
            (4, _merge(_wings_sym(upper_flap=-16, upper_sweep=18, upper_twist=4, fore_flap=-4, fore_sweep=-16, hand_flap=10, hand_sweep=64), {"root": {"rot": (0, 32, 0)}, "hips": {"loc": (0, 0, 0.012)}})),
            (8, _merge(_wings_sym(upper_flap=22, upper_sweep=10, fore_flap=8, hand_sweep=16), {"root": {"rot": (0, 102, 0)}, "hips": {"loc": (0, 0, 0.034)}})),
            (14, _merge(_wings_sym(upper_flap=28, upper_sweep=6, fore_flap=10, hand_sweep=12), {"root": {"rot": (0, 185, 0)}, "hips": {"loc": (0, 0, 0.044)}})),
            (20, _merge(_wings_sym(upper_flap=16, upper_sweep=14, fore_flap=4, hand_sweep=24), {"root": {"rot": (0, 275, 0)}, "hips": {"loc": (0, 0, 0.022)}})),
            (24, _merge(_wings_sym(upper_flap=-24, upper_sweep=22, upper_twist=4, fore_flap=-10, fore_sweep=-22, hand_flap=14, hand_sweep=76), {"root": {"rot": (0, 336, 0)}, "hips": {"loc": (0, 0, 0.006)}})),
            (27, _merge(_folded_wings(0.96), {"root": {"rot": (0, 360, 0)}, "hips": {"loc": (0, 0, 0.0)}})),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.3}), (8, {"happy_smile": 0.9}), (20, {"happy_smile": 0.8}), (27, {"happy_smile": 0.3})],
    )

    # 22. trick_highfive (29f / 1.21s) — Proudly lifts right wing-wrist for a high-five!
    _build_clip(
        arm_obj,
        "trick_highfive",
        29,
        [
            (1, _merge(_folded_wings(0.96), {"hips": {"rot": (0, 0, 0)}})),
            (10, _merge(_folded_wings(0.96), {
                "hips": {"rot": (-8, 0, -6)},
                "wing_upper_R": {"rot": (38, 12, 14)},
                "wing_forearm_R": {"rot": (16, -8, -10)},
                "wing_hand_R": {"rot": (10, 0, -104)},
                "head": {"rot": (-6, -8, -6)},
                "jaw": {"rot": (14, 0, 0)},
            })),
            (19, _merge(_folded_wings(0.96), {
                "hips": {"rot": (-8, 0, -6)},
                "wing_upper_R": {"rot": (44, 14, 10)},
                "wing_forearm_R": {"rot": (18, -8, -14)},
                "wing_hand_R": {"rot": (12, 0, -106)},
                "head": {"rot": (-6, -8, -6)},
                "jaw": {"rot": (18, 0, 0)},
            })),
            (29, _merge(_folded_wings(0.96), {"hips": {"rot": (0, 0, 0)}, "head": {"rot": (3, 0, 0)}, "jaw": {"rot": (0, 0, 0)}})),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"wing_fold_drape": 1.0, "happy_smile": 0.3}), (10, {"wing_fold_drape": 0.5, "happy_smile": 0.95}), (29, {"wing_fold_drape": 1.0, "happy_smile": 0.3})],
    )

    # 23. curious_tilt (32f / 1.33s) — Sharp hawk-like head tilt + crisp blink!
    _build_clip(
        arm_obj,
        "curious_tilt",
        32,
        [
            (1, _merge(_folded_wings(0.96), {"neck": {"rot": (-5, 0, 0)}, "head": {"rot": (3, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (8, _merge(_folded_wings(0.94), {"neck": {"rot": (-6, 10, 14)}, "head": {"rot": (4, 14, 24)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (13, _merge(_folded_wings(0.94), {"neck": {"rot": (-6, 10, 14)}, "head": {"rot": (4, 14, 24)}, "eyelid_L": {"rot": (66, 0, 0)}, "eyelid_R": {"rot": (66, 0, 0)}})),
            (16, _merge(_folded_wings(0.94), {"neck": {"rot": (-6, 10, 14)}, "head": {"rot": (4, 14, 24)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (24, _merge(_folded_wings(0.94), {"neck": {"rot": (-6, -12, -14)}, "head": {"rot": (4, -14, -22)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (32, _merge(_folded_wings(0.96), {"neck": {"rot": (-5, 0, 0)}, "head": {"rot": (3, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, fold_m(1.0)), (32, fold_m(1.0))],
    )

    # 24. yawn_stretch (46f / 1.92s) — Full avian wing-stretch & wide relaxed yawn!
    _build_clip(
        arm_obj,
        "yawn_stretch",
        46,
        [
            (1, _merge(_folded_wings(0.96), {"hips": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}})),
            (14, _merge(_wings_sym(upper_flap=34, upper_sweep=16, fore_flap=16, hand_sweep=20), {"hips": {"rot": (16, 0, 0)}, "neck": {"rot": (-22, 0, 0)}, "head": {"rot": (-14, 0, 0)}, "jaw": {"rot": (42, 0, 0)}, "eyelid_L": {"rot": (60, 0, 0)}, "eyelid_R": {"rot": (60, 0, 0)}})),
            (28, _merge(_wings_sym(upper_flap=38, upper_sweep=20, fore_flap=18, hand_sweep=16), {"hips": {"rot": (18, 0, 0)}, "neck": {"rot": (-24, 0, 0)}, "head": {"rot": (-16, 0, 0)}, "jaw": {"rot": (44, 0, 0)}, "eyelid_L": {"rot": (66, 0, 0)}, "eyelid_R": {"rot": (66, 0, 0)}})),
            (38, _merge(_folded_wings(0.86), {"hips": {"rot": (4, 0, 0)}, "jaw": {"rot": (6, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (46, _merge(_folded_wings(0.96), {"hips": {"rot": (0, 0, 0)}, "neck": {"rot": (-5, 0, 0)}, "head": {"rot": (3, 0, 0)}, "jaw": {"rot": (0, 0, 0)}})),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, fold_m(1.0)), (14, {"wing_fold_drape": 0.0, "blink_crescent": 0.7}), (28, {"wing_fold_drape": 0.0, "blink_crescent": 0.8}), (46, fold_m(1.0))],
    )

    # 25. happy_dance (36f / 1.50s) — Bouncy courtship-style wing-bob & rhythm sway!
    _build_clip(
        arm_obj,
        "happy_dance",
        36,
        [
            (1, _merge(_folded_wings(0.86, droop=8), {"hips": {"loc": (0, 0, 0.008), "rot": (0, 0, 8)}, "head": {"rot": (-4, 8, 8)}})),
            (9, _merge(_wings_sym(upper_flap=18, upper_sweep=14, fore_flap=4, hand_sweep=38), {"hips": {"loc": (0, 0, 0.022), "rot": (0, 0, -8)}, "head": {"rot": (-8, -8, -8)}, "jaw": {"rot": (16, 0, 0)}})),
            (18, _merge(_folded_wings(0.84, droop=12), {"hips": {"loc": (0, 0, 0.008), "rot": (0, 0, 8)}, "head": {"rot": (-4, 8, 8)}, "jaw": {"rot": (0, 0, 0)}})),
            (27, _merge(_wings_sym(upper_flap=22, upper_sweep=12, fore_flap=6, hand_sweep=34), {"hips": {"loc": (0, 0, 0.024), "rot": (0, 0, -8)}, "head": {"rot": (-8, -8, -8)}, "jaw": {"rot": (18, 0, 0)}})),
            (36, _merge(_folded_wings(0.96), {"hips": {"loc": (0, 0, 0.0), "rot": (0, 0, 0)}, "head": {"rot": (3, 0, 0)}, "jaw": {"rot": (0, 0, 0)}})),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"wing_fold_drape": 0.8, "happy_smile": 0.6}),
            (9, {"wing_fold_drape": 0.1, "happy_smile": 0.95}),
            (18, {"wing_fold_drape": 0.8, "happy_smile": 0.75}),
            (27, {"wing_fold_drape": 0.1, "happy_smile": 0.95}),
            (36, {"wing_fold_drape": 1.0, "happy_smile": 0.5}),
        ],
    )

    # 26. shy_peek (38f / 1.58s) — Hides beak shyly behind curved wing cloak, then pops wings open!
    _build_clip(
        arm_obj,
        "shy_peek",
        38,
        [
            (1, _merge(_folded_wings(0.96), {"neck": {"rot": (-5, 0, 0)}})),
            (10, _merge(_wings_sym(upper_flap=22, upper_sweep=-36, upper_twist=26, fore_flap=10, fore_sweep=-24, hand_sweep=60), {"neck": {"rot": (18, 0, 0)}, "head": {"rot": (16, 0, 0)}})),
            (20, _merge(_wings_sym(upper_flap=24, upper_sweep=-38, upper_twist=28, fore_flap=10, fore_sweep=-26, hand_sweep=62), {"neck": {"rot": (18, 0, 0)}, "head": {"rot": (16, 0, 0)}})),
            (28, _merge(_wings_sym(upper_flap=28, upper_sweep=6, fore_flap=10, hand_sweep=16), {"hips": {"loc": (0, 0, 0.022)}, "neck": {"rot": (-14, 0, 0)}, "head": {"rot": (-10, 0, 0)}, "jaw": {"rot": (24, 0, 0)}})),
            (38, _merge(_folded_wings(0.96), {"hips": {"loc": (0, 0, 0.0)}, "neck": {"rot": (-5, 0, 0)}, "head": {"rot": (3, 0, 0)}, "jaw": {"rot": (0, 0, 0)}})),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, fold_m(1.0)), (10, fold_m(0.0)), (28, fold_m(0.0)), (38, fold_m(1.0))],
    )

    # ==========================================================================
    # RARE SPONTANEOUS SURPRISE EMOTES (+4 -> 30 Clips Total!)
    # ==========================================================================

    # 27. wave_hello (40f / 1.67s) — Lifts right folded wing-wrist high and gives 3 cheerful avian wing-waves!
    _build_clip(
        arm_obj,
        "wave_hello",
        40,
        [
            (1, _merge(_folded_wings(0.96), {"hips": {"loc": (0, 0, 0.0), "rot": (0, 0, 0)}, "neck": {"rot": (-5, 0, 0)}, "head": {"rot": (3, 0, 0)}, "jaw": {"rot": (0, 0, 0)}})),
            (7, _merge(_folded_wings(0.96), {
                "hips": {"loc": (0, 0, 0.010), "rot": (-6, 0, -6)},
                "wing_upper_R": {"rot": (34, 10, 22)},
                "wing_forearm_R": {"rot": (10, -10, 2)},
                "wing_hand_R": {"rot": (14, 0, -104)},
                "neck": {"rot": (-8, -6, -8)},
                "head": {"rot": (-4, -10, -10)},
                "jaw": {"rot": (16, 0, 0)},
            })),
            (13, _merge(_folded_wings(0.96), {
                "hips": {"loc": (0, 0, 0.014), "rot": (-8, 0, -8)},
                "wing_upper_R": {"rot": (54, 20, -4)},
                "wing_forearm_R": {"rot": (26, -4, -22)},
                "wing_hand_R": {"rot": (6, 0, -106)},
                "neck": {"rot": (-10, -8, -12)},
                "head": {"rot": (-6, -12, -14)},
                "jaw": {"rot": (22, 0, 0)},
            })),
            (19, _merge(_folded_wings(0.96), {
                "hips": {"loc": (0, 0, 0.008), "rot": (-6, 0, -4)},
                "wing_upper_R": {"rot": (30, 8, 26)},
                "wing_forearm_R": {"rot": (6, -12, 6)},
                "wing_hand_R": {"rot": (14, 0, -102)},
                "neck": {"rot": (-6, -4, 4)},
                "head": {"rot": (-2, -6, 6)},
                "jaw": {"rot": (12, 0, 0)},
            })),
            (25, _merge(_folded_wings(0.96), {
                "hips": {"loc": (0, 0, 0.014), "rot": (-8, 0, -8)},
                "wing_upper_R": {"rot": (56, 20, -6)},
                "wing_forearm_R": {"rot": (28, -4, -24)},
                "wing_hand_R": {"rot": (4, 0, -108)},
                "neck": {"rot": (-10, -8, -12)},
                "head": {"rot": (-6, -12, -14)},
                "jaw": {"rot": (24, 0, 0)},
            })),
            (31, _merge(_folded_wings(0.96), {
                "hips": {"loc": (0, 0, 0.006), "rot": (-4, 0, -4)},
                "wing_upper_R": {"rot": (32, 10, 22)},
                "wing_forearm_R": {"rot": (10, -10, 2)},
                "wing_hand_R": {"rot": (14, 0, -104)},
                "neck": {"rot": (-6, -4, -4)},
                "head": {"rot": (-2, -6, -6)},
                "jaw": {"rot": (10, 0, 0)},
            })),
            (40, _merge(_folded_wings(0.96), {"hips": {"loc": (0, 0, 0.0), "rot": (0, 0, 0)}, "neck": {"rot": (-5, 0, 0)}, "head": {"rot": (3, 0, 0)}, "jaw": {"rot": (0, 0, 0)}})),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, fold_m(1.0)), (13, fold_m(0.45)), (25, fold_m(0.45)), (40, fold_m(1.0))],
    )

    # 28. silly_wiggle (44f / 1.83s) — Goofy cockatoo-style rhythmic crest bob & alternating wing-shoulder shimmy!
    _build_clip(
        arm_obj,
        "silly_wiggle",
        44,
        [
            (1, _merge(_folded_wings(0.94), {"hips": {"loc": (0, 0, 0.0), "rot": (0, 0, 0)}, "neck": {"rot": (-5, 0, 0)}, "head": {"rot": (3, 0, 0)}, "jaw": {"rot": (0, 0, 0)}})),
            (7, _merge(_folded_wings(0.84, droop=6), {
                "hips": {"loc": (0.008, 0, 0.010), "rot": (8, -10, -14)},
                "wing_upper_L": {"rot": (-18, 12, 14)},
                "wing_upper_R": {"rot": (-58, -10, -24)},
                "neck": {"rot": (-14, 12, 16)},
                "head": {"rot": (-8, 16, 20)},
                "jaw": {"rot": (16, 0, 0)},
            })),
            (13, _merge(_folded_wings(0.84, droop=6), {
                "hips": {"loc": (-0.008, 0, 0.010), "rot": (8, 10, 14)},
                "wing_upper_L": {"rot": (-58, 10, 24)},
                "wing_upper_R": {"rot": (-18, -12, -14)},
                "neck": {"rot": (-14, -12, -16)},
                "head": {"rot": (-8, -16, -20)},
                "jaw": {"rot": (20, 0, 0)},
            })),
            (19, _merge(_folded_wings(0.82, droop=6), {
                "hips": {"loc": (0.010, 0, 0.012), "rot": (10, -12, -16)},
                "wing_upper_L": {"rot": (-10, 14, 10)},
                "wing_upper_R": {"rot": (-56, -12, -26)},
                "neck": {"rot": (-16, 14, 18)},
                "head": {"rot": (-10, 18, 22)},
                "jaw": {"rot": (20, 0, 0)},
            })),
            (25, _merge(_folded_wings(0.82, droop=6), {
                "hips": {"loc": (-0.010, 0, 0.012), "rot": (10, 12, 16)},
                "wing_upper_L": {"rot": (-56, 12, 26)},
                "wing_upper_R": {"rot": (-10, -14, -10)},
                "neck": {"rot": (-16, -14, -18)},
                "head": {"rot": (-10, -18, -22)},
                "jaw": {"rot": (22, 0, 0)},
            })),
            (34, _merge(_wings_sym(upper_flap=24, upper_sweep=8, fore_flap=8, hand_sweep=22), {
                "hips": {"loc": (0, 0, 0.024), "rot": (-8, 0, 0)},
                "neck": {"rot": (-14, 0, 0)},
                "head": {"rot": (-10, 0, 0)},
                "jaw": {"rot": (26, 0, 0)},
            })),
            (44, _merge(_folded_wings(0.96), {"hips": {"loc": (0, 0, 0.0), "rot": (0, 0, 0)}, "neck": {"rot": (-5, 0, 0)}, "head": {"rot": (3, 0, 0)}, "jaw": {"rot": (0, 0, 0)}})),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, fold_m(1.0)), (13, fold_m(0.55)), (25, fold_m(0.55)), (34, fold_m(0.1)), (44, fold_m(1.0))],
    )

    # 29. playful_bow (42f / 1.75s) — Smooth unfurl into royal cape-like wide wingspan flourish & gallant avian bow!
    _build_clip(
        arm_obj,
        "playful_bow",
        42,
        [
            (1, _merge(_folded_wings(0.96), {"hips": {"loc": (0, 0, 0.0), "rot": (0, 0, 0)}, "neck": {"rot": (-5, 0, 0)}, "head": {"rot": (3, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (5, _merge(_wings_sym(upper_flap=-12, upper_sweep=14, upper_twist=10, fore_flap=0, fore_sweep=-16, hand_flap=10, hand_sweep=58), {"hips": {"loc": (0, 0, 0.008), "rot": (-5, 0, 0)}, "neck": {"rot": (-8, 0, 0)}, "head": {"rot": (-3, 0, 0)}, "jaw": {"rot": (8, 0, 0)}})),
            (8, _merge(_wings_sym(upper_flap=22, upper_sweep=-6, upper_twist=16, fore_flap=12, hand_sweep=8), {"hips": {"loc": (0, 0, 0.016), "rot": (-10, 0, 0)}, "neck": {"rot": (-12, 0, 0)}, "head": {"rot": (-8, 0, 0)}, "jaw": {"rot": (16, 0, 0)}})),
            (17, _merge(_wings_sym(upper_flap=16, upper_sweep=24, upper_twist=-8, fore_flap=6, hand_sweep=18), {"hips": {"loc": (0, 0, -0.008), "rot": (28, 0, 0)}, "spine": {"rot": (14, 0, 0)}, "neck": {"rot": (8, 0, 0)}, "head": {"rot": (-22, 10, 10)}, "jaw": {"rot": (12, 0, 0)}})),
            (23, _merge(_wings_sym(upper_flap=18, upper_sweep=26, upper_twist=-8, fore_flap=6, hand_sweep=18), {"hips": {"loc": (0, 0, -0.008), "rot": (30, 0, 0)}, "spine": {"rot": (14, 0, 0)}, "neck": {"rot": (8, 0, 0)}, "head": {"rot": (-22, -10, -10)}, "eyelid_L": {"rot": (66, 0, 0)}, "eyelid_R": {"rot": (66, 0, 0)}})),
            (28, _merge(_wings_sym(upper_flap=16, upper_sweep=22, upper_twist=-6, fore_flap=6, hand_sweep=18), {"hips": {"loc": (0, 0, -0.006), "rot": (24, 0, 0)}, "spine": {"rot": (10, 0, 0)}, "head": {"rot": (-18, 6, 6)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (35, _merge(_wings_sym(upper_flap=28, upper_sweep=6, fore_flap=10, hand_sweep=16), {"hips": {"loc": (0, 0, 0.020), "rot": (-10, 0, 0)}, "neck": {"rot": (-12, 0, 0)}, "head": {"rot": (-8, 0, 0)}, "jaw": {"rot": (20, 0, 0)}})),
            (39, _merge(_wings_sym(upper_flap=-24, upper_sweep=22, upper_twist=5, fore_flap=-10, fore_sweep=-24, hand_flap=14, hand_sweep=78), {"hips": {"loc": (0, 0, 0.006), "rot": (-3, 0, 0)}, "neck": {"rot": (-7, 0, 0)}, "head": {"rot": (-1, 0, 0)}, "jaw": {"rot": (6, 0, 0)}})),
            (42, _merge(_folded_wings(0.96), {"hips": {"loc": (0, 0, 0.0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "neck": {"rot": (-5, 0, 0)}, "head": {"rot": (3, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, fold_m(1.0)), (8, fold_m(0.0)), (23, {"wing_fold_drape": 0.0, "blink_crescent": 0.7}), (35, fold_m(0.0)), (42, fold_m(1.0))],
    )

    # 30. tail_chase (46f / 1.92s) — Spots own tail/wingtip -> upright fluttering 360-deg hop-twirl via root +Y -> dizzy blink!
    _build_clip(
        arm_obj,
        "tail_chase",
        46,
        [
            (1, _merge(_folded_wings(0.96), {"root": {"rot": (0, 0, 0)}, "hips": {"loc": (0, 0, 0.0), "rot": (0, 0, 0)}, "neck": {"rot": (-5, 0, 0)}, "head": {"rot": (3, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (7, _merge(_folded_wings(0.84), {"root": {"rot": (0, 22, 0)}, "hips": {"loc": (0, 0, 0.008), "rot": (10, 0, 0)}, "neck": {"rot": (4, 18, 22)}, "head": {"rot": (10, 22, 26)}, "jaw": {"rot": (18, 0, 0)}})),
            (11, _merge(_wings_sym(upper_flap=-12, upper_sweep=18, upper_twist=4, fore_flap=-4, fore_sweep=-16, hand_flap=10, hand_sweep=64), {"root": {"rot": (0, 68, 0)}, "hips": {"loc": (0, 0, 0.022), "rot": (11, 0, 0)}, "neck": {"rot": (4, 19, 22)}, "head": {"rot": (11, 23, 27)}, "jaw": {"rot": (21, 0, 0)}})),
            (15, _merge(_wings_sym(upper_flap=26, upper_sweep=8, fore_flap=10, hand_sweep=14), {"root": {"rot": (0, 120, 0)}, "hips": {"loc": (0, 0, 0.036), "rot": (12, 0, 0)}, "neck": {"rot": (4, 20, 22)}, "head": {"rot": (12, 24, 28)}, "jaw": {"rot": (24, 0, 0)}})),
            (23, _merge(_wings_sym(upper_flap=-16, upper_sweep=12, fore_flap=-8, hand_sweep=22), {"root": {"rot": (0, 225, 0)}, "hips": {"loc": (0, 0, 0.044), "rot": (12, 0, 0)}, "neck": {"rot": (4, 20, 22)}, "head": {"rot": (12, 24, 28)}, "jaw": {"rot": (12, 0, 0)}})),
            (31, _merge(_wings_sym(upper_flap=22, upper_sweep=10, fore_flap=8, hand_sweep=18), {"root": {"rot": (0, 325, 0)}, "hips": {"loc": (0, 0, 0.024), "rot": (8, 0, 0)}, "neck": {"rot": (2, 14, 16)}, "head": {"rot": (8, 18, 20)}, "jaw": {"rot": (20, 0, 0)}})),
            (34, _merge(_wings_sym(upper_flap=-20, upper_sweep=20, upper_twist=4, fore_flap=-10, fore_sweep=-22, hand_flap=14, hand_sweep=74), {"root": {"rot": (0, 348, 0)}, "hips": {"loc": (0, 0, 0.010), "rot": (4, 0, 0)}, "neck": {"rot": (-1, 2, 3)}, "head": {"rot": (5, 2, 3)}, "jaw": {"rot": (15, 0, 0)}})),
            (37, _merge(_folded_wings(0.94), {"root": {"rot": (0, 360, 0)}, "hips": {"loc": (0, 0, 0.0), "rot": (0, 0, 0)}, "neck": {"rot": (-4, -10, -10)}, "head": {"rot": (2, -14, -14)}, "jaw": {"rot": (10, 0, 0)}, "eyelid_L": {"rot": (66, 0, 0)}, "eyelid_R": {"rot": (66, 0, 0)}})),
            (41, _merge(_folded_wings(0.96), {"root": {"rot": (0, 360, 0)}, "hips": {"loc": (0, 0, 0.006), "rot": (0, 0, 0)}, "neck": {"rot": (-4, 10, 10)}, "head": {"rot": (2, 14, 14)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (46, _merge(_folded_wings(0.96), {"root": {"rot": (0, 360, 0)}, "hips": {"loc": (0, 0, 0.0), "rot": (0, 0, 0)}, "neck": {"rot": (-5, 0, 0)}, "head": {"rot": (3, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"blink_crescent": 0.0}), (37, {"blink_crescent": 0.8}), (46, {"blink_crescent": 0.0})],
    )

    # 31. band_jam (24f / 1.00s seamless 120 BPM loop — joyful rhythmic pan-flute hover-dance with wings clear above Z=0!)
    _ptero_jam_base = _merge(
        _wings_sym(upper_flap=24, upper_sweep=8, fore_flap=10, hand_sweep=14),
        {
            "hips": {"loc": (0.0, 0.0, 0.022), "rot": (-4.0, 0.0, 0.0)},
            "neck": {"rot": (4.0, 0.0, 0.0)},
            "head": {"rot": (8.0, 0.0, 0.0)},
            "jaw": {"rot": (12.0, 0.0, 0.0)},
        },
    )
    _build_clip(
        arm_obj,
        "band_jam",
        24,
        [
            (1, _ptero_jam_base),
            (6, _merge(
                _wings_sym(upper_flap=4, upper_sweep=14, fore_flap=2, hand_sweep=18),
                {
                    "hips": {"loc": (0.008, 0.0, 0.036), "rot": (-6.0, -5.0, -8.0)},
                    "neck": {"rot": (12.0, 8.0, 8.0)},
                    "head": {"rot": (14.0, 10.0, 10.0)},
                    "jaw": {"rot": (20.0, 0.0, 0.0)},
                },
            )),
            (12, _merge(
                _wings_sym(upper_flap=28, upper_sweep=6, fore_flap=12, hand_sweep=12),
                {
                    "hips": {"loc": (0.0, 0.0, 0.018), "rot": (-2.0, 0.0, 0.0)},
                    "neck": {"rot": (2.0, 0.0, 0.0)},
                    "head": {"rot": (4.0, 0.0, 0.0)},
                    "jaw": {"rot": (8.0, 0.0, 0.0)},
                },
            )),
            (18, _merge(
                _wings_sym(upper_flap=4, upper_sweep=14, fore_flap=2, hand_sweep=18),
                {
                    "hips": {"loc": (-0.008, 0.0, 0.036), "rot": (-6.0, 5.0, 8.0)},
                    "neck": {"rot": (12.0, -8.0, -8.0)},
                    "head": {"rot": (14.0, -10.0, -10.0)},
                    "jaw": {"rot": (20.0, 0.0, 0.0)},
                },
            )),
            (24, _ptero_jam_base),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"wing_fold_drape": 0.0, "happy_smile": 0.75}),
            (6, {"wing_fold_drape": 0.0, "happy_smile": 1.0}),
            (18, {"wing_fold_drape": 0.0, "happy_smile": 1.0, "blink_crescent": 0.35}),
            (24, {"wing_fold_drape": 0.0, "happy_smile": 0.75}),
        ],
    )

    # 32. buddy_boop (44f / 1.83s) — Tender folded-wing beak-boop & affectionate crest-tilt nuzzle + happy recoil hop!
    _ptero_boop_neutral = _merge(
        _folded_wings(0.96),
        {
            "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
            "spine": {"rot": (0.0, 0.0, 0.0)},
            "chest": {"rot": (0.0, 0.0, 0.0)},
            "neck": {"rot": (-5.0, 0.0, 0.0)},
            "head": {"rot": (3.0, 0.0, 0.0)},
            "jaw": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
            "tail_01": {"rot": (0.0, 0.0, 0.0)},
            "tail_02": {"rot": (0.0, 0.0, 0.0)},
        },
    )
    _build_clip(
        arm_obj,
        "buddy_boop",
        44,
        [
            (1, _ptero_boop_neutral),
            (8, _merge(
                _folded_wings(0.92, droop=4),
                {
                    "hips": {"loc": (0.0, 0.006, 0.006), "rot": (-6.0, 0.0, 0.0)},
                    "neck": {"rot": (-12.0, 0.0, 0.0)},
                    "head": {"rot": (-6.0, 6.0, 8.0)},
                    "jaw": {"rot": (8.0, 0.0, 0.0)},
                    "tail_01": {"rot": (6.0, 0.0, -10.0)},
                },
            )),
            (16, _merge(
                _folded_wings(0.90, droop=6),
                {
                    "hips": {"loc": (0.0, -0.018, 0.004), "rot": (16.0, 0.0, 0.0)},
                    "spine": {"rot": (10.0, 0.0, 0.0)},
                    "neck": {"rot": (12.0, 0.0, 0.0)},
                    "head": {"rot": (10.0, 8.0, 12.0)},
                    "jaw": {"rot": (4.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (66.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (66.0, 0.0, 0.0)},
                    "tail_01": {"rot": (14.0, 0.0, 16.0)},
                    "tail_02": {"rot": (12.0, 0.0, 18.0)},
                },
            )),
            (22, _merge(
                _folded_wings(0.90, droop=6),
                {
                    "hips": {"loc": (0.004, -0.016, 0.005), "rot": (14.0, -4.0, -4.0)},
                    "spine": {"rot": (8.0, 0.0, 0.0)},
                    "neck": {"rot": (10.0, -8.0, -10.0)},
                    "head": {"rot": (8.0, -14.0, -14.0)},
                    "eyelid_L": {"rot": (66.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (66.0, 0.0, 0.0)},
                    "tail_01": {"rot": (14.0, 0.0, -18.0)},
                    "tail_02": {"rot": (12.0, 0.0, -20.0)},
                },
            )),
            (28, _merge(
                _folded_wings(0.90, droop=6),
                {
                    "hips": {"loc": (-0.004, -0.014, 0.006), "rot": (12.0, 4.0, 4.0)},
                    "spine": {"rot": (6.0, 0.0, 0.0)},
                    "neck": {"rot": (8.0, 8.0, 10.0)},
                    "head": {"rot": (6.0, 14.0, 14.0)},
                    "jaw": {"rot": (8.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (64.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (64.0, 0.0, 0.0)},
                    "tail_01": {"rot": (14.0, 0.0, 18.0)},
                    "tail_02": {"rot": (12.0, 0.0, 20.0)},
                },
            )),
            (35, _merge(
                _folded_wings(0.84, droop=10),
                {
                    "hips": {"loc": (0.0, 0.004, 0.024), "rot": (-10.0, 0.0, 0.0)},
                    "spine": {"rot": (-6.0, 0.0, 0.0)},
                    "neck": {"rot": (-14.0, 0.0, 0.0)},
                    "head": {"rot": (-10.0, 6.0, 8.0)},
                    "jaw": {"rot": (22.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                    "tail_01": {"rot": (10.0, 0.0, -14.0)},
                    "tail_02": {"rot": (8.0, 0.0, -16.0)},
                },
            )),
            (44, _ptero_boop_neutral),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.35}),
            (16, {"happy_smile": 1.0, "blink_crescent": 0.8}),
            (28, {"happy_smile": 1.0, "blink_crescent": 0.85}),
            (35, {"happy_smile": 1.0, "blink_crescent": 0.0}),
            (44, {"happy_smile": 0.35}),
        ],
    )

    # 33. buddy_cheer (28f / 1.17s seamless loop) — Upbeat folded-wing cheerleader bounce & triumphant beak chirps!
    _ptero_cheer_base = _merge(
        _folded_wings(0.92, droop=4),
        {
            "hips": {"loc": (0.0, 0.0, 0.004), "rot": (4.0, 0.0, 0.0)},
            "neck": {"rot": (-6.0, 0.0, 0.0)},
            "head": {"rot": (0.0, 0.0, 0.0)},
            "jaw": {"rot": (8.0, 0.0, 0.0)},
            "tail_01": {"rot": (8.0, 0.0, 0.0)},
            "tail_02": {"rot": (6.0, 0.0, 0.0)},
        },
    )
    _build_clip(
        arm_obj,
        "buddy_cheer",
        28,
        [
            (1, _ptero_cheer_base),
            (7, _merge(
                _folded_wings(0.84, droop=12),
                {
                    "hips": {"loc": (0.008, 0.0, 0.026), "rot": (-10.0, -6.0, -8.0)},
                    "neck": {"rot": (-14.0, 10.0, 12.0)},
                    "head": {"rot": (-10.0, 12.0, 14.0)},
                    "jaw": {"rot": (24.0, 0.0, 0.0)},
                    "tail_01": {"rot": (12.0, 0.0, 18.0)},
                    "tail_02": {"rot": (10.0, 0.0, 20.0)},
                },
            )),
            (14, _merge(
                _folded_wings(0.94, droop=2),
                {
                    "hips": {"loc": (0.0, 0.0, 0.002), "rot": (6.0, 0.0, 0.0)},
                    "neck": {"rot": (-4.0, 0.0, 0.0)},
                    "head": {"rot": (2.0, 0.0, 0.0)},
                    "jaw": {"rot": (6.0, 0.0, 0.0)},
                    "tail_01": {"rot": (6.0, 0.0, 0.0)},
                    "tail_02": {"rot": (4.0, 0.0, 0.0)},
                },
            )),
            (21, _merge(
                _folded_wings(0.84, droop=12),
                {
                    "hips": {"loc": (-0.008, 0.0, 0.026), "rot": (-10.0, 6.0, 8.0)},
                    "neck": {"rot": (-14.0, -10.0, -12.0)},
                    "head": {"rot": (-10.0, -12.0, -14.0)},
                    "jaw": {"rot": (24.0, 0.0, 0.0)},
                    "tail_01": {"rot": (12.0, 0.0, -18.0)},
                    "tail_02": {"rot": (10.0, 0.0, -20.0)},
                },
            )),
            (28, _ptero_cheer_base),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.8}),
            (7, {"happy_smile": 1.0}),
            (14, {"happy_smile": 0.85, "blink_crescent": 0.4}),
            (21, {"happy_smile": 1.0}),
            (28, {"happy_smile": 0.8}),
        ],
    )

    # 34. parade_march (24f / 1.00s seamless loop) — Joyful open-wing sky-parade wave-glide banking left & right!
    _ptero_parade_base = _merge(
        _wings_sym(upper_flap=16, upper_sweep=8, upper_twist=6, fore_flap=8, hand_sweep=14),
        {
            "hips": {"loc": (0.0, 0.0, 0.024), "rot": (-4.0, 0.0, 0.0)},
            "neck": {"rot": (-6.0, 0.0, 0.0)},
            "head": {"rot": (4.0, 0.0, 0.0)},
            "jaw": {"rot": (10.0, 0.0, 0.0)},
            "tail_01": {"rot": (6.0, 0.0, 0.0)},
        },
    )
    _build_clip(
        arm_obj,
        "parade_march",
        24,
        [
            (1, _ptero_parade_base),
            (6, _merge(
                _wings_sym(upper_flap=26, upper_sweep=6, upper_twist=10, fore_flap=10, hand_sweep=10),
                {
                    "hips": {"loc": (0.010, 0.0, 0.036), "rot": (-6.0, -10.0, -12.0)},
                    "neck": {"rot": (-4.0, 10.0, 10.0)},
                    "head": {"rot": (6.0, 12.0, 12.0)},
                    "jaw": {"rot": (16.0, 0.0, 0.0)},
                    "tail_01": {"rot": (8.0, 0.0, 14.0)},
                },
            )),
            (12, _merge(
                _wings_sym(upper_flap=10, upper_sweep=12, upper_twist=2, fore_flap=4, hand_sweep=16),
                {
                    "hips": {"loc": (0.0, 0.0, 0.020), "rot": (-2.0, 0.0, 0.0)},
                    "neck": {"rot": (-8.0, 0.0, 0.0)},
                    "head": {"rot": (2.0, 0.0, 0.0)},
                    "jaw": {"rot": (8.0, 0.0, 0.0)},
                    "tail_01": {"rot": (4.0, 0.0, 0.0)},
                },
            )),
            (18, _merge(
                _wings_sym(upper_flap=26, upper_sweep=6, upper_twist=10, fore_flap=10, hand_sweep=10),
                {
                    "hips": {"loc": (-0.010, 0.0, 0.036), "rot": (-6.0, 10.0, 12.0)},
                    "neck": {"rot": (-4.0, -10.0, -10.0)},
                    "head": {"rot": (6.0, -12.0, -12.0)},
                    "jaw": {"rot": (16.0, 0.0, 0.0)},
                    "tail_01": {"rot": (8.0, 0.0, -14.0)},
                },
            )),
            (24, _ptero_parade_base),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"wing_fold_drape": 0.0, "happy_smile": 0.8}),
            (6, {"wing_fold_drape": 0.0, "happy_smile": 1.0}),
            (18, {"wing_fold_drape": 0.0, "happy_smile": 1.0}),
            (24, {"wing_fold_drape": 0.0, "happy_smile": 0.8}),
        ],
    )

    # 35. photo_pose (48f / 2.00s) — Dramatic hovering Royal Wing-Flare Salute + cheeky single-eye wink!
    _ptero_pose_base = _merge(
        _wings_sym(upper_flap=18, upper_sweep=10, upper_twist=6, fore_flap=8, hand_sweep=16),
        {
            "hips": {"loc": (0.0, 0.0, 0.022), "rot": (-4.0, 0.0, 0.0)},
            "neck": {"rot": (-6.0, 0.0, 0.0)},
            "head": {"rot": (2.0, 0.0, 0.0)},
            "jaw": {"rot": (6.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
            "tail_01": {"rot": (4.0, 0.0, 0.0)},
        },
    )
    _build_clip(
        arm_obj,
        "photo_pose",
        48,
        [
            (1, _ptero_pose_base),
            (7, _merge(
                _wings_sym(upper_flap=8, upper_sweep=14, upper_twist=2, fore_flap=4, hand_sweep=20),
                {
                    "hips": {"loc": (0.0, 0.0, 0.018), "rot": (2.0, 0.0, 0.0)},
                    "neck": {"rot": (-2.0, 0.0, 0.0)},
                    "head": {"rot": (4.0, 0.0, 0.0)},
                },
            )),
            (14, _merge(
                _wings_sym(upper_flap=32, upper_sweep=2, upper_twist=14, fore_flap=14, hand_sweep=8),
                {
                    # HEROIC WING-FLARE SALUTE!
                    "hips": {"loc": (0.0, 0.0, 0.034), "rot": (-6.0, -6.0, -6.0)},
                    "spine": {"rot": (-4.0, 0.0, 0.0)},
                    "neck": {"rot": (-6.0, 8.0, 10.0)},
                    "head": {"rot": (4.0, 14.0, 14.0)},
                    "jaw": {"rot": (18.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                    "tail_01": {"rot": (12.0, 0.0, 14.0)},
                },
            )),
            (22, _merge(
                _wings_sym(upper_flap=24, upper_sweep=6, upper_twist=10, fore_flap=10, hand_sweep=10),
                {
                    "hips": {"loc": (0.0, 0.0, 0.028), "rot": (-5.0, -6.0, -6.0)},
                    "spine": {"rot": (-3.0, 0.0, 0.0)},
                    "neck": {"rot": (-5.0, 10.0, 12.0)},
                    "head": {"rot": (4.0, 16.0, 16.0)},
                    "jaw": {"rot": (20.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                    "tail_01": {"rot": (10.0, 0.0, -10.0)},
                },
            )),
            (26, _merge(
                _wings_sym(upper_flap=28, upper_sweep=4, upper_twist=12, fore_flap=12, hand_sweep=8),
                {
                    # CHEEKY SINGLE-EYE WINK! (L eye closes cleanly while R stays sparkling wide!)
                    "hips": {"loc": (0.0, 0.0, 0.032), "rot": (-6.0, -6.0, -6.0)},
                    "spine": {"rot": (-4.0, 0.0, 0.0)},
                    "neck": {"rot": (-5.0, 12.0, 14.0)},
                    "head": {"rot": (5.0, 18.0, 18.0)},
                    "jaw": {"rot": (22.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (68.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                    "tail_01": {"rot": (12.0, 0.0, 12.0)},
                },
            )),
            (32, _merge(
                _wings_sym(upper_flap=26, upper_sweep=5, upper_twist=11, fore_flap=11, hand_sweep=10),
                {
                    "hips": {"loc": (0.0, 0.0, 0.030), "rot": (-5.5, -6.0, -6.0)},
                    "spine": {"rot": (-3.5, 0.0, 0.0)},
                    "neck": {"rot": (-5.0, 12.0, 14.0)},
                    "head": {"rot": (5.0, 18.0, 18.0)},
                    "jaw": {"rot": (18.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (68.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                    "tail_01": {"rot": (10.0, 0.0, 14.0)},
                },
            )),
            (38, _merge(
                _wings_sym(upper_flap=22, upper_sweep=8, upper_twist=8, fore_flap=9, hand_sweep=12),
                {
                    "hips": {"loc": (0.0, 0.0, 0.025), "rot": (-4.0, -3.0, -3.0)},
                    "spine": {"rot": (-2.0, 0.0, 0.0)},
                    "neck": {"rot": (-5.0, 6.0, 6.0)},
                    "head": {"rot": (3.0, 8.0, 8.0)},
                    "jaw": {"rot": (14.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                    "tail_01": {"rot": (6.0, 0.0, -8.0)},
                },
            )),
            (48, _ptero_pose_base),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"wing_fold_drape": 0.0, "happy_smile": 0.6}),
            (14, {"wing_fold_drape": 0.0, "happy_smile": 1.0}),
            (26, {"wing_fold_drape": 0.0, "happy_smile": 1.0}),
            (38, {"wing_fold_drape": 0.0, "happy_smile": 0.9}),
            (48, {"wing_fold_drape": 0.0, "happy_smile": 0.6}),
        ],
    )

    # 36. startle_giggle (44f / 1.83s) — Surprised folded-wing hop-flinch -> curious crest tilt -> joyful crescent-eye chuckle shimmy!
    _build_clip(
        arm_obj,
        "startle_giggle",
        44,
        [
            (1, _ptero_boop_neutral),
            (4, _merge(
                _folded_wings(0.94, droop=2),
                {
                    "hips": {"loc": (0.0, 0.004, -0.004), "rot": (4.0, 0.0, 0.0)},
                    "neck": {"rot": (-2.0, 0.0, 0.0)},
                    "head": {"rot": (4.0, 0.0, 0.0)},
                },
            )),
            (9, _merge(
                _folded_wings(0.72, droop=16),
                {
                    # BEAT 1 — SURPRISED AVIAN HOP-FLINCH! Wings puff out defensively (0 membrane hits!), wide eyes & gasp!
                    "hips": {"loc": (0.0, 0.018, 0.032), "rot": (-10.0, 0.0, 0.0)},
                    "spine": {"rot": (-6.0, 0.0, 0.0)},
                    "neck": {"rot": (-10.0, 0.0, 0.0)},
                    "head": {"rot": (10.0, 0.0, 8.0)},
                    "jaw": {"rot": (24.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                    "tail_01": {"rot": (-10.0, 0.0, 0.0)},
                    "tail_02": {"rot": (-10.0, 0.0, 0.0)},
                },
            )),
            (16, _merge(
                _folded_wings(0.92, droop=4),
                {
                    # BEAT 2 — CURIOUS CREST-TILT PEEK!
                    "hips": {"loc": (0.0, 0.002, 0.002), "rot": (4.0, 0.0, 0.0)},
                    "neck": {"rot": (-4.0, 8.0, 10.0)},
                    "head": {"rot": (2.0, 14.0, 16.0)},
                    "jaw": {"rot": (6.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                    "tail_01": {"rot": (6.0, 0.0, -10.0)},
                    "tail_02": {"rot": (6.0, 0.0, -12.0)},
                },
            )),
            (23, _merge(
                _folded_wings(0.84, droop=10),
                {
                    # BEAT 3 — RELIEVED CRESCENT-EYE GIGGLE #1! Joyful avian shoulder shimmy & beak chuckle!
                    "hips": {"loc": (0.006, -0.003, 0.012), "rot": (8.0, -6.0, -8.0)},
                    "neck": {"rot": (-8.0, -10.0, -12.0)},
                    "head": {"rot": (0.0, -12.0, -14.0)},
                    "jaw": {"rot": (18.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (66.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (66.0, 0.0, 0.0)},
                    "tail_01": {"rot": (12.0, 0.0, 18.0)},
                    "tail_02": {"rot": (10.0, 0.0, 20.0)},
                },
            )),
            (28, _merge(
                _folded_wings(0.92, droop=4),
                {
                    "hips": {"loc": (0.0, 0.0, 0.003), "rot": (4.0, 0.0, 0.0)},
                    "neck": {"rot": (-4.0, 0.0, 0.0)},
                    "head": {"rot": (2.0, 0.0, 0.0)},
                    "jaw": {"rot": (8.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (66.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (66.0, 0.0, 0.0)},
                    "tail_01": {"rot": (8.0, 0.0, -6.0)},
                    "tail_02": {"rot": (6.0, 0.0, -8.0)},
                },
            )),
            (33, _merge(
                _folded_wings(0.84, droop=10),
                {
                    # RELIEVED GIGGLE #2! Mirror happy chuckle!
                    "hips": {"loc": (-0.006, -0.003, 0.014), "rot": (8.0, 6.0, 8.0)},
                    "neck": {"rot": (-8.0, 10.0, 12.0)},
                    "head": {"rot": (0.0, 12.0, 14.0)},
                    "jaw": {"rot": (20.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (66.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (66.0, 0.0, 0.0)},
                    "tail_01": {"rot": (12.0, 0.0, -18.0)},
                    "tail_02": {"rot": (10.0, 0.0, -20.0)},
                },
            )),
            (39, _merge(
                _folded_wings(0.94, droop=2),
                {
                    "hips": {"loc": (0.0, 0.0, 0.003), "rot": (-2.0, 0.0, 0.0)},
                    "neck": {"rot": (-6.0, 4.0, 4.0)},
                    "head": {"rot": (2.0, 6.0, 6.0)},
                    "jaw": {"rot": (10.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                    "tail_01": {"rot": (6.0, 0.0, 10.0)},
                    "tail_02": {"rot": (4.0, 0.0, 10.0)},
                },
            )),
            (44, _ptero_boop_neutral),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.35, "brow_fierce": 0.0}),
            (9, {"happy_smile": 0.1, "brow_fierce": 0.5, "blink_crescent": 0.0}),
            (16, {"happy_smile": 0.75, "brow_fierce": 0.0, "blink_crescent": 0.0}),
            (23, {"happy_smile": 1.0, "blink_crescent": 0.85}),
            (33, {"happy_smile": 1.0, "blink_crescent": 0.85}),
            (39, {"happy_smile": 0.95, "blink_crescent": 0.0}),
            (44, {"happy_smile": 0.35, "blink_crescent": 0.0}),
        ],
    )

    # 37. cuddle_nuzzle (36f / 1.50s seamless loop) — Sleek folded-wing affectionate crest-and-cheek shoulder lean-in!
    _ptero_cuddle_base = _merge(
        _folded_wings(0.95, droop=2),
        {
            "hips": {"loc": (0.005, 0.0, 0.002), "rot": (4.0, -4.0, -7.0)},
            "spine": {"rot": (4.0, -3.0, -6.0)},
            "neck": {"rot": (-4.0, -8.0, -10.0)},
            "head": {"rot": (4.0, -12.0, -14.0)},
            "jaw": {"rot": (4.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (66.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (66.0, 0.0, 0.0)},
            "tail_01": {"rot": (8.0, 0.0, 12.0)},
            "tail_02": {"rot": (8.0, 0.0, 14.0)},
        },
    )
    _build_clip(
        arm_obj,
        "cuddle_nuzzle",
        36,
        [
            (1, _ptero_cuddle_base),
            (10, _merge(
                _folded_wings(0.96, droop=0),
                {
                    "hips": {"loc": (0.008, -0.003, 0.004), "rot": (6.0, -6.0, -10.0)},
                    "spine": {"rot": (5.0, -4.0, -8.0)},
                    "neck": {"rot": (-2.0, -12.0, -14.0)},
                    "head": {"rot": (6.0, -16.0, -18.0)},
                    "jaw": {"rot": (6.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (68.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (68.0, 0.0, 0.0)},
                    "tail_01": {"rot": (10.0, 0.0, -10.0)},
                    "tail_02": {"rot": (10.0, 0.0, -12.0)},
                },
            )),
            (18, _merge(
                _folded_wings(0.93, droop=4),
                {
                    "hips": {"loc": (0.003, 0.0, 0.001), "rot": (2.0, -2.0, -4.0)},
                    "spine": {"rot": (2.0, -1.0, -3.0)},
                    "neck": {"rot": (-6.0, -4.0, -6.0)},
                    "head": {"rot": (2.0, -8.0, -8.0)},
                    "jaw": {"rot": (8.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (66.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (66.0, 0.0, 0.0)},
                    "tail_01": {"rot": (8.0, 0.0, 14.0)},
                    "tail_02": {"rot": (8.0, 0.0, 16.0)},
                },
            )),
            (27, _merge(
                _folded_wings(0.96, droop=0),
                {
                    "hips": {"loc": (0.007, -0.002, 0.003), "rot": (5.0, -5.0, -9.0)},
                    "spine": {"rot": (4.0, -4.0, -7.0)},
                    "neck": {"rot": (-3.0, -10.0, -12.0)},
                    "head": {"rot": (5.0, -14.0, -16.0)},
                    "jaw": {"rot": (5.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (68.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (68.0, 0.0, 0.0)},
                    "tail_01": {"rot": (10.0, 0.0, -12.0)},
                    "tail_02": {"rot": (10.0, 0.0, -14.0)},
                },
            )),
            (36, _ptero_cuddle_base),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.9, "blink_crescent": 0.85}),
            (18, {"happy_smile": 1.0, "blink_crescent": 0.9}),
            (36, {"happy_smile": 0.9, "blink_crescent": 0.85}),
        ],
    )

    # 38. pass_toss (30f / 1.25s) — Eager folded-wing low scoop -> snappy upward beak-lob toss at f11/0.42s -> happy hop!
    _build_clip(
        arm_obj,
        "pass_toss",
        30,
        [
            (1, _ptero_boop_neutral),
            (6, _merge(
                _folded_wings(0.92, droop=4),
                {
                    "hips": {"loc": (0.0, 0.010, -0.004), "rot": (14.0, 0.0, 0.0)},
                    "spine": {"rot": (10.0, 0.0, 0.0)},
                    "neck": {"rot": (10.0, 0.0, 0.0)},
                    "head": {"rot": (10.0, 0.0, 0.0)},
                    "jaw": {"rot": (10.0, 0.0, 0.0)},
                    "tail_01": {"rot": (12.0, 0.0, -12.0)},
                    "tail_02": {"rot": (10.0, 0.0, -14.0)},
                },
            )),
            (9, _merge(
                _folded_wings(0.90, droop=6),
                {
                    "hips": {"loc": (0.0, 0.014, -0.006), "rot": (16.0, 0.0, 0.0)},
                    "spine": {"rot": (12.0, 0.0, 0.0)},
                    "neck": {"rot": (12.0, 0.0, 0.0)},
                    "head": {"rot": (12.0, 0.0, 0.0)},
                    "jaw": {"rot": (12.0, 0.0, 0.0)},
                    "tail_01": {"rot": (14.0, 0.0, 14.0)},
                    "tail_02": {"rot": (12.0, 0.0, 16.0)},
                },
            )),
            (13, _merge(
                _folded_wings(0.84, droop=12),
                {
                    # SNAPPY BEAK-LOB TOSS! (synced with 0.42s buddy_ball_pass!)
                    "hips": {"loc": (0.0, -0.014, 0.022), "rot": (-10.0, 0.0, 0.0)},
                    "spine": {"rot": (-8.0, 0.0, 0.0)},
                    "neck": {"rot": (-14.0, 0.0, 0.0)},
                    "head": {"rot": (-8.0, 4.0, 6.0)},
                    "jaw": {"rot": (24.0, 0.0, 0.0)},
                    "tail_01": {"rot": (10.0, 0.0, -18.0)},
                    "tail_02": {"rot": (8.0, 0.0, -20.0)},
                },
            )),
            (20, _merge(
                _folded_wings(0.90, droop=6),
                {
                    "hips": {"loc": (0.0, -0.004, 0.008), "rot": (-4.0, 0.0, 0.0)},
                    "neck": {"rot": (-8.0, 6.0, 8.0)},
                    "head": {"rot": (-2.0, 8.0, 10.0)},
                    "jaw": {"rot": (16.0, 0.0, 0.0)},
                    "tail_01": {"rot": (10.0, 0.0, 16.0)},
                    "tail_02": {"rot": (8.0, 0.0, 18.0)},
                },
            )),
            (30, _ptero_boop_neutral),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.45}),
            (9, {"happy_smile": 0.65, "brow_fierce": 0.3}),
            (13, {"happy_smile": 1.0, "brow_fierce": 0.0}),
            (20, {"happy_smile": 1.0, "blink_crescent": 0.35}),
            (30, {"happy_smile": 0.45, "blink_crescent": 0.0}),
        ],
    )

    # 39. sky_boop_hover (36f / 1.50s seamless loop) — Joyful airborne hover-boop + wing-heart flourish & crescent-eye trill (for BUDDY_SKY_BOOP)!
    _ptero_sky_boop_base = _merge(
        _wings_sym(upper_flap=20, upper_sweep=8, upper_twist=8, fore_flap=10, hand_sweep=14),
        {
            "hips": {"loc": (0.0, 0.0, 0.030), "rot": (-4.0, 0.0, 0.0)},
            "spine": {"rot": (-2.0, 0.0, 0.0)},
            "neck": {"rot": (-4.0, 0.0, 0.0)},
            "head": {"rot": (4.0, 0.0, 0.0)},
            "jaw": {"rot": (10.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
            "tail_01": {"rot": (6.0, 0.0, 0.0)},
            "tail_02": {"rot": (6.0, 0.0, 0.0)},
        },
    )
    _build_clip(
        arm_obj,
        "sky_boop_hover",
        36,
        [
            (1, _ptero_sky_boop_base),
            (9, _merge(
                _wings_sym(upper_flap=34, upper_sweep=2, upper_twist=14, fore_flap=14, hand_sweep=8),
                {
                    # Airborne forward beak-boop & high wing-heart arch!
                    "hips": {"loc": (0.0, -0.022, 0.040), "rot": (8.0, 0.0, 0.0)},
                    "spine": {"rot": (6.0, 0.0, 0.0)},
                    "neck": {"rot": (10.0, 6.0, 8.0)},
                    "head": {"rot": (6.0, 10.0, 12.0)},
                    "jaw": {"rot": (6.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (66.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (66.0, 0.0, 0.0)},
                    "tail_01": {"rot": (14.0, 0.0, 18.0)},
                    "tail_02": {"rot": (12.0, 0.0, 22.0)},
                },
            )),
            (18, _merge(
                _wings_sym(upper_flap=10, upper_sweep=14, upper_twist=4, fore_flap=4, hand_sweep=18),
                {
                    # Buoyant joyful hover-bob recoil + beaming duet trill!
                    "hips": {"loc": (0.0, 0.008, 0.028), "rot": (-8.0, 0.0, 0.0)},
                    "spine": {"rot": (-4.0, 0.0, 0.0)},
                    "neck": {"rot": (-10.0, -6.0, -8.0)},
                    "head": {"rot": (-2.0, -10.0, -12.0)},
                    "jaw": {"rot": (22.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                    "tail_01": {"rot": (10.0, 0.0, -16.0)},
                    "tail_02": {"rot": (8.0, 0.0, -20.0)},
                },
            )),
            (27, _merge(
                _wings_sym(upper_flap=32, upper_sweep=4, upper_twist=12, fore_flap=12, hand_sweep=10),
                {
                    # Second tender airborne beak-boop (mirror tilt)!
                    "hips": {"loc": (0.0, -0.020, 0.038), "rot": (6.0, 0.0, 0.0)},
                    "spine": {"rot": (4.0, 0.0, 0.0)},
                    "neck": {"rot": (8.0, -6.0, -8.0)},
                    "head": {"rot": (6.0, -10.0, -12.0)},
                    "jaw": {"rot": (8.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (66.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (66.0, 0.0, 0.0)},
                    "tail_01": {"rot": (14.0, 0.0, 16.0)},
                    "tail_02": {"rot": (12.0, 0.0, 20.0)},
                },
            )),
            (36, _ptero_sky_boop_base),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"wing_fold_drape": 0.0, "happy_smile": 0.85, "blink_crescent": 0.0}),
            (9, {"wing_fold_drape": 0.0, "happy_smile": 1.0, "blink_crescent": 0.85}),
            (18, {"wing_fold_drape": 0.0, "happy_smile": 1.0, "blink_crescent": 0.0}),
            (27, {"wing_fold_drape": 0.0, "happy_smile": 1.0, "blink_crescent": 0.85}),
            (36, {"wing_fold_drape": 0.0, "happy_smile": 0.85, "blink_crescent": 0.0}),
        ],
    )

    # ==========================================================================
    # DEDICATED SITUATIONAL MID-AIR FISH CATCHING SUITE (+3 -> 42 Clips Total!)
    # ==========================================================================

    # 40. fish_dive_stoop (24f / 1.00s seamless loop) — Razor-sleek peregrine-falcon swept-back delta stoop dive!
    _ptero_dive_base = _merge(
        _wings_sym(
            upper_flap=-15.0,
            upper_sweep=22.0,
            upper_twist=-16.0,
            fore_flap=-6.0,
            fore_sweep=-10.0,
            fore_twist=-8.0,
            hand_flap=-6.0,
            hand_sweep=30.0,
            tip_flap=4.0,
            tip_sweep=10.0,
        ),
        {
            "hips": {"loc": (0.0, 0.0, 0.008), "rot": (58.0, 0.0, 0.0)},
            "spine": {"rot": (14.0, 0.0, 0.0)},
            "chest": {"rot": (4.0, 0.0, 0.0)},
            "neck": {"rot": (-50.0, 0.0, 0.0)},
            "head": {"rot": (-14.0, 0.0, 0.0)},
            "jaw": {"rot": (12.0, 0.0, 0.0)},
            "thigh_L": {"rot": (66.0, 0.0, 0.0)},
            "thigh_R": {"rot": (66.0, 0.0, 0.0)},
            "shin_L": {"rot": (-28.0, 0.0, 0.0)},
            "shin_R": {"rot": (-28.0, 0.0, 0.0)},
            "foot_L": {"rot": (34.0, 0.0, 0.0)},
            "foot_R": {"rot": (34.0, 0.0, 0.0)},
            "tail_01": {"rot": (-6.0, 0.0, 0.0)},
            "tail_02": {"rot": (-4.0, 0.0, 0.0)},
        },
    )
    _build_clip(
        arm_obj,
        "fish_dive_stoop",
        24,
        [
            (1, _ptero_dive_base),
            (7, _merge(
                _wings_sym(
                    upper_flap=-18.0,
                    upper_sweep=25.0,
                    upper_twist=-18.0,
                    fore_flap=-8.0,
                    fore_sweep=-12.0,
                    fore_twist=-9.0,
                    hand_flap=-7.0,
                    hand_sweep=34.0,
                    tip_flap=6.0,
                    tip_sweep=12.0,
                ),
                {
                    "hips": {"loc": (0.0, -0.004, 0.012), "rot": (60.0, 0.0, 3.0)},
                    "spine": {"rot": (15.0, 0.0, 0.0)},
                    "chest": {"rot": (5.0, 0.0, 0.0)},
                    "neck": {"rot": (-52.0, -3.0, -2.0)},
                    "head": {"rot": (-15.0, -3.0, -2.0)},
                    "jaw": {"rot": (16.0, 0.0, 0.0)},
                    "thigh_L": {"rot": (68.0, 0.0, 0.0)},
                    "thigh_R": {"rot": (68.0, 0.0, 0.0)},
                    "shin_L": {"rot": (-30.0, 0.0, 0.0)},
                    "shin_R": {"rot": (-30.0, 0.0, 0.0)},
                    "foot_L": {"rot": (36.0, 0.0, 0.0)},
                    "foot_R": {"rot": (36.0, 0.0, 0.0)},
                    "tail_01": {"rot": (-8.0, 0.0, 4.0)},
                    "tail_02": {"rot": (-6.0, 0.0, 5.0)},
                },
            )),
            (13, _merge(
                _wings_sym(
                    upper_flap=-12.0,
                    upper_sweep=20.0,
                    upper_twist=-14.0,
                    fore_flap=-5.0,
                    fore_sweep=-9.0,
                    fore_twist=-7.0,
                    hand_flap=-5.0,
                    hand_sweep=28.0,
                    tip_flap=3.0,
                    tip_sweep=9.0,
                ),
                {
                    "hips": {"loc": (0.0, 0.0, 0.006), "rot": (57.0, 0.0, -2.0)},
                    "spine": {"rot": (13.0, 0.0, 0.0)},
                    "chest": {"rot": (4.0, 0.0, 0.0)},
                    "neck": {"rot": (-49.0, 2.0, 2.0)},
                    "head": {"rot": (-13.0, 2.0, 2.0)},
                    "jaw": {"rot": (10.0, 0.0, 0.0)},
                    "thigh_L": {"rot": (65.0, 0.0, 0.0)},
                    "thigh_R": {"rot": (65.0, 0.0, 0.0)},
                    "shin_L": {"rot": (-27.0, 0.0, 0.0)},
                    "shin_R": {"rot": (-27.0, 0.0, 0.0)},
                    "foot_L": {"rot": (33.0, 0.0, 0.0)},
                    "foot_R": {"rot": (33.0, 0.0, 0.0)},
                    "tail_01": {"rot": (-5.0, 0.0, -4.0)},
                    "tail_02": {"rot": (-3.0, 0.0, -5.0)},
                },
            )),
            (19, _merge(
                _wings_sym(
                    upper_flap=-17.0,
                    upper_sweep=24.0,
                    upper_twist=-17.0,
                    fore_flap=-7.0,
                    fore_sweep=-11.0,
                    fore_twist=-8.0,
                    hand_flap=-6.0,
                    hand_sweep=33.0,
                    tip_flap=5.0,
                    tip_sweep=11.0,
                ),
                {
                    "hips": {"loc": (0.0, -0.003, 0.011), "rot": (59.0, 0.0, -3.0)},
                    "spine": {"rot": (15.0, 0.0, 0.0)},
                    "chest": {"rot": (5.0, 0.0, 0.0)},
                    "neck": {"rot": (-51.0, 3.0, 2.0)},
                    "head": {"rot": (-15.0, 3.0, 2.0)},
                    "jaw": {"rot": (15.0, 0.0, 0.0)},
                    "thigh_L": {"rot": (67.0, 0.0, 0.0)},
                    "thigh_R": {"rot": (67.0, 0.0, 0.0)},
                    "shin_L": {"rot": (-29.0, 0.0, 0.0)},
                    "shin_R": {"rot": (-29.0, 0.0, 0.0)},
                    "foot_L": {"rot": (35.0, 0.0, 0.0)},
                    "foot_R": {"rot": (35.0, 0.0, 0.0)},
                    "tail_01": {"rot": (-7.0, 0.0, -3.0)},
                    "tail_02": {"rot": (-5.0, 0.0, -4.0)},
                },
            )),
            (24, _ptero_dive_base),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"wing_fold_drape": 0.0, "brow_fierce": 0.72}),
            (12, {"wing_fold_drape": 0.0, "brow_fierce": 0.80}),
            (24, {"wing_fold_drape": 0.0, "brow_fierce": 0.72}),
        ],
    )

    # 41. fish_lunge_snap (20f / 0.83s one-shot) — Wide-beak strike lunge -> crisp beak snap & hawk air-brake wing flare -> power pull-out!
    _ptero_gulp_handoff = _merge(
        _wings_sym(
            upper_flap=6.0,
            upper_sweep=5.0,
            upper_twist=-2.0,
            fore_flap=3.0,
            fore_sweep=3.0,
            hand_flap=-1.0,
            hand_sweep=7.0,
            tip_flap=6.0,
            tip_sweep=6.0,
        ),
        {
            "hips": {"loc": (0.0, 0.0, 0.010), "rot": (48.0, 0.0, 0.0)},
            "spine": {"rot": (12.0, 0.0, 0.0)},
            "neck": {"rot": (-46.0, 0.0, 0.0)},
            "head": {"rot": (-14.0, 0.0, 0.0)},
            "jaw": {"rot": (8.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
            "thigh_L": {"rot": (58.0, 0.0, 0.0)},
            "thigh_R": {"rot": (58.0, 0.0, 0.0)},
            "shin_L": {"rot": (-22.0, 0.0, 0.0)},
            "shin_R": {"rot": (-22.0, 0.0, 0.0)},
            "foot_L": {"rot": (28.0, 0.0, 0.0)},
            "foot_R": {"rot": (28.0, 0.0, 0.0)},
            "tail_01": {"rot": (0.0, 0.0, 0.0)},
            "tail_02": {"rot": (0.0, 0.0, 0.0)},
        },
    )
    _build_clip(
        arm_obj,
        "fish_lunge_snap",
        20,
        [
            (1, _merge(
                _wings_sym(
                    upper_flap=4.0,
                    upper_sweep=10.0,
                    upper_twist=-4.0,
                    fore_flap=2.0,
                    fore_sweep=-2.0,
                    hand_flap=-2.0,
                    hand_sweep=12.0,
                    tip_flap=5.0,
                    tip_sweep=6.0,
                ),
                {
                    "hips": {"loc": (0.0, 0.0, 0.008), "rot": (50.0, 0.0, 0.0)},
                    "spine": {"rot": (12.0, 0.0, 0.0)},
                    "neck": {"rot": (-44.0, 0.0, 0.0)},
                    "head": {"rot": (-12.0, 0.0, 0.0)},
                    "jaw": {"rot": (14.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                    "thigh_L": {"rot": (56.0, 0.0, 0.0)},
                    "thigh_R": {"rot": (56.0, 0.0, 0.0)},
                    "shin_L": {"rot": (-22.0, 0.0, 0.0)},
                    "shin_R": {"rot": (-22.0, 0.0, 0.0)},
                    "foot_L": {"rot": (26.0, 0.0, 0.0)},
                    "foot_R": {"rot": (26.0, 0.0, 0.0)},
                    "tail_01": {"rot": (-4.0, 0.0, 0.0)},
                },
            )),
            (4, _merge(
                _wings_sym(
                    upper_flap=28.0,
                    upper_sweep=-8.0,
                    upper_twist=16.0,
                    fore_flap=12.0,
                    fore_sweep=-6.0,
                    hand_flap=2.0,
                    hand_sweep=4.0,
                    tip_flap=10.0,
                    tip_sweep=4.0,
                ),
                {
                    # WIDE-OPEN BEAK STRIKE LUNGE!
                    "hips": {"loc": (0.0, -0.018, 0.014), "rot": (44.0, 0.0, 0.0)},
                    "spine": {"rot": (10.0, 0.0, 0.0)},
                    "neck": {"rot": (-32.0, 0.0, 0.0)},
                    "head": {"rot": (-10.0, 0.0, 0.0)},
                    "jaw": {"rot": (38.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                    "thigh_L": {"rot": (38.0, 0.0, 0.0)},
                    "thigh_R": {"rot": (38.0, 0.0, 0.0)},
                    "shin_L": {"rot": (-10.0, 0.0, 0.0)},
                    "shin_R": {"rot": (-10.0, 0.0, 0.0)},
                    "foot_L": {"rot": (10.0, 0.0, 0.0)},
                    "foot_R": {"rot": (10.0, 0.0, 0.0)},
                    "tail_01": {"rot": (8.0, 0.0, 0.0)},
                },
            )),
            (8, _merge(
                _wings_sym(
                    upper_flap=38.0,
                    upper_sweep=-18.0,
                    upper_twist=24.0,
                    fore_flap=16.0,
                    fore_sweep=-10.0,
                    hand_flap=8.0,
                    hand_sweep=-4.0,
                    tip_flap=14.0,
                    tip_sweep=0.0,
                ),
                {
                    # SNATCH CLAMP + HAWK AIR-BRAKE WING FLARE!
                    "hips": {"loc": (0.0, 0.008, 0.036), "rot": (24.0, 0.0, 0.0)},
                    "spine": {"rot": (2.0, 0.0, 0.0)},
                    "neck": {"rot": (-22.0, 0.0, 0.0)},
                    "head": {"rot": (-6.0, 0.0, 4.0)},
                    "jaw": {"rot": (6.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (22.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (22.0, 0.0, 0.0)},
                    "thigh_L": {"rot": (22.0, 0.0, 0.0)},
                    "thigh_R": {"rot": (22.0, 0.0, 0.0)},
                    "shin_L": {"rot": (-6.0, 0.0, 0.0)},
                    "shin_R": {"rot": (-6.0, 0.0, 0.0)},
                    "foot_L": {"rot": (4.0, 0.0, 0.0)},
                    "foot_R": {"rot": (4.0, 0.0, 0.0)},
                    "tail_01": {"rot": (16.0, 0.0, 8.0)},
                },
            )),
            (13, _merge(
                _wings_sym(
                    upper_flap=-20.0,
                    upper_sweep=-4.0,
                    upper_twist=-10.0,
                    fore_flap=-10.0,
                    fore_sweep=2.0,
                    hand_flap=-6.0,
                    hand_sweep=12.0,
                    tip_flap=10.0,
                    tip_sweep=8.0,
                ),
                {
                    # POWER PULL-OUT DOWNSTROKE!
                    "hips": {"loc": (0.0, 0.0, 0.024), "rot": (40.0, 0.0, 0.0)},
                    "spine": {"rot": (10.0, 0.0, 0.0)},
                    "neck": {"rot": (-38.0, 0.0, 0.0)},
                    "head": {"rot": (-12.0, 0.0, -3.0)},
                    "jaw": {"rot": (7.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                    "thigh_L": {"rot": (50.0, 0.0, 0.0)},
                    "thigh_R": {"rot": (50.0, 0.0, 0.0)},
                    "shin_L": {"rot": (-18.0, 0.0, 0.0)},
                    "shin_R": {"rot": (-18.0, 0.0, 0.0)},
                    "foot_L": {"rot": (22.0, 0.0, 0.0)},
                    "foot_R": {"rot": (22.0, 0.0, 0.0)},
                    "tail_01": {"rot": (4.0, 0.0, -6.0)},
                },
            )),
            (20, _ptero_gulp_handoff),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"wing_fold_drape": 0.0, "brow_fierce": 0.72, "happy_smile": 0.0}),
            (4, {"wing_fold_drape": 0.0, "brow_fierce": 0.88, "happy_smile": 0.0}),
            (8, {"wing_fold_drape": 0.0, "brow_fierce": 0.0, "happy_smile": 0.85}),
            (20, {"wing_fold_drape": 0.0, "brow_fierce": 0.0, "happy_smile": 0.90}),
        ],
    )

    # 42. fish_gulp_soar (36f / 1.50s one-shot) — Proud mid-air fish-tail wiggle -> skyward raptor toss-gulp -> beaming wing surge -> silky fly_glide settle!
    _ptero_glide_match = _merge(
        _wings_sym(
            upper_flap=8.0,
            upper_sweep=6.0,
            upper_twist=-3.0,
            fore_flap=3.0,
            fore_sweep=4.0,
            hand_flap=-2.0,
            hand_sweep=6.0,
            tip_flap=6.0,
            tip_sweep=6.0,
        ),
        {
            "hips": {"loc": (0.0, 0.0, 0.0), "rot": (52.0, 0.0, -2.0)},
            "spine": {"rot": (12.0, 0.0, 0.0)},
            "neck": {"rot": (-48.0, 4.0, 2.0)},
            "head": {"rot": (-16.0, 6.0, 3.0)},
            "jaw": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
            "thigh_L": {"rot": (58.0, 0.0, 0.0)},
            "thigh_R": {"rot": (58.0, 0.0, 0.0)},
            "shin_L": {"rot": (-22.0, 0.0, 0.0)},
            "shin_R": {"rot": (-22.0, 0.0, 0.0)},
            "foot_L": {"rot": (28.0, 0.0, 0.0)},
            "foot_R": {"rot": (28.0, 0.0, 0.0)},
            "tail_01": {"rot": (-4.0, 0.0, -3.0)},
            "tail_02": {"rot": (0.0, 0.0, 0.0)},
        },
    )
    _build_clip(
        arm_obj,
        "fish_gulp_soar",
        36,
        [
            (1, _ptero_gulp_handoff),
            (5, _merge(
                _wings_sym(
                    upper_flap=20.0,
                    upper_sweep=5.0,
                    upper_twist=4.0,
                    fore_flap=8.0,
                    fore_sweep=4.0,
                    hand_flap=2.0,
                    hand_sweep=8.0,
                    tip_flap=10.0,
                    tip_sweep=6.0,
                ),
                {
                    # Proud hold + cheeky head shimmy right with wiggling fish tail!
                    "hips": {"loc": (0.0, 0.0, 0.014), "rot": (46.0, 0.0, 5.0)},
                    "spine": {"rot": (11.0, 0.0, 0.0)},
                    "neck": {"rot": (-44.0, 6.0, 6.0)},
                    "head": {"rot": (-14.0, 8.0, 10.0)},
                    "jaw": {"rot": (8.0, 0.0, 0.0)},
                    "thigh_L": {"rot": (58.0, 0.0, 0.0)},
                    "thigh_R": {"rot": (58.0, 0.0, 0.0)},
                    "shin_L": {"rot": (-22.0, 0.0, 0.0)},
                    "shin_R": {"rot": (-22.0, 0.0, 0.0)},
                    "foot_L": {"rot": (28.0, 0.0, 0.0)},
                    "foot_R": {"rot": (28.0, 0.0, 0.0)},
                    "tail_01": {"rot": (2.0, 0.0, -8.0)},
                },
            )),
            (9, _merge(
                _wings_sym(
                    upper_flap=18.0,
                    upper_sweep=6.0,
                    upper_twist=3.0,
                    fore_flap=7.0,
                    fore_sweep=4.0,
                    hand_flap=1.0,
                    hand_sweep=8.0,
                    tip_flap=9.0,
                    tip_sweep=6.0,
                ),
                {
                    # Proud shimmy left + quick coil before skyward gulp toss!
                    "hips": {"loc": (0.0, 0.0, 0.012), "rot": (46.0, 0.0, -5.0)},
                    "spine": {"rot": (11.0, 0.0, 0.0)},
                    "neck": {"rot": (-42.0, -6.0, -6.0)},
                    "head": {"rot": (-10.0, -8.0, -8.0)},
                    "jaw": {"rot": (10.0, 0.0, 0.0)},
                    "thigh_L": {"rot": (58.0, 0.0, 0.0)},
                    "thigh_R": {"rot": (58.0, 0.0, 0.0)},
                    "shin_L": {"rot": (-22.0, 0.0, 0.0)},
                    "shin_R": {"rot": (-22.0, 0.0, 0.0)},
                    "foot_L": {"rot": (28.0, 0.0, 0.0)},
                    "foot_R": {"rot": (28.0, 0.0, 0.0)},
                    "tail_01": {"rot": (2.0, 0.0, 8.0)},
                },
            )),
            (13, _merge(
                _wings_sym(
                    upper_flap=26.0,
                    upper_sweep=2.0,
                    upper_twist=8.0,
                    fore_flap=10.0,
                    fore_sweep=2.0,
                    hand_flap=3.0,
                    hand_sweep=6.0,
                    tip_flap=12.0,
                    tip_sweep=6.0,
                ),
                {
                    # SKYWARD RAPTOR FISH-TOSS!
                    "hips": {"loc": (0.0, 0.0, 0.020), "rot": (36.0, 0.0, 0.0)},
                    "spine": {"rot": (6.0, 0.0, 0.0)},
                    "neck": {"rot": (-62.0, 0.0, 0.0)},
                    "head": {"rot": (-32.0, 0.0, 0.0)},
                    "jaw": {"rot": (34.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                    "thigh_L": {"rot": (54.0, 0.0, 0.0)},
                    "thigh_R": {"rot": (54.0, 0.0, 0.0)},
                    "shin_L": {"rot": (-20.0, 0.0, 0.0)},
                    "shin_R": {"rot": (-20.0, 0.0, 0.0)},
                    "foot_L": {"rot": (24.0, 0.0, 0.0)},
                    "foot_R": {"rot": (24.0, 0.0, 0.0)},
                    "tail_01": {"rot": (8.0, 0.0, 0.0)},
                },
            )),
            (17, _merge(
                _wings_sym(
                    upper_flap=14.0,
                    upper_sweep=6.0,
                    upper_twist=2.0,
                    fore_flap=6.0,
                    fore_sweep=4.0,
                    hand_flap=0.0,
                    hand_sweep=8.0,
                    tip_flap=8.0,
                    tip_sweep=6.0,
                ),
                {
                    # BIG BLISSFUL GULP! (puffed cheeks + happy squeezed eyes!)
                    "hips": {"loc": (0.0, 0.0, 0.016), "rot": (42.0, 0.0, 0.0)},
                    "spine": {"rot": (10.0, 0.0, 0.0)},
                    "neck": {"rot": (-52.0, 0.0, 4.0)},
                    "head": {"rot": (-18.0, 0.0, 6.0)},
                    "jaw": {"rot": (2.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (58.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (58.0, 0.0, 0.0)},
                    "thigh_L": {"rot": (56.0, 0.0, 0.0)},
                    "thigh_R": {"rot": (56.0, 0.0, 0.0)},
                    "shin_L": {"rot": (-22.0, 0.0, 0.0)},
                    "shin_R": {"rot": (-22.0, 0.0, 0.0)},
                    "foot_L": {"rot": (26.0, 0.0, 0.0)},
                    "foot_R": {"rot": (26.0, 0.0, 0.0)},
                    "tail_01": {"rot": (6.0, 0.0, 10.0)},
                },
            )),
            (22, _merge(
                _wings_sym(
                    upper_flap=-22.0,
                    upper_sweep=-6.0,
                    upper_twist=-10.0,
                    fore_flap=-10.0,
                    fore_sweep=2.0,
                    hand_flap=-6.0,
                    hand_sweep=10.0,
                    tip_flap=10.0,
                    tip_sweep=8.0,
                ),
                {
                    # JOYFUL VICTORY POWER DOWNSTROKE & BEAMING CHIRP!
                    "hips": {"loc": (0.0, 0.0, 0.026), "rot": (44.0, 0.0, -4.0)},
                    "spine": {"rot": (10.0, 0.0, 0.0)},
                    "neck": {"rot": (-44.0, -4.0, -4.0)},
                    "head": {"rot": (-12.0, -6.0, -6.0)},
                    "jaw": {"rot": (18.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                    "thigh_L": {"rot": (58.0, 0.0, 0.0)},
                    "thigh_R": {"rot": (58.0, 0.0, 0.0)},
                    "shin_L": {"rot": (-22.0, 0.0, 0.0)},
                    "shin_R": {"rot": (-22.0, 0.0, 0.0)},
                    "foot_L": {"rot": (28.0, 0.0, 0.0)},
                    "foot_R": {"rot": (28.0, 0.0, 0.0)},
                    "tail_01": {"rot": (6.0, 0.0, 14.0)},
                },
            )),
            (28, _merge(
                _wings_sym(
                    upper_flap=28.0,
                    upper_sweep=4.0,
                    upper_twist=10.0,
                    fore_flap=12.0,
                    fore_sweep=3.0,
                    hand_flap=2.0,
                    hand_sweep=6.0,
                    tip_flap=12.0,
                    tip_sweep=6.0,
                ),
                {
                    # PROUD HIGH VICTORY WING-ARCH!
                    "hips": {"loc": (0.0, 0.0, 0.018), "rot": (46.0, 0.0, 4.0)},
                    "spine": {"rot": (11.0, 0.0, 0.0)},
                    "neck": {"rot": (-46.0, 4.0, 4.0)},
                    "head": {"rot": (-14.0, 6.0, 6.0)},
                    "jaw": {"rot": (20.0, 0.0, 0.0)},
                    "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                    "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                    "thigh_L": {"rot": (58.0, 0.0, 0.0)},
                    "thigh_R": {"rot": (58.0, 0.0, 0.0)},
                    "shin_L": {"rot": (-22.0, 0.0, 0.0)},
                    "shin_R": {"rot": (-22.0, 0.0, 0.0)},
                    "foot_L": {"rot": (28.0, 0.0, 0.0)},
                    "foot_R": {"rot": (28.0, 0.0, 0.0)},
                    "tail_01": {"rot": (4.0, 0.0, -12.0)},
                },
            )),
            (36, _ptero_glide_match),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"wing_fold_drape": 0.0, "happy_smile": 0.90, "puff_cheeks": 0.0, "blink_crescent": 0.0}),
            (9, {"wing_fold_drape": 0.0, "happy_smile": 0.92, "puff_cheeks": 0.0, "blink_crescent": 0.0}),
            (13, {"wing_fold_drape": 0.0, "happy_smile": 0.95, "puff_cheeks": 0.0, "blink_crescent": 0.0}),
            (17, {"wing_fold_drape": 0.0, "happy_smile": 1.00, "puff_cheeks": 0.88, "blink_crescent": 0.80}),
            (22, {"wing_fold_drape": 0.0, "happy_smile": 1.00, "puff_cheeks": 0.0, "blink_crescent": 0.0}),
            (28, {"wing_fold_drape": 0.0, "happy_smile": 0.95, "puff_cheeks": 0.0, "blink_crescent": 0.0}),
            (36, {"wing_fold_drape": 0.0, "happy_smile": 0.55, "puff_cheeks": 0.0, "blink_crescent": 0.0}),
        ],
    )

    # 43. talon_snatch (20f / 0.83s one-shot) — Osprey talons-forward skim-snatch -> clutch -> power climb (TREASURE_SWOOP)!
    _build_clip(
        arm_obj,
        "talon_snatch",
        20,
        [
            (1, _merge(
                _wings_sym(
                    upper_flap=6.0,
                    upper_sweep=10.0,
                    upper_twist=-4.0,
                    fore_flap=2.0,
                    fore_sweep=-2.0,
                    hand_flap=-2.0,
                    hand_sweep=12.0,
                    tip_flap=5.0,
                    tip_sweep=6.0,
                ),
                {
                    "hips": {"loc": (0.0, 0.0, 0.008), "rot": (50.0, 0.0, 0.0)},
                    "spine": {"rot": (12.0, 0.0, 0.0)},
                    "neck": {"rot": (-44.0, 0.0, 0.0)},
                    "head": {"rot": (-12.0, 0.0, 0.0)},
                    "jaw": {"rot": (8.0, 0.0, 0.0)},
                    "thigh_L": {"rot": (54.0, 0.0, 0.0)},
                    "thigh_R": {"rot": (54.0, 0.0, 0.0)},
                    "shin_L": {"rot": (-20.0, 0.0, 0.0)},
                    "shin_R": {"rot": (-20.0, 0.0, 0.0)},
                    "foot_L": {"rot": (24.0, 0.0, 0.0)},
                    "foot_R": {"rot": (24.0, 0.0, 0.0)},
                    "tail_01": {"rot": (-4.0, 0.0, 0.0)},
                },
            )),
            (5, _merge(
                _wings_sym(
                    upper_flap=34.0,
                    upper_sweep=-14.0,
                    upper_twist=20.0,
                    fore_flap=14.0,
                    fore_sweep=-8.0,
                    hand_flap=4.0,
                    hand_sweep=-2.0,
                    tip_flap=12.0,
                    tip_sweep=2.0,
                ),
                {
                    # OSPREY AIR-BRAKE FLARE + FORWARD-REACHING OPEN TALONS!
                    "hips": {"loc": (0.0, -0.010, 0.024), "rot": (20.0, 0.0, 0.0)},
                    "spine": {"rot": (2.0, 0.0, 0.0)},
                    "neck": {"rot": (-8.0, 0.0, 0.0)},
                    "head": {"rot": (12.0, 0.0, 0.0)},
                    "jaw": {"rot": (14.0, 0.0, 0.0)},
                    "thigh_L": {"rot": (-46.0, 0.0, 0.0)},
                    "thigh_R": {"rot": (-46.0, 0.0, 0.0)},
                    "shin_L": {"rot": (16.0, 0.0, 0.0)},
                    "shin_R": {"rot": (16.0, 0.0, 0.0)},
                    "foot_L": {"rot": (-22.0, 0.0, 0.0)},
                    "foot_R": {"rot": (-22.0, 0.0, 0.0)},
                    "tail_01": {"rot": (14.0, 0.0, 0.0)},
                },
            )),
            (9, _merge(
                _wings_sym(
                    upper_flap=40.0,
                    upper_sweep=-18.0,
                    upper_twist=24.0,
                    fore_flap=16.0,
                    fore_sweep=-10.0,
                    hand_flap=8.0,
                    hand_sweep=-4.0,
                    tip_flap=14.0,
                    tip_sweep=0.0,
                ),
                {
                    # TALONS CLUTCH THE GEM + TRIUMPHANT SQUAWK!
                    "hips": {"loc": (0.0, 0.004, 0.036), "rot": (24.0, 0.0, 0.0)},
                    "spine": {"rot": (4.0, 0.0, 0.0)},
                    "neck": {"rot": (-22.0, 0.0, 0.0)},
                    "head": {"rot": (-4.0, 0.0, 4.0)},
                    "jaw": {"rot": (22.0, 0.0, 0.0)},
                    "thigh_L": {"rot": (-20.0, 0.0, 0.0)},
                    "thigh_R": {"rot": (-20.0, 0.0, 0.0)},
                    "shin_L": {"rot": (42.0, 0.0, 0.0)},
                    "shin_R": {"rot": (42.0, 0.0, 0.0)},
                    "foot_L": {"rot": (32.0, 0.0, 0.0)},
                    "foot_R": {"rot": (32.0, 0.0, 0.0)},
                    "tail_01": {"rot": (16.0, 0.0, 8.0)},
                },
            )),
            (14, _merge(
                _wings_sym(
                    upper_flap=-26.0,
                    upper_sweep=-6.0,
                    upper_twist=-12.0,
                    fore_flap=-12.0,
                    fore_sweep=2.0,
                    hand_flap=-6.0,
                    hand_sweep=10.0,
                    tip_flap=10.0,
                    tip_sweep=8.0,
                ),
                {
                    # MASSIVE POWER CLIMB DOWNSTROKE!
                    "hips": {"loc": (0.0, 0.0, 0.022), "rot": (42.0, 0.0, 0.0)},
                    "spine": {"rot": (10.0, 0.0, 0.0)},
                    "neck": {"rot": (-38.0, 0.0, 0.0)},
                    "head": {"rot": (-12.0, 0.0, -3.0)},
                    "jaw": {"rot": (16.0, 0.0, 0.0)},
                    "thigh_L": {"rot": (34.0, 0.0, 0.0)},
                    "thigh_R": {"rot": (34.0, 0.0, 0.0)},
                    "shin_L": {"rot": (30.0, 0.0, 0.0)},
                    "shin_R": {"rot": (30.0, 0.0, 0.0)},
                    "foot_L": {"rot": (28.0, 0.0, 0.0)},
                    "foot_R": {"rot": (28.0, 0.0, 0.0)},
                    "tail_01": {"rot": (4.0, 0.0, -6.0)},
                },
            )),
            (20, _merge(
                _wings_sym(
                    upper_flap=10.0,
                    upper_sweep=8.0,
                    upper_twist=0.0,
                    fore_flap=4.0,
                    fore_sweep=4.0,
                    hand_flap=0.0,
                    hand_sweep=10.0,
                    tip_flap=6.0,
                    tip_sweep=6.0,
                ),
                {
                    "hips": {"loc": (0.0, 0.0, 0.010), "rot": (50.0, 0.0, 0.0)},
                    "spine": {"rot": (12.0, 0.0, 0.0)},
                    "neck": {"rot": (-46.0, 0.0, 0.0)},
                    "head": {"rot": (-14.0, 0.0, 0.0)},
                    "jaw": {"rot": (4.0, 0.0, 0.0)},
                    "thigh_L": {"rot": (46.0, 0.0, 0.0)},
                    "thigh_R": {"rot": (46.0, 0.0, 0.0)},
                    "shin_L": {"rot": (18.0, 0.0, 0.0)},
                    "shin_R": {"rot": (18.0, 0.0, 0.0)},
                    "foot_L": {"rot": (28.0, 0.0, 0.0)},
                    "foot_R": {"rot": (28.0, 0.0, 0.0)},
                    "tail_01": {"rot": (0.0, 0.0, 0.0)},
                },
            )),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"wing_fold_drape": 0.0, "brow_fierce": 0.65, "happy_smile": 0.0}),
            (5, {"wing_fold_drape": 0.0, "brow_fierce": 0.85, "happy_smile": 0.0}),
            (9, {"wing_fold_drape": 0.0, "brow_fierce": 0.0, "happy_smile": 0.90}),
            (20, {"wing_fold_drape": 0.0, "brow_fierce": 0.0, "happy_smile": 0.70}),
        ],
    )

    # 44. tower_bash (44f / 1.833s one-shot) — Smooth wing unfurl + dramatic forward wing-gust & beak-poke bash!
    _build_clip(
        arm_obj,
        "tower_bash",
        44,
        [
            (1, _ptero_boop_neutral),
            (7, _merge(
                # Intermediate unfurl keyframe (zero arm-through-membrane clipping!)
                _folded_wings(0.52, droop=6),
                {
                    "hips": {"loc": (0.0, 0.006, 0.004), "rot": (-6.0, 0.0, 0.0)},
                    "spine": {"rot": (-4.0, 0.0, 0.0)},
                    "neck": {"rot": (-10.0, 0.0, 0.0)},
                    "head": {"rot": (-6.0, 4.0, 4.0)},
                    "jaw": {"rot": (8.0, 0.0, 0.0)},
                    "tail_01": {"rot": (6.0, 0.0, -10.0)},
                },
            )),
            (14, _merge(
                # Dramatic wings-drawn-back wind-up crouching at the wooden block tower!
                _wings_sym(
                    upper_flap=16.0,
                    upper_sweep=24.0,
                    upper_twist=8.0,
                    fore_flap=6.0,
                    fore_sweep=10.0,
                    hand_flap=4.0,
                    hand_sweep=14.0,
                    tip_flap=4.0,
                    tip_sweep=8.0,
                ),
                {
                    "hips": {"loc": (0.0, 0.014, 0.008), "rot": (-10.0, 0.0, 0.0)},
                    "spine": {"rot": (-6.0, 0.0, 0.0)},
                    "neck": {"rot": (-12.0, 0.0, 0.0)},
                    "head": {"rot": (-4.0, 0.0, 0.0)},
                    "jaw": {"rot": (12.0, 0.0, 0.0)},
                    "tail_01": {"rot": (8.0, 0.0, 14.0)},
                },
            )),
            (22, _merge(
                # IMPACT PEAK (f22 = 0.92s): Big double-wing forward WHOOSH gust + cheeky beak-poke!
                _wings_sym(
                    upper_flap=-12.0,
                    upper_sweep=-20.0,
                    upper_twist=-12.0,
                    fore_flap=-8.0,
                    fore_sweep=-10.0,
                    hand_flap=-6.0,
                    hand_sweep=-6.0,
                    tip_flap=4.0,
                    tip_sweep=4.0,
                ),
                {
                    "hips": {"loc": (0.0, -0.022, 0.014), "rot": (16.0, 0.0, 0.0)},
                    "spine": {"rot": (8.0, 0.0, 0.0)},
                    "neck": {"rot": (10.0, 0.0, 0.0)},
                    "head": {"rot": (8.0, 0.0, 0.0)},
                    "jaw": {"rot": (24.0, 0.0, 0.0)},
                    "tail_01": {"rot": (14.0, 0.0, -18.0)},
                    "tail_02": {"rot": (12.0, 0.0, -20.0)},
                },
            )),
            (30, _merge(
                # Celebratory bounce + intermediate wing tuck!
                _folded_wings(0.45, droop=6),
                {
                    "hips": {"loc": (0.0, -0.006, 0.020), "rot": (-4.0, 0.0, 0.0)},
                    "spine": {"rot": (-2.0, 0.0, 0.0)},
                    "neck": {"rot": (-6.0, 4.0, 6.0)},
                    "head": {"rot": (-4.0, 6.0, 8.0)},
                    "jaw": {"rot": (18.0, 0.0, 0.0)},
                    "tail_01": {"rot": (12.0, 0.0, 18.0)},
                    "tail_02": {"rot": (10.0, 0.0, 20.0)},
                },
            )),
            (37, _merge(
                _folded_wings(0.84, droop=4),
                {
                    "hips": {"loc": (0.0, 0.0, 0.004), "rot": (2.0, 0.0, 0.0)},
                    "neck": {"rot": (0.0, -3.0, -4.0)},
                    "head": {"rot": (0.0, -4.0, -4.0)},
                    "jaw": {"rot": (10.0, 0.0, 0.0)},
                    "tail_01": {"rot": (6.0, 0.0, -10.0)},
                },
            )),
            (44, _ptero_boop_neutral),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"wing_fold_drape": 0.96, "happy_smile": 0.35, "brow_fierce": 0.0}),
            (7, {"wing_fold_drape": 0.45, "happy_smile": 0.45, "brow_fierce": 0.40}),
            (14, {"wing_fold_drape": 0.0, "happy_smile": 0.55, "brow_fierce": 0.60}),
            (22, {"wing_fold_drape": 0.0, "happy_smile": 1.0, "brow_fierce": 0.10}),
            (30, {"wing_fold_drape": 0.40, "happy_smile": 1.0, "blink_crescent": 0.55}),
            (37, {"wing_fold_drape": 0.85, "happy_smile": 0.75, "blink_crescent": 0.0}),
            (44, {"wing_fold_drape": 0.96, "happy_smile": 0.35, "blink_crescent": 0.0}),
        ],
    )

    arm_obj.animation_data.action = None
    _reset_pose(arm_obj)
