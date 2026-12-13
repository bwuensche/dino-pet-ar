# Rigging, Skinning, Optional Shape Keys & Extreme-Pose QA

Use this reference during **Stage 5** of `studio-3d-asset-workflow` to guarantee
clean deformations, zero joint clipping, upright wearables, and full runtime
compatibility across Three.js r170, Quest 3, and Godot 4 OpenXR.

---

## 1. Locked Armature & Socket Contracts

Every character `.glb` MUST respect `docs/ASSET_PIPELINE.md` and
`tests/guardrails/assetContracts.test.ts`:
- **Max Bones:** `≤ 32` total (including sockets) for Quest 3 GPU skinning budget.
- **Mandatory Nodes (All Species):**
  `head`, `neck`, `jaw`, `spine`, `foot_L`, `foot_R`, `socket_mouth`, `socket_hat`, `socket_neck`.
- **Mandatory Extra Nodes (Flying Species):**
  `wing_upper_L`, `wing_upper_R`, `wing_forearm_L`, `wing_forearm_R`.
- **Rest Pose Orientation:** Front faces `-Y` in Blender (`+Z` in glTF), feet
  flush at `Z = 0.0`, all armature & mesh transforms applied (`Scale = 1, 1, 1`).

---

## 2. Bone Roll Conventions & Programmatic Axis Assertions

From verified `docs/LEARNINGS.md` guardrails:
1. **ALL `-Y`-facing axial, jaw, and eyelid bones** (`hips..head` on quadrupeds,
   `jaw`, `eyelid_L`, `eyelid_R`) MUST use `b.align_roll(Vector((0.0, 0.0, -1.0)))`
   so local `+X` equals world `+X`:
   - `jaw` `+rotX` (`+18°..+44°`) opens **DOWNWARD**.
   - `eyelid_L/R` `+rotX` (`+55°..+68°`) closes **DOWNWARD** over the iris.
   - Quadruped `head` `+rotX` pitches **DOWNWARD** (bow/spar), `-rotX` pitches **UPWARD**.
2. **Limb bones** (quadruped/biped thighs, shins, front legs): use
   `align_up=(0.0, -1.0, 0.0)` so `+rotX` swings forward and `-rotX` swings back
   consistently on both `L` and `R`.
3. **Right-Handed Eye-Aligned Eyelid Basis (`det == +1`):** For angled eyes,
   point `eyelid_L/R` along each eye's exact `EYE_LOOK_L/R` vector with
   `align_up=(0, 0, -1)` and build the eyelid dome in a right-handed basis
   `x_axis = look_dir.cross((0, 0, -1))`, `z_down = x_axis.cross(look_dir)`,
   `basis_rh = Matrix((x_axis, look_dir, z_down)).transposed()` (`det == +1` —
   avoid left-handed `(x_axis, look_dir, true_up)` which flips rest-tilt signs!).
4. **Wing chains** (`wing_upper/forearm/hand/tip_L/R`): use `align_up=(0.0, 0.0, 1.0)`
   so `+rotX` = upstroke and `-rotX` = downstroke on both wings, while `+rotZ` (L)
   / `-rotZ` (R) folds wings cleanly backward.
5. **Mandatory Build-Time Assertions:** Every `build_*.py` MUST assert axis signs
   **and** concentric eyelid clearance before exporting (with all NLA tracks
   muted and `pose.bones` reset):
   ```python
   assert jaw_open_z < jaw_rest_z - 0.02, "jaw +X must open downward!"
   assert lid_close_z < lid_rest_z - 0.012, "eyelid +X must close downward!"
   assert head_bow_z < head_rest_z - 0.02, "head +X must bow downward!"
   # Sweep eyelid_L across 0..86 deg and verify >= 1.5mm clearance over eyeball!
   assert min_eye_clr >= 0.0015, f"Eyelid clips into eyeball! min_clr={min_eye_clr}"
   ```

---

## 3. Production Weighting & Deformation Hygiene

### Hard Rules
1. **Max 4 Bone Influences Per Vertex:** WebGL / glTF 2.0 standard skinning uses
   `JOINTS_0` + `WEIGHTS_0` (4 influences). Always run after painting/smoothing:
   ```python
   bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
   bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
   bpy.ops.object.vertex_group_normalize_all(lock_active=False)
   bpy.ops.object.mode_set(mode="OBJECT")
   ```
2. **Rigid Anatomical Masks:** Lock rigid keratin/bone parts to **100% single
   bone** so they never rubber-stretch during motion:
   - Skull cranium, scalloped frill, brow/nose horns, cheek hornlets → `1.0 head`
   - Lower jaw bone, teeth, tongue → `1.0 jaw`
   - Eyeballs → `1.0 eye_L/R`; eyelids → `1.0 eyelid_L/R`
   - Claws, hoof nails → `1.0` on their respective foot/hand bone
   - Smooth transitions ONLY across organic soft joints (neck, shoulders, hips,
     elbows, knees, ankles, tail segments).
3. **Post-Smooth Distal Pinning & Belly Centerline Shield:**
   - **Never let `vertex_group_smooth` bleed torso weights into distal claw tips:**
     After smoothing body weights, explicitly re-pin stubby finger/toe tips to
     `1.0 forearm_L/R` or `1.0 foot_L/R` so separately weighted `1.0` claws
     never separate and float in mid-air during `trick_rawr` or `happy_hop`.
   - **Shield the front-center lower belly onto `hips`:** On bipedal rigs,
     never assign `thigh_L` / `thigh_R` across the `x = 0` centerline of the
     lower belly (`|x| < 0.044`, `y < -0.016`)—otherwise crouching or striding
     yanks the left and right belly halves apart into a blocky pinch crease.
4. **Heat/Geodesic Blending + Anatomical Clamp:** Prefer smooth geodesic /
   distance-to-bone-capsule falloffs rather than axis-aligned bounding boxes that
   create hard vertical creases across angled limbs or tails.

### Wing-Folding & Shoulder Non-Clipping Strategy (Flyers like `ptero_mini`)
Linear blend skinning on an outstretched wing membrane will collapse and slice
into the ribcage when folded `> 110°` unless engineered specifically for folding:
1. **Pivot Placement:** Place `wing_upper_L/R` head slightly lateral to the
   ribcage wall (`|x| >= chest_half_width + 0.008 m`) so folded wings drape
   *outside* the torso rather than bisecting the shoulders.
2. **Membrane Root Attachment:** Anchor the inner trailing edge (`propatagium` /
   `brachiopatagium`) gradually across `chest → hips → thigh` so folding the
   forearm pulls the membrane cleanly back like a closed umbrella instead of
   shearing across the chest.
3. **Subdivided Fold Crease Loops:** Run radial edge loops from shoulder/elbow/wrist
   to the trailing edge so the membrane pleats smoothly instead of forming sharp
   jagged origami triangles.
4. **Optional Corrective Shape Key (`wing_fold_corrective`):** Key a subtle
   outward-drape morph target (`0.0` in flight → `1.0` in `hand_perch`/`idle`)
   to eliminate any residual ribcage poke-through cleanly!

---

## 4. Optional Lightweight Shape-Key Facial Rig (`≤ 5` Morph Targets)

glTF 2.0, Three.js r170 (`SkinnedMesh.morphTargetInfluences`), and Godot 4
(`MeshInstance3D` BlendShapes) all natively support morph targets alongside
skeletal skinning.

### Recommended Standard Facial Shape Keys (Quest 3 Safe)
Keep morph targets to **3–5 sparse keys** on the hero mesh (`export_morph=True`,
`export_morph_normal=False` to halve file size unless silhouette normals shift heavily):
1. `happy_smile` — lifts cheek corners & softens lower eyelid for warm petting/joy
2. `blink_crescent` — cute upturned Pixar crescent squint for `pet_purr` & `happy_hop`
3. `brow_curious` — slight asymmetric brow raise for `curious_tilt` & `hatch_pop`
4. `puff_cheeks` — comedic cheek puff right before `sneeze_puff` & `trick_rawr`
5. `wing_fold_corrective` *(flyers only)* — clean folded membrane drape on `hand_perch`

### Runtime Rules for Morph Targets
- Animate shape key values inside Blender Actions (`key_blocks["happy_smile"].value`)
  so they export directly inside the same NLA tracks—**zero extra TypeScript code**
  needed for clip-driven expressions!
- Keep `≤ 5` morph targets total so WebGL shader vertex-attribute / morph texture
  overhead stays negligible at `72–90 FPS` on Meta Quest 3.
- Always test exported `.glb` in Three.js r170 (`Desktop Preview`) to confirm
  `SkinnedMesh` renders morph + skinning cleanly with zero shading glitches.

---

## 5. Socket Anchoring & Extreme-Pose Stress Test (Gate 5)

### Socket Placement Rules
- **`socket_mouth`:** Centered inside the front bite zone (`~1–2 cm` forward of
  tongue tip, slightly above lower jaw teeth) so the Fetch Ball or Fish sits
  snugly in the jaws without clipping through the nose.
- **`socket_hat`:** Centered on the crown (`head` parent) with clearance above
  crests/tufts/horns. Remember `DinoActor` counter-rotates each socket anchor to
  world-upright on load—place the socket bone head at the exact contact point!
- **`socket_neck`:** Centered at the front throat/collar junction (`chest` parent)
  so Cozy Scarf and Bow Tie hug the neck cleanly without sinking into the chest.

### Mandatory 6-Panel Extreme-Pose Stress Sheet (`pose_stress_sheet.png`)
Run `scripts/qa_inspect_glb.py --wearables public/assets/models/wearables.glb --toys public/assets/models/toys.glb`
and verify ALL **6** panels + `qa_report.json` (`rig.eyelid_audit`) before moving to Stage 6:
1. **Max Jaw Open (`trick_rawr` / `yawn_stretch`):** Clean oral cavity, teeth/tongue
   seated inside jaw, zero detached floating hand claws, no jaw/neck tearing.
2. **Closed Eyes (`pet_purr` / `sleep_loop`):** Eyelids cover eyeballs cleanly
   with exact brow-skin color match, zero clipping sclera, zero forehead gaps.
3. **Quest 3 High-Angle Tickle POV (`tickle_squirm`):** Looking down from
   standing player height while the dino tilts its head upward — verifies the
   upper eyelid hood stays 100% buried in the brow with zero top gap or pale
   "eyeball" illusion.
4. **Deepest Joint Bend (`stalk_crouch` / `hand_perch` / `spar_paw`):** No
   shoulder/hip collapse, no lower-belly pinch, no wing-into-chest intersection,
   no detached toenails.
5. **Stride Belly/Hip Stress (`walk` / `run`):** Front-3/4 stride verifying smooth
   lower belly & hip deformation with grounded feet.
6. **Sockets & Wearables Mounted:** Explorer Hat / Crown on `socket_hat`, Scarf
   on `socket_neck`, and Fetch Ball in `socket_mouth` sit upright and collision-free.
