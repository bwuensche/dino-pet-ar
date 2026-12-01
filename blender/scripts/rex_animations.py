"""
Shared 27-bone Armature & 21-clip NLA animation contract for Lagoon Teal Baby T-Rex (rex_baby).
Strictly compliant with docs/ASSET_PIPELINE.md (Three.js WebXR + Godot 4 OpenXR compatible).

Verified local bone rotation signs in Blender 5.2:
- `jaw` rotX > 0 (+18..+44 deg) opens the lower jaw cleanly DOWNWARD!
- `eyelid_L` / `eyelid_R` rotX > 0 (+55..+68 deg) closes the curved upper eyelids DOWNWARD over the eyes!
"""

import math
import bpy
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
)


def build_armature():
    arm_data = bpy.data.armatures.new("rex_baby_armature_data")
    arm_obj = bpy.data.objects.new("rex_baby_armature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    eb = arm_data.edit_bones

    def add_bone(name, head, tail, parent=None, connect=False):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        if parent:
            b.parent = eb[parent]
            b.use_connect = connect
        return b

    # Exact 24-bone hierarchy + 3 socket bones from docs/ASSET_PIPELINE.md
    add_bone("root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.06))
    add_bone("hips", (0.0, 0.012, 0.125), (0.0, 0.010, 0.165), parent="root")
    add_bone("spine", (0.0, 0.010, 0.165), (0.0, 0.004, 0.208), parent="hips", connect=True)
    add_bone("chest", (0.0, 0.004, 0.208), (0.0, -0.002, 0.245), parent="spine", connect=True)
    add_bone("neck", (0.0, -0.002, 0.245), (0.0, -0.008, 0.285), parent="chest", connect=True)
    add_bone("head", (0.0, -0.008, 0.285), (0.0, -0.044, 0.355), parent="neck", connect=True)

    # Facial bones & head sockets (closer, sweeter forward-facing Pixar eyes!)
    add_bone("jaw", (0.0, -0.026, 0.286), (0.0, -0.098, 0.278), parent="head")
    add_bone("eye_L", (0.041, -0.056, 0.330), (0.041, -0.080, 0.330), parent="head")
    add_bone("eye_R", (-0.041, -0.056, 0.330), (-0.041, -0.080, 0.330), parent="head")
    add_bone("eyelid_L", (0.041, -0.056, 0.330), (0.041, -0.072, 0.342), parent="head")
    add_bone("eyelid_R", (-0.041, -0.056, 0.330), (-0.041, -0.072, 0.342), parent="head")

    # Attachment sockets (bones export as named glTF nodes!)
    add_bone("socket_mouth", (0.0, -0.094, 0.294), (0.0, -0.116, 0.294), parent="head")
    add_bone("socket_hat", (0.0, -0.008, 0.372), (0.0, -0.008, 0.402), parent="head")
    add_bone("socket_neck", (0.0, -0.010, 0.246), (0.0, -0.040, 0.246), parent="chest")

    # Stubby arms
    for side, sign in [("L", 1.0), ("R", -1.0)]:
        add_bone(f"arm_{side}", (sign * 0.050, -0.018, 0.212), (sign * 0.056, -0.044, 0.194), parent="chest")
        add_bone(f"forearm_{side}", (sign * 0.056, -0.044, 0.194), (sign * 0.054, -0.068, 0.184), parent=f"arm_{side}", connect=True)

    # Tail chain
    add_bone("tail_01", (0.0, 0.054, 0.122), (0.0, 0.118, 0.116), parent="hips")
    add_bone("tail_02", (0.0, 0.118, 0.116), (0.0, 0.172, 0.138), parent="tail_01", connect=True)
    add_bone("tail_03", (0.0, 0.172, 0.138), (0.0, 0.214, 0.192), parent="tail_02", connect=True)

    # Hind legs
    for side, sign in [("L", 1.0), ("R", -1.0)]:
        add_bone(f"thigh_{side}", (sign * 0.054, 0.010, 0.124), (sign * 0.054, 0.020, 0.070), parent="hips")
        add_bone(f"shin_{side}", (sign * 0.054, 0.020, 0.070), (sign * 0.054, 0.012, 0.022), parent=f"thigh_{side}", connect=True)
        add_bone(f"foot_{side}", (sign * 0.054, 0.012, 0.022), (sign * 0.054, -0.036, 0.010), parent=f"shin_{side}", connect=True)

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def _reset_pose(arm_obj):
    for pb in arm_obj.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)


def _key_pose_bones(arm_obj, frame: int, pose_dict: dict):
    for bname, vals in pose_dict.items():
        pb = arm_obj.pose.bones[bname]
        if "rot" in vals:
            rx, ry, rz = vals["rot"]
            pb.rotation_euler = (math.radians(rx), math.radians(ry), math.radians(rz))
            pb.keyframe_insert(data_path="rotation_euler", frame=frame)
        if "loc" in vals:
            pb.location = vals["loc"]
            pb.keyframe_insert(data_path="location", frame=frame)


def _build_clip(arm_obj, clip_name: str, frame_end: int, keyframes: list):
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()

    action = bpy.data.actions.new(name=clip_name)
    action.use_fake_user = True
    arm_obj.animation_data.action = action
    if hasattr(action, "slots") and len(action.slots) == 0:
        slot = action.slots.new(id_type="OBJECT", name=arm_obj.name)
        arm_obj.animation_data.action_slot = slot

    _reset_pose(arm_obj)
    for frame, pose_dict in keyframes:
        _reset_pose(arm_obj)
        _key_pose_bones(arm_obj, frame, pose_dict)

    track = arm_obj.animation_data.nla_tracks.new()
    track.name = clip_name
    strip = track.strips.new(name=clip_name, start=1, action=action)
    strip.action_frame_start = 1
    strip.action_frame_end = frame_end
    strip.frame_end = frame_end

    arm_obj.animation_data.action = None
    _reset_pose(arm_obj)


def build_all_v1_animations(arm_obj):
    bpy.context.scene.render.fps = 24
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"

    # 1. IDLE (58 frames = ~2.4s loop)
    _build_clip(arm_obj, "idle", 58, [
        (1, {
            "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
            "chest": {"rot": (0.0, 0.0, 0.0)},
            "head": {"rot": (0.0, 0.0, 0.0)},
            "jaw": {"rot": (0.0, 0.0, 0.0)},
            "tail_01": {"rot": (0.0, 0.0, -8.0)},
            "tail_02": {"rot": (0.0, 0.0, -10.0)},
            "tail_03": {"rot": (0.0, 0.0, -8.0)},
            "arm_L": {"rot": (0.0, 0.0, 0.0)},
            "arm_R": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
        }),
        (15, {
            "hips": {"loc": (0.0, 0.0, 0.005), "rot": (-1.5, 0.0, 1.5)},
            "chest": {"rot": (3.0, 0.0, 0.0)},
            "head": {"rot": (-2.5, 0.0, 3.0)},
            "tail_01": {"rot": (2.0, 0.0, 2.0)},
            "tail_02": {"rot": (2.0, 0.0, 4.0)},
            "tail_03": {"rot": (3.0, 0.0, 5.0)},
            "arm_L": {"rot": (5.0, 0.0, 0.0)},
            "arm_R": {"rot": (5.0, 0.0, 0.0)},
        }),
        (29, {
            "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
            "chest": {"rot": (-1.0, 0.0, 0.0)},
            "head": {"rot": (1.5, 0.0, -2.0)},
            "tail_01": {"rot": (0.0, 0.0, 9.0)},
            "tail_02": {"rot": (0.0, 0.0, 11.0)},
            "tail_03": {"rot": (0.0, 0.0, 10.0)},
            "arm_L": {"rot": (-3.0, 0.0, 0.0)},
            "arm_R": {"rot": (-3.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
        }),
        (34, {"eyelid_L": {"rot": (0.0, 0.0, 0.0)}, "eyelid_R": {"rot": (0.0, 0.0, 0.0)}}),
        (37, {"eyelid_L": {"rot": (66.0, 0.0, 0.0)}, "eyelid_R": {"rot": (66.0, 0.0, 0.0)}}),
        (40, {"eyelid_L": {"rot": (0.0, 0.0, 0.0)}, "eyelid_R": {"rot": (0.0, 0.0, 0.0)}}),
        (44, {
            "hips": {"loc": (0.0, 0.0, 0.005), "rot": (-1.5, 0.0, -1.5)},
            "chest": {"rot": (3.0, 0.0, 0.0)},
            "head": {"rot": (-2.0, 0.0, -3.0)},
            "tail_01": {"rot": (-2.0, 0.0, -1.0)},
            "tail_02": {"rot": (-2.0, 0.0, -3.0)},
            "tail_03": {"rot": (-2.0, 0.0, -4.0)},
            "arm_L": {"rot": (4.0, 0.0, 0.0)},
            "arm_R": {"rot": (4.0, 0.0, 0.0)},
        }),
        (58, {
            "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
            "chest": {"rot": (0.0, 0.0, 0.0)},
            "head": {"rot": (0.0, 0.0, 0.0)},
            "jaw": {"rot": (0.0, 0.0, 0.0)},
            "tail_01": {"rot": (0.0, 0.0, -8.0)},
            "tail_02": {"rot": (0.0, 0.0, -10.0)},
            "tail_03": {"rot": (0.0, 0.0, -8.0)},
            "arm_L": {"rot": (0.0, 0.0, 0.0)},
            "arm_R": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
        }),
    ])

    # 2. WALK (22 frames = ~0.9s loop)
    _build_clip(arm_obj, "walk", 22, [
        (1, {
            "hips": {"loc": (0.0, 0.0, 0.002), "rot": (4.0, -4.0, 4.0)},
            "spine": {"rot": (3.0, 0.0, -2.0)}, "head": {"rot": (-4.0, 0.0, -3.0)},
            "thigh_L": {"rot": (-22.0, 0.0, 0.0)}, "shin_L": {"rot": (14.0, 0.0, 0.0)}, "foot_L": {"rot": (8.0, 0.0, 0.0)},
            "thigh_R": {"rot": (18.0, 0.0, 0.0)}, "shin_R": {"rot": (6.0, 0.0, 0.0)}, "foot_R": {"rot": (-12.0, 0.0, 0.0)},
            "tail_01": {"rot": (0.0, 0.0, -14.0)}, "tail_02": {"rot": (0.0, 0.0, -14.0)},
            "arm_L": {"rot": (12.0, 0.0, 0.0)}, "arm_R": {"rot": (-10.0, 0.0, 0.0)},
        }),
        (6, {
            "hips": {"loc": (0.0, 0.0, 0.015), "rot": (2.0, 0.0, 0.0)},
            "spine": {"rot": (2.0, 0.0, 0.0)}, "head": {"rot": (-2.0, 0.0, 0.0)},
            "thigh_L": {"rot": (-5.0, 0.0, 0.0)}, "shin_L": {"rot": (4.0, 0.0, 0.0)}, "foot_L": {"rot": (0.0, 0.0, 0.0)},
            "thigh_R": {"rot": (-26.0, 0.0, 0.0)}, "shin_R": {"rot": (36.0, 0.0, 0.0)}, "foot_R": {"rot": (-10.0, 0.0, 0.0)},
            "tail_01": {"rot": (4.0, 0.0, 0.0)}, "tail_02": {"rot": (4.0, 0.0, 2.0)},
            "arm_L": {"rot": (0.0, 0.0, 0.0)}, "arm_R": {"rot": (0.0, 0.0, 0.0)},
        }),
        (12, {
            "hips": {"loc": (0.0, 0.0, 0.002), "rot": (4.0, 4.0, -4.0)},
            "spine": {"rot": (3.0, 0.0, 2.0)}, "head": {"rot": (-4.0, 0.0, 3.0)},
            "thigh_L": {"rot": (18.0, 0.0, 0.0)}, "shin_L": {"rot": (6.0, 0.0, 0.0)}, "foot_L": {"rot": (-12.0, 0.0, 0.0)},
            "thigh_R": {"rot": (-22.0, 0.0, 0.0)}, "shin_R": {"rot": (14.0, 0.0, 0.0)}, "foot_R": {"rot": (8.0, 0.0, 0.0)},
            "tail_01": {"rot": (0.0, 0.0, 14.0)}, "tail_02": {"rot": (0.0, 0.0, 14.0)},
            "arm_L": {"rot": (-10.0, 0.0, 0.0)}, "arm_R": {"rot": (12.0, 0.0, 0.0)},
        }),
        (17, {
            "hips": {"loc": (0.0, 0.0, 0.015), "rot": (2.0, 0.0, 0.0)},
            "spine": {"rot": (2.0, 0.0, 0.0)}, "head": {"rot": (-2.0, 0.0, 0.0)},
            "thigh_L": {"rot": (-26.0, 0.0, 0.0)}, "shin_L": {"rot": (36.0, 0.0, 0.0)}, "foot_L": {"rot": (-10.0, 0.0, 0.0)},
            "thigh_R": {"rot": (-5.0, 0.0, 0.0)}, "shin_R": {"rot": (4.0, 0.0, 0.0)}, "foot_R": {"rot": (0.0, 0.0, 0.0)},
            "tail_01": {"rot": (4.0, 0.0, 0.0)}, "tail_02": {"rot": (4.0, 0.0, -2.0)},
            "arm_L": {"rot": (0.0, 0.0, 0.0)}, "arm_R": {"rot": (0.0, 0.0, 0.0)},
        }),
        (22, {
            "hips": {"loc": (0.0, 0.0, 0.002), "rot": (4.0, -4.0, 4.0)},
            "spine": {"rot": (3.0, 0.0, -2.0)}, "head": {"rot": (-4.0, 0.0, -3.0)},
            "thigh_L": {"rot": (-22.0, 0.0, 0.0)}, "shin_L": {"rot": (14.0, 0.0, 0.0)}, "foot_L": {"rot": (8.0, 0.0, 0.0)},
            "thigh_R": {"rot": (18.0, 0.0, 0.0)}, "shin_R": {"rot": (6.0, 0.0, 0.0)}, "foot_R": {"rot": (-12.0, 0.0, 0.0)},
            "tail_01": {"rot": (0.0, 0.0, -14.0)}, "tail_02": {"rot": (0.0, 0.0, -14.0)},
            "arm_L": {"rot": (12.0, 0.0, 0.0)}, "arm_R": {"rot": (-10.0, 0.0, 0.0)},
        }),
    ])

    # 3. RUN (14 frames = ~0.58s loop)
    _build_clip(arm_obj, "run", 14, [
        (1, {
            "hips": {"loc": (0.0, 0.0, 0.006), "rot": (12.0, -3.0, 5.0)},
            "spine": {"rot": (8.0, 0.0, 0.0)}, "head": {"rot": (-14.0, 0.0, 0.0)},
            "thigh_L": {"rot": (-34.0, 0.0, 0.0)}, "shin_L": {"rot": (24.0, 0.0, 0.0)},
            "thigh_R": {"rot": (28.0, 0.0, 0.0)}, "shin_R": {"rot": (16.0, 0.0, 0.0)},
            "tail_01": {"rot": (-12.0, 0.0, -18.0)}, "tail_02": {"rot": (-8.0, 0.0, -18.0)},
            "arm_L": {"rot": (20.0, 0.0, 0.0)}, "arm_R": {"rot": (20.0, 0.0, 0.0)},
        }),
        (4, {
            "hips": {"loc": (0.0, 0.0, 0.026), "rot": (10.0, 0.0, 0.0)},
            "spine": {"rot": (6.0, 0.0, 0.0)}, "head": {"rot": (-12.0, 0.0, 0.0)},
            "thigh_L": {"rot": (0.0, 0.0, 0.0)}, "shin_L": {"rot": (10.0, 0.0, 0.0)},
            "thigh_R": {"rot": (-36.0, 0.0, 0.0)}, "shin_R": {"rot": (46.0, 0.0, 0.0)},
            "tail_01": {"rot": (-10.0, 0.0, 0.0)}, "tail_02": {"rot": (-6.0, 0.0, 0.0)},
        }),
        (8, {
            "hips": {"loc": (0.0, 0.0, 0.006), "rot": (12.0, 3.0, -5.0)},
            "spine": {"rot": (8.0, 0.0, 0.0)}, "head": {"rot": (-14.0, 0.0, 0.0)},
            "thigh_L": {"rot": (28.0, 0.0, 0.0)}, "shin_L": {"rot": (16.0, 0.0, 0.0)},
            "thigh_R": {"rot": (-34.0, 0.0, 0.0)}, "shin_R": {"rot": (24.0, 0.0, 0.0)},
            "tail_01": {"rot": (-12.0, 0.0, 18.0)}, "tail_02": {"rot": (-8.0, 0.0, 18.0)},
            "arm_L": {"rot": (20.0, 0.0, 0.0)}, "arm_R": {"rot": (20.0, 0.0, 0.0)},
        }),
        (11, {
            "hips": {"loc": (0.0, 0.0, 0.026), "rot": (10.0, 0.0, 0.0)},
            "spine": {"rot": (6.0, 0.0, 0.0)}, "head": {"rot": (-12.0, 0.0, 0.0)},
            "thigh_L": {"rot": (-36.0, 0.0, 0.0)}, "shin_L": {"rot": (46.0, 0.0, 0.0)},
            "thigh_R": {"rot": (0.0, 0.0, 0.0)}, "shin_R": {"rot": (10.0, 0.0, 0.0)},
            "tail_01": {"rot": (-10.0, 0.0, 0.0)}, "tail_02": {"rot": (-6.0, 0.0, 0.0)},
        }),
        (14, {
            "hips": {"loc": (0.0, 0.0, 0.006), "rot": (12.0, -3.0, 5.0)},
            "spine": {"rot": (8.0, 0.0, 0.0)}, "head": {"rot": (-14.0, 0.0, 0.0)},
            "thigh_L": {"rot": (-34.0, 0.0, 0.0)}, "shin_L": {"rot": (24.0, 0.0, 0.0)},
            "thigh_R": {"rot": (28.0, 0.0, 0.0)}, "shin_R": {"rot": (16.0, 0.0, 0.0)},
            "tail_01": {"rot": (-12.0, 0.0, -18.0)}, "tail_02": {"rot": (-8.0, 0.0, -18.0)},
            "arm_L": {"rot": (20.0, 0.0, 0.0)}, "arm_R": {"rot": (20.0, 0.0, 0.0)},
        }),
    ])

    # 4. HAPPY_HOP (20 frames) — verified: jaw rotX > 0 opens mouth DOWNWARD!
    _build_clip(arm_obj, "happy_hop", 20, [
        (1, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}}),
        (4, {"hips": {"loc": (0, 0, -0.024), "rot": (10, 0, 0)}, "head": {"rot": (-8, 0, 0)}, "thigh_L": {"rot": (-24, 0, 0)}, "shin_L": {"rot": (34, 0, 0)}, "thigh_R": {"rot": (-24, 0, 0)}, "shin_R": {"rot": (34, 0, 0)}, "tail_01": {"rot": (0, 0, -20)}, "arm_L": {"rot": (22, 0, 0)}, "arm_R": {"rot": (22, 0, 0)}}),
        (9, {"hips": {"loc": (0, 0, 0.072), "rot": (-8, 0, 0)}, "head": {"rot": (-6, 0, 6)}, "jaw": {"rot": (26, 0, 0)}, "thigh_L": {"rot": (20, 0, 0)}, "shin_L": {"rot": (10, 0, 0)}, "thigh_R": {"rot": (20, 0, 0)}, "shin_R": {"rot": (10, 0, 0)}, "tail_01": {"rot": (10, 0, 24)}, "tail_02": {"rot": (10, 0, 24)}, "arm_L": {"rot": (-34, 0, 20)}, "arm_R": {"rot": (-34, 0, -20)}}),
        (14, {"hips": {"loc": (0, 0, -0.014), "rot": (6, 0, 0)}, "head": {"rot": (-4, 0, -6)}, "jaw": {"rot": (12, 0, 0)}, "thigh_L": {"rot": (-16, 0, 0)}, "shin_L": {"rot": (22, 0, 0)}, "thigh_R": {"rot": (-16, 0, 0)}, "shin_R": {"rot": (22, 0, 0)}, "tail_01": {"rot": (0, 0, -22)}, "arm_L": {"rot": (14, 0, 0)}, "arm_R": {"rot": (14, 0, 0)}}),
        (17, {"hips": {"loc": (0, 0, 0.030), "rot": (-4, 0, 0)}, "head": {"rot": (-4, 0, 4)}, "jaw": {"rot": (16, 0, 0)}, "tail_01": {"rot": (0, 0, 18)}, "arm_L": {"rot": (-18, 0, 12)}, "arm_R": {"rot": (-18, 0, -12)}}),
        (20, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}}),
    ])

    # 5. HATCH_POP (38 frames)
    _build_clip(arm_obj, "hatch_pop", 38, [
        (1, {"hips": {"loc": (0, 0, -0.062), "rot": (18, 0, 0)}, "spine": {"rot": (16, 0, 0)}, "head": {"rot": (22, 0, 0)}, "eyelid_L": {"rot": (66, 0, 0)}, "eyelid_R": {"rot": (66, 0, 0)}, "thigh_L": {"rot": (-42, 0, 0)}, "shin_L": {"rot": (62, 0, 0)}, "thigh_R": {"rot": (-42, 0, 0)}, "shin_R": {"rot": (62, 0, 0)}, "arm_L": {"rot": (28, 0, 0)}, "arm_R": {"rot": (28, 0, 0)}, "jaw": {"rot": (0, 0, 0)}}),
        (10, {"hips": {"loc": (0, 0, 0.062), "rot": (-12, 0, 0)}, "spine": {"rot": (-8, 0, 0)}, "head": {"rot": (-16, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "jaw": {"rot": (24, 0, 0)}, "thigh_L": {"rot": (16, 0, 0)}, "shin_L": {"rot": (10, 0, 0)}, "thigh_R": {"rot": (16, 0, 0)}, "shin_R": {"rot": (10, 0, 0)}, "arm_L": {"rot": (-38, 0, 22)}, "arm_R": {"rot": (-38, 0, -22)}, "tail_01": {"rot": (8, 0, 20)}}),
        (18, {"hips": {"loc": (0, 0, -0.010), "rot": (4, 0, 0)}, "spine": {"rot": (2, 0, 0)}, "head": {"rot": (-12, 14, 8)}, "jaw": {"rot": (6, 0, 0)}, "thigh_L": {"rot": (-10, 0, 0)}, "shin_L": {"rot": (14, 0, 0)}, "thigh_R": {"rot": (-10, 0, 0)}, "shin_R": {"rot": (14, 0, 0)}, "arm_L": {"rot": (5, 0, 0)}, "arm_R": {"rot": (5, 0, 0)}, "tail_01": {"rot": (0, 0, -16)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}}),
        (24, {"eyelid_L": {"rot": (66, 0, 0)}, "eyelid_R": {"rot": (66, 0, 0)}, "head": {"rot": (-14, 16, 10)}}),
        (28, {"eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "head": {"rot": (-14, -10, -6)}, "jaw": {"rot": (20, 0, 0)}, "tail_01": {"rot": (0, 0, 16)}}),
        (38, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
    ])

    # 6. PET_PURR (34 frames loop)
    _build_clip(arm_obj, "pet_purr", 34, [
        (1, {"hips": {"loc": (0, 0, -0.008), "rot": (-4, 0, 0)}, "spine": {"rot": (-4, 0, 0)}, "neck": {"rot": (-6, 0, 3)}, "head": {"rot": (-10, 8, 4)}, "eyelid_L": {"rot": (62, 0, 0)}, "eyelid_R": {"rot": (62, 0, 0)}, "jaw": {"rot": (8, 0, 0)}, "tail_01": {"rot": (4, 0, -18)}, "tail_02": {"rot": (4, 0, -20)}, "tail_03": {"rot": (4, 0, -18)}, "arm_L": {"rot": (12, 0, 0)}, "arm_R": {"rot": (12, 0, 0)}}),
        (17, {"hips": {"loc": (0, 0, -0.003), "rot": (-6, 0, 0)}, "spine": {"rot": (-2, 0, 0)}, "neck": {"rot": (-8, 0, -3)}, "head": {"rot": (-12, -8, -4)}, "eyelid_L": {"rot": (62, 0, 0)}, "eyelid_R": {"rot": (62, 0, 0)}, "jaw": {"rot": (10, 0, 0)}, "tail_01": {"rot": (6, 0, 18)}, "tail_02": {"rot": (6, 0, 20)}, "tail_03": {"rot": (6, 0, 18)}, "arm_L": {"rot": (16, 0, 0)}, "arm_R": {"rot": (16, 0, 0)}}),
        (34, {"hips": {"loc": (0, 0, -0.008), "rot": (-4, 0, 0)}, "spine": {"rot": (-4, 0, 0)}, "neck": {"rot": (-6, 0, 3)}, "head": {"rot": (-10, 8, 4)}, "eyelid_L": {"rot": (62, 0, 0)}, "eyelid_R": {"rot": (62, 0, 0)}, "jaw": {"rot": (8, 0, 0)}, "tail_01": {"rot": (4, 0, -18)}, "tail_02": {"rot": (4, 0, -20)}, "tail_03": {"rot": (4, 0, -18)}, "arm_L": {"rot": (12, 0, 0)}, "arm_R": {"rot": (12, 0, 0)}}),
    ])

    # 7. TICKLE_SQUIRM (24 frames loop)
    _build_clip(arm_obj, "tickle_squirm", 24, [
        (1, {"hips": {"loc": (0, 0, 0.004), "rot": (-8, -10, -10)}, "spine": {"rot": (-6, 0, -10)}, "head": {"rot": (-10, 12, 10)}, "jaw": {"rot": (24, 0, 0)}, "eyelid_L": {"rot": (56, 0, 0)}, "eyelid_R": {"rot": (56, 0, 0)}, "arm_L": {"rot": (-42, 0, 28)}, "arm_R": {"rot": (28, 0, -18)}, "tail_01": {"rot": (6, 0, 26)}, "thigh_L": {"rot": (-18, 0, 0)}, "thigh_R": {"rot": (10, 0, 0)}}),
        (7, {"hips": {"loc": (0, 0, 0.018), "rot": (-10, 0, 0)}, "spine": {"rot": (-6, 0, 0)}, "head": {"rot": (-12, 0, 0)}, "jaw": {"rot": (30, 0, 0)}, "eyelid_L": {"rot": (60, 0, 0)}, "eyelid_R": {"rot": (60, 0, 0)}, "arm_L": {"rot": (20, 0, 10)}, "arm_R": {"rot": (-42, 0, -28)}, "tail_01": {"rot": (8, 0, -10)}}),
        (13, {"hips": {"loc": (0, 0, 0.004), "rot": (-8, 10, 10)}, "spine": {"rot": (-6, 0, 10)}, "head": {"rot": (-10, -12, -10)}, "jaw": {"rot": (24, 0, 0)}, "eyelid_L": {"rot": (56, 0, 0)}, "eyelid_R": {"rot": (56, 0, 0)}, "arm_L": {"rot": (28, 0, 18)}, "arm_R": {"rot": (-42, 0, -28)}, "tail_01": {"rot": (6, 0, -26)}, "thigh_L": {"rot": (10, 0, 0)}, "thigh_R": {"rot": (-18, 0, 0)}}),
        (19, {"hips": {"loc": (0, 0, 0.018), "rot": (-10, 0, 0)}, "jaw": {"rot": (30, 0, 0)}, "eyelid_L": {"rot": (60, 0, 0)}, "eyelid_R": {"rot": (60, 0, 0)}, "arm_L": {"rot": (-42, 0, 28)}, "arm_R": {"rot": (20, 0, -10)}, "tail_01": {"rot": (8, 0, 10)}}),
        (24, {"hips": {"loc": (0, 0, 0.004), "rot": (-8, -10, -10)}, "spine": {"rot": (-6, 0, -10)}, "head": {"rot": (-10, 12, 10)}, "jaw": {"rot": (24, 0, 0)}, "eyelid_L": {"rot": (56, 0, 0)}, "eyelid_R": {"rot": (56, 0, 0)}, "arm_L": {"rot": (-42, 0, 28)}, "arm_R": {"rot": (28, 0, -18)}, "tail_01": {"rot": (6, 0, 26)}, "thigh_L": {"rot": (-18, 0, 0)}, "thigh_R": {"rot": (10, 0, 0)}}),
    ])

    # 8. EAT_CHOMP (26 frames)
    _build_clip(arm_obj, "eat_chomp", 26, [
        (1, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
        (6, {"hips": {"loc": (0, -0.015, -0.012), "rot": (14, 0, 0)}, "spine": {"rot": (10, 0, 0)}, "head": {"rot": (6, 0, 0)}, "jaw": {"rot": (40, 0, 0)}, "tail_01": {"rot": (6, 0, -16)}, "arm_L": {"rot": (20, 0, 0)}, "arm_R": {"rot": (20, 0, 0)}}),
        (10, {"hips": {"loc": (0, -0.012, -0.008), "rot": (12, 0, 0)}, "head": {"rot": (8, 0, 0)}, "jaw": {"rot": (4, 0, 0)}, "tail_01": {"rot": (6, 0, 18)}}),
        (14, {"hips": {"loc": (0, -0.008, 0), "rot": (6, 0, 0)}, "head": {"rot": (-4, 0, 4)}, "jaw": {"rot": (30, 0, 0)}, "tail_01": {"rot": (8, 0, -18)}}),
        (18, {"hips": {"loc": (0, 0, 0.008), "rot": (-4, 0, 0)}, "head": {"rot": (-8, 0, -4)}, "jaw": {"rot": (4, 0, 0)}, "eyelid_L": {"rot": (52, 0, 0)}, "eyelid_R": {"rot": (52, 0, 0)}, "tail_01": {"rot": (8, 0, 22)}}),
        (26, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}}),
    ])

    # 9. SNEEZE_PUFF (36 frames)
    _build_clip(arm_obj, "sneeze_puff", 36, [
        (1, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (-4, 0, 0)}, "jaw": {"rot": (8, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}}),
        (10, {"hips": {"loc": (0, 0, 0.008), "rot": (-6, 0, 0)}, "spine": {"rot": (-6, 0, 0)}, "head": {"rot": (-10, 0, 0)}, "jaw": {"rot": (16, 0, 0)}, "arm_L": {"rot": (-25, 0, 15)}, "arm_R": {"rot": (-25, 0, -15)}}),
        (19, {"hips": {"loc": (0, 0.015, 0.022), "rot": (-14, 0, 0)}, "spine": {"rot": (-12, 0, 0)}, "head": {"rot": (-20, 0, 0)}, "jaw": {"rot": (34, 0, 0)}, "eyelid_L": {"rot": (58, 0, 0)}, "eyelid_R": {"rot": (58, 0, 0)}, "arm_L": {"rot": (-50, 0, 24)}, "arm_R": {"rot": (-50, 0, -24)}, "tail_01": {"rot": (-14, 0, 0)}}),
        (23, {"hips": {"loc": (0, 0.042, 0.052), "rot": (18, 0, 0)}, "spine": {"rot": (16, 0, 0)}, "head": {"rot": (20, 0, 0)}, "jaw": {"rot": (42, 0, 0)}, "eyelid_L": {"rot": (66, 0, 0)}, "eyelid_R": {"rot": (66, 0, 0)}, "arm_L": {"rot": (42, 0, 0)}, "arm_R": {"rot": (42, 0, 0)}, "thigh_L": {"rot": (16, 0, 0)}, "thigh_R": {"rot": (16, 0, 0)}, "tail_01": {"rot": (22, 0, 0)}}),
        (29, {"hips": {"loc": (0, 0.022, -0.012), "rot": (6, 0, 0)}, "spine": {"rot": (4, 0, 0)}, "head": {"rot": (4, 14, 12)}, "jaw": {"rot": (10, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, -18)}}),
        (36, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
    ])

    # 10. STALK_CROUCH (24 frames loop)
    _build_clip(arm_obj, "stalk_crouch", 24, [
        (1, {"hips": {"loc": (-0.012, 0, -0.028), "rot": (14, -6, -6)}, "spine": {"rot": (8, 0, 5)}, "neck": {"rot": (-12, 0, 0)}, "head": {"rot": (-14, 0, 0)}, "thigh_L": {"rot": (-26, 0, 0)}, "shin_L": {"rot": (38, 0, 0)}, "foot_L": {"rot": (-12, 0, 0)}, "thigh_R": {"rot": (-22, 0, 0)}, "shin_R": {"rot": (34, 0, 0)}, "foot_R": {"rot": (-12, 0, 0)}, "tail_01": {"rot": (12, 0, -24)}, "tail_02": {"rot": (10, 0, -24)}, "arm_L": {"rot": (18, 0, 0)}, "arm_R": {"rot": (18, 0, 0)}}),
        (12, {"hips": {"loc": (0.012, 0, -0.028), "rot": (14, 6, 6)}, "spine": {"rot": (8, 0, -5)}, "neck": {"rot": (-12, 0, 0)}, "head": {"rot": (-14, 0, 0)}, "thigh_L": {"rot": (-22, 0, 0)}, "shin_L": {"rot": (34, 0, 0)}, "foot_L": {"rot": (-12, 0, 0)}, "thigh_R": {"rot": (-26, 0, 0)}, "shin_R": {"rot": (38, 0, 0)}, "foot_R": {"rot": (-12, 0, 0)}, "tail_01": {"rot": (12, 0, 24)}, "tail_02": {"rot": (10, 0, 24)}, "arm_L": {"rot": (18, 0, 0)}, "arm_R": {"rot": (18, 0, 0)}}),
        (24, {"hips": {"loc": (-0.012, 0, -0.028), "rot": (14, -6, -6)}, "spine": {"rot": (8, 0, 5)}, "neck": {"rot": (-12, 0, 0)}, "head": {"rot": (-14, 0, 0)}, "thigh_L": {"rot": (-26, 0, 0)}, "shin_L": {"rot": (38, 0, 0)}, "foot_L": {"rot": (-12, 0, 0)}, "thigh_R": {"rot": (-22, 0, 0)}, "shin_R": {"rot": (34, 0, 0)}, "foot_R": {"rot": (-12, 0, 0)}, "tail_01": {"rot": (12, 0, -24)}, "tail_02": {"rot": (10, 0, -24)}, "arm_L": {"rot": (18, 0, 0)}, "arm_R": {"rot": (18, 0, 0)}}),
    ])

    # 11. POUNCE (22 frames)
    _build_clip(arm_obj, "pounce", 22, [
        (1, {"hips": {"loc": (0, 0, -0.040), "rot": (22, 0, 0)}, "spine": {"rot": (12, 0, 0)}, "head": {"rot": (-20, 0, 0)}, "thigh_L": {"rot": (-36, 0, 0)}, "shin_L": {"rot": (52, 0, 0)}, "thigh_R": {"rot": (-36, 0, 0)}, "shin_R": {"rot": (52, 0, 0)}, "arm_L": {"rot": (24, 0, 0)}, "arm_R": {"rot": (24, 0, 0)}}),
        (8, {"hips": {"loc": (0, -0.024, 0.088), "rot": (14, 0, 0)}, "spine": {"rot": (8, 0, 0)}, "head": {"rot": (-12, 0, 0)}, "jaw": {"rot": (28, 0, 0)}, "thigh_L": {"rot": (30, 0, 0)}, "shin_L": {"rot": (14, 0, 0)}, "thigh_R": {"rot": (30, 0, 0)}, "shin_R": {"rot": (14, 0, 0)}, "arm_L": {"rot": (-44, 0, 18)}, "arm_R": {"rot": (-44, 0, -18)}, "tail_01": {"rot": (-16, 0, 0)}}),
        (15, {"hips": {"loc": (0, -0.010, -0.026), "rot": (18, 0, 0)}, "spine": {"rot": (8, 0, 0)}, "head": {"rot": (-14, 0, 0)}, "jaw": {"rot": (6, 0, 0)}, "thigh_L": {"rot": (-26, 0, 0)}, "shin_L": {"rot": (36, 0, 0)}, "thigh_R": {"rot": (-26, 0, 0)}, "shin_R": {"rot": (36, 0, 0)}, "tail_01": {"rot": (10, 0, 18)}}),
        (22, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
    ])

    # 12. SLEEP_LOOP (72 frames loop)
    _build_clip(arm_obj, "sleep_loop", 72, [
        (1, {"hips": {"loc": (0, 0, -0.064), "rot": (14, 0, 6)}, "spine": {"rot": (12, 0, 10)}, "chest": {"rot": (8, 0, 6)}, "neck": {"rot": (14, 0, 12)}, "head": {"rot": (16, 14, 10)}, "eyelid_L": {"rot": (66, 0, 0)}, "eyelid_R": {"rot": (66, 0, 0)}, "thigh_L": {"rot": (-54, 0, 14)}, "shin_L": {"rot": (74, 0, 0)}, "thigh_R": {"rot": (-54, 0, -14)}, "shin_R": {"rot": (74, 0, 0)}, "tail_01": {"rot": (8, 0, 32)}, "tail_02": {"rot": (6, 0, 38)}, "tail_03": {"rot": (4, 0, 34)}, "arm_L": {"rot": (22, 0, 0)}, "arm_R": {"rot": (22, 0, 0)}}),
        (36, {"hips": {"loc": (0, 0, -0.058), "rot": (12, 0, 6)}, "spine": {"rot": (10, 0, 10)}, "chest": {"rot": (12, 0, 6)}, "neck": {"rot": (12, 0, 12)}, "head": {"rot": (14, 14, 10)}, "eyelid_L": {"rot": (66, 0, 0)}, "eyelid_R": {"rot": (66, 0, 0)}, "thigh_L": {"rot": (-54, 0, 14)}, "shin_L": {"rot": (74, 0, 0)}, "thigh_R": {"rot": (-54, 0, -14)}, "shin_R": {"rot": (74, 0, 0)}, "tail_01": {"rot": (8, 0, 34)}, "tail_02": {"rot": (6, 0, 40)}, "tail_03": {"rot": (4, 0, 36)}, "arm_L": {"rot": (18, 0, 0)}, "arm_R": {"rot": (18, 0, 0)}}),
        (72, {"hips": {"loc": (0, 0, -0.064), "rot": (14, 0, 6)}, "spine": {"rot": (12, 0, 10)}, "chest": {"rot": (8, 0, 6)}, "neck": {"rot": (14, 0, 12)}, "head": {"rot": (16, 14, 10)}, "eyelid_L": {"rot": (66, 0, 0)}, "eyelid_R": {"rot": (66, 0, 0)}, "thigh_L": {"rot": (-54, 0, 14)}, "shin_L": {"rot": (74, 0, 0)}, "thigh_R": {"rot": (-54, 0, -14)}, "shin_R": {"rot": (74, 0, 0)}, "tail_01": {"rot": (8, 0, 32)}, "tail_02": {"rot": (6, 0, 38)}, "tail_03": {"rot": (4, 0, 34)}, "arm_L": {"rot": (22, 0, 0)}, "arm_R": {"rot": (22, 0, 0)}}),
    ])

    # 13. JUMP_UP (18 frames)
    _build_clip(arm_obj, "jump_up", 18, [
        (1, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (-8, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}}),
        (5, {"hips": {"loc": (0, 0, -0.044), "rot": (16, 0, 0)}, "spine": {"rot": (10, 0, 0)}, "head": {"rot": (-22, 0, 0)}, "thigh_L": {"rot": (-36, 0, 0)}, "shin_L": {"rot": (52, 0, 0)}, "thigh_R": {"rot": (-36, 0, 0)}, "shin_R": {"rot": (52, 0, 0)}, "tail_01": {"rot": (12, 0, 0)}, "arm_L": {"rot": (26, 0, 0)}, "arm_R": {"rot": (26, 0, 0)}}),
        (10, {"hips": {"loc": (0, 0, 0.030), "rot": (-14, 0, 0)}, "spine": {"rot": (-8, 0, 0)}, "head": {"rot": (-10, 0, 0)}, "jaw": {"rot": (20, 0, 0)}, "thigh_L": {"rot": (-26, 0, 0)}, "shin_L": {"rot": (46, 0, 0)}, "thigh_R": {"rot": (-26, 0, 0)}, "shin_R": {"rot": (46, 0, 0)}, "tail_01": {"rot": (-20, 0, 0)}, "arm_L": {"rot": (-42, 0, 20)}, "arm_R": {"rot": (-42, 0, -20)}}),
        (15, {"hips": {"loc": (0, 0, -0.020), "rot": (10, 0, 0)}, "spine": {"rot": (6, 0, 0)}, "head": {"rot": (-10, 0, 0)}, "jaw": {"rot": (6, 0, 0)}, "thigh_L": {"rot": (-20, 0, 0)}, "shin_L": {"rot": (28, 0, 0)}, "thigh_R": {"rot": (-20, 0, 0)}, "shin_R": {"rot": (28, 0, 0)}, "tail_01": {"rot": (10, 0, 14)}, "arm_L": {"rot": (12, 0, 0)}, "arm_R": {"rot": (12, 0, 0)}}),
        (18, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}}),
    ])

    # 14. JUMP_DOWN (16 frames)
    _build_clip(arm_obj, "jump_down", 16, [
        (1, {"hips": {"loc": (0, 0, -0.015), "rot": (14, 0, 0)}, "spine": {"rot": (10, 0, 0)}, "head": {"rot": (10, 0, 0)}, "thigh_L": {"rot": (-18, 0, 0)}, "shin_L": {"rot": (26, 0, 0)}, "thigh_R": {"rot": (-18, 0, 0)}, "shin_R": {"rot": (26, 0, 0)}, "arm_L": {"rot": (16, 0, 0)}, "arm_R": {"rot": (16, 0, 0)}}),
        (7, {"hips": {"loc": (0, 0, 0.018), "rot": (8, 0, 0)}, "spine": {"rot": (4, 0, 0)}, "head": {"rot": (-6, 0, 0)}, "thigh_L": {"rot": (14, 0, 0)}, "shin_L": {"rot": (8, 0, 0)}, "thigh_R": {"rot": (14, 0, 0)}, "shin_R": {"rot": (8, 0, 0)}, "tail_01": {"rot": (16, 0, 0)}, "arm_L": {"rot": (-30, 0, 18)}, "arm_R": {"rot": (-30, 0, -18)}}),
        (12, {"hips": {"loc": (0, 0, -0.032), "rot": (14, 0, 0)}, "spine": {"rot": (8, 0, 0)}, "head": {"rot": (-12, 0, 0)}, "thigh_L": {"rot": (-28, 0, 0)}, "shin_L": {"rot": (40, 0, 0)}, "thigh_R": {"rot": (-28, 0, 0)}, "shin_R": {"rot": (40, 0, 0)}, "tail_01": {"rot": (8, 0, -16)}, "arm_L": {"rot": (20, 0, 0)}, "arm_R": {"rot": (20, 0, 0)}}),
        (16, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}}),
    ])

    # 15. TRICK_RAWR (32 frames: proud chest puff -> upright wide-open squeaky roar showing coral tongue!)
    _build_clip(arm_obj, "trick_rawr", 32, [
        (1, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "chest": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
        (8, {"hips": {"loc": (0, 0, 0.014), "rot": (-10, 0, 0)}, "spine": {"rot": (-8, 0, 0)}, "chest": {"rot": (-6, 0, 0)}, "head": {"rot": (-10, 0, 0)}, "jaw": {"rot": (12, 0, 0)}, "arm_L": {"rot": (-34, 0, 24)}, "arm_R": {"rot": (-34, 0, -24)}, "tail_01": {"rot": (-10, 0, 0)}}),
        (15, {"hips": {"loc": (0, -0.010, 0.004), "rot": (6, 0, 0)}, "spine": {"rot": (6, 0, 0)}, "chest": {"rot": (4, 0, 0)}, "head": {"rot": (-14, 0, 5)}, "jaw": {"rot": (44, 0, 0)}, "arm_L": {"rot": (-46, 0, 32)}, "arm_R": {"rot": (-46, 0, -32)}, "tail_01": {"rot": (12, 0, -18)}, "tail_02": {"rot": (10, 0, -18)}}),
        (22, {"hips": {"loc": (0, -0.008, 0.004), "rot": (5, 0, 0)}, "head": {"rot": (-12, 0, -6)}, "jaw": {"rot": (38, 0, 0)}, "arm_L": {"rot": (-38, 0, 26)}, "arm_R": {"rot": (-38, 0, -26)}, "tail_01": {"rot": (12, 0, 18)}, "tail_02": {"rot": (10, 0, 18)}}),
        (32, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "chest": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)}}),
    ])

    # 16. TRICK_SPIN (26 frames)
    _build_clip(arm_obj, "trick_spin", 26, [
        (1, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}}),
        (7, {"hips": {"loc": (0, 0, 0.040), "rot": (6, 0, 95)}, "head": {"rot": (-8, 0, 24)}, "jaw": {"rot": (22, 0, 0)}, "tail_01": {"rot": (8, 0, -32)}, "tail_02": {"rot": (6, 0, -32)}, "arm_L": {"rot": (-32, 0, 26)}, "arm_R": {"rot": (-32, 0, -26)}, "thigh_L": {"rot": (-20, 0, 0)}, "thigh_R": {"rot": (16, 0, 0)}}),
        (13, {"hips": {"loc": (0, 0, 0.054), "rot": (4, 0, 185)}, "head": {"rot": (-10, 0, 28)}, "jaw": {"rot": (26, 0, 0)}, "tail_01": {"rot": (10, 0, -36)}, "thigh_L": {"rot": (18, 0, 0)}, "thigh_R": {"rot": (-22, 0, 0)}}),
        (19, {"hips": {"loc": (0, 0, 0.036), "rot": (6, 0, 275)}, "head": {"rot": (-6, 0, 20)}, "jaw": {"rot": (20, 0, 0)}, "tail_01": {"rot": (8, 0, -26)}, "thigh_L": {"rot": (-18, 0, 0)}, "thigh_R": {"rot": (14, 0, 0)}}),
        (26, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 360)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}}),
    ])

    # 17. TRICK_HIGHFIVE (28 frames)
    _build_clip(arm_obj, "trick_highfive", 28, [
        (1, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "forearm_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
        (9, {"hips": {"loc": (0, 0, 0.020), "rot": (-8, 6, 0)}, "spine": {"rot": (-6, 4, 0)}, "head": {"rot": (-8, -6, 6)}, "jaw": {"rot": (18, 0, 0)}, "arm_R": {"rot": (-82, 0, -14)}, "forearm_R": {"rot": (-36, 0, 0)}, "arm_L": {"rot": (16, 0, 12)}, "tail_01": {"rot": (10, 0, -18)}}),
        (16, {"hips": {"loc": (0, 0, 0.030), "rot": (-10, 8, 0)}, "spine": {"rot": (-8, 6, 0)}, "head": {"rot": (-10, -8, -4)}, "jaw": {"rot": (24, 0, 0)}, "arm_R": {"rot": (-96, 0, -24)}, "forearm_R": {"rot": (-42, 0, 0)}, "tail_01": {"rot": (10, 0, 22)}}),
        (21, {"hips": {"loc": (0, 0, 0.016), "rot": (-6, 4, 0)}, "head": {"rot": (-8, 0, 4)}, "jaw": {"rot": (14, 0, 0)}, "arm_R": {"rot": (-78, 0, -10)}, "forearm_R": {"rot": (-25, 0, 0)}, "tail_01": {"rot": (8, 0, -14)}}),
        (28, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "forearm_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
    ])

    # ---- NEW EXTRA-CUTE POLISH ANIMATIONS (18..21) ----

    # 18. CURIOUS_TILT (32 frames = 1.33s: adorable puppy head-tilt left -> blink -> tilt right!)
    _build_clip(arm_obj, "curious_tilt", 32, [
        (1, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "neck": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
        (8, {"hips": {"loc": (0, 0, 0.006), "rot": (-3, -4, 0)}, "neck": {"rot": (-4, -8, 0)}, "head": {"rot": (-6, -20, 6)}, "tail_01": {"rot": (4, 0, -16)}, "arm_L": {"rot": (-12, 0, 8)}, "arm_R": {"rot": (8, 0, 0)}}),
        (14, {"eyelid_L": {"rot": (66, 0, 0)}, "eyelid_R": {"rot": (66, 0, 0)}, "head": {"rot": (-6, -20, 6)}}),
        (17, {"eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "head": {"rot": (-6, 18, -6)}, "neck": {"rot": (-4, 8, 0)}, "jaw": {"rot": (14, 0, 0)}, "tail_01": {"rot": (4, 0, 18)}, "arm_L": {"rot": (8, 0, 0)}, "arm_R": {"rot": (-12, 0, -8)}}),
        (25, {"hips": {"loc": (0, 0, 0.004), "rot": (-2, 4, 0)}, "head": {"rot": (-5, 16, -4)}, "jaw": {"rot": (6, 0, 0)}, "tail_01": {"rot": (2, 0, 12)}}),
        (32, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "neck": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}}),
    ])

    # 19. YAWN_STRETCH (46 frames = 1.92s: cozy front bow stretch + wide jaw yawn + squinting happy eyes!)
    _build_clip(arm_obj, "yawn_stretch", 46, [
        (1, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
        (12, {"hips": {"loc": (0, 0, -0.022), "rot": (16, 0, 0)}, "spine": {"rot": (-14, 0, 0)}, "chest": {"rot": (-12, 0, 0)}, "head": {"rot": (-18, 0, 0)}, "jaw": {"rot": (26, 0, 0)}, "eyelid_L": {"rot": (56, 0, 0)}, "eyelid_R": {"rot": (56, 0, 0)}, "arm_L": {"rot": (-56, 0, 26)}, "arm_R": {"rot": (-56, 0, -26)}, "tail_01": {"rot": (16, 0, -10)}}),
        (24, {"hips": {"loc": (0, 0, -0.026), "rot": (18, 0, 0)}, "spine": {"rot": (-16, 0, 0)}, "chest": {"rot": (-14, 0, 0)}, "head": {"rot": (-22, 0, 4)}, "jaw": {"rot": (44, 0, 0)}, "eyelid_L": {"rot": (64, 0, 0)}, "eyelid_R": {"rot": (64, 0, 0)}, "arm_L": {"rot": (-64, 0, 32)}, "arm_R": {"rot": (-64, 0, -32)}, "tail_01": {"rot": (20, 0, 12)}}),
        (34, {"hips": {"loc": (0, 0, -0.008), "rot": (6, 0, 0)}, "spine": {"rot": (-4, 0, 0)}, "head": {"rot": (-8, 0, -4)}, "jaw": {"rot": (14, 0, 0)}, "eyelid_L": {"rot": (30, 0, 0)}, "eyelid_R": {"rot": (30, 0, 0)}, "tail_01": {"rot": (6, 0, -14)}}),
        (46, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "chest": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
    ])

    # 20. HAPPY_DANCE (36 frames = 1.5s: joyful bouncy left-right foot-tap wiggle waving stubby arms!)
    _build_clip(arm_obj, "happy_dance", 36, [
        (1, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
        (6, {"hips": {"loc": (0.018, 0, 0.022), "rot": (-4, -10, -10)}, "spine": {"rot": (0, -6, 6)}, "head": {"rot": (-8, 12, 8)}, "jaw": {"rot": (24, 0, 0)}, "arm_L": {"rot": (-62, 0, 26)}, "arm_R": {"rot": (18, 0, -12)}, "thigh_L": {"rot": (-28, 0, 0)}, "shin_L": {"rot": (36, 0, 0)}, "thigh_R": {"rot": (6, 0, 0)}, "tail_01": {"rot": (6, 0, 26)}, "tail_02": {"rot": (6, 0, 26)}}),
        (12, {"hips": {"loc": (0, 0, -0.008), "rot": (4, 0, 0)}, "head": {"rot": (-4, 0, 0)}, "jaw": {"rot": (16, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}}),
        (18, {"hips": {"loc": (-0.018, 0, 0.022), "rot": (-4, 10, 10)}, "spine": {"rot": (0, 6, -6)}, "head": {"rot": (-8, -12, -8)}, "jaw": {"rot": (24, 0, 0)}, "arm_L": {"rot": (18, 0, 12)}, "arm_R": {"rot": (-62, 0, -26)}, "thigh_L": {"rot": (6, 0, 0)}, "thigh_R": {"rot": (-28, 0, 0)}, "shin_R": {"rot": (36, 0, 0)}, "tail_01": {"rot": (6, 0, -26)}, "tail_02": {"rot": (6, 0, -26)}}),
        (24, {"hips": {"loc": (0, 0, -0.008), "rot": (4, 0, 0)}, "head": {"rot": (-4, 0, 0)}, "jaw": {"rot": (16, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}}),
        (30, {"hips": {"loc": (0.012, 0, 0.036), "rot": (-8, -6, 0)}, "head": {"rot": (-10, 8, 6)}, "jaw": {"rot": (28, 0, 0)}, "arm_L": {"rot": (-58, 0, 28)}, "arm_R": {"rot": (-58, 0, -28)}, "tail_01": {"rot": (8, 0, 22)}}),
        (36, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)}}),
    ])

    # 21. SHY_PEEK (38 frames = 1.58s: shy peek-a-boo ducking behind tiny arms -> joyful pop-out!)
    _build_clip(arm_obj, "shy_peek", 38, [
        (1, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
        (10, {"hips": {"loc": (0, 0, -0.022), "rot": (12, 0, 0)}, "spine": {"rot": (10, 0, 0)}, "head": {"rot": (18, 0, 0)}, "eyelid_L": {"rot": (62, 0, 0)}, "eyelid_R": {"rot": (62, 0, 0)}, "arm_L": {"rot": (-78, 0, -22)}, "forearm_L": {"rot": (-30, 0, 0)}, "arm_R": {"rot": (-78, 0, 22)}, "forearm_R": {"rot": (-30, 0, 0)}, "tail_01": {"rot": (-10, 0, -10)}}),
        (18, {"hips": {"loc": (0, 0, -0.024), "rot": (12, 6, 4)}, "spine": {"rot": (10, 0, 0)}, "head": {"rot": (16, 8, 4)}, "eyelid_L": {"rot": (62, 0, 0)}, "eyelid_R": {"rot": (62, 0, 0)}, "arm_L": {"rot": (-82, 0, -24)}, "arm_R": {"rot": (-82, 0, 24)}, "tail_01": {"rot": (-10, 0, 12)}}),
        # PEEK-A-BOO!! Pop up wide-eyed & grinning!
        (25, {"hips": {"loc": (0, 0, 0.048), "rot": (-10, 0, 0)}, "spine": {"rot": (-8, 0, 0)}, "head": {"rot": (-12, 0, 0)}, "jaw": {"rot": (28, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (-46, 0, 36)}, "forearm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (-46, 0, -36)}, "forearm_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (12, 0, -24)}}),
        (31, {"hips": {"loc": (0, 0, 0.012), "rot": (-4, 0, 0)}, "head": {"rot": (-6, 10, 6)}, "jaw": {"rot": (18, 0, 0)}, "tail_01": {"rot": (6, 0, 20)}}),
        (38, {"hips": {"loc": (0, 0, 0), "rot": (0, 0, 0)}, "spine": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "arm_L": {"rot": (0, 0, 0)}, "forearm_L": {"rot": (0, 0, 0)}, "arm_R": {"rot": (0, 0, 0)}, "forearm_R": {"rot": (0, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}}),
    ])
