"""
Studio-Grade 29-Bone Quadruped Ceratopsian Armature & 28-Clip NLA Animation Contract
for Cozy Semi-Realistic Sunset Terracotta Baby Triceratops (trike_baby).
Compliant with docs/ASSET_PIPELINE.md and .agents/skills/studio-3d-asset-workflow/SKILL.md
(Three.js WebXR + Meta Quest 3 + Godot 4 OpenXR compatible).

Bone roll & space conventions:
- ALL -Y-facing axial bones (hips..head, jaw, eye-aligned eyelid_L/R) use align_up=(0, 0, -1) so:
    * `jaw` rotX > 0 (+18..+40 deg) opens the lower parrot beak cleanly DOWNWARD!
    * `eyelid_L/R` rotX > 0 (+80..+86 deg) closes upper eyelid hoods DOWNWARD along EYE_LOOK_L/R!
    * `head` rotX > 0 bows DOWNWARD (spar_paw / spar_boop), rotX < 0 tilts UPWARD!
- Front & hind legs use align_up=(0, -1, 0) so +rotX swings forward and -rotX swings backward on L/R.
- World-space root/hip translations are ALWAYS converted to bone-local space via
  `pb.bone.matrix_local.to_3x3().inverted() @ Vector(world_loc)` (crucial on horizontal -Y hips!).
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
    # Dedicated Triceratops Play-Spar, Melon Bowling & Frill Grooming clips:
    "spar_paw",
    "spar_boop",
    "frill_groom",
    "band_jam",
    # Dedicated Playdate Joy Pack social clips:
    "buddy_boop",
    "buddy_cheer",
    "parade_march",
    "photo_pose",
    "startle_giggle",
    "cuddle_nuzzle",
    "pass_toss",
    # Living Room Block Tower cheeky horn-boop bash clip:
    "tower_bash",
)

# Shared eye & eyelid centers/gaze vectors (imported by build_trike_baby.py for exact concentric rig!)
EYE_CENTER_L = Vector((0.050, -0.194, 0.190))
EYE_CENTER_R = Vector((-0.050, -0.194, 0.190))
EYE_LOOK_L = Vector((0.56, -0.82, 0.04)).normalized()
EYE_LOOK_R = Vector((-0.56, -0.82, 0.04)).normalized()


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
    add_bone("root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.05))
    add_bone("hips", (0.0, 0.068, 0.145), (0.0, 0.020, 0.165), parent="root", align_up=(0.0, 0.0, -1.0))
    add_bone("spine", (0.0, 0.020, 0.165), (0.0, -0.042, 0.172), parent="hips", connect=True, align_up=(0.0, 0.0, -1.0))
    add_bone("chest", (0.0, -0.042, 0.172), (0.0, -0.098, 0.168), parent="spine", connect=True, align_up=(0.0, 0.0, -1.0))
    add_bone("neck", (0.0, -0.098, 0.168), (0.0, -0.142, 0.176), parent="chest", connect=True, align_up=(0.0, 0.0, -1.0))
    add_bone("head", (0.0, -0.142, 0.176), (0.0, -0.228, 0.172), parent="neck", connect=True, align_up=(0.0, 0.0, -1.0))

    # Articulated lower parrot beak & eye-aligned soulful eyes/eyelids (+rotX ALWAYS moves DOWNWARD!)
    add_bone("jaw", (0.0, -0.180, 0.148), (0.0, -0.246, 0.138), parent="head", align_up=(0.0, 0.0, -1.0))
    add_bone("eye_L", EYE_CENTER_L, EYE_CENTER_L + EYE_LOOK_L * 0.022, parent="head")
    add_bone("eye_R", EYE_CENTER_R, EYE_CENTER_R + EYE_LOOK_R * 0.022, parent="head")
    add_bone("eyelid_L", EYE_CENTER_L, EYE_CENTER_L + EYE_LOOK_L * 0.022, parent="head", align_up=(0.0, 0.0, -1.0))
    add_bone("eyelid_R", EYE_CENTER_R, EYE_CENTER_R + EYE_LOOK_R * 0.022, parent="head", align_up=(0.0, 0.0, -1.0))

    # Mandatory attachment sockets (tuned for clean Explorer Hat, Cozy Scarf & Fetch Ball fit!)
    add_bone("socket_mouth", (0.0, -0.246, 0.150), (0.0, -0.272, 0.150), parent="head")
    add_bone("socket_hat", (0.0, -0.172, 0.262), (0.0, -0.172, 0.292), parent="head")
    add_bone("socket_neck", (0.0, -0.132, 0.136), (0.0, -0.162, 0.136), parent="chest")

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


def _get_action_fcurves(action, slot):
    """Blender 5.2 slotted-action F-curve accessor."""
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
    """Smooth Bezier handles with seamless cyclic wrap-around slope continuity on looping clips!"""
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
            # Convert world-space (x, y, z) into bone-local space (critical on horizontal -Y hips!)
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


def build_all_trike_animations(arm_obj, mesh_obj=None):
    bpy.context.scene.render.fps = 24
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"

    # 1. IDLE (58 frames loop = living cozy breathing, staggered frill sway, tail whip & brisk blink!)
    _build_clip(
        arm_obj,
        "idle",
        58,
        [
            (1, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "chest": {"rot": (0.0, 0.0, 0.0)},
                "head": {"rot": (0.0, 0.0, 0.0)},
                "jaw": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (0.0, 0.0, -7.0)},
                "tail_02": {"rot": (0.0, 0.0, -10.0)},
                "tail_03": {"rot": (0.0, 0.0, -8.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
            }),
            (20, {
                "hips": {"loc": (0.0, 0.0, 0.005), "rot": (-1.5, 0.0, 1.0)},
                "chest": {"rot": (-2.0, 0.0, 2.0)},
                "head": {"rot": (-2.0, 2.0, 2.5)},
                "tail_01": {"rot": (2.0, 0.0, 8.0)},
                "tail_02": {"rot": (2.0, 0.0, 12.0)},
                "tail_03": {"rot": (1.0, 0.0, 10.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
            }),
            (23, {"eyelid_L": {"rot": (0.0, 0.0, 0.0)}, "eyelid_R": {"rot": (0.0, 0.0, 0.0)}}),
            (26, {"eyelid_L": {"rot": (84.0, 0.0, 0.0)}, "eyelid_R": {"rot": (84.0, 0.0, 0.0)}}),
            (29, {"eyelid_L": {"rot": (0.0, 0.0, 0.0)}, "eyelid_R": {"rot": (0.0, 0.0, 0.0)}}),
            (42, {
                "hips": {"loc": (0.0, 0.0, 0.001), "rot": (1.0, 0.0, -1.0)},
                "chest": {"rot": (1.5, 0.0, -2.0)},
                "head": {"rot": (1.5, -2.0, -2.0)},
                "tail_01": {"rot": (-1.0, 0.0, -5.0)},
                "tail_02": {"rot": (-1.0, 0.0, -8.0)},
                "tail_03": {"rot": (0.0, 0.0, -6.0)},
            }),
            (58, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "chest": {"rot": (0.0, 0.0, 0.0)},
                "head": {"rot": (0.0, 0.0, 0.0)},
                "jaw": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (0.0, 0.0, -7.0)},
                "tail_02": {"rot": (0.0, 0.0, -10.0)},
                "tail_03": {"rot": (0.0, 0.0, -8.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
            }),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.25}), (30, {"happy_smile": 0.35}), (58, {"happy_smile": 0.25})],
    )

    # 2. WALK (24 frames loop = sturdy grounded diagonal quadruped waddle-trot, zero floor dipping!)
    _build_clip(
        arm_obj,
        "walk",
        24,
        [
            (1, {
                "hips": {"loc": (0.0, 0.0, 0.015), "rot": (0.0, 2.5, -3.5)},
                "chest": {"rot": (0.0, -2.5, 3.5)},
                "head": {"rot": (2.5, 0.0, -2.5)},
                "front_upper_L": {"rot": (20.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-12.0, 0.0, 0.0)}, "front_foot_L": {"rot": (-6.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (-16.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-6.0, 0.0, 0.0)}, "front_foot_R": {"rot": (12.0, 0.0, 0.0)},
                "thigh_R": {"rot": (18.0, 0.0, 0.0)}, "shin_R": {"rot": (-12.0, 0.0, 0.0)}, "foot_R": {"rot": (-6.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-16.0, 0.0, 0.0)}, "shin_L": {"rot": (-6.0, 0.0, 0.0)}, "foot_L": {"rot": (12.0, 0.0, 0.0)},
                "tail_01": {"rot": (0.0, 0.0, -10.0)}, "tail_02": {"rot": (0.0, 0.0, -13.0)}, "tail_03": {"rot": (0.0, 0.0, -10.0)},
            }),
            (7, {
                "hips": {"loc": (0.0, 0.0, 0.022), "rot": (1.5, 0.0, 0.0)},
                "chest": {"rot": (-1.5, 0.0, 0.0)},
                "head": {"rot": (-1.5, 0.0, 0.0)},
                "front_upper_L": {"rot": (4.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-4.0, 0.0, 0.0)}, "front_foot_L": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (8.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-26.0, 0.0, 0.0)}, "front_foot_R": {"rot": (8.0, 0.0, 0.0)},
                "thigh_R": {"rot": (4.0, 0.0, 0.0)}, "shin_R": {"rot": (-4.0, 0.0, 0.0)}, "foot_R": {"rot": (0.0, 0.0, 0.0)},
                "thigh_L": {"rot": (8.0, 0.0, 0.0)}, "shin_L": {"rot": (-26.0, 0.0, 0.0)}, "foot_L": {"rot": (8.0, 0.0, 0.0)},
                "tail_01": {"rot": (3.0, 0.0, 2.0)}, "tail_02": {"rot": (3.0, 0.0, -6.0)}, "tail_03": {"rot": (2.0, 0.0, -12.0)},
            }),
            (13, {
                "hips": {"loc": (0.0, 0.0, 0.015), "rot": (0.0, -2.5, 3.5)},
                "chest": {"rot": (0.0, 2.5, -3.5)},
                "head": {"rot": (2.5, 0.0, 2.5)},
                "front_upper_L": {"rot": (-16.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-6.0, 0.0, 0.0)}, "front_foot_L": {"rot": (12.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (20.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-12.0, 0.0, 0.0)}, "front_foot_R": {"rot": (-6.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-16.0, 0.0, 0.0)}, "shin_R": {"rot": (-6.0, 0.0, 0.0)}, "foot_R": {"rot": (12.0, 0.0, 0.0)},
                "thigh_L": {"rot": (18.0, 0.0, 0.0)}, "shin_L": {"rot": (-12.0, 0.0, 0.0)}, "foot_L": {"rot": (-6.0, 0.0, 0.0)},
                "tail_01": {"rot": (0.0, 0.0, 10.0)}, "tail_02": {"rot": (0.0, 0.0, 13.0)}, "tail_03": {"rot": (0.0, 0.0, 10.0)},
            }),
            (19, {
                "hips": {"loc": (0.0, 0.0, 0.022), "rot": (1.5, 0.0, 0.0)},
                "chest": {"rot": (-1.5, 0.0, 0.0)},
                "head": {"rot": (-1.5, 0.0, 0.0)},
                "front_upper_L": {"rot": (8.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-26.0, 0.0, 0.0)}, "front_foot_L": {"rot": (8.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (4.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-4.0, 0.0, 0.0)}, "front_foot_R": {"rot": (0.0, 0.0, 0.0)},
                "thigh_R": {"rot": (8.0, 0.0, 0.0)}, "shin_R": {"rot": (-26.0, 0.0, 0.0)}, "foot_R": {"rot": (8.0, 0.0, 0.0)},
                "thigh_L": {"rot": (4.0, 0.0, 0.0)}, "shin_L": {"rot": (-4.0, 0.0, 0.0)}, "foot_L": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (3.0, 0.0, -2.0)}, "tail_02": {"rot": (3.0, 0.0, 6.0)}, "tail_03": {"rot": (2.0, 0.0, 12.0)},
            }),
            (24, {
                "hips": {"loc": (0.0, 0.0, 0.015), "rot": (0.0, 2.5, -3.5)},
                "chest": {"rot": (0.0, -2.5, 3.5)},
                "head": {"rot": (2.5, 0.0, -2.5)},
                "front_upper_L": {"rot": (20.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-12.0, 0.0, 0.0)}, "front_foot_L": {"rot": (-6.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (-16.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-6.0, 0.0, 0.0)}, "front_foot_R": {"rot": (12.0, 0.0, 0.0)},
                "thigh_R": {"rot": (18.0, 0.0, 0.0)}, "shin_R": {"rot": (-12.0, 0.0, 0.0)}, "foot_R": {"rot": (-6.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-16.0, 0.0, 0.0)}, "shin_L": {"rot": (-6.0, 0.0, 0.0)}, "foot_L": {"rot": (12.0, 0.0, 0.0)},
                "tail_01": {"rot": (0.0, 0.0, -10.0)}, "tail_02": {"rot": (0.0, 0.0, -13.0)}, "tail_03": {"rot": (0.0, 0.0, -10.0)},
            }),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.4}), (24, {"happy_smile": 0.4})],
    )

    # 3. RUN (16 frames loop = eager bouncy baby rhino-calf gallop, true vertical suspension & grounded paws!)
    _build_clip(
        arm_obj,
        "run",
        16,
        [
            (1, {
                "hips": {"loc": (0.0, 0.0, 0.032), "rot": (-6.0, 0.0, 0.0)},
                "spine": {"rot": (-5.0, 0.0, 0.0)},
                "neck": {"rot": (5.0, 0.0, 0.0)},
                "head": {"rot": (10.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (32.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-18.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (24.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-22.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-28.0, 0.0, 0.0)}, "shin_L": {"rot": (-10.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-22.0, 0.0, 0.0)}, "shin_R": {"rot": (-12.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, 0.0)}, "tail_02": {"rot": (10.0, 0.0, 0.0)},
            }),
            (5, {
                "hips": {"loc": (0.0, 0.0, 0.022), "rot": (3.0, 0.0, 0.0)},
                "spine": {"rot": (4.0, 0.0, 0.0)},
                "head": {"rot": (4.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (-14.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-10.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (-20.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-8.0, 0.0, 0.0)},
                "thigh_L": {"rot": (22.0, 0.0, 0.0)}, "shin_L": {"rot": (-24.0, 0.0, 0.0)},
                "thigh_R": {"rot": (28.0, 0.0, 0.0)}, "shin_R": {"rot": (-20.0, 0.0, 0.0)},
                "tail_01": {"rot": (-6.0, 0.0, 8.0)},
            }),
            (9, {
                "hips": {"loc": (0.0, 0.0, 0.038), "rot": (8.0, 0.0, 0.0)},
                "spine": {"rot": (6.0, 0.0, 0.0)},
                "head": {"rot": (-4.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (-24.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-22.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (-30.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-18.0, 0.0, 0.0)},
                "thigh_L": {"rot": (30.0, 0.0, 0.0)}, "shin_L": {"rot": (-14.0, 0.0, 0.0)},
                "thigh_R": {"rot": (24.0, 0.0, 0.0)}, "shin_R": {"rot": (-18.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, -8.0)},
            }),
            (13, {
                "hips": {"loc": (0.0, 0.0, 0.022), "rot": (-2.0, 0.0, 0.0)},
                "spine": {"rot": (-4.0, 0.0, 0.0)},
                "head": {"rot": (8.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (18.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-24.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (12.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-26.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-14.0, 0.0, 0.0)}, "shin_L": {"rot": (-12.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-18.0, 0.0, 0.0)}, "shin_R": {"rot": (-10.0, 0.0, 0.0)},
                "tail_01": {"rot": (4.0, 0.0, 6.0)},
            }),
            (16, {
                "hips": {"loc": (0.0, 0.0, 0.032), "rot": (-6.0, 0.0, 0.0)},
                "spine": {"rot": (-5.0, 0.0, 0.0)},
                "neck": {"rot": (5.0, 0.0, 0.0)},
                "head": {"rot": (10.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (32.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-18.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (24.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-22.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-28.0, 0.0, 0.0)}, "shin_L": {"rot": (-10.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-22.0, 0.0, 0.0)}, "shin_R": {"rot": (-12.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, 0.0)}, "tail_02": {"rot": (10.0, 0.0, 0.0)},
            }),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.65}), (16, {"happy_smile": 0.65})],
    )

    # 4. HAPPY_HOP (22 frames = joyful 4-foot baby buck-hop & frill shake!)
    _build_clip(
        arm_obj,
        "happy_hop",
        22,
        [
            (1, {"hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)}, "front_upper_L": {"rot": (0, 0, 0)}, "front_lower_L": {"rot": (0, 0, 0)}, "front_upper_R": {"rot": (0, 0, 0)}, "front_lower_R": {"rot": (0, 0, 0)}, "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}}),
            (5, {
                "hips": {"loc": (0.0, 0.0, -0.018), "rot": (8.0, 0.0, 0.0)},
                "head": {"rot": (8.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (16.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-32.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (16.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-32.0, 0.0, 0.0)},
                "thigh_L": {"rot": (18.0, 0.0, 0.0)}, "shin_L": {"rot": (-32.0, 0.0, 0.0)},
                "thigh_R": {"rot": (18.0, 0.0, 0.0)}, "shin_R": {"rot": (-32.0, 0.0, 0.0)},
            }),
            (11, {
                "hips": {"loc": (0.0, 0.0, 0.068), "rot": (-12.0, 0.0, 0.0)},
                "chest": {"rot": (-10.0, 0.0, 0.0)},
                "head": {"rot": (-12.0, 0.0, 10.0)},
                "jaw": {"rot": (24.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (34.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-40.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (26.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-36.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-26.0, 0.0, 0.0)}, "shin_L": {"rot": (-10.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-26.0, 0.0, 0.0)}, "shin_R": {"rot": (-10.0, 0.0, 0.0)},
                "tail_01": {"rot": (22.0, 0.0, 16.0)}, "tail_02": {"rot": (18.0, 0.0, 18.0)},
            }),
            (17, {
                "hips": {"loc": (0.0, 0.0, -0.010), "rot": (4.0, 0.0, 0.0)},
                "head": {"rot": (4.0, 0.0, -8.0)},
                "jaw": {"rot": (8.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (10.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-18.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (10.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-18.0, 0.0, 0.0)},
                "thigh_L": {"rot": (10.0, 0.0, 0.0)}, "shin_L": {"rot": (-18.0, 0.0, 0.0)},
                "thigh_R": {"rot": (10.0, 0.0, 0.0)}, "shin_R": {"rot": (-18.0, 0.0, 0.0)},
                "tail_01": {"rot": (0.0, 0.0, -14.0)},
            }),
            (22, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "chest": {"rot": (0.0, 0.0, 0.0)},
                "head": {"rot": (0.0, 0.0, 0.0)},
                "jaw": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0, 0, 0)}, "front_lower_L": {"rot": (0, 0, 0)},
                "front_upper_R": {"rot": (0, 0, 0)}, "front_lower_R": {"rot": (0, 0, 0)},
                "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)},
                "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)},
                "tail_01": {"rot": (0.0, 0.0, 0.0)}, "tail_02": {"rot": (0.0, 0.0, 0.0)},
            }),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.3}), (11, {"happy_smile": 1.0, "blink_crescent": 0.5}), (22, {"happy_smile": 0.3})],
    )

    # 5. HATCH_POP (38 frames = curled inside egg -> pop up, blink & curious frill tilt!)
    _build_clip(
        arm_obj,
        "hatch_pop",
        38,
        [
            (1, {
                "hips": {"loc": (0.0, 0.0, -0.048), "rot": (14.0, 0.0, 0.0)},
                "spine": {"rot": (12.0, 0.0, 0.0)},
                "neck": {"rot": (16.0, 0.0, 0.0)},
                "head": {"rot": (20.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (28.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-56.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (28.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-56.0, 0.0, 0.0)},
                "thigh_L": {"rot": (30.0, 0.0, 0.0)}, "shin_L": {"rot": (-54.0, 0.0, 0.0)},
                "thigh_R": {"rot": (30.0, 0.0, 0.0)}, "shin_R": {"rot": (-54.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (84.0, 0.0, 0.0)}, "eyelid_R": {"rot": (84.0, 0.0, 0.0)},
            }),
            (11, {
                "hips": {"loc": (0.0, 0.0, 0.064), "rot": (-12.0, 0.0, 0.0)},
                "spine": {"rot": (-8.0, 0.0, 0.0)},
                "head": {"rot": (-14.0, 0.0, 0.0)},
                "jaw": {"rot": (26.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)}, "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (18.0, 0.0, 14.0)},
            }),
            (22, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (2.0, 0.0, 0.0)},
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
                "spine": {"rot": (0.0, 0.0, 0.0)},
                "neck": {"rot": (0.0, 0.0, 0.0)},
                "head": {"rot": (0.0, 0.0, 0.0)},
                "jaw": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0, 0, 0)}, "front_lower_L": {"rot": (0, 0, 0)},
                "front_upper_R": {"rot": (0, 0, 0)}, "front_lower_R": {"rot": (0, 0, 0)},
                "thigh_L": {"rot": (0, 0, 0)}, "shin_L": {"rot": (0, 0, 0)},
                "thigh_R": {"rot": (0, 0, 0)}, "shin_R": {"rot": (0, 0, 0)},
                "tail_01": {"rot": (0.0, 0.0, 0.0)},
            }),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"blink_crescent": 0.8}), (11, {"happy_smile": 1.0}), (38, {"happy_smile": 0.25})],
    )

    # 6. PET_PURR (32 frames loop = 100% closed happy eyelids, leaning frill warmly into hand!)
    _build_clip(
        arm_obj,
        "pet_purr",
        32,
        [
            (1, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (2.0, 0.0, 0.0)},
                "neck": {"rot": (-6.0, 0.0, -5.0)},
                "head": {"rot": (-10.0, 0.0, -9.0)},
                "eyelid_L": {"rot": (84.0, 0.0, 0.0)}, "eyelid_R": {"rot": (84.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, -14.0)}, "tail_02": {"rot": (8.0, 0.0, -18.0)}, "tail_03": {"rot": (6.0, 0.0, -14.0)},
            }),
            (16, {
                "hips": {"loc": (0.0, 0.0, 0.004), "rot": (0.5, 0.0, 0.0)},
                "neck": {"rot": (-9.0, 0.0, 5.0)},
                "head": {"rot": (-14.0, 0.0, 10.0)},
                "eyelid_L": {"rot": (86.0, 0.0, 0.0)}, "eyelid_R": {"rot": (86.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, 14.0)}, "tail_02": {"rot": (10.0, 0.0, 18.0)}, "tail_03": {"rot": (8.0, 0.0, 14.0)},
            }),
            (32, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (2.0, 0.0, 0.0)},
                "neck": {"rot": (-6.0, 0.0, -5.0)},
                "head": {"rot": (-10.0, 0.0, -9.0)},
                "eyelid_L": {"rot": (84.0, 0.0, 0.0)}, "eyelid_R": {"rot": (84.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, -14.0)}, "tail_02": {"rot": (8.0, 0.0, -18.0)}, "tail_03": {"rot": (6.0, 0.0, -14.0)},
            }),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 1.0, "blink_crescent": 1.0}), (16, {"happy_smile": 1.0, "blink_crescent": 1.0}), (32, {"happy_smile": 1.0, "blink_crescent": 1.0})],
    )

    # 7. TICKLE_SQUIRM (20 frames loop = playful hip wiggle, giggling beak & 100% sealed eyes!)
    _build_clip(
        arm_obj,
        "tickle_squirm",
        20,
        [
            (1, {
                "hips": {"loc": (0.0, 0.0, 0.008), "rot": (0.0, -7.0, -10.0)},
                "spine": {"rot": (0.0, 6.0, 8.0)},
                "head": {"rot": (-8.0, -10.0, -12.0)},
                "jaw": {"rot": (24.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (84.0, 0.0, 0.0)}, "eyelid_R": {"rot": (84.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (24.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-34.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)}, "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, -24.0)},
            }),
            (10, {
                "hips": {"loc": (0.0, 0.0, 0.008), "rot": (0.0, 7.0, 10.0)},
                "spine": {"rot": (0.0, -6.0, -8.0)},
                "head": {"rot": (-10.0, 10.0, 12.0)},
                "jaw": {"rot": (28.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (84.0, 0.0, 0.0)}, "eyelid_R": {"rot": (84.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0.0, 0.0, 0.0)}, "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (24.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-34.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, 24.0)},
            }),
            (20, {
                "hips": {"loc": (0.0, 0.0, 0.008), "rot": (0.0, -7.0, -10.0)},
                "spine": {"rot": (0.0, 6.0, 8.0)},
                "head": {"rot": (-8.0, -10.0, -12.0)},
                "jaw": {"rot": (24.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (84.0, 0.0, 0.0)}, "eyelid_R": {"rot": (84.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (24.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-34.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)}, "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, -24.0)},
            }),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 1.0, "blink_crescent": 1.0}), (20, {"happy_smile": 1.0, "blink_crescent": 1.0})],
    )

    # 8. EAT_CHOMP (48 frames / 2.00s = 3 crunchy synced bites at f8/f19/f31, playful frill-wiggle chews, f35 gulp & blissful crescent-eye nod!)
    _build_clip(
        arm_obj,
        "eat_chomp",
        48,
        [
            (1, {"neck": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)}, "eyelid_L": {"rot": (0.0, 0.0, 0.0)}, "eyelid_R": {"rot": (0.0, 0.0, 0.0)}, "tail_01": {"rot": (0.0, 0.0, 0.0)}, "tail_02": {"rot": (0.0, 0.0, 0.0)}}),
            # Bite #1 lean down & crunch (f5 -> f8) + puffy chew (f12)
            (5, {"neck": {"rot": (16.0, 0.0, 0.0)}, "head": {"rot": (12.0, 0.0, 0.0)}, "jaw": {"rot": (36.0, 0.0, 0.0)}, "tail_01": {"rot": (8.0, 0.0, -14.0)}, "tail_02": {"rot": (6.0, 0.0, -18.0)}}),
            (8, {"neck": {"rot": (12.0, 0.0, -3.0)}, "head": {"rot": (8.0, 0.0, -4.0)}, "jaw": {"rot": (2.0, 0.0, 0.0)}, "tail_01": {"rot": (10.0, 0.0, 16.0)}, "tail_02": {"rot": (8.0, 0.0, 20.0)}}),
            (12, {"neck": {"rot": (6.0, 0.0, 4.0)}, "head": {"rot": (0.0, 0.0, 6.0)}, "jaw": {"rot": (10.0, 0.0, 0.0)}, "tail_01": {"rot": (10.0, 0.0, -14.0)}, "tail_02": {"rot": (8.0, 0.0, -18.0)}}),
            # Bite #2 crunch (f16 -> f19) + opposite frill-wiggle chew (f24)
            (16, {"neck": {"rot": (14.0, 0.0, 3.0)}, "head": {"rot": (10.0, 0.0, 4.0)}, "jaw": {"rot": (32.0, 0.0, 0.0)}, "tail_01": {"rot": (10.0, 0.0, 16.0)}, "tail_02": {"rot": (8.0, 0.0, 20.0)}}),
            (19, {"neck": {"rot": (10.0, 0.0, -3.0)}, "head": {"rot": (6.0, 0.0, -5.0)}, "jaw": {"rot": (2.0, 0.0, 0.0)}, "tail_01": {"rot": (12.0, 0.0, -18.0)}, "tail_02": {"rot": (10.0, 0.0, -22.0)}}),
            (24, {"neck": {"rot": (4.0, 0.0, -4.0)}, "head": {"rot": (-2.0, 0.0, -6.0)}, "jaw": {"rot": (9.0, 0.0, 0.0)}, "tail_01": {"rot": (12.0, 0.0, 16.0)}, "tail_02": {"rot": (10.0, 0.0, 20.0)}}),
            # Bite #3 final crunch (f28 -> f31) -> proud gulp nod (f35)
            (28, {"neck": {"rot": (13.0, 0.0, -2.0)}, "head": {"rot": (9.0, 0.0, -3.0)}, "jaw": {"rot": (30.0, 0.0, 0.0)}, "tail_01": {"rot": (10.0, 0.0, -16.0)}, "tail_02": {"rot": (8.0, 0.0, -20.0)}}),
            (31, {"neck": {"rot": (8.0, 0.0, 2.0)}, "head": {"rot": (4.0, 0.0, 3.0)}, "jaw": {"rot": (1.0, 0.0, 0.0)}, "tail_01": {"rot": (12.0, 0.0, 18.0)}, "tail_02": {"rot": (10.0, 0.0, 22.0)}}),
            (35, {"neck": {"rot": (-10.0, 0.0, 0.0)}, "head": {"rot": (-12.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)}, "eyelid_L": {"rot": (44.0, 0.0, 0.0)}, "eyelid_R": {"rot": (44.0, 0.0, 0.0)}, "tail_01": {"rot": (14.0, 0.0, -16.0)}, "tail_02": {"rot": (12.0, 0.0, -20.0)}}),
            # Blissful crescent-eye smile hold (f41) -> clean settle (f48)
            (41, {"neck": {"rot": (-4.0, 0.0, 4.0)}, "head": {"rot": (-6.0, 0.0, 6.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)}, "eyelid_L": {"rot": (82.0, 0.0, 0.0)}, "eyelid_R": {"rot": (82.0, 0.0, 0.0)}, "tail_01": {"rot": (14.0, 0.0, 18.0)}, "tail_02": {"rot": (12.0, 0.0, 22.0)}}),
            (48, {"neck": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)}, "eyelid_L": {"rot": (0.0, 0.0, 0.0)}, "eyelid_R": {"rot": (0.0, 0.0, 0.0)}, "tail_01": {"rot": (0.0, 0.0, 0.0)}, "tail_02": {"rot": (0.0, 0.0, 0.0)}}),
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

    # 9. SNEEZE_PUFF (36 frames = wide-eyed inhale -> BIG frill-shaking ACHOO backward hop!)
    _build_clip(
        arm_obj,
        "sneeze_puff",
        36,
        [
            (1, {"hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}}),
            (12, {
                "hips": {"loc": (0.0, 0.015, 0.014), "rot": (-12.0, 0.0, 0.0)},
                "spine": {"rot": (-10.0, 0.0, 0.0)},
                "neck": {"rot": (-16.0, 0.0, 0.0)},
                "head": {"rot": (-22.0, 0.0, 0.0)},
                "jaw": {"rot": (14.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (45.0, 0.0, 0.0)}, "eyelid_R": {"rot": (45.0, 0.0, 0.0)},
            }),
            (18, {
                "hips": {"loc": (0.0, 0.045, 0.036), "rot": (10.0, 0.0, 0.0)},
                "spine": {"rot": (10.0, 0.0, 0.0)},
                "neck": {"rot": (14.0, 0.0, 0.0)},
                "head": {"rot": (16.0, 0.0, 0.0)},
                "jaw": {"rot": (38.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (86.0, 0.0, 0.0)}, "eyelid_R": {"rot": (86.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (26.0, 0.0, 0.0)}, "front_upper_R": {"rot": (26.0, 0.0, 0.0)},
                "tail_01": {"rot": (24.0, 0.0, 0.0)},
            }),
            (25, {
                "hips": {"loc": (0.0, 0.020, 0.0), "rot": (0.0, 0.0, 0.0)},
                "head": {"rot": (4.0, 14.0, 16.0)},
                "jaw": {"rot": (6.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)}, "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
            }),
            (30, {"head": {"rot": (2.0, -14.0, -16.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)}}),
            (36, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "spine": {"rot": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)},
                "head": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0.0, 0.0, 0.0)}, "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (0.0, 0.0, 0.0)},
            }),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"brow_fierce": 0.0, "puff_cheeks": 0.0}), (12, {"puff_cheeks": 1.0}), (18, {"puff_cheeks": 0.0, "blink_crescent": 1.0}), (36, {"happy_smile": 0.3})],
    )

    # 10. STALK_CROUCH (26 frames loop = grounded low play-bow crouch with eager butt-wiggle, zero floor dip!)
    _build_clip(
        arm_obj,
        "stalk_crouch",
        26,
        [
            (1, {
                "hips": {"loc": (0.0, 0.0, 0.036), "rot": (4.0, 0.0, -6.0)},
                "chest": {"rot": (4.0, 0.0, 0.0)},
                "neck": {"rot": (12.0, 0.0, 0.0)},
                "head": {"rot": (-14.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (44.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-62.0, 0.0, 0.0)}, "front_foot_L": {"rot": (14.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (44.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-62.0, 0.0, 0.0)}, "front_foot_R": {"rot": (14.0, 0.0, 0.0)},
                "thigh_L": {"rot": (26.0, 0.0, 0.0)}, "shin_L": {"rot": (-40.0, 0.0, 0.0)}, "foot_L": {"rot": (10.0, 0.0, 0.0)},
                "thigh_R": {"rot": (26.0, 0.0, 0.0)}, "shin_R": {"rot": (-40.0, 0.0, 0.0)}, "foot_R": {"rot": (10.0, 0.0, 0.0)},
                "tail_01": {"rot": (18.0, 0.0, -18.0)}, "tail_02": {"rot": (14.0, 0.0, -22.0)},
            }),
            (13, {
                "hips": {"loc": (0.0, 0.0, 0.036), "rot": (4.0, 0.0, 6.0)},
                "chest": {"rot": (4.0, 0.0, 0.0)},
                "neck": {"rot": (12.0, 0.0, 0.0)},
                "head": {"rot": (-14.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (44.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-62.0, 0.0, 0.0)}, "front_foot_L": {"rot": (14.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (44.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-62.0, 0.0, 0.0)}, "front_foot_R": {"rot": (14.0, 0.0, 0.0)},
                "thigh_L": {"rot": (26.0, 0.0, 0.0)}, "shin_L": {"rot": (-40.0, 0.0, 0.0)}, "foot_L": {"rot": (10.0, 0.0, 0.0)},
                "thigh_R": {"rot": (26.0, 0.0, 0.0)}, "shin_R": {"rot": (-40.0, 0.0, 0.0)}, "foot_R": {"rot": (10.0, 0.0, 0.0)},
                "tail_01": {"rot": (18.0, 0.0, 18.0)}, "tail_02": {"rot": (14.0, 0.0, 22.0)},
            }),
            (26, {
                "hips": {"loc": (0.0, 0.0, 0.036), "rot": (4.0, 0.0, -6.0)},
                "chest": {"rot": (4.0, 0.0, 0.0)},
                "neck": {"rot": (12.0, 0.0, 0.0)},
                "head": {"rot": (-14.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (44.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-62.0, 0.0, 0.0)}, "front_foot_L": {"rot": (14.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (44.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-62.0, 0.0, 0.0)}, "front_foot_R": {"rot": (14.0, 0.0, 0.0)},
                "thigh_L": {"rot": (26.0, 0.0, 0.0)}, "shin_L": {"rot": (-40.0, 0.0, 0.0)}, "foot_L": {"rot": (10.0, 0.0, 0.0)},
                "thigh_R": {"rot": (26.0, 0.0, 0.0)}, "shin_R": {"rot": (-40.0, 0.0, 0.0)}, "foot_R": {"rot": (10.0, 0.0, 0.0)},
                "tail_01": {"rot": (18.0, 0.0, -18.0)}, "tail_02": {"rot": (14.0, 0.0, -22.0)},
            }),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"brow_fierce": 0.65}), (26, {"brow_fierce": 0.65})],
    )

    # 11. POUNCE (22 frames = spring forward onto firefly with front paws!)
    _build_clip(
        arm_obj,
        "pounce",
        22,
        [
            (1, {"hips": {"loc": (0.0, 0.0, -0.014), "rot": (10.0, 0.0, 0.0)}}),
            (9, {
                "hips": {"loc": (0.0, -0.036, 0.056), "rot": (-14.0, 0.0, 0.0)},
                "head": {"rot": (14.0, 0.0, 0.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (44.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-12.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (44.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-12.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-32.0, 0.0, 0.0)}, "thigh_R": {"rot": (-32.0, 0.0, 0.0)},
            }),
            (16, {
                "hips": {"loc": (0.0, -0.015, -0.012), "rot": (10.0, 0.0, 0.0)},
                "head": {"rot": (18.0, 0.0, 0.0)},
                "jaw": {"rot": (4.0, 0.0, 0.0)},
            }),
            (22, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "head": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0, 0, 0)}, "front_lower_L": {"rot": (0, 0, 0)},
                "front_upper_R": {"rot": (0, 0, 0)}, "front_lower_R": {"rot": (0, 0, 0)},
                "thigh_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)},
            }),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"brow_fierce": 0.6}), (9, {"happy_smile": 0.9}), (22, {"happy_smile": 0.3})],
    )

    # 12. SLEEP_LOOP (64 frames loop = tucked legs, chin resting cozy on floor, 100% closed eyes!)
    _build_clip(
        arm_obj,
        "sleep_loop",
        64,
        [
            (1, {
                "hips": {"loc": (0.0, 0.0, -0.062), "rot": (4.0, 0.0, 4.0)},
                "spine": {"rot": (4.0, 0.0, 8.0)},
                "neck": {"rot": (16.0, 0.0, 10.0)},
                "head": {"rot": (16.0, 8.0, 14.0)},
                "front_upper_L": {"rot": (44.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-78.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (40.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-74.0, 0.0, 0.0)},
                "thigh_L": {"rot": (46.0, 0.0, 0.0)}, "shin_L": {"rot": (-76.0, 0.0, 0.0)},
                "thigh_R": {"rot": (46.0, 0.0, 0.0)}, "shin_R": {"rot": (-76.0, 0.0, 0.0)},
                "tail_01": {"rot": (-8.0, 0.0, 22.0)}, "tail_02": {"rot": (-4.0, 0.0, 26.0)},
                "eyelid_L": {"rot": (86.0, 0.0, 0.0)}, "eyelid_R": {"rot": (86.0, 0.0, 0.0)},
            }),
            (32, {
                "hips": {"loc": (0.0, 0.0, -0.056), "rot": (2.0, 0.0, 4.0)},
                "spine": {"rot": (2.0, 0.0, 8.0)},
                "chest": {"rot": (-3.0, 0.0, 0.0)},
                "neck": {"rot": (14.0, 0.0, 10.0)},
                "head": {"rot": (14.0, 8.0, 14.0)},
                "front_upper_L": {"rot": (44.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-78.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (40.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-74.0, 0.0, 0.0)},
                "thigh_L": {"rot": (46.0, 0.0, 0.0)}, "shin_L": {"rot": (-76.0, 0.0, 0.0)},
                "thigh_R": {"rot": (46.0, 0.0, 0.0)}, "shin_R": {"rot": (-76.0, 0.0, 0.0)},
                "tail_01": {"rot": (-6.0, 0.0, 24.0)}, "tail_02": {"rot": (-3.0, 0.0, 28.0)},
                "eyelid_L": {"rot": (86.0, 0.0, 0.0)}, "eyelid_R": {"rot": (86.0, 0.0, 0.0)},
            }),
            (64, {
                "hips": {"loc": (0.0, 0.0, -0.062), "rot": (4.0, 0.0, 4.0)},
                "spine": {"rot": (4.0, 0.0, 8.0)},
                "neck": {"rot": (16.0, 0.0, 10.0)},
                "head": {"rot": (16.0, 8.0, 14.0)},
                "front_upper_L": {"rot": (44.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-78.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (40.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-74.0, 0.0, 0.0)},
                "thigh_L": {"rot": (46.0, 0.0, 0.0)}, "shin_L": {"rot": (-76.0, 0.0, 0.0)},
                "thigh_R": {"rot": (46.0, 0.0, 0.0)}, "shin_R": {"rot": (-76.0, 0.0, 0.0)},
                "tail_01": {"rot": (-8.0, 0.0, 22.0)}, "tail_02": {"rot": (-4.0, 0.0, 26.0)},
                "eyelid_L": {"rot": (86.0, 0.0, 0.0)}, "eyelid_R": {"rot": (86.0, 0.0, 0.0)},
            }),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.45, "blink_crescent": 0.9}), (64, {"happy_smile": 0.45, "blink_crescent": 0.9})],
    )

    # 13. JUMP_UP (22 frames)
    _build_clip(
        arm_obj,
        "jump_up",
        22,
        [
            (1, {"hips": {"loc": (0.0, 0.0, -0.020), "rot": (12.0, 0.0, 0.0)}}),
            (10, {
                "hips": {"loc": (0.0, 0.0, 0.056), "rot": (-22.0, 0.0, 0.0)},
                "head": {"rot": (-14.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (42.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-36.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (42.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-36.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-38.0, 0.0, 0.0)}, "thigh_R": {"rot": (-38.0, 0.0, 0.0)},
            }),
            (18, {
                "hips": {"loc": (0.0, 0.0, -0.012), "rot": (6.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (12.0, 0.0, 0.0)}, "front_upper_R": {"rot": (12.0, 0.0, 0.0)},
            }),
            (22, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "head": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0, 0, 0)}, "front_lower_L": {"rot": (0, 0, 0)},
                "front_upper_R": {"rot": (0, 0, 0)}, "front_lower_R": {"rot": (0, 0, 0)},
                "thigh_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)},
            }),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.3}), (10, {"happy_smile": 0.8}), (22, {"happy_smile": 0.3})],
    )

    # 14. JUMP_DOWN (22 frames)
    _build_clip(
        arm_obj,
        "jump_down",
        22,
        [
            (1, {
                "hips": {"loc": (0.0, 0.0, 0.024), "rot": (14.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (34.0, 0.0, 0.0)}, "front_upper_R": {"rot": (34.0, 0.0, 0.0)},
                "thigh_L": {"rot": (-26.0, 0.0, 0.0)}, "thigh_R": {"rot": (-26.0, 0.0, 0.0)},
            }),
            (13, {
                "hips": {"loc": (0.0, 0.0, -0.022), "rot": (10.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (18.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-34.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (18.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-34.0, 0.0, 0.0)},
            }),
            (22, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0, 0, 0)}, "front_lower_L": {"rot": (0, 0, 0)},
                "front_upper_R": {"rot": (0, 0, 0)}, "front_lower_R": {"rot": (0, 0, 0)},
                "thigh_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (0, 0, 0)},
            }),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.3}), (22, {"happy_smile": 0.3})],
    )

    # 15. TRICK_RAWR (32 frames = planted sturdy stance, proud lifted frill & wide open bellow!)
    _build_clip(
        arm_obj,
        "trick_rawr",
        32,
        [
            (1, {"hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)}, "chest": {"rot": (0, 0, 0)}, "neck": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0.0, 0.0, 0.0)}}),
            (8, {
                "hips": {"loc": (0.0, 0.010, -0.008), "rot": (6.0, 0.0, 0.0)},
                "neck": {"rot": (10.0, 0.0, 0.0)},
                "head": {"rot": (12.0, 0.0, 0.0)},
                "jaw": {"rot": (6.0, 0.0, 0.0)},
            }),
            (16, {
                "hips": {"loc": (0.0, -0.012, 0.016), "rot": (-8.0, 0.0, 0.0)},
                "chest": {"rot": (-8.0, 0.0, 0.0)},
                "neck": {"rot": (-10.0, 0.0, 0.0)},
                "head": {"rot": (-10.0, 0.0, 4.0)},
                "jaw": {"rot": (40.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (16.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-18.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (16.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-18.0, 0.0, 0.0)},
                "tail_01": {"rot": (18.0, 0.0, 14.0)}, "tail_02": {"rot": (14.0, 0.0, 16.0)},
            }),
            (24, {
                "hips": {"loc": (0.0, -0.008, 0.010), "rot": (-6.0, 0.0, 0.0)},
                "head": {"rot": (-8.0, 5.0, -5.0)},
                "jaw": {"rot": (34.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, -14.0)},
            }),
            (32, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "chest": {"rot": (0, 0, 0)}, "neck": {"rot": (0, 0, 0)},
                "head": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0, 0, 0)}, "front_lower_L": {"rot": (0, 0, 0)},
                "front_upper_R": {"rot": (0, 0, 0)}, "front_lower_R": {"rot": (0, 0, 0)},
                "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)},
            }),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.25}), (8, {"brow_fierce": 0.85}), (16, {"brow_fierce": 0.9, "happy_smile": 0.4}), (32, {"happy_smile": 0.25})],
    )

    # 16. TRICK_SPIN (27 frames = joyful upright 360° quadruped spin on vertical root local +Y!)
    _build_clip(
        arm_obj,
        "trick_spin",
        27,
        [
            (1, {"root": {"rot": (0.0, 0.0, 0.0)}, "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)}, "tail_01": {"rot": (10.0, 0.0, 16.0)}}),
            (7, {"root": {"rot": (0.0, 90.0, 0.0)}, "hips": {"loc": (0.0, 0.0, 0.032), "rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 14.0)}}),
            (14, {"root": {"rot": (0.0, 180.0, 0.0)}, "hips": {"loc": (0.0, 0.0, 0.044), "rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (18.0, 0.0, 0.0)}}),
            (21, {"root": {"rot": (0.0, 270.0, 0.0)}, "hips": {"loc": (0.0, 0.0, 0.028), "rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 10.0)}}),
            (27, {"root": {"rot": (0.0, 360.0, 0.0)}, "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)}, "tail_01": {"rot": (0.0, 0.0, 0.0)}}),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.4}), (14, {"happy_smile": 1.0}), (27, {"happy_smile": 0.3})],
    )

    # 17. TRICK_HIGHFIVE (29 frames)
    _build_clip(
        arm_obj,
        "trick_highfive",
        29,
        [
            (1, {"hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)}, "front_upper_R": {"rot": (0, 0, 0)}, "front_lower_R": {"rot": (0, 0, 0)}}),
            (10, {
                "hips": {"loc": (0.0, 0.014, 0.014), "rot": (-12.0, 0.0, 6.0)},
                "chest": {"rot": (-8.0, 0.0, 4.0)},
                "head": {"rot": (-10.0, -8.0, -8.0)},
                "jaw": {"rot": (18.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (72.0, 0.0, -14.0)}, "front_lower_R": {"rot": (-24.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, 14.0)},
            }),
            (18, {
                "hips": {"loc": (0.0, 0.014, 0.016), "rot": (-14.0, 0.0, 8.0)},
                "head": {"rot": (-12.0, -10.0, -10.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (82.0, 0.0, -8.0)}, "front_lower_R": {"rot": (-16.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, -14.0)},
            }),
            (29, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "chest": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)}, "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (0.0, 0.0, 0.0)},
            }),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.4}), (16, {"happy_smile": 1.0}), (29, {"happy_smile": 0.3})],
    )

    # 18. CURIOUS_TILT (32 frames)
    _build_clip(
        arm_obj,
        "curious_tilt",
        32,
        [
            (1, {"head": {"rot": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}}),
            (10, {"neck": {"rot": (-4.0, 10.0, 8.0)}, "head": {"rot": (-4.0, 18.0, 18.0)}, "tail_01": {"rot": (8.0, 0.0, 14.0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}}),
            (14, {"eyelid_L": {"rot": (84.0, 0.0, 0.0)}, "eyelid_R": {"rot": (84.0, 0.0, 0.0)}}),
            (18, {"eyelid_L": {"rot": (0.0, 0.0, 0.0)}, "eyelid_R": {"rot": (0.0, 0.0, 0.0)}}),
            (24, {"neck": {"rot": (-4.0, -10.0, -8.0)}, "head": {"rot": (-4.0, -18.0, -18.0)}, "tail_01": {"rot": (8.0, 0.0, -14.0)}}),
            (32, {"head": {"rot": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)}, "tail_01": {"rot": (0.0, 0.0, 0.0)}}),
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
            (1, {"hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}}),
            (14, {
                "hips": {"loc": (0.0, 0.015, 0.004), "rot": (16.0, 0.0, 0.0)},
                "spine": {"rot": (-14.0, 0.0, 0.0)},
                "neck": {"rot": (-16.0, 0.0, 0.0)},
                "head": {"rot": (-18.0, 0.0, 0.0)},
                "jaw": {"rot": (38.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (78.0, 0.0, 0.0)}, "eyelid_R": {"rot": (78.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (44.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-22.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (44.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-22.0, 0.0, 0.0)},
                "tail_01": {"rot": (24.0, 0.0, 0.0)},
            }),
            (30, {
                "hips": {"loc": (0.0, 0.015, 0.004), "rot": (14.0, 0.0, 0.0)},
                "spine": {"rot": (-12.0, 0.0, 0.0)},
                "neck": {"rot": (-14.0, 0.0, 0.0)},
                "head": {"rot": (-16.0, 0.0, 0.0)},
                "jaw": {"rot": (34.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (84.0, 0.0, 0.0)}, "eyelid_R": {"rot": (84.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (42.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-22.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (42.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-22.0, 0.0, 0.0)},
                "tail_01": {"rot": (22.0, 0.0, 0.0)},
            }),
            (46, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "spine": {"rot": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)},
                "head": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)}, "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0.0, 0.0, 0.0)}, "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)}, "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (0.0, 0.0, 0.0)},
            }),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.25}), (24, {"blink_crescent": 0.9}), (46, {"happy_smile": 0.25})],
    )

    # 20. HAPPY_DANCE (36 frames = bouncy left-right stomp & frill shimmy, zero floor dips!)
    _build_clip(
        arm_obj,
        "happy_dance",
        36,
        [
            (1, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "head": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0, 0, 0)}, "front_lower_L": {"rot": (0, 0, 0)},
                "front_upper_R": {"rot": (0, 0, 0)}, "front_lower_R": {"rot": (0, 0, 0)},
                "tail_01": {"rot": (0, 0, 0)},
            }),
            (9, {
                "hips": {"loc": (0.0, 0.0, 0.024), "rot": (0.0, 7.0, 8.0)},
                "head": {"rot": (-6.0, -10.0, -10.0)},
                "jaw": {"rot": (16.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (34.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-38.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)}, "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, 22.0)},
            }),
            (18, {
                "hips": {"loc": (0.0, 0.0, 0.002), "rot": (0.0, 0.0, 0.0)},
                "head": {"rot": (4.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0, 0, 0)}, "front_lower_L": {"rot": (0, 0, 0)},
                "front_upper_R": {"rot": (0, 0, 0)}, "front_lower_R": {"rot": (0, 0, 0)},
            }),
            (27, {
                "hips": {"loc": (0.0, 0.0, 0.024), "rot": (0.0, -7.0, -8.0)},
                "head": {"rot": (-6.0, 10.0, 10.0)},
                "jaw": {"rot": (18.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0.0, 0.0, 0.0)}, "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (34.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-38.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, -22.0)},
            }),
            (36, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "head": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0, 0, 0)}, "front_lower_L": {"rot": (0, 0, 0)},
                "front_upper_R": {"rot": (0, 0, 0)}, "front_lower_R": {"rot": (0, 0, 0)},
                "tail_01": {"rot": (0, 0, 0)},
            }),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.4}), (18, {"happy_smile": 1.0, "blink_crescent": 0.45}), (36, {"happy_smile": 0.35})],
    )

    # 21. SHY_PEEK (38 frames)
    _build_clip(
        arm_obj,
        "shy_peek",
        38,
        [
            (1, {"hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}}),
            (11, {
                "hips": {"loc": (0.0, 0.012, -0.008), "rot": (10.0, 0.0, 0.0)},
                "neck": {"rot": (22.0, 0.0, 0.0)},
                "head": {"rot": (28.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (76.0, 0.0, 0.0)}, "eyelid_R": {"rot": (76.0, 0.0, 0.0)},
            }),
            (20, {
                "hips": {"loc": (0.0, 0.012, -0.006), "rot": (8.0, 0.0, 0.0)},
                "neck": {"rot": (20.0, 10.0, 8.0)},
                "head": {"rot": (20.0, 12.0, 10.0)},
                "eyelid_L": {"rot": (14.0, 0.0, 0.0)}, "eyelid_R": {"rot": (14.0, 0.0, 0.0)},
            }),
            (29, {
                "hips": {"loc": (0.0, 0.0, 0.028), "rot": (-10.0, 0.0, 0.0)},
                "neck": {"rot": (-10.0, 0.0, 0.0)},
                "head": {"rot": (-12.0, 0.0, 0.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)}, "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (16.0, 0.0, 18.0)},
            }),
            (38, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "neck": {"rot": (0.0, 0.0, 0.0)}, "head": {"rot": (0.0, 0.0, 0.0)},
                "jaw": {"rot": (0.0, 0.0, 0.0)}, "tail_01": {"rot": (0.0, 0.0, 0.0)},
            }),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.25}), (11, {"blink_crescent": 0.7}), (29, {"happy_smile": 1.0}), (38, {"happy_smile": 0.3})],
    )

    # ==========================================================================
    # TRICERATOPS-EXCLUSIVE SIGNATURE CLIPS (+3 -> 24 Clips Total!)
    # ==========================================================================

    # 22. SPAR_PAW (26 frames loop = lowered determined frill & horns, scrapes front right foot cleanly above Z=0!)
    _build_clip(
        arm_obj,
        "spar_paw",
        26,
        [
            (1, {
                "hips": {"loc": (0.0, 0.0, 0.036), "rot": (4.0, 0.0, 0.0)},
                "chest": {"rot": (3.0, 0.0, 0.0)},
                "neck": {"rot": (18.0, 0.0, 0.0)},
                "head": {"rot": (22.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (30.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-44.0, 0.0, 0.0)}, "front_foot_L": {"rot": (10.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (32.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-44.0, 0.0, 0.0)}, "front_foot_R": {"rot": (10.0, 0.0, 0.0)},
                "thigh_L": {"rot": (16.0, 0.0, 0.0)}, "shin_L": {"rot": (-26.0, 0.0, 0.0)}, "foot_L": {"rot": (6.0, 0.0, 0.0)},
                "thigh_R": {"rot": (16.0, 0.0, 0.0)}, "shin_R": {"rot": (-26.0, 0.0, 0.0)}, "foot_R": {"rot": (6.0, 0.0, 0.0)},
                "tail_01": {"rot": (18.0, 0.0, -14.0)}, "tail_02": {"rot": (14.0, 0.0, -18.0)},
            }),
            (7, {
                "hips": {"loc": (0.0, 0.0, 0.038), "rot": (4.5, 0.0, 4.0)},
                "chest": {"rot": (3.5, 0.0, 0.0)},
                "neck": {"rot": (20.0, 0.0, 0.0)},
                "head": {"rot": (24.0, 0.0, 4.0)},
                "front_upper_L": {"rot": (30.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-44.0, 0.0, 0.0)}, "front_foot_L": {"rot": (10.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (54.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-52.0, 0.0, 0.0)}, "front_foot_R": {"rot": (6.0, 0.0, 0.0)},
                "thigh_L": {"rot": (16.0, 0.0, 0.0)}, "shin_L": {"rot": (-26.0, 0.0, 0.0)}, "foot_L": {"rot": (6.0, 0.0, 0.0)},
                "thigh_R": {"rot": (16.0, 0.0, 0.0)}, "shin_R": {"rot": (-26.0, 0.0, 0.0)}, "foot_R": {"rot": (6.0, 0.0, 0.0)},
                "tail_01": {"rot": (22.0, 0.0, 14.0)}, "tail_02": {"rot": (18.0, 0.0, 18.0)},
            }),
            (13, {
                "hips": {"loc": (0.0, 0.0, 0.036), "rot": (4.0, 0.0, -3.0)},
                "chest": {"rot": (3.0, 0.0, 0.0)},
                "neck": {"rot": (18.0, 0.0, 0.0)},
                "head": {"rot": (22.0, 0.0, -3.0)},
                "front_upper_L": {"rot": (30.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-44.0, 0.0, 0.0)}, "front_foot_L": {"rot": (10.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (12.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-36.0, 0.0, 0.0)}, "front_foot_R": {"rot": (12.0, 0.0, 0.0)},
                "thigh_L": {"rot": (16.0, 0.0, 0.0)}, "shin_L": {"rot": (-26.0, 0.0, 0.0)}, "foot_L": {"rot": (6.0, 0.0, 0.0)},
                "thigh_R": {"rot": (16.0, 0.0, 0.0)}, "shin_R": {"rot": (-26.0, 0.0, 0.0)}, "foot_R": {"rot": (6.0, 0.0, 0.0)},
                "tail_01": {"rot": (18.0, 0.0, -16.0)}, "tail_02": {"rot": (14.0, 0.0, -20.0)},
            }),
            (19, {
                "hips": {"loc": (0.0, 0.0, 0.038), "rot": (4.5, 0.0, 4.0)},
                "chest": {"rot": (3.5, 0.0, 0.0)},
                "neck": {"rot": (20.0, 0.0, 0.0)},
                "head": {"rot": (24.0, 0.0, 4.0)},
                "front_upper_L": {"rot": (30.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-44.0, 0.0, 0.0)}, "front_foot_L": {"rot": (10.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (52.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-50.0, 0.0, 0.0)}, "front_foot_R": {"rot": (6.0, 0.0, 0.0)},
                "thigh_L": {"rot": (16.0, 0.0, 0.0)}, "shin_L": {"rot": (-26.0, 0.0, 0.0)}, "foot_L": {"rot": (6.0, 0.0, 0.0)},
                "thigh_R": {"rot": (16.0, 0.0, 0.0)}, "shin_R": {"rot": (-26.0, 0.0, 0.0)}, "foot_R": {"rot": (6.0, 0.0, 0.0)},
                "tail_01": {"rot": (22.0, 0.0, 16.0)}, "tail_02": {"rot": (18.0, 0.0, 20.0)},
            }),
            (26, {
                "hips": {"loc": (0.0, 0.0, 0.036), "rot": (4.0, 0.0, 0.0)},
                "chest": {"rot": (3.0, 0.0, 0.0)},
                "neck": {"rot": (18.0, 0.0, 0.0)},
                "head": {"rot": (22.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (30.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-44.0, 0.0, 0.0)}, "front_foot_L": {"rot": (10.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (32.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-44.0, 0.0, 0.0)}, "front_foot_R": {"rot": (10.0, 0.0, 0.0)},
                "thigh_L": {"rot": (16.0, 0.0, 0.0)}, "shin_L": {"rot": (-26.0, 0.0, 0.0)}, "foot_L": {"rot": (6.0, 0.0, 0.0)},
                "thigh_R": {"rot": (16.0, 0.0, 0.0)}, "shin_R": {"rot": (-26.0, 0.0, 0.0)}, "foot_R": {"rot": (6.0, 0.0, 0.0)},
                "tail_01": {"rot": (18.0, 0.0, -14.0)}, "tail_02": {"rot": (14.0, 0.0, -18.0)},
            }),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"brow_fierce": 0.9}), (26, {"brow_fierce": 0.9})],
    )

    # 23. SPAR_BOOP (26 frames = adorable head-dip forward BOOP -> comic bouncy recoil & grin!)
    _build_clip(
        arm_obj,
        "spar_boop",
        26,
        [
            (1, {"hips": {"loc": (0.0, 0.0, 0.008), "rot": (8.0, 0.0, 0.0)}, "neck": {"rot": (16.0, 0.0, 0.0)}, "head": {"rot": (22.0, 0.0, 0.0)}}),
            (7, {
                "hips": {"loc": (0.0, -0.042, 0.010), "rot": (10.0, 0.0, 0.0)},
                "spine": {"rot": (6.0, 0.0, 0.0)},
                "neck": {"rot": (18.0, 0.0, 0.0)},
                "head": {"rot": (24.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (76.0, 0.0, 0.0)}, "eyelid_R": {"rot": (76.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (-16.0, 0.0, 0.0)}, "front_upper_R": {"rot": (-16.0, 0.0, 0.0)},
            }),
            (14, {
                "hips": {"loc": (0.0, 0.036, 0.042), "rot": (-14.0, 0.0, 0.0)},
                "chest": {"rot": (-10.0, 0.0, 0.0)},
                "neck": {"rot": (-12.0, 0.0, 0.0)},
                "head": {"rot": (-16.0, 0.0, 8.0)},
                "jaw": {"rot": (24.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)}, "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (34.0, 0.0, 0.0)}, "front_upper_R": {"rot": (34.0, 0.0, 0.0)},
                "tail_01": {"rot": (22.0, 0.0, 18.0)},
            }),
            (20, {
                "hips": {"loc": (0.0, 0.012, 0.0), "rot": (4.0, 0.0, 0.0)},
                "head": {"rot": (-4.0, 0.0, -8.0)},
                "jaw": {"rot": (10.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, -16.0)},
            }),
            (26, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "spine": {"rot": (0, 0, 0)}, "chest": {"rot": (0, 0, 0)}, "neck": {"rot": (0, 0, 0)},
                "head": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0, 0, 0)}, "front_upper_R": {"rot": (0, 0, 0)},
                "tail_01": {"rot": (0.0, 0.0, 0.0)},
            }),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"brow_fierce": 0.9}), (7, {"brow_fierce": 1.0, "blink_crescent": 0.7}), (14, {"happy_smile": 1.0}), (26, {"happy_smile": 0.3})],
    )

    # 24. FRILL_GROOM (36 frames loop = blissful frill-tilt & horn-base lean, 100% closed eyes!)
    _build_clip(
        arm_obj,
        "frill_groom",
        36,
        [
            (1, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (3.0, 0.0, -4.0)},
                "neck": {"rot": (-8.0, 10.0, -12.0)},
                "head": {"rot": (-12.0, 14.0, -18.0)},
                "eyelid_L": {"rot": (84.0, 0.0, 0.0)}, "eyelid_R": {"rot": (84.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, -16.0)}, "tail_02": {"rot": (10.0, 0.0, -20.0)}, "tail_03": {"rot": (8.0, 0.0, -16.0)},
            }),
            (18, {
                "hips": {"loc": (0.0, 0.0, 0.004), "rot": (1.5, 0.0, 4.0)},
                "neck": {"rot": (-10.0, -10.0, 12.0)},
                "head": {"rot": (-14.0, -14.0, 18.0)},
                "eyelid_L": {"rot": (86.0, 0.0, 0.0)}, "eyelid_R": {"rot": (86.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, 16.0)}, "tail_02": {"rot": (12.0, 0.0, 20.0)}, "tail_03": {"rot": (10.0, 0.0, 16.0)},
            }),
            (36, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (3.0, 0.0, -4.0)},
                "neck": {"rot": (-8.0, 10.0, -12.0)},
                "head": {"rot": (-12.0, 14.0, -18.0)},
                "eyelid_L": {"rot": (84.0, 0.0, 0.0)}, "eyelid_R": {"rot": (84.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, -16.0)}, "tail_02": {"rot": (10.0, 0.0, -20.0)}, "tail_03": {"rot": (8.0, 0.0, -16.0)},
            }),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 1.0, "blink_crescent": 1.0}), (18, {"happy_smile": 1.0, "blink_crescent": 1.0}), (36, {"happy_smile": 1.0, "blink_crescent": 1.0})],
    )

    # ==========================================================================
    # RARE SPONTANEOUS SURPRISE EMOTES (+4 -> 28 Clips Total!)
    # ==========================================================================

    # 25. WAVE_HELLO (40 frames / 1.67s — grounded 3-leg stance, lifts front-right hoof & waves 3 cheerful times!)
    _build_clip(
        arm_obj,
        "wave_hello",
        40,
        [
            (1, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "chest": {"rot": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)},
                "head": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)}, "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (0.0, 0.0, 0.0)}, "tail_02": {"rot": (0.0, 0.0, 0.0)},
            }),
            (7, {
                "hips": {"loc": (0.004, 0.004, 0.004), "rot": (-4.0, 3.0, 4.0)},
                "chest": {"rot": (-6.0, 2.0, 4.0)},
                "neck": {"rot": (-5.0, -6.0, -6.0)},
                "head": {"rot": (-7.0, -10.0, -10.0)},
                "jaw": {"rot": (16.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (74.0, 0.0, -24.0)}, "front_lower_R": {"rot": (-24.0, 0.0, -14.0)},
                "tail_01": {"rot": (12.0, 0.0, 18.0)}, "tail_02": {"rot": (10.0, 0.0, 22.0)},
            }),
            (13, {
                "hips": {"loc": (0.005, 0.004, 0.005), "rot": (-5.0, 3.0, 5.0)},
                "chest": {"rot": (-6.0, 2.0, 4.0)},
                "head": {"rot": (-8.0, -12.0, -12.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (82.0, 0.0, 16.0)}, "front_lower_R": {"rot": (-12.0, 0.0, 18.0)},
                "tail_01": {"rot": (14.0, 0.0, -20.0)}, "tail_02": {"rot": (12.0, 0.0, -24.0)},
            }),
            (19, {
                "hips": {"loc": (0.004, 0.004, 0.004), "rot": (-4.0, 3.0, 4.0)},
                "chest": {"rot": (-5.0, 2.0, 4.0)},
                "head": {"rot": (-7.0, -6.0, 4.0)},
                "jaw": {"rot": (16.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (74.0, 0.0, -26.0)}, "front_lower_R": {"rot": (-26.0, 0.0, -18.0)},
                "tail_01": {"rot": (12.0, 0.0, 20.0)}, "tail_02": {"rot": (10.0, 0.0, 24.0)},
            }),
            (25, {
                "hips": {"loc": (0.005, 0.004, 0.005), "rot": (-5.0, 3.0, 5.0)},
                "chest": {"rot": (-6.0, 2.0, 4.0)},
                "head": {"rot": (-8.0, -12.0, -12.0)},
                "jaw": {"rot": (24.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (82.0, 0.0, 18.0)}, "front_lower_R": {"rot": (-10.0, 0.0, 20.0)},
                "tail_01": {"rot": (14.0, 0.0, -22.0)}, "tail_02": {"rot": (12.0, 0.0, -26.0)},
            }),
            (31, {
                "hips": {"loc": (0.003, 0.003, 0.003), "rot": (-3.0, 2.0, 3.0)},
                "chest": {"rot": (-4.0, 1.0, 2.0)},
                "head": {"rot": (-8.0, -6.0, -6.0)},
                "jaw": {"rot": (12.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (66.0, 0.0, -18.0)}, "front_lower_R": {"rot": (-22.0, 0.0, -10.0)},
                "tail_01": {"rot": (10.0, 0.0, 14.0)}, "tail_02": {"rot": (8.0, 0.0, 16.0)},
            }),
            (40, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "chest": {"rot": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)},
                "head": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)}, "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (0.0, 0.0, 0.0)}, "tail_02": {"rot": (0.0, 0.0, 0.0)},
            }),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.35}), (13, {"happy_smile": 1.0, "blink_crescent": 0.4}), (25, {"happy_smile": 1.0, "blink_crescent": 0.45}), (40, {"happy_smile": 0.3})],
    )

    # 26. SILLY_WIGGLE (44 frames / 1.83s — goofy rump/tail shake + bouncy frill shimmy + celebratory hop!)
    _build_clip(
        arm_obj,
        "silly_wiggle",
        44,
        [
            (1, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "spine": {"rot": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)},
                "head": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0, 0, 0)}, "front_lower_L": {"rot": (0, 0, 0)},
                "front_upper_R": {"rot": (0, 0, 0)}, "front_lower_R": {"rot": (0, 0, 0)},
                "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)}, "tail_03": {"rot": (0, 0, 0)},
            }),
            (7, {
                "hips": {"loc": (0.014, 0.0, 0.018), "rot": (4.0, 10.0, 12.0)},
                "spine": {"rot": (0.0, -8.0, -10.0)},
                "neck": {"rot": (-6.0, -10.0, -10.0)},
                "head": {"rot": (-8.0, -14.0, -14.0)},
                "jaw": {"rot": (16.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (28.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-34.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)}, "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (16.0, 0.0, 32.0)}, "tail_02": {"rot": (14.0, 0.0, 36.0)}, "tail_03": {"rot": (10.0, 0.0, 34.0)},
            }),
            (13, {
                "hips": {"loc": (-0.014, 0.0, 0.018), "rot": (4.0, -10.0, -12.0)},
                "spine": {"rot": (0.0, 8.0, 10.0)},
                "neck": {"rot": (-6.0, 10.0, 10.0)},
                "head": {"rot": (-8.0, 14.0, 14.0)},
                "jaw": {"rot": (20.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0.0, 0.0, 0.0)}, "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (28.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-34.0, 0.0, 0.0)},
                "tail_01": {"rot": (16.0, 0.0, -32.0)}, "tail_02": {"rot": (14.0, 0.0, -36.0)}, "tail_03": {"rot": (10.0, 0.0, -34.0)},
            }),
            (19, {
                "hips": {"loc": (0.016, 0.0, 0.020), "rot": (4.0, 12.0, 14.0)},
                "spine": {"rot": (0.0, -10.0, -12.0)},
                "neck": {"rot": (-8.0, -12.0, -12.0)},
                "head": {"rot": (-10.0, -16.0, -16.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (32.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-38.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)}, "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (18.0, 0.0, 36.0)}, "tail_02": {"rot": (16.0, 0.0, 40.0)}, "tail_03": {"rot": (12.0, 0.0, 38.0)},
            }),
            (25, {
                "hips": {"loc": (-0.016, 0.0, 0.020), "rot": (4.0, -12.0, -14.0)},
                "spine": {"rot": (0.0, 10.0, 12.0)},
                "neck": {"rot": (-8.0, 12.0, 12.0)},
                "head": {"rot": (-10.0, 16.0, 16.0)},
                "jaw": {"rot": (24.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0.0, 0.0, 0.0)}, "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (32.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-38.0, 0.0, 0.0)},
                "tail_01": {"rot": (18.0, 0.0, -36.0)}, "tail_02": {"rot": (16.0, 0.0, -40.0)}, "tail_03": {"rot": (12.0, 0.0, -38.0)},
            }),
            (34, {
                "hips": {"loc": (0.0, 0.0, 0.036), "rot": (-8.0, 0.0, 0.0)},
                "spine": {"rot": (-6.0, 0.0, 0.0)},
                "head": {"rot": (-12.0, 0.0, 8.0)},
                "jaw": {"rot": (26.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (24.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-22.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (24.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-22.0, 0.0, 0.0)},
                "tail_01": {"rot": (18.0, 0.0, 22.0)}, "tail_02": {"rot": (16.0, 0.0, 24.0)}, "tail_03": {"rot": (12.0, 0.0, 20.0)},
            }),
            (44, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "spine": {"rot": (0.0, 0.0, 0.0)}, "neck": {"rot": (0.0, 0.0, 0.0)},
                "head": {"rot": (0.0, 0.0, 0.0)}, "jaw": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0, 0, 0)}, "front_lower_L": {"rot": (0, 0, 0)},
                "front_upper_R": {"rot": (0, 0, 0)}, "front_lower_R": {"rot": (0, 0, 0)},
                "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)}, "tail_03": {"rot": (0, 0, 0)},
            }),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.4}), (13, {"happy_smile": 1.0, "blink_crescent": 0.5}), (25, {"happy_smile": 1.0, "blink_crescent": 0.5}), (34, {"happy_smile": 1.0}), (44, {"happy_smile": 0.3})],
    )

    # 27. PLAYFUL_BOW (42 frames / 1.75s — adorable puppy play-bow with high wagging tail & cheeky grin, zero floor dip!)
    _build_clip(
        arm_obj,
        "playful_bow",
        42,
        [
            (1, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "spine": {"rot": (0, 0, 0)}, "chest": {"rot": (0, 0, 0)}, "neck": {"rot": (0, 0, 0)},
                "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)},
                "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)},
                "front_upper_L": {"rot": (0, 0, 0)}, "front_lower_L": {"rot": (0, 0, 0)},
                "front_upper_R": {"rot": (0, 0, 0)}, "front_lower_R": {"rot": (0, 0, 0)},
                "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)},
            }),
            (12, {
                "hips": {"loc": (0.0, 0.012, 0.022), "rot": (16.0, 0.0, 0.0)},
                "spine": {"rot": (6.0, 0.0, 0.0)},
                "chest": {"rot": (6.0, 0.0, 0.0)},
                "neck": {"rot": (-14.0, 0.0, 0.0)},
                "head": {"rot": (-22.0, 8.0, 8.0)},
                "jaw": {"rot": (20.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (44.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-38.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (44.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-38.0, 0.0, 0.0)},
                "tail_01": {"rot": (28.0, 0.0, -24.0)}, "tail_02": {"rot": (22.0, 0.0, -28.0)},
            }),
            (20, {
                "hips": {"loc": (0.0, 0.012, 0.024), "rot": (18.0, 0.0, 0.0)},
                "spine": {"rot": (6.0, 0.0, 0.0)},
                "chest": {"rot": (6.0, 0.0, 0.0)},
                "neck": {"rot": (-14.0, 0.0, 0.0)},
                "head": {"rot": (-24.0, -8.0, -8.0)},
                "jaw": {"rot": (18.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (84.0, 0.0, 0.0)}, "eyelid_R": {"rot": (84.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (46.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-40.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (46.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-40.0, 0.0, 0.0)},
                "tail_01": {"rot": (30.0, 0.0, 26.0)}, "tail_02": {"rot": (24.0, 0.0, 30.0)},
            }),
            (26, {
                "hips": {"loc": (0.0, 0.010, 0.020), "rot": (15.0, 0.0, 0.0)},
                "head": {"rot": (-20.0, 6.0, 6.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)}, "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (42.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-36.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (42.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-36.0, 0.0, 0.0)},
                "tail_01": {"rot": (26.0, 0.0, -22.0)}, "tail_02": {"rot": (20.0, 0.0, -24.0)},
            }),
            (34, {
                "hips": {"loc": (0.0, 0.0, 0.032), "rot": (-10.0, 0.0, 0.0)},
                "spine": {"rot": (-6.0, 0.0, 0.0)},
                "neck": {"rot": (-8.0, 0.0, 0.0)},
                "head": {"rot": (-12.0, 0.0, 0.0)},
                "jaw": {"rot": (24.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (20.0, 0.0, 0.0)}, "front_lower_L": {"rot": (-18.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (20.0, 0.0, 0.0)}, "front_lower_R": {"rot": (-18.0, 0.0, 0.0)},
                "tail_01": {"rot": (16.0, 0.0, 18.0)}, "tail_02": {"rot": (12.0, 0.0, 18.0)},
            }),
            (42, {
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "spine": {"rot": (0, 0, 0)}, "chest": {"rot": (0, 0, 0)}, "neck": {"rot": (0, 0, 0)},
                "head": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)},
                "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)},
                "front_upper_L": {"rot": (0, 0, 0)}, "front_lower_L": {"rot": (0, 0, 0)},
                "front_upper_R": {"rot": (0, 0, 0)}, "front_lower_R": {"rot": (0, 0, 0)},
                "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)},
            }),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.35}), (18, {"happy_smile": 1.0, "blink_crescent": 0.55}), (34, {"happy_smile": 1.0}), (42, {"happy_smile": 0.3})],
    )

    # 28. TAIL_CHASE (46 frames / 1.92s — glances back at wagging tail -> level 360-deg puppy circle via root +Y -> dizzy blink!)
    _build_clip(
        arm_obj,
        "tail_chase",
        46,
        [
            (1, {
                "root": {"rot": (0.0, 0.0, 0.0)},
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "spine": {"rot": (0, 0, 0)}, "neck": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)},
                "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)},
                "front_upper_L": {"rot": (0, 0, 0)}, "front_upper_R": {"rot": (0, 0, 0)},
                "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)}, "tail_03": {"rot": (0, 0, 0)},
            }),
            (7, {
                "root": {"rot": (0.0, 22.0, 0.0)},
                "hips": {"loc": (0.0, 0.0, 0.010), "rot": (0.0, 0.0, 0.0)},
                "spine": {"rot": (0.0, 0.0, 18.0)},
                "neck": {"rot": (0.0, 8.0, 22.0)},
                "head": {"rot": (6.0, 12.0, 28.0)},
                "jaw": {"rot": (18.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, 32.0)}, "tail_02": {"rot": (12.0, 0.0, 36.0)}, "tail_03": {"rot": (10.0, 0.0, 34.0)},
            }),
            (15, {
                "root": {"rot": (0.0, 120.0, 0.0)},
                "hips": {"loc": (0.0, 0.0, 0.022), "rot": (0.0, 0.0, 0.0)},
                "spine": {"rot": (0.0, 0.0, 20.0)},
                "neck": {"rot": (0.0, 8.0, 24.0)},
                "head": {"rot": (8.0, 12.0, 30.0)},
                "jaw": {"rot": (24.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (26.0, 0.0, 0.0)}, "front_upper_R": {"rot": (-14.0, 0.0, 0.0)},
                "tail_01": {"rot": (16.0, 0.0, 34.0)}, "tail_02": {"rot": (14.0, 0.0, 38.0)}, "tail_03": {"rot": (12.0, 0.0, 38.0)},
            }),
            (23, {
                "root": {"rot": (0.0, 224.0, 0.0)},
                "hips": {"loc": (0.0, 0.0, 0.026), "rot": (0.0, 0.0, 0.0)},
                "spine": {"rot": (0.0, 0.0, 20.0)},
                "neck": {"rot": (0.0, 8.0, 24.0)},
                "head": {"rot": (8.0, 12.0, 30.0)},
                "jaw": {"rot": (12.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (-14.0, 0.0, 0.0)}, "front_upper_R": {"rot": (26.0, 0.0, 0.0)},
                "tail_01": {"rot": (16.0, 0.0, 34.0)}, "tail_02": {"rot": (14.0, 0.0, 38.0)}, "tail_03": {"rot": (12.0, 0.0, 38.0)},
            }),
            (31, {
                "root": {"rot": (0.0, 322.0, 0.0)},
                "hips": {"loc": (0.0, 0.0, 0.018), "rot": (0.0, 0.0, 0.0)},
                "spine": {"rot": (0.0, 0.0, 14.0)},
                "neck": {"rot": (0.0, 6.0, 18.0)},
                "head": {"rot": (4.0, 8.0, 22.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (20.0, 0.0, 0.0)}, "front_upper_R": {"rot": (-10.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, 26.0)}, "tail_02": {"rot": (10.0, 0.0, 30.0)}, "tail_03": {"rot": (8.0, 0.0, 28.0)},
            }),
            (36, {
                "root": {"rot": (0.0, 360.0, 0.0)},
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "spine": {"rot": (0, 0, 0)}, "neck": {"rot": (-4.0, -10.0, -10.0)},
                "head": {"rot": (-6.0, -16.0, -14.0)},
                "jaw": {"rot": (14.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (84.0, 0.0, 0.0)}, "eyelid_R": {"rot": (84.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0, 0, 0)}, "front_upper_R": {"rot": (0, 0, 0)},
                "tail_01": {"rot": (8.0, 0.0, -18.0)}, "tail_02": {"rot": (6.0, 0.0, -20.0)}, "tail_03": {"rot": (4.0, 0.0, -16.0)},
            }),
            (40, {
                "root": {"rot": (0.0, 360.0, 0.0)},
                "hips": {"loc": (0.0, 0.0, 0.005), "rot": (0.0, 0.0, 0.0)},
                "neck": {"rot": (-4.0, 10.0, 10.0)},
                "head": {"rot": (-6.0, 16.0, 14.0)},
                "jaw": {"rot": (18.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)}, "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, 14.0)}, "tail_02": {"rot": (6.0, 0.0, 16.0)}, "tail_03": {"rot": (4.0, 0.0, 14.0)},
            }),
            (46, {
                "root": {"rot": (0.0, 360.0, 0.0)},
                "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
                "spine": {"rot": (0, 0, 0)}, "neck": {"rot": (0, 0, 0)}, "head": {"rot": (0, 0, 0)},
                "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)},
                "front_upper_L": {"rot": (0, 0, 0)}, "front_upper_R": {"rot": (0, 0, 0)},
                "tail_01": {"rot": (0, 0, 0)}, "tail_02": {"rot": (0, 0, 0)}, "tail_03": {"rot": (0, 0, 0)},
            }),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.3}), (15, {"happy_smile": 1.0}), (28, {"happy_smile": 1.0}), (36, {"blink_crescent": 0.85, "happy_smile": 0.9}), (46, {"happy_smile": 0.3})],
    )

    # 29. BAND_JAM (24 frames / 1.00s seamless 120 BPM loop — rhythmic front-paw stomp & joyful snout tambourine boop!)
    _trike_jam_base = {
        "hips": {"loc": (0.0, 0.0, 0.008), "rot": (0.0, 0.0, 0.0)},
        "chest": {"rot": (0.0, 0.0, 0.0)},
        "neck": {"rot": (4.0, 0.0, 0.0)},
        "head": {"rot": (4.0, 0.0, 0.0)},
        "jaw": {"rot": (10.0, 0.0, 0.0)},
        "front_upper_L": {"rot": (0.0, 0.0, 0.0)},
        "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
        "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
        "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
        "tail_01": {"rot": (10.0, 0.0, 0.0)},
        "tail_02": {"rot": (8.0, 0.0, 0.0)},
    }
    _build_clip(
        arm_obj,
        "band_jam",
        24,
        [
            (1, _trike_jam_base),
            (6, {
                "hips": {"loc": (0.006, 0.0, 0.018), "rot": (-3.0, -4.0, -5.0)},
                "chest": {"rot": (-2.0, -3.0, 0.0)},
                "neck": {"rot": (-8.0, 6.0, 6.0)},
                "head": {"rot": (-10.0, 8.0, 8.0)},
                "jaw": {"rot": (18.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (34.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-40.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, 20.0)},
                "tail_02": {"rot": (10.0, 0.0, 22.0)},
            }),
            (12, {
                # Snappy playful snout-boop onto the Tripod Tambourine!
                "hips": {"loc": (0.0, -0.010, 0.006), "rot": (5.0, 0.0, 0.0)},
                "chest": {"rot": (5.0, 0.0, 0.0)},
                "neck": {"rot": (16.0, 0.0, 0.0)},
                "head": {"rot": (18.0, 0.0, 0.0)},
                "jaw": {"rot": (14.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, -8.0)},
                "tail_02": {"rot": (8.0, 0.0, -10.0)},
            }),
            (18, {
                "hips": {"loc": (-0.006, 0.0, 0.018), "rot": (-3.0, 4.0, 5.0)},
                "chest": {"rot": (-2.0, 3.0, 0.0)},
                "neck": {"rot": (-8.0, -6.0, -6.0)},
                "head": {"rot": (-10.0, -8.0, -8.0)},
                "jaw": {"rot": (20.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (34.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-40.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, -20.0)},
                "tail_02": {"rot": (10.0, 0.0, -22.0)},
            }),
            (24, _trike_jam_base),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.75}), (12, {"happy_smile": 1.0, "blink_crescent": 0.4}), (24, {"happy_smile": 0.75})],
    )

    # 30. BUDDY_BOOP (44 frames / 1.83s — tilts nose horn affectionately sideways for a sweet cheek-to-cheek nuzzle + happy bounce!)
    _trike_neutral_boop = {
        "hips": {"loc": (0.0, 0.0, 0.0), "rot": (0.0, 0.0, 0.0)},
        "spine": {"rot": (0.0, 0.0, 0.0)},
        "chest": {"rot": (0.0, 0.0, 0.0)},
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
        "tail_02": {"rot": (0.0, 0.0, 0.0)},
        "tail_03": {"rot": (0.0, 0.0, 0.0)},
    }
    _build_clip(
        arm_obj,
        "buddy_boop",
        44,
        [
            (1, _trike_neutral_boop),
            (8, {
                # Gentle anticipation lean-back with warm curious frill perk (zero frill-to-back crease!)
                "hips": {"loc": (0.0, 0.006, 0.003), "rot": (-2.0, 0.0, 0.0)},
                "chest": {"rot": (-2.0, 0.0, 0.0)},
                "neck": {"rot": (-4.0, 0.0, 4.0)},
                "head": {"rot": (-4.0, 8.0, 6.0)},
                "jaw": {"rot": (8.0, 0.0, 0.0)},
                "tail_01": {"rot": (8.0, 0.0, -14.0)},
                "tail_02": {"rot": (6.0, 0.0, -18.0)},
                "tail_03": {"rot": (4.0, 0.0, -14.0)},
            }),
            (16, {
                # Sweet horn-tilted cheek-boop forward with blissful crescent eyes!
                "hips": {"loc": (0.0, -0.020, 0.004), "rot": (6.0, 0.0, 0.0)},
                "spine": {"rot": (4.0, 0.0, 0.0)},
                "chest": {"rot": (6.0, 0.0, 0.0)},
                "neck": {"rot": (8.0, 12.0, 10.0)},
                "head": {"rot": (6.0, 18.0, 14.0)},
                "jaw": {"rot": (6.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (82.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (82.0, 0.0, 0.0)},
                "tail_01": {"rot": (16.0, 0.0, 24.0)},
                "tail_02": {"rot": (14.0, 0.0, 28.0)},
                "tail_03": {"rot": (12.0, 0.0, 26.0)},
            }),
            (22, {
                # Cozy left-side cheek nuzzle & fast puppy tail-wag!
                "hips": {"loc": (0.006, -0.018, 0.005), "rot": (5.0, -4.0, -4.0)},
                "chest": {"rot": (4.0, 3.0, 3.0)},
                "neck": {"rot": (6.0, -12.0, -10.0)},
                "head": {"rot": (4.0, -18.0, -14.0)},
                "jaw": {"rot": (8.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (82.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (82.0, 0.0, 0.0)},
                "tail_01": {"rot": (16.0, 0.0, -26.0)},
                "tail_02": {"rot": (14.0, 0.0, -30.0)},
                "tail_03": {"rot": (12.0, 0.0, -28.0)},
            }),
            (28, {
                # Cozy right-side cheek nuzzle!
                "hips": {"loc": (-0.006, -0.016, 0.006), "rot": (4.0, 4.0, 4.0)},
                "chest": {"rot": (4.0, -3.0, -3.0)},
                "neck": {"rot": (5.0, 12.0, 10.0)},
                "head": {"rot": (3.0, 16.0, 12.0)},
                "jaw": {"rot": (12.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (80.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (80.0, 0.0, 0.0)},
                "tail_01": {"rot": (16.0, 0.0, 26.0)},
                "tail_02": {"rot": (14.0, 0.0, 30.0)},
                "tail_03": {"rot": (12.0, 0.0, 28.0)},
            }),
            (35, {
                # Joyful recoil hop with front paw lift & sparkling eyes (smooth neck-behind-frill curve!)
                "hips": {"loc": (0.0, 0.004, 0.020), "rot": (-4.0, 0.0, 0.0)},
                "chest": {"rot": (-3.0, 0.0, 0.0)},
                "neck": {"rot": (-4.0, 0.0, 0.0)},
                "head": {"rot": (-5.0, 8.0, 6.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (24.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-28.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (24.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-28.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, -18.0)},
                "tail_02": {"rot": (12.0, 0.0, -22.0)},
                "tail_03": {"rot": (10.0, 0.0, -18.0)},
            }),
            (44, _trike_neutral_boop),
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

    # 31. BUDDY_CHEER (28 frames / 1.17s seamless loop — excited alternating front-paw prance + proud frill-bob!)
    _trike_cheer_base = {
        "hips": {"loc": (0.0, 0.0, 0.008), "rot": (2.0, 0.0, 0.0)},
        "chest": {"rot": (2.0, 0.0, 0.0)},
        "neck": {"rot": (-4.0, 0.0, 0.0)},
        "head": {"rot": (-4.0, 0.0, 0.0)},
        "jaw": {"rot": (10.0, 0.0, 0.0)},
        "front_upper_L": {"rot": (0.0, 0.0, 0.0)},
        "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
        "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
        "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
        "tail_01": {"rot": (12.0, 0.0, 0.0)},
        "tail_02": {"rot": (10.0, 0.0, 0.0)},
        "tail_03": {"rot": (8.0, 0.0, 0.0)},
    }
    _build_clip(
        arm_obj,
        "buddy_cheer",
        28,
        [
            (1, _trike_cheer_base),
            (7, {
                # Left paw prance-hop cheer (clean frill clearance!)
                "hips": {"loc": (0.008, 0.0, 0.018), "rot": (-3.0, -5.0, -6.0)},
                "chest": {"rot": (-3.0, 4.0, 4.0)},
                "neck": {"rot": (-5.0, 8.0, 8.0)},
                "head": {"rot": (-5.0, 12.0, 12.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (42.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-48.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (16.0, 0.0, 26.0)},
                "tail_02": {"rot": (14.0, 0.0, 30.0)},
                "tail_03": {"rot": (12.0, 0.0, 28.0)},
            }),
            (14, {
                "hips": {"loc": (0.0, 0.0, 0.004), "rot": (3.0, 0.0, 0.0)},
                "chest": {"rot": (3.0, 0.0, 0.0)},
                "neck": {"rot": (-2.0, 0.0, 0.0)},
                "head": {"rot": (-2.0, 0.0, 0.0)},
                "jaw": {"rot": (8.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, 0.0)},
                "tail_02": {"rot": (10.0, 0.0, 0.0)},
                "tail_03": {"rot": (8.0, 0.0, 0.0)},
            }),
            (21, {
                # Right paw prance-hop cheer (clean frill clearance!)
                "hips": {"loc": (-0.008, 0.0, 0.018), "rot": (-3.0, 5.0, 6.0)},
                "chest": {"rot": (-3.0, -4.0, -4.0)},
                "neck": {"rot": (-5.0, -8.0, -8.0)},
                "head": {"rot": (-5.0, -12.0, -12.0)},
                "jaw": {"rot": (24.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (42.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-48.0, 0.0, 0.0)},
                "tail_01": {"rot": (16.0, 0.0, -26.0)},
                "tail_02": {"rot": (14.0, 0.0, -30.0)},
                "tail_03": {"rot": (12.0, 0.0, -28.0)},
            }),
            (28, _trike_cheer_base),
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

    # 32. PARADE_MARCH (24 frames / 1.00s seamless loop — jaunty high-stepping quadruped puppy prance & proud frill sway!)
    _trike_parade_base = {
        "hips": {"loc": (0.006, 0.0, 0.016), "rot": (-2.0, 5.0, -6.0)},
        "chest": {"rot": (-2.0, -5.0, 6.0)},
        "neck": {"rot": (-6.0, 4.0, -4.0)},
        "head": {"rot": (-6.0, 8.0, -6.0)},
        "jaw": {"rot": (12.0, 0.0, 0.0)},
        "front_upper_L": {"rot": (28.0, 0.0, 0.0)},
        "front_lower_L": {"rot": (-18.0, 0.0, 0.0)},
        "front_foot_L": {"rot": (-6.0, 0.0, 0.0)},
        "front_upper_R": {"rot": (-14.0, 0.0, 0.0)},
        "front_lower_R": {"rot": (-8.0, 0.0, 0.0)},
        "front_foot_R": {"rot": (10.0, 0.0, 0.0)},
        "thigh_R": {"rot": (24.0, 0.0, 0.0)},
        "shin_R": {"rot": (-16.0, 0.0, 0.0)},
        "foot_R": {"rot": (-6.0, 0.0, 0.0)},
        "thigh_L": {"rot": (-14.0, 0.0, 0.0)},
        "shin_L": {"rot": (-8.0, 0.0, 0.0)},
        "foot_L": {"rot": (10.0, 0.0, 0.0)},
        "tail_01": {"rot": (12.0, 0.0, -22.0)},
        "tail_02": {"rot": (10.0, 0.0, -24.0)},
        "tail_03": {"rot": (8.0, 0.0, -20.0)},
    }
    _build_clip(
        arm_obj,
        "parade_march",
        24,
        [
            (1, _trike_parade_base),
            (6, {
                "hips": {"loc": (0.0, 0.0, 0.028), "rot": (-4.0, 0.0, 0.0)},
                "chest": {"rot": (-4.0, 0.0, 0.0)},
                "neck": {"rot": (-8.0, 0.0, 0.0)},
                "head": {"rot": (-8.0, 0.0, 0.0)},
                "jaw": {"rot": (18.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (4.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-4.0, 0.0, 0.0)},
                "front_foot_L": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (22.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-40.0, 0.0, 0.0)},
                "front_foot_R": {"rot": (14.0, 0.0, 0.0)},
                "thigh_R": {"rot": (4.0, 0.0, 0.0)},
                "shin_R": {"rot": (-4.0, 0.0, 0.0)},
                "foot_R": {"rot": (0.0, 0.0, 0.0)},
                "thigh_L": {"rot": (18.0, 0.0, 0.0)},
                "shin_L": {"rot": (-36.0, 0.0, 0.0)},
                "foot_L": {"rot": (12.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, 4.0)},
                "tail_02": {"rot": (12.0, 0.0, -8.0)},
                "tail_03": {"rot": (10.0, 0.0, -16.0)},
            }),
            (12, {
                "hips": {"loc": (-0.006, 0.0, 0.016), "rot": (-2.0, -5.0, 6.0)},
                "chest": {"rot": (-2.0, 5.0, -6.0)},
                "neck": {"rot": (-6.0, -4.0, 4.0)},
                "head": {"rot": (-6.0, -8.0, 6.0)},
                "jaw": {"rot": (12.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (-14.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-8.0, 0.0, 0.0)},
                "front_foot_L": {"rot": (10.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (28.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-18.0, 0.0, 0.0)},
                "front_foot_R": {"rot": (-6.0, 0.0, 0.0)},
                "thigh_R": {"rot": (-14.0, 0.0, 0.0)},
                "shin_R": {"rot": (-8.0, 0.0, 0.0)},
                "foot_R": {"rot": (10.0, 0.0, 0.0)},
                "thigh_L": {"rot": (24.0, 0.0, 0.0)},
                "shin_L": {"rot": (-16.0, 0.0, 0.0)},
                "foot_L": {"rot": (-6.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, 22.0)},
                "tail_02": {"rot": (10.0, 0.0, 24.0)},
                "tail_03": {"rot": (8.0, 0.0, 20.0)},
            }),
            (18, {
                "hips": {"loc": (0.0, 0.0, 0.028), "rot": (-4.0, 0.0, 0.0)},
                "chest": {"rot": (-4.0, 0.0, 0.0)},
                "neck": {"rot": (-8.0, 0.0, 0.0)},
                "head": {"rot": (-8.0, 0.0, 0.0)},
                "jaw": {"rot": (18.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (22.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-40.0, 0.0, 0.0)},
                "front_foot_L": {"rot": (14.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (4.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-4.0, 0.0, 0.0)},
                "front_foot_R": {"rot": (0.0, 0.0, 0.0)},
                "thigh_R": {"rot": (18.0, 0.0, 0.0)},
                "shin_R": {"rot": (-36.0, 0.0, 0.0)},
                "foot_R": {"rot": (12.0, 0.0, 0.0)},
                "thigh_L": {"rot": (4.0, 0.0, 0.0)},
                "shin_L": {"rot": (-4.0, 0.0, 0.0)},
                "foot_L": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, -4.0)},
                "tail_02": {"rot": (12.0, 0.0, 8.0)},
                "tail_03": {"rot": (10.0, 0.0, 16.0)},
            }),
            (24, _trike_parade_base),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[(1, {"happy_smile": 0.85}), (6, {"happy_smile": 1.0}), (18, {"happy_smile": 1.0}), (24, {"happy_smile": 0.85})],
    )

    # 33. PHOTO_POSE (48 frames / 2.00s — heroic front-paw salute + proud jaunty frill tilt + cheeky single-eye wink!)
    _build_clip(
        arm_obj,
        "photo_pose",
        48,
        [
            (1, _trike_neutral_boop),
            (6, {
                "hips": {"loc": (0.0, 0.0, -0.004), "rot": (4.0, 0.0, 0.0)},
                "chest": {"rot": (4.0, 0.0, 0.0)},
                "head": {"rot": (4.0, 0.0, 0.0)},
            }),
            (13, {
                # HEROIC PAW SALUTE & JAUNTY FRILL TILT (3 standing feet firmly grounded, clean neck-behind-frill curve!)
                "hips": {"loc": (0.004, 0.0, 0.003), "rot": (-2.0, -5.0, -4.0)},
                "spine": {"rot": (-1.5, 3.0, 3.0)},
                "chest": {"rot": (-3.0, 3.0, 4.0)},
                "neck": {"rot": (-3.0, 8.0, 8.0)},
                "head": {"rot": (-4.0, 14.0, 12.0)},
                "jaw": {"rot": (20.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (54.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-48.0, 0.0, 0.0)},
                "tail_01": {"rot": (16.0, 0.0, 22.0)},
                "tail_02": {"rot": (14.0, 0.0, 26.0)},
                "tail_03": {"rot": (12.0, 0.0, 24.0)},
            }),
            (22, {
                "hips": {"loc": (0.004, 0.0, 0.004), "rot": (-2.5, -5.0, -4.0)},
                "spine": {"rot": (-1.5, 3.0, 3.0)},
                "chest": {"rot": (-3.5, 3.0, 4.0)},
                "neck": {"rot": (-3.5, 10.0, 10.0)},
                "head": {"rot": (-4.5, 16.0, 14.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (58.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-52.0, 0.0, 0.0)},
                "tail_01": {"rot": (16.0, 0.0, -16.0)},
                "tail_02": {"rot": (14.0, 0.0, -20.0)},
                "tail_03": {"rot": (12.0, 0.0, -18.0)},
            }),
            (26, {
                # CHEEKY SINGLE-EYE WINK! (L eye closes cleanly while R stays sparkling wide!)
                "hips": {"loc": (0.004, 0.0, 0.003), "rot": (-2.0, -5.0, -4.0)},
                "spine": {"rot": (-1.5, 3.0, 3.0)},
                "chest": {"rot": (-3.0, 3.0, 4.0)},
                "neck": {"rot": (-3.0, 12.0, 10.0)},
                "head": {"rot": (-4.0, 18.0, 16.0)},
                "jaw": {"rot": (24.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (84.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (56.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-50.0, 0.0, 0.0)},
                "tail_01": {"rot": (16.0, 0.0, 18.0)},
                "tail_02": {"rot": (14.0, 0.0, 22.0)},
                "tail_03": {"rot": (12.0, 0.0, 20.0)},
            }),
            (32, {
                "hips": {"loc": (0.004, 0.0, 0.003), "rot": (-2.0, -5.0, -4.0)},
                "spine": {"rot": (-1.5, 3.0, 3.0)},
                "chest": {"rot": (-3.0, 3.0, 4.0)},
                "neck": {"rot": (-3.0, 12.0, 10.0)},
                "head": {"rot": (-4.0, 18.0, 16.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (84.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (54.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-48.0, 0.0, 0.0)},
                "tail_01": {"rot": (16.0, 0.0, 22.0)},
                "tail_02": {"rot": (14.0, 0.0, 26.0)},
                "tail_03": {"rot": (12.0, 0.0, 22.0)},
            }),
            (38, {
                "hips": {"loc": (0.0, 0.0, 0.002), "rot": (-1.5, -3.0, -2.0)},
                "chest": {"rot": (-2.0, 2.0, 2.0)},
                "neck": {"rot": (-2.0, 6.0, 5.0)},
                "head": {"rot": (-3.0, 8.0, 8.0)},
                "jaw": {"rot": (16.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (24.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-24.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, -14.0)},
                "tail_02": {"rot": (8.0, 0.0, -16.0)},
            }),
            (48, _trike_neutral_boop),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.4}),
            (13, {"happy_smile": 1.0}),
            (26, {"happy_smile": 1.0}),
            (38, {"happy_smile": 1.0}),
            (48, {"happy_smile": 0.4}),
        ],
    )

    # 34. STARTLE_GIGGLE (44 frames / 1.83s — plump puppy jump-back startle -> curious frill tilt -> bouncy crescent-eye giggle taps!)
    _build_clip(
        arm_obj,
        "startle_giggle",
        44,
        [
            (1, _trike_neutral_boop),
            (4, {
                "hips": {"loc": (0.0, 0.004, -0.004), "rot": (4.0, 0.0, 0.0)},
                "chest": {"rot": (3.0, 0.0, 0.0)},
                "head": {"rot": (4.0, 0.0, 0.0)},
            }),
            (9, {
                # BEAT 1 — SURPRISED PUPPY JUMP-BACK! Both front paws lift in startled flinch (clean frill clearance!)
                "hips": {"loc": (0.0, 0.020, 0.026), "rot": (-3.0, 0.0, 0.0)},
                "spine": {"rot": (-2.0, 0.0, 0.0)},
                "chest": {"rot": (-2.0, 0.0, 0.0)},
                "neck": {"rot": (-4.0, 0.0, 0.0)},
                "head": {"rot": (-5.0, 0.0, 6.0)},
                "jaw": {"rot": (24.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (36.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-42.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (36.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-42.0, 0.0, 0.0)},
                "tail_01": {"rot": (-10.0, 0.0, 0.0)},
                "tail_02": {"rot": (-10.0, 0.0, 0.0)},
            }),
            (16, {
                # BEAT 2 — CURIOUS REALIZATION FRILL-TILT!
                "hips": {"loc": (0.0, 0.003, 0.002), "rot": (2.0, 0.0, 0.0)},
                "chest": {"rot": (2.0, 0.0, 0.0)},
                "neck": {"rot": (2.0, 8.0, 8.0)},
                "head": {"rot": (2.0, 14.0, 12.0)},
                "jaw": {"rot": (8.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, -14.0)},
                "tail_02": {"rot": (8.0, 0.0, -16.0)},
            }),
            (23, {
                # BEAT 3 — RELIEVED BELLY-GIGGLE #1! Crescent eyes, joyful left paw tap & frill shimmy!
                "hips": {"loc": (0.008, -0.003, 0.012), "rot": (3.0, -6.0, -6.0)},
                "chest": {"rot": (2.0, 4.0, 4.0)},
                "neck": {"rot": (-3.0, -8.0, -8.0)},
                "head": {"rot": (-4.0, -12.0, -12.0)},
                "jaw": {"rot": (20.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (82.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (82.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (32.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-38.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (16.0, 0.0, 26.0)},
                "tail_02": {"rot": (14.0, 0.0, 30.0)},
                "tail_03": {"rot": (12.0, 0.0, 26.0)},
            }),
            (28, {
                "hips": {"loc": (0.0, 0.0, 0.003), "rot": (2.0, 0.0, 0.0)},
                "chest": {"rot": (2.0, 0.0, 0.0)},
                "neck": {"rot": (0.0, 0.0, 0.0)},
                "head": {"rot": (0.0, 0.0, 0.0)},
                "jaw": {"rot": (10.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (82.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (82.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, -8.0)},
                "tail_02": {"rot": (10.0, 0.0, -10.0)},
            }),
            (33, {
                # RELIEVED GIGGLE #2! Mirror joyful right paw tap & wide happy chuckle!
                "hips": {"loc": (-0.008, -0.003, 0.014), "rot": (3.0, 6.0, 6.0)},
                "chest": {"rot": (2.0, -4.0, -4.0)},
                "neck": {"rot": (-3.0, 8.0, 8.0)},
                "head": {"rot": (-4.0, 12.0, 12.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (82.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (82.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (32.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-38.0, 0.0, 0.0)},
                "tail_01": {"rot": (16.0, 0.0, -26.0)},
                "tail_02": {"rot": (14.0, 0.0, -30.0)},
                "tail_03": {"rot": (12.0, 0.0, -26.0)},
            }),
            (39, {
                "hips": {"loc": (0.0, 0.0, 0.003), "rot": (-1.5, 0.0, 0.0)},
                "chest": {"rot": (-1.5, 0.0, 0.0)},
                "neck": {"rot": (-2.0, 4.0, 4.0)},
                "head": {"rot": (-3.0, 6.0, 6.0)},
                "jaw": {"rot": (12.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (0.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, 14.0)},
                "tail_02": {"rot": (8.0, 0.0, 16.0)},
            }),
            (44, _trike_neutral_boop),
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

    # 35. CUDDLE_NUZZLE (36 frames / 1.50s seamless loop — grounded 4-leg cozy cheek-lean tilting horns gently aside!)
    _trike_cuddle_base = {
        "hips": {"loc": (0.006, 0.0, 0.002), "rot": (2.0, -4.0, -6.0)},
        "spine": {"rot": (2.0, -3.0, -5.0)},
        "chest": {"rot": (2.0, -3.0, -5.0)},
        "neck": {"rot": (2.0, -8.0, -10.0)},
        "head": {"rot": (2.0, -12.0, -14.0)},
        "jaw": {"rot": (4.0, 0.0, 0.0)},
        "eyelid_L": {"rot": (84.0, 0.0, 0.0)},
        "eyelid_R": {"rot": (84.0, 0.0, 0.0)},
        "tail_01": {"rot": (12.0, 0.0, 14.0)},
        "tail_02": {"rot": (10.0, 0.0, 18.0)},
        "tail_03": {"rot": (8.0, 0.0, 14.0)},
    }
    _build_clip(
        arm_obj,
        "cuddle_nuzzle",
        36,
        [
            (1, _trike_cuddle_base),
            (10, {
                # Warm side cheek-nuzzle press (horns angled safely away, zero frill pinch!)
                "hips": {"loc": (0.010, -0.003, 0.003), "rot": (3.0, -6.0, -9.0)},
                "spine": {"rot": (3.0, -4.0, -7.0)},
                "chest": {"rot": (3.0, -4.0, -7.0)},
                "neck": {"rot": (4.0, -12.0, -14.0)},
                "head": {"rot": (4.0, -16.0, -18.0)},
                "jaw": {"rot": (6.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (86.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (86.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, -14.0)},
                "tail_02": {"rot": (12.0, 0.0, -18.0)},
                "tail_03": {"rot": (10.0, 0.0, -14.0)},
            }),
            (18, {
                "hips": {"loc": (0.003, 0.0, 0.001), "rot": (1.0, -2.0, -3.0)},
                "spine": {"rot": (1.0, -1.0, -3.0)},
                "chest": {"rot": (1.0, -2.0, -3.0)},
                "neck": {"rot": (0.0, -4.0, -6.0)},
                "head": {"rot": (0.0, -8.0, -8.0)},
                "jaw": {"rot": (8.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (84.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (84.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, 16.0)},
                "tail_02": {"rot": (10.0, 0.0, 20.0)},
                "tail_03": {"rot": (8.0, 0.0, 16.0)},
            }),
            (27, {
                "hips": {"loc": (0.009, -0.002, 0.003), "rot": (2.5, -5.0, -8.0)},
                "spine": {"rot": (2.5, -4.0, -6.0)},
                "chest": {"rot": (2.5, -4.0, -6.0)},
                "neck": {"rot": (3.0, -10.0, -12.0)},
                "head": {"rot": (3.0, -14.0, -16.0)},
                "jaw": {"rot": (6.0, 0.0, 0.0)},
                "eyelid_L": {"rot": (86.0, 0.0, 0.0)},
                "eyelid_R": {"rot": (86.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, -16.0)},
                "tail_02": {"rot": (12.0, 0.0, -20.0)},
                "tail_03": {"rot": (10.0, 0.0, -16.0)},
            }),
            (36, _trike_cuddle_base),
        ],
        is_loop=True,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.95, "blink_crescent": 0.9}),
            (18, {"happy_smile": 1.0, "blink_crescent": 0.95}),
            (36, {"happy_smile": 0.95, "blink_crescent": 0.9}),
        ],
    )

    # 36. PASS_TOSS (30 frames / 1.25s — determined low horn-scoop wind-up -> crisp pass nudge at f11/0.42s -> proud hop!)
    _build_clip(
        arm_obj,
        "pass_toss",
        30,
        [
            (1, _trike_neutral_boop),
            (6, {
                # Determined low horn aim + quick eager front-right hoof scrape!
                "hips": {"loc": (0.0, 0.012, 0.004), "rot": (6.0, 0.0, 0.0)},
                "chest": {"rot": (5.0, 0.0, 0.0)},
                "neck": {"rot": (14.0, 0.0, 0.0)},
                "head": {"rot": (18.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (32.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-36.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, -16.0)},
                "tail_02": {"rot": (12.0, 0.0, -20.0)},
            }),
            (9, {
                "hips": {"loc": (0.0, 0.016, 0.004), "rot": (8.0, 0.0, 0.0)},
                "chest": {"rot": (6.0, 0.0, 0.0)},
                "neck": {"rot": (16.0, 0.0, 0.0)},
                "head": {"rot": (20.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (10.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-12.0, 0.0, 0.0)},
                "tail_01": {"rot": (16.0, 0.0, 18.0)},
                "tail_02": {"rot": (14.0, 0.0, 22.0)},
            }),
            (13, {
                # CRISP FORWARD HORN-SCOOP NUDGE! (synced with 0.42s buddy_ball_pass, zero frill pinch!)
                "hips": {"loc": (0.0, -0.026, 0.018), "rot": (-4.0, 0.0, 0.0)},
                "chest": {"rot": (-4.0, 0.0, 0.0)},
                "neck": {"rot": (-5.0, 4.0, 6.0)},
                "head": {"rot": (-6.0, 6.0, 8.0)},
                "jaw": {"rot": (22.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (22.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-26.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (22.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-26.0, 0.0, 0.0)},
                "tail_01": {"rot": (16.0, 0.0, -24.0)},
                "tail_02": {"rot": (14.0, 0.0, -28.0)},
                "tail_03": {"rot": (12.0, 0.0, -22.0)},
            }),
            (20, {
                "hips": {"loc": (0.0, -0.008, 0.004), "rot": (-2.0, 0.0, 0.0)},
                "chest": {"rot": (-2.0, 0.0, 0.0)},
                "neck": {"rot": (-3.0, -6.0, -6.0)},
                "head": {"rot": (-3.0, -8.0, -8.0)},
                "jaw": {"rot": (16.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, 20.0)},
                "tail_02": {"rot": (12.0, 0.0, 24.0)},
            }),
            (30, _trike_neutral_boop),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.45}),
            (9, {"happy_smile": 0.55, "brow_fierce": 0.5}),
            (13, {"happy_smile": 1.0, "brow_fierce": 0.0}),
            (20, {"happy_smile": 1.0, "blink_crescent": 0.35}),
            (30, {"happy_smile": 0.45, "blink_crescent": 0.0}),
        ],
    )

    # 37. tower_bash (44f / 1.833s one-shot) — Mini bull-charge hoof paw + snappy horn-boop bash + proud prance!
    _build_clip(
        arm_obj,
        "tower_bash",
        44,
        [
            (1, _trike_neutral_boop),
            (7, {
                # Cheeky lowered horns + right front hoof lifted to paw the rug!
                "hips": {"loc": (0.0, 0.010, -0.003), "rot": (4.0, 0.0, 0.0)},
                "spine": {"rot": (3.0, 0.0, 0.0)},
                "chest": {"rot": (4.0, 0.0, 0.0)},
                "neck": {"rot": (10.0, 0.0, 0.0)},
                "head": {"rot": (14.0, 0.0, 4.0)},
                "jaw": {"rot": (6.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (28.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-36.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, -14.0)},
                "tail_02": {"rot": (8.0, 0.0, -18.0)},
            }),
            (14, {
                # Hoof scrape back + coiled springy launch squat!
                "hips": {"loc": (0.0, 0.018, -0.006), "rot": (6.0, 0.0, 0.0)},
                "spine": {"rot": (4.0, 0.0, 0.0)},
                "chest": {"rot": (6.0, 0.0, 0.0)},
                "neck": {"rot": (14.0, 0.0, -4.0)},
                "head": {"rot": (18.0, 0.0, -4.0)},
                "jaw": {"rot": (10.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (-10.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (8.0, 0.0, 0.0)},
                "tail_01": {"rot": (12.0, 0.0, 18.0)},
                "tail_02": {"rot": (10.0, 0.0, 22.0)},
            }),
            (22, {
                # IMPACT PEAK (f22 = 0.92s): Forward mini-charge horn-flick bash! (frill-safe backward pitch = -13 deg!)
                "hips": {"loc": (0.0, -0.028, 0.008), "rot": (-2.0, 0.0, 4.0)},
                "spine": {"rot": (-2.0, 0.0, 4.0)},
                "chest": {"rot": (-2.0, 0.0, 4.0)},
                "neck": {"rot": (-3.0, 4.0, 6.0)},
                "head": {"rot": (-4.0, 6.0, 8.0)},
                "jaw": {"rot": (20.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (16.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-18.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (16.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-18.0, 0.0, 0.0)},
                "tail_01": {"rot": (16.0, 0.0, -24.0)},
                "tail_02": {"rot": (14.0, 0.0, -28.0)},
                "tail_03": {"rot": (12.0, 0.0, -22.0)},
            }),
            (31, {
                # Proud joyful victory prance + happy tail swish!
                "hips": {"loc": (0.0, -0.008, 0.016), "rot": (-2.0, 0.0, -3.0)},
                "spine": {"rot": (-1.0, 0.0, -2.0)},
                "chest": {"rot": (-2.0, 0.0, -2.0)},
                "neck": {"rot": (-2.0, -5.0, -6.0)},
                "head": {"rot": (-3.0, -7.0, -8.0)},
                "jaw": {"rot": (18.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (20.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (-24.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (20.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (-24.0, 0.0, 0.0)},
                "tail_01": {"rot": (14.0, 0.0, 22.0)},
                "tail_02": {"rot": (12.0, 0.0, 26.0)},
                "tail_03": {"rot": (10.0, 0.0, 20.0)},
            }),
            (38, {
                "hips": {"loc": (0.0, 0.0, 0.002), "rot": (1.0, 0.0, 0.0)},
                "neck": {"rot": (0.0, 2.0, 2.0)},
                "head": {"rot": (0.0, 3.0, 3.0)},
                "jaw": {"rot": (10.0, 0.0, 0.0)},
                "front_upper_L": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_L": {"rot": (0.0, 0.0, 0.0)},
                "front_upper_R": {"rot": (0.0, 0.0, 0.0)},
                "front_lower_R": {"rot": (0.0, 0.0, 0.0)},
                "tail_01": {"rot": (10.0, 0.0, -14.0)},
                "tail_02": {"rot": (8.0, 0.0, -16.0)},
            }),
            (44, _trike_neutral_boop),
        ],
        is_loop=False,
        mesh_obj=mesh_obj,
        morph_keys=[
            (1, {"happy_smile": 0.45, "brow_fierce": 0.0, "blink_crescent": 0.0}),
            (14, {"happy_smile": 0.55, "brow_fierce": 0.65, "blink_crescent": 0.0}),
            (22, {"happy_smile": 1.0, "brow_fierce": 0.15, "blink_crescent": 0.0}),
            (31, {"happy_smile": 1.0, "brow_fierce": 0.0, "blink_crescent": 0.55}),
            (38, {"happy_smile": 0.75, "brow_fierce": 0.0, "blink_crescent": 0.0}),
            (44, {"happy_smile": 0.45, "brow_fierce": 0.0, "blink_crescent": 0.0}),
        ],
    )

    arm_obj.animation_data.action = None
    _reset_pose(arm_obj)
