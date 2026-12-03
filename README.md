# AR Dino Pet 🦖🦅✨

A joyful, tactile **WebXR Augmented Reality** pet companion app for **Meta Quest 3**, **Android Tablets & Phones (Chrome + ARCore)**, and **Desktop Browsers** — where a stylized Pixar-cute **Baby T-Rex** and a photorealistic **Mini Pterodactyl** hatch from eggs on your floor, explore your real living room, interact with your bare hands, and grow with you over time.

> **Current Status:** **Milestones 0–6C Implemented ✅** — Two full species (`rex_baby` + `ptero_mini`), **7 Pterodactyl aerial & falconry gimmicks**, Quest 3 Bare-Hand Tracking & Room-Mesh Avoidance/Occlusion, Android Tablet Handheld AR Touch HUD & Obstacle Scan, Cozy Moods, Bond Levels 1–5 (7 Tricks + 4 Wearables), and 100% reproducible headless Blender 5.2 `.glb` scripts!

---

## Meet Your Dinosaur Companions

| Lagoon Teal Baby T-Rex (`rex_baby`) | Photorealistic Mini Pterodactyl (`ptero_mini`) |
| :---: | :---: |
| ![Lagoon Teal Baby T-Rex](./assets/concept/rex_baby_turnaround.png) | ![Photorealistic Mini Pterodactyl](./assets/concept/ptero_mini_turnaround.png) |
| **Stylized Pixar • Ground Runner (`~32–45 cm` tall)**<br>Soulful amber-honey eyes, `1536²` painterly PBR, **21 NLA animations**. Navigates real furniture via 12 cm `BlockedGrid`, hides behind your couch (peek-a-boo!), hops onto couches & tables, plays room-bouncing fetch, and sneezes cartoon smoke from Spicy Volcano Peppers! | **Photorealistic • 3D Flyer & Hand Perch (`~60–77 cm` wingspan)**<br>Veined cambered wings, `1536²` PBR + Normal Map, **26 NLA animations**. Soars around your room, perches on either bare palm, shuttles hand-to-hand, boomerangs back on an upward flick, catches tossed fish mid-air, rides thermal updrafts into 360° barrel rolls, threads Sky Hoops, clings to walls, and fetches shiny Amber Gems! |

> Switch species anytime (with independent eggs, Bond Levels, tricks, and outfits saved in a v2 multi-species roster). See [`docs/SPECIES.md`](./docs/SPECIES.md) for full specs.

---

## Highlights & Gimmicks

- **Egg Hatching → Cozy Floor Nest:** Tap a glowing speckled egg 4 times to hatch your companion; the cracked lower shell becomes its cozy nap nest.
- **Shared Core Play (Both Species):**
  - **Petting & Tickling:** Bone-bound head, chin, and belly touch zones with purrs, belly giggles, hearts, and controller haptics.
  - **3D Hand-Feeding & Comedy Treats:** Hold treats at chest height and watch your dino wait politely looking up — lower to mouth height to feed Berries, crunchy Dino-Biscuits, or **Spicy Volcano Peppers** (cartoon smoke-puff *ACHOO!*).
  - **Room-Bouncing Fetch & Floating Firefly Chaser:** Toss a glowing ball off real walls & furniture with easy floor re-grab, or guide a glowing firefly for stalking & pouncing.
  - **Cozy Non-Punishing Moods & Bond Levels 1–5:** Earn Bond XP to grow smoothly on one rig and unlock **7 Tricks/Emotes** (`Curious Tilt`, `Yawn Stretch`, `Peek-a-Boo`, `Tiny Rawr`, `Happy Dance`, `Happy Spin`, `High-Five`) + **4 Wearables** (`Cozy Scarf`, `Explorer Hat`, `Bow Tie`, `Golden Crown`). Never punishes taking breaks!
- **7 Exclusive Mini Pterodactyl Aerial & Falconry Traits:**
  1. **Mid-Air Fish Catch** — Predictive dive-intercept on floaty tossed fish.
  2. **Bare-Hand Thermal Updrafts** — Upward palm sweep (or 2-finger tablet swipe) conjures a rising wind spiral ending in a **360° barrel roll**.
  3. **Floating Aerial Sky Hoops** — Place up to 3 glowing hoops for chaining flight combos & ascending chimes.
  4. **Clap Recall, Two-Hand Shuttle & Boomerang** — Zero-mic bare-hand clap shriek recall, dual-palm perching & hand-to-hand shuttling, plus upward-flick boomerang loops.
  5. **High-Altitude Roosting & Wall-Claw Clinging** — Perches on high shelves/cabinets (`0.72–2.28 m`) or clings to vertical walls & window frames with splayed wing claws.
  6. **Shiny Amber Treasure Scavenger** — Swoops to carry glinting Amber Gems in its talons and gifts them right into your palm (or Cozy Nest).
  7. **Crest & Wing Grooming** — Dedicated cranial-crest and wing-shoulder touch zones with affectionate wing-stretch preening (works right on your perched hand!).
- **Spatial AR + 30+ Procedural Web Audio Cues:** Quest 3 `'global mesh'` obstacle slicing, furniture depth-mask occlusion, Android ARCore furniture & height-field obstacle scanning, and zero-GC instanced particles + species-pitched procedural sound effects.

---

## Supported Devices & Modes

| Platform | How You Play | Full Guide |
| :--- | :--- | :--- |
| **Meta Quest 3** *(Color Passthrough AR)* | **Hand-Tracking First:** Zero-text **Palm-Up 8-Slot 3D Quick Ring** (pinch or fingertip-touch Carry Mode), bare-hand clap & thermal swipe, dual-palm falconry perch — plus full **Touch Plus controller** mirror with haptics. | [`docs/CONTROLS.md#1-meta-quest-3--bare-hand-tracking-hand-tracking-first`](./docs/CONTROLS.md#1-meta-quest-3--bare-hand-tracking-hand-tracking-first) |
| **Android Tablet / Phone** *(Chrome + ARCore)* | **Kid-Friendly `dom-overlay` Touch HUD:** Floor reticle placement, rub-to-pet, Pokémon-GO upward flick throws, 2-finger thermal swipe, close-up **Screen Perch**, expandable **🎭 Fun** drawer & ARCore Room Scan. | [`docs/CONTROLS.md#3-android-tablet--phone--handheld-ar-mode-chrome--arcore`](./docs/CONTROLS.md#3-android-tablet--phone--handheld-ar-mode-chrome--arcore) |
| **Desktop Preview** *(Mac / PC Browser)* | **Interactive 3D Mock Living Room** (couch, table, wooden wall shelf, sunlit window frame) with mouse + keys `1–8`, `H/L/C/T/G/P/R/W/F/M`. Append `?tabletUi=1` to preview the Tablet HUD. | [`docs/CONTROLS.md#4-desktop-preview-mode-mac--pc-browser`](./docs/CONTROLS.md#4-desktop-preview-mode-mac--pc-browser) |

### 📲 Save as a Web App (PWA)
Open the hosted HTTPS URL (e.g. GitHub Pages) and tap **`📲 Save as App`** / **`📲 Install App`** on the Entry Screen:
- **Android Phone / Tablet (Chrome):** Triggers 1-tap native install (or Chrome `⋮ → Install app`) with an adaptive Home Screen icon and offline-cached 3D models.
- **iPhone / iPad (Safari):** Tap **Share ⬆️ → Add to Home Screen** for a full-screen standalone web app with custom Home Screen icon.
- **Meta Quest 3 (Meta Quest Browser / Horizon OS):** On Horizon OS v74+, use **`Install to Quest`** / Meta Quest Browser's **Add to Library** (`•••` menu) to pin **Dino Pet** straight to your Quest App Library as a standalone tile! *(Developers can also package `manifest.webmanifest` as a Quest TWA via `bubblewrap init --manifest=<url>/manifest.webmanifest --metaquest`.)*
- **Desktop (Chrome / Edge / Safari):** Install from the address bar (or Safari **File → Add to Dock…**).

---

## Documentation Hub

### Players, Gameplay & Controls
| Document | What's Inside |
| :--- | :--- |
| [`docs/SPECIES.md`](./docs/SPECIES.md) | Baby T-Rex & Mini Pterodactyl profiles, scale curves, speeds, touch zones & species switching |
| [`docs/INTERACTIONS.md`](./docs/INTERACTIONS.md) | Complete guide to every shared & Pterodactyl gimmick, cozy moods, Bond Lv 1–5 XP table, 7 Tricks & 4 Wearables |
| [`docs/CONTROLS.md`](./docs/CONTROLS.md) | Full gesture, Touch Plus, Android Tablet Touch HUD, and Desktop keyboard/mouse reference |
| [`docs/DESIGN.md`](./docs/DESIGN.md) | Vision, design pillars, audio/visual juice philosophy, and executive game design overview |

### Contributors, Architecture & Asset Pipeline
| Document | What's Inside |
| :--- | :--- |
| [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) | Repo map, WebXR sessions (Quest 3 + Android Tablet), 3-tier `RoomWorld`, 37-state `PetBrain`, v2 persistence & Godot 4 portability |
| [`docs/ASSET_PIPELINE.md`](./docs/ASSET_PIPELINE.md) | Headless Blender 5.2 `bpy` sculpts, `rex_baby` (27 bones / 21 clips) & `ptero_mini` (30 bones / 26 clips) contracts, props & **New Species Playbook** |
| [`docs/ROADMAP.md`](./docs/ROADMAP.md) | Completed milestones (0–6C) and post-release backlog |
| [`docs/LEARNINGS.md`](./docs/LEARNINGS.md) | Living journal of verified Quest 3, Android ARCore, Three.js r170, and Blender 5.2 pitfalls & guardrails |
| [`AGENTS.md`](./AGENTS.md) | AI agent session startup checklist, locked decisions, and engineering guardrails |

---

## Quickstart (Local Development)

### Prerequisites
- **Node.js** + **`pnpm`** (v12+)
- *(Optional, only to regenerate `.glb` 3D models)* **Blender 5.2 LTS** (`/Applications/Blender.app` on macOS)

### Commands

1. **Install dependencies:**
   ```bash
   pnpm install
   ```
2. **Start local Wi-Fi HTTPS server** *(required for WebXR on Quest 3 & Android Tablets)*:
   ```bash
   pnpm run dev
   ```
   - **Meta Quest 3:** Open `https://<your-lan-ip>:5174` in Meta Quest Browser (accept the one-time self-signed dev cert warning) and tap **Enter Living Room AR**.
   - **Android Tablet / Phone (Chrome + ARCore):** Open `https://<your-lan-ip>:5174` in Chrome on the same Wi-Fi, accept the dev cert warning, and tap **🦖 Start Tablet AR**.
3. **Start zero-cert-warning Desktop Preview** *(HTTP on `localhost`)*:
   ```bash
   pnpm run dev:http
   ```
   Open `http://localhost:5175` (or `http://localhost:5175/?tabletUi=1` to preview the Tablet Touch HUD) and click **Open Desktop Preview Room**.
4. **Run lint, formatting, unit + `.glb` contract tests (`53` Vitest tests) & production build:**
   ```bash
   pnpm run check
   ```
   *(And `pnpm run lint:py` to lint `blender/scripts/*.py` with Ruff, or `pnpm run format` to auto-format with `oxfmt`.)*
5. **Rebuild all Blender `.glb` assets headlessly:**
   ```bash
   pnpm run assets:all
   ```
   *(Or individually: `assets:rex`, `assets:ptero`, `assets:egg`, `assets:toys`, `assets:wearables`.)*

---

## Tech Stack
- **WebXR (`immersive-ar`)** + **Three.js (`r170`)** + **TypeScript** + **Vite** + **Vitest**
- **Blender 5.2 LTS (`bpy` + `numpy`)** reproducible glTF 2.0 `.glb` pipeline
- **Pure-TS core (`src/core/`)** with zero rendering/DOM imports — ready for an eventual native **Godot 4 OpenXR** port.

## License
Released under the [MIT License](./LICENSE).
