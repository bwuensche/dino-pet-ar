# AR Dino Pet — Implementation Roadmap

> **Purpose:** Keep multi-session development focused, testable, and incremental. Each milestone ends with a **working build** verifiable both in **Desktop Preview** and on **Meta Quest 3**.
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
- [ ] Playtest on physical Meta Quest 3 via local Wi-Fi HTTPS (`https://<mac-lan-ip>:5174`)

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

## Milestone 5 — Hero Pixar Mesh Upgrade (Drop-In Blender Swap) *(Implemented ✅ — Seamless Sculpt + Baked Painterly PBR Verified Live!)*
- [x] Build unified seamless Voxel-Remeshed + Laplacian-Smoothed organic clay Baby T-Rex sculpt (`blender/scripts/build_rex_baby.py`) matching `assets/concept/rex_baby_turnaround.png` (zero segmented seams, recessed eye sockets, dimpled nostrils, smiling articulated lower jaw)
- [x] Retopologize/decimate cleanly to `17,188` tris (`≤ 20k` budget, `5` materials, `1.5 MB` `.glb`), bake 1024×1024 painterly Lagoon Teal BaseColor + Roughness PBR textures & 256×256 multi-layer Pixar hazel-gold iris texture with dual catchlights
- [x] Bind to the exact locked 27-bone Armature (`blender/scripts/rex_animations.py` shared module, all 17 NLA clips) with smooth vertex-group weight blending + fix additive `lookAt` bone rest-quaternion reset in `dinoActor.ts`
- [x] Verify zero code breakage, upright wearables (`Explorer Hat`, `Cozy Scarf`, `Bow Tie`, `Golden Crown`), and zero console/WebGL errors in live Desktop Preview

**Exit Criteria:** Visually stunning Pixar-cute Baby T-Rex running smoothly in your living room with all existing animations, hats, and interactions working identically.

---

## Milestone 6 — Family Playtest, Polish & Future Horizons *(Backlog)*
- [ ] Playtest with both kids and adults (tune height comfort, pinch sensitivity, throw speed clamp, audio loudness)
- [ ] Optional static HTTPS hosting (GitHub Pages / Cloudflare Pages) for easy family/friend sharing
- [ ] Evaluate **v2 expansions**: additional species (Baby Triceratops, Baby Brachiosaurus), optional clap/voice calling, AR Photo Mode, or porting `public/assets/models/` + `src/core/` to a native **Godot 4 OpenXR** standalone Quest APK
