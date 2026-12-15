"""
Studio-Grade 31-Bone Long-Neck Quadruped Sauropod Armature & 30-Clip NLA Animation Contract
for Stylized Pixar Sky Periwinkle Baby Brachiosaurus (brachio_baby).
Compliant with docs/ASSET_PIPELINE.md and .agents/skills/studio-3d-asset-workflow/SKILL.md
(Three.js WebXR + Meta Quest 3 + Godot 4 OpenXR compatible).

Bone roll & space conventions:
- Horizontal -Y-facing axial bones (hips, spine, chest, head, jaw, eye-aligned eyelid_L/R) use
  align_up=(0, 0, -1) so:
    * `jaw` rotX > 0 (+18..+40 deg) opens the lower jaw cleanly DOWNWARD!
    * `eyelid_L/R` rotX > 0 (+80..+86 deg) closes upper eyelid hoods DOWNWARD along EYE_LOOK_L/R!
    * `head` rotX > 0 bows DOWNWARD, rotX < 0 tilts UPWARD!
- Vertical +Z-rising neck chain (neck, neck_02, neck_03) uses align_up=(0, -1, 0) so local +X
  aligns with world +X -> +rotX bends the long neck FORWARD/DOWNWARD (toward -Y), and -rotX
  arches/stretches it UPWARD!
- Front & hind legs use align_up=(0, -1, 0) so +rotX swings forward and -rotX swings backward.
- World-space root/hip translations are ALWAYS converted to bone-local space via
  `pb.bone.matrix_local.to_3x3().inverted() @ Vector(world_loc)`.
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
    # Dedicated Baby Brachiosaurus long-neck & gentle-giant clips (+5 -> 30 total!):
    "neck_stretch",
    "neck_hug",
    "ring_catch",
    "stomp_dance",
    "table_peek",
    "band_jam",
    # Dedicated Playdate Joy Pack social clips:
    "buddy_boop",
    "buddy_cheer",
    "parade_march",
    "photo_pose",
    "startle_giggle",
    "cuddle_nuzzle",
    "pass_toss",
    # Living Room Block Tower sweeping long-neck bash clip:
    "tower_bash",
)

# Shared eye & eyelid centers/gaze vectors (imported by build_brachio_baby.py for exact concentric rig!)
# Option A (Pixar Cozy): tucked snugly inside head contour at z=0.4115 so full round centered pupils beam warmly forward!
EYE_CENTER_L = Vector((0.0285, -0.132, 0.4115))
EYE_CENTER_R = Vector((-0.0285, -0.132, 0.4115))
EYE_LOOK_L = Vector((0.18, -0.983, 0.02)).normalized()
EYE_LOOK_R = Vector((-0.18, -0.983, 0.02)).normalized()


def build_armature():
    arm_data = bpy.data.armatures.new("brachio_baby_armature_data")
    arm_obj = bpy.data.objects.new("brachio_baby_armature", arm_data)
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

    # 31-bone graceful long-neck quadruped sauropod hierarchy (<= 32 Quest 3 GPU skinning budget!)
    add_bone("root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.05))
    add_bone("hips", (0.0, 0.068, 0.138), (0.0, 0.015, 0.150), parent="root", align_up=(0.0, 0.0, -1.0))
    add_bone("spine", (0.0, 0.015, 0.150), (0.0, -0.038, 0.160), parent="hips", connect=True, align_up=(0.0, 0.0, -1.0))
    add_bone("chest", (0.0, -0.038, 0.160), (0.0, -0.082, 0.180), parent="spine", connect=True, align_up=(0.0, 0.0, -1.0))

    # 3-segment graceful curving baby long neck (+rotX bends forward/down, -rotX stretches up!)
    add_bone("neck", (0.0, -0.082, 0.180), (0.0, -0.098, 0.252), parent="chest", connect=True, align_up=(0.0, -1.0, 0.0))
    add_bone("neck_02", (0.0, -0.098, 0.252), (0.0, -0.095, 0.320), parent="neck", connect=True, align_up=(0.0, -1.0, 0.0))
    add_bone("neck_03", (0.0, -0.095, 0.320), (0.0, -0.090, 0.380), parent="neck_02", connect=True, align_up=(0.0, -1.0, 0.0))

    # Expressive Pixar head + dome crest (+rotX bows downward!)
    add_bone("head", (0.0, -0.090, 0.380), (0.0, -0.174, 0.382), parent="neck_03", connect=True, align_up=(0.0, 0.0, -1.0))

    # Articulated smiling lower jaw & eye-aligned soulful eyes/eyelids (+rotX ALWAYS moves DOWNWARD!)
    add_bone("jaw", (0.0, -0.122, 0.362), (0.0, -0.174, 0.356), parent="head", align_up=(0.0, 0.0, -1.0))
    add_bone("eye_L", EYE_CENTER_L, EYE_CENTER_L + EYE_LOOK_L * 0.022, parent="head")
    add_bone("eye_R", EYE_CENTER_R, EYE_CENTER_R + EYE_LOOK_R * 0.022, parent="head")
    add_bone("eyelid_L", EYE_CENTER_L, EYE_CENTER_L + EYE_LOOK_L * 0.022, parent="head", align_up=(0.0, 0.0, -1.0))
    add_bone("eyelid_R", EYE_CENTER_R, EYE_CENTER_R + EYE_LOOK_R * 0.022, parent="head", align_up=(0.0, 0.0, -1.0))

    # Mandatory attachment sockets (tuned for crisp Hat-on-Crown, Scarf/Cape on Lower Neck & Fetch Ball!)
    add_bone("socket_mouth", (0.0, -0.188, 0.366), (0.0, -0.216, 0.366), parent="head")
    add_bone("socket_hat", (0.0, -0.108, 0.456), (0.0, -0.108, 0.486), parent="head")
    add_bone("socket_neck", (0.0, -0.094, 0.228), (0.0, -0.126, 0.228), parent="neck")

    # Sturdy chunky front legs (slightly taller Brachiosaurus shoulders!)
    for side, s in [("L", 1.0), ("R", -1.0)]:
        add_bone(
            f"front_upper_{side}",
            (s * 0.056, -0.068, 0.140),
            (s * 0.058, -0.064, 0.074),
            parent="chest",
            align_up=(0.0, -1.0, 0.0),
        )
        add_bone(
            f"front_lower_{side}",
            (s * 0.058, -0.064, 0.074),
            (s * 0.056, -0.070, 0.022),
            parent=f"front_upper_{side}",
            connect=True,
            align_up=(0.0, -1.0, 0.0),
        )
        add_bone(
            f"front_foot_{side}",
            (s * 0.056, -0.070, 0.022),
            (s * 0.056, -0.100, 0.008),
            parent=f"front_lower_{side}",
            connect=True,
            align_up=(0.0, 0.0, -1.0),
        )

    # Sturdy hind legs (preserving mandatory foot_L / foot_R names!)
    for side, s in [("L", 1.0), ("R", -1.0)]:
        add_bone(
            f"thigh_{side}",
            (s * 0.056, 0.068, 0.132),
            (s * 0.058, 0.062, 0.070),
            parent="hips",
            align_up=(0.0, -1.0, 0.0),
        )
        add_bone(
            f"shin_{side}",
            (s * 0.058, 0.062, 0.070),
            (s * 0.056, 0.072, 0.022),
            parent=f"thigh_{side}",
            connect=True,
            align_up=(0.0, -1.0, 0.0),
        )
        add_bone(
            f"foot_{side}",
            (s * 0.056, 0.072, 0.022),
            (s * 0.056, 0.042, 0.008),
            parent=f"shin_{side}",
            connect=True,
            align_up=(0.0, 0.0, -1.0),
        )

    # Playful upturned tapering baby tail (3 segments)
    add_bone("tail_01", (0.0, 0.102, 0.128), (0.0, 0.168, 0.118), parent="hips", align_up=(0.0, 0.0, 1.0))
    add_bone("tail_02", (0.0, 0.168, 0.118), (0.0, 0.232, 0.126), parent="tail_01", connect=True, align_up=(0.0, 0.0, 1.0))
    add_bone("tail_03", (0.0, 0.232, 0.126), (0.0, 0.292, 0.156), parent="tail_02", connect=True, align_up=(0.0, 0.0, 1.0))

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def _reset_pose(arm_obj):
    for pb in arm_obj.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)


def _get_action_fcurves(action, slot):
    if hasattr(action, "layers") and action.layers:
        layer = action.layers[0]
        if layer.strips:
            strip = layer.strips[0]
            if slot is not None:
                cbag = strip.channelbag(slot)
                if cbag is not None:
                    return list(cbag.fcurves)
    if hasattr(action, "fcurves"):
        return list(action.fcurves)
    return []


def _polish_action_fcurves(action, slot, is_loop: bool = False):
    """Smooth Bezier handles with seamless cyclic wrap-around slope continuity on looping clips."""
    for fc in _get_action_fcurves(action, slot):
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

    # Synchronized facial morph NLA track merged into the exact same glTF clip name!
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


def build_all_brachio_animations(arm_obj, mesh_obj=None):
    bpy.context.scene.render.fps = 24
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"

    # 1. IDLE (72f loop = living gentle-giant breathing, subtle weight shift, lagged S-curve neck drift & asymmetric double-blink!)
    _idle_start = {
        "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
        "spine": {"rot": (0.0, 0.0, 0.0)},
        "chest": {"rot": (0.0, 0.0, 0.0)},
        "neck": {"rot": (0.0, 0.0, 0.0)},
        "neck_02": {"rot": (0.0, 0.0, 0.0)},
        "neck_03": {"rot": (0.0, 0.0, 0.0)},
        "head": {"rot": (0.0, 0.0, 0.0)},
        "tail_01": {"rot": (0.0, 0.0, -7.0)},
        "tail_02": {"rot": (0.0, 0.0, -11.0)},
        "tail_03": {"rot": (0.0, 0.0, -9.0)},
        "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
        "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
    }
    _build_clip(
        arm_obj,
        "idle",
        72,
        [
            (1, _idle_start),
            (18, {
                "hips": {"loc": (0.003, 0.0, 0.005), "rot": (-1.4, 1.2, 1.4)},
                "spine": {"rot": (-1.0, 0.0, 1.0)},
                "chest": {"rot": (-2.0, -1.0, 1.8)},
                "neck": {"rot": (-3.0, 2.5, 2.5)},
                "neck_02": {"rot": (1.5, 3.0, 3.0)},
                "neck_03": {"rot": (2.5, 2.0, 2.0)},
                "head": {"rot": (-2.0, 3.5, 3.5)},
                "tail_01": {"rot": (2.0, 0.0, 9.0)},
                "tail_02": {"rot": (2.5, 0.0, 13.0)},
                "tail_03": {"rot": (2.0, 0.0, 11.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
            }),
            (24, {
                # Lagged head & tail tip follow-through!
                "neck_03": {"rot": (3.0, 2.5, 3.0)},
                "head": {"rot": (-2.5, 5.0, 4.5)},
                "tail_02": {"rot": (3.0, 0.0, 15.0)},
                "tail_03": {"rot": (2.5, 0.0, 14.0)},
            }),
            (36, {
                "hips": {"loc": (0.0, 0.0, 0.001), "rot": (0.6, 0.0, 0.0)},
                "chest": {"rot": (0.8, 0.0, 0.0)},
                "neck": {"rot": (1.6, 0.0, -1.0)},
                "neck_02": {"rot": (-1.0, -1.0, -1.5)},
                "neck_03": {"rot": (-1.2, -1.5, -1.5)},
                "head": {"rot": (-0.8, -1.0, -1.8)},
                "tail_01": {"rot": (-1.0, 0.0, -5.0)},
                "tail_02": {"rot": (-1.0, 0.0, -7.0)},
                "tail_03": {"rot": (0.0, 0.0, -6.0)},
            }),
            # Natural crisp happy blink #1
            (40, {"eyelid_L": {"rot": (0.0, 0.0, 0.0)}, "eyelid_R": {"rot": (0.0, 0.0, 0.0)}}),
            (43, {"eyelid_L": {"rot": (88.0, 0.0, 0.0)}, "eyelid_R": {"rot": (88.0, 0.0, 0.0)}}),
            (46, {"eyelid_L": {"rot": (0.0, 0.0, 0.0)}, "eyelid_R": {"rot": (0.0, 0.0, 0.0)}}),
            # Subtle happy double-blink flutter!
            (49, {"eyelid_L": {"rot": (80.0, 0.0, 0.0)}, "eyelid_R": {"rot": (80.0, 0.0, 0.0)}}),
            (52, {"eyelid_L": {"rot": (0.0, 0.0, 0.0)}, "eyelid_R": {"rot": (0.0, 0.0, 0.0)}}),
            (54, {
                "hips": {"loc": (-0.003, 0.0, 0.004), "rot": (-1.0, -1.2, -1.4)},
                "spine": {"rot": (-0.8, 0.0, -1.0)},
                "chest": {"rot": (-1.5, 1.0, -1.8)},
                "neck": {"rot": (-2.0, -2.5, -2.5)},
                "neck_02": {"rot": (1.2, -3.0, -3.0)},
                "neck_03": {"rot": (1.8, -2.5, -2.0)},
                "head": {"rot": (-1.5, -4.0, -3.5)},
                "tail_01": {"rot": (1.5, 0.0, -10.0)},
                "tail_02": {"rot": (2.0, 0.0, -14.0)},
                "tail_03": {"rot": (1.5, 0.0, -12.0)},
            }),
            (72, _idle_start),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.68}),
            (24, {"happy_smile": 0.84}),
            (54, {"happy_smile": 0.74}),
            (72, {"happy_smile": 0.68}),
        ],
    )

    # 2. WALK (28f loop = weighty 4-beat quadruped sauropod stroll with knee/elbow/ankle bend & zero floor-dip!)
    _walk_start = {
        "hips": {"loc": (0.005, 0.0, 0.011), "rot": (1.0, 2.8, 3.2)},
        "spine": {"rot": (0.0, 0.0, -2.5)},
        "chest": {"rot": (-1.0, -2.8, -3.2)},
        "neck": {"rot": (5.5, 0.0, -2.5)},
        "neck_02": {"rot": (-3.5, 0.0, 2.2)},
        "neck_03": {"rot": (-1.5, 0.0, 1.5)},
        "head": {"rot": (-2.5, 1.5, 2.0)},
        # Front L reaching forward to plant, Front R pushing off behind!
        "front_upper_L": {"rot": (18.0, 0.0, 0.0)},
        "front_lower_L": {"rot": (-8.0, 0.0, 0.0)},
        "front_foot_L": {"rot": (-6.0, 0.0, 0.0)},
        "front_upper_R": {"rot": (-15.0, 0.0, 0.0)},
        "front_lower_R": {"rot": (-10.0, 0.0, 0.0)},
        "front_foot_R": {"rot": (6.0, 0.0, 0.0)},
        # Diagonal hind gait: Hind L pushing off, Hind R reaching forward!
        "thigh_L": {"rot": (-15.0, 0.0, 0.0)},
        "shin_L": {"rot": (8.0, 0.0, 0.0)},
        "foot_L": {"rot": (4.0, 0.0, 0.0)},
        "thigh_R": {"rot": (17.0, 0.0, 0.0)},
        "shin_R": {"rot": (-10.0, 0.0, 0.0)},
        "foot_R": {"rot": (-6.0, 0.0, 0.0)},
        "tail_01": {"rot": (0.0, 0.0, -10.0)},
        "tail_02": {"rot": (1.0, 0.0, -13.0)},
        "tail_03": {"rot": (1.0, 0.0, -10.0)},
    }
    _build_clip(
        arm_obj,
        "walk",
        28,
        [
            (1, _walk_start),
            (5, {
                # Weight-absorption squash right after diagonal footstrike!
                "hips": {"loc": (0.004, 0.0, 0.008), "rot": (1.8, 2.0, 1.8)},
                "neck": {"rot": (7.5, 0.0, -1.5)},
                "neck_02": {"rot": (-4.5, 0.0, 1.5)},
                "head": {"rot": (-3.5, 1.0, 1.5)},
            }),
            (8, {
                # Passing high-point: swinging legs fold cleanly at elbow/knee with lifted toes!
                "hips": {"loc": (0.0, 0.0, 0.015), "rot": (-1.5, 0.0, 0.0)},
                "spine": {"rot": (-1.0, 0.0, 0.0)},
                "chest": {"rot": (-1.5, 0.0, 0.0)},
                "neck": {"rot": (-2.5, 0.0, 0.0)},
                "neck_02": {"rot": (2.5, 0.0, 0.0)},
                "neck_03": {"rot": (1.5, 0.0, 0.0)},
                "head": {"rot": (1.5, 0.0, 0.0)},
                "front_upper_L": {"rot": (4.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-4.0, 0.0, 0.0)},
                "front_foot_L": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (12.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-30.0, 0.0, 0.0)},
                "front_foot_R": {"rot": (12.0, 0.0, 0.0)},
                "thigh_L": {"rot": (12.0, 0.0, 0.0)},
                "shin_L": {"rot": (-26.0, 0.0, 0.0)},
                "foot_L": {"rot": (10.0, 0.0, 0.0)},
                "thigh_R": {"rot": (3.0, 0.0, 0.0)},
                "shin_R": {"rot": (-4.0, 0.0, 0.0)},
                "foot_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (3.0, 0.0, 1.0)},
                "tail_02": {"rot": (3.0, 0.0, 3.0)},
                "tail_03": {"rot": (2.0, 0.0, 4.0)},
            }),
            (15, {
                "hips": {"loc": (-0.005, 0.0, 0.011), "rot": (1.0, -2.8, -3.2)},
                "spine": {"rot": (0.0, 0.0, 2.5)},
                "chest": {"rot": (-1.0, 2.8, 3.2)},
                "neck": {"rot": (5.5, 0.0, 2.5)},
                "neck_02": {"rot": (-3.5, 0.0, -2.2)},
                "neck_03": {"rot": (-1.5, 0.0, -1.5)},
                "head": {"rot": (-2.5, -1.5, -2.0)},
                "front_upper_L": {"rot": (-15.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-10.0, 0.0, 0.0)},
                "front_foot_L": {"rot": (6.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (18.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-8.0, 0.0, 0.0)},
                "front_foot_R": {"rot": (-6.0, 0.0, 0.0)},
                "thigh_L": {"rot": (17.0, 0.0, 0.0)},
                "shin_L": {"rot": (-10.0, 0.0, 0.0)},
                "foot_L": {"rot": (-6.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-15.0, 0.0, 0.0)},
                "shin_R": {"rot": (8.0, 0.0, 0.0)},
                "foot_R": {"rot": (4.0, 0.0, 0.0)},
                "tail_01": {"rot": (0.0, 0.0, 10.0)},
                "tail_02": {"rot": (1.0, 0.0, 13.0)},
                "tail_03": {"rot": (1.0, 0.0, 10.0)},
            }),
            (19, {
                "hips": {"loc": (-0.004, 0.0, 0.008), "rot": (1.8, -2.0, -1.8)},
                "neck": {"rot": (7.5, 0.0, 1.5)},
                "neck_02": {"rot": (-4.5, 0.0, -1.5)},
                "head": {"rot": (-3.5, -1.0, -1.5)},
            }),
            (22, {
                "hips": {"loc": (0.0, 0.0, 0.015), "rot": (-1.5, 0.0, 0.0)},
                "spine": {"rot": (-1.0, 0.0, 0.0)},
                "chest": {"rot": (-1.5, 0.0, 0.0)},
                "neck": {"rot": (-2.5, 0.0, 0.0)},
                "neck_02": {"rot": (2.5, 0.0, 0.0)},
                "neck_03": {"rot": (1.5, 0.0, 0.0)},
                "head": {"rot": (1.5, 0.0, 0.0)},
                "front_upper_L": {"rot": (12.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-30.0, 0.0, 0.0)},
                "front_foot_L": {"rot": (12.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (4.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-4.0, 0.0, 0.0)},
                "front_foot_R": {"rot": (0.0, 0.0, 0.0)},
                "thigh_L": {"rot": (3.0, 0.0, 0.0)},
                "shin_L": {"rot": (-4.0, 0.0, 0.0)},
                "foot_L": {"rot": (0.0, 0.0, 0.0)},
                "thigh_R": {"rot": (12.0, 0.0, 0.0)},
                "shin_R": {"rot": (-26.0, 0.0, 0.0)},
                "foot_R": {"rot": (10.0, 0.0, 0.0)},
                "tail_01": {"rot": (3.0, 0.0, -1.0)},
                "tail_02": {"rot": (3.0, 0.0, -3.0)},
                "tail_03": {"rot": (2.0, 0.0, -4.0)},
            }),
            (28, _walk_start),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.35}), (15, {"happy_smile": 0.45}), (28, {"happy_smile": 0.35})],
    )

    # 3. RUN (18f loop = joyful bouncy baby sauropod gallop-trot with crisp knee tuck, ankle snap & zero floor-dip!)
    _run_start = {
        "hips": {"loc": (0.004, 0.0, 0.017), "rot": (4.0, 2.0, 2.5)},
        "spine": {"rot": (2.5, 0.0, -2.0)},
        "chest": {"rot": (3.5, -2.0, -2.5)},
        "neck": {"rot": (12.0, 0.0, -1.5)},
        "neck_02": {"rot": (-7.0, 0.0, 1.5)},
        "neck_03": {"rot": (-3.0, 0.0, 1.0)},
        "head": {"rot": (-6.0, 0.0, 1.5)},
        "front_upper_L": {"rot": (24.0, 0.0, 0.0)},
        "front_lower_L": {"rot": (-14.0, 0.0, 0.0)},
        "front_foot_L": {"rot": (-6.0, 0.0, 0.0)},
        "front_upper_R": {"rot": (-16.0, 0.0, 0.0)},
        "front_lower_R": {"rot": (-10.0, 0.0, 0.0)},
        "front_foot_R": {"rot": (8.0, 0.0, 0.0)},
        "thigh_L": {"rot": (-16.0, 0.0, 0.0)},
        "shin_L": {"rot": (-6.0, 0.0, 0.0)},
        "foot_L": {"rot": (6.0, 0.0, 0.0)},
        "thigh_R": {"rot": (24.0, 0.0, 0.0)},
        "shin_R": {"rot": (-14.0, 0.0, 0.0)},
        "foot_R": {"rot": (-6.0, 0.0, 0.0)},
        "tail_01": {"rot": (5.0, 0.0, -12.0)},
        "tail_02": {"rot": (5.0, 0.0, -16.0)},
        "tail_03": {"rot": (4.0, 0.0, -14.0)},
    }
    _build_clip(
        arm_obj,
        "run",
        18,
        [
            (1, _run_start),
            (6, {
                "hips": {"loc": (0.0, 0.0, 0.030), "rot": (-3.0, 0.0, 0.0)},
                "spine": {"rot": (-2.0, 0.0, 0.0)},
                "chest": {"rot": (-2.0, 0.0, 0.0)},
                "neck": {"rot": (2.0, 0.0, 0.0)},
                "neck_02": {"rot": (-2.0, 0.0, 0.0)},
                "neck_03": {"rot": (-1.0, 0.0, 0.0)},
                "head": {"rot": (-2.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (8.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-10.0, 0.0, 0.0)},
                "front_foot_L": {"rot": (2.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (16.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-34.0, 0.0, 0.0)},
                "front_foot_R": {"rot": (14.0, 0.0, 0.0)},
                "thigh_L": {"rot": (16.0, 0.0, 0.0)},
                "shin_L": {"rot": (-30.0, 0.0, 0.0)},
                "foot_L": {"rot": (14.0, 0.0, 0.0)},
                "thigh_R": {"rot": (6.0, 0.0, 0.0)},
                "shin_R": {"rot": (-10.0, 0.0, 0.0)},
                "foot_R": {"rot": (2.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, 2.0)},
                "tail_02": {"rot": (8.0, 0.0, 4.0)},
                "tail_03": {"rot": (6.0, 0.0, 4.0)},
            }),
            (10, {
                "hips": {"loc": (-0.004, 0.0, 0.017), "rot": (4.0, -2.0, -2.5)},
                "spine": {"rot": (2.5, 0.0, 2.0)},
                "chest": {"rot": (3.5, 2.0, 2.5)},
                "neck": {"rot": (12.0, 0.0, 1.5)},
                "neck_02": {"rot": (-7.0, 0.0, -1.5)},
                "neck_03": {"rot": (-3.0, 0.0, -1.0)},
                "head": {"rot": (-6.0, 0.0, -1.5)},
                "front_upper_L": {"rot": (-16.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-10.0, 0.0, 0.0)},
                "front_foot_L": {"rot": (8.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (24.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-14.0, 0.0, 0.0)},
                "front_foot_R": {"rot": (-6.0, 0.0, 0.0)},
                "thigh_L": {"rot": (24.0, 0.0, 0.0)},
                "shin_L": {"rot": (-14.0, 0.0, 0.0)},
                "foot_L": {"rot": (-6.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-16.0, 0.0, 0.0)},
                "shin_R": {"rot": (-6.0, 0.0, 0.0)},
                "foot_R": {"rot": (6.0, 0.0, 0.0)},
                "tail_01": {"rot": (5.0, 0.0, 12.0)},
                "tail_02": {"rot": (5.0, 0.0, 16.0)},
                "tail_03": {"rot": (4.0, 0.0, 14.0)},
            }),
            (14, {
                "hips": {"loc": (0.0, 0.0, 0.030), "rot": (-3.0, 0.0, 0.0)},
                "spine": {"rot": (-2.0, 0.0, 0.0)},
                "chest": {"rot": (-2.0, 0.0, 0.0)},
                "neck": {"rot": (2.0, 0.0, 0.0)},
                "neck_02": {"rot": (-2.0, 0.0, 0.0)},
                "neck_03": {"rot": (-1.0, 0.0, 0.0)},
                "head": {"rot": (-2.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (16.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-34.0, 0.0, 0.0)},
                "front_foot_L": {"rot": (14.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (8.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-10.0, 0.0, 0.0)},
                "front_foot_R": {"rot": (2.0, 0.0, 0.0)},
                "thigh_L": {"rot": (6.0, 0.0, 0.0)},
                "shin_L": {"rot": (-10.0, 0.0, 0.0)},
                "foot_L": {"rot": (2.0, 0.0, 0.0)},
                "thigh_R": {"rot": (16.0, 0.0, 0.0)},
                "shin_R": {"rot": (-30.0, 0.0, 0.0)},
                "foot_R": {"rot": (14.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, -2.0)},
                "tail_02": {"rot": (8.0, 0.0, -4.0)},
                "tail_03": {"rot": (6.0, 0.0, -4.0)},
            }),
            (18, _run_start),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.65}), (9, {"happy_smile": 0.85}), (18, {"happy_smile": 0.65})],
    )

    # 4. HAPPY_HOP (26f = anticipation crouch -> tucked-knee joyful leap -> cushioned landing & neck-bob follow-through!)
    _build_clip(
        arm_obj,
        "happy_hop",
        26,
        [
            (1, {"hips": {"loc": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}}),
            (6, {
                "hips": {"loc": (0.0, 0.0, -0.006), "rot": (5.0, 0.0, 0.0)},
                "chest": {"rot": (4.0, 0.0, 0.0)},
                "neck": {"rot": (14.0, 0.0, 0.0)},
                "neck_02": {"rot": (10.0, 0.0, 0.0)},
                "neck_03": {"rot": (4.0, 0.0, 0.0)},
                "head": {"rot": (-14.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (14.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-18.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (14.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-18.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-12.0, 0.0, 0.0)},
                "shin_L": {"rot": (16.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-12.0, 0.0, 0.0)},
                "shin_R": {"rot": (16.0, 0.0, 0.0)},
            }),
            (12, {
                "hips": {"loc": (0.0, 0.0, 0.062), "rot": (-10.0, 0.0, 0.0)},
                "chest": {"rot": (-6.0, 0.0, 0.0)},
                "neck": {"rot": (-14.0, 0.0, 0.0)},
                "neck_02": {"rot": (-12.0, 0.0, 0.0)},
                "neck_03": {"rot": (-8.0, 0.0, 0.0)},
                "head": {"rot": (-12.0, 0.0, 6.0)},
                "jaw": {"rot": (24.0, 0.0, 0.0)},
                # Adorable tucked knees in mid-air (never stiff pegs!)
                "front_upper_L": {"rot": (36.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-44.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (36.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-44.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-28.0, 0.0, 0.0)},
                "shin_L": {"rot": (34.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-28.0, 0.0, 0.0)},
                "shin_R": {"rot": (34.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, 14.0)},
                "tail_02": {"rot": (14.0, 0.0, 18.0)},
                "tail_03": {"rot": (12.0, 0.0, 16.0)},
            }),
            (19, {
                "hips": {"loc": (0.0, 0.0, -0.005), "rot": (4.0, 0.0, 0.0)},
                "chest": {"rot": (4.0, 0.0, 0.0)},
                "neck": {"rot": (10.0, 0.0, 0.0)},
                "neck_02": {"rot": (8.0, 0.0, 0.0)},
                "head": {"rot": (-6.0, 0.0, -5.0)},
                "front_upper_L": {"rot": (10.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-12.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (10.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-12.0, 0.0, 0.0)},
                "jaw": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (4.0, 0.0, -14.0)},
                "tail_02": {"rot": (4.0, 0.0, -16.0)},
            }),
            (26, {"hips": {"loc": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}}),
        ],
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.3}), (12, {"happy_smile": 1.0}), (26, {"happy_smile": 0.3})],
    )

    # 5. HATCH_POP (40f = curled up inside sky-blue shell -> uncoils long neck tall -> curious blink!)
    _build_clip(
        arm_obj,
        "hatch_pop",
        40,
        [
            (1, {
                "hips": {"loc": (0.0, 0.0, -0.040), "rot": (16.0, 0.0, 0.0)},
                "neck": {"rot": (34.0, 0.0, 0.0)},
                "neck_02": {"rot": (28.0, 0.0, 0.0)},
                "neck_03": {"rot": (20.0, 0.0, 0.0)},
                "head": {"rot": (12.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (90.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (90.0, 0.0, 0.0)},
            }),
            (14, {
                "hips": {"loc": (0.0, 0.0, 0.042), "rot": (-10.0, 0.0, 0.0)},
                "neck": {"rot": (-12.0, 0.0, 0.0)},
                "neck_02": {"rot": (-10.0, 0.0, 0.0)},
                "neck_03": {"rot": (-8.0, 0.0, 0.0)},
                "head": {"rot": (-8.0, 0.0, 0.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, 14.0)},
            }),
            (26, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "neck": {"rot": (2.0, 5.0, 6.0)},
                "neck_02": {"rot": (-2.0, 5.0, 8.0)},
                "head": {"rot": (-4.0, 12.0, 8.0)},
                "jaw": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (4.0, 0.0, -12.0)},
            }),
            (40, {"hips": {"loc": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}}),
        ],
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"blink_crescent": 0.9}), (14, {"happy_smile": 0.95}), (40, {"happy_smile": 0.35})],
    )

    # 6. PET_PURR (32f loop = blissful closed crescent eyes & gentle leaning S-curve long-neck sway!)
    _build_clip(
        arm_obj,
        "pet_purr",
        32,
        [
            (1, {
                "hips": {"loc": (0.0, 0.0, -0.004), "rot": (2.0, 0.0, 0.0)},
                "neck": {"rot": (10.0, -5.0, -6.0)},
                "neck_02": {"rot": (6.0, -4.0, -8.0)},
                "neck_03": {"rot": (4.0, -4.0, -6.0)},
                "head": {"rot": (6.0, -8.0, -6.0)},
                "eyelid_L": {"rot": (90.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (90.0, 0.0, 0.0)},
                "tail_01": {"rot": (4.0, 0.0, 12.0)},
                "tail_02": {"rot": (4.0, 0.0, 16.0)},
            }),
            (16, {
                "hips": {"loc": (0.0, 0.0, 0.002), "rot": (-1.0, 0.0, 0.0)},
                "neck": {"rot": (14.0, 5.0, 6.0)},
                "neck_02": {"rot": (8.0, 4.0, 8.0)},
                "neck_03": {"rot": (4.0, 4.0, 6.0)},
                "head": {"rot": (8.0, 8.0, 6.0)},
                "eyelid_L": {"rot": (90.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (90.0, 0.0, 0.0)},
                "tail_01": {"rot": (6.0, 0.0, -12.0)},
                "tail_02": {"rot": (6.0, 0.0, -16.0)},
            }),
            (32, {
                "hips": {"loc": (0.0, 0.0, -0.004), "rot": (2.0, 0.0, 0.0)},
                "neck": {"rot": (10.0, -5.0, -6.0)},
                "neck_02": {"rot": (6.0, -4.0, -8.0)},
                "neck_03": {"rot": (4.0, -4.0, -6.0)},
                "head": {"rot": (6.0, -8.0, -6.0)},
                "eyelid_L": {"rot": (90.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (90.0, 0.0, 0.0)},
                "tail_01": {"rot": (4.0, 0.0, 12.0)},
                "tail_02": {"rot": (4.0, 0.0, 16.0)},
            }),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.9, "blink_crescent": 1.0}),
            (16, {"happy_smile": 1.0, "blink_crescent": 1.0}),
            (32, {"happy_smile": 0.9, "blink_crescent": 1.0}),
        ],
    )

    # 7. TICKLE_SQUIRM (20f loop = hilarious wiggly side-to-side giggle squirm with closed smiling eyes!)
    _build_clip(
        arm_obj,
        "tickle_squirm",
        20,
        [
            (1, {
                "hips": {"loc": (0.0, 0.0, 0.002), "rot": (-2.0, 5.0, 8.0)},
                "chest": {"rot": (-2.0, -6.0, -10.0)},
                "neck": {"rot": (-4.0, -8.0, -10.0)},
                "neck_02": {"rot": (-4.0, 10.0, 12.0)},
                "head": {"rot": (-6.0, 14.0, 10.0)},
                "jaw": {"rot": (16.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (90.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (90.0, 0.0, 0.0)},
                "tail_01": {"rot": (6.0, 0.0, -16.0)},
            }),
            (10, {
                "hips": {"loc": (0.0, 0.0, 0.006), "rot": (-3.0, -5.0, -8.0)},
                "chest": {"rot": (-2.0, 6.0, 10.0)},
                "neck": {"rot": (-4.0, 8.0, 10.0)},
                "neck_02": {"rot": (-4.0, -10.0, -12.0)},
                "head": {"rot": (-6.0, -14.0, -10.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (90.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (90.0, 0.0, 0.0)},
                "tail_01": {"rot": (6.0, 0.0, 16.0)},
            }),
            (20, {
                "hips": {"loc": (0.0, 0.0, 0.002), "rot": (-2.0, 5.0, 8.0)},
                "chest": {"rot": (-2.0, -6.0, -10.0)},
                "neck": {"rot": (-4.0, -8.0, -10.0)},
                "neck_02": {"rot": (-4.0, 10.0, 12.0)},
                "head": {"rot": (-6.0, 14.0, 10.0)},
                "jaw": {"rot": (16.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (90.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (90.0, 0.0, 0.0)},
                "tail_01": {"rot": (6.0, 0.0, -16.0)},
            }),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 1.0, "blink_crescent": 1.0}),
            (10, {"happy_smile": 1.0, "blink_crescent": 1.0}),
            (20, {"happy_smile": 1.0, "blink_crescent": 1.0}),
        ],
    )

    # 8. EAT_CHOMP (48f / 2.00s = graceful long-neck dip -> 3 synced bites at f8/f19/f31, wave-up gulp at f35 & blissful crescent-eye sway!)
    _build_clip(
        arm_obj,
        "eat_chomp",
        48,
        [
            (1, {"neck": {"rot": (0.0, 0.0, 0.0)}, "neck_02": {"rot": (0.0, 0.0, 0.0)}, "neck_03": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)}, "eyelid_L": {"rot": (0.0, 0.0, 0.0)}, "eyelid_R": {"rot": (0.0, 0.0, 0.0)}, "tail_01": {"rot": (0.0, 0.0, 0.0)}}),
            # Bite #1 swoop down & wide open (f5) -> gentle chomp (f8) -> puffy chew lift (f12)
            (5, {"neck": {"rot": (24.0, 0.0, 0.0)}, "neck_02": {"rot": (16.0, 0.0, 0.0)}, "neck_03": {"rot": (8.0, 0.0, 0.0)}, "head": {"rot": (10.0, 0.0, 0.0)}, "jaw": {"rot": (36.0, 0.0, 0.0)}, "tail_01": {"rot": (6.0, 0.0, -14.0)}}),
            (8, {"neck": {"rot": (26.0, 0.0, 0.0)}, "neck_02": {"rot": (14.0, 0.0, 0.0)}, "neck_03": {"rot": (6.0, 0.0, 0.0)}, "head": {"rot": (4.0, 0.0, -4.0)}, "jaw": {"rot": (2.0, 0.0, 0.0)}, "tail_01": {"rot": (8.0, 0.0, 16.0)}}),
            (12, {"neck": {"rot": (16.0, 0.0, 3.0)}, "neck_02": {"rot": (8.0, 0.0, 3.0)}, "neck_03": {"rot": (2.0, 0.0, 0.0)}, "head": {"rot": (-2.0, 0.0, 5.0)}, "jaw": {"rot": (10.0, 0.0, 0.0)}, "tail_01": {"rot": (8.0, 0.0, -14.0)}}),
            # Bite #2 open (f16) -> chomp (f19) -> gentle swaying chew (f24)
            (16, {"neck": {"rot": (22.0, 0.0, -2.0)}, "neck_02": {"rot": (12.0, 0.0, -2.0)}, "neck_03": {"rot": (6.0, 0.0, 0.0)}, "head": {"rot": (6.0, 0.0, 4.0)}, "jaw": {"rot": (32.0, 0.0, 0.0)}, "tail_01": {"rot": (8.0, 0.0, 16.0)}}),
            (19, {"neck": {"rot": (20.0, 0.0, 2.0)}, "neck_02": {"rot": (10.0, 0.0, 2.0)}, "neck_03": {"rot": (4.0, 0.0, 0.0)}, "head": {"rot": (2.0, 0.0, -5.0)}, "jaw": {"rot": (2.0, 0.0, 0.0)}, "tail_01": {"rot": (8.0, 0.0, -16.0)}}),
            (24, {"neck": {"rot": (12.0, 0.0, -3.0)}, "neck_02": {"rot": (6.0, 0.0, -3.0)}, "neck_03": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (-4.0, 0.0, 5.0)}, "jaw": {"rot": (10.0, 0.0, 0.0)}, "tail_01": {"rot": (10.0, 0.0, 16.0)}}),
            # Bite #3 final scoop (f28 -> f31) -> long-neck wave-up gulp (f35)
            (28, {"neck": {"rot": (18.0, 0.0, 2.0)}, "neck_02": {"rot": (10.0, 0.0, 2.0)}, "neck_03": {"rot": (4.0, 0.0, 0.0)}, "head": {"rot": (4.0, 0.0, -3.0)}, "jaw": {"rot": (30.0, 0.0, 0.0)}, "tail_01": {"rot": (8.0, 0.0, -16.0)}}),
            (31, {"neck": {"rot": (14.0, 0.0, -2.0)}, "neck_02": {"rot": (6.0, 0.0, -2.0)}, "neck_03": {"rot": (2.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 3.0)}, "jaw": {"rot": (1.0, 0.0, 0.0)}, "tail_01": {"rot": (10.0, 0.0, 18.0)}}),
            (35, {"neck": {"rot": (-6.0, 0.0, 0.0)}, "neck_02": {"rot": (-6.0, 0.0, 0.0)}, "neck_03": {"rot": (-4.0, 0.0, 0.0)}, "head": {"rot": (-12.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)}, "eyelid_L": {"rot": (46.0, 0.0, 0.0)}, "eyelid_R": {"rot": (46.0, 0.0, 0.0)}, "tail_01": {"rot": (10.0, 0.0, -14.0)}}),
            # Blissful crescent-eye smile hold (f41) -> neutral settle (f48)
            (41, {"neck": {"rot": (2.0, 0.0, 4.0)}, "neck_02": {"rot": (2.0, 0.0, 4.0)}, "neck_03": {"rot": (0.0, 0.0, 3.0)}, "head": {"rot": (-6.0, 0.0, 6.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)}, "eyelid_L": {"rot": (78.0, 0.0, 0.0)}, "eyelid_R": {"rot": (78.0, 0.0, 0.0)}, "tail_01": {"rot": (10.0, 0.0, 18.0)}}),
            (48, {"neck": {"rot": (0.0, 0.0, 0.0)}, "neck_02": {"rot": (0.0, 0.0, 0.0)}, "neck_03": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)}, "eyelid_L": {"rot": (0.0, 0.0, 0.0)}, "eyelid_R": {"rot": (0.0, 0.0, 0.0)}, "tail_01": {"rot": (0.0, 0.0, 0.0)}}),
        ],
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.35, "puff_cheeks": 0.0}),
            (8, {"happy_smile": 0.55, "puff_cheeks": 0.65}),
            (13, {"happy_smile": 0.65, "puff_cheeks": 0.82}),
            (19, {"happy_smile": 0.65, "puff_cheeks": 0.72}),
            (25, {"happy_smile": 0.75, "puff_cheeks": 0.88}),
            (31, {"happy_smile": 0.80, "puff_cheeks": 0.75}),
            (35, {"happy_smile": 0.92, "puff_cheeks": 0.0, "blink_crescent": 0.45}),
            (41, {"happy_smile": 1.0, "puff_cheeks": 0.0, "blink_crescent": 0.88}),
            (48, {"happy_smile": 0.35, "puff_cheeks": 0.0, "blink_crescent": 0.0}),
        ],
    )

    # 9. SNEEZE_PUFF (36f = tall inhale arch -> hilarious forward long-neck whip ACHOO! -> wiggly recovery)
    _build_clip(
        arm_obj,
        "sneeze_puff",
        36,
        [
            (1, {"hips": {"loc": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)}}),
            (12, {
                "hips": {"loc": (0.0, 0.015, 0.014), "rot": (-10.0, 0.0, 0.0)},
                "neck": {"rot": (-18.0, 0.0, 0.0)},
                "neck_02": {"rot": (-16.0, 0.0, 0.0)},
                "neck_03": {"rot": (-12.0, 0.0, 0.0)},
                "head": {"rot": (-18.0, 0.0, 0.0)},
                "jaw": {"rot": (16.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (35.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (35.0, 0.0, 0.0)},
            }),
            (18, {
                "hips": {"loc": (0.0, 0.036, 0.022), "rot": (10.0, 0.0, 0.0)},
                "neck": {"rot": (34.0, 0.0, 0.0)},
                "neck_02": {"rot": (26.0, 0.0, 0.0)},
                "neck_03": {"rot": (18.0, 0.0, 0.0)},
                "head": {"rot": (20.0, 0.0, 0.0)},
                "jaw": {"rot": (36.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (86.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (86.0, 0.0, 0.0)},
            }),
            (26, {
                "hips": {"loc": (0.0, 0.010, 0.0), "rot": (0.0, 0.0, 0.0)},
                "neck": {"rot": (6.0, 10.0, 10.0)},
                "neck_02": {"rot": (4.0, -10.0, -10.0)},
                "head": {"rot": (2.0, 14.0, -8.0)},
                "jaw": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
            }),
            (36, {"hips": {"loc": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}}),
        ],
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {}),
            (12, {"puff_cheeks": 1.0}),
            (18, {"puff_cheeks": 0.4, "blink_crescent": 0.9}),
            (36, {"happy_smile": 0.3}),
        ],
    )

    # 10. STALK_CROUCH (26f loop = cute curious low-neck crouch with grounded feet & wagging hips!)
    _build_clip(
        arm_obj,
        "stalk_crouch",
        26,
        [
            (1, {
                "hips": {"loc": (0.0, 0.0, 0.015), "rot": (3.0, 0.0, -5.0)},
                "chest": {"rot": (3.0, 0.0, 0.0)},
                "neck": {"rot": (24.0, 0.0, 0.0)},
                "neck_02": {"rot": (14.0, 0.0, 0.0)},
                "head": {"rot": (-26.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (10.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-10.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (10.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-10.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, -14.0)},
                "tail_02": {"rot": (6.0, 0.0, -18.0)},
            }),
            (13, {
                "hips": {"loc": (0.0, 0.0, 0.015), "rot": (3.5, 0.0, 5.0)},
                "chest": {"rot": (3.5, 0.0, 0.0)},
                "neck": {"rot": (26.0, 0.0, 0.0)},
                "neck_02": {"rot": (14.0, 0.0, 0.0)},
                "head": {"rot": (-28.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (12.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-12.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (12.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-12.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, 14.0)},
                "tail_02": {"rot": (6.0, 0.0, 18.0)},
            }),
            (26, {
                "hips": {"loc": (0.0, 0.0, 0.015), "rot": (3.0, 0.0, -5.0)},
                "chest": {"rot": (3.0, 0.0, 0.0)},
                "neck": {"rot": (24.0, 0.0, 0.0)},
                "neck_02": {"rot": (14.0, 0.0, 0.0)},
                "head": {"rot": (-26.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (10.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-10.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (10.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-10.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, -14.0)},
                "tail_02": {"rot": (6.0, 0.0, -18.0)},
            }),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"brow_fierce": 0.45, "happy_smile": 0.25}), (26, {"brow_fierce": 0.45, "happy_smile": 0.25})],
    )

    # 11. POUNCE (24f = playful springy gentle-giant nose-boop lunge!)
    _build_clip(
        arm_obj,
        "pounce",
        24,
        [
            (1, {"hips": {"loc": (0.0, 0.0, -0.010)}, "neck": {"rot": (18.0, 0.0, 0.0)}, "head": {"rot": (-14.0, 0.0, 0.0)}}),
            (10, {
                "hips": {"loc": (0.0, -0.032, 0.044), "rot": (-8.0, 0.0, 0.0)},
                "neck": {"rot": (26.0, 0.0, 0.0)},
                "neck_02": {"rot": (14.0, 0.0, 0.0)},
                "head": {"rot": (-16.0, 0.0, 0.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (26.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (26.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, 12.0)},
            }),
            (17, {
                "hips": {"loc": (0.0, -0.010, -0.008), "rot": (4.0, 0.0, 0.0)},
                "neck": {"rot": (10.0, 0.0, 0.0)},
                "jaw": {"rot": (0.0, 0.0, 0.0)},
            }),
            (24, {"hips": {"loc": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}}),
        ],
        mesh_obj=mesh_obj,
        morph_keys=[(1, {}), (10, {"happy_smile": 0.9}), (24, {"happy_smile": 0.3})],
    )

    # 12. SLEEP_LOOP (56f loop = cozy curled-neck gentle nap with slow peaceful breaths!)
    _build_clip(
        arm_obj,
        "sleep_loop",
        56,
        [
            (1, {
                "hips": {"loc": (0.0, 0.0, -0.036), "rot": (4.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (48.0, 0.0, 8.0)},
                "front_lower_L": {"rot": (-62.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (48.0, 0.0, -8.0)},
                "front_lower_R": {"rot": (-62.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-44.0, 0.0, -8.0)},
                "shin_L": {"rot": (54.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-44.0, 0.0, 8.0)},
                "shin_R": {"rot": (54.0, 0.0, 0.0)},
                "neck": {"rot": (34.0, 14.0, 18.0)},
                "neck_02": {"rot": (24.0, 16.0, 22.0)},
                "neck_03": {"rot": (16.0, 12.0, 14.0)},
                "head": {"rot": (10.0, 10.0, 10.0)},
                "eyelid_L": {"rot": (90.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (90.0, 0.0, 0.0)},
                "tail_01": {"rot": (-6.0, 0.0, -24.0)},
                "tail_02": {"rot": (-4.0, 0.0, -26.0)},
            }),
            (28, {
                "hips": {"loc": (0.0, 0.0, -0.031), "rot": (2.5, 0.0, 0.0)},
                "front_upper_L": {"rot": (48.0, 0.0, 8.0)},
                "front_lower_L": {"rot": (-62.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (48.0, 0.0, -8.0)},
                "front_lower_R": {"rot": (-62.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-44.0, 0.0, -8.0)},
                "shin_L": {"rot": (54.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-44.0, 0.0, 8.0)},
                "shin_R": {"rot": (54.0, 0.0, 0.0)},
                "neck": {"rot": (31.0, 14.0, 18.0)},
                "neck_02": {"rot": (22.0, 16.0, 22.0)},
                "neck_03": {"rot": (15.0, 12.0, 14.0)},
                "head": {"rot": (8.0, 10.0, 10.0)},
                "eyelid_L": {"rot": (90.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (90.0, 0.0, 0.0)},
                "tail_01": {"rot": (-4.0, 0.0, -22.0)},
                "tail_02": {"rot": (-2.0, 0.0, -24.0)},
            }),
            (56, {
                "hips": {"loc": (0.0, 0.0, -0.036), "rot": (4.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (48.0, 0.0, 8.0)},
                "front_lower_L": {"rot": (-62.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (48.0, 0.0, -8.0)},
                "front_lower_R": {"rot": (-62.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-44.0, 0.0, -8.0)},
                "shin_L": {"rot": (54.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-44.0, 0.0, 8.0)},
                "shin_R": {"rot": (54.0, 0.0, 0.0)},
                "neck": {"rot": (34.0, 14.0, 18.0)},
                "neck_02": {"rot": (24.0, 16.0, 22.0)},
                "neck_03": {"rot": (16.0, 12.0, 14.0)},
                "head": {"rot": (10.0, 10.0, 10.0)},
                "eyelid_L": {"rot": (90.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (90.0, 0.0, 0.0)},
                "tail_01": {"rot": (-6.0, 0.0, -24.0)},
                "tail_02": {"rot": (-4.0, 0.0, -26.0)},
            }),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"blink_crescent": 0.9, "happy_smile": 0.4}), (28, {"blink_crescent": 0.9, "happy_smile": 0.45}), (56, {"blink_crescent": 0.9, "happy_smile": 0.4})],
    )

    # 13 & 14. JUMP_UP / JUMP_DOWN (required standard 25 clips — clean springy arcs!)
    _build_clip(
        arm_obj,
        "jump_up",
        22,
        [
            (1, {"hips": {"loc": (0.0, 0.0, -0.014), "rot": (8.0, 0.0, 0.0)}, "neck": {"rot": (12.0, 0.0, 0.0)}}),
            (10, {
                "hips": {"loc": (0.0, 0.0, 0.055), "rot": (-14.0, 0.0, 0.0)},
                "neck": {"rot": (-14.0, 0.0, 0.0)},
                "neck_02": {"rot": (-10.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (28.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (28.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-22.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-22.0, 0.0, 0.0)},
            }),
            (22, {"hips": {"loc": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)}}),
        ],
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.3}), (10, {"happy_smile": 0.85}), (22, {"happy_smile": 0.3})],
    )
    _build_clip(
        arm_obj,
        "jump_down",
        22,
        [
            (1, {"hips": {"loc": (0.0, 0.0, 0.036), "rot": (12.0, 0.0, 0.0)}, "neck": {"rot": (10.0, 0.0, 0.0)}}),
            (11, {"hips": {"loc": (0.0, 0.0, -0.014), "rot": (6.0, 0.0, 0.0)}, "neck": {"rot": (16.0, 0.0, 0.0)}, "head": {"rot": (-12.0, 0.0, 0.0)}}),
            (22, {"hips": {"loc": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}}),
        ],
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.3}), (22, {"happy_smile": 0.3})],
    )

    # 15. TRICK_RAWR (36f = grounded anticipation coil -> proud staggered 3-segment sky-bellow -> damped settle!)
    _build_clip(
        arm_obj,
        "trick_rawr",
        36,
        [
            (1, {"hips": {"loc": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)}}),
            (7, {
                "hips": {"loc": (0.0, 0.008, -0.004), "rot": (5.0, 0.0, 0.0)},
                "chest": {"rot": (5.0, 0.0, 0.0)},
                "neck": {"rot": (18.0, 0.0, 0.0)},
                "neck_02": {"rot": (12.0, 0.0, 0.0)},
                "neck_03": {"rot": (6.0, 0.0, 0.0)},
                "head": {"rot": (-6.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (10.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-12.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (10.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-12.0, 0.0, 0.0)},
                "tail_01": {"rot": (-4.0, 0.0, -8.0)},
            }),
            (14, {
                # Chest & lower neck launch upward first (staggered wave!)
                "hips": {"loc": (0.0, -0.004, 0.010), "rot": (-5.0, 0.0, 0.0)},
                "chest": {"rot": (-8.0, 0.0, 0.0)},
                "neck": {"rot": (-18.0, 0.0, 0.0)},
                "neck_02": {"rot": (-10.0, 0.0, 0.0)},
                "neck_03": {"rot": (-4.0, 0.0, 0.0)},
                "head": {"rot": (-8.0, 0.0, 0.0)},
                "jaw": {"rot": (26.0, 0.0, 0.0)},
            }),
            (17, {
                # Peak proud sky-call with wide smiling bellow (all 4 feet firmly grounded!)
                "hips": {"loc": (0.0, -0.004, 0.012), "rot": (-5.5, 0.0, 0.0)},
                "chest": {"rot": (-9.0, 0.0, 0.0)},
                "neck": {"rot": (-20.0, 0.0, 0.0)},
                "neck_02": {"rot": (-16.0, 0.0, 0.0)},
                "neck_03": {"rot": (-12.0, 0.0, 0.0)},
                "head": {"rot": (-18.0, 0.0, 4.0)},
                "jaw": {"rot": (40.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, 14.0)},
                "tail_02": {"rot": (10.0, 0.0, 18.0)},
            }),
            (24, {
                "hips": {"loc": (0.0, -0.002, 0.008), "rot": (-4.0, 0.0, 0.0)},
                "chest": {"rot": (-5.0, 0.0, 0.0)},
                "neck": {"rot": (-12.0, 0.0, -3.0)},
                "neck_02": {"rot": (-10.0, 0.0, -4.0)},
                "neck_03": {"rot": (-8.0, 0.0, -3.0)},
                "head": {"rot": (-14.0, 0.0, -6.0)},
                "jaw": {"rot": (26.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, -12.0)},
                "tail_02": {"rot": (8.0, 0.0, -14.0)},
            }),
            (31, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (1.0, 0.0, 0.0)},
                "neck": {"rot": (4.0, 0.0, 0.0)},
                "neck_02": {"rot": (3.0, 0.0, 0.0)},
                "head": {"rot": (2.0, 0.0, 0.0)},
                "jaw": {"rot": (0.0, 0.0, 0.0)},
            }),
            (36, {"hips": {"loc": (0.0, 0.0, 0.0)}, "chest": {"rot": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)}, "neck_02": {"rot": (0.0, 0.0, 0.0)}, "neck_03": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)}}),
        ],
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.3, "brow_fierce": 0.0}), (17, {"happy_smile": 0.65, "brow_fierce": 0.85}), (36, {"happy_smile": 0.3, "brow_fierce": 0.0})],
    )

    # 16. TRICK_SPIN (28f = joyful 360° celebratory spin!)
    _build_clip(
        arm_obj,
        "trick_spin",
        28,
        [
            (1, {"root": {"rot": (0.0, 0.0, 0.0)}, "hips": {"loc": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)}}),
            (7, {"root": {"rot": (0.0, 90.0, 0.0)}, "hips": {"loc": (0.0, 0.0, 0.022)}, "neck": {"rot": (-8.0, 0.0, 10.0)}, "tail_01": {"rot": (6.0, 0.0, -18.0)}}),
            (14, {"root": {"rot": (0.0, 180.0, 0.0)}, "hips": {"loc": (0.0, 0.0, 0.030)}, "neck": {"rot": (-10.0, 0.0, 12.0)}, "jaw": {"rot": (16.0, 0.0, 0.0)}}),
            (21, {"root": {"rot": (0.0, 270.0, 0.0)}, "hips": {"loc": (0.0, 0.0, 0.018)}, "neck": {"rot": (-6.0, 0.0, 8.0)}, "tail_01": {"rot": (6.0, 0.0, 16.0)}}),
            (28, {"root": {"rot": (0.0, 360.0, 0.0)}, "hips": {"loc": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)}}),
        ],
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.4}), (14, {"happy_smile": 1.0}), (28, {"happy_smile": 0.4})],
    )

    # 17. TRICK_HIGHFIVE (28f = adorable gentle rear-up raising front right hoof high for a high-five!)
    _build_clip(
        arm_obj,
        "trick_highfive",
        28,
        [
            (1, {"hips": {"loc": (0.0, 0.0, 0.0)}, "front_upper_R": {"rot": (0.0, 0.0, 0.0)}}),
            (10, {
                "hips": {"loc": (0.0, 0.012, 0.020), "rot": (-14.0, 0.0, 4.0)},
                "chest": {"rot": (-10.0, 0.0, 4.0)},
                "neck": {"rot": (6.0, 0.0, -4.0)},
                "head": {"rot": (6.0, 0.0, 6.0)},
                "front_upper_R": {"rot": (62.0, 0.0, -10.0)},
                "front_lower_R": {"rot": (-24.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (14.0, 0.0, 0.0)},
                "jaw": {"rot": (16.0, 0.0, 0.0)},
            }),
            (18, {
                "hips": {"loc": (0.0, 0.012, 0.024), "rot": (-16.0, 0.0, 4.0)},
                "chest": {"rot": (-10.0, 0.0, 4.0)},
                "neck": {"rot": (4.0, 0.0, -4.0)},
                "head": {"rot": (4.0, 0.0, 8.0)},
                "front_upper_R": {"rot": (74.0, 0.0, -14.0)},
                "front_lower_R": {"rot": (-14.0, 0.0, 0.0)},
                "jaw": {"rot": (20.0, 0.0, 0.0)},
            }),
            (28, {"hips": {"loc": (0.0, 0.0, 0.0)}, "front_upper_R": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)}}),
        ],
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.3}), (15, {"happy_smile": 1.0}), (28, {"happy_smile": 0.3})],
    )

    # 18. CURIOUS_TILT (32f = classic long-neck head tilt left -> blink -> curious tilt right!)
    _build_clip(
        arm_obj,
        "curious_tilt",
        32,
        [
            (1, {"neck_02": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}}),
            (10, {
                "neck": {"rot": (4.0, 4.0, 6.0)},
                "neck_02": {"rot": (2.0, 6.0, 10.0)},
                "head": {"rot": (-4.0, 18.0, 10.0)},
                "tail_01": {"rot": (2.0, 0.0, -10.0)},
            }),
            (16, {
                "eyelid_L": {"rot": (90.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (90.0, 0.0, 0.0)},
            }),
            (22, {
                "neck": {"rot": (4.0, -4.0, -6.0)},
                "neck_02": {"rot": (2.0, -6.0, -10.0)},
                "head": {"rot": (-4.0, -18.0, -10.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (2.0, 0.0, 10.0)},
            }),
            (32, {"neck": {"rot": (0.0, 0.0, 0.0)}, "neck_02": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}}),
        ],
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.3}), (16, {"happy_smile": 0.5}), (32, {"happy_smile": 0.3})],
    )

    # 19. YAWN_STRETCH (44f = huge cozy cat-stretch + long-neck skyward yawn!)
    _build_clip(
        arm_obj,
        "yawn_stretch",
        44,
        [
            (1, {"hips": {"loc": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)}}),
            (14, {
                "hips": {"loc": (0.0, 0.020, 0.008), "rot": (12.0, 0.0, 0.0)},
                "chest": {"rot": (12.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (24.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (24.0, 0.0, 0.0)},
                "neck": {"rot": (-14.0, 0.0, 0.0)},
                "neck_02": {"rot": (-14.0, 0.0, 0.0)},
                "head": {"rot": (-14.0, 0.0, 0.0)},
                "jaw": {"rot": (38.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (78.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (78.0, 0.0, 0.0)},
            }),
            (28, {
                "hips": {"loc": (0.0, 0.014, 0.004), "rot": (8.0, 0.0, 0.0)},
                "neck": {"rot": (-10.0, 0.0, 0.0)},
                "neck_02": {"rot": (-10.0, 0.0, 0.0)},
                "head": {"rot": (-10.0, 0.0, 0.0)},
                "jaw": {"rot": (32.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (82.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (82.0, 0.0, 0.0)},
            }),
            (44, {
                "hips": {"loc": (0.0, 0.0, 0.0)},
                "neck": {"rot": (0.0, 0.0, 0.0)},
                "neck_02": {"rot": (0.0, 0.0, 0.0)},
                "head": {"rot": (0.0, 0.0, 0.0)},
                "jaw": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
            }),
        ],
        mesh_obj=mesh_obj,
        morph_keys=[(1, {}), (20, {"blink_crescent": 0.9}), (44, {"happy_smile": 0.3})],
    )

    # 20. HAPPY_DANCE (36f = bouncy left-right foot tapping & groovy long-neck figure-8 sway!)
    _build_clip(
        arm_obj,
        "happy_dance",
        36,
        [
            (1, {"hips": {"loc": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)}}),
            (9, {
                "hips": {"loc": (0.0, 0.0, 0.015), "rot": (-2.5, 5.0, 7.0)},
                "neck": {"rot": (-6.0, 8.0, 12.0)},
                "neck_02": {"rot": (4.0, -8.0, -12.0)},
                "head": {"rot": (-4.0, 10.0, 10.0)},
                "front_upper_L": {"rot": (28.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-28.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, -16.0)},
            }),
            (18, {
                "hips": {"loc": (0.0, 0.0, 0.008), "rot": (1.5, 0.0, 0.0)},
                "neck": {"rot": (6.0, 0.0, 0.0)},
                "head": {"rot": (-6.0, 0.0, 0.0)},
                "jaw": {"rot": (16.0, 0.0, 0.0)},
            }),
            (27, {
                "hips": {"loc": (0.0, 0.0, 0.015), "rot": (-2.5, -5.0, -7.0)},
                "neck": {"rot": (-6.0, -8.0, -12.0)},
                "neck_02": {"rot": (4.0, 8.0, 12.0)},
                "head": {"rot": (-4.0, -10.0, -10.0)},
                "front_upper_R": {"rot": (28.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-28.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, 16.0)},
            }),
            (36, {"hips": {"loc": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)}}),
        ],
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.4}), (18, {"happy_smile": 1.0}), (36, {"happy_smile": 0.4})],
    )

    # 21. SHY_PEEK (38f = adorable shy neck-tuck behind front shoulder -> joyful pop-out grin!)
    _build_clip(
        arm_obj,
        "shy_peek",
        38,
        [
            (1, {"neck": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}}),
            (12, {
                "hips": {"loc": (0.0, 0.0, -0.010), "rot": (4.0, 0.0, 0.0)},
                "neck": {"rot": (28.0, -12.0, -18.0)},
                "neck_02": {"rot": (22.0, -10.0, -14.0)},
                "head": {"rot": (10.0, 14.0, 18.0)},
                "eyelid_L": {"rot": (65.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (65.0, 0.0, 0.0)},
            }),
            (25, {
                "hips": {"loc": (0.0, 0.0, 0.018), "rot": (-6.0, 0.0, 0.0)},
                "neck": {"rot": (-10.0, 4.0, 6.0)},
                "neck_02": {"rot": (-8.0, 4.0, 6.0)},
                "head": {"rot": (-8.0, -6.0, -6.0)},
                "jaw": {"rot": (20.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, 16.0)},
            }),
            (38, {"hips": {"loc": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)}}),
        ],
        mesh_obj=mesh_obj,
        morph_keys=[(1, {}), (12, {"blink_crescent": 0.7}), (25, {"happy_smile": 1.0}), (38, {"happy_smile": 0.3})],
    )

    # 22. WAVE_HELLO (40f = cheerful grounded front-hoof triple wave & beaming long-neck grin!)
    _build_clip(
        arm_obj,
        "wave_hello",
        40,
        [
            (1, {"front_upper_R": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}}),
            (10, {
                "hips": {"loc": (0.0, 0.0, 0.008), "rot": (-6.0, 4.0, 4.0)},
                "neck": {"rot": (-4.0, 4.0, 6.0)},
                "head": {"rot": (-4.0, 10.0, 6.0)},
                "front_upper_R": {"rot": (56.0, 0.0, -14.0)},
                "front_lower_R": {"rot": (-18.0, 0.0, 0.0)},
                "jaw": {"rot": (14.0, 0.0, 0.0)},
            }),
            (16, {
                "hips": {"loc": (0.0, 0.0, 0.008), "rot": (-6.0, 4.0, 4.0)},
                "front_upper_R": {"rot": (56.0, 0.0, 12.0)},
                "front_lower_R": {"rot": (-10.0, 0.0, 0.0)},
                "head": {"rot": (-4.0, -6.0, 4.0)},
            }),
            (22, {
                "hips": {"loc": (0.0, 0.0, 0.008), "rot": (-6.0, 4.0, 4.0)},
                "front_upper_R": {"rot": (56.0, 0.0, -16.0)},
                "front_lower_R": {"rot": (-18.0, 0.0, 0.0)},
                "head": {"rot": (-4.0, 10.0, 6.0)},
            }),
            (28, {
                "hips": {"loc": (0.0, 0.0, 0.008), "rot": (-6.0, 4.0, 4.0)},
                "front_upper_R": {"rot": (56.0, 0.0, 12.0)},
                "front_lower_R": {"rot": (-10.0, 0.0, 0.0)},
            }),
            (40, {"hips": {"loc": (0.0, 0.0, 0.0)}, "front_upper_R": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)}}),
        ],
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.3}), (18, {"happy_smile": 1.0}), (40, {"happy_smile": 0.3})],
    )

    # 23. SILLY_WIGGLE (44f = hilarious noodle-neck S-wave shimmy!)
    _build_clip(
        arm_obj,
        "silly_wiggle",
        44,
        [
            (1, {"hips": {"loc": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)}}),
            (10, {
                "hips": {"loc": (0.0, 0.0, 0.005), "rot": (0.0, 6.0, 10.0)},
                "neck": {"rot": (4.0, -10.0, -14.0)},
                "neck_02": {"rot": (-4.0, 14.0, 18.0)},
                "neck_03": {"rot": (4.0, -12.0, -14.0)},
                "head": {"rot": (-4.0, 14.0, 10.0)},
                "tail_01": {"rot": (4.0, 0.0, -18.0)},
            }),
            (20, {
                "hips": {"loc": (0.0, 0.0, 0.005), "rot": (0.0, -6.0, -10.0)},
                "neck": {"rot": (4.0, 10.0, 14.0)},
                "neck_02": {"rot": (-4.0, -14.0, -18.0)},
                "neck_03": {"rot": (4.0, 12.0, 14.0)},
                "head": {"rot": (-4.0, -14.0, -10.0)},
                "tail_01": {"rot": (4.0, 0.0, 18.0)},
            }),
            (32, {
                "hips": {"loc": (0.0, 0.0, 0.016), "rot": (-6.0, 0.0, 0.0)},
                "neck": {"rot": (-10.0, 0.0, 0.0)},
                "head": {"rot": (-8.0, 0.0, 8.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
            }),
            (44, {"hips": {"loc": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)}}),
        ],
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.4}), (22, {"happy_smile": 1.0, "puff_cheeks": 0.4}), (44, {"happy_smile": 0.4})],
    )

    # 24. PLAYFUL_BOW (42f = adorable puppy play-bow with waggy tail & bright smile!)
    _build_clip(
        arm_obj,
        "playful_bow",
        42,
        [
            (1, {"hips": {"loc": (0.0, 0.0, 0.0)}, "chest": {"rot": (0.0, 0.0, 0.0)}}),
            (14, {
                "hips": {"loc": (0.0, 0.012, 0.004), "rot": (16.0, 0.0, 0.0)},
                "chest": {"rot": (14.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (34.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-42.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (34.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-42.0, 0.0, 0.0)},
                "neck": {"rot": (10.0, 0.0, 0.0)},
                "head": {"rot": (-26.0, 0.0, 0.0)},
                "tail_01": {"rot": (18.0, 0.0, -18.0)},
                "tail_02": {"rot": (14.0, 0.0, -22.0)},
            }),
            (26, {
                "hips": {"loc": (0.0, 0.012, 0.004), "rot": (16.0, 0.0, 0.0)},
                "chest": {"rot": (14.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (34.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-42.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (34.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-42.0, 0.0, 0.0)},
                "neck": {"rot": (10.0, 0.0, 0.0)},
                "head": {"rot": (-26.0, 8.0, 8.0)},
                "tail_01": {"rot": (18.0, 0.0, 18.0)},
                "tail_02": {"rot": (14.0, 0.0, 22.0)},
            }),
            (42, {"hips": {"loc": (0.0, 0.0, 0.0)}, "chest": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}}),
        ],
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.3}), (20, {"happy_smile": 1.0}), (42, {"happy_smile": 0.3})],
    )

    # 25. TAIL_CHASE (46f = looks back along long neck at wagging tail -> joyful 360° circle chase -> blink!)
    _build_clip(
        arm_obj,
        "tail_chase",
        46,
        [
            (1, {"root": {"rot": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)}}),
            (10, {
                "root": {"rot": (0.0, 60.0, 0.0)},
                "neck": {"rot": (14.0, 18.0, 26.0)},
                "neck_02": {"rot": (10.0, 18.0, 26.0)},
                "head": {"rot": (4.0, 12.0, 20.0)},
                "tail_01": {"rot": (6.0, 0.0, -24.0)},
            }),
            (22, {
                "root": {"rot": (0.0, 200.0, 0.0)},
                "hips": {"loc": (0.0, 0.0, 0.012)},
                "neck": {"rot": (14.0, 20.0, 28.0)},
                "neck_02": {"rot": (10.0, 20.0, 28.0)},
                "head": {"rot": (4.0, 14.0, 22.0)},
                "tail_01": {"rot": (8.0, 0.0, -26.0)},
            }),
            (35, {
                "root": {"rot": (0.0, 360.0, 0.0)},
                "hips": {"loc": (0.0, 0.0, 0.0)},
                "neck": {"rot": (0.0, -6.0, -8.0)},
                "head": {"rot": (0.0, -10.0, 0.0)},
                "eyelid_L": {"rot": (90.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (90.0, 0.0, 0.0)},
            }),
            (46, {
                "root": {"rot": (0.0, 360.0, 0.0)},
                "neck": {"rot": (0.0, 0.0, 0.0)},
                "head": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
            }),
        ],
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.4}), (22, {"happy_smile": 1.0}), (46, {"happy_smile": 0.3})],
    )

    # ==========================================================================
    # DEDICATED BABY BRACHIOSAURUS EXCLUSIVE CLIPS (+5 -> 30 NLA CLIPS TOTAL!)
    # ==========================================================================

    # 26. NECK_STRETCH (48f / 2.00s = ALL 4 FEET FIRMLY PLANTED! Skyward reach -> 3 synced treetop leaf bites at f8/f19/f31 -> f35 proud gulp -> blissful settle!)
    _build_clip(
        arm_obj,
        "neck_stretch",
        48,
        [
            (1, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "chest": {"rot": (0.0, 0.0, 0.0)},
                "neck": {"rot": (0.0, 0.0, 0.0)},
                "neck_02": {"rot": (0.0, 0.0, 0.0)},
                "neck_03": {"rot": (0.0, 0.0, 0.0)},
                "head": {"rot": (0.0, 0.0, 0.0)},
                "jaw": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
            }),
            (5, {
                # Soaring 3-segment skyward neck stretch & wide treetop bite #1 open (all 4 feet planted!)
                "hips": {"loc": (0.0, -0.002, 0.004), "rot": (-1.5, 0.0, 0.0)},
                "spine": {"rot": (-2.5, 0.0, 0.0)},
                "chest": {"rot": (-6.0, 0.0, 0.0)},
                "neck": {"rot": (-11.0, 0.0, 0.0)},
                "neck_02": {"rot": (-10.0, 0.0, 0.0)},
                "neck_03": {"rot": (-8.0, 0.0, 0.0)},
                "head": {"rot": (-20.0, 0.0, 3.0)},
                "jaw": {"rot": (34.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (6.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-2.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (6.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-2.0, 0.0, 0.0)},
                "tail_01": {"rot": (6.0, 0.0, 12.0)},
                "tail_02": {"rot": (8.0, 0.0, 16.0)},
            }),
            (8, {
                # Bite #1 treetop leaf snap & gentle tug!
                "hips": {"loc": (0.0, -0.001, 0.002), "rot": (-1.0, 0.0, 0.0)},
                "chest": {"rot": (-4.0, 0.0, 0.0)},
                "neck": {"rot": (-8.0, 0.0, -3.0)},
                "neck_02": {"rot": (-7.0, 0.0, -4.0)},
                "neck_03": {"rot": (-6.0, 0.0, -3.0)},
                "head": {"rot": (-14.0, 4.0, -4.0)},
                "jaw": {"rot": (3.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (4.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (4.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, -14.0)},
                "tail_02": {"rot": (8.0, 0.0, -18.0)},
            }),
            (16, {
                # Reach tall for treetop Bite #2!
                "hips": {"loc": (0.0, -0.002, 0.004), "rot": (-1.5, 0.0, 0.0)},
                "chest": {"rot": (-5.0, 0.0, 0.0)},
                "neck": {"rot": (-11.0, 0.0, 3.0)},
                "neck_02": {"rot": (-9.0, 0.0, 4.0)},
                "neck_03": {"rot": (-7.0, 0.0, 3.0)},
                "head": {"rot": (-18.0, -4.0, 4.0)},
                "jaw": {"rot": (32.0, 0.0, 0.0)},
                "tail_01": {"rot": (6.0, 0.0, 16.0)},
                "tail_02": {"rot": (6.0, 0.0, 20.0)},
            }),
            (19, {
                # Bite #2 leaf-strip snap!
                "hips": {"loc": (0.0, -0.001, 0.002), "rot": (-1.0, 0.0, 0.0)},
                "chest": {"rot": (-4.0, 0.0, 0.0)},
                "neck": {"rot": (-8.0, 0.0, 2.0)},
                "neck_02": {"rot": (-6.0, 0.0, 3.0)},
                "neck_03": {"rot": (-5.0, 0.0, 2.0)},
                "head": {"rot": (-12.0, -5.0, 5.0)},
                "jaw": {"rot": (3.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, -16.0)},
                "tail_02": {"rot": (6.0, 0.0, -20.0)},
            }),
            (28, {
                # Final leafy Bite #3 open!
                "hips": {"loc": (0.0, -0.002, 0.004), "rot": (-1.5, 0.0, 0.0)},
                "chest": {"rot": (-5.0, 0.0, 0.0)},
                "neck": {"rot": (-10.0, 0.0, -2.0)},
                "neck_02": {"rot": (-8.0, 0.0, -3.0)},
                "neck_03": {"rot": (-6.0, 0.0, -2.0)},
                "head": {"rot": (-16.0, 3.0, -3.0)},
                "jaw": {"rot": (30.0, 0.0, 0.0)},
                "tail_01": {"rot": (6.0, 0.0, 14.0)},
                "tail_02": {"rot": (6.0, 0.0, 18.0)},
            }),
            (31, {
                # Final leaf snap!
                "hips": {"loc": (0.0, -0.001, 0.002), "rot": (-1.0, 0.0, 0.0)},
                "chest": {"rot": (-3.0, 0.0, 0.0)},
                "neck": {"rot": (-6.0, 0.0, 0.0)},
                "neck_02": {"rot": (-5.0, 0.0, 0.0)},
                "neck_03": {"rot": (-4.0, 0.0, 0.0)},
                "head": {"rot": (-10.0, 0.0, 2.0)},
                "jaw": {"rot": (2.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, -16.0)},
                "tail_02": {"rot": (6.0, 0.0, -20.0)},
            }),
            (35, {
                # Proud tall skyward gulp!
                "hips": {"loc": (0.0, -0.001, 0.004), "rot": (-2.0, 0.0, 0.0)},
                "chest": {"rot": (-4.0, 0.0, 0.0)},
                "neck": {"rot": (-12.0, 0.0, 0.0)},
                "neck_02": {"rot": (-10.0, 0.0, 0.0)},
                "neck_03": {"rot": (-8.0, 0.0, 0.0)},
                "head": {"rot": (-18.0, 0.0, 0.0)},
                "jaw": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (48.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (48.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, 16.0)},
                "tail_02": {"rot": (6.0, 0.0, 20.0)},
            }),
            (41, {
                # Blissful crescent-eye treetop savor!
                "hips": {"loc": (0.0, 0.0, 0.002), "rot": (0.0, 0.0, 0.0)},
                "chest": {"rot": (-1.0, 0.0, 0.0)},
                "neck": {"rot": (-2.0, 0.0, 4.0)},
                "neck_02": {"rot": (-2.0, 0.0, 4.0)},
                "neck_03": {"rot": (0.0, 0.0, 3.0)},
                "head": {"rot": (-6.0, 0.0, 6.0)},
                "jaw": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (78.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (78.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, -14.0)},
                "tail_02": {"rot": (6.0, 0.0, -18.0)},
            }),
            (48, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "chest": {"rot": (0.0, 0.0, 0.0)},
                "neck": {"rot": (0.0, 0.0, 0.0)},
                "neck_02": {"rot": (0.0, 0.0, 0.0)},
                "neck_03": {"rot": (0.0, 0.0, 0.0)},
                "head": {"rot": (0.0, 0.0, 0.0)},
                "jaw": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (0.0, 0.0, 0.0)},
                "tail_02": {"rot": (0.0, 0.0, 0.0)},
            }),
        ],
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.35, "puff_cheeks": 0.0}),
            (8, {"happy_smile": 0.65, "puff_cheeks": 0.70}),
            (14, {"happy_smile": 0.72, "puff_cheeks": 0.82}),
            (19, {"happy_smile": 0.75, "puff_cheeks": 0.72}),
            (25, {"happy_smile": 0.80, "puff_cheeks": 0.85}),
            (31, {"happy_smile": 0.85, "puff_cheeks": 0.75}),
            (35, {"happy_smile": 0.94, "puff_cheeks": 0.0, "blink_crescent": 0.45}),
            (41, {"happy_smile": 1.0, "puff_cheeks": 0.0, "blink_crescent": 0.88}),
            (48, {"happy_smile": 0.35, "puff_cheeks": 0.0, "blink_crescent": 0.0}),
        ],
    )

    # 27. NECK_HUG (40f loop = warm sweeping Cozy Long-Neck Hug with 4-frame neck-wave overlap & crescent eyes!)
    _hug_start = {
        "hips": {"loc": (0.004, 0.0, -0.004), "rot": (3.5, 2.0, 2.5)},
        "chest": {"rot": (2.0, 2.0, 3.0)},
        "neck": {"rot": (22.0, 9.0, 15.0)},
        "neck_02": {"rot": (16.0, 11.0, 19.0)},
        "neck_03": {"rot": (10.0, 9.0, 15.0)},
        "head": {"rot": (8.0, 11.0, 11.0)},
        "eyelid_L": {"rot": (85.0, 0.0, 0.0)},
        "eyelid_R": {"rot": (85.0, 0.0, 0.0)},
        "tail_01": {"rot": (6.0, 0.0, 16.0)},
        "tail_02": {"rot": (6.0, 0.0, 22.0)},
        "tail_03": {"rot": (4.0, 0.0, 18.0)},
    }
    _build_clip(
        arm_obj,
        "neck_hug",
        40,
        [
            (1, _hug_start),
            (10, {
                "hips": {"loc": (0.0, -0.004, 0.001), "rot": (2.0, 0.0, 0.0)},
                "neck": {"rot": (26.0, 0.0, 0.0)},
                "neck_02": {"rot": (19.0, 4.0, 6.0)},
                "neck_03": {"rot": (12.0, 6.0, 8.0)},
                "head": {"rot": (10.0, 6.0, 6.0)},
            }),
            (20, {
                "hips": {"loc": (-0.004, -0.003, -0.004), "rot": (3.5, -2.0, -2.5)},
                "chest": {"rot": (2.0, -2.0, -3.0)},
                "neck": {"rot": (22.0, -9.0, -15.0)},
                "neck_02": {"rot": (16.0, -11.0, -19.0)},
                "neck_03": {"rot": (10.0, -9.0, -15.0)},
                "head": {"rot": (8.0, -11.0, -11.0)},
                "eyelid_L": {"rot": (90.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (90.0, 0.0, 0.0)},
                "tail_01": {"rot": (6.0, 0.0, -16.0)},
                "tail_02": {"rot": (6.0, 0.0, -22.0)},
                "tail_03": {"rot": (4.0, 0.0, -18.0)},
            }),
            (30, {
                "hips": {"loc": (0.0, -0.004, 0.001), "rot": (2.0, 0.0, 0.0)},
                "neck": {"rot": (26.0, 0.0, 0.0)},
                "neck_02": {"rot": (19.0, -4.0, -6.0)},
                "neck_03": {"rot": (12.0, -6.0, -8.0)},
                "head": {"rot": (10.0, -6.0, -6.0)},
            }),
            (40, _hug_start),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 1.0, "blink_crescent": 1.0}),
            (20, {"happy_smile": 1.0, "blink_crescent": 1.0}),
            (40, {"happy_smile": 1.0, "blink_crescent": 1.0}),
        ],
    )

    # 28. RING_CATCH (34f = eager forward scoop to thread the Flower Ring -> snappy proud upward catch -> double joyful ring-shimmy!)
    _build_clip(
        arm_obj,
        "ring_catch",
        34,
        [
            (1, {"neck": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}}),
            (7, {
                "hips": {"loc": (0.0, -0.010, -0.005), "rot": (5.0, 0.0, 0.0)},
                "chest": {"rot": (5.0, 0.0, 0.0)},
                "neck": {"rot": (30.0, 0.0, 0.0)},
                "neck_02": {"rot": (18.0, 0.0, 0.0)},
                "neck_03": {"rot": (10.0, 0.0, 0.0)},
                "head": {"rot": (-20.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (10.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-12.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (10.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-12.0, 0.0, 0.0)},
            }),
            (14, {
                # Snappy proud upward catch whip!
                "hips": {"loc": (0.0, 0.0, 0.014), "rot": (-6.0, 0.0, 0.0)},
                "chest": {"rot": (-6.0, 0.0, 0.0)},
                "neck": {"rot": (-14.0, 10.0, 12.0)},
                "neck_02": {"rot": (-12.0, -10.0, -12.0)},
                "neck_03": {"rot": (-8.0, 10.0, 10.0)},
                "head": {"rot": (-14.0, 12.0, 10.0)},
                "jaw": {"rot": (24.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, 18.0)},
                "tail_02": {"rot": (10.0, 0.0, 22.0)},
            }),
            (21, {
                # Celebratory opposing S-wave ring-shimmy!
                "hips": {"loc": (0.0, 0.0, 0.008), "rot": (-3.0, 0.0, 0.0)},
                "neck": {"rot": (-8.0, -12.0, -14.0)},
                "neck_02": {"rot": (-6.0, 14.0, 16.0)},
                "neck_03": {"rot": (-4.0, -12.0, -14.0)},
                "head": {"rot": (-8.0, -12.0, -10.0)},
                "jaw": {"rot": (18.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, -18.0)},
                "tail_02": {"rot": (10.0, 0.0, -22.0)},
            }),
            (27, {
                "hips": {"loc": (0.0, 0.0, 0.003), "rot": (0.0, 0.0, 0.0)},
                "neck": {"rot": (2.0, 6.0, 6.0)},
                "neck_02": {"rot": (2.0, -6.0, -6.0)},
                "head": {"rot": (-2.0, 6.0, 6.0)},
                "jaw": {"rot": (8.0, 0.0, 0.0)},
            }),
            (34, {"hips": {"loc": (0.0, 0.0, 0.0)}, "chest": {"rot": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)}, "neck_02": {"rot": (0.0, 0.0, 0.0)}, "neck_03": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)}}),
        ],
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.4}), (16, {"happy_smile": 1.0}), (34, {"happy_smile": 0.4})],
    )

    # 29. STOMP_DANCE (24f seamless loop = 1.00s cycle: Left stomp at f10=375ms, Right stomp at f22=875ms -> 4 synced beats over 2.05s with ZERO freeze!)
    _stomp_base = {
        "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
        "chest": {"rot": (0.0, 0.0, 0.0)},
        "neck": {"rot": (0.0, 0.0, 0.0)},
        "neck_02": {"rot": (0.0, 0.0, 0.0)},
        "neck_03": {"rot": (0.0, 0.0, 0.0)},
        "head": {"rot": (0.0, 0.0, 0.0)},
        "jaw": {"rot": (8.0, 0.0, 0.0)},
        "front_upper_L": {"rot": (0.0, 0.0, 0.0)},
        "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
        "front_foot_L": {"rot": (0.0, 0.0, 0.0)},
        "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
        "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
        "front_foot_R": {"rot": (0.0, 0.0, 0.0)},
        "tail_01": {"rot": (6.0, 0.0, 0.0)},
        "tail_02": {"rot": (4.0, 0.0, 0.0)},
    }
    _build_clip(
        arm_obj,
        "stomp_dance",
        24,
        [
            (1, _stomp_base),
            (6, {
                # HIGH BENT-KNEE LEFT PAW WIND-UP!
                "hips": {"loc": (-0.009, 0.0, 0.012), "rot": (-6.0, 6.0, 7.0)},
                "chest": {"rot": (-6.0, 4.0, 6.0)},
                "neck": {"rot": (-12.0, 8.0, 10.0)},
                "neck_02": {"rot": (-8.0, 6.0, 8.0)},
                "neck_03": {"rot": (-4.0, 4.0, 6.0)},
                "head": {"rot": (-10.0, 10.0, 8.0)},
                "front_upper_L": {"rot": (54.0, 0.0, -4.0)},
                "front_lower_L": {"rot": (-56.0, 0.0, 0.0)},
                "front_foot_L": {"rot": (24.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, -16.0)},
                "tail_02": {"rot": (10.0, 0.0, -20.0)},
            }),
            (10, {
                # SNAPPY LEFT STOMP IMPACT (f10 = 375ms)!
                "hips": {"loc": (0.003, 0.0, -0.006), "rot": (5.5, -2.0, -2.0)},
                "chest": {"rot": (5.5, -2.0, -2.0)},
                "neck": {"rot": (12.0, -2.0, -4.0)},
                "neck_02": {"rot": (6.0, 0.0, 0.0)},
                "head": {"rot": (-6.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
                "front_foot_L": {"rot": (0.0, 0.0, 0.0)},
                "jaw": {"rot": (20.0, 0.0, 0.0)},
            }),
            (12, {
                # Delayed neck-whip follow-through after left stomp!
                "neck_02": {"rot": (12.0, -4.0, -6.0)},
                "neck_03": {"rot": (10.0, -4.0, -6.0)},
                "head": {"rot": (8.0, -6.0, -4.0)},
            }),
            (18, {
                # HIGH BENT-KNEE RIGHT PAW WIND-UP!
                "hips": {"loc": (0.009, 0.0, 0.012), "rot": (-6.0, -6.0, -7.0)},
                "chest": {"rot": (-6.0, -4.0, -6.0)},
                "neck": {"rot": (-12.0, -8.0, -10.0)},
                "neck_02": {"rot": (-8.0, -6.0, -8.0)},
                "neck_03": {"rot": (-4.0, -4.0, -6.0)},
                "head": {"rot": (-10.0, -10.0, -8.0)},
                "front_upper_R": {"rot": (54.0, 0.0, 4.0)},
                "front_lower_R": {"rot": (-56.0, 0.0, 0.0)},
                "front_foot_R": {"rot": (24.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, 16.0)},
                "tail_02": {"rot": (10.0, 0.0, 20.0)},
            }),
            (22, {
                # SNAPPY RIGHT STOMP IMPACT (f22 = 875ms)!
                "hips": {"loc": (-0.003, 0.0, -0.006), "rot": (5.5, 2.0, 2.0)},
                "chest": {"rot": (5.5, 2.0, 2.0)},
                "neck": {"rot": (12.0, 2.0, 4.0)},
                "neck_02": {"rot": (6.0, 0.0, 0.0)},
                "head": {"rot": (-6.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "front_foot_R": {"rot": (0.0, 0.0, 0.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
            }),
            (24, _stomp_base),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.6}), (10, {"happy_smile": 1.0}), (22, {"happy_smile": 1.0}), (24, {"happy_smile": 0.6})],
    )

    # 30. TABLE_PEEK (52f loop = grounded proud stance craning long neck gracefully OVER table/couch edge with curious scan & double-blink!)
    _peek_start = {
        "hips": {"loc": (0.003, 0.0, 0.006), "rot": (-4.0, 0.0, 1.5)},
        "chest": {"rot": (-3.0, 0.0, 1.5)},
        "neck": {"rot": (18.0, 2.0, 5.0)},
        "neck_02": {"rot": (14.0, 4.0, 7.0)},
        "neck_03": {"rot": (10.0, 4.0, 5.0)},
        "head": {"rot": (-26.0, 12.0, 10.0)},
        "tail_01": {"rot": (5.0, 0.0, -12.0)},
        "tail_02": {"rot": (5.0, 0.0, -16.0)},
        "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
        "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
    }
    _build_clip(
        arm_obj,
        "table_peek",
        52,
        [
            (1, _peek_start),
            (18, {
                "hips": {"loc": (-0.003, 0.0, 0.009), "rot": (-5.0, 0.0, -1.5)},
                "chest": {"rot": (-4.0, 0.0, -1.5)},
                "neck": {"rot": (20.0, -2.0, -5.0)},
                "neck_02": {"rot": (15.0, -4.0, -7.0)},
                "neck_03": {"rot": (11.0, -4.0, -5.0)},
                "head": {"rot": (-24.0, -14.0, -10.0)},
                "tail_01": {"rot": (5.0, 0.0, 14.0)},
                "tail_02": {"rot": (5.0, 0.0, 18.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
            }),
            (29, {"eyelid_L": {"rot": (0.0, 0.0, 0.0)}, "eyelid_R": {"rot": (0.0, 0.0, 0.0)}}),
            (32, {
                "hips": {"loc": (0.0, 0.0, 0.007), "rot": (-4.5, 0.0, 0.0)},
                "neck": {"rot": (18.0, 0.0, 2.0)},
                "neck_02": {"rot": (14.0, 0.0, 3.0)},
                "neck_03": {"rot": (10.0, 0.0, 2.0)},
                "head": {"rot": (-25.0, 5.0, 5.0)},
                "eyelid_L": {"rot": (90.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (90.0, 0.0, 0.0)},
            }),
            (36, {"eyelid_L": {"rot": (0.0, 0.0, 0.0)}, "eyelid_R": {"rot": (0.0, 0.0, 0.0)}}),
            (52, _peek_start),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.55}), (26, {"happy_smile": 0.78}), (52, {"happy_smile": 0.55})],
    )

    # 31. BAND_JAM (24f / 1.00s seamless 120 BPM loop — graceful figure-8 long-neck chime sway & gentle bass foot-taps!)
    _brachio_jam_base = {
        "hips": {"loc": (0.0, 0.0, 0.004), "rot": (0.0, 0.0, 0.0)},
        "chest": {"rot": (0.0, 0.0, 0.0)},
        "neck": {"rot": (4.0, 0.0, 0.0)},
        "neck_02": {"rot": (3.0, 0.0, 0.0)},
        "neck_03": {"rot": (2.0, 0.0, 0.0)},
        "head": {"rot": (-4.0, 0.0, 0.0)},
        "jaw": {"rot": (10.0, 0.0, 0.0)},
        "front_upper_L": {"rot": (0.0, 0.0, 0.0)},
        "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
        "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
        "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
        "tail_01": {"rot": (6.0, 0.0, 0.0)},
        "tail_02": {"rot": (4.0, 0.0, 0.0)},
    }
    _build_clip(
        arm_obj,
        "band_jam",
        24,
        [
            (1, _brachio_jam_base),
            (6, {
                # Sweeps long neck gracefully LEFT across the Golden Bamboo Chimes + gentle left foot-tap!
                "hips": {"loc": (-0.006, 0.0, 0.009), "rot": (-3.0, 4.0, 4.0)},
                "chest": {"rot": (-3.0, 3.0, 4.0)},
                "neck": {"rot": (8.0, 10.0, 12.0)},
                "neck_02": {"rot": (6.0, 10.0, 10.0)},
                "neck_03": {"rot": (4.0, 8.0, 8.0)},
                "head": {"rot": (-10.0, 12.0, 8.0)},
                "jaw": {"rot": (18.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (28.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-30.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, -14.0)},
                "tail_02": {"rot": (6.0, 0.0, -18.0)},
            }),
            (12, {
                "hips": {"loc": (0.0, 0.0, 0.003), "rot": (2.0, 0.0, 0.0)},
                "chest": {"rot": (2.0, 0.0, 0.0)},
                "neck": {"rot": (12.0, 0.0, 0.0)},
                "neck_02": {"rot": (8.0, 0.0, 0.0)},
                "neck_03": {"rot": (6.0, 0.0, 0.0)},
                "head": {"rot": (-14.0, 0.0, 0.0)},
                "jaw": {"rot": (12.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (6.0, 0.0, 0.0)},
                "tail_02": {"rot": (4.0, 0.0, 0.0)},
            }),
            (18, {
                # Sweeps long neck gracefully RIGHT across the Golden Bamboo Chimes + gentle right foot-tap!
                "hips": {"loc": (0.006, 0.0, 0.009), "rot": (-3.0, -4.0, -4.0)},
                "chest": {"rot": (-3.0, -3.0, -4.0)},
                "neck": {"rot": (8.0, -10.0, -12.0)},
                "neck_02": {"rot": (6.0, -10.0, -10.0)},
                "neck_03": {"rot": (4.0, -8.0, -8.0)},
                "head": {"rot": (-10.0, -12.0, -8.0)},
                "jaw": {"rot": (18.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (28.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-30.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, 14.0)},
                "tail_02": {"rot": (6.0, 0.0, 18.0)},
            }),
            (24, _brachio_jam_base),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.75}), (6, {"happy_smile": 1.0, "blink_crescent": 0.45}), (18, {"happy_smile": 1.0, "blink_crescent": 0.45}), (24, {"happy_smile": 0.75})],
    )

    # 32. BUDDY_BOOP (44f / 1.83s — graceful swan-curve long-neck bow -> blissful cheek nuzzle -> joyful neck lift!)
    _brachio_neutral_boop = {
        "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
        "spine": {"rot": (0.0, 0.0, 0.0)},
        "chest": {"rot": (0.0, 0.0, 0.0)},
        "neck": {"rot": (0.0, 0.0, 0.0)},
        "neck_02": {"rot": (0.0, 0.0, 0.0)},
        "neck_03": {"rot": (0.0, 0.0, 0.0)},
        "head": {"rot": (0.0, 0.0, 0.0)},
        "jaw": {"rot": (0.0, 0.0, 0.0)},
        "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
        "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
        "front_upper_L": {"rot": (0.0, 0.0, 0.0)},
        "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
        "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
        "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
        "tail_01": {"rot": (0.0, 0.0, 0.0)},
        "tail_02": {"rot": (0.0, 0.0, 0.0)},
        "tail_03": {"rot": (0.0, 0.0, 0.0)},
    }
    _build_clip(
        arm_obj,
        "buddy_boop",
        44,
        [
            (1, _brachio_neutral_boop),
            (8, {
                # Gentle proud anticipation rise before curving down to boop!
                "hips": {"loc": (0.0, 0.006, 0.005), "rot": (-4.0, 0.0, 0.0)},
                "chest": {"rot": (-4.0, 0.0, 0.0)},
                "neck": {"rot": (-8.0, 0.0, 2.0)},
                "neck_02": {"rot": (-6.0, 0.0, 3.0)},
                "neck_03": {"rot": (-4.0, 0.0, 2.0)},
                "head": {"rot": (-4.0, 6.0, 4.0)},
                "jaw": {"rot": (8.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, -12.0)},
                "tail_02": {"rot": (6.0, 0.0, -16.0)},
                "tail_03": {"rot": (4.0, 0.0, -14.0)},
            }),
            (16, {
                # Graceful swan-curve forward reach & tender snout-boop with blissful crescent eyes!
                "hips": {"loc": (0.0, -0.010, 0.003), "rot": (3.0, 0.0, 0.0)},
                "chest": {"rot": (3.0, 0.0, 0.0)},
                "neck": {"rot": (15.0, 0.0, 4.0)},
                "neck_02": {"rot": (12.0, 0.0, 6.0)},
                "neck_03": {"rot": (9.0, 0.0, 4.0)},
                "head": {"rot": (-18.0, 6.0, 6.0)},
                "jaw": {"rot": (6.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (88.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (88.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, 20.0)},
                "tail_02": {"rot": (12.0, 0.0, 24.0)},
                "tail_03": {"rot": (10.0, 0.0, 22.0)},
            }),
            (22, {
                # Sweet left-sway neck nuzzle!
                "hips": {"loc": (0.005, -0.009, 0.004), "rot": (2.5, -3.0, -3.0)},
                "chest": {"rot": (2.5, 2.0, 2.0)},
                "neck": {"rot": (14.0, -6.0, -8.0)},
                "neck_02": {"rot": (11.0, -8.0, -10.0)},
                "neck_03": {"rot": (8.0, -6.0, -8.0)},
                "head": {"rot": (-15.0, -12.0, -10.0)},
                "jaw": {"rot": (8.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (88.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (88.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, -22.0)},
                "tail_02": {"rot": (12.0, 0.0, -26.0)},
                "tail_03": {"rot": (10.0, 0.0, -24.0)},
            }),
            (28, {
                # Sweet right-sway neck nuzzle!
                "hips": {"loc": (-0.005, -0.008, 0.004), "rot": (2.5, 3.0, 3.0)},
                "chest": {"rot": (2.5, -2.0, -2.0)},
                "neck": {"rot": (13.0, 6.0, 8.0)},
                "neck_02": {"rot": (10.0, 8.0, 10.0)},
                "neck_03": {"rot": (7.0, 6.0, 8.0)},
                "head": {"rot": (-14.0, 12.0, 10.0)},
                "jaw": {"rot": (12.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (86.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (86.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, 22.0)},
                "tail_02": {"rot": (12.0, 0.0, 26.0)},
                "tail_03": {"rot": (10.0, 0.0, 24.0)},
            }),
            (35, {
                # Joyful tall skyward neck perk & happy chirp!
                "hips": {"loc": (0.0, 0.004, 0.014), "rot": (-6.0, 0.0, 0.0)},
                "chest": {"rot": (-5.0, 0.0, 0.0)},
                "neck": {"rot": (-14.0, 0.0, 0.0)},
                "neck_02": {"rot": (-10.0, 0.0, 0.0)},
                "neck_03": {"rot": (-6.0, 0.0, 0.0)},
                "head": {"rot": (-6.0, 6.0, 6.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (20.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-22.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, -16.0)},
                "tail_02": {"rot": (10.0, 0.0, -20.0)},
                "tail_03": {"rot": (8.0, 0.0, -16.0)},
            }),
            (44, _brachio_neutral_boop),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.4}),
            (16, {"happy_smile": 1.0, "blink_crescent": 0.85}),
            (28, {"happy_smile": 1.0, "blink_crescent": 0.9}),
            (35, {"happy_smile": 1.0, "blink_crescent": 0.0}),
            (44, {"happy_smile": 0.4}),
        ],
    )

    # 33. BUDDY_CHEER (28f / 1.17s seamless loop — joyful swaying long-neck cheer wave + alternating happy foot-taps!)
    _brachio_cheer_base = {
        "hips": {"loc": (0.0, 0.0, 0.005), "rot": (0.0, 0.0, 0.0)},
        "chest": {"rot": (0.0, 0.0, 0.0)},
        "neck": {"rot": (2.0, 0.0, 0.0)},
        "neck_02": {"rot": (2.0, 0.0, 0.0)},
        "neck_03": {"rot": (0.0, 0.0, 0.0)},
        "head": {"rot": (-4.0, 0.0, 0.0)},
        "jaw": {"rot": (10.0, 0.0, 0.0)},
        "front_upper_L": {"rot": (0.0, 0.0, 0.0)},
        "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
        "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
        "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
        "tail_01": {"rot": (10.0, 0.0, 0.0)},
        "tail_02": {"rot": (8.0, 0.0, 0.0)},
        "tail_03": {"rot": (6.0, 0.0, 0.0)},
    }
    _build_clip(
        arm_obj,
        "buddy_cheer",
        28,
        [
            (1, _brachio_cheer_base),
            (7, {
                # Left cheer-wave & happy left foot-lift (eyes & smile beaming forward!)
                "hips": {"loc": (-0.007, 0.0, 0.014), "rot": (-4.0, 5.0, 5.0)},
                "chest": {"rot": (-4.0, 4.0, 5.0)},
                "neck": {"rot": (-6.0, 10.0, 12.0)},
                "neck_02": {"rot": (-4.0, 10.0, 12.0)},
                "neck_03": {"rot": (-2.0, 8.0, 10.0)},
                "head": {"rot": (2.0, 12.0, 10.0)},
                "jaw": {"rot": (20.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (38.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-42.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, -22.0)},
                "tail_02": {"rot": (12.0, 0.0, -26.0)},
                "tail_03": {"rot": (10.0, 0.0, -24.0)},
            }),
            (14, {
                "hips": {"loc": (0.0, 0.0, 0.004), "rot": (3.0, 0.0, 0.0)},
                "chest": {"rot": (3.0, 0.0, 0.0)},
                "neck": {"rot": (6.0, 0.0, 0.0)},
                "neck_02": {"rot": (4.0, 0.0, 0.0)},
                "neck_03": {"rot": (2.0, 0.0, 0.0)},
                "head": {"rot": (-6.0, 0.0, 0.0)},
                "jaw": {"rot": (8.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, 0.0)},
                "tail_02": {"rot": (8.0, 0.0, 0.0)},
                "tail_03": {"rot": (6.0, 0.0, 0.0)},
            }),
            (21, {
                # Right cheer-wave & happy right foot-lift (eyes & smile beaming forward!)
                "hips": {"loc": (0.007, 0.0, 0.014), "rot": (-4.0, -5.0, -5.0)},
                "chest": {"rot": (-4.0, -4.0, -5.0)},
                "neck": {"rot": (-6.0, -10.0, -12.0)},
                "neck_02": {"rot": (-4.0, -10.0, -12.0)},
                "neck_03": {"rot": (-2.0, -8.0, -10.0)},
                "head": {"rot": (2.0, -12.0, -10.0)},
                "jaw": {"rot": (20.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (38.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-42.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, 22.0)},
                "tail_02": {"rot": (12.0, 0.0, 26.0)},
                "tail_03": {"rot": (10.0, 0.0, 24.0)},
            }),
            (28, _brachio_cheer_base),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.85}),
            (7, {"happy_smile": 1.0}),
            (14, {"happy_smile": 0.9, "blink_crescent": 0.45}),
            (21, {"happy_smile": 1.0}),
            (28, {"happy_smile": 0.85}),
        ],
    )

    # 34. PARADE_MARCH (24f / 1.00s seamless loop — bouncy gentle-giant marching prance with graceful swaying neck!)
    _brachio_parade_base = {
        "hips": {"loc": (0.007, 0.0, 0.012), "rot": (-1.0, 4.5, 5.0)},
        "spine": {"rot": (0.0, 0.0, -4.0)},
        "chest": {"rot": (-2.0, -4.5, -5.0)},
        "neck": {"rot": (4.0, -4.0, -6.0)},
        "neck_02": {"rot": (-3.0, -5.0, -6.0)},
        "neck_03": {"rot": (-2.0, -4.0, -5.0)},
        "head": {"rot": (-4.0, -6.0, -6.0)},
        "jaw": {"rot": (12.0, 0.0, 0.0)},
        "front_upper_L": {"rot": (26.0, 0.0, 0.0)},
        "front_lower_L": {"rot": (-16.0, 0.0, 0.0)},
        "front_foot_L": {"rot": (-6.0, 0.0, 0.0)},
        "front_upper_R": {"rot": (-14.0, 0.0, 0.0)},
        "front_lower_R": {"rot": (-10.0, 0.0, 0.0)},
        "front_foot_R": {"rot": (8.0, 0.0, 0.0)},
        "thigh_L": {"rot": (-14.0, 0.0, 0.0)},
        "shin_L": {"rot": (8.0, 0.0, 0.0)},
        "foot_L": {"rot": (4.0, 0.0, 0.0)},
        "thigh_R": {"rot": (24.0, 0.0, 0.0)},
        "shin_R": {"rot": (-14.0, 0.0, 0.0)},
        "foot_R": {"rot": (-6.0, 0.0, 0.0)},
        "tail_01": {"rot": (10.0, 0.0, -18.0)},
        "tail_02": {"rot": (8.0, 0.0, -22.0)},
        "tail_03": {"rot": (6.0, 0.0, -18.0)},
    }
    _build_clip(
        arm_obj,
        "parade_march",
        24,
        [
            (1, _brachio_parade_base),
            (6, {
                "hips": {"loc": (0.0, 0.0, 0.020), "rot": (-3.0, 0.0, 0.0)},
                "spine": {"rot": (-2.0, 0.0, 0.0)},
                "chest": {"rot": (-3.0, 0.0, 0.0)},
                "neck": {"rot": (-6.0, 0.0, 0.0)},
                "neck_02": {"rot": (-3.0, 0.0, 0.0)},
                "neck_03": {"rot": (-2.0, 0.0, 0.0)},
                "head": {"rot": (-4.0, 0.0, 0.0)},
                "jaw": {"rot": (16.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (4.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-4.0, 0.0, 0.0)},
                "front_foot_L": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (24.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-38.0, 0.0, 0.0)},
                "front_foot_R": {"rot": (14.0, 0.0, 0.0)},
                "thigh_L": {"rot": (18.0, 0.0, 0.0)},
                "shin_L": {"rot": (-34.0, 0.0, 0.0)},
                "foot_L": {"rot": (12.0, 0.0, 0.0)},
                "thigh_R": {"rot": (4.0, 0.0, 0.0)},
                "shin_R": {"rot": (-4.0, 0.0, 0.0)},
                "foot_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, 4.0)},
                "tail_02": {"rot": (10.0, 0.0, -6.0)},
                "tail_03": {"rot": (8.0, 0.0, -14.0)},
            }),
            (12, {
                "hips": {"loc": (-0.007, 0.0, 0.012), "rot": (-1.0, -4.5, -5.0)},
                "spine": {"rot": (0.0, 0.0, 4.0)},
                "chest": {"rot": (-2.0, 4.5, 5.0)},
                "neck": {"rot": (4.0, 4.0, 6.0)},
                "neck_02": {"rot": (-3.0, 5.0, 6.0)},
                "neck_03": {"rot": (-2.0, 4.0, 5.0)},
                "head": {"rot": (-4.0, 6.0, 6.0)},
                "jaw": {"rot": (12.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (-14.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-10.0, 0.0, 0.0)},
                "front_foot_L": {"rot": (8.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (26.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-16.0, 0.0, 0.0)},
                "front_foot_R": {"rot": (-6.0, 0.0, 0.0)},
                "thigh_L": {"rot": (24.0, 0.0, 0.0)},
                "shin_L": {"rot": (-14.0, 0.0, 0.0)},
                "foot_L": {"rot": (-6.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-14.0, 0.0, 0.0)},
                "shin_R": {"rot": (8.0, 0.0, 0.0)},
                "foot_R": {"rot": (4.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, 18.0)},
                "tail_02": {"rot": (8.0, 0.0, 22.0)},
                "tail_03": {"rot": (6.0, 0.0, 18.0)},
            }),
            (18, {
                "hips": {"loc": (0.0, 0.0, 0.020), "rot": (-3.0, 0.0, 0.0)},
                "spine": {"rot": (-2.0, 0.0, 0.0)},
                "chest": {"rot": (-3.0, 0.0, 0.0)},
                "neck": {"rot": (-6.0, 0.0, 0.0)},
                "neck_02": {"rot": (-3.0, 0.0, 0.0)},
                "neck_03": {"rot": (-2.0, 0.0, 0.0)},
                "head": {"rot": (-4.0, 0.0, 0.0)},
                "jaw": {"rot": (16.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (24.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-38.0, 0.0, 0.0)},
                "front_foot_L": {"rot": (14.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (4.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-4.0, 0.0, 0.0)},
                "front_foot_R": {"rot": (0.0, 0.0, 0.0)},
                "thigh_L": {"rot": (4.0, 0.0, 0.0)},
                "shin_L": {"rot": (-4.0, 0.0, 0.0)},
                "foot_L": {"rot": (0.0, 0.0, 0.0)},
                "thigh_R": {"rot": (18.0, 0.0, 0.0)},
                "shin_R": {"rot": (-34.0, 0.0, 0.0)},
                "foot_R": {"rot": (12.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, -4.0)},
                "tail_02": {"rot": (10.0, 0.0, 6.0)},
                "tail_03": {"rot": (8.0, 0.0, 14.0)},
            }),
            (24, _brachio_parade_base),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.85}), (6, {"happy_smile": 1.0}), (18, {"happy_smile": 1.0}), (24, {"happy_smile": 0.85})],
    )

    # 35. PHOTO_POSE (48f / 2.00s — storybook heart-curve long-neck selfie dip + dreamy smile & cheeky single-eye wink!)
    _build_clip(
        arm_obj,
        "photo_pose",
        48,
        [
            (1, _brachio_neutral_boop),
            (6, {
                "hips": {"loc": (0.0, 0.0, -0.003), "rot": (3.0, 0.0, 0.0)},
                "neck": {"rot": (-6.0, 0.0, 0.0)},
                "neck_02": {"rot": (-4.0, 0.0, 0.0)},
            }),
            (13, {
                # GRACEFUL HEART-CURVE NECK SELFIE POSE (3 standing feet solidly grounded, dainty left-hoof curtsy!)
                "hips": {"loc": (0.004, 0.0, 0.002), "rot": (-1.5, -3.5, -3.0)},
                "chest": {"rot": (-2.0, -2.5, -3.0)},
                "neck": {"rot": (8.0, 8.0, 14.0)},
                "neck_02": {"rot": (10.0, 10.0, 14.0)},
                "neck_03": {"rot": (8.0, 8.0, 10.0)},
                "head": {"rot": (-18.0, 12.0, 10.0)},
                "jaw": {"rot": (18.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (34.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-42.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, -20.0)},
                "tail_02": {"rot": (12.0, 0.0, -24.0)},
                "tail_03": {"rot": (10.0, 0.0, -22.0)},
            }),
            (22, {
                "hips": {"loc": (0.004, 0.0, 0.002), "rot": (-2.0, -3.5, -3.0)},
                "chest": {"rot": (-2.0, -2.5, -3.0)},
                "neck": {"rot": (9.0, 10.0, 16.0)},
                "neck_02": {"rot": (11.0, 12.0, 16.0)},
                "neck_03": {"rot": (9.0, 10.0, 12.0)},
                "head": {"rot": (-19.0, 14.0, 12.0)},
                "jaw": {"rot": (20.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (38.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-46.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, 16.0)},
                "tail_02": {"rot": (12.0, 0.0, 20.0)},
                "tail_03": {"rot": (10.0, 0.0, 18.0)},
            }),
            (26, {
                # CHEEKY SINGLE-EYE WINK! (L eye closes cleanly while R stays sparkling wide!)
                "hips": {"loc": (0.004, 0.0, 0.002), "rot": (-1.5, -3.5, -3.0)},
                "chest": {"rot": (-2.0, -2.5, -3.0)},
                "neck": {"rot": (9.0, 10.0, 16.0)},
                "neck_02": {"rot": (11.0, 12.0, 16.0)},
                "neck_03": {"rot": (9.0, 10.0, 12.0)},
                "head": {"rot": (-18.0, 16.0, 14.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (88.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (36.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-44.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, -18.0)},
                "tail_02": {"rot": (12.0, 0.0, -22.0)},
                "tail_03": {"rot": (10.0, 0.0, -20.0)},
            }),
            (32, {
                "hips": {"loc": (0.004, 0.0, 0.002), "rot": (-1.5, -3.5, -3.0)},
                "chest": {"rot": (-2.0, -2.5, -3.0)},
                "neck": {"rot": (9.0, 10.0, 16.0)},
                "neck_02": {"rot": (11.0, 12.0, 16.0)},
                "neck_03": {"rot": (9.0, 10.0, 12.0)},
                "head": {"rot": (-18.0, 16.0, 14.0)},
                "jaw": {"rot": (20.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (88.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (34.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-42.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, -20.0)},
                "tail_02": {"rot": (12.0, 0.0, -24.0)},
                "tail_03": {"rot": (10.0, 0.0, -20.0)},
            }),
            (38, {
                "hips": {"loc": (0.0, 0.0, 0.001), "rot": (-1.0, -2.0, -1.5)},
                "chest": {"rot": (-1.0, -1.0, -1.5)},
                "neck": {"rot": (4.0, 5.0, 8.0)},
                "neck_02": {"rot": (5.0, 6.0, 8.0)},
                "neck_03": {"rot": (4.0, 4.0, 6.0)},
                "head": {"rot": (-8.0, 8.0, 6.0)},
                "jaw": {"rot": (14.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (14.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-16.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, 12.0)},
                "tail_02": {"rot": (6.0, 0.0, 14.0)},
            }),
            (48, _brachio_neutral_boop),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.45}),
            (13, {"happy_smile": 1.0}),
            (26, {"happy_smile": 1.0}),
            (38, {"happy_smile": 0.95}),
            (48, {"happy_smile": 0.45}),
        ],
    )

    # 36. STARTLE_GIGGLE (44f / 1.83s — cartoon long-neck spring-coil startle -> curious peek -> giggly S-wave neck chuckle!)
    _build_clip(
        arm_obj,
        "startle_giggle",
        44,
        [
            (1, _brachio_neutral_boop),
            (4, {
                "hips": {"loc": (0.0, 0.004, -0.004), "rot": (3.0, 0.0, 0.0)},
                "neck": {"rot": (4.0, 0.0, 0.0)},
                "neck_02": {"rot": (4.0, 0.0, 0.0)},
            }),
            (9, {
                # BEAT 1 — CARTOON LONG-NECK SPRING-COIL STARTLE! Wide eyes, "Oh!!" gasp, dainty startled paw lift!
                "hips": {"loc": (0.0, 0.014, 0.016), "rot": (-4.0, 0.0, 0.0)},
                "chest": {"rot": (-4.0, 0.0, 0.0)},
                "neck": {"rot": (-12.0, 0.0, 0.0)},
                "neck_02": {"rot": (16.0, 0.0, 0.0)},
                "neck_03": {"rot": (-10.0, 0.0, 0.0)},
                "head": {"rot": (10.0, 0.0, 6.0)},
                "jaw": {"rot": (24.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (24.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-28.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (24.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-28.0, 0.0, 0.0)},
                "tail_01": {"rot": (-8.0, 0.0, 0.0)},
                "tail_02": {"rot": (-8.0, 0.0, 0.0)},
            }),
            (16, {
                # BEAT 2 — CURIOUS REALIZATION LONG-NECK PEEK!
                "hips": {"loc": (0.0, 0.002, 0.002), "rot": (2.0, 0.0, 0.0)},
                "chest": {"rot": (2.0, 0.0, 0.0)},
                "neck": {"rot": (6.0, 6.0, 8.0)},
                "neck_02": {"rot": (4.0, 8.0, 10.0)},
                "neck_03": {"rot": (2.0, 6.0, 8.0)},
                "head": {"rot": (-8.0, 12.0, 10.0)},
                "jaw": {"rot": (8.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, -12.0)},
                "tail_02": {"rot": (6.0, 0.0, -14.0)},
            }),
            (23, {
                # BEAT 3 — GIGGLY S-WAVE LONG-NECK CHUCKLE #1! Crescent eyes & happy foot-tap!
                "hips": {"loc": (-0.006, -0.002, 0.009), "rot": (-2.0, 4.0, 4.0)},
                "chest": {"rot": (-2.0, 3.0, 4.0)},
                "neck": {"rot": (6.0, -8.0, -10.0)},
                "neck_02": {"rot": (6.0, 10.0, 12.0)},
                "neck_03": {"rot": (4.0, -8.0, -10.0)},
                "head": {"rot": (-10.0, -10.0, -8.0)},
                "jaw": {"rot": (20.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (86.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (86.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (28.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-32.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, -22.0)},
                "tail_02": {"rot": (12.0, 0.0, -26.0)},
                "tail_03": {"rot": (10.0, 0.0, -22.0)},
            }),
            (28, {
                "hips": {"loc": (0.0, 0.0, 0.002), "rot": (1.5, 0.0, 0.0)},
                "chest": {"rot": (1.5, 0.0, 0.0)},
                "neck": {"rot": (4.0, 0.0, 0.0)},
                "neck_02": {"rot": (2.0, 0.0, 0.0)},
                "neck_03": {"rot": (0.0, 0.0, 0.0)},
                "head": {"rot": (-4.0, 0.0, 0.0)},
                "jaw": {"rot": (10.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (86.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (86.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, 6.0)},
                "tail_02": {"rot": (8.0, 0.0, 8.0)},
            }),
            (33, {
                # GIGGLY S-WAVE CHUCKLE #2! Mirror joyful ripple!
                "hips": {"loc": (0.006, -0.002, 0.010), "rot": (-2.0, -4.0, -4.0)},
                "chest": {"rot": (-2.0, -3.0, -4.0)},
                "neck": {"rot": (6.0, 8.0, 10.0)},
                "neck_02": {"rot": (6.0, -10.0, -12.0)},
                "neck_03": {"rot": (4.0, 8.0, 10.0)},
                "head": {"rot": (-10.0, 10.0, 8.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (86.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (86.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (28.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-32.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, 22.0)},
                "tail_02": {"rot": (12.0, 0.0, 26.0)},
                "tail_03": {"rot": (10.0, 0.0, 22.0)},
            }),
            (39, {
                "hips": {"loc": (0.0, 0.0, 0.002), "rot": (-1.0, 0.0, 0.0)},
                "chest": {"rot": (-1.0, 0.0, 0.0)},
                "neck": {"rot": (-2.0, 3.0, 4.0)},
                "neck_02": {"rot": (-2.0, 3.0, 4.0)},
                "neck_03": {"rot": (0.0, 2.0, 2.0)},
                "head": {"rot": (-2.0, 6.0, 6.0)},
                "jaw": {"rot": (12.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, -12.0)},
                "tail_02": {"rot": (6.0, 0.0, -14.0)},
            }),
            (44, _brachio_neutral_boop),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.4, "brow_fierce": 0.0}),
            (9, {"happy_smile": 0.1, "brow_fierce": 0.5, "blink_crescent": 0.0}),
            (16, {"happy_smile": 0.75, "brow_fierce": 0.0, "blink_crescent": 0.0}),
            (23, {"happy_smile": 1.0, "blink_crescent": 0.9}),
            (33, {"happy_smile": 1.0, "blink_crescent": 0.9}),
            (39, {"happy_smile": 1.0, "blink_crescent": 0.0}),
            (44, {"happy_smile": 0.4, "blink_crescent": 0.0}),
        ],
    )

    # 37. CUDDLE_NUZZLE (36f / 1.50s seamless loop — dreamy swan-drape long-neck side snuggle over buddy's shoulder!)
    _brachio_cuddle_base = {
        "hips": {"loc": (0.005, 0.0, 0.002), "rot": (2.0, -3.0, -4.0)},
        "chest": {"rot": (2.0, -3.0, -4.0)},
        "neck": {"rot": (12.0, -8.0, -12.0)},
        "neck_02": {"rot": (10.0, -10.0, -14.0)},
        "neck_03": {"rot": (8.0, -8.0, -10.0)},
        "head": {"rot": (-14.0, -10.0, -10.0)},
        "jaw": {"rot": (4.0, 0.0, 0.0)},
        "eyelid_L": {"rot": (86.0, 0.0, 0.0)},
        "eyelid_R": {"rot": (86.0, 0.0, 0.0)},
        "tail_01": {"rot": (10.0, 0.0, 14.0)},
        "tail_02": {"rot": (8.0, 0.0, 18.0)},
        "tail_03": {"rot": (6.0, 0.0, 14.0)},
    }
    _build_clip(
        arm_obj,
        "cuddle_nuzzle",
        36,
        [
            (1, _brachio_cuddle_base),
            (10, {
                "hips": {"loc": (0.008, -0.003, 0.003), "rot": (3.0, -4.0, -6.0)},
                "chest": {"rot": (3.0, -4.0, -6.0)},
                "neck": {"rot": (15.0, -10.0, -15.0)},
                "neck_02": {"rot": (12.0, -12.0, -18.0)},
                "neck_03": {"rot": (9.0, -10.0, -12.0)},
                "head": {"rot": (-16.0, -14.0, -14.0)},
                "jaw": {"rot": (6.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (88.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (88.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, -12.0)},
                "tail_02": {"rot": (10.0, 0.0, -16.0)},
                "tail_03": {"rot": (8.0, 0.0, -12.0)},
            }),
            (18, {
                "hips": {"loc": (0.003, 0.0, 0.001), "rot": (1.0, -2.0, -2.0)},
                "chest": {"rot": (1.0, -2.0, -2.0)},
                "neck": {"rot": (9.0, -6.0, -9.0)},
                "neck_02": {"rot": (8.0, -7.0, -10.0)},
                "neck_03": {"rot": (6.0, -6.0, -8.0)},
                "head": {"rot": (-10.0, -8.0, -8.0)},
                "jaw": {"rot": (8.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (86.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (86.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, 16.0)},
                "tail_02": {"rot": (8.0, 0.0, 20.0)},
                "tail_03": {"rot": (6.0, 0.0, 16.0)},
            }),
            (27, {
                "hips": {"loc": (0.007, -0.002, 0.003), "rot": (2.5, -4.0, -5.0)},
                "chest": {"rot": (2.5, -3.5, -5.0)},
                "neck": {"rot": (14.0, -9.0, -14.0)},
                "neck_02": {"rot": (11.0, -11.0, -16.0)},
                "neck_03": {"rot": (8.0, -9.0, -11.0)},
                "head": {"rot": (-15.0, -12.0, -12.0)},
                "jaw": {"rot": (6.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (88.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (88.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, -14.0)},
                "tail_02": {"rot": (10.0, 0.0, -18.0)},
                "tail_03": {"rot": (8.0, 0.0, -14.0)},
            }),
            (36, _brachio_cuddle_base),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.95, "blink_crescent": 0.9}),
            (18, {"happy_smile": 1.0, "blink_crescent": 0.95}),
            (36, {"happy_smile": 0.95, "blink_crescent": 0.9}),
        ],
    )

    # 38. PASS_TOSS (30f / 1.25s — graceful low long-neck scoop -> high-arc dome-boop launch at f11/0.42s -> proud tap!)
    _build_clip(
        arm_obj,
        "pass_toss",
        30,
        [
            (1, _brachio_neutral_boop),
            (6, {
                # Graceful low scoop loading the long neck spring!
                "hips": {"loc": (0.0, 0.008, -0.003), "rot": (4.0, 0.0, 0.0)},
                "chest": {"rot": (4.0, 0.0, 0.0)},
                "neck": {"rot": (18.0, 0.0, 0.0)},
                "neck_02": {"rot": (14.0, 0.0, 0.0)},
                "neck_03": {"rot": (10.0, 0.0, 0.0)},
                "head": {"rot": (-16.0, 0.0, 0.0)},
                "jaw": {"rot": (10.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, -14.0)},
                "tail_02": {"rot": (8.0, 0.0, -18.0)},
            }),
            (9, {
                "hips": {"loc": (0.0, 0.010, -0.004), "rot": (5.0, 0.0, 0.0)},
                "chest": {"rot": (5.0, 0.0, 0.0)},
                "neck": {"rot": (20.0, 0.0, 0.0)},
                "neck_02": {"rot": (16.0, 0.0, 0.0)},
                "neck_03": {"rot": (12.0, 0.0, 0.0)},
                "head": {"rot": (-18.0, 0.0, 0.0)},
                "jaw": {"rot": (12.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, 16.0)},
                "tail_02": {"rot": (10.0, 0.0, 20.0)},
            }),
            (13, {
                # HIGH-ARC LONG-NECK DOME-BOOP LAUNCH! (synced with 0.42s buddy_ball_pass!)
                "hips": {"loc": (0.0, -0.010, 0.012), "rot": (-5.0, 0.0, 0.0)},
                "chest": {"rot": (-5.0, 0.0, 0.0)},
                "neck": {"rot": (-14.0, 0.0, 4.0)},
                "neck_02": {"rot": (-10.0, 0.0, 4.0)},
                "neck_03": {"rot": (-6.0, 0.0, 4.0)},
                "head": {"rot": (-6.0, 6.0, 6.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (26.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-30.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, -20.0)},
                "tail_02": {"rot": (10.0, 0.0, -24.0)},
                "tail_03": {"rot": (8.0, 0.0, -20.0)},
            }),
            (20, {
                "hips": {"loc": (0.0, -0.004, 0.005), "rot": (-2.0, 0.0, 0.0)},
                "chest": {"rot": (-2.0, 0.0, 0.0)},
                "neck": {"rot": (-6.0, -4.0, -4.0)},
                "neck_02": {"rot": (-4.0, -4.0, -4.0)},
                "neck_03": {"rot": (-2.0, -4.0, -4.0)},
                "head": {"rot": (-2.0, -8.0, -6.0)},
                "jaw": {"rot": (14.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, 18.0)},
                "tail_02": {"rot": (8.0, 0.0, 22.0)},
            }),
            (30, _brachio_neutral_boop),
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

    # 39. tower_bash (44f / 1.833s one-shot) — Playful bowling-ball 3-segment neck sweep + happy stomp!
    _build_clip(
        arm_obj,
        "tower_bash",
        44,
        [
            (1, _brachio_neutral_boop),
            (7, {
                "hips": {"loc": (0.0, 0.005, -0.002), "rot": (2.0, 0.0, -3.0)},
                "chest": {"rot": (2.0, 0.0, -3.0)},
                "neck": {"rot": (8.0, -6.0, -10.0)},
                "neck_02": {"rot": (8.0, -6.0, -12.0)},
                "neck_03": {"rot": (6.0, -6.0, -10.0)},
                "head": {"rot": (-10.0, 8.0, 12.0)},
                "jaw": {"rot": (8.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, 14.0)},
                "tail_02": {"rot": (8.0, 0.0, 16.0)},
            }),
            (14, {
                # Graceful S-curve neck windup coiled low & right eyeing the crown star block!
                "hips": {"loc": (0.006, 0.010, -0.003), "rot": (4.0, 0.0, -5.0)},
                "chest": {"rot": (4.0, 0.0, -5.0)},
                "neck": {"rot": (16.0, -10.0, -16.0)},
                "neck_02": {"rot": (14.0, -10.0, -16.0)},
                "neck_03": {"rot": (10.0, -8.0, -14.0)},
                "head": {"rot": (-14.0, 12.0, 16.0)},
                "jaw": {"rot": (12.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, 20.0)},
                "tail_02": {"rot": (10.0, 0.0, 24.0)},
            }),
            (22, {
                # IMPACT PEAK (f22 = 0.92s): Sweeping long-neck dome-bonk arc straight through the blocks!
                "hips": {"loc": (-0.006, -0.016, 0.004), "rot": (3.0, 0.0, 6.0)},
                "chest": {"rot": (3.0, 0.0, 6.0)},
                "neck": {"rot": (10.0, 12.0, 16.0)},
                "neck_02": {"rot": (10.0, 12.0, 18.0)},
                "neck_03": {"rot": (8.0, 10.0, 16.0)},
                "head": {"rot": (4.0, 8.0, 12.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, -22.0)},
                "tail_02": {"rot": (12.0, 0.0, -26.0)},
                "tail_03": {"rot": (10.0, 0.0, -20.0)},
            }),
            (31, {
                # Proud gentle-giant neck lift + dainty front-foot happy stomp!
                "hips": {"loc": (0.0, -0.004, 0.012), "rot": (-4.0, 0.0, 0.0)},
                "chest": {"rot": (-4.0, 0.0, 0.0)},
                "neck": {"rot": (-8.0, -2.0, 4.0)},
                "neck_02": {"rot": (-6.0, -2.0, 4.0)},
                "neck_03": {"rot": (-4.0, -2.0, 4.0)},
                "head": {"rot": (-4.0, -6.0, -4.0)},
                "jaw": {"rot": (18.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (24.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-28.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, 20.0)},
                "tail_02": {"rot": (10.0, 0.0, 24.0)},
                "tail_03": {"rot": (8.0, 0.0, 18.0)},
            }),
            (38, {
                "hips": {"loc": (0.0, 0.0, 0.002), "rot": (-1.0, 0.0, 0.0)},
                "neck": {"rot": (-2.0, 0.0, -2.0)},
                "neck_02": {"rot": (-2.0, 0.0, -2.0)},
                "neck_03": {"rot": (-1.0, 0.0, -2.0)},
                "head": {"rot": (-1.0, 2.0, 2.0)},
                "jaw": {"rot": (10.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, -14.0)},
                "tail_02": {"rot": (8.0, 0.0, -16.0)},
            }),
            (44, _brachio_neutral_boop),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.45, "brow_fierce": 0.0, "blink_crescent": 0.0}),
            (14, {"happy_smile": 0.65, "brow_fierce": 0.35, "blink_crescent": 0.0}),
            (22, {"happy_smile": 1.0, "brow_fierce": 0.0, "blink_crescent": 0.0}),
            (31, {"happy_smile": 1.0, "brow_fierce": 0.0, "blink_crescent": 0.50}),
            (38, {"happy_smile": 0.75, "brow_fierce": 0.0, "blink_crescent": 0.0}),
            (44, {"happy_smile": 0.45, "brow_fierce": 0.0, "blink_crescent": 0.0}),
        ],
    )
