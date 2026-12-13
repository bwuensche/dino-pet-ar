---
name: new-ar-gimmick
description: >-
  End-to-end design, 3D Cycles-baked KTX2 PBR prop/wearable production,
  animation/morph synchronization, pure-TS core mechanics, custom Quest 3
  shaders, multimodal audio/VFX juice, cross-device controls, and QA playbook
  for creating or upgrading gameplay gimmicks, interactive toys, seasonal
  activities, Bonding v3 unlocks, or Playdate chemistry in AR Dino Pet. Use
  whenever brainstorming, designing, building, extending, or polishing a
  gameplay gimmick or interactive toy in a kid-friendly manner.
---

# New AR Gimmick — End-to-End Creation & Quality Playbook

A repeatable design, 3D craft, and full-stack engineering playbook for adding or
upgrading **high-craft, kid-friendly AR gimmicks** in **AR Dino Pet** across
**Meta Quest 3**, **Android/iOS AR**, **Photo Playroom**, and **Desktop
Preview**.

Every guardrail in this skill was distilled from auditing all 31 shipped
gimmicks and completing the 4-phase UX, Animation, PBR Asset, and Shader/Juice
overhaul — ensuring new gimmicks fit naturally into the game's cozy mechanics
and ship at Pixar/Nintendo quality on the first pass.

> **Mandatory Startup (Read Before Designing or Coding):**
> 1. [`docs/LEARNINGS.md`](../../../docs/LEARNINGS.md) — never repeat logged XR, Blender, or animation pitfalls.
> 2. [`kids-xr-ux-and-feedback`](../kids-xr-ux-and-feedback/SKILL.md) — the 10 non-negotiable Kid-XR & pre-reader (ages 3–6) UX rules.
> 3. [`studio-3d-asset-workflow`](../studio-3d-asset-workflow/SKILL.md) — Blender 5.3 Cycles PBR, KTX2, rigging, and visual QA harness.
> 4. [references/gimmick-architecture-touchpoints.md](./references/gimmick-architecture-touchpoints.md) — exact codebase touchpoints across `src/core/`, `src/render/`, `src/ui/`, `blender/scripts/`, and `tests/`.
> 5. [references/gimmick-craft-and-pitfalls.md](./references/gimmick-craft-and-pitfalls.md) — proven recipes & the 12 anti-patterns to never ship.

---

## Workflow Overview

```text
Stage 0: Ecosystem & Mechanics Fit Check (roster, pillars, free keys, fixed UI slots)
   ↓
Stage 1: Kid-Friendly Gimmick Design Brief (concept, 4-platform input, Bonding/Playdate fit)
   ↓  (Align with user before writing code or Blender scripts!)
Stage 2: 3D Props, Wearables, Shaders & Dino Animations (Blender 5.3 KTX2 PBR + morph sync)
   ↓
Stage 3: Pure-TS Core Mechanics & Cross-Device Wiring (core/, PetBrain, Bonding v3, UI)
   ↓
Stage 4: Runtime Prop Juice, Audio & Non-Clipping Secondary Motion (bloom, squash, roll, SFX)
   ↓
Stage 5: Contracts, Automated Gates, Live Browser QA & Mandatory Docs Update
```

---

## Stage 0 — Ecosystem & Mechanics Fit Check

Before proposing a gimmick, inspect what already exists so the new mechanic
**extends** rather than duplicates or clutters the game:

1. **Check Existing Gimmicks (`docs/INTERACTIONS.md`):** Know the shared loops
   (Petting/Tickling, Feeding/Spicy Pepper, Fetch Ball, Firefly Chaser, Soap
   Bubbles, Under-Table Hideout, Cozy Nest Toy-Box, Winter Snowballs/Snowman,
   Playdate Chemistry, Lv 6–8 Serenade/Rainbow Ball/Gift Bringer/Xylophone) and
   species exclusives (`ptero_mini` 7 aerial traits, `trike_baby` 4 ground-power
   traits, `brachio_baby` 5 tall-neck traits).
2. **Check Fixed UI Slots (`src/core/hud/kidMenu.ts` & `src/render/xrUi/quickRing3D.ts`):**
   - **Never reorder or shift** the 5 fixed Toy Dock slots (`hand`, `treats`,
     `play_toy`, `magic`, `fun`) or the 8 core `QuickRing3D` clock angles.
   - New toys slot cleanly into an upward **Toy Tray** (`treats`, `play_toy`, or
     `magic`), the 3-tab **`🎭 Fun` Drawer** (`Play`, `Dress-Up`, `Room`), a
     **species-specific Quick Ring slot**, an **outer wing Quick Ring slot**, or
     direct **3D spatial world interaction** (nest/furniture/hand gesture).
3. **Check Claimed Desktop Keys (`docs/CONTROLS.md`):** Pick only unclaimed
   single-key shortcuts (enforced by CI in `tests/guardrails/architectureGuardrails.test.ts`!).
4. **Check Bonding v3 Pillars (`src/core/domain/bondingV3.ts`):** Decide which Care
   Pillar (`CARE_TOUCH`, `FEED`, `PLAY`, `EXPRESS`, `COZY_SOCIAL`) and satiation
   category the gimmick naturally feeds — and whether it is unlocked from Lv 1,
   earned at a Heart Stage (`Lv 2–8`), seasonal (`src/core/domain/seasons.ts`), or
   species-exclusive.

---

## Stage 1 — Kid-Friendly Gimmick Design Brief

Lock these 7 pillars concisely with the user before implementing:

1. **Core Toy Fantasy & 3-Second Cause-and-Effect:**
   - A 3-year-old should understand the gimmick within 3 seconds **with zero text**:
     *Player does X → Immediate (`≤ 50 ms`) visual + audio ack → Dino telegraphs
     intent (`≥ 300 ms` anticipation + lookAt + Thought Bubble) → Playful physical
     payoff + celebration!*
2. **Scope & Species Personality:**
   - **Shared** (all 4 species react in their own personality!), **Species-Exclusive**
     (leverages unique anatomy: wings, frill/horns, long neck, jaws), **Seasonal**,
     **Bonding Unlock**, or **Playdate Chemistry** (2+ dinos interacting!).
   - If shared, give each species a signature micro-twist (e.g. like Soap Bubbles:
     T-Rex leap-snap, Trike horn-boop, Ptero aerial swoop, Brachio 3-giant-bubble
     puff-back).
3. **4-Platform Control Parity:**
   - **Meta Quest 3:** Natural bare-hand gesture / fingertip poke / Quick Ring
     selection + Touch Plus controller equivalent (never leave Quest 3 blind to
     2D-only controls or toasts!).
   - **Android & iOS Touch HUD:** Big-icon (`≥ 62 px`, `≥ 78 px` Little Explorer)
     dock tray or `🎭 Fun` drawer tile + intuitive tap/drag/flick.
   - **Photo Playroom:** Works seamlessly on tabletop flat-tablet play with zero
     device-tilting required.
   - **Desktop Preview:** 1-key shortcut + direct mouse click/drag so every AR
     gimmick is 100% testable on Mac/PC.
4. **Pre-Reader (Ages 3–6) & Non-Punishing Design:**
   - Concrete pictorial icon (unique emoji + custom Storybook SVG in
     `src/ui/itemIcons.ts` + 3D icon in `QuickRing3D`) — never duplicate an
     existing toy's emoji/icon!
   - Every toast passes a **digit-free, ASCII-free `iconText`** (e.g.
     `'🫧 🦖 ✨'`, never `'1/3'` or English words!).
   - Zero failure states: if blocked by furniture/walls or out of range, emit
     `target_unreachable` (`?` Thought Bubble + `playConfusedQuestion()`), never
     freeze or fail silently.
5. **Bonding v3 & Desire Integration:**
   - Wire into `recordHeartMoment()` with appropriate Care Pillar & variety
     bucket.
   - If eligible as a **Desire Bubble**, add a species- and level-gated target in
     `getDesireActionTarget()` so the dino never asks for a locked or wrong-species
     gimmick!
6. **Playdate Mode Compatibility:**
   - Define how buddy dinos react: join in, cheer (`BUDDY_CHEER`), copycat, take
     turns via `PlaydateDirector` arbitration, or respect personal space — and
     never break or overwrite another dino's active state (`stackedRingsCount`,
     held items, thought bubbles).
7. **Safety & Comfort Guardrails:**
   - **All rhythmic 3D/AR/UI oscillations strictly `≤ 1.5 Hz`** (`≤ 9.4 rad/s`,
     safely below the `3–60 Hz` photosensitive flicker band).
   - **Master-limited, species-voiced Web Audio** routed through
     `AudioEngine.getOutputNode()`.
   - **Zero per-frame GC allocations** in `update()` / `sync()` loops.

---

## Stage 2 — 3D Props, Wearables, Shaders & Dino Animations

### A. Static & Interactive 3D Props (`toys.glb`, `wearables.glb`, `nest_upgrades.glb`)
Never ship untextured Three.js `CylinderGeometry` / `OctahedronGeometry` /
`IcosahedronGeometry` placeholders for hero toys, collectibles, or attachments!

- **Build in Headless Blender 5.3** (`blender/scripts/build_toys.py`,
  `build_wearables.py`, or `build_nest_upgrades.py`) using continuous sculpted
  geometry (lathes, Bishop-frame parallel-transport curve lofts, beveled boxes,
  thickened leaves — **never bead-chains of overlapping spheres!**).
- **Bake with `nest_bake_utils.py`:**
  - `bake_shared_pbr_atlas(..., tex_size=1024, orm_size=512, isolate_ao_per_object=True, bake_metallic=True, bake_emission=..., double_sided=False)`
  - `export_ktx2_glb(OUT_GLB, export_objs)` (triangulates n-gons, embeds
    MikkTSpace `TANGENT`s, compresses to `KHR_texture_basisu` KTX2, strips PNG
    fallbacks).
- **Origins & Moving Sub-Parts:**
  - Call `bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)`
    inside `join_objects()` so multi-stage grounded props (`snowman_stage_1..3`)
    share `(0, 0, 0)` origin cleanly.
  - Parent independently animated sub-parts (e.g. `firefly_wing_L`/`R`,
    `xylo_bar_0..5`) under a clean parent empty, pivoting each child at its joint
    root — and mount rivets/details onto moving parts so they never clip static
    frames!
  - For wearables, **measure exact skull/neck surface clearance across ALL 4
    species** in Blender before finalizing socket offsets (avoid floating hats or
    clipping brims!).
- **Visual QA Render:** Always render a Cycles studio preview sheet
  (`render_nest_studio_shot`) and visually inspect every angle with `read_file`
  before wiring into Three.js!

### B. Procedural Volumetric / Floor VFX (Custom Shaders)
For wind columns, glowing hoops, floor ripples, frost patches, or bubbles:
- Use **1-draw-call `InstancedMesh` or single-mesh `THREE.ShaderMaterial`** with
  per-instance `InstancedBufferAttribute` progress/seed attributes (never spawn
  5–10 separate primitive meshes!).
- **NEVER use `MeshPhysicalMaterial` `transmission`** (breaks Quest 3 72–90 FPS
  stereo with an extra full-scene pass).
- Hide `InstancedMesh` when zero instances are active (`visible = anyActive`).

### C. Dino Animations & Facial Morphs
- **Unified 4-Species Morph Contract (`≤ 5` morphs/rig):** All 4 playable dinos
  share `happy_smile`, `blink_crescent`, `puff_cheeks`, and `brow_fierce` (plus
  `wing_fold_drape` on `ptero_mini`). Wire every new gimmick state in
  `DinoActor.update()` to drive matching facial morphs + `lookAtWorldPoint`.
- **Action-Beat Timing Parity:**
  - Never trigger VFX/SFX at `0 ms` if the clip's action beat is later (e.g.
    `sneeze_puff` ACHOO blast is synchronized to **f18 = `0.71 s`** across all 4
    species; `SNOWMAN_SMASH` pops on strike impact, not on touch!).
  - Never hold a non-looping clip in a state longer than the clip duration
    without either making the Blender clip a seamless loop (like `stomp_dance`
    24f / `1.00 s`) or setting `forceLoop` in `DinoActor`!
  - For rapid repeated beats (like `XYLOPHONE_PLAY`), layer a smooth damped
    procedural bone offset triggered by a monotonic nonce (`xylophoneNoteNonce`)
    instead of resetting a full clip to frame 0 every tap!
  - On Blender rigs, vertical 360° spins MUST rotate `root` around local `+Y`
    (since `root` points along world `+Z`), verified via `assets:qa` filmstrips.

---

## Stage 3 — Pure-TS Core Mechanics & Cross-Device Wiring

1. **Pure-TS Simulation First (`src/core/`):**
   - Put all timers, physics, state transitions, unlock predicates, and stimulus
     interfaces in `src/core/` with **zero Three.js, DOM, or WebXR imports**
     (enforced by Oxlint + `tests/guardrails/architectureGuardrails.test.ts` for Godot 4
     portability).
   - Whenever adding fields to `BrainSnapshot`, also add matching defaults to
     `menuShowcaseSnap` in `src/main.ts`.
2. **Bi-Directional Menu & Diegetic Sync:**
   - Wire `src/core/hud/kidMenu.ts` (`getDesireDockSlot`, `getDesireActionTarget`,
     `getPortraitMicroBadge`, `deriveOffscreenCharm`, Little Explorer icon-only
     trays) without shifting fixed button indices.
   - Wire `src/ui/playroomHud.ts`, `src/render/xrUi/quickRing3D.ts`, `src/ui/entryScreen.ts`
     (if unlockable), and `src/ui/stampCardModal.ts` (if tied to milestones/
     keepsakes), clearing `NEW` badges immediately when the player tries the item!
   - Wire `src/render/xrUi/thoughtBubble3D.ts` if a new concrete pictorial icon is
     needed (always prefer concrete objects over abstract sparkles!).

---

## Stage 4 — Runtime Prop Juice, Audio & Secondary Motion

Apply our **4 mandatory tactile juice standards** to every new prop or wearable:

1. **Elastic Spawn Bloom (No 1-Frame Snap-In!):**
   - Import `evaluateBloomScale()` from `src/core/gameplay/nestInteractions.ts` and scale
     every newly spawned prop, effect, stage, or equipped wearable over
     `0.28–0.36 s` (`0 → 1.16 → 0.97 → 1.0`). Stagger multi-prop spawns (`0 /
     0.06 / 0.12 s`) for playful rhythm!
2. **Volume-Preserving Squash-and-Stretch:**
   - On floor bounces, catches, pokes, or stage builds:
     `sy = clamp(1 - squash, 0.65, 1.35)` and `sxz = 1 / Math.sqrt(sy)` — never
     scale X/Y/Z uniformly up together!
3. **World-Axis No-Slip Quaternion Rolling:**
   - Any rolling ball/melon/snowball/cylinder MUST integrate rotation via
     `rollObjectByVelocity()` (`axis = (vz/v, 0, -vx/v)`, `angle = (v*dt)/r`,
     `quat.premultiply(...)`) — never Euler `rotation.x/z += ...`!
4. **Non-Clipping Secondary Motion & Ear-Safe Audio:**
   - For trailing cloth/hat wearables, flex ONLY trailing vertices via
     `installWearableFlexShader()` with continuous phase integration (`≤ 1.2 Hz`)
     so collars/brims never clip the skull or neck.
   - Route 100% of new Web Audio cues through `AudioEngine.getOutputNode()`,
     reuse `this.noiseBuffer` (zero per-tap buffer allocation), pitch-scale
     vocalizations with `this.voicePitch`, and pair continuous actions (rubbing,
     wand waving, rolling) with continuous modulated audio shimmer!

---

## Stage 5 — Verification, Live QA & Mandatory Docs

A gimmick is **NOT done** until every item below passes:

1. **Asset & Guardrail Tests (`tests/guardrails/assetContracts.test.ts` & `tests/guardrails/architectureGuardrails.test.ts`):**
   - Add any new `.glb` node names to the contract tests (enforcing KTX2,
     `TEXCOORD_0`, `TANGENT`, zero `transmission`, tri & byte budgets).
   - Add pure-TS Vitest unit tests covering happy path, species twists, Bonding
     v3 pillar/satiation, Desire targeting, blocked `target_unreachable`
     recovery, and Playdate interaction!
2. **Automated Quality Gates (Zero Warnings, Zero Errors):**
   - `ruff check blender/scripts .agents/skills/studio-3d-asset-workflow/scripts`
   - `oxfmt --check src tests`
   - `oxlint --deny-warnings src tests`
   - `vitest run`
   - `tsc --noEmit` & `vite build`
3. **Visual & Live Browser QA:**
   - Visually inspect Blender studio preview sheets (and `assets:qa` filmstrips
     if dino animations changed).
   - Run live browser QA against HTTP dev server (`?winter=1` if seasonal, plus
     `?tabletUi=1&littleExplorer=1` for pre-reader parity) and confirm **0
     console / WebGL / GLSL / network errors** plus clean visual inspection of a
     host-verified screenshot.
4. **Documentation-as-Part-of-Done (`AGENTS.md` §4):**
   - Update in the **same commit**: `docs/HOW_TO_PLAY.md`,
     `docs/INTERACTIONS.md`, `docs/CONTROLS.md` (CI-checked for Desktop keys!),
     `docs/ASSET_PIPELINE.md` (if `.glb` changed), `docs/ROADMAP.md`,
     `README.md` (if major highlight), and `docs/LEARNINGS.md` (if any new
     pitfall was uncovered).
