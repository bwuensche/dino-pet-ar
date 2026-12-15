"""
27-bone Armature & 25-clip Studio NLA Animation Contract for Lagoon Teal Baby T-Rex (rex_baby).
Strictly compliant with docs/ASSET_PIPELINE.md and .agents/skills/studio-3d-asset-workflow/SKILL.md
(Three.js WebXR + Meta Quest 3 + Godot 4 OpenXR compatible).

Verified local bone rotation signs in Blender 5.2:
- `jaw` uses `align_up=(0, 0, -1)` so +rotX (+18..+44 deg) opens lower jaw cleanly DOWNWARD.
- `eyelid_L/R` point directly along each eye's `EYE_LOOK_L/R` with `align_up=(0, 0, -1)` so
  +rotX (+64..+72 deg) sweeps each curved Pixar upper eyelid cleanly DOWNWARD across its iris!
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
    "band_jam",
    # Dedicated Playdate Joy Pack social clips:
    "buddy_boop",
    "buddy_cheer",
    "parade_march",
    "photo_pose",
    "startle_giggle",
    "cuddle_nuzzle",
    "pass_toss",
    # Baby T-Rex signature Tug-of-War Rope clips:
    "tug_pull",
    "tug_tumble",
    # Living Room Block Tower cheeky bash clip:
    "tower_bash",
)

EYE_CENTER_L = Vector((0.041, -0.056, 0.330))
EYE_LOOK_L = Vector((0.35, -0.935, 0.02)).normalized()
EYE_CENTER_R = Vector((-0.041, -0.056, 0.330))
EYE_LOOK_R = Vector((-0.35, -0.935, 0.02)).normalized()


def build_armature():
    arm_data = bpy.data.armatures.new("rex_baby_armature_data")
    arm_obj = bpy.data.objects.new("rex_baby_armature", arm_data)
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

    # Exact 24-bone hierarchy + 3 socket bones = 27 total (<= 32 Quest 3 GPU skinning budget!)
    add_bone("root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.06))
    add_bone("hips", (0.0, 0.012, 0.125), (0.0, 0.010, 0.165), parent="root")
    add_bone("spine", (0.0, 0.010, 0.165), (0.0, 0.004, 0.208), parent="hips", connect=True)
    add_bone("chest", (0.0, 0.004, 0.208), (0.0, -0.002, 0.245), parent="spine", connect=True)
    add_bone("neck", (0.0, -0.002, 0.245), (0.0, -0.008, 0.285), parent="chest", connect=True)
    add_bone("head", (0.0, -0.008, 0.285), (0.0, -0.044, 0.355), parent="neck", connect=True)

    # Articulated smiling jaw & eye-aligned Pixar eyelids (align_up=(0, 0, -1) -> +rotX moves DOWNWARD!)
    add_bone("jaw", (0.0, -0.026, 0.286), (0.0, -0.098, 0.278), parent="head", align_up=(0.0, 0.0, -1.0))
    add_bone("eye_L", EYE_CENTER_L, EYE_CENTER_L + EYE_LOOK_L * 0.024, parent="head")
    add_bone("eye_R", EYE_CENTER_R, EYE_CENTER_R + EYE_LOOK_R * 0.024, parent="head")
    add_bone(
        "eyelid_L",
        EYE_CENTER_L,
        EYE_CENTER_L + EYE_LOOK_L * 0.022,
        parent="head",
        align_up=(0.0, 0.0, -1.0),
    )
    add_bone(
        "eyelid_R",
        EYE_CENTER_R,
        EYE_CENTER_R + EYE_LOOK_R * 0.022,
        parent="head",
        align_up=(0.0, 0.0, -1.0),
    )

    # Mandatory attachment sockets
    add_bone("socket_mouth", (0.0, -0.094, 0.294), (0.0, -0.116, 0.294), parent="head")
    add_bone("socket_hat", (0.0, -0.008, 0.376), (0.0, -0.008, 0.406), parent="head")
    add_bone("socket_neck", (0.0, -0.012, 0.246), (0.0, -0.042, 0.246), parent="chest")

    # Stubby arms
    for side, sign in [("L", 1.0), ("R", -1.0)]:
        add_bone(f"arm_{side}", (sign * 0.050, -0.018, 0.212), (sign * 0.056, -0.044, 0.194), parent="chest")
        add_bone(
            f"forearm_{side}",
            (sign * 0.056, -0.044, 0.194),
            (sign * 0.054, -0.068, 0.184),
            parent=f"arm_{side}",
            connect=True,
        )

    # Tail chain
    add_bone("tail_01", (0.0, 0.054, 0.122), (0.0, 0.118, 0.116), parent="hips")
    add_bone("tail_02", (0.0, 0.118, 0.116), (0.0, 0.172, 0.138), parent="tail_01", connect=True)
    add_bone("tail_03", (0.0, 0.172, 0.138), (0.0, 0.214, 0.192), parent="tail_02", connect=True)

    # Hind legs
    for side, sign in [("L", 1.0), ("R", -1.0)]:
        add_bone(f"thigh_{side}", (sign * 0.054, 0.010, 0.124), (sign * 0.054, 0.020, 0.070), parent="hips")
        add_bone(
            f"shin_{side}",
            (sign * 0.054, 0.020, 0.070),
            (sign * 0.054, 0.012, 0.022),
            parent=f"thigh_{side}",
            connect=True,
        )
        add_bone(
            f"foot_{side}",
            (sign * 0.054, 0.012, 0.022),
            (sign * 0.054, -0.036, 0.010),
            parent=f"shin_{side}",
            connect=True,
        )

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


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
    """Applies smooth Bezier interpolation + cyclic wrap-around tangent continuity on loops."""
    for fc in _iter_action_fcurves(action, slot):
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

    track = arm_obj.animation_data.nla_tracks.new()
    track.name = clip_name
    strip = track.strips.new(name=clip_name, start=1, action=action)
    strip.action_frame_start = 1
    strip.action_frame_end = frame_end
    strip.frame_end = frame_end
    arm_obj.animation_data.action = None
    _reset_pose(arm_obj)

    # Synchronized Pixar facial morph animation merged into the exact same glTF clip name!
    if mesh_obj is not None and mesh_obj.data.shape_keys is not None and morph_keys:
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

        for kb in sk_data.key_blocks[1:]:
            kb.value = 0.0
        for frame, mdict in morph_keys:
            for kb in sk_data.key_blocks[1:]:
                kb.value = float(mdict.get(kb.name, 0.0))
                kb.keyframe_insert(data_path="value", frame=frame)

        _polish_action_fcurves(sk_action, sk_slot, is_loop=is_loop)
        sk_track = sk_data.animation_data.nla_tracks.new()
        sk_track.name = clip_name
        sk_strip = sk_track.strips.new(name=clip_name, start=1, action=sk_action)
        sk_strip.action_frame_start = 1
        sk_strip.action_frame_end = frame_end
        sk_strip.frame_end = frame_end
        sk_data.animation_data.action = None
        for kb in sk_data.key_blocks[1:]:
            kb.value = 0.0


def build_all_v1_animations(arm_obj, mesh_obj=None):
    bpy.context.scene.render.fps = 24
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"

    # 1. IDLE (60 frames = 2.5s living Pixar loop: staggered breath, cascading tail follow-through, crisp 3-frame blink!)
    _build_clip(
        arm_obj,
        "idle",
        60,
        [
            (1, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "spine": {"rot": (0.0, 0.0, 0.0)},
                "chest": {"rot": (0.0, 0.0, 0.0)},
                "head": {"rot": (0.0, 0.0, 0.0)},
                "jaw": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (0.0, 0.0, -7.0)},
                "tail_02": {"rot": (0.0, 0.0, -10.0)},
                "tail_03": {"rot": (0.0, 0.0, -11.0)},
                "arm_L": {"rot": (0.0, 0.0, 0.0)},
                "arm_R": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
            }),
            (15, {
                "hips": {"loc": (0.002, 0.0, 0.005), "rot": (-1.5, 0.0, 1.5)},
                "spine": {"rot": (1.5, 0.0, -1.0)},
                "chest": {"rot": (3.0, 0.0, 0.0)},
                "head": {"rot": (-2.5, 2.0, 3.5)},
                "tail_01": {"rot": (2.0, 0.0, 4.0)},
                "tail_02": {"rot": (2.0, 0.0, 1.0)},
                "tail_03": {"rot": (3.0, 0.0, -2.0)},
                "arm_L": {"rot": (6.0, 0.0, 2.0)},
                "arm_R": {"rot": (5.0, 0.0, -2.0)},
            }),
            (30, {
                "hips": {"loc": (0.0, 0.0, -0.001), "rot": (0.5, 0.0, 0.0)},
                "spine": {"rot": (-0.5, 0.0, 0.0)},
                "chest": {"rot": (-1.0, 0.0, 0.0)},
                "head": {"rot": (1.5, -1.5, -2.0)},
                "tail_01": {"rot": (0.0, 0.0, 9.0)},
                "tail_02": {"rot": (1.0, 0.0, 12.0)},
                "tail_03": {"rot": (2.0, 0.0, 13.0)},
                "arm_L": {"rot": (-3.0, 0.0, 0.0)},
                "arm_R": {"rot": (-3.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
            }),
            (35, {"eyelid_L": {"rot": (0.0, 0.0, 0.0)}, "eyelid_R": {"rot": (0.0, 0.0, 0.0)}}),
            (38, {"eyelid_L": {"rot": (84.0, 0.0, 0.0)}, "eyelid_R": {"rot": (84.0, 0.0, 0.0)}}),
            (41, {"eyelid_L": {"rot": (0.0, 0.0, 0.0)}, "eyelid_R": {"rot": (0.0, 0.0, 0.0)}}),
            (46, {
                "hips": {"loc": (-0.002, 0.0, 0.005), "rot": (-1.5, 0.0, -1.5)},
                "spine": {"rot": (1.5, 0.0, 1.0)},
                "chest": {"rot": (3.0, 0.0, 0.0)},
                "head": {"rot": (-2.0, -2.5, -3.5)},
                "tail_01": {"rot": (-2.0, 0.0, -3.0)},
                "tail_02": {"rot": (-2.0, 0.0, 2.0)},
                "tail_03": {"rot": (-2.0, 0.0, 6.0)},
                "arm_L": {"rot": (5.0, 0.0, 2.0)},
                "arm_R": {"rot": (6.0, 0.0, -2.0)},
            }),
            (60, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "spine": {"rot": (0.0, 0.0, 0.0)},
                "chest": {"rot": (0.0, 0.0, 0.0)},
                "head": {"rot": (0.0, 0.0, 0.0)},
                "jaw": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (0.0, 0.0, -7.0)},
                "tail_02": {"rot": (0.0, 0.0, -10.0)},
                "tail_03": {"rot": (0.0, 0.0, -11.0)},
                "arm_L": {"rot": (0.0, 0.0, 0.0)},
                "arm_R": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
            }),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.28}), (30, {"happy_smile": 0.35}), (60, {"happy_smile": 0.28})],
    )

    # 2. WALK (24 frames = 1.0s grounded waddle with lateral weight shift, flat-foot contact & lagging tail whip!)
    _build_clip(
        arm_obj,
        "walk",
        24,
        [
            # L heel-plant, R toe-off
            (1, {
                "hips": {"loc": (0.005, 0.0, 0.015), "rot": (4.0, -4.5, 4.5)},
                "spine": {"rot": (3.0, 2.0, -3.0)},
                "chest": {"rot": (2.0, 2.0, -2.0)},
                "head": {"rot": (-4.5, 0.0, -2.5)},
                "thigh_L": {"rot": (-20.0, 0.0, 0.0)}, "shin_L": {"rot": (14.0, 0.0, 0.0)}, "foot_L": {"rot": (6.0, 0.0, 0.0)},
                "thigh_R": {"rot": (16.0, 0.0, 0.0)}, "shin_R": {"rot": (8.0, 0.0, 0.0)}, "foot_R": {"rot": (-14.0, 0.0, 0.0)},
                "tail_01": {"rot": (0.0, 0.0, -14.0)}, "tail_02": {"rot": (1.0, 0.0, -12.0)}, "tail_03": {"rot": (2.0, 0.0, -6.0)},
                "arm_L": {"rot": (14.0, 0.0, 0.0)}, "arm_R": {"rot": (-12.0, 0.0, 0.0)},
            }),
            # L stance apex weight-shift, R high passing lift
            (7, {
                "hips": {"loc": (0.009, 0.0, 0.024), "rot": (2.0, -2.0, 1.0)},
                "spine": {"rot": (2.0, 1.0, -1.0)},
                "chest": {"rot": (1.0, 0.0, 0.0)},
                "head": {"rot": (-2.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-2.0, 0.0, 0.0)}, "shin_L": {"rot": (2.0, 0.0, 0.0)}, "foot_L": {"rot": (0.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-28.0, 0.0, 0.0)}, "shin_R": {"rot": (42.0, 0.0, 0.0)}, "foot_R": {"rot": (-8.0, 0.0, 0.0)},
                "tail_01": {"rot": (4.0, 0.0, 2.0)}, "tail_02": {"rot": (4.0, 0.0, -8.0)}, "tail_03": {"rot": (4.0, 0.0, -16.0)},
                "arm_L": {"rot": (0.0, 0.0, 0.0)}, "arm_R": {"rot": (2.0, 0.0, 0.0)},
            }),
            # R heel-plant, L toe-off
            (13, {
                "hips": {"loc": (-0.005, 0.0, 0.015), "rot": (4.0, 4.5, -4.5)},
                "spine": {"rot": (3.0, -2.0, 3.0)},
                "chest": {"rot": (2.0, -2.0, 2.0)},
                "head": {"rot": (-4.5, 0.0, 2.5)},
                "thigh_L": {"rot": (16.0, 0.0, 0.0)}, "shin_L": {"rot": (8.0, 0.0, 0.0)}, "foot_L": {"rot": (-14.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-20.0, 0.0, 0.0)}, "shin_R": {"rot": (14.0, 0.0, 0.0)}, "foot_R": {"rot": (6.0, 0.0, 0.0)},
                "tail_01": {"rot": (0.0, 0.0, 14.0)}, "tail_02": {"rot": (1.0, 0.0, 12.0)}, "tail_03": {"rot": (2.0, 0.0, 6.0)},
                "arm_L": {"rot": (-12.0, 0.0, 0.0)}, "arm_R": {"rot": (14.0, 0.0, 0.0)},
            }),
            # R stance apex weight-shift, L high passing lift
            (19, {
                "hips": {"loc": (-0.009, 0.0, 0.024), "rot": (2.0, 2.0, -1.0)},
                "spine": {"rot": (2.0, -1.0, 1.0)},
                "chest": {"rot": (1.0, 0.0, 0.0)},
                "head": {"rot": (-2.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-28.0, 0.0, 0.0)}, "shin_L": {"rot": (42.0, 0.0, 0.0)}, "foot_L": {"rot": (-8.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-2.0, 0.0, 0.0)}, "shin_R": {"rot": (2.0, 0.0, 0.0)}, "foot_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (4.0, 0.0, -2.0)}, "tail_02": {"rot": (4.0, 0.0, 8.0)}, "tail_03": {"rot": (4.0, 0.0, 16.0)},
                "arm_L": {"rot": (2.0, 0.0, 0.0)}, "arm_R": {"rot": (0.0, 0.0, 0.0)},
            }),
            (24, {
                "hips": {"loc": (0.005, 0.0, 0.015), "rot": (4.0, -4.5, 4.5)},
                "spine": {"rot": (3.0, 2.0, -3.0)},
                "chest": {"rot": (2.0, 2.0, -2.0)},
                "head": {"rot": (-4.5, 0.0, -2.5)},
                "thigh_L": {"rot": (-20.0, 0.0, 0.0)}, "shin_L": {"rot": (14.0, 0.0, 0.0)}, "foot_L": {"rot": (6.0, 0.0, 0.0)},
                "thigh_R": {"rot": (16.0, 0.0, 0.0)}, "shin_R": {"rot": (8.0, 0.0, 0.0)}, "foot_R": {"rot": (-14.0, 0.0, 0.0)},
                "tail_01": {"rot": (0.0, 0.0, -14.0)}, "tail_02": {"rot": (1.0, 0.0, -12.0)}, "tail_03": {"rot": (2.0, 0.0, -6.0)},
                "arm_L": {"rot": (14.0, 0.0, 0.0)}, "arm_R": {"rot": (-12.0, 0.0, 0.0)},
            }),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.4}), (24, {"happy_smile": 0.4})],
    )

    # 3. RUN (16 frames = 0.67s eager forward-leaning baby dino sprint!)
    _build_clip(
        arm_obj,
        "run",
        16,
        [
            (1, {
                "hips": {"loc": (0.0, 0.0, 0.022), "rot": (12.0, -3.0, 5.0)},
                "spine": {"rot": (8.0, 0.0, -3.0)}, "head": {"rot": (-14.0, 0.0, -2.0)},
                "thigh_L": {"rot": (-32.0, 0.0, 0.0)}, "shin_L": {"rot": (22.0, 0.0, 0.0)}, "foot_L": {"rot": (8.0, 0.0, 0.0)},
                "thigh_R": {"rot": (26.0, 0.0, 0.0)}, "shin_R": {"rot": (16.0, 0.0, 0.0)}, "foot_R": {"rot": (-16.0, 0.0, 0.0)},
                "tail_01": {"rot": (-12.0, 0.0, -16.0)}, "tail_02": {"rot": (-8.0, 0.0, -18.0)}, "tail_03": {"rot": (-4.0, 0.0, -10.0)},
                "arm_L": {"rot": (22.0, 0.0, 0.0)}, "arm_R": {"rot": (16.0, 0.0, 0.0)},
            }),
            (5, {
                "hips": {"loc": (0.0, 0.0, 0.036), "rot": (10.0, 0.0, 0.0)},
                "spine": {"rot": (6.0, 0.0, 0.0)}, "head": {"rot": (-12.0, 0.0, 0.0)},
                "thigh_L": {"rot": (0.0, 0.0, 0.0)}, "shin_L": {"rot": (8.0, 0.0, 0.0)}, "foot_L": {"rot": (0.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-36.0, 0.0, 0.0)}, "shin_R": {"rot": (48.0, 0.0, 0.0)}, "foot_R": {"rot": (-8.0, 0.0, 0.0)},
                "tail_01": {"rot": (-10.0, 0.0, 2.0)}, "tail_02": {"rot": (-6.0, 0.0, -12.0)}, "tail_03": {"rot": (-2.0, 0.0, -20.0)},
                "arm_L": {"rot": (14.0, 0.0, 0.0)}, "arm_R": {"rot": (24.0, 0.0, 0.0)},
            }),
            (9, {
                "hips": {"loc": (0.0, 0.0, 0.022), "rot": (12.0, 3.0, -5.0)},
                "spine": {"rot": (8.0, 0.0, 3.0)}, "head": {"rot": (-14.0, 0.0, 2.0)},
                "thigh_L": {"rot": (26.0, 0.0, 0.0)}, "shin_L": {"rot": (16.0, 0.0, 0.0)}, "foot_L": {"rot": (-16.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-32.0, 0.0, 0.0)}, "shin_R": {"rot": (22.0, 0.0, 0.0)}, "foot_R": {"rot": (8.0, 0.0, 0.0)},
                "tail_01": {"rot": (-12.0, 0.0, 16.0)}, "tail_02": {"rot": (-8.0, 0.0, 18.0)}, "tail_03": {"rot": (-4.0, 0.0, 10.0)},
                "arm_L": {"rot": (16.0, 0.0, 0.0)}, "arm_R": {"rot": (22.0, 0.0, 0.0)},
            }),
            (13, {
                "hips": {"loc": (0.0, 0.0, 0.036), "rot": (10.0, 0.0, 0.0)},
                "spine": {"rot": (6.0, 0.0, 0.0)}, "head": {"rot": (-12.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-36.0, 0.0, 0.0)}, "shin_L": {"rot": (48.0, 0.0, 0.0)}, "foot_L": {"rot": (-8.0, 0.0, 0.0)},
                "thigh_R": {"rot": (0.0, 0.0, 0.0)}, "shin_R": {"rot": (8.0, 0.0, 0.0)}, "foot_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (-10.0, 0.0, -2.0)}, "tail_02": {"rot": (-6.0, 0.0, 12.0)}, "tail_03": {"rot": (-2.0, 0.0, 20.0)},
                "arm_L": {"rot": (24.0, 0.0, 0.0)}, "arm_R": {"rot": (14.0, 0.0, 0.0)},
            }),
            (16, {
                "hips": {"loc": (0.0, 0.0, 0.022), "rot": (12.0, -3.0, 5.0)},
                "spine": {"rot": (8.0, 0.0, -3.0)}, "head": {"rot": (-14.0, 0.0, -2.0)},
                "thigh_L": {"rot": (-32.0, 0.0, 0.0)}, "shin_L": {"rot": (22.0, 0.0, 0.0)}, "foot_L": {"rot": (8.0, 0.0, 0.0)},
                "thigh_R": {"rot": (26.0, 0.0, 0.0)}, "shin_R": {"rot": (16.0, 0.0, 0.0)}, "foot_R": {"rot": (-16.0, 0.0, 0.0)},
                "tail_01": {"rot": (-12.0, 0.0, -16.0)}, "tail_02": {"rot": (-8.0, 0.0, -18.0)}, "tail_03": {"rot": (-4.0, 0.0, -10.0)},
                "arm_L": {"rot": (22.0, 0.0, 0.0)}, "arm_R": {"rot": (16.0, 0.0, 0.0)},
            }),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.65}), (16, {"happy_smile": 0.65})],
    )

    # 4. HAPPY_HOP (22 frames — crouch anticipation -> joyous high hop -> cushioned bounce -> settle!)
    _build_clip(
        arm_obj,
        "happy_hop",
        22,
        [
            (1, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}}),
            (5, {"hips": {"loc": (0, 0, -0.026), "rot": (12, 0, 0)}, "spine": {"rot": (6, 0, 0)}, "head": {"rot": (-10, 0, 0)}, "thigh_L": {"rot": (-26, 0, 0)}, "shin_L": {"rot": (38, 0, 0)}, "thigh_R": {"rot": (-26, 0, 0)}, "shin_R": {"rot": (38, 0, 0)}, "tail_01": {"rot": (0, 0, -20)}, "arm_L": {"rot": (24, 0, 0)}, "arm_R": {"rot": (24, 0, 0)}}),
            (10, {"hips": {"loc": (0, 0, 0.076), "rot": (-10, 0, 0)}, "spine": {"rot": (-6, 0, 0)}, "head": {"rot": (-8, 0, 7)}, "jaw": {"rot": (28, 0, 0)}, "thigh_L": {"rot": (22, 0, 0)}, "shin_L": {"rot": (10, 0, 0)}, "thigh_R": {"rot": (22, 0, 0)}, "shin_R": {"rot": (10, 0, 0)}, "tail_01": {"rot": (12, 0, 26)}, "tail_02": {"rot": (12, 0, 28)}, "tail_03": {"rot": (10, 0, 24)}, "arm_L": {"rot": (-36, 0, 22)}, "arm_R": {"rot": (-36, 0, -22)}}),
            (15, {"hips": {"loc": (0, 0, -0.015), "rot": (7, 0, 0)}, "spine": {"rot": (4, 0, 0)}, "head": {"rot": (-4, 0, -6)}, "jaw": {"rot": (12, 0, 0)}, "thigh_L": {"rot": (-18, 0, 0)}, "shin_L": {"rot": (24, 0, 0)}, "thigh_R": {"rot": (-18, 0, 0)}, "shin_R": {"rot": (24, 0, 0)}, "tail_01": {"rot": (0, 0, -22)}, "tail_02": {"rot": (0, 0, -18)}, "arm_L": {"rot": (14, 0, 0)}, "arm_R": {"rot": (14, 0, 0)}}),
            (18, {"hips": {"loc": (0, 0, 0.026), "rot": (-4, 0, 0)}, "head": {"rot": (-4, 0, 4)}, "jaw": {"rot": (14, 0, 0)}, "tail_01": {"rot": (0, 0, 16)}, "arm_L": {"rot": (-16, 0, 12)}, "arm_R": {"rot": (-16, 0, -12)}}),
            (22, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)}, "tail_03": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}}),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.3}), (10, {"happy_smile": 1.0, "blink_crescent": 0.5}), (22, {"happy_smile": 0.3})],
    )

    # 5. HATCH_POP (38 frames)
    _build_clip(
        arm_obj,
        "hatch_pop",
        38,
        [
            (1, {"hips": {"loc": (0, 0, -0.060), "rot": (18, 0, 0)}, "spine": {"rot": (16, 0, 0)}, "head": {"rot": (22, 0, 0)}, "eyelid_L": {"rot": (84, 0, 0)}, "eyelid_R": {"rot": (84, 0, 0)}, "thigh_L": {"rot": (-42, 0, 0)}, "shin_L": {"rot": (62, 0, 0)}, "thigh_R": {"rot": (-42, 0, 0)}, "shin_R": {"rot": (62, 0, 0)}, "arm_L": {"rot": (28, 0, 0)}, "arm_R": {"rot": (28, 0, 0)}, "jaw": {"rot": (0, 0, 0)}}),
            (10, {"hips": {"loc": (0, 0, 0.062), "rot": (-12, 0, 0)}, "spine": {"rot": (-8, 0, 0)}, "head": {"rot": (-16, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "jaw": {"rot": (24, 0, 0)}, "thigh_L": {"rot": (16, 0, 0)}, "shin_L": {"rot": (10, 0, 0)}, "thigh_R": {"rot": (16, 0, 0)}, "shin_R": {"rot": (10, 0, 0)}, "arm_L": {"rot": (-38, 0, 22)}, "arm_R": {"rot": (-38, 0, -22)}, "tail_01": {"rot": (8, 0, 20)}}),
            (18, {"hips": {"loc": (0, 0, -0.010), "rot": (4, 0, 0)}, "spine": {"rot": (2, 0, 0)}, "head": {"rot": (-12, 14, 8)}, "jaw": {"rot": (6, 0, 0)}, "thigh_L": {"rot": (-10, 0, 0)}, "shin_L": {"rot": (14, 0, 0)}, "thigh_R": {"rot": (-10, 0, 0)}, "shin_R": {"rot": (14, 0, 0)}, "arm_L": {"rot": (5, 0, 0)}, "arm_R": {"rot": (5, 0, 0)}, "tail_01": {"rot": (0, 0, -16)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}}),
            (23, {"eyelid_L": {"rot": (84, 0, 0)}, "eyelid_R": {"rot": (84, 0, 0)}, "head": {"rot": (-14, 16, 10)}}),
            (27, {"eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "head": {"rot": (-14, -10, -6)}, "jaw": {"rot": (20, 0, 0)}, "tail_01": {"rot": (0, 0, 16)}}),
            (38, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"blink_crescent": 0.7}), (11, {"happy_smile": 1.0}), (38, {"happy_smile": 0.3})],
    )

    # 6. PET_PURR (36 frames loop — FULLY closed happy crescent eyes, cozy cheek-lift & wagging tail!)
    _build_clip(
        arm_obj,
        "pet_purr",
        36,
        [
            (1, {"hips": {"loc": (0, 0, -0.008), "rot": (-4, 0, 0)}, "spine": {"rot": (-4, 0, 0)}, "neck": {"rot": (-6, 0, 3)}, "head": {"rot": (-10, 8, 5)}, "eyelid_L": {"rot": (84, 0, 0)}, "eyelid_R": {"rot": (84, 0, 0)}, "jaw": {"rot": (6, 0, 0)}, "tail_01": {"rot": (4, 0, -18)}, "tail_02": {"rot": (4, 0, -22)}, "tail_03": {"rot": (4, 0, -20)}, "arm_L": {"rot": (12, 0, 0)}, "arm_R": {"rot": (12, 0, 0)}}),
            (18, {"hips": {"loc": (0, 0, -0.003), "rot": (-6, 0, 0)}, "spine": {"rot": (-2, 0, 0)}, "neck": {"rot": (-8, 0, -3)}, "head": {"rot": (-12, -8, -5)}, "eyelid_L": {"rot": (86, 0, 0)}, "eyelid_R": {"rot": (86, 0, 0)}, "jaw": {"rot": (8, 0, 0)}, "tail_01": {"rot": (6, 0, 18)}, "tail_02": {"rot": (6, 0, 22)}, "tail_03": {"rot": (6, 0, 20)}, "arm_L": {"rot": (16, 0, 0)}, "arm_R": {"rot": (16, 0, 0)}}),
            (36, {"hips": {"loc": (0, 0, -0.008), "rot": (-4, 0, 0)}, "spine": {"rot": (-4, 0, 0)}, "neck": {"rot": (-6, 0, 3)}, "head": {"rot": (-10, 8, 5)}, "eyelid_L": {"rot": (84, 0, 0)}, "eyelid_R": {"rot": (84, 0, 0)}, "jaw": {"rot": (6, 0, 0)}, "tail_01": {"rot": (4, 0, -18)}, "tail_02": {"rot": (4, 0, -22)}, "tail_03": {"rot": (4, 0, -20)}, "arm_L": {"rot": (12, 0, 0)}, "arm_R": {"rot": (12, 0, 0)}}),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 1.0, "blink_crescent": 1.0}),
            (18, {"happy_smile": 1.0, "blink_crescent": 1.0}),
            (36, {"happy_smile": 1.0, "blink_crescent": 1.0}),
        ],
    )

    # 7. TICKLE_SQUIRM (24 frames loop)
    _build_clip(
        arm_obj,
        "tickle_squirm",
        24,
        [
            (1, {"hips": {"loc": (0, 0, 0.004), "rot": (-8, -10, -10)}, "spine": {"rot": (-6, 0, -10)}, "head": {"rot": (-10, 12, 10)}, "jaw": {"rot": (24, 0, 0)}, "eyelid_L": {"rot": (80, 0, 0)}, "eyelid_R": {"rot": (80, 0, 0)}, "arm_L": {"rot": (-42, 0, 28)}, "arm_R": {"rot": (28, 0, -18)}, "tail_01": {"rot": (6, 0, 26)}, "thigh_L": {"rot": (-18, 0, 0)}, "thigh_R": {"rot": (10, 0, 0)}}),
            (7, {"hips": {"loc": (0, 0, 0.018), "rot": (-10, 0, 0)}, "spine": {"rot": (-6, 0, 0)}, "head": {"rot": (-12, 0, 0)}, "jaw": {"rot": (30, 0, 0)}, "eyelid_L": {"rot": (84, 0, 0)}, "eyelid_R": {"rot": (84, 0, 0)}, "arm_L": {"rot": (20, 0, 10)}, "arm_R": {"rot": (-42, 0, -28)}, "tail_01": {"rot": (8, 0, -10)}}),
            (13, {"hips": {"loc": (0, 0, 0.004), "rot": (-8, 10, 10)}, "spine": {"rot": (-6, 0, 10)}, "head": {"rot": (-10, -12, -10)}, "jaw": {"rot": (24, 0, 0)}, "eyelid_L": {"rot": (80, 0, 0)}, "eyelid_R": {"rot": (80, 0, 0)}, "arm_L": {"rot": (28, 0, 18)}, "arm_R": {"rot": (-42, 0, -28)}, "tail_01": {"rot": (6, 0, -26)}, "thigh_L": {"rot": (10, 0, 0)}, "thigh_R": {"rot": (-18, 0, 0)}}),
            (19, {"hips": {"loc": (0, 0, 0.018), "rot": (-10, 0, 0)}, "jaw": {"rot": (30, 0, 0)}, "eyelid_L": {"rot": (84, 0, 0)}, "eyelid_R": {"rot": (84, 0, 0)}, "arm_L": {"rot": (-42, 0, 28)}, "arm_R": {"rot": (20, 0, -10)}, "tail_01": {"rot": (8, 0, 10)}}),
            (24, {"hips": {"loc": (0, 0, 0.004), "rot": (-8, -10, -10)}, "spine": {"rot": (-6, 0, -10)}, "head": {"rot": (-10, 12, 10)}, "jaw": {"rot": (24, 0, 0)}, "eyelid_L": {"rot": (80, 0, 0)}, "eyelid_R": {"rot": (80, 0, 0)}, "arm_L": {"rot": (-42, 0, 28)}, "arm_R": {"rot": (28, 0, -18)}, "tail_01": {"rot": (6, 0, 26)}, "thigh_L": {"rot": (-18, 0, 0)}, "thigh_R": {"rot": (10, 0, 0)}}),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 1.0, "blink_crescent": 0.9}), (24, {"happy_smile": 1.0, "blink_crescent": 0.9})],
    )

    # 8. EAT_CHOMP (48 frames / 2.00s — 3 crisp synced bites at f8/f19/f31, puffy-cheek chews, f35 gulp & blissful crescent-eye settle!)
    _build_clip(
        arm_obj,
        "eat_chomp",
        48,
        [
            (1, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "neck": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)}}),
            # Bite #1 anticipation open (f5) -> snappy chomp close (f8) -> puffy chew (f11)
            (5, {"hips": {"loc": (0, -0.016, -0.014), "rot": (16, 0, 0)}, "spine": {"rot": (12, 0, 0)}, "neck": {"rot": (8, 0, 0)}, "head": {"rot": (6, 0, 0)}, "jaw": {"rot": (42, 0, 0)}, "arm_L": {"rot": (24, 0, 10)}, "arm_R": {"rot": (24, 0, -10)}, "tail_01": {"rot": (6, 0, -16)}, "tail_02": {"rot": (4, 0, -20)}}),
            (8, {"hips": {"loc": (0, -0.012, -0.008), "rot": (12, 0, 0)}, "spine": {"rot": (8, 0, 0)}, "neck": {"rot": (6, 0, 0)}, "head": {"rot": (10, 0, -3)}, "jaw": {"rot": (2, 0, 0)}, "arm_L": {"rot": (14, 0, 4)}, "arm_R": {"rot": (14, 0, -4)}, "tail_01": {"rot": (8, 0, 18)}, "tail_02": {"rot": (6, 0, 22)}}),
            (11, {"hips": {"loc": (0, -0.008, -0.002), "rot": (8, 0, 0)}, "spine": {"rot": (5, 0, 0)}, "neck": {"rot": (2, 0, 0)}, "head": {"rot": (-2, 0, 5)}, "jaw": {"rot": (12, 0, 0)}, "tail_01": {"rot": (8, 0, -14)}, "tail_02": {"rot": (6, 0, -18)}}),
            # Bite #2 open (f16) -> snappy chomp close (f19) -> happy side-tilt chew (f23)
            (16, {"hips": {"loc": (0, -0.014, -0.010), "rot": (14, 0, 0)}, "spine": {"rot": (10, 0, 0)}, "neck": {"rot": (6, 0, 0)}, "head": {"rot": (4, 0, -5)}, "jaw": {"rot": (36, 0, 0)}, "arm_L": {"rot": (22, 0, 12)}, "arm_R": {"rot": (22, 0, -12)}, "tail_01": {"rot": (8, 0, 18)}, "tail_02": {"rot": (6, 0, 22)}}),
            (19, {"hips": {"loc": (0, -0.010, -0.006), "rot": (10, 0, 0)}, "spine": {"rot": (6, 0, 0)}, "neck": {"rot": (4, 0, 0)}, "head": {"rot": (8, 0, 4)}, "jaw": {"rot": (2, 0, 0)}, "arm_L": {"rot": (12, 0, 4)}, "arm_R": {"rot": (12, 0, -4)}, "tail_01": {"rot": (8, 0, -20)}, "tail_02": {"rot": (6, 0, -24)}}),
            (23, {"hips": {"loc": (0, -0.006, 0.0), "rot": (6, 0, 0)}, "spine": {"rot": (4, 0, 0)}, "neck": {"rot": (0, 0, 0)}, "head": {"rot": (-4, 0, -6)}, "jaw": {"rot": (11, 0, 0)}, "tail_01": {"rot": (10, 0, 16)}, "tail_02": {"rot": (8, 0, 20)}}),
            # Bite #3 final snatch open (f28) -> final chomp close (f31) -> joyful chin-up gulp (f35)
            (28, {"hips": {"loc": (0, -0.012, -0.008), "rot": (12, 0, 0)}, "spine": {"rot": (8, 0, 0)}, "neck": {"rot": (5, 0, 0)}, "head": {"rot": (4, 0, 4)}, "jaw": {"rot": (34, 0, 0)}, "arm_L": {"rot": (20, 0, 10)}, "arm_R": {"rot": (20, 0, -10)}, "tail_01": {"rot": (8, 0, -18)}, "tail_02": {"rot": (6, 0, -22)}}),
            (31, {"hips": {"loc": (0, -0.006, -0.004), "rot": (8, 0, 0)}, "spine": {"rot": (4, 0, 0)}, "neck": {"rot": (2, 0, 0)}, "head": {"rot": (6, 0, -3)}, "jaw": {"rot": (1, 0, 0)}, "arm_L": {"rot": (10, 0, 4)}, "arm_R": {"rot": (10, 0, -4)}, "tail_01": {"rot": (10, 0, 20)}, "tail_02": {"rot": (8, 0, 24)}}),
            (35, {"hips": {"loc": (0, 0, 0.012), "rot": (-6, 0, 0)}, "spine": {"rot": (-6, 0, 0)}, "neck": {"rot": (-10, 0, 0)}, "head": {"rot": (-14, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (42, 0, 0)}, "eyelid_R": {"rot": (42, 0, 0)}, "arm_L": {"rot": (-8, 0, 12)}, "arm_R": {"rot": (-8, 0, -12)}, "tail_01": {"rot": (12, 0, -16)}, "tail_02": {"rot": (10, 0, -20)}}),
            # Blissful crescent-eye smile hold (f41) -> smooth settle (f48)
            (41, {"hips": {"loc": (0, 0, 0.006), "rot": (-2, 0, 0)}, "spine": {"rot": (-2, 0, 0)}, "neck": {"rot": (-4, 0, 0)}, "head": {"rot": (-6, 0, 6)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (82, 0, 0)}, "eyelid_R": {"rot": (82, 0, 0)}, "arm_L": {"rot": (6, 0, 6)}, "arm_R": {"rot": (6, 0, -6)}, "tail_01": {"rot": (10, 0, 22)}, "tail_02": {"rot": (8, 0, 26)}}),
            (48, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "neck": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)}}),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.35, "puff_cheeks": 0.0}),
            (8, {"happy_smile": 0.55, "puff_cheeks": 0.65}),
            (13, {"happy_smile": 0.65, "puff_cheeks": 0.82}),
            (19, {"happy_smile": 0.65, "puff_cheeks": 0.72}),
            (25, {"happy_smile": 0.75, "puff_cheeks": 0.88}),
            (31, {"happy_smile": 0.80, "puff_cheeks": 0.75}),
            (35, {"happy_smile": 0.92, "puff_cheeks": 0.0, "blink_crescent": 0.45}),
            (41, {"happy_smile": 1.0, "puff_cheeks": 0.0, "blink_crescent": 0.90}),
            (48, {"happy_smile": 0.35, "puff_cheeks": 0.0, "blink_crescent": 0.0}),
        ],
    )

    # 9. SNEEZE_PUFF (36 frames — puffy-cheek inhale -> snappy f18 ACHOO hop -> cute head-shake! Synced across all 4 species)
    _build_clip(
        arm_obj,
        "sneeze_puff",
        36,
        [
            (1, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (-4, 0, 0)}, "jaw": {"rot": (8, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}}),
            (8, {"hips": {"loc": (0, 0, 0.008), "rot": (-6, 0, 0)}, "spine": {"rot": (-6, 0, 0)}, "head": {"rot": (-10, 0, 0)}, "jaw": {"rot": (16, 0, 0)}, "arm_L": {"rot": (-25, 0, 15)}, "arm_R": {"rot": (-25, 0, -15)}}),
            (14, {"hips": {"loc": (0, 0.015, 0.022), "rot": (-14, 0, 0)}, "spine": {"rot": (-12, 0, 0)}, "head": {"rot": (-20, 0, 0)}, "jaw": {"rot": (34, 0, 0)}, "eyelid_L": {"rot": (74, 0, 0)}, "eyelid_R": {"rot": (74, 0, 0)}, "arm_L": {"rot": (-50, 0, 24)}, "arm_R": {"rot": (-50, 0, -24)}, "tail_01": {"rot": (-14, 0, 0)}}),
            (18, {"hips": {"loc": (0, 0.042, 0.052), "rot": (18, 0, 0)}, "spine": {"rot": (16, 0, 0)}, "head": {"rot": (20, 0, 0)}, "jaw": {"rot": (42, 0, 0)}, "eyelid_L": {"rot": (86, 0, 0)}, "eyelid_R": {"rot": (86, 0, 0)}, "arm_L": {"rot": (42, 0, 0)}, "arm_R": {"rot": (42, 0, 0)}, "thigh_L": {"rot": (16, 0, 0)}, "thigh_R": {"rot": (16, 0, 0)}, "tail_01": {"rot": (22, 0, 0)}}),
            (25, {"hips": {"loc": (0, 0.022, -0.012), "rot": (6, 0, 0)}, "spine": {"rot": (4, 0, 0)}, "head": {"rot": (4, 14, 12)}, "jaw": {"rot": (10, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, -18)}}),
            (30, {"hips": {"loc": (0, 0.008, 0), "rot": (2, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (2, -12, -10)}, "jaw": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 12)}}),
            (36, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"puff_cheeks": 0.0}), (14, {"puff_cheeks": 1.0}), (18, {"puff_cheeks": 0.0, "blink_crescent": 1.0}), (36, {"happy_smile": 0.3})],
    )

    # 10. STALK_CROUCH (24 frames loop — grounded cat-like butt-wiggle crouch!)
    _build_clip(
        arm_obj,
        "stalk_crouch",
        24,
        [
            (1, {"hips": {"loc": (-0.010, 0, 0.018), "rot": (14, -5, -6)}, "spine": {"rot": (8, 0, 5)}, "neck": {"rot": (-12, 0, 0)}, "head": {"rot": (-14, 0, 0)}, "thigh_L": {"rot": (-22, 0, 0)}, "shin_L": {"rot": (30, 0, 0)}, "foot_L": {"rot": (-8, 0, 0)}, "thigh_R": {"rot": (-18, 0, 0)}, "shin_R": {"rot": (26, 0, 0)}, "foot_R": {"rot": (-8, 0, 0)}, "tail_01": {"rot": (12, 0, -24)}, "tail_02": {"rot": (10, 0, -26)}, "tail_03": {"rot": (8, 0, -22)}, "arm_L": {"rot": (18, 0, 0)}, "arm_R": {"rot": (18, 0, 0)}}),
            (12, {"hips": {"loc": (0.010, 0, 0.018), "rot": (14, 5, 6)}, "spine": {"rot": (8, 0, -5)}, "neck": {"rot": (-12, 0, 0)}, "head": {"rot": (-14, 0, 0)}, "thigh_L": {"rot": (-18, 0, 0)}, "shin_L": {"rot": (26, 0, 0)}, "foot_L": {"rot": (-8, 0, 0)}, "thigh_R": {"rot": (-22, 0, 0)}, "shin_R": {"rot": (30, 0, 0)}, "foot_R": {"rot": (-8, 0, 0)}, "tail_01": {"rot": (12, 0, 24)}, "tail_02": {"rot": (10, 0, 26)}, "tail_03": {"rot": (8, 0, 22)}, "arm_L": {"rot": (18, 0, 0)}, "arm_R": {"rot": (18, 0, 0)}}),
            (24, {"hips": {"loc": (-0.010, 0, 0.018), "rot": (14, -5, -6)}, "spine": {"rot": (8, 0, 5)}, "neck": {"rot": (-12, 0, 0)}, "head": {"rot": (-14, 0, 0)}, "thigh_L": {"rot": (-22, 0, 0)}, "shin_L": {"rot": (30, 0, 0)}, "foot_L": {"rot": (-8, 0, 0)}, "thigh_R": {"rot": (-18, 0, 0)}, "shin_R": {"rot": (26, 0, 0)}, "foot_R": {"rot": (-8, 0, 0)}, "tail_01": {"rot": (12, 0, -24)}, "tail_02": {"rot": (10, 0, -26)}, "tail_03": {"rot": (8, 0, -22)}, "arm_L": {"rot": (18, 0, 0)}, "arm_R": {"rot": (18, 0, 0)}}),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.4}), (24, {"happy_smile": 0.4})],
    )

    # 11. POUNCE (22 frames)
    _build_clip(
        arm_obj,
        "pounce",
        22,
        [
            (1, {"hips": {"loc": (0, 0, -0.032), "rot": (22, 0, 0)}, "spine": {"rot": (12, 0, 0)}, "head": {"rot": (-20, 0, 0)}, "thigh_L": {"rot": (-32, 0, 0)}, "shin_L": {"rot": (46, 0, 0)}, "thigh_R": {"rot": (-32, 0, 0)}, "shin_R": {"rot": (46, 0, 0)}, "arm_L": {"rot": (24, 0, 0)}, "arm_R": {"rot": (24, 0, 0)}}),
            (8, {"hips": {"loc": (0, -0.024, 0.088), "rot": (14, 0, 0)}, "spine": {"rot": (8, 0, 0)}, "head": {"rot": (-12, 0, 0)}, "jaw": {"rot": (28, 0, 0)}, "thigh_L": {"rot": (30, 0, 0)}, "shin_L": {"rot": (14, 0, 0)}, "thigh_R": {"rot": (30, 0, 0)}, "shin_R": {"rot": (14, 0, 0)}, "arm_L": {"rot": (-44, 0, 18)}, "arm_R": {"rot": (-44, 0, -18)}, "tail_01": {"rot": (-16, 0, 0)}}),
            (15, {"hips": {"loc": (0, -0.010, -0.022), "rot": (18, 0, 0)}, "spine": {"rot": (8, 0, 0)}, "head": {"rot": (-14, 0, 0)}, "jaw": {"rot": (6, 0, 0)}, "thigh_L": {"rot": (-24, 0, 0)}, "shin_L": {"rot": (32, 0, 0)}, "thigh_R": {"rot": (-24, 0, 0)}, "shin_R": {"rot": (32, 0, 0)}, "tail_01": {"rot": (10, 0, 18)}}),
            (22, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.4}), (8, {"happy_smile": 0.9}), (22, {"happy_smile": 0.3})],
    )

    # 12. SLEEP_LOOP (72 frames loop — curled cozy nap with fully closed peaceful eyes!)
    _build_clip(
        arm_obj,
        "sleep_loop",
        72,
        [
            (1, {"hips": {"loc": (0, 0, -0.058), "rot": (14, 0, 6)}, "spine": {"rot": (12, 0, 10)}, "chest": {"rot": (8, 0, 6)}, "neck": {"rot": (14, 0, 12)}, "head": {"rot": (16, 14, 10)}, "eyelid_L": {"rot": (86, 0, 0)}, "eyelid_R": {"rot": (86, 0, 0)}, "thigh_L": {"rot": (-52, 0, 14)}, "shin_L": {"rot": (70, 0, 0)}, "thigh_R": {"rot": (-52, 0, -14)}, "shin_R": {"rot": (70, 0, 0)}, "tail_01": {"rot": (8, 0, 32)}, "tail_02": {"rot": (6, 0, 38)}, "tail_03": {"rot": (4, 0, 34)}, "arm_L": {"rot": (22, 0, 0)}, "arm_R": {"rot": (22, 0, 0)}}),
            (36, {"hips": {"loc": (0, 0, -0.052), "rot": (12, 0, 6)}, "spine": {"rot": (10, 0, 10)}, "chest": {"rot": (12, 0, 6)}, "neck": {"rot": (12, 0, 12)}, "head": {"rot": (14, 14, 10)}, "eyelid_L": {"rot": (86, 0, 0)}, "eyelid_R": {"rot": (86, 0, 0)}, "thigh_L": {"rot": (-52, 0, 14)}, "shin_L": {"rot": (70, 0, 0)}, "thigh_R": {"rot": (-52, 0, -14)}, "shin_R": {"rot": (70, 0, 0)}, "tail_01": {"rot": (8, 0, 34)}, "tail_02": {"rot": (6, 0, 40)}, "tail_03": {"rot": (4, 0, 36)}, "arm_L": {"rot": (18, 0, 0)}, "arm_R": {"rot": (18, 0, 0)}}),
            (72, {"hips": {"loc": (0, 0, -0.058), "rot": (14, 0, 6)}, "spine": {"rot": (12, 0, 10)}, "chest": {"rot": (8, 0, 6)}, "neck": {"rot": (14, 0, 12)}, "head": {"rot": (16, 14, 10)}, "eyelid_L": {"rot": (86, 0, 0)}, "eyelid_R": {"rot": (86, 0, 0)}, "thigh_L": {"rot": (-52, 0, 14)}, "shin_L": {"rot": (70, 0, 0)}, "thigh_R": {"rot": (-52, 0, -14)}, "shin_R": {"rot": (70, 0, 0)}, "tail_01": {"rot": (8, 0, 32)}, "tail_02": {"rot": (6, 0, 38)}, "tail_03": {"rot": (4, 0, 34)}, "arm_L": {"rot": (22, 0, 0)}, "arm_R": {"rot": (22, 0, 0)}}),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.4, "blink_crescent": 0.9}), (72, {"happy_smile": 0.4, "blink_crescent": 0.9})],
    )

    # 13. JUMP_UP (18 frames)
    _build_clip(
        arm_obj,
        "jump_up",
        18,
        [
            (1, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (-8, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}}),
            (5, {"hips": {"loc": (0, 0, -0.040), "rot": (16, 0, 0)}, "spine": {"rot": (10, 0, 0)}, "head": {"rot": (-22, 0, 0)}, "thigh_L": {"rot": (-34, 0, 0)}, "shin_L": {"rot": (48, 0, 0)}, "thigh_R": {"rot": (-34, 0, 0)}, "shin_R": {"rot": (48, 0, 0)}, "tail_01": {"rot": (12, 0, 0)}, "arm_L": {"rot": (26, 0, 0)}, "arm_R": {"rot": (26, 0, 0)}}),
            (10, {"hips": {"loc": (0, 0, 0.032), "rot": (-14, 0, 0)}, "spine": {"rot": (-8, 0, 0)}, "head": {"rot": (-10, 0, 0)}, "jaw": {"rot": (20, 0, 0)}, "thigh_L": {"rot": (-26, 0, 0)}, "shin_L": {"rot": (46, 0, 0)}, "thigh_R": {"rot": (-26, 0, 0)}, "shin_R": {"rot": (46, 0, 0)}, "tail_01": {"rot": (-20, 0, 0)}, "arm_L": {"rot": (-42, 0, 20)}, "arm_R": {"rot": (-42, 0, -20)}}),
            (15, {"hips": {"loc": (0, 0, -0.018), "rot": (10, 0, 0)}, "spine": {"rot": (6, 0, 0)}, "head": {"rot": (-10, 0, 0)}, "jaw": {"rot": (6, 0, 0)}, "thigh_L": {"rot": (-18, 0, 0)}, "shin_L": {"rot": (26, 0, 0)}, "thigh_R": {"rot": (-18, 0, 0)}, "shin_R": {"rot": (26, 0, 0)}, "tail_01": {"rot": (10, 0, 14)}, "arm_L": {"rot": (12, 0, 0)}, "arm_R": {"rot": (12, 0, 0)}}),
            (18, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}}),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.3}), (10, {"happy_smile": 0.8}), (18, {"happy_smile": 0.3})],
    )

    # 14. JUMP_DOWN (16 frames)
    _build_clip(
        arm_obj,
        "jump_down",
        16,
        [
            (1, {"hips": {"loc": (0, 0, -0.015), "rot": (14, 0, 0)}, "spine": {"rot": (10, 0, 0)}, "head": {"rot": (10, 0, 0)}, "thigh_L": {"rot": (-18, 0, 0)}, "shin_L": {"rot": (26, 0, 0)}, "thigh_R": {"rot": (-18, 0, 0)}, "shin_R": {"rot": (26, 0, 0)}, "arm_L": {"rot": (16, 0, 0)}, "arm_R": {"rot": (16, 0, 0)}}),
            (7, {"hips": {"loc": (0, 0, 0.018), "rot": (8, 0, 0)}, "spine": {"rot": (4, 0, 0)}, "head": {"rot": (-6, 0, 0)}, "thigh_L": {"rot": (14, 0, 0)}, "shin_L": {"rot": (8, 0, 0)}, "thigh_R": {"rot": (14, 0, 0)}, "shin_R": {"rot": (8, 0, 0)}, "tail_01": {"rot": (16, 0, 0)}, "arm_L": {"rot": (-30, 0, 18)}, "arm_R": {"rot": (-30, 0, -18)}}),
            (12, {"hips": {"loc": (0, 0, -0.028), "rot": (14, 0, 0)}, "spine": {"rot": (8, 0, 0)}, "head": {"rot": (-12, 0, 0)}, "thigh_L": {"rot": (-26, 0, 0)}, "shin_L": {"rot": (38, 0, 0)}, "thigh_R": {"rot": (-26, 0, 0)}, "shin_R": {"rot": (38, 0, 0)}, "tail_01": {"rot": (8, 0, -16)}, "arm_L": {"rot": (20, 0, 0)}, "arm_R": {"rot": (20, 0, 0)}}),
            (16, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}}),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.3}), (16, {"happy_smile": 0.3})],
    )

    # 15. TRICK_RAWR (32 frames — puff-cheek inhale -> proud squeaky mini-roar -> damped settle!)
    _build_clip(
        arm_obj,
        "trick_rawr",
        32,
        [
            (1, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "chest": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
            (7, {"hips": {"loc": (0, 0, 0.014), "rot": (-10, 0, 0)}, "spine": {"rot": (-8, 0, 0)}, "chest": {"rot": (-6, 0, 0)}, "head": {"rot": (-10, 0, 0)}, "jaw": {"rot": (10, 0, 0)}, "arm_L": {"rot": (-34, 0, 24)}, "arm_R": {"rot": (-34, 0, -24)}, "tail_01": {"rot": (-10, 0, 0)}}),
            (14, {"hips": {"loc": (0, -0.010, 0.004), "rot": (6, 0, 0)}, "spine": {"rot": (6, 0, 0)}, "chest": {"rot": (4, 0, 0)}, "head": {"rot": (-14, 0, 5)}, "jaw": {"rot": (42, 0, 0)}, "arm_L": {"rot": (-46, 0, 32)}, "arm_R": {"rot": (-46, 0, -32)}, "tail_01": {"rot": (12, 0, -18)}, "tail_02": {"rot": (10, 0, -18)}}),
            (22, {"hips": {"loc": (0, -0.008, 0.004), "rot": (5, 0, 0)}, "head": {"rot": (-12, 0, -6)}, "jaw": {"rot": (36, 0, 0)}, "arm_L": {"rot": (-38, 0, 26)}, "arm_R": {"rot": (-38, 0, -26)}, "tail_01": {"rot": (12, 0, 18)}, "tail_02": {"rot": (10, 0, 18)}}),
            (32, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "chest": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)}}),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.3, "brow_fierce": 0.0}), (7, {"puff_cheeks": 0.85, "brow_fierce": 0.7}), (14, {"happy_smile": 0.65, "brow_fierce": 0.9}), (32, {"happy_smile": 0.3, "brow_fierce": 0.0})],
    )

    # 16. TRICK_SPIN (26 frames — upright 360° yaw on vertical root local +Y, zero cartwheeling!)
    _build_clip(
        arm_obj,
        "trick_spin",
        26,
        [
            (1, {"root": {"rot": (0, 0, 0)}, "hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}}),
            (7, {"root": {"rot": (0, 95, 0)}, "hips": {"loc": (0, 0, 0.040), "rot": (6, 0, 0)}, "head": {"rot": (-8, 0, 24)}, "jaw": {"rot": (22, 0, 0)}, "tail_01": {"rot": (8, 0, -32)}, "tail_02": {"rot": (6, 0, -32)}, "arm_L": {"rot": (-32, 0, 26)}, "arm_R": {"rot": (-32, 0, -26)}, "thigh_L": {"rot": (-20, 0, 0)}, "thigh_R": {"rot": (16, 0, 0)}}),
            (13, {"root": {"rot": (0, 185, 0)}, "hips": {"loc": (0, 0, 0.054), "rot": (4, 0, 0)}, "head": {"rot": (-10, 0, 28)}, "jaw": {"rot": (26, 0, 0)}, "tail_01": {"rot": (10, 0, -36)}, "thigh_L": {"rot": (18, 0, 0)}, "thigh_R": {"rot": (-22, 0, 0)}}),
            (19, {"root": {"rot": (0, 275, 0)}, "hips": {"loc": (0, 0, 0.036), "rot": (6, 0, 0)}, "head": {"rot": (-6, 0, 20)}, "jaw": {"rot": (20, 0, 0)}, "tail_01": {"rot": (8, 0, -26)}, "thigh_L": {"rot": (-18, 0, 0)}, "thigh_R": {"rot": (14, 0, 0)}}),
            (26, {"root": {"rot": (0, 360, 0)}, "hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}}),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.4}), (13, {"happy_smile": 1.0}), (26, {"happy_smile": 0.4})],
    )

    # 17. TRICK_HIGHFIVE (28 frames)
    _build_clip(
        arm_obj,
        "trick_highfive",
        28,
        [
            (1, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "forearm_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
            (9, {"hips": {"loc": (0, 0, 0.020), "rot": (-8, 6, 0)}, "spine": {"rot": (-6, 4, 0)}, "head": {"rot": (-8, -6, 6)}, "jaw": {"rot": (18, 0, 0)}, "arm_R": {"rot": (-82, 0, -14)}, "forearm_R": {"rot": (-36, 0, 0)}, "arm_L": {"rot": (16, 0, 12)}, "tail_01": {"rot": (10, 0, -18)}}),
            (16, {"hips": {"loc": (0, 0, 0.030), "rot": (-10, 8, 0)}, "spine": {"rot": (-8, 6, 0)}, "head": {"rot": (-10, -8, -4)}, "jaw": {"rot": (24, 0, 0)}, "arm_R": {"rot": (-96, 0, -24)}, "forearm_R": {"rot": (-42, 0, 0)}, "tail_01": {"rot": (10, 0, 22)}}),
            (21, {"hips": {"loc": (0, 0, 0.016), "rot": (-6, 4, 0)}, "head": {"rot": (-8, 0, 4)}, "jaw": {"rot": (14, 0, 0)}, "arm_R": {"rot": (-78, 0, -10)}, "forearm_R": {"rot": (-25, 0, 0)}, "tail_01": {"rot": (8, 0, -14)}}),
            (28, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "forearm_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.4}), (15, {"happy_smile": 1.0}), (28, {"happy_smile": 0.3})],
    )

    # 18. CURIOUS_TILT (32 frames)
    _build_clip(
        arm_obj,
        "curious_tilt",
        32,
        [
            (1, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "neck": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
            (8, {"hips": {"loc": (0, 0, 0.006), "rot": (-3, -4, 0)}, "neck": {"rot": (-4, -8, 0)}, "head": {"rot": (-6, -20, 6)}, "tail_01": {"rot": (4, 0, -16)}, "arm_L": {"rot": (-12, 0, 8)}, "arm_R": {"rot": (8, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}}),
            (13, {"eyelid_L": {"rot": (84, 0, 0)}, "eyelid_R": {"rot": (84, 0, 0)}, "head": {"rot": (-6, -20, 6)}}),
            (17, {"eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "head": {"rot": (-6, 18, -6)}, "neck": {"rot": (-4, 8, 0)}, "jaw": {"rot": (14, 0, 0)}, "tail_01": {"rot": (4, 0, 18)}, "arm_L": {"rot": (8, 0, 0)}, "arm_R": {"rot": (-12, 0, -8)}}),
            (25, {"hips": {"loc": (0, 0, 0.004), "rot": (-2, 4, 0)}, "head": {"rot": (-5, 16, -4)}, "jaw": {"rot": (6, 0, 0)}, "tail_01": {"rot": (2, 0, 12)}}),
            (32, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "neck": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}}),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.3}), (32, {"happy_smile": 0.3})],
    )

    # 19. YAWN_STRETCH (46 frames)
    _build_clip(
        arm_obj,
        "yawn_stretch",
        46,
        [
            (1, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
            (12, {"hips": {"loc": (0, 0, -0.018), "rot": (16, 0, 0)}, "spine": {"rot": (-14, 0, 0)}, "chest": {"rot": (-12, 0, 0)}, "head": {"rot": (-18, 0, 0)}, "jaw": {"rot": (26, 0, 0)}, "eyelid_L": {"rot": (72, 0, 0)}, "eyelid_R": {"rot": (72, 0, 0)}, "arm_L": {"rot": (-56, 0, 26)}, "arm_R": {"rot": (-56, 0, -26)}, "tail_01": {"rot": (16, 0, -10)}}),
            (24, {"hips": {"loc": (0, 0, -0.022), "rot": (18, 0, 0)}, "spine": {"rot": (-16, 0, 0)}, "chest": {"rot": (-14, 0, 0)}, "head": {"rot": (-22, 0, 4)}, "jaw": {"rot": (44, 0, 0)}, "eyelid_L": {"rot": (84, 0, 0)}, "eyelid_R": {"rot": (84, 0, 0)}, "arm_L": {"rot": (-64, 0, 32)}, "arm_R": {"rot": (-64, 0, -32)}, "tail_01": {"rot": (20, 0, 12)}}),
            (34, {"hips": {"loc": (0, 0, -0.008), "rot": (6, 0, 0)}, "spine": {"rot": (-4, 0, 0)}, "head": {"rot": (-8, 0, -4)}, "jaw": {"rot": (14, 0, 0)}, "eyelid_L": {"rot": (34, 0, 0)}, "eyelid_R": {"rot": (34, 0, 0)}, "tail_01": {"rot": (6, 0, -14)}}),
            (46, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "chest": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.3}), (24, {"blink_crescent": 0.9}), (46, {"happy_smile": 0.3})],
    )

    # 20. HAPPY_DANCE (36 frames)
    _build_clip(
        arm_obj,
        "happy_dance",
        36,
        [
            (1, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
            (6, {"hips": {"loc": (0.018, 0, 0.032), "rot": (-4, -6, -10)}, "spine": {"rot": (0, -6, 6)}, "head": {"rot": (-8, 12, 8)}, "jaw": {"rot": (24, 0, 0)}, "arm_L": {"rot": (-62, 0, 26)}, "arm_R": {"rot": (18, 0, -12)}, "thigh_L": {"rot": (-28, 0, 0)}, "shin_L": {"rot": (36, 0, 0)}, "thigh_R": {"rot": (6, 0, 0)}, "tail_01": {"rot": (6, 0, 26)}, "tail_02": {"rot": (6, 0, 26)}}),
            (12, {"hips": {"loc": (0, 0, 0.002), "rot": (4, 0, 0)}, "head": {"rot": (-4, 0, 0)}, "jaw": {"rot": (16, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}}),
            (18, {"hips": {"loc": (-0.018, 0, 0.032), "rot": (-4, 6, 10)}, "spine": {"rot": (0, 6, -6)}, "head": {"rot": (-8, -12, -8)}, "jaw": {"rot": (24, 0, 0)}, "arm_L": {"rot": (18, 0, 12)}, "arm_R": {"rot": (-62, 0, -26)}, "thigh_L": {"rot": (6, 0, 0)}, "thigh_R": {"rot": (-28, 0, 0)}, "shin_R": {"rot": (36, 0, 0)}, "tail_01": {"rot": (6, 0, -26)}, "tail_02": {"rot": (6, 0, -26)}}),
            (24, {"hips": {"loc": (0, 0, 0.002), "rot": (4, 0, 0)}, "head": {"rot": (-4, 0, 0)}, "jaw": {"rot": (16, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}}),
            (30, {"hips": {"loc": (0.012, 0, 0.036), "rot": (-8, -6, 0)}, "head": {"rot": (-10, 8, 6)}, "jaw": {"rot": (28, 0, 0)}, "arm_L": {"rot": (-58, 0, 28)}, "arm_R": {"rot": (-58, 0, -28)}, "tail_01": {"rot": (8, 0, 22)}}),
            (36, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)}}),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.4}), (18, {"happy_smile": 1.0, "blink_crescent": 0.5}), (36, {"happy_smile": 0.4})],
    )

    # 21. SHY_PEEK (38 frames — shy peek-a-boo behind tiny arms -> joyful wide-eyed pop-out!)
    _build_clip(
        arm_obj,
        "shy_peek",
        38,
        [
            (1, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
            (10, {"hips": {"loc": (0, 0, -0.020), "rot": (12, 0, 0)}, "spine": {"rot": (10, 0, 0)}, "head": {"rot": (18, 0, 0)}, "eyelid_L": {"rot": (84, 0, 0)}, "eyelid_R": {"rot": (84, 0, 0)}, "arm_L": {"rot": (-78, 0, -22)}, "forearm_L": {"rot": (-30, 0, 0)}, "arm_R": {"rot": (-78, 0, 22)}, "forearm_R": {"rot": (-30, 0, 0)}, "tail_01": {"rot": (-10, 0, -10)}}),
            (18, {"hips": {"loc": (0, 0, -0.022), "rot": (12, 6, 4)}, "spine": {"rot": (10, 0, 0)}, "head": {"rot": (16, 8, 4)}, "eyelid_L": {"rot": (84, 0, 0)}, "eyelid_R": {"rot": (84, 0, 0)}, "arm_L": {"rot": (-82, 0, -24)}, "arm_R": {"rot": (-82, 0, 24)}, "tail_01": {"rot": (-10, 0, 12)}}),
            (25, {"hips": {"loc": (0, 0, 0.048), "rot": (-10, 0, 0)}, "spine": {"rot": (-8, 0, 0)}, "head": {"rot": (-12, 0, 0)}, "jaw": {"rot": (28, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (-52, 0, 34)}, "forearm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (-52, 0, -34)}, "forearm_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (12, 0, 20)}}),
            (31, {"hips": {"loc": (0, 0, -0.008), "rot": (4, 0, 0)}, "head": {"rot": (-4, 0, 0)}, "jaw": {"rot": (12, 0, 0)}, "tail_01": {"rot": (4, 0, -14)}}),
            (38, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "forearm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "forearm_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.3}), (14, {"blink_crescent": 0.8}), (25, {"happy_smile": 1.0}), (38, {"happy_smile": 0.3})],
    )

    # ==========================================================================
    # RARE SPONTANEOUS SURPRISE EMOTES (+4 -> 25 Standard Clips!)
    # ==========================================================================

    # 22. WAVE_HELLO (40 frames / 1.67s — grounded happy stance, lifts right arm clearly out & waves 3 cheerful times!)
    _build_clip(
        arm_obj,
        "wave_hello",
        40,
        [
            (1, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "chest": {"rot": (0, 0, 0)}, "neck": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "forearm_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "forearm_L": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)}}),
            (6, {"hips": {"loc": (-0.006, 0, 0.004), "rot": (-4, -5, 4)}, "spine": {"rot": (-3, -4, 0)}, "chest": {"rot": (-3, -4, 0)}, "neck": {"rot": (-4, 4, -4)}, "head": {"rot": (-8, 10, -6)}, "jaw": {"rot": (18, 0, 0)}, "arm_R": {"rot": (-78, 22, -48)}, "forearm_R": {"rot": (-24, 0, -22)}, "arm_L": {"rot": (12, 0, 14)}, "tail_01": {"rot": (8, 0, 22)}, "tail_02": {"rot": (8, 0, 24)}}),
            (12, {"hips": {"loc": (-0.008, 0, 0.006), "rot": (-6, -6, 4)}, "spine": {"rot": (-4, -5, 0)}, "head": {"rot": (-10, 14, -8)}, "jaw": {"rot": (24, 0, 0)}, "arm_R": {"rot": (-92, -24, -16)}, "forearm_R": {"rot": (-36, 0, 20)}, "arm_L": {"rot": (12, 0, 16)}, "tail_01": {"rot": (10, 0, -22)}, "tail_02": {"rot": (8, 0, -26)}}),
            (18, {"hips": {"loc": (-0.005, 0, 0.003), "rot": (-4, -5, 2)}, "head": {"rot": (-8, 8, 4)}, "jaw": {"rot": (18, 0, 0)}, "arm_R": {"rot": (-74, 26, -54)}, "forearm_R": {"rot": (-20, 0, -26)}, "tail_01": {"rot": (8, 0, 24)}, "tail_02": {"rot": (8, 0, 26)}}),
            (24, {"hips": {"loc": (-0.008, 0, 0.006), "rot": (-6, -7, 4)}, "head": {"rot": (-10, 14, -8)}, "jaw": {"rot": (26, 0, 0)}, "arm_R": {"rot": (-94, -26, -14)}, "forearm_R": {"rot": (-38, 0, 22)}, "tail_01": {"rot": (10, 0, -24)}, "tail_02": {"rot": (10, 0, -28)}}),
            (30, {"hips": {"loc": (-0.004, 0, 0.003), "rot": (-3, -4, 0)}, "head": {"rot": (-6, 6, 4)}, "jaw": {"rot": (14, 0, 0)}, "arm_R": {"rot": (-72, 20, -44)}, "forearm_R": {"rot": (-18, 0, -18)}, "tail_01": {"rot": (6, 0, 16)}, "tail_02": {"rot": (4, 0, 18)}}),
            (40, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "chest": {"rot": (0, 0, 0)}, "neck": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "forearm_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "forearm_L": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)}}),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.35}), (12, {"happy_smile": 1.0, "blink_crescent": 0.35}), (24, {"happy_smile": 1.0, "blink_crescent": 0.45}), (40, {"happy_smile": 0.3})],
    )

    # 23. SILLY_WIGGLE (44 frames / 1.83s — goofy low hip/tail shimmy + alternating jazz-arm pumps + cheeky pop!)
    _build_clip(
        arm_obj,
        "silly_wiggle",
        44,
        [
            (1, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "chest": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)}, "tail_03": {"rot": (0, 0, 0)}}),
            (7, {"hips": {"loc": (0.018, 0, -0.012), "rot": (12, -14, -14)}, "spine": {"rot": (6, 12, 10)}, "chest": {"rot": (-4, 10, 8)}, "head": {"rot": (-10, -14, -10)}, "jaw": {"rot": (20, 0, 0)}, "arm_L": {"rot": (-62, 0, 28)}, "arm_R": {"rot": (16, 0, -14)}, "thigh_L": {"rot": (-18, 0, 0)}, "shin_L": {"rot": (24, 0, 0)}, "thigh_R": {"rot": (-18, 0, 0)}, "shin_R": {"rot": (24, 0, 0)}, "tail_01": {"rot": (16, 0, -34)}, "tail_02": {"rot": (14, 0, -38)}, "tail_03": {"rot": (10, 0, -36)}}),
            (13, {"hips": {"loc": (-0.018, 0, -0.010), "rot": (12, 14, 14)}, "spine": {"rot": (6, -12, -10)}, "chest": {"rot": (-4, -10, -8)}, "head": {"rot": (-10, 14, 10)}, "jaw": {"rot": (24, 0, 0)}, "arm_L": {"rot": (16, 0, 14)}, "arm_R": {"rot": (-62, 0, -28)}, "thigh_L": {"rot": (-18, 0, 0)}, "shin_L": {"rot": (24, 0, 0)}, "thigh_R": {"rot": (-18, 0, 0)}, "shin_R": {"rot": (24, 0, 0)}, "tail_01": {"rot": (16, 0, 34)}, "tail_02": {"rot": (14, 0, 38)}, "tail_03": {"rot": (10, 0, 36)}}),
            (19, {"hips": {"loc": (0.020, 0, -0.012), "rot": (12, -16, -16)}, "spine": {"rot": (6, 14, 12)}, "chest": {"rot": (-4, 12, 10)}, "head": {"rot": (-12, -16, -12)}, "jaw": {"rot": (24, 0, 0)}, "arm_L": {"rot": (-68, 0, 32)}, "arm_R": {"rot": (18, 0, -16)}, "thigh_L": {"rot": (-18, 0, 0)}, "shin_L": {"rot": (24, 0, 0)}, "thigh_R": {"rot": (-18, 0, 0)}, "shin_R": {"rot": (24, 0, 0)}, "tail_01": {"rot": (18, 0, -38)}, "tail_02": {"rot": (16, 0, -42)}, "tail_03": {"rot": (12, 0, -40)}}),
            (25, {"hips": {"loc": (-0.020, 0, -0.010), "rot": (12, 16, 16)}, "spine": {"rot": (6, -14, -12)}, "chest": {"rot": (-4, -12, -10)}, "head": {"rot": (-12, 16, 12)}, "jaw": {"rot": (26, 0, 0)}, "arm_L": {"rot": (18, 0, 16)}, "arm_R": {"rot": (-68, 0, -32)}, "thigh_L": {"rot": (-18, 0, 0)}, "shin_L": {"rot": (24, 0, 0)}, "thigh_R": {"rot": (-18, 0, 0)}, "shin_R": {"rot": (24, 0, 0)}, "tail_01": {"rot": (18, 0, 38)}, "tail_02": {"rot": (16, 0, 42)}, "tail_03": {"rot": (12, 0, 40)}}),
            (34, {"hips": {"loc": (0, 0, 0.044), "rot": (-10, 0, 0)}, "spine": {"rot": (-8, 0, 0)}, "chest": {"rot": (-6, 0, 0)}, "head": {"rot": (-12, 8, 6)}, "jaw": {"rot": (30, 0, 0)}, "arm_L": {"rot": (-74, 0, 34)}, "arm_R": {"rot": (-74, 0, -34)}, "thigh_L": {"rot": (-12, 0, 0)}, "shin_L": {"rot": (18, 0, 0)}, "thigh_R": {"rot": (-12, 0, 0)}, "shin_R": {"rot": (18, 0, 0)}, "tail_01": {"rot": (10, 0, -24)}, "tail_02": {"rot": (8, 0, -22)}, "tail_03": {"rot": (6, 0, -20)}}),
            (44, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "chest": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)}, "tail_03": {"rot": (0, 0, 0)}}),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.4}), (13, {"happy_smile": 1.0, "blink_crescent": 0.6}), (25, {"happy_smile": 1.0, "blink_crescent": 0.6}), (34, {"happy_smile": 1.0}), (44, {"happy_smile": 0.3})],
    )

    # 24. PLAYFUL_BOW (42 frames / 1.75s — arms-wide flourish -> deep playful bow + wagging high tail -> ta-da pop!)
    _build_clip(
        arm_obj,
        "playful_bow",
        42,
        [
            (1, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "chest": {"rot": (0, 0, 0)}, "neck": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)}}),
            (7, {"hips": {"loc": (0, 0, 0.016), "rot": (-8, 0, 0)}, "spine": {"rot": (-6, 0, 0)}, "head": {"rot": (-8, 0, 0)}, "jaw": {"rot": (16, 0, 0)}, "arm_L": {"rot": (-58, 0, 38)}, "arm_R": {"rot": (-58, 0, -38)}, "tail_01": {"rot": (-8, 0, 0)}}),
            (15, {"hips": {"loc": (0, -0.012, -0.018), "rot": (26, 0, 0)}, "spine": {"rot": (20, 0, 0)}, "chest": {"rot": (14, 0, 0)}, "neck": {"rot": (-14, 0, 0)}, "head": {"rot": (-26, 8, 6)}, "jaw": {"rot": (22, 0, 0)}, "arm_L": {"rot": (22, 0, 36)}, "arm_R": {"rot": (22, 0, -36)}, "thigh_L": {"rot": (-22, 0, 0)}, "shin_L": {"rot": (30, 0, 0)}, "thigh_R": {"rot": (-22, 0, 0)}, "shin_R": {"rot": (30, 0, 0)}, "tail_01": {"rot": (26, 0, -24)}, "tail_02": {"rot": (22, 0, -28)}}),
            (21, {"hips": {"loc": (0, -0.012, -0.018), "rot": (28, 0, 0)}, "spine": {"rot": (20, 0, 0)}, "chest": {"rot": (14, 0, 0)}, "neck": {"rot": (-14, 0, 0)}, "head": {"rot": (-26, -8, -6)}, "jaw": {"rot": (18, 0, 0)}, "eyelid_L": {"rot": (84, 0, 0)}, "eyelid_R": {"rot": (84, 0, 0)}, "arm_L": {"rot": (24, 0, 38)}, "arm_R": {"rot": (24, 0, -38)}, "thigh_L": {"rot": (-22, 0, 0)}, "shin_L": {"rot": (30, 0, 0)}, "thigh_R": {"rot": (-22, 0, 0)}, "shin_R": {"rot": (30, 0, 0)}, "tail_01": {"rot": (28, 0, 26)}, "tail_02": {"rot": (24, 0, 30)}}),
            (26, {"hips": {"loc": (0, -0.010, -0.016), "rot": (24, 0, 0)}, "spine": {"rot": (16, 0, 0)}, "head": {"rot": (-22, 6, 4)}, "jaw": {"rot": (22, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (-20, 0, 0)}, "shin_L": {"rot": (28, 0, 0)}, "thigh_R": {"rot": (-20, 0, 0)}, "shin_R": {"rot": (28, 0, 0)}, "tail_01": {"rot": (24, 0, -22)}, "tail_02": {"rot": (20, 0, -24)}}),
            (33, {"hips": {"loc": (0, 0, 0.036), "rot": (-10, 0, 0)}, "spine": {"rot": (-8, 0, 0)}, "head": {"rot": (-10, 0, 0)}, "jaw": {"rot": (26, 0, 0)}, "arm_L": {"rot": (-66, 0, 34)}, "arm_R": {"rot": (-66, 0, -34)}, "tail_01": {"rot": (10, 0, 18)}}),
            (42, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "chest": {"rot": (0, 0, 0)}, "neck": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)}}),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.35}), (18, {"happy_smile": 1.0, "blink_crescent": 0.5}), (33, {"happy_smile": 1.0}), (42, {"happy_smile": 0.3})],
    )

    # 25. TAIL_CHASE (46 frames / 1.92s — spots own tail -> silly upright 360-deg chompy circle chase via root +Y -> dizzy blink!)
    _build_clip(
        arm_obj,
        "tail_chase",
        46,
        [
            (1, {"root": {"rot": (0, 0, 0)}, "hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "neck": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)}, "tail_03": {"rot": (0, 0, 0)}}),
            (7, {"root": {"rot": (0, 22, 0)}, "hips": {"loc": (0, 0, 0.008), "rot": (8, 0, 0)}, "spine": {"rot": (6, 20, 0)}, "neck": {"rot": (6, 22, 0)}, "head": {"rot": (10, 32, 8)}, "jaw": {"rot": (24, 0, 0)}, "arm_L": {"rot": (-26, 0, 18)}, "arm_R": {"rot": (14, 0, -10)}, "tail_01": {"rot": (10, 0, 32)}, "tail_02": {"rot": (12, 0, 38)}, "tail_03": {"rot": (10, 0, 36)}}),
            (14, {"root": {"rot": (0, 120, 0)}, "hips": {"loc": (0, 0, 0.032), "rot": (12, 0, 0)}, "spine": {"rot": (8, 22, 0)}, "neck": {"rot": (6, 24, 0)}, "head": {"rot": (12, 34, 8)}, "jaw": {"rot": (30, 0, 0)}, "arm_L": {"rot": (-38, 0, 24)}, "arm_R": {"rot": (-22, 0, -18)}, "thigh_L": {"rot": (-22, 0, 0)}, "thigh_R": {"rot": (18, 0, 0)}, "tail_01": {"rot": (10, 0, 34)}, "tail_02": {"rot": (12, 0, 40)}, "tail_03": {"rot": (10, 0, 42)}}),
            (21, {"root": {"rot": (0, 220, 0)}, "hips": {"loc": (0, 0, 0.038), "rot": (12, 0, 0)}, "spine": {"rot": (8, 22, 0)}, "neck": {"rot": (6, 24, 0)}, "head": {"rot": (12, 34, 8)}, "jaw": {"rot": (12, 0, 0)}, "arm_L": {"rot": (-38, 0, 24)}, "arm_R": {"rot": (-22, 0, -18)}, "thigh_L": {"rot": (18, 0, 0)}, "thigh_R": {"rot": (-22, 0, 0)}, "tail_01": {"rot": (10, 0, 34)}, "tail_02": {"rot": (12, 0, 40)}, "tail_03": {"rot": (10, 0, 42)}}),
            (28, {"root": {"rot": (0, 318, 0)}, "hips": {"loc": (0, 0, 0.028), "rot": (10, 0, 0)}, "spine": {"rot": (6, 16, 0)}, "neck": {"rot": (4, 18, 0)}, "head": {"rot": (8, 26, 6)}, "jaw": {"rot": (28, 0, 0)}, "thigh_L": {"rot": (-20, 0, 0)}, "thigh_R": {"rot": (16, 0, 0)}, "tail_01": {"rot": (8, 0, 28)}, "tail_02": {"rot": (10, 0, 34)}, "tail_03": {"rot": (8, 0, 34)}}),
            (34, {"root": {"rot": (0, 360, 0)}, "hips": {"loc": (0, 0, 0.0), "rot": (2, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "neck": {"rot": (0, 0, 0)}, "head": {"rot": (-6, -14, -10)}, "jaw": {"rot": (16, 0, 0)}, "eyelid_L": {"rot": (84, 0, 0)}, "eyelid_R": {"rot": (84, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (4, 0, -18)}, "tail_02": {"rot": (4, 0, -20)}, "tail_03": {"rot": (0, 0, -16)}}),
            (39, {"root": {"rot": (0, 360, 0)}, "hips": {"loc": (0, 0, 0.008), "rot": (-4, 0, 0)}, "head": {"rot": (-6, 14, 10)}, "jaw": {"rot": (20, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (4, 0, 14)}, "tail_02": {"rot": (4, 0, 16)}, "tail_03": {"rot": (0, 0, 14)}}),
            (46, {"root": {"rot": (0, 360, 0)}, "hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "neck": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)}, "tail_03": {"rot": (0, 0, 0)}}),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.3}), (14, {"happy_smile": 1.0}), (28, {"happy_smile": 1.0}), (34, {"blink_crescent": 0.85, "happy_smile": 0.9}), (46, {"happy_smile": 0.3})],
    )

    # 26. BAND_JAM (24 frames / 1.00s seamless 120 BPM loop — bouncy twin-bongo drumming with alternating paws & happy singing!)
    _rex_jam_base = {
        "hips": {"loc": (0.0, 0.0, 0.004), "rot": (6.0, 0.0, 0.0)},
        "spine": {"rot": (6.0, 0.0, 0.0)},
        "chest": {"rot": (4.0, 0.0, 0.0)},
        "neck": {"rot": (-4.0, 0.0, 0.0)},
        "head": {"rot": (-6.0, 0.0, 0.0)},
        "jaw": {"rot": (12.0, 0.0, 0.0)},
        "arm_L": {"rot": (-44.0, 0.0, 12.0)},
        "forearm_L": {"rot": (-22.0, 0.0, 0.0)},
        "arm_R": {"rot": (-24.0, 0.0, -10.0)},
        "forearm_R": {"rot": (-14.0, 0.0, 0.0)},
        "tail_01": {"rot": (8.0, 0.0, 0.0)},
        "tail_02": {"rot": (6.0, 0.0, 0.0)},
    }
    _build_clip(
        arm_obj,
        "band_jam",
        24,
        [
            (1, _rex_jam_base),
            (6, {
                "hips": {"loc": (0.010, 0.0, 0.014), "rot": (10.0, -5.0, -6.0)},
                "spine": {"rot": (8.0, -4.0, 4.0)},
                "chest": {"rot": (6.0, -4.0, 4.0)},
                "neck": {"rot": (-6.0, 6.0, 4.0)},
                "head": {"rot": (-10.0, 8.0, 6.0)},
                "jaw": {"rot": (24.0, 0.0, 0.0)},
                "arm_L": {"rot": (-12.0, 0.0, 8.0)},
                "forearm_L": {"rot": (-6.0, 0.0, 0.0)},
                "arm_R": {"rot": (-64.0, 0.0, -18.0)},
                "forearm_R": {"rot": (-34.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, 22.0)},
                "tail_02": {"rot": (8.0, 0.0, 24.0)},
            }),
            (12, {
                "hips": {"loc": (0.0, 0.0, 0.002), "rot": (5.0, 0.0, 0.0)},
                "spine": {"rot": (5.0, 0.0, 0.0)},
                "chest": {"rot": (4.0, 0.0, 0.0)},
                "head": {"rot": (-2.0, 0.0, 0.0)},
                "jaw": {"rot": (14.0, 0.0, 0.0)},
                "arm_L": {"rot": (-62.0, 0.0, 18.0)},
                "forearm_L": {"rot": (-32.0, 0.0, 0.0)},
                "arm_R": {"rot": (-14.0, 0.0, -8.0)},
                "forearm_R": {"rot": (-6.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, -4.0)},
                "tail_02": {"rot": (6.0, 0.0, -4.0)},
            }),
            (18, {
                "hips": {"loc": (-0.010, 0.0, 0.014), "rot": (10.0, 5.0, 6.0)},
                "spine": {"rot": (8.0, 4.0, -4.0)},
                "chest": {"rot": (6.0, 4.0, -4.0)},
                "neck": {"rot": (-6.0, -6.0, -4.0)},
                "head": {"rot": (-10.0, -8.0, -6.0)},
                "jaw": {"rot": (26.0, 0.0, 0.0)},
                "arm_L": {"rot": (-14.0, 0.0, 8.0)},
                "forearm_L": {"rot": (-6.0, 0.0, 0.0)},
                "arm_R": {"rot": (-66.0, 0.0, -18.0)},
                "forearm_R": {"rot": (-34.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, -22.0)},
                "tail_02": {"rot": (8.0, 0.0, -24.0)},
            }),
            (24, _rex_jam_base),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.75}), (6, {"happy_smile": 1.0}), (18, {"happy_smile": 1.0, "blink_crescent": 0.35}), (24, {"happy_smile": 0.75})],
    )

    # 27. BUDDY_BOOP (44 frames / 1.83s — warm anticipation -> tender snout-boop + blissful crescent-eye nuzzle -> joyful pop-hop!)
    _rex_neutral_boop = {
        "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
        "spine": {"rot": (0.0, 0.0, 0.0)},
        "chest": {"rot": (0.0, 0.0, 0.0)},
        "neck": {"rot": (0.0, 0.0, 0.0)},
        "head": {"rot": (0.0, 0.0, 0.0)},
        "jaw": {"rot": (0.0, 0.0, 0.0)},
        "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
        "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
        "arm_L": {"rot": (0.0, 0.0, 0.0)},
        "forearm_L": {"rot": (0.0, 0.0, 0.0)},
        "arm_R": {"rot": (0.0, 0.0, 0.0)},
        "forearm_R": {"rot": (0.0, 0.0, 0.0)},
        "tail_01": {"rot": (0.0, 0.0, 0.0)},
        "tail_02": {"rot": (0.0, 0.0, 0.0)},
        "tail_03": {"rot": (0.0, 0.0, 0.0)},
    }
    _build_clip(
        arm_obj,
        "buddy_boop",
        44,
        [
            (1, _rex_neutral_boop),
            (8, {
                # Cozy shy anticipation pull-back with bright curious perk!
                "hips": {"loc": (0.0, 0.008, 0.006), "rot": (-6.0, 0.0, 0.0)},
                "spine": {"rot": (-4.0, 0.0, 0.0)},
                "chest": {"rot": (-4.0, 0.0, 0.0)},
                "neck": {"rot": (-6.0, 0.0, 0.0)},
                "head": {"rot": (-8.0, 6.0, 4.0)},
                "jaw": {"rot": (8.0, 0.0, 0.0)},
                "arm_L": {"rot": (-28.0, 0.0, 14.0)},
                "forearm_L": {"rot": (-18.0, 0.0, 0.0)},
                "arm_R": {"rot": (-28.0, 0.0, -14.0)},
                "forearm_R": {"rot": (-18.0, 0.0, 0.0)},
                "tail_01": {"rot": (6.0, 0.0, -14.0)},
                "tail_02": {"rot": (6.0, 0.0, -18.0)},
                "tail_03": {"rot": (4.0, 0.0, -14.0)},
            }),
            (16, {
                # Tender forward snout-boop with blissful crescent eyes & tucked happy arms!
                "hips": {"loc": (0.0, -0.022, 0.002), "rot": (12.0, 0.0, 0.0)},
                "spine": {"rot": (10.0, 0.0, 0.0)},
                "chest": {"rot": (8.0, 0.0, 0.0)},
                "neck": {"rot": (10.0, 0.0, 0.0)},
                "head": {"rot": (8.0, 4.0, 6.0)},
                "jaw": {"rot": (6.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (78.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (78.0, 0.0, 0.0)},
                "arm_L": {"rot": (-38.0, 0.0, 22.0)},
                "forearm_L": {"rot": (-26.0, 0.0, 0.0)},
                "arm_R": {"rot": (-38.0, 0.0, -22.0)},
                "forearm_R": {"rot": (-26.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, 22.0)},
                "tail_02": {"rot": (14.0, 0.0, 28.0)},
                "tail_03": {"rot": (12.0, 0.0, 26.0)},
            }),
            (22, {
                # Sweet cheek-nuzzle left with joyful wag!
                "hips": {"loc": (0.006, -0.020, 0.004), "rot": (11.0, -4.0, -4.0)},
                "spine": {"rot": (9.0, 3.0, 3.0)},
                "chest": {"rot": (7.0, 3.0, 3.0)},
                "neck": {"rot": (8.0, -6.0, -6.0)},
                "head": {"rot": (6.0, -12.0, -10.0)},
                "jaw": {"rot": (8.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (80.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (80.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, -24.0)},
                "tail_02": {"rot": (14.0, 0.0, -30.0)},
                "tail_03": {"rot": (12.0, 0.0, -28.0)},
            }),
            (28, {
                # Sweet cheek-nuzzle right!
                "hips": {"loc": (-0.006, -0.018, 0.006), "rot": (10.0, 4.0, 4.0)},
                "spine": {"rot": (8.0, -3.0, -3.0)},
                "chest": {"rot": (6.0, -3.0, -3.0)},
                "neck": {"rot": (7.0, 6.0, 6.0)},
                "head": {"rot": (5.0, 12.0, 10.0)},
                "jaw": {"rot": (12.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (76.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (76.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, 26.0)},
                "tail_02": {"rot": (14.0, 0.0, 32.0)},
                "tail_03": {"rot": (12.0, 0.0, 30.0)},
            }),
            (35, {
                # Elastic delighted recoil hop with wide sparkling eyes & happy chirp!
                "hips": {"loc": (0.0, 0.004, 0.032), "rot": (-8.0, 0.0, 0.0)},
                "spine": {"rot": (-6.0, 0.0, 0.0)},
                "chest": {"rot": (-6.0, 0.0, 0.0)},
                "neck": {"rot": (-6.0, 0.0, 0.0)},
                "head": {"rot": (-10.0, 6.0, 4.0)},
                "jaw": {"rot": (24.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "arm_L": {"rot": (-64.0, 0.0, 28.0)},
                "forearm_L": {"rot": (-22.0, 0.0, 0.0)},
                "arm_R": {"rot": (-64.0, 0.0, -28.0)},
                "forearm_R": {"rot": (-22.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, -18.0)},
                "tail_02": {"rot": (10.0, 0.0, -22.0)},
                "tail_03": {"rot": (8.0, 0.0, -18.0)},
            }),
            (44, _rex_neutral_boop),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.35}),
            (16, {"happy_smile": 1.0, "blink_crescent": 0.85}),
            (28, {"happy_smile": 1.0, "blink_crescent": 0.9}),
            (35, {"happy_smile": 1.0, "blink_crescent": 0.0}),
            (44, {"happy_smile": 0.35}),
        ],
    )

    # 28. BUDDY_CHEER (28 frames / 1.17s seamless loop — upbeat double-bounce tiny-arm cheerleader pumps!)
    _rex_cheer_base = {
        "hips": {"loc": (0.0, 0.0, 0.006), "rot": (6.0, 0.0, 0.0)},
        "spine": {"rot": (4.0, 0.0, 0.0)},
        "chest": {"rot": (2.0, 0.0, 0.0)},
        "neck": {"rot": (-4.0, 0.0, 0.0)},
        "head": {"rot": (-4.0, 0.0, 0.0)},
        "jaw": {"rot": (12.0, 0.0, 0.0)},
        "arm_L": {"rot": (-26.0, 0.0, 14.0)},
        "forearm_L": {"rot": (-14.0, 0.0, 0.0)},
        "arm_R": {"rot": (-26.0, 0.0, -14.0)},
        "forearm_R": {"rot": (-14.0, 0.0, 0.0)},
        "thigh_L": {"rot": (-10.0, 0.0, 0.0)},
        "shin_L": {"rot": (14.0, 0.0, 0.0)},
        "thigh_R": {"rot": (-10.0, 0.0, 0.0)},
        "shin_R": {"rot": (14.0, 0.0, 0.0)},
        "tail_01": {"rot": (10.0, 0.0, 0.0)},
        "tail_02": {"rot": (8.0, 0.0, 0.0)},
        "tail_03": {"rot": (6.0, 0.0, 0.0)},
    }
    _build_clip(
        arm_obj,
        "buddy_cheer",
        28,
        [
            (1, _rex_cheer_base),
            (7, {
                # Cheer Bounce #1 (Left accent, both tiny arms pumping skyward!)
                "hips": {"loc": (0.010, 0.0, 0.036), "rot": (-6.0, -6.0, -6.0)},
                "spine": {"rot": (-6.0, 4.0, 4.0)},
                "chest": {"rot": (-6.0, 4.0, 4.0)},
                "neck": {"rot": (-6.0, 6.0, 6.0)},
                "head": {"rot": (-10.0, 10.0, 10.0)},
                "jaw": {"rot": (26.0, 0.0, 0.0)},
                "arm_L": {"rot": (-72.0, 0.0, 32.0)},
                "forearm_L": {"rot": (-32.0, 0.0, 0.0)},
                "arm_R": {"rot": (-64.0, 0.0, -26.0)},
                "forearm_R": {"rot": (-26.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-4.0, 0.0, 0.0)},
                "shin_L": {"rot": (6.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-4.0, 0.0, 0.0)},
                "shin_R": {"rot": (6.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, 26.0)},
                "tail_02": {"rot": (10.0, 0.0, 30.0)},
                "tail_03": {"rot": (8.0, 0.0, 28.0)},
            }),
            (14, {
                # Elastic mid-squash cushion!
                "hips": {"loc": (0.0, 0.0, 0.004), "rot": (8.0, 0.0, 0.0)},
                "spine": {"rot": (6.0, 0.0, 0.0)},
                "chest": {"rot": (4.0, 0.0, 0.0)},
                "neck": {"rot": (-4.0, 0.0, 0.0)},
                "head": {"rot": (-2.0, 0.0, 0.0)},
                "jaw": {"rot": (10.0, 0.0, 0.0)},
                "arm_L": {"rot": (-18.0, 0.0, 10.0)},
                "forearm_L": {"rot": (-10.0, 0.0, 0.0)},
                "arm_R": {"rot": (-18.0, 0.0, -10.0)},
                "forearm_R": {"rot": (-10.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-14.0, 0.0, 0.0)},
                "shin_L": {"rot": (20.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-14.0, 0.0, 0.0)},
                "shin_R": {"rot": (20.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, 0.0)},
                "tail_02": {"rot": (8.0, 0.0, 0.0)},
                "tail_03": {"rot": (6.0, 0.0, 0.0)},
            }),
            (21, {
                # Cheer Bounce #2 (Right accent, mirror arms pump + joyful grin!)
                "hips": {"loc": (-0.010, 0.0, 0.036), "rot": (-6.0, 6.0, 6.0)},
                "spine": {"rot": (-6.0, -4.0, -4.0)},
                "chest": {"rot": (-6.0, -4.0, -4.0)},
                "neck": {"rot": (-6.0, -6.0, -6.0)},
                "head": {"rot": (-10.0, -10.0, -10.0)},
                "jaw": {"rot": (28.0, 0.0, 0.0)},
                "arm_L": {"rot": (-64.0, 0.0, 26.0)},
                "forearm_L": {"rot": (-26.0, 0.0, 0.0)},
                "arm_R": {"rot": (-72.0, 0.0, -32.0)},
                "forearm_R": {"rot": (-32.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-4.0, 0.0, 0.0)},
                "shin_L": {"rot": (6.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-4.0, 0.0, 0.0)},
                "shin_R": {"rot": (6.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, -26.0)},
                "tail_02": {"rot": (10.0, 0.0, -30.0)},
                "tail_03": {"rot": (8.0, 0.0, -28.0)},
            }),
            (28, _rex_cheer_base),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.85}),
            (7, {"happy_smile": 1.0}),
            (14, {"happy_smile": 0.9, "blink_crescent": 0.4}),
            (21, {"happy_smile": 1.0}),
            (28, {"happy_smile": 0.85}),
        ],
    )

    # 29. PARADE_MARCH (24 frames / 1.00s seamless loop — bouncy high-step conga prance with sassy hip & head swagger!)
    _rex_parade_base = {
        "hips": {"loc": (0.010, 0.0, 0.014), "rot": (-2.0, -8.0, 8.0)},
        "spine": {"rot": (-2.0, 6.0, -5.0)},
        "chest": {"rot": (-4.0, 6.0, -4.0)},
        "neck": {"rot": (-4.0, -4.0, -4.0)},
        "head": {"rot": (-6.0, -8.0, -8.0)},
        "jaw": {"rot": (14.0, 0.0, 0.0)},
        "thigh_L": {"rot": (-22.0, 0.0, 0.0)},
        "shin_L": {"rot": (16.0, 0.0, 0.0)},
        "foot_L": {"rot": (6.0, 0.0, 0.0)},
        "thigh_R": {"rot": (14.0, 0.0, 0.0)},
        "shin_R": {"rot": (8.0, 0.0, 0.0)},
        "foot_R": {"rot": (-12.0, 0.0, 0.0)},
        "arm_L": {"rot": (16.0, 0.0, 10.0)},
        "arm_R": {"rot": (-52.0, 0.0, -22.0)},
        "tail_01": {"rot": (10.0, 0.0, -24.0)},
        "tail_02": {"rot": (10.0, 0.0, -26.0)},
        "tail_03": {"rot": (8.0, 0.0, -20.0)},
    }
    _build_clip(
        arm_obj,
        "parade_march",
        24,
        [
            (1, _rex_parade_base),
            (6, {
                # High-knee right march apex with buoyant hop & proud grin!
                "hips": {"loc": (0.012, 0.0, 0.032), "rot": (-6.0, -4.0, 3.0)},
                "spine": {"rot": (-4.0, 2.0, -2.0)},
                "chest": {"rot": (-4.0, 2.0, -2.0)},
                "neck": {"rot": (-4.0, 2.0, 2.0)},
                "head": {"rot": (-8.0, 4.0, 4.0)},
                "jaw": {"rot": (20.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-4.0, 0.0, 0.0)},
                "shin_L": {"rot": (4.0, 0.0, 0.0)},
                "foot_L": {"rot": (0.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-42.0, 0.0, 0.0)},
                "shin_R": {"rot": (56.0, 0.0, 0.0)},
                "foot_R": {"rot": (-8.0, 0.0, 0.0)},
                "arm_L": {"rot": (-38.0, 0.0, 18.0)},
                "arm_R": {"rot": (-24.0, 0.0, -14.0)},
                "tail_01": {"rot": (12.0, 0.0, 6.0)},
                "tail_02": {"rot": (10.0, 0.0, -8.0)},
                "tail_03": {"rot": (8.0, 0.0, -18.0)},
            }),
            (12, {
                # Right plant with cheerful mirror swagger!
                "hips": {"loc": (-0.010, 0.0, 0.014), "rot": (-2.0, 8.0, -8.0)},
                "spine": {"rot": (-2.0, -6.0, 5.0)},
                "chest": {"rot": (-4.0, -6.0, 4.0)},
                "neck": {"rot": (-4.0, 4.0, 4.0)},
                "head": {"rot": (-6.0, 8.0, 8.0)},
                "jaw": {"rot": (14.0, 0.0, 0.0)},
                "thigh_L": {"rot": (14.0, 0.0, 0.0)},
                "shin_L": {"rot": (8.0, 0.0, 0.0)},
                "foot_L": {"rot": (-12.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-22.0, 0.0, 0.0)},
                "shin_R": {"rot": (16.0, 0.0, 0.0)},
                "foot_R": {"rot": (6.0, 0.0, 0.0)},
                "arm_L": {"rot": (-52.0, 0.0, 22.0)},
                "arm_R": {"rot": (16.0, 0.0, -10.0)},
                "tail_01": {"rot": (10.0, 0.0, 24.0)},
                "tail_02": {"rot": (10.0, 0.0, 26.0)},
                "tail_03": {"rot": (8.0, 0.0, 20.0)},
            }),
            (18, {
                # High-knee left march apex!
                "hips": {"loc": (-0.012, 0.0, 0.032), "rot": (-6.0, 4.0, -3.0)},
                "spine": {"rot": (-4.0, -2.0, 2.0)},
                "chest": {"rot": (-4.0, -2.0, 2.0)},
                "neck": {"rot": (-4.0, -2.0, -2.0)},
                "head": {"rot": (-8.0, -4.0, -4.0)},
                "jaw": {"rot": (20.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-42.0, 0.0, 0.0)},
                "shin_L": {"rot": (56.0, 0.0, 0.0)},
                "foot_L": {"rot": (-8.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-4.0, 0.0, 0.0)},
                "shin_R": {"rot": (4.0, 0.0, 0.0)},
                "foot_R": {"rot": (0.0, 0.0, 0.0)},
                "arm_L": {"rot": (-24.0, 0.0, 14.0)},
                "arm_R": {"rot": (-38.0, 0.0, -18.0)},
                "tail_01": {"rot": (12.0, 0.0, -6.0)},
                "tail_02": {"rot": (10.0, 0.0, 8.0)},
                "tail_03": {"rot": (8.0, 0.0, 18.0)},
            }),
            (24, _rex_parade_base),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.85}), (6, {"happy_smile": 1.0}), (18, {"happy_smile": 1.0}), (24, {"happy_smile": 0.85})],
    )

    # 30. PHOTO_POSE (48 frames / 2.00s — grounded proud puffed chest + flexed tiny arms + cheeky single-eye wink!)
    _build_clip(
        arm_obj,
        "photo_pose",
        48,
        [
            (1, _rex_neutral_boop),
            (6, {
                # Snappy anticipation dip before popping into hero photo pose!
                "hips": {"loc": (0.0, 0.0, -0.006), "rot": (6.0, 0.0, 0.0)},
                "spine": {"rot": (5.0, 0.0, 0.0)},
                "head": {"rot": (4.0, 0.0, 0.0)},
                "arm_L": {"rot": (12.0, 0.0, 8.0)},
                "arm_R": {"rot": (12.0, 0.0, -8.0)},
                "tail_01": {"rot": (-4.0, 0.0, 0.0)},
            }),
            (13, {
                # STRIKE THE POSE! Planted grounded feet, puffed proud chest, flexing both tiny arms, beaming at camera!
                "hips": {"loc": (0.004, 0.0, 0.002), "rot": (-4.0, -7.0, 4.0)},
                "spine": {"rot": (-4.0, 4.0, -3.0)},
                "chest": {"rot": (-6.0, 4.0, -3.0)},
                "neck": {"rot": (4.0, 4.0, 6.0)},
                "head": {"rot": (8.0, 12.0, 12.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "arm_L": {"rot": (-66.0, 0.0, 34.0)},
                "forearm_L": {"rot": (-44.0, 0.0, 0.0)},
                "arm_R": {"rot": (-66.0, 0.0, -34.0)},
                "forearm_R": {"rot": (-44.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, 22.0)},
                "tail_02": {"rot": (14.0, 0.0, 26.0)},
                "tail_03": {"rot": (12.0, 0.0, 24.0)},
            }),
            (22, {
                # Living breathing hold right before the wink
                "hips": {"loc": (0.004, 0.0, 0.003), "rot": (-5.0, -7.0, 4.0)},
                "spine": {"rot": (-5.0, 4.0, -3.0)},
                "chest": {"rot": (-6.0, 4.0, -3.0)},
                "neck": {"rot": (4.0, 4.0, 6.0)},
                "head": {"rot": (8.0, 14.0, 14.0)},
                "jaw": {"rot": (24.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "arm_L": {"rot": (-70.0, 0.0, 36.0)},
                "forearm_L": {"rot": (-46.0, 0.0, 0.0)},
                "arm_R": {"rot": (-70.0, 0.0, -36.0)},
                "forearm_R": {"rot": (-46.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, -16.0)},
                "tail_02": {"rot": (14.0, 0.0, -20.0)},
                "tail_03": {"rot": (12.0, 0.0, -18.0)},
            }),
            (26, {
                # CHEEKY SINGLE-EYE WINK! (L eye closes cleanly while R stays sparkling wide!)
                "hips": {"loc": (0.004, 0.0, 0.002), "rot": (-4.0, -7.0, 4.0)},
                "spine": {"rot": (-4.0, 4.0, -3.0)},
                "chest": {"rot": (-6.0, 4.0, -3.0)},
                "neck": {"rot": (4.0, 4.0, 8.0)},
                "head": {"rot": (9.0, 16.0, 16.0)},
                "jaw": {"rot": (26.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (84.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "arm_L": {"rot": (-70.0, 0.0, 36.0)},
                "forearm_L": {"rot": (-46.0, 0.0, 0.0)},
                "arm_R": {"rot": (-70.0, 0.0, -36.0)},
                "forearm_R": {"rot": (-46.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, 18.0)},
                "tail_02": {"rot": (14.0, 0.0, 22.0)},
                "tail_03": {"rot": (12.0, 0.0, 20.0)},
            }),
            (32, {
                # Hold cheeky wink cleanly so kids catch it!
                "hips": {"loc": (0.004, 0.0, 0.002), "rot": (-4.0, -7.0, 4.0)},
                "spine": {"rot": (-4.0, 4.0, -3.0)},
                "chest": {"rot": (-6.0, 4.0, -3.0)},
                "neck": {"rot": (4.0, 4.0, 8.0)},
                "head": {"rot": (9.0, 16.0, 16.0)},
                "jaw": {"rot": (24.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (84.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "arm_L": {"rot": (-68.0, 0.0, 34.0)},
                "forearm_L": {"rot": (-44.0, 0.0, 0.0)},
                "arm_R": {"rot": (-68.0, 0.0, -34.0)},
                "forearm_R": {"rot": (-44.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, 22.0)},
                "tail_02": {"rot": (14.0, 0.0, 26.0)},
                "tail_03": {"rot": (12.0, 0.0, 22.0)},
            }),
            (37, {
                # Pop wink open with happy nod!
                "hips": {"loc": (0.0, 0.0, 0.002), "rot": (-3.0, -4.0, 2.0)},
                "spine": {"rot": (-3.0, 2.0, -1.0)},
                "chest": {"rot": (-4.0, 2.0, -1.0)},
                "neck": {"rot": (2.0, 2.0, 4.0)},
                "head": {"rot": (4.0, 8.0, 8.0)},
                "jaw": {"rot": (20.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "arm_L": {"rot": (-52.0, 0.0, 26.0)},
                "forearm_L": {"rot": (-28.0, 0.0, 0.0)},
                "arm_R": {"rot": (-52.0, 0.0, -26.0)},
                "forearm_R": {"rot": (-28.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, -14.0)},
                "tail_02": {"rot": (8.0, 0.0, -16.0)},
            }),
            (48, _rex_neutral_boop),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.4}),
            (13, {"happy_smile": 1.0}),
            (26, {"happy_smile": 1.0}),
            (37, {"happy_smile": 1.0}),
            (48, {"happy_smile": 0.4}),
        ],
    )

    # 31. STARTLE_GIGGLE (44 frames / 1.83s — comical wide-eyed startle pop -> curious peek -> relieved crescent-eye belly-giggle!)
    _build_clip(
        arm_obj,
        "startle_giggle",
        44,
        [
            (1, _rex_neutral_boop),
            (4, {
                # Quick anticipation drop right as the spicy ACHOO hits!
                "hips": {"loc": (0.0, 0.004, -0.008), "rot": (6.0, 0.0, 0.0)},
                "spine": {"rot": (4.0, 0.0, 0.0)},
                "head": {"rot": (4.0, 0.0, 0.0)},
                "arm_L": {"rot": (-18.0, 0.0, 12.0)},
                "arm_R": {"rot": (-18.0, 0.0, -12.0)},
            }),
            (9, {
                # BEAT 1 — COMICAL STARTLE POP! Wide-eyed spring-back hop, tiny arms thrown wide, "Whoa!!" gasp!
                "hips": {"loc": (0.0, 0.022, 0.044), "rot": (-8.0, 0.0, 0.0)},
                "spine": {"rot": (-6.0, 0.0, 0.0)},
                "chest": {"rot": (-6.0, 0.0, 0.0)},
                "neck": {"rot": (6.0, 0.0, 0.0)},
                "head": {"rot": (8.0, 0.0, 6.0)},
                "jaw": {"rot": (28.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "arm_L": {"rot": (-74.0, 0.0, 38.0)},
                "forearm_L": {"rot": (-22.0, 0.0, 0.0)},
                "arm_R": {"rot": (-74.0, 0.0, -38.0)},
                "forearm_R": {"rot": (-22.0, 0.0, 0.0)},
                "tail_01": {"rot": (-12.0, 0.0, 0.0)},
                "tail_02": {"rot": (-14.0, 0.0, 0.0)},
                "tail_03": {"rot": (-10.0, 0.0, 0.0)},
            }),
            (16, {
                # BEAT 2 — CURIOUS REALIZATION PEEK! Lands grounded, tilts head warmly ("Oh, just a sneeze!")
                "hips": {"loc": (0.0, 0.004, 0.002), "rot": (4.0, 0.0, 0.0)},
                "spine": {"rot": (4.0, 0.0, 0.0)},
                "chest": {"rot": (2.0, 0.0, 0.0)},
                "neck": {"rot": (-2.0, 6.0, 6.0)},
                "head": {"rot": (-4.0, 12.0, 14.0)},
                "jaw": {"rot": (8.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "arm_L": {"rot": (-30.0, 0.0, 14.0)},
                "forearm_L": {"rot": (-20.0, 0.0, 0.0)},
                "arm_R": {"rot": (-30.0, 0.0, -14.0)},
                "forearm_R": {"rot": (-20.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, -12.0)},
                "tail_02": {"rot": (6.0, 0.0, -16.0)},
            }),
            (23, {
                # BEAT 3 — RELIEVED BELLY-GIGGLE #1! Crescent-eye chuckle hugging tummy, happy left bob!
                "hips": {"loc": (0.008, -0.004, 0.012), "rot": (10.0, -6.0, -6.0)},
                "spine": {"rot": (8.0, 4.0, 4.0)},
                "chest": {"rot": (6.0, 4.0, 4.0)},
                "neck": {"rot": (-6.0, -6.0, -6.0)},
                "head": {"rot": (-8.0, -10.0, -12.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (80.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (80.0, 0.0, 0.0)},
                "arm_L": {"rot": (-48.0, 0.0, -14.0)},
                "forearm_L": {"rot": (-38.0, 0.0, 0.0)},
                "arm_R": {"rot": (-48.0, 0.0, 14.0)},
                "forearm_R": {"rot": (-38.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, 26.0)},
                "tail_02": {"rot": (14.0, 0.0, 32.0)},
                "tail_03": {"rot": (12.0, 0.0, 28.0)},
            }),
            (28, {
                # Mid-giggle elastic cushion!
                "hips": {"loc": (0.0, -0.002, 0.002), "rot": (6.0, 0.0, 0.0)},
                "spine": {"rot": (4.0, 0.0, 0.0)},
                "chest": {"rot": (4.0, 0.0, 0.0)},
                "neck": {"rot": (-4.0, 0.0, 0.0)},
                "head": {"rot": (-4.0, 0.0, 0.0)},
                "jaw": {"rot": (12.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (82.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (82.0, 0.0, 0.0)},
                "arm_L": {"rot": (-38.0, 0.0, -8.0)},
                "forearm_L": {"rot": (-32.0, 0.0, 0.0)},
                "arm_R": {"rot": (-38.0, 0.0, 8.0)},
                "forearm_R": {"rot": (-32.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, -10.0)},
                "tail_02": {"rot": (10.0, 0.0, -14.0)},
            }),
            (33, {
                # RELIEVED BELLY-GIGGLE #2! Mirror joyful right bob & wide happy giggle!
                "hips": {"loc": (-0.008, -0.004, 0.016), "rot": (9.0, 6.0, 6.0)},
                "spine": {"rot": (7.0, -4.0, -4.0)},
                "chest": {"rot": (6.0, -4.0, -4.0)},
                "neck": {"rot": (-6.0, 6.0, 6.0)},
                "head": {"rot": (-8.0, 10.0, 12.0)},
                "jaw": {"rot": (24.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (80.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (80.0, 0.0, 0.0)},
                "arm_L": {"rot": (-52.0, 0.0, -16.0)},
                "forearm_L": {"rot": (-40.0, 0.0, 0.0)},
                "arm_R": {"rot": (-52.0, 0.0, 16.0)},
                "forearm_R": {"rot": (-40.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, -26.0)},
                "tail_02": {"rot": (14.0, 0.0, -32.0)},
                "tail_03": {"rot": (12.0, 0.0, -28.0)},
            }),
            (39, {
                # Warm eyes pop back open with beaming grin before settle!
                "hips": {"loc": (0.0, 0.0, 0.004), "rot": (-2.0, 0.0, 0.0)},
                "spine": {"rot": (-2.0, 0.0, 0.0)},
                "head": {"rot": (-4.0, 4.0, 4.0)},
                "jaw": {"rot": (14.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, 14.0)},
                "tail_02": {"rot": (6.0, 0.0, 16.0)},
            }),
            (44, _rex_neutral_boop),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.35, "brow_fierce": 0.0}),
            (9, {"happy_smile": 0.1, "brow_fierce": 0.55, "blink_crescent": 0.0}),
            (16, {"happy_smile": 0.75, "brow_fierce": 0.0, "blink_crescent": 0.0}),
            (23, {"happy_smile": 1.0, "blink_crescent": 0.9}),
            (33, {"happy_smile": 1.0, "blink_crescent": 0.9}),
            (39, {"happy_smile": 1.0, "blink_crescent": 0.0}),
            (44, {"happy_smile": 0.35, "blink_crescent": 0.0}),
        ],
    )

    # 32. CUDDLE_NUZZLE (36 frames / 1.50s seamless loop — grounded warm side-leaning cheek-nuzzle & tucked-arm purr!)
    _rex_cuddle_base = {
        "hips": {"loc": (0.008, 0.0, 0.002), "rot": (4.0, -4.0, -7.0)},
        "spine": {"rot": (4.0, -3.0, -6.0)},
        "chest": {"rot": (3.0, -2.0, -5.0)},
        "neck": {"rot": (2.0, -6.0, -8.0)},
        "head": {"rot": (2.0, -10.0, -12.0)},
        "jaw": {"rot": (6.0, 0.0, 0.0)},
        "eyelid_L": {"rot": (82.0, 0.0, 0.0)},
        "eyelid_R": {"rot": (82.0, 0.0, 0.0)},
        "arm_L": {"rot": (-38.0, 0.0, -12.0)},
        "forearm_L": {"rot": (-32.0, 0.0, 0.0)},
        "arm_R": {"rot": (-36.0, 0.0, 12.0)},
        "forearm_R": {"rot": (-30.0, 0.0, 0.0)},
        "tail_01": {"rot": (10.0, 0.0, 14.0)},
        "tail_02": {"rot": (10.0, 0.0, 18.0)},
        "tail_03": {"rot": (8.0, 0.0, 16.0)},
    }
    _build_clip(
        arm_obj,
        "cuddle_nuzzle",
        36,
        [
            (1, _rex_cuddle_base),
            (10, {
                # Deep cozy cheek press into buddy shoulder with blissful slow purr breath!
                "hips": {"loc": (0.012, -0.004, 0.004), "rot": (6.0, -6.0, -10.0)},
                "spine": {"rot": (5.0, -4.0, -8.0)},
                "chest": {"rot": (4.0, -3.0, -6.0)},
                "neck": {"rot": (4.0, -8.0, -12.0)},
                "head": {"rot": (4.0, -14.0, -16.0)},
                "jaw": {"rot": (8.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (84.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (84.0, 0.0, 0.0)},
                "arm_L": {"rot": (-44.0, 0.0, -16.0)},
                "forearm_L": {"rot": (-36.0, 0.0, 0.0)},
                "arm_R": {"rot": (-42.0, 0.0, 16.0)},
                "forearm_R": {"rot": (-34.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, -12.0)},
                "tail_02": {"rot": (12.0, 0.0, -16.0)},
                "tail_03": {"rot": (10.0, 0.0, -14.0)},
            }),
            (18, {
                # Gentle warm exhale rolling cheek softly upright!
                "hips": {"loc": (0.004, 0.0, 0.001), "rot": (2.0, -2.0, -4.0)},
                "spine": {"rot": (2.0, -1.0, -3.0)},
                "chest": {"rot": (1.0, -1.0, -3.0)},
                "neck": {"rot": (0.0, -3.0, -4.0)},
                "head": {"rot": (-2.0, -6.0, -6.0)},
                "jaw": {"rot": (10.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (82.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (82.0, 0.0, 0.0)},
                "arm_L": {"rot": (-34.0, 0.0, -10.0)},
                "forearm_L": {"rot": (-28.0, 0.0, 0.0)},
                "arm_R": {"rot": (-32.0, 0.0, 10.0)},
                "forearm_R": {"rot": (-26.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, 16.0)},
                "tail_02": {"rot": (10.0, 0.0, 20.0)},
                "tail_03": {"rot": (8.0, 0.0, 18.0)},
            }),
            (27, {
                # Second affectionate rub-in with happy slow tail swish!
                "hips": {"loc": (0.011, -0.003, 0.003), "rot": (5.0, -5.0, -9.0)},
                "spine": {"rot": (4.0, -3.0, -7.0)},
                "chest": {"rot": (3.0, -3.0, -6.0)},
                "neck": {"rot": (3.0, -8.0, -10.0)},
                "head": {"rot": (3.0, -12.0, -14.0)},
                "jaw": {"rot": (7.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (84.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (84.0, 0.0, 0.0)},
                "arm_L": {"rot": (-42.0, 0.0, -14.0)},
                "forearm_L": {"rot": (-34.0, 0.0, 0.0)},
                "arm_R": {"rot": (-40.0, 0.0, 14.0)},
                "forearm_R": {"rot": (-32.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, -14.0)},
                "tail_02": {"rot": (12.0, 0.0, -18.0)},
                "tail_03": {"rot": (10.0, 0.0, -16.0)},
            }),
            (36, _rex_cuddle_base),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.95, "blink_crescent": 0.9}),
            (18, {"happy_smile": 1.0, "blink_crescent": 0.95}),
            (36, {"happy_smile": 0.95, "blink_crescent": 0.9}),
        ],
    )

    # 33. PASS_TOSS (30 frames / 1.25s — eager coiled wind-up f1..f9 -> snappy bouncy snout-bat pass at f11/0.42s -> joyful watch-it-fly!)
    _build_clip(
        arm_obj,
        "pass_toss",
        30,
        [
            (1, _rex_neutral_boop),
            (6, {
                # Eager coiled wind-up aiming straight at receiver buddy!
                "hips": {"loc": (0.0, 0.014, -0.008), "rot": (12.0, 0.0, 0.0)},
                "spine": {"rot": (10.0, 0.0, 0.0)},
                "chest": {"rot": (8.0, 0.0, 0.0)},
                "neck": {"rot": (-8.0, 0.0, 0.0)},
                "head": {"rot": (-12.0, 0.0, 0.0)},
                "jaw": {"rot": (12.0, 0.0, 0.0)},
                "arm_L": {"rot": (16.0, 0.0, 12.0)},
                "arm_R": {"rot": (16.0, 0.0, -12.0)},
                "tail_01": {"rot": (14.0, 0.0, -18.0)},
                "tail_02": {"rot": (12.0, 0.0, -22.0)},
            }),
            (9, {
                # Peak spring tension right before 0.42s launch!
                "hips": {"loc": (0.0, 0.018, -0.010), "rot": (14.0, 0.0, 0.0)},
                "spine": {"rot": (12.0, 0.0, 0.0)},
                "chest": {"rot": (10.0, 0.0, 0.0)},
                "neck": {"rot": (-10.0, 0.0, 0.0)},
                "head": {"rot": (-14.0, 0.0, 0.0)},
                "jaw": {"rot": (16.0, 0.0, 0.0)},
                "arm_L": {"rot": (20.0, 0.0, 14.0)},
                "arm_R": {"rot": (20.0, 0.0, -14.0)},
                "tail_01": {"rot": (16.0, 0.0, 20.0)},
                "tail_02": {"rot": (14.0, 0.0, 24.0)},
            }),
            (13, {
                # SNAPPY BOUNCY SNOUT-BAT & TWIN-ARM PASS LAUNCH! (synced with 0.42s buddy_ball_pass!)
                "hips": {"loc": (0.0, -0.022, 0.028), "rot": (-10.0, 0.0, 0.0)},
                "spine": {"rot": (-8.0, 0.0, 0.0)},
                "chest": {"rot": (-8.0, 0.0, 0.0)},
                "neck": {"rot": (-4.0, 0.0, 0.0)},
                "head": {"rot": (6.0, 4.0, 4.0)},
                "jaw": {"rot": (28.0, 0.0, 0.0)},
                "arm_L": {"rot": (-72.0, 0.0, 32.0)},
                "forearm_L": {"rot": (-24.0, 0.0, 0.0)},
                "arm_R": {"rot": (-72.0, 0.0, -32.0)},
                "forearm_R": {"rot": (-24.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, -24.0)},
                "tail_02": {"rot": (10.0, 0.0, -28.0)},
                "tail_03": {"rot": (8.0, 0.0, -24.0)},
            }),
            (20, {
                # Proud grinning watch-it-go follow-through & happy tail wag!
                "hips": {"loc": (0.0, -0.008, 0.010), "rot": (-4.0, 0.0, 0.0)},
                "spine": {"rot": (-4.0, 0.0, 0.0)},
                "chest": {"rot": (-4.0, 0.0, 0.0)},
                "neck": {"rot": (-2.0, 4.0, 4.0)},
                "head": {"rot": (2.0, 8.0, 8.0)},
                "jaw": {"rot": (20.0, 0.0, 0.0)},
                "arm_L": {"rot": (-48.0, 0.0, 22.0)},
                "forearm_L": {"rot": (-20.0, 0.0, 0.0)},
                "arm_R": {"rot": (-48.0, 0.0, -22.0)},
                "forearm_R": {"rot": (-20.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, 22.0)},
                "tail_02": {"rot": (10.0, 0.0, 26.0)},
                "tail_03": {"rot": (8.0, 0.0, 20.0)},
            }),
            (30, _rex_neutral_boop),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.45}),
            (9, {"happy_smile": 0.65, "brow_fierce": 0.35}),
            (13, {"happy_smile": 1.0, "brow_fierce": 0.0}),
            (20, {"happy_smile": 1.0, "blink_crescent": 0.35}),
            (30, {"happy_smile": 0.45, "blink_crescent": 0.0}),
        ],
    )

    # 34. TUG_PULL (32 frames / 1.333s seamless loop @ 0.75 Hz — Baby T-Rex braced terrier tug-of-war pull & head-shake!)
    _rex_tug_base = {
        "hips": {"loc": (0.0, 0.014, 0.002), "rot": (-11.0, 0.0, 0.0)},
        "spine": {"rot": (-6.0, 0.0, 0.0)},
        "chest": {"rot": (-6.0, 0.0, 0.0)},
        "neck": {"rot": (10.0, 0.0, 0.0)},
        "head": {"rot": (8.0, 0.0, 0.0)},
        "jaw": {"rot": (12.0, 0.0, 0.0)},
        "eyelid_L": {"rot": (8.0, 0.0, 0.0)},
        "eyelid_R": {"rot": (8.0, 0.0, 0.0)},
        "arm_L": {"rot": (-46.0, 0.0, 26.0)},
        "forearm_L": {"rot": (-28.0, 0.0, 0.0)},
        "arm_R": {"rot": (-46.0, 0.0, -26.0)},
        "forearm_R": {"rot": (-28.0, 0.0, 0.0)},
        "thigh_L": {"rot": (16.0, 0.0, 8.0)},
        "shin_L": {"rot": (-12.0, 0.0, 0.0)},
        "foot_L": {"rot": (6.0, 0.0, 0.0)},
        "thigh_R": {"rot": (16.0, 0.0, -8.0)},
        "shin_R": {"rot": (-12.0, 0.0, 0.0)},
        "foot_R": {"rot": (6.0, 0.0, 0.0)},
        "tail_01": {"rot": (14.0, 0.0, 0.0)},
        "tail_02": {"rot": (12.0, 0.0, 0.0)},
        "tail_03": {"rot": (8.0, 0.0, 0.0)},
    }
    _build_clip(
        arm_obj,
        "tug_pull",
        32,
        [
            (1, _rex_tug_base),
            (9, {
                # Terrier pull-shake LEFT: leans back hard, head wrenches left, right stubby arm flails for balance!
                "hips": {"loc": (-0.008, 0.022, 0.002), "rot": (-15.0, -6.0, 5.0)},
                "spine": {"rot": (-8.0, -5.0, 4.0)},
                "chest": {"rot": (-7.0, -6.0, 4.0)},
                "neck": {"rot": (12.0, -14.0, 12.0)},
                "head": {"rot": (10.0, -20.0, 16.0)},
                "jaw": {"rot": (11.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (12.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (12.0, 0.0, 0.0)},
                "arm_L": {"rot": (-28.0, 0.0, 18.0)},
                "forearm_L": {"rot": (-18.0, 0.0, 0.0)},
                "arm_R": {"rot": (-68.0, 0.0, -36.0)},
                "forearm_R": {"rot": (-34.0, 0.0, 0.0)},
                "thigh_L": {"rot": (20.0, 0.0, 10.0)},
                "shin_L": {"rot": (-16.0, 0.0, 0.0)},
                "foot_L": {"rot": (8.0, 0.0, 0.0)},
                "thigh_R": {"rot": (14.0, 0.0, -10.0)},
                "shin_R": {"rot": (-10.0, 0.0, 0.0)},
                "foot_R": {"rot": (5.0, 0.0, 0.0)},
                "tail_01": {"rot": (16.0, 0.0, 22.0)},
                "tail_02": {"rot": (14.0, 0.0, 28.0)},
                "tail_03": {"rot": (10.0, 0.0, 24.0)},
            }),
            (17, {
                # Deep braced backward heave through center — heels dug in, fierce baby grr!
                "hips": {"loc": (0.0, 0.026, 0.000), "rot": (-17.0, 0.0, 0.0)},
                "spine": {"rot": (-9.0, 0.0, 0.0)},
                "chest": {"rot": (-8.0, 0.0, 0.0)},
                "neck": {"rot": (14.0, 0.0, 0.0)},
                "head": {"rot": (12.0, 0.0, 0.0)},
                "jaw": {"rot": (10.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (14.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (14.0, 0.0, 0.0)},
                "arm_L": {"rot": (-58.0, 0.0, 32.0)},
                "forearm_L": {"rot": (-32.0, 0.0, 0.0)},
                "arm_R": {"rot": (-58.0, 0.0, -32.0)},
                "forearm_R": {"rot": (-32.0, 0.0, 0.0)},
                "thigh_L": {"rot": (22.0, 0.0, 10.0)},
                "shin_L": {"rot": (-18.0, 0.0, 0.0)},
                "foot_L": {"rot": (9.0, 0.0, 0.0)},
                "thigh_R": {"rot": (22.0, 0.0, -10.0)},
                "shin_R": {"rot": (-18.0, 0.0, 0.0)},
                "foot_R": {"rot": (9.0, 0.0, 0.0)},
                "tail_01": {"rot": (18.0, 0.0, 0.0)},
                "tail_02": {"rot": (16.0, 0.0, 0.0)},
                "tail_03": {"rot": (12.0, 0.0, 0.0)},
            }),
            (25, {
                # Terrier pull-shake RIGHT: symmetrical wrench right, left stubby arm flails!
                "hips": {"loc": (0.008, 0.022, 0.002), "rot": (-15.0, 6.0, -5.0)},
                "spine": {"rot": (-8.0, 5.0, -4.0)},
                "chest": {"rot": (-7.0, 6.0, -4.0)},
                "neck": {"rot": (12.0, 14.0, -12.0)},
                "head": {"rot": (10.0, 20.0, -16.0)},
                "jaw": {"rot": (11.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (12.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (12.0, 0.0, 0.0)},
                "arm_L": {"rot": (-68.0, 0.0, 36.0)},
                "forearm_L": {"rot": (-34.0, 0.0, 0.0)},
                "arm_R": {"rot": (-28.0, 0.0, -18.0)},
                "forearm_R": {"rot": (-18.0, 0.0, 0.0)},
                "thigh_L": {"rot": (14.0, 0.0, 10.0)},
                "shin_L": {"rot": (-10.0, 0.0, 0.0)},
                "foot_L": {"rot": (5.0, 0.0, 0.0)},
                "thigh_R": {"rot": (20.0, 0.0, -10.0)},
                "shin_R": {"rot": (-16.0, 0.0, 0.0)},
                "foot_R": {"rot": (8.0, 0.0, 0.0)},
                "tail_01": {"rot": (16.0, 0.0, -22.0)},
                "tail_02": {"rot": (14.0, 0.0, -28.0)},
                "tail_03": {"rot": (10.0, 0.0, -24.0)},
            }),
            (32, _rex_tug_base),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"brow_fierce": 0.80, "happy_smile": 0.25, "puff_cheeks": 0.05}),
            (9, {"brow_fierce": 0.90, "happy_smile": 0.35, "puff_cheeks": 0.15}),
            (17, {"brow_fierce": 0.95, "happy_smile": 0.20, "puff_cheeks": 0.28}),
            (25, {"brow_fierce": 0.90, "happy_smile": 0.35, "puff_cheeks": 0.15}),
            (32, {"brow_fierce": 0.80, "happy_smile": 0.25, "puff_cheeks": 0.05}),
        ],
    )

    # 35. TUG_TUMBLE (48 frames / 2.00s — hilarious slack-rope backward butt-plop, goofy blink, spring-up & proud hop!)
    _build_clip(
        arm_obj,
        "tug_tumble",
        48,
        [
            (1, _rex_tug_base),
            (6, {
                # WHOA! Rope goes slack -> startled momentum tip-back, arms windmill, wide eyes!
                "hips": {"loc": (0.0, 0.026, 0.008), "rot": (-24.0, 0.0, 0.0)},
                "spine": {"rot": (-10.0, 0.0, 0.0)},
                "chest": {"rot": (-8.0, 0.0, 0.0)},
                "neck": {"rot": (16.0, 0.0, 0.0)},
                "head": {"rot": (18.0, 0.0, 0.0)},
                "jaw": {"rot": (26.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "arm_L": {"rot": (-74.0, 0.0, 40.0)},
                "forearm_L": {"rot": (-16.0, 0.0, 0.0)},
                "arm_R": {"rot": (-74.0, 0.0, -40.0)},
                "forearm_R": {"rot": (-16.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-14.0, 0.0, 12.0)},
                "shin_L": {"rot": (8.0, 0.0, 0.0)},
                "foot_L": {"rot": (10.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-14.0, 0.0, -12.0)},
                "shin_R": {"rot": (8.0, 0.0, 0.0)},
                "foot_R": {"rot": (10.0, 0.0, 0.0)},
                "tail_01": {"rot": (20.0, 0.0, 0.0)},
                "tail_02": {"rot": (18.0, 0.0, 0.0)},
                "tail_03": {"rot": (12.0, 0.0, 0.0)},
            }),
            (13, {
                # BOUNCY BUTT-PLOP! Lands softly on cushioned rump & tail, little hind feet kick forward-up!
                "hips": {"loc": (0.0, 0.044, -0.016), "rot": (-44.0, 0.0, 0.0)},
                "spine": {"rot": (-8.0, 0.0, 0.0)},
                "chest": {"rot": (-6.0, 0.0, 0.0)},
                "neck": {"rot": (24.0, 0.0, 0.0)},
                "head": {"rot": (26.0, 0.0, 6.0)},
                "jaw": {"rot": (16.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "arm_L": {"rot": (-64.0, 0.0, 34.0)},
                "forearm_L": {"rot": (-22.0, 0.0, 0.0)},
                "arm_R": {"rot": (-64.0, 0.0, -34.0)},
                "forearm_R": {"rot": (-22.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-44.0, 0.0, 16.0)},
                "shin_L": {"rot": (24.0, 0.0, 0.0)},
                "foot_L": {"rot": (18.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-38.0, 0.0, -16.0)},
                "shin_R": {"rot": (20.0, 0.0, 0.0)},
                "foot_R": {"rot": (16.0, 0.0, 0.0)},
                "tail_01": {"rot": (30.0, 0.0, 10.0)},
                "tail_02": {"rot": (24.0, 0.0, 14.0)},
                "tail_03": {"rot": (18.0, 0.0, 12.0)},
            }),
            (19, {
                # Goofy cushioned bounce + surprised double-blink on rump!
                "hips": {"loc": (0.0, 0.040, -0.010), "rot": (-38.0, 0.0, 0.0)},
                "spine": {"rot": (-6.0, 0.0, 0.0)},
                "chest": {"rot": (-4.0, 0.0, 0.0)},
                "neck": {"rot": (20.0, 6.0, -4.0)},
                "head": {"rot": (22.0, 8.0, -8.0)},
                "jaw": {"rot": (12.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (82.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (82.0, 0.0, 0.0)},
                "arm_L": {"rot": (-46.0, 0.0, 24.0)},
                "forearm_L": {"rot": (-28.0, 0.0, 0.0)},
                "arm_R": {"rot": (-46.0, 0.0, -24.0)},
                "forearm_R": {"rot": (-28.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-34.0, 0.0, 14.0)},
                "shin_L": {"rot": (18.0, 0.0, 0.0)},
                "foot_L": {"rot": (14.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-40.0, 0.0, -14.0)},
                "shin_R": {"rot": (22.0, 0.0, 0.0)},
                "foot_R": {"rot": (16.0, 0.0, 0.0)},
                "tail_01": {"rot": (26.0, 0.0, -12.0)},
                "tail_02": {"rot": (20.0, 0.0, -16.0)},
                "tail_03": {"rot": (14.0, 0.0, -14.0)},
            }),
            (25, {
                # Eyes pop wide open into a beaming giggle -> rocking forward to spring up!
                "hips": {"loc": (0.0, 0.018, 0.002), "rot": (-12.0, 0.0, 0.0)},
                "spine": {"rot": (6.0, 0.0, 0.0)},
                "chest": {"rot": (6.0, 0.0, 0.0)},
                "neck": {"rot": (4.0, 0.0, 0.0)},
                "head": {"rot": (6.0, 0.0, 0.0)},
                "jaw": {"rot": (18.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "arm_L": {"rot": (-36.0, 0.0, 18.0)},
                "forearm_L": {"rot": (-24.0, 0.0, 0.0)},
                "arm_R": {"rot": (-36.0, 0.0, -18.0)},
                "forearm_R": {"rot": (-24.0, 0.0, 0.0)},
                "thigh_L": {"rot": (10.0, 0.0, 6.0)},
                "shin_L": {"rot": (-8.0, 0.0, 0.0)},
                "foot_L": {"rot": (4.0, 0.0, 0.0)},
                "thigh_R": {"rot": (10.0, 0.0, -6.0)},
                "shin_R": {"rot": (-8.0, 0.0, 0.0)},
                "foot_R": {"rot": (4.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, 18.0)},
                "tail_02": {"rot": (12.0, 0.0, 22.0)},
                "tail_03": {"rot": (10.0, 0.0, 18.0)},
            }),
            (34, {
                # PROUD BOUNCY VICTORY HOP! Pops straight back onto feet beaming at player!
                "hips": {"loc": (0.0, -0.006, 0.032), "rot": (-6.0, 0.0, 0.0)},
                "spine": {"rot": (-4.0, 0.0, 0.0)},
                "chest": {"rot": (-4.0, 0.0, 0.0)},
                "neck": {"rot": (4.0, 0.0, 0.0)},
                "head": {"rot": (8.0, 4.0, 4.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (32.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (32.0, 0.0, 0.0)},
                "arm_L": {"rot": (-66.0, 0.0, 28.0)},
                "forearm_L": {"rot": (-30.0, 0.0, 0.0)},
                "arm_R": {"rot": (-66.0, 0.0, -28.0)},
                "forearm_R": {"rot": (-30.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-12.0, 0.0, 6.0)},
                "shin_L": {"rot": (14.0, 0.0, 0.0)},
                "foot_L": {"rot": (12.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-12.0, 0.0, -6.0)},
                "shin_R": {"rot": (14.0, 0.0, 0.0)},
                "foot_R": {"rot": (12.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, -22.0)},
                "tail_02": {"rot": (8.0, 0.0, -26.0)},
                "tail_03": {"rot": (6.0, 0.0, -20.0)},
            }),
            (41, {
                # Soft landing cushion + proud tail swish
                "hips": {"loc": (0.0, 0.0, 0.002), "rot": (3.0, 0.0, 0.0)},
                "spine": {"rot": (2.0, 0.0, 0.0)},
                "chest": {"rot": (1.0, 0.0, 0.0)},
                "neck": {"rot": (-2.0, 0.0, 0.0)},
                "head": {"rot": (-2.0, -4.0, -4.0)},
                "jaw": {"rot": (14.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "arm_L": {"rot": (-32.0, 0.0, 14.0)},
                "arm_R": {"rot": (-32.0, 0.0, -14.0)},
                "tail_01": {"rot": (8.0, 0.0, 18.0)},
                "tail_02": {"rot": (6.0, 0.0, 20.0)},
            }),
            (48, _rex_neutral_boop),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"brow_fierce": 0.80, "happy_smile": 0.25}),
            (6, {"brow_fierce": 0.0, "happy_smile": 0.15, "blink_crescent": 0.0}),
            (13, {"brow_fierce": 0.0, "happy_smile": 0.25, "blink_crescent": 0.0}),
            (19, {"happy_smile": 0.50, "blink_crescent": 0.0}),
            (25, {"happy_smile": 1.0, "blink_crescent": 0.20}),
            (34, {"happy_smile": 1.0, "blink_crescent": 0.80}),
            (41, {"happy_smile": 0.85, "blink_crescent": 0.0}),
            (48, {"happy_smile": 0.35, "blink_crescent": 0.0}),
        ],
    )

    # 36. tower_bash (44f / 1.833s one-shot) — Cheeky coil + snappy snout-and-tail whip bash + victory hop!
    _build_clip(
        arm_obj,
        "tower_bash",
        44,
        [
            (1, _rex_neutral_boop),
            (7, {
                "hips": {"loc": (0.0, 0.006, -0.004), "rot": (6.0, -2.0, -10.0)},
                "spine": {"rot": (4.0, -2.0, -8.0)},
                "chest": {"rot": (2.0, -2.0, -6.0)},
                "neck": {"rot": (-2.0, 4.0, 8.0)},
                "head": {"rot": (-4.0, 6.0, 12.0)},
                "jaw": {"rot": (6.0, 0.0, 0.0)},
                "arm_L": {"rot": (-52.0, 0.0, 12.0)},
                "forearm_L": {"rot": (-24.0, 0.0, 0.0)},
                "arm_R": {"rot": (-56.0, 0.0, -16.0)},
                "forearm_R": {"rot": (-28.0, 0.0, 0.0)},
                "tail_01": {"rot": (6.0, 0.0, 16.0)},
                "tail_02": {"rot": (6.0, 0.0, 20.0)},
                "tail_03": {"rot": (4.0, 0.0, 16.0)},
            }),
            (14, {
                # Deep mischievous side-coil windup eyeing the wooden blocks!
                "hips": {"loc": (0.008, 0.014, -0.008), "rot": (10.0, -4.0, -18.0)},
                "spine": {"rot": (6.0, -4.0, -12.0)},
                "chest": {"rot": (4.0, -4.0, -10.0)},
                "neck": {"rot": (-4.0, 8.0, 12.0)},
                "head": {"rot": (-6.0, 12.0, 18.0)},
                "jaw": {"rot": (10.0, 0.0, 0.0)},
                "arm_L": {"rot": (-64.0, 0.0, 16.0)},
                "forearm_L": {"rot": (-32.0, 0.0, 0.0)},
                "arm_R": {"rot": (-68.0, 0.0, -20.0)},
                "forearm_R": {"rot": (-36.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-8.0, 0.0, 4.0)},
                "shin_L": {"rot": (14.0, 0.0, 0.0)},
                "foot_L": {"rot": (-6.0, 0.0, 0.0)},
                "thigh_R": {"rot": (6.0, 0.0, -4.0)},
                "shin_R": {"rot": (10.0, 0.0, 0.0)},
                "foot_R": {"rot": (-12.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, 26.0)},
                "tail_02": {"rot": (8.0, 0.0, 30.0)},
                "tail_03": {"rot": (6.0, 0.0, 24.0)},
            }),
            (22, {
                # IMPACT PEAK (f22 = 0.92s): Snappy forward lunge + sideways body/tail whip bash!
                "hips": {"loc": (-0.008, -0.026, 0.006), "rot": (16.0, 4.0, 20.0)},
                "spine": {"rot": (10.0, 4.0, 14.0)},
                "chest": {"rot": (8.0, 4.0, 12.0)},
                "neck": {"rot": (6.0, -6.0, -8.0)},
                "head": {"rot": (6.0, -8.0, -10.0)},
                "jaw": {"rot": (26.0, 0.0, 0.0)},
                "arm_L": {"rot": (-70.0, 0.0, 28.0)},
                "forearm_L": {"rot": (-26.0, 0.0, 0.0)},
                "arm_R": {"rot": (-70.0, 0.0, -28.0)},
                "forearm_R": {"rot": (-26.0, 0.0, 0.0)},
                "thigh_L": {"rot": (8.0, 0.0, 6.0)},
                "shin_L": {"rot": (-6.0, 0.0, 0.0)},
                "foot_L": {"rot": (4.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-10.0, 0.0, -6.0)},
                "shin_R": {"rot": (12.0, 0.0, 0.0)},
                "foot_R": {"rot": (-4.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, -28.0)},
                "tail_02": {"rot": (10.0, 0.0, -34.0)},
                "tail_03": {"rot": (8.0, 0.0, -28.0)},
            }),
            (31, {
                # Joyful bouncy victory hop + wide giggling smile!
                "hips": {"loc": (0.0, -0.008, 0.030), "rot": (-5.0, 0.0, 0.0)},
                "spine": {"rot": (-3.0, 0.0, 0.0)},
                "chest": {"rot": (-3.0, 0.0, 0.0)},
                "neck": {"rot": (4.0, 0.0, 0.0)},
                "head": {"rot": (6.0, 4.0, 4.0)},
                "jaw": {"rot": (24.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (26.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (26.0, 0.0, 0.0)},
                "arm_L": {"rot": (-64.0, 0.0, 26.0)},
                "forearm_L": {"rot": (-28.0, 0.0, 0.0)},
                "arm_R": {"rot": (-64.0, 0.0, -26.0)},
                "forearm_R": {"rot": (-28.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-10.0, 0.0, 5.0)},
                "shin_L": {"rot": (12.0, 0.0, 0.0)},
                "foot_L": {"rot": (10.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-10.0, 0.0, -5.0)},
                "shin_R": {"rot": (12.0, 0.0, 0.0)},
                "foot_R": {"rot": (10.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, 22.0)},
                "tail_02": {"rot": (8.0, 0.0, 26.0)},
                "tail_03": {"rot": (6.0, 0.0, 20.0)},
            }),
            (38, {
                "hips": {"loc": (0.0, 0.0, 0.002), "rot": (2.0, 0.0, 0.0)},
                "spine": {"rot": (1.0, 0.0, 0.0)},
                "chest": {"rot": (1.0, 0.0, 0.0)},
                "neck": {"rot": (-2.0, 0.0, 0.0)},
                "head": {"rot": (-2.0, -3.0, -3.0)},
                "jaw": {"rot": (12.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "arm_L": {"rot": (-34.0, 0.0, 12.0)},
                "arm_R": {"rot": (-34.0, 0.0, -12.0)},
                "tail_01": {"rot": (6.0, 0.0, -14.0)},
                "tail_02": {"rot": (5.0, 0.0, -16.0)},
            }),
            (44, _rex_neutral_boop),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.35, "brow_fierce": 0.0, "blink_crescent": 0.0}),
            (14, {"happy_smile": 0.65, "brow_fierce": 0.55, "blink_crescent": 0.0}),
            (22, {"happy_smile": 1.0, "brow_fierce": 0.25, "blink_crescent": 0.0}),
            (31, {"happy_smile": 1.0, "brow_fierce": 0.0, "blink_crescent": 0.72}),
            (38, {"happy_smile": 0.85, "brow_fierce": 0.0, "blink_crescent": 0.0}),
            (44, {"happy_smile": 0.35, "brow_fierce": 0.0, "blink_crescent": 0.0}),
        ],
    )

    arm_obj.animation_data.action = None
    _reset_pose(arm_obj)
