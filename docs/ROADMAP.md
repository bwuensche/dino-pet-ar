# AR Dino Pet — Implementation Roadmap

> **Navigation:** [README](../README.md) · [How to Play](./HOW_TO_PLAY.md) · [Design](./DESIGN.md) · [Species](./SPECIES.md) · [Interactions & Bond](./INTERACTIONS.md) · [Controls & Gestures](./CONTROLS.md) · [Architecture](./ARCHITECTURE.md) · [Asset Pipeline](./ASSET_PIPELINE.md) · **Roadmap**
>
> **Purpose:** Keep multi-session development focused, testable, and incremental. Each milestone ends with a **working build** verifiable across **Desktop Preview**, **Meta Quest 3**, and **Android Tablet AR**.
> **Rule:** Update the status checkboxes here at the end of every session, and record every snag or surprise in [`docs/LEARNINGS.md`](./LEARNINGS.md).

---

## Milestone 0 — Design, Documentation & Concept Art *(Completed ✅)*
- [x] Complete design alignment (`DESIGN.md`, `ARCHITECTURE.md`, `ASSET_PIPELINE.md`, `ROADMAP.md`, `LEARNINGS.md`, `AGENTS.md`, `README.md`)
- [x] Generate 3-variant Baby T-Rex concept sheet (`assets/concept/rex_baby_variants.png`) — Moss, Coral, Teal
- [x] User selects/blends favorite Baby T-Rex variant (**Lagoon Teal**)
- [x] Generate clean orthographic turnaround sheet (`assets/concept/rex_baby_turnaround.png`) for Blender & future Image-to-3D upgrade

**Exit Criteria:** Locked visual design for `rex_baby` and complete documentation ready for zero-friction implementation in the next session. *(Met — ready to begin Milestone 1!)*

---

## Milestone 1 — Playable Foundation: Vite HTTPS + Blender v0.1 Rig + Egg Hatching *(Implemented ✅ — Ready for Quest 3 Playtest)*
- [x] Scaffold Vite + TypeScript + Three.js project with local Wi-Fi HTTPS (`@vitejs/plugin-basic-ssl`) + HTTP desktop toggle and Vitest for `src/core/` unit tests
- [x] Build reproducible Blender Python script (`blender/scripts/build_rex_baby.py`) producing `public/assets/models/rex_baby.glb` following the locked 24-bone + 3-socket contract with M1 clips (`idle`, `walk`, `run`, `happy_hop`, `hatch_pop`)
- [x] Build `egg_and_nest.glb` via Blender script (`blender/scripts/build_egg_and_nest.py`)
- [x] Implement `xrSession.ts` (passthrough transparent canvas, safe `optionalFeatures`) + Tier 2 Floor Playpen & Tier 3 Desktop Mock Room
- [x] Implement Egg Hatching ritual → Cozy Floor Nest + autonomous floor wandering + soft contact shadow + head/eye `lookAt` player + procedural Web Audio & sparkle particles
- [x] Verify Desktop Preview end-to-end (live browser check: egg hatching 0/4→4/4, Lagoon Teal Baby T-Rex wandering & happy hop, zero console/WebGL errors)
- [x] Playtest on physical Meta Quest 3 via local Wi-Fi HTTPS (`https://<mac-lan-ip>:5174`)

**Exit Criteria:** Put on Meta Quest 3, open local HTTPS URL, tap the speckled egg on your real floor, watch your stylized Baby T-Rex hatch, look up at you, and waddle happily around your floor at ≥ 72 FPS.

---

## Milestone 2 — Tactile Interactions, Hand Tracking & Palm-Up Quick Ring *(Implemented ✅ — Verified Live on Desktop, Ready for Quest 3 Playtest)*
- [x] Implement `inputAdapter.ts` unifying Quest 3 Hand Tracking (pinch hysteresis + 5-frame velocity throw + palm-up gesture), Touch Plus controllers (with haptics!), and Desktop controls
- [x] Build Palm-Up 3D Quick Ring (`quickRing.ts`) with tactile 3D miniature icons cloned from `toys.glb` (zero text)
- [x] Add all 7 M2 animations to `build_rex_baby.py` (`pet_purr`, `tickle_squirm`, `eat_chomp`, `sneeze_puff`, `stalk_crouch`, `pounce`, `sleep_loop` — 12 clips total in `rex_baby.glb`)
- [x] Build props (`blender/scripts/build_toys.py` → `toys.glb`: Berry, Dino-Biscuit, Spicy Volcano Pepper, Glowing Fetch Ball, Firefly Orb)
- [x] Implement all 5 core interactions:
  - [x] Petting & Tickling (bone-bound head/chin/belly touch zones + purrs/giggles + floating hearts)
  - [x] Feeding & Fun Treats (incl. Spicy Volcano Pepper cartoon smoke-puff sneeze!)
  - [x] Fetch (pinch/click throw with room-bouncing physics, chase, carry in `socket_mouth`, return & drop)
  - [x] Beckon (floor pinch / click to call over)
  - [x] Floating Firefly Chaser (stalking crouch, butt-wiggle, playful pounce + dust trail)
- [x] Expand procedural Web Audio synthesizer (`audioEngine.ts`) & zero-GC instanced particle system (`particles.ts`)

**Exit Criteria:** With bare hands (or controllers) on Quest 3, you can pet, tickle, feed all 3 treats, play fetch, and lead the dino with the glowing firefly with lively 3D sound and particles.

---

## Milestone 3 — Full Quest 3 Room Playground (Walls, Occlusion & Couch Hopping) *(Implemented ✅ — Verified Live on Desktop, Ready for Quest 3 Room Scan Playtest)*
- [x] Upgrade `roomWorld.ts` to consume Quest 3 `plane-detection` and `mesh-detection` semantic labels (`floor`, `wall face`, `couch`, `table`, `bed`)
- [x] Add depth-mask occlusion meshes (`colorWrite: false, depthWrite: true`, `renderOrder: -1`) + debug wireframe toggle (`Room Mesh` button & `M` key)
- [x] Upgrade `roomGraph.ts` to 2D obstacle-avoiding floor nav-grid (A* with line-of-sight smoothing) + elevated `HopSurface`s with floor launch rings
- [x] Add M3 locomotion clips (`jump_up`, `jump_down` — 14 clips total in `rex_baby.glb`) and parabolic couch/table hopping behavior (`HOP_APPROACH`, `HOP_UP`, `HOP_DOWN`)
- [x] Upgrade Fetch Ball & Firefly raycasting to bounce/hover off walls and elevated furniture cushions/tops
- [x] Preserve graceful automatic fallback to Tier 2 Playpen when Space Data is denied or room is unscanned

**Exit Criteria:** The Baby T-Rex avoids real obstacles, disappears naturally behind your real sofa (peek-a-boo!), hops onto couches/coffee tables, and chases balls bouncing off real living room walls.

---

## Milestone 4 — Cozy Moods, Bond Progression, Tricks & Persistence *(Implemented ✅ — Full v1 Gameplay Loop Complete!)*
- [x] Implement cozy non-punishing mood loop (`curious`, `playful`, `hungry`, `sleepy`, `affectionate`) with diegetic cues (gentle tummy rumble, autonomous napping in Cozy Nest / couch, Bond Lv 5 zoomies)
- [x] Implement Bond Levels 1–5 with subtle scale growth (`0.80×` → `1.125×`) and celebratory level-up sparkles & fanfare
- [x] Add all 3 trick clips (`trick_rawr`, `trick_spin`, `trick_highfive` — all 17 v1 clips complete in `rex_baby.glb`) + Quick Ring & Desktop Trick selectors
- [x] Build wearables (`blender/scripts/build_wearables.py` → `wearables.glb`: Cozy Scarf, Mini Explorer Hat, Dapper Bow Tie, Tiny Golden Crown) mounted cleanly onto upright counter-rotated `socket_hat` / `socket_neck` anchors
- [x] Complete `saveStore.ts` persistence (Bond Level/XP, unlocks, equipped hat & neck wearables, returning-player joyful greeting, and reset option)

**Exit Criteria:** Reloading Quest Browser preserves your hatched dino, bond level, unlocked tricks, and equipped hat/scarf; autonomous moods make the dino feel genuinely alive even when you just sit back and watch.

---

## Milestone 5 — Hero Pixar Mesh Upgrade & Quest 3 Field Polish *(Completed ✅)*
- [x] Build unified seamless Voxel-Remeshed + Laplacian-Smoothed organic clay Baby T-Rex sculpt (`blender/scripts/build_rex_baby.py`) matching `assets/concept/rex_baby_turnaround.png` (zero segmented seams, recessed eye sockets, dimpled nostrils, smiling articulated lower jaw, recessed coral mouth interior, sculpted tongue & 4 stubby baby teeth, 7-plume head tuft)
- [x] Upgrade to `17,322` tris (`≤ 20k` budget, `2.0 MB` `.glb`), `1536×1536` painterly Lagoon Teal BaseColor + `512×512` Roughness PBR textures, `512×512` soulful amber-honey Pixar eyes (3 catchlights + continuous swept lash-line arch), rosy cheek blush & freckles
- [x] Expand shared Armature & NLA contract (`blender/scripts/rex_animations.py`) to **21 NLA clips** (adding `curious_tilt`, `yawn_stretch`, `happy_dance`, `shy_peek`), fix one-shot clip `clipNonce` playback in `dinoActor.ts`, and verify rest + mid-roar EEVEE renders
- [x] Quest 3 real-world interaction polish: true 3D mouth-height hand-feeding reach (dino waits politely looking up at held treats), pinch + touch/quick-tap carry mode with 280ms occlusion grace, and floor ball pickup (direct reach + standing ray-grab)
- [x] Quest 3 real-world spatial obstacle detection: two-pass `RoomWorld` sync slicing Quest 3 `'global mesh'` + non-floor planes into a pure-TS 12cm `BlockedGrid`, best-reachable A\* fallback, `stepFloorSafe` sliding movement, dynamic mid-walk replanning, and 16/16 passing Vitest tests
- [x] Playtest on physical Meta Quest 3 via local Wi-Fi HTTPS (`https://<mac-lan-ip>:5174`)

**Exit Criteria:** Visually stunning Pixar-cute Baby T-Rex running smoothly in your real Quest 3 living room with responsive hand-feeding, floor-ball fetch, reliable furniture avoidance, and all 21 expressive animations. *(Met!)*

---

## Milestone 6 — New Dinosaur Species, Family Polish & Future Horizons *(In Progress 🚀)*
### 6A — Second Dinosaur Species: Photorealistic Mini Pterodactyl (`ptero_mini`) *(Implemented ✅ — Ready for Quest 3 Playtest)*
- [x] Generate photorealistic Mini Pterodactyl 3-view concept turnaround (`assets/concept/ptero_mini_turnaround.png`)
- [x] Build headless Blender photorealistic sculpt (`blender/scripts/build_ptero_mini.py` + `blender/scripts/ptero_animations.py` → `public/assets/models/ptero_mini.glb`): `17,432` tris, 30-bone pterosaur armature (`≤ 32` budget), 26 NLA clips (all 21 standard clips + `fly_flap`, `fly_glide`, `takeoff`, `land`, `hand_perch`), 1536² BaseColor + Normal Map + Roughness PBR body, parametric cambered veined wing membranes, golden-amber raptorial eyes, and `RoomEnvironment` IBL reflections
- [x] Implement 3D room flight (`TAKEOFF`, `FLY_PATROL`, `FLY_TO_TARGET`, `LANDING` with banking roll/pitch & wing-flap audio) and falconry hand-perching (`APPROACH_HAND_PERCH`, `HAND_PERCHED` on open steady right palm in Quest 3 AR or `Offer Hand (H)` in Desktop Preview, with petting/feeding on hand & upward-flick takeoff)
- [x] Wire multi-species registry (`src/core/species.ts`), v2 per-species save roster (`src/core/saveStore.ts`, lossless v1 migration & future-ready `displayMode: 'single' | 'all'`), dynamic `DinoActor.reloadSpecies()`, species-flavored audio, Entry Card picker, Desktop HUD switcher, and Quest 3 Quick Ring species-switch slot (18/18 Vitest tests + live Desktop Preview verified!)
- [ ] Playtest Mini Pterodactyl flight & bare-hand perching on physical Meta Quest 3 via local Wi-Fi HTTPS (`https://<mac-lan-ip>:5174`)
- [x] Optional next step: enable **"Show All Dinos"** multi-pet room mode (implemented as **Playdate Mode** in `src/core/playdateDirector.ts` + `src/main.ts`!)

### 6B — Pterodactyl-Exclusive Aerial & Falconry Traits *(Implemented ✅)*
- [x] **#1 Mid-Air Fish Catch:** Added shimmering iridescent Silvery Prehistoric Fish (`toy_fish` in `toys.glb`) with floaty-arc gravity (`-4.0 m/s²`), predictive 3D dive-intercept (`AIR_FISH_INTERCEPT`), mid-air beak-snap + water-splash sparkles, triumphant gliding swallow, Quest 3 Quick Ring species-aware slot (`biscuit` ↔ `fish`), and Desktop `7 Toss Fish`
- [x] **#2 Bare-Hand Thermal Updrafts:** Swirling translucent 3D rising thermal column (`ToyManager.spawnThermal`), upward open-palm sweep detection in Quest 3 AR (`updraftJustSwiped`) + Desktop `Thermal (T)`, effortless `fly_glide` spiral climb (`THERMAL_SOAR`), and celebratory 360° barrel roll near the top (`thermal_barrel_roll`)
- [x] **#3 Hand-Held / Floating Aerial Sky Hoops:** Zero-GC pool of 3 glowing golden-cyan Sky Hoops (`ToyManager.spawnHoop` / `spawnHoopCourse`), 2-stage normal alignment & glide-through combo chaining (`HOOP_RUN` → `hoop_pass` + ascending combo chimes), Quest 3 Quick Ring `hoop` placement slot, and Desktop `Sky Hoops (G)`
- [x] **#4 Falconry Clap Recall, Two-Hand Shuttle & Boomerang:** Bare-hand clap detector in Quest 3 AR (zero mic permissions, `clapJustDetected`) + Desktop `Clap Recall (C)` with answering shriek (`CLAP_RECALL`), dual-hand perching (`setHandPerchOffers` left & right, anti-ping-pong shuttle guard) + Desktop `Right Hand (H)` / `Left Hand (L)` shuttle, and upward-flick boomerang return
- [x] **#5 High-Altitude Roosting & Wing-Claw Wall Clinging:** Pure-TS `HighRoostSpot` (`0.72m–2.28m`) and `WallClingSpot` extraction in `roomGraph.ts` & `roomWorld.ts` (both Quest 3 spatial shelves/vertical walls AND Desktop wooden Wall Shelf + sunlit Window Frame + wireframe overlay markers), `FLY_TO_ROOST`/`HIGH_ROOSTED` & `FLY_TO_WALL`/`WALL_CLINGING` AI with procedural splayed wing-claw wall-cling pose in `dinoActor.ts`, autonomous hawk-like roost/wall selection, and Desktop `High Roost (R)` / `Wall Cling (W)` + direct wall/shelf click/pinch targeting
- [x] **#6 Shiny Amber Treasure Scavenger:** Added glinting faceted Prehistoric Amber Stone (`toy_amber` in `toys.glb`) with warm glow + glint sparkles, swoop-and-talon carry (`TREASURE_SWOOP` → `TREASURE_RETURN` pinned to `DinoActor.getTalonWorldPosition`), smart gift delivery directly to an offered palm or Cozy Floor Nest (`treasure_deliver`), Quest 3 Quick Ring `amber` slot, and Desktop `8 Amber Gem`
- [x] **#7 Wing-Stretch & Crest-Display Grooming:** Species-specific tactile touch zones behind cranial crest (`crest`) and along folded wing shoulders (`wing`) on `DinoActor`, procedural affectionate wing-stretch & crest-lean overlay (`GROOMING_PREEN`), soft avian preening trills (`playAvianPreenTrill`), works directly while hand-perched, plus Desktop `Groom Crest (P)` (all 7 pterodactyl traits complete — 25/25 Vitest tests + live Desktop Preview verified!)

### 6C — Android Tablet Handheld AR Mode *(Completed ✅)*
- [x] Auto-detect Handheld AR (`session.interactionMode === 'screen-space'` / `domOverlayState.type === 'screen'`) with optional `'dom-overlay'` in `xrSession.ts` (zero impact on Meta Quest 3 or Desktop Preview)
- [x] Build kid-friendly, big-icon WebXR `dom-overlay` Touch HUD (`src/ui/tabletArHud.ts` + `src/style.css`): top species switcher (`T-Rex` ↔ `Ptero`), Bond badge, friendly visual hints, Move Nest / Mute / Exit controls, collapsible bottom icon dock, expandable Fun Drawer (Tricks, Dress-Up, Pterodactyl Sky & Flight actions, 2-tap New Egg safety guard), and `beforexrselect` isolation
- [x] Implement pure-TS handheld gesture math (`src/core/tabletGestures.ts` + `tests/tabletGestures.test.ts`) and touch interactions in `src/main.ts`: floor reticle nest placement & re-centering, generous kid-finger egg hatching, direct finger petting/tickling/grooming, Pokémon-GO-style upward flick throws (Fetch Ball, Treats, Fish, Amber), finger-drag Firefly Chaser, 2-finger upward swipe Thermal Updraft, and close-up Pterodactyl **Screen-Perch** with swipe-up takeoff
- [x] Add dual-sensor **Handheld & Quest 3 Room Scan + Browser Persistence** (`src/core/depthObstacles.ts` + `src/core/roomScanStore.ts` + `src/ui/roomScanPanel3D.ts` + `RoomWorld`): Android 2-step **Lock Floor → 12 Hz 3×3 Scan** (`0.10–1.70 m` walls/counters + emerald floor tiles + 3D obstacle pillars + solid polygon interior fill + live **Ghost Room** reticle alignment on reload + `localStorage` save/`🗑️ Clear Saved Room`), AND **Meta Quest 3** automatic `'global mesh'` flat-triangle extraction of hoppable couches/tables & high roosts, Main Menu **`🔍 Scan / Check Room & Play AR`** with stereo 3D `RoomScanPanel3D`, and automatic hit-test + browser-save fallback when Quest Space Setup is missing!
- [x] Playtest on physical Android Tablet (Chrome + ARCore) via local Wi-Fi HTTPS (`https://<lan-ip>:5174`)

### 6D — Open-Source Release, Polish & Future Horizons *(Active)*
- [x] Full documentation refresh & cross-linking for open-source release (`README.md`, `AGENTS.md`, `SPECIES.md`, `INTERACTIONS.md`, `CONTROLS.md`, `DESIGN.md`, `ARCHITECTURE.md`, `ASSET_PIPELINE.md`)
- [x] **Bonding System v2 Upgrade:** Slower multi-session curve with quick Lv 2 win (`0 / 140 / 550 / 1,250 / 2,400 XP`, lossless no-downgrade migration), Mood-Match (`1.5×`) & Variety Spark (`+35%`) bonuses + gentle repeat taper, T-Rex Fetch/Firefly streaks, Lv 1–5 personality milestones (incl. interactive 3D High-Five & Lv 5 Spin→Rawr combo), smooth growth animation + 3D unlock reveal, evolving Cozy Floor Nest decor + diegetic Nest & Quick Ring progress arcs, post-Lv-5 Cozy Keepsakes (`+400 XP`/tier) + non-punishing daily visit counter, Tablet/Desktop XP progress bars & toasts, and Quest 3 Quick Ring wearable-cycle bugfix (`38/38` Vitest passing!)
- [x] **iPhone & iPad Support (Pure Web, Single Codebase):** Auto-detects iPhone & iPad (including iPadOS 13+ desktop UA via `maxTouchPoints > 1`) in `src/core/cameraArMath.ts` + `src/xr/xrSession.ts`, launches into shared `TabletArHud` with **Camera AR** (`src/xr/cameraArSession.ts`: rear camera + smoothed 3DoF gyro + center-ray floor reticle) and **Touch 3D Living Room** (1-finger room orbit, 2-finger pinch-zoom, petting, flick throws, Screen Perch), compact iPhone portrait/landscape CSS with sticky `🎭 Fun` button & safe-area insets, iOS WebKit audio unlock, PWA `manifest.webmanifest`, and `?iosPreview=1` desktop test flag (`46/46` Vitest passing!)
- [ ] Family playtest with kids and adults (tune height comfort, pinch sensitivity, throw speed clamp, audio loudness)
- [x] Static HTTPS hosting setup (GitHub Pages `base: './'` relative asset paths + `.github/workflows/deploy.yml` + `MIT` license) for easy family/friend sharing
- [x] Automated CI quality gates (`.github/workflows/ci.yml` on PRs & pushes): type-aware **Oxlint** (incl. `src/core/` purity boundary), **oxfmt** formatting check, **Ruff** for `blender/scripts/*.py`, and **`.glb` asset contract & `LEARNINGS.md` guardrail tests** (`55/55` Vitest passing!)
- [x] **Third Dinosaur Species — Sunset Terracotta Baby Triceratops (`trike_baby`):** Generated visual style & palette prototype sheets + locked turnaround (`assets/concept/trike_baby_turnaround.png`), built headless Blender 5.2 Cozy Semi-Realistic quadruped sculpt (`blender/scripts/build_trike_baby.py` + `trike_animations.py` → `public/assets/models/trike_baby.glb`: `16,536` tris, `29` bones, `24` NLA clips incl. `spar_paw`, `spar_boop`, `frill_groom`), added `toy_fern` & `toy_melon` to `toys.glb` + 3 Soft Bowling Blocks, and shipped all 4 signature AR gimmicks (Quest 3 Vertical Shield-Palm Play-Spar Boop, Prehistoric Melon Bowling, Frill & Horn-Base Scratching, Crunchy Leafy Fern Treat) across Quest 3, Android/iOS Touch HUD, and Desktop Preview (`55/55` Vitest + live Desktop Preview verified!)
- [x] **Multi-Dino Playdate Mode (`displayMode: 'all'`), Diegetic Thought Bubbles & Floating Soap Bubbles Toy:** Added pure-TS `PlaydateDirector` (`src/core/playdateDirector.ts`) with soft personal-space separation, toy arbitration, `BUDDY_GREET` nose-boops, `BUDDY_PLAY` zoomie tag, staggered 3-voice Group Chorus (`🎉 Party Dance`), Amber buddy gifting, and cuddle-pile nest naps; pre-baked 10-icon zero-text `ThoughtBubble3D` (`src/render/thoughtBubble.ts`) with golden Mood-Match pop celebrations; and zero-GC 16-slot `BubbleSim` + Quest 3 stereo-safe Fresnel `BubbleRenderer` (`src/core/bubbles.ts`, `src/render/bubbleRenderer.ts`) with species-specific leap-snap/horn-boop/aerial pops, Quest 3 Quick Ring center Bubble Hub + wave wand, Tablet/iOS `🫧 Bubbles` & `🐾 All`, and Desktop `U`/`V` shortcuts (`63/63` Vitest passing!)
- [x] **Kid Profiles, Optional Dino Nicknames & Cute Off-Screen "Peek-a-Boo" Dino Indicator Bubbles:** Upgraded `saveStore.ts` to `schemaVersion: 3` (`PlayerProfilesSave`, up to 6 isolated kid profiles with pre-reader avatars & signature color rings, 2-tap delete safety guard, lossless `v1/v2 → v3` migration) and `PetProfile.nickname` (with 1-tap species presets like `Chompy`, `Sky`, `Bumpy`) on the Entry Screen (`entryOverlay.ts`); added pure-TS `offscreenIndicator.ts` (behind-camera-safe projection, edge hysteresis, safe-area clamping, Playdate multi-bubble separation, Quest 3 peripheral ring math) driving glossy tappable 2D bubbles (`offscreenBubbleHud.ts`, tap to call dino right back into view!) and lightweight Quest 3 stereo 3D peripheral bubbles (`offscreenBubble3D.ts`) (`73/73` Vitest passing + live Desktop, Tablet HUD & iPhone Portrait verified!)
- [x] **Multi-Dino Playdate Mode Upgrade (3-Pillar Trio Chemistry, Contagious Chains & Playdate Player Tools):** Added species-specific T-Rex↔Trike Play-Spar Duel (`BUDDY_SPAR`), Mini Pterodactyl Low Flyby & "Chase My Shadow" (`BUDDY_FLYBY`), and Melon Bowling Cheer Squad (`BUDDY_CHEER`); contagious Follow-the-Leader Parade (`BUDDY_PARADE`), Contagious Yawn → Synchronized Cuddle-Pile Nap (with anti-loop cooldown), Spicy Pepper Sneeze Chain Reaction, and Copycat Tricks + Buddy High-Five across all 7 tricks; zero-GC 3-slot `ToyManager` **🧺 Picnic Snack Scatter** (Quest 3 Quick Ring Slot 0 Picnic Trio, Tablet Drawer, Desktop `K`) + **📸 Gather Herd & Group Pose** (`BUDDY_GATHER_POSE`, Quest 3 Clap-to-Gather, Tablet Drawer, Desktop `J`, plus clean **📷 Save Photo** PNG compositing for Desktop & iOS Camera AR) + 2 new pre-baked Thought Bubble icons (`buddy_spar`, `buddy_party`) (`77/77` Vitest passing!)
- [x] **Installable PWA ("Save as Web App") & Automatic Build-Versioned Updates for Android, iPhone/iPad, Meta Quest & Desktop:** Generated full Lagoon Teal Baby T-Rex app icon suite (`public/assets/icons/`: `192×192`, `512×512`, `512×512` maskable safe-zone, `180×180` Apple Touch Icon, `32×32` favicon), upgraded `public/manifest.webmanifest` + `index.html`, added build-versioned subpath-safe offline Service Worker (`public/sw.js` stamped with a deterministic SHA-256 `dist/` hash via `pwaBuildVersionPlugin()` in `vite.config.ts`, automatic stale-cache pruning, `updateViaCache: 'none'`, foreground/online update checks, and controlled `SKIP_WAITING` refresh handshake), pure-TS platform detector & update throttle (`src/core/pwaInstall.ts`), `PwaInstallController` (`src/ui/pwaController.ts` with `beforeinstallprompt` + standalone detection + `?pwaPreview=` QA flags including `?pwaPreview=update`), and Entry Screen **`📲 Save as App`** button, 4-platform Install Guide modal, and non-intrusive **`✨ New update ready!`** refresh banner!
- [x] **Under-Table Hideout & Peek-a-Boo Lurking (`HideoutSpot` + Tabletop Slab Occlusion):** Ground dinos (`rex_baby`, `trike_baby`) autonomously or on-command (**`🙈 Hide Table (X)`** on Desktop / **`🙈 Table Hide`** in Tablet `🎭 Fun` drawer) scamper underneath scanned tables & desks, crouch smoothly beneath **tabletop-only depth-mask occlusion slabs** (`renderOrder = -1` on Android ARCore & Quest 3, real wooden tabletop on Desktop) so they visibly disappear from above, scoot forward to **lurk & peek out from beneath the table edge facing you**, and spring out in a joyful **Peek-a-Boo pounce** (`+15 XP`) when tapped, called, petted, or lured!
- [x] **Spatial Room Scanning Overhaul (12-Strata 2.5D Bayesian Grid, Rotating Calipers OBBs, Three.js r187 Depth & Local Spatial Test Ground):** Upgraded `three` (`0.170 → 0.187`), re-enabled platform-tailored optional `depth-sensing` (`cpu-optimized` raw/smooth 10 Hz Android depth with Chrome 139+ pause/resume + Android Chrome 147–148 `XRProjectionLayer` guard; Quest 3 `gpu-optimized` soft occlusion math + analytical 2D barycentric mesh rasterization + live depth-backed hit-test fusion), built zero-GC 12-strata 2.5D log-odds `StrataOccupancyGrid` with Amanatides-Woo DDA free-space carving + Rotating Calipers OBBs + non-convex L-sectional splitting + 2-pass EDT navigation costmap (`src/core/spatial/`), and shipped a full **Local Spatial Test Ground** (`?testground=1` interactive 3D scrubber, 5 synthetic ground-truth rooms with ARCore/Quest 3 noise simulators, `.ardtrace.gz` binary trace recorder + Vite `/api/dev-trace` upload middleware, and Vitest quantitative QA gates — `99/99` tests passing!)
- [x] **Bonding System v3 ("Heart Moments & Cozy Rhythm"):** Replaced flat XP grinding with a research-backed, spam-proof, zero-guilt 4-channel engine (`src/core/bondingV3.ts`): **5 Daily Golden Heart Stamps** (`25 BP` each across 5 Care Pillars), **Welcome-Back Reunion Spark** (up to `+125 BP` doubling returning players' stamps), **Expressive Desire Bubbles** (`+15 BP`, max `4/day`, golden-haloed `ThoughtBubble3D`), and a **`140 BP/day` Satiated Extended-Play Pool** gated by a **rolling `W=6` ring buffer** (kills A/B ping-pong), **per-category zero-floor satiation buckets** with Pokémon-Amie digestion/rest synergies, and **input-hygiene bout gating** (`≥ 1.5 s / 18 cm` petting, `≥ 3` bubbles, full-tummy yawn on Treat `#4`, pastel musical notes & contented hum when satiated); plus **Guided First-Moment Memory Milestones**, **Lv 1–5 AI proxemics & emergent quirks**, **Pairwise Herd Familiarity** (`PlaydateDirector`), **3D Cozy Floor Nest** Amber Heart Stones + 5 pictorial Golden Stamp Medallions + arcing heart sparks, and the zero-literacy **Picture-Book Stamp Card** modal (`StampCardModal`) with discreet adult `📊` diagnostics (`109/109` Vitest passing!)
- [x] **Wall- & Obstacle-Aware Wayfinding Upgrade (High-Res Binary-Heap A*, EDT Tangent Wall Sliding, Reachability BFS, Persistent Cluster IDs & 3D Flight Avoidance):** Upgraded `roomGraph.ts`, `strataGrid.ts`, `spatialMapper.ts`, `petBrain.ts`, and `roomWorld.ts` so dinos smoothly slide along rotated 30–45° walls/OBBs, route through narrow `0.62 m` aisles at full `6 cm` grid resolution, only wander inside flood-filled `reachableMask` room interiors, recover automatically from transient stalls or walled-off fetch balls/treats, keep stable perch/hideout IDs across 5 Hz re-bakes, exclude all Playdate companions from depth painting, and steer `ptero_mini` around scanned walls & tall furniture in 3D (`122/122` Vitest passing!)
- [ ] Optional native **Godot 4 OpenXR** standalone Quest APK port (`public/assets/models/` + `src/core/`)

---

## Related Docs
- [LEARNINGS.md](./LEARNINGS.md) — Verified project learnings & mistake prevention log
- [HOW_TO_PLAY.md](./HOW_TO_PLAY.md) · [SPECIES.md](./SPECIES.md) · [INTERACTIONS.md](./INTERACTIONS.md) · [CONTROLS.md](./CONTROLS.md) · [ARCHITECTURE.md](./ARCHITECTURE.md)
