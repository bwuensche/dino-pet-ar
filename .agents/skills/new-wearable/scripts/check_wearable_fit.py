"""Headless Blender 5.3 4-Species Wearable Fit & Clearance Checker.

Mirrors `DinoActor.mountWearablesFromPrototypes()` exact upright socket scales & offsets
across all 4 playable dinosaurs (`rex_baby`, `ptero_mini`, `trike_baby`, `brachio_baby`),
printing exact millimeter clearances and optionally rendering a 2x2 studio fit sheet.

Run via:
  /Applications/Blender.app/Contents/MacOS/Blender --background \
    --python .agents/skills/new-wearable/scripts/check_wearable_fit.py -- \
    --wearable wearable_santa_hat --slot hat \
    [--render blender/work/fit_wearable_santa_hat.png]
"""

from __future__ import annotations

import argparse
import json
import os
import sys

import bpy
from mathutils import Euler, Matrix, Vector

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", ".."))
MODELS_DIR = os.path.join(REPO_ROOT, "public", "assets", "models")
SCRIPTS_DIR = os.path.join(REPO_ROOT, "blender", "scripts")
if SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, SCRIPTS_DIR)

from nest_bake_utils import configure_studio_render_engine, hex_rgba  # noqa: E402

SPECIES_LIST = ("rex_baby", "ptero_mini", "trike_baby", "brachio_baby")

# Exact runtime anchor calibration from `src/render/dino/wearableMount.ts` (`mountWearablesFromPrototypes`):
# Note: glTF upright anchor (+X, +Y_up, +Z_fwd) maps to Blender world (+X, -Z_fwd, +Y_up)!
SLOT_SCALES = {
    "hat": {"rex_baby": 1.0, "ptero_mini": 0.56, "trike_baby": 0.86, "brachio_baby": 0.88},
    "neck": {"rex_baby": 1.0, "ptero_mini": 0.56, "trike_baby": 1.12, "brachio_baby": 0.96},
    "face": {"rex_baby": 1.22, "ptero_mini": 0.54, "trike_baby": 1.42, "brachio_baby": 1.06},
}

# Local offsets inside the upright anchor (converted from glTF (x, y_up, z_fwd) -> Blender (x, -z_fwd, y_up))
HAT_OFFSETS_BLENDER = {
    "rex_baby": Vector((0.0, 0.0, 0.0)),
    "ptero_mini": Vector((0.0, 0.0, 0.0)),
    # `trike_hat_seat_offset.position.set(0, -0.0325, 0.014)` inside 0.86-scaled hatAnchor
    "trike_baby": Vector((0.0, -0.014 * 0.86, -0.0325 * 0.86)),
    "brachio_baby": Vector((0.0, 0.0, 0.0)),
}

FACE_OFFSETS_BLENDER = {
    "rex_baby": Vector((0.0, -0.068, 0.045)),
    "ptero_mini": Vector((0.0, -0.036, 0.011)),
    "trike_baby": Vector((0.0, -0.072, 0.016)),
    "brachio_baby": Vector((0.0, -0.075, 0.022)),
}

# Mirrors `DinoActor.getThoughtBubbleClearanceMeters(1.0)` in `src/render/dino/dinoActor.ts`
THOUGHT_BUBBLE_BASE_M = {
    "rex_baby": 0.14,
    "ptero_mini": 0.145,
    "trike_baby": 0.175,
    "brachio_baby": 0.16,
}

HAT_BUBBLE_EXTRA_M = {
    "wearable_wizard_hat": 0.115,
    "wearable_santa_hat": 0.095,
    "wearable_explorer_hat": 0.055,
    "wearable_golden_crown": 0.048,
}

# Complete catalog of wearables in `wearables.glb`: (node_name, slot, species_subset_or_None)
ALL_WEARABLES_CATALOG = (
    ("wearable_explorer_hat", "hat", None),
    ("wearable_golden_crown", "hat", None),
    ("wearable_santa_hat", "hat", None),
    ("wearable_wizard_hat", "hat", None),
    ("wearable_cozy_scarf", "neck", None),
    ("wearable_bow_tie", "neck", None),
    ("wearable_superhero_cape", "neck", None),
    ("wearable_santa_cloak", "neck", ("rex_baby", "ptero_mini", "brachio_baby")),
    ("wearable_santa_cloak_trike", "neck", ("trike_baby",)),
    ("wearable_star_shades", "face", None),
    ("wearable_aviator_goggles", "face", None),
    ("wearable_santa_beard", "face", None),
)


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser(description="Check 4-species wearable fit in headless Blender.")
    p.add_argument("--wearable", default="", help="Exact node name in wearables.glb (e.g. wearable_santa_hat)")
    p.add_argument("--slot", default="", choices=("", "hat", "neck", "face"), help="Wearable slot")
    p.add_argument("--check-all", action="store_true", help="Audit all wearables in wearables.glb across all 4 species")
    p.add_argument("--render", default="", help="Optional output PNG path for a 4-species lineup studio shot")
    p.add_argument("--json", default="", help="Optional output JSON report path")
    p.add_argument("--strict", action="store_true", help="Exit with code 1 if any hard fit/clearance failure occurs")
    args = p.parse_args(argv)
    if not args.check_all and (not args.wearable or not args.slot):
        p.error("Provide either --check-all OR both --wearable and --slot.")
    return args


def _measure_loaded_fit(species_id: str, arm, body, wearable, wearable_name: str, slot: str) -> dict:
    bone_name = "socket_hat" if slot == "hat" else "socket_neck" if slot == "neck" else "head"
    anchor_pos = arm.matrix_world @ arm.pose.bones[bone_name].head
    head_pos = arm.matrix_world @ arm.pose.bones["head"].head
    scale = SLOT_SCALES[slot][species_id]
    extra_off = (
        HAT_OFFSETS_BLENDER[species_id]
        if slot == "hat"
        else FACE_OFFSETS_BLENDER[species_id]
        if slot == "face"
        else Vector((0.0, 0.0, 0.0))
    )
    mount_pos = anchor_pos + extra_off

    # World-space bounds of the mounted wearable
    w_pts = [mount_pos + (v.co * scale) for v in wearable.data.vertices]
    w_min_z = min(p.z for p in w_pts)
    w_max_z = max(p.z for p in w_pts)

    # Probe local skull/neck surface around mount_pos
    b_pts = [body.matrix_world @ v.co for v in body.data.vertices]
    bubble_clearance_mm = None
    hard_fail = False
    if slot == "hat":
        local_zs = [p.z for p in b_pts if abs(p.x - mount_pos.x) < 0.032 and abs(p.y - mount_pos.y) < 0.028]
        surface_z = max(local_zs) if local_zs else mount_pos.z
        gap_mm = (w_min_z - surface_z) * 1000.0
        bubble_center_z = head_pos.z + THOUGHT_BUBBLE_BASE_M[species_id] + HAT_BUBBLE_EXTRA_M.get(wearable_name, 0.055)
        bubble_clearance_mm = round((bubble_center_z - w_max_z) * 1000.0, 1)
        if gap_mm > 15.0 or gap_mm < -55.0 or bubble_clearance_mm < -5.0:
            hard_fail = True
            status = "FAIL_BUBBLE" if bubble_clearance_mm < -5.0 else "FAIL_FIT"
        elif gap_mm > 8.0:
            status = "WARN_FLOAT"
        elif gap_mm < -40.0:
            status = "WARN_DEEP"
        elif bubble_clearance_mm < 15.0:
            status = "WARN_BUBBLE"
        else:
            status = "OK"
    elif slot == "neck":
        local_r = [
            (Vector((p.x - mount_pos.x, p.y - mount_pos.y, 0.0))).length
            for p in b_pts
            if abs(p.z - mount_pos.z) < 0.025
        ]
        neck_r_mm = (max(local_r) if local_r else 0.04) * 1000.0
        collar_r_mm = 48.0 * scale
        gap_mm = collar_r_mm - neck_r_mm
        status = "OK" if -16.0 <= gap_mm <= 22.0 else "WARN_FIT"
    else:
        local_ys = [p.y for p in b_pts if abs(p.x) < 0.035 and abs(p.z - mount_pos.z) < 0.025]
        snout_front_y = min(local_ys) if local_ys else mount_pos.y
        lens_y = min(p.y for p in w_pts)
        gap_mm = (snout_front_y - lens_y) * 1000.0
        status = "OK"

    res = {
        "wearable": wearable_name,
        "slot": slot,
        "species": species_id,
        "mount_pos": tuple(round(c, 4) for c in mount_pos),
        "scale": scale,
        "z_span": (round(w_min_z, 4), round(w_max_z, 4)),
        "gap_mm": round(gap_mm, 1),
        "status": status,
        "hard_fail": hard_fail,
    }
    if bubble_clearance_mm is not None:
        res["bubble_clearance_mm"] = bubble_clearance_mm
    return res


def measure_species_fit(species_id: str, wearable_name: str, slot: str) -> dict:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS_DIR, f"{species_id}.glb"))
    bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS_DIR, "wearables.glb"))

    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    body = max(
        [o for o in bpy.data.objects if o.type == "MESH" and not o.name.startswith("wearable_")],
        key=lambda o: len(o.data.vertices),
    )
    wearable = bpy.data.objects.get(wearable_name)
    if wearable is None:
        raise ValueError(f"Wearable '{wearable_name}' not found in wearables.glb")
    return _measure_loaded_fit(species_id, arm, body, wearable, wearable_name, slot)


def audit_all_wearables() -> dict:
    """Fast single-pass audit of all wearables.glb items across all 4 species (1 glTF import per species)."""
    results = []
    missing = []
    for sp in SPECIES_LIST:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS_DIR, f"{sp}.glb"))
        bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS_DIR, "wearables.glb"))
        arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
        body = max(
            [o for o in bpy.data.objects if o.type == "MESH" and not o.name.startswith("wearable_")],
            key=lambda o: len(o.data.vertices),
        )
        for w_name, slot, sp_filter in ALL_WEARABLES_CATALOG:
            if sp_filter is not None and sp not in sp_filter:
                continue
            wearable = bpy.data.objects.get(w_name)
            if wearable is None:
                missing.append(f"{w_name} ({sp})")
                continue
            results.append(_measure_loaded_fit(sp, arm, body, wearable, w_name, slot))

    hard_fails = [r for r in results if r["hard_fail"]]
    warns = [r for r in results if not r["hard_fail"] and r["status"] != "OK"]
    status = "FAIL" if (hard_fails or missing) else ("WARN" if warns else "PASS")
    return {
        "status": status,
        "checked_pairs": len(results),
        "missing_wearables": missing,
        "hard_fail_count": len(hard_fails),
        "warn_count": len(warns),
        "results": results,
    }


def _make_clay_mat(name: str, hex_col: str, roughness: float = 0.55) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = hex_rgba(hex_col)
    bsdf.inputs["Roughness"].default_value = roughness
    return mat


def render_four_species_lineup(wearable_name: str, slot: str, out_png: str) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    x_positions = (-0.64, -0.22, 0.22, 0.64)
    species_clay_hex = {
        "rex_baby": "#42A8A0",
        "ptero_mini": "#6D7648",
        "trike_baby": "#C86240",
        "brachio_baby": "#7E9EE2",
    }
    wearable_clay_mat = _make_clay_mat("_wearable_clay", "#E63E48", roughness=0.42)

    for idx, sp in enumerate(SPECIES_LIST):
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS_DIR, f"{sp}.glb"))
        sp_objs = [o for o in bpy.data.objects if o not in before]
        sp_clay = _make_clay_mat(f"_clay_{sp}", species_clay_hex[sp], roughness=0.62)
        for o in sp_objs:
            if o.type == "MESH":
                o.data.materials.clear()
                o.data.materials.append(sp_clay)
        arm = next(o for o in sp_objs if o.type == "ARMATURE")
        roots = [o for o in sp_objs if o.parent is None]
        bone_name = "socket_hat" if slot == "hat" else "socket_neck" if slot == "neck" else "head"
        anchor_local = arm.matrix_world @ arm.pose.bones[bone_name].head

        # Import wearable and keep only the requested node
        w_before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS_DIR, "wearables.glb"))
        w_objs = [o for o in bpy.data.objects if o not in w_before]
        target_w = None
        for o in w_objs:
            if o.name.startswith(wearable_name):
                target_w = o
            else:
                bpy.data.objects.remove(o, do_unlink=True)

        scale = SLOT_SCALES[slot][sp]
        extra_off = (
            HAT_OFFSETS_BLENDER[sp]
            if slot == "hat"
            else FACE_OFFSETS_BLENDER[sp]
            if slot == "face"
            else Vector((0.0, 0.0, 0.0))
        )
        mount_world = anchor_local + extra_off
        if target_w is not None:
            if target_w.type == "MESH":
                target_w.data.materials.clear()
                target_w.data.materials.append(wearable_clay_mat)
            target_w.location = mount_world
            target_w.scale = (scale, scale, scale)
            roots.append(target_w)

        # Shift species + mounted wearable into lineup slot and turn 20° toward 3/4 studio camera
        pivot = bpy.data.objects.new(f"_lineup_{sp}", None)
        bpy.context.collection.objects.link(pivot)
        pivot.location = (x_positions[idx], 0.0, 0.0)
        pivot.rotation_euler = Euler((0.0, 0.0, -0.32), "XYZ")
        for r in roots:
            r.parent = pivot
            r.matrix_parent_inverse = Matrix.Identity(4)

    os.makedirs(os.path.dirname(os.path.abspath(out_png)), exist_ok=True)
    scene = bpy.context.scene
    configure_studio_render_engine(scene, cycles_samples=20)
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 640
    scene.render.film_transparent = False

    bpy.ops.mesh.primitive_plane_add(size=6.0, location=(0.0, 0.0, -0.001))
    floor = bpy.context.active_object
    fmat = bpy.data.materials.new("_fit_floor")
    fmat.node_tree.nodes.get("Principled BSDF").inputs["Base Color"].default_value = hex_rgba("#EFE8DC")
    floor.data.materials.append(fmat)

    world = bpy.data.worlds.new("_FitWorld")
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = hex_rgba("#EFE7DA")
        bg.inputs["Strength"].default_value = 0.55
    scene.world = world

    target = Vector((0.0, -0.06, 0.27))
    for lname, loc, energy, color, size in [
        ("Key", (0.9, -1.6, 1.4), 55.0, (1.0, 0.96, 0.88), 1.0),
        ("Fill", (-1.1, -1.0, 0.9), 22.0, (0.85, 0.93, 1.0), 1.2),
        ("Rim", (0.0, 1.4, 0.9), 28.0, (1.0, 0.92, 0.78), 1.1),
    ]:
        ldata = bpy.data.lights.new(lname, type="AREA")
        ldata.energy = energy
        ldata.color = color
        ldata.size = size
        lobj = bpy.data.objects.new(lname, ldata)
        bpy.context.collection.objects.link(lobj)
        lobj.location = loc
        lobj.rotation_euler = (target - Vector(loc)).to_track_quat("-Z", "Y").to_euler()

    cam_data = bpy.data.cameras.new("_FitCam")
    cam_obj = bpy.data.objects.new("_FitCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj
    cam_pos = Vector((0.0, -2.05, 0.46))
    cam_obj.location = cam_pos
    cam_obj.rotation_euler = (target - cam_pos).to_track_quat("-Z", "Y").to_euler()
    cam_data.lens = 36.0

    scene.render.filepath = out_png
    bpy.ops.render.render(write_still=True)
    print(f"[check_wearable_fit] Saved 4-species fit lineup: {out_png}")


def main() -> None:
    args = parse_args()
    if args.check_all:
        report = audit_all_wearables()
        print(
            f"=== 4-Species Full Wearable Fit Audit === "
            f"[{report['status']}] ({report['checked_pairs']} pairs, "
            f"{report['hard_fail_count']} fail, {report['warn_count']} warn)"
        )
        for r in report["results"]:
            b_str = f" | bubble={r['bubble_clearance_mm']:+5.1f} mm" if "bubble_clearance_mm" in r else ""
            if r["status"] != "OK":
                print(
                    f"  [{r['status']:11s}] {r['wearable']:28s} on {r['species']:12s} "
                    f"| gap={r['gap_mm']:+5.1f} mm{b_str}"
                )
        for m in report["missing_wearables"]:
            print(f"  [MISSING    ] {m}")
        if args.json:
            os.makedirs(os.path.dirname(os.path.abspath(args.json)), exist_ok=True)
            with open(args.json, "w", encoding="utf-8") as f:
                json.dump(report, f, indent=2)
            print(f"[check_wearable_fit] Saved JSON report: {args.json}")
        if args.strict and report["status"] == "FAIL":
            sys.exit(1)
        return

    print(f"=== 4-Species Wearable Fit Check: {args.wearable} (slot={args.slot}) ===")
    results = []
    any_warn = False
    any_fail = False
    for sp in SPECIES_LIST:
        res = measure_species_fit(sp, args.wearable, args.slot)
        results.append(res)
        if res["hard_fail"]:
            any_fail = True
        elif res["status"] != "OK":
            any_warn = True
        b_str = f" | bubble={res['bubble_clearance_mm']:+5.1f} mm" if "bubble_clearance_mm" in res else ""
        print(
            f"  {res['species']:13s} | scale={res['scale']:.2f} | z={res['z_span']} "
            f"| clearance={res['gap_mm']:+5.1f} mm{b_str} | [{res['status']}]"
        )
    if args.json:
        os.makedirs(os.path.dirname(os.path.abspath(args.json)), exist_ok=True)
        with open(args.json, "w", encoding="utf-8") as f:
            json.dump({"wearable": args.wearable, "slot": args.slot, "results": results}, f, indent=2)
    if args.render:
        render_four_species_lineup(args.wearable, args.slot, args.render)
    if any_fail:
        print("FAIL: One or more species failed hard wearable fit / Thought Bubble clearance checks!")
        if args.strict:
            sys.exit(1)
    elif any_warn:
        print("NOTE: One or more species flagged WARN — inspect clearance and render sheet!")


if __name__ == "__main__":
    main()
