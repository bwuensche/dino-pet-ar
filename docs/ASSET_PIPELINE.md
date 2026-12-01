# AR Dino Pet — 3D Asset & Blender Pipeline

> **Strategy:** Hybrid Two-Stage Pipeline
> 1. Lock character look via generated concept art (`assets/concept/`).
> 2. Build a **clean stylized v0.1 rigged `.glb`** using reproducible Blender Python (`bpy`) scripts so Quest 3 AR development starts immediately with real animations.
> 3. Upgrade the mesh to full Pixar sculptural polish via **Image-to-3D** (e.g., Tripo / Meshy / Rodin / Hunyuan3D) or **Blender sculpting**, transferring weights onto the **exact same Armature, Socket, and Animation contract** for a zero-code drop-in swap!

---

## 1. Local Environment & Headless Blender CLI

Blender is installed locally at `/Applications/Blender.app`. All automated build/export scripts run headlessly via:

```bash
/Applications/Blender.app/Contents/MacOS/Blender --background --python blender/scripts/<script>.py
```

This guarantees:
- Reproducible asset builds tracked in Git.
- Zero manual "forgot to check Apply Modifiers / Y-Up" export mistakes.
- Identical export settings across v0.1 procedural models and future hero sculpted/Image-to-3D upgrades.

---

## 2. Stage 1 — Concept Art Workflow (`assets/concept/`)

1. **Color & Vibe Exploration Sheet (`rex_baby_variants.png`):**
   - Generate 3 Pixar/Nintendo-cute Baby T-Rex variants side-by-side (**Moss & Cream**, **Sunset Coral**, **Lagoon Teal**) on a clean neutral studio backdrop.
   - Review with the user to pick a winner (or blend traits like Moss body + Sunset freckles).
2. **Orthographic Turnaround Sheet (`rex_baby_turnaround.png`):**
   - Once the look is locked, generate a clean **Front / Side / Back / 3/4 turnaround** in neutral A-pose / standing pose with even flat studio lighting (no harsh shadows, no props).
   - Serves simultaneously as:
     - Reference backdrops in Blender for proportions & silhouette validation.
     - Clean input image if generating a hero mesh via an Image-to-3D tool.

---

## 3. Strict glTF 2.0 Export Contract (Three.js + Godot 4 Compatible)

**Every** character `.glb` exported to `public/assets/models/` MUST conform to this contract so both Three.js WebXR and a future Godot 4 OpenXR port consume it with zero code changes:

| Rule | Standard | Why It Matters |
| :--- | :--- | :--- |
| **Units & Scale** | `1 unit = 1 meter`. Base neutral idle height of `rex_baby` = **`0.40 m`** (40 cm). | Real-world Quest 3 AR scale; runtime scales `0.80×` (32 cm hatchling) → `1.125×` (45 cm Lv 5). |
| **Origin / Pivot** | Origin `(0, 0, 0)` directly **between the feet on the floor plane** (`Y = 0` in glTF / `Z = 0` in Blender). | Guarantees grounded placement on Quest 3 floor/couch planes with zero floating or sinking. |
| **Forward Direction** | Model faces **`-Y` in Blender → `+Z` in exported glTF** (standard glTF exporter `+Y Up`). | Matches Three.js `Object3D.lookAt()` out of the box. *(Note: in a future Godot port, rotate root node `180°` around Y or use `look_at(..., use_model_front=true)`.)* |
| **Transforms** | All object Location/Rotation/Scale **applied** (`Scale = 1, 1, 1`) before export. | Prevents broken skinning, inverted normals, or exploded attachments. |
| **Materials** | Standard **Principled BSDF** (glTF PBR Metallic-Roughness). No Blender-only procedural shader nodes left unbaked! | Procedural Blender nodes do **not** export to `.glb` — bake to textures or use clean vertex colors / image textures. |
| **Textures** | Embedded PNG/WebP inside `.glb`, max `1024×1024` (v0.1) or `2048×2048` (hero). | Fast WebXR load time and low VRAM on Quest 3. |
| **Poly Budget** | v0.1 stylized mesh: `3,000–8,000 tris`. Hero upgrade: `≤ 20,000 tris`. | Keeps Quest 3 stereo passthrough locked at 72–90 FPS. |

---

## 4. `rex_baby` Armature & Socket Contract

### Bone Hierarchy (`24 bones` — clean, expressive, mobile-friendly)
```text
root
└── hips
    ├── spine
    │   └── chest
    │       ├── neck
    │       │   └── head
    │       │       ├── jaw
    │       │       ├── eye_L
    │       │       ├── eye_R
    │       │       ├── eyelid_L
    │       │       ├── eyelid_R
    │       │       ├── socket_mouth   (attachment bone/empty inside open mouth)
    │       │       └── socket_hat     (attachment bone/empty on crown of head)
    │       ├── socket_neck            (attachment bone/empty around collar for scarf/bow tie)
    │       ├── arm_L
    │       │   └── forearm_L
    │       └── arm_R
    │           └── forearm_R
    ├── tail_01
    │   └── tail_02
    │       └── tail_03
    ├── thigh_L
    │   └── shin_L
    │       └── foot_L
    └── thigh_R
        └── shin_R
            └── foot_R
```

### Runtime Touch Zones (Bound to Bones)
Runtime petting/tickling uses lightweight spherical colliders attached directly to bones (no heavy mesh raycasting every frame):
- **Head pat zone:** attached to `head` (top/snout)
- **Chin rub zone:** attached to `jaw` / underside of `head`
- **Belly tickle zone:** attached to `spine` / `chest` (front/underside)

### Procedural Runtime Overrides
- `neck` + `head` support additive runtime yaw/pitch clamping (`±45°` yaw, `±25°` pitch) for `lookAt` eye contact.
- `eye_L` / `eye_R` subtle pupil/eyeball tracking toward close-up hands and treats.

---

## 5. Required NLA Animation Clips (`rex_baby.glb`)

All animations MUST be exported as named glTF Animation Clips (pushed down to Blender **NLA tracks** so `gltf` exporter includes every clip cleanly!).

### Milestone 1 (Core Locomotion & Hatching)
| Clip Name | Loop | Approx Duration | Description |
| :--- | :---: | :---: | :--- |
| `idle` | Yes | 2.4s | Gentle breathing, subtle tail sway, occasional blink |
| `walk` | Yes | 0.9s | Bouncy puppy-like bipedal waddle, tail counter-sway |
| `run` | Yes | 0.55s | Enthusiastic forward lean sprint, tiny arms tucked |
| `happy_hop` | No | 0.8s | Joyful double-hop & tail wag (greeting / bond level-up) |
| `hatch_pop` | No | 1.6s | Emerging from shell, blink, startled head-tilt up |

### Milestone 2 (Interactions, Toys & Cozy Moods)
| Clip Name | Loop | Approx Duration | Description |
| :--- | :---: | :---: | :--- |
| `pet_purr` | Yes | 1.4s | Crescent closed eyes, leaning into hand, happy tail wag |
| `tickle_squirm` | Yes | 1.0s | Playful side-to-side giggle wiggle, stubby arms flapping |
| `eat_chomp` | No | 1.1s | Sniff forward, wide happy chomp-chomp, satisfied nod |
| `sneeze_puff` | No | 1.5s | Freeze wide-eyed → inhale arms up → cartoon *ACHOO!* hop back |
| `stalk_crouch` | Yes | 1.0s | Low cat-like crouch with adorable butt-wiggle (firefly chase) |
| `pounce` | No | 0.9s | Spring forward into playful pounce landing |
| `sleep_loop` | Yes | 3.0s | Curled up in Cozy Nest / couch, slow deep belly breathing |

### Milestone 3 (Room Hopping & Unlockable Tricks)
| Clip Name | Loop | Approx Duration | Description |
| :--- | :---: | :---: | :--- |
| `jump_up` | No | 0.75s | Crouch anticipation → spring up onto couch/table |
| `jump_down` | No | 0.65s | Hop off furniture → soft cushioned landing |
| `trick_rawr` | No | 1.3s | Puff chest, lean forward, dramatic tiny squeaky roar |
| `trick_spin` | No | 1.1s | Joyful 360° tail-chasing spin |
| `trick_highfive` | No | 1.2s | Balance tall, raise tiny stubby right arm up for a high-five |

### Cute Hero Polish (Extra Expressive Emotes & Dances — 21 Clips Total)
| Clip Name | Loop | Approx Duration | Description |
| :--- | :---: | :---: | :--- |
| `curious_tilt` | No | 1.33s | Puppy-like head tilt left → cute blink → curious tilt right |
| `yawn_stretch` | No | 1.92s | Cozy front bow stretch, wide open baby yawn (`jaw +44°`) & squinting eyes |
| `happy_dance` | No | 1.50s | Bouncy left-right foot-tapping wiggle waving tiny arms with open smile |
| `shy_peek` | No | 1.58s | Shy peek-a-boo ducking behind tiny stubby arms → joyful pop-out grin |

---

## 6. Stage 2 → Stage 3: Upgrading to the Hero Mesh (Drop-In Swap)

Once the v0.1 scripted `.glb` is walking, playing fetch, and hopping around your Quest 3 room, upgrading to Pixar-grade sculptural quality follows a clean, repeatable recipe:

1. **Generate or Sculpt Hero Mesh:**
   - **Image-to-3D path:** Feed `assets/concept/rex_baby_turnaround.png` (or clean front/3-4 hero render) into Tripo / Meshy / Rodin / local Hunyuan3D to produce a high-detail textured mesh.
   - **Manual Sculpt path:** Load orthographic turnarounds as Blender reference planes and sculpt directly.
2. **Retopologize & Bake (in Blender):**
   - Decimate/quad-remesh to `10,000–18,000 tris` with clean loops around jaw, eyes, hips, and knees.
   - Bake high-poly color/normal details onto a single `1024²` or `2048²` PBR texture set.
   - Separate glossy eyeballs (`eye_L`, `eye_R`) and eyelids (`eyelid_L`, `eyelid_R`) for crisp Pixar expression!
3. **Bind to the Locked Armature:**
   - Align the hero mesh to match the exact `0.40 m` height, `Y = 0` feet, and `-Y` Blender forward axis of `blender/scripts/build_rex_baby.py`.
   - Parent to the **existing Armature** with Automatic Weights + quick weight-paint cleanup around jaw/arms/tail.
4. **Re-Export via Standard Script:**
   - Run the export script → overwrites `public/assets/models/rex_baby.glb`.
   - **Zero TypeScript code changes required** — all animations, touch zones, sockets (hats/scarf/ball), and lookAt tracking immediately work on the upgraded Pixar hero model!

---

## 7. Companion Props & Wearables (`.glb` List)

All small props can be cleanly built in Blender via `bpy` scripts and kept ultra-light (`< 1,000 tris` each):
- `egg_and_nest.glb` — Speckled prehistoric egg (top cracked shell + bottom nest base + moss ring)
- `toys.glb` (or separate files) — Prehistoric Berry, Crunchy Dino-Biscuit, Spicy Volcano Pepper, Glowing Fetch Ball, Firefly Orb
- `wearables.glb` — Cozy Scarf (`socket_neck`), Mini Explorer Hat (`socket_hat`), Dapper Bow Tie (`socket_neck`), Tiny Golden Crown (`socket_hat`)

---

## 8. Pre-Commit `.glb` Validation Checklist

Before updating any model in `public/assets/models/`:
- [ ] Feet sit flush at `Y = 0.0` (no floating shadow gap, no sunken toes).
- [ ] Neutral height measures `~0.40 m` (`rex_baby.glb`).
- [ ] Dino faces `+Z` in glTF (looks straight at player in Three.js `lookAt`).
- [ ] All required bone & socket names match Section 4 exactly.
- [ ] All expected NLA animation clips are present and verified in desktop preview.
- [ ] File size is compact (`< 2 MB` for v0.1, `< 6 MB` for hero `.glb`).
