"""Render a 4-species full-costume studio fit sheet (Front 3/4 + Side) using exact DinoActor anchors.

Run with:
  /Applications/Blender.app/Contents/MacOS/Blender --background \
    --python blender/scripts/verify_species_costumes_fit.py
"""

from __future__ import annotations

import os
import sys

import bpy
from mathutils import Euler, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from nest_bake_utils import render_nest_studio_shot  # noqa: E402

REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
MODELS_DIR = os.path.join(REPO_ROOT, "public", "assets", "models")
OUT_FRONT = os.path.join(REPO_ROOT, "blender", "work", "species_costumes_fit_front.png")
OUT_SIDE = os.path.join(REPO_ROOT, "blender", "work", "species_costumes_fit_side.png")

# Exact DinoActor base slot calibration
SLOT_SCALES = {
    "hat": {"rex_baby": 1.0, "ptero_mini": 0.56, "trike_baby": 0.86, "brachio_baby": 0.88},
    "neck": {"rex_baby": 1.0, "ptero_mini": 0.56, "trike_baby": 1.12, "brachio_baby": 0.96},
    "face": {"rex_baby": 1.22, "ptero_mini": 0.54, "trike_baby": 1.42, "brachio_baby": 1.06},
}
HAT_OFFSETS_BLENDER = {
    "rex_baby": Vector((0.0, 0.0, 0.0)),
    "ptero_mini": Vector((0.0, 0.0, 0.0)),
    "trike_baby": Vector((0.0, -0.014 * 0.86, -0.0325 * 0.86)),
    "brachio_baby": Vector((0.0, 0.0, 0.0)),
}
FACE_OFFSETS_BLENDER = {
    "rex_baby": Vector((0.0, -0.068, 0.045)),
    "ptero_mini": Vector((0.0, -0.036, 0.011)),
    "trike_baby": Vector((0.0, -0.072, 0.016)),
    "brachio_baby": Vector((0.0, -0.075, 0.022)),
}

# Per-wearable fit tweaks in glTF upright anchor space (x, y_up, z_fwd) -> converted to Blender (x, -z_fwd, y_up)
# Keep in sync with `SPECIES_COSTUME_FIT` in `src/render/dinoActor.ts`!
FIT_TWEAKS_GLTF: dict[str, tuple[tuple[float, float, float], tuple[float, float, float], tuple[float, float, float]]] = {
    # Rex — Rescue Rex
    "wearable_rescue_helmet": ((0.0, -0.015, 0.002), (-0.05, 0.0, 0.0), (1.02, 1.02, 1.02)),
    "wearable_rescue_collar": ((0.0, -0.004, 0.0), (0.0, 0.0, 0.0), (1.0, 1.0, 1.0)),
    "wearable_rescue_visor": ((0.0, 0.015, 0.020), (-0.08, 0.0, 0.0), (1.02, 1.00, 1.00)),
    # Ptero — Sky-Mail Courier
    "wearable_courier_cap": ((0.0, -0.010, 0.016), (0.16, 0.0, 0.0), (0.96, 0.96, 0.96)),
    "wearable_courier_satchel": ((0.0, -0.006, -0.006), (0.0, 0.0, 0.0), (0.96, 0.96, 0.96)),
    "wearable_courier_specs": ((0.0, 0.001, 0.004), (0.0, 0.0, 0.0), (1.00, 1.00, 1.00)),
    # Trike — Sheriff Bumpy
    "wearable_sheriff_hat": ((0.0, -0.005, 0.012), (0.08, 0.0, 0.0), (0.96, 0.96, 0.96)),
    "wearable_sheriff_bandana": ((0.0, 0.004, 0.002), (0.0, 0.0, 0.0), (0.98, 0.98, 0.98)),
    "wearable_sheriff_mask": ((0.0, 0.009, 0.018), (0.04, 0.0, 0.0), (1.03, 1.00, 1.00)),
    # Brachio — Stargazer Cloud
    "wearable_stargazer_beret": ((0.0, -0.014, 0.002), (-0.04, 0.0, -0.04), (1.0, 1.0, 1.0)),
    "wearable_stargazer_collar": ((0.0, -0.010, -0.006), (0.14, 0.0, 0.0), (0.98, 0.98, 0.98)),
    "wearable_stargazer_specs": ((0.0, 0.002, 0.002), (0.0, 0.0, 0.0), (0.98, 0.98, 0.98)),
}

SPECIES_COSTUMES = (
    ("rex_baby", -0.60, ("wearable_rescue_helmet", "wearable_rescue_collar", "wearable_rescue_visor")),
    ("ptero_mini", -0.20, ("wearable_courier_cap", "wearable_courier_satchel", "wearable_courier_specs")),
    ("trike_baby", 0.20, ("wearable_sheriff_hat", "wearable_sheriff_bandana", "wearable_sheriff_mask")),
    ("brachio_baby", 0.60, ("wearable_stargazer_beret", "wearable_stargazer_collar", "wearable_stargazer_specs")),
)


def _clay(name: str, rgba: tuple[float, float, float, float], rough: float = 0.55) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = rough
    return mat


def main() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)

    species_mats = {
        "rex_baby": _clay("c_rex", (0.12, 0.52, 0.48, 1.0)),
        "ptero_mini": _clay("c_ptero", (0.34, 0.36, 0.20, 1.0)),
        "trike_baby": _clay("c_trike", (0.64, 0.24, 0.12, 1.0)),
        "brachio_baby": _clay("c_brachio", (0.26, 0.48, 0.86, 1.0)),
    }
    costume_mats = {
        "rex_baby": _clay("w_rex", (0.85, 0.14, 0.14, 1.0), 0.32),
        "ptero_mini": _clay("w_ptero", (0.16, 0.32, 0.56, 1.0), 0.45),
        "trike_baby": _clay("w_trike", (0.16, 0.52, 0.62, 1.0), 0.45),
        "brachio_baby": _clay("w_brachio", (0.22, 0.18, 0.52, 1.0), 0.48),
    }

    # Import all 12 costume wearables once
    bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS_DIR, "species_costumes.glb"))
    wearable_objs = {o.name: o for o in bpy.data.objects if o.name.startswith("wearable_")}

    for sp, x_pos, (w_hat, w_neck, w_face) in SPECIES_COSTUMES:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS_DIR, f"{sp}.glb"))
        sp_objs = [o for o in bpy.data.objects if o not in before]
        arm = next(o for o in sp_objs if o.type == "ARMATURE")
        for o in sp_objs:
            if o.type == "MESH":
                for mi in range(len(o.data.materials)):
                    o.data.materials[mi] = species_mats[sp]
            if o.parent is None:
                o.location.x += x_pos
        bpy.context.view_layer.update()

        for slot, wname, bone_name in (
            ("hat", w_hat, "socket_hat"),
            ("neck", w_neck, "socket_neck"),
            ("face", w_face, "head"),
        ):
            w = wearable_objs[wname]
            for mi in range(len(w.data.materials)):
                w.data.materials[mi] = costume_mats[sp]
            anchor_pos = arm.matrix_world @ arm.pose.bones[bone_name].head
            sc = SLOT_SCALES[slot][sp]
            extra_off = (
                HAT_OFFSETS_BLENDER[sp]
                if slot == "hat"
                else FACE_OFFSETS_BLENDER[sp]
                if slot == "face"
                else Vector((0.0, 0.0, 0.0))
            )
            g_pos, g_rot, g_scl = FIT_TWEAKS_GLTF[wname]
            # glTF (x, y_up, z_fwd) -> Blender (x, -z_fwd, y_up)
            tweak_off_b = Vector((g_pos[0], -g_pos[2], g_pos[1])) * sc
            w.rotation_mode = "XYZ"
            # glTF rot (rx, ry, rz) around (+X, +Y_up, +Z_fwd) -> Blender (+X, -Z_fwd, +Y_up): (rx, -rz, ry)
            w.rotation_euler = Euler((g_rot[0], -g_rot[2], g_rot[1]), "XYZ")
            w.scale = Vector((sc * g_scl[0], sc * g_scl[2], sc * g_scl[1]))
            w.location = anchor_pos + extra_off + tweak_off_b

    os.makedirs(os.path.dirname(OUT_FRONT), exist_ok=True)
    render_nest_studio_shot(
        OUT_FRONT,
        cam_pos=Vector((0.0, -2.05, 0.56)),
        target=Vector((0.0, -0.05, 0.25)),
        lens=44.0,
        res=1280,
        samples=16,
    )
    render_nest_studio_shot(
        OUT_SIDE,
        cam_pos=Vector((-1.55, -1.55, 0.48)),
        target=Vector((0.0, -0.05, 0.25)),
        lens=44.0,
        res=1280,
        samples=16,
    )
    print(f"Rendered fit sheets: {OUT_FRONT}, {OUT_SIDE}")


if __name__ == "__main__":
    main()
