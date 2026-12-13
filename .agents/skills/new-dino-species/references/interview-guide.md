# New Dinosaur Species — Interview Guide & Visual Proposal Playbook

Use this reference during **Phase 1 (Interactive Design Interview)** to ask
sharp, structured questions one round at a time, give strong recommendations
that contrast cleanly with the existing roster, and generate high-clarity
design proposal images.

---

## 1. Current Roster Niche Map (Fill a Fresh Gap!)

Check `src/core/domain/species.ts` for any newly added species first. Baseline roster:

| Species | Style | Body Plan / Locomotion | Color Family | Voice | Signature Fantasy |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `rex_baby` (Baby T-Rex) | Stylized Pixar | Biped ground runner + couch hopper | Lagoon Teal & lemon | `1.00×` playful chirp | Classic puppy-like fetch, spicy sneeze, hide-and-seek |
| `ptero_mini` (Mini Pterodactyl) | Photorealistic | 3D flyer + hand/shelf/wall percher | Earth olive & ochre | `1.42×` crisp avian trill | Falconry hand perch, mid-air fish, thermals, sky hoops, amber scavenger |
| `trike_baby` (Baby Triceratops) | Cozy Semi-Realistic | Sturdy quadruped + charger | Sunset Terracotta & cream | `0.86×` warm low calf-grunt | Vertical shield-palm Play-Spar, Melon Bowling, frill scratch, leafy fern |

### Strong Unclaimed Niches to Suggest in Round 1
- **Baby Stegosaurus (`stego_baby`):** Cozy musical-plate quadruped — glowing/chime dorsal plates you strum like a xylophone, spiky tail-wag whack-a-fruit/pinata, sunbathing plate glow, cool **Periwinkle / Berry-Violet / Moss-Gold** palette.
- **Baby Ankylosaurus (`anky_baby`):** Chunky armored roly-poly — curled shell tuck & bowling-ball spin/roll, tail-club pebble/geode whack, belly-scratch flip, **Sage-Jade / Warm Sandstone / Copper** palette.
- **Baby Brachiosaurus (`brachio_baby`):** Gentle long-neck sky-nibbler — reaches high shelves/hanging fruit branches with an articulated curved neck, gentle hum/singing resonance, cozy neck-hug lean, **Sky-Blue / Meadow-Mint / Sunbeam** palette.
- **Baby Parasaurolophus (`para_baby`):** Musical crest-honker — resonant hollow crest that echoes player claps/taps in musical call-and-response, glowing rhythm hoops/firefly chorus, **Coral-Rose / Plum / Turquoise** palette.
- **Baby Spinosaurus (`spino_baby`):** Playful sail-backed splasher — dorsal sail wiggle, imaginary puddle splash & bubble-surfing, fish-slap game, **Cobalt / Reef-Orange / Pearl** palette.

---

## 2. How to Generate & Show Visual Design Proposals

### Checkpoint A — 3-Variant Design Proposal Sheet (Round 2)
Invoke `image-generator` with a rich, structured prompt that produces **3
clearly labeled proposals (`A`, `B`, `C`) side-by-side** in one clean sheet (or
2 sheets if the user wants to compare radically different art styles):

```text
Character concept design sheet for an AR pet dinosaur game showing THREE
distinct baby <SPECIES> design proposals side-by-side labeled "A", "B", and "C",
each in a friendly 3/4 view standing on a clean neutral light-gray studio floor
with soft studio lighting and subtle contact shadows.
- Variant A (<Palette/Style A>): <silhouette, colors, pattern, eyes, iconic feature>
- Variant B (<Palette/Style B>): <silhouette, colors, pattern, eyes, iconic feature>
- Variant C (<Palette/Style C>): <silhouette, colors, pattern, eyes, iconic feature>
Proportions: real-world tabletop/living-room miniature baby pet (~30–40 cm tall),
readable expressive silhouette, clean simple forms suitable for a ≤20k-triangle
3D game model, zero text clutter other than clean "A", "B", "C" badges underneath.
```

**Displaying images cleanly to the user:**
1. Copy the generated PNG(s) into `<Artifact Directory Path>/proposals/`.
2. Create/update a user-facing artifact (`<Artifact Directory Path>/dino_proposals.md`,
   `UserFacing: true`, `RequestFeedback: false`) embedding the image(s) using
   their absolute path `![3 Design Proposals](/abs/path/to/proposals.png)` (use
   a ````carousel` if presenting multiple sheets!) plus a quick 3-bullet
   comparison of **A / B / C**.
3. Use `ask_question` to let the user pick **A**, **B**, **C**, or **Remix /
   Blend** (and offer a quick remix pass via `image-generator` if they want to
   tweak colors, cuteness, eyes, or anatomy!).

### Checkpoint B — Locked Orthographic Turnaround & UI Portrait (Round 7)
Once Rounds 1–6 are locked, invoke `image-generator` **twice**:
1. **Orthographic Turnaround** → copy to
   `assets/concept/<species_id>_turnaround.png` AND
   `<Artifact Directory Path>/proposals/<species_id>_turnaround.png`:
   ```text
   Clean character model turnaround reference sheet of the approved <PALETTE>
   baby <SPECIES> (<ART STYLE>), showing FOUR aligned neutral standing views on
   a plain flat off-white background: Front view, Left Side profile view, Back
   view, and friendly 3/4 view. Strictly consistent proportions, colors, markings,
   eye placement, and ground line across all four views. No props, no scenery,
   no wearables, no watermarks; crisp studio lighting for 3D Blender sculpting.
   ```
2. **Square UI Portrait** → copy to
   `public/assets/portraits/<species_id>.png` AND
   `<Artifact Directory Path>/proposals/<species_id>_portrait.png`:
   ```text
   Charming square character portrait icon of the approved <PALETTE> baby
   <SPECIES> (<ART STYLE>), smiling head-and-shoulders 3/4 view centered on a
   soft radial <ACCENT COLOR> pastel studio backdrop, glossy expressive eyes with
   warm catchlights, crisp readable silhouette for mobile/VR UI cards and circular
   off-screen peek-a-boo bubbles, zero text.
   ```

Embed both images in the final **`species_design_brief.md`** artifact with
`UserFacing: true, RequestFeedback: true` so the user gets a visual sign-off
before Blender sculpting begins.

---

## 3. Round-by-Round Decision Checklist

### Round 1 — Species Identity & Niche
- Species name & `species_id` (snake_case, e.g. `stego_baby`, `anky_baby`, `brachio_baby`)
- Art style (`Stylized Pixar` | `Cozy Semi-Realistic` | `Photorealistic`)
- Body plan & locomotion (`ground` biped / quadruped / long-neck, or `flying`)
- Core personality vibe (e.g., shy & musical, goofy & sturdy, gentle & dreamy)

### Round 2 — Visual Proposals (Images!)
- Present 3 variants (`A / B / C`) via `image-generator`
- Lock palette, belly/accent colors, eye style, scale/skin texture feel, and iconic silhouette landmarks (plates, tail club, crest, sail, horns, cheek blush)
- Lock `accentHex` (UI theme), `eggTintHex` (speckled egg tint), and 1-char UI emoji

### Round 3 — Real-World AR Scale (Lv 1–8) & Spatial Behavior
- Base height & length/span at **Lv 3 (`1.00×`)** in meters (typically `0.28–0.44 m` tall)
- **Lv 1 → Lv 8** scale curve (`scaleByBondLevel` — keep Lv 8 grounded height friendly for living rooms and coffee tables!)
- Walk speed (`0.30–0.44 m/s`), run speed (`0.68–0.88 m/s`), turn speed, flight speed/band if flying
- Spatial traits:
  - **Couch & Table Hopping (`HopSurface` `0.16–0.82 m`):** Yes/No (or special climb/reach)
  - **Under-Table Hideout (`HideoutSpot`):** Yes (verify Lv 8 headroom fits or uses crouch) / No
  - **High Roost / Wall Cling:** Only if flying or specialized climber
- 5 cute **nickname presets** (for Entry Screen 1-tap naming)

### Round 4 — Gimmicks, Props, Shared Comedy & Controls
- **2–4 Signature Exclusive Gimmicks** (each must feel tactile on Quest 3 bare hands, fun on Tablet/iOS Touch HUD & Photo Playroom, and testable on Desktop):
  - At least 1 **bare-hand / touch interactive gimmick** (like Ptero Hand Perch or Trike Shield-Palm Play-Spar)
  - At least 1 **prop/toy mini-game** (like Trike Melon Bowling or Ptero Sky Hoops)
  - **1 Signature Favorite Treat** (used in Feeding, Thought Bubbles, and Playdate Picnic Scatter)
- **Shared-System Species Reactions:**
  - **Floating Soap Bubbles (`bubbleSim.ts`):** Reach height + pop style (leap snap, tail swat, nose boop, sail wiggle, aerial swoop)
  - **Winter Snowball Fight (`snowballSim.ts`):** Signature comedy + optional attached snow prop (`dinoActor.ts`) + Snowman Smash style
  - **Multi-Dino Playdate Mode (`playdateDirector.ts`):** Signature pair chemistry with existing dinos, picnic snack, gather-pose position, thought bubble icon(s)
- **Cross-Device Controls:**
  - Quest 3 Palm-Up Quick Ring slot overrides (Slots 2, 3, 4 are species-customizable!) + bare-hand gesture
  - Tablet/iOS Bottom Dock species icons + `🎭 Fun` Drawer species section
  - Desktop keyboard shortcuts (**check free keys first!** Currently free letters as of 3 species: `A, D, E, I, Q, S, Z` — all digits `0–9` are taken, so use free letters or species-scoped reuse!)

### Round 5 — Rig, Touch Zones, Animations & Voice
- **Armature plan (`≤ 32` bones):** Mandatory 9 (`head`, `neck`, `jaw`, `spine`, `foot_L`, `foot_R`, `socket_mouth`, `socket_hat`, `socket_neck`) + limbs/tail + any custom chains (e.g., `tail_club`, `neck_01..03`, `plate_01..04`, `wing_*`)
- **Custom Grooming Touch Zones (1–2):** e.g., `plates`, `shell`, `tail_club`, `crest`, `neck` (added alongside `head`, `chin`, `belly`)
- **Animations:**
  - All **25 Standard NLA Clips** (note any species-specific flavor, e.g. quadruped vs biped `trick_highfive` or `tail_chase`)
  - **2–5 Species-Exclusive NLA Clips** (e.g., `<gimmick>_prep`, `<gimmick>_action`, `<species>_groom`)
  - **3–5 Morph Targets** (typically `happy_smile`, `blink_crescent`, plus 1–2 species expressions)
- **Audio & Voice:**
  - `voicePitchMultiplier` (contrast with `1.00×` T-Rex, `1.42×` Ptero, `0.86×` Trike)
  - Synthesized vocal character & custom gimmick SFX in `audioEngine.ts`
  - **Lv 6 Sing-Along** musical harmony pitch/timbre

### Round 6 — Wearables, Clothes & Bonding v3 Unlocks (Lv 1–8)
- **Existing 9 Wearables Fit (`hat`, `neck`, `face`):**
  - `socket_hat` placement & scale (ensure hats/crowns/wizard hat/Santa hat clear crests, horns, or plates!)
  - `socket_neck` placement & scale (ensure scarves, bow tie, and **Lv 7 Hero Cape** drape cleanly without clipping dorsal plates/wings!)
  - `face_slot_offset` calibration on `head` (ensure **Lv 6 Star Shades** & **Lv 8 Aviator Goggles** sit cleanly on the eye bridge!)
- **New Clothes / Wearables (Optional):**
  - Ask if the user wants **new wearables** in `wearables.glb` (e.g., flower lei, cozy backpack, leaf crown, tiny bandana, musical bell collar) — if yes, lock slot (`hat` | `neck` | `face`), unlock level (`Lv 1–8`), and animation flair.
- **Bonding v3 Unlocks & Keepsakes (Lv 1–8):**
  - Customize the **8 First-Moment Milestone hints** (`BOND_MILESTONES.hintBySpecies`, Lv 1–8) to spotlight this species' signature moments
  - Confirm whether any **new Trick/Emote** is added (warn that shared tricks need clips on all species unless species-specific or procedurally driven!)
  - Lock **Lv 7 Welcome-Home Gift** item (existing `star_pebble` / `meadow_blossom` / `sky_feather` or a brand-new species gift!)
  - Draft **24 Named Cozy Nest Keepsakes** (`SPECIES_KEEPSAKES` — emoji, cozy label, hex color) covering post-Lv-5 milestones past Lv 8 (`7,500 BP`)

### Round 7 — Turnaround, Portrait & Spec Lock
- Generate turnaround (`assets/concept/<species_id>_turnaround.png`) + portrait (`public/assets/portraits/<species_id>.png`)
- Present `species_design_brief.md` (`UserFacing: true, RequestFeedback: true`) with embedded images and every locked decision
- Wait for explicit user confirmation before starting Phase 2!
