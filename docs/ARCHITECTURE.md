# AR Dino Pet — Technical Architecture

> **Navigation:** [README](../README.md) · [Design](./DESIGN.md) · [Species](./SPECIES.md) · [Interactions & Bond](./INTERACTIONS.md) · [Controls & Gestures](./CONTROLS.md) · **Architecture** · [Asset Pipeline](./ASSET_PIPELINE.md)
>
> **Runtime (v1):** WebXR (`immersive-ar`) + Three.js (`r170`) + TypeScript + Vite (Local Wi-Fi HTTPS)
> **Supported Targets:** Meta Quest 3 (World-Space AR), Android Tablet / Phone Chrome + ARCore (Screen-Space Handheld AR), iPhone & iPad Safari (Touch 3D Living Room + 3DoF Camera AR), Desktop Preview Mode
> **Future Portability Target:** Godot 4 + OpenXR (standalone Meta Quest 3 APK)

---

## 1. Architectural Principles

1. **Fast Cross-Device WebXR Iteration:** Save TypeScript or Blender asset changes on Mac → hot-reload immediately on Meta Quest 3 and Android Tablets over local Wi-Fi HTTPS, or verify live in Desktop Preview (`pnpm run dev:http`).
2. **Engine-Agnostic Core (`src/core/`):** Keep species definitions, moods, Bond XP, behavior state machine (`PetBrain`), spatial navigation (`roomGraph.ts`), handheld gesture math (`tabletGestures.ts`), iOS/iPadOS detection & 3DoF orientation/orbit math (`cameraArMath.ts`), height-field obstacle clustering (`depthObstacles.ts`), and versioned persistence (`saveStore.ts`) as **100% pure TypeScript with zero Three.js or WebXR DOM imports**. Every pure-TS module is unit-tested in Vitest (`46/46` passing tests) and maps cleanly to a future Godot 4 port.
3. **Graceful Spatial & Device Degradation:** Only `['local-floor']` is ever placed in WebXR `requiredFeatures`. All spatial, hand-tracking, and `dom-overlay` capabilities live in `optionalFeatures` so the app gracefully adapts across Quest 3 Room Scan, Android ARCore Handheld AR, Floor Playpen fallback, and Desktop Mock Room.
4. **Strict 72–90 FPS Budget:** Pre-allocated instanced particle pools, zero-GC scratch `Vector3`/`Quaternion`/`Euler`/`Matrix4` objects in render loops, compact sculpted `.glb` models (`≤ 20k` tris, `≤ 32` bones), and projected contact shadows instead of full-room shadow maps.

---

## 2. Repository Structure

```text
ar-dino-pet/
├── AGENTS.md                        # Multi-session AI handoff checklist & engineering guardrails
├── README.md                        # Public landing page, quickstart & documentation hub
├── index.html                       # App HTML shell
├── package.json                     # pnpm scripts (dev, dev:http, build, test, assets:*)
├── pnpm-workspace.yaml              # pnpm v12+ allowBuilds configuration
├── vite.config.ts                   # Dual-mode HTTPS (5174) / HTTP (5175) Vite config
├── assets/
│   └── concept/                     # Concept sheets & orthographic turnarounds (rex_baby, ptero_mini)
├── blender/
│   ├── scripts/                     # Reproducible headless Blender 5.2 bpy sculpt/rig/export scripts
│   │   ├── build_rex_baby.py        # Lagoon Teal Baby T-Rex hero sculpt + PBR bake → rex_baby.glb
│   │   ├── rex_animations.py        # 27-bone armature + 21-clip NLA contract
│   │   ├── build_ptero_mini.py      # Photorealistic Mini Pterodactyl sculpt + wing membranes → ptero_mini.glb
│   │   ├── ptero_animations.py      # 30-bone pterosaur armature + 26-clip NLA contract
│   │   ├── build_egg_and_nest.py    # Speckled egg + mossy Cozy Floor Nest → egg_and_nest.glb
│   │   ├── build_toys.py            # 7 props (berry, biscuit, pepper, fish, amber, ball, firefly) → toys.glb
│   │   └── build_wearables.py       # 4 wearables (scarf, hat, bow tie, crown) → wearables.glb
│   └── work/                        # Local EEVEE verification renders (git-ignored)
├── docs/
│   ├── DESIGN.md                    # Vision, pillars, audio/juice & executive overview
│   ├── SPECIES.md                   # Baby T-Rex & Mini Pterodactyl full species guide
│   ├── INTERACTIONS.md              # All shared & Pterodactyl gimmicks, moods, Bond XP, tricks & wearables
│   ├── CONTROLS.md                  # Complete Quest 3 Hands, Touch Plus, Android Tablet & Desktop reference
│   ├── ARCHITECTURE.md              # This file: WebXR, RoomWorld, Input, Brain, Persistence & Godot portability
│   ├── ASSET_PIPELINE.md            # Blender 5.2 bpy pipeline, glTF contracts & New Species Playbook
│   ├── ROADMAP.md                   # Phased milestones & release checklist
│   └── LEARNINGS.md                 # Verified mistake & gotcha prevention journal (MUST read first!)
├── public/
│   └── assets/
│       └── models/                  # Exported runtime .glb files (rex_baby, ptero_mini, egg_and_nest, toys, wearables)
├── src/
│   ├── main.ts                      # App bootstrap, Three.js scene/IBL, XR/Tablet/Desktop wiring & render loop
│   ├── style.css                    # Entry card, Desktop HUD & WebXR :xr-overlay Tablet Touch HUD styling
│   ├── core/                        # Pure TypeScript (ZERO Three.js / WebXR DOM imports)
│   │   ├── species.ts               # SpeciesId ('rex_baby' | 'ptero_mini') & SPECIES_REGISTRY
│   │   ├── petState.ts              # Cozy moods, Bond XP/levels (1–5), 7 tricks, 4 wearables
│   │   ├── petBrain.ts              # 37-state Hierarchical Behavior State Machine + pose self-healing
│   │   ├── roomGraph.ts             # BlockedGrid, A* pathfinder, stepFloorSafe, HopSurface, HighRoost, WallCling
│   │   ├── depthObstacles.ts        # DepthObstacleMap height-field filter & surface cluster extractor
│   │   ├── tabletGestures.ts        # Upward flick detection, cozy launch velocities & Screen-Perch pose math
│   │   ├── cameraArMath.ts          # iPhone/iPad detection, 3DoF DeviceOrientation quaternion & touch-orbit math
│   │   ├── offscreenIndicator.ts    # Behind-camera-safe 3D→2D bubble clamping, Playdate separation & Quest 3 peripheral math
│   │   └── saveStore.ts             # v3 multi-kid PlayerProfilesSave persistence (lossless v1/v2→v3 migration)
│   ├── xr/                          # WebXR session, spatial room mapping & unified XR input
│   │   ├── xrSession.ts             # Capability probing, requestArSession(), headset/handheld/iOS detection
│   │   ├── cameraArSession.ts       # iPhone/iPad rear-camera <video> + 3DoF DeviceOrientation AR session
│   │   ├── roomWorld.ts             # 3-tier spatial room, Quest 3 global-mesh slicing, ARCore handheld scan, Mock Room
│   │   └── inputAdapter.ts          # Quest 3 Hand Tracking (pinch/palm-up/perch/clap/updraft) + Touch Plus haptics
│   ├── render/                      # Three.js presentation layer
│   │   ├── dinoActor.ts             # Atomic glTF loader, clipNonce playback, upright sockets, lookAt, groom/wall overlays
│   │   ├── eggNestActor.ts          # Speckled egg wobble/crack progression → Cozy Floor Nest
│   │   ├── toys.ts                  # Treats, floaty fish, bouncing ball, firefly, thermal column, 3 Sky Hoops, amber gem
│   │   ├── particles.ts             # Zero-GC instanced hearts, sparkles, sneeze smoke, zZz & trail bursts
│   │   ├── offscreenBubble3D.ts     # Stereo-safe 3-slot Quest 3 peripheral 3D portrait indicator bubbles
│   │   └── audioEngine.ts           # Procedural Web Audio synthesizer (30+ species-pitched cues)
│   └── ui/
│       ├── quickRing.ts             # Quest 3 Palm-Up 8-slot species-aware 3D Quick Ring
│       ├── tabletArHud.ts           # Android Tablet WebXR dom-overlay Touch HUD + Fun Drawer
│       ├── offscreenBubbleHud.ts    # Zero-GC 3-slot glossy 2D tappable "Peek-a-Boo" off-screen dino bubbles
│       └── entryOverlay.ts          # Pre-AR Kid Profile switcher, Nickname editor, Species Picker & Desktop Dev HUD
└── tests/
    ├── petCore.test.ts              # Species, Bond XP, v1→v2 save migration, A*, BlockedGrid & Pterodactyl AI tests
    ├── depthObstacles.test.ts       # Height-field unprojection, exclusion radii & furniture cluster tests
    └── tabletGestures.test.ts       # Upward flick detection, launch profiles & Screen-Perch pose tests
```

---

## 3. WebXR Session, Dual-Mode Server & Handheld Detection (`xrSession.ts`)

### Safe `requestArSession()` Configuration
```ts
const sessionInit = {
  requiredFeatures: ['local-floor'],
  optionalFeatures: [
    'hand-tracking',
    'hit-test',
    'plane-detection',
    'mesh-detection',
    'anchors',
    'dom-overlay', // requested only when domOverlayRoot is passed; retries cleanly without if rejected
  ],
  domOverlay: { root: domOverlayRoot },
};
```

> **Critical Three.js r170 Guardrail:** Never include `'depth-sensing'` in `requestSession()` with Three.js r170 — `WebXRManager.onAnimationFrame` unconditionally calls `glBinding.getDepthInformation(views[0])`, which throws `TypeError` / `InvalidStateError` on `XRWebGLLayer` or `cpu-optimized` sessions and freezes the XR loop. Instead, Android Handheld AR combines ARCore `plane-detection` + viewer `hit-test` obstacle sampling into `DepthObstacleMap` (see [`docs/LEARNINGS.md`](./LEARNINGS.md)).

### Headset AR vs. Handheld Tablet AR Auto-Detection
`isHandheldArSession(session)` routes a single URL cleanly across devices:
- Checks `session.interactionMode === 'screen-space'` (handheld) vs `'world-space'` (Quest 3), then `session.domOverlayState?.type === 'screen'`, then user-agent / coarse-pointer fallback (explicitly excluding `OculusBrowser|Quest`).
- **Renderer Setup:** `THREE.WebGLRenderer({ antialias: true, alpha: true })`, `renderer.setClearColor(0x000000, 0)` (transparent passthrough), `renderer.toneMapping = THREE.ACESFilmicToneMapping`, plus procedural `RoomEnvironment` IBL reflections for realistic eye/beak/amber specular highlights.
- **Handheld Three.js Raycasting Fix:** Because Three.js r170 copies `cameraL.projectionMatrix` without refreshing `projectionMatrixInverse` in single-camera handheld AR, `main.ts` explicitly calls `subCam.projectionMatrixInverse.copy(subCam.projectionMatrix).invert()` before every `raycaster.setFromCamera()`.
- **Dual-Mode Local Server (`vite.config.ts`):**
  - `pnpm run dev` → HTTPS (`@vitejs/plugin-basic-ssl`) on port `5174` with `host: true` for Quest 3 & Android Tablets on LAN.
  - `pnpm run dev:http` → HTTP (`VITE_NO_SSL=1`) on port `5175` for zero-cert-warning Desktop Preview and automated browser checks.

---

## 4. `RoomWorld` & `roomGraph.ts`: 3-Tier Spatial Architecture

`RoomWorld` (`src/xr/roomWorld.ts`) normalizes real-world spatial data into a pure-TS `RoomPlayArea` (`src/core/roomGraph.ts`):

| Tier | Mode / Device | Spatial Data Sources | Capabilities |
| :--- | :--- | :--- | :--- |
| **Tier 1 (`ar_room_scan`)** | Meta Quest 3 with Room Setup | Two-pass `frame.detectedPlanes` + `frame.detectedMeshes` (`'global mesh'`, `'floor'`, `'wall face'`, `'couch'`, `'table'`, `'bed'`, `'window frame'`, etc.) | 12 cm `BlockedGrid` obstacle slicing, furniture depth-mask occlusion, `HopSurface` couch/table hopping, `HighRoostSpot` shelves (`0.72–2.28 m`), `WallClingSpot` walls/windows, wall-bouncing fetch |
| **Tier 2 (`ar_playpen`)** | Quest 3 without Room Setup **OR** Android Tablet ARCore | Floor `hit-test` nest placement + expandable playpen (`expandPlayAreaToInclude`); on Android ARCore, `updateHandheldSpatialData()` adds unlabeled plane height-classification + viewer hit-test `DepthObstacleMap` clustering | Unrestricted off-screen beckoning, real furniture obstacles & hop surfaces (even on soft beds/sofas via height-field clustering!), high roosts & vertical wall clings, toggleable `🔍 Room Scan` wireframe |
| **Tier 3 (`desktop_mock_room`)** | Mac / PC Browser | Procedural 4 m × 4 m living room (`floor`, 4 walls, `couch`, `coffee table`, elevated wooden **Wall Shelf**, sunlit **Window Frame**) | 100% parity testing of nav-grid, occlusion, couch hopping, high roosting, wall clinging, sky hoops, and bouncing fetch without a headset |

### Key Spatial Engineering Details
- **Two-Pass Quest 3 Spatial Sync:** Pass 1 finalizes `floorY` from `'floor'` planes/meshes; Pass 2 slices **all** non-floor mesh triangles (including Quest 3's unified `'global mesh'`) and plane edges inside the collision height band `[floorY + 0.07, floorY + 0.58]` into a pure-TS 12 cm `BlockedGrid` inflated by dino radius (`~0.24 m`).
- **Safe Occlusion Masking:** Furniture meshes use `MeshBasicMaterial({ colorWrite: false, depthWrite: true })` with `renderOrder = -1` so the dino naturally hides behind your real couch. Coarse shells (`'global mesh'`, `'wall'`, `'wall face'`, `'ceiling'`, `'door frame'`, `'window frame'`) are excluded from depth-mask occlusion (`NON_OCCLUSION_LABELS`) so inward-bulging scan geometry can never turn a flying or wall-clinging pterodactyl invisible, while still feeding `BlockedGrid` and debug wireframes.
- **Safe A\* + Sliding Movement:** `findFloorPath()` runs 2D A\* with greedy line-of-sight smoothing; if a goal is walled off, it routes to the **closest reachable cell** (never `[goal]` through a wall). `stepFloorSafe()` slides cleanly along obstacle edges, and `isFiniteBox()` guards all XR `Box3` bounds against empty-mesh `Infinity`/`NaN` poisoning.
- **Handheld `DepthObstacleMap` (`src/core/depthObstacles.ts`):** Accumulates height-band spatial samples (`0.10–0.92 m` above `floorY`) with dino (`0.34 m`) and nest (`0.28 m`) exclusion radii and 45 s TTL, then flood-fills adjacent cells into solid `RectObstacle` / `HopSurface` platforms so soft beds and sofas work even without flat ARCore planes.

---

## 5. Unified Input Architecture (`inputAdapter.ts` & `tabletGestures.ts`)

All gameplay consumes clean intent signals rather than raw device APIs:
- **Quest 3 Bare Hands & Touch Plus (`src/xr/inputAdapter.ts`):**
  - Pinch hysteresis (`< 2.5 cm` start, `> 4.0 cm` release) + 5-frame rolling velocity smoothing (`4.4 m/s` cap).
  - Left-hand Palm-Up (`0.25 s` facing HMD) opens `QuickRing3D`; flat outward palm (`0.30 s`, gated by `!isPalmUp` on left hand) sets `perchOfferHeld` on **both** hands for dual-hand falconry perching & Two-Hand Shuttle.
  - Upward open-palm sweep (`palmNormal.y > 0.35`, `velY > 0.85 m/s`) fires `updraftJustSwiped`; two-hand closing speed (`> 0.85 m/s`, separation `< 8.8 cm`) fires `clapJustDetected` with zero microphone permissions.
  - Touch Plus mirrors all actions and exposes `pulseHaptics(side, intensity, durationMs)`.
- **Android Tablet Touch (`src/core/tabletGestures.ts` + `src/ui/tabletArHud.ts`):**
  - Pure-TS `isUpwardFlick()`, `computeFlickLaunchVelocity()` (per-item arcs for `ball`, `fish`, `amber`, treats), and `computeScreenPerchPose()` (close-up camera perch for `ptero_mini`).
  - Every `TabletArHud` control cancels `beforexrselect` and stops `pointerdown` propagation; interactive button DOM is diff-cached so `setAnimationLoop` never cancels mobile touch clicks.

---

## 6. `PetBrain` (37-State Machine) & `DinoActor` Separation

### Hierarchical Behavior State Machine (`src/core/petBrain.ts`)
`PetBrain` ticks with clamped `dt <= 0.05s`, runs `sanitizePose()` self-healing every frame against non-finite inputs, and manages **37 states**:

- **Lifecycle & Core Ground (`20`):** `EGG_IDLE`, `EGG_HATCHING`, `IDLE`, `WANDER`, `APPROACH_PLAYER`, `HAPPY_HOP`, `PETTED`, `TICKLED`, `SEEK_TREAT`, `EATING`, `SNEEZING`, `FETCH_CHASE`, `FETCH_RETURN`, `FIREFLY_STALK`, `FIREFLY_POUNCE`, `HOP_APPROACH`, `HOP_UP`, `HOP_DOWN`, `TRICK`, `SLEEPING`.
- **3D Flight & Pterodactyl Falconry (`17`):** `TAKEOFF`, `FLY_PATROL`, `FLY_TO_TARGET`, `LANDING`, `APPROACH_HAND_PERCH`, `HAND_PERCHED`, `AIR_FISH_INTERCEPT`, `THERMAL_SOAR`, `CLAP_RECALL`, `HOOP_RUN`, `TREASURE_SWOOP`, `TREASURE_RETURN`, `GROOMING_PREEN`, `FLY_TO_ROOST`, `HIGH_ROOSTED`, `FLY_TO_WALL`, `WALL_CLINGING`.

`BrainSnapshot` emits a monotonic `clipNonce` whenever a one-shot animation triggers so `DinoActor.playClip()` never restarts one-shot clips every frame yet cleanly replays repeated actions.

### `DinoActor` Presentation Layer (`src/render/dinoActor.ts`)
- **Atomic Species Loading (`reloadSpecies()`):** Awaits `GLTFLoader.loadAsync()` *before* disposing the previous model so transient Wi-Fi glitches never leave `modelRoot = null`.
- **Drift-Free Procedural Overlays:** Snapshots rest quaternions for `neck`, `head`, `wing_upper_L/R`, and `wing_forearm_L/R` on load, restores them *before* `AnimationMixer.update(dt)`, then layers clamped additive `lookAt`, crest/wing grooming preen (`groomBlend`), and splayed wing-claw wall clinging (`wallClingBlend`).
- **Upright Counter-Rotated Sockets:** Creates inverse-rest-quaternion child anchors under `socket_hat` and `socket_neck` (auto-scaled `0.56×` for `ptero_mini`) so wearables sit upright regardless of Blender bone roll.
- **Bone-Bound Touch & Carrying Points:** Provides `hitTestPointZone()` / `raycastPetZone()` (`head`, `chin`, `belly`, `crest`, `wing`), `getMouthWorldPosition()` (`socket_mouth`), and `getTalonWorldPosition()` (`foot_L`/`foot_R` midpoint for Amber Gem carrying).

---

## 7. Multi-Kid Profiles & Multi-Species Persistence (`saveStore.ts`)

- Stored in `localStorage` under key `ar_dino_pet.save.v1` using **`schemaVersion: 3`** (`ProfilesSaveEnvelopeV3`), with automatic lossless migration from legacy single-pet `schemaVersion: 1` and single-roster `schemaVersion: 2` saves into Profile #1.
- Structure (`PlayerProfilesSave`):
  - `activeProfileId: string`
  - `profiles: PlayerProfile[]` (1..6 kid profiles), each with `id`, `name` (optional/auto-named), `avatar` (`ProfileAvatarId`), `colorHex`, `createdAtIso`, and an isolated `roster: PetRosterSave`:
    - `activeSpeciesId: 'rex_baby' | 'ptero_mini' | 'trike_baby'`
    - `displayMode: 'single' | 'all'` (Multi-Dino Playdate Mode)
    - `profiles: Record<SpeciesId, PetProfile>` — each species independently persists `nickname`, `hatched`, `bondXp`, `bondLevel (1..5)`, `unlockedTricks`, `unlockedWearables`, `equippedHat`, `equippedNeck`, `dominantHand`, `visitDays`, and `lastSeenIso`.

---

## 8. Performance Budget (Meta Quest 3 Stereo WebXR)

| Metric | Target Budget | Current Shipped Status |
| :--- | :--- | :--- |
| Frame Rate | **72–90 FPS** stereo | Locked via zero-GC loops & light shaders |
| Dino Triangle Count | **≤ 20,000 tris** | `rex_baby`: `17,322` tris · `ptero_mini`: `17,432` tris |
| Skeleton Bones | **≤ 32 bones** | `rex_baby`: `27` bones · `ptero_mini`: `30` bones |
| Runtime `.glb` Size | Compact LAN / Pages load | `rex_baby.glb` `2.0 MB` · `ptero_mini.glb` `3.8 MB` · props/nest/wearables `< 165 KB` each |
| Shadows | Soft projected blob disc | Dynamic altitude fade (zero real-time shadow maps) |
| GC Pressure | Zero per-frame allocations | Module-level scratch vectors/quaternions + pre-allocated instanced particle & hoop pools |

---

## 9. Godot 4 OpenXR Portability Plan

Because `public/assets/models/*.glb` strictly follow glTF 2.0 contracts and `src/core/` has zero Three.js/DOM dependencies, porting to a native standalone Quest 3 APK in **Godot 4 + OpenXR** requires:
1. **3D Assets:** Drop `public/assets/models/*.glb` straight into Godot 4 (all bones, PBR maps, sockets, and NLA clips import natively).
2. **Core Domain (`src/core/`):** Translate pure-TS `species.ts`, `petState.ts`, `petBrain.ts`, `roomGraph.ts`, `depthObstacles.ts`, and `saveStore.ts` 1:1 into GDScript or C#.
3. **Engine Boundary:** Replace only `src/xr/` (Godot OpenXR Meta Scene API + Depth API + Hand Tracking) and `src/render/` (`Node3D` / `AnimationTree` / `AudioStreamPlayer3D`).

---

## Related Docs
- [ASSET_PIPELINE.md](./ASSET_PIPELINE.md) — Blender 5.2 `bpy` sculpts, rigs, NLA contracts & New Species Playbook
- [LEARNINGS.md](./LEARNINGS.md) — Real Quest 3, Android Chrome, Three.js r170, and Blender 5.2 pitfalls & guardrails
- [SPECIES.md](./SPECIES.md) · [INTERACTIONS.md](./INTERACTIONS.md) · [CONTROLS.md](./CONTROLS.md)
