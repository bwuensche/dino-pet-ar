# 12-Principles Studio Animation Craft in Headless Blender 5.2

Use this reference during **Stage 6** of `studio-3d-asset-workflow` to elevate
procedural/keyframed Python clips from stiff "sync-keyed" motion to expressive,
weighty, Pixar-/Nintendo-caliber animation.

---

## 1. Blender 5.2 Slotted Actions & NLA Export Contract

Every animation clip MUST follow these Blender 5.2 rules (`docs/LEARNINGS.md`):
- Set `bpy.context.scene.render.fps = 24` (or `30` consistently across a species).
- Create each `Action` with an explicit `OBJECT` slot before inserting keyframes:
  ```python
  action = bpy.data.actions.new(name=clip_name)
  action.use_fake_user = True
  arm_obj.animation_data.action = action
  if hasattr(action, "slots") and len(action.slots) == 0:
      slot = action.slots.new(id_type="OBJECT", name=arm_obj.name)
      arm_obj.animation_data.action_slot = slot
  ```
- Push every Action onto its own named **NLA Track** (`track.name = clip_name`,
  `strip.action_frame_start = 1`, `strip.action_frame_end = frame_end`).
- Clear `arm_obj.animation_data.action = None` and reset all `pose.bones`
  transforms before exporting and before **each** EEVEE preview render!
- **World-to-Bone-Local `pb.location` Conversion:** Blender's `pose_bone.location`
  is in **bone-local space** (`+Y` along bone head→tail!), NOT world space. On a
  vertical `hips` bone (`local +Y ≈ world +Z`), assigning world `(0, 0, +0.07)`
  directly to `pb.location` slides the character forward instead of hopping up!
  Always convert world-space root/hip translations via:
  ```python
  pb.location = pb.bone.matrix_local.to_3x3().inverted() @ Vector(world_loc)
  ```
- Export with `export_animations=True, export_animation_mode="NLA_TRACKS",
  export_nla_strips=True, export_anim_slide_to_zero=True, export_force_sampling=True`.
  *(Using `export_force_sampling=True` guarantees custom Bezier handles, IK bakes,
  and overlap curves reproduce frame-accurately in Three.js and Godot 4!)*

---

## 2. Applying Disney's 12 Principles in Python

### Principle A — Overlapping Action & Follow-Through (No Twinning!)
Never key `hips`, `spine`, `chest`, `neck`, `head`, and `tail_01..03` to reach
their peaks on the exact same frames. Instead, **cascade phase delays** down the
hierarchy:
- `hips` (driver): phase `0` frames
- `spine`: `+1` frame lag
- `chest`: `+2` frames lag
- `neck`: `+3` frames lag
- `head`: `+4` frames lag (counter-stabilized on walks so eyes stay focused!)
- `tail_01 → tail_02 → tail_03`: `+1.5 → +3.0 → +4.5` frames lag with
  progressively larger whip amplitude (`1.0× → 1.35× → 1.65×`).
- **Flyers (`wing_upper → wing_forearm → wing_hand → wing_tip`):** Delay distal
  wing segments by `+1.5` frames per joint so downstrokes cup the air cleanly and
  upstrokes fold softly like real hawk/pterosaur wings!

#### Reusable Phase-Wave Helper for Loops
```python
def sample_cyclic_wave(frame, frame_end, phase_frames, amp, harmonics=None):
    """Smooth seamless cyclic wave with optional 2nd harmonic for organic asymmetry."""
    t = ((frame - 1 - phase_frames) / (frame_end - 1)) * 2.0 * math.pi
    val = math.sin(t) * amp
    if harmonics:
        for mult, h_amp, h_phase in harmonics:
            val += math.sin(mult * t + h_phase) * h_amp
    return val
```

### Principle B — Weight, Arcs & IK-Baked Foot-Plant Locking
In pure FK walks/runs, feet trace circular arcs that plunge below `Z = 0` or
slide backward/forward during contact.

**Studio Fix — Temporary IK Stance Lock Baked to FK:**
1. Create temporary floor-target `Empty` objects for each foot (`ik_foot_L`,
   `ik_foot_R`, plus `ik_front_L/R` for quadrupeds).
2. Add a temporary `IK` constraint (`chain_count = 2`) on `shin_L/R` (and
   `front_lower_L/R`) pointing to each floor target.
3. Animate `hips` bounce + lateral weight shift (shifting pelvis **over** the
   planted support leg!) while keeping each foot target locked flat at `Z = foot_rest_z`
   during stance (`~55–65%` of walk cycle) and lifting in a clean parabolic arc
   (toe-off → passing tuck → heel/pad contact) during swing!
4. Bake the visual result onto the deform bones and strip temporary constraints:
   ```python
   bpy.ops.nla.bake(
       frame_start=1,
       frame_end=frame_end,
       only_selected=False,
       visual_keying=True,
       clear_constraints=True,
       clear_parents=False,
       use_current_action=True,
       bake_types={"POSE"},
   )
   ```
5. Remove the temporary target empties before exporting.
6. Verify in `qa_report.json`: `min_foot_z >= -0.005 m` across the entire clip!

### Principle C — Anticipation, Snappy Timing, Overshoot & Damped Settle
Apply asymmetric timing beats to all one-shot clips (`happy_hop`, `trick_rawr`,
`pounce`, `sneeze_puff`, `spar_boop`, `jump_up`, `eat_chomp`):
- **Anticipation (`25–35%` of clip):** Move *opposite* the main action (crouch
  down + tuck head before a hop/roar; inhale + widen eyes before a sneeze).
- **Fast Action Burst (`10–20%`):** Only `2–4` frames between anticipation and
  peak extreme—fast spacing creates crisp Pixar snappiness!
- **Peak Hold & Overshoot (`15–25%`):** Slightly overshoot (`+10–15%`) past the
  hero pose, hold with micro-vibration (e.g., jaw/chest tremor during `trick_rawr`).
- **Damped Settle (`30–40%`):** Return slightly past neutral (`-10%` squash or
  counter-sway) before easing softly to rest.

### Principle D — Explicit F-Curve Easing & Cyclic Wrap Tangents
Do not leave every keyframe on default `AUTO_CLAMPED` when a sharp impact or
smooth loop boundary is needed:
- **Access F-Curves in Blender 5.2 (Slotted Actions):**
  Iterate through `action.layers[0].strips[0].channelbag(slot).fcurves` (with
  fallback to `action.fcurves` if unlayered) to tune `keyframe_points`:
  - `VECTOR` handles for sudden foot-plant contact or fast snappy strike frames.
  - `AUTO_CLAMPED` / `ALIGNED` handles for smooth hang-time apexes and breathing.
  - **Seamless Loop Boundary:** On every looping clip (`idle`, `walk`, `run`,
    `fly_flap`, `fly_glide`, `hand_perch`, `sleep_loop`, `pet_purr`,
    `tickle_squirm`, `stalk_crouch`, `spar_paw`, `frill_groom`), guarantee:
    1. Exact pose equality at `frame = 1` and `frame = frame_end` (verified by QA harness!).
    2. Matching tangent slope at both ends (or add a `CYCLES` F-curve modifier
       before baking/sampling so velocity across `frame_end → frame_1` is 100% smooth!).

### Principle E — Living Asymmetric Idles & Expressive Blinks
- Never make `idle` a robotic sine metronome: pair a slow breath (`~2.4–3.2 s`)
  with a subtle asymmetric head glance, a staggered tail sway, and a **crisp
  3-to-4-frame eye blink** (never slow 12-frame sleepy blinks during active idle!).
- On `pet_purr` and `sleep_loop`, keep eyelids gently closed (`+58°..+66°` or
  `blink_crescent = 1.0`) with slow, cozy belly breathing and subtle contented lean.

---

## 3. Runtime Harmony With `DinoActor` (`src/render/dino/dinoActor.ts`)

Keep Blender clips aligned with our Three.js runtime overlays:
- **`neck` & `head` Additive `lookAt`:** `DinoActor` snapshots each overlaid bone's
  post-mixer (pre-overlay) quaternion (`*AnimQuat`) immediately after
  `mixer.update(dt)`, restores ONLY `*AnimQuat` before the next `mixer.update(dt)`
  (never restoring T-pose `restQuat`, which breaks Three.js `PropertyMixer.apply()`
  caching on constant holds!), and then multiplies a clamped procedural `lookAt`
  afterward. Avoid extreme `±90°` neck twists in `idle`/`walk` that would compound
  awkwardly with player `lookAt`.
- **Wing & Wall-Cling Procedural Overlays:** For flyers, `DinoActor` saves/restores
  post-mixer `*AnimQuat` on procedurally overlaid `wing_upper/forearm_L/R` bones
  (never touching non-overlaid `wing_hand_L/R`) and blends procedural grooming and
  wall-cling poses cleanly on top of `hand_perch`. Keep `hand_perch` wings folded
  symmetrically and collision-free.
- **One-Shot Non-Looping Clips:** All one-shots rely on `clipNonce` and
  `clampWhenFinished = true`—always end one-shot clips cleanly back near neutral
  (except deliberate end-holds like `jump_up` peak → `jump_down`), so crossfading
  back into `idle` (`0.18–0.28 s`) is silky smooth.
- **Keep Loop Lists Synced:** Any new looping clip added to a species MUST also
  be registered in `LOOPING_CLIPS` in `src/render/dino/dinoActor.ts` and
  `tests/guardrails/assetContracts.test.ts`.
