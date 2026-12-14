# AR Dino Pet — Learnings & Mistake Prevention Log

> **MANDATORY RULE FOR EVERY SESSION:**
> 1. **Read this entire file before writing code, changing XR settings, or running Blender scripts.**
> 2. **Whenever you hit a bug, Quest 3 / Android / iOS hardware surprise, Blender export glitch, performance drop, or UX snag**, add a concise entry to the matching domain subsection in **Section 1** immediately after fixing it so we **never repeat the same mistake twice**.
> 3. **Keep entries contradiction-free and deduplicated:** if a new finding supersedes an older rule, update or merge the existing entry in place rather than leaving conflicting rules behind. Workflow-specific recipes belong in `.agents/skills/` (see table below) rather than being duplicated here.

---

## Entry Template

```markdown
### [YYYY-MM-DD] <Short Descriptive Title>
- **Area:** WebXR / Quest 3 / Three.js / Blender / Input / Spatial / UX / Audio
- **Symptom:** What went wrong or surprised us.
- **Root Cause:** Why it actually happened.
- **Rule (Never Again):** The concrete guardrail, check, or pattern to follow going forward.
```

> **Workflow Recipes Already Owned by Project Skills** *(consult the matching skill before authoring in these areas — not duplicated below)*:
> - **3D Sculpting, `-Y` Bone Roll, Bipedal Skinning, Concentric Eyelids, NLA/Procedural Material Contracts & Egg Domes:** [`.agents/skills/studio-3d-asset-workflow/SKILL.md`](../.agents/skills/studio-3d-asset-workflow/SKILL.md)
> - **24 FPS Animation Craft, `anim_ground_lock.py`, Loop F1/End Parity, `root` Local `+Y` Spins & Wink Suppression:** [`.agents/skills/dino-animation-craft/SKILL.md`](../.agents/skills/dino-animation-craft/SKILL.md)
> - **Realistic Multi-Scale Dinosaur Hide, Hue-Matched Sheen/Nostrils, Polar Eye UVs & Three.js Biological SSS:** [`.agents/skills/realistic-dino-skin-lighting/SKILL.md`](../.agents/skills/realistic-dino-skin-lighting/SKILL.md)
> - **Wearables, Mixed Cloth+Metal Baking, Parallel-Transport Lofts & `join_objects()` Origins:** [`.agents/skills/new-wearable/SKILL.md`](../.agents/skills/new-wearable/SKILL.md) & [`.agents/skills/new-ar-gimmick/SKILL.md`](../.agents/skills/new-ar-gimmick/SKILL.md)
> - **Kids XR UX, `AudioEngine` Master Bus, `<= 1.5 Hz` Photosensitive Safety, FIFO Toasts, Desire Beacons & 4-Morph Parity:** [`.agents/skills/kids-xr-ux-and-feedback/SKILL.md`](../.agents/skills/kids-xr-ux-and-feedback/SKILL.md) & [`.agents/skills/new-ar-gimmick/SKILL.md`](../.agents/skills/new-ar-gimmick/SKILL.md)
> - **Local `pnpm` / Blender 5.3.1 Environment:** [`AGENTS.md`](../AGENTS.md) (§3)

---

## Section 1: Verified Project Learnings *(Grouped by Domain)*

### 1.1 Three.js Rendering, Animation & Wearables

### [Updated 2026-12-12] Three.js Animation Pipeline: `SmoothClipBlender`, Post-Mixer `*AnimQuat` Overlays & `clipNonce`
- **Area:** Three.js `r187` / Animation (`smoothClipBlender.ts`, `dinoActor.ts`, `petBrain.ts`, `tests/guardrails/animationQuality.test.ts`, `tests/guardrails/assetContracts.test.ts`)
- **Symptom:** Four animation bugs hit Three.js `AnimationMixer` at runtime: (1) interrupting an in-progress crossfade caused outgoing weights to jump back to `1.0` (`~29°` wing snap), clamped one-shots kept driving the skeleton while `action.isRunning()` returned `false`, and interrupting `360°` spin clips near `180°` yaw caused a `~153°` SLERP antipode flip; (2) resetting procedurally overlaid bones to T-pose `restQuat` before `mixer.update(dt)` caused 1-frame `123.3°` wing snaps during constant keyframe holds; (3) additive `lookAt` on unkeyframed `neck` bones accumulated until the neck bent `90°` backward; (4) calling `playClip()` every frame reset non-looping one-shots 60–90 times/sec, freezing them at frame 0.
- **Root Cause:** Three.js `AnimationAction.fadeOut(d)` hardcodes `startWeight = 1` (ignoring `getEffectiveWeight()`) and `isRunning()` returns `false` when `paused === true` (clamped one-shots); `PropertyMixer.apply()` caches the previous buffer and **skips `binding.setValue()`** when a keyframe holds constant across frames, leaving any pre-reset `restQuat` stranded; and non-looping actions had no monotonic restart guard.
- **Rule (Never Again):**
  1. Route ALL clip transitions through `SmoothClipBlender` (`src/render/dino/smoothClipBlender.ts` — explicit active/clamped weights locked to `sum === 1.0`, `timeScale = 0` freeze on outgoing `360°` spin clips `trick_spin`/`tail_chase`; `.fadeOut()` / `.crossFadeTo()` in `dinoActor.ts` are banned by CI).
  2. **NEVER** reset animated bones to T-pose `restQuat` before `mixer.update(dt)` (also banned by CI)! Immediately *after* `mixer.update(dt)`, snapshot each procedurally overlaid bone's post-mixer quaternion (`*AnimQuat`), apply clamped additive overlays, and before the next frame's `mixer.update(dt)` restore ONLY `*AnimQuat` (never touching non-overlaid bones like `wingHandL`/`wingHandR`).
  3. Emit a monotonic `clipNonce` on `BrainSnapshot` whenever `PetBrain` starts/restarts an action and guard `playClip()` with `if (currentClip === name && (isLoop || currentClipNonce === clipNonce)) return;` (use damped procedural pulses like `xylophoneNoteNonce` rather than same-clip restarts).

### [Updated 2026-12-12] Adaptive Shadows, `ACESFilmic` Tone Mapping & Room-Photo Light Estimation
- **Area:** Three.js `r187` / Lighting & Shadows (`main.ts`, `lightingRig.ts`, `lightEstimation.ts`, `livingRoom.ts`, `roomWorld.ts`, `dinoActor.ts`)
- **Symptom:** (1) Switching to `AgXToneMapping` at existing exposure (`1.08`), lowering `keyLight.shadow.intensity < 1.0`, or setting `diffuseRoughness > 0` made the 3D Living Room and all 4 dinos over-bright and flat; (2) Three.js `r187` removed `PCFSoftShadowMap` (console warning) and `PCFShadowMap` uses `sampler2DShadow`; (3) moving/resizing a dino-tracking shadow frustum in the 3D Living Room flickered and clipped static wall/rug shadows; (4) global bright-pixel centroids in room photos averaged sunlit windows with opposite wall art, and high ambient fill washed out `ShadowMaterial` cast shadows.
- **Root Cause:** Lighting presets are calibrated for `ACESFilmicToneMapping`'s S-curve; the `4.56 × 4.56 × 2.45 m` 3D Living Room has walls casting/receiving shadows that slide across texels whenever a smaller frustum moves; and `ACESFilmic` compresses light floors unless directional key light dominates ambient fill.
- **Rule (Never Again):**
  1. Keep `THREE.ACESFilmicToneMapping`, full `keyLight.shadow.intensity = 1.0`, and `diffuseRoughness = 0` on dinosaur skins & nest moss (retaining `material.diffuseContribution` in biological SSS, `scene.environmentRotation.y` IBL sync, and `128px` AR cube PMREM).
  2. Always use `THREE.PCFShadowMap` (never `PCFSoftShadowMap`, never `sampler2D` in custom shadow shaders).
  3. Match shadow frustum & resolution to mode (`src/render/scene/lightingRig.ts`, verified by `tests/unit/render/lightingRig.test.ts`):
     - **3D Living Room:** static full-room frustum (`LIVING_ROOM_SHADOW_BOUNDS`, center `(0, 1.2, 0)`, `halfExtent = 3.35 m`, `2048²` clamped to `maxTextureSize`) + static `rimLight` so all 8 room corners stay inside NDC with zero wall-shadow flicker.
     - **Photo Playroom:** tight texel-snapped (`u/v/w`) dino-tracking frustum at `1024²`.
     - **Quest 3 Stereo & Live Handheld Mobile AR:** tight texel-snapped dino-tracking frustum at `512²`.
  4. Detect room-photo light via an `8×5` spatial peak-cluster grid normalized against headroom `min(88, max(34, 255 - p50))`; balance key/ambient/`ShadowMaterial` contrast (`keyIntensity ~ 1.65–1.88`, `hemiIntensity ~ 0.82–1.06`, `ShadowMaterial` opacity `0.32–0.54`, `renderOrder = 0` clipped by `renderOrder = -1` depth slabs) with glossy eyeballs excluded from `receiveShadow`.

### [Updated 2026-12-12] Three.js `r187` GPU Lifecycle, Draw-Call Instancing & Stereo Frame Budgets
- **Area:** Three.js `r187` / Performance & Quest 3 Stereo (`main.ts`, `dinoActor.ts`, `eggNestActor.ts`, `roomWorld.ts`, `spatialTestGround.ts`)
- **Symptom:** Auditing `r170 → r187` and 4-Dino Playdate uncovered GPU leaks, shader-compile hitches, draw-call spikes (`320–440` draw calls at Lv 8 Nest), and mobile thermal throttling (`2.0×` DPR + `1024²` shadows + `1080p` camera video).
- **Root Cause:** `THREE.Clock` is deprecated (`r183`); disposing only geometry/material on `InstancedMesh` leaks `instanceMatrix`/`instanceColor` buffers; inline `new RoomEnvironment()` leaked 6 meshes; `disposeCurrentModel()` skipped cloned `installWearableFlexShader` materials; `WebXRDepthSensing.getMesh()` writes unfeathered `gl_FragDepth` and breaks on Quest 3 `depthFar === Infinity`; and loading `wearables.glb` per companion duplicated GPU memory.
- **Rule (Never Again):**
  1. Use `THREE.Timer` (`timer.connect(document)`, `timer.update()`) instead of `THREE.Clock`; call `child.dispose()` on `THREE.InstancedMesh` alongside geometry/material disposal; `.dispose()` temporary `RoomEnvironment` instances after `pmrem.fromScene()`; and tag/dispose cloned wearable flex materials (`userData.isClonedWearableFlexMat`) without touching shared prototypes.
  2. Precompile newly loaded actors & wearables via `renderer.compileAsync(target, activeCam, scene)`; share loaded wearable, mounted-prop, and icon prototypes explicitly via `SharedPrototypeRegistry` (`src/render/scene/sharedPrototypeRegistry.ts`) and route all GPU subtree cleanup through unified `disposeObject3DTree()` (`src/render/scene/gltfLoaders.ts`); and **never** call `renderer.xr.getDepthSensingMesh()` on Quest 3.
  3. Enable `renderer.xr.setFoveation(0.75)` on Quest 3, cap live handheld AR at `1.5×` DPR / `512²` shadows / `720p` camera video, instance repeated decorative clusters (`EggNestActor`, `SnowballRenderer`, `QuickRing3D`), keep render loops zero-GC (reusing module-level scratch math), never use `transmission > 0`, and gate dev trace uploads behind `import.meta.env.DEV`.

### [Updated 2026-12-11] Wearable Upright Socket Anchors & Per-Species `fitGroup` Isolation
- **Area:** Three.js / Blender Wearables (`dinoActor.ts`)
- **Symptom:** (1) Parenting upright `.glb` wearables directly onto Blender socket bones (`socket_hat`, `socket_neck`) tilted them sideways because glTF bone local `+Y` follows arbitrary head-to-tail directions. (2) Writing per-species position/rotation/non-uniform scale directly onto a mounted wearable `THREE.Object3D` got overwritten every frame by `mesh.scale.setScalar(bloomMul)` during equip blooms.
- **Root Cause:** Bone local axes vary per socket roll, and `DinoActor.update()` drives `mesh.scale` directly on entries in `this.wearableMeshes`.
- **Rule (Never Again):** On rest-pose load, create an upright child anchor on each socket bone with `anchor.quaternion.copy(boneRestWorldQuat).invert()` (relative to actor root); and in `DinoActor.mountWearablesFromPrototypes()`, wrap any wearable needing per-species offsets, rotations, or non-uniform scales inside a dedicated parent `fitGroup` (`THREE.Group`) so runtime elastic blooms on `mounted` never clobber species calibration.

### [Updated 2026-12-14] Toy Physics, Grounded Sphere Squash Wrappers & Fetchable Ball State
- **Area:** Three.js `r187` / Toy Physics & Fetch (`toyManager.ts`, `toyPhysics.ts`, `petBrain.ts`, `coreStateHandlers.ts`, `main.ts`, `tests/unit/sims/toyPhysics.test.ts`, `tests/unit/domain/petBrainInvariants.test.ts`, `tests/guardrails/assetContracts.test.ts`)
- **Symptom:** (1) Fetch balls and bowling melons clipped into the floor during bounces, hover-highlights, spawn blooms, and rolling. (2) Dropped fetch balls caused an infinite `FETCH_RETURN <-> HAPPY_HOP` Bond XP loop. (3) Ground toys flickered/vibrated at 72–90 Hz near walls and low furniture.
- **Root Cause:** Non-uniform bounce squash (`sxz, sy, sxz`) was applied directly onto quaternion-rolled meshes (rotating the horizontal bulge straight into the floor under `T * R * S`) while sculpt radii (`53 mm` ball belt, `71 mm` melon) exceeded physics radii (`48 mm` / `62 mm`); `getBallStimulus()` treated dropped balls as fetchable; and `bounceAgainstRoomWalls()` tested tiny toys against the `18–22 cm` dino-inflated `BlockedGrid` halo with unconditional sign-flip jumps (`±2.7 cm/frame`) and non-zero asymptotic roll velocity.
- **Rule (Never Again):**
  1. Mount rolling/squashing spherical toys inside an **unrotated outer wrapper** (`ballRoot -> ballMesh`, `melonRoot -> melonMesh`) owning world `position` + non-uniform squash/bloom/highlight `scale`, while the inner mesh owns ONLY rolling `quaternion`; sync `FETCH_BALL_RADIUS` / `BOWLING_MELON_RADIUS` in `toyPhysics.ts` to true `toys.glb` outer vertex bounds (enforced by CI) and compute rendered center Y via `computeGroundedSphereVisualY()`.
  2. Separate visible vs. fetchable ball state via `ToyManager.ballFetchable` (`true` only on user throw, `false` on dino drop) plus a defensive `ballDropCooldown` (`1.2 s`, strictly longer than every species' `0.85–0.96 s` `happyHopDurationSec`) in `PetBrain` so `HAPPY_HOP` stays tier `'calm'` in `STATE_SPECS` (responsive to fresh treats/toys via `canEnterStimulus()` without ad-hoc state denylists) while never re-entering `FETCH_CHASE` after a drop.
  3. Route all ground-toy collisions through pure-TS `resolveToyRoomCollision()`: test `BlockedGrid` ONLY against un-inflated `edtDistSq < (radius + 0.015)^2` with outward EDT gradient push-out, reflect only when `vn < 0` with a `0.12 m/s` deadband, snap resting velocity to `0`, respect `obs.obb` and `obs.openUnderneath`, skip `BlockedGrid` while `onSurfaceTop`, and guard Quest 3 drops with a `0.35 s` `dropRegrabCooldown`.

### [Updated 2026-12-14] Render Seam Ownership (`EggNestActor` vs `NestInteractionController`), Shared `DinoActor` Review Helpers & `ParticlePool` Zero-GC Indexing
- **Area:** Three.js `r187` / Render & Core Seams (`eggNestActor.ts`, `nestInteractions.ts`, `dinoActor.ts`, `facialMorphSolver.ts`, `particlePool.ts`, `playroomRuntime.ts`, `worldHotspots.ts`, `playroomLoop.ts`)
- **Symptom:** (1) Unlike `LivingRoomActor` (which receives an externally owned `LivingRoomController` and exposes `hitTestHotspot(ray)`), `EggNestActor` embedded its own `new NestInteractionController()`, mutated `fernRustleTimer` directly, and forced `WorldHotspotController` to raycast raw `userData.nestHotspot` tags. (2) `DinoActor.stepReviewPlayback()` duplicated mixer/blink/lookAt/morph loops with a `0.16s` vs `0.17s` blink drift and omitted `brachio_baby`'s `neck_02`/`neck_03` distribution. (3) `ParticlePool` allocated `{ index, slot }` wrappers per particle and inline color palette arrays per burst.
- **Rule (Never Again):**
  1. Keep pure-TS state controllers (`LivingRoomController`, `NestInteractionController`) owned in `src/main.ts` / `PlayroomRuntime` (`WorldSubsystemsPort`), ticked explicitly in `PlayroomLoop`, and passed read-only into Three.js `*Actor.update(dt, controller)` methods; expose zero-GC `hitTestHotspot(ray)` on scene actors instead of leaking raw `userData` raycast tags into `src/app/`.
  2. Share `stepAmbientBlink()` (`0.17s` curve) and `DinoActor`'s internal `advanceMixerPose` / `applyNeckHeadLookOverlay` / `applyMorphTargets` helpers between runtime `update()` and `?animReview=` `stepReviewPlayback()`.
  3. Keep `ParticlePool` zero-GC with integer `allocSlot(): number`, module-level `readonly` palettes, and numeric style-indexed `meshes[]`/`liveCounts[]`/`dirtyFlags[]` arrays (`tests/unit/render/particlePool.test.ts`). Note: in Three.js `r187`, `Matrix4.decompose()` on `makeScale(0, 0, 0)` returns `(1, 1, 1)` for scale — inspect basis column lengths directly when asserting zero-scaled `InstancedMesh` slots in tests.

---

### 1.2 Spatial AR, Room Scanning, Navigation & Occlusion

### [Updated 2026-12-09] 12-Strata 2.5D Spatial Mapping, Depth-Sensing Guards & Floor-First Scanning
- **Area:** Spatial AR / Three.js `r187` / Quest 3 & Android ARCore (`xrSession.ts`, `strataGrid.ts`, `obb.ts`, `spatialMapper.ts`, `roomWorld.ts`, `roomScanPanel3D.ts`)
- **Symptom:** Early spatial scans suffered from phantom obstacles in rotated rooms, hollow furniture interiors, missed chest-height walls/tables, floor ripples before floor lock, small floor/tabletop clutter (shoes, mugs) fragmenting navigation/tabletops, off-screen beckoning failing in handheld AR, and Android Chrome 147–148 `XRProjectionLayer` regressions.
- **Root Cause:** Uncalibrated `local-floor` `y = 0`, single-hit AABBs without ray carving, convex-hull floor `XRPlane` polygons leaking `FLAG_FLOOR_SEEN` beneath solid couches, over-couch wall rays carving couch cushions, low `0.42 m` tables colliding with Bin 3 checks, unlabeled ARCore planes polluting handheld playpens, and small `l1` floor clutter inflating into `~48 cm` EDT craters.
- **Rule (Never Again):**
  1. Keep Three.js `>= 0.186` (fixes `r170` `cpu-optimized` depth crash), guard Android Chrome 147–148 `XRProjectionLayer` strictly on non-Quest Android (`xrSession.ts`), and use valid W3C `depthTypeRequest` values (`'raw'`/`'smooth'`, never `'raw-depth'`).
  2. Feed all Quest 3 and Handheld AR sensing through `SpatialMapper`'s 12-strata 2.5D log-odds grid + Amanatides-Woo DDA ray carving + Rotating Calipers OBBs (evaluating both `obb.yaw` and `obb.yaw + π/4` for 45° L-sectional splits with `fillRatio >= 0.68` and `< 0.85×` area shrink) + analytical 2D barycentric mesh rasterization + 2-pass EDT.
  3. On Handheld AR, keep Quest `updateArSpatialData()` exclusive to headsets (`!isHandheldAr`), lock exact `floorY` FIRST (Step 1/2) before scanning (`0.10–1.70 m`, 3×3 `12 Hz` hit-test, 12-strata solid occupancy fill, post-scan `navigationLocked`), keep a `60 m × 60 m` `floorHitPlane` with `resolveTabletFloorPoint()` + `expandPlayAreaToInclude()`, and never let convex-hull floor planes set direct-ray `FLAG_FLOOR_SEEN`.
  4. On Quest 3, extract flat upward-facing `'global mesh'` triangles (`normal.y > 0.85`) into `HopSurfaces`/`HighRoosts`, apply semantic-first clutter rejection, and keep stereo `RoomScanPanel3D` + hit-test fallback when OS Space Setup is absent.
  5. Filter `blockedMask` to furniture-only components *before* EDT, heal tabletop clutter via 2-pass `hopMask` closing + 35th-percentile height when IQR > `45 mm`, and verify every spatial change against `tests/benchmarks/spatialBenchmark.test.ts` and `?testground=1`.

### [Updated 2026-12-11] Spatial Navigation, Two-Tier EDT Pathfinding, Stuck Recovery & Under-Furniture Clearance
- **Area:** Spatial Navigation & Core AI (`roomGraph.ts`, `spatialMapper.ts`, `strataGrid.ts`, `petBrain.ts`, `dinoActor.ts`)
- **Symptom:** Dinos hung on rotated walls/L-corners, looped forever or fired 60–90 Hz sparkle storms on unreachable toys, teleported across rooms during scan overlap, refused to hop down from low obstacles for floor targets, blocked flying pterodactyls above dining tables, or poked heads/hats/tails through tabletops when crawling or pouncing under furniture.
- **Root Cause:** Axis-only wall slides, `64×64` A* downsampling, returning `[goal]` on failed A*, raw `clampToPlayArea()` teleports (`1.8 m` spiral search), boolean `followPath()` hiding `'stuck'`, per-frame `setTreat`/`setBall`/`setFirefly` setters overwriting `TRICK` before `update()` reset stuck counters, `5 Hz` cluster ID churn, `airBlockedMask` starting at `0.56 m`, fixed `17%` crouch ignoring Bond Lv 1–8 scale + tall hats + animation headroom, and `if (hideouts.length > 0)` leaking fake `HideoutSpot`s on solid furniture.
- **Rule (Never Again):**
  1. **Floor Pathfinding & Sliding:** Filter out-of-room AABB ejection edges (`eps = 1e-3`); unify solid OBBs + full-height verified walls (`span >= 0.65 m`, `height >= 1.1 m` or wall label, tight `0.08 + pad` thickness) into one two-tier EDT (`hardRadiusM` core + soft aisle cost); run zero-GC binary-heap A* at `BlockedGrid` resolution with start-in-margin escape and closest-reachable fallback (never `[goal]`); flood-fill `reachableMask >= 0.55 m²` with persistent centroid+height cluster IDs; slide along exact EDT/OBB/wall tangents with full-angle corner deflection, gentle steering (`pushWeight <= 0.28`), `hasClearFloorLine()` Pure-Pursuit guard, and smooth-speed extrication (`<= 0.95 m/s`, `<= 3.5 cm/step` — never raw `clampToPlayArea()` teleports!).
  2. **Stuck Recovery & Per-Frame Setters:** Return explicit `'moving' | 'arrived' | 'stuck'` from `followPath()`, sync `lastTrackedState = this.state` at the end of `update()`, route every stuck chase/approach through `emitTargetUnreachable()`, and guard `setTreatStimulus()` / `setBallStimulus()` / `setFireflyStimulus()` against `'TRICK'` / active chase states + track `ignored*Pos` until moved `> 0.35 m`.
  3. **Elevated Surfaces & Flight:** Gate elevated hop-down via `shouldHopDownForTarget()` (checking both `!isPointOnHopSurface` and height) closing all pickup-vs-give-up dead zones, and restrict `airBlockedMask` to cruise-altitude bins `8–11` (`0.92–2.40 m`).
  4. **Under-Furniture Fit & Hideouts:** Query 3-point `getBodyOverheadClearanceY()` across all grounded states, solve exact crouch via `computeUnderFurnitureCrouch()` (species bounds + Lv 1–8 scale + hat + clip headroom + `2.5 cm` air gap, clamping upward `lookPitch` & jumps), keep `HIDE_POUNCE_OUT` grounded/crouched until clearing the rim, always overwrite `targetArea.hideouts = hideouts` (even when empty), and validate `HideoutSpot` interiors with `hasSolidLowerCore()` on raw lower strata (not inflated leg halos).

### [Updated 2026-12-10] AR Pose Stability, Floor-Anchor Lock & Depth-Mask Occlusion
- **Area:** WebXR / Spatial Occlusion (`roomWorld.ts`, `petBrain.ts`, `inputAdapter.ts`, `strataGrid.ts`, `spatialMapper.ts`)
- **Symptom:** Dinos disappeared completely on Quest 3, eggs vanished/dropped below the floor on placement, or dinos appeared half-cut-off at floor height.
- **Root Cause:** Empty `XRMesh` `Box3` (`±Infinity`) poisoned `playArea` and latched recursive `PetBrain` lerps to `NaN`; clearing `SpatialMapper` reset `grid.floorAnchorY = 0` without re-anchoring to `floorY`; unlabeled planes drifted `floorAnchorY` by `±0.25 m`; unfiltered hit-tests accepted slanted wall hits with zero tap-flicker grace; and broad depth-mask occluders (`'global mesh'`, `'other'`, or low prisms overlapping the nest/dino) erased dinos and eggs behind invisible geometry.
- **Rule (Never Again):**
  1. Guard every `XRMesh`/`XRPlane` `Box3` with `isFiniteBox()`, reject non-finite XR poses in `inputAdapter.ts`, and run `PetBrain.sanitizePose()` every tick.
  2. Immediately set `spatialMapper.grid.floorAnchorY = floorY` after clearing in `configureArMode()` / `importLocalRoomScan()` / `recenterArNestPreservingScan()`, set `floorAnchorLocked = true` once locked (capping unlabeled drift to `±3.5 cm` and syncing Quest `'floor'` planes/meshes into `floorAnchorY`), and filter `updateArHitTest()` to upward horizontal hits (`normal.y >= 0.72`, below eye height) with a `900 ms` tap-flicker grace cache.
  3. Always set invisible occlusion meshes (`colorWrite: false, depthWrite: true`) to `renderOrder = -1` (with dinos/toys/shadows at `renderOrder >= 0`), use an explicit `SOLID_OCCLUSION_LABELS` allowlist on Quest 3 meshes (never occlude `'global mesh'`, walls, ceiling, or `'other'`), size tabletop-only occlusion slabs tightly (`-2 cm` inset, `5 cm` thick, flush beneath tabletop top, skipping solid floor-to-top prisms over hideout tables), and never create solid occluder prisms overlapping the nest (`0.40 m`) or active dino (`0.42 m`) — only substantial handheld furniture (`h >= 0.34 m`, `area >= 0.36 m²`).

### [Updated 2026-12-11] Cozy Floor Nest Lifecycle: `XRAnchor`, `NestZone` Avoidance, Atomic Species Switch & Bedtime
- **Area:** WebXR / Spatial / Gameplay (`nestAnchorPolicy.ts`, `roomWorld.ts`, `roomGraph.ts`, `petBrain.ts`, `dinoActor.ts`, `main.ts`)
- **Symptom:** (1) The AR Cozy Floor Nest drifted/slid under SLAM or silently teleported when switching species or tapping off-screen bubbles, and switching species while offline/glitching could leave `modelRoot = null`. (2) Dinos walked straight through the nest, leftover `egg_bottom`, and Lv 8 Vine Arch, while Playdate cuddle offsets sat on rim props. (3) Tapping the nest cushion for bedtime failed whenever a firefly/bubble/toy gimmick was active, or fell through to Quest 3 `beckonTo()` on the same frame.
- **Root Cause:** Missing WebXR `XRAnchor`, unplaced nest visible before placement, `switchSpecies()` mutating `nestPos`, `DinoActor.load()` disposing before `await loader.loadAsync()`, no navigation `NestZone` footprint, and `tuck_in_call` not clearing active gimmicks/stimuli before `toggleNap()`.
- **Rule (Never Again):**
  1. Hide unplaced nest/dinos and room-scan sessions until placement finishes (`shouldHideEntitiesUntilPlaced` in `sessionState.ts`), lock Quest 3's initial nest once with at most one native floor-plane snap inside `SessionController.stepXrFrame()`, attach a zero-snap `XRAnchor` via `RoomWorld.scheduleNestAnchor()` / `updateNestAnchor()` synced with `PetBrain.updateNestAnchor()` (never teleporting roaming dinos), pick Quest `'floor'` planes deterministically by nest containment + area, and **NEVER** mutate `nestPos` during `switchSpecies()` or off-screen bubble taps once `arNestPlaced` is true (`tests/unit/spatial/nestAnchorPolicy.test.ts`, `tests/integration/sessionController.test.ts`).
  2. In `DinoActor.load()`, ALWAYS `await loader.loadAsync()` *before* calling `disposeCurrentModel()` and mutating `roster.activeSpeciesId`; keep Quick Ring `species` accessible during `EGG_IDLE` with a `380 ms` touch dwell.
  3. Sync `RoomPlayArea.nestZone` (`0.38 m` Lv 1, `0.44 m` Lv 2–8) for normal avoidance, route intentional naps to `getNestFrontEntryPoint` + parabolic mini-hop (`hopIsNestTransition = true`, `ptero_mini` approaching `+0.44 m` over the Vine Arch), tuck `egg_bottom` away after hatch, and place Playdate cuddle buddies `1..3` on the clear outer front arc (`r ≈ 0.58–0.60 m`, `z >= 0.36`).
  4. Route all bedtime calls through `callDinosToBedtime()` → `gimmicks.dismissAllFor('bedtime')` (clearing all gimmicks + resetting tool to `'hand'` + syncing null stimuli BEFORE `toggleNap()`, including flying airborne `ptero_mini` down to the nest), prioritize `tryInteractNestCushionByRay()` even when a gimmick tool is active, and gate Quest 3 empty-hand `beckonTo()` with `nestHandledThisFrame` (`tests/unit/domain/nestInteractions.test.ts`).

---

### 1.3 WebXR Platforms, Hand Tracking & UI/UX

### [Updated 2026-12-02] Handheld Android WebXR, iOS Safari Camera AR & HUD DOM Safety
- **Area:** WebXR / Android Chrome / iOS Safari / Responsive HUD (`xrSession.ts`, `cameraArSession.ts`, `playroomHud.ts`, `roomWorld.ts`, `main.ts`, `style.css`)
- **Symptom:** (1) Handheld Android AR lacked touch UI unless `'dom-overlay'` was requested, and HUD taps leaked `selectstart` into the 3D scene. (2) Rotating an Android tablet mid-AR cropped Chrome's native ARCore `SurfaceView` to half the screen. (3) Mutating button `textContent` every animation frame cancelled mobile touch clicks. (4) iPadOS 13+ reported a `Macintosh` UA, `DeviceOrientationEvent.requestPermission()` after `await getUserMedia()` lost iOS's user gesture, setting `reticle.position` directly broke non-WebXR placement (`matrixAutoUpdate = false`), `🎭 Fun` scrolled off `390px` iPhone portrait docks, and Desktop `.tool-btn` lacked a `.hidden` CSS rule.
- **Root Cause:** WebXR `dom-overlay` event bubbling, Chrome Android's session-start ARCore `SurfaceView` orientation lock, DOM mutation resetting touch hit-targets on Android Chrome, iOS Safari gesture expiry, and missing CSS utility rules.
- **Rule (Never Again):**
  1. Request `'dom-overlay'` strictly in `optionalFeatures` (with retry without `domOverlay`), detect handheld AR via `interactionMode === 'screen-space'` / `domOverlayState.type === 'screen'`, cancel `beforexrselect` + stop `pointerdown` propagation on all HUD controls, and ignore WebXR `selectstart` while `tabletOverlayActive` is true. *(Note: Three.js `r187` now updates `projectionMatrixInverse` natively; keeping the defensive `.invert()` before raycasting is harmless.)*
  2. Never mutate interactive HUD button DOM/`textContent` inside `setAnimationLoop` without diff/caching state first; on Android tablet orientation mismatch, keep `:xr-overlay` + passive `(fbW, fbH)` viewport sync and show a one-time hint to rotate back or restart AR.
  3. Detect iPadOS via `Macintosh`/`MacIntel` + `maxTouchPoints > 1`, invoke `DeviceOrientationEvent.requestPermission()` synchronously *before* awaiting `getUserMedia()` (with `playsinline` + `muted`), use `roomWorld.setManualReticlePosition()` in non-WebXR Camera AR, pin `.tab-fun-btn` with `position: sticky; right: 0;` + `100dvh` safe-area layout, and keep `.tool-btn.hidden { display: none; }` in `src/style.css`.
  4. Guard **every** async camera acquisition (`CameraArSession`, `ShowcaseCameraPreview`, `PhotoPlayroomModal`) with a monotonic `requestSeq` checked after **every** `await` (`getUserMedia`, `motionPermPromise`, `video.play()`) and incremented in `stop()` / `close()` / `dispose()`, sharing `openCameraStream` / `mountBackdropVideo` / `teardownCameraVideo` in `src/xr/sessions/cameraArSession.ts` so late-resolving streams or double-`start()` calls never leak live camera tracks or orphan `<video>` elements (`tests/unit/platform/cameraArSession.test.ts`).

### [Updated 2026-12-11] Entry Screen Showcase Framing (`setViewOffset`), Mode-Pill Sync & Reset-Egg Modal
- **Area:** UX / Entry Screen / Responsive Camera (`showcaseCamera.ts`, `entryScreen.ts`, `kidMenu.ts`, `main.ts`, `petBrain.ts`, `style.css`)
- **Symptom:** (1) On vertical/portrait tablets, showcase dinos were buried behind `.launch-deck` while `.species-picker`'s 3-column grid orphaned the 4th dino. (2) Tapping `🏠 3D Room` with a saved room photo still launched Photo Playroom, and mode pills left the showcase backdrop out of sync. (3) Clicking inline `🥚 Reset Egg` (`"Tap again to reset <Dino>?"`) tricked players into tapping the dino card, disarming the button; `resetToEgg()` also left hideout fields and visual scale dirty.
- **Root Cause:** Hardcoded showcase camera target/position, legacy `usePhotoBackdropIn3DRoom` hijack, firing `onSetPreferredPlayMode` before `refreshHeroCtaCopy()`, and ambiguous inline confirmation copy.
- **Rule (Never Again):**
  1. Frame the Entry Screen showcase via pure-TS `computeShowcaseCameraFrame()` using `camera.setViewOffset()` aimed at the measured `.menu-stage-hud` rect (always calling `camera.clearViewOffset()` on `exitMenuShowcase()` / `PhotoPlayroomSession.updateCamera()`), size `.photo-playroom-backdrop.is-showcase` to `--showcase-stage-h` in portrait stacked mode, and keep `.species-picker` 4-column on portrait tablets (`>= 520px`) / 2×2 on compact phones (`tests/unit/platform/showcaseCamera.test.ts`).
  2. Never let an explicit `🏠 3D Room` launch redirect to Photo Playroom; derive showcase backdrop via `resolveShowcaseBackdropMode()` *after* `refreshHeroCtaCopy()`; and ALWAYS stop `ShowcaseCameraPreview` (monotonic `requestSeq`, `visibilitychange` pause) synchronously before `requestArSession()`, `cameraAr.start()`, or `photoPlayroomModal.open()`.
  3. Use the explicit `#reset-egg-modal` on the Entry Screen (disabling `#btn-reset-entry` when 0 dinos are hatched), keep `PetBrain.resetToEgg()` clearing every state field (including `activeHideoutId`/`hideCrouchBlend`) + `dinoActor.resetVisualScale()`, and keep unambiguous `Confirm Reset` copy on inline 2-tap guards.

### [Updated 2026-12-11] Quest 3 Hand-Tracking Feeding, Dual-Hand Perch Shuttling & Fixed-Angle Quick Ring
- **Area:** Quest 3 Hand Tracking & UX (`inputAdapter.ts`, `petBrain.ts`, `quickRing3D.ts`, `main.ts`)
- **Symptom:** (1) Picking a treat from the Quick Ring at chest height fed the floor dino instantaneously; brief hand occlusion dropped held items; dropped floor balls couldn't be picked back up. (2) Offering both hands risked opening the left-hand Quick Ring instead of perching, or ping-ponging `ptero_mini` endlessly between hands. (3) Reflowing `QuickRing3D` 8→9→10 outer slots shifted icons under kids' fingers with overlapping hit radii.
- **Root Cause:** 2D `(x, z)` treat checks ignoring `treat.y`, zero occlusion grace, unlatched dual-hand offers, and dynamic ring angle spacing.
- **Rule (Never Again):**
  1. Gate treat consumption on **3D vertical mouth reach** (`treat.y <= dino.y + 0.44 * scale`) + `0.4 s` grab grace, support both pinch-hold and touch/quick-tap carry with a `280 ms` hand-occlusion grace buffer, and handle direct-reach + standing ray-pinch floor ball pickup before empty-hand beckoning.
  2. Gate left-hand `perchOfferHeld` on `!isPalmUp` (palm-up toward face = Quick Ring; flat outward palm = Left Hand Perch) and latch `otherHandOfferedOnLand` on landing so shuttling back only fires after lowering and re-offering the prior hand.
  3. Keep core `QuickRing3D` slots at fixed clock angles (`R = 0.125 m`, `0.046 m` capture radius) with seasonal/bonus slots on an outer arc so muscle memory never shifts.

### [2026-12-12] Below-the-Fold Modal View Toggles & Plain-English Player Details (`stampCardModal.ts`, `kidMenu.ts`)
- **Area:** UX / Stamp Card Modal (`stampCardModal.ts`, `kidMenu.ts`, `style.css`)
- **Symptom:** Clicking the `📊` Details button on the Picture-Book Stamp Card appeared to do nothing, and scrolling revealed cryptic internal Bonding v3 keys (`aerial_melon: 0.8/3`, `Play Pool: 118/140`).
- **Root Cause:** `.stamp-adult-stats` appended below the fold inside a `max-height: min(86dvh, 660px)` scrolling modal without swapping views or scrolling, and rendered raw internal engine keys.
- **Rule (Never Again):** Secondary view toggles inside height-capped modals MUST swap the active body view in place and reset `panel.scrollTop = 0` for immediate above-the-fold feedback; translate all internal metrics into plain-English insights via `buildDinoDetailsModel()`.

---

### 1.4 Gameplay State Machines, Bonding, Playdate & Persistence

### [Updated 2026-12-12] Bonding v3 Care/Groom Bouts, Mood Dominance & Thought-Bubble Lifecycle
- **Area:** Gameplay / Bonding v3 & Moods (`petBrain.ts`, `bondingV3.ts`, `main.ts`, `petCore.test.ts`, `bondingV3.test.ts`)
- **Symptom:** (1) Petting Brachio/Trike/Ptero across head, neck, and body (or clicking Groom) played purrs without earning the `CARE_TOUCH` Cozy Stamp or popping golden `pet_heart` Desires. (2) After satiation/cooldown or high `moods.affection`, an ambient `pet_heart` bubble vanished only while petting and snapped right back upon release in an infinite loop.
- **Root Cause:** Separate `groomBoutSec` vs. `petBoutSec` timers split natural strokes; strict `activeDesireCategory === v3Category` prevented `'groom'` from fulfilling `'pet'`; `pointermove`-only petting dropped pauses/holds; `grantBond()` returned early on `satiated`/`onCooldown` *before* clearing `thought_fulfilled`; `!isCalmForThoughtBubble()` wiped `thoughtSource` with zero cooldown; petting reinforced `moods.affection` (which decayed slower than other moods); `minCooldownSec` blocked active Desires/unearned Stamps; and `pickSuggestedVarietyCategory()` suggested `'pet'` right after `'groom'`.
- **Rule (Never Again):**
  1. Share one unified Care & Cuddle bout timer (`petBoutSec`: `0.55 s` with `0.08 m` travel or `0.75 s` steady rub, `4.5 s` multi-stroke grace — also advancing gently while `SLEEPING`, during `GROOMING_PREEN`, and via 2+ quick pats `registerQuickPat()`) across all petting & grooming zones; treat `'pet'` and `'groom'` as cross-compatible for golden `CARE_TOUCH` Desires and exclude both together in `pickSuggestedVarietyCategory()`.
  2. Drive Desktop & Tablet continuous petting in `requestAnimationFrame` with accumulated pixel travel, `hitTarget` fallback, `380 ms` rub-turnaround grace, and a `>= 320 ms` hold guard so press-and-hold cuddles never trigger a stray `celebrateHop()` on release.
  3. Track `recentThoughtSource` alongside `recentThoughtKind`, set a `>= 5.0 s` cooldown when hiding non-Desire/non-Milestone bubbles on action entry, fulfill matching non-Desire Thought Bubbles + apply per-mood ambient suppression cooldowns (`moodThoughtCooldowns`, e.g. `90 s` for `affectionate`) on **every** completed bout (including `satiated`/`onCooldown`), never let `minCooldownSec` block unearned Daily Stamps or active Desires, and treat `happy_satiated` / `thought_fulfilled` as completed pats in `registerQuickPat()`.

### [Updated 2026-12-13] Multi-Dino Playdate Arbitration, Coordinated States & Cross-Device Parity
- **Area:** Gameplay / Multi-Dino Playdate (`playdateDirector.ts`, `petBrain.ts`, `bubbleSim.ts`, `audioEngine.ts`, `main.ts`)
- **Symptom:** Several Playdate interactions silently failed or aborted: (1) `PlaydateDirector` fired `gather_pose_wave` early while a grounded `ptero_mini` was still in `TAKEOFF`; (2) `Slow-Pet Lullaby` failed to tuck `BUDDY_CUDDLE_JOIN` buddies into a nap; (3) `BUDDY_PASS` lost its receiver lock on frame 1 when `pickBallChaser()` re-picked the passer; (4) `BUDDY_FLYBY` lacked Tablet/Quest 3 Thermal jump-in and got hijacked on frame 1 by `setThermalStimulus()`/`setBubbleStimulus()` (leaving `buddyFlybyTurboActive` stuck `true`); (5) `FLY_PATROL` was excluded from `isCalmForPlaydate()`, `BubbleSim` held stale claims for busy dinos, `BUDDY_FLYBY` starved `BUDDY_SPAR`/`BUDDY_SKY_BOOP`, Quest 3 missed 3 jump-in hooks (`heldItem.kind === 'tambourine'` returned early), and overlapping buddy chirps clipped.
- **Root Cause:** Missing coordinated-state guards across toy setters, `pickBallChaser()`, `isCalmForPlaydate()`, `delayedReaction`, and Quest 3 input handlers, plus un-staggered companion chirps.
- **Rule (Never Again):** Use `PetBrain.isHeadingToGatherPose()` (counting `BUDDY_GATHER_POSE` + `TAKEOFF` toward it) before triggering `gather_pose_wave`; preserve explicit `ballPassTargetId` locks (with TTL) and exclude `BUDDY_PASS`/cooling passers in `pickBallChaser()`; include `BUDDY_CUDDLE_JOIN` and `FLY_PATROL` in calm/delayed reactions (routing airborne `yawn_nap` directly to `toggleNap()`); guard `BUDDY_*` states in every toy stimulus setter and reset `buddyFlybyTurboActive = false` on `startBuddyFlyby()`; only call `BubbleSim.findTargetForSpecies()` when `canTrackOrChaseBubble()` is true and release stale claims; rotate pair chemistry fairly; apply a `90 ms` polyphony stagger via `audio.vocals.playChirp(energy, 'buddy')` with zero-GC `pushSpecies()`/`popSpecies()`; and wire every Playdate jump-in across Desktop, Tablet, AND Quest 3 (`tests/unit/domain/playdateDirector.test.ts`, `tests/unit/sims/bubbleSim.test.ts`).

### [Updated 2026-12-13] Unified `GimmickCoordinator` Lifecycle, Passive Resting Props & `BRAIN_STATE_PRIORITY`
- **Area:** Gameplay / Gimmick Lifecycle & Stimulus Hygiene (`gimmickCoordinator.ts`, `gimmickAdapter.ts`, `petBrain.ts`, `toyManager.ts`, `main.ts`, `tests/unit/domain/gimmickLifecycle.test.ts`, `tests/guardrails/architectureGuardrails.test.ts`)
- **Symptom:** Recurring bugs appeared across newly added toys: (1) resting floor props (Fetch Ball, Tug-of-War Rope, Melon Bowling with 0 standing pins) re-triggered infinite dino chase/nudge/tug loops and kept Amber Treasure glint lights firing indefinitely; (2) scattered ad-hoc `dismiss*IfActive()` helpers across 14+ transition sites in `src/main.ts` drifted across Desktop, Tablet, Quest 3, species switch, profile/egg reset, bedtime, Playdate 2→1 Band Jam exit, and AR/Photo session changes; (3) per-setter inverted `BrainState` denylists (`canStartBubbleChase()`, `setTreasureStimulus()`, `setSnowStimuli()`, `setHandPerchOffers()`) rotted whenever a new `BrainState` (e.g., `TUG_*`) was added, allowing lower-priority toys to hijack `TUG_PULL`, `SLEEPING`, `TRICK`, or `BUDDY_*` choreography.
- **Root Cause:** No single pure-TS lifecycle owner for active/resting/consumable/timed phases, conflict groups, and teardown; direct `toys.hide*`/`clear*` calls scattered in `main.ts`; and hand-written denylists in 12 `PetBrain` stimulus setters.
- **Rule (Never Again):**
  1. Register EVERY interactive toy/gimmick in `GIMMICK_CATALOG` (`src/core/gameplay/gimmickCoordinator.ts`), map every `KidToolId` / `QuickRingAction` exhaustively (`KID_TOOL_TO_GIMMICK` / `QUICK_RING_TO_GIMMICK`), and wire its runtime teardown strictly inside `src/render/toys/gimmickAdapter.ts` (`Record<GimmickId, ...>`). Direct `toys.hide*()` / `toys.clear*()` / `dismiss*IfActive()` bypasses in `src/main.ts` and `src/app/` are banned by CI (`tests/guardrails/architectureGuardrails.test.ts`).
  2. Use first-class `LifecyclePolicy` (`persist_until_switched`, `consumable`, `active_to_passive_rest`, `time_bounded`, `instant_action`): passive resting props (`phase === 'resting'`) ALWAYS return `false` from `gimmicks.canEmitStimulus(id)` (and autonomous Playdate floor follow-ups fire at most `maxAutonomousRestTriggers` times per explicit player drop via `tryConsumeAutonomousRestTrigger()`), and `ToyManager` getters return `null` when resting (e.g., `getMelonStimulus()` when `standing === 0`, `getTugRopeStimulus()` on `'floor_rest'`, `amberLight` off when `!amberFetchable`).
  3. Classify EVERY `BrainState` in exhaustive `STATE_SPECS` (`src/core/brain/stateRegistry.ts`, deriving `BRAIN_STATE_PRIORITY` and `BRAIN_STATE_MORPH_PROFILE`, re-exported by `src/core/brain/petBrain.ts`) so all per-frame stimuli (delivered via `BrainFrameInputs` in `PetBrain.update()`) gate via `canEnterStimulus(priority)` instead of inverted denylists, and route every gimmick teardown (including cancelling mid-`TAKEOFF` targets) through `PetBrain.clearGimmick(id)` (`tests/unit/domain/gimmickLifecycle.test.ts`).

### [2026-12-12] Brachiosaurus Bubble Puff-Back Self-Chase Loop (`spawnedBy`)
- **Area:** Gameplay State Machine / Soap Bubbles (`bubbleSim.ts`, `petBrain.ts`, `main.ts`, `tests/unit/sims/bubbleSim.test.ts`)
- **Symptom:** Blowing Soap Bubbles around Baby Brachiosaurus caused it to pop a bubble, puff 3 giant bubbles, immediately chase and pop its own puffed bubble, and loop forever.
- **Root Cause:** `BubbleSim.spawnBubble()` stored no origin metadata, so Brachio's own slow-rising puffed bubbles were indistinguishable from player-blown bubbles.
- **Rule (Never Again):** Tag dino-spawned bubbles with `spawnedBy: SpeciesId | null` on `BubbleSlot` / `BubbleTarget`, skip `s.spawnedBy === speciesId` inside BOTH `BubbleSim.findTargetForSpecies()` AND `PetBrain.setBubbleStimulus()` (so players and Playdate buddies can still pop them), and gate `brachio_bubble_puff` on `bubblePopSpawnedBy === null` (`tests/unit/sims/bubbleSim.test.ts`).

### [2026-12-02] Wall-Edge Roosts & Clings (`allowWallEdge` & `getCurrentSupportY`)
- **Area:** 3D Flight & Spatial Roosting (`petBrain.ts`, `roomGraph.ts`)
- **Symptom:** Normal cruise flight's `0.28 m` wall padding blocked pterodactyls from reaching wall shelves/window frames (`±2.12 m`), and non-flying floor snaps pulled wall-clinging dinos down to the floor.
- **Root Cause:** `flyToward3D()` unconditionally applied inward wall margins, and non-flying states snapped `y` to `floorY` without checking `currentRoostId` or `WALL_CLINGING`.
- **Rule (Never Again):** Pass `allowWallEdge = true` to `flyToward3D()` during `FLY_TO_ROOST` and `FLY_TO_WALL`, resolve `currentRoostId` inside `getCurrentSupportY(area)`, and exclude `WALL_CLINGING` from floor-snap and level-pitch decay blocks.

### [2026-12-12] `savePlayerProfiles()` Must Preserve All Optional `PetRosterSave` Fields
- **Area:** Persistence (`saveStore.ts`)
- **Symptom:** `normalizeRoster()` loaded `herdFamiliarity` and `playdateMembers`, yet `savePlayerProfiles()` rebuilt `roster` with only `{ activeSpeciesId, displayMode, profiles }`, silently dropping `herdFamiliarity` on every save.
- **Root Cause:** Hand-copied field subset in `savePlayerProfiles()` instead of copying every persisted `PetRosterSave` property.
- **Rule (Never Again):** Whenever adding a persistent field to `PetRosterSave`, update BOTH `normalizeRoster()` AND `savePlayerProfiles()` in `src/core/persistence/saveStore.ts` and add a `savePlayerProfiles → loadPlayerProfiles` round-trip test in `tests/unit/platform/playerProfiles.test.ts` or `tests/unit/domain/playdateDirector.test.ts`.

---

### 1.5 Blender 5.3 Asset Pipeline & Pterosaur Wing Engineering

### [Updated 2026-12-11] Pterosaur Wing Membrane Geometry, Skinning, Non-Inverting PSD & Zero-Flicker Rendering
- **Area:** Blender 5.3 / Three.js `r187` Wing Skinning, Morphs & PBR (`build_ptero_mini.py`, `ptero_animations.py`, `dinoActor.ts`)
- **Symptom:** (1) In folded poses, `ptero_mini`'s humerus, forearm, and wrist pierced straight through the orange wing membrane while the 3-fingered wrist hand twisted inward. (2) During wing spreads (`trick_spin`, `tail_chase`, takeoff, `idle`/`walk` → `run`), the membrane flickered with dark/bright normal flashes, shadow acne, and inverted faces (`758` flipped faces on unfold).
- **Root Cause:** Two-layer (`0.5 mm`-spaced) `DoubleSide` shells Z-fought and shadow-acne-fought when flexing; centerline membrane attachment + rigid `100% wing_hand` trailing-edge weighting swung the trailing edge forward through the arm; an uncapped `16 cm` `wing_fold_drape` PSD inverted membrane normals during unfold; `0.65/0.35` wrist-hand blending twisted the fingers; and hand-keyed `wing_fold_drape` lagged nonlinear quaternion crossfades.
- **Rule (Never Again):**
  1. Build thin wing membranes (`ptero_wing_membranes` & `ptero_propatagium`) as **single-sheet `DoubleSide` parametric quad meshes** (`clean_mesh_geometry(..., recalc_normals=False)`, consistent dorsal `+Z` winding, `mat.use_backface_culling = False`, organic satin `Specular IOR Level 0.36`, `Coat Weight 0.04`, `Coat Roughness 0.62`, never voxel-remeshed). Attach the main patagium strictly along the **posterior (`+Y`) dermal seam**, recessed `2.0–4.5 mm` inside the 4th wing finger (`>= 2.8 mm` solid distal tip), and build the **anterior (`-Y`) propatagium** as a separate arm-locked sheet seated inside the humerus/forearm centerline (`chest`/`wing_upper`/`wing_forearm`, zero `wing_hand` weight).
  2. Pin the articulated 3-fingered wrist hand **`100%` to `wing_forearm_{side}`** (re-pinned after smoothing); skin trailing edges with a **bounded-slope monotonic chord blend (`v * (0.65 + 0.35 * v)`)** across low-angle neighbors (`thigh` restricted to `v > 0.45`, max pairwise fold angle `≤ 99°`); pair with a **strictly monotonic, gentle non-inverting PSD `wing_fold_drape`** (`<= 4.8 cm` delta, smooth `v = 0.00..0.34` ramp, never reversing `push.y` at `v > 0.72`).
  3. Auto-sample `wing_fold_drape` per frame from `min(wing_hand_L, wing_hand_R)` via `smoothstep(68°, 110°)` in `_sample_wing_fold_drape()` AND mirror the exact `smoothstep(1.187, 1.920)` lock live in `DinoActor.update()`, keep wing waves folded around `-102°..-108°`, and assert **0 BVHTree arm-through-membrane hits** across all clips during every `build_ptero_mini.py` run.
  4. In Three.js (`dinoActor.ts`, `toyManager.ts`), set **`receiveShadow = false`** on zero-thickness `DoubleSide` membranes (`castShadow = true`), keep `isMembrane` SSS/backlit translucency **front/back-symmetric (`abs(dot(geometryNormal, ...))`)** and energy-conserving (`membraneSssStrength <= 0.35`, `membraneBackStrength <= 0.55`), and keep near-ground interactive `PointLight`s (`fireflyLight`, `amberLight`) at soft `decay = 1.0` (`intensity <= 0.34`) so `1/d²` spikes never blow out nearby wings.

### [Updated 2026-12-11] Blender 5.3 Headless Metal Fallback, KTX2/Tangents Export, Importer Traps & `tex.flipY = false`
- **Area:** Blender 5.3.1 / glTF 2.0 / Three.js `r187` (`build_*.py`, `glb_ktx2_strip.py`, `palette_atlas.py`, `qa_inspect_glb.py`, `gltfLoaders.ts`, `livingRoomActor.ts`)
- **Symptom:** (1) Headless `BLENDER_EEVEE` segfaulted (`WM_init_gpu_offscreen`) in macOS sandboxed shells where Metal GPU enumeration is blocked. (2) Unmuted NLA tracks evaluated at frame 1 during rest-pose renders. (3) `export_tangents=True` silently omitted `TANGENT` on meshes with even one `>4`-gon, while per-loop swatch UVs tripled `wearables.glb`/`toys.glb` vertex counts. (4) Blender 5.3 KTX2 export retained duplicate PNG fallbacks (`5.4–5.8 MiB`), Blender's `import_scene.gltf` failed to decode embedded KTX2 bufferViews in QA (magenta textures), and Vite dev pre-bundling broke Three.js `KTX2Loader`'s relative `.wasm` URL. (5) glTF-imported meshes defaulted to `QUATERNION` rotation (ignoring `rotation_euler`), included an unlinked 2 m `glTF_not_exported` `Icosphere`, lost per-polygon slots on `materials.clear()`, had shortened leaf-bone tails, and rendered runtime `TextureLoader` maps upside down.
- **Root Cause:** Seatbelt blocks Metal offscreen contexts; MikkTSpace rejects n-gons while `bmesh.to_mesh()` drops shape keys; Blender 5.3 lacks standalone KTX2-only export and embedded KTX2 import; Vite moves pre-bundled `KTX2Loader.js` into `node_modules/.vite/deps/`; and glTF uses top-left UV `V` (`flipY = false`).
- **Rule (Never Again):**
  1. Never unconditionally set `scene.render.engine = "BLENDER_EEVEE"` in headless scripts — gate EEVEE behind `_has_metal_gpu()` (supporting `BLENDER_STUDIO_CPU=1`) with automatic `CYCLES` CPU + OIDN fallback (`samples=16–24, max_bounces=4`), and render rest-pose previews *before* adding NLA tracks (or with all NLA tracks muted).
  2. Before `export_scene.gltf(..., export_tangents=True)` on rigged/morphed meshes, triangulate only `>4`-sided faces in **Edit Mode** (`select_face_by_sides(number=4, type="GREATER")` + `quads_convert_to_tris()` — preserves shape keys & weights!); in `palette_atlas.py`, derive swatch micro-UV offsets deterministically from vertex position `(v.co.x, v.co.y, v.co.z)` so shared vertices stay welded.
  3. After Blender 5.3 KTX2 export, ALWAYS run `strip_ktx2_fallback_images(filepath)` (`blender/scripts/glb_ktx2_strip.py`, 4-byte-aligned BIN, `KHR_texture_basisu` in `extensionsRequired`); keep `_decode_embedded_ktx2_images()` in `qa_inspect_glb.py`; and ALWAYS self-host `public/assets/basis/basis_transcoder.{js,wasm}` with a single shared `KTX2Loader` (`src/render/scene/gltfLoaders.ts`, `setTranscoderPath('./assets/basis/')`, `setWorkerLimit(2)`, precached in `public/sw.js`).
  4. In Blender glTF QA/fit scripts: set `obj.rotation_mode = 'XYZ'` before assigning `rotation_euler`; filter imported meshes to `bpy.context.scene.objects` excluding `hide_render` and `glTF_not_exported`; swap inspection materials in-place on `mesh.materials[i]` (never `materials.clear()`); probe imported leaf-bone axes with a fixed local `+Y` tip vector `(arm.matrix_world @ pb.matrix) @ Vector((0, 0.06, 0))`; and call `arm_obj.update_tag(refresh={"DATA", "TIME"})` + `view_layer.update()` after toggling `nla_track.mute`.
  5. Always set `tex.flipY = false` (alongside `tex.colorSpace = THREE.SRGBColorSpace`) when assigning runtime `TextureLoader` / canvas maps onto Blender-exported glTF meshes.

### [Updated 2026-12-12] Living Room Rug Flushness (`<= 2 mm`), 8-Bit sRGB vs. Float `Image.pixels`, Exploded Cycles AO & Polar Frill Shells
- **Area:** Blender 5.3 / Living Room Diorama & Cycles PBR Sculpting (`build_living_room.py`, `roomWorld.ts`, `build_trike_baby.py`, `qa_inspect_glb.py`)
- **Symptom:** (1) A `+12 mm` braided rug in `living_room.glb` (`+6 mm` in fallback `roomWorld.ts`) buried `ptero_mini`'s `12–15 mm` talons and `DinoActor`'s `y = 3.0 mm` contact shadow across the entire play area. (2) Writing `srgb_to_linear()` into an 8-bit `sRGB` `bpy.data.images.new(..., float_buffer=False)` buffer double-gamma-darkened warm terracotta `4.05×`. (3) Selected-to-active Cycles AO baking left non-active `low` meshes visible to rays, shadowing open beaks. (4) Building wide thin frills from radiating scaled capsules twisted `up_ref` along horizontal cheeks, slicing slits into the mesh.
- **Root Cause:** Rug height exceeded dino contact shadow height; 8-bit `sRGB` `Image.pixels` stores sRGB values (unlike `float_buffer=True` linear buffers); Cycles traces AO rays against all render-visible meshes; and axis-aligned capsule `up_ref` flips discontinuously from `+Z` to `±X`.
- **Rule (Never Again):**
  1. Keep the 3D Living Room braided rug strictly flush (`<= 2.0 mm` in `build_living_room.py` and `roomWorld.ts`, `<= 3.0 mm` CI gate in `tests/guardrails/assetContracts.test.ts`), and keep `-3.0 mm` half-frame floor-contact hard failures across ALL non-airborne clips in `qa_inspect_glb.py`.
  2. Write **direct sRGB `[0..1]`** into 8-bit `sRGB` `float_buffer=False` `Image.pixels` buffers (apply `srgb_to_linear` ONLY for `float_buffer=True` images).
  3. For exploded-isolation Cycles AO bakes, set `hide_render = True` on **both** non-active `high` AND non-active `low` meshes during each part's bake; build wide thin crests/frills as watertight parametric polar quad shells instead of radiating capsules; and call `mesh.data.validate(verbose=False)` before glTF export.

---

### 1.6 Dev Workflow

### [2026-12-01] Dual-Mode Dev Server (`5174` HTTPS for Quest 3 LAN + `5175` HTTP for Embedded Webviews)
- **Area:** WebXR / Dev Workflow (`vite.config.ts`, `package.json`)
- **Symptom:** Opening `http://<mac-ip>` in Meta Quest Browser leaves `navigator.xr === undefined` (WebXR requires HTTPS), while self-signed `@vitejs/plugin-basic-ssl` certs on `https://localhost` are rejected by automated/embedded webviews with `net::ERR_CERT_AUTHORITY_INVALID`.
- **Root Cause:** LAN WebXR requires a Secure Context (`https://`), whereas `http://localhost` is already a W3C Secure Context without TLS warnings.
- **Rule (Never Again):** Keep HTTPS + `host: true` enabled by default (`pnpm run dev` on port **`5174`** for Quest 3 / LAN devices), and preserve `pnpm run dev:http` (`VITE_NO_SSL=1` on port **`5175`**) for zero-friction desktop & automated browser verification.

### [2026-12-13] Oxlint Overrides Replace `no-restricted-imports` & Require `/**` Globs for Nested Folders
- **Area:** Dev Workflow / Architectural Guardrails (`.oxlintrc.json`)
- **Symptom:** Adding a narrower sub-folder override (e.g., `src/core/sims/**/*.ts` or `src/render/audio/**/*.ts`) silently dropped the parent layer's `no-restricted-imports` bans (such as `three` or outer layers), and single-`*` patterns like `../xr/*` failed to reject nested imports such as `../xr/spatial/roomWorld.ts`.
- **Root Cause:** Oxlint merges overrides by **replacing** a rule's options array rather than concatenating parent and child `no-restricted-imports` entries, and single-`*` wildcard patterns only match a single path segment (not `/` separators in nested subdirectories).
- **Rule (Never Again):** In `.oxlintrc.json`, ALWAYS re-include every parent-layer restriction inside every sub-folder `overrides` block that configures `no-restricted-imports`, ALWAYS use recursive `/**` globs (e.g. `../xr/**`, `../../render/**`) for forbidden directories, and empirically verify new import walls against synthetic violation probes.

---

## Section 2: Preventive Guardrails

> Well-known WebXR & Hand-Tracking traps to respect from Day 1. Once confirmed or expanded on hardware, promote or merge into Section 1.

### [Preventive] WebXR `optionalFeatures` vs. `requiredFeatures`
- **Area:** WebXR / Quest 3 (`src/xr/sessions/xrSession.ts`, enforced by `tests/guardrails/architectureGuardrails.test.ts`)
- **Pitfall:** Putting `plane-detection`, `mesh-detection`, `hand-tracking`, or `anchors` inside `requiredFeatures` causes `navigator.xr.requestSession('immersive-ar', ...)` to abort if the user hasn't run Room Setup, denies Space Data permission, or tests on desktop/emulator.
- **Rule:** Keep ONLY `['local-floor']` in `requiredFeatures`. Put all spatial/hand/overlay capabilities in `optionalFeatures` and degrade gracefully via `RoomWorld` tiers.

### [Preventive] Transparent Canvas Required for Color Passthrough
- **Area:** WebXR / Three.js (`main.ts`)
- **Pitfall:** Omitting `alpha: true` on `WebGLRenderer`, setting an opaque `scene.background`, or failing to call `renderer.setClearColor(0x000000, 0)` turns Quest 3 AR passthrough into a solid black VR void.
- **Rule:** Always construct `THREE.WebGLRenderer({ antialias: true, alpha: true })`, leave `scene.background = null` in AR mode, and clear with alpha `0` (attach room/sky backgrounds only in 3D Living Room mode).

### [Preventive] Hand-Pinch Jitter & Erratic Throws
- **Area:** Input / Hand Tracking (`inputAdapter.ts`)
- **Pitfall:** Single-frame thumb-to-index distance causes rapid grab/release flickering; single-frame release velocity launches toys wildly across the room or drops them dead at your feet when pinch opens slightly before release.
- **Rule:** Always use pinch **hysteresis** (start `< 0.025 m`, release `> 0.040 m`), compute throw velocity from a **5-frame rolling weighted average** slightly preceding release, and clamp throw speed to a cozy indoor maximum (`~4.5 m/s`).
