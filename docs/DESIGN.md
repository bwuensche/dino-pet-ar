# AR Dino Pet — Game & Character Design

> **Project Status:** Design Phase (Pre-Implementation)
> **Target Device:** Meta Quest 3 (Color Passthrough AR)
> **Audience:** Delightful, tactile, and intuitive for **both children and adults**

---

## 1. Vision & Core Pillars

Bring a living, charming miniature dinosaur into your actual living room. It roams your real floor, respects your walls, peeks out from behind your couch, hops onto furniture, and reacts naturally to your bare hands.

### Design Pillars
1. **Alive in *Your* Room:** Grounded contact shadows, real furniture occlusion, eye contact with your face/hands, and curious exploration of real room surfaces make the dino feel physically present rather than pasted onto video.
2. **Zero-Friction, Zero-Guilt Joy:** No wall-of-text tutorials, no cluttered 2D HUDs, and **never** punishing decay. Kids can play intuitively by touching and grabbing 3D objects; adults can jump in for 3 minutes after work and always be greeted by a happy companion.
3. **Expressive Character Over Feature Bloat:** One unforgettable, richly animated hero dinosaur beats five stiff ones. Every interaction has crisp anticipation, reaction, sound, and particle feedback ("juice").
4. **Portable Craft:** Assets and core pet logic are designed cleanly so our fast WebXR prototype can evolve smoothly—or migrate to Godot 4 OpenXR later without redoing art or behavior design.

---

## 2. Hero Character: Baby T-Rex (`rex_baby`)

We start with **one deeply expressive hero species** (`rex_baby`), structured behind a species-extensible data schema so future species (e.g., Baby Triceratops, Baby Brachiosaurus) can plug into the same pet brain, mood system, and toy interactions.

### Visual Style & Proportions
- **Art Direction:** **Stylized Pixar / Nintendo-cute** — soft painterly PBR textures, warm living-creature charm (never uncanny/scary, never stiff plastic).
- **Silhouette & Proportions:**
  - Slightly oversized expressive head (~30% of body length) with big, glossy, lively eyes and clear eyebrows/eyelids for readable emotion.
  - Chunky, huggable rounded torso and soft belly.
  - Adorably tiny, stubby arms used for comedic gestures (flapping when excited, tiny high-fives, shielding snout before a sneeze).
  - Counter-balancing thick tail that wags like an excited puppy and swishes when stalking.
  - Soft rounded dorsal ridges and a tiny tuft of feathery baby down on top of the head.
- **Physical Scale in AR:**
  - **Hatchling (Bond Lv 1):** ~32 cm tall, ~52 cm nose-to-tail.
  - **Puppy-Sized Companion (Bond Lv 2–5):** Smoothly scales up to ~45 cm tall, ~70 cm nose-to-tail using the **exact same rig** (no separate adult model needed in v1).
  - Large enough to feel like a real pet roaming the floor; compact enough to weave around chairs and hop onto a couch or coffee table.
- **Color Palette (Locked — Lagoon Teal):**
  - Playful turquoise / lagoon-teal soft painterly skin (`#47B5A8` range), soft pale-lemon belly & jaw/tail underside (`#EFE89E` range), deep-teal snout/back/tail stripes and rounded dorsal ridges (`#276C73` range), tousled deep-teal feathery head tuft, and warm glossy hazel-gold eyes.
  - Reference sheets saved in [`assets/concept/rex_baby_variants.png`](../assets/concept/rex_baby_variants.png) and [`assets/concept/rex_baby_turnaround.png`](../assets/concept/rex_baby_turnaround.png).

---

## 3. Opening Ritual: Egg Hatching → Cozy Floor Nest

First launch sets the emotional tone in under 60 seconds with zero text instructions:

1. **Placement:** Once Quest 3 detects the floor (or user taps/pinches a floor spot in fallback mode), a warm speckled **Prehistoric Egg** (~22 cm tall) gently appears on the floor inside a soft ring of leaves/moss.
2. **Curiosity & Interaction:** The egg softly pulses with a warm glow and muffled chirps. Reaching out to touch/tap it (or squeezing controller trigger) makes it wobble, rock, and develop glowing hairline cracks (3–4 taps).
3. **The Hatch:** With a cheerful *pop!*, the upper shell bursts into harmless disappearing sparkles, revealing the startled, blinking **Baby T-Rex** sitting inside! It looks straight up at the player's eyes, tilts its head, and lets out a tiny curious chirp.
4. **Cozy Floor Nest:** The intact bottom half of the eggshell settles into the **Cozy Floor Nest** — a persistent anchor in the room where the dino naturally returns to curl up for naps (and where players can find it if it wanders off). On subsequent sessions, the dino wakes up in or near its nest (or lets the player re-place the nest if they're in a different room).

---

## 4. Cozy Moods, Autonomous Personality & Bond Progression

### Non-Punishing Mood System
The dino continuously shifts among readable, cozy moods expressed **diegetically** (posture, ear/tail movement, vocalizations, subtle thought bubbles/particles — no permanent stat bars cluttering your room):

| Mood | Diegetic Cues | Autonomous Behavior |
| :--- | :--- | :--- |
| **Curious** | Head tilts, sniffing nose, slow tail sway | Patrols floor, sniffs couch legs/walls, peers around furniture corners, looks at player's hands |
| **Playful** | Bouncy stance, fast tail wag, playful hops | Play-bows at player, nudges nest or stray ball, hops onto low furniture (couch/table) |
| **Hungry** | Gentle tummy rumble sound, glances at hands, smacks lips | Trots toward player and sits patiently looking up; extra enthusiastic when treats appear |
| **Sleepy** | Big jaw-stretching yawns, droopy eyelids, slow waddle | Trots back to its **Cozy Floor Nest** (or onto a detected couch!), circles twice, and curls up with floating `zZz` particles |
| **Affectionate** | Closed crescent eyes, low purr, leaning into hand | Follows player closely, rubs head gently against outstretched hand |

> **Golden Rule:** Skipping days **never** hurts, saddens, or kills the dino. Returning after a week simply triggers an extra-joyful "missed you!" wiggle-hop greeting.

### Bond Progression (Levels 1–5)
Positive interactions (petting, feeding, fetch, firefly pouncing, tricks) fill a soft hidden Bond XP counter (celebrated briefly with a confetti burst & chime on level-up):

- **Level 1 (Hatchling):** Core petting, treats, fetch, firefly chaser, beckon.
- **Level 2 (Curious Buddy):** Subtle scale boost (~36 cm) + unlocks **Trick: Tiny Rawr** + **Accessory: Cozy Scarf**.
- **Level 3 (Playful Pal):** Subtle scale boost (~40 cm) + unlocks **Trick: Happy Spin** + **Accessory: Mini Explorer Hat**.
- **Level 4 (Best Friend):** Subtle scale boost (~43 cm) + unlocks **Trick: Stubby High-Five** + **Accessory: Dapper Bow Tie**.
- **Level 5 (Living Room Legend):** Full puppy scale (~45 cm) + unlocks **Accessory: Tiny Golden Crown** + extra-playful zoomies bursts!

*(Accessories snap cleanly onto the dino's head/neck attachment sockets and can be toggled on/off anytime from the Quick Ring.)*

---

## 5. Core v1 Interactions & Toys (5 Pillars)

### 5.1 Petting & Tickling
- **How:** Reach out with bare hand (or controller) into the dino's **Head**, **Chin**, or **Belly** touch zones and move gently across the surface.
- **Reactions:**
  - *Head pat / stroke:* Eyes close into happy crescents, gentle lean into hand, warm purr sound, floating heart particles, gentle controller haptic pulse (when using controllers).
  - *Chin rub:* Head tilts upward blissfully, tail thumps floor.
  - *Belly tickle:* Playful wriggle/giggle chirp and kicking little feet.

### 5.2 Feeding & Fun Treats
- **How:** Pinch a treat from the Palm-Up Quick Ring. Hold it near the dino's snout so it trots over and sniffs/chomps right from your fingertips, **or** toss it onto the floor for it to scramble after.
- **Treat Varieties (v1):**
  1. **Prehistoric Berry (Sweet):** Happy chomp, sparkles, restores hunger & adds Bond XP.
  2. **Crunchy Dino-Biscuit (Savory):** Big loud crunch SFX, energetic tail-wag dance.
  3. **Spicy Volcano Pepper (Comedy):** Dino chomps, freezes with wide eyes for 0.6s, inhales with tiny arms raised, and lets out an adorable **Achoo!** with a cartoon puff of grey/orange smoke and a tiny backward hop! (Zero harm — it immediately giggles and shakes it off.)

### 5.3 Room-Bouncing Fetch
- **How:** Pinch the **Glowing Soft-Ball** from the Quick Ring and throw it across your room.
- **Spatial Physics:** The ball bounces realistically off the detected floor, walls, and furniture surfaces (with a gentle speed cap so it stays within your living room and never glitches behind walls forever).
- **Dino Behavior:** Tracks ball trajectory with head → sprints clumsily after it (with joyful sliding deceleration) → scoops it into its mouth socket → trots proudly back to the player and drops it at their feet with an expectant bounce.

### 5.4 Beckon & Unlockable Tricks
- **Beckon:** Wave your open hand toward yourself, or point-pinch on any reachable floor/couch surface to call the dino over. It perks up with a chirp and trots to the target.
- **Tricks (triggered via Quick Ring Trick icons or matching gestures):**
  - *Tiny Rawr:* Puffs up chest, leans forward, lets out a hilariously squeaky mini-roar (with cartoon sound-wave rings).
  - *Happy Spin:* Chases its own tail in a fast joyful circle.
  - *Stubby High-Five:* Balances on hind legs and reaches one tiny stubby arm up to tap your palm!

### 5.5 Floating Firefly Chaser
- **How:** Pinch the **Firefly Jar / Wand** from the Quick Ring. While held or pointed, a warm glowing **Prehistoric Firefly** hovers just above whatever real surface (floor, rug, couch, coffee table) your hand/pointer aims at, trailing tiny golden dust.
- **Dino Behavior:** Drops into a low cat-like **stalking crouch** → does an adorable **butt-wiggle anticipation** → **pounces** at the firefly! If you flick the firefly upward onto the couch, the dino looks up eagerly and hops onto the couch after it.

---

## 6. In-AR UX: Cozy Floor Nest + Palm-Up 3D Quick Ring

Designed to require **zero reading** and zero ugly floating browser panels during play:

- **Minimal Entry Gate:** Before entering AR, a clean, friendly WebXR launch card lets you tap **"Enter Living Room AR"** (or **"Desktop Preview Mode"** on Mac) and reset/debug if needed.
- **Palm-Up 3D Quick Ring (Hand Tracking):**
  - Turn your **left palm face-up** (configurable handedness) toward your face for ~0.35s.
  - A compact, softly glowing ring of **5 tactile 3D miniature icons** floats ~10 cm above your palm:
    1. **Treats** (Berry — tap/pinch cycles Berry → Biscuit → Spicy Pepper, or pinch directly to grab!)
    2. **Fetch Ball** (pinch straight out of the ring to hold & throw)
    3. **Firefly** (pinch/toggle to summon the floating firefly)
    4. **Tricks** (expands 3 mini pose icons for unlocked tricks)
    5. **Wearables** (cycles/toggles unlocked hat/scarf/bow-tie/crown + Nest move tool)
  - Lowering your hand smoothly dismisses the ring so your room stays completely clean.
- **Touch Plus Controller Mirror:** Holding `Y` / `B` (or left menu/grip) opens the same floating 3D Quick Ring near your left controller; point/grab with trigger/grip to pick up items, with tactile haptic feedback.
- **Desktop Dev Controls:** Number keys `1–5` summon tools/treats, left-click interacts/throws/pets, WASD + right-drag orbits camera in a mock living room.

---

## 7. Spatial Audio & Tactile Juice

Audio is half the magic of a virtual pet. All sounds are positioned in 3D space (`THREE.PositionalAudio`) at the dino's head/feet or toy impact point:

- **v1 Audio Strategy (Zero Licensing Friction):** Procedural **Web Audio API** synthesizer generating expressive, pitch-randomized dino chirps, warbles, low purrs, cartoon crunches, squeaky rawr, puff-sneeze, soft footsteps, egg cracks, and bouncy ball thumps — dynamically modulated by the dino's current mood & scale.
- **v1.5 Audio Upgrade Path:** Clean sound-bank abstraction (`AudioCueId`) so any procedural sound can be seamlessly replaced or layered with curated `.ogg` foley clips later.
- **Visual Juice:**
  - Soft blob/projected contact shadow directly beneath the dino's feet (crucial for grounding in AR passthrough).
  - Real-time head & eye `lookAt` tracking toward the player's eyes, active hand, or flying ball.
  - Lightweight instanced particles: hearts (petting), sparkles (hatch/treat/bond-up), cartoon smoke puff (spicy pepper), firefly dust trail, and floating `zZz` (napping).

---

## 8. Out of Scope for v1 (Future Backlog)

Kept intentionally separate so v1 stays focused and ships fast:
- Additional dino species (Baby Triceratops, Baby Brachiosaurus, Baby Stegosaurus).
- Optional microphone clap/voice calling.
- AR Snapshot / Photo Mode.
- Multi-stage teen/adult separate meshes.
- Native **Godot 4 OpenXR** standalone APK port (enabled cleanly by our asset & architecture boundaries in `docs/ARCHITECTURE.md`).
