# AR Dino Pet — Dinosaur Species Guide

> **Navigation:** [README](../README.md) · [Design](./DESIGN.md) · **Species** · [Interactions & Bond](./INTERACTIONS.md) · [Controls & Gestures](./CONTROLS.md) · [Architecture](./ARCHITECTURE.md) · [Asset Pipeline](./ASSET_PIPELINE.md)

AR Dino Pet currently ships with **two distinct, fully rigged dinosaur companions** backed by a multi-species registry ([`src/core/species.ts`](../src/core/species.ts)) and per-species save roster ([`src/core/saveStore.ts`](../src/core/saveStore.ts)). Each species has its own independent egg hatching state, Bond Level (1–5), unlocked tricks, equipped wearables, voice pitch, and locomotion style — and you can switch between them at any time in Quest 3 AR, Android Tablet AR, or Desktop Preview.

---

## Side-by-Side Comparison

| Trait | Lagoon Teal Baby T-Rex (`rex_baby`) | Photorealistic Mini Pterodactyl (`ptero_mini`) |
| :--- | :--- | :--- |
| **Art Direction** | Stylized Pixar / Nintendo-cute | Photorealistic wildlife miniature |
| **Color Palette** | Lagoon Teal (`#47B5A8`), pale-lemon belly, deep-teal stripes & head tuft, hazel-amber eyes | Weathered earth-olive & sandstone-cream, dusty keratin beak, terracotta-ochre crest, golden-amber eyes |
| **Locomotion** | Ground runner + parabolic couch/table hopper | 3D room flyer + ground waddler + hand/shelf/wall percher |
| **Base Height / Wingspan** | `0.40 m` tall (ground-standing) | `0.285 m` perched height · `0.687 m` wingspan |
| **Bond Lv 1 → Lv 5 Scale** | `0.80×` (~32 cm) → `1.125×` (~45 cm) | `0.88×` (~25 cm / 60 cm span) → `1.12×` (~32 cm / 77 cm span) |
| **Movement Speeds** | Walk `0.42 m/s` · Run `0.85 m/s` | Walk `0.34 m/s` · Run `0.72 m/s` · Flight `1.32 m/s` |
| **Flight Cruise Band** | Ground & hop surfaces (`0.16–0.82 m`) | `0.82–1.68 m` cruise · High Roosts `0.72–2.28 m` · Vertical Walls |
| **Hand Perching** | No | Yes (Left & Right palms + Two-Hand Shuttle + Screen Perch) |
| **Touch Zones** | `head`, `chin`, `belly` | `head`, `chin`, `belly`, **`crest`**, **`wing`** |
| **Voice Pitch Multiplier** | `1.00×` (warm playful chirps & purrs) | `1.42×` (crisp avian trills, shrieks & preen warbles) |
| **Egg Appearance** | Classic warm speckled cream (`#FFFFFF` tint) | Warm ochre-sandstone tint (`#E6CFB2`), 4 taps to hatch |
| **3D Asset Specs** | `17,322` tris · `27` bones · `21` NLA clips (`2.0 MB`) | `17,432` tris · `30` bones · `26` NLA clips (`3.8 MB`) |
| **Concept Turnaround** | [`rex_baby_turnaround.png`](../assets/concept/rex_baby_turnaround.png) | [`ptero_mini_turnaround.png`](../assets/concept/ptero_mini_turnaround.png) |

---

## 1. Lagoon Teal Baby T-Rex (`rex_baby`)

*Stylized Pixar • Ground Runner*

![Lagoon Teal Baby T-Rex Turnaround](../assets/concept/rex_baby_turnaround.png)

### Character & Visuals
- **Silhouette:** Slightly oversized expressive head (~30% of body length), glossy soulful amber-honey Pixar eyes with three painted catchlights and swept lash-line arches, chunky rounded torso, soft pale-lemon belly, stubby comedic arms, counter-balancing puppy-wag tail, rounded dorsal ridges, sculpted recessed coral mouth with tongue & 4 stubby baby teeth, and a 7-plume deep-teal head tuft.
- **Materials:** Unified Voxel-Remeshed & Laplacian-Smoothed organic clay sculpt with `1536×1536` painterly BaseColor, `512×512` Roughness PBR map, rosy cheek blush, and freckles.

### Scale Progression (Single Rig)
| Bond Level | Title | Scale Multiplier | Real-World Height |
| :---: | :--- | :---: | :---: |
| **Lv 1** | Hatchling | `0.80×` | ~32 cm |
| **Lv 2** | Curious Buddy | `0.90×` | ~36 cm |
| **Lv 3** | Playful Pal | `1.00×` | ~40 cm |
| **Lv 4** | Best Friend | `1.075×` | ~43 cm |
| **Lv 5** | Living Room Legend | `1.125×` | ~45 cm |

### Signature Ground Behaviors
- **Smart Living-Room Pathfinding:** Navigates around real Quest 3 `'global mesh'` furniture, chair legs, and walls using a 12 cm `BlockedGrid` and A\* with line-of-sight smoothing.
- **Furniture Occlusion (Peek-a-Boo):** Disappears naturally behind your real sofa or table and peeks around the corner.
- **Parabolic Couch & Table Hopping:** Launches from perimeter floor points onto detected couches, coffee tables, or beds (`0.16–0.82 m` tall) to explore, chase the firefly, or nap!
- **Room-Bouncing Fetch & Treats:** Sprints clumsily after the glowing fetch ball, carries it in `socket_mouth`, drops it at your feet, waits politely looking up at chest-high held treats until lowered to mouth height, and performs the signature Spicy Volcano Pepper smoke-puff sneeze.

For full interaction details see [INTERACTIONS.md](./INTERACTIONS.md); for technical rig & clip specs see [ASSET_PIPELINE.md](./ASSET_PIPELINE.md#4-rex_baby-armature-hero-mesh--socket-contract-27-bones).

---

## 2. Photorealistic Mini Pterodactyl (`ptero_mini`)

*Photorealistic • Flyer & Hand Perch*

![Photorealistic Mini Pterodactyl Turnaround](../assets/concept/ptero_mini_turnaround.png)

### Character & Visuals
- **Silhouette:** Lifelike hawk-sized miniature pterosaur with an elongated keratin beak, sculpted backward-sweeping terracotta-ochre cranial crest, slender quadrupedal/avian perch posture on folded wing knuckles, compact tail, articulated raptorial talons, and cambered translucent veined patagium wing membranes.
- **Materials:** `1536×1536` photorealistic PBR body (BaseColor + Normal Map + Roughness with pycnofiber fur micro-detail and leg scales), parametric quad wing membranes with hand-painted branching veins, golden-amber raptorial eyes, and `RoomEnvironment` IBL reflections.
- **Wearables Fit:** Mounted wearables (`socket_hat`, `socket_neck`) automatically scale to `0.56×` via upright counter-rotated anchors so hats, crowns, and scarves sit naturally on the smaller skull and neck.

### Scale Progression (Single Rig)
| Bond Level | Title | Scale Multiplier | Perched Height | Wingspan |
| :---: | :--- | :---: | :---: | :---: |
| **Lv 1** | Hatchling | `0.88×` | ~25 cm | ~60 cm |
| **Lv 2** | Curious Buddy | `0.94×` | ~27 cm | ~65 cm |
| **Lv 3** | Playful Pal | `1.00×` | ~28.5 cm | ~69 cm |
| **Lv 4** | Best Friend | `1.06×` | ~30 cm | ~73 cm |
| **Lv 5** | Living Room Legend | `1.12×` | ~32 cm | ~77 cm |

### Signature 3D Flight & 7 Exclusive Aerial / Falconry Traits
In addition to all shared interactions (petting, berries, firefly, tricks, wearables, cozy moods), `ptero_mini` adds **5 dedicated flight/perch animations** (`fly_flap`, `fly_glide`, `takeoff`, `land`, `hand_perch`) with dynamic turn-banking roll & climb/dive pitch, plus **7 exclusive gameplay gimmicks**:

1. **Mid-Air Fish Catch** — Toss a shimmering Silvery Prehistoric Fish (`toy_fish`, floaty `-4.0 m/s²` gravity) and watch it lead the trajectory and snatch the fish mid-air with a splash burst.
2. **Bare-Hand Thermal Updrafts** — Sweep an open palm upward (or 2-finger swipe on Tablet / `T` on Desktop) to conjure a swirling rising air column; the pterodactyl spreads its wings in `fly_glide`, spirals upward, and performs a celebratory **360° barrel roll** near the ceiling.
3. **Floating Aerial Sky Hoops** — Place up to 3 glowing golden-cyan hoops in mid-air; the pterodactyl aligns perpendicular to each hoop normal and threads them in a **chaining combo** with ascending chimes and scaling Bond XP.
4. **Falconry Clap Recall, Two-Hand Shuttle & Boomerang** — Clap bare hands together (zero mic permissions needed!) for an answering raptor shriek and urgent swoop back; hold out either palm to land; offer your *other* palm (`≥ 32 cm` away) to shuttle straight across; or flick your perched hand upward for a **boomerang room loop** right back onto your palm!
5. **High-Altitude Roosting & Wing-Claw Wall Clinging** — Autonomously or on command lands on high shelves, sofa backs, and cabinets (`0.72–2.28 m`) OR clings to vertical walls and window frames with a procedural splayed wing-wrist claw pose.
6. **Shiny Amber Treasure Scavenger** — Toss a glinting Prehistoric Amber Gem (`toy_amber`); the pterodactyl swoops down, grabs it in its **talons** (`foot_L`/`foot_R`), and gifts it right back into your offered palm (or onto the Cozy Floor Nest).
7. **Wing-Stretch & Crest-Display Grooming** — Gently stroke the dedicated `crest` (behind the cranial crest) or `wing` (folded wing shoulders) touch zones — even while perched on your hand — to trigger an affectionate leaning wing-stretch preen with avian warbles.

> **Deep Dives:** See [INTERACTIONS.md](./INTERACTIONS.md#5-mini-pterodactyl-exclusive-aerial--falconry-gimmicks-7-traits) for exact mechanics & XP values, and [CONTROLS.md](./CONTROLS.md) for every Quest 3, Tablet, and Desktop gesture.

---

## Switching Species & Roster Persistence

- **How to Switch:**
  - **Entry Menu:** Tap either species card before entering AR or Desktop Preview.
  - **Meta Quest 3 AR:** Open the Palm-Up 3D Quick Ring → pinch (or dwell `380 ms`) on the **2-Eggs Species Switch** icon (works even while an unhatched egg is idle!).
  - **Android Tablet AR:** Tap **🦖 T-Rex** or **🦅 Ptero** in the top-left bar.
  - **Desktop Preview:** Click **Baby T-Rex** or **Mini Pterodactyl** in the top HUD bar.
- **Safe Atomic Loading:** `DinoActor.load()` finishes fetching the next `.glb` before disposing the current model, so a Wi-Fi hiccup never leaves you without a dino.
- **Independent Progress:** Each species stores its own `hatched`, `bondXp`, `bondLevel`, `unlockedTricks`, `unlockedWearables`, `equippedHat`, and `equippedNeck` inside the v2 roster save (`ar_dino_pet.save.v1`, `schemaVersion: 2`).

---

## Adding a 3rd+ Dinosaur Species

The codebase is explicitly architected for additional species (e.g., Baby Triceratops, Baby Stegosaurus, Baby Brachiosaurus). Follow the complete end-to-end checklist in [ASSET_PIPELINE.md — Section 10: Adding a New Dinosaur Species](./ASSET_PIPELINE.md#10-adding-a-new-dinosaur-species-new-session-playbook).

---

## Related Docs
- [INTERACTIONS.md](./INTERACTIONS.md) — Every shared & species-exclusive gimmick, mood rhythm, Bond XP table, tricks, and wearables
- [CONTROLS.md](./CONTROLS.md) — Exact gestures, buttons, and keyboard shortcuts across Quest 3, Android Tablet, and Desktop
- [ASSET_PIPELINE.md](./ASSET_PIPELINE.md) — Blender 5.2 `bpy` sculpts, bone hierarchies, and NLA animation clip contracts
