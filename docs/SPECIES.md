# AR Dino Pet — Dinosaur Species Guide

> **Navigation:** [README](../README.md) · [How to Play](./HOW_TO_PLAY.md) · [Design](./DESIGN.md) · **Species** · [Interactions & Bond](./INTERACTIONS.md) · [Controls & Gestures](./CONTROLS.md) · [Architecture](./ARCHITECTURE.md) · [Asset Pipeline](./ASSET_PIPELINE.md)

AR Dino Pet currently ships with **four distinct, Cycles-PBR studio-rigged dinosaur companions** backed by a multi-species registry ([`src/core/domain/species.ts`](../src/core/domain/species.ts)) and v3 multi-player save roster ([`src/core/persistence/saveStore.ts`](../src/core/persistence/saveStore.ts)). Each species has its own independent egg hatching state, optional nickname, Heart Stage (Bond Lv 1–8 + Cozy Keepsakes), unlocked tricks, equipped wearables, voice pitch, and locomotion style — and you can switch between them anytime or play with all hatched dinos together in **Multi-Dino Playdate Mode** across Quest 3 AR, Android/iOS AR, and Desktop Preview.

---

## Side-by-Side Comparison

| Trait | Lagoon Teal Baby T-Rex (`rex_baby`) | Photorealistic Mini Pterodactyl (`ptero_mini`) | Sunset Terracotta Baby Triceratops (`trike_baby`) | Sky Periwinkle Baby Brachiosaurus (`brachio_baby`) |
| :--- | :--- | :--- | :--- | :--- |
| **Art Direction** | Stylized Pixar / Nintendo-cute | Photorealistic wildlife miniature | Cozy Semi-Realistic handcrafted clay/leather | Stylized Pixar / Nintendo-cute |
| **Color Palette** | Lagoon Teal (`#47B5A8`), pale-lemon belly, deep-teal stripes & head tuft, hazel-amber eyes | Weathered earth-olive & sandstone-cream, dusty keratin beak, terracotta-ochre crest, golden-amber eyes | Sunset Terracotta (`#C8643E`), buttercream belly, cinnamon-ochre frill spots, golden scalloped rim, ivory horns, dark-amber eyes | Sky Periwinkle (`#6DA6F2`), pale buttercream belly & neck front (`#F4EBB8`), lavender-indigo spots (`#7C78D8`), rosy peach cheeks, honey-amber eyes |
| **Locomotion** | Ground runner + parabolic couch/table hopper | 3D room flyer + ground waddler + hand/shelf/wall percher | Sturdy quadruped trotter + play-spar charger + couch/table hopper | **Grounded Gentle Giant** — floor trotter & **Over-Table / Over-Couch Peeker** (no couch hopping or under-table crawling) |
| **Base Height / Span** | `0.40 m` tall (ground-standing) | `0.285 m` perched height · `0.687 m` wingspan | `0.339 m` tall to scalloped frill · `0.272 m` frill span | `0.465 m` tall to smooth forehead dome |
| **Bond Lv 1 → Lv 8 Scale** | `0.80×` (~32 cm) → `1.125×` (~45 cm) → `1.19×` (~48 cm) | `0.88×` (~25 cm / 60 cm span) → `1.12×` (~32 cm / 77 cm span) → `1.18×` (~34 cm) | `0.82×` (~28 cm) → `1.14×` (~39 cm) → `1.20×` (~41 cm) | `0.826×` (~38 cm) → `1.130×` (~52 cm) → `1.196×` (~55 cm) |
| **Movement Speeds** | Walk `0.42 m/s` · Run `0.85 m/s` | Walk `0.34 m/s` · Run `0.72 m/s` · Flight `1.32 m/s` | Walk `0.38 m/s` · Run `0.80 m/s` | Walk `0.34 m/s` · Run `0.72 m/s` |
| **Flight / Room Band** | Ground & hop surfaces (`0.16–0.82 m`) | `0.82–1.68 m` cruise · High Roosts `0.72–2.28 m` · Vertical Walls | Ground & hop surfaces (`0.16–0.82 m`) | Ground floor + **Over-Table / Over-Couch Peek** (`0.22–0.86 m` edges) + high mouth reach (`+0.92×` scale) |
| **Hand Perching / Spar / Hug** | **🪢 Dino Tug-of-War Rope** (live pull & tumble!) | Hand Perch (Left & Right palms + Shuttle + Screen Perch) | **Vertical Shield-Palm Play-Spar Boop** | **Cozy Long-Neck Hug** (cupped hand / tap) + **3-Ring Flower Ring-Toss** |
| **Touch Zones** | `head`, `chin`, `belly` | `head`, `chin`, `belly`, **`crest`**, **`wing`** | `head`, `chin`, `belly`, **`frill`**, **`horns`** | `head`, `chin`, `belly`, **`dome`**, **`long_neck`** |
| **Voice Pitch Multiplier** | `1.00×` (warm playful chirps & purrs) | `1.42×` (crisp avian trills, shrieks & preen warbles) | `0.86×` (cozy low calf-grunts & warm frill purr-rumbles) | `0.74×` (warm bass baritone hums, coos & gentle stomp thuds) |
| **Egg Appearance** | Classic warm speckled cream (`#FFFFFF` tint) | Warm ochre-sandstone tint (`#E6CFB2`), 4 taps to hatch | Warm terracotta-peach tint (`#F0C2A0`), 4 taps to hatch | Pastel sky-periwinkle tint (`#CBE2FF`), 4 taps to hatch |
| **3D Asset Specs** | `17,368` tris · `27` bones · `4` morphs · `35` NLA clips (`2.83 MiB` KTX2) | `18,546` tris · `30` bones · `5` morphs · `42` NLA clips (`3.87 MiB` KTX2) | `16,738` tris · `29` bones · `4` morphs · `36` NLA clips (`2.97 MiB` KTX2) | `19,796` tris · `31` bones · `4` morphs · `38` NLA clips (`3.13 MiB` KTX2) |
| **Concept Turnaround** | [`rex_baby_turnaround.png`](../assets/concept/rex_baby_turnaround.png) | [`ptero_mini_turnaround.png`](../assets/concept/ptero_mini_turnaround.png) | [`trike_baby_turnaround.png`](../assets/concept/trike_baby_turnaround.png) | [`brachio_baby_turnaround.png`](../assets/concept/brachio_baby_turnaround.png) |

---

## 1. Lagoon Teal Baby T-Rex (`rex_baby`)

*Stylized Pixar • Ground Runner*

![Lagoon Teal Baby T-Rex Turnaround](../assets/concept/rex_baby_turnaround.png)

### Character & Visuals
- **Silhouette:** Slightly oversized expressive head (~30% of body length), glossy soulful amber-honey Pixar eyes with three painted catchlights and swept lash-line arches, chunky rounded torso, soft pale-lemon belly, stubby comedic arms, counter-balancing puppy-wag tail, rounded dorsal ridges, sculpted recessed coral mouth with tongue & 4 stubby baby teeth, and a 7-plume deep-teal head tuft.
- **Materials:** High-to-low Cycles-baked realistic multi-scale theropod hide (`3.44 MiB`, QA **`[PASS]`**) with 3D Voronoi plump scales (`Scale 165` body / `232` fine face / sparse `74` dorsal/thigh scutes + smooth wet oral palate), `896²` RGB Lagoon Teal BaseColor (per-scale shimmer, scale-snapped pleated pale-lemon belly scutes, nose stripes, dorsal chevrons, rosy cheek blush, freckles & cool marine-teal Cycles AO), `896²` MikkTSpace Normal Map, `384²` high-contrast biological packed ORM (`0.28–0.42` gleaming scale crowns vs `0.78–0.88` matte crevices, velvety recessed nostrils), `384²` wet-cornea amber-honey eyes (`Coat 0.65`), `160²` micro-pebbled Lagoon Teal albedo + tangent normal-mapped eyelids (`1.86 mm` clearance, `0` clip verts), glTF `KHR_materials_clearcoat` + `KHR_materials_sheen`, real-time Three.js micro-scale clearcoat & biological SSS terminator/rim lighting (`BIOLOGICAL_SKIN_PROFILES.rex_baby`), and **3 glTF morph targets** (`happy_smile`, `blink_crescent`, `puff_cheeks`).

### Scale Progression (Single Rig)
| Heart Stage | Title | Scale Multiplier | Real-World Height |
| :---: | :--- | :---: | :---: |
| **Lv 1** | Curious Hatchling | `0.80×` | ~32 cm |
| **Lv 2** | Playful Pal | `0.90×` | ~36 cm |
| **Lv 3** | Trusted Friend | `1.00×` | ~40 cm |
| **Lv 4** | Close Companion | `1.075×` | ~43 cm |
| **Lv 5** | Soul Dino | `1.125×` | ~45 cm |

### Signature Ground Behaviors & Exclusive Tug-of-War Toy
- **🪢 Dino Tug-of-War Rope (`toy_tug_rope`, `TUG_APPROACH` → `TUG_PULL` → `TUG_TUMBLE` → `TUG_RETURN`):** Baby T-Rex's signature Lv 1 Play Toy — a chunky braided coral-hemp-teal vine rope with sculpted knots and jungle leaf tassels rendered with a live catenary/taut flexing cord! Hold or drag it near Rex to trigger a crouching stalk telegraph before it clamps on with fierce-cute `brow_fierce` terrier head-shakes (`tug_pull`), muffled puppy growls, heel-skid floor dust puffs, and Quest 3 front-lift tiptoes. Pull taut to pop the rope free with a rubbery *BOING!* — or **let go mid-tug** to watch Rex hilariously **tumble backward onto its rump** (`tug_tumble`), pop up beaming, and trot the trophy rope proudly back to your feet! In **Playdate Mode**, dropping the rope on the floor invites a ground buddy for an autonomous **Dino-vs-Dino Tug-of-War** while nearby buddies cheer and giggle at the tumble!
- **Smart Living-Room Pathfinding:** Navigates around real furniture, rotated couches (OBBs), chair legs, and walls using our 12-strata 2.5D spatial map, 2-pass EDT costmap, and A\* with line-of-sight smoothing.
- **Under-Table Hideout & Furniture Occlusion (Peek-a-Boo):** Disappears naturally behind your real sofa or ducks underneath real scanned tables/desks behind **tabletop-only depth occlusion slabs**, peeks out from the table edge facing you, and springs out in a joyful Peek-a-Boo pounce!
- **Parabolic Couch & Table Hopping:** Launches from perimeter floor points onto detected couches, coffee tables, or beds (`0.16–0.82 m` tall) to explore, chase the firefly, or nap!
- **Room-Bouncing Fetch, Soap Bubbles & Treats:** Sprints clumsily after the glowing fetch ball, leaps up to snap floating soap bubbles, waits politely looking up at chest-high held treats until lowered to mouth height, and performs the signature Spicy Volcano Pepper smoke-puff sneeze.

For full interaction details see [INTERACTIONS.md](./INTERACTIONS.md); for technical rig & clip specs see [ASSET_PIPELINE.md](./ASSET_PIPELINE.md#4-rex_baby-armature-hero-mesh--socket-contract-27-bones).

---

## 2. Photorealistic Mini Pterodactyl (`ptero_mini`)

*Photorealistic • Flyer & Hand Perch*

![Photorealistic Mini Pterodactyl Turnaround](../assets/concept/ptero_mini_turnaround.png)

### Character & Visuals
- **Silhouette:** Lifelike hawk-sized miniature pterosaur with an elongated keratin beak, sculpted backward-sweeping terracotta-ochre cranial crest, slender folded-wing perch posture with articulated 3-fingered clawed carpal hands cleanly in front of the sleek twin-V folded wings, compact tail, articulated raptorial talons, and physically attached posterior patagium + anterior propatagium veined wing membranes.
- **Materials:** High-to-low Cycles-baked photorealistic winged wildlife PBR (`18,546` tris, `30` bones, `3.49 MiB` KTX2, `≤ 4.0 MiB` budget, QA **`[PASS]`**) with `1024²` KTX2 BaseColor + `1024²` UASTC+Zstd MikkTSpace Tangent Normal Map combining 3D Voronoi reptilian micro-scales (`Scale 195` wing spars/legs / `265` fine face), directional downy pycnofiber fur micro-relief on the keeled chest/neck, and striated weathered bone-keratin ridges on the razor beak & banded terracotta-ochre crest; `512²` high-contrast biological ORM; `1024²` veined actinofibril single-sheet `DoubleSide` patagium wing membranes (`1024²` tangent normal + `512²` ORM + `Coat`/`Sheen`); `512²` wet-cornea golden hawk eyes (`Coat 0.70`); `256²` micro-pebbled dark-olive reptilian eyelids/digits/toes & striated obsidian-horn talons; real-time Three.js micro-scale clearcoat + biological SSS + **boosted sunlit backlit wing-membrane translucency** (`BIOLOGICAL_SKIN_PROFILES.ptero_mini`); and **5 glTF morph targets** (`wing_fold_drape`, `blink_crescent`, `brow_fierce`, `happy_smile`, `puff_cheeks`).
- **Wearables Fit:** Mounted wearables (`socket_hat`, `socket_neck`) automatically scale to `0.56×` via upright counter-rotated anchors so hats, crowns, and scarves sit naturally on the smaller skull and neck.

### Scale Progression (Single Rig)
| Heart Stage | Title | Scale Multiplier | Perched Height | Wingspan |
| :---: | :--- | :---: | :---: | :---: |
| **Lv 1** | Curious Hatchling | `0.88×` | ~25 cm | ~60 cm |
| **Lv 2** | Playful Pal | `0.94×` | ~27 cm | ~65 cm |
| **Lv 3** | Trusted Friend | `1.00×` | ~28.5 cm | ~69 cm |
| **Lv 4** | Close Companion | `1.06×` | ~30 cm | ~73 cm |
| **Lv 5** | Soul Dino | `1.12×` | ~32 cm | ~77 cm |

### Signature 3D Flight & 7 Exclusive Aerial / Falconry Traits
In addition to all shared interactions (petting, berries, firefly, tricks, wearables, cozy moods), `ptero_mini` adds **10 dedicated flight/perch/stunt animations** (`fly_flap`, `fly_glide`, `takeoff`, `land`, `hand_perch`, `sky_boop_hover`, `fish_dive_stoop`, `fish_lunge_snap`, `fish_gulp_soar`, `talon_snatch`) with dynamic turn-banking roll & climb/dive pitch, plus **7 exclusive gameplay gimmicks**:

1. **Mid-Air Fish Catch** — Toss a shimmering Silvery Prehistoric Fish (`toy_fish`, floaty `-4.0 m/s²` gravity) and watch it lead the trajectory and snatch the fish mid-air with a splash burst.
2. **Bare-Hand Thermal Updrafts** — Sweep an open palm upward (or 2-finger swipe on Tablet / `T` on Desktop) to conjure a swirling rising air column; the pterodactyl spreads its wings in `fly_glide`, spirals upward, and performs a celebratory **360° barrel roll** near the ceiling.
3. **Floating Aerial Sky Hoops** — Place up to 3 glowing golden-cyan hoops in mid-air; the pterodactyl aligns perpendicular to each hoop normal and threads them in a **chaining combo** with ascending chimes and scaling Bond XP.
4. **Falconry Clap Recall, Two-Hand Shuttle & Boomerang** — Clap bare hands together (zero mic permissions needed!) for an answering raptor shriek and urgent swoop back; hold out either palm to land; offer your *other* palm (`≥ 32 cm` away) to shuttle straight across; or flick your perched hand upward for a **boomerang room loop** right back onto your palm!
5. **High-Altitude Roosting & Wing-Claw Wall Clinging** — Autonomously or on command lands on high shelves, sofa backs, and cabinets (`0.72–2.28 m`) OR clings to vertical walls and window frames with a procedural splayed wing-wrist claw pose.
6. **Shiny Amber Treasure Scavenger** — Toss a glinting Prehistoric Amber Gem (`toy_amber`); the pterodactyl swoops down, grabs it in its **talons** (`foot_L`/`foot_R`), and gifts it right back into your offered palm (or onto the Cozy Floor Nest).
7. **Wing-Stretch & Crest-Display Grooming** — Gently stroke the dedicated `crest` (behind the cranial crest) or `wing` (folded wing shoulders) touch zones — even while perched on your hand — to trigger an affectionate leaning wing-stretch preen with avian warbles.

> **Deep Dives:** See [INTERACTIONS.md](./INTERACTIONS.md#5-mini-pterodactyl-exclusive-aerial--falconry-gimmicks-7-traits) for exact mechanics & XP values, and [CONTROLS.md](./CONTROLS.md) for every Quest 3, Tablet, and Desktop gesture.

---

## 3. Sunset Terracotta Baby Triceratops (`trike_baby`)

*Cozy Semi-Realistic • Play-Spar & Melon Bowling*

![Sunset Terracotta Baby Triceratops Turnaround](../assets/concept/trike_baby_turnaround.png)

### Character & Visuals
- **Silhouette:** Sturdy, chunky baby ceratopsian calf with a broad curved scalloped head frill ringed with golden-ivory epoccipital border knobs, three softly curved cream-ivory baby horns (two brow horns + one stubby nose horn), tiny cheek hornlets, smiling hooked keratin baby parrot beak, soulful glossy dark-amber eyes, buttercream belly, golden-tipped tail, and 4 padded quadruped feet with warm ivory toenails.
- **Materials:** High-to-low Cycles-baked realistic multi-scale ceratopsian hide (`16,738` tris, `29` quadruped bones, `3.63 MiB`, QA **`[PASS]`**) with watertight parametric curved scalloped frill, 3D Voronoi plump scales (`Scale 138` body / `212` fine face / scattered `58` dorsal, flank & frill osteoderm rosettes + striated keratin bump on horns/parrot beak + smooth wet coral oral palate), `896²` RGB Sunset Terracotta BaseColor (per-scale shimmer, scale-snapped deep cinnamon frill/back spots, ribbed buttercream belly & warm burnt-sienna Cycles AO), `896²` MikkTSpace Normal Map, `384²` high-contrast biological ORM (`0.36–0.48` sun-baked waxy scale crowns vs `0.78–0.88` matte crevices, polished keratin horns/beak `0.30–0.36`), `384²` wet-cornea golden-amber eyes (`Coat 0.65`), `160²` micro-pebbled brow-matched eyelids (`1.95 mm` clearance, `0` clip verts), `192²` striated weathered-ivory keratin hoof nails, hue-matched `KHR_materials_clearcoat` + `KHR_materials_sheen`, real-time Three.js micro-scale clearcoat & biological SSS lighting (`BIOLOGICAL_SKIN_PROFILES.trike_baby`), and **3 glTF morph targets** (`happy_smile`, `blink_crescent`, `brow_fierce`).
- **Wearables Fit:** Mounted wearables auto-scale (`0.86×` on `socket_hat` right between brow horns & frill; `1.12×` on `socket_neck` around its sturdy neck).

### Scale Progression (Single Rig)
| Heart Stage | Title | Scale Multiplier | Frill-Top Height |
| :---: | :--- | :---: | :---: |
| **Lv 1** | Curious Hatchling | `0.82×` | ~28 cm |
| **Lv 2** | Playful Pal | `0.91×` | ~31 cm |
| **Lv 3** | Trusted Friend | `1.00×` | ~34 cm |
| **Lv 4** | Close Companion | `1.07×` | ~36.5 cm |
| **Lv 5** | Soul Dino | `1.14×` | ~39 cm |

### Signature Quadruped & 4 Exclusive Baby Triceratops Traits
In addition to all shared interactions (petting, berries, spicy pepper, fetch ball, firefly, soap bubbles, couch hopping, under-table hideout, tricks, wearables, cozy moods), `trike_baby` adds **3 dedicated Triceratops animations** (`spar_paw`, `spar_boop`, `frill_groom` — `36` NLA clips total!) plus **4 exclusive AR gimmicks**:

1. **Palm Play-Spar Boop (`SPAR_PREP` → `SPAR_CHARGE` → `SPAR_BOOP`)** — Hold a flat vertical "shield palm" in front of it on Quest 3 (or tap **🛡️ Play-Spar** on Tablet/iOS, or `B` on Desktop) → it lowers its scalloped frill, scrapes its front right foot twice (`spar_paw`), mini-charges playfully, and gently **boops** your palm with a comic bouncy recoil hop & haptics!
2. **Prehistoric Melon Bowling (`MELON_CHASE` → `MELON_NUDGE`)** — Spawn or roll the striped **Prehistoric Melon (`toy_melon`)** + a triangle of **3 Soft Prehistoric Bowling Blocks** → it trots behind the melon, aims toward the standing blocks, and nudges the melon rolling across your living room floor to scatter the blocks with wooden clatter SFX & Strike celebrations!
3. **Frill & Horn-Base Scratching (`GROOMING_PREEN` / `frill_groom`)** — Dedicated `frill` (scalloped rim) and `horns` (brow horn base) touch zones where it closes its eyes and leans blissfully into your hand with warm low purr-rumbles.
4. **Crunchy Leafy Fern Treat (`toy_fern`)** — Herbivore favorite emerald frond bundle with crisp leafy crunch, green sparkles, and extra hunger relief (`-0.45`).

---

## 4. Sky Periwinkle Baby Brachiosaurus (`brachio_baby`)

*Stylized Pixar • Grounded Gentle Giant*

![Sky Periwinkle Baby Brachiosaurus Turnaround](../assets/concept/brachio_baby_turnaround.png)

### Character & Visuals
- **Silhouette:** Adorable stylized Pixar-cute baby sauropod with a gracefully curving long neck (~15% taller than the other baby dinos), iconic smooth rounded forehead dome, big soulful honey-amber Pixar eyes with triple painted catchlights, rosy peach cheek blushes, rounded high-shouldered torso sloping toward a wagging tapered tail, and 4 sturdy chubby elephant-style padded legs with cream toenails.
- **Materials:** High-to-low Cycles-baked realistic-cute sauropod hide (`19,796` tris, `31` bones, `3.73 MiB`, QA **`[PASS]`**) with multi-scale 3D Voronoi living dermal pebble scales (`Scale 148` body / `215` fine face / sparse `68` dorsal osteoderm feature scales + smooth wet oral palate), `896²` Sky Periwinkle BaseColor (per-scale pigment variation, twilight-cobalt dorsal countershading, pleated sandstone-cream ventral scutes, scale-snapped twilight-indigo dappled rosettes & cool indigo Cycles AO), `896²` MikkTSpace Normal Map, `384²` high-contrast biological packed ORM (`0.26–0.40` satiny scale crowns vs `0.78–0.88` matte crevices), `384²` Option A Pixar Cozy caramel-chestnut eyes with Azimuthal Polar spherical UVs (`Coat 0.65`, crisp twin catchlights) nestled inside smooth cheek/temple sockets, `160²` micro-pebbled albedo + tangent normal-mapped concentric upper eyelids (`1.97 mm` clearance, `0` clip verts) with cozy arched lashes, `192²` striated keratin hoof-nails, glTF `KHR_materials_clearcoat` + `KHR_materials_sheen`, real-time Three.js micro-scale clearcoat normal/roughness binding + biological Subsurface Scattering (SSS) terminator wrap & backlit translucent rim lighting (`DinoActor`), and **3 glTF morph targets** (`happy_smile`, `blink_crescent`, `puff_cheeks`) synchronized across all 30 NLA clips.
- **Wearables Fit:** All 9 wearables across all 3 slots (`hat` + `neck` + `face`) auto-calibrate on `brachio_baby` (`0.88×` on `socket_hat` atop the forehead dome, `0.96×` on `socket_neck` at the neck base, and `1.06×` at eye-bridge `face` offset `(0, 0.022, 0.075)`).

### Scale Progression (Single Rig)
| Heart Stage | Title | Scale Multiplier | Dome-Top Height |
| :---: | :--- | :---: | :---: |
| **Lv 1** | Curious Hatchling | `0.826×` | ~38 cm |
| **Lv 2** | Playful Pal | `0.913×` | ~42 cm |
| **Lv 3** | Trusted Friend | `1.000×` | ~46 cm |
| **Lv 4** | Close Companion | `1.065×` | ~49 cm |
| **Lv 5** | Soul Dino | `1.130×` | ~52 cm |
| **Lv 6–8** | Starlight Harmony | `1.152×` → `1.196×` | ~53–55 cm |

### Signature Grounded Gentle Giant & 5 Exclusive Baby Brachiosaurus Traits
In addition to all shared interactions (petting, berries, biscuits, spicy pepper, fetch ball, firefly, soap bubbles, winter snowballs, tricks, 3-slot wearables, cozy moods, and Lv 6–8 musical toys), `brachio_baby` adds **5 dedicated Brachiosaurus animations** (`neck_stretch`, `neck_hug`, `ring_catch`, `stomp_dance`, `table_peek` — **39 NLA clips total!**) plus **5 exclusive AR gimmicks**:

1. **🌿 Treetop Leaf-Branch (`toy_leaf_branch`, Favorite Treat)** — Hold or toss a lush prehistoric leaf branch high up (`+0.92 × scale` vertical reach!); Brachio cranes its long neck gracefully (`neck_stretch`) to nibble leaves straight from high hands with crisp leafy crunch & extra hunger relief (`-0.45`).
2. **👀 Over-Table / Over-Couch Peek (`TABLE_PEEK_APPROACH` → `TABLE_PEEK`)** — Unlike smaller dinos that hop onto couches or crawl under tables, this **Grounded Gentle Giant** trots right beside your scanned table or couch and cranes its long neck **over the top edge** (`table_peek`) to peek at you with a cheerful wave!
3. **🌸 Long-Neck Flower Ring-Toss (`toy_flower_ring`, `RING_TOSS_CHASE` → `RING_TOSS_CATCH`)** — Toss glowing pastel flower rings toward Brachio; it catches and **visibly stacks up to 3 flower rings right around its long neck** (`ring_catch`) before erupting into a celebratory 3-ring neck-shake sparkle shower!
4. **🤗 Cozy Long-Neck Hug & Dome/Neck-Sweep Grooming (`NECK_HUG` / `GROOMING_PREEN`)** — Dedicated `dome` (forehead dome) and `long_neck` (graceful neck sweep) touch zones, plus a warm leaning **Long-Neck Hug** (`neck_hug`) with bassy baritone purr-hums (`0.74×` pitch).
5. **🥁 Gentle-Giant Stomp Dance (`STOMP_DANCE`)** — Playful alternating chubby-foot stomps (`stomp_dance`) that ripple expanding pastel-starlight floor rings beneath its paws — and double as an epic Snowman-flattening dance in Winter Season!

*(Extra Shared Comedy: stretches tall to pop high Soap Bubbles AND puffs **3 giant shimmering soap bubbles** right back into the room; catches Winter Snowballs as a **frosty snow-collar ring** around its neck before shaking off a glittering snow shower!)*

---

## Switching Species, Playdate Mode & Roster Persistence

- **How to Switch (or Play with All Dinos Together):**
  - **Entry Menu:** Pick a player profile, tap any of the 4 species cards on the live 3D showcase, and optionally set a nickname (`Cloud`, `Noodle`, `Bluebell`, `Pip`, `Bramble`, etc.) before entering AR or Desktop Preview.
  - **Meta Quest 3 AR:** Open the Palm-Up 3D Quick Ring → pinch (or dwell `380 ms`) on the **Eggs Species Switch** icon (cycles Baby T-Rex → Mini Pterodactyl → Baby Triceratops → Baby Brachiosaurus → **Playdate Mode**, even before hatching!).
  - **Android Tablet / iOS AR:** Tap **🦖 T-Rex**, **🦅 Ptero**, **🦕 Trike**, **🦒 Brachio**, or **🐾 All** (Playdate Mode once 2+ dinos are hatched) in the top-left bar.
  - **Desktop Preview:** Click **Baby T-Rex**, **Mini Pterodactyl**, **Baby Triceratops**, **Baby Brachiosaurus**, or **🐾 Playdate Mode (`V`)** in the top HUD bar.
- **Safe Atomic Loading:** `DinoActor.load()` finishes fetching the next `.glb` before disposing the current model, so a Wi-Fi hiccup never leaves you without a dino.
- **Independent Progress:** Each player profile (up to 6 kids) stores its own independent 4-species roster (`nickname`, `hatched`, `bondXp`, `bondLevel`, `bondV3` daily stamps/milestones/keepsakes, `unlockedTricks`, `unlockedWearables`, `equippedHat`, `equippedNeck`, `equippedFace`) inside the `schemaVersion: 3` save (`ar_dino_pet.save.v1`, with lossless migration).

---

## Adding a 5th+ Dinosaur Species

The codebase is explicitly architected for additional species (e.g., Baby Stegosaurus, Baby Ankylosaurus). Use the interactive interview skill [`.agents/skills/new-dino-species/SKILL.md`](../.agents/skills/new-dino-species/SKILL.md) alongside [ASSET_PIPELINE.md — Section 10: Adding a New Dinosaur Species](./ASSET_PIPELINE.md#10-adding-a-new-dinosaur-species-new-session-playbook).

---

## Related Docs
- [HOW_TO_PLAY.md](./HOW_TO_PLAY.md) — Friendly walkthrough for kids & adults
- [INTERACTIONS.md](./INTERACTIONS.md) — Every shared & species-exclusive gimmick, mood rhythm, Bonding System v3, tricks, and wearables
- [CONTROLS.md](./CONTROLS.md) — Exact gestures, buttons, and keyboard shortcuts across Quest 3, Android/iOS, and Desktop
- [ASSET_PIPELINE.md](./ASSET_PIPELINE.md) — Blender 5.2 `bpy` sculpts, bone hierarchies, and NLA animation clip contracts
