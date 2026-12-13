# AR Dino Pet — Technical Architecture

> **Navigation:** [README](../README.md) · [How to Play](./HOW_TO_PLAY.md) · [Design](./DESIGN.md) · [Species](./SPECIES.md) · [Interactions & Bond](./INTERACTIONS.md) · [Controls & Gestures](./CONTROLS.md) · **Architecture** · [Asset Pipeline](./ASSET_PIPELINE.md)
>
> **Runtime (v1):** WebXR (`immersive-ar`) + Three.js (`r187`) + TypeScript + Vite (Local Wi-Fi HTTPS)
> **Supported Targets:** Meta Quest 3 (World-Space AR), Android Tablet / Phone Chrome + ARCore (Screen-Space Handheld AR), iPhone & iPad Safari (Touch 3D Living Room + 3DoF Camera AR), Desktop Preview Mode
> **Future Portability Target:** Godot 4 + OpenXR (standalone Meta Quest 3 APK)

---

## 1. Architectural Principles

1. **Fast Cross-Device WebXR Iteration:** Save TypeScript or Blender asset changes on Mac → hot-reload immediately on Meta Quest 3, Android Tablets/Phones, and iPhone/iPad over local Wi-Fi HTTPS, or verify live in Desktop Preview (`pnpm run dev:http`).
2. **Engine-Agnostic Core (`src/core/`):** Keep species definitions (`species.ts`), moods & unlocks (`petState.ts`), **Bonding System v3** (`bondingV3.ts`), 79-state behavior machine (`petBrain.ts` facade + `src/core/brain/*` internal modules), facial morph & wing-drape solver (`facialMorphSolver.ts`), Multi-Dino Playdate coordination (`playdateDirector.ts`), Soap Bubble (`bubbles.ts`), Melon Bowling (`bowlingSim.ts`), Picnic Treat Pool (`treatPoolSim.ts`) & Tug-of-War (`tugRope.ts`) physics, 12-strata 2.5D spatial mapping, OBB extraction & spatial policy (`src/core/spatial/*` + `spatialPolicy.ts` + `roomGraph.ts` barrel over `src/core/navigation/*` + `depthObstacles.ts` + `roomScanStore.ts`), photo/camera/WebXR light & shadow estimation (`lightEstimation.ts`), handheld gesture math (`tabletGestures.ts`), headless HUD state machines (`hudState.ts`), iOS/iPadOS detection & 3DoF orientation/orbit math (`cameraArMath.ts`), off-screen indicator math (`offscreenIndicator.ts`), PWA platform detection (`pwaInstall.ts`), and versioned persistence (`saveStore.ts`) as **100% pure TypeScript with zero Three.js or WebXR DOM imports** (enforced automatically by `tests/assetAndGuardrails.test.ts` and Oxlint!). All pure-TS modules, cross-layer `src/app/` orchestrators & asset contracts are verified by **`501` Vitest tests** across `45` suites and map cleanly to a future Godot 4 port.
3. **Graceful Spatial & Device Degradation:** Only `['local-floor']` is ever placed in WebXR `requiredFeatures`. All spatial, hand-tracking, depth-sensing, `light-estimation`, and `dom-overlay` capabilities live in `optionalFeatures` so the app gracefully adapts across Quest 3 Room Scan, Android ARCore Handheld AR, iPhone/iPad Camera AR / Touch 3D Room, Floor Playpen fallback, and Desktop Mock Room.
4. **Strict 72–90 FPS Budget:** Pre-allocated instanced particle/bubble pools, zero-GC scratch `Vector3`/`Quaternion`/`Euler`/`Matrix4` objects in render loops, compact Cycles-PBR `.glb` models (`≤ 20k` tris, `≤ 32` bones), and a single adaptive `PCFShadowMap` directional light (`512²` Quest 3 stereo & live mobile AR / `1024²` Photo Playroom with tight texel-snapped dino tracking / `2048²` fixed full-room frustum in 3D Living Room) paired with `ShadowMaterial` AR catchers.

---

## 2. Repository Structure

```text
ar-dino-pet/
├── AGENTS.md                        # Multi-session AI handoff checklist & Documentation-as-Part-of-Done rules
├── README.md                        # Public landing page, quickstart & documentation hub
├── index.html                       # App HTML shell + PWA manifest/apple-touch-icon links
├── package.json                     # pnpm scripts (dev, dev:http, check, test, lint, format, assets:*)
├── pnpm-workspace.yaml              # pnpm v12+ allowBuilds configuration
├── vite.config.ts                   # Dual-mode HTTPS (5174) / HTTP (5175) Vite config + /api/dev-trace middleware
├── .github/
│   ├── pull_request_template.md     # PR checklist including Documentation & Player Guide updates
│   └── workflows/                   # CI (Oxlint, oxfmt, Ruff, Vitest, build) & GitHub Pages deploy
├── assets/
│   └── concept/                     # Concept sheets & orthographic turnarounds (rex_baby, ptero_mini, trike_baby, brachio_baby)
├── blender/
│   ├── scripts/                     # Reproducible headless Blender 5.2 bpy Cycles-PBR sculpt/rig/export scripts
│   │   ├── build_rex_baby.py        # Lagoon Teal Baby T-Rex Cycles PBR sculpt → rex_baby.glb
│   │   ├── rex_animations.py        # 27-bone armature + 25-clip NLA contract
│   │   ├── build_ptero_mini.py      # Photorealistic Mini Pterodactyl Cycles PBR sculpt → ptero_mini.glb
│   │   ├── ptero_animations.py      # 30-bone pterosaur armature + 30-clip NLA contract
│   │   ├── build_trike_baby.py      # Sunset Terracotta Baby Triceratops Cycles PBR sculpt → trike_baby.glb
│   │   ├── trike_animations.py      # 29-bone quadruped ceratopsian armature + 28-clip NLA contract
│   │   ├── build_brachio_baby.py    # Sky Periwinkle Baby Brachiosaurus Cycles PBR sculpt → brachio_baby.glb
│   │   ├── brachio_animations.py    # 31-bone 3-segment long-neck armature + 30-clip NLA contract
│   │   ├── build_egg_and_nest.py    # Speckled egg + mossy Cozy Floor Nest → egg_and_nest.glb
│   │   ├── build_toys.py            # 13 props (incl. leaf_branch, flower_ring, snowball, xylophone) → toys.glb
│   │   └── build_wearables.py       # 9 wearables across 3 slots (hat, neck, face) → wearables.glb
│   └── work/                        # Local EEVEE/QA verification contact sheets (git-ignored)
├── docs/
│   ├── HOW_TO_PLAY.md               # Kid-and-adult-friendly Player's Guide & core mechanics walkthrough
│   ├── DESIGN.md                    # Vision, pillars, audio/juice & executive overview
│   ├── SPECIES.md                   # Baby T-Rex, Mini Pterodactyl & Baby Triceratops full species guide
│   ├── INTERACTIONS.md              # All shared & species gimmicks, moods, Bonding System v3, tricks & wearables
│   ├── CONTROLS.md                  # Complete Quest 3 Hands, Touch Plus, Android/iOS Touch HUD & Desktop reference
│   ├── ARCHITECTURE.md              # This file: WebXR (r187), 12-strata spatial map, Input, Brain, Persistence & Godot portability
│   ├── ASSET_PIPELINE.md            # Blender 5.2 bpy Cycles pipeline, glTF contracts, QA harness & New Species Playbook
│   ├── ROADMAP.md                   # Phased milestones & release checklist
│   └── LEARNINGS.md                 # Verified mistake & gotcha prevention journal (MUST read first!)
├── public/
│   ├── manifest.webmanifest         # Installable PWA manifest (Android, iOS, Meta Quest Horizon OS, Desktop)
│   ├── sw.js                        # Build-versioned (SHA-256 stamped), subpath-safe offline Service Worker with SKIP_WAITING auto-update
│   └── assets/
│       ├── icons/                   # PWA app icon suite (192², 512², 512² maskable, 180² Apple Touch, 32² favicon)
│       └── models/                  # Exported runtime .glb files (rex_baby, ptero_mini, trike_baby, brachio_baby, egg_and_nest, toys, wearables)
├── src/
│   ├── main.ts                      # Thin ~600-LOC composition root: Three.js r187 bootstrap, IBL, adapter wiring & PlayroomLoop launch
│   ├── style.css                    # Entry showcase, Stamp Card, Desktop HUD & WebXR :xr-overlay Touch HUD styling
│   ├── core/                        # 100% Pure TypeScript (ZERO Three.js / WebXR DOM imports)
│   │   ├── species.ts               # SpeciesId ('rex_baby' | 'ptero_mini' | 'trike_baby' | 'brachio_baby') & SPECIES_REGISTRY
│   │   ├── petState.ts              # Cozy moods, Heart Stages (Lv 1–5 + Keepsakes), 7 tricks, 4 wearables, Thought Bubbles
│   │   ├── bondingV3.ts             # Bonding System v3 (5 Daily Golden Stamps, Reunion Spark, Desire Bubbles, W=6 buffer, satiation buckets, Milestones, Quirks, Herd Familiarity)
│   │   ├── petBrain.ts              # 79-state deep public facade (~1,762 LOC): pre-allocated state bags, in-place resetToEgg(), exhaustive O(1) dispatch & re-exports
│   │   ├── brain/                   # 100% pure-TS zero-GC internal PetBrain modules (acyclic DAG)
│   │   │   ├── types.ts             # BrainState, BRAIN_STATE_PRIORITY, BrainEvent, BrainSnapshot, 12 stimuli, crouch solver, 9 pre-allocated state bags + reset*State() & BrainContext
│   │   │   ├── stateRegistry.ts     # Compile-time exhaustive STATE_HANDLERS (79 states), getActiveClipForBrain() & CLEAR_GIMMICK_HANDLERS (24 gimmicks)
│   │   │   ├── locomotion.ts        # Pure-Pursuit followPath, moveToward, flyToward3D, sanitizePose, faceToward, jump/nest/takeoff/landing helpers
│   │   │   ├── bondAndThoughts.ts   # Bonding v3 grantBond, Thought/Desire/Milestone bubble lifecycle & mood satisfaction cooldowns
│   │   │   ├── coreStateHandlers.ts # 30 core states & commands (egg, idle, wander, pet/tickle, eat/sneeze, fetch, firefly, hop, hideout, tricks, surprise, sleep, bubbles, xylophone, gift)
│   │   │   ├── flightHandlers.ts    # 16 Pterodactyl aerial, takeoff, land, two-hand falconry, air-fish, thermal, clap recall, sky hoops, amber, roost & wall-cling states
│   │   │   ├── speciesGimmickHandlers.ts # 16 species-exclusive states (grooming, Trike play-spar & melon bowling, Brachio table-peek/ring-toss/neck-hug/stomp, Rex tug-of-war)
│   │   │   ├── winterHandlers.ts    # 5 Winter Snowball & Mini AR Snowman Smash states
│   │   │   └── playdateHandlers.ts  # 12 Multi-Dino Playdate BUDDY_* states & coordinated chemistry commands
│   │   ├── playdateDirector.ts      # Multi-Dino Playdate choreography, Trio Chemistry, Contagious Chains & Herd Familiarity
│   │   ├── bubbles.ts               # Zero-GC 16-slot Floating Soap Bubble simulation
│   │   ├── bowlingSim.ts            # Pure-TS zero-GC Melon Bowling 3-pin triangle, knock physics & strike batching
│   │   ├── treatPoolSim.ts          # Pure-TS zero-GC 4-slot Picnic Treat scatter, ballistic arc, bite-claim & mouth tracking
│   │   ├── facialMorphSolver.ts     # Pure-TS zero-GC 79-state facial morph weights + ptero wing_fold_drape smoothstep solver
│   │   ├── toyPhysics.ts            # Zero-GC OBB/wall-plane/EDT ground-item collision & anti-flicker settling
│   │   ├── roomGraph.ts             # Clean 82-LOC barrel re-exporting all 64 public navigation symbols from src/core/navigation/*
│   │   ├── navigation/              # 100% pure-TS acyclic floor & airspace navigation modules
│   │   │   ├── types.ts             # PlayArea, obstacle, spot interfaces, constants & createDefaultPlaypen()
│   │   │   ├── blockedGrid.ts       # BlockedGrid rasterization, polygon sampling & BFS reachability mask
│   │   │   ├── clearanceAndSliding.ts # OBB/wall/EDT clearance queries, tangent wall-sliding & stepFloorSafe()
│   │   │   ├── furnitureSpots.ts    # NestZone, HopSurface, HideoutSpot, HighRoostSpot & WallClingSpot builders/pickers
│   │   │   ├── floorPathfinder.ts   # Binary-heap A* floor pathfinder, LOS string-pulling & wander sampling
│   │   │   └── airspace.ts          # 3D aerial clearance & obstacle avoidance steering for flying species
│   │   ├── spatialPolicy.ts         # Pure-TS Quest floor-plane scoring, reticle 900 ms stability filter, occlusion slab exclusions & saved-scan merge/dedup transforms
│   │   ├── depthObstacles.ts        # Height-field sample filter, polygon interior fill & furniture cluster extractor
│   │   ├── roomScanStore.ts         # Browser-persisted room layout serialization & reticle alignment math
│   │   ├── nestAnchor.ts            # Pure-TS WebXR XRAnchor drift stabilization & static nest placement lifecycle rules
│   │   ├── photoRoomScanner.ts      # Client-side CV room-photo scanner, perspective cover-fit camera math & 3D RoomPlayArea builder
│   │   ├── photoRoomStore.ts        # Browser-persisted multi-room (up to 3) Photo Playroom snapshot + calibration library
│   │   ├── lightEstimation.ts       # Pure-TS photo peak-cluster, live Camera AR & WebXR light-probe directional shadow estimator + smoother
│   │   ├── livingRoom.ts            # Pure-TS 3D Living Room Time-of-Day atmosphere presets (Morning/Golden/Cozy Night) & 7 interactive Easter-Egg state machine
│   │   ├── audioDesign.ts           # Pure-TS 4-species formant vocal profiles, 3D stereo pan/distance/muffle solver, pediatric EQ & celebration signatures
│   │   ├── bandJamMusic.ts          # Pure-TS 120 BPM 8-bar 4-piece Dino Band Jam musical score, live stem layering, solo ducking & Solo Riff arpeggios
│   │   ├── bandJamSequencer.ts      # Pure-TS zero-GC 120 BPM Band Jam step sequencer, beat debounce & solo spotlight timer
│   │   ├── gimmickCoordinator.ts    # Pure-TS zero-GC GimmickCoordinator deep module (exhaustive GIMMICK_CATALOG, lifecycle policies, conflict groups, passive-rest gating & PetBrain teardown)
│   │   ├── grownUpPrefs.ts          # Pure-TS Grown-Up preferences persistence (StorageLike) & zero-GC CozyBreakTimer
│   │   ├── desktopShortcuts.ts      # Declarative Desktop Preview keyboard shortcut registry (shared with docs/CONTROLS.md CI guardrail)
│   │   ├── xrHeldItem.ts            # Pure-TS Quest 3 held-item occlusion grace, quick-tap carry promotion, flick launch & Quick Ring dwell rules
│   │   ├── tapPriority.ts           # Pure-TS canonical Desktop/Handheld/Quest tap & companion precedence rules (lazy short-circuiting)
│   │   ├── sessionState.ts          # Pure-TS PlaySessionMode discriminated union & mode capability/thermal predicates
│   │   ├── spatial/                 # 12-Strata 2.5D Bayesian spatial mapping subsystem
│   │   │   ├── strataGrid.ts        # Zero-GC 12-strata log-odds grid + Amanatides-Woo DDA ray carving + 2-pass EDT costmap
│   │   │   ├── obb.ts               # Rotating Calipers minimum-area OBBs & non-convex L-sectional splitting
│   │   │   ├── spatialMapper.ts     # Unified Quest 3 + Android ARCore sensor fusion & tabletop HideoutSpot extraction
│   │   │   ├── sensorFrame.ts       # Normalized cross-platform depth/plane/mesh/hit-test frame contract
│   │   │   └── traceCodec.ts        # Compact `.ardtrace.gz` binary spatial trace encoder/decoder
│   │   ├── tabletGestures.ts        # Upward flick detection, cozy launch velocities & Screen-Perch pose math
│   │   ├── hudState.ts              # Pure-TS FIFO ToastQueue (w/ Little Explorer zero-ASCII sanitizer), TwoTapConfirmMachine, 5-slot ToyDockState & memoized unlock/Playdate diff keys
│   │   ├── cameraArMath.ts          # iPhone/iPad detection, 3DoF DeviceOrientation quaternion & touch-orbit math
│   │   ├── offscreenIndicator.ts    # Behind-camera-safe 3D→2D bubble clamping, Playdate separation & Quest 3 peripheral math
│   │   ├── pwaInstall.ts            # Cross-platform PWA installability detector, update check throttle & platform guide builder
│   │   └── saveStore.ts             # v3 multi-kid PlayerProfilesSave persistence (lossless v1/v2→v3 + Bonding v3 migration)
│   ├── sim/                         # Deterministic Spatial Benchmark & Synthetic Room Simulator (pure TS)
│   │   ├── syntheticRooms.ts        # 6 ground-truth synthetic living rooms (rotated couches, L-sectionals, low coffee tables, cluttered room)
│   │   ├── sensorSim.ts             # Realistic Android ARCore & Meta Quest 3 noise/occlusion ray simulators
│   │   └── spatialMetrics.ts        # Quantitative IoU, walkway clearance & hideout recall QA metrics
│   ├── xr/                          # WebXR session, spatial room mapping & unified XR input
│   │   ├── xrSession.ts             # Capability probing, requestArSession() (r187 depth-sensing, light-estimation & Chrome 147–148 guard)
│   │   ├── xrLightEstimator.ts      # Optional WebXR XRLightProbe / XRLightEstimate real-world directional lighting wrapper
│   │   ├── cameraArSession.ts       # iPhone/iPad rear-camera <video> + 3DoF DeviceOrientation AR + throttled 48×36 live light estimation
│   │   ├── photoPlayroomSession.ts  # Full-bleed locked room-photo backdrop, cover-fit camera sync & EXIF-aware photo decoder/scanner
│   │   ├── androidDepthSampler.ts   # 10 Hz Android ARCore CPU depth sampler (with Chrome 139+ pause/resume)
│   │   ├── questSoftOcclusion.ts    # Meta Quest 3 GPU-optimized soft occlusion helper
│   │   ├── roomWorld.ts             # Slim 3-tier spatial room facade (~968 LOC) coordinating SpatialMapper, ingest, occlusion/shadows & mock room w/ dispose()
│   │   ├── questSpatialIngest.ts    # Quest 3 plane-detection + mesh-detection barycentric ingest & shared zero-GC extractXrPlanePolygon()
│   │   ├── handheldSpatialIngest.ts # Android ARCore guided scan (10 Hz depth + 12 Hz 3×3 hit-test + unlabeled planes) & saved-scan baseline
│   │   ├── roomOcclusionAndShadows.ts # Tabletop-only depth-mask occlusion slabs (-1), ShadowMaterial catchers (0), Ghost Room & debug wireframes
│   │   ├── mockRoomBuilder.ts       # Desktop Tier 3 4 m × 4 m procedural mock living room & canonical play-area builder
│   │   ├── traceRecorder.ts         # Live `.ardtrace.gz` session trace capture + dev upload
│   │   └── inputAdapter.ts          # Quest 3 Hand Tracking (pinch/palm-up/perch/clap/updraft/shield-spar) + Touch Plus haptics
│   ├── render/                      # Three.js presentation layer
│   │   ├── gltfLoaders.ts           # Shared Three.js KTX2Loader (self-hosted public/assets/basis/) + GLTFLoader factory
│   │   ├── speciesRenderProfiles.ts # Exhaustive Record<SpeciesId, SpeciesRenderProfile> (biological SSS, sockets, colliders, halos, centralized groomZones & COMMON_TOUCH_ZONES)
│   │   ├── lightingRig.ts           # Zero-GC PCFShadowMap rig (2048² fixed full-room Living Room / 1024² Photo Playroom / 512² Quest 3 & live AR) + smooth light blending
│   │   ├── livingRoomActor.ts       # Lazy-loaded Cycles KTX2 Pixar/Ghibli living_room.glb, window sky/sunbeams/dust/fairy shaders, warm room PMREM IBL & Easter-Egg animations
│   │   ├── dinoActor.ts             # Slim glTF character facade (~1,559 LOC): atomic load, clipNonce playback, SmoothClipBlender, lookAt, groom/wall overlays & full GPU disposal
│   │   ├── skinShader.ts            # Biological multi-scale PBR skin + thin-membrane SSS/backlit onBeforeCompile shader patcher
│   │   ├── wearableMount.ts         # Shared createUprightBoneAnchor, exhaustive 23-wearable WEARABLE_RENDER_PROFILES (<=1.5 Hz), cloth flex shader, fitGroup isolation & 10-slot texture disposal
│   │   ├── eggNestActor.ts          # Speckled egg crack & hatch-tuck → evolving Cozy Floor Nest (Amber Heart Stones + 5 Stamp Medallions + Keepsakes + passing-fern rustle)
│   │   ├── toyShaders.ts            # Shared Quest-3-safe GLSL shaders (thermalWind, skyHoop, stompRipple, tambourineRipple) & upgradeToIridescentPhysical (reused by EggNestActor)
│   │   ├── toys.ts                  # Clean ToyManager facade (~794 LOC) + cascading ToyManager.dispose() over 8 focused sub-renderers
│   │   ├── toys/                    # Zero-GC modular toy sub-renderers
│   │   │   ├── treatRenderer.ts     # 4-slot Picnic Treat renderer backed by pure-TS TreatPoolSim
│   │   │   ├── fetchBallRenderer.ts # Fetch Ball + Lv 7 Musical Rainbow Fetch Ball renderer
│   │   │   ├── bowlingRenderer.ts   # Melon Bowling renderer backed by pure-TS BowlingSim
│   │   │   ├── bandInstrumentRenderer.ts # Tambourine + 4-Piece Dino Band Orchestra renderer
│   │   │   ├── aerialToyRenderer.ts # Firefly, Thermal column, 3 Sky Hoops & Amber Treasure renderer
│   │   │   ├── brachioToyRenderer.ts # Flower Ring-Toss & InstancedMesh Stomp Ripples renderer
│   │   │   ├── tugRopeRenderer.ts   # Tug-of-War Rope prop & live Bishop-frame catenary renderer
│   │   │   └── xylophoneAndGiftRenderer.ts # Lv 8 Mini-Xylophone & Lv 7+ Welcome-Home Gift renderer
│   │   ├── gimmickAdapter.ts        # Exhaustive production GimmickRuntimeAdapter (`Record<GimmickId, ...>`) bridging GimmickCoordinator to ToyManager, sims, scoped audio timers & held input
│   │   ├── bubbleRenderer.ts        # Single InstancedMesh Quest-3-stereo-safe Fresnel ShaderMaterial Soap Bubbles
│   │   ├── particles.ts             # Zero-GC instanced hearts, sparkles, arcing Nest sparks, pastel ♪ notes, sneeze smoke & zZz
│   │   ├── audioInstruments.ts      # Reusable Storybook acoustic instruments (Marimba/Kalimba/Celesta/Harp/Wood), formant creature synth & zero-GC noise/IR bank
│   │   ├── audioEngine.ts           # Storybook Acoustic Toy-Box mastering core (~735 LOC): pediatric comfort EQ, -6 dB limiter, 3D panner, polyphony stagger & AudioBusContext over 5 cue packs
│   │   ├── audio/                   # Modular WebAudio cue packs (zero setTimeout/setInterval, zero per-cue createBuffer, zero direct .destination)
│   │   │   ├── types.ts             # Pre-allocated AudioBusContext interface & shared playPitchSweepTone() helper
│   │   │   ├── vocalCues.ts         # 26 species-scaled vocal, sneeze, yawn, locomotion, emote, serenade & lullaby cues
│   │   │   ├── toyAndFoodCues.ts    # 26 treat chomp/gulp, fetch ball, rainbow chime, firefly, soap bubble, winter snowball & tug-rope cues
│   │   │   ├── speciesGimmickCues.ts # 23 Pterodactyl, Triceratops & Brachiosaurus signature gimmick cues
│   │   │   ├── bandAndMusicCues.ts  # 20 xylophone, toadstool drum, record player, 4-piece Band Jam orchestra & celebration fanfare cues
│   │   │   └── worldAndUiCues.ts    # 24 egg, shutter, UI, sleigh-bell, Cozy Nest sanctuary & Living Room Easter-Egg cues
│   │   └── xrUi/                    # 3D Three.js diegetic XR UI widgets (keeps src/ui/ 100% DOM-only!)
│   │       ├── quickRing.ts         # Quest 3 Palm-Up 8-slot species-aware 3D Quick Ring + Center Bubble Hub
│   │       ├── roomScanPanel3D.ts   # Meta Quest 3 stereo floating 3D Room Scan control card
│   │       ├── offscreenBubble3D.ts # Stereo-safe 3-slot Quest 3 peripheral 3D portrait indicator bubbles
│   │       └── thoughtBubble.ts     # Zero-text pre-baked floating Cartoon Thought / Desire / Milestone Bubbles
│   ├── ui/                          # 100% DOM-only UI layer (zero Three.js imports, enforced by Oxlint)
│   │   ├── playroomHud.ts           # Unified Playroom HUD (`layout: 'desktop' | 'handheld'`) w/ 5-slot Toy Dock, Fun Drawer, Playdate tray, FIFO toasts, `beforexrselect` isolation & `dispose()`
│   │   ├── entryScreen.ts           # Slim Live 3D Showcase Entry Menu & 5 Modals (Kid Profiles, Nicknames, Reset Egg, Grown-Ups 1.8 s hold, PWA Guide) w/ `dispose()`
│   │   ├── friendsTray.ts           # Shared Playdate Friends picker tray DOM markup & orb state sync reused by PlayroomHud & EntryScreen
│   │   ├── photoPlayroomModal.ts    # Interactive Photo Playroom upload/scan/zone-tuning setup modal
│   │   ├── stampCardModal.ts        # Zero-literacy Picture-Book Stamp Card modal (with discreet adult 📊 details toggle)
│   │   ├── offscreenBubbleHud.ts    # Zero-GC 3-slot glossy 2D tappable "Peek-a-Boo" off-screen dino bubbles
│   │   └── pwaController.ts         # `beforeinstallprompt` handler & 4-platform Install Guide modal
│   ├── app/                         # Testable cross-layer orchestration deep modules behind clean adapter seams
│   │   ├── sessionController.ts     # Canonical PlaySessionMode FSM across all 10 XR/Camera/Photo/3D/Showcase transitions, lighting & room-scan lifecycle
│   │   ├── companionPool.ts         # Multi-species CompanionSlot pool, multi-kid profiles, Playdate roster & Band Jam orchestration
│   │   ├── playroomActions.ts       # Deduplicated Desktop + Tablet gameplay triggers, scoped gimmick audio timers & HUD hints/toasts
│   │   ├── playroomLoop.ts          # 6-phase zero-GC per-frame simulation & render pipeline (+ createPerchAndSparGuides)
│   │   ├── brainEventRouter.ts      # Exhaustive zero-GC BrainEventHandlerMap routing all 103 PetBrain events to audio/VFX/toys/HUD
│   │   ├── worldHotspots.ts         # Cozy Floor Nest sanctuary & 3D Living Room Easter-Egg hotspot dispatcher
│   │   ├── inputDirector.ts         # Unified Desktop keyboard/pointer & Handheld touch gesture director (driven by tapPriority.ts)
│   │   └── xrInteractionController.ts # Zero-GC Quest 3 hand-tracking, 3D Quick Ring, held-item & controller select controller
│   ├── dev/                         # Lazy-loaded interactive developer QA sandboxes
│   │   ├── spatialTestGround.ts     # Interactive `?testground=1` 3D spatial sandbox & trace scrubber
│   │   └── animReviewStudio.ts      # Interactive `?animReview=` live Three.js animation review studio
└── tests/                           # 45 Vitest suites (501 tests) covering pure-TS core (incl. hudState, petBrainInvariants, facialMorphSolver, bowlingSim, treatPoolSim & spatialPolicy), 4-species audio matrix, exhaustive BrainEvent routing, SessionController/CompanionPool/PlayroomActions/Input/XR orchestrators, species/wearable registries, universal gimmick lifecycle invariants, DinoActor/ToyManager/RoomWorld GPU disposal, .glb contracts, spatial benchmarks & doc guardrails
```

---

## 3. WebXR Session, Three.js r187 Depth-Sensing & Dual-Mode Server (`xrSession.ts`)

### Safe `requestArSession()` Configuration
- Keeps **only `['local-floor']`** in `requiredFeatures` (never crashes if Space Data or hand tracking is denied).
- Requests `'hand-tracking'`, `'hit-test'`, `'plane-detection'`, `'mesh-detection'`, `'anchors'`, `'light-estimation'`, `'dom-overlay'` (when handheld), and platform-tailored optional **`'depth-sensing'`** inside `optionalFeatures`:
  - **Three.js `r187` (`>= 0.186`):** Fixes Three.js r170's `WebXRManager` `cpu-optimized` depth crash (`session.depthUsage === 'gpu-optimized'`).
  - **Android ARCore Handheld:** Requests `cpu-optimized` depth with valid W3C `depthTypeRequest` (`'raw'`/`'smooth'`, never `'raw-depth'`), sampled at 10 Hz via `AndroidDepthSampler` (with Chrome 139+ pause/resume), plus an Android Chrome 147–148 `XRProjectionLayer` guard (`crbug.com/579302690`) scoped strictly to non-Quest Android.
  - **Meta Quest 3:** Requests `gpu-optimized` depth for soft occlusion (`questSoftOcclusion.ts`) alongside `mesh-detection` and `plane-detection`.

### Headset AR vs. Handheld Android vs. iPhone/iPad Auto-Detection
`isHandheldArSession(session)` and `detectIosDevice()` route a single URL cleanly across devices:
- **Meta Quest 3:** World-space passthrough (`alpha: true`, `setClearColor(0x000000, 0)`, `ACESFilmicToneMapping`, `128px` procedural cube-PMREM `RoomEnvironment` IBL synced to key-light azimuth).
- **Android Tablet / Phone:** Auto-detected via `session.interactionMode === 'screen-space'` / `domOverlayState?.type === 'screen'`. Refreshes `subCam.projectionMatrixInverse` before every `raycaster.setFromCamera()` and cancels `beforexrselect` on every HUD control.
- **iPhone / iPad Safari:** Detected via iOS UA or `Macintosh` + `maxTouchPoints > 1`; runs `CameraArSession` (rear `<video>` + smoothed 3DoF `DeviceOrientationEvent`, requested synchronously before `getUserMedia`) or zero-permission Touch 3D Living Room.
- **Dual-Mode Local Server (`vite.config.ts`):**
  - `pnpm run dev` → HTTPS (`@vitejs/plugin-basic-ssl`) on port `5174` with `host: true` for Quest 3, Android & iOS on LAN.
  - `pnpm run dev:http` → HTTP (`VITE_NO_SSL=1`) on port `5175` for zero-cert-warning Desktop Preview and automated browser checks.

---

## 4. `RoomWorld` & 12-Strata 2.5D Spatial Architecture (`src/core/spatial/`)

`RoomWorld` (`src/xr/roomWorld.ts`) fuses real-world sensors through `SpatialMapper` (`src/core/spatial/spatialMapper.ts`) into a pure-TS `RoomPlayArea` (`src/core/roomGraph.ts`):

| Tier | Mode / Device | Spatial Data Sources | Capabilities |
| :--- | :--- | :--- | :--- |
| **Tier 1 (`ar_room_scan`)** | Meta Quest 3 with Room Setup / Scan | Two-pass `detectedPlanes` + `detectedMeshes` (`'global mesh'`, `'floor'`, `'wall face'`, `'couch'`, `'table'`, `'bed'`, `'window frame'`) + analytical 2D barycentric mesh rasterization + live depth/hit-test fusion | 12-strata 2.5D occupancy & 2-pass EDT costmap, Rotating Calipers OBBs (incl. L-sectional splitting), furniture & **tabletop-only depth-mask occlusion slabs**, `HopSurface`, `HideoutSpot`, `HighRoostSpot` (`0.72–2.28 m`), `WallClingSpot`, stereo `RoomScanPanel3D` |
| **Tier 2 (`ar_playpen`)** | Quest 3 without Space Setup **OR** Android ARCore | 2-step Guided Room Scan (**Lock Floor → 12 Hz 3×3 hit-test + 10 Hz CPU depth + unlabeled planes**) + browser persistence (`roomScanStore.ts`) + Ghost Room reticle alignment + expandable open playpen | Unrestricted off-screen beckoning, real furniture OBBs, `HopSurface`s, **Under-Table `HideoutSpot`s** with tabletop occlusion slabs, high roosts & vertical wall clings, live emerald floor tiles + 3D height pillars during scan |
| **Photo Playroom (`photo_playroom`)** | Tablets, Smartphones & Desktop (hands-free tabletop play!) | Client-side CV photo scanner (`photoRoomScanner.ts` + `photoRoomStore.ts`): horizon/floor-line estimation, couch/table/shelf zone detection, ambient lighting tint & interactive drag/slider tuning | Pixel-locked `object-fit: cover` perspective camera (zero gyro/orbit drift on flat tables!), real-photo depth-mask occlusion slabs for couches & under-table Peek-a-Boo, clickable furniture/shelves/walls, and photo-composited **📷 Save Photo** |
| **Tier 3 (`desktop_mock_room` / iOS 3D Room)** | Mac / PC Browser & iPhone/iPad 3D Room | Procedural 4 m × 4 m living room (`floor`, 4 walls, `couch`, `coffee table` with open underside, elevated wooden **Wall Shelf**, sunlit **Window Frame**) | 100% parity testing of nav-grid, occlusion, couch hopping, under-table hideout, high roosting, wall clinging, sky hoops, and bouncing fetch without a headset |

### Key Spatial Engineering Details
- **Furniture-Only 12-Strata 2.5D Bayesian Grid (`strataGrid.ts`):** Vertical height above calibrated `floorY` is binned into 12 strata with log-odds accumulation, Amanatides-Woo DDA free-space ray carving, multi-companion exclusion circles, a **furniture-only 4-CCL floor-clutter filter** (ignoring isolated `l1`-only floor items `< 0.20 m` and small low floor clutter `< 0.20 m²` / `< 0.44 m` not supporting a tabletop, such as shoes, toys, cables, and pillows), **tabletop-clutter hole closing** (ignoring mugs/books resting on tables via 2-pass closing & lower-quartile heights), a cruise-altitude upper-air obstacle mask (`bins 8–11`, `0.92–2.40 m`) for flying species, and 2-pass Euclidean Distance Transform (EDT) costmaps.
- **Rotating Calipers OBBs, Semantic-First Filtering, Post-Scan Lock & Reachability (`obb.ts`, `spatialMapper.ts`, `roomGraph.ts`):** Fits tight oriented bounding boxes to rotated couches and tables (eliminating >120% AABB overshoot), splits 45° L-sectionals into convex children when `fillRatio >= 0.68` and area shrinks `< 0.85×`, applies Quest 3 semantic-first `'global mesh'` clutter rejection when Space Setup furniture exists, locks floor obstacle ingestion after Android Guided Room Scan completes (`navigationLocked`) so walking feet/toys don't create mid-play craters, preserves stable `HopSurface`/`HighRoostSpot`/`HideoutSpot` IDs across 5 Hz re-bakes via centroid+height matching, emits verified `WallPlaneBound` segments, and runs a dino-anchored 4-connected BFS `reachableMask`.
- **Unified Two-Tier Wayfinding & Pure-Pursuit Steering (`roomGraph.ts`, `petBrain.ts`):** Rasterizes cleaned furniture OBBs + verified walls into a **single unified EDT navigation field** with **two-tier clearance** (tighter `hardRadiusM` core keeping `35–50 cm` living-room gaps passable + strong soft EDT aisle-centering penalty); zero-GC binary-heap A* supports **start-in-margin escape** so dinos grazing an edge always route smoothly back onto open floor; `PetBrain` follows paths via **Pure-Pursuit lookahead**, velocity-driven yaw alignment, 2-tick replan hysteresis, a rolling `0.85 s` net-displacement stuck detector with recent-stuck-zone avoidance, and smooth uncapped self-extrication; and `flyToward3D()` banks `ptero_mini` smoothly around scanned `wallPlanes` and upper-air obstacles (`airEdtDistSq`).
- **Safe Occlusion Masking:** Furniture and **tabletop-only Hideout slabs** use `MeshBasicMaterial({ colorWrite: false, depthWrite: true })` with `renderOrder = -1`. Coarse room shells (`'global mesh'`, walls, ceiling) are excluded from depth-mask occlusion so inward-bulging scan triangles never hide a flying or wall-clinging pterodactyl.
- **Local Spatial Test Ground (`?testground=1` & `tests/spatialBenchmark.test.ts`):** Runs deterministic synthetic Quest 3 & ARCore scans across 6 ground-truth rooms (including `cluttered_living_room` with floor shoes/toys, tabletop mugs/books, and a 30-second locomotion soak test), replays recorded `.ardtrace.gz` traces, and gates spatial accuracy in CI!

---

## 5. Unified Input Architecture (`inputAdapter.ts`, `tabletGestures.ts`, `cameraArMath.ts`)

All gameplay consumes clean intent signals rather than raw device APIs:
- **Quest 3 Bare Hands & Touch Plus (`src/xr/inputAdapter.ts`):**
  - Pinch hysteresis (`< 2.5 cm` start, `> 4.0 cm` release) + 5-frame rolling velocity smoothing (`4.4 m/s` cap) + `280 ms` hand-occlusion grace.
  - Left-hand Palm-Up (`0.25 s` facing HMD) opens `QuickRing3D` (8 slots + Center Soap Bubble Hub); flat outward palm (`0.30 s`, gated by `!isPalmUp` on left hand) sets `perchOfferHeld` on **both** hands for dual-hand falconry perching & Two-Hand Shuttle.
  - Upward open-palm sweep fires `updraftJustSwiped`; two-hand closing speed fires `clapJustDetected` (zero mic needed); vertical open palm (`|palmNormal.y| < 0.48`, `0.28 s`) fires `sparOfferHeld` for Baby Triceratops Play-Spar Boop!
  - Touch Plus mirrors all actions and exposes `pulseHaptics(side, intensity, durationMs)`.
- **Android / iOS Touch HUD (`src/core/tabletGestures.ts` + `src/core/hudState.ts` + `src/ui/playroomHud.ts`):**
  - Pure-TS `isUpwardFlick()`, `computeFlickLaunchVelocity()` (per-item arcs for `ball`, `fish`, `amber`, `melon`, treats), and `computeScreenPerchPose()` (close-up camera perch for `ptero_mini`).
  - Every HUD control cancels `beforexrselect` and stops `pointerdown` propagation; interactive button DOM is diff-cached so `setAnimationLoop` never cancels mobile touch clicks.

---

## 6. `PetBrain` (79-State Machine), `PlaydateDirector` & `DinoActor`

### Hierarchical Behavior State Machine (`src/core/petBrain.ts` + `src/core/brain/*`)
`PetBrain` ticks with clamped `dt <= 0.05s`, runs `sanitizePose()` self-healing every frame against non-finite inputs, groups all transient feature fields into **9 pre-allocated state bags** (allocated once in the constructor and reset in-place inside `resetToEgg()` for zero field leaks and zero steady-state GC), integrates **Bonding System v3** bout gating + proxemic orbit radii (`1.38 m → 0.38 m`), and dispatches all **79 states** via compile-time exhaustive `STATE_HANDLERS: Record<BrainState, StateStepFn>` and `CLEAR_GIMMICK_HANDLERS: Record<GimmickId, ...>` in `src/core/brain/stateRegistry.ts`:

- **Core Ground, Hideout, Bubbles, Gift & Xylophone (`30`, `coreStateHandlers.ts`):** `EGG_IDLE`, `EGG_HATCHING`, `IDLE`, `WANDER`, `APPROACH_PLAYER`, `HAPPY_HOP`, `PETTED`, `TICKLED`, `SEEK_TREAT`, `EATING`, `SNEEZING`, `FETCH_CHASE`, `FETCH_RETURN`, `FIREFLY_STALK`, `FIREFLY_POUNCE`, `HOP_APPROACH`, `HOP_UP`, `HOP_DOWN`, `HIDE_APPROACH`, `UNDER_HIDE`, `UNDER_PEEK`, `HIDE_POUNCE_OUT`, `TRICK`, `SURPRISE_EMOTE`, `SLEEPING`, `BUBBLE_CHASE`, `BUBBLE_POP`, `XYLOPHONE_APPROACH`, `XYLOPHONE_PLAY`, `GIFT_BRING`.
- **3D Flight & Pterodactyl Falconry (`16`, `flightHandlers.ts`):** `TAKEOFF`, `FLY_PATROL`, `FLY_TO_TARGET`, `LANDING`, `APPROACH_HAND_PERCH`, `HAND_PERCHED`, `AIR_FISH_INTERCEPT`, `THERMAL_SOAR`, `CLAP_RECALL`, `HOOP_RUN`, `TREASURE_SWOOP`, `TREASURE_RETURN`, `FLY_TO_ROOST`, `HIGH_ROOSTED`, `FLY_TO_WALL`, `WALL_CLINGING`.
- **Species-Exclusive Gimmicks (`16`, `speciesGimmickHandlers.ts`):** `GROOMING_PREEN`, `SPAR_PREP`, `SPAR_CHARGE`, `SPAR_BOOP`, `MELON_CHASE`, `MELON_NUDGE`, `TABLE_PEEK_APPROACH`, `TABLE_PEEK`, `RING_TOSS_CHASE`, `RING_TOSS_CATCH`, `NECK_HUG`, `STOMP_DANCE`, `TUG_APPROACH`, `TUG_PULL`, `TUG_TUMBLE`, `TUG_RETURN`.
- **Winter Snowball & Snowman Smash (`5`, `winterHandlers.ts`):** `SNOW_CHASE`, `SNOW_REACT`, `SNOW_BOMBER_SWOOP`, `SNOW_BOMBER_FLY`, `SNOWMAN_SMASH`.
- **Multi-Dino Playdate Chemistry (`12`, `playdateHandlers.ts`):** `BUDDY_GREET`, `BUDDY_PLAY`, `BUDDY_SPAR`, `BUDDY_FLYBY`, `BUDDY_CHEER`, `BUDDY_PARADE`, `BUDDY_GATHER_POSE`, `BUDDY_PASS`, `BUDDY_CUDDLE_JOIN`, `BUDDY_BAND_JAM`, `BUDDY_SKY_BOOP`, `BUDDY_FAREWELL`.

`BrainSnapshot` emits a monotonic `clipNonce` whenever a one-shot animation triggers so `DinoActor.playClip()` never restarts one-shot clips every frame yet cleanly replays repeated actions.

### `DinoActor` Presentation Layer (`src/render/dinoActor.ts`, `skinShader.ts`, `wearableMount.ts`)
- **Atomic Species Loading & Lifecycle Safety (`reloadSpecies()`, `dispose()`):** Uses the shared `KTX2Loader`-wired `GLTFLoader` (`src/render/gltfLoaders.ts`, hardware-transcoding BasisU KTX2 textures into ASTC/ETC2/BC7 GPU VRAM), awaits `loadAsync()` *before* disposing the previous model so transient Wi-Fi glitches never leave `modelRoot = null`, immediately disposes late-arriving async GLBs if `dispose()` ran in flight, applies multi-scale reptilian PBR + thin-membrane SSS/backlit shaders via `skinShader.ts`, and shares `wearables.glb` / `species_costumes.glb` prototypes across Playdate companions via `shareWearablesFrom()`.
- **Drift-Free Procedural Overlays & Pure-TS Morph Solver (`facialMorphSolver.ts`):** Snapshots rest quaternions for `neck`, `head`, `wing_upper_L/R`, and `wing_forearm_L/R` on load, restores them *before* `AnimationMixer.update(dt)`, delegates all 79-state glTF morph targets and `wing_fold_drape` wrist-angle smoothing to pure-TS `src/core/facialMorphSolver.ts`, and layers clamped additive `lookAt`, crest/wing/frill/dome grooming preen (`groomBlend`), and splayed wing-claw wall clinging (`wallClingBlend`).
- **Upright Counter-Rotated Sockets (`wearableMount.ts`):** `WearableMountController` creates tracked inverse-rest-quaternion child anchors under `socket_hat`, `socket_neck`, `face_bridge` (`head`), and `jaw_beard` (`jaw`) (auto-scaled per species) with `fitGroup` isolation and GPU cloth flex shaders so all 23 wearables sit upright regardless of Blender bone roll and clean up cleanly on re-mount or `dispose()`.
- **Bone-Bound Touch & Carrying Points:** Centralizes `COMMON_TOUCH_ZONES` and per-species `groomZones` in `speciesRenderProfiles.ts` (`head`, `chin`, `belly`, `crest`, `wing`, `frill`, `horns`, `dome`, and `long_neck`), plus `getMouthWorldPosition()` (`socket_mouth`) and `getTalonWorldPosition()` (`foot_L`/`foot_R` midpoint).

---

## 7. Multi-Kid Profiles, Bonding v3 & Multi-Species Persistence (`saveStore.ts`)

- Stored in `localStorage` under key `ar_dino_pet.save.v1` using **`schemaVersion: 3`** (`ProfilesSaveEnvelopeV3`), with automatic lossless migration from `schemaVersion: 1` / `2` and Bonding v2 → v3 saves.
- Structure (`PlayerProfilesSave`):
  - `activeProfileId: string`
  - `profiles: PlayerProfile[]` (`1..6` kid profiles), each with `id`, `name`, `avatar` (`ProfileAvatarId`), `colorHex`, `createdAtIso`, and an isolated `roster: PetRosterSave`:
    - `activeSpeciesId: 'rex_baby' | 'ptero_mini' | 'trike_baby'`
    - `displayMode: 'single' | 'all'` (Multi-Dino Playdate Mode)
    - `herdFamiliarity` (pairwise shared Playdate progression)
    - `profiles: Record<SpeciesId, PetProfile>` — each species independently persists `nickname`, `hatched`, `bondXp`, `bondLevel (1..5)`, `bondV3` (daily Golden Stamps, Reunion Spark bank, Desire Bubble counters, `W=6` ring buffer, satiation buckets, First-Moment Milestones, Nest Keepsakes, lifetime pillar counts), `unlockedTricks`, `unlockedWearables`, `equippedHat`, `equippedNeck`, `dominantHand`, `visitDays`, and `lastSeenIso`.

---

## 8. Performance Budget (Meta Quest 3 Stereo WebXR)

| Metric | Target Budget | Current Shipped Status |
| :--- | :--- | :--- |
| Frame Rate | **72–90 FPS** stereo | Locked via zero-GC loops, Quest `setFoveation(0.75)`, instanced Nest/Snowman/Quick Ring decor (`-110+` draws), and Fresnel/lightweight shaders (zero transmission passes!) |
| Dino Triangle Count | **≤ 20,000 tris** | `rex_baby`: `17,368` tris · `ptero_mini`: `19,702` tris · `trike_baby`: `16,738` tris · `brachio_baby`: `19,796` tris |
| Skeleton Bones | **≤ 32 bones** | `rex_baby`: `27` bones · `ptero_mini`: `30` bones · `trike_baby`: `29` bones · `brachio_baby`: `31` bones |
| Runtime `.glb` Size | Compact LAN / Pages load | KTX2 + precomputed `TANGENT` `2.51–3.51 MiB` per hero dino (`~8–13 MB` combined ASTC VRAM across all 4 species!) · palette-atlased props/nest/wearables `198–387 KB` (`wearables.glb` `9` prims / `1` mat, `toys.glb` `20` prims / `9` mats) |
| Shadows & Thermal | Adaptive directional PCF shadows + mobile thermal cap | Single adaptive `PCFShadowMap` (`2048²` fixed full-room 3D Living Room · `1024²` texel-snapped Photo Playroom · `512²` Quest 3 stereo & live mobile Camera/ARCore with `1.5×` DPR & `720p` rear video cap) + `ShadowMaterial` catchers |
| Audio & Privacy | Kid-safe loudness + zero-network production | `AudioEngine` (`audioDesign.ts` + `audioInstruments.ts` + `src/render/audio/*`) pre-baked zero-GC noise/reverb bank + `-2.8 dB` 3.6 kHz pediatric comfort EQ + master volume + `-6 dB` `DynamicsCompressorNode` soft limiter + 3D stereo panning & under-table muffle; `SpatialTraceRecorder` `/api/dev-trace` strictly gated behind `import.meta.env.DEV` |
| GC Pressure | Zero per-frame allocations | Module-level scratch math + pre-allocated instanced particle, bubble, nest, hoop & bowling pools |

---

## 9. Godot 4 OpenXR Portability Plan

Because `public/assets/models/*.glb` strictly follow glTF 2.0 contracts and `src/core/` has zero Three.js/DOM dependencies, porting to a native standalone Quest 3 APK in **Godot 4 + OpenXR** requires:
1. **3D Assets:** Drop `public/assets/models/*.glb` straight into Godot 4 (all bones, Cycles PBR maps, morph targets, sockets, and NLA clips import natively).
2. **Core Domain (`src/core/`):** Translate pure-TS `species.ts`, `petState.ts`, `bondingV3.ts`, `petBrain.ts` + `src/core/brain/*`, `facialMorphSolver.ts`, `playdateDirector.ts`, `bubbles.ts`, `bowlingSim.ts`, `treatPoolSim.ts`, `roomGraph.ts` + `src/core/navigation/*`, `spatialPolicy.ts`, `src/core/spatial/*`, and `saveStore.ts` 1:1 into GDScript or C#.
3. **Engine Boundary:** Replace only `src/xr/` (Godot OpenXR Meta Scene API + Depth API + Hand Tracking) and `src/render/` (`Node3D` / `AnimationTree` / `AudioStreamPlayer3D`).

---

## Related Docs
- [HOW_TO_PLAY.md](./HOW_TO_PLAY.md) — Friendly Player's Guide & core mechanics
- [ASSET_PIPELINE.md](./ASSET_PIPELINE.md) — Blender 5.2 Cycles PBR pipeline, rigs, NLA contracts & New Species Playbook
- [LEARNINGS.md](./LEARNINGS.md) — Real Quest 3, Android Chrome, iOS Safari, Three.js, and Blender 5.2 pitfalls & guardrails
- [SPECIES.md](./SPECIES.md) · [INTERACTIONS.md](./INTERACTIONS.md) · [CONTROLS.md](./CONTROLS.md)
