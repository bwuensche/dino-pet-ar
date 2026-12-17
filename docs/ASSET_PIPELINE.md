# AR Dino Pet — 3D Asset & Blender Pipeline

> **Navigation:** [README](../README.md) · [How to Play](./HOW_TO_PLAY.md) · [Design](./DESIGN.md) · [Species](./SPECIES.md) · [Interactions & Bond](./INTERACTIONS.md) · [Controls & Gestures](./CONTROLS.md) · [Architecture](./ARCHITECTURE.md) · **Asset Pipeline**
>
> **Pipeline:** 100% Reproducible Headless **Blender 5.3.1 (`bpy`)** Sculpting + Cycles High-to-Low PBR Baking (`1024²` BaseColor + MikkTSpace Tangent Normal + `512²` Packed ORM, GPU-compressed **`KHR_texture_basisu` KTX2** via `glb_ktx2_strip.py`) + Named NLA Track Export to glTF 2.0 (`.glb`) + Automated Metal-Safe QA Contact-Sheet Harness (`assets:qa`).

---

## 1. Local Environment & Headless Build Commands

Blender runs headlessly on macOS via `/Applications/Blender.app/Contents/MacOS/Blender --background --python <script.py>`. All runtime `.glb` files in `public/assets/models/` can be regenerated reproducibly with `pnpm`:

| Command | Script | Output `.glb` | Size / Specs |
| :--- | :--- | :--- | :--- |
| `pnpm run assets:rex` | `blender/scripts/build_rex_baby.py` + `rex_animations.py` | `public/assets/models/rex_baby.glb` | `2.56 MiB` (Mipmapped KTX2 + `KHR_mesh_quantization` + `TANGENT`) · `17,368` tris · `27` bones · `4` morphs · `35` clips |
| `pnpm run assets:ptero` | `blender/scripts/build_ptero_mini.py` + `ptero_animations.py` | `public/assets/models/ptero_mini.glb` | `3.27 MiB` (Mipmapped KTX2 + `KHR_mesh_quantization` + `TANGENT`) · `18,546` tris · `30` bones · `5` morphs · `43` clips |
| `pnpm run assets:trike` | `blender/scripts/build_trike_baby.py` + `trike_animations.py` | `public/assets/models/trike_baby.glb` | `2.67 MiB` (Mipmapped KTX2 + `KHR_mesh_quantization` + `TANGENT`) · `16,738` tris · `29` bones · `4` morphs · `36` clips |
| `pnpm run assets:brachio` | `blender/scripts/build_brachio_baby.py` + `brachio_animations.py` | `public/assets/models/brachio_baby.glb` | `2.69 MiB` (Mipmapped KTX2 + `KHR_mesh_quantization` + `TANGENT`) · `19,796` tris · `31` bones · `4` morphs · `38` clips |
| `pnpm run assets:egg` | `blender/scripts/build_egg_and_nest.py` + `nest_bake_utils.py` | `public/assets/models/egg_and_nest.glb` | `1.62 MiB` (Mipmapped KTX2 + `KHR_mesh_quantization` + `TANGENT`) · `13,984` tris · `4` prims · Pixar/Ghibli woven twig & moss Cozy Floor Nest + calcium-pored speckled egg |
| `pnpm run assets:nest_upgrades` | `blender/scripts/build_nest_upgrades.py` + `nest_bake_utils.py` | `public/assets/models/nest_upgrades.glb` | `2.13 MiB` (Mipmapped KTX2 + `KHR_mesh_quantization` + `TANGENT`, deferred on Lv 1 boot) · `6,670` tris · **22** sculpted Lv 2–8 sanctuary props, carved Heart Geodes, Stamp Tablets & Keepsake Nook charms |
| `pnpm run assets:toys` | `blender/scripts/build_toys.py` + `nest_bake_utils.py` | `public/assets/models/toys.glb` | `3.11 MiB` (Mipmapped KTX2 + `KHR_mesh_quantization` + `TANGENT`) · **36** sculpted props (14 toys incl. `toy_tug_rope` + 10 bite stages + 12 runtime props incl. `toy_tambourine` & `toy_tug_knot`, `27,901` tris, `10` mats) |
| `pnpm run assets:band_instruments` | `blender/scripts/build_band_instruments.py` + `nest_bake_utils.py` | `public/assets/models/band_instruments.glb` | `1.00 MiB` (Mipmapped KTX2 + `KHR_mesh_quantization` + `TANGENT`, lazy-loaded on Band Jam!) · **4** species orchestra instruments (`inst_rex_bongo`, `inst_trike_tambourine`, `inst_brachio_chimes`, `inst_ptero_panflute`, `3,312` tris, `4` prims, `1` unified PBR atlas!) |
| `pnpm run assets:wearables` | `blender/scripts/build_wearables.py` + `nest_bake_utils.py` | `public/assets/models/wearables.glb` | `1.48 MiB` (Mipmapped KTX2 + `KHR_mesh_quantization`) · **11** universal & Winter wearables + Trike saddle-cloak variant (`16,848` tris, `12` prims / `1` unified PBR atlas!) |
| `pnpm run assets:species_costumes` | `blender/scripts/build_species_costumes.py` + `nest_bake_utils.py` | `public/assets/models/species_costumes.glb` | `1.62 MiB` (Mipmapped KTX2 + `KHR_mesh_quantization`) · **12** tailored Lv 1 species costume pieces (`4 dinos × 3 slots`, `17,476` tris, `12` prims / `1` unified PBR atlas!) |
| `pnpm run assets:living_room` | `blender/scripts/build_living_room.py` + `nest_bake_utils.py` | `public/assets/models/living_room.glb` | `2.95 MiB` (Mipmapped KTX2 + `KHR_mesh_quantization` + `TANGENT`, 0 physical sheen mats, lazy-loaded in 3D Living Room only!) · `25,012` tris · `28` nodes · Pixar/Ghibli cutaway living-room diorama, real Cycles corner AO, dynamic portrait frames, Storybook Floor Mirror, 4-Cube Knock-Down Block Tower, Hanging Starlight Wind-Chime Mobile & interactive Easter-Egg props |
| `pnpm run assets:all` | Runs all 11 scripts sequentially | All runtime `.glb` files | Full clean rebuild |

Each character build script also renders rest-pose and mid-action verification snapshots into `blender/work/` (git-ignored) using EEVEE when a Metal GPU is available and automatically falling back to Cycles CPU + OIDN denoising in sandboxed/headless environments without Metal access, so geometry, eye catchlights, jaw rotation direction, and wing folding are verified crash-free every build.

---

## 2. Stage 1 — Concept Art Workflow (`assets/concept/`)

1. **Palette & Silhouette Exploration:** Generate side-by-side color variants (e.g., `assets/concept/rex_baby_variants.png` — Moss, Coral, Lagoon Teal) and lock a visual direction.
2. **Orthographic Turnaround Sheet:** Generate a clean neutral-pose turnaround (`assets/concept/rex_baby_turnaround.png`, `assets/concept/ptero_mini_turnaround.png`, `assets/concept/trike_baby_turnaround.png`, `assets/concept/brachio_baby_turnaround.png`) used to guide Blender proportions, color patterns, and any future Image-to-3D upgrades.

---

## 3. Strict glTF 2.0 Export Contract (Three.js + Godot 4 Compatible)

Every character `.glb` exported to `public/assets/models/` MUST conform to this contract:

| Rule | Standard | Why It Matters |
| :--- | :--- | :--- |
| **Units & Scale** | `1 unit = 1 meter`. `rex_baby` base = `0.40 m` tall; `ptero_mini` base = `0.285 m` perched (`0.687 m` wingspan); `trike_baby` base = `0.339 m` to scalloped frill; `brachio_baby` base = `0.465 m` to forehead dome. | Real-world AR scale; Bond Lv 1–8 scale curve multiplies cleanly on one rig. |
| **Origin / Pivot** | Origin `(0, 0, 0)` directly **between the feet on the floor plane** (`Z = 0` in Blender → `Y = 0` in glTF). | Grounded placement on floors, couches, shelves, and outstretched palms. |
| **Forward Direction** | Model faces **`-Y` in Blender → `+Z` in glTF** (`+Y Up`). | Matches Three.js `Object3D.lookAt()` out of the box. *(In Godot 4, rotate root `180°` around Y or use `use_model_front=true`.)* |
| **Transforms** | All Location/Rotation/Scale applied (`Scale = 1, 1, 1`) before export. | Prevents broken skinning or tilted sockets. |
| **Materials & Image Color Space** | Standard **Principled BSDF** with baked/packed image textures (no unbaked procedural Blender shader nodes). Write linear values to float buffers (`float_buffer=True`) and direct sRGB `[0..1]` values to 8-bit `sRGB` buffers (`float_buffer=False`) — see `LEARNINGS.md` — and always set `mat.diffuse_color` alongside BSDF color. | Prevents washed-out or double-gamma-darkened skin tones and maintains eyelid-to-skin luminance parity. |
| **Blender 5.3 Slotted Actions** | Assign an `OBJECT` slot on new Blender 5.x `Action`s, push every action onto its own **NLA track**, and reset all `pose.bones` before post-export preview renders. | Required for multi-clip glTF export and clean preview verification. |
| **Poly & Bone Budgets** | **≤ 20,000 tris**, **≤ 32 bones**, embedded power-of-two GPU-compressed full-mipmap KTX2 (`KHR_texture_basisu`, `9–11` mip levels, `256²–1024²`, ETC1S color + UASTC+RDO+Zstd UNORM normal/ORM, `LINEAR_MIPMAP_LINEAR` samplers), `KHR_mesh_quantization` (`INT16` norm `NORMAL`/`TANGENT`, `UINT16` norm `TEXCOORD_0`), automatic watertight opaque backface culling (`doubleSided: false` verified by directed-edge balance & positive volume), and globally-constant rest animation channel stripping via `glb_ktx2_strip.py`. | Cuts Quest 3 / mobile GPU VRAM by **4–6×** (ASTC/ETC2/BC7 via shared `KTX2Loader` + `public/assets/basis/`), eliminates distant texture-cache thrashing, halves rasterized fragments on closed hero dino skins, shrinks vertex buffers ~26%, cuts `AnimationMixer` channel evaluation ~70%, stays locked at `72–90 FPS` in 4-dino Playdate Mode, and imports cleanly in Godot 4 (`GLTFDocumentExtensionTextureKTX`). |

---

## 4. `rex_baby` Armature, Hero Mesh & Socket Contract (`27 Bones`)

- **Shipped Hero Mesh (`blender/scripts/build_rex_baby.py`):** High-to-low Cycles-baked realistic multi-scale theropod sculpt (`17,368` tris, `6` materials, `2.32 MiB` KTX2, zero degenerate/zero-area UV tris, QA **`[PASS]`**) featuring a seamless curved baby neck, recessed Pixar eye sockets, eye-aligned full-hemisphere upper eyelid hoods with `256²` micro-pebbled Lagoon Teal albedo + tangent normal map (`1.864 mm` clearance, `0` clip verts) & swept lash arches, velvety recessed nostrils, articulated smiling lower jaw with smooth glossy recessed coral palate, plump tongue & 4 porcelain baby teeth, 7 curved tapered head feather-plumes, and 9 tapered dorsal ridges. Includes 3D object-space `DISTANCE_TO_EDGE + F1` multi-scale hide (`Scale 165` body / `232` face / sparse `74` dorsal/thigh scutes + oral-cavity bump masking), `1024²` KTX2 (`KHR_texture_basisu`) Lagoon Teal BaseColor (per-scale shimmer, scale-snapped pleated pale-lemon belly scutes & cool marine-teal Cycles AO), `1024²` UASTC+Zstd MikkTSpace Tangent Normal Map, `512²` high-contrast packed **ORM** (`R=AO, G=Roughness, B=Metallic`), `512²` wet-cornea amber-honey eyes (`Coat 0.65`), glTF `KHR_materials_clearcoat` + `KHR_materials_sheen` paired with Three.js biological SSS lighting (`BIOLOGICAL_SKIN_PROFILES.rex_baby`), and **3 lightweight glTF morph targets** (`happy_smile`, `blink_crescent`, `puff_cheeks`) synchronized with all 25 NLA clips.
- **Verified Bone Rotation Signs:** `jaw` `+rotX` (`+18°..+44°`) opens downward (`align_up=(0, 0, -1)`); eye-aligned `eyelid_L/R` `+rotX` (`+80°..+86°` from `-62°` wide-eyed rest) seals 100% cleanly downward with zero upper gap from high standing Quest 3 POV. Distal finger vertices are strictly pinned to `forearm_L/R = 1.0` and the front lower belly is shielded to `hips` to prevent hand-claw detachment or crouch belly pinching.

### Bone Hierarchy (`24` body/face + `3` socket bones = `27` total)
```text
root
└── hips
    ├── spine                  [Belly tickle touch zone]
    │   └── chest
    │       ├── neck           [Additive lookAt]
    │       │   └── head       [Additive lookAt + Head pat touch zone]
    │       │       ├── jaw    [Chin rub touch zone]
    │       │       ├── eye_L / eye_R
    │       │       ├── eyelid_L / eyelid_R
    │       │       ├── socket_mouth   (Fetch Ball carry attachment)
    │       │       └── socket_hat     (Explorer Hat / Golden Crown upright anchor)
    │       ├── socket_neck            (Cozy Scarf / Bow Tie upright anchor)
    │       ├── arm_L → forearm_L
    │       └── arm_R → forearm_R
    ├── tail_01 → tail_02 → tail_03
    ├── thigh_L → shin_L → foot_L
    └── thigh_R → shin_R → foot_R
```

---

## 5. `ptero_mini` Armature, Hero Mesh & Socket Contract (`30 Bones`)

- **Shipped Photorealistic Mesh (`blender/scripts/build_ptero_mini.py`):** High-to-low Cycles-baked winged wildlife sculpt (`18,546` tris, `6` materials, `3.49 MiB` KTX2, zero degenerate/zero-area UV tris, QA **`[PASS]`** with `0` warnings, **`30/30` clips verified 0 wing-arm clipping & `0.0000` drape sync error** via build-time BVHTree raycast assertions) combining a streamlined keeled torso, blade-like cranial crest, razor beak with recessed oral palate/nostrils, anatomical arched 4-toed talons, sculpted carpal wrist knuckles with articulated 2-phalanx 3-fingered hands (pinned `100%` to `wing_forearm_L/R`), and **physically-attached single-sheet `DoubleSide` posterior patagium (`32×14`) + separate arm-locked anterior propatagium (`8×3`) wing membranes** (zero sub-millimeter top/bottom Z-fighting, outstretched in rest pose, with low-angle chordwise `(u, v)` skinning `thigh → hips → wing_upper → wing_hand → wing_tip` + gentle non-inverting Pose-Space Deformation `wing_fold_drape` locked 1:1 to `wing_hand_L/R` fold angles `68°–110°` in both baked NLA curves and live Three.js `DinoActor.update()` so arms/hands stay 100% outside the folded membrane with butter-smooth flicker-free spreads). Includes `1024²` KTX2 (`KHR_texture_basisu`) BaseColor + `1024²` UASTC+Zstd MikkTSpace Tangent Normal Map blending 3D Voronoi reptilian micro-scales (`Scale 195` wing spars/legs / `265` face), directional downy pycnofiber fur micro-relief on torso/neck, and striated bone-keratin ridges on the beak & banded crest; `512²` high-contrast packed **ORM**; `1024²` veined actinofibril patagium wing membranes (`1024²` tangent normal + `512²` ORM); `256²` micro-pebbled dark-olive eyelids/digits/toes (`mat_ptero_dark_scales`, `1.064 mm` clearance, `0` clip verts, `100.0%` upper coverage) & striated smoked-obsidian talons (`mat_ptero_claws`); `512²` wet-cornea golden-amber raptorial eyes (`Coat 0.70`, Azimuthal Equidistant Polar UVs); hue-matched `KHR_materials_clearcoat` + `KHR_materials_sheen` paired with Three.js biological SSS & boosted backlit wing-membrane translucency (`BIOLOGICAL_SKIN_PROFILES.ptero_mini`); and **5 lightweight glTF morph targets** (`wing_fold_drape`, `blink_crescent`, `brow_fierce`, `happy_smile`, `puff_cheeks`).
- **Verified Bone Roll Conventions (`blender/scripts/ptero_animations.py`):**
  - `wing_upper/forearm/hand/tip_L/R` use `align_up=(0, 0, 1)` so `+rotX` = upstroke and `-rotX` = downstroke on **both** wings, while `+rotZ` (L) / `-rotZ` (R) folds wings cleanly backward.
  - `-Y`-facing `jaw` and `eyelid_L/R` use **`align_up=(0, 0, -1)`** so `+rotX` opens the mandible downward and closes the reptilian upper eyelids downward (asserted programmatically via `jaw_open_z < jaw_rest_z - 0.02` during build!).

### Bone Hierarchy (`27` body/wing/face + `3` socket bones = `30` total, `≤ 32` budget)
```text
root
└── hips
    ├── spine                  [Belly touch zone]
    │   └── chest
    │       ├── neck           [Additive lookAt]
    │       │   └── head       [Additive lookAt + Head & Crest grooming zones]
    │       │       ├── jaw    [Chin touch zone]
    │       │       ├── eye_L / eye_R
    │       │       ├── eyelid_L / eyelid_R
    │       │       ├── socket_mouth   (Fish / Ball carry attachment)
    │       │       └── socket_hat     (Wearables upright anchor, 0.56× scale)
    │       ├── socket_neck            (Wearables upright anchor, 0.56× scale)
    │       ├── wing_upper_L → wing_forearm_L → wing_hand_L → wing_tip_L   [Wing grooming + Wall-cling overlay]
    │       └── wing_upper_R → wing_forearm_R → wing_hand_R → wing_tip_R   [Wing grooming + Wall-cling overlay]
    ├── tail_01 → tail_02
    ├── thigh_L → shin_L → foot_L   [Talon carry midpoint for Amber Gem]
    └── thigh_R → shin_R → foot_R   [Talon carry midpoint for Amber Gem]
```

---

## 5b. `trike_baby` Armature, Hero Mesh & Socket Contract (`29 Bones`)

- **Shipped Cozy Semi-Realistic Mesh (`blender/scripts/build_trike_baby.py`):** High-to-low Cycles-baked Sunset Terracotta realistic ceratopsian sculpt (`16,738` tris, `6` materials, `2.44 MiB` KTX2, zero degenerate/zero-area UV tris, QA **`[PASS]`**) featuring a watertight parametric curved scalloped frill dish with 11 distinct golden-ivory epoccipital rim knobs, three striated weathered-ivory keratin horns + cheek hornlets, articulated smiling striated-keratin parrot beak with exploded-AO smooth recessed coral oral cavity & wet grooved tongue, and 12 embedded `256²` striated keratin hoof nails. Includes 3D object-space `DISTANCE_TO_EDGE + F1` multi-scale ceratopsian hide (`Scale 138` body / `212` fine face / scattered `58` dorsal, flank & frill osteoderm rosettes), `1024²` KTX2 (`KHR_texture_basisu`) Sunset Terracotta BaseColor (direct sRGB 8-bit buffer with scale-snapped cinnamon spots, ribbed buttercream belly & warm burnt-sienna Cycles AO), `1024²` UASTC+Zstd MikkTSpace Tangent Normal Map, `512²` high-contrast packed **ORM** (`0.36–0.48` sun-baked scale crowns vs `0.78–0.88` matte crevices, `0.30–0.36` keratin horns/beak), `512²` wet-cornea golden-amber eyes (`Coat 0.65`), strictly concentric eye-aligned upper eyelids (`1.947 mm` clearance, `0` clip verts, `100.0%` upper-hemisphere coverage) with `256²` brow-matched micro-pebbled albedo + tangent normal map, hue-matched `KHR_materials_clearcoat` + `KHR_materials_sheen` paired with Three.js biological SSS lighting (`BIOLOGICAL_SKIN_PROFILES.trike_baby`), and **3 lightweight glTF morph targets** (`happy_smile`, `blink_crescent`, `brow_fierce`) synchronized with all 28 NLA clips.
- **Verified Bone Rotation Signs & Grounding (`blender/scripts/trike_animations.py`):** Horizontal `-Y`-facing axial chain (`hips`..`head`), `jaw`, and eye-aligned `eyelid_L/R` use `align_up=(0, 0, -1)` so `+rotX` bows head, opens jaw, and closes eyelids downward; world-space `hips.location` offsets are transformed into bone-local space via `pb.bone.matrix_local.to_3x3().inverted()`, eliminating all floor dips across `walk`, `run`, `stalk_crouch`, `happy_dance`, and `spar_paw`. Extra species clips (`+3` → `28` total): `spar_paw`, `spar_boop`, and `frill_groom`.

---

## 5c. `brachio_baby` Armature, Hero Mesh & Socket Contract (`31 Bones`)

- **Shipped Realistic-Cute Sauropod Mesh (`blender/scripts/build_brachio_baby.py`):** High-to-low Cycles-baked Sky Periwinkle baby Brachiosaurus sculpt (`19,796` tris, `6` materials, `2.58 MiB` KTX2, zero degenerate/zero-area UV tris, QA **`[PASS]`** with `0` warnings) featuring a gracefully curving 3-segment long neck, high Brachiosaurus nasal arch with moist recessed nostrils & smooth rounded brow dome, 14 dorsal osteoderm ridge pebbles down the neck/spine/tail, organic curved neck & ankle skin folds, deeply nestled orbital eye sockets with smooth temple cradles & lower-set smiling cheek-apples, strictly concentric eye-aligned upper eyelids (`1.968 mm` clearance, `0` clip verts, `100.0%` upper-hemisphere coverage) with `256²` micro-pebbled brow-matched albedo + tangent normal map and cozy Pixar lash arches, smiling snout with smooth glossy recessed coral oral cavity, tongue & 6 tiny herbivore peg-teeth, high-shouldered sloping sauropod torso, wagging tapered tail, and 4 flared elephantine padded feet with 12 arched striated keratin toenails (`256²`). Includes multi-scale 3D object-space Voronoi dermal scales (`Scale 148` body / `215` fine face / sparse `68` dorsal feature tubercles + oral-cavity bump attenuation), `1024²` KTX2 (`KHR_texture_basisu`) BaseColor (per-scale variation, scale-snapped twilight-indigo rosettes, pleated warm-cream ventral scutes & cool indigo Cycles AO), `1024²` UASTC+Zstd MikkTSpace Tangent Normal Map, `512²` high-contrast packed **ORM** (`0.26–0.40` satiny scale crowns vs `0.78–0.88` matte crevices), `512²` Pixar Cozy caramel-chestnut eyes (`Roughness 0.08`, `Coat 0.65`) mapped with Azimuthal Equidistant Polar spherical UVs, glTF `KHR_materials_clearcoat` + `KHR_materials_sheen` (paired at runtime in `DinoActor` with `4×` anisotropy, micro-scale `clearcoatNormalMap`/`clearcoatRoughnessMap` binding, and zero-extra-pass biological SSS terminator wrap + backlit translucent rim lighting), and **3 lightweight glTF morph targets** (`happy_smile`, `blink_crescent`, `puff_cheeks`) synchronized across all 30 NLA clips.
- **Verified Bone Rotation Signs & 3-Segment Neck Rig (`blender/scripts/brachio_animations.py`):** `31`-bone quadruped sauropod armature (`neck_base` → `neck_mid` → `neck` → `head` chain + 4-leg `front_upper/lower/foot_L/R` & `thigh/shin/foot_L/R` + `tail_01..03` + `socket_mouth`/`socket_hat`/`socket_neck`); `-Y`-facing `jaw` and `eyelid_L/R` use `align_up=(0, 0, -1)` so `+rotX` opens jaw and closes eyelids downward. Extra species clips (`+5` → `30` total): `neck_stretch`, `neck_hug`, `ring_catch`, `stomp_dance`, and `table_peek`.

---

## 6. NLA Animation Clip Contracts

### Standard 26 Clips (Required on **ALL** Species — `rex_baby.glb`, `ptero_mini.glb`, `trike_baby.glb`, `brachio_baby.glb`)

| Category | Clip Name | Loop | Description |
| :--- | :--- | :---: | :--- |
| **Core Locomotion & Hatching (5)** | `idle` | Yes | Gentle breathing, subtle tail/wing sway, occasional blink |
| | `walk` | Yes | Ground waddle / quadrupedal knuckle-walk |
| | `run` | Yes | Enthusiastic sprint / bounding chase |
| | `happy_hop` | No | Joyful celebratory hop & tail/wing flourish |
| | `hatch_pop` | No | Emerging from shell, blink, curious head-tilt up |
| **Interactions & Cozy Moods (7)** | `pet_purr` | Yes | Crescent closed eyes, leaning into hand |
| | `tickle_squirm` | Yes | Playful side-to-side giggle wiggle |
| | `eat_chomp` | No | Sniff forward, wide chomp-chomp, satisfied nod |
| | `sneeze_puff` | No | Freeze wide-eyed → inhale → cartoon *ACHOO!* hop back |
| | `stalk_crouch` | Yes | Low cat-like stalking crouch with anticipation wiggle |
| | `pounce` | No | Spring forward into playful pounce landing |
| | `sleep_loop` | Yes | Curled up in Cozy Nest / couch, slow deep breathing |
| **Hopping & Bond Tricks (5)** | `jump_up` | No | Crouch anticipation → spring up onto couch/table |
| | `jump_down` | No | Hop off furniture → soft cushioned landing |
| | `trick_rawr` | No | Puff chest, lean forward, squeaky mini-roar / shriek |
| | `trick_spin` | No | Joyful 360° celebratory spin |
| | `trick_highfive` | No | Balance tall, raise right arm/wing for a high-five |
| **Expressive Emotes (4)** | `curious_tilt` | No | Head tilt left → blink → curious tilt right |
| | `yawn_stretch` | No | Cozy front bow stretch & wide open yawn |
| | `happy_dance` | No | Bouncy foot-tapping wiggle & arm/wing wave |
| | `shy_peek` | No | Shy peek-a-boo duck → joyful pop-out grin |
| **Rare Surprise Emotes (4)** | `wave_hello` | No | Grounded stance with 3 cheerful arm/wing/hoof waves & smile (`1.67 s`) |
| | `silly_wiggle` | No | Goofy hip/tail/shoulder shimmy groove + cheeky pop-up grin (`1.83 s`) |
| | `playful_bow` | No | Wide flourish into deep puppy/hawk play-bow + wagging tail (`1.75 s`) |
| | `tail_chase` | No | Glances back at tail → level 360° circle chase (`root` `+Y`) → dizzy blink (`1.92 s`) |
| **Playdate Band Jam (1)** | `band_jam` | Yes | Seamless 24f (`1.00 s`, 120 BPM) species-tailored instrument groove (Rex bongo drumming, Trike snout-boop tambourine, Brachio long-neck chime sway, Ptero pan-flute hover-dance) |
| **Playdate Joy Pack (7)** | `buddy_boop` | No | Warm 44f (`1.83 s`) snout-boop & blissful crescent-eye cheek nuzzle + joyful recoil hop (`BUDDY_GREET`) |
| | `buddy_cheer` | Yes | Seamless 28f (`1.17 s`) upbeat cheerleader bounce/prance with happy grin (`BUDDY_CHEER` & pass-anticipation) |
| | `parade_march` | Yes | Seamless 24f (`1.00 s`) bouncy high-step conga prance / Ptero banking sky-parade wave-glide (`BUDDY_PARADE`) |
| | `photo_pose` | No | Signature 48f (`2.00 s`) "Say Cheese!" pose + crisp single-eye cheeky wink (`eyelid_L`, `BUDDY_GATHER_POSE`) |
| | `startle_giggle` | No | Comical 44f (`1.83 s`) 3-beat startle hop-back → curious peek → relieved crescent-eye belly-giggle (Spicy Pepper Sneeze Chain) |
| | `cuddle_nuzzle` | Yes | Seamless 36f (`1.50 s`, `0.67 Hz`) warm side-leaning cheek-to-shoulder cuddle purr (`BUDDY_CUDDLE_JOIN`) |
| | `pass_toss` | No | Snappy 30f (`1.25 s`) wind-up → species ball launch at `0.42 s` (snout-bat / horn-scoop / dome-arc / beak-lob) → proud watch-it-fly (`BUDDY_PASS`) |
| **Living Room Toybox (1)** | `tower_bash` | No | Species-unique 44f (`1.83 s`, impact peak at `f22`) wooden block tower bash (Rex side-coil snout/tail whip, Trike hoof-paw horn-boop charge, Brachio 3-segment neck sweep, Ptero wing-gust & beak-poke) + joyful victory hop (`blocks_cheeky_topple`) |

### Extra Flight, Falconry & Aerial Stunt Clips (`+10` on `ptero_mini.glb` → `44` Clips Total)

| Clip Name | Loop | Description |
| :--- | :---: | :--- |
| `fly_flap` | Yes | Full rhythmic 4-segment cambered pterosaur wingbeat cycle |
| `fly_glide` | Yes | Outstretched soaring glide with subtle wingtip feathering (used in cruise & Thermal Updrafts) |
| `takeoff` | No | Crouch-vault launch spreading wings wide into climb |
| `land` | No | Upward wing-flare air-brake pitching feet/talons forward onto palm, perch, or floor |
| `hand_perch` | Yes | Alert folded-wing avian perch with gentle balance sway (also used on High Roosts & Wall Clings) |
| `sky_boop_hover` | Yes | Joyful 36f (`1.50 s`) airborne beak-boop hover with wing-heart flourish & crescent-eye duet trill (`BUDDY_SKY_BOOP`) |
| `fish_dive_stoop` | Yes | Seamless 24f (`1.00 s`) peregrine-falcon swept-back delta stoop dive with fierce focus (`brow_fierce`) & subtle wind buffet |
| `fish_lunge_snap` | No | Crisp 20f (`0.83 s`) wide-beak strike lunge → beak clamp & hawk air-brake wing flare → power pull-out downstroke |
| `fish_gulp_soar` | No | Joyful 36f (`1.50 s`) mid-air fish-tail hold → skyward raptor toss-gulp (`puff_cheeks` + `blink_crescent`) → beaming wing surge settling seamlessly into `fly_glide` |
| `talon_snatch` | No | Osprey 20f (`0.83 s`) air-brake flare throwing talons forward (`foot_L`/`foot_R`) to skim-snatch Amber Gems before a power-climb pull-out (`TREASURE_SWOOP`) |

### Extra Triceratops Clips (`+3` on `trike_baby.glb` → `37` Clips Total)

| Clip Name | Loop | Description |
| :--- | :---: | :--- |
| `spar_paw` | Yes | Lowers scalloped frill and scrapes front right foot twice before charging |
| `spar_boop` | No | Playful forward head-boop / melon nudge with bouncy comic recoil hop |
| `frill_groom` | Yes | Closed eyes, blissful head-lean into frill & horn-base scratching |

### Extra Baby T-Rex Clips (`+2` on `rex_baby.glb` → `35` Clips Total)

| Clip Name | Loop | Description |
| :--- | :---: | :--- |
| `tug_pull` | Yes | Grounded braced terrier tug-of-war pull & side-to-side head-shake (`0.75 Hz`, clamped jaw, flailing stubby arms, `brow_fierce`) |
| `tug_tumble` | No | Hilarious slack-rope backward butt-plop tumble, kicking feet, surprised double-blink, spring back up & proud victory hop (`48f` / `2.00 s`) |

### Extra Brachiosaurus Clips (`+5` on `brachio_baby.glb` → `38` Clips Total)

| Clip Name | Loop | Description |
| :--- | :---: | :--- |
| `neck_stretch` | No | Graceful high upward 3-segment neck stretch with eager chomp for treetop leaves & high bubbles |
| `neck_hug` | Yes | Warm leaning curved-neck hug with crescent closed eyes and cozy baritone purr-sway |
| `ring_catch` | No | Alert chin-dip & proud upright neck-lift catching a tossed pastel Flower Ring onto its neck |
| `stomp_dance` | No | Playful alternating chubby-foot stomps sending pastel starlight ripple rings across the floor |
| `table_peek` | Yes | Cranes long neck gracefully forward & over a scanned table/couch edge with a cheerful peek-wave |

---

## 7. Companion Props & Wearables (`.glb` Inventory)

All supporting props are built via reproducible Blender scripts and kept ultra-light (`< 190 KB` each):

- **`egg_and_nest.glb`** (`build_egg_and_nest.py`, concept sheet `assets/concept/cozy_nest_concept.png`): Cycles-baked `1024²` KTX2 PBR woven walnut-twig basket + sculpted velvet moss pads + radial leaf inner bedding + `512²` calcium-pored speckled egg (`egg_top`, `egg_bottom`, `egg_cracks`, `nest_moss_ring`, `13,984` tris, `4` prims, `1.59 MiB` KTX2 + `TANGENT`s).
- **`nest_upgrades.glb`** (`build_nest_upgrades.py` — **22 sculpted Lv 2–8 Sanctuary nodes**, `6,670` tris, `1.86 MiB` KTX2 + `TANGENT`s): `nest_fern_frond`, `nest_fiddlehead` (Lv 2), `nest_pebble`, `nest_ammonite` (Lv 3), `nest_blossom_coral`, `nest_blossom_butter` (Lv 4), `nest_amber_cluster` (Lv 5), `nest_mushroom_teal`, `nest_mushroom_violet` (Lv 6 Musical Toadstools), `nest_pond_basin`, `nest_lily_pad` (Lv 7 Wishing Pond + zero-transmission caustic water shader), `nest_vine_arch`, `nest_lantern` (Lv 8 Vine Arch + gossamer aurora ribbon shader), `nest_heart_stone`, `nest_starlight_prism`, `nest_stamp_tablet`, plus `nest_keepsake_nook` & 5 sculpted charms (`keepsake_ammonite`, `keepsake_shell`, `keepsake_acorn`, `keepsake_lantern`, `keepsake_quartz`).
- **`toys.glb`** (`build_toys.py` — **Cycles-baked `1024²` KTX2 PBR, `2.91 MiB`, `24,381` tris, `10` mats, `TANGENT`s, 13 interactive toy nodes + 10 sculpted bite-stage treat props + 10 sculpted world/winter props**):
  - `toy_berry` (+ `toy_berry_bite_1`, `toy_berry_bite_2`) — Sculpted Prehistoric Berry with arched 5-sepal calyx & stem, plus scalloped pink-flesh half-eaten & leafy-crown bite stages
  - `toy_biscuit` (+ `toy_biscuit_bite_1`, `toy_biscuit_bite_2`) — Beveled Porous Dino-Biscuit with embossed paw print, plus curved cartoon bite-arc & final bone-stub stages
  - `toy_pepper` (+ `toy_pepper_bite_1`) — Smooth Curved Tapered Spicy Volcano Pepper + tip-bitten fiery orange core & glowing seeds stage (sneeze comedy treat)
  - `toy_fish` (+ `toy_fish_bite_1`) — Lofted Iridescent Scaled Coastal Fish with fanned fins + coral-salmon fillet tail-half bite/mid-air-swallow stage
  - `toy_amber` — Beveled Faceted Prehistoric Amber Gem (Pterodactyl talon scavenger treasure)
  - `toy_fern` (+ `toy_fern_bite_1`, `toy_fern_bite_2`) — Arched Sculpted Prehistoric Fern Frond + half-munched 3-pair & bare-stem-with-1-leaflet stages
  - `toy_melon` — Ribbed Hand-Striped Prehistoric Melon with curly stem (Triceratops Melon Bowling ball)
  - `toy_leaf_branch` (+ `toy_leaf_branch_bite_1`, `toy_leaf_branch_bite_2`) — Woody Forked Treetop Leaf-Branch with pink bud + half-stripped & bare-twig-with-1-leaf stages
  - `toy_flower_ring` — Braided Leafy Vine Ring with 6 cupped pastel blossoms (Brachiosaurus Long-Neck Ring-Toss & stacked neck rings)
  - `toy_ball` — Sculpted Soft Fetch Ball with polar stars & runtime-animatable `mat_ball_teal`/`mat_ball_gold` (**Musical Rainbow Fetch Ball** at Lv 7!)
  - `toy_firefly` — Prehistoric Firefly with separate `firefly_body`, `firefly_wing_L`, `firefly_wing_R` for independent wing flutter
  - `toy_snowball` — Organic Hand-Packed Winter Snowball *(Winter Season + Trike horn-kebab)*
  - `toy_xylophone` — Carved Oak & Felt **Floor Mini-Xylophone** (`xylo_frame` + individually animatable `xylo_bar_0..5` with integrated bar dome caps so bounced bars never clip static pins, Lv 8 unlock!)
  - `toy_tug_rope` (+ `toy_tug_knot`) — Braided 3-strand coral/hemp/teal prehistoric vine **Dino Tug-of-War Rope** with golden twine collars, chunky woven monkey-fist knots & thickened emerald leaf tassels (plus single-end `toy_tug_knot` caps mounted onto the live flexing 14-segment catenary cord during `rex_baby` Tug-of-War!)
  - **10 Sculpted Runtime Props:** `toy_bowling_pin` (carved wooden totem pin for Triceratops Melon Bowling), `gift_star_pebble` / `gift_meadow_blossom` / `gift_sky_feather` / `gift_cloud_blossom` (4 species-specific Lv 7+ Welcome-Home Gifts), `snowman_stage_1..3` (3-stage sculpted Mini AR Snowman cutting 10 → 3 draw calls), `prop_snout_snow` (Rex snout snow puff), and `prop_neck_snow_ring` (Brachio bumpy snow collar)
- **`band_instruments.glb`** (`build_band_instruments.py` — **lazy-loaded on first Dino Band Jam, Cycles-baked `1024²` KTX2 PBR unified atlas w/ per-pixel metallic ORM, `0.91 MiB`, `3,312` tris, `1` mat, `4` prims, `TANGENT`s, `doubleSided: false`**):
  - `inst_rex_bongo` — Grounded twin carved-oak Jungle Bongos with teal belly bands, brass hoops & raised amber paw dots (`rex_baby`)
  - `inst_trike_tambourine` — Grounded carved-oak Tripod Stand holding a `+34°` tilted Amber-Jingle Dino Tambourine angled toward Trike's snout (`trike_baby`)
  - `inst_brachio_chimes` — Tall grounded Golden Bamboo Chime Tree (`~0.45 m`) with emerald leaves, amber finials & 5 graduated chimes (`brachio_baby`)
  - `inst_ptero_panflute` — Compact 6-pipe Golden Bamboo Pan-Flute with terracotta straps & amber clasp mounted beneath hovering Ptero's beak (`ptero_mini`)
- **`toy_basket.glb`** (`build_toy_basket.py` — **Portable Living Room + AR Woven Toy Basket & 4 Toys, Cycles-baked `1024²` KTX2 PBR unified atlas w/ per-pixel metallic ORM, `1.18 MiB`, `8,342` tris, `1` mat, `9` nodes/prims, `TANGENT`s, `doubleSided: false`**, QA `[PASS]` with 0 warnings):
  - `toy_basket_shell` — Watertight woven wicker basket with quilted cream cloth liner, twin braided side arch handles & decorative teal belly stripe
  - `toy_squeaky_duck` — Glossy buttercup-yellow rubber duck with coral-orange smile bill, glossy eyed glints & folded teardrop wings
  - `toy_jack_box_base`, `toy_jack_crank`, `toy_jack_box_lid`, `toy_jack_puppet` — Articulated 4-part Musical Jack-in-the-Box (teal-and-gold painted wooden cube, side-pivoted brass crank, rear-hinged coral lid swinging `-112°`, coiled brass spring & smiling sun-jester puppet with jingle bells)
  - `toy_keepy_balloon`, `toy_balloon_weight` — Coral-pink embossed golden-star teardrop balloon + grounded metallic brass star anchor weight (linked in Three.js by a zero-GC 1-draw-call flexing satin ribbon)
  - `toy_cuddle_plush` — Knitted periwinkle mini plushie with cream belly patch, stitched coral heart & glossy button eyes
- **`wearables.glb`** (`build_wearables.py` — **Cycles-baked `1024²` KTX2 PBR unified atlas w/ per-pixel metallic ORM, `1.52 MiB`, `16,848` tris, `1` mat, `12` prims, `TANGENT`s, `doubleSided: false`** across 3 slots: `hat`, `neck`, `face`):
  - `wearable_santa_hat` (`socket_hat`, Lv 1 — *Winter Season*, smooth Bishop-frame velvet cone + fluffy fur cuff/pom-pom, species-tailored seating & tilt)
  - `wearable_santa_cloak` (`socket_neck`, Lv 1 — *Winter Season*, plush crimson velvet cloak with fluffy white fur collar & hem trim, black-and-gold Santa belt buckle & golden sleigh bell; narrowed between wings on `ptero_mini` & pitched over `brachio_baby`'s horizontal back)
  - `wearable_santa_cloak_trike` (`socket_neck` variant for `trike_baby`, Lv 1 — *Winter Season*, custom quadruped Santa Saddle-Cloak with front fur chest collar + gold sleigh bell below the frill and fur-trimmed velvet saddle-blanket & Santa belt draped over Trike's back)
  - `wearable_santa_beard` (`jaw` upright anchor, Lv 1 — *Winter Season*, pillowy snow-white Santa beard + jaunty curled mustache & cheek whiskers synced to lower-jaw animation across all 4 species)
  - `wearable_cozy_scarf` (`socket_neck`, Lv 2 — ribbed diagonal-knit torus + draped fringed chest tails)
  - `wearable_explorer_hat` (`socket_hat`, Lv 3 — pinched canvas safari crown + curved brim + leather band & brass buckle)
  - `wearable_bow_tie` (`socket_neck`, Lv 4 — pleated crimson satin butterfly wings + gold knot & neck ribbon)
  - `wearable_golden_crown` (`socket_hat`, Lv 5 — continuous scalloped metallic gold diadem + faceted ruby/teal gems)
  - `wearable_star_shades` (`face` anchor on `head`, Lv 6 — hollow extruded 5-point gold star frames + glossy teal star lenses)
  - `wearable_superhero_cape` (`socket_neck`, Lv 7 — continuous pleated crimson cloth sheet + gold hem trim & flush 5-point hero star)
  - `wearable_wizard_hat` (`socket_hat`, Lv 8 — smooth Bishop-frame midnight-indigo cone + wavy brim + sculpted crescent moon & 5-point stars)
  - `wearable_aviator_goggles` (`face` anchor on `head`, Lv 8 — lathed riveted antique-brass cups + domed cyan lenses & buckled leather strap)
- **`species_costumes.glb`** (`build_species_costumes.py` — **Cycles-baked `1024²` KTX2 PBR unified atlas w/ per-pixel metallic ORM, `1.67 MiB`, `17,476` tris, `1` mat, `12` prims, `TANGENT`s, `doubleSided: false`**, all unlocked immediately at Lv 1 year-round and fit-verified via `blender/scripts/verify_species_costumes_fit.py`):
  - **Baby T-Rex — Rescue Rex:** `wearable_rescue_helmet` (`hat`, fire-chief helmet w/ yellow rim & brass dino-paw shield), `wearable_rescue_collar` (`neck`, double-striped crimson rescue coat capelet w/ brass clasps), `wearable_rescue_visor` (`face`, curved yellow-and-cream open rescue visor goggles)
  - **Mini Pterodactyl — Sky-Mail Courier:** `wearable_courier_cap` (`hat`, vintage slate-blue winged postman kepi perched ahead of crest), `wearable_courier_satchel` (`neck`, chestnut-leather chest satchel & rolled parchment scroll clearing folded wings), `wearable_courier_specs` (`face`, antique-brass round navigator specs w/ flip-down loupe)
  - **Baby Triceratops — Sheriff Bumpy:** `wearable_sheriff_hat` (`hat`, curled-brim caramel cowboy hat & gold star nested between brow horns & frill), `wearable_sheriff_bandana` (`neck`, indigo paisley chest bandana + tooled-leather quadruped back saddle w/ gold stars), `wearable_sheriff_mask` (`face`, turquoise-studded leather ranger domino mask above nose horn)
  - **Baby Brachiosaurus — Stargazer Cloud:** `wearable_stargazer_beret` (`hat`, tilted midnight velvet beret w/ golden crescent, stars & GPU-swaying tassel), `wearable_stargazer_collar` (`neck`, pleated indigo & buttercream ruffle collar w/ Saturn planet charm at neck base), `wearable_stargazer_specs` (`face`, slim golden round stargazer specs w/ corner star accents)

*(Note: Floating Sky Hoops, Thermal Updraft wind rings, 16 Instanced Fresnel Soap Bubbles, Stomp Dance floor ripples, and melting floor Frost Patches are built as zero-GC procedural Three.js pools in `src/render/toys/toyManager.ts`, `src/render/toys/bubbleRenderer.ts`, and `src/render/toys/snowballRenderer.ts`.)*

---

## 8. Pre-Commit `.glb` Validation Checklist & Studio QA Workflow

For creating or upgrading any dinosaur model, prop, wearable, or animation, follow the **7-Stage Studio Pipeline** in [`.agents/skills/studio-3d-asset-workflow/SKILL.md`](../.agents/skills/studio-3d-asset-workflow/SKILL.md) and run both layers of the automated QA pipeline:

1. **Layer 1 — Fast CI / Vitest 60 FPS Runtime Animation & Crossfade Suite (`pnpm test`, `< 0.6 s`):**
   - [`tests/guardrails/animationQuality.test.ts`](../tests/guardrails/animationQuality.test.ts) automatically tests **every species in `ALL_SPECIES_IDS`** (`113+` clips) in real Three.js `AnimationMixer` at 60 FPS with active procedural overlays (`*AnimQuat` restore/capture), verifying consistent bone-track coverage, finite smooth morph tracks (`≤ 0.35/frame`), zero single-frame bone snaps (`< 25°/frame`, `< 4 cm/frame`), clean loop seams (`< 18°`), continuous `SmoothClipBlender` crossfades (including rapid mid-blend interruptions and `360°` spin unwinds with `sum(weights) === 1.0`), and **exact 60 FPS Linear Blend Skinning floor-contact bounds** (`minY ≥ -2.5 mm` on all non-airborne clips and `≥ -9.0 mm` during mid-blend crossfades, guaranteed in Blender by `blender/scripts/anim_ground_lock.py`).
   - [`tests/guardrails/assetContracts.test.ts`](../tests/guardrails/assetContracts.test.ts) locks `.glb` budgets, sockets, KTX2/TANGENT contracts, `DinoActor` static invariants, and flush `living_room.glb` / `roomWorld.ts` rug thickness (`≤ 3.0 mm` above `floorY = 0`).
2. **Layer 2 — Headless Blender 5.3 Studio QA & Visual Contact-Sheet Harness (`pnpm run assets:qa` / `pnpm run assets:qa:all`):**

```bash
# Single species with full Cycles visual contact sheets + socket prop fits:
pnpm run assets:qa -- public/assets/models/<species_id>.glb \
  --wearables public/assets/models/wearables.glb \
  --toys public/assets/models/toys.glb

# Fast quantitative-only QA sweep across all 4 playable species (~11 s):
pnpm run assets:qa:all
```

This generates `qa_report.json` (geometry/UV/weight hygiene, eyelid clearance, flyer BVH arm-through-membrane penetration audit across all clips, per-clip local-bone angular velocity & loop seams, **half-frame evaluated-mesh floor-penetration audit across all non-airborne clips with `-3.0 mm` hard failure**, and solid-material `doubleSided` audit) plus `turnaround_sheet.png`, `topology_uv_sheet.png`, `pose_stress_sheet.png`, and `anim_filmstrip_*.png` into `blender/work/qa_<species_id>/`.

3. **Layer 3 — Animation Review Studio (`pnpm run anim:review` + `?animReview=<species>:<clip>`):**

```bash
# Full clean overwrite of all 4 species (dual 3/4 + Side MP4s, dual-row filmstrips, manifest.json & index.html):
pnpm run anim:review

# Fast incremental rebuild (skips unchanged clips via per-clip .glb SHA-256 hashes, saves Before/After in .prev/):
pnpm run anim:review:changed

# Targeted iteration on specific species/clips (with Before/After diff preserved):
pnpm run anim:review:clip -- --species rex_baby --clips photo_pose,buddy_boop --keep-prev
```

Outputs live in the gitignored `animation-review/` directory (`animation-review/<species_id>/<clip>.mp4`, `<clip>_strip.png`, `manifest.json`, and an offline-ready `index.html` dashboard with cross-species synchronized comparison, QA badges, frame stepping, Before/After diffs, local review notes with "Copy Agent Brief", and 1-click **"Inspect in 3D"** links into `/?animReview=<species>:<clip>`).

Before committing any updated model in `public/assets/models/`:
- [ ] QA harness reports zero hard failures (`status: PASS` or understood `WARN`) and all generated visual sheets have been inspected.
- [ ] Feet/talons sit flush at `Y = 0.0` (zero floating gap, zero sunken toes).
- [ ] Real-world neutral dimensions match `SPECIES_REGISTRY` (`~0.40 m` for `rex_baby`, `~0.285 m` perched / `0.687 m` span for `ptero_mini`, `~0.34–0.36 m` for `trike_baby`, `~0.465 m` for `brachio_baby`).
- [ ] Model faces `+Z` in glTF (`-Y` in Blender; `lookAt` faces player cleanly).
- [ ] Mandatory runtime bones (`head`, `neck`, `jaw`, `spine`; plus `wing_upper/forearm_L/R` & `foot_L/R` for flyers) and all 3 sockets (`socket_mouth`, `socket_hat`, `socket_neck`) exist, with `≤ 4` bone influences/vertex.
- [ ] All **33 required standard NLA clips** (incl. `band_jam` & the 7-clip Playdate Joy Pack, plus species specials incl. `sky_boop_hover`) are present, `jaw`/`eyelid` rotation signs verified via script assertion + `pose_stress_sheet.png`, and live-tested in Desktop Preview.
- [ ] Poly count `≤ 20,000` tris and bone count `≤ 32`.

---

## 9. Optional Mesh Upgrade / External Sculpt Drop-In Path

If swapping in an external manual sculpt or Image-to-3D mesh (Tripo / Meshy / Rodin / Hunyuan3D) in the future:
1. Retopologize/decimate to `10,000–18,000` tris with clean deformation loops around jaw, eyes, hips, and wings/limbs.
2. Bake BaseColor + ORM/Roughness + optional Normal into `1024²–2048²` textures; keep glossy eyeballs and hollow eyelids separate.
3. Align feet to `Z = 0`, forward to `-Y`, bind to the **exact locked Armature** in `rex_animations.py` or `ptero_animations.py`, and re-export via the standard Blender script — **zero TypeScript changes required**.

---

## 9b. Realistic Multi-Scale Skin & Biological Lighting Tier (Active on All 4 Species)

All four playable dinosaurs (`rex_baby`, `ptero_mini`, `trike_baby`, `brachio_baby`) — and any newly authored 5th+ species — use the **Realistic Multi-Scale Hide & Biological PBR Lighting** tier while staying within `≤ 4.0 MiB` (`2.32–3.26 MiB` with `1024²` GPU-compressed `KHR_texture_basisu` KTX2, `4–6×` less Quest 3 VRAM) and `72–90 FPS` on Meta Quest 3 stereo:

- **Reusable Skill & Recipes:** Follow [`.agents/skills/realistic-dino-skin-lighting/SKILL.md`](../.agents/skills/realistic-dino-skin-lighting/SKILL.md) (4 species presets + Blender 5.3 multi-scale hide/eyelid/keratin/membrane bake recipes + Three.js `r187` shader tuning).
- **Config-Driven Three.js Activation (`src/render/dino/speciesRenderProfiles.ts` + `src/render/dino/dinoActor.ts` + `src/render/scene/gltfLoaders.ts`):** Shared `KTX2Loader` (`public/assets/basis/basis_transcoder.{js,wasm}`, precached in `public/sw.js`) transcodes BasisU textures directly into hardware ASTC/ETC2/BC7 VRAM; register a profile entry in `BIOLOGICAL_SKIN_PROFILES` (`bodyMaterials`, `eyelidMaterials`, optional `membraneMaterials` for boosted backlit wing translucency, `sssTint`, `rimTint`, clearcoat normal/roughness binding, and SSS wrap/rim weights) — zero GLSL duplication required.
- **Blender 5.3 Contract:** Bake 3D object-space `DISTANCE_TO_EDGE + F1` plump multi-scale hide + 3-channel mask (`crown`, `groove`, `cell_rand`) + oral-cavity/keratin bump masking at `1024²` (`512²` ORM/eyes), add tileable `256²` micro-pebbled normal-mapped eyelids and `256²` striated keratin nails/horns/claws, triangulate any `>4`-sided n-gons in Edit Mode before export so `export_tangents=True` embeds precomputed MikkTSpace `TANGENT`s cleanly on every hero primitive, export KTX2 (`export_image_add_compressed_images=True, export_compressed_images_type="KTX2", export_use_ktx_compression=True, export_ktx_zstd_level=15, export_image_quality=92`) followed by `strip_ktx2_fallback_images()` (`blender/scripts/glb_ktx2_strip.py`) with hue-matched `KHR_materials_clearcoat` + `KHR_materials_sheen` (and **never** `KHR_materials_transmission`), keep nostril interiors velvety matte (`Roughness ~0.62–0.68`), keep `bake.margin <= floor(tex_size * island_margin * 0.7)` (`12 px` at `1024²`), and use `_configure_studio_render_engine()` (auto Cycles CPU + OIDN fallback when Metal is unavailable) for crash-free headless previews. All static prop packs (`egg_and_nest.glb`, `nest_upgrades.glb`, `toys.glb`, and `wearables.glb`) now share `blender/scripts/nest_bake_utils.py` (`bake_shared_pbr_atlas(..., bake_metallic=True, double_sided=False)` + `export_ktx2_glb`) to bake `1024²` KTX2 albedo/normal + `512²` ORM/emission atlases with precomputed `TANGENT`s and zero PNG fallbacks.

---

## 10. Adding a New Dinosaur Species (New-Session Playbook)

> **Interactive Design Interview Skill:** Use [`.agents/skills/new-dino-species/SKILL.md`](../.agents/skills/new-dino-species/SKILL.md) to run a guided 7-round design interview with visual proposal sheets (`image-generator`), lock proportions/gimmicks/wearables/Lv 1–8 unlocks, and drive full implementation + documentation end to end!

Follow this proven checklist (used to ship `ptero_mini` and `trike_baby`) when adding a 4th+ species (e.g., Baby Stegosaurus `stego_baby`, Baby Brachiosaurus `brachio_baby`, Baby Ankylosaurus `anky_baby`):

### Step 1 — Concept & Style Alignment
1. Create a feature branch (`feat/species-<species_id>`).
2. Generate a palette variant sheet (`assets/concept/<species_id>_variants.png`) and orthographic turnaround (`assets/concept/<species_id>_turnaround.png`).

### Step 2 — Blender Sculpt, Rig & NLA Clips
1. Create `blender/scripts/build_<species_id>.py` exporting `public/assets/models/<species_id>.glb` (using Voxel Remesh + Laplacian Smooth + `numpy` `srgb_to_linear` PBR textures + rest & mid-action EEVEE verification renders).
2. **Choose Rigging Path:**
   - **Bipedal species:** Reuse `blender/scripts/rex_animations.py` (`27` bones, `21` clips) or offset bone positions cleanly.
   - **Quadruped or Flying species:** Create `blender/scripts/<species_id>_animations.py` (`≤ 32` bones) that **MUST** include `head`, `neck`, `jaw`, `spine`, `socket_mouth`, `socket_hat`, `socket_neck`, and all **21 `REQUIRED_CLIPS`** (plus the **5 flight/perch clips** if `locomotionMode === 'flying'`). Remember `align_up=(0, 0, -1)` on `-Y`-facing `jaw`/`eyelid_L/R` bones!
3. Add `"assets:<species_id>"` to `package.json` and include it in `"assets:all"`.

### Step 3 — TypeScript Multi-Species Wiring
1. **`src/core/domain/species.ts`:** Add `<species_id>` to `SpeciesId`, `ALL_SPECIES_IDS`, and `SPECIES_REGISTRY` (scale curve, speeds, locomotion mode, `voicePitchMultiplier`, `eggTintHex`).
2. **`src/render/dino/speciesRenderProfiles.ts` & `src/render/dino/dinoActor.ts`:** Add the species render profile (biological SSS, sockets, colliders, halos, custom touch/groom zones) and any wearable scale factor or procedural bone overlays (`reloadSpecies()` already handles atomic loading and socket re-mounting automatically!).
3. **`src/ui/entryScreen.ts`, `src/ui/playroomHud.ts`, `src/render/xrUi/quickRing3D.ts`:** Add any species swatch/emoji or species-tailored Quick Ring icons.
4. **`tests/unit/domain/petCore.test.ts`:** Add unit tests covering the new species registry entry, scale curve, save/load round-trip, and any unique behaviors.
5. **Docs (Mandatory Part of Done):** Update [`docs/HOW_TO_PLAY.md`](./HOW_TO_PLAY.md), [`docs/SPECIES.md`](./SPECIES.md), [`docs/INTERACTIONS.md`](./INTERACTIONS.md), [`docs/CONTROLS.md`](./CONTROLS.md), [`docs/ASSET_PIPELINE.md`](./ASSET_PIPELINE.md), [`docs/ROADMAP.md`](./ROADMAP.md), [`AGENTS.md`](../AGENTS.md), and [`README.md`](../README.md), run `pnpm run assets:qa` + `pnpm run check` (which verifies `.glb` contracts & doc freshness automatically!), and visually verify in Desktop Preview + Quest 3 / Android Tablet AR.

---

## Related Docs
- [LEARNINGS.md](./LEARNINGS.md) — Critical Blender 5.3 KTX2, Metal-safe QA, color-space, and runtime animation guardrails
- [SPECIES.md](./SPECIES.md) · [ARCHITECTURE.md](./ARCHITECTURE.md)
