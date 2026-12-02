"""
29-bone Quadruped Ceratopsian Armature & 24-clip NLA animation contract for
Cozy Semi-Realistic Sunset Terracotta Baby Triceratops (trike_baby).
Strictly compliant with docs/ASSET_PIPELINE.md (Three.js WebXR + Godot 4 OpenXR compatible).

Bone roll conventions (explicitly aligned via align_roll):
- `jaw` and `eyelid_L/R` face -Y and use `align_up=(0, 0, -1)` so:
    * `jaw` rotX > 0 (+18..+40 deg) opens the lower parrot beak cleanly DOWNWARD!
    * `eyelid_L/R` rotX > 0 (+55..+68 deg) closes upper eyelids DOWNWARD over the glossy eyes!
- Front & hind leg upper/lower segments use `align_up=(0, -1, 0)` (local +Z points forward -Y,
  local +X points world +X) so `+rotX` swings a leg FORWARD and `-rotX` swings it BACKWARD on both L and R!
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
    # Dedicated Triceratops Play-Spar, Melon Bowling & Frill Grooming clips:
    "spar_paw",
    "spar_boop",
    "frill_groom",
)


def build_armature():
    arm_data = bpy.data.armatures.new("trike_baby_armature_data")
    arm_obj = bpy.data.objects.new("trike_baby_armature", arm_data)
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

    # 29-bone sturdy quadruped ceratopsian hierarchy (<= 32 Quest 3 GPU skinning budget!)
    # Base height: ~0.36 m to top of scalloped frill, ~0.55 m nose-to-tail, feet flush at Z = 0.0.
    # Note: align_up=(0, 0, -1) on ALL -Y-facing axial bones (hips..head, jaw, eyelids) gives
    # local +X = world +X so +rotX ALWAYS pitches DOWNWARD (bow/spar/jaw-open/blink) and
    # -rotX ALWAYS pitches UPWARD (proud roar/look-up)!
    add_bone("root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.05))
    add_bone("hips", (0.0, 0.068, 0.145), (0.0, 0.020, 0.165), parent="root", align_up=(0.0, 0.0, -1.0))
    add_bone("spine", (0.0, 0.020, 0.165), (0.0, -0.042, 0.172), parent="hips", connect=True, align_up=(0.0, 0.0, -1.0))
    add_bone("chest", (0.0, -0.042, 0.172), (0.0, -0.098, 0.168), parent="spine", connect=True, align_up=(0.0, 0.0, -1.0))
    add_bone("neck", (0.0, -0.098, 0.168), (0.0, -0.142, 0.176), parent="chest", connect=True, align_up=(0.0, 0.0, -1.0))
    add_bone("head", (0.0, -0.142, 0.176), (0.0, -0.228, 0.172), parent="neck", connect=True, align_up=(0.0, 0.0, -1.0))

    # Articulated lower parrot beak & soulful eyes
    # Note: align_up=(0, 0, -1) on -Y bones gives local +X = world +X so +rotX opens jaw DOWNWARD!
    add_bone("jaw", (0.0, -0.180, 0.148), (0.0, -0.246, 0.138), parent="head", align_up=(0.0, 0.0, -1.0))
    add_bone("eye_L", (0.050, -0.194, 0.190), (0.058, -0.214, 0.190), parent="head")
    add_bone("eye_R", (-0.050, -0.194, 0.190), (-0.058, -0.214, 0.190), parent="head")
    add_bone("eyelid_L", (0.050, -0.194, 0.190), (0.056, -0.210, 0.200), parent="head", align_up=(0.0, 0.0, -1.0))
    add_bone("eyelid_R", (-0.050, -0.194, 0.190), (-0.056, -0.210, 0.200), parent="head", align_up=(0.0, 0.0, -1.0))

    # Mandatory attachment sockets
    add_bone("socket_mouth", (0.0, -0.244, 0.150), (0.0, -0.270, 0.150), parent="head")
    add_bone("socket_hat", (0.0, -0.160, 0.264), (0.0, -0.160, 0.294), parent="head")
    add_bone("socket_neck", (0.0, -0.106, 0.142), (0.0, -0.138, 0.142), parent="chest")

    # Sturdy front legs (align_up=(0, -1, 0) -> +rotX swings forward, -rotX swings backward)
    for side, s in [("L", 1.0), ("R", -1.0)]:
        add_bone(
            f"front_upper_{side}",
            (s * 0.068, -0.088, 0.135),
            (s * 0.072, -0.078, 0.072),
            parent="chest",
            align_up=(0.0, -1.0, 0.0),
        )
        add_bone(
            f"front_lower_{side}",
            (s * 0.072, -0.078, 0.072),
            (s * 0.070, -0.094, 0.022),
            parent=f"front_upper_{side}",
            connect=True,
            align_up=(0.0, -1.0, 0.0),
        )
        add_bone(
            f"front_foot_{side}",
            (s * 0.070, -0.094, 0.022),
            (s * 0.070, -0.128, 0.008),
            parent=f"front_lower_{side}",
            connect=True,
            align_up=(0.0, 0.0, -1.0),
        )

    # Sturdy hind legs (preserving mandatory foot_L / foot_R names!)
    for side, s in [("L", 1.0), ("R", -1.0)]:
        add_bone(
            f"thigh_{side}",
            (s * 0.068, 0.068, 0.142),
            (s * 0.072, 0.056, 0.076),
            parent="hips",
            align_up=(0.0, -1.0, 0.0),
        )
        add_bone(
            f"shin_{side}",
            (s * 0.072, 0.056, 0.076),
            (s * 0.070, 0.076, 0.022),
            parent=f"thigh_{side}",
            connect=True,
            align_up=(0.0, -1.0, 0.0),
        )
        add_bone(
            f"foot_{side}",
            (s * 0.070, 0.076, 0.022),
            (s * 0.070, 0.036, 0.008),
            parent=f"shin_{side}",
            connect=True,
            align_up=(0.0, 0.0, -1.0),
        )

    # Chunky counter-balancing baby tail (3 segments)
    add_bone("tail_01", (0.0, 0.105, 0.132), (0.0, 0.175, 0.112), parent="hips", align_up=(0.0, 0.0, 1.0))
    add_bone("tail_02", (0.0, 0.175, 0.112), (0.0, 0.240, 0.102), parent="tail_01", connect=True, align_up=(0.0, 0.0, 1.0))
    add_bone("tail_03", (0.0, 0.240, 0.102), (0.0, 0.296, 0.108), parent="tail_02", connect=True, align_up=(0.0, 0.0, 1.0))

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


def build_all_trike_animations(arm_obj):
    bpy.context.scene.render.fps = 24
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"

    # 1. IDLE (58 frames = ~2.4s cozy breathing, ear-like frill sway, tail wag & blink)
    _build_clip(arm_obj, "idle", 58, [
        (1, {
            "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
            "chest": {"rot": (0.0, 0.0, 0.0)},
            "head": {"rot": (0.0, 0.0, 0.0)},
            "jaw": {"rot": (0.0, 0.0, 0.0)},
            "tail_01": {"rot": (0.0, 0.0, -7.0)},
            "tail_02": {"rot": (0.0, 0.0, -9.0)},
            "tail_03": {"rot": (0.0, 0.0, -6.0)},
            "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
        }),
        (20, {
            "hips": {"loc": (0.0, 0.0, 0.005), "rot": (1.5, 0.0, 0.0)},
            "chest": {"rot": (-2.5, 0.0, 2.0)},
            "head": {"rot": (-2.0, 2.0, 2.5)},
            "tail_01": {"rot": (2.0, 0.0, 8.0)},
            "tail_02": {"rot": (2.0, 0.0, 11.0)},
            "tail_03": {"rot": (0.0, 0.0, 8.0)},
            "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
        }),
        (24, {
            "eyelid_L": {"rot": (58.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (58.0, 0.0, 0.0)},
        }),
        (28, {
            "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
        }),
        (42, {
            "hips": {"loc": (0.0, 0.0, -0.003), "rot": (-1.0, 0.0, 0.0)},
            "chest": {"rot": (2.0, 0.0, -2.0)},
            "head": {"rot": (1.5, -2.0, -2.0)},
            "tail_01": {"rot": (-1.0, 0.0, -5.0)},
            "tail_02": {"rot": (-1.0, 0.0, -7.0)},
            "tail_03": {"rot": (0.0, 0.0, -5.0)},
        }),
        (58, {
            "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
            "chest": {"rot": (0.0, 0.0, 0.0)},
            "head": {"rot": (0.0, 0.0, 0.0)},
            "jaw": {"rot": (0.0, 0.0, 0.0)},
            "tail_01": {"rot": (0.0, 0.0, -7.0)},
            "tail_02": {"rot": (0.0, 0.0, -9.0)},
            "tail_03": {"rot": (0.0, 0.0, -6.0)},
            "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
        }),
    ])

    # 2. WALK (24 frames = sturdy diagonal quadruped waddle-trot!)
    _build_clip(arm_obj, "walk", 24, [
        (1, {
            "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 3.0, -4.0)},
            "chest": {"rot": (0.0, -3.0, 4.0)},
            "head": {"rot": (3.0, 0.0, -3.0)},
            "front_upper_L": {"rot": (22.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-12.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (-18.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-6.0, 0.0, 0.0)},
            "thigh_R": {"rot": (20.0, 0.0, 0.0)},
            "shin_R": {"rot": (-14.0, 0.0, 0.0)},
            "thigh_L": {"rot": (-18.0, 0.0, 0.0)},
            "shin_L": {"rot": (-6.0, 0.0, 0.0)},
            "tail_01": {"rot": (0.0, 0.0, -10.0)},
            "tail_02": {"rot": (0.0, 0.0, -12.0)},
        }),
        (7, {
            "hips": {"loc": (0.0, 0.0, 0.011), "rot": (2.0, 0.0, 0.0)},
            "chest": {"rot": (-2.0, 0.0, 0.0)},
            "head": {"rot": (-2.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (4.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-4.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (6.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-24.0, 0.0, 0.0)},
            "thigh_R": {"rot": (4.0, 0.0, 0.0)},
            "shin_R": {"rot": (-4.0, 0.0, 0.0)},
            "thigh_L": {"rot": (8.0, 0.0, 0.0)},
            "shin_L": {"rot": (-26.0, 0.0, 0.0)},
            "tail_01": {"rot": (3.0, 0.0, 0.0)},
            "tail_02": {"rot": (3.0, 0.0, 0.0)},
        }),
        (13, {
            "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, -3.0, 4.0)},
            "chest": {"rot": (0.0, 3.0, -4.0)},
            "head": {"rot": (3.0, 0.0, 3.0)},
            "front_upper_L": {"rot": (-18.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-6.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (22.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-12.0, 0.0, 0.0)},
            "thigh_R": {"rot": (-18.0, 0.0, 0.0)},
            "shin_R": {"rot": (-6.0, 0.0, 0.0)},
            "thigh_L": {"rot": (20.0, 0.0, 0.0)},
            "shin_L": {"rot": (-14.0, 0.0, 0.0)},
            "tail_01": {"rot": (0.0, 0.0, 10.0)},
            "tail_02": {"rot": (0.0, 0.0, 12.0)},
        }),
        (19, {
            "hips": {"loc": (0.0, 0.0, 0.011), "rot": (2.0, 0.0, 0.0)},
            "chest": {"rot": (-2.0, 0.0, 0.0)},
            "head": {"rot": (-2.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (6.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-24.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (4.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-4.0, 0.0, 0.0)},
            "thigh_R": {"rot": (8.0, 0.0, 0.0)},
            "shin_R": {"rot": (-26.0, 0.0, 0.0)},
            "thigh_L": {"rot": (4.0, 0.0, 0.0)},
            "shin_L": {"rot": (-4.0, 0.0, 0.0)},
            "tail_01": {"rot": (3.0, 0.0, 0.0)},
            "tail_02": {"rot": (3.0, 0.0, 0.0)},
        }),
        (24, {
            "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 3.0, -4.0)},
            "chest": {"rot": (0.0, -3.0, 4.0)},
            "head": {"rot": (3.0, 0.0, -3.0)},
            "front_upper_L": {"rot": (22.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-12.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (-18.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-6.0, 0.0, 0.0)},
            "thigh_R": {"rot": (20.0, 0.0, 0.0)},
            "shin_R": {"rot": (-14.0, 0.0, 0.0)},
            "thigh_L": {"rot": (-18.0, 0.0, 0.0)},
            "shin_L": {"rot": (-6.0, 0.0, 0.0)},
            "tail_01": {"rot": (0.0, 0.0, -10.0)},
            "tail_02": {"rot": (0.0, 0.0, -12.0)},
        }),
    ])

    # 3. RUN (16 frames = eager bouncy baby rhino-calf gallop!)
    _build_clip(arm_obj, "run", 16, [
        (1, {
            "hips": {"loc": (0.0, 0.0, 0.018), "rot": (-8.0, 0.0, 0.0)},
            "spine": {"rot": (-6.0, 0.0, 0.0)},
            "neck": {"rot": (6.0, 0.0, 0.0)},
            "head": {"rot": (12.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (36.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-18.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (28.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-22.0, 0.0, 0.0)},
            "thigh_L": {"rot": (-32.0, 0.0, 0.0)},
            "shin_L": {"rot": (-10.0, 0.0, 0.0)},
            "thigh_R": {"rot": (-26.0, 0.0, 0.0)},
            "shin_R": {"rot": (-12.0, 0.0, 0.0)},
            "tail_01": {"rot": (12.0, 0.0, 0.0)},
            "tail_02": {"rot": (10.0, 0.0, 0.0)},
        }),
        (5, {
            "hips": {"loc": (0.0, 0.0, -0.008), "rot": (4.0, 0.0, 0.0)},
            "spine": {"rot": (6.0, 0.0, 0.0)},
            "head": {"rot": (4.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (-14.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-10.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (-22.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-8.0, 0.0, 0.0)},
            "thigh_L": {"rot": (26.0, 0.0, 0.0)},
            "shin_L": {"rot": (-24.0, 0.0, 0.0)},
            "thigh_R": {"rot": (32.0, 0.0, 0.0)},
            "shin_R": {"rot": (-20.0, 0.0, 0.0)},
            "tail_01": {"rot": (-6.0, 0.0, 8.0)},
        }),
        (9, {
            "hips": {"loc": (0.0, 0.0, 0.024), "rot": (10.0, 0.0, 0.0)},
            "spine": {"rot": (8.0, 0.0, 0.0)},
            "head": {"rot": (-4.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (-28.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-22.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (-34.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-18.0, 0.0, 0.0)},
            "thigh_L": {"rot": (34.0, 0.0, 0.0)},
            "shin_L": {"rot": (-14.0, 0.0, 0.0)},
            "thigh_R": {"rot": (28.0, 0.0, 0.0)},
            "shin_R": {"rot": (-18.0, 0.0, 0.0)},
            "tail_01": {"rot": (10.0, 0.0, -8.0)},
        }),
        (13, {
            "hips": {"loc": (0.0, 0.0, -0.006), "rot": (-2.0, 0.0, 0.0)},
            "spine": {"rot": (-4.0, 0.0, 0.0)},
            "head": {"rot": (8.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (20.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-24.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (14.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-26.0, 0.0, 0.0)},
            "thigh_L": {"rot": (-14.0, 0.0, 0.0)},
            "shin_L": {"rot": (-12.0, 0.0, 0.0)},
            "thigh_R": {"rot": (-18.0, 0.0, 0.0)},
            "shin_R": {"rot": (-10.0, 0.0, 0.0)},
            "tail_01": {"rot": (4.0, 0.0, 6.0)},
        }),
        (16, {
            "hips": {"loc": (0.0, 0.0, 0.018), "rot": (-8.0, 0.0, 0.0)},
            "spine": {"rot": (-6.0, 0.0, 0.0)},
            "neck": {"rot": (6.0, 0.0, 0.0)},
            "head": {"rot": (12.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (36.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-18.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (28.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-22.0, 0.0, 0.0)},
            "thigh_L": {"rot": (-32.0, 0.0, 0.0)},
            "shin_L": {"rot": (-10.0, 0.0, 0.0)},
            "thigh_R": {"rot": (-26.0, 0.0, 0.0)},
            "shin_R": {"rot": (-12.0, 0.0, 0.0)},
            "tail_01": {"rot": (12.0, 0.0, 0.0)},
            "tail_02": {"rot": (10.0, 0.0, 0.0)},
        }),
    ])

    # 4. HAPPY_HOP (22 frames = joyful 4-foot baby buck-hop & frill shake!)
    _build_clip(arm_obj, "happy_hop", 22, [
        (1, {"hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)}}),
        (5, {
            "hips": {"loc": (0.0, 0.0, -0.026), "rot": (10.0, 0.0, 0.0)},
            "head": {"rot": (8.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (16.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-32.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (16.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-32.0, 0.0, 0.0)},
            "thigh_L": {"rot": (18.0, 0.0, 0.0)},
            "shin_L": {"rot": (-32.0, 0.0, 0.0)},
            "thigh_R": {"rot": (18.0, 0.0, 0.0)},
            "shin_R": {"rot": (-32.0, 0.0, 0.0)},
        }),
        (11, {
            "hips": {"loc": (0.0, 0.0, 0.068), "rot": (-14.0, 0.0, 0.0)},
            "chest": {"rot": (-10.0, 0.0, 0.0)},
            "head": {"rot": (-12.0, 0.0, 10.0)},
            "jaw": {"rot": (24.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (34.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-40.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (26.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-36.0, 0.0, 0.0)},
            "thigh_L": {"rot": (-26.0, 0.0, 0.0)},
            "thigh_R": {"rot": (-26.0, 0.0, 0.0)},
            "tail_01": {"rot": (22.0, 0.0, 16.0)},
            "tail_02": {"rot": (18.0, 0.0, 18.0)},
        }),
        (17, {
            "hips": {"loc": (0.0, 0.0, -0.016), "rot": (5.0, 0.0, 0.0)},
            "head": {"rot": (4.0, 0.0, -8.0)},
            "jaw": {"rot": (8.0, 0.0, 0.0)},
            "tail_01": {"rot": (0.0, 0.0, -14.0)},
        }),
        (22, {
            "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
            "head": {"rot": (0.0, 0.0, 0.0)},
            "jaw": {"rot": (0.0, 0.0, 0.0)},
            "tail_01": {"rot": (0.0, 0.0, 0.0)},
        }),
    ])

    # 5. HATCH_POP (38 frames = curled inside egg -> pop out, blink & curious tilt!)
    _build_clip(arm_obj, "hatch_pop", 38, [
        (1, {
            "hips": {"loc": (0.0, 0.0, -0.052), "rot": (16.0, 0.0, 0.0)},
            "spine": {"rot": (14.0, 0.0, 0.0)},
            "neck": {"rot": (18.0, 0.0, 0.0)},
            "head": {"rot": (22.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (28.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-56.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (28.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-56.0, 0.0, 0.0)},
            "thigh_L": {"rot": (30.0, 0.0, 0.0)},
            "shin_L": {"rot": (-54.0, 0.0, 0.0)},
            "thigh_R": {"rot": (30.0, 0.0, 0.0)},
            "shin_R": {"rot": (-54.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (62.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (62.0, 0.0, 0.0)},
        }),
        (11, {
            "hips": {"loc": (0.0, 0.0, 0.064), "rot": (-12.0, 0.0, 0.0)},
            "spine": {"rot": (-8.0, 0.0, 0.0)},
            "head": {"rot": (-14.0, 0.0, 0.0)},
            "jaw": {"rot": (26.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
            "tail_01": {"rot": (18.0, 0.0, 14.0)},
        }),
        (22, {
            "hips": {"loc": (0.0, 0.0, -0.008), "rot": (2.0, 0.0, 0.0)},
            "head": {"rot": (-6.0, 14.0, 16.0)},
            "jaw": {"rot": (6.0, 0.0, 0.0)},
            "tail_01": {"rot": (4.0, 0.0, -14.0)},
        }),
        (30, {
            "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
            "head": {"rot": (-4.0, -10.0, -12.0)},
            "jaw": {"rot": (0.0, 0.0, 0.0)},
            "tail_01": {"rot": (4.0, 0.0, 12.0)},
        }),
        (38, {
            "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
            "head": {"rot": (0.0, 0.0, 0.0)},
            "jaw": {"rot": (0.0, 0.0, 0.0)},
            "tail_01": {"rot": (0.0, 0.0, 0.0)},
        }),
    ])

    # 6. PET_PURR (32 frames loop = closed crescent eyes, leaning frill warmly into hand!)
    _build_clip(arm_obj, "pet_purr", 32, [
        (1, {
            "hips": {"loc": (0.0, 0.0, -0.008), "rot": (3.0, 0.0, 0.0)},
            "neck": {"rot": (-6.0, 0.0, -5.0)},
            "head": {"rot": (-10.0, 0.0, -9.0)},
            "eyelid_L": {"rot": (62.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (62.0, 0.0, 0.0)},
            "tail_01": {"rot": (8.0, 0.0, -14.0)},
            "tail_02": {"rot": (8.0, 0.0, -16.0)},
        }),
        (16, {
            "hips": {"loc": (0.0, 0.0, -0.004), "rot": (1.0, 0.0, 0.0)},
            "neck": {"rot": (-9.0, 0.0, 5.0)},
            "head": {"rot": (-14.0, 0.0, 10.0)},
            "eyelid_L": {"rot": (62.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (62.0, 0.0, 0.0)},
            "tail_01": {"rot": (10.0, 0.0, 14.0)},
            "tail_02": {"rot": (10.0, 0.0, 16.0)},
        }),
        (32, {
            "hips": {"loc": (0.0, 0.0, -0.008), "rot": (3.0, 0.0, 0.0)},
            "neck": {"rot": (-6.0, 0.0, -5.0)},
            "head": {"rot": (-10.0, 0.0, -9.0)},
            "eyelid_L": {"rot": (62.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (62.0, 0.0, 0.0)},
            "tail_01": {"rot": (8.0, 0.0, -14.0)},
            "tail_02": {"rot": (8.0, 0.0, -16.0)},
        }),
    ])

    # 7. TICKLE_SQUIRM (20 frames loop = playful hip/belly wiggle & giggling jaw!)
    _build_clip(arm_obj, "tickle_squirm", 20, [
        (1, {
            "hips": {"loc": (0.0, 0.0, -0.008), "rot": (0.0, -9.0, -12.0)},
            "spine": {"rot": (0.0, 8.0, 10.0)},
            "head": {"rot": (-8.0, -10.0, -14.0)},
            "jaw": {"rot": (22.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (52.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (52.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (24.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-34.0, 0.0, 0.0)},
            "tail_01": {"rot": (12.0, 0.0, -24.0)},
        }),
        (10, {
            "hips": {"loc": (0.0, 0.0, -0.004), "rot": (0.0, 9.0, 12.0)},
            "spine": {"rot": (0.0, -8.0, -10.0)},
            "head": {"rot": (-10.0, 10.0, 14.0)},
            "jaw": {"rot": (26.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (52.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (52.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (24.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-34.0, 0.0, 0.0)},
            "tail_01": {"rot": (12.0, 0.0, 24.0)},
        }),
        (20, {
            "hips": {"loc": (0.0, 0.0, -0.008), "rot": (0.0, -9.0, -12.0)},
            "spine": {"rot": (0.0, 8.0, 10.0)},
            "head": {"rot": (-8.0, -10.0, -14.0)},
            "jaw": {"rot": (22.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (52.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (52.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (24.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-34.0, 0.0, 0.0)},
            "tail_01": {"rot": (12.0, 0.0, -24.0)},
        }),
    ])

    # 8. EAT_CHOMP (28 frames = sniff forward, crunchy double-chomp & happy nod!)
    _build_clip(arm_obj, "eat_chomp", 28, [
        (1, {"neck": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)}}),
        (7, {
            "neck": {"rot": (14.0, 0.0, 0.0)},
            "head": {"rot": (10.0, 0.0, 0.0)},
            "jaw": {"rot": (34.0, 0.0, 0.0)},
        }),
        (12, {
            "neck": {"rot": (8.0, 0.0, 0.0)},
            "head": {"rot": (4.0, 0.0, 0.0)},
            "jaw": {"rot": (2.0, 0.0, 0.0)},
            "tail_01": {"rot": (10.0, 0.0, 14.0)},
        }),
        (17, {
            "neck": {"rot": (4.0, 0.0, 0.0)},
            "head": {"rot": (-2.0, 0.0, 0.0)},
            "jaw": {"rot": (24.0, 0.0, 0.0)},
            "tail_01": {"rot": (10.0, 0.0, -14.0)},
        }),
        (22, {
            "neck": {"rot": (-4.0, 0.0, 0.0)},
            "head": {"rot": (-8.0, 0.0, 0.0)},
            "jaw": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (55.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (55.0, 0.0, 0.0)},
            "tail_01": {"rot": (14.0, 0.0, 14.0)},
        }),
        (28, {
            "neck": {"rot": (0.0, 0.0, 0.0)},
            "head": {"rot": (0.0, 0.0, 0.0)},
            "jaw": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
        }),
    ])

    # 9. SNEEZE_PUFF (36 frames = wide-eyed inhale -> BIG frill-shaking ACHOO backward hop!)
    _build_clip(arm_obj, "sneeze_puff", 36, [
        (1, {"hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}}),
        (12, {
            "hips": {"loc": (0.0, 0.015, 0.012), "rot": (-12.0, 0.0, 0.0)},
            "spine": {"rot": (-10.0, 0.0, 0.0)},
            "neck": {"rot": (-16.0, 0.0, 0.0)},
            "head": {"rot": (-22.0, 0.0, 0.0)},
            "jaw": {"rot": (14.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (35.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (35.0, 0.0, 0.0)},
        }),
        (18, {
            "hips": {"loc": (0.0, 0.048, 0.032), "rot": (14.0, 0.0, 0.0)},
            "spine": {"rot": (14.0, 0.0, 0.0)},
            "neck": {"rot": (22.0, 0.0, 0.0)},
            "head": {"rot": (26.0, 0.0, 0.0)},
            "jaw": {"rot": (38.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (65.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (65.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (26.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (26.0, 0.0, 0.0)},
            "tail_01": {"rot": (24.0, 0.0, 0.0)},
        }),
        (25, {
            "hips": {"loc": (0.0, 0.020, 0.0), "rot": (0.0, 0.0, 0.0)},
            "head": {"rot": (4.0, 14.0, 16.0)},
            "jaw": {"rot": (6.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
        }),
        (30, {
            "head": {"rot": (2.0, -14.0, -16.0)},
            "jaw": {"rot": (0.0, 0.0, 0.0)},
        }),
        (36, {
            "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
            "head": {"rot": (0.0, 0.0, 0.0)},
            "jaw": {"rot": (0.0, 0.0, 0.0)},
        }),
    ])

    # 10. STALK_CROUCH (26 frames loop = low play-bow crouch with eager butt-wiggle!)
    _build_clip(arm_obj, "stalk_crouch", 26, [
        (1, {
            "hips": {"loc": (0.0, 0.0, -0.022), "rot": (12.0, 0.0, -7.0)},
            "chest": {"rot": (10.0, 0.0, 0.0)},
            "neck": {"rot": (12.0, 0.0, 0.0)},
            "head": {"rot": (-14.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (24.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-44.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (24.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-44.0, 0.0, 0.0)},
            "thigh_L": {"rot": (12.0, 0.0, 0.0)},
            "shin_L": {"rot": (-22.0, 0.0, 0.0)},
            "thigh_R": {"rot": (12.0, 0.0, 0.0)},
            "shin_R": {"rot": (-22.0, 0.0, 0.0)},
            "tail_01": {"rot": (18.0, 0.0, -18.0)},
            "tail_02": {"rot": (14.0, 0.0, -20.0)},
        }),
        (13, {
            "hips": {"loc": (0.0, 0.0, -0.024), "rot": (12.0, 0.0, 7.0)},
            "chest": {"rot": (10.0, 0.0, 0.0)},
            "neck": {"rot": (12.0, 0.0, 0.0)},
            "head": {"rot": (-14.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (24.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-44.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (24.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-44.0, 0.0, 0.0)},
            "thigh_L": {"rot": (12.0, 0.0, 0.0)},
            "shin_L": {"rot": (-22.0, 0.0, 0.0)},
            "thigh_R": {"rot": (12.0, 0.0, 0.0)},
            "shin_R": {"rot": (-22.0, 0.0, 0.0)},
            "tail_01": {"rot": (18.0, 0.0, 18.0)},
            "tail_02": {"rot": (14.0, 0.0, 20.0)},
        }),
        (26, {
            "hips": {"loc": (0.0, 0.0, -0.022), "rot": (12.0, 0.0, -7.0)},
            "chest": {"rot": (10.0, 0.0, 0.0)},
            "neck": {"rot": (12.0, 0.0, 0.0)},
            "head": {"rot": (-14.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (24.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-44.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (24.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-44.0, 0.0, 0.0)},
            "thigh_L": {"rot": (12.0, 0.0, 0.0)},
            "shin_L": {"rot": (-22.0, 0.0, 0.0)},
            "thigh_R": {"rot": (12.0, 0.0, 0.0)},
            "shin_R": {"rot": (-22.0, 0.0, 0.0)},
            "tail_01": {"rot": (18.0, 0.0, -18.0)},
            "tail_02": {"rot": (14.0, 0.0, -20.0)},
        }),
    ])

    # 11. POUNCE (22 frames = spring forward onto firefly with front paws!)
    _build_clip(arm_obj, "pounce", 22, [
        (1, {"hips": {"loc": (0.0, 0.0, -0.024), "rot": (10.0, 0.0, 0.0)}}),
        (9, {
            "hips": {"loc": (0.0, -0.036, 0.056), "rot": (-14.0, 0.0, 0.0)},
            "head": {"rot": (14.0, 0.0, 0.0)},
            "jaw": {"rot": (22.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (44.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-12.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (44.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-12.0, 0.0, 0.0)},
            "thigh_L": {"rot": (-32.0, 0.0, 0.0)},
            "thigh_R": {"rot": (-32.0, 0.0, 0.0)},
        }),
        (16, {
            "hips": {"loc": (0.0, -0.015, -0.020), "rot": (10.0, 0.0, 0.0)},
            "head": {"rot": (18.0, 0.0, 0.0)},
            "jaw": {"rot": (4.0, 0.0, 0.0)},
        }),
        (22, {
            "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
            "head": {"rot": (0.0, 0.0, 0.0)},
            "jaw": {"rot": (0.0, 0.0, 0.0)},
        }),
    ])

    # 12. SLEEP_LOOP (64 frames loop = tucked legs, chin resting cozy on floor, slow breathing!)
    _build_clip(arm_obj, "sleep_loop", 64, [
        (1, {
            "hips": {"loc": (0.0, 0.0, -0.068), "rot": (4.0, 0.0, 4.0)},
            "spine": {"rot": (4.0, 0.0, 8.0)},
            "neck": {"rot": (16.0, 0.0, 10.0)},
            "head": {"rot": (16.0, 8.0, 14.0)},
            "front_upper_L": {"rot": (44.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-78.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (40.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-74.0, 0.0, 0.0)},
            "thigh_L": {"rot": (46.0, 0.0, 0.0)},
            "shin_L": {"rot": (-76.0, 0.0, 0.0)},
            "thigh_R": {"rot": (46.0, 0.0, 0.0)},
            "shin_R": {"rot": (-76.0, 0.0, 0.0)},
            "tail_01": {"rot": (-8.0, 0.0, 22.0)},
            "tail_02": {"rot": (-4.0, 0.0, 26.0)},
            "eyelid_L": {"rot": (66.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (66.0, 0.0, 0.0)},
        }),
        (32, {
            "hips": {"loc": (0.0, 0.0, -0.062), "rot": (2.0, 0.0, 4.0)},
            "spine": {"rot": (2.0, 0.0, 8.0)},
            "chest": {"rot": (-3.0, 0.0, 0.0)},
            "neck": {"rot": (14.0, 0.0, 10.0)},
            "head": {"rot": (14.0, 8.0, 14.0)},
            "front_upper_L": {"rot": (44.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-78.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (40.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-74.0, 0.0, 0.0)},
            "thigh_L": {"rot": (46.0, 0.0, 0.0)},
            "shin_L": {"rot": (-76.0, 0.0, 0.0)},
            "thigh_R": {"rot": (46.0, 0.0, 0.0)},
            "shin_R": {"rot": (-76.0, 0.0, 0.0)},
            "tail_01": {"rot": (-6.0, 0.0, 24.0)},
            "tail_02": {"rot": (-3.0, 0.0, 28.0)},
            "eyelid_L": {"rot": (66.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (66.0, 0.0, 0.0)},
        }),
        (64, {
            "hips": {"loc": (0.0, 0.0, -0.068), "rot": (4.0, 0.0, 4.0)},
            "spine": {"rot": (4.0, 0.0, 8.0)},
            "neck": {"rot": (16.0, 0.0, 10.0)},
            "head": {"rot": (16.0, 8.0, 14.0)},
            "front_upper_L": {"rot": (44.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-78.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (40.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-74.0, 0.0, 0.0)},
            "thigh_L": {"rot": (46.0, 0.0, 0.0)},
            "shin_L": {"rot": (-76.0, 0.0, 0.0)},
            "thigh_R": {"rot": (46.0, 0.0, 0.0)},
            "shin_R": {"rot": (-76.0, 0.0, 0.0)},
            "tail_01": {"rot": (-8.0, 0.0, 22.0)},
            "tail_02": {"rot": (-4.0, 0.0, 26.0)},
            "eyelid_L": {"rot": (66.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (66.0, 0.0, 0.0)},
        }),
    ])

    # 13. JUMP_UP (22 frames = crouch anticipation -> sturdy quadruped leap up!)
    _build_clip(arm_obj, "jump_up", 22, [
        (1, {"hips": {"loc": (0.0, 0.0, -0.028), "rot": (12.0, 0.0, 0.0)}}),
        (10, {
            "hips": {"loc": (0.0, 0.0, 0.048), "rot": (-22.0, 0.0, 0.0)},
            "head": {"rot": (-14.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (42.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-36.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (42.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-36.0, 0.0, 0.0)},
            "thigh_L": {"rot": (-38.0, 0.0, 0.0)},
            "thigh_R": {"rot": (-38.0, 0.0, 0.0)},
        }),
        (18, {
            "hips": {"loc": (0.0, 0.0, -0.018), "rot": (6.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (12.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (12.0, 0.0, 0.0)},
        }),
        (22, {"hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)}}),
    ])

    # 14. JUMP_DOWN (22 frames = front paws reach down -> cushioned landing!)
    _build_clip(arm_obj, "jump_down", 22, [
        (1, {
            "hips": {"loc": (0.0, 0.0, 0.020), "rot": (14.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (34.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (34.0, 0.0, 0.0)},
            "thigh_L": {"rot": (-26.0, 0.0, 0.0)},
            "thigh_R": {"rot": (-26.0, 0.0, 0.0)},
        }),
        (13, {
            "hips": {"loc": (0.0, 0.0, -0.032), "rot": (10.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (18.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-34.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (18.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-34.0, 0.0, 0.0)},
        }),
        (22, {"hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)}}),
    ])

    # 15. TRICK_RAWR (32 frames = puffs sturdy chest, tilts frill proud, squeaky bellow!)
    _build_clip(arm_obj, "trick_rawr", 32, [
        (1, {"hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)}}),
        (8, {
            "hips": {"loc": (0.0, 0.012, -0.016), "rot": (10.0, 0.0, 0.0)},
            "head": {"rot": (14.0, 0.0, 0.0)},
            "jaw": {"rot": (6.0, 0.0, 0.0)},
        }),
        (16, {
            "hips": {"loc": (0.0, -0.016, 0.022), "rot": (-16.0, 0.0, 0.0)},
            "chest": {"rot": (-10.0, 0.0, 0.0)},
            "neck": {"rot": (-14.0, 0.0, 0.0)},
            "head": {"rot": (-18.0, 0.0, 0.0)},
            "jaw": {"rot": (38.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (24.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (24.0, 0.0, 0.0)},
            "tail_01": {"rot": (18.0, 0.0, 12.0)},
        }),
        (24, {
            "hips": {"loc": (0.0, -0.010, 0.014), "rot": (-12.0, 0.0, 0.0)},
            "head": {"rot": (-12.0, 6.0, 6.0)},
            "jaw": {"rot": (32.0, 0.0, 0.0)},
            "tail_01": {"rot": (16.0, 0.0, -12.0)},
        }),
        (32, {
            "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
            "head": {"rot": (0.0, 0.0, 0.0)},
            "jaw": {"rot": (0.0, 0.0, 0.0)},
        }),
    ])

    # 16. TRICK_SPIN (27 frames = joyful 360° quadruped spin!)
    _build_clip(arm_obj, "trick_spin", 27, [
        (1, {"hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)}, "tail_01": {"rot": (10.0, 0.0, 16.0)}}),
        (7, {"hips": {"loc": (0.0, 0.0, 0.026), "rot": (0.0, 0.0, 90.0)}, "head": {"rot": (0.0, 0.0, 14.0)}}),
        (14, {"hips": {"loc": (0.0, 0.0, 0.036), "rot": (0.0, 0.0, 180.0)}, "jaw": {"rot": (18.0, 0.0, 0.0)}}),
        (21, {"hips": {"loc": (0.0, 0.0, 0.022), "rot": (0.0, 0.0, 270.0)}, "head": {"rot": (0.0, 0.0, 10.0)}}),
        (27, {"hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 360.0)}, "head": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)}}),
    ])

    # 17. TRICK_HIGHFIVE (29 frames = sits back slightly & waves chunky front-right paw high!)
    _build_clip(arm_obj, "trick_highfive", 29, [
        (1, {"hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)}}),
        (10, {
            "hips": {"loc": (0.0, 0.014, 0.008), "rot": (-14.0, 0.0, 6.0)},
            "chest": {"rot": (-10.0, 0.0, 4.0)},
            "head": {"rot": (-10.0, -8.0, -8.0)},
            "jaw": {"rot": (18.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (72.0, 0.0, -14.0)},
            "front_lower_R": {"rot": (-24.0, 0.0, 0.0)},
            "tail_01": {"rot": (10.0, 0.0, 14.0)},
        }),
        (18, {
            "hips": {"loc": (0.0, 0.014, 0.010), "rot": (-16.0, 0.0, 8.0)},
            "head": {"rot": (-12.0, -10.0, -10.0)},
            "jaw": {"rot": (22.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (82.0, 0.0, -8.0)},
            "front_lower_R": {"rot": (-16.0, 0.0, 0.0)},
            "tail_01": {"rot": (12.0, 0.0, -14.0)},
        }),
        (29, {
            "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
            "head": {"rot": (0.0, 0.0, 0.0)},
            "jaw": {"rot": (0.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
        }),
    ])

    # 18. CURIOUS_TILT (32 frames = adorable big-frill puppy head tilt left -> blink -> right!)
    _build_clip(arm_obj, "curious_tilt", 32, [
        (1, {"head": {"rot": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)}}),
        (10, {
            "neck": {"rot": (-4.0, 10.0, 8.0)},
            "head": {"rot": (-4.0, 18.0, 18.0)},
            "tail_01": {"rot": (8.0, 0.0, 14.0)},
        }),
        (15, {
            "eyelid_L": {"rot": (58.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (58.0, 0.0, 0.0)},
        }),
        (18, {
            "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
        }),
        (24, {
            "neck": {"rot": (-4.0, -10.0, -8.0)},
            "head": {"rot": (-4.0, -18.0, -18.0)},
            "tail_01": {"rot": (8.0, 0.0, -14.0)},
        }),
        (32, {"head": {"rot": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)}, "tail_01": {"rot": (0.0, 0.0, 0.0)}}),
    ])

    # 19. YAWN_STRETCH (46 frames = classic puppy front-bow stretch & big sleepy yawn!)
    _build_clip(arm_obj, "yawn_stretch", 46, [
        (1, {"hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)}}),
        (14, {
            "hips": {"loc": (0.0, 0.015, -0.018), "rot": (18.0, 0.0, 0.0)},
            "spine": {"rot": (-14.0, 0.0, 0.0)},
            "neck": {"rot": (-16.0, 0.0, 0.0)},
            "head": {"rot": (-18.0, 0.0, 0.0)},
            "jaw": {"rot": (38.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (58.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (58.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (44.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-22.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (44.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-22.0, 0.0, 0.0)},
            "tail_01": {"rot": (24.0, 0.0, 0.0)},
        }),
        (30, {
            "hips": {"loc": (0.0, 0.015, -0.016), "rot": (16.0, 0.0, 0.0)},
            "spine": {"rot": (-12.0, 0.0, 0.0)},
            "neck": {"rot": (-14.0, 0.0, 0.0)},
            "head": {"rot": (-16.0, 0.0, 0.0)},
            "jaw": {"rot": (34.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (62.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (62.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (42.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-22.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (42.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-22.0, 0.0, 0.0)},
            "tail_01": {"rot": (22.0, 0.0, 0.0)},
        }),
        (46, {
            "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
            "spine": {"rot": (0.0, 0.0, 0.0)},
            "neck": {"rot": (0.0, 0.0, 0.0)},
            "head": {"rot": (0.0, 0.0, 0.0)},
            "jaw": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (0.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
            "tail_01": {"rot": (0.0, 0.0, 0.0)},
        }),
    ])

    # 20. HAPPY_DANCE (36 frames = bouncy left-right stomp & frill shimmy!)
    _build_clip(arm_obj, "happy_dance", 36, [
        (1, {"hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)}}),
        (9, {
            "hips": {"loc": (0.0, 0.0, 0.016), "rot": (0.0, 10.0, 10.0)},
            "head": {"rot": (-6.0, -12.0, -12.0)},
            "jaw": {"rot": (16.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (34.0, 0.0, 0.0)},
            "front_lower_L": {"rot": (-38.0, 0.0, 0.0)},
            "tail_01": {"rot": (14.0, 0.0, 22.0)},
        }),
        (18, {
            "hips": {"loc": (0.0, 0.0, -0.008), "rot": (0.0, 0.0, 0.0)},
            "head": {"rot": (4.0, 0.0, 0.0)},
        }),
        (27, {
            "hips": {"loc": (0.0, 0.0, 0.016), "rot": (0.0, -10.0, -10.0)},
            "head": {"rot": (-6.0, 12.0, 12.0)},
            "jaw": {"rot": (18.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (34.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-38.0, 0.0, 0.0)},
            "tail_01": {"rot": (14.0, 0.0, -22.0)},
        }),
        (36, {
            "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
            "head": {"rot": (0.0, 0.0, 0.0)},
            "jaw": {"rot": (0.0, 0.0, 0.0)},
        }),
    ])

    # 21. SHY_PEEK (38 frames = hides bashfully behind lowered frill shield -> joyful pop-out!)
    _build_clip(arm_obj, "shy_peek", 38, [
        (1, {"hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)}}),
        (11, {
            "hips": {"loc": (0.0, 0.012, -0.024), "rot": (10.0, 0.0, 0.0)},
            "neck": {"rot": (24.0, 0.0, 0.0)},
            "head": {"rot": (30.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (50.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (50.0, 0.0, 0.0)},
        }),
        (20, {
            "hips": {"loc": (0.0, 0.012, -0.022), "rot": (8.0, 0.0, 0.0)},
            "neck": {"rot": (22.0, 10.0, 8.0)},
            "head": {"rot": (22.0, 12.0, 10.0)},
            "eyelid_L": {"rot": (12.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (12.0, 0.0, 0.0)},
        }),
        (29, {
            "hips": {"loc": (0.0, 0.0, 0.026), "rot": (-10.0, 0.0, 0.0)},
            "neck": {"rot": (-10.0, 0.0, 0.0)},
            "head": {"rot": (-12.0, 0.0, 0.0)},
            "jaw": {"rot": (22.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
            "tail_01": {"rot": (16.0, 0.0, 18.0)},
        }),
        (38, {
            "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
            "neck": {"rot": (0.0, 0.0, 0.0)},
            "head": {"rot": (0.0, 0.0, 0.0)},
            "jaw": {"rot": (0.0, 0.0, 0.0)},
            "tail_01": {"rot": (0.0, 0.0, 0.0)},
        }),
    ])

    # ==========================================================================
    # TRICERATOPS-EXCLUSIVE SIGNATURE CLIPS (+3 -> 24 Clips Total!)
    # ==========================================================================

    # 22. SPAR_PAW (26 frames loop = lowers armored frill & horns, scrapes front right foot on floor!)
    _build_clip(arm_obj, "spar_paw", 26, [
        (1, {
            "hips": {"loc": (0.0, 0.0, -0.018), "rot": (10.0, 0.0, 0.0)},
            "chest": {"rot": (8.0, 0.0, 0.0)},
            "neck": {"rot": (18.0, 0.0, 0.0)},
            "head": {"rot": (22.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (12.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-18.0, 0.0, 0.0)},
            "tail_01": {"rot": (18.0, 0.0, -14.0)},
            "tail_02": {"rot": (14.0, 0.0, -18.0)},
        }),
        (7, {
            "hips": {"loc": (0.0, 0.0, -0.020), "rot": (12.0, 0.0, 4.0)},
            "chest": {"rot": (10.0, 0.0, 0.0)},
            "neck": {"rot": (20.0, 0.0, 0.0)},
            "head": {"rot": (26.0, 0.0, 4.0)},
            "front_upper_R": {"rot": (44.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-34.0, 0.0, 0.0)},
            "tail_01": {"rot": (22.0, 0.0, 14.0)},
            "tail_02": {"rot": (18.0, 0.0, 18.0)},
        }),
        (13, {
            "hips": {"loc": (0.0, 0.0, -0.018), "rot": (10.0, 0.0, -3.0)},
            "chest": {"rot": (8.0, 0.0, 0.0)},
            "neck": {"rot": (18.0, 0.0, 0.0)},
            "head": {"rot": (22.0, 0.0, -3.0)},
            "front_upper_R": {"rot": (-18.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-12.0, 0.0, 0.0)},
            "tail_01": {"rot": (18.0, 0.0, -16.0)},
            "tail_02": {"rot": (14.0, 0.0, -20.0)},
        }),
        (19, {
            "hips": {"loc": (0.0, 0.0, -0.020), "rot": (12.0, 0.0, 4.0)},
            "chest": {"rot": (10.0, 0.0, 0.0)},
            "neck": {"rot": (20.0, 0.0, 0.0)},
            "head": {"rot": (26.0, 0.0, 4.0)},
            "front_upper_R": {"rot": (42.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-32.0, 0.0, 0.0)},
            "tail_01": {"rot": (22.0, 0.0, 16.0)},
            "tail_02": {"rot": (18.0, 0.0, 20.0)},
        }),
        (26, {
            "hips": {"loc": (0.0, 0.0, -0.018), "rot": (10.0, 0.0, 0.0)},
            "chest": {"rot": (8.0, 0.0, 0.0)},
            "neck": {"rot": (18.0, 0.0, 0.0)},
            "head": {"rot": (22.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (12.0, 0.0, 0.0)},
            "front_lower_R": {"rot": (-18.0, 0.0, 0.0)},
            "tail_01": {"rot": (18.0, 0.0, -14.0)},
            "tail_02": {"rot": (14.0, 0.0, -18.0)},
        }),
    ])

    # 23. SPAR_BOOP (26 frames = adorable head-dip forward BOOP -> comic bouncy recoil & grin!)
    _build_clip(arm_obj, "spar_boop", 26, [
        (1, {
            "hips": {"loc": (0.0, 0.0, -0.016), "rot": (10.0, 0.0, 0.0)},
            "neck": {"rot": (18.0, 0.0, 0.0)},
            "head": {"rot": (24.0, 0.0, 0.0)},
        }),
        (7, {
            "hips": {"loc": (0.0, -0.042, -0.008), "rot": (12.0, 0.0, 0.0)},
            "spine": {"rot": (8.0, 0.0, 0.0)},
            "neck": {"rot": (20.0, 0.0, 0.0)},
            "head": {"rot": (26.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (45.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (45.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (-16.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (-16.0, 0.0, 0.0)},
        }),
        (14, {
            "hips": {"loc": (0.0, 0.042, 0.036), "rot": (-16.0, 0.0, 0.0)},
            "chest": {"rot": (-12.0, 0.0, 0.0)},
            "neck": {"rot": (-12.0, 0.0, 0.0)},
            "head": {"rot": (-18.0, 0.0, 8.0)},
            "jaw": {"rot": (24.0, 0.0, 0.0)},
            "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
            "front_upper_L": {"rot": (34.0, 0.0, 0.0)},
            "front_upper_R": {"rot": (34.0, 0.0, 0.0)},
            "tail_01": {"rot": (22.0, 0.0, 18.0)},
        }),
        (20, {
            "hips": {"loc": (0.0, 0.014, -0.010), "rot": (4.0, 0.0, 0.0)},
            "head": {"rot": (-4.0, 0.0, -8.0)},
            "jaw": {"rot": (10.0, 0.0, 0.0)},
            "tail_01": {"rot": (12.0, 0.0, -16.0)},
        }),
        (26, {
            "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
            "head": {"rot": (0.0, 0.0, 0.0)},
            "jaw": {"rot": (0.0, 0.0, 0.0)},
            "tail_01": {"rot": (0.0, 0.0, 0.0)},
        }),
    ])

    # 24. FRILL_GROOM (36 frames loop = blissful frill-tilt & horn-base lean into player's hand!)
    _build_clip(arm_obj, "frill_groom", 36, [
        (1, {
            "hips": {"loc": (0.0, 0.0, -0.012), "rot": (4.0, 0.0, -4.0)},
            "neck": {"rot": (-8.0, 10.0, -12.0)},
            "head": {"rot": (-12.0, 14.0, -18.0)},
            "eyelid_L": {"rot": (64.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (64.0, 0.0, 0.0)},
            "tail_01": {"rot": (10.0, 0.0, -16.0)},
            "tail_02": {"rot": (10.0, 0.0, -18.0)},
        }),
        (18, {
            "hips": {"loc": (0.0, 0.0, -0.008), "rot": (2.0, 0.0, 4.0)},
            "neck": {"rot": (-10.0, -10.0, 12.0)},
            "head": {"rot": (-14.0, -14.0, 18.0)},
            "eyelid_L": {"rot": (64.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (64.0, 0.0, 0.0)},
            "tail_01": {"rot": (12.0, 0.0, 16.0)},
            "tail_02": {"rot": (12.0, 0.0, 18.0)},
        }),
        (36, {
            "hips": {"loc": (0.0, 0.0, -0.012), "rot": (4.0, 0.0, -4.0)},
            "neck": {"rot": (-8.0, 10.0, -12.0)},
            "head": {"rot": (-12.0, 14.0, -18.0)},
            "eyelid_L": {"rot": (64.0, 0.0, 0.0)},
            "eyelid_R": {"rot": (64.0, 0.0, 0.0)},
            "tail_01": {"rot": (10.0, 0.0, -16.0)},
            "tail_02": {"rot": (10.0, 0.0, -18.0)},
        }),
    ])
