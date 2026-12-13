---
name: new-dino-species
description: >-
  End-to-end interactive design interview, visual concept proposal generator,
  3D Blender production, full-stack TypeScript implementation, and mandatory
  documentation workflow for adding a new dinosaur species to AR Dino Pet.
  Use whenever the user wants to design, brainstorm, propose visuals for, or
  implement a new playable dinosaur species.
---

# New Dinosaur Species — Design Interview & End-to-End Implementation

A repeatable, collaborative workflow for designing and shipping a new playable
dinosaur species in **AR Dino Pet** across **Meta Quest 3**, **Android/iOS AR**,
**Photo Playroom**, and **Desktop Preview** — with visual design proposals during
the interview, zero missed codebase touchpoints, and complete documentation.

> **Mandatory Startup:** Before asking your first question, read
> [`docs/LEARNINGS.md`](../../../docs/LEARNINGS.md),
> [`docs/SPECIES.md`](../../../docs/SPECIES.md), and
> [`src/core/domain/species.ts`](../../../src/core/domain/species.ts) so every recommendation
> complements the existing roster and respects all Quest 3 / Three.js / Blender
> guardrails.

---

## Workflow Overview

```text
Phase 0: Context Sync (existing roster, keys, guardrails)
   ↓
Phase 1: 7-Round Design Interview (1 round at a time + Visual Proposal Images!)
   ├── Round 1: Species Identity, Roster Niche & Art Style
   ├── Round 2: Visual Design Proposals [🖼 image-generator 3-Variant Sheet]
   ├── Round 3: Real-World AR Scale (Lv 1–8), Locomotion & Room Spatial Fit
   ├── Round 4: Signature AR Gimmicks, Treats/Props & Shared-System Reactions
   ├── Round 5: Rig Anatomy, Touch Zones, Animations (25 + Specials) & Voice
   ├── Round 6: Clothes / Wearables (3 Slots) & Bonding v3 Level Unlocks (Lv 1–8)
   └── Round 7: Final Turnaround & Portrait [🖼 image-generator] + Spec Lock
   ↓  (WAIT for explicit user approval on the Species Design Brief!)
Phase 2: 3D Asset & Animation Pipeline (studio-3d-asset-workflow + assets:qa)
   ↓
Phase 3: Full-Stack TypeScript Implementation (core, render, audio, UI, tests)
   ↓
Phase 4: Automated Checks, Live Visual QA & Mandatory Documentation Updates
```

---

## Phase 0 — Context Sync (Silent Prep)

Before interviewing the user, inspect the current repo state so you never ask
questions the codebase already answers:
1. Read `src/core/domain/species.ts` to list every currently shipped species, palette,
   art style, locomotion mode, and voice pitch.
2. Check `docs/CONTROLS.md` (Section 4) for already-claimed Desktop keyboard
   shortcuts so any proposed species shortcuts use free keys.
3. Read [references/interview-guide.md](./references/interview-guide.md) for the
   full design checklist, existing roster niche map, and `image-generator` prompt
   templates.

---

## Phase 1 — Interactive Design Interview (With Visual Proposals)

### Interview Ground Rules
- **One focused round at a time:** Ask **1–2 tightly related decisions per turn**
  using `ask_question` (or a concise prompt when open-ended). Never dump 20
  questions in one wall of text.
- **Lead with a concrete recommendation:** For every decision, recommend an
  option that creates clear contrast against existing species (`rex_baby`,
  `ptero_mini`, `trike_baby`, etc.) and explain *why* in one line.
- **Show real visual proposals:** Use `image-generator` at **Round 2** (3
  distinct visual design proposals) and **Round 7** (locked orthographic
  turnaround + square portrait). Copy generated images into the conversation's
  `<Artifact Directory Path>` and embed them in a user-facing markdown artifact
  using `![caption](/absolute/path)` (or a ````carousel` comparing variants) so
  the user can visually inspect and remix before anything is built.
- **Do not write code or Blender scripts until Round 7 is explicitly approved.**

### The 7 Interview Rounds

1. **Round 1 — Species Concept, Roster Niche & Art Style**
   - Pick the dinosaur species (or offer 3–4 curated candidates that fill gaps
     in the current roster: e.g. Armored Tail-Swinger *Ankylosaurus*, Plate-Back
     *Stegosaurus*, Tall Gentle *Brachiosaurus*, Musical Crest *Parasaurolophus*,
     Swimming/Puddle-Splasher *Spinosaurus*).
   - Lock **Art Style** (`Stylized Pixar`, `Cozy Semi-Realistic`, or
     `Photorealistic`), **Skin & Lighting Tier** (*Classic Stylized Clay* vs.
     *Realistic Multi-Scale Hide & Biological SSS Lighting* — see
     [`realistic-dino-skin-lighting`](../realistic-dino-skin-lighting/SKILL.md)),
     **Body Plan / Locomotion** (`ground` biped/quadruped, `flying`, or tall
     neck), and **Personality Archetype**.
2. **Round 2 — Visual Design Proposals (Images!)**
   - Invoke `image-generator` to create a **3-variant design proposal sheet**
     (3 distinct color palettes, pattern motifs, eye/proportion treatments, and
     signature silhouette accents on a clean neutral studio backdrop).
   - Optionally generate a second sheet if the user wants to compare two very
     different art styles or silhouettes.
   - Present the proposal images in a clean **Design Proposals Artifact** (with
     `UserFacing: true`, `RequestFeedback: false`) alongside concise notes on
     each variant, then ask the user which variant to pick or how to blend them
     (e.g., *"Variant B's silhouette + Variant A's teal/gold palette + bigger
     eyes"*).
   - Iterate with `image-generator` if the user wants a remix before moving on.
3. **Round 3 — Real-World AR Scale (Lv 1–8), Speeds & Spatial Fit**
   - Lock real-world base height / length / wingspan in meters (`1 unit = 1 m`)
     and the **Lv 1 → Lv 8** scale curve (`scaleByBondLevel`).
   - Decide spatial interactions:
     - Can it hop onto **couches & coffee tables** (`HopSurface` `0.16–0.82 m`)?
     - Can it duck underneath tables for **Under-Table Hideout & Peek-a-Boo**?
       *(Note: Lv 8 height should stay ≤ ~48 cm or use a low hide crouch!)*
     - Does it fly, roost on high shelves (`0.72–2.28 m`), or cling to walls?
   - Lock walk/run/(flight) speeds, egg tint color, and 5 cute **nickname
     presets**.
4. **Round 4 — Signature AR Gimmicks, Props & Shared-System Comedy**
   - Design **2–4 exclusive AR gimmicks** that feel distinct in **Quest 3 bare
     hands**, **Android/iOS Touch HUD**, **Photo Playroom**, and **Desktop
     Preview** (avoid cloning existing T-Rex/Ptero/Trike mechanics!).
   - Pick its **Signature Favorite Treat** (used in Feeding, Thought Bubbles,
     and Playdate **Picnic Snack Scatter**) and any **Signature Interactive
     Prop/Toy** (new node in `toys.glb` or zero-GC procedural Three.js pool).
   - Design its reactions inside every **shared gameplay system**:
     - **Floating Soap Bubbles:** Reach height + pop gesture/animation.
     - **Winter Snowball Fight (Dec–Feb):** Signature snowball comedy + optional
       attached snow prop (like T-Rex snout puff / Trike horn kebab).
     - **Multi-Dino Playdate Mode:** Signature chemistry with existing dinos
       (pair event, cheer/parade role, gather-pose slot, thought bubble icons).
   - Confirm exact **controls mapping** across Quest 3 Quick Ring / bare-hand
     gestures, Tablet/iOS dock + Fun Drawer, and Desktop shortcuts (free keys).
5. **Round 5 — Rig Anatomy, Custom Touch Zones, Animations & Voice**
   - Confirm the bone hierarchy (`≤ 32` bones total, `≤ 20,000` tris) including
     all mandatory nodes (`head`, `neck`, `jaw`, `spine`, `foot_L`, `foot_R`,
     `socket_mouth`, `socket_hat`, `socket_neck`) plus special anatomy chains
     (e.g., articulated tail club, dorsal plates, crest, multi-segment neck).
   - Pick **1–2 species-specific Grooming / Touch Zones** (in addition to
     standard `head`, `chin`, `belly`) and what adorable reaction they trigger.
   - Review how the **25 Standard NLA Clips** express this species' personality,
     and lock **2–5 Species-Exclusive NLA Clips** (e.g., gimmick prep/action,
     custom grooming, unique locomotion) + **3–5 Morph Targets**.
   - Lock **Audio & Voice Personality**: `voicePitchMultiplier`, vocal timbre
     (chirp / rumble / musical horn / trill), gimmick SFX, and **Lv 6
     Sing-Along** chorus voice part.
6. **Round 6 — Wearables, Clothes & Bonding v3 Level Unlocks (Lv 1–8)**
   - **Existing 9 Wearables Calibration (`hat` + `neck` + `face`):** Decide how
     all 9 existing wearables fit this species' skull, horns/crest/plates, neck
     thickness, and eye bridge (`socket_hat`, `socket_neck`, `face_slot_offset`),
     plus headroom clearance.
   - **New Clothes / Wearables (Optional):** Ask if the user wants **0, 1, or 2
     brand-new wearables** added to `wearables.glb` (for all species or themed
     around the new dino!) — specifying slot (`hat` | `neck` | `face`), unlock
     level (`Lv 1–8`), and any procedural animation (sway/billow).
   - **Bonding v3 Progression (Lv 1–8):**
     - Review/customize the **8 First-Moment Milestone hints**
       (`BOND_MILESTONES.hintBySpecies` for Lv 1–8) to spotlight this dino's
       signature moments.
     - Decide whether to add any **new Trick/Emote** or keep the shared 8-trick
       catalog (note: any new trick needs a clip on **all** species or a
       procedural/species-gated animation!).
     - Pick the **Lv 7 Welcome-Home Gift Bringer** item & **24 Cozy Nest
       Keepsakes** (`SPECIES_KEEPSAKES` — emoji, name, color) so keepsake unlocks
       extend smoothly past `MAX_BOND_LEVEL` (Lv 8 / `7,500 BP`).
7. **Round 7 — Orthographic Turnaround, Portrait & Spec Lock (Images!)**
   - Invoke `image-generator` to generate:
     1. Clean **orthographic 3-view turnaround sheet** (`Front / Side / Back /
        3/4`) saved to `assets/concept/<species_id>_turnaround.png` (and copied
        to the artifact directory for display).
     2. Square **UI portrait** saved to
        `public/assets/portraits/<species_id>.png` (transparent or species-tinted
        card portrait matching existing portraits).
   - Write a complete **`species_design_brief.md` artifact** (`UserFacing: true`,
     `RequestFeedback: true`) containing:
     - Embedded final turnaround + portrait images
     - Locked tables for Identity, Scale Curve (Lv 1–8), Gimmicks & Shared
       Reactions, Controls Matrix, Rig & Clip List, Wearable Fit / New Clothes,
       and Bonding v3 Milestones & Keepsakes.
   - **Stop and wait for explicit user approval** ("Proceed" or edits) before
     entering Phase 2!

---

## Phase 2 — 3D Asset & Animation Production

Once the Species Design Brief is approved:
1. **Read and strictly follow**
   [`.agents/skills/studio-3d-asset-workflow/SKILL.md`](../studio-3d-asset-workflow/SKILL.md)
   (all 7 quality-gated stages). If the user selected the **Realistic Multi-Scale
   Skin & Biological Lighting** option, also follow
   [`.agents/skills/realistic-dino-skin-lighting/SKILL.md`](../realistic-dino-skin-lighting/SKILL.md)
   and register a `BIOLOGICAL_SKIN_PROFILES` entry in `src/render/dino/speciesRenderProfiles.ts` (re-exported by `src/render/dino/dinoActor.ts`).
2. Create `blender/scripts/<species_id>_animations.py` (or reuse/adapt an
   existing rig helper if bipedal) and `blender/scripts/build_<species_id>.py`
   exporting `public/assets/models/<species_id>.glb`:
   - Enforce `≤ 20,000` tris, `≤ 32` bones, `≤ 4` influences/vertex, feet at
     `Z = 0`, facing `-Y`, `align_up=(0, 0, -1)` on `-Y` axial/`jaw`/`eyelid`
     bones, concentric eyelids, 8-bit sRGB vs float linear rules, exploded AO,
     all **25 standard clips + approved species-exclusive clips**, and `3–5`
     morph targets.
3. If the brief includes new toys/props or new wearables:
   - Update `blender/scripts/build_toys.py` → regenerate `toys.glb` (`pnpm run assets:toys`).
   - Update `blender/scripts/build_wearables.py` → regenerate `wearables.glb` (`pnpm run assets:wearables`).
4. Add `"assets:<species_id>"` to `package.json` and append it to `"assets:all"`.
5. Run the automated headless QA harness and **visually inspect every contact
   sheet**:
   ```bash
   pnpm run assets:qa -- public/assets/models/<species_id>.glb \
     --wearables public/assets/models/wearables.glb \
     --toys public/assets/models/toys.glb
   ```
   Fix any hard failures or visual defects before moving to Phase 3.

---

## Phase 3 — Full-Stack TypeScript Implementation

Read [references/implementation-checklist.md](./references/implementation-checklist.md)
and wire every layer cleanly while preserving **`src/core/` 100% pure TypeScript**
(zero Three.js / DOM / WebXR imports) and **zero per-frame allocations** in
render loops:

1. **Pure Core (`src/core/`):**
   - `domain/species.ts` (`SpeciesId`, `ALL_SPECIES_IDS`, `SPECIES_REGISTRY`)
   - `domain/petState.ts` (nickname presets, thought bubble mood/desire mappings,
     new wearables/tricks if approved)
   - `domain/bondingV3.ts` (`BOND_MILESTONES.hintBySpecies`, `SPECIES_KEEPSAKES` 24
     entries, milestone unlock rules)
   - `brain/petBrain.ts` & `brain/*` (headroom calibration, new gimmick states/events, grooming,
     Lv 7 Welcome-Home gift item, bubble & snowball handlers)
   - `sims/bubbleSim.ts`, `sims/snowballSim.ts`, `gameplay/playdateDirector.ts` (species-specific
     reactions, picnic favorite treat, gather-pose slot, pair chemistry)
   - `persistence/saveStore.ts` (verify lossless migration adds the new species profile
     automatically to existing v3 saves!)
2. **Rendering & Audio (`src/render/`):**
   - `dino/speciesRenderProfiles.ts`, `dino/wearableMount.ts`, `dino/dinoActor.ts` (hat/neck/face wearable anchor scales & offsets, custom
     touch zones, procedural overlays, optional winter snow prop, looping clip
     set)
   - `toys/toyManager.ts` / `toys/snowballRenderer.ts` (new props/pools if approved, Picnic
     Scatter slot)
   - `xrUi/thoughtBubble3D.ts` (new pre-baked pictorial icons if new treat/toy added)
   - `audio/audioEngine.ts` & `audio/*Cues.ts` (species voice routing & custom gimmick/grooming SFX)
3. **UI, Input & Orchestration (`src/ui/`, `src/xr/`, `src/app/`, `src/main.ts`, `src/style.css`):**
   - `src/ui/entryScreen.ts` & `src/style.css` (species card, backdrop theme, portrait,
     showcase framing)
   - `src/render/xrUi/quickRing3D.ts` & `src/xr/inputAdapter.ts` (Quest 3 species-aware Quick Ring slots
     & bare-hand gesture triggers)
   - `src/ui/playroomHud.ts`, `src/ui/stampCardModal.ts`, `src/ui/offscreenBubbleHud.ts`,
     `src/render/xrUi/offscreenBubble3D.ts` (emoji/short label, dock tools, Fun Drawer section,
     species switcher)
   - `src/app/` & `src/main.ts` (Desktop HUD buttons, keyboard shortcuts in `src/core/input/desktopShortcuts.ts`, tool routing, Playdate
     wiring, particle bursts, audio calls)
4. **Tests (`tests/`):**
   - Update `tests/guardrails/assetContracts.test.ts` (required species-exclusive clips
     and any new `toys.glb` / `wearables.glb` nodes)
   - Add unit tests in `tests/unit/domain/petCore.test.ts`, `tests/unit/domain/bondingV3.test.ts`,
     `tests/unit/domain/playdateDirector.test.ts`, `tests/unit/sims/bubbleSim.test.ts`,
     `tests/unit/sims/snowballSim.test.ts`, and `tests/unit/platform/playerProfiles.test.ts`.

---

## Phase 4 — Verification, Live Visual QA & Mandatory Documentation

Read [references/documentation-and-qa.md](./references/documentation-and-qa.md)
and complete **every** verification and documentation gate before declaring done:

1. **Mandatory Documentation Updates (Same Commit/PR):**
   Update **all** required docs (CI enforces species coverage and Desktop keys!):
   - `docs/SPECIES.md`
   - `docs/HOW_TO_PLAY.md`
   - `docs/INTERACTIONS.md`
   - `docs/CONTROLS.md`
   - `docs/ASSET_PIPELINE.md`
   - `docs/ROADMAP.md`
   - `docs/ARCHITECTURE.md` (if state count / modules / schema changed)
   - `docs/DESIGN.md` (if roster overview changed)
   - `README.md`
   - `AGENTS.md`
   - `docs/LEARNINGS.md` (log any newly discovered Blender, Three.js, XR, or UX
     gotcha immediately!)
2. **Automated Quality Gates:**
   ```bash
   pnpm run lint:py
   pnpm run check
   ```
   *(Runs Oxlint + `src/core/` purity check, `oxfmt`, all Vitest tests including
   `.glb` asset & doc-freshness guardrails, and `tsc --noEmit && vite build`.)*
3. **Live Visual Browser QA:**
   Verify in Desktop Preview (`pnpm run dev:http`) across:
   - Default Desktop view (Entry Screen showcase → Hatch → all gimmicks →
     Playdate Mode)
   - `?tabletUi=1` (Tablet/iOS HUD switcher, Fun Drawer, Stamp Card, off-screen
     bubbles)
   - `?bondLevel=8` (all 9+ wearables across `hat` + `neck` + `face` slots,
     Sing-Along, Xylophone, Sparkle Trail)
   - `?winter=1` (Santa Hat fit + Winter Snowball reaction)

---

## Reference Library

- **Interview Rounds, Roster Niche Map & Image Prompt Recipes:**
  [references/interview-guide.md](./references/interview-guide.md)
- **File-by-File Codebase Wiring Checklist:**
  [references/implementation-checklist.md](./references/implementation-checklist.md)
- **Mandatory Documentation Matrix & QA Verification Gates:**
  [references/documentation-and-qa.md](./references/documentation-and-qa.md)
- **7-Stage Headless Blender 5.2 Pipeline:**
  [studio-3d-asset-workflow/SKILL.md](../studio-3d-asset-workflow/SKILL.md)
