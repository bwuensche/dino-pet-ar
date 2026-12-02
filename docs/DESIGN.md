# AR Dino Pet — Game & Character Design

> **Navigation:** [README](../README.md) · **Design** · [Species](./SPECIES.md) · [Interactions & Bond](./INTERACTIONS.md) · [Controls & Gestures](./CONTROLS.md) · [Architecture](./ARCHITECTURE.md) · [Asset Pipeline](./ASSET_PIPELINE.md)
>
> **Status:** Active Multi-Species Release (Milestones 0–6C Implemented)
> **Platforms:** Meta Quest 3 (Color Passthrough AR), Android Tablet / Phone (Chrome WebXR + ARCore), Desktop Preview Mode
> **Audience:** Delightful, tactile, and intuitive for **both children and adults**

---

## 1. Vision & Core Pillars

Bring living, charming miniature dinosaurs into your actual living room. Whether a stylized Pixar-cute **Baby T-Rex** is waddling around your real furniture and hopping onto your couch, or a photorealistic **Mini Pterodactyl** is soaring around your room, roosting on a wall shelf, and landing on your outstretched palm, every moment is crafted to feel physically present, expressive, and joyful.

### Design Pillars
1. **Alive in *Your* Room:** Grounded contact shadows, real furniture occlusion (peek-a-boo behind your sofa!), room-mesh collision avoidance, eye contact with your face/hands, and 3D spatial exploration (floors, couches, high shelves, vertical walls).
2. **Zero-Friction, Zero-Guilt Joy:** Zero wall-of-text tutorials, zero cluttered HUDs in Quest 3 AR (diegetic **Cozy Floor Nest + Palm-Up 3D Quick Ring**), big-icon kid-friendly touch controls on Android Tablets, and **never** punishing decay. Returning after a week always triggers a happy welcome-back wiggle!
3. **Expressive Character Over Feature Bloat:** Every species has a distinct silhouette, movement personality, vocal timbre, touch zones, and dozens of expressive animations with crisp anticipation, sound, and particle feedback ("juice").
4. **Portable Craft:** Assets (`public/assets/models/*.glb`) and pure-TS core logic (`src/core/`) stay cleanly decoupled from WebXR/Three.js so a future native **Godot 4 OpenXR** port requires zero art or gameplay rework.

---

## 2. Playable Species Overview

AR Dino Pet ships with **two contrasting, richly animated species** behind an extensible multi-species registry (`src/core/species.ts`) with independent per-species saves:

1. **Lagoon Teal Baby T-Rex (`rex_baby`)** — *Stylized Pixar • Ground Runner*
   - Puppy-sized (`~32–45 cm` tall across Bond Lv 1–5), soulful amber-honey Pixar eyes, stubby comedic arms, tail-wagging energy, smart living-room pathfinding, and parabolic couch/coffee-table hopping.
   - Reference art: [`assets/concept/rex_baby_variants.png`](../assets/concept/rex_baby_variants.png) & [`assets/concept/rex_baby_turnaround.png`](../assets/concept/rex_baby_turnaround.png).
2. **Photorealistic Mini Pterodactyl (`ptero_mini`)** — *Photorealistic • Flyer & Hand Perch*
   - Hawk-sized (`~25–32 cm` perched, `~60–77 cm` wingspan across Bond Lv 1–5), weathered earth-olive & ochre crest, veined cambered wings, 3D room flight, bare-hand falconry perching, and **7 exclusive aerial gimmicks** (Mid-Air Fish Catch, Bare-Hand Thermal Updrafts, Sky Hoops, Clap Recall / Two-Hand Shuttle / Boomerang, High Roosting & Wall Clinging, Shiny Amber Treasure Scavenger, and Crest/Wing Grooming).
   - Reference art: [`assets/concept/ptero_mini_turnaround.png`](../assets/concept/ptero_mini_turnaround.png).

> **Full Species Specs:** See [`docs/SPECIES.md`](./SPECIES.md) for scale curves, speeds, touch zones, and side-by-side comparisons.

---

## 3. Core Gameplay Loop Summary

1. **Egg Hatching → Cozy Floor Nest:** Every species begins as a glowing speckled egg on your floor. Four tactile taps crack and hatch it (`+25 XP`), turning the bottom shell into a persistent **Cozy Floor Nest** for naps and treasure deliveries.
2. **Cozy Non-Punishing Moods:** Five expressive moods (`curious`, `playful`, `hungry`, `sleepy`, `affectionate`) create natural living-room rhythms — tummy rumbles, head tilts, autonomous couch/nest naps with `zZz` particles, and Bond Lv 5 zoomies — with zero negative penalties.
3. **Bond Progression (Levels 1–5):** Every positive interaction grants Bond XP (`0 → 100 → 260 → 500 → 850 XP`), smoothly scaling your dino on one rig and unlocking **7 Tricks/Emotes** (`Curious Tilt`, `Yawn Stretch`, `Peek-a-Boo`, `Tiny Rawr`, `Happy Dance`, `Happy Spin`, `High-Five`) and **4 Wearables** (`Cozy Scarf`, `Explorer Hat`, `Bow Tie`, `Golden Crown`).
4. **Shared Toys & Interactions:** Petting & belly tickling, 3D mouth-height hand-feeding & floor treats (Berry, Dino-Biscuit, Spicy Volcano Pepper smoke-puff sneeze), room-bouncing Fetch Ball with easy re-grab, Floating Firefly Chaser, and Floor/Furniture Beckoning.
5. **Pterodactyl Aerial & Falconry Loop:** Adds mid-air fish interception, bare-hand thermal updraft barrel rolls, chaining Sky Hoop combos, zero-mic bare-hand clap recall, dual-hand falconry shuttling & boomerang launches, high shelf roosting / vertical wall clinging, talon amber-gem scavenging, and crest/wing preening.

> **Full Gameplay & XP Reference:** See [`docs/INTERACTIONS.md`](./INTERACTIONS.md) for every mechanic, unlock threshold, and XP value.

---

## 4. Platform UX Philosophy

| Platform | UX Pattern | Core Experience |
| :--- | :--- | :--- |
| **Meta Quest 3 (Bare Hands & Touch Plus)** | **Zero-text 3D diegetic UX:** Cozy Floor Nest + **Palm-Up 8-Slot 3D Quick Ring** (species-aware miniature icons) | Pinch-hold or fingertip-touch Carry Mode, 3D hand-feeding, floor-ball grab, bare-hand clap recall, upward thermal swipe, dual-hand falconry perching, Touch Plus haptics |
| **Android Tablet / Phone (Chrome + ARCore)** | **Kid-friendly big-icon `dom-overlay` Touch HUD:** top species/bond bar, collapsible bottom icon dock, expandable `🎭 Fun` drawer | Floor-reticle nest placement, finger rubbing to pet/groom, Pokémon-GO upward flick throws, 2-finger thermal swipe, close-up **Screen Perch**, expandable off-screen beckoning, ARCore Room Scan toggle, 2-tap New Egg safety guard |
| **Desktop Preview (Mac / PC)** | **Interactive 3D Mock Living Room** (floor, walls, couch, table, wooden wall shelf, sunlit window frame) + Dev HUD | Full 1:1 testing of every AR & Pterodactyl behavior via mouse + keys `1–8`, `H/L/C/T/G/P/R/W/F/M` (and `?tabletUi=1` to preview Tablet Touch HUD) |

> **Full Gesture & Shortcut Guide:** See [`docs/CONTROLS.md`](./CONTROLS.md).

---

## 5. Spatial Audio & Visual Juice

Audio is half the magic of a virtual pet (`src/render/audioEngine.ts` + `src/render/particles.ts`):

- **Zero-Licensing Procedural Web Audio Synthesizer:** Generates over **30 expressive, pitch-modulated sound cues** tuned per species (`voicePitchMultiplier`: `1.0×` warm T-Rex chirps/purrs vs `1.42×` crisp Pterodactyl trills/shrieks) — egg taps & hatch pop, chirps, wing flaps, purrs, belly giggles, soft & crunchy chomps, sneeze inhale & blast, ball bounces, firefly chimes, footsteps, all 7 trick cues, tummy rumble, level-up fanfare, mid-air fish snap, thermal whoosh & barrel-roll trill, clap sound & recall shriek, ascending Sky Hoop combo chimes, amber glint & delivery chimes, avian preen trills, high roost land, and wall-claw cling.
- **v2 Audio Upgrade Path:** Clean cue methods make it trivial to layer or swap curated `.ogg` foley clips later.
- **Visual Juice:**
  - Soft projected contact shadow beneath the dino that shrinks/fades dynamically while jumping or flying.
  - Real-time additive procedural **head & neck `lookAt`** toward the player's eyes, active treat, ball, firefly, or fish — plus procedural crest/wing grooming and splayed wall-cling overlays.
  - Zero-GC instanced particle system: hearts (petting/grooming), color-themed sparkles (hatch, treats, fish splash, thermal motes, amber glints, hoop passes, bond level-up), cartoon ember/smoke puffs (spicy pepper), firefly trail, and floating `zZz` (napping).

---

## 6. Future Horizons (Post-6C Backlog)

Tracked in [`docs/ROADMAP.md`](./ROADMAP.md):
- **Multi-Pet "Show All Dinos" Room Mode:** Simultaneously spawn multiple `PetBrain` + `DinoActor` companions from the v2 roster (`displayMode: 'all'`).
- **3rd+ Dinosaur Species:** Baby Triceratops, Baby Stegosaurus, Baby Brachiosaurus (see [`docs/ASSET_PIPELINE.md`](./ASSET_PIPELINE.md#10-adding-a-new-dinosaur-species-new-session-playbook)).
- **iPad / iOS Support:** Touch-friendly 3D Living Room mode or native ARKit export.
- **Public Static HTTPS Hosting:** GitHub Pages / Cloudflare Pages deployment for instant Quest 3 & Android Tablet sharing.
- **AR Photo Mode** and optional native **Godot 4 OpenXR** standalone Quest APK port.

---

## Related Docs
- [SPECIES.md](./SPECIES.md) · [INTERACTIONS.md](./INTERACTIONS.md) · [CONTROLS.md](./CONTROLS.md)
- [ARCHITECTURE.md](./ARCHITECTURE.md) · [ASSET_PIPELINE.md](./ASSET_PIPELINE.md) · [ROADMAP.md](./ROADMAP.md) · [LEARNINGS.md](./LEARNINGS.md)
