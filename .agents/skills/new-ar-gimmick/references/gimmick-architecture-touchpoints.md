# Gimmick Architecture & Codebase Touchpoints

Exact file-by-file map for wiring a new gimmick across **AR Dino Pet** while
keeping `src/core/` 100% engine-agnostic (ready for future Godot 4 OpenXR port)
and maintaining full 4-platform parity.

---

## 1. Pure-TS Core Layer (`src/core/` — ZERO Three.js / DOM / WebXR Imports!)

| File | Responsibility When Adding a Gimmick |
| :--- | :--- |
| `src/core/gimmickCoordinator.ts` | **Mandatory for every new gimmick:** Add the new `GimmickId`, register its `LifecyclePolicy`, `ConflictGroup`, `speciesOwner`, `brainStates`, and `brainPriority` in `GIMMICK_CATALOG`, and map any new `KidToolId` / `QuickRingAction` in `KID_TOOL_TO_GIMMICK` / `QUICK_RING_TO_GIMMICK` (compile-time exhaustive!). |
| `src/core/petBrain.ts` | Add `BrainState` variant(s) and classify each in exhaustive `BRAIN_STATE_PRIORITY`, add `clearGimmick(id)` cleanup case, add `BrainEvent` payload(s) & `BrainSnapshot` flags/nonces (also add default in `menuShowcaseSnap` in `src/main.ts`!), gate stimulus setters with `canEnterStimulus()`, and wire `target_unreachable` recovery. |
| `src/core/bondingV3.ts` | Map the gimmick's reward to one of the 5 Daily Care Pillars (`CARE_TOUCH`, `FEED`, `PLAY`, `EXPRESS`, `COZY_SOCIAL`), satiation category, optional Desire Bubble kind, and any Heart Stage (`Lv 1–8`) unlock helper (`isXxxUnlocked(level)`). |
| `src/core/petState.ts` | Add new `WearableId` / `WEARABLE_CATALOG` entry, `TrickId`, or persistent profile fields (keep migrations strictly lossless in `saveStore.ts`!). |
| `src/core/kidMenu.ts` | Wire `getDesireDockSlot()`, species/level-gated `getDesireActionTarget()`, `getPortraitMicroBadge()`, `deriveOffscreenCharm()`, and Little Explorer (3–6) zero-ASCII toast sanitizers. **Never reorder the 5 fixed Toy Dock slots!** |
| `src/core/playdateDirector.ts` | Define Playdate buddy reactions: toy arbitration, contagious chains, `BUDDY_CHEER`, or group reactions — ensuring companion states (e.g. Brachio `stackedRingsCount`) are never clobbered. |
| `src/core/nestInteractions.ts` | Reuse `evaluateBloomScale(progress01, staggerDelay)` for damped elastic spawns (`0 → 1.16 → 0.97 → 1.0`), or add new Cozy Floor Nest interactive hotspots. |
| `src/core/seasons.ts` | Gate seasonal gimmicks cleanly with automatic date windows + `?season=1/0` QA query overrides (mirroring `?winter=1/0`). |
| `src/core/<gimmick>.ts` | For multi-entity physics gimmicks (like `bubbles.ts` or `snowballs.ts`), create a dedicated zero-GC fixed-pool pure-TS simulator with pre-allocated slot arrays and unit tests in `tests/<gimmick>.test.ts`. |

---

## 2. Three.js Render & Audio Layer (`src/render/`)

| File | Responsibility When Adding a Gimmick |
| :--- | :--- |
| `src/render/gimmickAdapter.ts` | **Mandatory teardown seam:** Add the new `GimmickId`'s teardown handler in `Record<GimmickId, ...>` (never call `toys.hide*()` / `toys.clear*()` directly in `src/main.ts` — banned by CI!). |
| `src/render/toys.ts` | Load new `toys.glb` nodes into `prototypes` or `extraPrototypes`, add zero-GC pools, wire `evaluateBloomScale()` spawn pops, volume-preserving squash-and-stretch, `rollObjectByVelocity()` quaternion rolling, and 1-draw-call `ShaderMaterial` / `InstancedMesh` VFX. Expose callbacks (`onXxxImpact`) to `src/main.ts`. |
| `src/render/dinoActor.ts` | Map new `BrainState` / `BrainSnapshot` fields to: (1) clip playback (`forceLoop` if holding a non-looping clip across a longer state), (2) procedural bone overlays driven by monotonic nonces (`xylophoneNoteNonce` pattern) without 0-frame clip snaps, (3) `lookAtWorldPoint` (including 3-segment Brachio `neck`/`neck_02`/`neck_03`), (4) live facial morph blends (`happy_smile`, `blink_crescent`, `puff_cheeks`, `brow_fierce`), and (5) mounted props (`setPropMeshPrototypes`) or non-clipping wearable vertex-flex (`installWearableFlexShader`). |
| `src/render/audioEngine.ts` | Add procedural Web Audio cues routed strictly through `this.getOutputNode()` (`masterGain → DynamicsCompressorNode`). Reuse `this.noiseBuffer` (zero per-tap `createBuffer()`), scale vocals with `this.voicePitch`, capture `(voicePitch, isPterosaur)` before any `setTimeout`, and add continuous shimmer cues (like `playBubbleWandShimmer()`) for sustained gestures. |
| `src/render/particles.ts` | Trigger distinct concrete 3D silhouettes (`burstHearts`, `burstMusicalNotes`, `burstSleepZzz`, `burstQuestionMark`, `burstDustPuff`, `burstSparkles`) — never overload generic sparkles when a concrete icon fits better! |
| `src/render/thoughtBubble.ts` | If adding a new concrete `ThoughtBubbleKind`, add a clean pictorial icon to the pre-baked canvas atlas (avoid text or abstract shapes). |
| `src/render/snowballRenderer.ts` / `bubbleRenderer.ts` | Reference templates for 1-draw-call `InstancedMesh` + custom `ShaderMaterial` with `InstancedBufferAttribute` per-instance progress/seed and zero-allocation `sync()`. |

---

## 3. Cross-Platform Controls & UI Layer (`src/ui/`, `src/xr/`, `src/main.ts`)

| Platform / File | Wiring Rules |
| :--- | :--- |
| **Meta Quest 3 Hand & Controller (`src/xr/xrInput.ts`, `src/ui/quickRing.ts`)** | Add bare-hand gesture / fingertip poke or Quick Ring slot (use species-aware slot swap or outer wing slot — **never shift the 8 core clock angles!**). Mirror with Touch Plus controller button/stick mapping and subtle gentle haptics. Mirror celebrations in 3D (`OffscreenBubble3D`, Nest arcs, `QuickRing3D` beacons). |
| **Android / iOS Touch HUD (`src/ui/tabletArHud.ts`, `src/ui/itemIcons.ts`)** | Add a crisp custom 48×48 Storybook SVG in `itemIcons.ts` + distinct emoji fallback. Place into the appropriate upward Toy Tray or 3-Tab `🎭 Fun` Drawer (`Play` / `Dress-Up` / `Room`), keeping `≥ 62 px` (`≥ 78 px` Little Explorer) targets and `0–2 px` gutters. Call `markNewUnlocks()` on unlock and clear the `NEW` badge on first tap! |
| **Desktop Preview (`src/ui/desktopOverlay.ts`, `src/main.ts`)** | Add an unclaimed keyboard shortcut in `src/main.ts` (`window.addEventListener('keydown', ...)`), document it in `docs/CONTROLS.md` (CI checks every shortcut!), and make sure clicking/dragging in the 3D mock living room exercises the full AR flow. |
| **Toasts (`src/main.ts`)** | Every user-visible toast MUST pass `{ tone, iconText }` where `iconText` contains **only concrete emojis** (zero ASCII letters, zero digits like `1/3` — automatically stripped or rejected for Little Explorer 3–6!). |

---

## 4. Blender Asset & CI Guardrail Layer (`blender/scripts/`, `tests/`)

| File | Responsibility |
| :--- | :--- |
| `blender/scripts/nest_bake_utils.py` | Shared Cycles PBR baking (`bake_shared_pbr_atlas` with `isolate_ao_per_object=True`, `bake_metallic=True`, `double_sided=False`), `export_ktx2_glb()`, and `render_nest_studio_shot()`. |
| `blender/scripts/build_toys.py` / `build_wearables.py` | Author sculpted meshes + procedural Cycles source shaders → KTX2 `.glb` + studio preview PNG in `blender/work/`. |
| `blender/scripts/*_animations.py` | Author/update NLA clips + `morph_keys`, verify `jaw`/`eyelid` rotation signs and `root` `+Y` spin axis, and inspect via `pnpm run assets:qa`. |
| `tests/gimmickLifecycle.test.ts` & `tests/assetAndGuardrails.test.ts` | Universal table-driven lifecycle invariants automatically verify every registered `GimmickId` across tool/species/bedtime/reset/session transitions, passive-rest anti-loop, consumables, TTLs, and protected `BrainState` non-hijack; also add new `.glb` node names to `assetAndGuardrails.test.ts`. |
| `tests/dinoFeedbackTells.test.ts` & `tests/petCore.test.ts` | Add regression tests for state transitions, Desire targeting, Little Explorer `iconText` purity, audio limiter routing, and `target_unreachable` recovery. |
