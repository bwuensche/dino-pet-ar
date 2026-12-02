# AGENTS.md — Session Continuity & Engineering Guide

Welcome! This file gives any AI agent or contributor immediate context to pick up **AR Dino Pet** cleanly across sessions without re-litigating design decisions or repeating past mistakes.

---

## 1. Mandatory Session Startup Checklist

Before modifying code, Blender scripts, or architecture:
1. **Read [`docs/LEARNINGS.md`](./docs/LEARNINGS.md)** — never repeat a logged mistake or violate a preventive Quest 3 / Android ARCore / Three.js r170 / Blender 5.2 guardrail.
2. **Read [`docs/ROADMAP.md`](./docs/ROADMAP.md)** — see which milestone and checklist items are active.
3. Consult the authoritative spec for the area you're touching:
   - Vision & overview → [`docs/DESIGN.md`](./docs/DESIGN.md)
   - Species specs (`rex_baby` & `ptero_mini`) → [`docs/SPECIES.md`](./docs/SPECIES.md)
   - Gameplay gimmicks, moods, Bond XP, tricks & wearables → [`docs/INTERACTIONS.md`](./docs/INTERACTIONS.md)
   - Gestures, Quick Ring, Tablet Touch HUD & Desktop shortcuts → [`docs/CONTROLS.md`](./docs/CONTROLS.md)
   - WebXR, `RoomWorld`, `InputAdapter`, `PetBrain`, persistence & Godot portability → [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md)
   - Concept art, Blender 5.2 `bpy`, `.glb` bones/sockets/clips & New Species Playbook → [`docs/ASSET_PIPELINE.md`](./docs/ASSET_PIPELINE.md)

---

## 2. Locked Design Decisions (Do Not Drift Without User Approval)

- **Target Devices:**
  1. **Meta Quest 3** (World-Space Color Passthrough AR — Hand-Tracking First + Touch Plus controllers with haptics)
  2. **Android Tablets & Phones** (Chrome WebXR + ARCore Screen-Space Handheld AR with kid-friendly `dom-overlay` Touch HUD)
  3. **Desktop Preview Mode** (Mac / PC browser 3D mock living room, plus `?tabletUi=1` preview)
- **Runtime (v1):** WebXR (`immersive-ar`) + Three.js (`r170`) + TypeScript + Vite (Local Wi-Fi HTTPS on port `5174`, HTTP desktop mode on `5175`).
- **Portability:** Keep `src/core/` 100% pure TypeScript (zero Three.js / WebXR DOM imports, backed by `38` Vitest unit tests) and `.glb` assets strictly compliant with [`docs/ASSET_PIPELINE.md`](./docs/ASSET_PIPELINE.md) so a future **Godot 4 OpenXR** port is seamless.
- **Playable Species (Multi-Species Roster, `src/core/species.ts` + v2 `saveStore.ts`):**
  - **Species #1 — Lagoon Teal Baby T-Rex (`rex_baby`):** Stylized Pixar / Nintendo-cute ground runner (`~32–45 cm` tall across Bond Lv 1–5 on one rig), `17,322` tris, **27-bone armature**, **21 NLA clips** (`blender/scripts/build_rex_baby.py` + `rex_animations.py`), turnaround in `assets/concept/rex_baby_turnaround.png`.
  - **Species #2 — Photorealistic Mini Pterodactyl (`ptero_mini`):** Hawk-sized photorealistic 3D flyer & hand-percher (`~25–32 cm` perched, `~60–77 cm` wingspan across Bond Lv 1–5), `17,432` tris, **30-bone pterosaur armature**, **26 NLA clips** (all 21 standard + `fly_flap`, `fly_glide`, `takeoff`, `land`, `hand_perch`, in `blender/scripts/build_ptero_mini.py` + `ptero_animations.py`), turnaround in `assets/concept/ptero_mini_turnaround.png`.
  - **Species #3 — Sunset Terracotta Baby Triceratops (`trike_baby`):** Cozy Semi-Realistic quadruped calf (`~28–39 cm` to scalloped frill across Bond Lv 1–5), `16,536` tris, **29-bone quadruped ceratopsian armature**, **24 NLA clips** (all 21 standard + `spar_paw`, `spar_boop`, `frill_groom`, in `blender/scripts/build_trike_baby.py` + `trike_animations.py`), turnaround in `assets/concept/trike_baby_turnaround.png`, featuring 4 exclusive AR gimmicks (Palm Play-Spar Boop, Prehistoric Melon Bowling, Frill & Horn-Base Scratching, Crunchy Leafy Fern Treat).
  - For adding a 4th+ dinosaur species, follow [`docs/ASSET_PIPELINE.md`](./docs/ASSET_PIPELINE.md) (Section 10).
- **3D Pipeline:** Headless Blender 5.2 `bpy` Voxel-Remesh sculpt + vectorized `numpy` PBR (`srgb_to_linear`) + EEVEE verification previews (and parametric cambered quad wing membranes for flyers).
- **Spatial AR:**
  - **Quest 3 (Tier 1):** Two-pass `plane-detection` + `mesh-detection` slicing `'global mesh'` + non-floor planes into a pure-TS 12 cm `BlockedGrid`, furniture depth-mask occlusion (excluding coarse global/wall/ceiling shells), `HopSurface` couch/table hopping, `HighRoostSpot` shelves (`0.72–2.28 m`), and `WallClingSpot` vertical walls/windows.
  - **Android Tablet AR (Tier 2 Handheld):** Expandable floor playpen (`expandPlayAreaToInclude`), unlabeled ARCore plane height classification, and viewer `hit-test` sampling into `DepthObstacleMap` (never request `'depth-sensing'` with Three.js r170!).
  - **Desktop Preview (Tier 3):** 4 m × 4 m mock living room with couch, coffee table, wooden wall shelf, and sunlit window frame.
- **Input & UX:**
  - **Quest 3:** Zero cluttered 2D HUDs — **Cozy Floor Nest + Palm-Up 8-Slot Species-Aware 3D Quick Ring**, pinch-hold & fingertip-touch Carry Mode (`280 ms` occlusion grace), 3D mouth-height hand-feeding, floor-ball direct & standing grab, bare-hand clap recall, upward thermal swipe, and dual-palm falconry perching/shuttling/boomerang.
  - **Android Tablet:** Kid-friendly big-icon WebXR `dom-overlay` Touch HUD (`TabletArHud`) with `beforexrselect` isolation, upward-flick throws, rub-to-pet, 2-finger thermal swipe, Screen Perch, and 2-tap New Egg guard.
- **Core Loop & Gimmicks:** Cozy non-punishing moods + Bond Levels 1–5 (`0 / 140 / 550 / 1,250 / 2,400 XP` + post-Lv-5 Cozy Keepsakes every `+400 XP`, Mood-Match `1.5×`, Variety Spark `+35%`, **7 Tricks/Emotes**, **4 Wearables**, evolving Cozy Floor Nest decor) + shared interactions (**Petting/Tickling**, **Feeding/Spicy Pepper**, **Room-Bouncing Fetch**, **Beckon & Couch Hop**, **Floating Firefly Chaser**) + **7 Mini Pterodactyl aerial/falconry traits** (Mid-Air Fish Catch, Thermal Updrafts, Sky Hoops, Clap Recall / Two-Hand Shuttle / Boomerang, High Roost & Wall Cling, Amber Treasure Scavenger, Crest & Wing Grooming).

---

## 3. Local Environment Facts (macOS)

- **Node / Package Manager:** `/opt/homebrew/bin/node`, **`pnpm` v12+** (`npm` is intentionally disabled on this machine; build-script approvals live in `pnpm-workspace.yaml` under `allowBuilds`)
- **Blender 5.2.2 LTS (headless CLI):** `/Applications/Blender.app/Contents/MacOS/Blender --background --python <script.py>`
- **Godot 4 (for future native port):** `/Applications/Godot.app` & `/opt/homebrew/bin/godot`

---

## 4. Non-Negotiable Quality & Session-End Rules

1. **Log Learnings Immediately:** Whenever you discover a non-obvious bug, WebXR quirk, Quest 3 / Android ARCore behavior, or Blender export issue, add a concise entry to [`docs/LEARNINGS.md`](./docs/LEARNINGS.md) (Section 1) before finishing the task.
2. **Keep Docs & Roadmap in Sync:** Check off completed items in [`docs/ROADMAP.md`](./docs/ROADMAP.md) and update [`docs/SPECIES.md`](./docs/SPECIES.md) / [`docs/INTERACTIONS.md`](./docs/INTERACTIONS.md) / [`docs/CONTROLS.md`](./docs/CONTROLS.md) whenever adding gimmicks, gestures, tricks, wearables, or species.
3. **Never Break Desktop Preview:** Every AR feature must remain testable in Tier 3 Desktop Preview on Mac as well as on Quest 3 and Android Tablets.
4. **Respect Performance Budgets:** Zero per-frame allocations in render loops, keep every dino `≤ 20k tris` and `≤ 32 bones`, keep Quest 3 passthrough locked at `72–90 FPS`.
5. **Preserve the Blender Contract:** Never rename mandatory bones (`head`, `neck`, `jaw`, `spine`, `wing_upper/forearm_L/R`, `foot_L/R`), sockets (`socket_mouth`, `socket_hat`, `socket_neck`), or NLA clip names (21 standard + 5 flight/perch) without updating both [`docs/ASSET_PIPELINE.md`](./docs/ASSET_PIPELINE.md) and [`src/render/dinoActor.ts`](./src/render/dinoActor.ts).
