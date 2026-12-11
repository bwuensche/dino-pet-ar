# Gimmick Craft Recipes & The 12 Pitfalls to Never Repeat

Battle-tested rules from our 31-gimmick audit and Phases 1–4 overhaul. Check
every new gimmick against this list before marking it done!

---

## 1. Kid Safety, UX & Feedback Pitfalls

### Pitfall 1 — Photosensitive Flicker / Fast Oscillations (`> 1.5 Hz`)
- **What went wrong:** Firefly roll (`3.82 Hz`), Santa Hat sway (`2.55 Hz`),
  Superhero Cape billow (`2.23 Hz`), and Quest 3 Spar Shield Ring (`1.91 Hz`)
  drifted into or near the `3–60 Hz` photosensitive hazard band.
- **Proven Recipe:** Keep **every** 3D/AR/UI sinusoidal frequency strictly
  `≤ 1.5 Hz` (`ω ≤ 9.4 rad/s`, ideally `≤ 1.2 Hz` / `ω ≤ 7.5 rad/s`). When a
  frequency changes dynamically (idle vs. racing), **integrate phase**
  (`phase += dt * freq`) instead of computing `sin(clock * freq)` so motion never
  snaps discontinuously!

### Pitfall 2 — Digits & English Leaking into Little Explorer (3–6) Toasts
- **What went wrong:** Toasts with `'1/3'`, `'2/3'`, or missing `iconText`
  stripped digits into broken `'/'` banners or showed English paragraphs to
  pre-readers.
- **Proven Recipe:** Every toast passes `opts.iconText` made strictly of
  concrete emojis (e.g. `'❄️ ⛄'`, `'🍉 🎳 ✨'`, `'🌸 🦕'`), zero ASCII letters,
  and zero digits. Keep Trainer (7+) copy to `≤ 6–8` crisp words.

### Pitfall 3 — Unreachable / Wrong-Species / Locked Desire Bubbles
- **What went wrong:** Dinos popped Desire Bubbles for tricks or toys locked at
  higher Bond Levels or belonging to another species, leaving kids confused.
- **Proven Recipe:** Gate every Desire target in `getDesireActionTarget()` by
  **both** `speciesId` and `bondLevel`, and route every blocked spatial action
  to `target_unreachable` (`?` Thought Bubble + `playConfusedQuestion()`).

### Pitfall 4 — Silent Continuous Interactions & Unclear Invites
- **What went wrong:** Wave-wand bubbles, petting progress, and High-Five waits
  lacked live audio/visual cues; Xylophone `NEW` badges never cleared on use.
- **Proven Recipe:** Pair continuous gestures with gentle live shimmer audio
  (`playBubbleWandShimmer`, petting `boutProgress01` chime rise), add a diegetic
  3D invite ring when waiting for player input (`awaitingHighFive` paw glow),
  and clear `NEW` unlock badges on first activation.

---

## 2. Animation & Morph Pitfalls

### Pitfall 5 — Action-Beat Desync & Frozen Non-Looping Clips
- **What went wrong:** `SNEEZING` fired particles at `0 ms` while the ACHOO head
  jerk happened at `0.71 s`; `SNOWMAN_SMASH` exploded on touch before the smash
  clip; `trick_serenade`, `BUDDY_CHEER`, `BUDDY_GATHER_POSE`, and `UNDER_PEEK`
  froze like statues after `1.3 s` when their clips ended; `XYLOPHONE_PLAY`
  hard-snapped clips to frame 0 every `380 ms`.
- **Proven Recipe:**
  1. Synchronize VFX/SFX emission timers to the **exact Blender keyframe**
     (e.g. `sneeze_puff` blast at f18 = `0.71 s`, `puff_cheeks` gated strictly to
     `sneezeInhaling` so cheeks deflate on ACHOO!).
  2. Either author a seamless looping clip (`stomp_dance` 24f = `1.00 s` with
     identical start/end pose) or pass `forceLoop = true` in `DinoActor` when a
     state lasts longer than its clip.
  3. For rapid repeated hits (Xylophone, tapping), drive a **damped procedural
     bone overlay** from a monotonic nonce (`xylophoneNoteNonce`) over a calm
     looping base clip instead of restarting `clipNonce`.

### Pitfall 6 — Wrong Yaw Spin Axis & Incomplete Morph / `lookAt` Coverage
- **What went wrong:** `trick_spin` rotated `root` around local `Z` instead of
  vertical local `+Y` (rolling dinos sideways!); Brachio's 3-segment neck only
  rotated base `neck` during `lookAt`; `TRICK` suppressed `lookAt` during Buddy
  High-Five; only 7 `BrainState`s drove facial morphs.
- **Proven Recipe:**
  - Rotate `root` around local **`+Y`** for vertical 360° spins; verify with
    `assets:qa` filmstrips.
  - Maintain all **4 core facial morphs** (`happy_smile`, `blink_crescent`,
    `puff_cheeks`, `brow_fierce`) on all 4 species and map every new gimmick
    state in `DinoActor.update()`.
  - Distribute `lookAt` cleanly across Brachio's 3 neck bones (`neck` /
    `neck_02` / `neck_03`) + `head`.

---

## 3. Blender 5.3 PBR & Socket Pitfalls

### Pitfall 7 — Cycles `DIFFUSE` Bake Blackening Metals in Shared Atlases
- **What went wrong:** Packing gold/brass (`Metallic = 0.85–0.92`) with cloth or
  wood into 1 atlas caused `bpy.ops.object.bake(type="DIFFUSE")` to scale metal
  albedo by `(1 - Metallic)`, turning gold black.
- **Proven Recipe:** Always bake mixed dielectric + metallic prop packs via
  `bake_shared_pbr_atlas(..., bake_metallic=True, double_sided=False)` in
  `blender/scripts/nest_bake_utils.py`, which automatically zeros `Metallic`
  during the `DIFFUSE` pass and bakes per-pixel `Metallic` into ORM channel `B`.

### Pitfall 8 — Twisted Curve Lofts & Shifted Multi-Stage Origins
- **What went wrong:** Using `up_ref = (0,0,1) if abs(tang.z) < 0.92 else (1,0,0)`
  twisted curved Santa/Wizard hat cones by 90° mid-cone; `transform_apply(location=False)`
  in `join_objects()` gave `snowman_stage_1..3` different origins so stage 2 & 3
  collapsed into the floor.
- **Proven Recipe:**
  - Always propagate cross-section frames along curved lofts via **Parallel
    Transport (Bishop frame)**: `rot_q = prev_tang.rotation_difference(tang)`.
  - Always call `bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)`
    inside `join_objects()` before applying child offsets or exporting.

### Pitfall 9 — Floating or Clipping Wearables Across Species Skulls
- **What went wrong:** `trike_baby`'s `socket_hat` sat `+24.4 mm` above his
  skull dome (`z = 0.263` vs `0.238`), making all hats float in midair; rotating
  whole wearable roots clipped fur brims and cape collars into skulls/necks.
- **Proven Recipe:**
  - Measure exact `socket_hat` / `socket_neck` / `face` surface clearance across
    **all 4 species** in headless Blender before shipping any wearable!
  - Put per-species seating offsets on a **parent offset group**
    (`trike_hat_seat_offset`) inside `hatAnchor` so animated `mesh.position.y`
    hop-bobs never overwrite the seating offset.
  - Flex trailing cloth/hat cones ONLY via `installWearableFlexShader()`
    (`smoothstep` weights starting past the brim/collar) so attachment rings stay
    100% locked.

---

## 4. Runtime Physics, Shaders & Performance Pitfalls

### Pitfall 10 — Flat Plastic Primitives & High Draw-Call VFX
- **What went wrong:** Crude cylinders (bowling pins), generic octahedrons
  (all 4 species welcome gifts), 10-draw-call primitive snowmen, 5-ring thermal
  hula-hoops, and 6 separate canvas frost circles clashed visually with Cycles
  PBR dinos and wasted Quest 3 draw calls.
- **Proven Recipe:**
  - Sculpt & KTX2-bake every solid prop/attachment in `toys.glb` / `wearables.glb`.
  - Consolidate multi-instance VFX (ripples, frost patches, bubbles) into **1
    `InstancedMesh` + custom `ShaderMaterial`** with per-instance
    `InstancedBufferAttribute`s, and volumetric ribbons/hoops into 1-mesh shaders
    with **zero `transmission`**.

### Pitfall 11 — 1-Frame Pop-In, Uniform Squash, and Euler Gimbal Rolling
- **What went wrong:** Props snapped in instantaneously, Snowman scaled X/Y/Z
  uniformly bigger together, and balls/melons/snowballs used Euler `rotation.x/z`
  (causing gimbal wobble & floor slip).
- **Proven Recipe:**
  - Spawn every prop/stage/wearable with `evaluateBloomScale(progress01, stagger)`.
  - Squash-and-stretch with strict volume preservation (`sy = 1 - squash`,
    `sxz = 1 / Math.sqrt(sy)`).
  - Roll spherical props with `rollObjectByVelocity()` (world-axis quaternion
    premultiplication by `speed * dt / radius`).

### Pitfall 12 — Per-Frame GC Allocations & Opaque-vs-Transparent Sorting
- **What went wrong:** Creating temporary `Vector3`/`Color`/`AudioBuffer` inside
  `update()`, or leaving opaque standing props (`bowling_block`) flagged
  `transparent: true` permanently (causing AR depth-sorting glitches).
- **Proven Recipe:** Pre-allocate all scratch math objects as `private readonly`
  class fields, keep standing opaque props `transparent = false` (switching to
  `transparent = true` ONLY during fade-out and resetting on respawn), and keep
  all `InstancedMesh` pools `visible = false` when idle.
