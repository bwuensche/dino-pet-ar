# AR Dino Pet — Technical Architecture

> **Navigation:** [README](../README.md) · [How to Play](./HOW_TO_PLAY.md) · [Design](./DESIGN.md) · [Species](./SPECIES.md) · [Interactions & Bond](./INTERACTIONS.md) · [Controls & Gestures](./CONTROLS.md) · **Architecture** · [Asset Pipeline](./ASSET_PIPELINE.md)
>
> **Runtime (v1):** WebXR (`immersive-ar`) + Three.js (`r187`) + TypeScript + Vite (Local Wi-Fi HTTPS)
> **Supported Targets:** Meta Quest 3 (World-Space AR), Android Tablet / Phone Chrome + ARCore (Screen-Space Handheld AR), iPhone & iPad Safari (Touch 3D Living Room + 3DoF Camera AR), Desktop Preview Mode
> **Future Portability Target:** Godot 4 + OpenXR (standalone Meta Quest 3 APK)

---

## 1. Architectural Principles

1. **Fast Cross-Device WebXR Iteration:** Save TypeScript or Blender asset changes on Mac → hot-reload immediately on Meta Quest 3, Android Tablets/Phones, and iPhone/iPad over local Wi-Fi HTTPS, or verify live in Desktop Preview (`pnpm run dev:http`).
2. **Engine-Agnostic Core (`src/core/`):** Organized into **12 acyclic pure-TS domain folders** — `domain/` (`species.ts`, `dinoBody.ts`, `seasons.ts`, `gimmickTypes.ts`, `bondingV3.ts`, `wearables.ts`, `petState.ts`, `bondProgression.ts`), `audio/` (`audioDesign.ts`, `bandJamMusic.ts`, `bandJamSequencer.ts`), `platform/` (`sessionState.ts`, `adaptiveQuality.ts`, `cameraArMath.ts`, `pwaInstall.ts`, `animReviewParams.ts`), `hud/` (`kidMenu.ts`, `hudState.ts`, `offscreenIndicator.ts`, `showcaseCamera.ts`), `spatial/` (12-strata 2.5D mapping, OBB extraction, photo CV, light estimation & spatial/nest policies), `navigation/` (`roomGraph.ts` named facade over 6 floor/airspace modules), `persistence/` (`*Store.ts` versioned stores), `sims/` (`toyPhysics.ts` + `playroomToysSim.ts` composing all 9 pure-TS toy sims: `bubbleSim.ts`, `snowballSim.ts`, `tugRopeSim.ts`, `bowlingSim.ts`, `treatPoolSim.ts`, `fetchBallSim.ts`, `aerialToySim.ts`, `flowerRingSim.ts`, `keepsakeToySim.ts`), `mind/` (`speciesMindProfiles.ts`, `roomInterestCatalog.ts`, `shortTermMemory.ts`, `activityCatalog.ts`, `livingRoomActivities.ts`, `mindScorer.ts`, `beatRunner.ts` — 100% offline Pixar-beat autonomous AI), `brain/` (`petBrain.ts` 81-state facade, 13 internal handlers/helpers incl. `mindHandlers.ts` & `facialMorphSolver.ts`), `gameplay/` (`gimmickCoordinator.ts`, `dinoContactSolver.ts`, `playdateRoster.ts`, `playdateBallRally.ts`, `playdateStoryCatalog.ts`, `playdateStories.ts`, `playdateDirector.ts`, `nestInteractions.ts`, `livingRoom.ts`), and `input/` (`desktopShortcuts.ts`, `tabletGestures.ts`, `tapPriority.ts`, `xrHeldItem.ts`) — with **zero Three.js or WebXR DOM imports** (enforced mechanically by `.oxlintrc.json` intra-layer walls and `tests/guardrails/architectureGuardrails.test.ts`!). All pure-TS domains, cross-layer `src/app/` orchestrators (`PlayroomRuntime`, `SessionController`, `AdaptiveQualityBridge`, `PlayroomLoop`, `BandJamController`, `CompanionPool`, `InputDirector`, `XrInteractionController`, `PlayroomActions`, `BrainEventRouter`, `MindBridge`, `WorldHotspots`), runtime/asset guardrails & spatial benchmarks are verified by **`660` Vitest tests** across **`68` suites** (plus fast targeted scripts `pnpm run test:unit`, `test:integration`, `test:guardrails`, `test:benchmarks`, `perf:assets`, `perf:bench`) and map cleanly to a future Godot 4 port.
3. **Graceful Spatial & Device Degradation:** Only `['local-floor']` is ever placed in WebXR `requiredFeatures`. All spatial, hand-tracking, depth-sensing, `light-estimation`, and `dom-overlay` capabilities live in `optionalFeatures` so the app gracefully adapts across Quest 3 Room Scan, Android ARCore Handheld AR, iPhone/iPad Camera AR / Touch 3D Room, Floor Playpen fallback, and Desktop Mock Room.
4. **Strict 60–90 FPS Budget:** Pre-allocated dense `0..liveCount-1` compacted `ParticlePool` & subdiv-2 `BubbleRenderer`, zero-GC scratch `Vector3`/`Quaternion`/`Euler`/`Matrix4` & spatial/A* buffers (`obb.ts`, `blockedGrid.ts`, lazy `floorPathfinder.ts`, single post-overlay `DinoActor` world-matrix sweep, O(1) `SmoothClipBlender`), invariant `NUM_POINT_LIGHTS` + 2 shared uniform-driven biological skin shader programs (plus `mobileBalanced` Android/iOS mode skipping secondary clearcoat normal/roughness & sheen + `2×` anisotropy) + runtime `stripZeroDeltaMorphTargets()`, lazy-mounted wearables, post-first-frame deferral of `toys.glb` & unadorned `wearables.glb`/`species_costumes.glb` (`-66.9%` cold-start blocking GLBs), compact mipmapped KTX2 + `KHR_mesh_quantization` + watertight backface-culled `.glb` models (`≤ 20k` tris, `≤ 32` bones, ~70% constant anim channels stripped), pure-TS `AdaptiveQualityController` + persisted handheld tier (`adaptiveQuality.ts` + `adaptiveQualityStore.ts` + `adaptiveQualityBridge.ts`: EWMA DPR scaling w/ `5.5 s` resize cooldown, `shadowMap.autoUpdate = false` cadence up to 1-in-4, hero-only dino/zero-accessory shadows at Tier 1+, ambient dust/steam shedding at Tier 2+, particle caps) + HiDPI handheld MSAA policy (`resolveWebGlAntialias`), merged `LivingRoomActor` procedural geometries, handheld DPR/WebXR framebuffer scaling, and a single adaptive `PCFShadowMap` directional light (`512²` Quest 3 stereo & live mobile AR / `1024²` Photo Playroom & handheld 3D Living Room / `2048²` fixed full-room frustum on Desktop 3D Living Room) with static room/nest Cycles-AO shadow-pass relief + 2-tri coffee-table shadow proxy paired with `ShadowMaterial` AR catchers.

---

## 2. Repository Structure

```text
ar-dino-pet/
├── AGENTS.md                        # Multi-session AI handoff checklist & Documentation-as-Part-of-Done rules
├── CONTEXT.md                       # Canonical ubiquitous-language domain glossary for the codebase
├── README.md                        # Public landing page, quickstart & documentation hub
├── index.html                       # App HTML shell + PWA manifest/apple-touch-icon links
├── package.json                     # pnpm scripts (dev, dev:http, check, test, test:{unit,integration,guardrails,benchmarks}, lint, format, assets:*)
├── pnpm-workspace.yaml              # pnpm v12+ allowBuilds configuration
├── vite.config.ts                   # Dual-mode HTTPS (5174) / HTTP (5175) Vite config, vendor-three chunk, SHA-256 sw.js stamp & /api/dev-trace middleware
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
│   │   ├── build_toy_basket.py      # Portable Woven Toy Basket & 4 kid-delight toys (duck, balloon, jack-in-the-box, plushie) → toy_basket.glb
│   │   └── build_wearables.py       # 11 wearables across 3 slots (hat, neck, face) → wearables.glb
│   └── work/                        # Local EEVEE/QA verification contact sheets (git-ignored)
├── docs/
│   ├── HOW_TO_PLAY.md               # Kid-and-adult-friendly Player's Guide & core mechanics walkthrough
│   ├── DESIGN.md                    # Vision, pillars, audio/juice & executive overview
│   ├── SPECIES.md                   # Baby T-Rex, Mini Pterodactyl, Baby Triceratops & Baby Brachiosaurus full species guide
│   ├── INTERACTIONS.md              # All shared & species gimmicks, moods, Bonding System v3, tricks & wearables
│   ├── CONTROLS.md                  # Complete Quest 3 Hands, Touch Plus, Android/iOS Touch HUD & Desktop reference
│   ├── ARCHITECTURE.md              # This file: WebXR (r187), 12-strata spatial map, Input, Brain, Persistence & Godot portability
│   ├── ASSET_PIPELINE.md            # Blender 5.3 bpy Cycles pipeline, glTF contracts, QA harness & New Species Playbook
│   ├── ROADMAP.md                   # Phased milestones & release checklist
│   ├── LEARNINGS.md                 # Verified mistake & gotcha prevention journal (MUST read first!)
│   └── adr/                         # Architecture Decision Records (0001–0010, sequential NNNN-slug.md enforced by CI)
├── public/
│   ├── manifest.webmanifest         # Installable PWA manifest (Android, iOS, Meta Quest Horizon OS, Desktop)
│   ├── sw.js                        # Build-versioned (SHA-256 stamped), subpath-safe offline Service Worker with SKIP_WAITING auto-update
│   └── assets/
│       ├── icons/                   # PWA app icon suite (192², 512², 512² maskable, 180² Apple Touch, 32² favicon)
│       └── models/                  # Exported runtime .glb files (4 dinos, egg_and_nest, nest_upgrades, toys, toy_basket, wearables, species_costumes, band_instruments, living_room)
├── src/                             # Strictly acyclic max-depth-3 layout (183 files: 182 .ts + style.css, 0 index.ts barrels, 0 cycles)
│   ├── main.ts                      # Thin <= 620-LOC composition root (619 LOC): Three.js r187 bootstrap, IBL, adapter wiring & PlayroomLoop launch
│   ├── style.css                    # Entry showcase, Stamp Card, Desktop HUD & WebXR :xr-overlay Touch HUD styling
│   ├── vite-env.d.ts
│   ├── core/                        # 100% Pure TypeScript across 12 acyclic domain folders (ZERO Three.js / DOM / WebXR)
│   │   ├── domain/                  # [8] Foundational leaf catalogs, anatomical body colliders, moods, bonding, wearables, seasons & gimmick IDs
│   │   │   ├── species.ts           # SpeciesId ('rex_baby' | 'ptero_mini' | 'trike_baby' | 'brachio_baby'), SPECIES_REGISTRY & getFavoriteTreatForSpecies()
│   │   │   ├── dinoBody.ts          # Exhaustive 4-species 3D multi-zone body colliders, peer avoidance steering & unified BodyContactSignal contract
│   │   │   ├── seasons.ts           # SeasonalTag, winter calendar window & ?winter= / ?season= query overrides
│   │   │   ├── gimmickTypes.ts      # Pure leaf unions: GimmickId, BrainStimulusPriority & TreatType
│   │   │   ├── bondingV3.ts         # Bonding System v3 (5 Daily Golden Stamps, Reunion Spark, Desire Bubbles, W=6 buffer, satiation, Milestones, Quirks, Herd Familiarity)
│   │   │   ├── wearables.ts         # 23 wearables across 3 slots (hat/neck/face), 4 Lv 1 costumes, seasonal availability, clearances & outfit cycling
│   │   │   ├── petState.ts          # PetProfile, cozy moods, 8 tricks, nicknames, Thought Bubbles & mood/personality descriptors
│   │   │   └── bondProgression.ts   # Heart Stages (Lv 1–8 + Keepsakes), level unlocks, grantBondXp() & v2→v3 threshold migration
│   │   ├── audio/                   # [3] Pure-TS acoustic & music theory (depends ONLY on domain/)
│   │   │   ├── audioDesign.ts       # 4-species formant vocal profiles, 3D stereo pan/distance/muffle solver & pediatric EQ
│   │   │   ├── bandJamMusic.ts      # 120 BPM 8-bar 4-piece Dino Band Jam musical score & Solo Riff arpeggios
│   │   │   └── bandJamSequencer.ts  # Zero-GC 120 BPM Band Jam step sequencer & solo spotlight timer
│   │   ├── platform/                # [5] Pure-TS session/device/adaptive-quality/PWA/query capabilities
│   │   │   ├── sessionState.ts      # PlaySessionMode union, PlayModeChoice, XrCapabilityReport, capability/DPR/MSAA predicates & zero-GC CozyBreakTimer
│   │   │   ├── adaptiveQuality.ts   # Pure-TS EWMA AdaptiveQualityController (4 tiers, DPR scale, shadow cadence, handheld shadow & particle caps)
│   │   │   ├── cameraArMath.ts      # iPhone/iPad detection, 3DoF DeviceOrientation quaternion & touch-orbit math
│   │   │   ├── pwaInstall.ts        # Cross-platform PWA installability detector, update throttle & SW_BUILD_VERSION_PLACEHOLDER
│   │   │   └── animReviewParams.ts  # ?animReview= URL query parser
│   │   ├── hud/                     # [4] Pure-TS Storybook menu, HUD state machines & showcase framing
│   │   │   ├── kidMenu.ts           # KidToolId, QuickRingAction, 5-slot Toy Dock & wearable permanence catalog, species UI theme
│   │   │   ├── hudState.ts          # FIFO ToastQueue, TwoTapConfirmMachine, 5-slot ToyDockState, AutoHideHintController & memoized diff keys
│   │   │   ├── offscreenIndicator.ts # Behind-camera-safe 2D/3D Peek-a-Boo indicator & Playdate separation math
│   │   │   └── showcaseCamera.ts    # Entry Screen setViewOffset() framing & showcase backdrop mode resolver
│   │   ├── spatial/                 # [9] 12-Strata 2.5D mapping, OBBs, photo CV, light estimation & spatial policies
│   │   │   ├── sensorFrame.ts       # Normalized cross-platform depth/plane/mesh/hit-test frame contract
│   │   │   ├── strataGrid.ts        # Zero-GC 12-strata log-odds grid + DDA carving + floor-tile/height-column queries
│   │   │   ├── obb.ts               # Rotating Calipers minimum-area OBBs & non-convex 45° L-sectional splitting
│   │   │   ├── spatialMapper.ts     # Unified Quest 3 + Android ARCore sensor fusion & tabletop HideoutSpot extraction
│   │   │   ├── traceCodec.ts        # Compact .ardtrace.gz binary spatial trace encoder/decoder
│   │   │   ├── spatialPolicy.ts     # Quest floor scoring, reticle stability filter, occlusion allowlist & fallback wall clings
│   │   │   ├── photoRoomScanner.ts  # Client-side CV room-photo scanner, cover-fit perspective math & RoomPlayArea builder
│   │   │   ├── lightEstimation.ts   # Photo peak-cluster, live Camera AR & WebXR light-probe directional shadow estimator
│   │   │   └── nestAnchorPolicy.ts  # Pure-TS WebXR XRAnchor drift stabilization & static initial-placement lifecycle
│   │   ├── navigation/              # [7] 2D/3D play-area floor pathfinding & aerial steering
│   │   │   ├── roomGraph.ts         # Named entry facade re-exporting all public navigation symbols
│   │   │   ├── types.ts             # RoomPlayArea, obstacle/spot interfaces & createDefaultPlaypen()
│   │   │   ├── blockedGrid.ts       # 2-pass EDT BlockedGrid builder & BFS reachability mask
│   │   │   ├── clearanceAndSliding.ts # OBB/wall/EDT clearance queries, tangent wall-sliding & stepFloorSafe()
│   │   │   ├── furnitureSpots.ts    # NestZone, HopSurface, HideoutSpot, HighRoostSpot & WallClingSpot builders/pickers
│   │   │   ├── floorPathfinder.ts   # Binary-heap A* floor pathfinder, LOS string-pulling & wander sampling
│   │   │   └── airspace.ts          # 3D aerial clearance & upper-air obstacle avoidance steering for flying species
│   │   ├── persistence/             # [5] Versioned StorageLike persistence stores (100% *Store.ts)
│   │   │   ├── saveStore.ts         # v3 multi-kid PlayerProfilesSave persistence (lossless v1/v2→v3 + Bonding v3 migration)
│   │   │   ├── roomScanStore.ts     # SavedRoomScan schema, nest-local XZ transforms, validation clamps & live-room merge
│   │   │   ├── photoRoomStore.ts    # Browser-persisted multi-room (up to 3) Photo Playroom library
│   │   │   ├── grownUpPrefsStore.ts # Grown-Up preferences persistence (volume, break timer minutes, Little Explorer, preferred play mode)
│   │   │   └── adaptiveQualityStore.ts # Learned handheld AdaptiveQualityTier persistence (prevents mid-play DPR resize hitches)
│   │   ├── sims/                    # [12] Pure-TS zero-GC toy/physics simulations (toyPhysics + playroomToysSim + 10 *Sim.ts, owning all toy stimulus types)
│   │   │   ├── toyPhysics.ts        # Shared stepBallisticBody, OBB/wall-plane/EDT collision, settle deadband & grounded sphere visual Y
│   │   │   ├── playroomToysSim.ts   # PlayroomToySims unified owner composing all 10 toy sims with unified stepping & clearGimmick()
│   │   │   ├── bubbleSim.ts         # 16-slot Floating Soap Bubble simulation
│   │   │   ├── snowballSim.ts       # Winter Snowball Fight & 3-stage Snowman simulation
│   │   │   ├── tugRopeSim.ts        # Tug-of-War catenary rope, buddy-tug eligibility, floor ray hit-test & TugRopeStimulus
│   │   │   ├── bowlingSim.ts        # 3-pin Melon Bowling triangle, knock physics, MelonStimulus & strike batching
│   │   │   ├── treatPoolSim.ts      # 4-slot Picnic Treat scatter, ballistic arc, bite-claim, mouth tracking & TreatStimulus
│   │   │   ├── fetchBallSim.ts      # Fetch Ball + Lv 7 Rainbow Ball ballistic physics, 4-style buddy-pass solver, hit-tests & BallStimulus
│   │   │   ├── aerialToySim.ts      # Firefly follow/nudge, 8.5s Thermal, 3-slot Sky Hoops, Amber Treasure ballistics & aerial stimuli
│   │   │   ├── flowerRingSim.ts     # Brachiosaurus Flower Ring-Toss ballistic arc, monotonic id, 11s TTL & FlowerRingStimulus
│   │   │   ├── keepsakeToySim.ts    # Lv 8 6-bar Xylophone cooldown/glow/TTL & Lv 7+ Welcome-Home Gift FSM + XylophoneStimulus
│   │   │   └── toyBasketSim.ts      # Portable Living Room + AR Woven Toy Basket & 4 basket toys (squeaky duck, keepy balloon, jack-in-the-box, cuddle plush)
│   │   ├── mind/                    # [8] 100% Offline pure-TS DinoMind autonomous AI (leaf domain: imports ONLY domain/ & navigation/)
│   │   │   ├── types.ts             # Beat specs, ActivitySpec, RoomInterest, ShortTermMemory, MindDecisionTrace & PlayerPresenceSignal
│   │   │   ├── speciesMindProfiles.ts # Data-driven 4-species temperament vectors & personality weights (extensible to 5th+ species)
│   │   │   ├── roomInterestCatalog.ts # Zero-GC RoomPlayArea, sunbeam, nest prop, portable Toy Basket (Living Room + AR), 3D Living Room toybox & player interest extractor
│   │   │   ├── shortTermMemory.ts   # Fixed-size zero-GC ring buffer (anti-repetition boredom decay & Spicy Pepper comedic caution)
│   │   │   ├── activityCatalog.ts   # 16 core declarative Pixar multi-beat solo & cheeky-invitation ActivitySpecs (incl. portable basket_toy_pick + livingRoomActivities)
│   │   │   ├── livingRoomActivities.ts # 8 declarative 3D Living Room toybox ActivitySpecs (mirror, blocks, mobile, basket, DJ, pouf, plant, globe)
│   │   │   ├── mindScorer.ts        # Zero-GC utility AI scorer with boredom decay, energy pacing & explainable MindDecisionTrace
│   │   │   └── beatRunner.ts        # Bounded, instantly-interruptible Pixar beat stepper (notice -> approach -> act -> cheeky_check -> payoff)
│   │   ├── brain/                   # [14] Single-dino 83-state AI motor engine & pure-TS facial morph solver
│   │   │   ├── petBrain.ts          # Deep public facade: encapsulated 10 state bags, BrainFrameInputs update(), zero-GC BrainSnapshot & O(1) dispatch
│   │   │   ├── types.ts             # BrainState, StateSpec, BrainFrameInputs (re-exporting toy stimulus types from ../sims/), BrainEvent, BrainSnapshot & BrainContext
│   │   │   ├── stateRegistry.ts     # Unified exhaustive STATE_SPECS (83, deriving BRAIN_STATE_PRIORITY & BRAIN_STATE_MORPH_PROFILE) & CLEAR_GIMMICK_HANDLERS (25)
│   │   │   ├── locomotion.ts        # Pure-Pursuit followPath, flyToward3D, sanitizePose & jump/nest/takeoff helpers
│   │   │   ├── bondAndThoughts.ts   # Bonding v3 grantBond, Thought/Desire/Milestone bubble lifecycle & mood cooldowns
│   │   │   ├── coreStateHandlers.ts # 30 core ground, hideout, bubble, gift & xylophone states (delegating calm idle deliberation to DinoMind)
│   │   │   ├── fetchAndFireflyHandlers.ts # Fetch chase/return, Firefly stalk/pounce & Portable Toy Basket approach/play handlers
│   │   │   ├── fishCatchHandlers.ts # Pterodactyl mid-air fish stoop/lunge/gulp handlers
│   │   │   ├── flightHandlers.ts    # 17 Pterodactyl aerial, falconry, hoop, thermal, roost & wall-cling states
│   │   │   ├── speciesGimmickHandlers.ts # 16 Trike, Brachio & Rex signature states
│   │   │   ├── winterHandlers.ts    # 5 Winter Snowball & Snowman Smash states
│   │   │   ├── playdateHandlers.ts  # 12 Multi-Dino Playdate BUDDY_* states & coordinated chemistry commands
│   │   │   ├── mindHandlers.ts      # AUTONOMOUS_BEAT motor bridge, Spicy Pepper caution memory & Curiosity Contagion emitter
│   │   │   └── facialMorphSolver.ts # 83-state facial morph weights + ptero wing_fold_drape smoothstep solver
│   │   ├── gameplay/                # [10] Multi-actor & interactive-world gameplay coordinators
│   │   │   ├── blockTowerPhysics.ts # Deterministic 3D Living Room block-tower topple & restack physics
│   │   │   ├── gimmickCoordinator.ts # Exhaustive GIMMICK_CATALOG, lifecycle policies, conflict groups & teardown coordinator
│   │   │   ├── playdateRoster.ts    # Multi-Dino Playdate selection state, active companion filtering, member toggling & Herd Familiarity counters
│   │   │   ├── playdateBallRally.ts # Stateful Playdate fetch-ball claim & pass-around rally arbitration
│   │   │   ├── playdateStoryCatalog.ts # Role matcher (`can_fly`/`grounded`/`bold`/etc.) & 10 declarative Playdate story ActivitySpecs
│   │   │   ├── playdateStories.ts   # PlaydateStoryDirector: Curiosity Contagion blackboard + 6 multi-beat cast vignettes w/ zero-orphan release
│   │   │   ├── dinoContactSolver.ts # Zero-GC multi-zone PGS collision solver, slot/spawn deconfliction & enter/stay/exit BodyContactSignal tracker
│   │   │   ├── playdateDirector.ts  # Multi-Dino Playdate choreography, Trio Chemistry, Contagious Chains, Story Director & contact-solver integration
│   │   │   ├── nestInteractions.ts  # Cozy Floor Nest Lv 2–8 sanctuary hotspots & evaluateBloomScale()
│   │   │   └── livingRoom.ts        # 3D Living Room Time-of-Day atmosphere presets & 7 interactive Easter-Egg state machine
│   │   └── input/                   # [4] Cross-device pure-TS input, gesture & tap-priority policies
│   │       ├── desktopShortcuts.ts  # Declarative Desktop keyboard registry (CI-verified vs docs/CONTROLS.md)
│   │       ├── tabletGestures.ts    # Upward flick detection, launch velocities & Screen-Perch pose math
│   │       ├── tapPriority.ts       # Companion tap behavior (`resolveDinoTapBehavior`) & tool classification rules
│   │       └── xrHeldItem.ts        # Zero-GC Quest 3 `HeldItemController` state machine & Quick Ring dwell rules
│   ├── render/                      # Three.js presentation & WebAudio layer across 5 subdomains (zero ui/xr/app/dev/sim)
│   │   ├── scene/                   # [7] Shared loaders, prototype ownership, lighting, world actors & pooled VFX
│   │   │   ├── gltfLoaders.ts       # Shared KTX2Loader + GltfLoadFn seam, upgradeToIridescentPhysical() & unified disposeObject3DTree()
│   │   │   ├── sharedPrototypeRegistry.ts # Explicit owner of shared wearables.glb, species_costumes.glb & toys.glb prototypes
│   │   │   ├── lightingRig.ts       # Adaptive PCFShadowMap rig (2048² / 1024² / 512²) & smooth light blending
│   │   │   ├── livingRoomActor.ts   # Lazy-loaded living_room.glb, sky/sunbeam/dust/fairy shaders & Easter-Egg animations
│   │   │   ├── livingRoomToyProps.ts # Real-time Three.js `Reflector` mirror + shimmer sheen, 4-block tumble/restack & hanging Wind-Chime Mobile animations
│   │   │   ├── eggNestActor.ts      # Speckled egg + Lv 2–8 Cozy Floor Nest sanctuary + pond/aurora shaders & zero-GC `hitTestHotspot()` (reads injected `NestInteractionController`)
│   │   │   └── particlePool.ts      # Zero-GC style-indexed instanced hearts, sparkles, arcing Nest sparks, ♪ notes, sneeze smoke & zZz (hoisted palettes)
│   │   ├── dino/                    # [7] Dinosaur character presentation, skin SSS, animation & wearables
│   │   │   ├── contactReactionOverlay.ts # Post-mixer directional bone reactions from unified BodyContactSignal (nose boop, flank brush, tail bump, wing brush, player touch)
│   │   │   ├── dinoActor.ts         # Atomic load, clipNonce playback, post-mixer *AnimQuat overlays, shared review/runtime mixer+lookAt+morph helpers & full GPU disposal
│   │   │   ├── playFlourishOverlays.ts # Post-mixer flourish overlays & shared overlayBone() helper
│   │   │   ├── speciesRenderProfiles.ts # Exhaustive 4-species SSS, sockets, colliders, halos & centralized touch/groom zones
│   │   │   ├── skinShader.ts        # Biological multi-scale PBR skin + thin-membrane SSS/backlit shader patcher
│   │   │   ├── wearableMount.ts     # Upright bone anchors, 23 wearable profiles (<= 1.5 Hz), cloth flex shader & fitGroups
│   │   │   └── smoothClipBlender.ts # Explicit sum===1.0 weight crossfade blender (anti-antipode spin freeze)
│   │   ├── toys/                    # [14] Visual-only ToyManager seam, shaders, gimmick adapter & 11 toy *Renderer.ts (zero RoomPlayArea/physics)
│   │   │   ├── toyManager.ts        # Visual-only ToyManager seam: load(), sync(dt, ...), dismissGimmick(), dispose(), visual toggles, xylophone/basket hit-tests & Band/Tambourine
│   │   │   ├── toyShaders.ts        # Shared Quest-3-safe GLSL shaders, cast-shadow & rolling helpers
│   │   │   ├── gimmickAdapter.ts    # Exhaustive Record<GimmickId, ...> runtime teardown adapter routing sim clears directly to PlayroomToySims
│   │   │   ├── aerialToyRenderer.ts # Visual-only Firefly, Thermal column, 3 Sky Hoops & Amber Treasure renderer backed by AerialToySim
│   │   │   ├── bandInstrumentRenderer.ts # Tambourine + 4-Piece Dino Band Orchestra renderer
│   │   │   ├── bowlingRenderer.ts   # Visual-only Melon Bowling renderer backed by BowlingSim
│   │   │   ├── brachioToyRenderer.ts # Visual-only Flower Ring-Toss & InstancedMesh Stomp Ripples renderer backed by FlowerRingSim
│   │   │   ├── bubbleRenderer.ts    # Single InstancedMesh Quest-3-stereo-safe Fresnel Soap Bubbles backed by BubbleSim
│   │   │   ├── fetchBallRenderer.ts # Visual-only Fetch Ball + Lv 7 Musical Rainbow Fetch Ball renderer backed by FetchBallSim
│   │   │   ├── snowballRenderer.ts  # Instanced Snowballs, 3-stage Snowman & melting Frost Patches renderer backed by SnowballSim
│   │   │   ├── toyBasketRenderer.ts # Visual-only Portable Toy Basket (toy_basket.glb), peeking toys, flexing balloon ribbon & Jack-in-the-Box articulator
│   │   │   ├── treatRenderer.ts     # Visual-only 4-slot Picnic Treat & sculpted bite-stage renderer backed by TreatPoolSim
│   │   │   ├── tugRopeRenderer.ts   # Visual-only Tug-of-War Rope prop & live Bishop-frame catenary renderer backed by TugRopeSim
│   │   │   └── xylophoneAndGiftRenderer.ts # Visual-only Lv 8 Mini-Xylophone & Lv 7+ Welcome-Home Gift renderer backed by KeepsakeToySim
│   │   ├── xrUi/                    # [4] 3D Three.js diegetic XR UI widgets (100% *3D.ts)
│   │   │   ├── quickRing3D.ts       # Quest 3 Palm-Up 8-slot fixed-angle 3D Quick Ring + Center Bubble Hub
│   │   │   ├── roomScanPanel3D.ts   # Meta Quest 3 stereo floating 3D Room Scan control card
│   │   │   ├── offscreenBubble3D.ts # Stereo-safe 3-slot Quest 3 peripheral 3D portrait indicator bubbles
│   │   │   └── thoughtBubble3D.ts   # Zero-text pre-baked floating Cartoon Thought / Desire / Milestone Bubbles
│   │   └── audio/                   # [8] Pure WebAudio engine (ZERO Three.js imports, enforced by Oxlint!)
│   │       ├── audioEngine.ts       # Mastering core: pediatric EQ, -6 dB limiter, 5 domain sub-facades, zero-GC push/pop spatial/species scopes, passive unlock, mute ramp & dispose()
│   │       ├── audioInstruments.ts  # Storybook acoustic synths, formant creature synth & pre-baked noise/IR bank
│   │       ├── types.ts             # Pre-allocated AudioBusContext interface & shared playPitchSweepTone()
│   │       ├── vocalCues.ts         # 26 species-scaled vocal, sneeze, yawn, locomotion, emote, serenade & lullaby cues
│   │       ├── toyAndFoodCues.ts    # 26 treat, fetch ball, rainbow chime, firefly, soap bubble, snow & tug-rope cues
│   │       ├── speciesGimmickCues.ts # 23 Pterodactyl, Triceratops & Brachiosaurus signature gimmick cues
│   │       ├── bandAndMusicCues.ts  # 20 xylophone, toadstool drum, record player, Band Jam & celebration fanfare cues
│   │       └── worldAndUiCues.ts    # 24 egg, shutter, UI, sleigh-bell, Cozy Nest & Living Room Easter-Egg cues
│   ├── xr/                          # WebXR sessions, spatial room world & XR input (zero ui/render/app/dev/sim)
│   │   ├── inputAdapter.ts          # [1] Quest 3 Hand Tracking (pinch/palm-up/perch/clap/updraft/shield-spar) + Touch Plus haptics
│   │   ├── sessions/                # [4] Platform AR / Camera / Photo sessions & light-probe adapters
│   │   │   ├── xrSession.ts         # Capability probe & requestArSession() (local-floor guardrail & Chrome 147–148 guard)
│   │   │   ├── xrLightEstimator.ts  # Optional WebXR XRLightProbe / XRLightEstimate directional lighting wrapper
│   │   │   ├── cameraArSession.ts   # iPhone/iPad rear-camera `<video>` + 3DoF gyro + 48×36 light estimator & `ShowcaseCameraPreview` sharing `openCameraStream`/`mountBackdropVideo`/`teardownCameraVideo` + `requestSeq` race guards
│   │   │   └── photoPlayroomSession.ts # Full-bleed locked room-photo backdrop & cover-fit perspective camera sync
│   │   └── spatial/                 # [9] Live room world, shared XR frame collector, sensor ingest, occlusion/shadows, mock room & traces
│   │       ├── roomWorld.ts         # 3-tier spatial room facade coordinating SpatialMapper, ingest, occlusion & mock room w/ dispose()
│   │       ├── xrSpatialFrameCollector.ts # Shared viewer-pose, XRPlane sync, hit-test ray sampling, SpatialSensorFrame & trace capture
│   │       ├── questSpatialIngest.ts # Quest 3 plane + mesh barycentric ingest & depth-only solid-furniture occlusion meshes
│   │       ├── handheldSpatialIngest.ts # Android ARCore guided scan (10 Hz depth + 12 Hz 3×3 hit-test + SavedRoomScan baseline)
│   │       ├── androidDepthSampler.ts # 10 Hz Android ARCore CPU depth sampler (Chrome 139+ pause/resume)
│   │       ├── roomOcclusionAndShadows.ts # Tabletop occlusion slabs (-1), ShadowMaterial catchers (0), furniture ray tops & Ghost Room
│   │       ├── questSoftOcclusion.ts # Optional Meta Quest 3 GPU-optimized soft occlusion helper (test-verified)
│   │       ├── mockRoomBuilder.ts   # Desktop Tier 3 4 m × 4 m procedural mock living room builder
│   │       └── traceRecorder.ts     # Live .ardtrace.gz session trace capture + DEV-gated upload
│   ├── ui/                          # [11 + modals/6] 100% DOM-only UI layer (ZERO Three.js, ZERO src/xr/, enforced by Oxlint)
│   │   ├── modals/                  # [6] Shared modal shell & EntryScreen's 5 self-contained modal modules (acyclic `ui -> ui/modals -> core`)
│   │   │   ├── modalShell.ts        # Shared `bindModalShell()` (backdrop + Escape + cleanup), `attachXrDomOverlayGuard()` & `createWindowTimerAdapter()`
│   │   │   ├── grownUpModal.ts      # Grown-Up Corner modal w/ 1.8 s parental hold gate, `cancelHold()`, scroll shadows & 2-tap data wipes
│   │   │   ├── kidProfileModal.ts   # Kid Player Profile create / edit / 2-tap delete modal
│   │   │   ├── petNicknameModal.ts  # Dino Nickname modal w/ species 1-tap presets & reset-to-default
│   │   │   ├── resetEggModal.ts     # Reset Dino to Egg modal w/ per-species 2-tap confirm
│   │   │   └── pwaInstallModal.ts   # Cross-device 4-platform "Save as Web App" install guide modal
│   │   ├── playroomHud.ts           # Single Playroom HUD seam managing desktop & handheld WebXR `dom-overlay` layouts w/ `attachXrDomOverlayGuard()` & `dispose()`
│   │   ├── playroomHudMarkup.ts     # Pure HTML template builders for PlayroomHud Toy Dock, Fun Drawer & A5 wearable rows
│   │   ├── entryScreen.ts           # Live 3D Showcase Entry Menu composing the 5 `src/ui/modals/*Modal.ts` modules w/ `dispose()`
│   │   ├── photoPlayroomModal.ts    # Interactive Photo Playroom upload/scan/zone-tuning setup modal (Escape/backdrop via `modalShell.ts`, `disposed` async guards)
│   │   ├── stampCardModal.ts        # Zero-literacy Picture-Book Stamp Card modal (with discreet adult 📊 details toggle & `modalShell.ts`)
│   │   ├── offscreenBubbleHud.ts    # Zero-GC pre-allocated multi-species glossy 2D tappable "Peek-a-Boo" off-screen dino bubbles w/ `dispose()`
│   │   ├── screenOverlays.ts        # Lightweight DOM-only photo shutter flash & winter frost edge splash overlays w/ `dispose()`
│   │   ├── pwaController.ts         # `beforeinstallprompt`, SW update controller & idempotent `dispose()` detaching global/SW listeners & timers
│   │   ├── photoCapture.ts          # Pure DOM/Canvas EXIF-aware photo decoder, ImageCapture.takePhoto() & sample generator
│   │   ├── itemIcons.ts             # Concrete 48×48 Storybook SVG icon registry
│   │   └── friendsTray.ts           # Self-contained `FriendsTrayView` component (root, listeners, sync, setOpen, dispose) shared by PlayroomHud & EntryScreen
│   ├── app/                         # [13] Testable cross-layer orchestration deep modules behind narrow PlayroomRuntime port slices (incl. toyBasketBridge.ts)
│   │   ├── playroomRuntime.ts       # Canonical `CompanionSlot`, `PlayroomRuntime` port slices, `createPlayroomRuntime()` & `createPerchAndSparGuides()`
│   │   ├── sessionController.ts     # Canonical PlaySessionMode FSM across all 10 XR/Camera/Photo/3D/Showcase transitions
│   │   ├── adaptiveQualityBridge.ts # Zero-GC Three.js/WebXR bridge for `AdaptiveQualityController` (DPR scaling, shadow cadence, particle caps)
│   │   ├── companionPool.ts         # Multi-species CompanionSlot pool, multi-kid profiles & Playdate roster orchestration
│   │   ├── bandJamController.ts     # Dedicated Playdate 2.0 120 BPM Dino Band Jam sequencer, stage layout & solo riff controller
│   │   ├── playroomActions.ts       # Deduplicated Desktop + Tablet gameplay triggers, hints & celebration toasts
│   │   ├── playroomLoop.ts          # 6-phase zero-GC per-frame simulation & render pipeline w/ primitive HUD dirty-check
│   │   ├── brainEventRouter.ts      # Exhaustive zero-GC BrainEventHandlerMap routing all 109 PetBrain events
│   │   ├── mindBridge.ts            # Room-environment population & live 3D audio/VFX/prop-poke execution for DinoMind beats
│   │   ├── worldHotspots.ts         # Cozy Floor Nest sanctuary & 3D Living Room Easter-Egg hotspot dispatcher
│   │   ├── inputDirector.ts         # Unified Desktop keyboard/pointer & Handheld touch gesture director
│   │   └── xrInteractionController.ts # Zero-GC Quest 3 hand-tracking, 3D Quick Ring, held-item & controller select controller
│   ├── sim/                         # [3] Pure-TS Deterministic Spatial Benchmark Simulator (zero Three.js / DOM)
│   │   ├── syntheticRooms.ts        # 6 ground-truth synthetic living rooms (rotated couches, L-sectionals, low tables, clutter)
│   │   ├── sensorSim.ts             # Realistic Android ARCore & Meta Quest 3 noise/occlusion ray simulators
│   │   └── spatialMetrics.ts        # Quantitative IoU, walkway clearance & hideout recall QA metrics
│   └── dev/                         # [4] Lazy-loaded interactive developer QA sandboxes (isolated from app/ui/main)
│       ├── aiDebugOverlay.ts        # Lazy-loaded `?aiDebug=1` live DinoMind & PlaydateStoryDirector 4 Hz inspector
│       ├── spatialTestGround.ts     # Interactive `?testground=1` 3D spatial sandbox & trace scrubber
│       ├── animReviewStudio.ts      # Interactive `?animReview=` live Three.js animation review studio
│       └── perfBenchHarness.ts      # Cross-device `?perfBench=1` telemetry & JSON benchmark harness
├── scripts/
│   └── perf-asset-report.mjs        # Static .glb, KTX2 mipmap, animation channel & dist/ bundle profiler (`pnpm run perf:assets`)
└── tests/                           # 68 Vitest suites (660 tests) across 4 purpose-driven buckets (zero root .test.ts files)
    ├── fixtures/traces/             # Recorded .ardtrace.gz captures (written by vite.config.ts dev middleware)
    ├── unit/                        # [51] Fast deterministic pure-TS, isolated render & `happy-dom` UI tests (`pnpm run test:unit`)
    │   ├── domain/                  # [13] bondingV3, dinoContactSolver, facialMorphSolver, gimmickLifecycle, livingRoom, livingRoomBugFixes, mindFoundation, mindSimulation, nestInteractions, petBrainInvariants, petCore, playdateDirector, playdateStories
    │   ├── sims/                    # [11] aerialToySim, bowlingSim, bubbleSim, fetchBallSim, flowerRingSim, keepsakeToySim, playroomToysSim, snowballSim, toyPhysics, treatPoolSim, tugRopeSim (1:1 mirror of src/core/sims/)
    │   ├── spatial/                 # [5] lightEstimation, nestAnchorPolicy, photoRoomScanner, roomScanStore, spatialPolicy
    │   ├── platform/                # [13] adaptiveQuality, animReviewParams, cameraArMath, cameraArSession, corePolicies, hudState, kidMenu, offscreenIndicator, playerProfiles, pwaInstall, showcaseCamera, tabletGestures, tapPriority
    │   ├── render/                  # [3] audioDesign (4-species mock AudioContext matrix), lightingRig, particlePool
    │   └── ui/                      # [6] Per-file `happy-dom` behavioral DOM suites: aiDebugOverlay, entryScreen, friendsTray, modalsAndPwa, playroomHud, screenOverlays
    ├── integration/                 # [8] Cross-layer src/app/ orchestrator tests (`pnpm run test:integration`)
    │   └── brainEventRouter, companionPool, inputDirector, playroomActions, playroomLoop, sessionController, worldHotspots, xrInteractionController
    ├── guardrails/                  # [7] Contracts, static/runtime safety & 60 FPS animation checks (`pnpm run test:guardrails`)
    │   ├── assetContracts.test.ts   # .glb poly/bone/morph/KTX2/TANGENT/rug/toy-radii/body-colliders, PWA icons & Blender .py contracts
    │   ├── architectureGuardrails.test.ts # Depth/naming/zero-cycle DAG, LOC ratchet, zero-GC sweeps, zero-network privacy & SmoothClipBlender gates, dispose/async/requestSeq gates, single StorageLike, ADR/docs/skills links
    │   ├── runtimeGuardrails.test.ts # GPU/InstancedMesh/late-async disposal, QuickRing3D, XrInputAdapter, RoomWorld occlusion & NaN sim fuzzing
    │   ├── speciesAndWearableContracts.test.ts
    │   ├── dinoFeedbackTells.test.ts # Cross-layer multimodal feedback & telltale invariants
    │   ├── dinoNoClipping.test.ts   # 4-species Lv 1 & Lv 8 multi-dino anti-clipping soak & choreography guardrails
    │   └── animationQuality.test.ts # 60 FPS Three.js AnimationMixer + SmoothClipBlender + .glb continuity
    └── benchmarks/                  # [2] Quantitative spatial IoU soak & CPU/memory micro-benchmarks (`pnpm run test:benchmarks`, `pnpm run perf:bench`)
        ├── spatialBenchmark.test.ts
        └── perfBenchmark.test.ts
```

---

## 3. WebXR Session, Three.js r187 Depth-Sensing & Dual-Mode Server (`src/xr/sessions/xrSession.ts`)

### Safe `requestArSession()` Configuration

- Keeps **only `['local-floor']`** in `requiredFeatures` (never crashes if Space Data or hand tracking is denied).
- Requests `'hand-tracking'`, `'hit-test'`, `'plane-detection'`, `'mesh-detection'`, `'anchors'`, `'light-estimation'`, `'dom-overlay'` (when handheld), and platform-tailored optional **`'depth-sensing'`** inside `optionalFeatures`:
  - **Three.js `r187` (`>= 0.186`):** Fixes Three.js r170's `WebXRManager` `cpu-optimized` depth crash (`session.depthUsage === 'gpu-optimized'`).
  - **Android ARCore Handheld:** Requests `cpu-optimized` depth with valid W3C `depthTypeRequest` (`'raw'`/`'smooth'`, never `'raw-depth'`), sampled at 10 Hz via `AndroidDepthSampler` (with Chrome 139+ pause/resume), plus an Android Chrome 147–148 `XRProjectionLayer` guard (`crbug.com/579302690`) scoped strictly to non-Quest Android.
  - **Meta Quest 3:** Requests `gpu-optimized` depth for optional soft occlusion (`src/xr/spatial/questSoftOcclusion.ts`) alongside `mesh-detection` and `plane-detection`.

### Headset AR vs. Handheld Android vs. iPhone/iPad Auto-Detection

`isHandheldArSession(session)` and `detectIosDevice()` route a single URL cleanly across devices:

- **Meta Quest 3:** World-space passthrough (`alpha: true`, `setClearColor(0x000000, 0)`, `ACESFilmicToneMapping`, `128px` procedural cube-PMREM `RoomEnvironment` IBL synced to key-light azimuth).
- **Android Tablet / Phone:** Auto-detected via `session.interactionMode === 'screen-space'` / `domOverlayState?.type === 'screen'`. Refreshes `subCam.projectionMatrixInverse` before every `raycaster.setFromCamera()` and cancels `beforexrselect` on every HUD control.
- **iPhone / iPad Safari:** Detected via iOS UA or `Macintosh` + `maxTouchPoints > 1`; runs `CameraArSession` (rear `<video>` + smoothed 3DoF `DeviceOrientationEvent`, requested synchronously before `getUserMedia`) or zero-permission Touch 3D Living Room.
- **Dual-Mode Local Server (`vite.config.ts`):**
  - `pnpm run dev` → HTTPS (`@vitejs/plugin-basic-ssl`) on port `5174` with `host: true` for Quest 3, Android & iOS on LAN.
  - `pnpm run dev:http` → HTTP (`VITE_NO_SSL=1`) on port `5175` for zero-cert-warning Desktop Preview and automated browser checks.

---

## 4. `RoomWorld` & 12-Strata 2.5D Spatial Architecture (`src/core/spatial/` + `src/xr/spatial/`)

`RoomWorld` (`src/xr/spatial/roomWorld.ts`) delegates shared per-frame viewer-pose, `XRPlane` sync, hit-test ray sampling, `SpatialSensorFrame` assembly, and `.ardtrace.gz` capture to `XrSpatialFrameCollector` (`src/xr/spatial/xrSpatialFrameCollector.ts`), routes headset vs. handheld sensing through `QuestSpatialIngest` / `HandheldSpatialIngest`, fuses real-world sensors through `SpatialMapper` (`src/core/spatial/spatialMapper.ts`) into a pure-TS `RoomPlayArea` (`src/core/navigation/roomGraph.ts`), and builds invisible depth-mask occlusion slabs + `ShadowMaterial` catchers via `RoomOcclusionAndShadows` (`src/xr/spatial/roomOcclusionAndShadows.ts`):

| Tier                                           | Mode / Device                                              | Spatial Data Sources                                                                                                                                                                                                  | Capabilities                                                                                                                                                                                                                                                           |
| :--------------------------------------------- | :--------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tier 1 (`ar_room_scan`)**                    | Meta Quest 3 with Room Setup / Scan                        | Two-pass `detectedPlanes` + `detectedMeshes` (`'global mesh'`, `'floor'`, `'wall face'`, `'couch'`, `'table'`, `'bed'`, `'window frame'`) + analytical 2D barycentric mesh rasterization + live depth/hit-test fusion | 12-strata 2.5D occupancy & 2-pass EDT costmap, Rotating Calipers OBBs (incl. L-sectional splitting), furniture & **tabletop-only depth-mask occlusion slabs**, `HopSurface`, `HideoutSpot`, `HighRoostSpot` (`0.72–2.28 m`), `WallClingSpot`, stereo `RoomScanPanel3D` |
| **Tier 2 (`ar_playpen`)**                      | Quest 3 without Space Setup **OR** Android ARCore          | 2-step Guided Room Scan (**Lock Floor → 12 Hz 3×3 hit-test + 10 Hz CPU depth + unlabeled planes**) + browser persistence (`roomScanStore.ts`) + Ghost Room reticle alignment + expandable open playpen                | Unrestricted off-screen beckoning, real furniture OBBs, `HopSurface`s, **Under-Table `HideoutSpot`s** with tabletop occlusion slabs, high roosts & vertical wall clings, live emerald floor tiles + 3D height pillars during scan                                      |
| **Photo Playroom (`photo_playroom`)**          | Tablets, Smartphones & Desktop (hands-free tabletop play!) | Client-side CV photo scanner (`photoRoomScanner.ts` + `photoRoomStore.ts`): horizon/floor-line estimation, couch/table/shelf zone detection, ambient lighting tint & interactive drag/slider tuning                   | Pixel-locked `object-fit: cover` perspective camera (zero gyro/orbit drift on flat tables!), real-photo depth-mask occlusion slabs for couches & under-table Peek-a-Boo, clickable furniture/shelves/walls, and photo-composited **📷 Save Photo**                     |
| **Tier 3 (`desktop_mock_room` / iOS 3D Room)** | Mac / PC Browser & iPhone/iPad 3D Room                     | Procedural 4 m × 4 m living room (`floor`, 4 walls, `couch`, `coffee table` with open underside, elevated wooden **Wall Shelf**, sunlit **Window Frame**)                                                             | 100% parity testing of nav-grid, occlusion, couch hopping, under-table hideout, high roosting, wall clinging, sky hoops, and bouncing fetch without a headset                                                                                                          |

### Key Spatial Engineering Details

- **Furniture-Only 12-Strata 2.5D Bayesian Grid (`strataGrid.ts`):** Vertical height above calibrated `floorY` is binned into 12 strata with log-odds accumulation, Amanatides-Woo DDA free-space ray carving, multi-companion exclusion circles, a **furniture-only 4-CCL floor-clutter filter** (ignoring isolated `l1`-only floor items `< 0.20 m` and small low floor clutter `< 0.20 m²` / `< 0.44 m` not supporting a tabletop, such as shoes, toys, cables, and pillows), **tabletop-clutter hole closing** (ignoring mugs/books resting on tables via 2-pass closing & lower-quartile heights), a cruise-altitude upper-air obstacle mask (`bins 8–11`, `0.92–2.40 m`) for flying species, and 2-pass Euclidean Distance Transform (EDT) costmaps.
- **Rotating Calipers OBBs, Semantic-First Filtering, Post-Scan Lock & Reachability (`obb.ts`, `spatialMapper.ts`, `roomGraph.ts`):** Fits tight oriented bounding boxes to rotated couches and tables (eliminating >120% AABB overshoot), splits 45° L-sectionals into convex children when `fillRatio >= 0.68` and area shrinks `< 0.85×`, applies Quest 3 semantic-first `'global mesh'` clutter rejection when Space Setup furniture exists, locks floor obstacle ingestion after Android Guided Room Scan completes (`navigationLocked`) so walking feet/toys don't create mid-play craters, preserves stable `HopSurface`/`HighRoostSpot`/`HideoutSpot` IDs across 5 Hz re-bakes via centroid+height matching, emits verified `WallPlaneBound` segments, and runs a dino-anchored 4-connected BFS `reachableMask`.
- **Unified Two-Tier Wayfinding & Pure-Pursuit Steering (`roomGraph.ts`, `petBrain.ts`):** Rasterizes cleaned furniture OBBs + verified walls into a **single unified EDT navigation field** with **two-tier clearance** (tighter `hardRadiusM` core keeping `35–50 cm` living-room gaps passable + strong soft EDT aisle-centering penalty); zero-GC binary-heap A* supports **start-in-margin escape** so dinos grazing an edge always route smoothly back onto open floor; `PetBrain` follows paths via **Pure-Pursuit lookahead**, velocity-driven yaw alignment, 2-tick replan hysteresis, a rolling `0.85 s` net-displacement stuck detector with recent-stuck-zone avoidance, and smooth uncapped self-extrication; and `flyToward3D()` banks `ptero_mini` smoothly around scanned `wallPlanes` and upper-air obstacles (`airEdtDistSq`).
- **Safe Occlusion Masking:** Furniture and **tabletop-only Hideout slabs** use `MeshBasicMaterial({ colorWrite: false, depthWrite: true })` with `renderOrder = -1`. Coarse room shells (`'global mesh'`, walls, ceiling) are excluded from depth-mask occlusion so inward-bulging scan triangles never hide a flying or wall-clinging pterodactyl.
- **Local Spatial Test Ground (`?testground=1` & `tests/benchmarks/spatialBenchmark.test.ts`):** Runs deterministic synthetic Quest 3 & ARCore scans across 6 ground-truth rooms (including `cluttered_living_room` with floor shoes/toys, tabletop mugs/books, and a 30-second locomotion soak test), replays recorded `.ardtrace.gz` traces, and gates spatial accuracy in CI!

---

## 5. Unified Input Architecture (`inputAdapter.ts`, `xrHeldItem.ts`, `tapPriority.ts`, `tabletGestures.ts`, `cameraArMath.ts`)

All gameplay consumes clean intent signals rather than raw device APIs, coordinated by `InputDirector` (`src/app/inputDirector.ts`) and `XrInteractionController` (`src/app/xrInteractionController.ts`):

- **Quest 3 Bare Hands & Touch Plus (`src/xr/inputAdapter.ts` + `src/core/input/xrHeldItem.ts`):**
  - Pinch hysteresis (`< 2.5 cm` start, `> 4.0 cm` release) + 5-frame rolling velocity smoothing (`4.4 m/s` cap) + `280 ms` hand-occlusion grace.
  - Pure-TS `HeldItemController` (`xrHeldItem.ts`) owns pinch-hold, carry promotion, occlusion grace, flick launches, Quick Ring dwell selection, and `0.35 s` drop re-grab cooldowns with zero per-frame allocations.
  - Left-hand Palm-Up (`0.25 s` facing HMD) opens `QuickRing3D` (8 slots + Center Soap Bubble Hub); flat outward palm (`0.30 s`, gated by `!isPalmUp` on left hand) sets `perchOfferHeld` on **both** hands for dual-hand falconry perching & Two-Hand Shuttle.
  - Upward open-palm sweep fires `updraftJustSwiped`; two-hand closing speed fires `clapJustDetected` (zero mic needed); vertical open palm (`|palmNormal.y| < 0.48`, `0.28 s`) fires `sparOfferHeld` for Baby Triceratops Play-Spar Boop!
  - Touch Plus mirrors all actions and exposes `pulseHaptics(side, intensity, durationMs)`.
- **Android / iOS Touch HUD & Desktop Pointer (`src/core/input/tabletGestures.ts` + `src/core/input/tapPriority.ts` + `src/core/hud/hudState.ts` + `src/ui/playroomHud.ts`):**
  - Pure-TS `isUpwardFlick()`, `computeFlickLaunchVelocity()` (per-item arcs for `ball`, `fish`, `amber`, `melon`, treats), `computeScreenPerchPose()` (close-up camera perch for `ptero_mini`), and `resolveDinoTapBehavior()` (explicit tool-vs-dino tap arbitration).
  - Unified `PlayroomHud` drives both desktop and handheld WebXR `dom-overlay` layouts from one shared wearable/tool catalog (`kidMenu.ts` + `hudState.ts`), embeds `FriendsTrayView` (`friendsTray.ts`), cancels `beforexrselect` and stops `pointerdown` propagation on every HUD control, and diff-caches interactive button DOM so `setAnimationLoop` never cancels mobile touch clicks.

---

## 6. `DinoMind`, `PetBrain` (81-State Machine), `PlaydateDirector` & `DinoActor`

### Mind-vs-Body Autonomous AI (`src/core/mind/` + `src/core/gameplay/playdateStories.ts`)

To keep autonomous dinosaur personality richly extensible without state explosion, deliberative intelligence lives in a dedicated pure-TS leaf domain **`src/core/mind/`** (importing ONLY `domain/` and `navigation/`), bridged cleanly into `PetBrain` through a single parameterized calm state (`AUTONOMOUS_BEAT` in `src/core/brain/mindHandlers.ts`):

- **Room Affordances (`roomInterestCatalog.ts`):** Zero-GC extraction of sunbeams, furniture edges, hideouts, high roosts, wall clings, Lv 6/7 nest props, resting Fetch Ball / Bowling Melon, and player vantage across Desktop 3D Room, Photo Playroom, Quest 3, and Android AR.
- **Data-Driven Species Soul & Short-Term Memory (`speciesMindProfiles.ts`, `shortTermMemory.ts`, `mindScorer.ts`):** Per-species temperament vectors, fixed-size zero-GC memory ring (boredom decay + 90-second Spicy Pepper comedic caution), and pre-allocated utility scoring with an explainable `MindDecisionTrace` (live-inspectable via lazy `?aiDebug=1` `src/dev/aiDebugOverlay.ts`).
- **Declarative Pixar Beats (`activityCatalog.ts`, `beatRunner.ts`, `src/app/mindBridge.ts`):** 15 bounded, instantly-interruptible multi-beat activities (`notice → approach → act → cheeky_check → payoff`) driving live 3D nest toadstool bounces, pond ripples, and gentle ball/melon nudges toward the player.
- **"Saturday Morning Cartoon" Playdate Stories (`playdateStoryCatalog.ts`, `playdateStories.ts`):** Loop-guarded Curiosity Contagion blackboard + 6 role-based cast vignettes (`peekaboo_ambush`, `sky_tease`, `look_what_i_found`, `tiny_roar_oops`, `pet_me_too`, `buddy_check_in`) with Open-Door player join hops and zero-orphan cast release.

### Hierarchical Behavior State Machine (`src/core/brain/petBrain.ts` + `src/core/brain/*`)

`PetBrain` ticks with clamped `dt <= 0.05s`, runs `sanitizePose()` self-healing every frame against non-finite inputs, accepts a single pre-allocated `BrainFrameInputs` bundle per companion (`PlayroomLoop` populates one per active species instead of 16 ordered stimulus setters), keeps its **10 pre-allocated state bags** strictly encapsulated inside an internal `BrainContext` (created via single-source `reset*State()` initializers and reset in-place inside `resetToEgg()` for zero field leaks and zero steady-state GC, alongside a reused `BrainSnapshot` scratch), integrates **Bonding System v3** bout gating + proxemic orbit radii (`1.38 m → 0.38 m`), and dispatches all **81 states** via compile-time exhaustive `STATE_SPECS: Record<BrainState, StateSpec>` (single source of truth deriving `BRAIN_STATE_PRIORITY` and `BRAIN_STATE_MORPH_PROFILE`, plus `isFlying`, `activePlay`, `lookAtPlayer`, `getClip`, and `getLookAt`) and `CLEAR_GIMMICK_HANDLERS: Record<GimmickId, ...>` in `src/core/brain/stateRegistry.ts`:

- **Core Ground, Autonomous Mind, Hideout, Bubbles, Gift & Xylophone (`31`, `coreStateHandlers.ts`, `fetchAndFireflyHandlers.ts`, `mindHandlers.ts`):** `EGG_IDLE`, `EGG_HATCHING`, `IDLE`, `WANDER`, `AUTONOMOUS_BEAT`, `APPROACH_PLAYER`, `HAPPY_HOP`, `PETTED`, `TICKLED`, `SEEK_TREAT`, `EATING`, `SNEEZING`, `FETCH_CHASE`, `FETCH_RETURN`, `FIREFLY_STALK`, `FIREFLY_POUNCE`, `HOP_APPROACH`, `HOP_UP`, `HOP_DOWN`, `HIDE_APPROACH`, `UNDER_HIDE`, `UNDER_PEEK`, `HIDE_POUNCE_OUT`, `TRICK`, `SURPRISE_EMOTE`, `SLEEPING`, `BUBBLE_CHASE`, `BUBBLE_POP`, `XYLOPHONE_APPROACH`, `XYLOPHONE_PLAY`, `GIFT_BRING`.
- **3D Flight & Pterodactyl Falconry (`17`, `flightHandlers.ts`):** `TAKEOFF`, `FLY_PATROL`, `FLY_TO_TARGET`, `LANDING`, `APPROACH_HAND_PERCH`, `HAND_PERCHED`, `AIR_FISH_INTERCEPT`, `AIR_FISH_CELEBRATE`, `THERMAL_SOAR`, `CLAP_RECALL`, `HOOP_RUN`, `TREASURE_SWOOP`, `TREASURE_RETURN`, `FLY_TO_ROOST`, `HIGH_ROOSTED`, `FLY_TO_WALL`, `WALL_CLINGING`.
- **Species-Exclusive Gimmicks (`16`, `speciesGimmickHandlers.ts`):** `GROOMING_PREEN`, `SPAR_PREP`, `SPAR_CHARGE`, `SPAR_BOOP`, `MELON_CHASE`, `MELON_NUDGE`, `TABLE_PEEK_APPROACH`, `TABLE_PEEK`, `RING_TOSS_CHASE`, `RING_TOSS_CATCH`, `NECK_HUG`, `STOMP_DANCE`, `TUG_APPROACH`, `TUG_PULL`, `TUG_TUMBLE`, `TUG_RETURN`.
- **Winter Snowball & Snowman Smash (`5`, `winterHandlers.ts`):** `SNOW_CHASE`, `SNOW_REACT`, `SNOW_BOMBER_SWOOP`, `SNOW_BOMBER_FLY`, `SNOWMAN_SMASH`.
- **Multi-Dino Playdate Chemistry (`12`, `playdateHandlers.ts`):** `BUDDY_GREET`, `BUDDY_PLAY`, `BUDDY_SPAR`, `BUDDY_FLYBY`, `BUDDY_CHEER`, `BUDDY_PARADE`, `BUDDY_GATHER_POSE`, `BUDDY_PASS`, `BUDDY_CUDDLE_JOIN`, `BUDDY_BAND_JAM`, `BUDDY_SKY_BOOP`, `BUDDY_FAREWELL`.

`BrainSnapshot` emits a monotonic `clipNonce` whenever a one-shot animation triggers so `DinoActor.playClip()` never restarts one-shot clips every frame yet cleanly replays repeated actions.

### `DinoActor` Presentation Layer (`src/render/dino/dinoActor.ts`, `skinShader.ts`, `wearableMount.ts`)

- **Atomic Species Loading & Lifecycle Safety (`reloadSpecies()`, `dispose()`):** Uses the shared `KTX2Loader`-wired glTF loader seam (`src/render/scene/gltfLoaders.ts`, hardware-transcoding BasisU KTX2 textures into ASTC/ETC2/BC7 GPU VRAM and supporting optional `GltfLoadFn` injection), awaits `loadAsync()` _before_ disposing the previous model so transient Wi-Fi glitches never leave `modelRoot = null`, immediately disposes late-arriving async GLBs if `dispose()` ran in flight, applies multi-scale reptilian PBR + thin-membrane SSS/backlit shaders via `src/render/dino/skinShader.ts`, and reads shared `wearables.glb` / `species_costumes.glb` / `toys.glb` prototypes from `SharedPrototypeRegistry` (`src/render/scene/sharedPrototypeRegistry.ts`).
- **Drift-Free Procedural Overlays & Pure-TS Morph Solver (`src/core/brain/facialMorphSolver.ts`):** Snapshots post-mixer `*AnimQuat` quaternions for `neck`, `head`, `wing_upper_L/R`, and `wing_forearm_L/R`, restores ONLY `*AnimQuat` before the next `AnimationMixer.update(dt)`, delegates all 81-state glTF morph targets and `wing_fold_drape` wrist-angle smoothing to pure-TS `src/core/brain/facialMorphSolver.ts`, and layers clamped additive `lookAt`, crest/wing/frill/dome grooming preen (`groomBlend`), and splayed wing-claw wall clinging (`wallClingBlend`).
- **Upright Counter-Rotated Sockets (`src/render/dino/wearableMount.ts`):** `WearableMountController` creates tracked inverse-rest-quaternion child anchors under `socket_hat`, `socket_neck`, `face_bridge` (`head`), and `jaw_beard` (`jaw`) (auto-scaled per species) with `fitGroup` isolation and GPU cloth flex shaders so all 23 wearables sit upright regardless of Blender bone roll and clean up cleanly on re-mount or `dispose()`.
- **Bone-Bound Touch & Carrying Points:** Centralizes `COMMON_TOUCH_ZONES` and per-species `groomZones` in `src/render/dino/speciesRenderProfiles.ts` (`head`, `chin`, `belly`, `crest`, `wing`, `frill`, `horns`, `dome`, and `long_neck`), plus `getMouthWorldPosition()` (`socket_mouth`) and `getTalonWorldPosition()` (`foot_L`/`foot_R` midpoint).

---

## 7. Multi-Kid Profiles, Bonding v3 & Multi-Species Persistence (`src/core/persistence/saveStore.ts`)

- Stored in `localStorage` under key `ar_dino_pet.save.v1` using **`schemaVersion: 3`** (`ProfilesSaveEnvelopeV3`), with automatic lossless migration from `schemaVersion: 1` / `2` and Bonding v2 → v3 saves.
- Structure (`PlayerProfilesSave`):
  - `activeProfileId: string`
  - `profiles: PlayerProfile[]` (`1..6` kid profiles), each with `id`, `name`, `avatar` (`ProfileAvatarId`), `colorHex`, `createdAtIso`, and an isolated `roster: PetRosterSave`:
    - `activeSpeciesId: 'rex_baby' | 'ptero_mini' | 'trike_baby' | 'brachio_baby'`
    - `displayMode: 'single' | 'all'` (Multi-Dino Playdate Mode)
    - `herdFamiliarity` (pairwise shared Playdate progression)
    - `profiles: Record<SpeciesId, PetProfile>` — each species independently persists `nickname`, `hatched`, `bondXp`, `bondLevel (1..8)`, `bondV3` (daily Golden Stamps, Reunion Spark bank, Desire Bubble counters, `W=6` ring buffer, satiation buckets, First-Moment Milestones, Nest Keepsakes, lifetime pillar counts), `unlockedTricks`, `unlockedWearables`, `equippedHat`, `equippedNeck`, `equippedFace`, `dominantHand`, `visitDays`, and `lastSeenIso`.

---

## 8. Performance Budget (Meta Quest 3 Stereo WebXR)

| Metric              | Target Budget                                         | Current Shipped Status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| :------------------ | :---------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frame Rate          | **72–90 FPS** stereo                                  | Locked via zero-GC loops, Quest `setFoveation(0.75)`, instanced Nest/Snowman/Quick Ring decor (`-110+` draws), and Fresnel/lightweight shaders (zero transmission passes!)                                                                                                                                                                                                                                                                                                                                            |
| Dino Triangle Count | **≤ 20,000 tris**                                     | `rex_baby`: `17,368` tris · `ptero_mini`: `19,702` tris · `trike_baby`: `16,738` tris · `brachio_baby`: `19,796` tris                                                                                                                                                                                                                                                                                                                                                                                                 |
| Skeleton Bones      | **≤ 32 bones**                                        | `rex_baby`: `27` bones · `ptero_mini`: `30` bones · `trike_baby`: `29` bones · `brachio_baby`: `31` bones                                                                                                                                                                                                                                                                                                                                                                                                             |
| Runtime `.glb` Size | Compact LAN / Pages load                              | KTX2 + precomputed `TANGENT` `2.51–3.51 MiB` per hero dino (`~8–13 MB` combined ASTC VRAM across all 4 species!) · palette-atlased props/nest/wearables `198–387 KB` (`wearables.glb` `9` prims / `1` mat, `toys.glb` `20` prims / `9` mats)                                                                                                                                                                                                                                                                          |
| Shadows & Thermal   | Adaptive directional PCF shadows + mobile thermal cap | Single adaptive `PCFShadowMap` (`2048²` fixed full-room 3D Living Room · `1024²` texel-snapped Photo Playroom · `512²` Quest 3 stereo & live mobile Camera/ARCore with `1.5×` DPR & `720p` rear video cap) + `ShadowMaterial` catchers                                                                                                                                                                                                                                                                                |
| Audio & Privacy     | Kid-safe loudness + zero-network production           | `AudioEngine` (`src/core/audio/audioDesign.ts` + `src/render/audio/*`) 5 domain sub-facades (`world`, `vocals`, `toys`, `gimmicks`, `band`) + zero-GC stack-backed `push*`/`pop*` spatial/species scoping + passive gesture unlock, suspended-context auto-resume, smooth mute ramp & `dispose()` + pre-baked zero-GC noise/reverb bank + `-2.8 dB` 3.6 kHz pediatric comfort EQ + `-6 dB` `DynamicsCompressorNode` soft limiter; `SpatialTraceRecorder` `/api/dev-trace` strictly gated behind `import.meta.env.DEV` |
| GC Pressure         | Zero per-frame allocations                            | Module-level scratch math + pre-allocated instanced particle, bubble, nest, hoop & bowling pools                                                                                                                                                                                                                                                                                                                                                                                                                      |

---

## 9. Godot 4 OpenXR Portability Plan

Because `public/assets/models/*.glb` strictly follow glTF 2.0 contracts and `src/core/` has zero Three.js/DOM dependencies, porting to a native standalone Quest 3 APK in **Godot 4 + OpenXR** requires:

1. **3D Assets:** Drop `public/assets/models/*.glb` straight into Godot 4 (all bones, Cycles PBR maps, morph targets, sockets, and NLA clips import natively).
2. **Core Domain (`src/core/`):** Translate all 12 pure-TS domains — `domain/` (`species.ts`, `dinoBody.ts`, `seasons.ts`, `gimmickTypes.ts`, `bondingV3.ts`, `wearables.ts`, `petState.ts`, `bondProgression.ts`), `mind/` (`speciesMindProfiles.ts`, `roomInterestCatalog.ts`, `shortTermMemory.ts`, `activityCatalog.ts`, `mindScorer.ts`, `beatRunner.ts`), `brain/` (`petBrain.ts`, `facialMorphSolver.ts`, `mindHandlers.ts` & handlers), `gameplay/` (`gimmickCoordinator.ts`, `dinoContactSolver.ts`, `playdateRoster.ts`, `playdateBallRally.ts`, `playdateStoryCatalog.ts`, `playdateStories.ts`, `playdateDirector.ts`, `nestInteractions.ts`, `livingRoom.ts`), `sims/` (`toyPhysics.ts` + `playroomToysSim.ts`, `bubbleSim.ts`, `snowballSim.ts`, `tugRopeSim.ts`, `bowlingSim.ts`, `treatPoolSim.ts`, `fetchBallSim.ts`, `aerialToySim.ts`, `flowerRingSim.ts`, `keepsakeToySim.ts`), `navigation/` (`roomGraph.ts` + 6 modules), `spatial/` (`spatialMapper.ts`, `strataGrid.ts`, `obb.ts`, `spatialPolicy.ts`, `nestAnchorPolicy.ts`, `lightEstimation.ts`, `photoRoomScanner.ts`), `persistence/` (`*Store.ts`), `audio/`, `hud/`, `input/`, and `platform/` — 1:1 into GDScript or C#.
3. **Engine Boundary:** Replace only `src/xr/` (Godot OpenXR Meta Scene API + Depth API + Hand Tracking) and `src/render/` (`Node3D` / `AnimationTree` / `AudioStreamPlayer3D`).

---

## Related Docs

- [HOW_TO_PLAY.md](./HOW_TO_PLAY.md) — Friendly Player's Guide & core mechanics
- [ASSET_PIPELINE.md](./ASSET_PIPELINE.md) — Blender 5.2 Cycles PBR pipeline, rigs, NLA contracts & New Species Playbook
- [LEARNINGS.md](./LEARNINGS.md) — Real Quest 3, Android Chrome, iOS Safari, Three.js, and Blender 5.2 pitfalls & guardrails
- [SPECIES.md](./SPECIES.md) · [INTERACTIONS.md](./INTERACTIONS.md) · [CONTROLS.md](./CONTROLS.md)
