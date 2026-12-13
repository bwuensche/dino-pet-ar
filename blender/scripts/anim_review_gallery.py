"""
Generates `animation-review/manifest.json` and the standalone offline-friendly
`animation-review/index.html` review dashboard from per-species manifests.
"""

from __future__ import annotations

import datetime
import json
import os


def build_manifest(out_dir: str, species_meta: list[dict], live_url: str = "http://localhost:5175") -> dict:
    species_entries = []
    all_clips = []
    clip_species_counts: dict[str, int] = {}

    for meta in species_meta:
        sid = meta["id"]
        sp_path = os.path.join(out_dir, sid, "_species_manifest.json")
        if not os.path.exists(sp_path):
            species_entries.append(
                {
                    "id": sid,
                    "name": meta["name"],
                    "displayName": meta["displayName"],
                    "accent": meta["accent"],
                    "glb": meta["glb"],
                    "renderedClipCount": 0,
                    "clipCount": 0,
                    "overallStatus": "UNRENDERED",
                    "budgets": {},
                    "rigSummary": {},
                    "generatedAt": None,
                }
            )
            continue

        with open(sp_path, "r", encoding="utf-8") as f:
            sp = json.load(f)

        clips = sp.get("clips", [])
        for c in clips:
            cname = c["clip"]
            clip_species_counts[cname] = clip_species_counts.get(cname, 0) + 1
            all_clips.append(c)

        species_entries.append(
            {
                "id": sid,
                "name": meta["name"],
                "displayName": meta["displayName"],
                "accent": meta["accent"],
                "glb": sp.get("glb", meta["glb"]),
                "renderedClipCount": len(clips),
                "clipCount": sp.get("clipCount", len(clips)),
                "overallStatus": sp.get("overallStatus", "PASS"),
                "renderEngine": sp.get("renderEngine", ""),
                "angleMode": sp.get("angleMode", "dual"),
                "budgets": sp.get("budgets", {}),
                "rigSummary": sp.get("rigSummary", {}),
                "generatedAt": sp.get("generatedAt"),
            }
        )

    pass_count = 0
    warn_count = 0
    fail_count = 0
    needs_attention = []
    for c in all_clips:
        c["sharedAcrossSpecies"] = clip_species_counts.get(c["clip"], 1)
        st = c.get("status", "PASS")
        if st == "FAIL":
            fail_count += 1
            needs_attention.append(
                {
                    "species": c["species"],
                    "clip": c["clip"],
                    "status": st,
                    "minMeshZMm": c.get("minMeshZMm"),
                    "maxFrameRotDeg": c.get("maxFrameRotDeg"),
                    "issues": c.get("hardFailures", []) + c.get("warnings", []),
                }
            )
        elif st == "WARN":
            warn_count += 1
            needs_attention.append(
                {
                    "species": c["species"],
                    "clip": c["clip"],
                    "status": st,
                    "minMeshZMm": c.get("minMeshZMm"),
                    "maxFrameRotDeg": c.get("maxFrameRotDeg"),
                    "issues": c.get("warnings", []),
                }
            )
        else:
            pass_count += 1

    # Highlight worst numeric outliers so AI agents can jump directly to them
    worst_ground = min(
        (c for c in all_clips if isinstance(c.get("minMeshZMm"), (int, float)) and not c.get("isAirborne")),
        key=lambda x: x["minMeshZMm"],
        default=None,
    )
    worst_vel = max(
        (c for c in all_clips if isinstance(c.get("maxFrameRotDeg"), (int, float))),
        key=lambda x: x["maxFrameRotDeg"],
        default=None,
    )

    manifest = {
        "schemaVersion": 1,
        "generatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
        "defaultLiveUrl": live_url.rstrip("/"),
        "summary": {
            "speciesCount": len(species_entries),
            "renderedClips": len(all_clips),
            "uniqueClipNames": len(clip_species_counts),
            "passCount": pass_count,
            "warnCount": warn_count,
            "failCount": fail_count,
            "worstGroundContact": (
                {
                    "species": worst_ground["species"],
                    "clip": worst_ground["clip"],
                    "minMeshZMm": worst_ground["minMeshZMm"],
                    "frame": worst_ground.get("minMeshZFrame"),
                }
                if worst_ground
                else None
            ),
            "worstFrameVelocity": (
                {
                    "species": worst_vel["species"],
                    "clip": worst_vel["clip"],
                    "maxFrameRotDeg": worst_vel["maxFrameRotDeg"],
                    "bone": worst_vel.get("maxFrameRotBone"),
                }
                if worst_vel
                else None
            ),
            "needsAttention": needs_attention,
        },
        "species": species_entries,
        "clips": all_clips,
    }
    return manifest


HTML_TEMPLATE = r"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>AR Dino Pet — Animation Review Studio</title>
<style>
  :root {
    --bg: #0c1118;
    --panel: #131b26;
    --panel-2: #192333;
    --border: #263449;
    --text: #e6edf6;
    --muted: #8ea1ba;
    --pass: #22c55e;
    --warn: #f59e0b;
    --fail: #ef4444;
    --accent: #38bdf8;
    --radius: 12px;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: var(--bg);
    color: var(--text);
    font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    min-height: 100vh;
  }
  a { color: var(--accent); text-decoration: none; }
  a:hover { text-decoration: underline; }
  button, input, select, textarea {
    font: inherit;
    color: var(--text);
  }
  .topbar {
    position: sticky;
    top: 0;
    z-index: 30;
    background: rgba(12, 17, 24, 0.94);
    backdrop-filter: blur(12px);
    border-bottom: 1px solid var(--border);
    padding: 12px 18px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .topbar-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    justify-content: space-between;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .brand h1 {
    margin: 0;
    font-size: 18px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }
  .stat-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 9px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
    background: var(--panel-2);
    border: 1px solid var(--border);
  }
  .stat-pill.pass { color: #86efac; border-color: rgba(34,197,94,0.4); }
  .stat-pill.warn { color: #fcd34d; border-color: rgba(245,158,11,0.4); }
  .stat-pill.fail { color: #fca5a5; border-color: rgba(239,68,68,0.45); }
  .controls-group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .btn {
    background: var(--panel-2);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 6px 11px;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    transition: background 0.12s, border-color 0.12s;
  }
  .btn:hover { background: #223047; border-color: #3a5070; }
  .btn.active { background: #1e3a5f; border-color: #38bdf8; color: #e0f2fe; }
  .btn.primary { background: #0284c7; border-color: #38bdf8; color: #fff; }
  .btn.primary:hover { background: #0369a1; }
  .input, .select {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 6px 10px;
    font-size: 13px;
  }
  .input:focus, .select:focus, textarea:focus {
    outline: 2px solid rgba(56,189,248,0.45);
    border-color: var(--accent);
  }
  .tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }
  .tab {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 5px 12px;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 7px;
  }
  .tab.active {
    background: #1d2d44;
    border-color: var(--accent);
    color: #fff;
  }
  .dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    display: inline-block;
  }
  .main {
    padding: 18px;
    max-width: 1760px;
    margin: 0 auto;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(380px, 1fr));
    gap: 14px;
  }
  .card {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    overflow: hidden;
    display: flex;
    flex-direction: column;
    transition: border-color 0.14s, transform 0.12s;
  }
  .card:hover {
    border-color: #466289;
    transform: translateY(-1px);
  }
  .card.status-fail { border-color: rgba(239,68,68,0.55); }
  .card.status-warn { border-color: rgba(245,158,11,0.48); }
  .media-wrap {
    position: relative;
    background: #0a0e14;
    cursor: pointer;
    overflow: hidden;
    aspect-ratio: 2 / 1;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .media-wrap.single { aspect-ratio: 1 / 1; }
  .media-wrap.strip-mode { aspect-ratio: auto; min-height: 140px; }
  .media-wrap video, .media-wrap img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
  }
  .card-body {
    padding: 10px 12px 11px;
    display: flex;
    flex-direction: column;
    gap: 7px;
  }
  .card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .clip-title {
    font-size: 14.5px;
    font-weight: 700;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }
  .clip-title span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .badges {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    align-items: center;
  }
  .badge {
    font-size: 11px;
    font-weight: 600;
    padding: 2px 7px;
    border-radius: 6px;
    background: var(--panel-2);
    border: 1px solid var(--border);
    color: var(--muted);
  }
  .badge.pass { background: rgba(34,197,94,0.14); color: #86efac; border-color: rgba(34,197,94,0.38); }
  .badge.warn { background: rgba(245,158,11,0.14); color: #fcd34d; border-color: rgba(245,158,11,0.38); }
  .badge.fail { background: rgba(239,68,68,0.16); color: #fca5a5; border-color: rgba(239,68,68,0.45); }
  .badge.loop { color: #7dd3fc; border-color: rgba(56,189,248,0.35); }
  .badge.diff { color: #c4b5fd; border-color: rgba(167,139,250,0.45); background: rgba(139,92,246,0.14); }
  .badge.note-ok { color: #86efac; border-color: rgba(34,197,94,0.45); }
  .badge.note-polish { color: #fde68a; border-color: rgba(245,158,11,0.5); }
  .badge.note-bug { color: #fca5a5; border-color: rgba(239,68,68,0.55); }
  .card-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 2px;
    font-size: 12px;
    color: var(--muted);
  }
  .card-actions {
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .mini-btn {
    background: var(--panel-2);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 3px 8px;
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    color: var(--text);
  }
  .mini-btn:hover { background: #263650; border-color: #466289; }
  .compare-section {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 12px 14px;
    margin-bottom: 16px;
  }
  .compare-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 10px;
  }
  .compare-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
    gap: 10px;
  }
  .empty-state {
    text-align: center;
    padding: 64px 20px;
    color: var(--muted);
    background: var(--panel);
    border: 1px dashed var(--border);
    border-radius: var(--radius);
  }
  /* Lightbox Modal */
  .modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 60;
    background: rgba(5, 9, 14, 0.84);
    backdrop-filter: blur(8px);
    display: none;
    align-items: center;
    justify-content: center;
    padding: 18px;
  }
  .modal-backdrop.open { display: flex; }
  .modal {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 14px;
    width: min(1240px, 98vw);
    max-height: 94vh;
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
  .modal-head {
    padding: 12px 16px;
    border-bottom: 1px solid var(--border);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  .modal-body {
    overflow-y: auto;
    padding: 14px 16px 18px;
    display: grid;
    grid-template-columns: minmax(0, 1.55fr) minmax(290px, 0.85fr);
    gap: 16px;
  }
  @media (max-width: 960px) {
    .modal-body { grid-template-columns: 1fr; }
  }
  .stage-box {
    background: #090d13;
    border: 1px solid var(--border);
    border-radius: 10px;
    overflow: hidden;
  }
  .stage-box video, .stage-box img {
    width: 100%;
    display: block;
    max-height: 54vh;
    object-fit: contain;
    background: #090d13;
  }
  .diff-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    padding: 8px;
  }
  .diff-col h4 {
    margin: 0 0 6px;
    font-size: 12px;
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .transport {
    margin-top: 10px;
    background: var(--panel-2);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 10px 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .transport-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .scrubber { width: 100%; accent-color: var(--accent); cursor: pointer; }
  .side-panel {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .info-card {
    background: var(--panel-2);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 11px 12px;
  }
  .info-card h3 {
    margin: 0 0 8px;
    font-size: 12.5px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--muted);
  }
  .kv-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px 10px;
    font-size: 12.5px;
  }
  .kv-label { color: var(--muted); font-size: 11.5px; }
  .kv-val { font-weight: 600; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  .issue-list {
    margin: 6px 0 0;
    padding-left: 16px;
    font-size: 12px;
    color: #fcd34d;
  }
  .issue-list li.fail { color: #fca5a5; }
  textarea.note-area {
    width: 100%;
    min-height: 78px;
    resize: vertical;
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 8px;
    font-size: 12.5px;
  }
  .toast {
    position: fixed;
    bottom: 18px;
    right: 18px;
    z-index: 90;
    background: #0f172a;
    border: 1px solid var(--accent);
    color: #e0f2fe;
    padding: 9px 14px;
    border-radius: 10px;
    font-size: 13px;
    font-weight: 600;
    opacity: 0;
    pointer-events: none;
    transform: translateY(8px);
    transition: opacity 0.16s, transform 0.16s;
  }
  .toast.show { opacity: 1; transform: translateY(0); }
  code.cmd {
    display: block;
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 7px;
    padding: 7px 9px;
    font-size: 11.5px;
    color: #93c5fd;
    word-break: break-all;
    user-select: all;
  }
</style>
</head>
<body>
<header class="topbar">
  <div class="topbar-row">
    <div class="brand">
      <h1>🦖 AR Dino Pet — Animation Review Studio</h1>
      <span id="summaryPills" class="controls-group"></span>
    </div>
    <div class="controls-group">
      <label style="font-size:12px;color:var(--muted);display:flex;align-items:center;gap:5px;">
        3D Dev URL:
        <input id="liveUrlInput" class="input" style="width:178px;padding:4px 8px;font-size:12px;" />
      </label>
      <button id="copyBriefBtn" class="btn primary" title="Copy flagged notes & QA warnings as a Markdown brief for an AI agent">📋 Copy Agent Brief</button>
      <button id="exportNotesBtn" class="btn" title="Download review_notes.json">💾 Export Notes</button>
    </div>
  </div>
  <div class="topbar-row">
    <div id="speciesTabs" class="tabs"></div>
    <div class="controls-group">
      <button id="modeSpeciesBtn" class="btn active">By Species</button>
      <button id="modeCompareBtn" class="btn">Compare All 4</button>
      <button id="mediaToggleBtn" class="btn">🎬 Video</button>
      <button id="autoplayBtn" class="btn">▶ Hover Play</button>
      <select id="speedSelect" class="select" title="Global playback speed">
        <option value="0.25">0.25×</option>
        <option value="0.5">0.5×</option>
        <option value="1" selected>1.0×</option>
        <option value="1.5">1.5×</option>
      </select>
    </div>
  </div>
  <div class="topbar-row">
    <div id="categoryTabs" class="tabs"></div>
    <div class="controls-group">
      <input id="searchInput" class="input" placeholder="Search clip, bone, warning, note..." style="width:240px;" />
      <select id="filterSelect" class="select">
        <option value="all">All Status & Types</option>
        <option value="attention">Needs Attention (WARN/FAIL)</option>
        <option value="loop">Loops Only</option>
        <option value="oneshot">One-Shots Only</option>
        <option value="diff">Has Before / After</option>
        <option value="noted">Flagged / Noted</option>
      </select>
    </div>
  </div>
</header>

<main id="appMain" class="main"></main>

<div id="modalBackdrop" class="modal-backdrop">
  <div class="modal" role="dialog" aria-modal="true">
    <div class="modal-head">
      <div class="controls-group">
        <strong id="mTitle" style="font-size:16px;font-family:ui-monospace,monospace;"></strong>
        <span id="mSpeciesPill" class="badge"></span>
        <span id="mStatusPill" class="badge"></span>
      </div>
      <div class="controls-group">
        <button id="mTabVideo" class="btn active">🎬 Video</button>
        <button id="mTabStrip" class="btn">🎞️ Dual Filmstrip</button>
        <button id="mTabDiff" class="btn">🔀 Before / After</button>
        <a id="mLiveLink" class="btn primary" target="_blank" rel="noopener">🧊 Inspect in 3D</a>
        <button id="mPrevClip" class="btn" title="Previous clip ([)">← Prev</button>
        <button id="mNextClip" class="btn" title="Next clip (])">Next →</button>
        <button id="mClose" class="btn">✕</button>
      </div>
    </div>
    <div class="modal-body">
      <div>
        <div id="mStage" class="stage-box"></div>
        <div id="mTransport" class="transport">
          <input id="mScrubber" class="scrubber" type="range" min="0" max="1" step="0.001" value="0" />
          <div class="transport-row">
            <div class="controls-group">
              <button id="mPlayPause" class="btn">⏸ Pause</button>
              <button id="mStepBack" class="btn" title="Previous frame (←)">-1f</button>
              <button id="mStepFwd" class="btn" title="Next frame (→)">+1f</button>
              <button id="mLoopBtn" class="btn active">🔁 Loop</button>
            </div>
            <div class="controls-group">
              <span id="mFrameReadout" style="font-family:ui-monospace,monospace;font-size:12.5px;color:#cbd5e1;"></span>
              <button class="btn m-speed" data-spd="0.25">0.25×</button>
              <button class="btn m-speed" data-spd="0.5">0.5×</button>
              <button class="btn m-speed active" data-spd="1">1×</button>
              <button class="btn m-speed" data-spd="1.5">1.5×</button>
            </div>
          </div>
        </div>
      </div>
      <div class="side-panel">
        <div class="info-card">
          <h3>QA Telemetry</h3>
          <div id="mTelemetry" class="kv-grid"></div>
          <div id="mFlags" class="badges" style="margin-top:8px;"></div>
          <ul id="mIssues" class="issue-list"></ul>
        </div>
        <div class="info-card">
          <h3>Review Notes (Saved Locally)</h3>
          <div class="controls-group" style="margin-bottom:8px;">
            <button class="btn m-verdict" data-v="approved">👍 Approved</button>
            <button class="btn m-verdict" data-v="polish">🔧 Polish</button>
            <button class="btn m-verdict" data-v="bug">🐛 Bug</button>
            <button class="btn m-verdict" data-v="">Clear</button>
          </div>
          <textarea id="mNoteText" class="note-area" placeholder="Add frame-specific polish notes for yourself or an AI agent..."></textarea>
          <div class="controls-group" style="margin-top:7px;justify-content:space-between;">
            <button id="mStampFrame" class="mini-btn">+ Stamp Current Frame</button>
            <span id="mSavedTag" style="font-size:11.5px;color:var(--muted);"></span>
          </div>
        </div>
        <div class="info-card">
          <h3>Regenerate This Clip</h3>
          <code id="mRegenCmd" class="cmd"></code>
          <button id="mCopyCmd" class="mini-btn" style="margin-top:7px;">Copy Command</button>
        </div>
      </div>
    </div>
  </div>
</div>

<div id="toast" class="toast"></div>

<script id="manifest-data" type="application/json">__MANIFEST_JSON__</script>
<script>
(() => {
  const MANIFEST = JSON.parse(document.getElementById('manifest-data').textContent);
  const NOTES_KEY = 'arDinoAnimReviewNotes_v1';
  const LIVE_URL_KEY = 'arDinoAnimReviewLiveUrl_v1';

  const speciesById = Object.fromEntries(MANIFEST.species.map(s => [s.id, s]));
  const categories = ['All', 'Locomotion', 'Care & Moods', 'Tricks & Emotes', 'Playdate', 'Species Exclusive'];

  let notes = {};
  try { notes = JSON.parse(localStorage.getItem(NOTES_KEY) || '{}'); } catch { notes = {}; }

  const state = {
    viewMode: 'species', // 'species' | 'compare'
    species: 'all',
    category: 'All',
    filter: 'all',
    search: '',
    mediaMode: 'video', // 'video' | 'strip'
    autoplayAll: false,
    speed: 1.0,
    liveUrl: localStorage.getItem(LIVE_URL_KEY) || MANIFEST.defaultLiveUrl || 'http://localhost:5175',
    modalList: [],
    modalIdx: -1,
    modalTab: 'video',
    modalLoop: true,
    modalSpeed: 1.0,
  };

  const $ = id => document.getElementById(id);
  const noteKey = (c) => `${c.species}:${c.clip}`;
  const getNote = (c) => notes[noteKey(c)] || { verdict: '', text: '' };
  const saveNotes = () => { try { localStorage.setItem(NOTES_KEY, JSON.stringify(notes)); } catch {} };

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 2200);
  }

  function live3dUrl(c) {
    const base = (state.liveUrl || 'http://localhost:5175').replace(/\/+$/, '');
    return `${base}/?animReview=${encodeURIComponent(c.species + ':' + c.clip)}`;
  }

  function regenCmd(c) {
    return `pnpm run anim:review:clip -- --species ${c.species} --clips ${c.clip} --keep-prev`;
  }

  function filteredClips() {
    const q = state.search.trim().toLowerCase();
    return MANIFEST.clips.filter(c => {
      if (state.viewMode === 'species' && state.species !== 'all' && c.species !== state.species) return false;
      if (state.category !== 'All' && c.category !== state.category) return false;
      const n = getNote(c);
      if (state.filter === 'attention' && c.status === 'PASS') return false;
      if (state.filter === 'loop' && !c.isLoop) return false;
      if (state.filter === 'oneshot' && c.isLoop) return false;
      if (state.filter === 'diff' && !(c.prevVideo || c.prevStrip)) return false;
      if (state.filter === 'noted' && !(n.verdict || (n.text && n.text.trim()))) return false;
      if (q) {
        const hay = [
          c.species, c.clip, c.category, c.maxFrameRotBone || '',
          ...(c.warnings || []), ...(c.hardFailures || []), n.text || '', n.verdict || ''
        ].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderTopBar() {
    const s = MANIFEST.summary;
    $('summaryPills').innerHTML = `
      <span class="stat-pill">${s.renderedClips} clips</span>
      <span class="stat-pill pass">✓ ${s.passCount} PASS</span>
      ${s.warnCount ? `<span class="stat-pill warn">⚠ ${s.warnCount} WARN</span>` : ''}
      ${s.failCount ? `<span class="stat-pill fail">✕ ${s.failCount} FAIL</span>` : ''}
    `;

    $('liveUrlInput').value = state.liveUrl;

    const tabsHtml = [
      `<button class="tab ${state.species === 'all' ? 'active' : ''}" data-sp="all">All Species (${MANIFEST.clips.length})</button>`,
      ...MANIFEST.species.map(sp => `
        <button class="tab ${state.species === sp.id ? 'active' : ''}" data-sp="${sp.id}">
          <span class="dot" style="background:${sp.accent}"></span>
          ${sp.name} (${sp.renderedClipCount})
        </button>
      `)
    ].join('');
    $('speciesTabs').innerHTML = tabsHtml;
    $('speciesTabs').style.display = state.viewMode === 'species' ? 'flex' : 'none';
    $('speciesTabs').querySelectorAll('.tab').forEach(btn => {
      btn.onclick = () => { state.species = btn.dataset.sp; renderAll(); };
    });

    $('categoryTabs').innerHTML = categories.map(cat => `
      <button class="tab ${state.category === cat ? 'active' : ''}" data-cat="${cat}">${cat}</button>
    `).join('');
    $('categoryTabs').querySelectorAll('.tab').forEach(btn => {
      btn.onclick = () => { state.category = btn.dataset.cat; renderAll(); };
    });

    $('modeSpeciesBtn').classList.toggle('active', state.viewMode === 'species');
    $('modeCompareBtn').classList.toggle('active', state.viewMode === 'compare');
    $('mediaToggleBtn').textContent = state.mediaMode === 'video' ? '🎬 Video' : '🎞️ Filmstrip';
    $('autoplayBtn').textContent = state.autoplayAll ? '⏸ Autoplay On' : '▶ Hover Play';
    $('autoplayBtn').classList.toggle('active', state.autoplayAll);
  }

  function verdictBadgeHtml(n) {
    if (n.verdict === 'approved') return `<span class="badge note-ok">👍 OK</span>`;
    if (n.verdict === 'polish') return `<span class="badge note-polish">🔧 Polish</span>`;
    if (n.verdict === 'bug') return `<span class="badge note-bug">🐛 Bug</span>`;
    if (n.text && n.text.trim()) return `<span class="badge">📝 Note</span>`;
    return '';
  }

  function buildCardElement(c, listRef, idx) {
    const sp = speciesById[c.species] || { name: c.species, accent: '#64748b' };
    const n = getNote(c);
    const card = document.createElement('article');
    card.className = `card status-${(c.status || 'PASS').toLowerCase()}`;

    const useVideo = state.mediaMode === 'video' && c.video;
    const isSingle = c.angleMode && c.angleMode !== 'dual';
    const mediaCls = `media-wrap ${!useVideo ? 'strip-mode' : (isSingle ? 'single' : '')}`;
    const minZText = c.minMeshZMm !== null && c.minMeshZMm !== undefined ? `${c.minMeshZMm >= 0 ? '+' : ''}${c.minMeshZMm.toFixed(1)}mm` : 'n/a';
    const velText = c.maxFrameRotDeg !== null && c.maxFrameRotDeg !== undefined ? `${Number(c.maxFrameRotDeg).toFixed(1)}°/f` : 'n/a';

    card.innerHTML = `
      <div class="${mediaCls}">
        ${useVideo
          ? `<video src="${c.video}" muted loop playsinline preload="metadata" ${state.autoplayAll ? 'autoplay' : ''}></video>`
          : `<img src="${c.strip}" loading="lazy" alt="${c.species} ${c.clip} filmstrip" />`
        }
      </div>
      <div class="card-body">
        <div class="card-head">
          <div class="clip-title" title="${c.clip}">
            <span class="dot" style="background:${sp.accent};flex-shrink:0;"></span>
            <span>${c.clip}</span>
          </div>
          <span class="badge ${(c.status || 'PASS').toLowerCase()}">${c.status || 'PASS'}</span>
        </div>
        <div class="badges">
          <span class="badge">${sp.name}</span>
          <span class="badge ${c.isLoop ? 'loop' : ''}">${c.isLoop ? 'Loop' : '1-Shot'} · ${c.durationSec}s (${c.frameCount}f)</span>
          <span class="badge" title="Min floor height Z">Z ${minZText}</span>
          <span class="badge" title="Peak bone rotation speed">Vel ${velText}</span>
          ${(c.prevVideo || c.prevStrip) ? `<span class="badge diff">Diff</span>` : ''}
          ${verdictBadgeHtml(n)}
        </div>
        <div class="card-foot">
          <span>${c.category}</span>
          <div class="card-actions">
            <a class="mini-btn" href="${live3dUrl(c)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">🧊 3D</a>
            <button class="mini-btn inspect-btn">Inspect</button>
          </div>
        </div>
      </div>
    `;

    const video = card.querySelector('video');
    if (video) {
      video.playbackRate = state.speed;
      if (!state.autoplayAll) {
        card.addEventListener('mouseenter', () => { video.playbackRate = state.speed; video.play().catch(() => {}); });
        card.addEventListener('mouseleave', () => { video.pause(); });
      }
    }
    const openFn = () => openModal(listRef, idx);
    card.querySelector('.media-wrap').onclick = openFn;
    card.querySelector('.inspect-btn').onclick = openFn;
    return card;
  }

  function renderMain() {
    const main = $('appMain');
    main.innerHTML = '';
    const list = filteredClips();
    if (!list.length) {
      main.innerHTML = `<div class="empty-state"><h3>No animation clips match your current filters.</h3><p>Try clearing search/filters or run <code>pnpm run anim:review</code> to render clips.</p></div>`;
      return;
    }

    if (state.viewMode === 'species') {
      const grid = document.createElement('div');
      grid.className = 'grid';
      list.forEach((c, idx) => grid.appendChild(buildCardElement(c, list, idx)));
      main.appendChild(grid);
    } else {
      // Group by clip name for synchronized cross-species comparison!
      const groups = new Map();
      for (const c of list) {
        if (!groups.has(c.clip)) groups.set(c.clip, []);
        groups.get(c.clip).push(c);
      }
      const sortedNames = [...groups.keys()].sort((a, b) => groups.get(b).length - groups.get(a).length || a.localeCompare(b));
      for (const cname of sortedNames) {
        const items = groups.get(cname);
        const sec = document.createElement('section');
        sec.className = 'compare-section';
        sec.innerHTML = `
          <div class="compare-head">
            <div class="controls-group">
              <strong style="font-family:ui-monospace,monospace;font-size:15px;">${cname}</strong>
              <span class="badge">${items[0].category}</span>
              <span class="badge">${items.length} species</span>
            </div>
            <div class="controls-group">
              <button class="mini-btn sync-play">▶ Sync Play Row</button>
              <button class="mini-btn sync-pause">⏸ Pause Row</button>
            </div>
          </div>
          <div class="compare-grid"></div>
        `;
        const grid = sec.querySelector('.compare-grid');
        items.forEach(c => {
          const idx = list.indexOf(c);
          grid.appendChild(buildCardElement(c, list, idx));
        });
        sec.querySelector('.sync-play').onclick = () => {
          sec.querySelectorAll('video').forEach(v => { v.currentTime = 0; v.playbackRate = state.speed; v.play().catch(() => {}); });
        };
        sec.querySelector('.sync-pause').onclick = () => {
          sec.querySelectorAll('video').forEach(v => v.pause());
        };
        main.appendChild(sec);
      }
    }
  }

  function renderAll() {
    renderTopBar();
    renderMain();
  }

  // ---- Modal Logic ----
  let activeVideo = null;
  let activePrevVideo = null;

  function updateModalReadout() {
    const c = state.modalList[state.modalIdx];
    if (!c || !activeVideo) return;
    const dur = activeVideo.duration || c.durationSec || 1;
    const t = activeVideo.currentTime || 0;
    const pct = Math.max(0, Math.min(1, t / dur));
    $('mScrubber').value = pct.toFixed(4);
    const fr = c.frameStart + Math.min(c.frameCount - 1, Math.floor(t * (c.fps || 24)));
    $('mFrameReadout').textContent = `F${String(fr).padStart(2, '0')}/${c.frameEnd} · ${t.toFixed(2)}s / ${dur.toFixed(2)}s`;
    $('mPlayPause').textContent = activeVideo.paused ? '▶ Play' : '⏸ Pause';
  }

  function renderModalStage() {
    const c = state.modalList[state.modalIdx];
    if (!c) return;
    const stage = $('mStage');
    stage.innerHTML = '';
    activeVideo = null;
    activePrevVideo = null;

    const hasDiff = Boolean(c.prevVideo || c.prevStrip);
    $('mTabVideo').classList.toggle('active', state.modalTab === 'video');
    $('mTabStrip').classList.toggle('active', state.modalTab === 'strip');
    $('mTabDiff').classList.toggle('active', state.modalTab === 'diff');
    $('mTabDiff').disabled = !hasDiff;
    $('mTabDiff').style.opacity = hasDiff ? '1' : '0.42';

    if (state.modalTab === 'video' && c.video) {
      const v = document.createElement('video');
      v.src = c.video;
      v.muted = true;
      v.loop = state.modalLoop;
      v.playsInline = true;
      v.playbackRate = state.modalSpeed;
      v.ontimeupdate = updateModalReadout;
      v.onloadedmetadata = updateModalReadout;
      v.onplay = updateModalReadout;
      v.onpause = updateModalReadout;
      stage.appendChild(v);
      activeVideo = v;
      v.play().catch(() => {});
      $('mTransport').style.display = 'flex';
    } else if (state.modalTab === 'diff' && hasDiff) {
      const wrap = document.createElement('div');
      wrap.className = 'diff-grid';
      if (c.prevVideo && c.video) {
        wrap.innerHTML = `
          <div class="diff-col"><h4>Before (.prev)</h4><video id="diffBefore" src="${c.prevVideo}" muted loop playsinline></video></div>
          <div class="diff-col"><h4>After (Current)</h4><video id="diffAfter" src="${c.video}" muted loop playsinline></video></div>
        `;
        stage.appendChild(wrap);
        activePrevVideo = wrap.querySelector('#diffBefore');
        activeVideo = wrap.querySelector('#diffAfter');
        activePrevVideo.playbackRate = state.modalSpeed;
        activeVideo.playbackRate = state.modalSpeed;
        activePrevVideo.loop = state.modalLoop;
        activeVideo.loop = state.modalLoop;
        activeVideo.ontimeupdate = updateModalReadout;
        activeVideo.onloadedmetadata = updateModalReadout;
        activePrevVideo.play().catch(() => {});
        activeVideo.play().catch(() => {});
        $('mTransport').style.display = 'flex';
      } else {
        wrap.innerHTML = `
          <div class="diff-col"><h4>Before (.prev)</h4><img src="${c.prevStrip}" alt="Before strip" /></div>
          <div class="diff-col"><h4>After (Current)</h4><img src="${c.strip}" alt="After strip" /></div>
        `;
        stage.appendChild(wrap);
        $('mTransport').style.display = 'none';
      }
    } else {
      const img = document.createElement('img');
      img.src = c.strip;
      img.alt = `${c.species} ${c.clip} filmstrip`;
      stage.appendChild(img);
      $('mTransport').style.display = 'none';
    }
  }

  function openModal(listRef, idx) {
    state.modalList = listRef;
    state.modalIdx = idx;
    const c = listRef[idx];
    if (!c) return;
    if (!c.video && state.modalTab === 'video') state.modalTab = 'strip';
    if (state.modalTab === 'diff' && !(c.prevVideo || c.prevStrip)) state.modalTab = c.video ? 'video' : 'strip';

    const sp = speciesById[c.species] || { name: c.species, accent: '#64748b' };
    $('mTitle').textContent = c.clip;
    $('mSpeciesPill').textContent = sp.name;
    $('mSpeciesPill').style.borderColor = sp.accent;
    $('mStatusPill').textContent = c.status || 'PASS';
    $('mStatusPill').className = `badge ${(c.status || 'PASS').toLowerCase()}`;
    $('mLiveLink').href = live3dUrl(c);
    $('mRegenCmd').textContent = regenCmd(c);

    const minZ = c.minMeshZMm !== null && c.minMeshZMm !== undefined ? `${c.minMeshZMm >= 0 ? '+' : ''}${c.minMeshZMm.toFixed(2)} mm (F${c.minMeshZFrame ?? '-'})` : 'n/a';
    const maxVel = c.maxFrameRotDeg !== null && c.maxFrameRotDeg !== undefined ? `${Number(c.maxFrameRotDeg).toFixed(1)}°/f (${c.maxFrameRotBone || '-'})` : 'n/a';
    const loopDelta = c.isLoop ? `${c.loopRotDeltaDeg ?? 0}° / ${c.loopPosDeltaMm ?? 0} mm` : 'One-shot';
    $('mTelemetry').innerHTML = `
      <div><div class="kv-label">Duration / Frames</div><div class="kv-val">${c.durationSec}s (${c.frameStart}–${c.frameEnd}, ${c.frameCount}f)</div></div>
      <div><div class="kv-label">Category</div><div class="kv-val">${c.category}</div></div>
      <div><div class="kv-label">Min Floor Z</div><div class="kv-val">${minZ}</div></div>
      <div><div class="kv-label">Max Frame Vel</div><div class="kv-val">${maxVel}</div></div>
      <div><div class="kv-label">Loop Seam</div><div class="kv-val">${loopDelta}</div></div>
      <div><div class="kv-label">Angle / Engine</div><div class="kv-val">${c.angleMode} · ${c.renderEngine || 'Blender'}</div></div>
    `;

    const flags = [];
    if (c.isLoop) flags.push('<span class="badge loop">Looping</span>');
    if (c.isGroundedStanding) flags.push('<span class="badge">Grounded Standing</span>');
    if (c.isAirborne) flags.push('<span class="badge">Airborne</span>');
    if (c.isFullSpin) flags.push('<span class="badge">360° Spin</span>');
    if (c.ambientBlinkSuppressed) flags.push('<span class="badge">Blink Suppressed (Wink)</span>');
    if (c.wingMembraneHit) flags.push('<span class="badge fail">Wing Clip Hit!</span>');
    $('mFlags').innerHTML = flags.join('');

    const issues = [
      ...(c.hardFailures || []).map(x => `<li class="fail">[FAIL] ${x}</li>`),
      ...(c.warnings || []).map(x => `<li>[WARN] ${x}</li>`),
    ];
    $('mIssues').innerHTML = issues.join('');
    $('mIssues').style.display = issues.length ? 'block' : 'none';

    const n = getNote(c);
    $('mNoteText').value = n.text || '';
    $('mSavedTag').textContent = '';
    document.querySelectorAll('.m-verdict').forEach(b => b.classList.toggle('active', b.dataset.v === (n.verdict || '')));

    renderModalStage();
    $('modalBackdrop').classList.add('open');
  }

  function closeModal() {
    $('modalBackdrop').classList.remove('open');
    if (activeVideo) activeVideo.pause();
    if (activePrevVideo) activePrevVideo.pause();
    renderMain();
  }

  function stepFrame(delta) {
    const c = state.modalList[state.modalIdx];
    if (!c || !activeVideo) return;
    activeVideo.pause();
    if (activePrevVideo) activePrevVideo.pause();
    const step = 1 / (c.fps || 24);
    const dur = activeVideo.duration || c.durationSec || 1;
    const next = Math.max(0, Math.min(dur - 0.001, activeVideo.currentTime + delta * step));
    activeVideo.currentTime = next;
    if (activePrevVideo) activePrevVideo.currentTime = Math.min(activePrevVideo.duration || dur, next);
    updateModalReadout();
  }

  function buildAgentBrief() {
    const lines = ['# AR Dino Pet — Animation Review Feedback', ''];
    const flagged = [];
    for (const c of MANIFEST.clips) {
      const n = getNote(c);
      if (n.verdict === 'polish' || n.verdict === 'bug' || (n.text && n.text.trim()) || c.status !== 'PASS') {
        flagged.push({ c, n });
      }
    }
    if (!flagged.length) {
      return '# AR Dino Pet — Animation Review\n\nAll clips passed QA with no flagged polish items.';
    }
    for (const { c, n } of flagged) {
      const tag = n.verdict ? n.verdict.toUpperCase() : c.status;
      lines.push(`- **\`${c.species}\` / \`${c.clip}\`** [${tag}] (QA=${c.status}, Z=${c.minMeshZMm ?? 'n/a'}mm, Vel=${c.maxFrameRotDeg ?? 'n/a'}°/f)`);
      if (n.text && n.text.trim()) lines.push(`  - Note: ${n.text.trim()}`);
      for (const f of (c.hardFailures || [])) lines.push(`  - QA FAIL: ${f}`);
      for (const w of (c.warnings || [])) lines.push(`  - QA WARN: ${w}`);
      lines.push(`  - Regen: \`${regenCmd(c)}\``);
    }
    return lines.join('\n');
  }

  // ---- Wire Controls ----
  $('modeSpeciesBtn').onclick = () => { state.viewMode = 'species'; renderAll(); };
  $('modeCompareBtn').onclick = () => { state.viewMode = 'compare'; renderAll(); };
  $('mediaToggleBtn').onclick = () => { state.mediaMode = state.mediaMode === 'video' ? 'strip' : 'video'; renderAll(); };
  $('autoplayBtn').onclick = () => { state.autoplayAll = !state.autoplayAll; renderAll(); };
  $('speedSelect').onchange = (e) => {
    state.speed = Number(e.target.value) || 1;
    document.querySelectorAll('.card video').forEach(v => { v.playbackRate = state.speed; });
  };
  $('searchInput').oninput = (e) => { state.search = e.target.value; renderMain(); };
  $('filterSelect').onchange = (e) => { state.filter = e.target.value; renderMain(); };
  $('liveUrlInput').onchange = (e) => {
    state.liveUrl = e.target.value.trim() || 'http://localhost:5175';
    try { localStorage.setItem(LIVE_URL_KEY, state.liveUrl); } catch {}
    renderMain();
  };

  $('copyBriefBtn').onclick = async () => {
    const brief = buildAgentBrief();
    try {
      await navigator.clipboard.writeText(brief);
      showToast('Copied Agent Review Brief to clipboard!');
    } catch {
      prompt('Copy Agent Review Brief:', brief);
    }
  };
  $('exportNotesBtn').onclick = () => {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), notes }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'review_notes.json';
    a.click();
    showToast('Downloaded review_notes.json');
  };

  $('mClose').onclick = closeModal;
  $('modalBackdrop').onclick = (e) => { if (e.target === $('modalBackdrop')) closeModal(); };
  $('mTabVideo').onclick = () => { state.modalTab = 'video'; renderModalStage(); };
  $('mTabStrip').onclick = () => { state.modalTab = 'strip'; renderModalStage(); };
  $('mTabDiff').onclick = () => { state.modalTab = 'diff'; renderModalStage(); };
  $('mPrevClip').onclick = () => { if (state.modalIdx > 0) openModal(state.modalList, state.modalIdx - 1); };
  $('mNextClip').onclick = () => { if (state.modalIdx < state.modalList.length - 1) openModal(state.modalList, state.modalIdx + 1); };
  $('mPlayPause').onclick = () => {
    if (!activeVideo) return;
    if (activeVideo.paused) {
      activeVideo.play().catch(() => {});
      if (activePrevVideo) activePrevVideo.play().catch(() => {});
    } else {
      activeVideo.pause();
      if (activePrevVideo) activePrevVideo.pause();
    }
  };
  $('mStepBack').onclick = () => stepFrame(-1);
  $('mStepFwd').onclick = () => stepFrame(1);
  $('mLoopBtn').onclick = () => {
    state.modalLoop = !state.modalLoop;
    $('mLoopBtn').classList.toggle('active', state.modalLoop);
    if (activeVideo) activeVideo.loop = state.modalLoop;
    if (activePrevVideo) activePrevVideo.loop = state.modalLoop;
  };
  $('mScrubber').oninput = (e) => {
    if (!activeVideo) return;
    const dur = activeVideo.duration || 1;
    const t = Number(e.target.value) * dur;
    activeVideo.currentTime = t;
    if (activePrevVideo) activePrevVideo.currentTime = Math.min(activePrevVideo.duration || dur, t);
    updateModalReadout();
  };
  document.querySelectorAll('.m-speed').forEach(btn => {
    btn.onclick = () => {
      state.modalSpeed = Number(btn.dataset.spd) || 1;
      document.querySelectorAll('.m-speed').forEach(b => b.classList.toggle('active', b === btn));
      if (activeVideo) activeVideo.playbackRate = state.modalSpeed;
      if (activePrevVideo) activePrevVideo.playbackRate = state.modalSpeed;
    };
  });
  document.querySelectorAll('.m-verdict').forEach(btn => {
    btn.onclick = () => {
      const c = state.modalList[state.modalIdx];
      if (!c) return;
      const cur = getNote(c);
      notes[noteKey(c)] = { verdict: btn.dataset.v, text: cur.text || '' };
      saveNotes();
      document.querySelectorAll('.m-verdict').forEach(b => b.classList.toggle('active', b === btn));
      $('mSavedTag').textContent = 'Saved';
    };
  });
  $('mNoteText').oninput = (e) => {
    const c = state.modalList[state.modalIdx];
    if (!c) return;
    const cur = getNote(c);
    notes[noteKey(c)] = { verdict: cur.verdict || '', text: e.target.value };
    saveNotes();
    $('mSavedTag').textContent = 'Saved';
  };
  $('mStampFrame').onclick = () => {
    const c = state.modalList[state.modalIdx];
    if (!c) return;
    const t = activeVideo ? activeVideo.currentTime : 0;
    const fr = c.frameStart + Math.min(c.frameCount - 1, Math.floor(t * (c.fps || 24)));
    const stamp = `[F${String(fr).padStart(2, '0')} @ ${t.toFixed(2)}s] `;
    const ta = $('mNoteText');
    ta.value = (ta.value ? ta.value.trimEnd() + '\n' : '') + stamp;
    ta.focus();
    ta.dispatchEvent(new Event('input'));
  };
  $('mCopyCmd').onclick = async () => {
    const cmd = $('mRegenCmd').textContent;
    try { await navigator.clipboard.writeText(cmd); showToast('Copied command!'); } catch {}
  };

  window.addEventListener('keydown', (e) => {
    if (!$('modalBackdrop').classList.contains('open')) return;
    if (e.target && (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT')) return;
    if (e.key === 'Escape') closeModal();
    else if (e.key === ' ') { e.preventDefault(); $('mPlayPause').click(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); stepFrame(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); stepFrame(1); }
    else if (e.key === '[') $('mPrevClip').click();
    else if (e.key === ']') $('mNextClip').click();
  });

  renderAll();
})();
</script>
</body>
</html>
"""


def build_gallery(out_dir: str, species_meta: list[dict], live_url: str = "http://localhost:5175") -> dict:
    manifest = build_manifest(out_dir, species_meta, live_url=live_url)
    manifest_path = os.path.join(out_dir, "manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)

    embedded_json = json.dumps(manifest, separators=(",", ":")).replace("</", "<\\/")
    html = HTML_TEMPLATE.replace("__MANIFEST_JSON__", embedded_json)
    index_path = os.path.join(out_dir, "index.html")
    with open(index_path, "w", encoding="utf-8") as f:
        f.write(html)
    return manifest
