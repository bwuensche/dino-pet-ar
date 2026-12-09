# AR Dino Pet — Learnings & Mistake Prevention Log

> **MANDATORY RULE FOR EVERY SESSION:**
> 1. **Read this entire file before writing code, changing XR settings, or running Blender scripts.**
> 2. **Whenever you hit a bug, Quest 3 hardware surprise, Blender export glitch, performance drop, or UX snag**, append an entry to **Section 1 (Verified Project Learnings)** immediately after fixing it so we **never repeat the same mistake twice**.
> 3. Keep entries concise, concrete, and actionable — every entry must end with a clear **Rule / Fix**.

---

## Entry Template

```markdown
### [YYYY-MM-DD] <Short Descriptive Title>
- **Area:** WebXR / Quest 3 / Three.js / Blender / Input / Spatial / UX / Audio
- **Symptom:** What went wrong or surprised us.
- **Root Cause:** Why it actually happened.
- **Rule (Never Again):** The concrete guardrail, check, or pattern to follow going forward.
```

---

## Section 1: Verified Project Learnings *(Encountered During Implementation)*

### [2026-12-01] `npm` Disabled on Dev Machine — Use `pnpm` + `pnpm-workspace.yaml` `allowBuilds`
- **Area:** Dev Workflow / Tooling
- **Symptom:** Running `npm install` exits with code 2 (`npm is disabled on this machine. Use pnpm instead`). Then `pnpm install` (pnpm v12.25.1) failed with `ERR_PNPM_IGNORED_BUILDS` for `esbuild`, and ignored `"pnpm.onlyBuiltDependencies"` in `package.json`.
- **Root Cause:** Local dev machine enforces `pnpm` v12+, which reads build script approvals from `pnpm-workspace.yaml` under `allowBuilds: { esbuild: true }`.
- **Rule (Never Again):** Always use `pnpm` (`pnpm install`, `pnpm run ...`, `./node_modules/.bin/...`) and keep `allowBuilds` configured in `pnpm-workspace.yaml`.

### [2026-12-01] Blender 5.2.2 LTS Slotted Actions, NLA Preview Pose & Workbench Material Color
- **Area:** Blender / Asset Pipeline
- **Symptom:** (1) `mat.use_nodes = True` emits a Blender 6.0 deprecation warning. (2) Workbench studio preview rendered completely gray even though Principled BSDF colors were set. (3) Preview rendered the curled-up `hatch_pop` pose instead of neutral idle because `hatch_pop` was the last unmuted NLA track at frame 1. (4) Flipping eyelid rest rotation sign (`-0.72` vs `+0.82` around X) tilted eyelids forward over the eyeballs instead of tucking them behind the brow.
- **Root Cause:** Blender 5.x enables shader nodes by default, Workbench `MATERIAL` color mode reads `mat.diffuse_color`, Blender 4.4+/5.x Actions use `action.slots`, and unmuted NLA tracks evaluate at frame 1 during renders.
- **Rule (Never Again):** Always set `mat.diffuse_color = rgba` alongside `Principled BSDF` Base Color, omit `mat.use_nodes = True`, assign an `OBJECT` slot on new Blender 5.x `Action`s before keyframing, render rest-pose previews *before* adding NLA tracks, and visually inspect the rendered preview after every mesh/rig change.

### [2026-12-01] Dual-Mode Dev Server (HTTPS for Quest 3 LAN + Optional HTTP for Embedded Desktop Webviews)
- **Area:** WebXR / Dev Workflow
- **Symptom:** Vite's self-signed `@vitejs/plugin-basic-ssl` cert works on Meta Quest Browser (with one-time proceed click) and normal desktop browsers, but automated/embedded webview browsers reject self-signed TLS with `net::ERR_CERT_AUTHORITY_INVALID` and show no bypass UI.
- **Root Cause:** Embedded webviews strictly enforce CA trust on `https://localhost`, whereas `http://localhost` is already a W3C Secure Context without TLS warnings.
- **Rule (Never Again):** Keep HTTPS enabled by default (`pnpm run dev` on port `5174` for Quest 3 LAN), and preserve `pnpm run dev:http` (`VITE_NO_SSL=1` on port `5175`) for zero-friction desktop/automated browser verification.

### [2026-12-01] Obstacle Clamp Must Filter Out-of-Room Push-Out Sides
- **Area:** Spatial / `roomGraph.ts`
- **Symptom:** Unit test `clamps walkable waypoints around furniture obstacles` caught that pushing a point inside a wall-adjacent sofa (`z = -1.5`) toward the nearest obstacle edge pushed it behind the room wall or right onto the inclusive boundary, failing `isPointWalkable`.
- **Root Cause:** Naive shortest-axis AABB ejection didn't filter candidate edges against the room's inner wall bounds or add an epsilon offset past the inclusive obstacle edge.
- **Rule (Never Again):** When ejecting coordinates from furniture AABBs in `roomGraph.ts`, generate all 4 edge candidates offset by `eps = 1e-3`, filter to candidates strictly inside room walls, and pick the closest valid side.

### [2026-12-01] Dropped Fetch Ball Must Separate "Visible" from "Fetchable" State
- **Area:** Gameplay State Machine / `toys.ts` & `petBrain.ts`
- **Symptom:** After the dino dropped the fetch ball at the player's feet (`FETCH_RETURN -> ball_drop`), it immediately re-entered `FETCH_CHASE` on the next frame, picked up the ball `0.24 m` away, and oscillated `FETCH_RETURN <-> HAPPY_HOP` while farming Bond XP continuously.
- **Root Cause:** `ToyManager.getBallStimulus()` exposed any visible non-carried ball as an active fetch target, and `PetBrain.setBallStimulus()` interrupted `HAPPY_HOP` immediately without a drop cooldown.
- **Rule (Never Again):** Keep a distinct `ballFetchable` flag on `ToyManager` (`true` only on user throw, `false` on dino drop) AND keep a defensive `ballDropCooldown` + `HAPPY_HOP` guard in `PetBrain` backed by a Vitest regression test.

### [2026-12-01] Upright Counter-Rotated Socket Anchors Prevent Tilted Wearables Across Bone Rolls
- **Area:** Three.js / Blender Rigging (`dinoActor.ts`)
- **Symptom:** Socket bones in Blender (`socket_hat`, `socket_neck`) point along arbitrary tail directions (e.g., `socket_neck` points forward along `-Y` instead of up `+Z`), so parenting upright `.glb` accessories directly to bones tilts them sideways.
- **Root Cause:** glTF bone local `+Y` aligns along each bone's head-to-tail axis, which varies per socket.
- **Rule (Never Again):** On load in rest pose, create an upright child anchor group on each socket bone and set `anchor.quaternion.copy(boneRestWorldQuat).invert()` (relative to actor root). Upright wearables mounted inside that anchor sit cleanly upright and survive future Milestone 5 mesh/rig swaps with zero manual Euler tweaks.

### [2026-12-01] Reset Unkeyframed Bones to Rest Quaternion Before `AnimationMixer.update()`
- **Area:** Three.js Animation / `dinoActor.ts`
- **Symptom:** During `IDLE`, `HAPPY_HOP`, and `TRICK`, additive `lookAt` (`neckBone.rotation.x -= lookPitch * 0.35`) accumulated every frame until the dino's neck bent ~90° backward toward the ceiling and tilted the Explorer Hat behind its head.
- **Root Cause:** Clips that only keyframe `head` (not `neck`) do not overwrite `neckBone.quaternion` during `mixer.update(dt)`, so adding to `neckBone.rotation` integrates continuously across frames.
- **Rule (Never Again):** Snapshot `neckRestQuat` and `headRestQuat` right after `.glb` load, restore both right *before* `mixer.update(dt)` every frame, and multiply a clamped additive `lookAt` quaternion afterward.

### [2026-12-01] Blender `img.pixels` Linear Color Space & Hollow Curved Eyelid Shells
- **Area:** Blender 5.2 / Hero PBR Baking (`build_rex_baby.py`)
- **Symptom:** (1) `numpy`-baked painterly textures looked washed-out pastel when written as sRGB floats into `bpy.data.images.pixels`. (2) Flattening the bottom hemisphere of a UV-sphere eyelid left an internal flat disc that clipped jaggedly across the front iris.
- **Root Cause:** Blender's `Image.pixels` float buffer expects linear light values (which the glTF exporter encodes to sRGB PNG), and deleting the lower vertices of the eyelid sphere produces a clean single-surface cap with zero interior disc.
- **Rule (Never Again):** Always apply `srgb_to_linear` before writing `numpy` arrays to `img.pixels`, and sculpt open eyelids as hollow upper-dome caps tilted backward (`-X`) into the brow socket with `~2 mm` radial clearance over the eyeball and `Roughness ≈ 0.14` on eyeballs (avoiding blocky area-light reflections over painted Pixar catchlights).

### [2026-12-01] Never Reset Non-Looping Three.js `AnimationAction` Every Frame (`clipNonce` Pattern)
- **Area:** Three.js Animation / `dinoActor.ts` & `petBrain.ts`
- **Symptom:** All one-shot clips (`trick_rawr`, `happy_hop`, `sneeze_puff`, `eat_chomp`, etc.) appeared frozen at frame 0 in Three.js even when their Blender NLA tracks had full jaw/body motion.
- **Root Cause:** `DinoActor.playClip()` returned early only for `LOOPING_CLIPS.has(name)`, while `update()` called `playClip(snapshot.clip)` every animation frame—calling `action.reset().play()` on non-looping clips 60–90 times per second!
- **Rule (Never Again):** Emit a monotonic `clipNonce` on `BrainSnapshot` whenever `PetBrain` explicitly starts/restarts an action, and guard `playClip()` with `if (currentClip === name && (isLoop || currentClipNonce === clipNonce)) return;`. Also always verify Blender local bone axis signs via a quick script probe (`jaw` `+X` opens downward, `eyelid_L/R` `+X` closes downward) and render a mid-roar EEVEE check!

### [2026-12-01] Held AR Treats Must Check 3D Mouth Height & Support Tap/Touch Carry + Occlusion Grace
- **Area:** Quest 3 Hand Tracking & Gameplay (`petBrain.ts`, `main.ts`, `toys.ts`)
- **Symptom:** (1) Selecting a Dino-Biscuit from the Palm-Up Quick Ring at chest height while standing near the dino caused the dino on the floor to eat it immediately without the user ever holding or lowering it to the dino. (2) Touching or quick-tapping a menu icon or brief hand-over-hand occlusion dropped/flung the item on the next frame. (3) After fetch return, the dropped ball on the floor couldn't be grabbed again directly.
- **Root Cause:** `PetBrain` `SEEK_TREAT` checked only 2D `(x, z)` distance and ignored `treat.y`; `main.ts` required continuous uninterrupted pinch from frame 0 and had no floor-ball pickup handler.
- **Rule (Never Again):** Always gate treat consumption on **3D vertical mouth reach** (`treat.y <= dino.y + 0.44 * scale`) plus a `0.4s` grab grace timer (making the dino wait politely looking up at the held treat!), support both **pinch-hold** and **touch/quick-tap carry** with a `280ms` hand-occlusion grace buffer, and handle both direct-reach and standing ray-pinch floor ball pickup before empty-hand floor beckoning.

### [2026-12-01] Slice Quest 3 `global mesh` & Planes into a 2D `BlockedGrid` + Never Return `[goal]` on Failed A*
- **Area:** Quest 3 Spatial Room Mesh & Pathfinding (`roomWorld.ts`, `roomGraph.ts`, `petBrain.ts`)
- **Symptom:** The dino walked straight through real-world furniture and obstacles in Quest 3 AR.
- **Root Cause:** (1) Quest 3 `mesh-detection` reports most real furniture & walls inside a unified `'global mesh'` semantic label, which was filtered out by `FURNITURE_LABELS`. (2) `detectedPlanes` were only processed when meshes changed and ignored non-floor planes. (3) `findFloorPath` returned `[goal]` directly when A* couldn't reach a walled-off goal, telling the dino to walk straight through the barrier.
- **Rule (Never Again):** Always run a two-pass spatial sync (Pass 1: finalize `floorY` from `'floor'` planes/meshes; Pass 2: slice ALL non-floor mesh triangles & plane edges inside the dino height band `[floorY + 0.07, floorY + 0.58]` into a pure-TS `BlockedGrid` inflated by dino radius), return the closest reachable cell on failed A*, use `stepFloorSafe` sliding movement, and replan dynamically if a scanned obstacle blocks the active path.

### [2026-12-01] Blender `align_roll((0,0,1))` on `-Y` Bones Flips `jaw` Axis + `export_scene.gltf` Leaves Stale Pose
- **Area:** Blender 5.2 / Rigging & Photorealistic Pterosaur (`build_ptero_mini.py`, `ptero_animations.py`)
- **Symptom:** (1) Calling `b.align_roll((0, 0, 1))` on `-Y`-facing `jaw` and `eyelid_L/R` flipped local `+X` to world `-X`, so `+rotX` rotated the lower mandible *upward* through the skull instead of downward. (2) Running `bpy.ops.export_scene.gltf` before post-export EEVEE preview renders left `jaw` at its last animated NLA angle when rendering clips that did not keyframe `jaw`. (3) Voxel-remeshing thin wing membranes or high-seg end-cap spheres on tiny claws/toes bloats triangles past 20k.
- **Rule (Never Again):** On `-Y`-facing `jaw` and `eyelid_L/R` bones, use `align_up=(0, 0, -1)` (or default roll) AND assert `jaw_open_z < jaw_rest_z - 0.02` in `build_*.py`; always reset all `pose.bones` transforms before each post-export EEVEE preview render; build thin wing membranes as dedicated parametric quad surfaces in an outstretched rest pose with low-seg tiny claws/toes so total stays `≤ 20k` tris (`17,432` tris on `ptero_mini.glb`).

### [2026-12-02] Dual-Hand Perch Shuttling Needs Anti-Ping-Pong Latch & Left-Hand Menu Disambiguation
- **Area:** Quest 3 Hand Tracking & Falconry AI (`inputAdapter.ts`, `petBrain.ts`)
- **Symptom:** Supporting bare-hand perching on *both* hands for Two-Hand Shuttling risks two UX bugs: (1) holding the left palm up toward the face to open the 3D Quick Ring could simultaneously invite a left-hand landing, and (2) keeping both hands raised after the pterodactyl shuttles from Right → Left could make it ping-pong endlessly back and forth every cooldown tick.
- **Rule (Never Again):** Gate left-hand `perchOfferHeld` on `!isPalmUp` (palm-up facing headset = Quick Ring; palm held outward flat = Left Hand Perch), and latch `otherHandOfferedOnLand` on landing in `PetBrain` so a shuttle back only fires after the previously occupied hand is lowered and re-offered (verified by Vitest unit test).

### [2026-12-02] Wall-Edge Roosts & Clings Must Relax `flyToward3D` Wall Padding and Guard `getCurrentSupportY`
- **Area:** 3D Flight & Spatial Roosting (`petBrain.ts`, `roomGraph.ts`)
- **Symptom:** Normal cruise flight pads `(x, z)` inward by `0.28m` from `playArea` walls so the pterodactyl never clips walls, and non-flying states snap `this.y = getCurrentSupportY(area)` every frame—which would block reaching wall-mounted shelves/window frames (`±2.12m`) or snap a wall-clinging dino down to the floor.
- **Rule (Never Again):** Pass `allowWallEdge = true` to `flyToward3D()` during `FLY_TO_ROOST` and `FLY_TO_WALL`, resolve `currentRoostId` inside `getCurrentSupportY(area)`, and exclude `WALL_CLINGING` from the floor-snap and level-pitch decay blocks.

### [2026-12-02] Quest 3 Invisible-Model Traps: Empty `XRMesh` `Box3` (`NaN`), `'global mesh'` Occlusion & Non-Finite Pose Latch
- **Area:** Quest 3 WebXR / Spatial Occlusion / Pose Stability (`roomWorld.ts`, `petBrain.ts`, `dinoActor.ts`, `inputAdapter.ts`)
- **Symptom:** After playing with the Mini Pterodactyl on Quest 3 for a while, the 3D model became invisible while hand-anchored gimmick effects (sparkles, thermal rings, hoops, fish) remained visible.
- **Root Cause:** Three compounding issues: (1) Empty/transient Quest 3 `XRMesh` bounding boxes yield `min=+Infinity, max=-Infinity` so `(min+max)*0.5 = NaN` poisoned `playArea` and permanently latched `PetBrain` recursive lerps (`x += (target - x) * blend`) to `NaN`. (2) Rendering Quest 3's coarse `'global mesh'`, `'wall'`, and `'ceiling'` shells as invisible depth-mask occluders (`occ.visible = label !== 'floor'`) could erase a flying/wall-clinging pterodactyl behind inward-bulging scan triangles. (3) `DinoActor` didn't restore wing rest quaternions before `mixer.update(dt)`, stop lingering third-party fade actions, or guard `lookYaw/lookPitch` against `NaN` latching.
- **Rule (Never Again):** Guard every `XRMesh`/`XRPlane` `Box3` with `isFiniteBox()`, exclude `'global mesh'` / walls / ceiling from depth-mask occlusion (keep them strictly for `BlockedGrid` collision & debug wireframe), reject non-finite XR poses in `inputAdapter.ts`, run `sanitizePose()` self-healing every tick in `PetBrain`, and snapshot/restore all procedurally overlaid bones in `DinoActor`!

### [2026-12-02] Atomic `DinoActor.load()` & Quick Ring `species` Switch in AR
- **Area:** Multi-Species Switching / Quest 3 Quick Ring UX (`dinoActor.ts`, `main.ts`, `quickRing.ts`)
- **Symptom:** Tapping the **2 Eggs (`species`)** icon on the Quest 3 Quick Ring made the Mini Pterodactyl disappear: (1) `DinoActor.load()` called `disposeCurrentModel()` *before* `await loader.loadAsync()`, so any fetch glitch left `modelRoot = null` while `brain` stayed active; (2) switching to an unhatched Baby T-Rex placed its egg back at `nestPos` (potentially behind the player) and locked the Quick Ring during `EGG_IDLE` so the player couldn't switch back without finding & hatching the egg.
- **Rule (Never Again):** Always `await loader.loadAsync()` *before* calling `disposeCurrentModel()` and mutating `roster.activeSpeciesId`; reposition the nest/dino in front of the player when switching species in AR far from `nestPos`; allow the Quick Ring's `species` slot to stay accessible during `EGG_IDLE`; and require a longer `380ms` touch dwell on `species` to prevent accidental switches.

### [2026-12-02] Handheld Tablet AR `dom-overlay`, `beforexrselect` & Three.js Single-Camera `projectionMatrixInverse`
- **Area:** WebXR / Handheld Android AR / Three.js (`xrSession.ts`, `tabletArHud.ts`, `main.ts`)
- **Symptom:** (1) Opening the app on an Android tablet entered `immersive-ar` and showed the dino, but had no menu and ignored touch input because `'dom-overlay'` wasn't requested and DOM pointer events were disabled during AR. (2) In Three.js `WebXRManager.updateCamera()`, the single-camera handheld AR branch copies `cameraL.projectionMatrix` to `cameraXR.projectionMatrix` without updating `projectionMatrixInverse`, which can misalign `Raycaster.setFromCamera()` on handheld screens. (3) Tapping HUD buttons inside a WebXR `dom-overlay` can leak a `selectstart` event into the 3D scene unless cancelled.
- **Rule (Never Again):** Request `'dom-overlay'` only in `optionalFeatures` (with fallback retry without `domOverlay`), auto-detect handheld AR via `session.interactionMode === 'screen-space'` / `domOverlayState.type === 'screen'` (leaving Quest 3 untouched), call `subCam.projectionMatrixInverse.copy(subCam.projectionMatrix).invert()` before `raycaster.setFromCamera()` in handheld AR, cancel `beforexrselect` + stop `pointerdown` propagation on all HUD controls, and guard WebXR `selectstart` when `tabletOverlayActive` is true so touches never double-fire.

### [2026-12-02] Handheld AR Off-Screen Beckoning Blocked by Fixed `1.75m` Playpen & Unlabeled ARCore Planes
- **Area:** Handheld Tablet AR / Spatial (`roomWorld.ts`, `roomGraph.ts`, `main.ts`)
- **Symptom:** Turning or walking with an Android tablet to look at an area where the dino was off-screen and tapping a spot on the floor failed to bring the dino over.
- **Root Cause:** Three compounding issues: (1) `configureArMode()` locked `playArea` to a fixed `±1.75 m` box around the original `nestPos`, so `clampToPlayArea` clamped distant taps back to the off-screen box edge; (2) `roomWorld.updateArSpatialData()` also ran on Android ARCore, where `detectedPlanes` lack `'floor'` semantic labels and could lock `tier = 'ar_room_scan'` with phantom obstacles inside the tiny box; (3) rays aimed near/above the horizon missed `floorHitPlane` entirely.
- **Rule (Never Again):** Keep Quest 3 `updateArSpatialData()` exclusive to headset AR (`!isHandheldAr`), keep a `60m × 60m` `floorHitPlane` centered under the player in handheld AR, resolve near/above-horizon taps onto `floorY` (`resolveTabletFloorPoint`), dynamically expand the open AR playpen via `expandPlayAreaToInclude` / `ensureArPlaypenIncludes`, and run dedicated `updateHandheldSpatialData()` (height-classified unlabeled ARCore planes + multi-hit TTL CPU `depth-sensing` `DepthObstacleMap` with dino/nest exclusion radii) while keeping `tier = 'ar_playpen'` so furniture/obstacles are detected without trapping off-screen movement.

### [2026-12-02] Android Chrome WebXR ARCore `SurfaceView` Orientation Lock Limitation
- **Area:** WebXR / Android Chrome / Three.js (`main.ts`, `style.css`)
- **Symptom:** Starting Handheld AR on an Android tablet in horizontal mode and rotating to vertical (or vice versa) stretches the `dom-overlay` menu across the full rotated screen, while Chrome's native AR camera window remains cropped to half the screen — and returns to full screen when rotated back.
- **Root Cause:** Verified on physical Android tablet hardware: Chrome Android creates its native ARCore `SurfaceView` at the orientation active when `requestSession('immersive-ar')` starts and does **not** resize that `SurfaceView` mid-session on tablet rotation (even after rebuilding `XRWebGLLayer`/`XRProjectionLayer` via `session.updateRenderState` / `renderer.xr.setSession`, and `screen.orientation.lock()` is ignored inside WebXR `dom-overlay`). Additionally, mutating a button's `textContent` every animation frame cancels mobile touch clicks.
- **Rule (Never Again):** Keep `renderer.setSize(w, h, false)` + `:xr-overlay` CSS + passive `(fbW, fbH)` viewport sync (from both `baseLayer` and `xrCam.cameras[0].viewport`) so dynamic resizing works if/when Chromium fixes ARCore `SurfaceView` rotation; never mutate interactive button DOM inside `setAnimationLoop`; and on orientation mismatch, show a clean one-time hint (`Rotate back, or tap ✖️ & Start AR to switch orientation`) so users know immediately why and how to switch orientations cleanly.

### [2026-12-02] Three.js r170 `WebXRManager` Crashes XR Loop on `cpu-optimized` `depth-sensing` + Per-Frame Button `textContent` Guard
- **Area:** WebXR / Three.js r170 / Android Tablet (`xrSession.ts`, `roomWorld.ts`, `tabletArHud.ts`)
- **Symptom:** After adding optional `'depth-sensing'` (`cpu-optimized`) to handheld AR, opening AR hung/froze and buttons (including `📍 Place Nest Here!`) stopped reacting.
- **Root Cause:** (1) Three.js r170 `WebXRManager.onAnimationFrame` unconditionally calls `glBinding.getDepthInformation(views[0])` whenever `session.enabledFeatures.includes('depth-sensing')`, throwing `TypeError` (when `glBinding === null` on `XRWebGLLayer`) or `InvalidStateError` (when configured as `cpu-optimized` instead of `gpu-optimized`), crashing the XR animation loop before user callbacks run; (2) `TabletArHud.setPlacementMode()` overwrote `placeConfirmBtn.textContent` every animation frame, which cancels touch `click` events on Android Chrome.
- **Rule (Never Again):** Never include `'depth-sensing'` in `requestSession()` with Three.js r170 (use ARCore `plane-detection` + viewer `hit-test` obstacle sampling into `DepthObstacleMap` instead—works crash-free on 100% of ARCore tablets!); and ALWAYS diff/cache state before mutating button `textContent` or HUD DOM inside methods called from `setAnimationLoop`.

### [2026-12-02] iPhone / iPad Safari Camera AR & Narrow-Viewport `TabletArHud` Guardrails
- **Area:** iOS / iPadOS Safari / Camera AR / Responsive UI (`cameraArMath.ts`, `cameraArSession.ts`, `roomWorld.ts`, `style.css`)
- **Symptom:** Four subtle traps when bringing the shared web app to iPhone & iPad: (1) iPadOS 13+ Safari reports a `Macintosh` desktop UA (so UA-only checks miss iPads); (2) calling `DeviceOrientationEvent.requestPermission()` *after* `await getUserMedia()` loses iOS Safari's transient user gesture; (3) `roomWorld.reticle` has `matrixAutoUpdate = false` and `getReticlePosition()` checks `lastReticleValid`, so setting `reticle.position` directly fails to move/read the reticle in non-WebXR Camera AR; (4) on narrow `390px` iPhone portrait screens, placing `🎭 Fun` at the end of a scrolling `.tab-dock` pushes `🎭 Fun` offscreen until scrolled.
- **Rule (Never Again):** Detect iPadOS via `Macintosh`/`MacIntel` + `maxTouchPoints > 1`, invoke `DeviceOrientationEvent.requestPermission()` synchronously *before* awaiting `getUserMedia()` (with `playsinline` + `muted` on the camera `<video>`), use `roomWorld.setManualReticlePosition()` for non-WebXR reticle placement, and keep `.tab-fun-btn` pinned with `position: sticky; right: 0;` + `100dvh` safe-area layout so `🎭 Fun` is always immediately accessible on iPhone portrait!

### [2026-12-02] Quadruped `-Y` Axial Bones Need `align_up=(0, 0, -1)` + `.tool-btn.hidden` CSS Rule
- **Area:** Blender 5.2 Rigging & Desktop HUD CSS (`trike_animations.py`, `build_trike_baby.py`, `style.css`)
- **Symptom:** (1) On the quadruped `trike_baby` rig, setting `align_up=(0, 0, 1)` on `-Y`-facing axial bones (`hips`, `spine`, `chest`, `neck`, `head`) flipped local `+X` to world `-X`, causing `+rotX` in `spar_paw` to tilt the head UP toward the ceiling instead of bowing DOWN! (2) Toggling `.classList.toggle('hidden', ...)` on Desktop `.tool-btn` elements did not hide species-exclusive tools because `style.css` defined `.tab-tool-btn.hidden` and `.hud-btn.hidden` but omitted `.tool-btn.hidden { display: none; }`.
- **Root Cause:** Same `-Y` bone roll sign flip as `jaw`/`eyelid_L/R` applies to any horizontal `-Y`-facing quadruped spine/neck/head chain; and `.tool-btn` had no `.hidden` utility rule in `style.css`.
- **Rule (Never Again):** For ANY horizontal `-Y`-facing bone chain (`hips`..`head`, `jaw`, `eyelid_L/R`), use `align_up=(0, 0, -1)` AND assert both `jaw_open_z < jaw_rest_z - 0.02` and `head_bow_z < head_rest_z - 0.02` in `build_*.py`; and always verify species-filtered HUD buttons visually in Desktop Preview (keeping `.tool-btn.hidden { display: none; }` in `src/style.css`).

### [2026-12-02] Quest 3 Stereo Soap Bubbles Must Avoid `transmission` & Multi-Dino Audio Needs Per-Call Voice Routing
- **Area:** Three.js / Quest 3 Stereo Performance / Multi-Dino Playdate (`bubbleRenderer.ts`, `audioEngine.ts`, `dinoActor.ts`)
- **Symptom:** (1) Rendering translucent soap bubbles with `MeshPhysicalMaterial({ transmission > 0 })` triggers an extra full-resolution scene transmission render pass in Three.js, slashing Meta Quest 3 stereo FPS. (2) Running 2–3 hatched species simultaneously in Playdate Mode while mutating a single global `AudioEngine.voicePitch` makes non-lead dinos sound like the lead species and causes overlapping chirps to clip; loading `wearables.glb` independently per `DinoActor` also wastes bandwidth & GPU memory.
- **Rule (Never Again):** Render shimmering AR bubbles in a single `THREE.InstancedMesh` using a lightweight custom Fresnel `ShaderMaterial` (`transparent: true, depthWrite: false`, zero transmission pass); wrap multi-companion event audio in `audio.withSpeciesVoice(pitch, isPtero, fn)` with a `90 ms` polyphony stagger (`canPlayBuddyChirp()`); and share loaded `wearables.glb` prototypes across Playdate `DinoActor` instances via `shareWearablesFrom()`.

### [2026-12-03] Blender 5.2 glTF Importer Helper `Icosphere`, Multi-Material Slot Swaps & Leaf-Bone Axis Probes
- **Area:** Blender 5.2 / Asset QA Harness (`qa_inspect_glb.py`)
- **Symptom:** (1) Iterating `bpy.data.objects` after `bpy.ops.import_scene.gltf()` picks up an unlinked `glTF_not_exported` 2 m bone-shape `Icosphere`, skewing triangle counts (`+80` tris), bounding boxes (`min_z = -1.0 m`), and auto-framed cameras. (2) Calling `mesh.materials.clear()` to render temporary clay/UV-checker overlays wipes per-polygon `material_index` assignments back to `0`. (3) glTF doesn't store leaf-bone tail lengths, so measuring `pb.tail.z` on an imported `jaw` bone gives smaller deltas than in the source `.blend`.
- **Rule (Never Again):** Filter imported meshes to `bpy.context.scene.objects` excluding `hide_render` and `glTF_not_exported` collections; swap temporary inspection materials in-place on `mesh.materials[i]` (never `materials.clear()`); probe imported bone axis signs using a fixed local `+Y` tip vector (`(arm.matrix_world @ pb.matrix) @ Vector((0, 0.06, 0))`); ALWAYS call `arm_obj.update_tag(refresh={"DATA", "TIME"})` + `bpy.context.view_layer.update()` after toggling `nla_track.mute` before reading `evaluated_get(deps)` meshes or bone matrices; and always transform world-space hip offsets into bone-local space (`pb.location = pb.bone.matrix_local.to_3x3().inverted() @ Vector(world_loc)`) so vertical `hips` bones bounce along world `+Z` instead of sliding along `-Y`!

### [2026-12-03] Bipedal Skinning & UV Pitfalls Caught by Studio QA (`build_rex_baby.py`)
- **Area:** Blender 5.2 / Skinning, Eyelids & UVs (`build_rex_baby.py`, `rex_animations.py`)
- **Symptom:** Visual QA sheets and Quest 3 testing caught four subtle bugs: (1) `vertex_group_smooth` bled `chest` weight into stubby fingertips while hand claws stayed `1.0 forearm`, detaching floating teal claw dots during `trick_rawr`; (2) assigning `z < 0.095` unconditionally to `thigh_L/R` put opposite thigh weights on the front-center lower belly (`x ≈ 0`), causing an ugly crease/pinch in `stalk_crouch`, `walk`, and `run`; (3) linear planar eyeball UVs (`0.5 + lx * 0.54`) clamped to `[0.005, 0.995]` collapsed `100` equator triangles to zero UV area; (4) cutting upper eyelid shells short behind the top pole (`y >= -0.15`) and using a brighter flat BSDF eyelid color than the AO-shaded `sRGB` skin texture caused closed eyelids to look like a pale eyeball with only a lower lid when viewed from high Quest 3 standing height during `tickle_squirm`.
- **Rule (Never Again):** Re-pin rigid accessory attachment regions (distal fingers) after weight smoothing; shield the center-front lower belly (`|x| < 0.044`, `y < -0.016`) onto `hips`; unwrap all custom `bmesh` detail geometry before `join()`; use smooth `math.tanh` compression on planar eyeball UVs for `0` zero-area UV triangles; make both the eyeball and rotating upper eyelid **strictly concentric circles in the `(Y, Z)` rotation plane** with `≥ 1.6 mm` invariant radial clearance (an oval eyelid rotating around `X` over a taller oval eyeball dips inside the eyeball and looks "partly transparent"!), extend upper eyelid hoods deep back into the brow (`y >= -0.82`), match `mat_eyelid` to the exact rendered linear brow-skin tone, assert minimum eyelid clearance across `0°..86°`, and always render a high-angle standing Quest 3 POV preview of closed-eye upward-looking clips (`tickle_squirm`).

### [2026-12-03] Blender 5.2 8-Bit sRGB `Image.pixels`, Exploded-Isolation Jaw AO & Parametric Frill Shells (`build_trike_baby.py`)
- **Area:** Blender 5.2 / Cycles PBR Baking & Sculpting (`build_trike_baby.py`, `trike_animations.py`)
- **Symptom:** Three subtle defects surfaced during the `trike_baby.glb` studio upgrade: (1) Writing `arr_srgb_to_lin()` into an 8-bit `sRGB` `bpy.data.images.new(..., float_buffer=False)` buffer double-gamma-darkened warm terracotta orange `(0.76, 0.37, 0.135)` into brick-red and dropped skin luminance `4.05×` below linear `hex_rgba` flat eyelid materials; (2) During Cycles selected-to-active `AO` baking of `[body_low, jaw_low]`, hiding only `body_high` still left `body_low` visible to AO rays, casting a dark closed-mouth shadow onto the lower parrot beak tip whenever the mouth opened; (3) Building a wide head frill from radiating scaled capsules (`scale_xy=(1.42, 0.56)`) twisted the capsule `up_ref` frame along the horizontal cheek sides, slicing thin slits into the frill and triggering a glTF invalid-mesh warning.
- **Root Cause:** Blender 5.2 8-bit sRGB `Image.pixels` buffers store sRGB-encoded values (unlike float buffers), Cycles traces AO rays against all render-visible meshes (both high and low), and axis-aligned capsule `up_ref` cross products flip orientation as rays sweep from vertical (`+Z`) to horizontal (`±X`).
- **Rule (Never Again):** Write direct sRGB `[0..1]` values into 8-bit sRGB `bpy.data.images.new` buffers (so warm palettes stay hue-accurate and flat `hex_rgba` eyelids hit `~1.0×` luminance parity naturally); perform exploded-isolation Cycles AO bakes by setting `hide_render = True` on **both** non-active high AND non-active low meshes during each part's bake; build wide thin crests/frills as smooth watertight parametric polar quad shells instead of radiating capsules, and call `mesh.data.validate(verbose=False)` before glTF export.

### [2026-12-04] Handheld & Quest 3 Room Scan Gaps (`maxBandHeight`, Floor-First Calibration, Solid Fill & Quest `'global mesh'` Surfaces)
- **Area:** Spatial AR / Android ARCore / Meta Quest 3 (`roomWorld.ts`, `depthObstacles.ts`, `roomGraph.ts`, `roomScanPanel3D.ts`)
- **Symptom:** Guided Room Scan only partially detected real furniture on Android tablets (missing walls/counters, misclassifying floor ripples before floor lock, leaving hollow interiors in wide beds/sofas) and Quest 3 rooms with only a unified `'global mesh'` (no manually labeled couch/table boxes in Quest Space Setup) produced `0` hoppable surfaces or high roosts.
- **Root Cause:** (1) `DepthObstacleMap` capped `maxBandHeight` at `0.92 m`, silently dropping chest-height tablet rays hitting walls/tables/sofa backs; (2) scanning before locking exact `floorY` relied on ARCore's uncalibrated `local-floor` `y = 0`; (3) `samplePolygonIntoBlockedPoints` only sampled polygon perimeters, leaving hollow interiors on wide furniture; (4) Quest 3's `'global mesh'` was in `SLICE_ONLY_LABELS` and never clustered for horizontal surfaces.
- **Rule (Never Again):** Lock exact `floorY` FIRST (Step 1/2) before scanning furniture (Step 2/2) with a `0.10–1.70 m` height band, 3×3 hit-test grid at `12 Hz`, live emerald floor tiles + 3D height pillars, and `sampleFilledPolygonXZ()` solid interior fill; extract flat upward-facing triangles (`normal.y > 0.85`) from Quest 3's `'global mesh'` into `HopSurfaces` and `HighRoosts`; and always provide a stereo 3D `RoomScanPanel3D` + hit-test fallback on Quest 3 when OS Space Setup is absent.

### [2026-12-05] Three.js r187 Depth-Sensing Upgrade, 12-Strata 2.5D DDA Carving & Rotated-Room OBB Pitfalls
- **Area:** Spatial AR / Three.js r187 / Android Chrome 147–148 / Meta Quest 3 (`xrSession.ts`, `strataGrid.ts`, `obb.ts`, `spatialMapper.ts`, `roomWorld.ts`)
- **Symptom:** Single-hit `DepthObstacleMap` + world-aligned `Box3` AABBs caused phantom obstacles in open walkways (rotated couches overshooting by >120% area, additive-only cells never clearing transient legs/outliers) and missed rotated tabletops/low coffee tables. Five additional subtle spatial traps surfaced immediately in our deterministic Local Spatial Test Ground (`tests/spatialBenchmark.test.ts`): (1) convex-hull floor `XRPlane` polygons extending under solid couches falsely triggered `underClear` if they set `FLAG_FLOOR_SEEN`; (2) over-couch wall rays passing 3–7 cm above a `0.46 m` cushion carved the couch's Bin 4 stratum (`0.44–0.56 m`) unless rays skimming above multi-hit `hopTopYmm` were blocked from carving; (3) low `0.42 m` coffee tables sit inside Bin 3 (`0.32–0.44 m`), so checking Bins 1–3 as "under-table solid base" blocked hideout detection; (4) vertical wall cells leaked into `hopMask` unless upper bins `>= hopBin + 2` were checked; (5) diagonal minimum-area hulls of 45° L-sectionals required evaluating candidate splits across both `obb.yaw` and `obb.yaw + π/4` with child convexity (`fillRatio >= 0.68`) + area-shrink (`< 0.85×`) checks.
- **Root Cause:** Three.js `r186/r187` fixes the `r170` `WebXRManager` `cpu-optimized` depth crash (`session.depthUsage === 'gpu-optimized'`), while Android Chrome 147–148 introduced an `XRProjectionLayer` regression (`crbug.com/579302690`) and W3C `depthTypeRequest` requires `'raw'`/`'smooth'` (never `'raw-depth'`).
- **Rule (Never Again):** Keep Three.js `>= 0.186`, guard Android Chrome 147–148 `XRProjectionLayer` strictly on non-Quest Android (`xrSession.ts`), feed all spatial sensing through `SpatialMapper`'s 12-strata 2.5D log-odds grid + Amanatides-Woo DDA ray carving + Rotating Calipers OBBs + analytical 2D barycentric mesh rasterization + 2-pass EDT navigation costmap, never let convex-hull floor planes set direct-ray `FLAG_FLOOR_SEEN`, and verify every spatial change against `tests/spatialBenchmark.test.ts` and `?testground=1` before device testing.

### [2026-12-05] Entry Screen Inline "Tap again to reset <Dino>?" Armed Button Confused Target Clicks
- **Area:** UX / Entry Screen (`entryOverlay.ts`, `main.ts`, `petBrain.ts`)
- **Symptom:** Clicking **`🥚 Reset Egg`** on the Entry Screen changed the button text to `⚠️ Tap again to reset Baby T-Rex?` for `3.6 s`, leading players to click on the dinosaur card or 3D dinosaur to reset it — which disarmed the button (`triggerSpeciesSelect -> disarmReset()`) or just waved without resetting. Additionally, `PetBrain.resetToEgg()` omitted clearing under-table hideout fields (`activeHideoutId`, `hideCrouchBlend`) and `resetEgg()` in `main.ts` didn't reset `dinoActor.resetVisualScale()`.
- **Root Cause:** Ambiguous inline confirmation copy ("Tap again to reset `<Dino>`?") next to interactive dinosaur cards and a clickable 3D showcase dinosaur, combined with auto-disarming on species-card clicks.
- **Rule (Never Again):** Use an explicit **Reset Dino to Egg** confirmation modal (`#reset-egg-modal`) on the Entry Screen where clicking any hatched dino row directly resets that specific species (preserving 2-step kid safety while matching the natural "click Reset Egg → click the dino" mental model), disable `#btn-reset-entry` when 0 dinos are hatched, keep `PetBrain.resetToEgg()` clearing every state-machine field (including `activeHideoutId` / `hideCrouchBlend`), and use unambiguous `Confirm Reset` copy on inline 2-tap guards (`tabletArHud.ts`).

### [2026-12-05] AR Egg Placement Disappearance: `floorAnchorY = 0` Reset, Unfiltered Hit-Test Normals & Nest Depth Occlusion
- **Area:** Spatial AR / Android ARCore / Meta Quest 3 (`roomWorld.ts`, `main.ts`)
- **Symptom:** Resetting a dino to an egg, entering AR (where the egg was visible on the floor), and placing the nest caused the egg to disappear or drop below the floor.
- **Root Cause:** Four compounding issues: (1) `RoomWorld.configureArMode()` called `clearHandheldSpatialCache()` → `spatialMapper.clear()` (resetting `grid.floorAnchorY = 0`) without re-anchoring `floorAnchorY = floorY`, so on non-zero ARCore `local-floor` offsets the next spatial bake binned real floor points as obstacles and wrapped the floor/egg in invisible depth-mask boxes (`rebuildTabletopOcclusionSlabs()`); (2) `rebuildTabletopOcclusionSlabs()` and `rebuildHandheldSpatialState()` did not exclude solid OBB occluders overlapping `(nestAnchorX, nestAnchorZ)`; (3) `updateArHitTest()` accepted non-horizontal hits (walls/slanted planes) with zero flicker grace on tap, falling back to hardcoded `y = 0` when hit-test dropped for 1 frame; (4) Quest 3 `select` placement called `configureArMode()` (wiping native Space Setup) without clamping `nestPos.y` against Quest's verified floor plane.
- **Rule (Never Again):** Always set `spatialMapper.grid.floorAnchorY = floorY` immediately after clearing in `configureArMode()` / `importLocalRoomScan()` / `recenterArNestPreservingScan()`; never create invisible depth-mask occluder prisms overlapping `(nestAnchorX, nestAnchorZ)` (check `isPointInOBB(..., 0.36)`); filter `updateArHitTest()` to upward-facing horizontal surfaces (`normal.y >= 0.72`, below camera eye height) with a `900 ms` tap-flicker grace cache; and preserve native Quest 3 Space Setup on nest placement (`setNestAnchorXZ`) while clamping `nestPos.y` to at least `playArea.floorY` when near the floor plane.

### [2026-12-05] Rotated-Room Navigation Stalls: Axis-Only Wall Slides, Coarse 64×64 A*, 5 Hz ID Churn & Upper-Air Cutoff
- **Area:** Spatial Navigation & 3D Flight (`roomGraph.ts`, `spatialMapper.ts`, `strataGrid.ts`, `petBrain.ts`)
- **Symptom:** After upgrading room scanning to 6 cm EDT + rotated OBBs, dinos sometimes hung in place against rotated walls/sofas, tried wandering behind walls, looped forever on unreachable balls, or dropped off sofas mid-perch; and an initial `airBlockedMask` starting at `0.56 m` blocked pterodactyls flying at `1.2 m` above a `0.75 m` dining table.
- **Root Cause:** (1) `stepFloorSafe()` only tried world-axis slides `(toX, fromZ)` / `(fromX, toZ)` which both step deeper into 30–45° walls/OBBs; (2) `findFloorPath()` downsampled the `6 cm` `BlockedGrid` to `64×64` (`12–37 cm` cells), sealing narrow aisles; (3) `sampleWanderPoint()` ignored `observedMask` and connected-component reachability; (4) `SpatialMapper.bakeIntoPlayArea()` renumbered `spatial_obb_${idx++}` every 200 ms, invalidating `currentSurfaceId` / `activeHideoutId`; (5) `airBlockedMask` flattened `0.56–0.80 m` tabletops into a cruise-altitude obstacle mask.
- **Rule (Never Again):** Slide along the exact O(1) EDT / OBB / `WallPlaneBound` tangent in `stepFloorSafe()`, run zero-GC binary-heap A* directly at `BlockedGrid` resolution with clearance-preserving smoothing, flood-fill `reachableMask` from the nest/camera anchor for wandering/hops/hideouts, keep persistent cluster IDs across re-bakes via centroid+height matching, run a rolling `0.55 s` no-progress stuck recovery + unreachable-target `curious_tilt` exit in `PetBrain`, and restrict `airBlockedMask` to cruise-altitude bins `8–11` (`0.92–2.40 m`) while letting height-checked `obstacles` handle low furniture!

### [2026-12-05] Per-Frame Stimulus Re-Entry Spark Storm & Floor Force-Field Traps (`petBrain.ts`, `roomGraph.ts`, `spatialMapper.ts`)
- **Area:** Gameplay State Machine & Spatial Navigation (`petBrain.ts`, `roomGraph.ts`, `spatialMapper.ts`)
- **Symptom:** Testing T-Rex in a real scanned room still caused occasional floor/wall hangs, slow starts, and sudden continuous bursts of sparkles over the dino's head while it tried to move and couldn't.
- **Root Cause:** Four subtle regressions: (1) `main.ts` calls `setTreatStimulus()` & `setBallStimulus()` every animation frame, so when `SEEK_TREAT` hit `stuckReplanCount >= 3` and called `performTrick('curious_tilt')` (emitting 8 sparkles), the very next frame `setTreatStimulus()` immediately overwrote `state` from `'TRICK'` back to `'SEEK_TREAT'` BEFORE `update()` saw the state change — leaving `lastTrackedState === 'SEEK_TREAT'` and `stuckReplanCount === 3`, firing `curious_tilt` + sparkles **60–90 times per second**! Similarly `setBallStimulus()` lacked `state !== 'FETCH_CHASE'` and reset `stateTimer = 0` every frame; (2) `followPath()` returned boolean `true` on `'stuck'`, making `HOP_APPROACH`/`HIDE_APPROACH`/`APPROACH_PLAYER` jump/duck into walls or trigger celebratory hops; (3) `SpatialMapper` emitted any `>= 35 cm` vertical plane (incl. low ARCore `'other'` planes) as a `60 cm`-thick floor wall slab, `computeReachableMask()` trusted tiny `8-cell` (`0.028 m²`) pockets, and aggressive sideways wall repulsion (`pushWeight = 0.72` + `minAlign = 0.06`) fought parallel hallway motion; (4) `update()` had no continuous self-extrication if a live scan expanded over a standing dino.
- **Rule (Never Again):** Always return explicit `'moving' | 'arrived' | 'stuck'` from `followPath()` (aborting hops/hides cleanly on `'stuck'`), sync `lastTrackedState = this.state` at the end of `update()` and reset stuck counters on every state transition, guard `setTreatStimulus()` / `setBallStimulus()` against `'TRICK'` / `'FETCH_CHASE'` + track `ignoredTreatPos`/`ignoredBallPos` until the toy moves `> 0.35 m`, only emit full-height verified walls (`span >= 0.65 m`, `height >= 1.1 m` or wall label) with tight `0.08 + pad` slab thickness, require `reachableMask >= 0.55 m²`, keep floor steering gentle (`pushWeight <= 0.28` only when heading directly into a wall `< 9 cm` away), and smoothly self-extricate grounded dinos whenever live scans overlap them!

### [2026-12-05] Dino Half-Clipped in Floor & Sudden Warping: Unclamped `clampToPlayArea` Jumps, Drifting `floorAnchorY` & Over-Broad Occluders
- **Area:** Spatial AR / Occlusion & Locomotion (`roomGraph.ts`, `petBrain.ts`, `strataGrid.ts`, `spatialMapper.ts`, `roomWorld.ts`)
- **Symptom:** On device, T-Rex was sometimes partially cut off at floor height (only part of the dino visible) and occasionally warped instantaneously to another position.
- **Root Cause:** Four compounding issues: (1) `stepFloorSafe()` and `followPath()` called raw `clampToPlayArea()` (up to `1.8 m` spiral search) when `!isPointWalkable(area, fromX, fromZ)`, instantly warping the dino across the room in a single frame, while `update()` self-extrication used `Math.max(0.06, 2.4 * dt)` (`4.5–5.4 m/s` at 72–90 FPS); (2) `SpatialMapper.updateFloorAnchorFromPlanes()` let any unlabeled horizontal plane within `±0.25 m` pull `floorAnchorY` up/down, and Quest 3 `updateArSpatialData()` set `playArea.floorY` from `'floor'` meshes without syncing `spatialMapper.grid.floorAnchorY` before `bakeIntoPlayArea()` overwrote `playArea.floorY`; (3) `rebuildTabletopOcclusionSlabs()` built solid invisible depth-mask boxes (`renderOrder = -1`) for every low `0.16 m+` obstacle OBB without checking height, area, or active dino overlap; (4) Quest 3 `xrMeshEntries` used a denylist that left unlabeled `'other'` meshes writing invisible depth-mask occlusion!
- **Rule (Never Again):** Cap single-step extrication in `stepFloorSafe()`, `followPath()`, and `PetBrain.update()` to smooth walking speed (`<= 0.95 m/s` / `<= 3.5 cm` per step — never raw `clampToPlayArea()` teleports!); set `floorAnchorLocked = true` once floor is locked (restricting unlabeled plane drift to `±3.5 cm` and syncing Quest `'floor'` planes/meshes directly into `floorAnchorY`); use an explicit `SOLID_OCCLUSION_LABELS` allowlist on Quest 3 meshes; and only create handheld OBB occluder prisms for substantial furniture (`h >= 0.34 m`, `area >= 0.36 m²`) clear of both the nest (`0.40 m`) and active dino (`0.42 m`)!

### [2026-12-05] Ground Toys Flickering from `BlockedGrid` Sign-Flip Ping-Pong & Dino Halo Collisions
- **Area:** Spatial Physics / `toyPhysics.ts`, `toys.ts` & `main.ts`
- **Symptom:** Treats, fetch balls, amber gems, and bowling melons placed or resting on the ground (or on low furniture) flickered/vibrated rapidly back and forth.
- **Root Cause:** Four compounding issues in `ToyManager.bounceAgainstRoomWalls()`: (1) It tested small toys (`3.5–6.2 cm`) against the dino-inflated `BlockedGrid` halo (`18–22 cm` around every wall/furniture) instead of un-inflated solid geometry (`edtDistSq`), and on any hit unconditionally flipped `vel = -vel * restitution` and jumped `pos += Math.sign(vel) * cellSize * 0.45` (`±2.7 cm` per frame) — causing 72–90 Hz ping-pong flickering; (2) Fetch ball horizontal velocity decayed asymptotically via `rollDrag` without ever snapping to `0`, keeping `Math.sign(vel)` oscillating for thousands of frames; (3) Items landing on low furniture tops (`obsTop < floorY + 0.58 m`) zeroed `vel.y` without horizontal drag or skipping `BlockedGrid` pushes; (4) Obstacles used inflated unrotated AABBs instead of `obs.obb`, ignored `obs.openUnderneath`, and Quest 3 hand-release lacked a short `0.35 s` re-grab cooldown near the floor.
- **Rule (Never Again):** Route all ground-item collisions through pure-TS `resolveToyRoomCollision()` (`src/core/toyPhysics.ts`): test `BlockedGrid` ONLY against un-inflated `edtDistSq < (radius + 0.015)^2` with outward EDT gradient push-out, reflect velocity ONLY when moving into a surface (`vn < 0`) with a `0.12 m/s` micro-bounce deadband, snap resting velocities cleanly to `0`, respect `obs.obb` and `obs.openUnderneath`, skip `BlockedGrid` while `onSurfaceTop`, and guard Quest 3 floor drops with a `0.35 s` `dropRegrabCooldown` (backed by `tests/toyPhysics.test.ts`).

### [2026-12-09] Floor/Tabletop Clutter Craters & Corner-Margin Navigation Hangs
- **Area:** Spatial Scanning & Pathfinding (`strataGrid.ts`, `obb.ts`, `spatialMapper.ts`, `roomGraph.ts`, `petBrain.ts`, `roomWorld.ts`)
- **Symptom:** Small real-world items on the floor (shoes, slippers, toys, pillows) or atop tables (mugs, books) caused dinos to hang in certain areas or fragmented detected tabletops, grazing an obstacle edge/corner could cause A* or heading-driven movement to stall, and perched dinos sometimes refused to jump down from low/elevated obstacles when a ball was placed on the floor.
- **Root Cause:** (1) `StrataOccupancyGrid.bake()` allowed `l1`-only (`0.08–0.20 m`) floor hits and tiny `< 0.20 m²` low blobs into `blockedMask`, inflating into `~48 cm` craters; (2) tabletop mugs/books tripped `wallAbove` at `hopBin + 2`; (3) `isPointWalkable()` checked mismatched `obstacles`, `blockedGrid`, and `wallPlanes`, and A* left margin neighbors `0` on start-in-margin; (4) `FETCH_CHASE`/`SEEK_TREAT` gated hop-down ONLY on `ball.y < this.y - 0.16` (failing on `0.16–0.22 m` low obstacles and bouncing balls, and missing off-surface targets & `FETCH_RETURN`), had a `0.28–0.42 m` pickup-vs-give-up dead zone, wiped `pathQueue` every `0.25 s`, and lookahead could cut across unverified corners while `stepFloorSafe()` froze on steep L-corners.
- **Rule (Never Again):** Filter `blockedMask` to furniture-only components *before* EDT, heal tabletop clutter via 2-pass `hopMask` closing + 35th-percentile height when IQR > 45 mm, apply Quest semantic-first `'global mesh'` clutter rejection and post-scan `navigationLocked` on Android, unify solid OBBs + walls into one two-tier EDT (`hardRadiusM` core + soft aisle-centering cost) with A* start-in-margin escape, gate elevated hop-down via `shouldHopDownForTarget()` (both `!isPointOnHopSurface` AND height, jumping off the side facing the target immediately if at edge), guard Pure-Pursuit lookahead with `hasClearFloorLine()`, close all pickup/eat vs. give-up dead zones, handle `'stuck'` in every chase/return state, and keep full-angle corner deflection + outward un-pin in `stepFloorSafe()`.

### [2026-12-09] Blender Vertical `root`/`hips` 360° Yaw Spins Must Rotate Around Local `+Y` (Not `+Z`)
- **Area:** Blender 5.2 / Animation (`rex_animations.py`, `ptero_animations.py`, `trike_animations.py`)
- **Symptom:** Visual QA filmstrips (`anim_filmstrip_tail_chase.png`) caught `rex_baby` cartwheeling upside down and `ptero_mini` rolling underground mid-spin when keying `(0, 0, 360)` on vertical `hips`/`root` bones, while `trike_baby`'s tilted horizontal `hips` pitched its tail skyward at 180°.
- **Root Cause:** In Blender armatures, bone local **`+Y`** points from `head → tail`. On vertical `root` bones `(0,0,0) → (0,0,0.05)`, local `+Y` equals world `+Z` (upright yaw), whereas local `+Z` is horizontal roll!
- **Rule (Never Again):** Author level 360° turn/spin clips (`tail_chase`, etc.) on the strictly vertical `root` bone around **local `+Y`** (`rot = (0, angle, 0)`) across all species, and ALWAYS inspect Studio QA `anim_filmstrip_*.png` sheets after adding or editing any animation clip.

---

## Section 2: Pre-Seeded Preventive Watch-Outs *(Known Quest 3 WebXR & Blender Pitfalls)*

> These are well-known traps for Meta Quest 3 WebXR and headless Blender `.glb` pipelines. Respect them from Day 1; once confirmed or nuanced on our actual Quest 3 hardware, promote or refine them in Section 1.

### [Preventive] WebXR `optionalFeatures` vs. `requiredFeatures`
- **Area:** WebXR / Quest 3
- **Pitfall:** Putting `plane-detection`, `mesh-detection`, `hand-tracking`, or `anchors` inside `requiredFeatures` causes `navigator.xr.requestSession('immersive-ar', ...)` to throw and abort completely if the user hasn't run Quest Room Setup, denies Space Data permission, or tests on desktop/emulator.
- **Rule:** Keep only `['local-floor']` in `requiredFeatures`. Put all spatial/hand capabilities in `optionalFeatures` and gracefully degrade via `RoomWorld` tiers.

### [Preventive] Transparent Canvas Required for Color Passthrough
- **Area:** WebXR / Three.js
- **Pitfall:** Omitting `alpha: true` on `WebGLRenderer`, setting an opaque `scene.background`, or failing to call `renderer.setClearColor(0x000000, 0)` turns Quest 3 AR passthrough into a solid black VR void.
- **Rule:** Always construct `THREE.WebGLRenderer({ antialias: true, alpha: true })`, leave `scene.background = null` in AR mode, and clear with alpha `0`. (Only attach a sky/room background in Tier 3 Desktop Preview mode!)

### [Preventive] HTTPS Mandatory for `navigator.xr` on LAN
- **Area:** WebXR / Dev Workflow
- **Pitfall:** Opening `http://<mac-ip>:5173` in Meta Quest Browser results in `navigator.xr === undefined` because WebXR requires a Secure Context (HTTPS).
- **Rule:** Always serve Vite over HTTPS (`@vitejs/plugin-basic-ssl` or `mkcert`) with `host: true` so Quest 3 connects via `https://<mac-ip>:5173`.

### [Preventive] Hand-Pinch Jitter & Erratic Throws
- **Area:** Input / Hand Tracking
- **Pitfall:** Checking raw single-frame thumb-to-index distance causes rapid grab/release flickering; computing throw velocity from a single delta frame launches toys wildly across the room (or drops them dead at your feet when pinch opens slightly before release).
- **Rule:** Always use pinch **hysteresis** (start `< 0.025 m`, release `> 0.040 m`), compute throw velocity from a **5-frame rolling weighted average** slightly preceding release, and clamp throw speed to a cozy indoor maximum (`~4.5 m/s`).

### [Preventive] Blender Procedural Materials Don't Export to `.glb`
- **Area:** Blender / Asset Pipeline
- **Pitfall:** Blender Shader Graph procedural nodes (Noise, Musgrave, ColorRamp, MixRGB chains) silently disappear or turn dull white/grey when exported to glTF 2.0 `.glb`.
- **Rule:** All runtime materials must use **Principled BSDF** with flat values, vertex color attributes, or **baked image textures** (BaseColor + ORM + optional Normal) before exporting `.glb`.

### [Preventive] Blender Multi-Clip Export Requires NLA Tracks
- **Area:** Blender / Asset Pipeline
- **Pitfall:** Creating multiple `bpy.data.actions` (`idle`, `walk`, `happy_hop`, etc.) without pushing each action down onto an **NLA Track** on the Armature causes the glTF exporter to export only the single active action (or drop clips silently).
- **Rule:** Every Blender animation script MUST push every named Action onto its own NLA strip on `armature.animation_data.nla_tracks` and export with `export_animations=True, export_nla_strips=True`.

### [Preventive] Pivot Origin, Forward Axis & Unapplied Scale in Blender
- **Area:** Blender / Three.js / Godot Portability
- **Pitfall:** Leaving object scale unapplied or placing the origin at the dino's belly causes floating/sunken feet in AR, broken bone scaling, and backward-facing `lookAt` behavior.
- **Rule:** Apply all transforms (`Scale = 1, 1, 1`), place origin `(0, 0, 0)` directly between the feet on the floor (`Z = 0` in Blender → `Y = 0` in glTF), size base `rex_baby` to `0.40 m` tall, and orient front toward `-Y` in Blender (`+Z` in glTF).

### [Preventive] Quest 3 Stereo Frame Drops from Shadows & Per-Frame Allocations
- **Area:** Performance / Three.js
- **Pitfall:** Enabling high-res real-time `PCFSoftShadowMap` across a living room or allocating `new THREE.Vector3()` / `new THREE.Quaternion()` inside `requestAnimationFrame` causes GC hitches and drops Quest 3 stereo passthrough below 72 FPS.
- **Rule:** Use a lightweight grounded **blob/projected contact shadow** under the dino, keep instanced particle pools pre-allocated, and reuse module-level scratch math objects inside hot render/update loops.

### [Preventive] Occlusion Mesh Render Order
- **Area:** Spatial AR / Three.js
- **Pitfall:** Creating invisible furniture occlusion meshes (`colorWrite: false, depthWrite: true`) without setting `renderOrder = -1` can render them *after* the dino, failing to occlude the dino behind your real couch.
- **Rule:** Always set `occlusionMesh.renderOrder = -1` (and ensure `dino` / `toys` have `renderOrder >= 0`) so room depth is written first.
