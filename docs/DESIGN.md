# AR Dino Pet — Game & Character Design

> **Navigation:** [README](../README.md) · [How to Play](./HOW_TO_PLAY.md) · **Design** · [Species](./SPECIES.md) · [Interactions & Bond](./INTERACTIONS.md) · [Controls & Gestures](./CONTROLS.md) · [Architecture](./ARCHITECTURE.md) · [Asset Pipeline](./ASSET_PIPELINE.md)
>
> **Status:** Active 4-Species Release (Milestones 0–6D Implemented)
> **Platforms:** Meta Quest 3 (Color Passthrough AR), Android Tablet / Phone (Chrome WebXR + ARCore), iPhone & iPad (Safari Camera AR & Touch 3D Living Room), Desktop Preview Mode
> **Audience:** Delightful, tactile, and intuitive for **both children and adults**

---

## 1. Vision & Core Pillars

Bring living, charming miniature dinosaurs into your actual living room. Whether a stylized Pixar-cute **Baby T-Rex** is waddling around your real furniture and peeking out from under your coffee table, a photorealistic **Mini Pterodactyl** is soaring around your room, roosting on a wall shelf, and landing on your outstretched palm, or a sturdy **Baby Triceratops** is pawing the floor for a gentle palm Play-Spar and rolling melons into wooden blocks — or all three are romping together in **Playdate Mode** — every moment is crafted to feel physically present, expressive, and joyful.

### Design Pillars
1. **Alive in *Your* Room:** Grounded contact shadows, real furniture occlusion (including **tabletop-only depth slabs** for Under-Table Peek-a-Boo!), 12-strata 2.5D room scanning with rotated furniture OBBs, eye contact with your face/hands, and 3D spatial exploration (floors, couches, under-table hideouts, high shelves, vertical walls).
2. **Zero-Friction, Zero-Guilt Joy:** Zero wall-of-text tutorials, zero cluttered HUDs in Quest 3 AR (diegetic **Cozy Floor Nest + Palm-Up 3D Quick Ring + 3D Stamp Medallions**), big-icon kid-friendly touch controls on Tablets & Phones, isolated **Kid Profiles**, and **never** punishing decay. Returning after days away activates the **Welcome-Back Reunion Spark**, doubling your Golden Stamps!
3. **Expressive Character Over Feature Bloat:** Every species has a distinct silhouette, Cycles-baked PBR finish, morph-target expressions, movement personality, vocal timbre, dedicated touch zones, and 21–26 expressive animations with crisp anticipation, sound, and particle feedback ("juice").
4. **Portable Craft:** Assets (`public/assets/models/*.glb`) and pure-TS core logic (`src/core/`) stay cleanly decoupled from WebXR/Three.js so a future native **Godot 4 OpenXR** port requires zero art or gameplay rework.

---

## 2. Playable Species Overview

AR Dino Pet ships with **four contrasting, Cycles-PBR studio-crafted species** behind an extensible multi-species registry (`src/core/domain/species.ts`) with up to 6 isolated kid profiles (`src/core/persistence/saveStore.ts`):

1. **Lagoon Teal Baby T-Rex (`rex_baby`)** — *Stylized Pixar • Ground Runner*
   - Puppy-sized (`~32–45 cm` tall across Bond Lv 1–5), soulful amber-honey Pixar eyes, stubby comedic arms, tail-wagging energy, smart living-room pathfinding, parabolic couch/coffee-table hopping, and Under-Table Peek-a-Boo lurking.
   - Reference art: [`assets/concept/rex_baby_variants.png`](../assets/concept/rex_baby_variants.png) & [`assets/concept/rex_baby_turnaround.png`](../assets/concept/rex_baby_turnaround.png).
2. **Photorealistic Mini Pterodactyl (`ptero_mini`)** — *Photorealistic • 3D Flyer & Hand Perch*
   - Hawk-sized (`~25–32 cm` perched, `~60–77 cm` wingspan across Bond Lv 1–5), weathered earth-olive & ochre crest, veined cambered wings, 3D room flight, bare-hand falconry perching, and **7 exclusive aerial gimmicks** (Mid-Air Fish Catch, Bare-Hand Thermal Updrafts, Sky Hoops, Clap Recall / Two-Hand Shuttle / Boomerang, High Roosting & Wall Clinging, Shiny Amber Treasure Scavenger, and Crest/Wing Grooming).
   - Reference art: [`assets/concept/ptero_mini_turnaround.png`](../assets/concept/ptero_mini_turnaround.png).
3. **Sunset Terracotta Baby Triceratops (`trike_baby`)** — *Cozy Semi-Realistic • Play-Spar & Melon Bowling*
   - Sturdy calf (`~28–39 cm` to scalloped frill across Bond Lv 1–5), parametric curved frill with golden rim knobs, pebbled terracotta leather PBR, and **4 exclusive quadruped gimmicks** (Vertical Shield-Palm Play-Spar Boop, Prehistoric Melon Bowling with 3 Soft Blocks, Frill & Horn-Base Scratching, and Crunchy Leafy Fern Treats) plus Under-Table Peek-a-Boo.
   - Reference art: [`assets/concept/trike_baby_turnaround.png`](../assets/concept/trike_baby_turnaround.png).
4. **Sky Periwinkle Baby Brachiosaurus (`brachio_baby`)** — *Stylized Pixar • Grounded Gentle Giant*
   - Tall friendly sauropod (`~38–55 cm` to smooth forehead dome across Bond Lv 1–8), graceful 3-segment curving neck, honey-amber Pixar eyes, Cycles PBR sky-periwinkle clay with lavender spots, and **5 exclusive gentle-giant gimmicks** (High-Reach Treetop Leaf-Branch, Over-Table & Over-Couch Peek, 3-Ring Stackable Long-Neck Flower Ring-Toss, Cozy Long-Neck Hug & Dome/Neck Grooming, and Starlight-Ripple Stomp Dance).
   - Reference art: [`assets/concept/brachio_baby_variants.png`](../assets/concept/brachio_baby_variants.png) & [`assets/concept/brachio_baby_turnaround.png`](../assets/concept/brachio_baby_turnaround.png).

> **Full Species Specs:** See [`docs/SPECIES.md`](./SPECIES.md) for scale curves, speeds, touch zones, and side-by-side comparisons.

---

## 3. Core Gameplay Loop Summary

1. **Egg Hatching → Cozy Floor Nest:** Every species begins as a glowing speckled egg on your floor. Four tactile taps crack and hatch it, turning the bottom shell into an evolving **Cozy Floor Nest** displaying your **5 Amber Heart Stones** and **5 Daily Golden Stamp Medallions**.
2. **Cozy Non-Punishing Moods & Thought Bubbles:** Five expressive moods (`curious`, `playful`, `hungry`, `sleepy`, `affectionate`) drive natural living-room rhythms and floating **zero-text Cartoon Thought Bubbles** (including golden-haloed **Desire Bubbles** up to `4/day`) — with zero negative penalties.
3. **Bonding System v3 ("Heart Moments & Cozy Rhythm"):** Combines **5 Daily Golden Heart Stamps** (`+25 BP` across 5 Care Pillars), a **Welcome-Back Reunion Spark** (`+125 BP` max catch-up bank), **Desire Bubbles** (`+15 BP`), a spam-proof **`140 BP/day` Satiated Extended-Play Pool** (`W=6` rolling variety buffer + zero-floor satiation buckets with Pokémon-Amie play/rest synergies), and **Guided First-Moment Memory Milestones** across Heart Stages **Lv 1–5** (`0 / 160 / 550 / 1,250 / 2,400 BP`) + endless **Cozy Keepsakes** (`+250 BP` / tier, `12` per species) and emergent **Personality Quirks**! Unlocks **7 Tricks/Emotes**, **4 Wearables**, physical growth, closer AI proxemics, and Nest decor — inspectable anytime in the zero-literacy **Picture-Book Stamp Card**.
4. **Shared Toys & Room Play:** Petting & belly tickling, 3D mouth-height hand-feeding & floor treats (incl. Spicy Volcano Pepper smoke-puff sneeze), room-bouncing Fetch Ball, Floating Firefly Chaser, **Floating Soap Bubbles (`🫧`)**, Couch/Table Hopping, and **Under-Table Hideout & Peek-a-Boo Lurking**.
5. **Multi-Dino Playdate Mode (`🐾 All`):** Unleash 2–3 hatched species together with **Trio Chemistry** (T-Rex↔Trike Play-Spar Duels, Ptero "Chase My Shadow" Flybys, Melon Bowling Cheer Squad), **Contagious Social Chains** (Parades, Yawn → Cuddle-Pile Naps, Pepper Sneeze Startles, Copycat Tricks & Buddy High-Fives), **Pairwise Herd Familiarity**, **🧺 Picnic Snack Scatter**, and **📸 Gather Herd & Group Pose** (with **📷 Save Photo**).

> **Player Walkthrough & Mechanics Reference:** See [`docs/HOW_TO_PLAY.md`](./HOW_TO_PLAY.md) and [`docs/INTERACTIONS.md`](./INTERACTIONS.md).

---

## 4. Platform UX Philosophy

| Platform | UX Pattern | Core Experience |
| :--- | :--- | :--- |
| **Meta Quest 3 (Bare Hands & Touch Plus)** | **Zero-text 3D diegetic UX:** Cozy Floor Nest (Amber Heart Stones + Daily Stamp Medallions) + **Palm-Up 8-Slot 3D Quick Ring** + Center Bubble Hub + Stereo 3D Room Scan & Off-Screen Bubbles | Pinch-hold or fingertip-touch Carry Mode, 3D hand-feeding, floor-ball grab, bare-hand clap recall/gather, upward thermal swipe, dual-palm falconry perch, vertical shield-palm Play-Spar, Touch Plus haptics |
| **Android Tablet / Phone (Chrome + ARCore)** | **Kid-friendly big-icon `dom-overlay` Touch HUD:** top species/playdate/stamp-card bar, collapsible bottom icon dock, expandable `🎭 Fun` drawer, tappable off-screen bubbles | 2-step Guided Room Scan with browser save & Ghost Room alignment, finger rubbing to pet/groom, Pokémon-GO upward flick throws, 2-finger thermal swipe, close-up **Screen Perch**, 2-tap New Egg safety guard |
| **iPhone & iPad (Safari / Home Screen PWA)** | Shared **Touch HUD** with compact portrait/landscape safe-area layout & sticky `🎭 Fun` button | **📷 3DoF Camera AR** (rear camera + smoothed gyro + photo save) and zero-permission **🏠 Touch 3D Living Room** (1-finger orbit, 2-finger pinch-zoom) |
| **Desktop Preview (Mac / PC)** | **Interactive 3D Mock Living Room** (floor, walls, couch, coffee table with under-table hideout, wooden wall shelf, sunlit window frame) + Dev HUD | Full 1:1 testing of every AR, Playdate, Bonding v3, and species feature via mouse + keyboard shortcuts (plus `?tabletUi=1`, `?iosPreview=1`, `?testground=1`) |

> **Full Gesture & Shortcut Guide:** See [`docs/CONTROLS.md`](./CONTROLS.md).

---

## 5. Spatial Audio & Visual Juice

Audio is half the magic of a virtual pet (`src/render/audio/audioEngine.ts` + `src/render/scene/particlePool.ts`):

- **Zero-Licensing Procedural Web Audio Synthesizer:** Generates over **35 expressive, pitch-modulated sound cues** tuned per species via `SPECIES_AUDIO_PROFILES` (`1.00×` warm T-Rex chirps/purrs, `1.42×` crisp Pterodactyl trills/shrieks, `0.86×` cozy low Triceratops calf-grunts & frill purr-rumbles, `0.74×` gentle Brachiosaurus cello-warm calls) with zero-GC per-call Playdate voice scoping (`pushSpecies()` / `popSpecies()`) and `90 ms` polyphony stagger — covering egg taps & hatch pop, chirps, wing flaps, purrs, belly giggles, soft & crunchy chomps, sneeze inhale & blast, ball bounces, firefly chimes, soap bubble pops, melon nudges & wooden bowling clatter, spar paw-scrapes & boops, all 7 trick cues, tummy rumble, golden stamp & level-up fanfares, satiated warm hums, mid-air fish snap, thermal whoosh & barrel-roll trill, clap & recall shriek, ascending Sky Hoop combo chimes, amber glint & delivery chimes, avian preen trills, high roost land, and wall-claw cling.
- **v2 Audio Upgrade Path:** Clean cue methods make it trivial to layer or swap curated `.ogg` foley clips later.
- **Visual Juice:**
  - Soft projected contact shadow beneath each dino that shrinks/fades dynamically while jumping or flying.
  - Real-time additive procedural **head & neck `lookAt`** toward the player's eyes, active treat, ball, firefly, fish, or buddy — plus glTF facial morph targets (`happy_smile`, `blink_crescent`, `puff_cheeks`, `brow_fierce`, `wing_fold_drape`) and procedural grooming/wall-cling overlays.
  - Zero-GC instanced particle system: hearts, color-themed sparkles, golden arcing Nest sparks, pastel satiated musical notes (`♪`), cartoon ember/smoke puffs (spicy pepper), iridescent Fresnel soap bubbles, firefly trail, and floating `zZz` (napping).

---

## 6. Remaining Future Horizons

Tracked in [`docs/ROADMAP.md`](./ROADMAP.md):
- **Family Playtest Polish:** Tune kid/adult comfort heights, pinch sensitivity, throw speed clamp, and audio loudness from real living-room sessions.
- **5th+ Dinosaur Species:** Baby Stegosaurus (`stego_baby`), Baby Ankylosaurus (`anky_baby`), etc. (see [`.agents/skills/new-dino-species/SKILL.md`](../.agents/skills/new-dino-species/SKILL.md) and [`docs/ASSET_PIPELINE.md`](./ASSET_PIPELINE.md#10-adding-a-new-dinosaur-species-new-session-playbook)).
- **Optional Native Godot 4 OpenXR Port:** Standalone Meta Quest 3 APK reusing `public/assets/models/*.glb` and `src/core/` logic directly.

---

## Related Docs
- [HOW_TO_PLAY.md](./HOW_TO_PLAY.md) · [SPECIES.md](./SPECIES.md) · [INTERACTIONS.md](./INTERACTIONS.md) · [CONTROLS.md](./CONTROLS.md)
- [ARCHITECTURE.md](./ARCHITECTURE.md) · [ASSET_PIPELINE.md](./ASSET_PIPELINE.md) · [ROADMAP.md](./ROADMAP.md) · [LEARNINGS.md](./LEARNINGS.md)
