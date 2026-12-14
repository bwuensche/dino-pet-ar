---
name: dino-animation-craft
description: Studio-grade 24fps Pixar/Nintendo character animation craft, per-species armature recipes (rex_baby, ptero_mini, trike_baby, brachio_baby), automated build & 60 FPS Three.js QA guardrails, DinoActor runtime overlay rules, and mandatory visual filmstrip review for creating or polishing dinosaur animations in AR Dino Pet. Use whenever authoring new NLA clips, upgrading existing animations, fixing animation seams/hovering/clipping, or reviewing animation filmstrips.
---

# Dino Animation Craft & QA Workflow

Authoritative playbook for creating joyful, silky-smooth, anatomically clean dinosaur animations across all playable species (`rex_baby`, `ptero_mini`, `trike_baby`, `brachio_baby`) in Blender 5.3 for Three.js WebXR (Meta Quest 3, Android/iOS AR, Desktop) and Godot 4 OpenXR.

> **Living Skill Rule:** Automate mechanical lessons first (in `blender/scripts/anim_ground_lock.py`, `tests/guardrails/animationQuality.test.ts`, or `qa_inspect_glb.py`) and record only concise 1-line rules or rig-specific recipes here. Never bloat this file with long narratives.

---

## 1. Per-Species Rig & Anatomy Cheat Sheet

All armatures face `-Y` in Blender (`+Z` in glTF), sit flush at `Z = 0.0`, and export 24fps slotted NLA strips via `_build_clip(..., is_loop=..., mesh_obj=mesh_obj, morph_keys=...)`.

| Species | Armature & Bones | Grounded `hips` `loc.z` Envelope | Key Anatomical Guardrails & Expressive Strengths |
| :--- | :--- | :--- | :--- |
| **`rex_baby`** (`rex_animations.py`) | 27 bones (`hips → spine → chest → neck → head → jaw`, `eyelid_L/R`, `arm/forearm_L/R`, `tail_01..03`, `thigh/shin/foot_L/R`) | Standing poses: `0.000..+0.004 m`; bouncy hips/hops: `+0.020..+0.048 m` | **Puffed-chest camera gaze:** `hips + spine + chest` negative `rotX` sums fast — counter-pitch `neck`/`head` (`+4..+9°`) on proud poses so Rex looks *at* the player instead of the ceiling. Tiny arms shine at `-60..-72°` flexes; `eyelid_L` is the camera-facing eye in 3/4 QA views. |
| **`ptero_mini`** (`ptero_animations.py`) | 30 bones (+ `wing_upper/forearm/hand/tip_L/R`, 5 morphs incl. `wing_fold_drape`) | Grounded folded-wing poses: `0.000..+0.006 m`; hover/flight: `+0.020..+0.036 m` | **Zero arm-through-membrane clipping:** Use `_folded_wings(fold, droop=...)` for ground clips and `_wings_sym(...)` for flight/hover clips. Never transition directly between folded (`0.96`) and wide-spread (`0.0`) without an intermediate unfurl/tuck keyframe! In horizontal flight (`hips rotX >= +50°`), keep `upper_flap < 0` (`-12..-18°`) with moderate `upper_sweep`/`hand_sweep` (`<= 34°`) for sleek swept-back falcon dives (large `+sweep` with `+flap` tilts wings vertically like shark fins). `wing_fold_drape` morph is locked live in `DinoActor` to wrist-fold angle (`68°..110°`). |
| **`trike_baby`** (`trike_animations.py`) | 29 bones (quadruped `front_upper/lower/foot_L/R` + `thigh/shin/foot_L/R`, scalloped frill on `head`) | Standing 3- or 4-leg poses: `0.000..+0.004 m` (`hips rotX >= -3°`); bouncy prances: `+0.018..+0.022 m` | **Scalloped-frill clearance cap:** Keep cumulative backward pitch (`hips + spine + chest + neck + head` negative `rotX`) gentle (`>= -18°` on standing/cheer poses) so the wide scalloped frill never creases into the neck/shoulders. For 3-leg salutes/waves, keep `hips loc.z <= 0.004` and lift ONLY `front_upper_R`/`front_lower_R`. Tilt nose horn sideways (`rotY`/`rotZ`) during affectionate nuzzles! |
| **`brachio_baby`** (`brachio_animations.py`) | 31 bones (quadruped + 3-segment `neck → neck_02 → neck_03 → head`) | Standing 3- or 4-leg poses: `0.000..+0.004 m`; joyous stomps/cheers: `+0.012..+0.016 m` | **Graceful S-curve neck waves:** Distribute pitch/yaw/roll progressively across `neck`, `neck_02`, `neck_03`, `head` (never bend one joint sharply!). On forward bows (`buddy_boop`), keep total forward neck sum `<= 38°` so the head reaches buddy snout height cleanly without over-extending. For dainty curtsy/wave poses, keep 3 standing feet planted (`hips loc.z <= 0.003`). |

### Shared Sign & Morph Conventions
- **Jaw:** `+rotX` opens lower jaw downward (`+12..+38°`).
- **Eyelids:** `+rotX` closes upper eyelids cleanly downward (`rex/trike/brachio: +78..+88°`, `ptero: +66..+68°`).
- **Core Morphs (all 4 species):** `happy_smile`, `blink_crescent`, `puff_cheeks`, `brow_fierce` (+ `wing_fold_drape` on `ptero_mini`).
- **Single-Eye Wink Purity:** Close **`eyelid_L`** (visible head-on *and* in 3/4 QA view) while keeping `eyelid_R = (0, 0, 0)` AND **`blink_crescent = 0.0`** during the wink hold — bilateral `blink_crescent` squints the open eye and blurs the wink!

---

## 2. Pixar/Nintendo Joyful Motion Craft (24 FPS)

Every clip should read clearly in silhouette at `0.5–2.0 m` AR distance and feel alive, warm, and bouncy:
1. **3-Beat Emotional Arc (One-Shots, `36–48f` / `1.5–2.0 s`):**
   - **Anticipation (`15–20%`):** Clear opposite coil/lean-back/perk so the viewer anticipates what's coming.
   - **Peak Action + Living Hold (`45–55%`):** Never freeze static! Layer subtle breathing (`±1–2°`), tail wag sway, or double-giggle rhythm inside holds.
   - **Elastic Recoil & Damped Settle (`25–35%`):** Overshoot gently past neutral or pop with a joyful micro-hop before returning cleanly to exact neutral at `frame_end`.
2. **Seamless Loops (`24–40f` / `1.0–1.67 s`):**
   - **Every animated bone** (especially secondary `tail_02`, `tail_03`, `neck_02`, `neck_03`, `forearm_L/R`) **MUST be keyed identically on `frame 1` AND `frame_end`** (enforced automatically in `anim_ground_lock.py`!).
   - Alternate left/right accents symmetrically (`f1` neutral/plant → `f7` left apex → `f14` mid-cushion → `f21` right apex → `f28` match `f1`).
3. **AR Comfort Frequency Cap:** Keep repetitive rhythmic shakes/wags/bounces strictly **`<= 1.45 Hz`** (and calm lullabies `<= 0.5 Hz`).
4. **Full-Spin Clips (`360°`):** Rotate upright around `root` `+Y` (`0° → 360°`) and register in `SmoothClipBlender`'s spin-freeze list so mid-spin interrupts never trigger a `180°` SLERP hemisphere flip.

---

## 3. Runtime & `DinoActor` Integration Contract

Whenever adding a new clip to the 4 species:
1. **`src/core/brain/petBrain.ts` & `src/core/brain/types.ts`:**
   - Add clip name to `DinoClipName` (in `src/core/brain/types.ts`).
   - Match one-shot state durations to `clipDuration + 0.02..0.05 s` (e.g., `44f = 1.833 s` → `1.86–1.88 s`; `48f = 2.00 s` → `2.02 s`) so the dino never freezes on a clamped last frame!
   - Aim mutual buddy `lookAtWorldPoint` at partner's true species head height: `partnerY + getSpeciesConfig(partnerId).baseHeightMeters * 0.72`.
2. **`src/render/dino/dinoActor.ts` & `src/core/brain/facialMorphSolver.ts`:**
   - Add every `is_loop=True` clip to `LOOPING_CLIPS` in `src/render/dino/dinoActor.ts` (cross-checked automatically by CI!).
   - Add any clip with authored single-eye winks or delicate closed-eye → wide-eye arcs (`photo_pose`, `buddy_boop`, `startle_giggle`, etc.) to `AMBIENT_BLINK_SUPPRESSED_CLIPS` in `src/core/brain/facialMorphSolver.ts` so random `naturalBlink` never spoils the authored eye beat.
   - Damp additive `lookAt` (`~0.42×`) on signature camera-facing poses (`photo_pose`) so authored tilts/winks shine cleanly.
3. **Guardrails & Docs (`AGENTS.md` Section 4):**
   - Add new standard clips to `STANDARD_*_CLIPS` in `tests/guardrails/assetContracts.test.ts` and `REQUIRED_CLIPS` in all 4 `*_animations.py` scripts.
   - Update `docs/ASSET_PIPELINE.md`, `docs/SPECIES.md`, `docs/INTERACTIONS.md`, `AGENTS.md`, `README.md`, and `docs/LEARNINGS.md` (if any new gotcha emerged).

---

## 4. Automated Guardrails + Mandatory Visual Review Loop

Never ship an animation without passing **both** automated checks and eye-inspection of rendered filmstrips:

### Step A — Automated Checks (Enforced Automatically)
- **Build-Time (`blender/scripts/anim_ground_lock.py`):**
  1. `validate_clip_contract()`: verifies loop-boundary completeness (`f1 == frame_end` on every animated bone for `is_loop=True`) and single-eye wink purity (`blink_crescent <= 0.05` when `|eyelid_L - eyelid_R| > 35°`).
  2. `enforce_clip_ground_contact()`: analytical knee-bend/ankle-leveling + subframe-safe `hips` clamp keeping `min_z >= 0.0 m`.
- **Runtime 60 FPS & Contract CI (`tests/guardrails/animationQuality.test.ts` & `tests/guardrails/assetContracts.test.ts`):**
  1. Zero bone-rotation jumps `>= 25°/frame`, position jumps `>= 4 cm/frame`, or loop-seam jumps `>= 18°`.
  2. Smooth `SmoothClipBlender` crossfades & rapid mid-blend interrupts (`sum(weights) === 1.0`, zero `PropertyMixer` T-pose snaps).
  3. 60 FPS GPU-equivalent skinned floor contact (`>= -2.5 mm` single-clip, `>= -9.0 mm` crossfade).
  4. **Grounded standing-pose hover guard:** tagged standing poses (`idle`, `wave_hello`, `photo_pose` on ground dinos, etc.) stay grounded (`minY <= 14 mm`) instead of accidentally floating.
  5. **Wink purity & `DinoActor` parity:** asymmetric single-eye wink clips must suppress `blink_crescent` during the wink and appear in `AMBIENT_BLINK_SUPPRESSED_CLIPS`; Python `is_loop=True` clips must match `LOOPING_CLIPS` 1:1.
  6. **Triceratops frill-pitch clearance:** checks `trike_baby` non-rearing clips stay within safe backward head-to-chest pitch bounds.

### Step B — Mandatory Visual Filmstrip & Video Critique (Animation Review Studio)
Render targeted dual-view (`3/4 + Side`) review videos, dual-row filmstrips, and updated QA telemetry into the gitignored `animation-review/` studio for every new or edited clip:
```bash
# Fast targeted regeneration with Before/After diff preserved in .prev/:
pnpm run anim:review:clip -- --species <species_id> --clips <clip_a>,<clip_b> --keep-prev

# Full incremental update across all 4 species (only re-renders changed clips):
pnpm run anim:review:changed

# CPU-only sandbox fast filmstrip pass (skips MP4 encoding when Metal GPU is unavailable):
pnpm run anim:review:clip -- --species <species_id> --clips <clip_a>,<clip_b> --strips-only
```
Inspect **`animation-review/manifest.json`** (for `needsAttention`, `minMeshZMm`, `maxFrameRotDeg`, `loopRotDeltaDeg`, `wingMembraneHit`) and **every** generated `animation-review/<species_id>/<clip>_strip.png` (or `<clip>.mp4`) with `read_file` — and open **`animation-review/index.html`** or **`/?animReview=<species_id>:<clip>`** to inspect in live Three.js (`DinoActor` + `SmoothClipBlender` + wearables). Check:
1. **Grounded Contact:** Standing/planted feet sit solidly on the grid in BOTH `3/4` and `SIDE` panels (no unintended floating gap, no sunken toes).
2. **Silhouette & Framing:** Pose reads clearly in 3/4 view; head/snout isn't awkwardly cropped or aimed at the ceiling.
3. **Clean Anatomy:** Zero Trike frill-into-neck pinch, zero Ptero wing-arm membrane poke-through, smooth Brachio 3-segment neck curve.
4. **Joy & Expressiveness:** Eyes, jaw, cheeks, and tail tell a warm, charming story that makes kids smile!
