"""
Headless Blender 5.3 Animation Review Worker for AR Dino Pet.

Renders per-clip dual-view (3/4 + Side by default) H.264 MP4 preview videos,
labeled dual-row filmstrip PNGs, and structured per-clip QA telemetry for one
dinosaur species `.glb`. Invoked by `blender/scripts/generate_anim_review.py`
(or directly via Blender CLI).
"""

from __future__ import annotations

import argparse
import datetime
import json
import os
import shutil
import subprocess
import sys
import tempfile

import bpy
import numpy as np
from mathutils import Vector

# Reuse battle-tested KTX2 decoding, studio stage, NLA activation, and QA telemetry
REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
QA_SCRIPT_DIR = os.path.join(REPO_ROOT, ".agents", "skills", "studio-3d-asset-workflow", "scripts")
if QA_SCRIPT_DIR not in sys.path:
    sys.path.insert(0, QA_SCRIPT_DIR)

import qa_inspect_glb as qa  # noqa: E402

GROUNDED_STANDING_CLIPS = {
    "idle",
    "wave_hello",
    "curious_tilt",
    "frill_groom",
    "neck_hug",
    "neck_stretch",
    "table_peek",
    "photo_pose",
    "cuddle_nuzzle",
}
AIRBORNE_CLIPS = {
    "fly_flap",
    "fly_glide",
    "fish_dive_stoop",
    "fish_lunge_snap",
    "fish_gulp_soar",
    "talon_snatch",
}
FULL_SPIN_CLIPS = {"trick_spin", "tail_chase"}
AMBIENT_BLINK_SUPPRESSED_CLIPS = {
    "photo_pose",
    "buddy_boop",
    "startle_giggle",
    "cuddle_nuzzle",
    "sky_boop_hover",
    "fish_lunge_snap",
    "fish_gulp_soar",
    "talon_snatch",
}

CLIP_CATEGORIES = {
    # Locomotion
    "idle": "Locomotion",
    "walk": "Locomotion",
    "run": "Locomotion",
    "jump_up": "Locomotion",
    "jump_down": "Locomotion",
    "stalk_crouch": "Locomotion",
    "pounce": "Locomotion",
    "fly_flap": "Locomotion",
    "fly_glide": "Locomotion",
    "takeoff": "Locomotion",
    "land": "Locomotion",
    "hand_perch": "Locomotion",
    # Care & Moods
    "hatch_pop": "Care & Moods",
    "happy_hop": "Care & Moods",
    "pet_purr": "Care & Moods",
    "tickle_squirm": "Care & Moods",
    "eat_chomp": "Care & Moods",
    "sneeze_puff": "Care & Moods",
    "sleep_loop": "Care & Moods",
    "curious_tilt": "Care & Moods",
    "yawn_stretch": "Care & Moods",
    "shy_peek": "Care & Moods",
    # Tricks & Emotes
    "trick_rawr": "Tricks & Emotes",
    "trick_spin": "Tricks & Emotes",
    "trick_highfive": "Tricks & Emotes",
    "happy_dance": "Tricks & Emotes",
    "wave_hello": "Tricks & Emotes",
    "silly_wiggle": "Tricks & Emotes",
    "playful_bow": "Tricks & Emotes",
    "tail_chase": "Tricks & Emotes",
    # Playdate
    "band_jam": "Playdate",
    "buddy_boop": "Playdate",
    "buddy_cheer": "Playdate",
    "parade_march": "Playdate",
    "photo_pose": "Playdate",
    "startle_giggle": "Playdate",
    "cuddle_nuzzle": "Playdate",
    "pass_toss": "Playdate",
    "sky_boop_hover": "Playdate",
    # Species Exclusives
    "fish_dive_stoop": "Species Exclusive",
    "fish_lunge_snap": "Species Exclusive",
    "fish_gulp_soar": "Species Exclusive",
    "talon_snatch": "Species Exclusive",
    "spar_paw": "Species Exclusive",
    "spar_boop": "Species Exclusive",
    "frill_groom": "Species Exclusive",
    "neck_stretch": "Species Exclusive",
    "neck_hug": "Species Exclusive",
    "ring_catch": "Species Exclusive",
    "stomp_dance": "Species Exclusive",
    "table_peek": "Species Exclusive",
}


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description="Headless Blender animation review worker for one species .glb")
    parser.add_argument("--species", required=True, help="Species ID (e.g. rex_baby)")
    parser.add_argument("--glb", required=True, help="Path to species .glb")
    parser.add_argument("--out-dir", required=True, help="Root animation-review output directory")
    parser.add_argument("--clips", default="", help="Comma-separated clip subset (empty = all clips)")
    parser.add_argument("--angle", choices=("dual", "34", "side", "front"), default="dual")
    parser.add_argument("--tile-size", type=int, default=448, help="Square panel size (even integer)")
    parser.add_argument("--strip-tile-size", type=int, default=320, help="Square panel size in filmstrip PNGs")
    parser.add_argument("--fps", type=int, default=24, help="Playback FPS for rendered MP4 clips")
    parser.add_argument("--filmstrip-frames", type=int, default=6, help="Frames sampled per filmstrip")
    parser.add_argument("--engine", choices=("auto", "eevee", "cycles"), default="auto")
    parser.add_argument("--cycles-samples", type=int, default=12)
    parser.add_argument("--keep-prev", action="store_true", help="Stash existing renders in .prev/ before overwrite")
    parser.add_argument("--strips-only", action="store_true", help="Render labeled filmstrips only (skip MP4)")
    parser.add_argument("--clip-hashes-json", default="", help="Optional JSON file mapping clip_name -> sha256 hash")
    parser.add_argument("--loop-clips", default="", help="Optional comma-separated authoritative looping clips")
    parser.add_argument("--blink-suppressed-clips", default="", help="Optional comma-separated wink/blink-suppressed")
    parser.add_argument("--prune-stale", action="store_true", help="Remove stale clip files not present in .glb")
    return parser.parse_args(argv)


def _even(n: int) -> int:
    return n if n % 2 == 0 else n + 1


def _downsample_tile(tile: np.ndarray, target_size: int) -> np.ndarray:
    """Fast area-like resize for square RGBA float32 tiles using nearest/box indexing."""
    src_h, src_w, _ = tile.shape
    if src_h == target_size and src_w == target_size:
        return tile.copy()
    ys = np.linspace(0, src_h - 1, target_size).round().astype(np.int32)
    xs = np.linspace(0, src_w - 1, target_size).round().astype(np.int32)
    return tile[np.ix_(ys, xs)].copy()


def _configure_render_engine(scene, engine: str, cycles_samples: int) -> str:
    if engine == "eevee":
        scene.render.engine = "BLENDER_EEVEE"
        return "BLENDER_EEVEE"
    if engine == "cycles":
        scene.render.engine = "CYCLES"
    else:
        if os.environ.get("BLENDER_STUDIO_CPU") != "1" and qa._has_metal_gpu():
            scene.render.engine = "BLENDER_EEVEE"
            return "BLENDER_EEVEE"
        scene.render.engine = "CYCLES"

    scene.cycles.device = "CPU"
    scene.cycles.samples = max(4, cycles_samples)
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 3
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 1
    scene.cycles.transmission_bounces = 0
    scene.cycles.volume_bounces = 0
    scene.cycles.transparent_max_bounces = 4
    return "CYCLES_CPU"


def _compute_clip_bounds(mesh_objs, arm_obj, clip_name: str, rest_min: Vector, rest_max: Vector):
    """Samples 5 frames of a clip and merges with rest bounds so hops, wings, and necks stay cleanly framed."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    f0, f1 = qa.get_clip_frame_range(arm_obj, clip_name)
    mn = rest_min.copy()
    mx = rest_max.copy()
    sample_count = 5
    for idx in range(sample_count):
        fr = f0 + (f1 - f0) * (idx / (sample_count - 1)) if f1 > f0 else f0
        qa.activate_clip_at_frame(arm_obj, clip_name, fr)
        depsgraph.update()
        for obj in mesh_objs:
            ev = obj.evaluated_get(depsgraph)
            mw = ev.matrix_world
            for corner in ev.bound_box:
                p = mw @ Vector(corner)
                mn.x = min(mn.x, p.x)
                mn.y = min(mn.y, p.y)
                mn.z = min(mn.z, p.z)
                mx.x = max(mx.x, p.x)
                mx.y = max(mx.y, p.y)
                mx.z = max(mx.z, p.z)
    # Keep floor Z=0 comfortably visible in every frame
    mn.z = min(mn.z, 0.0)
    return mn, mx


def _build_camera_views(angle_mode: str, clip_min: Vector, clip_max: Vector):
    """Returns list of (view_tag, cam_pos, target, lens_mm) for the chosen angle mode."""
    center = (clip_min + clip_max) * 0.5
    size = clip_max - clip_min
    radius = max(size.length * 0.5, 0.16)
    # Slightly generous framing margin so extreme leaps/wings never touch the border
    dist = radius * 3.45
    target = Vector((center.x, center.y, max(center.z, size.z * 0.44)))

    cam_34 = target + Vector((dist * 0.80, -dist * 0.64, max(size.z * 0.20, dist * 0.14)))
    cam_side = target + Vector((dist * 1.04, 0.0, max(size.z * 0.08, dist * 0.06)))
    cam_front = target + Vector((0.0, -dist * 1.04, max(size.z * 0.08, dist * 0.06)))

    if angle_mode == "dual":
        return [("3/4", cam_34, target, 58.0), ("SIDE", cam_side, target, 58.0)]
    if angle_mode == "34":
        return [("3/4", cam_34, target, 58.0)]
    if angle_mode == "side":
        return [("SIDE", cam_side, target, 58.0)]
    return [("FRONT", cam_front, target, 58.0)]


def _draw_status_bar(frame: np.ndarray, left_text: str, right_text: str, status: str) -> None:
    """Draws subtle bottom/top badges onto a top-down float32 RGBA frame."""
    qa.draw_label_badge(frame, left_text, bg_rgb=(0.08, 0.10, 0.14), fg_rgb=(0.96, 0.98, 1.0))

    # Draw right-aligned pill on top-right corner
    label = right_text.upper()
    scale = 2
    char_w = 6 * scale
    char_h = 7 * scale
    pad_x = 10
    pad_y = 6
    box_w = min(frame.shape[1] - 16, len(label) * char_w + pad_x * 2)
    box_h = char_h + pad_y * 2
    y0 = 8
    x0 = max(8, frame.shape[1] - box_w - 8)

    if status == "FAIL":
        bg_rgb = (0.55, 0.12, 0.16)
    elif status == "WARN":
        bg_rgb = (0.52, 0.34, 0.08)
    else:
        bg_rgb = (0.08, 0.10, 0.14)

    alpha = 0.84
    frame[y0 : y0 + box_h, x0 : x0 + box_w, 0] = frame[y0 : y0 + box_h, x0 : x0 + box_w, 0] * (1 - alpha) + bg_rgb[0] * alpha
    frame[y0 : y0 + box_h, x0 : x0 + box_w, 1] = frame[y0 : y0 + box_h, x0 : x0 + box_w, 1] * (1 - alpha) + bg_rgb[1] * alpha
    frame[y0 : y0 + box_h, x0 : x0 + box_w, 2] = frame[y0 : y0 + box_h, x0 : x0 + box_w, 2] * (1 - alpha) + bg_rgb[2] * alpha
    frame[y0 : y0 + box_h, x0 : x0 + box_w, 3] = 1.0

    cx = x0 + pad_x
    cy = y0 + pad_y
    for ch in label:
        glyph = qa.FONT_5X7.get(ch, qa.FONT_5X7[" "])
        if cx + 5 * scale >= frame.shape[1] - 8:
            break
        for r_idx, row_str in enumerate(glyph):
            for c_idx, bit in enumerate(row_str):
                if bit == "1":
                    frame[
                        cy + r_idx * scale : cy + (r_idx + 1) * scale,
                        cx + c_idx * scale : cx + (c_idx + 1) * scale,
                        :3,
                    ] = (0.96, 0.98, 1.0)
        cx += char_w


def _compose_dual_frame(left_tile: np.ndarray, right_tile: np.ndarray, divider_px: int = 2) -> np.ndarray:
    h, w, _ = left_tile.shape
    out_w = _even(w * 2 + divider_px)
    out = np.ones((h, out_w, 4), dtype=np.float32)
    out[:, :, :3] = 0.14
    out[:, :w] = left_tile
    out[:, w + divider_px : w + divider_px + w] = right_tile
    return out


def _stash_previous(src_path: str, prev_path: str) -> bool:
    if os.path.exists(src_path):
        os.makedirs(os.path.dirname(prev_path), exist_ok=True)
        shutil.copy2(src_path, prev_path)
        return True
    return os.path.exists(prev_path)


def _derive_clip_status(cname: str, cdata: dict, hard_failures: list[str], warnings: list[str]) -> tuple[str, list[str], list[str]]:
    clip_fails = [f for f in hard_failures if f"'{cname}'" in f]
    clip_warns = [w for w in warnings if f"'{cname}'" in w]
    if clip_fails:
        return "FAIL", clip_fails, clip_warns
    if clip_warns:
        return "WARN", clip_fails, clip_warns
    # Double-check numeric metrics directly too
    mz = cdata.get("min_mesh_z_m")
    if isinstance(mz, (int, float)) and mz < -0.003:
        clip_fails.append(f"Floor penetration {mz * 1000.0:.2f} mm @ F{cdata.get('min_mesh_z_frame', 0)}")
        return "FAIL", clip_fails, clip_warns
    if isinstance(mz, (int, float)) and mz < -0.001:
        clip_warns.append(f"Slight floor dip {mz * 1000.0:.2f} mm @ F{cdata.get('min_mesh_z_frame', 0)}")
    if cdata.get("is_loop") and (
        cdata.get("loop_pos_delta_m", 0.0) > 0.012 or cdata.get("loop_rot_delta_deg", 0.0) > 2.5
    ):
        clip_warns.append(
            f"Loop seam delta pos={cdata.get('loop_pos_delta_m')}m rot={cdata.get('loop_rot_delta_deg')}deg"
        )
    if clip_warns:
        return "WARN", clip_fails, clip_warns
    return "PASS", clip_fails, clip_warns


def _encode_mp4_from_frames(frames_rgb24: list[bytes], width: int, height: int, fps: int, out_path: str) -> None:
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        raise RuntimeError("ffmpeg not found on PATH — install ffmpeg to generate .mp4 review clips")
    cmd = [
        ffmpeg_bin,
        "-y",
        "-loglevel",
        "error",
        "-f",
        "rawvideo",
        "-vcodec",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-s",
        f"{width}x{height}",
        "-r",
        str(fps),
        "-i",
        "pipe:0",
        "-c:v",
        "libx264",
        "-preset",
        "fast",
        "-crf",
        "20",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        out_path,
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    assert proc.stdin is not None
    try:
        for raw in frames_rgb24:
            proc.stdin.write(raw)
        proc.stdin.close()
    except BrokenPipeError:
        pass
    stderr_out = proc.stderr.read().decode("utf-8", errors="replace") if proc.stderr else ""
    ret = proc.wait()
    if ret != 0:
        raise RuntimeError(f"ffmpeg failed ({ret}) for {out_path}: {stderr_out.strip()}")


def main():
    args = parse_args()
    species_id = args.species
    glb_path = os.path.abspath(args.glb)
    out_root = os.path.abspath(args.out_dir)
    species_dir = os.path.join(out_root, species_id)
    prev_species_dir = os.path.join(out_root, ".prev", species_id)
    os.makedirs(species_dir, exist_ok=True)

    # Sync authoritative loop / wink lists if provided by orchestrator
    loop_set = (
        {c.strip() for c in args.loop_clips.split(",") if c.strip()}
        if args.loop_clips
        else set(qa.LOOPING_CLIPS)
    )
    qa.LOOPING_CLIPS.clear()
    qa.LOOPING_CLIPS.update(loop_set)

    blink_suppressed_set = (
        {c.strip() for c in args.blink_suppressed_clips.split(",") if c.strip()}
        if args.blink_suppressed_clips
        else set(AMBIENT_BLINK_SUPPRESSED_CLIPS)
    )

    clip_hashes: dict[str, str] = {}
    if args.clip_hashes_json and os.path.exists(args.clip_hashes_json):
        with open(args.clip_hashes_json, "r", encoding="utf-8") as f:
            clip_hashes = json.load(f)

    # Load existing species manifest so targeted --clips updates merge seamlessly
    species_manifest_path = os.path.join(species_dir, "_species_manifest.json")
    existing_clips_map: dict[str, dict] = {}
    if os.path.exists(species_manifest_path):
        try:
            with open(species_manifest_path, "r", encoding="utf-8") as f:
                old_data = json.load(f)
            for item in old_data.get("clips", []):
                existing_clips_map[item["clip"]] = item
        except Exception:
            existing_clips_map = {}

    bpy.ops.wm.read_factory_settings(use_empty=True)
    qa._import_glb(glb_path)

    def _is_exported_scene_mesh(obj) -> bool:
        if obj.type != "MESH" or obj.hide_render:
            return False
        if not obj.users_collection:
            return False
        if any(col.name.startswith("glTF_not_exported") for col in obj.users_collection):
            return False
        return obj.name in bpy.context.view_layer.objects

    mesh_objs = [o for o in bpy.context.scene.objects if _is_exported_scene_mesh(o)]
    arm_objs = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"]
    arm_obj = arm_objs[0] if arm_objs else None
    if arm_obj is None:
        raise RuntimeError(f"No armature found in {glb_path}")

    # Run full quantitative QA audit once for the species .glb
    report = qa.run_quantitative_audit(glb_path, mesh_objs, arm_obj)
    all_clips = qa.list_clip_names(arm_obj)
    all_clip_set = set(all_clips)

    if args.clips:
        requested = [c.strip() for c in args.clips.split(",") if c.strip()]
        target_clips = [c for c in requested if c in all_clip_set]
        missing = [c for c in requested if c not in all_clip_set]
        if missing:
            print(f"[anim-review:{species_id}] WARNING: requested clips not in .glb: {', '.join(missing)}")
    else:
        target_clips = list(all_clips)

    # Prune stale files on full species rebuild
    if args.prune_stale and not args.clips:
        for fname in os.listdir(species_dir):
            if fname == "_species_manifest.json":
                continue
            stem = fname
            if stem.endswith("_strip.png"):
                stem = stem[: -len("_strip.png")]
            elif stem.endswith(".mp4"):
                stem = stem[: -len(".mp4")]
            else:
                continue
            if stem not in all_clip_set:
                try:
                    os.remove(os.path.join(species_dir, fname))
                except OSError:
                    pass

    rest_min = Vector(report["geometry"]["bbox_min"])
    rest_max = Vector(report["geometry"]["bbox_max"])
    stage = qa.build_studio_stage(rest_min, rest_max)
    active_engine = _configure_render_engine(bpy.context.scene, args.engine, args.cycles_samples)
    cam = stage["camera"]
    cam_data = stage["cam_data"]

    tile_size = _even(max(128, args.tile_size))
    strip_tile_size = _even(max(128, args.strip_tile_size))
    n_strip = max(2, args.filmstrip_frames)
    has_ffmpeg = shutil.which("ffmpeg") is not None
    clips_report = report["animations"]["clips"]
    hard_failures = report.get("hard_failures", [])
    warnings = report.get("warnings", [])
    wing_hits_clips = set(report.get("rig", {}).get("wing_clearance_audit", {}).get("clips_with_hits", []))
    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")

    print(
        f"[anim-review:{species_id}] Engine={active_engine} | Angle={args.angle} | "
        f"Rendering {len(target_clips)}/{len(all_clips)} clips..."
    )

    updated_clips_map = dict(existing_clips_map)

    with tempfile.TemporaryDirectory() as tmp_dir:
        tmp_png = os.path.join(tmp_dir, "frame.png")

        for clip_idx, cname in enumerate(target_clips, start=1):
            f0, f1 = qa.get_clip_frame_range(arm_obj, cname)
            f0_i = int(round(f0))
            f1_i = int(round(f1))
            is_loop = cname in loop_set
            # For seamless loops (f1 == frame_end), drop the duplicate closing frame in video playback
            # so looping MP4 never holds 2 identical frames at the seam!
            if is_loop and f1_i > f0_i:
                video_frames = list(range(f0_i, f1_i))
            else:
                video_frames = list(range(f0_i, max(f0_i, f1_i) + 1))
            if not video_frames:
                video_frames = [f0_i]

            strip_frame_floats = [
                f0 + (f1 - f0) * (i / (n_strip - 1)) if f1 > f0 else f0 for i in range(n_strip)
            ]
            strip_frame_ints = [int(round(fr)) for fr in strip_frame_floats]

            cdata = clips_report.get(cname, {})
            clip_status, clip_fails, clip_warns = _derive_clip_status(cname, cdata, hard_failures, warnings)
            if cname in wing_hits_clips:
                clip_status = "FAIL"
                clip_fails.append("Arm penetrates wing membrane during this clip")

            clip_min, clip_max = _compute_clip_bounds(mesh_objs, arm_obj, cname, rest_min, rest_max)
            views = _build_camera_views(args.angle, clip_min, clip_max)

            mp4_rel = f"{species_id}/{cname}.mp4"
            strip_rel = f"{species_id}/{cname}_strip.png"
            mp4_abs = os.path.join(out_root, mp4_rel)
            strip_abs = os.path.join(out_root, strip_rel)
            prev_mp4_rel = f".prev/{species_id}/{cname}.mp4"
            prev_strip_rel = f".prev/{species_id}/{cname}_strip.png"
            prev_mp4_abs = os.path.join(prev_species_dir, f"{cname}.mp4")
            prev_strip_abs = os.path.join(prev_species_dir, f"{cname}_strip.png")

            has_prev_video = os.path.exists(prev_mp4_abs)
            has_prev_strip = os.path.exists(prev_strip_abs)
            if args.keep_prev:
                if not args.strips_only:
                    has_prev_video = _stash_previous(mp4_abs, prev_mp4_abs)
                has_prev_strip = _stash_previous(strip_abs, prev_strip_abs)

            # Decide which frames need rendering
            if args.strips_only or not has_ffmpeg:
                render_frame_list = sorted(set(strip_frame_ints))
            else:
                render_frame_list = sorted(set(video_frames) | set(strip_frame_ints))

            rendered_views_by_frame: dict[int, list[np.ndarray]] = {}
            for fr in render_frame_list:
                qa.activate_clip_at_frame(arm_obj, cname, float(fr))
                per_view = []
                for _vtag, cam_pos, cam_target, lens in views:
                    tile = qa.render_tile(cam, cam_data, cam_pos, cam_target, lens, tile_size, tmp_png)
                    per_view.append(tile)
                rendered_views_by_frame[fr] = per_view

            # 1. Build filmstrip contact sheet (2 rows in dual mode: top=3/4, bottom=SIDE; 1 row otherwise)
            strip_tiles: list[np.ndarray] = []
            strip_labels: list[str] = []
            if args.angle == "dual":
                for v_idx, (vtag, _, _, _) in enumerate(views):
                    for fr_int in strip_frame_ints:
                        t_small = _downsample_tile(rendered_views_by_frame[fr_int][v_idx], strip_tile_size)
                        strip_tiles.append(t_small)
                        strip_labels.append(f"{vtag} F{fr_int:02d}")
            else:
                vtag = views[0][0]
                for fr_int in strip_frame_ints:
                    t_small = _downsample_tile(rendered_views_by_frame[fr_int][0], strip_tile_size)
                    strip_tiles.append(t_small)
                    strip_labels.append(f"{vtag} F{fr_int:02d}")

            qa.save_contact_sheet(strip_tiles, strip_labels, cols=n_strip, out_path=strip_abs, border=4)

            # 2. Encode MP4 video directly from rendered frames (zero duplicate renders!)
            out_w = _even(tile_size * 2 + 2) if args.angle == "dual" else tile_size
            out_h = tile_size
            video_written = False
            if not args.strips_only and has_ffmpeg:
                total_vframes = len(video_frames)
                raw_frames: list[bytes] = []
                for idx_in_clip, fr in enumerate(video_frames):
                    sec = idx_in_clip / float(args.fps)
                    per_view = rendered_views_by_frame[fr]
                    if args.angle == "dual":
                        left_t = per_view[0].copy()
                        right_t = per_view[1].copy()
                        qa.draw_label_badge(left_t, f"3/4  {cname}")
                        _draw_status_bar(
                            right_t,
                            "SIDE",
                            f"F{fr:02d}/{f1_i:02d} {sec:.2f}S",
                            clip_status,
                        )
                        composed = _compose_dual_frame(left_t, right_t, divider_px=2)
                    else:
                        composed = per_view[0].copy()
                        _draw_status_bar(
                            composed,
                            f"{views[0][0]}  {cname}",
                            f"F{fr:02d}/{f1_i:02d} {sec:.2f}S",
                            clip_status,
                        )
                    rgb_u8 = np.clip(composed[:, :, :3] * 255.0 + 0.5, 0, 255).astype(np.uint8)
                    raw_frames.append(rgb_u8.tobytes())
                _encode_mp4_from_frames(raw_frames, out_w, out_h, args.fps, mp4_abs)
                video_written = True
                print(
                    f"[anim-review:{species_id}] ({clip_idx}/{len(target_clips)}) {cname} "
                    f"[{clip_status}] {total_vframes}f -> {mp4_rel}"
                )
            else:
                print(
                    f"[anim-review:{species_id}] ({clip_idx}/{len(target_clips)}) {cname} "
                    f"[{clip_status}] strip -> {strip_rel}"
                )

            duration_sec = round(max(1, f1_i - f0_i) / float(args.fps), 3)
            min_z_m = cdata.get("min_mesh_z_m")
            entry = {
                "species": species_id,
                "clip": cname,
                "category": CLIP_CATEGORIES.get(cname, "Other"),
                "status": clip_status,
                "hardFailures": clip_fails,
                "warnings": clip_warns,
                "frameStart": f0_i,
                "frameEnd": f1_i,
                "frameCount": len(video_frames),
                "fps": args.fps,
                "durationSec": duration_sec,
                "isLoop": is_loop,
                "isAirborne": cname in AIRBORNE_CLIPS,
                "isGroundedStanding": cname in GROUNDED_STANDING_CLIPS and cname not in AIRBORNE_CLIPS,
                "isFullSpin": cname in FULL_SPIN_CLIPS,
                "ambientBlinkSuppressed": cname in blink_suppressed_set,
                "minMeshZMm": round(min_z_m * 1000.0, 2) if isinstance(min_z_m, (int, float)) else None,
                "minMeshZFrame": cdata.get("min_mesh_z_frame"),
                "maxFrameRotDeg": cdata.get("max_frame_rot_deg"),
                "maxFrameRotBone": cdata.get("max_frame_rot_bone"),
                "loopPosDeltaMm": (
                    round(cdata["loop_pos_delta_m"] * 1000.0, 2)
                    if isinstance(cdata.get("loop_pos_delta_m"), (int, float))
                    else None
                ),
                "loopRotDeltaDeg": cdata.get("loop_rot_delta_deg"),
                "wingMembraneHit": cname in wing_hits_clips,
                "angleMode": args.angle,
                "width": out_w,
                "height": out_h,
                "video": mp4_rel if video_written else (mp4_rel if os.path.exists(mp4_abs) else None),
                "strip": strip_rel,
                "prevVideo": prev_mp4_rel if has_prev_video else None,
                "prevStrip": prev_strip_rel if has_prev_strip else None,
                "clipHash": clip_hashes.get(cname, ""),
                "renderEngine": active_engine,
                "generatedAt": now_iso,
            }
            updated_clips_map[cname] = entry

    # Keep only clips currently present in .glb and preserve .glb ordering
    ordered_clips = [updated_clips_map[c] for c in all_clips if c in updated_clips_map]
    species_manifest = {
        "species": species_id,
        "glb": os.path.relpath(glb_path, REPO_ROOT),
        "generatedAt": now_iso,
        "renderEngine": active_engine,
        "angleMode": args.angle,
        "budgets": report.get("budgets", {}),
        "geometry": report.get("geometry", {}),
        "rigSummary": {
            "boneCount": report.get("budgets", {}).get("bone_count"),
            "morphTargetNames": report.get("rig", {}).get("morph_target_names", []),
            "eyelidAudit": report.get("rig", {}).get("eyelid_audit", {}),
            "wingClearanceAudit": report.get("rig", {}).get("wing_clearance_audit", {}),
        },
        "overallStatus": report.get("status", "PASS"),
        "clipCount": len(all_clips),
        "renderedClipCount": len(ordered_clips),
        "clips": ordered_clips,
    }
    with open(species_manifest_path, "w", encoding="utf-8") as f:
        json.dump(species_manifest, f, indent=2)

    qa.reset_armature_pose(arm_obj)
    print(f"[anim-review:{species_id}] Wrote {species_manifest_path} ({len(ordered_clips)}/{len(all_clips)} clips)")


if __name__ == "__main__":
    main()
