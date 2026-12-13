# AGENTS.md — Session Continuity & Engineering Guide

Welcome! This file gives any AI agent or contributor immediate context to pick up **AR Dino Pet** cleanly across sessions without re-litigating design decisions or repeating past mistakes.

---

## 1. Mandatory Session Startup Checklist

Before modifying code, Blender scripts, or architecture:
1. **Read [`docs/LEARNINGS.md`](./docs/LEARNINGS.md)** — never repeat a logged mistake or violate a preventive Quest 3 / Android ARCore / iOS Safari / Three.js r187 / Blender 5.3 guardrail.
2. **Read [`docs/ROADMAP.md`](./docs/ROADMAP.md)** — see which milestone and checklist items are active.
3. Consult the authoritative spec for the area you're touching:
   - Player walkthrough & mechanics → [`docs/HOW_TO_PLAY.md`](./docs/HOW_TO_PLAY.md)
   - Vision & overview → [`docs/DESIGN.md`](./docs/DESIGN.md)
   - Species specs (`rex_baby`, `ptero_mini`, `trike_baby`, `brachio_baby`) → [`docs/SPECIES.md`](./docs/SPECIES.md)
   - Gameplay gimmicks, moods, Bonding System v3, tricks & wearables → [`docs/INTERACTIONS.md`](./docs/INTERACTIONS.md)
   - Gestures, Quick Ring, Tablet/iOS Touch HUD & Desktop shortcuts → [`docs/CONTROLS.md`](./docs/CONTROLS.md)
   - WebXR (`r187`), 12-strata 2.5D spatial mapping, `RoomWorld`, `InputAdapter`, `PetBrain`, persistence & Godot portability → [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md)
   - Concept art, Blender 5.3 Cycles PBR `bpy`, `.glb` bones/sockets/clips, QA harness & New Species Playbook → [`docs/ASSET_PIPELINE.md`](./docs/ASSET_PIPELINE.md)

---

## 2. Locked Design Decisions (Do Not Drift Without User Approval)

- **Target Devices:**
  1. **Meta Quest 3** (World-Space Color Passthrough AR — Hand-Tracking First + Touch Plus controllers with haptics)
  2. **Android Tablets & Phones** (Chrome WebXR + ARCore Screen-Space Handheld AR + **🖼️ Photo Playroom** hands-free tabletop mode with kid-friendly `dom-overlay` Touch HUD)
  3. **iPhone & iPad** (Safari / Home Screen PWA — 3DoF Rear-Camera AR + **🖼️ Photo Playroom** hands-free tabletop mode + zero-permission Touch 3D Living Room)
  4. **Desktop Preview Mode** (Mac / PC browser 3D mock living room, plus `?tabletUi=1`, `?iosPreview=1`, `?photoRoom=1`, `?testground=1`, `?pwaPreview=...`)
- **Runtime (v1):** WebXR (`immersive-ar`) + **Three.js (`r187`)** + TypeScript + Vite (Local Wi-Fi HTTPS on port `5174`, HTTP desktop mode on `5175`) + Installable PWA (`public/manifest.webmanifest` + `public/sw.js`).
- **Portability:** Keep `src/core/` (including `src/core/spatial/`, `src/core/lightEstimation.ts`, `src/core/kidMenu.ts`, `src/core/audioDesign.ts`, and `src/core/bandJamMusic.ts`) 100% pure TypeScript (zero Three.js / WebXR DOM imports, enforced by Oxlint and backed by `276` Vitest tests) and `.glb` assets strictly compliant with [`docs/ASSET_PIPELINE.md`](./docs/ASSET_PIPELINE.md) so a future **Godot 4 OpenXR** port is seamless.
- **Playable Species (Multi-Species Roster, `src/core/species.ts` + v3 `saveStore.ts` with up to 6 Kid Profiles & Dino Nicknames):**
  - **Species #1 — Lagoon Teal Baby T-Rex (`rex_baby`):** Stylized Pixar / Nintendo-cute ground runner (`~32–45 cm` tall across Heart Stages Lv 1–5 on one rig), `17,368` tris, **27-bone armature**, `4` morph targets, **35 NLA clips** (`blender/scripts/build_rex_baby.py` + `rex_animations.py`, incl. `tug_pull`, `tug_tumble`, `band_jam`, `buddy_boop`, `buddy_cheer`, `parade_march`, `photo_pose`, `startle_giggle`, `cuddle_nuzzle`, `pass_toss`), turnaround in `assets/concept/rex_baby_turnaround.png`, featuring its exclusive Lv 1 **🪢 Dino Tug-of-War Rope** (`toy_tug_rope` + live flexing catenary cord, terrier head-shakes, floor heel-skids, slack-release rump-tumble & Playdate Dino-vs-Dino tug!).
  - **Species #2 — Photorealistic Mini Pterodactyl (`ptero_mini`):** Hawk-sized photorealistic 3D flyer & hand-percher (`~25–32 cm` perched, `~60–77 cm` wingspan across Lv 1–5), `18,546` tris, **30-bone pterosaur armature**, `5` morph targets (incl. non-inverting PSD `wing_fold_drape` + single-sheet `DoubleSide` membrane + live wrist-angle sync for zero flicker and zero arm-through-wing clipping across all 39 clips), **39 NLA clips** (all 33 standard incl. `band_jam` & the 7-clip Playdate Joy Pack + `fly_flap`, `fly_glide`, `takeoff`, `land`, `hand_perch`, `sky_boop_hover`, in `blender/scripts/build_ptero_mini.py` + `ptero_animations.py`), turnaround in `assets/concept/ptero_mini_turnaround.png`.
  - **Species #3 — Sunset Terracotta Baby Triceratops (`trike_baby`):** Cozy Semi-Realistic quadruped calf (`~28–39 cm` to scalloped frill across Lv 1–5), `16,738` tris, **29-bone quadruped ceratopsian armature**, `4` morph targets, **36 NLA clips** (all 33 standard incl. `band_jam` & the 7-clip Playdate Joy Pack + `spar_paw`, `spar_boop`, `frill_groom`, in `blender/scripts/build_trike_baby.py` + `trike_animations.py`), turnaround in `assets/concept/trike_baby_turnaround.png`, featuring 4 exclusive AR gimmicks (Palm Play-Spar Boop, Prehistoric Melon Bowling, Frill & Horn-Base Scratching, Crunchy Leafy Fern Treat).
  - **Species #4 — Sky Periwinkle Baby Brachiosaurus (`brachio_baby`):** Realistic-cute Pixar **Grounded Gentle Giant** (`~38–55 cm` tall to forehead dome across Lv 1–8), `19,796` tris, **31-bone 3-segment long-neck sauropod armature**, `4` morph targets, **38 NLA clips** (all 33 standard incl. `band_jam` & the 7-clip Playdate Joy Pack + `neck_stretch`, `neck_hug`, `ring_catch`, `stomp_dance`, `table_peek`, in `blender/scripts/build_brachio_baby.py` + `brachio_animations.py`), turnaround in `assets/concept/brachio_baby_turnaround.png`, featuring 5 exclusive AR gimmicks (High-Reach Treetop Leaf-Branch `toy_leaf_branch`, Over-Table/Over-Couch Peek, Stackable 3-Ring Long-Neck Flower Ring-Toss `toy_flower_ring`, Cozy Long-Neck Hug & Dome/Neck Grooming, Gentle-Giant Stomp Dance with starlight floor ripples) plus 3-giant-bubble puff-back and frosty neck-snow ring winter comedy.
  - For adding a 5th+ dinosaur species, use the interactive interview & implementation skill [`.agents/skills/new-dino-species/SKILL.md`](./.agents/skills/new-dino-species/SKILL.md) alongside [`docs/ASSET_PIPELINE.md`](./docs/ASSET_PIPELINE.md) (Section 10).
- **3D Pipeline:** Headless Blender 5.3.1 `bpy` Cycles High-to-Low PBR sculpt + `1024²` MikkTSpace Tangent Normals + `512²` packed ORM + GPU-compressed **`KHR_texture_basisu` KTX2** (ETC1S color + UASTC+Zstd UNORM normal/ORM, PNG fallbacks stripped via `blender/scripts/glb_ktx2_strip.py`, decoded via shared Three.js `KTX2Loader` + self-hosted `public/assets/basis/` for `4–6×` Quest 3 VRAM savings) + morph targets + automated Metal-safe visual QA harness (`pnpm run assets:qa`, [`.agents/skills/studio-3d-asset-workflow/SKILL.md`](./.agents/skills/studio-3d-asset-workflow/SKILL.md), and dedicated animation craft & guardrails skill [`.agents/skills/dino-animation-craft/SKILL.md`](./.agents/skills/dino-animation-craft/SKILL.md)); all 4 playable dinos (`rex_baby`, `ptero_mini`, `trike_baby`, `brachio_baby`) ship on the **Realistic Multi-Scale Dinosaur Skin & Biological SSS Lighting** workflow ([`.agents/skills/realistic-dino-skin-lighting/SKILL.md`](./.agents/skills/realistic-dino-skin-lighting/SKILL.md), config-driven via `BIOLOGICAL_SKIN_PROFILES` in `src/render/dinoActor.ts`, `2.32–3.26 MiB` each).
- **Spatial AR (12-Strata 2.5D Bayesian Mapping, `src/core/spatial/`):**
  - **Core Engine:** Zero-GC 12-strata 2.5D log-odds `StrataOccupancyGrid` with Amanatides-Woo DDA ray carving, Rotating Calipers OBBs (with non-convex L-sectional splitting), 2-pass EDT navigation costmap, **tabletop-only depth-mask occlusion slabs** for `HideoutSpot` Under-Table Peek-a-Boo, plus deterministic **Local Spatial Test Ground** (`?testground=1`, `tests/spatialBenchmark.test.ts`).
  - **Quest 3 (Tier 1):** `plane-detection` + `mesh-detection` (analytical 2D barycentric mesh rasterization + `'global mesh'` flat-triangle extraction) + optional `gpu-optimized` soft occlusion + stereo `RoomScanPanel3D` + hit-test browser-save fallback.
  - **Android Tablet / Phone AR (Tier 2 Handheld):** 2-step Guided Room Scan (**Lock Floor → 12 Hz 3×3 hit-test + 10 Hz `cpu-optimized` depth + unlabeled planes**) with browser persistence (`roomScanStore.ts`), live Ghost Room alignment, and Chrome 147–148 `XRProjectionLayer` guard.
  - **Photo Playroom (`photo_playroom`, Tablets / Phones / Desktop):** 100% client-side CV room-photo scanner (`src/core/photoRoomScanner.ts`, `src/core/lightEstimation.ts`, `photoRoomStore.ts`, `photoPlayroomSession.ts`, `photoPlayroomModal.ts`) with high-res live camera snapshot viewfinder (`ImageCapture.takePhoto()` up to `2048px`), native Photos/Albums gallery picker, up to 3 auto-saved named rooms, Entry Screen & 3D Living Room photo backgrounds (with 1-tap toggle), automatic floor horizon/couch/table/shelf/window-light extraction (plus draggable `☀️ Light` handle & realistic directional `ShadowMaterial` shadows!), so kids with small hands can lay the tablet flat on a table and play with both hands.
  - **Realistic Adaptive Shadows (`src/core/lightEstimation.ts`, `src/xr/xrLightEstimator.ts`, `src/render/lightingRig.ts`):** Single adaptive `THREE.PCFShadowMap` directional light (`2048²` fixed full-room frustum in 3D Living Room so static wall shadows never flicker or clip · `1024²` tight texel-snapped Photo Playroom · `512²` Meta Quest 3 stereo & live mobile AR) driven by room-photo peak-cluster window/lamp detection, throttled live Camera AR rear-video light estimation, optional WebXR `'light-estimation'` probes (`XRLightProbe`), or the 3D Living Room Time-of-Day sun/moon — casting real animated silhouettes onto the 3D Living Room and `RoomWorld` `ShadowMaterial` floor + elevated furniture catchers (`renderOrder = 0`, clipped cleanly by `renderOrder = -1` depth-mask occlusion slabs).
  - **Desktop Preview (Tier 3):** 4 m × 4 m mock living room with couch, open-underside coffee table, wooden wall shelf, and sunlit window frame.
- **Input & UX:**
  - **Quest 3:** Zero cluttered 2D HUDs — **Cozy Floor Nest** (5 Amber Heart Stones + 5 Daily Golden Stamp Medallions) + **Palm-Up 8-Slot Species-Aware 3D Quick Ring + Center Soap Bubble Hub**, pinch-hold & fingertip-touch Carry Mode (`280 ms` occlusion grace), 3D mouth-height hand-feeding, floor-ball grab, bare-hand clap recall / Playdate gather, upward thermal swipe, dual-palm falconry perching/shuttling/boomerang, vertical shield-palm Play-Spar, and stereo 3D peripheral off-screen bubbles.
  - **Android / iOS Touch HUD:** Kid-friendly big-icon WebXR `dom-overlay` / Safari Touch HUD (`TabletArHud`) with `beforexrselect` isolation, upward-flick throws, rub-to-pet, 2-finger thermal swipe, Screen Perch, Picture-Book **Stamp Card** (`StampCardModal`), tappable off-screen Peek-a-Boo bubbles, sticky `🎭 Fun` button, and 2-tap New Egg guard.
- **Core Loop & Gimmicks:** Cozy non-punishing moods + **Bonding System v3 ("Heart Moments & Cozy Rhythm", Lv 1–8 Starlight Harmony)** (`src/core/bondingV3.ts`: 5 Daily Golden Stamps `25 BP` each, Welcome-Back Reunion Spark up to `+125 BP`, Expressive Desire Bubbles `+15 BP`, `140 BP/day` Satiated Extended-Play Pool with `W=6` rolling buffer & zero-floor satiation buckets, 8 Guided First-Moment Milestones, Heart Stages Lv 1–8 `0 / 160 / 550 / 1,250 / 2,400 / 3,800 / 5,500 / 7,500 BP` + `+250 BP` Cozy Keepsakes, **8 Tricks/Emotes** incl. Lv 6 **Dino Sing-Along** multi-part chorus, **23 Wearables across 3 slots (`hat` + `neck` + `face`)** incl. **4 always-available Lv 1 Species-Tailored 3-Piece Costumes** in `species_costumes.glb` (*Rescue Rex*, *Sky-Mail Courier*, *Sheriff Bumpy*, *Stargazer Cloud*) with a Kid-XR **1-Tap Full Outfits + 3 Fixed Body-Part Rows** Dress-Up drawer, Star Shades, Hero Cape, Wizard Hat, Aviator Goggles & Winter Lv 1 **Santa Hat, Santa Cloak & Santa Beard** (species-tailored incl. custom `wearable_santa_cloak_trike` saddle-cloak), Lv 7 **Musical Rainbow Fetch Ball** & **Welcome-Home Gift Bringer**, Lv 8 **Floor Mini-Xylophone** & **Sparkle Trail**, evolving Cozy Nest Lv 2–8, emergent Quirks) + shared interactions (**Petting/Tickling**, **Feeding/Spicy Pepper**, **Room-Bouncing Fetch**, **Firefly Chaser**, **Floating Soap Bubbles**, **Winter Snowball Fight & Build-a-Snowman** in Dec–Feb / `?winter=1`, **Under-Table Hideout & Over-Table Peek**, **Multi-Dino Playdate Mode** with Trio Chemistry, Contagious Chains, 4-treat Picnic Scatter & Gather Pose) + **7 Pterodactyl aerial traits** + **4 Triceratops traits** + **5 Brachiosaurus traits**. For designing or upgrading any gameplay gimmick, toy, seasonal activity, or Playdate mechanic, use [`.agents/skills/new-ar-gimmick/SKILL.md`](./.agents/skills/new-ar-gimmick/SKILL.md) alongside [`.agents/skills/kids-xr-ux-and-feedback/SKILL.md`](./.agents/skills/kids-xr-ux-and-feedback/SKILL.md); for adding or fitting hats, scarves, capes, or eyewear, use [`.agents/skills/new-wearable/SKILL.md`](./.agents/skills/new-wearable/SKILL.md).

---

## 3. Local Environment Facts (macOS)

- **Node / Package Manager:** `/opt/homebrew/bin/node`, **`pnpm` v12+** (`npm` is intentionally disabled on this machine; build-script approvals live in `pnpm-workspace.yaml` under `allowBuilds`)
- **Blender 5.3.1 (headless CLI):** `/Applications/Blender.app/Contents/MacOS/Blender --background --python <script.py>` *(preview/QA renders auto-fallback to Cycles CPU + OIDN whenever Metal is unavailable in sandboxed shells)*
- **Godot 4 (for future native port):** `/Applications/Godot.app` & `/opt/homebrew/bin/godot`

---

## 4. Documentation-as-Part-of-Done (Mandatory Development Process)

**Documentation is a first-class deliverable, never an afterthought.** A feature, fix, UX tweak, or refactor is **NOT done** until its matching docs are updated in the **same commit / PR** and `pnpm run check` (which runs automated doc-freshness & link guardrails in `tests/assetAndGuardrails.test.ts`) passes!

### Change → Required Documentation Update Matrix

| What You Changed | Docs You MUST Update in the Same Commit / PR |
| :--- | :--- |
| **New gameplay mechanic, toy, mood, Bonding rule, trick, or wearable** | [`docs/HOW_TO_PLAY.md`](./docs/HOW_TO_PLAY.md), [`docs/INTERACTIONS.md`](./docs/INTERACTIONS.md), [`README.md`](./README.md) (if user-visible highlight), [`docs/ROADMAP.md`](./docs/ROADMAP.md) |
| **New gesture, HUD button, Quick Ring slot, keyboard shortcut, or URL flag** | [`docs/CONTROLS.md`](./docs/CONTROLS.md) *(verified by CI for Desktop shortcuts!)*, [`docs/HOW_TO_PLAY.md`](./docs/HOW_TO_PLAY.md) |
| **New dinosaur species or model/rig/prop/clip contract change** | [`docs/SPECIES.md`](./docs/SPECIES.md), [`docs/ASSET_PIPELINE.md`](./docs/ASSET_PIPELINE.md), [`docs/HOW_TO_PLAY.md`](./docs/HOW_TO_PLAY.md), [`docs/INTERACTIONS.md`](./docs/INTERACTIONS.md), [`docs/CONTROLS.md`](./docs/CONTROLS.md), [`README.md`](./README.md), [`AGENTS.md`](./AGENTS.md) |
| **Architecture, module layout, spatial system, persistence schema, or dependency upgrade (e.g. Three.js)** | [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md), [`README.md`](./README.md), [`AGENTS.md`](./AGENTS.md) |
| **Any non-obvious bug, WebXR/Quest/ARCore/iOS quirk, or Blender pitfall** | [`docs/LEARNINGS.md`](./docs/LEARNINGS.md) (Section 1 — log immediately with a concrete **Rule (Never Again)**) |
| **Any milestone item completed or new major phase started** | [`docs/ROADMAP.md`](./docs/ROADMAP.md), [`docs/DESIGN.md`](./docs/DESIGN.md) (if vision/pillars/horizons shift) |

*(Contributors opening Pull Requests must also complete the **Documentation & Player Guide Checklist** in [`.github/pull_request_template.md`](./.github/pull_request_template.md).)*

---

## 5. Non-Negotiable Quality & Session-End Rules

1. **Log Learnings Immediately:** Whenever you discover a non-obvious bug, WebXR quirk, Quest 3 / Android ARCore / iOS Safari behavior, or Blender export issue, add a concise entry to [`docs/LEARNINGS.md`](./docs/LEARNINGS.md) (Section 1) before finishing the task.
2. **Update Docs Before Closing:** Apply the **Change → Required Documentation Update Matrix** (Section 4) before committing or replying "done", and run `pnpm run check` (`lint` + `format:check` + `test` + `build`).
3. **Never Break Desktop Preview:** Every AR feature must remain testable in Tier 3 Desktop Preview on Mac as well as on Quest 3, Android Tablets/Phones, and iPhone/iPad.
4. **Respect Performance Budgets:** Zero per-frame allocations in render loops, keep every dino `≤ 20k tris` and `≤ 32 bones`, avoid `transmission` shaders, and keep Quest 3 passthrough locked at `72–90 FPS`.
5. **Preserve the Blender Contract:** Never rename mandatory bones (`head`, `neck`, `jaw`, `spine`, `wing_upper/forearm_L/R`, `foot_L/R`), sockets (`socket_mouth`, `socket_hat`, `socket_neck`), or NLA clip names (33 standard incl. `band_jam` & the 7-clip Playdate Joy Pack + 2 Rex tug clips + 6 flight/perch incl. `sky_boop_hover` + 3 Triceratops + 5 Brachiosaurus) without updating [`docs/ASSET_PIPELINE.md`](./docs/ASSET_PIPELINE.md), [`src/render/dinoActor.ts`](./src/render/dinoActor.ts), and [`tests/assetAndGuardrails.test.ts`](./tests/assetAndGuardrails.test.ts).
