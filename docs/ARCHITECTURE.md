# AR Dino Pet — Technical Architecture

> **Runtime (v1):** WebXR (`immersive-ar`) + Three.js + TypeScript + Vite (Local Wi-Fi HTTPS)
> **Future Portability Target:** Godot 4 + OpenXR (standalone Meta Quest 3 APK)
> **Local Tools Verified on Dev Machine:** Node.js, Blender (`/Applications/Blender.app`), Godot (`/Applications/Godot.app`)

---

## 1. Architectural Principles

1. **Fast Quest 3 Iteration First:** Save TypeScript/asset changes on Mac → hot-reload in Meta Quest Browser over local Wi-Fi HTTPS. No APK build loop during gameplay and feel prototyping.
2. **Engine-Agnostic Core (`src/core/`):** Keep pet moods, bond progression, species config, behavior state transitions, and room-graph reasoning as pure TypeScript with **zero** Three.js or WebXR DOM imports. This makes unit testing trivial and keeps a future Godot 4 port clean.
3. **Graceful Spatial Degradation:** Quest 3 room scans, hand tracking, and anchors are always requested as **optional** WebXR features so the app runs smoothly across:
   - **Tier 1:** Quest 3 with Room Setup & Space Data granted (full furniture occlusion + couch hopping).
   - **Tier 2:** Quest 3 without Room Setup (floor hit-test + virtual 3m playpen).
   - **Tier 3:** Mac Desktop Browser (interactive 3D mock living room with floor, walls, couch, and coffee table for rapid development).
4. **Strict 72–90 FPS Budget:** Quest 3 stereoscopic passthrough + WebXR overhead demands lean draw calls, compact textures, and zero per-frame garbage collection churn.

---

## 2. Planned Repository Structure

```text
ar-dino-pet/
├── AGENTS.md                  # Multi-session AI handoff & workflow rules
├── README.md                  # Quickstart for humans & Quest 3 testing
├── docs/
│   ├── DESIGN.md              # Character, mechanics, UX, mood & bond design
│   ├── ARCHITECTURE.md        # This file: WebXR, RoomWorld, Input, Brain, Portability
│   ├── ASSET_PIPELINE.md      # Concept art → Blender bpy → .glb contract
│   ├── ROADMAP.md             # Phased milestones for multi-session delivery
│   └── LEARNINGS.md           # Mistake & gotcha log (MUST read before coding)
├── assets/
│   └── concept/               # Generated concept sheets & orthographic turnarounds
├── blender/
│   ├── scripts/               # Reproducible Blender Python (bpy) rig/mesh/export scripts
│   └── work/                  # Local .blend working files (git-ignored if huge)
├── public/
│   └── assets/
│       ├── models/            # Exported runtime .glb files (rex_baby.glb, egg.glb, toys, hats)
│       └── audio/             # Optional future .ogg clips
└── src/
    ├── main.ts                # App bootstrap, WebXR/Desktop entry UI
    ├── core/                  # Pure TS (NO Three.js/WebXR imports) — portable to Godot
    │   ├── species.ts         # Species schema & rex_baby definition
    │   ├── petState.ts        # Moods, Bond XP/levels, equipped wearables
    │   ├── petBrain.ts        # Hierarchical Behavior State Machine
    │   ├── roomGraph.ts       # 2D nav-grid + elevated hop-surface graph
    │   └── saveStore.ts       # Versioned persistence schema
    ├── xr/                    # WebXR & Quest 3 spatial integration
    │   ├── xrSession.ts       # Session init, HTTPS checks, feature detection
    │   ├── roomWorld.ts       # plane-detection, mesh-detection, occlusion, hit-test fallback
    │   └── inputAdapter.ts    # Unified Hand Tracking + Touch Plus + Desktop input
    ├── render/                # Three.js presentation layer
    │   ├── sceneManager.ts    # Renderer, passthrough lighting, mock desktop room
    │   ├── dinoActor.ts       # glTF loader, clip crossfading, procedural lookAt, sockets
    │   ├── toys.ts            # Treats, bouncing fetch ball, firefly, egg & cozy nest
    │   ├── particles.ts       # Instanced hearts, sparkles, sneeze smoke, zZz, firefly trail
    │   └── audioEngine.ts     # Positional procedural Web Audio synthesizer
    └── ui/
        ├── quickRing.ts       # Palm-Up 3D Quick Ring (tactile 3D icons)
        └── entryOverlay.ts    # Minimal pre-AR launch card + debug toggles
```

---

## 3. WebXR Session & Local HTTPS Setup

### Session Request Configuration
```ts
const sessionInit: XRSessionInit = {
  requiredFeatures: ['local-floor'],
  optionalFeatures: [
    'hand-tracking',
    'hit-test',
    'plane-detection',
    'mesh-detection',
    'anchors',
    'dom-overlay', // optional fallback for entry/debug controls
  ],
};
```
- **Why `optionalFeatures`?** If the user denies Quest 3 Space Data permission or opens the app in an emulator, putting `plane-detection` or `mesh-detection` in `requiredFeatures` causes `requestSession('immersive-ar')` to fail completely. Keeping them optional lets `RoomWorld` fall back cleanly to Tier 2 or Tier 3.
- **Renderer Setup:**
  - `THREE.WebGLRenderer({ antialias: true, alpha: true })`
  - `renderer.setClearColor(0x000000, 0)` (transparent background so Quest 3 color passthrough shines through)
  - `renderer.xr.enabled = true`
  - `renderer.toneMapping = THREE.ACESFilmicToneMapping` (balanced warm colors under real room passthrough)

### Local Wi-Fi HTTPS Workflow (Mac → Quest 3)
WebXR (`navigator.xr`) is strictly gated to **Secure Contexts (HTTPS)**.
- **Dev Server:** Vite configured with `host: true` (binds to LAN IP) + `@vitejs/plugin-basic-ssl` (or locally trusted `mkcert` certificate).
- **Quest 3 Access:** Open Meta Quest Browser → navigate to `https://<mac-lan-ip>:5173` → accept the one-time local dev certificate warning → tap **Enter Living Room AR**.
- **Desktop Dev Fallback:** Opening `https://localhost:5173` on Mac auto-detects lack of AR headset (or offers a "Desktop Preview" button) and boots the **Tier 3 Mock Living Room** with Orbit/WASD controls and simulated hand/tool keys `1–5`.

---

## 4. `RoomWorld`: Spatial Room Playground Architecture

`RoomWorld` normalizes Quest 3 spatial data into a clean engine-agnostic representation consumed by `roomGraph.ts` and `toys.ts`:

### Spatial Tiers
| Tier | Data Source | Capabilities |
| :--- | :--- | :--- |
| **Tier 1: Quest Room Scan** | `frame.detectedPlanes` + `frame.detectedMeshes` (`semanticLabel`: `floor`, `wall face`, `couch`, `table`, `bed`, etc.) | Accurate floor bounds, wall/furniture obstacle avoidance, real furniture **depth-mask occlusion**, couch/table **hop surfaces**, realistic wall-bouncing fetch ball |
| **Tier 2: Floor Playpen** | WebXR `hit-test` on floor (or `local-floor` `y = 0`) | Tap floor to place Nest; generates a circular/square ~3.0m walkable playpen with invisible soft bounce walls |
| **Tier 3: Desktop Mock Room** | Procedural 4m × 4m living room (`floor`, 4 walls, 1 low `couch` at `y = 0.45m`, 1 `table` at `y = 0.50m`) | Tests **every** Tier 1 feature locally (nav-grid, occlusion, couch hopping, bouncing fetch ball) without putting on the headset |

### Furniture Occlusion (Peek-a-Boo Magic)
For every detected non-floor `XRMesh` (couch, table, walls, storage):
- Create a Three.js `Mesh` from `xrMesh.vertices` / `xrMesh.indices`.
- Assign an occlusion material:
  ```ts
  const occlusionMaterial = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
  });
  ```
- Set `mesh.renderOrder = -1` (rendered *before* the dino and toys, writing only to the depth buffer).
- Result: when the Baby T-Rex trots behind your real sofa, the sofa naturally hides its body until it peeks its head around the corner!
- Include a debug toggle to temporarily render room meshes as faint translucent wireframes so we can verify alignment in-headset.

### Navigation & Hopping (`roomGraph.ts`)
- **Floor Grid:** 2D occupancy grid (e.g., `0.15 m` cell resolution) derived from the floor polygon minus inflated footprints (~`0.22 m` radius) of obstacles/walls. Lightweight A* pathfinding steers the dino smoothly without getting stuck on table legs.
- **Elevated Hop Surfaces:** Horizontal top surfaces with `0.20 m <= height <= 0.70 m` above floor and area `>= 0.25 m²` (e.g., `couch`, `bed`, `table`) register as **Hop Zones** with perimeter jump-launch points on the floor. When playful or chasing the firefly, the dino pathfinds to a launch point, plays `jump_up` along a parabolic arc, and roams the couch top!

---

## 5. Unified Input Abstraction (`InputAdapter`)

All gameplay code listens to **abstract intents**, never raw XRHand or mouse events:

| Abstract Intent | Bare Hand Tracking (Quest 3) | Touch Plus Controllers | Desktop Dev Mode |
| :--- | :--- | :--- | :--- |
| **Pet / Tickle** | Index/palm collider intersects dino head/chin/belly + lateral velocity | Controller tip intersects zone + light movement → triggers soft haptic pulse | Hold Left-Click & drag over dino |
| **Open Quick Ring** | Non-dominant palm facing HMD (`dot(palmNormal, toHead) > 0.72`) for 0.35s | Hold `Y` / `B` (or left menu/grip toggle) | Keys `1`–`5` or `Tab` |
| **Pinch / Grab Item** | Distance(`thumb-tip`, `index-tip`) `< 0.025 m` (hysteresis release `> 0.04 m`) | Trigger / Squeeze press | Left-Click hold |
| **Throw Ball / Treat** | Rolling average of last 5 frames of hand velocity on pinch release (clamped to safe indoor speed) | Controller velocity on release + brief haptic snap | Click-aim launch arc |
| **Aim Firefly** | Index finger pointing ray (projected onto nearest room surface + 0.12m hover) | Controller pointer ray | Mouse cursor raycast onto mock room |
| **Beckon Dino** | Open palm oscillating near chest or floor-point pinch | Point at floor & tap Trigger | Right-Click on floor/couch |

---

## 6. Pet Brain (`petBrain.ts`) & `DinoActor` Separation

### Hierarchical Behavior State Machine
`petBrain.ts` ticks at a fixed logic step (or clamped `dt <= 0.05s`) and owns:
- **Current State:** `EGG_IDLE`, `EGG_HATCHING`, `IDLE`, `WANDER`, `INVESTIGATE`, `APPROACH_PLAYER`, `PETTED`, `EATING`, `SNEEZING`, `FETCH_CHASE`, `FETCH_RETURN`, `FIREFLY_STALK`, `FIREFLY_POUNCE`, `HOP_TO_SURFACE`, `TRICK`, `NAP_IN_NEST`.
- **Mood Scores (0..1, cozy & non-punishing):** `curiosity`, `playfulness`, `hunger`, `sleepiness`, `affection`.
- **Interrupt Priority:**
  1. Direct touch/petting or active treat right in front of snout
  2. Active toy stimulus (thrown fetch ball or active firefly)
  3. Player beckon / trick command
  4. Autonomous mood-driven behavior (wander, sniff furniture, hop onto couch, nap in nest)

### `DinoActor` Presentation Layer
Reads brain output and renders life-like motion:
- Smoothly crossfades glTF `AnimationAction`s (`0.15s–0.25s` blend).
- Applies additive procedural **head & eye `lookAt`** toward the current focus target (player's headset eyes, active hand, treat, ball, or firefly) with yaw/pitch clamping so the neck never twists unnaturally.
- Drives subtle **contact shadow** scaling (shrinks/softens slightly when hopping).
- Attaches held ball/treats to `socket_mouth` and unlocked wearables to `socket_hat` / `socket_neck`.

---

## 7. Persistence (`saveStore.ts`)

- Stored in `localStorage` under key `ar_dino_pet.save.v1` (with `schemaVersion: 1` for safe future migrations).
- Saved fields:
  - `hatched: boolean`
  - `speciesId: 'rex_baby'`
  - `bondXp: number`, `bondLevel: 1..5`
  - `unlockedTricks: string[]`, `unlockedWearables: string[]`
  - `equippedHat: string | null`, `equippedNeck: string | null`
  - `dominantHand: 'right' | 'left'`
  - `lastSeenIso: string` (used **only** to trigger an excited "missed you!" greeting — never to penalize!)

---

## 8. Performance Budget (Meta Quest 3 WebXR)

| Metric | Target Budget | Notes |
| :--- | :--- | :--- |
| Frame Rate | **72–90 FPS** stereo | Never drop below 72 FPS in passthrough |
| Dino Triangle Count | **≤ 20,000 tris** (v0.1: ~4k–8k) | Smooth deformation with clean edge loops |
| Dino Textures | **1 packed PBR set** (`1024²` or `2048²`) | BaseColor + ORM (Occlusion/Roughness/Metallic) + optional Normal |
| Skeleton Bones | **≤ 32 bones** | Keeps GPU skinning fast on mobile Snapdragon XR2 Gen 2 |
| Shadows | **Soft blob / projected disc** | Avoid full-room real-time shadow maps in WebXR |
| Scene Draw Calls | **< 50 total** | Instanced particles; merge static nest/props |
| GC Pressure | **Zero per-frame allocations** | Reuse `THREE.Vector3`, `THREE.Quaternion`, `THREE.Ray` scratch objects in hot loops |

---

## 9. Godot 4 OpenXR Portability Plan

If we later decide to build a native standalone Quest 3 APK in **Godot 4 + OpenXR** (already installed locally):
1. **3D Assets (`public/assets/models/*.glb`):** Zero rework — Godot 4 natively imports glTF 2.0 `.glb` with our exact bone hierarchy, PBR textures, sockets, and NLA animation clips (see `docs/ASSET_PIPELINE.md`).
2. **Core Domain Logic (`src/core/`):** Pure TypeScript state machine, species data, mood math, and nav-grid rules map 1:1 to GDScript or C# without untangling rendering code.
3. **What Changes in a Godot Port:** Only `src/xr/` (swap WebXR `RoomWorld`/`InputAdapter` for Godot OpenXR Meta Scene API + Depth Occlusion + OpenXR Hand Tracking) and `src/render/` (Three.js scene → Godot `Node3D`/`AnimationTree`).
