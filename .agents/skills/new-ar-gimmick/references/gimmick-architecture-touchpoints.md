# Gimmick Architecture & Codebase Touchpoints

Exact file-by-file map for wiring a new gimmick across **AR Dino Pet** while
keeping `src/core/` 100% engine-agnostic (ready for future Godot 4 OpenXR port)
and maintaining full 4-platform parity.

---

## 1. Pure-TS Core Layer (`src/core/` — ZERO Three.js / DOM / WebXR Imports!)

| File | Responsibility When Adding a Gimmick |
| :--- | :--- |
| `src/core/gameplay/gimmickCoordinator.ts` | **Mandatory for every new gimmick:** Add the new `GimmickId` (in `src/core/domain/gimmickTypes.ts`), register its `LifecyclePolicy`, `ConflictGroup`, `speciesOwner`, `brainStates`, and `brainPriority` in `GIMMICK_CATALOG`, and map any new `KidToolId` / `QuickRingAction` in `KID_TOOL_TO_GIMMICK` / `QUICK_RING_TO_GIMMICK` (compile-time exhaustive!). |
| `src/core/brain/petBrain.ts` (and `src/core/brain/*`) | Add `BrainState` variant(s) and classify each in exhaustive `BRAIN_STATE_PRIORITY` (`types.ts`), add `clearGimmick(id)` cleanup case (`stateRegistry.ts`), add `BrainEvent` payload(s) & `BrainSnapshot` flags/nonces (also add default in `menuShowcaseSnap` in `src/main.ts`!), gate stimulus setters with `canEnterStimulus()`, and wire `target_unreachable` recovery. |
| `src/core/domain/bondingV3.ts` | Map the gimmick's reward to one of the 5 Daily Care Pillars (`CARE_TOUCH`, `FEED`, `PLAY`, `EXPRESS`, `COZY_SOCIAL`), satiation category, optional Desire Bubble kind, and any Heart Stage (`Lv 1–8`) unlock helper (`isXxxUnlocked(level)`). |
| `src/core/domain/petState.ts` | Add new `WearableId` / `WEARABLE_CATALOG` entry, `TrickId`, or persistent profile fields (keep migrations strictly lossless in `src/core/persistence/saveStore.ts`!). |
| `src/core/hud/kidMenu.ts` | Wire `getDesireDockSlot()`, species/level-gated `getDesireActionTarget()`, `getPortraitMicroBadge()`, `deriveOffscreenCharm()`, and Little Explorer (3–6) zero-ASCII toast sanitizers. **Never reorder the 5 fixed Toy Dock slots!** |
| `src/core/gameplay/playdateDirector.ts` | Define Playdate buddy reactions: toy arbitration, contagious chains, `BUDDY_CHEER`, or group reactions — ensuring companion states (e.g. Brachio `stackedRingsCount`) are never clobbered. |
| `src/core/gameplay/nestInteractions.ts` | Reuse `evaluateBloomScale(progress01, staggerDelay)` for damped elastic spawns (`0 → 1.16 → 0.97 → 1.0`), or add new Cozy Floor Nest interactive hotspots. |
| `src/core/domain/seasons.ts` | Gate seasonal gimmicks cleanly with automatic date windows + `?season=1/0` QA query overrides (mirroring `?winter=1/0`). |
| `src/core/sims/<gimmick>Sim.ts` | For multi-entity physics gimmicks (like `bubbleSim.ts` or `snowballSim.ts`), create a dedicated zero-GC fixed-pool pure-TS simulator with pre-allocated slot arrays and 1:1 unit tests in `tests/unit/sims/<gimmick>Sim.test.ts`. |

---

## 2. Three.js Render & Audio Layer (`src/render/`)

| File | Responsibility When Adding a Gimmick |
| :--- | :--- |
| `src/render/toys/gimmickAdapter.ts` | **Mandatory teardown seam:** Add the new `GimmickId`'s teardown handler in `Record<GimmickId, ...>` (never call `toys.hide*()` / `toys.clear*()` directly in `src/main.ts` or `src/app/` — banned by CI!). |
| `src/render/toys/toyManager.ts` (and `src/render/toys/*Renderer.ts`) | Load new `toys.glb` nodes into `prototypes` or `extraPrototypes`, add zero-GC pools, wire `evaluateBloomScale()` spawn pops, volume-preserving squash-and-stretch, `rollObjectByVelocity()` quaternion rolling, and 1-draw-call `ShaderMaterial` / `InstancedMesh` VFX. Expose callbacks (`onXxxImpact`) to `src/app/`. |
| `src/render/dino/dinoActor.ts` | Map new `BrainState` / `BrainSnapshot` fields to: (1) clip playback (`forceLoop` if holding a non-looping clip across a longer state), (2) procedural bone overlays driven by monotonic nonces (`xylophoneNoteNonce` pattern) without 0-frame clip snaps, (3) `lookAtWorldPoint` (including 3-segment Brachio `neck`/`neck_02`/`neck_03`), (4) live facial morph blends (`happy_smile`, `blink_crescent`, `puff_cheeks`, `brow_fierce` via `src/core/brain/facialMorphSolver.ts`), and (5) mounted props (`setPropMeshPrototypes`) or non-clipping wearable vertex-flex (`src/render/dino/wearableMount.ts`). |
| `src/render/audio/audioEngine.ts` (and `src/render/audio/*Cues.ts`) | Add procedural Web Audio cues routed strictly through `this.getOutputNode()` (`masterGain → DynamicsCompressorNode`). Reuse `this.noiseBuffer` (zero per-tap `createBuffer()`), scale vocals with `this.voicePitch`, capture `(voicePitch, isPterosaur)` before any scheduled callback, and add continuous shimmer cues (like `playBubbleWandShimmer()`) for sustained gestures. |
| `src/render/scene/particlePool.ts` | Trigger distinct concrete 3D silhouettes (`burstHearts`, `burstMusicalNotes`, `burstSleepZzz`, `burstQuestionMark`, `burstDustPuff`, `burstSparkles`) — never overload generic sparkles when a concrete icon fits better! |
| `src/render/xrUi/thoughtBubble3D.ts` | If adding a new concrete `ThoughtBubbleKind`, add a clean pictorial icon to the pre-baked canvas atlas (avoid text or abstract shapes). |
| `src/render/toys/snowballRenderer.ts` / `src/render/toys/bubbleRenderer.ts` | Reference templates for 1-draw-call `InstancedMesh` + custom `ShaderMaterial` with `InstancedBufferAttribute` per-instance progress/seed and zero-allocation `sync()`. |

---

## 3. Cross-Platform Controls & UI Layer (`src/ui/`, `src/xr/`, `src/app/`, `src/main.ts`)

| Platform / File | Wiring Rules |
| :--- | :--- |
| **Meta Quest 3 Hand & Controller (`src/xr/inputAdapter.ts`, `src/render/xrUi/quickRing3D.ts`, `src/app/xrInteractionController.ts`)** | Add bare-hand gesture / fingertip poke or Quick Ring slot (use species-aware slot swap or outer wing slot — **never shift the 8 core clock angles!**). Mirror with Touch Plus controller button/stick mapping and subtle gentle haptics. Mirror celebrations in 3D (`OffscreenBubble3D`, Nest arcs, `QuickRing3D` beacons). |
| **Android / iOS Touch HUD (`src/ui/playroomHud.ts`, `src/ui/itemIcons.ts`)** | Add a crisp custom 48×48 Storybook SVG in `itemIcons.ts` + distinct emoji fallback. Place into the appropriate upward Toy Tray or 3-Tab `🎭 Fun` Drawer (`Play` / `Dress-Up` / `Room`), keeping `≥ 62 px` (`≥ 78 px` Little Explorer) targets and `0–2 px` gutters. Call `markNewUnlocks()` on unlock and clear the `NEW` badge on first tap! |
| **Desktop Preview (`src/core/input/desktopShortcuts.ts`, `src/app/inputDirector.ts`, `src/ui/playroomHud.ts`)** | Add an unclaimed keyboard shortcut in `desktopShortcuts.ts`, wire it in `inputDirector.ts`, document it in `docs/CONTROLS.md` (CI checks every shortcut!), and make sure clicking/dragging in the 3D mock living room exercises the full AR flow. |
| **Toasts (`src/app/playroomActions.ts`, `src/core/hud/hudState.ts`)** | Every user-visible toast MUST pass `{ tone, iconText }` where `iconText` contains **only concrete emojis** (zero ASCII letters, zero digits like `1/3` — automatically stripped or rejected for Little Explorer 3–6!). |

---

## 4. Blender Asset & CI Guardrail Layer (`blender/scripts/`, `tests/`)

| File | Responsibility |
| :--- | :--- |
| `blender/scripts/nest_bake_utils.py` | Shared Cycles PBR baking (`bake_shared_pbr_atlas` with `isolate_ao_per_object=True`, `bake_metallic=True`, `double_sided=False`), `export_ktx2_glb()`, and `render_nest_studio_shot()`. |
| `blender/scripts/build_toys.py` / `build_wearables.py` | Author sculpted meshes + procedural Cycles source shaders → KTX2 `.glb` + studio preview PNG in `blender/work/`. |
| `blender/scripts/*_animations.py` | Author/update NLA clips + `morph_keys`, verify `jaw`/`eyelid` rotation signs and `root` `+Y` spin axis, and inspect via `pnpm run assets:qa`. |
| `tests/unit/domain/gimmickLifecycle.test.ts` & `tests/guardrails/assetContracts.test.ts` | Universal table-driven lifecycle invariants automatically verify every registered `GimmickId` across tool/species/bedtime/reset/session transitions, passive-rest anti-loop, consumables, TTLs, and protected `BrainState` non-hijack; also add new `.glb` node names to `assetContracts.test.ts` and architecture rules to `tests/guardrails/architectureGuardrails.test.ts`. |
| `tests/guardrails/dinoFeedbackTells.test.ts` & `tests/unit/domain/petCore.test.ts` | Add regression tests for state transitions, Desire targeting, Little Explorer `iconText` purity, audio limiter routing, and `target_unreachable` recovery. |
