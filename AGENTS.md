# AGENTS.md — Session Continuity & Engineering Guide

Welcome! This file gives any AI agent or contributor immediate context to pick up **AR Dino Pet** cleanly across sessions without re-litigating design decisions or repeating past mistakes.

---

## 1. Mandatory Session Startup Checklist

Before modifying code, Blender scripts, or architecture:
1. **Read [`docs/LEARNINGS.md`](./docs/LEARNINGS.md)** — never repeat a logged mistake or violate a preventive Quest 3 / Blender guardrail.
2. **Read [`docs/ROADMAP.md`](./docs/ROADMAP.md)** — see which milestone and checklist items are active.
3. Consult the spec for the area you're touching:
   - Character, mechanics, UX, audio → [`docs/DESIGN.md`](./docs/DESIGN.md)
   - WebXR, RoomWorld, Input, Brain, Godot portability → [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md)
   - Concept art, Blender `bpy`, `.glb` bones/sockets/clips → [`docs/ASSET_PIPELINE.md`](./docs/ASSET_PIPELINE.md)

---

## 2. Locked Design Decisions (Do Not Drift Without User Approval)

- **Target Device:** Meta Quest 3 (Color Passthrough AR).
- **Runtime (v1):** WebXR (`immersive-ar`) + Three.js + TypeScript + Vite (Local Wi-Fi HTTPS) with Desktop Preview fallback.
- **Portability:** Keep `src/core/` pure TypeScript (zero Three.js / WebXR DOM imports) and `.glb` assets strictly compliant with `docs/ASSET_PIPELINE.md` so a future **Godot 4 OpenXR** port is seamless.
- **Hero Character:** Stylized Pixar / Nintendo-cute **Lagoon Teal Baby T-Rex** (`rex_baby`, turnaround in `assets/concept/rex_baby_turnaround.png`), ~32–45 cm puppy-sized (subtle bond growth on one rig), starting with an **Egg Hatching** ritual → **Cozy Floor Nest**.
- **3D Pipeline:** Hybrid — Concept art → scripted Blender `bpy` v0.1 rigged `.glb` → drop-in hero mesh upgrade (Image-to-3D or sculpt) onto the exact same 24-bone Armature & NLA clip contract.
- **Spatial AR:** Full Room Playground (`plane-detection` + `mesh-detection` for walls, furniture occlusion, couch/table hopping) with automatic Tier 2 Floor Playpen and Tier 3 Desktop Mock Room fallbacks.
- **Input & UX:** Hand-Tracking First + seamless Touch Plus controllers (with haptics) & Desktop dev controls. Zero cluttered 2D HUDs: **Cozy Floor Nest + Palm-Up 3D Quick Ring**.
- **Core Loop:** Cozy non-punishing moods + Bond Levels 1–5 + 5 v1 interactions (**Petting & Tickling**, **Feeding & Fun Treats** incl. spicy pepper sneeze, **Room-Bouncing Fetch**, **Beckon & Tricks**, **Floating Firefly Chaser**).

---

## 3. Local Environment Facts (macOS)

- **Node / Package Manager:** `/opt/homebrew/bin/node`, **`pnpm` v12+** (`npm` is intentionally disabled on this machine; build-script approvals live in `pnpm-workspace.yaml` under `allowBuilds`)
- **Blender 5.2.2 LTS (headless CLI):** `/Applications/Blender.app/Contents/MacOS/Blender --background --python <script.py>`
- **Godot 4 (for future native port):** `/Applications/Godot.app` & `/opt/homebrew/bin/godot`

---

## 4. Non-Negotiable Quality & Session-End Rules

1. **Log Learnings Immediately:** Whenever you discover a non-obvious bug, WebXR quirk, Quest 3 behavior, or Blender export issue, add a concise entry to `docs/LEARNINGS.md` (Section 1) before finishing the task.
2. **Update Roadmap Progress:** Check off completed items in `docs/ROADMAP.md` at the end of a milestone or session.
3. **Never Break Desktop Preview:** Every AR feature must remain testable in Tier 3 Desktop Preview on Mac as well as on Quest 3.
4. **Respect Performance Budgets:** Zero per-frame allocations in render loops, keep dino `≤ 20k tris`, keep Quest 3 passthrough locked at `72–90 FPS`.
5. **Preserve the Blender Contract:** Never rename bones, sockets (`socket_mouth`, `socket_hat`, `socket_neck`), or NLA clip names without updating both `docs/ASSET_PIPELINE.md` and `src/render/dinoActor.ts`.
