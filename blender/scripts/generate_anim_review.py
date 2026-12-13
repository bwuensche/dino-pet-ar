#!/usr/bin/env python3
"""
AR Dino Pet — Animation Review Clip & Gallery Generator.

Generates dual-view (3/4 + Side by default) H.264 MP4 review clips, labeled
dual-row filmstrip PNGs, machine-readable `manifest.json` telemetry, and an
interactive offline-friendly `index.html` review dashboard in a gitignored
folder (`animation-review/`).

Examples:
  # Full clean overwrite of all 4 dinosaurs (dual 3/4 + Side view)
  python3 blender/scripts/generate_anim_review.py

  # Fast incremental update (only clips whose .glb geometry/keyframes changed)
  python3 blender/scripts/generate_anim_review.py --changed --keep-prev

  # Targeted agent iteration on 2 clips with Before/After diff preserved
  python3 blender/scripts/generate_anim_review.py --species rex_baby --clips photo_pose,buddy_boop --keep-prev

  # Ultra-fast filmstrip-only QA (e.g. inside CPU-only sandboxed environments)
  python3 blender/scripts/generate_anim_review.py --species ptero_mini --clips fly_flap --strips-only
"""

from __future__ import annotations

import argparse
import concurrent.futures
import hashlib
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import time

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import anim_review_gallery as gallery  # noqa: E402

DEFAULT_BLENDER_BIN = "/Applications/Blender.app/Contents/MacOS/Blender"
SPECIES_META = [
    {
        "id": "rex_baby",
        "name": "Baby T-Rex",
        "displayName": "Lagoon Teal Baby T-Rex",
        "accent": "#35a99c",
        "glb": "public/assets/models/rex_baby.glb",
    },
    {
        "id": "ptero_mini",
        "name": "Mini Pterodactyl",
        "displayName": "Photorealistic Mini Pterodactyl",
        "accent": "#d98236",
        "glb": "public/assets/models/ptero_mini.glb",
    },
    {
        "id": "trike_baby",
        "name": "Baby Triceratops",
        "displayName": "Sunset Terracotta Baby Triceratops",
        "accent": "#d45d48",
        "glb": "public/assets/models/trike_baby.glb",
    },
    {
        "id": "brachio_baby",
        "name": "Baby Brachiosaurus",
        "displayName": "Sky Periwinkle Baby Brachiosaurus",
        "accent": "#6d8ce8",
        "glb": "public/assets/models/brachio_baby.glb",
    },
]
SPECIES_BY_ID = {s["id"]: s for s in SPECIES_META}


def parse_args():
    parser = argparse.ArgumentParser(
        description="Generate dual-view animation review videos, filmstrips, QA manifest, and HTML gallery."
    )
    parser.add_argument(
        "--out-dir",
        default=os.path.join(REPO_ROOT, "animation-review"),
        help="Output directory (default: animation-review, gitignored)",
    )
    parser.add_argument(
        "--species",
        default="all",
        help="Comma-separated species IDs (rex_baby,ptero_mini,trike_baby,brachio_baby) or 'all'",
    )
    parser.add_argument(
        "--clips",
        default="",
        help="Optional comma-separated clip subset (empty = all clips in each selected .glb)",
    )
    parser.add_argument(
        "--angle",
        choices=("dual", "34", "side", "front"),
        default="dual",
        help="Camera angle layout (default: dual = 3/4 + Side)",
    )
    parser.add_argument(
        "--tile-size",
        type=int,
        default=448,
        help="Square resolution per view panel in MP4 (default: 448 -> 898x448 dual)",
    )
    parser.add_argument(
        "--strip-tile-size",
        type=int,
        default=320,
        help="Square panel size in filmstrip PNGs (default: 320)",
    )
    parser.add_argument("--fps", type=int, default=24, help="Video FPS (default: 24)")
    parser.add_argument("--filmstrip-frames", type=int, default=6, help="Frames per filmstrip row (default: 6)")
    parser.add_argument(
        "--changed",
        action="store_true",
        help="Incremental mode: skip clips whose .glb geometry/animation hash and render settings are unchanged",
    )
    parser.add_argument(
        "--keep-prev",
        action="store_true",
        help="Stash previous clip renders in .prev/ before overwriting so the gallery shows Before/After diff",
    )
    parser.add_argument(
        "--strips-only",
        action="store_true",
        help="Render labeled filmstrip PNGs & QA telemetry only (skips MP4 encoding for quick CPU checks)",
    )
    parser.add_argument(
        "--engine",
        choices=("auto", "eevee", "cycles"),
        default="auto",
        help="Blender render engine (default: auto = Metal EEVEE if available else Cycles CPU)",
    )
    parser.add_argument("--cycles-samples", type=int, default=12, help="Samples if Cycles CPU fallback runs")
    parser.add_argument(
        "--workers",
        type=int,
        default=0,
        help="Parallel Blender species workers (default: auto = min(4, selected species))",
    )
    parser.add_argument(
        "--blender",
        default=os.environ.get("BLENDER_BIN", DEFAULT_BLENDER_BIN),
        help=f"Path to Blender executable (default: {DEFAULT_BLENDER_BIN})",
    )
    parser.add_argument(
        "--live-url",
        default="http://localhost:5175",
        help="Default base URL for 'Inspect in 3D' Three.js links (default: http://localhost:5175)",
    )
    parser.add_argument(
        "--rebuild-page-only",
        action="store_true",
        help="Skip Blender rendering and only rebuild manifest.json + index.html from existing renders",
    )
    return parser.parse_args()


def _extract_ts_set_strings(ts_path: str, const_name: str) -> list[str]:
    if not os.path.exists(ts_path):
        return []
    with open(ts_path, "r", encoding="utf-8") as f:
        text = f.read()
    m = re.search(rf"export\s+const\s+{re.escape(const_name)}\s*=\s*new\s+Set(?:<[^>]+>)?\(\[(.*?)\]\)", text, re.S)
    if not m:
        return []
    return re.findall(r"['\"]([a-zA-Z0-9_]+)['\"]", m.group(1))


def compute_glb_clip_hashes(glb_path: str, render_sig: str) -> tuple[list[str], dict[str, str]]:
    """
    Computes deterministic per-clip SHA-256 hashes from a .glb file:
    combines non-animation scene hash (meshes/materials/skins/nodes/images) + each clip's
    exact animation channel/sampler binary payload + render settings signature.
    """
    with open(glb_path, "rb") as f:
        buf = f.read()
    if len(buf) < 20 or buf[:4] != b"glTF":
        raise ValueError(f"Invalid GLB header: {glb_path}")
    json_len, chunk_type = struct.unpack_from("<II", buf, 12)
    if chunk_type != 0x4E4F534A:
        raise ValueError(f"Missing JSON chunk in {glb_path}")
    gltf = json.loads(buf[20 : 20 + json_len].decode("utf-8"))
    bin_offset = 20 + json_len + 8
    bin_chunk = buf[bin_offset:] if bin_offset <= len(buf) else b""

    # Hash base scene excluding animations (captures geometry, skin weights, textures, morph targets)
    base_json = {k: v for k, v in gltf.items() if k != "animations"}
    base_hasher = hashlib.sha256()
    base_hasher.update(render_sig.encode("utf-8"))
    base_hasher.update(json.dumps(base_json, sort_keys=True, separators=(",", ":")).encode("utf-8"))
    # Include non-animation bufferViews? Rather than filtering every view, hash mesh/image/skin bufferView lengths+head
    accessors = gltf.get("accessors", [])
    buffer_views = gltf.get("bufferViews", [])

    def _hash_accessor_bytes(h, acc_idx: int):
        if acc_idx is None or acc_idx >= len(accessors):
            return
        acc = accessors[acc_idx]
        bv_idx = acc.get("bufferView")
        if bv_idx is None or bv_idx >= len(buffer_views):
            return
        bv = buffer_views[bv_idx]
        start = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
        length = bv.get("byteLength", 0)
        h.update(struct.pack("<II", start, length))
        h.update(bin_chunk[start : start + length])

    for mesh in gltf.get("meshes", []):
        for prim in mesh.get("primitives", []):
            if "indices" in prim:
                _hash_accessor_bytes(base_hasher, prim["indices"])
            for _, acc_idx in sorted(prim.get("attributes", {}).items()):
                _hash_accessor_bytes(base_hasher, acc_idx)
    base_digest = base_hasher.digest()

    clip_names: list[str] = []
    clip_hashes: dict[str, str] = {}
    for anim in gltf.get("animations", []):
        cname = anim.get("name", "")
        if not cname:
            continue
        clip_names.append(cname)
        h = hashlib.sha256()
        h.update(base_digest)
        h.update(json.dumps(anim, sort_keys=True, separators=(",", ":")).encode("utf-8"))
        for samp in anim.get("samplers", []):
            _hash_accessor_bytes(h, samp.get("input"))
            _hash_accessor_bytes(h, samp.get("output"))
        clip_hashes[cname] = h.hexdigest()[:16]

    return clip_names, clip_hashes


def _load_existing_clip_map(out_dir: str, species_id: str) -> dict[str, dict]:
    manifest_path = os.path.join(out_dir, species_id, "_species_manifest.json")
    if not os.path.exists(manifest_path):
        return {}
    try:
        with open(manifest_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return {c["clip"]: c for c in data.get("clips", [])}
    except Exception:
        return {}


def _run_species_worker(
    blender_bin: str,
    worker_script: str,
    species_id: str,
    glb_path: str,
    out_dir: str,
    clips_to_render: list[str] | None,
    clip_hashes: dict[str, str],
    loop_clips: list[str],
    blink_suppressed_clips: list[str],
    args,
    prune_stale: bool,
) -> tuple[str, int, float]:
    t0 = time.monotonic()
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as tf:
        json.dump(clip_hashes, tf)
        hashes_path = tf.name

    try:
        cmd = [
            blender_bin,
            "--background",
            "--python-exit-code",
            "1",
            "--python",
            worker_script,
            "--",
            "--species",
            species_id,
            "--glb",
            glb_path,
            "--out-dir",
            out_dir,
            "--angle",
            args.angle,
            "--tile-size",
            str(args.tile_size),
            "--strip-tile-size",
            str(args.strip_tile_size),
            "--fps",
            str(args.fps),
            "--filmstrip-frames",
            str(args.filmstrip_frames),
            "--engine",
            args.engine,
            "--cycles-samples",
            str(args.cycles_samples),
            "--clip-hashes-json",
            hashes_path,
        ]
        if clips_to_render is not None:
            cmd.extend(["--clips", ",".join(clips_to_render)])
        if loop_clips:
            cmd.extend(["--loop-clips", ",".join(loop_clips)])
        if blink_suppressed_clips:
            cmd.extend(["--blink-suppressed-clips", ",".join(blink_suppressed_clips)])
        if args.keep_prev:
            cmd.append("--keep-prev")
        if args.strips_only:
            cmd.append("--strips-only")
        if prune_stale:
            cmd.append("--prune-stale")

        proc = subprocess.run(cmd, check=False)
        elapsed = time.monotonic() - t0
        return species_id, proc.returncode, elapsed
    finally:
        try:
            os.remove(hashes_path)
        except OSError:
            pass


def main() -> int:
    args = parse_args()
    out_dir = os.path.abspath(args.out_dir)
    os.makedirs(out_dir, exist_ok=True)

    if args.rebuild_page_only:
        gallery.build_gallery(out_dir, SPECIES_META, live_url=args.live_url)
        print(f"[anim-review] Rebuilt gallery at {os.path.join(out_dir, 'index.html')}")
        return 0

    if not os.path.exists(args.blender):
        print(f"[anim-review] ERROR: Blender not found at {args.blender}", file=sys.stderr)
        return 2

    if not args.strips_only and shutil.which("ffmpeg") is None:
        print(
            "[anim-review] WARNING: ffmpeg not found on PATH — will generate labeled filmstrips only.",
            file=sys.stderr,
        )

    if args.species.strip().lower() == "all":
        selected_species = [s["id"] for s in SPECIES_META]
    else:
        selected_species = [s.strip() for s in args.species.split(",") if s.strip()]
        invalid = [s for s in selected_species if s not in SPECIES_BY_ID]
        if invalid:
            print(f"[anim-review] ERROR: Unknown species ID(s): {', '.join(invalid)}", file=sys.stderr)
            return 2

    requested_clips = [c.strip() for c in args.clips.split(",") if c.strip()] if args.clips else []
    is_full_clean_run = not requested_clips and not args.changed

    # On full clean regeneration without --keep-prev, wipe stale .prev/ for selected species
    if is_full_clean_run and not args.keep_prev:
        for sid in selected_species:
            prev_dir = os.path.join(out_dir, ".prev", sid)
            if os.path.exists(prev_dir):
                shutil.rmtree(prev_dir, ignore_errors=True)

    dino_actor_ts = os.path.join(REPO_ROOT, "src", "render", "dinoActor.ts")
    loop_clips = _extract_ts_set_strings(dino_actor_ts, "LOOPING_CLIPS")
    blink_suppressed = _extract_ts_set_strings(dino_actor_ts, "AMBIENT_BLINK_SUPPRESSED_CLIPS")

    render_sig = (
        f"v1|angle={args.angle}|tile={args.tile_size}|strip={args.strip_tile_size}|"
        f"fps={args.fps}|nstrip={args.filmstrip_frames}|strips_only={args.strips_only}"
    )

    worker_script = os.path.join(SCRIPT_DIR, "anim_review_worker.py")
    jobs = []
    skipped_total = 0

    for sid in selected_species:
        glb_path = os.path.join(REPO_ROOT, SPECIES_BY_ID[sid]["glb"])
        if not os.path.exists(glb_path):
            print(f"[anim-review] ERROR: Missing .glb for {sid}: {glb_path}", file=sys.stderr)
            return 2
        all_clips, clip_hashes = compute_glb_clip_hashes(glb_path, render_sig)
        target_pool = [c for c in requested_clips if c in clip_hashes] if requested_clips else list(all_clips)

        if args.changed:
            existing_map = _load_existing_clip_map(out_dir, sid)
            clips_needed: list[str] = []
            for cname in target_pool:
                prev_entry = existing_map.get(cname)
                need_video = not args.strips_only and shutil.which("ffmpeg") is not None
                video_ok = (not need_video) or (
                    bool(prev_entry and prev_entry.get("video"))
                    and os.path.exists(os.path.join(out_dir, str(prev_entry["video"])))
                )
                strip_ok = bool(prev_entry and prev_entry.get("strip")) and os.path.exists(
                    os.path.join(out_dir, str(prev_entry["strip"]))
                )
                if prev_entry and prev_entry.get("clipHash") == clip_hashes.get(cname) and video_ok and strip_ok:
                    skipped_total += 1
                    continue
                clips_needed.append(cname)
            if not clips_needed:
                print(f"[anim-review:{sid}] Up to date ({len(target_pool)} clips unchanged).")
                continue
            clips_to_render: list[str] | None = clips_needed
            prune_stale = False
        else:
            clips_to_render = target_pool if requested_clips else None
            prune_stale = not bool(requested_clips)

        jobs.append((sid, glb_path, clips_to_render, clip_hashes, prune_stale))

    if jobs:
        max_workers = args.workers if args.workers > 0 else min(4, len(jobs))
        print(
            f"[anim-review] Starting {len(jobs)} species worker(s) "
            f"(parallel={max_workers}, angle={args.angle}, tile={args.tile_size}px, fps={args.fps})..."
        )
        t_start = time.monotonic()
        failures = []
        if max_workers <= 1 or len(jobs) == 1:
            for sid, glb_path, clips_to_render, clip_hashes, prune_stale in jobs:
                _, rc, elapsed = _run_species_worker(
                    args.blender,
                    worker_script,
                    sid,
                    glb_path,
                    out_dir,
                    clips_to_render,
                    clip_hashes,
                    loop_clips,
                    blink_suppressed,
                    args,
                    prune_stale,
                )
                if rc != 0:
                    failures.append((sid, rc))
                else:
                    print(f"[anim-review:{sid}] Done in {elapsed:.1f}s")
        else:
            with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as pool:
                futs = [
                    pool.submit(
                        _run_species_worker,
                        args.blender,
                        worker_script,
                        sid,
                        glb_path,
                        out_dir,
                        clips_to_render,
                        clip_hashes,
                        loop_clips,
                        blink_suppressed,
                        args,
                        prune_stale,
                    )
                    for sid, glb_path, clips_to_render, clip_hashes, prune_stale in jobs
                ]
                for fut in concurrent.futures.as_completed(futs):
                    sid, rc, elapsed = fut.result()
                    if rc != 0:
                        failures.append((sid, rc))
                    else:
                        print(f"[anim-review:{sid}] Done in {elapsed:.1f}s")

        if failures:
            for sid, rc in failures:
                print(f"[anim-review] ERROR: Worker for {sid} exited with code {rc}", file=sys.stderr)
            return 1
        print(f"[anim-review] All workers finished in {time.monotonic() - t_start:.1f}s (skipped={skipped_total}).")
    else:
        print(f"[anim-review] Nothing to render ({skipped_total} clips already up to date).")

    manifest = gallery.build_gallery(out_dir, SPECIES_META, live_url=args.live_url)
    summary = manifest["summary"]
    print(
        f"\n=== ANIMATION REVIEW READY ===\n"
        f"  Clips:    {summary['renderedClips']} rendered ({summary['passCount']} PASS, "
        f"{summary['warnCount']} WARN, {summary['failCount']} FAIL)\n"
        f"  Manifest: {os.path.join(out_dir, 'manifest.json')}\n"
        f"  Gallery:  {os.path.join(out_dir, 'index.html')}\n"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
