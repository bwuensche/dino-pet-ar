"""
30-bone Pterosaur Armature & 26-clip NLA animation contract for Photorealistic Mini Pterodactyl (ptero_mini).
Strictly compliant with docs/ASSET_PIPELINE.md (Three.js WebXR + Godot 4 OpenXR compatible).

Bone roll conventions (explicitly aligned via align_roll):
- Wing bones (`wing_upper/forearm/hand/tip_L/R`) have local +Z aligned toward world +Z:
    * rotX > 0 = wing flap UP (upstroke), rotX < 0 = wing flap DOWN (downstroke) on BOTH L and R!
    * rotZ: on L, +rotZ sweeps wing BACKWARD (folding); on R, -rotZ sweeps wing BACKWARD (folding)!
    * rotY: wing airfoil twist / dihedral pitch (pronation/supination).
- `jaw`: rotX > 0 opens lower mandible DOWNWARD.
- `eyelid_L/R`: rotX > 0 closes upper reptilian eyelid DOWNWARD over cornea.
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
    # Dedicated flight & falconry hand-perching clips:
    "fly_flap",
    "fly_glide",
    "takeoff",
    "land",
    "hand_perch",
)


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

    # Articulated mandible & predatory avian-reptile eyes
    # Note: align_up=(0, 0, -1) gives local +X = world +X so +rotX opens jaw DOWNWARD and closes eyelids DOWNWARD!
    add_bone("jaw", (0.0, -0.072, 0.207), (0.0, -0.174, 0.203), parent="head", align_up=(0.0, 0.0, -1.0))
    add_bone("eye_L", (0.013, -0.076, 0.2235), (0.021, -0.084, 0.2235), parent="head")
    add_bone("eye_R", (-0.013, -0.076, 0.2235), (-0.021, -0.084, 0.2235), parent="head")
    add_bone("eyelid_L", (0.013, -0.076, 0.2235), (0.017, -0.088, 0.227), parent="head", align_up=(0.0, 0.0, -1.0))
    add_bone("eyelid_R", (-0.013, -0.076, 0.2235), (-0.017, -0.088, 0.227), parent="head", align_up=(0.0, 0.0, -1.0))

    # Mandatory attachment sockets
    add_bone("socket_mouth", (0.0, -0.150, 0.208), (0.0, -0.174, 0.208), parent="head")
    add_bone("socket_hat", (0.0, -0.052, 0.242), (0.0, -0.052, 0.268), parent="head")
    add_bone("socket_neck", (0.0, -0.044, 0.180), (0.0, -0.068, 0.180), parent="chest")

    # 4-segment pterosaur wings (outstretched in rest pose for artifact-free membrane skinning & UV)
    for side, s in [("L", 1.0), ("R", -1.0)]:
        add_bone(
            f"wing_upper_{side}",
            (s * 0.024, -0.024, 0.160),
            (s * 0.086, -0.018, 0.164),
            parent="chest",
            align_up=(0.0, 0.0, 1.0),
        )
        add_bone(
            f"wing_forearm_{side}",
            (s * 0.086, -0.018, 0.164),
            (s * 0.160, -0.038, 0.168),
            parent=f"wing_upper_{side}",
            connect=True,
            align_up=(0.0, 0.0, 1.0),
        )
        add_bone(
            f"wing_hand_{side}",
            (s * 0.160, -0.038, 0.168),
            (s * 0.256, -0.012, 0.172),
            parent=f"wing_forearm_{side}",
            connect=True,
            align_up=(0.0, 0.0, 1.0),
        )
        add_bone(
            f"wing_tip_{side}",
            (s * 0.256, -0.012, 0.172),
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
        add_bone(f"shin_{side}", (s * 0.027, 0.016, 0.044), (s * 0.027, 0.026, 0.011), parent=f"thigh_{side}", connect=True)
        add_bone(f"foot_{side}", (s * 0.027, 0.026, 0.011), (s * 0.027, -0.016, 0.005), parent=f"shin_{side}", connect=True)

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
    Helper returning symmetrical L/R wing bone rotations.
    - flap > 0 = UP, flap < 0 = DOWN (same sign on L and R!)
    - sweep > 0 = BACKWARD (fold toward tail), sweep < 0 = FORWARD (mirrored sign on R!)
    - twist > 0 = leading edge pitches UP (mirrored sign on R!)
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


def _folded_wings(tuck=1.0, droop=0.0):
    """
    Natural perched/roosting pterosaur folded-wing posture (matching concept turnaround left view):
    Humerus & forearm hug neatly down along the flanks, wrists sit low beside the hips,
    and the elongated 4th wing finger sweeps sleekly back-and-up tight behind the shoulders!
    """
    return _wings_sym(
        upper_flap=-56.0 * tuck + droop,
        upper_sweep=42.0 * tuck,
        upper_twist=-10.0 * tuck,
        fore_flap=-18.0 * tuck,
        fore_sweep=-24.0 * tuck,
        fore_twist=10.0 * tuck,
        hand_flap=34.0 * tuck,
        hand_sweep=138.0 * tuck,
        hand_twist=-14.0 * tuck,
        tip_flap=6.0 * tuck,
        tip_sweep=10.0 * tuck,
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


def build_all_ptero_animations(arm_obj):
    bpy.context.scene.render.fps = 24
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"

    # 1. idle (56f / 2.33s) — Perched upright with folded wings, subtle breathing & alert raptor glances
    _build_clip(
        arm_obj,
        "idle",
        56,
        [
            (1, _merge(_folded_wings(0.95), {"hips": {"loc": (0, 0, 0.0)}, "spine": {"rot": (4, 0, 0)}, "neck": {"rot": (-4, 0, 0)}, "head": {"rot": (3, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (16, _merge(_folded_wings(0.92, droop=3), {"hips": {"loc": (0, 0, 0.003)}, "spine": {"rot": (6, 0, 0)}, "neck": {"rot": (-2, 5, 0)}, "head": {"rot": (1, 10, 4)}, "tail_01": {"rot": (4, 0, 4)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (28, _merge(_folded_wings(0.95), {"hips": {"loc": (0, 0, 0.0)}, "spine": {"rot": (3, 0, 0)}, "neck": {"rot": (-4, 0, 0)}, "head": {"rot": (3, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (38, _merge(_folded_wings(0.93, droop=2), {"hips": {"loc": (0, 0, 0.002)}, "spine": {"rot": (5, 0, 0)}, "neck": {"rot": (-3, -6, 0)}, "head": {"rot": (2, -9, -3)}, "tail_01": {"rot": (3, 0, -4)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (46, _merge(_folded_wings(0.95), {"eyelid_L": {"rot": (56, 0, 0)}, "eyelid_R": {"rot": (56, 0, 0)}, "head": {"rot": (3, -4, 0)}})),
            (50, _merge(_folded_wings(0.95), {"eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "head": {"rot": (3, 0, 0)}})),
            (56, _merge(_folded_wings(0.95), {"hips": {"loc": (0, 0, 0.0)}, "spine": {"rot": (4, 0, 0)}, "neck": {"rot": (-4, 0, 0)}, "head": {"rot": (3, 0, 0)}, "tail_01": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
        ],
    )

    # 2. walk (22f / 0.92s) — Authentic pterosaur ground stalk (semi-folded wing-knuckle stride & bobbing head)
    _build_clip(
        arm_obj,
        "walk",
        22,
        [
            (1, _merge(_folded_wings(0.88), {"hips": {"loc": (0, 0, 0.0), "rot": (12, 0, 0)}, "spine": {"rot": (10, 0, 0)}, "neck": {"rot": (-12, 0, 0)}, "head": {"rot": (-4, 0, 0)}, "thigh_L": {"rot": (-22, 0, 0)}, "shin_L": {"rot": (18, 0, 0)}, "thigh_R": {"rot": (18, 0, 0)}, "shin_R": {"rot": (-6, 0, 0)}})),
            (6, _merge(_folded_wings(0.84, droop=6), {"hips": {"loc": (0, 0, 0.008), "rot": (14, 0, -5)}, "spine": {"rot": (12, 0, 0)}, "neck": {"rot": (-16, 0, 0)}, "head": {"rot": (-2, 4, 0)}, "thigh_L": {"rot": (4, 0, 0)}, "shin_L": {"rot": (0, 0, 0)}, "thigh_R": {"rot": (-18, 0, 0)}, "shin_R": {"rot": (24, 0, 0)}})),
            (12, _merge(_folded_wings(0.88), {"hips": {"loc": (0, 0, 0.0), "rot": (12, 0, 0)}, "spine": {"rot": (10, 0, 0)}, "neck": {"rot": (-12, 0, 0)}, "head": {"rot": (-4, 0, 0)}, "thigh_L": {"rot": (18, 0, 0)}, "shin_L": {"rot": (-6, 0, 0)}, "thigh_R": {"rot": (-22, 0, 0)}, "shin_R": {"rot": (18, 0, 0)}})),
            (17, _merge(_folded_wings(0.84, droop=6), {"hips": {"loc": (0, 0, 0.008), "rot": (14, 0, 5)}, "spine": {"rot": (12, 0, 0)}, "neck": {"rot": (-16, 0, 0)}, "head": {"rot": (-2, -4, 0)}, "thigh_L": {"rot": (-18, 0, 0)}, "shin_L": {"rot": (24, 0, 0)}, "thigh_R": {"rot": (4, 0, 0)}, "shin_R": {"rot": (0, 0, 0)}})),
            (22, _merge(_folded_wings(0.88), {"hips": {"loc": (0, 0, 0.0), "rot": (12, 0, 0)}, "spine": {"rot": (10, 0, 0)}, "neck": {"rot": (-12, 0, 0)}, "head": {"rot": (-4, 0, 0)}, "thigh_L": {"rot": (-22, 0, 0)}, "shin_L": {"rot": (18, 0, 0)}, "thigh_R": {"rot": (18, 0, 0)}, "shin_R": {"rot": (-6, 0, 0)}})),
        ],
    )

    # 3. run (14f / 0.58s) — Wing-assisted bounding sprint (half-spread flapping balance!)
    _build_clip(
        arm_obj,
        "run",
        14,
        [
            (1, _merge(_wings_sym(upper_flap=10, upper_sweep=14, fore_flap=-6, fore_sweep=12, hand_sweep=32), {"hips": {"loc": (0, 0, 0.004), "rot": (18, 0, 0)}, "spine": {"rot": (12, 0, 0)}, "neck": {"rot": (-18, 0, 0)}, "thigh_L": {"rot": (-32, 0, 0)}, "thigh_R": {"rot": (26, 0, 0)}})),
            (7, _merge(_wings_sym(upper_flap=-24, upper_sweep=18, fore_flap=-12, fore_sweep=14, hand_sweep=26), {"hips": {"loc": (0, 0, 0.018), "rot": (14, 0, 0)}, "spine": {"rot": (8, 0, 0)}, "neck": {"rot": (-14, 0, 0)}, "thigh_L": {"rot": (26, 0, 0)}, "thigh_R": {"rot": (-32, 0, 0)}})),
            (14, _merge(_wings_sym(upper_flap=10, upper_sweep=14, fore_flap=-6, fore_sweep=12, hand_sweep=32), {"hips": {"loc": (0, 0, 0.004), "rot": (18, 0, 0)}, "spine": {"rot": (12, 0, 0)}, "neck": {"rot": (-18, 0, 0)}, "thigh_L": {"rot": (-32, 0, 0)}, "thigh_R": {"rot": (26, 0, 0)}})),
        ],
    )

    # 4. fly_flap (16f / 0.67s) — Powerful, realistic pterosaur figure-8 wingbeat!
    _build_clip(
        arm_obj,
        "fly_flap",
        16,
        [
            # Frame 1: High upstroke peak (wrists slightly flexed, wingtips trailing gracefully)
            (1, _merge(
                _wings_sym(upper_flap=34, upper_sweep=10, upper_twist=14, fore_flap=16, fore_sweep=8, fore_twist=6, hand_flap=-14, hand_sweep=14, tip_flap=-18, tip_sweep=12),
                {"hips": {"loc": (0, 0, -0.008), "rot": (48, 0, 0)}, "spine": {"rot": (14, 0, 0)}, "chest": {"rot": (8, 0, 0)}, "neck": {"rot": (-46, 0, 0)}, "head": {"rot": (-16, 0, 0)}, "thigh_L": {"rot": (52, 0, 0)}, "thigh_R": {"rot": (52, 0, 0)}, "shin_L": {"rot": (-18, 0, 0)}, "shin_R": {"rot": (-18, 0, 0)}, "foot_L": {"rot": (24, 0, 0)}, "foot_R": {"rot": (24, 0, 0)}, "tail_01": {"rot": (-8, 0, 0)}},
            )),
            # Frame 5: Mid-downstroke power drive (broad flat extended airfoil sweeping forward-down)
            (5, _merge(
                _wings_sym(upper_flap=-4, upper_sweep=-6, upper_twist=-12, fore_flap=-2, fore_sweep=-4, fore_twist=-8, hand_flap=6, hand_sweep=-2, tip_flap=10, tip_sweep=4),
                {"hips": {"loc": (0, 0, 0.010), "rot": (52, 0, 0)}, "spine": {"rot": (12, 0, 0)}, "chest": {"rot": (6, 0, 0)}, "neck": {"rot": (-48, 0, 0)}, "head": {"rot": (-16, 0, 0)}, "thigh_L": {"rot": (56, 0, 0)}, "thigh_R": {"rot": (56, 0, 0)}, "shin_L": {"rot": (-20, 0, 0)}, "shin_R": {"rot": (-20, 0, 0)}, "foot_L": {"rot": (24, 0, 0)}, "foot_R": {"rot": (24, 0, 0)}, "tail_01": {"rot": (-4, 0, 0)}},
            )),
            # Frame 9: Full downstroke bottom (body lifted up from thrust!)
            (9, _merge(
                _wings_sym(upper_flap=-34, upper_sweep=-10, upper_twist=-16, fore_flap=-16, fore_sweep=4, fore_twist=-8, hand_flap=-8, hand_sweep=8, tip_flap=8, tip_sweep=10),
                {"hips": {"loc": (0, 0, 0.018), "rot": (54, 0, 0)}, "spine": {"rot": (10, 0, 0)}, "chest": {"rot": (4, 0, 0)}, "neck": {"rot": (-50, 0, 0)}, "head": {"rot": (-14, 0, 0)}, "thigh_L": {"rot": (58, 0, 0)}, "thigh_R": {"rot": (58, 0, 0)}, "shin_L": {"rot": (-22, 0, 0)}, "shin_R": {"rot": (-22, 0, 0)}, "foot_L": {"rot": (24, 0, 0)}, "foot_R": {"rot": (24, 0, 0)}, "tail_01": {"rot": (2, 0, 0)}},
            )),
            # Frame 13: Mid-upstroke recovery (wrists tuck slightly to cut air drag)
            (13, _merge(
                _wings_sym(upper_flap=14, upper_sweep=14, upper_twist=16, fore_flap=10, fore_sweep=16, fore_twist=10, hand_flap=-22, hand_sweep=22, tip_flap=-20, tip_sweep=16),
                {"hips": {"loc": (0, 0, 0.002), "rot": (49, 0, 0)}, "spine": {"rot": (13, 0, 0)}, "chest": {"rot": (7, 0, 0)}, "neck": {"rot": (-47, 0, 0)}, "head": {"rot": (-15, 0, 0)}, "thigh_L": {"rot": (54, 0, 0)}, "thigh_R": {"rot": (54, 0, 0)}, "shin_L": {"rot": (-19, 0, 0)}, "shin_R": {"rot": (-19, 0, 0)}, "foot_L": {"rot": (24, 0, 0)}, "foot_R": {"rot": (24, 0, 0)}, "tail_01": {"rot": (-5, 0, 0)}},
            )),
            (16, _merge(
                _wings_sym(upper_flap=34, upper_sweep=10, upper_twist=14, fore_flap=16, fore_sweep=8, fore_twist=6, hand_flap=-14, hand_sweep=14, tip_flap=-18, tip_sweep=12),
                {"hips": {"loc": (0, 0, -0.008), "rot": (48, 0, 0)}, "spine": {"rot": (14, 0, 0)}, "chest": {"rot": (8, 0, 0)}, "neck": {"rot": (-46, 0, 0)}, "head": {"rot": (-16, 0, 0)}, "thigh_L": {"rot": (52, 0, 0)}, "thigh_R": {"rot": (52, 0, 0)}, "shin_L": {"rot": (-18, 0, 0)}, "shin_R": {"rot": (-18, 0, 0)}, "foot_L": {"rot": (24, 0, 0)}, "foot_R": {"rot": (24, 0, 0)}, "tail_01": {"rot": (-8, 0, 0)}},
            )),
        ],
    )

    # 5. fly_glide (42f / 1.75s) — Majestic soaring glide with subtle thermal wingtip flex
    _build_clip(
        arm_obj,
        "fly_glide",
        42,
        [
            (1, _merge(
                _wings_sym(upper_flap=8, upper_sweep=6, upper_twist=-3, fore_flap=3, fore_sweep=4, hand_flap=-2, hand_sweep=6, tip_flap=6, tip_sweep=6),
                {"hips": {"loc": (0, 0, 0.0), "rot": (52, 0, 0)}, "spine": {"rot": (12, 0, 0)}, "neck": {"rot": (-48, 0, 0)}, "head": {"rot": (-16, 4, 0)}, "thigh_L": {"rot": (58, 0, 0)}, "thigh_R": {"rot": (58, 0, 0)}, "shin_L": {"rot": (-22, 0, 0)}, "shin_R": {"rot": (-22, 0, 0)}, "foot_L": {"rot": (28, 0, 0)}, "foot_R": {"rot": (28, 0, 0)}},
            )),
            (21, _merge(
                _wings_sym(upper_flap=12, upper_sweep=8, upper_twist=-1, fore_flap=5, fore_sweep=6, hand_flap=1, hand_sweep=8, tip_flap=10, tip_sweep=8),
                {"hips": {"loc": (0, 0, 0.008), "rot": (50, 0, 0)}, "spine": {"rot": (11, 0, 0)}, "neck": {"rot": (-46, 0, 0)}, "head": {"rot": (-14, -5, 0)}, "thigh_L": {"rot": (58, 0, 0)}, "thigh_R": {"rot": (58, 0, 0)}, "shin_L": {"rot": (-22, 0, 0)}, "shin_R": {"rot": (-22, 0, 0)}, "foot_L": {"rot": (28, 0, 0)}, "foot_R": {"rot": (28, 0, 0)}},
            )),
            (42, _merge(
                _wings_sym(upper_flap=8, upper_sweep=6, upper_twist=-3, fore_flap=3, fore_sweep=4, hand_flap=-2, hand_sweep=6, tip_flap=6, tip_sweep=6),
                {"hips": {"loc": (0, 0, 0.0), "rot": (52, 0, 0)}, "spine": {"rot": (12, 0, 0)}, "neck": {"rot": (-48, 0, 0)}, "head": {"rot": (-16, 4, 0)}, "thigh_L": {"rot": (58, 0, 0)}, "thigh_R": {"rot": (58, 0, 0)}, "shin_L": {"rot": (-22, 0, 0)}, "shin_R": {"rot": (-22, 0, 0)}, "foot_L": {"rot": (28, 0, 0)}, "foot_R": {"rot": (28, 0, 0)}},
            )),
        ],
    )

    # 6. takeoff (18f / 0.75s) — Crouch vault + explosive full-span launch stroke!
    _build_clip(
        arm_obj,
        "takeoff",
        18,
        [
            (1, _merge(_folded_wings(0.90), {"hips": {"loc": (0, 0, -0.022), "rot": (18, 0, 0)}, "thigh_L": {"rot": (-28, 0, 0)}, "thigh_R": {"rot": (-28, 0, 0)}, "shin_L": {"rot": (32, 0, 0)}, "shin_R": {"rot": (32, 0, 0)}, "neck": {"rot": (-14, 0, 0)}})),
            (6, _merge(_wings_sym(upper_flap=42, upper_sweep=8, upper_twist=18, fore_flap=18, hand_flap=-8, hand_sweep=10), {"hips": {"loc": (0, 0, 0.014), "rot": (28, 0, 0)}, "thigh_L": {"rot": (22, 0, 0)}, "thigh_R": {"rot": (22, 0, 0)}, "neck": {"rot": (-24, 0, 0)}, "head": {"rot": (-10, 0, 0)}})),
            (12, _merge(_wings_sym(upper_flap=-36, upper_sweep=-12, upper_twist=-16, fore_flap=-16, hand_flap=-6, tip_flap=10), {"hips": {"loc": (0, 0, 0.036), "rot": (44, 0, 0)}, "thigh_L": {"rot": (48, 0, 0)}, "thigh_R": {"rot": (48, 0, 0)}, "shin_L": {"rot": (-18, 0, 0)}, "shin_R": {"rot": (-18, 0, 0)}, "neck": {"rot": (-38, 0, 0)}, "head": {"rot": (-14, 0, 0)}})),
            (18, _merge(_wings_sym(upper_flap=24, upper_sweep=8, upper_twist=12, fore_flap=12, hand_flap=-10, hand_sweep=12), {"hips": {"loc": (0, 0, 0.012), "rot": (50, 0, 0)}, "thigh_L": {"rot": (54, 0, 0)}, "thigh_R": {"rot": (54, 0, 0)}, "neck": {"rot": (-46, 0, 0)}, "head": {"rot": (-15, 0, 0)}})),
        ],
    )

    # 7. land (17f / 0.71s) — Falcon-like braking wing flare, talons extended forward, settle & tuck wings!
    _build_clip(
        arm_obj,
        "land",
        17,
        [
            (1, _merge(_wings_sym(upper_flap=28, upper_sweep=-18, upper_twist=24, fore_flap=12, fore_sweep=-10, hand_flap=6, hand_sweep=-6), {"hips": {"loc": (0, 0, 0.022), "rot": (16, 0, 0)}, "spine": {"rot": (-6, 0, 0)}, "neck": {"rot": (-10, 0, 0)}, "head": {"rot": (6, 0, 0)}, "thigh_L": {"rot": (-32, 0, 0)}, "thigh_R": {"rot": (-32, 0, 0)}, "shin_L": {"rot": (14, 0, 0)}, "shin_R": {"rot": (14, 0, 0)}, "foot_L": {"rot": (-18, 0, 0)}, "foot_R": {"rot": (-18, 0, 0)}})),
            (7, _merge(_wings_sym(upper_flap=42, upper_sweep=-10, upper_twist=16, fore_flap=10, hand_flap=12, hand_sweep=16), {"hips": {"loc": (0, 0, -0.014), "rot": (6, 0, 0)}, "spine": {"rot": (4, 0, 0)}, "neck": {"rot": (-4, 0, 0)}, "thigh_L": {"rot": (-20, 0, 0)}, "thigh_R": {"rot": (-20, 0, 0)}, "shin_L": {"rot": (24, 0, 0)}, "shin_R": {"rot": (24, 0, 0)}, "foot_L": {"rot": (0, 0, 0)}, "foot_R": {"rot": (0, 0, 0)}})),
            (13, _merge(_folded_wings(0.75, droop=10), {"hips": {"loc": (0, 0, -0.004), "rot": (4, 0, 0)}, "thigh_L": {"rot": (-6, 0, 0)}, "thigh_R": {"rot": (-6, 0, 0)}, "shin_L": {"rot": (6, 0, 0)}, "shin_R": {"rot": (6, 0, 0)}})),
            (17, _merge(_folded_wings(0.95), {"hips": {"loc": (0, 0, 0.0), "rot": (2, 0, 0)}, "spine": {"rot": (4, 0, 0)}, "neck": {"rot": (-4, 0, 0)}, "head": {"rot": (3, 0, 0)}})),
        ],
    )

    # 8. hand_perch (62f / 2.58s) — Perched gracefully on player's hand! Gripping talons, alert glances, subtle balance wing-shrug!
    _build_clip(
        arm_obj,
        "hand_perch",
        62,
        [
            (1, _merge(_folded_wings(0.96), {"hips": {"loc": (0, 0, 0.0), "rot": (2, 0, 0)}, "spine": {"rot": (3, 0, 0)}, "neck": {"rot": (-6, 0, 0)}, "head": {"rot": (4, 0, 0)}, "foot_L": {"rot": (8, 0, 0)}, "foot_R": {"rot": (8, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (14, _merge(_folded_wings(0.92, droop=4), {"hips": {"loc": (0, 0, 0.003), "rot": (4, 0, 2)}, "spine": {"rot": (5, 0, -2)}, "neck": {"rot": (-4, 8, 5)}, "head": {"rot": (2, 12, 8)}, "foot_L": {"rot": (8, 0, 0)}, "foot_R": {"rot": (8, 0, 0)}})),
            (26, _merge(_folded_wings(0.86, droop=12), {"hips": {"loc": (0, 0, 0.005), "rot": (1, 0, -3)}, "spine": {"rot": (2, 0, 3)}, "neck": {"rot": (-7, -4, -3)}, "head": {"rot": (4, -6, -4)}, "foot_L": {"rot": (10, 0, 0)}, "foot_R": {"rot": (10, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (32, _merge(_folded_wings(0.95), {"eyelid_L": {"rot": (56, 0, 0)}, "eyelid_R": {"rot": (56, 0, 0)}, "head": {"rot": (4, -4, 0)}, "foot_L": {"rot": (8, 0, 0)}, "foot_R": {"rot": (8, 0, 0)}})),
            (36, _merge(_folded_wings(0.96), {"eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}, "head": {"rot": (4, 0, 0)}, "foot_L": {"rot": (8, 0, 0)}, "foot_R": {"rot": (8, 0, 0)}})),
            (48, _merge(_folded_wings(0.94, droop=2), {"hips": {"loc": (0, 0, 0.002), "rot": (3, 0, 0)}, "neck": {"rot": (-5, -8, -4)}, "head": {"rot": (1, -11, -6)}, "foot_L": {"rot": (8, 0, 0)}, "foot_R": {"rot": (8, 0, 0)}})),
            (62, _merge(_folded_wings(0.96), {"hips": {"loc": (0, 0, 0.0), "rot": (2, 0, 0)}, "spine": {"rot": (3, 0, 0)}, "neck": {"rot": (-6, 0, 0)}, "head": {"rot": (4, 0, 0)}, "foot_L": {"rot": (8, 0, 0)}, "foot_R": {"rot": (8, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
        ],
    )

    # 9. happy_hop (20f / 0.83s) — Excited flutter-hop spreading wings halfway with happy beak chirp!
    _build_clip(
        arm_obj,
        "happy_hop",
        20,
        [
            (1, _merge(_folded_wings(0.95), {"hips": {"loc": (0, 0, -0.018)}})),
            (6, _merge(_wings_sym(upper_flap=34, upper_sweep=12, fore_flap=10, hand_sweep=22), {"hips": {"loc": (0, 0, 0.055), "rot": (-8, 0, 0)}, "neck": {"rot": (-12, 0, 0)}, "jaw": {"rot": (22, 0, 0)}})),
            (12, _merge(_wings_sym(upper_flap=-16, upper_sweep=18, fore_flap=-6, hand_sweep=34), {"hips": {"loc": (0, 0, 0.024)}, "jaw": {"rot": (8, 0, 0)}})),
            (16, _merge(_folded_wings(0.85, droop=8), {"hips": {"loc": (0, 0, -0.008)}, "jaw": {"rot": (0, 0, 0)}})),
            (20, _merge(_folded_wings(0.95), {"hips": {"loc": (0, 0, 0.0)}})),
        ],
    )

    # 10. hatch_pop (38f / 1.58s) — Unfurling out of the egg shell & stretching brand-new wings wide!
    _build_clip(
        arm_obj,
        "hatch_pop",
        38,
        [
            (1, _merge(_folded_wings(1.05), {"hips": {"loc": (0, 0, -0.045), "rot": (24, 0, 0)}, "neck": {"rot": (26, 0, 0)}, "head": {"rot": (18, 0, 0)}, "eyelid_L": {"rot": (54, 0, 0)}, "eyelid_R": {"rot": (54, 0, 0)}})),
            (12, _merge(_wings_sym(upper_flap=26, upper_sweep=8, fore_flap=10, hand_sweep=24), {"hips": {"loc": (0, 0, 0.030), "rot": (-6, 0, 0)}, "neck": {"rot": (-14, 0, 0)}, "head": {"rot": (-10, 0, 0)}, "jaw": {"rot": (26, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (24, _merge(_wings_sym(upper_flap=10, upper_sweep=6, fore_flap=4, hand_sweep=14), {"hips": {"loc": (0, 0, 0.004)}, "neck": {"rot": (-6, 12, 8)}, "head": {"rot": (2, 14, 12)}, "jaw": {"rot": (0, 0, 0)}})),
            (38, _merge(_folded_wings(0.95), {"hips": {"loc": (0, 0, 0.0)}, "neck": {"rot": (-4, 0, 0)}, "head": {"rot": (3, 0, 0)}})),
        ],
    )

    # 11. pet_purr (34f / 1.42s) — Blissful closed-eye lean into hand, wings slightly puffed & relaxed
    _build_clip(
        arm_obj,
        "pet_purr",
        34,
        [
            (1, _merge(_folded_wings(0.92, droop=-4), {"hips": {"loc": (0, 0, -0.008)}, "spine": {"rot": (-6, 0, 0)}, "neck": {"rot": (-10, 0, 0)}, "head": {"rot": (-10, 0, 8)}, "eyelid_L": {"rot": (54, 0, 0)}, "eyelid_R": {"rot": (54, 0, 0)}})),
            (17, _merge(_folded_wings(0.90, droop=-6), {"hips": {"loc": (0, 0, -0.012)}, "spine": {"rot": (-8, 0, 0)}, "neck": {"rot": (-12, 0, 0)}, "head": {"rot": (-14, 0, -8)}, "eyelid_L": {"rot": (56, 0, 0)}, "eyelid_R": {"rot": (56, 0, 0)}})),
            (34, _merge(_folded_wings(0.92, droop=-4), {"hips": {"loc": (0, 0, -0.008)}, "spine": {"rot": (-6, 0, 0)}, "neck": {"rot": (-10, 0, 0)}, "head": {"rot": (-10, 0, 8)}, "eyelid_L": {"rot": (54, 0, 0)}, "eyelid_R": {"rot": (54, 0, 0)}})),
        ],
    )

    # 12. tickle_squirm (24f / 1.00s) — Playful feather-ruffle wing flutter & chest wiggle!
    _build_clip(
        arm_obj,
        "tickle_squirm",
        24,
        [
            (1, _merge(_folded_wings(0.82, droop=12), {"hips": {"rot": (0, 10, 8)}, "head": {"rot": (4, -10, 10)}, "jaw": {"rot": (16, 0, 0)}})),
            (8, _merge(_folded_wings(0.76, droop=20), {"hips": {"rot": (0, -10, -8)}, "head": {"rot": (6, 10, -10)}, "jaw": {"rot": (20, 0, 0)}})),
            (16, _merge(_folded_wings(0.82, droop=12), {"hips": {"rot": (0, 10, 8)}, "head": {"rot": (4, -10, 10)}, "jaw": {"rot": (14, 0, 0)}})),
            (24, _merge(_folded_wings(0.82, droop=12), {"hips": {"rot": (0, 10, 8)}, "head": {"rot": (4, -10, 10)}, "jaw": {"rot": (16, 0, 0)}})),
        ],
    )

    # 13. eat_chomp (26f / 1.08s) — Sharp avian beak snap-snap & swallow head-toss!
    _build_clip(
        arm_obj,
        "eat_chomp",
        26,
        [
            (1, _merge(_folded_wings(0.92), {"neck": {"rot": (12, 0, 0)}, "head": {"rot": (8, 0, 0)}, "jaw": {"rot": (0, 0, 0)}})),
            (7, _merge(_folded_wings(0.88), {"neck": {"rot": (18, 0, 0)}, "head": {"rot": (10, 0, 0)}, "jaw": {"rot": (34, 0, 0)}})),
            (11, _merge(_folded_wings(0.90), {"neck": {"rot": (14, 0, 0)}, "head": {"rot": (8, 0, 0)}, "jaw": {"rot": (2, 0, 0)}})),
            (16, _merge(_folded_wings(0.88), {"neck": {"rot": (8, 0, 0)}, "head": {"rot": (-6, 0, 0)}, "jaw": {"rot": (24, 0, 0)}})),
            (20, _merge(_folded_wings(0.94), {"neck": {"rot": (-14, 0, 0)}, "head": {"rot": (-16, 0, 0)}, "jaw": {"rot": (0, 0, 0)}})),
            (26, _merge(_folded_wings(0.95), {"neck": {"rot": (-4, 0, 0)}, "head": {"rot": (3, 0, 0)}, "jaw": {"rot": (0, 0, 0)}})),
        ],
    )

    # 14. sneeze_puff (36f / 1.50s) — Freeze → wing-flare inhale → comedic ACHOO recoil!
    _build_clip(
        arm_obj,
        "sneeze_puff",
        36,
        [
            (1, _merge(_folded_wings(0.95), {"head": {"rot": (4, 0, 0)}})),
            (14, _merge(_wings_sym(upper_flap=24, upper_sweep=18, fore_flap=10, hand_sweep=42), {"hips": {"loc": (0, 0, 0.010), "rot": (-10, 0, 0)}, "neck": {"rot": (-22, 0, 0)}, "head": {"rot": (-22, 0, 0)}, "jaw": {"rot": (22, 0, 0)}})),
            (22, _merge(_wings_sym(upper_flap=-18, upper_sweep=26, fore_flap=-10, hand_sweep=54), {"hips": {"loc": (0, 0.025, 0.020), "rot": (22, 0, 0)}, "neck": {"rot": (30, 0, 0)}, "head": {"rot": (24, 0, 0)}, "jaw": {"rot": (36, 0, 0)}, "eyelid_L": {"rot": (58, 0, 0)}, "eyelid_R": {"rot": (58, 0, 0)}})),
            (30, _merge(_folded_wings(0.92), {"hips": {"loc": (0, 0.006, 0.0)}, "neck": {"rot": (0, 12, 0)}, "head": {"rot": (2, -14, 8)}, "jaw": {"rot": (0, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (36, _merge(_folded_wings(0.95), {"hips": {"loc": (0, 0, 0.0)}, "neck": {"rot": (-4, 0, 0)}, "head": {"rot": (3, 0, 0)}})),
        ],
    )

    # 15. stalk_crouch (24f / 1.00s) — Low predatory crouch ready to strike!
    _build_clip(
        arm_obj,
        "stalk_crouch",
        24,
        [
            (1, _merge(_folded_wings(0.84, droop=12), {"hips": {"loc": (0, 0, -0.024), "rot": (22, 0, 4)}, "spine": {"rot": (16, 0, 0)}, "neck": {"rot": (-26, 0, 0)}, "head": {"rot": (-12, 0, 0)}})),
            (12, _merge(_folded_wings(0.82, droop=14), {"hips": {"loc": (0, 0, -0.026), "rot": (24, 0, -4)}, "spine": {"rot": (16, 0, 0)}, "neck": {"rot": (-28, 0, 0)}, "head": {"rot": (-12, 0, 0)}})),
            (24, _merge(_folded_wings(0.84, droop=12), {"hips": {"loc": (0, 0, -0.024), "rot": (22, 0, 4)}, "spine": {"rot": (16, 0, 0)}, "neck": {"rot": (-26, 0, 0)}, "head": {"rot": (-12, 0, 0)}})),
        ],
    )

    # 16. pounce (22f / 0.92s) — Wing-assisted swooping lunge!
    _build_clip(
        arm_obj,
        "pounce",
        22,
        [
            (1, _merge(_folded_wings(0.85), {"hips": {"loc": (0, 0, -0.024), "rot": (24, 0, 0)}})),
            (8, _merge(_wings_sym(upper_flap=22, upper_sweep=8, fore_flap=8, hand_sweep=18), {"hips": {"loc": (0, -0.02, 0.042), "rot": (12, 0, 0)}, "neck": {"rot": (-18, 0, 0)}, "jaw": {"rot": (26, 0, 0)}})),
            (16, _merge(_folded_wings(0.90), {"hips": {"loc": (0, 0, -0.010), "rot": (12, 0, 0)}, "jaw": {"rot": (0, 0, 0)}})),
            (22, _merge(_folded_wings(0.95), {"hips": {"loc": (0, 0, 0.0), "rot": (4, 0, 0)}})),
        ],
    )

    # 17. sleep_loop (72f / 3.00s) — Cozy roosting tuck (head tucked down near wing shoulder, slow breathing)
    _build_clip(
        arm_obj,
        "sleep_loop",
        72,
        [
            (1, _merge(_folded_wings(1.02), {"hips": {"loc": (0, 0, -0.032), "rot": (18, 0, 0)}, "spine": {"rot": (10, 0, 0)}, "neck": {"rot": (18, 16, 0)}, "head": {"rot": (22, 18, 10)}, "thigh_L": {"rot": (-36, 0, 0)}, "thigh_R": {"rot": (-36, 0, 0)}, "shin_L": {"rot": (42, 0, 0)}, "shin_R": {"rot": (42, 0, 0)}, "eyelid_L": {"rot": (62, 0, 0)}, "eyelid_R": {"rot": (62, 0, 0)}})),
            (36, _merge(_folded_wings(1.00, droop=2), {"hips": {"loc": (0, 0, -0.028), "rot": (16, 0, 0)}, "spine": {"rot": (8, 0, 0)}, "neck": {"rot": (16, 16, 0)}, "head": {"rot": (20, 18, 10)}, "thigh_L": {"rot": (-36, 0, 0)}, "thigh_R": {"rot": (-36, 0, 0)}, "shin_L": {"rot": (42, 0, 0)}, "shin_R": {"rot": (42, 0, 0)}, "eyelid_L": {"rot": (62, 0, 0)}, "eyelid_R": {"rot": (62, 0, 0)}})),
            (72, _merge(_folded_wings(1.02), {"hips": {"loc": (0, 0, -0.032), "rot": (18, 0, 0)}, "spine": {"rot": (10, 0, 0)}, "neck": {"rot": (18, 16, 0)}, "head": {"rot": (22, 18, 10)}, "thigh_L": {"rot": (-36, 0, 0)}, "thigh_R": {"rot": (-36, 0, 0)}, "shin_L": {"rot": (42, 0, 0)}, "shin_R": {"rot": (42, 0, 0)}, "eyelid_L": {"rot": (62, 0, 0)}, "eyelid_R": {"rot": (62, 0, 0)}})),
        ],
    )

    # 18. jump_up (18f / 0.75s) — Wing-flap vault upward
    _build_clip(
        arm_obj,
        "jump_up",
        18,
        [
            (1, _merge(_folded_wings(0.92), {"hips": {"loc": (0, 0, -0.024)}})),
            (7, _merge(_wings_sym(upper_flap=36, upper_sweep=8, fore_flap=14, hand_sweep=14), {"hips": {"loc": (0, 0, 0.026), "rot": (-10, 0, 0)}, "thigh_L": {"rot": (34, 0, 0)}, "thigh_R": {"rot": (34, 0, 0)}})),
            (13, _merge(_wings_sym(upper_flap=-28, upper_sweep=-4, fore_flap=-12, hand_sweep=12), {"hips": {"loc": (0, 0, 0.018), "rot": (8, 0, 0)}, "thigh_L": {"rot": (-18, 0, 0)}, "thigh_R": {"rot": (-18, 0, 0)}})),
            (18, _merge(_folded_wings(0.95), {"hips": {"loc": (0, 0, 0.0)}})),
        ],
    )

    # 19. jump_down (16f / 0.67s) — Parachuting wing-flare drop
    _build_clip(
        arm_obj,
        "jump_down",
        16,
        [
            (1, _merge(_wings_sym(upper_flap=30, upper_sweep=-6, upper_twist=18, fore_flap=10, hand_sweep=8), {"hips": {"loc": (0, 0, 0.016), "rot": (12, 0, 0)}, "thigh_L": {"rot": (-24, 0, 0)}, "thigh_R": {"rot": (-24, 0, 0)}})),
            (10, _merge(_wings_sym(upper_flap=38, upper_sweep=10, fore_flap=8, hand_sweep=26), {"hips": {"loc": (0, 0, -0.014), "rot": (6, 0, 0)}})),
            (16, _merge(_folded_wings(0.95), {"hips": {"loc": (0, 0, 0.0)}})),
        ],
    )

    # 20. trick_rawr (32f / 1.33s) — Dramatic threat/greeting display: full wingspan flare + fierce pterosaur shriek!
    _build_clip(
        arm_obj,
        "trick_rawr",
        32,
        [
            (1, _merge(_folded_wings(0.95), {"hips": {"loc": (0, 0, 0.0)}, "jaw": {"rot": (0, 0, 0)}})),
            (8, _merge(_wings_sym(upper_flap=24, upper_sweep=-10, upper_twist=18, fore_flap=12, hand_flap=4, hand_sweep=8), {"hips": {"loc": (0, 0, 0.014), "rot": (-14, 0, 0)}, "spine": {"rot": (-10, 0, 0)}, "neck": {"rot": (-16, 0, 0)}, "head": {"rot": (-14, 0, 0)}, "jaw": {"rot": (42, 0, 0)}})),
            (16, _merge(_wings_sym(upper_flap=32, upper_sweep=-14, upper_twist=22, fore_flap=14, hand_flap=8, hand_sweep=4), {"hips": {"loc": (0, 0, 0.018), "rot": (-18, 0, 0)}, "spine": {"rot": (-12, 0, 0)}, "neck": {"rot": (-20, 0, 0)}, "head": {"rot": (-18, 0, 0)}, "jaw": {"rot": (46, 0, 0)}})),
            (24, _merge(_wings_sym(upper_flap=12, upper_sweep=8, fore_flap=4, hand_sweep=28), {"hips": {"loc": (0, 0, 0.006), "rot": (-4, 0, 0)}, "jaw": {"rot": (12, 0, 0)}})),
            (32, _merge(_folded_wings(0.95), {"hips": {"loc": (0, 0, 0.0)}, "neck": {"rot": (-4, 0, 0)}, "head": {"rot": (3, 0, 0)}, "jaw": {"rot": (0, 0, 0)}})),
        ],
    )

    # 21. trick_spin (27f / 1.12s) — Joyful 360-degree wing-flourish pirouette!
    _build_clip(
        arm_obj,
        "trick_spin",
        27,
        [
            (1, _merge(_folded_wings(0.95), {"root": {"rot": (0, 0, 0)}})),
            (7, _merge(_wings_sym(upper_flap=20, upper_sweep=10, fore_flap=6, hand_sweep=18), {"root": {"rot": (0, 0, 90)}, "hips": {"loc": (0, 0, 0.032)}})),
            (14, _merge(_wings_sym(upper_flap=26, upper_sweep=6, fore_flap=8, hand_sweep=14), {"root": {"rot": (0, 0, 180)}, "hips": {"loc": (0, 0, 0.044)}})),
            (21, _merge(_wings_sym(upper_flap=16, upper_sweep=14, fore_flap=4, hand_sweep=24), {"root": {"rot": (0, 0, 270)}, "hips": {"loc": (0, 0, 0.022)}})),
            (27, _merge(_folded_wings(0.95), {"root": {"rot": (0, 0, 360)}, "hips": {"loc": (0, 0, 0.0)}})),
        ],
    )

    # 22. trick_highfive (29f / 1.21s) — Raises right wing-wrist proudly to tap your hand!
    _build_clip(
        arm_obj,
        "trick_highfive",
        29,
        [
            (1, _merge(_folded_wings(0.95), {"hips": {"rot": (0, 0, 0)}})),
            (10, _merge(_folded_wings(0.95), {
                "hips": {"rot": (-8, 0, -6)},
                "wing_upper_R": {"rot": (38, 12, 16)},
                "wing_forearm_R": {"rot": (16, -8, -10)},
                "wing_hand_R": {"rot": (10, 0, -96)},
                "head": {"rot": (-6, -8, -6)},
                "jaw": {"rot": (14, 0, 0)},
            })),
            (19, _merge(_folded_wings(0.95), {
                "hips": {"rot": (-8, 0, -6)},
                "wing_upper_R": {"rot": (44, 14, 12)},
                "wing_forearm_R": {"rot": (18, -8, -14)},
                "wing_hand_R": {"rot": (12, 0, -98)},
                "head": {"rot": (-6, -8, -6)},
                "jaw": {"rot": (18, 0, 0)},
            })),
            (29, _merge(_folded_wings(0.95), {"hips": {"rot": (0, 0, 0)}, "head": {"rot": (3, 0, 0)}, "jaw": {"rot": (0, 0, 0)}})),
        ],
    )

    # 23. curious_tilt (32f / 1.33s) — Sharp owl/falcon-like head tilt inspection!
    _build_clip(
        arm_obj,
        "curious_tilt",
        32,
        [
            (1, _merge(_folded_wings(0.95), {"neck": {"rot": (-4, 0, 0)}, "head": {"rot": (2, 0, 0)}})),
            (9, _merge(_folded_wings(0.94), {"neck": {"rot": (-6, 10, 14)}, "head": {"rot": (4, 14, 24)}})),
            (16, _merge(_folded_wings(0.94), {"neck": {"rot": (-6, 10, 14)}, "head": {"rot": (4, 14, 24)}, "eyelid_L": {"rot": (56, 0, 0)}, "eyelid_R": {"rot": (56, 0, 0)}})),
            (24, _merge(_folded_wings(0.94), {"neck": {"rot": (-6, -12, -14)}, "head": {"rot": (4, -14, -22)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (32, _merge(_folded_wings(0.95), {"neck": {"rot": (-4, 0, 0)}, "head": {"rot": (3, 0, 0)}})),
        ],
    )

    # 24. yawn_stretch (46f / 1.92s) — Full avian wing-stretch & wide beak yawn!
    _build_clip(
        arm_obj,
        "yawn_stretch",
        46,
        [
            (1, _merge(_folded_wings(0.95), {"hips": {"rot": (0, 0, 0)}, "jaw": {"rot": (0, 0, 0)}})),
            (14, _merge(_wings_sym(upper_flap=34, upper_sweep=18, fore_flap=16, hand_sweep=22), {"hips": {"rot": (16, 0, 0)}, "neck": {"rot": (-22, 0, 0)}, "head": {"rot": (-14, 0, 0)}, "jaw": {"rot": (42, 0, 0)}, "eyelid_L": {"rot": (48, 0, 0)}, "eyelid_R": {"rot": (48, 0, 0)}})),
            (28, _merge(_wings_sym(upper_flap=38, upper_sweep=22, fore_flap=18, hand_sweep=18), {"hips": {"rot": (18, 0, 0)}, "neck": {"rot": (-24, 0, 0)}, "head": {"rot": (-16, 0, 0)}, "jaw": {"rot": (44, 0, 0)}, "eyelid_L": {"rot": (54, 0, 0)}, "eyelid_R": {"rot": (54, 0, 0)}})),
            (38, _merge(_folded_wings(0.85), {"hips": {"rot": (4, 0, 0)}, "jaw": {"rot": (6, 0, 0)}, "eyelid_L": {"rot": (0, 0, 0)}, "eyelid_R": {"rot": (0, 0, 0)}})),
            (46, _merge(_folded_wings(0.95), {"hips": {"rot": (0, 0, 0)}, "neck": {"rot": (-4, 0, 0)}, "head": {"rot": (3, 0, 0)}, "jaw": {"rot": (0, 0, 0)}})),
        ],
    )

    # 25. happy_dance (36f / 1.50s) — Bouncy courtship-style wing-bob & rhythm sway!
    _build_clip(
        arm_obj,
        "happy_dance",
        36,
        [
            (1, _merge(_folded_wings(0.85, droop=8), {"hips": {"loc": (0, 0, 0.0), "rot": (0, 0, 8)}, "head": {"rot": (-4, 8, 8)}})),
            (9, _merge(_wings_sym(upper_flap=18, upper_sweep=16, fore_flap=4, hand_sweep=42), {"hips": {"loc": (0, 0, 0.018), "rot": (0, 0, -8)}, "head": {"rot": (-8, -8, -8)}, "jaw": {"rot": (16, 0, 0)}})),
            (18, _merge(_folded_wings(0.82, droop=12), {"hips": {"loc": (0, 0, 0.0), "rot": (0, 0, 8)}, "head": {"rot": (-4, 8, 8)}, "jaw": {"rot": (0, 0, 0)}})),
            (27, _merge(_wings_sym(upper_flap=22, upper_sweep=14, fore_flap=6, hand_sweep=38), {"hips": {"loc": (0, 0, 0.020), "rot": (0, 0, -8)}, "head": {"rot": (-8, -8, -8)}, "jaw": {"rot": (18, 0, 0)}})),
            (36, _merge(_folded_wings(0.95), {"hips": {"loc": (0, 0, 0.0), "rot": (0, 0, 0)}, "head": {"rot": (3, 0, 0)}, "jaw": {"rot": (0, 0, 0)}})),
        ],
    )

    # 26. shy_peek (38f / 1.58s) — Hides beak shyly behind curved wing cloak, then pops wings open!
    _build_clip(
        arm_obj,
        "shy_peek",
        38,
        [
            (1, _merge(_folded_wings(0.95), {"neck": {"rot": (-4, 0, 0)}})),
            (10, _merge(_wings_sym(upper_flap=22, upper_sweep=-38, upper_twist=28, fore_flap=10, fore_sweep=-26, hand_sweep=64), {"neck": {"rot": (18, 0, 0)}, "head": {"rot": (16, 0, 0)}})),
            (20, _merge(_wings_sym(upper_flap=24, upper_sweep=-40, upper_twist=30, fore_flap=10, fore_sweep=-28, hand_sweep=66), {"neck": {"rot": (18, 0, 0)}, "head": {"rot": (16, 0, 0)}})),
            (28, _merge(_wings_sym(upper_flap=28, upper_sweep=6, fore_flap=10, hand_sweep=16), {"hips": {"loc": (0, 0, 0.022)}, "neck": {"rot": (-14, 0, 0)}, "head": {"rot": (-10, 0, 0)}, "jaw": {"rot": (24, 0, 0)}})),
            (38, _merge(_folded_wings(0.95), {"hips": {"loc": (0, 0, 0.0)}, "neck": {"rot": (-4, 0, 0)}, "head": {"rot": (3, 0, 0)}, "jaw": {"rot": (0, 0, 0)}})),
        ],
    )

    arm_obj.animation_data.action = None
    _reset_pose(arm_obj)
