# AR Dino Pet — Gameplay, Gimmicks & Bond Progression

> **Navigation:** [README](../README.md) · [How to Play](./HOW_TO_PLAY.md) · [Design](./DESIGN.md) · [Species](./SPECIES.md) · **Interactions & Bond** · [Controls & Gestures](./CONTROLS.md) · [Architecture](./ARCHITECTURE.md) · [Asset Pipeline](./ASSET_PIPELINE.md)

This document is the complete, code-verified reference for every gameplay loop, gimmick, cozy mood rhythm, **Bonding System v3** mechanic, unlockable trick/emote, and wearable in **AR Dino Pet** (verified against [`src/core/domain/bondingV3.ts`](../src/core/domain/bondingV3.ts), [`src/core/domain/petState.ts`](../src/core/domain/petState.ts), and [`src/core/brain/petBrain.ts`](../src/core/brain/petBrain.ts)).

---

## 1. Opening Ritual: Egg Hatching → Cozy Floor Nest

Every species starts as a warm speckled **Prehistoric Egg** (~22 cm tall) nestled inside a mossy ring on your floor:

1. **Nest Placement:**
   - **Meta Quest 3:** Automatically snaps to the detected floor (or tap/pinch a floor hit-test reticle in Tier 2 Playpen mode).
   - **Android Tablet AR:** Aim the glowing floor reticle and tap the floor (or **📍 Place Nest Here!**) — and reposition anytime via **📍 Move Nest**.
   - **Desktop Preview:** Starts centered in the mock living room.
2. **4 Taps to Hatch:** Reach out and tap the egg with a bare hand, controller, finger, or mouse **4 times**. Each tap wobbles the egg with rising pitch chimes and glowing cracks (`progress = 0.25 → 1.0`).
3. **The Hatch (`+25 XP`):** On tap 4, the upper shell bursts into sparkles (`hatch_pop`), revealing your newly hatched companion blinking up at your eyes with a joyful chirp.
4. **Cozy Floor Nest & Interactive Sanctuary (`src/core/gameplay/nestInteractions.ts` + `src/render/scene/eggNestActor.ts`):** After the egg pops open, the lower eggshell gracefully tucks away to reveal an open, plush woodland-leaf & velvet-moss **Cozy Floor Nest** (with soft Winter frost dusting Dec–Feb) that grows into an interactive miniature sanctuary across Lv 1–8. During normal play, dinos naturally curve around the circular nest sanctuary (gently rustling nearby Lv 2+ ferns!) and rolling toys deflect cleanly off its woven rim; when hatching or heading to bed, dinos approach the open front rim and do a snappy parabolic mini-hop cleanly in and out of the leaf cushion!
   - **Bedtime Tuck-In & Wake-Up Ritual:** Tap or pat the mossy center cushion (even while an ongoing toy like the Firefly or Soap Bubbles is active!) to tuck away active room gimmicks, fluff the cushion with warm golden sparkles and a lullaby chime, and call your dino(s) home to hop into the leaf cushion for a cozy nap (or synchronized **Cuddle-Pile Nap** in Playdate Mode, where one dino curls up in the center bowl and buddies nestle along a clear outer front cuddle arc, including flying Pterodactyls descending cleanly over the Lv 8 Vine Arch!). Gently pat again while sleeping to soothe with purrs & `zZz` hearts; pat a second time to wake up with a cheerful `yawn_stretch` and hop right back onto the living room floor.
   - **Interactive Nest Toy-Box (Tap/Poke Every Unlocked Upgrade):**
     - **Lv 2 Ferns & Fiddleheads:** Rustles fronds and pops out playful glowing fireflies for your dino to chase.
     - **Lv 4 Blossoms:** Puffs floating pastel petals (and triggers a cute pollen sniff-sneeze if your dino is close!).
     - **Lv 6 Bioluminescent Musical Toadstools (6 Drums):** Each spotted teal/violet mushroom squishes like jelly and plays a pentatonic kalimba/marimba note (`C5–C6`); playing a 3-note melody makes nearby dinos bob in a `happy_dance`!
     - **Lv 7 Carved Stone Wishing Pond:** Sends glowing caustic water ripples + splash chimes, launches iridescent **Wishing Bubbles**, and invites your dino to trot over and peer curiously into the water.
     - **Lv 8 Intertwined Vine Arch & Firefly Lanterns:** Swings the hanging lanterns with ethereal wind-chimes and showers drifting starlight aurora motes.
   - **Sprouting Level-Up "Nest Bloom" Ceremony:** Reaching Lv 2–8 animates the newly unlocked upgrades sprouting up out of the moss with elastic spring-bounces, golden sparkles, a harp fanfare, and a happy dino celebration trot!
   - **Diegetic Stamp Medallions:** Tapping any of the 5 carved stone Daily Stamp tablets chimes & bounces it — and tapping an unlit medallion prompts your dino to pop up the matching species-aware pictorial **Thought Bubble** (e.g., berry/fish/fern/leaves, ball/bubbles/melon/ring, heart, star, or moon).
   - **Tangible 3D Keepsake Treasure Nook (Lv 5+):** Collected Keepsakes appear physically as sculpted miniature charms (spiral ammonite, painted shell, golden acorn, mini firefly lantern, starry quartz) tucked inside a front-left mossy alcove that chimes and glints when tapped!

---

## 2. Cozy, Non-Punishing Mood System

Your dino shifts naturally among **5 moods** (`curious`, `playful`, `hungry`, `sleepy`, `affectionate`), driven by `stepCozyMoods()` in [`src/core/domain/petState.ts`](../src/core/domain/petState.ts). Scores stay gently clamped in `[0.05, 1.0]` with **zero punishing decay** — leaving for a week never hurts or saddens your pet!

| Mood | Diegetic Cues | Autonomous Behavior |
| :--- | :--- | :--- |
| **Curious** | Head tilts (`curious_tilt`), attentive eye-tracking | Patrols the floor (or glides around the room), inspects furniture edges, watches your hands |
| **Playful** | Bouncy posture, wagging tail, eager chirps | Performs celebratory hops, hops onto couches/tables (`rex_baby`), launches into aerial patrols (`ptero_mini`), triggers extra zoomies at Bond Lv 5 |
| **Hungry** | Gentle tummy rumble SFX (`playTummyRumble`), glances toward your hands | Approaches you attentively; extra eager when treats appear |
| **Sleepy** | Cozy stretches & yawns (`yawn_stretch`), slow waddle | Trots back to the **Cozy Floor Nest** (or a couch) and curls up (`sleep_loop`) with floating `zZz` particles while recharging energy |
| **Affectionate** | Closed crescent eyes, warm purrs (`pet_purr`), leaning into your hand | Follows close by, loves head pats, belly tickles, and crest/wing grooming |

> **Welcome-Back Greeting:** Returning after **5+ minutes away** triggers a joyful `welcome_back` + `happy_hop` celebration automatically when your hatched dino wakes up!
>
> **Living Dino Mind — Solo Pixar Life & Cheeky Initiative (`src/core/mind/` + `AUTONOMOUS_BEAT`):** Even when you sit back and watch without touching a single button, every hatched dinosaur runs a 100% offline **Dino Mind** that reads your real or virtual room (`RoomInterestCatalog`) and plays out readable multi-beat mini-moments (`notice → approach → act → cheeky_check → payoff`) with species-distinct soul (`SPECIES_MIND_PROFILES`) and anti-repetition memory (`ShortTermMemoryRing`):
> - **Living *In* the Room & 3D Living Room Interactive Toybox:** Dinos sniff furniture edges, stretch into playful bows beside the couch, curl up to bask in warm Living Room sunbeams, sniff the Cozy Floor Nest, **cheekily poke Lv 6 Musical Toadstools** (playing rotating pentatonic notes and glancing back to see if you noticed!) or peer into the **Lv 7 Crystal Wishing Pond** (triggering real water ripples!). In **both the 3D Living Room AND AR / Photo Playroom**, dinos autonomously trot over to the **🧺 Portable Woven Toy Basket** (`basket_toy_pick`), rummage inside, and pull out one of **4 real interactive Basket Toys** (**🐥 Squeaky Rubber Duck**, **🎈 Keepy-Uppy Balloon**, **🎪 Musical Jack-in-the-Box**, or **🧸 Cozy Snuggle Plushie**) to play with! Inside the Cycles-baked **3D Living Room**, dinos navigate cleanly around floor props (including the Woven Toy Basket & Floor Lamp) and sofa/bench/table props (throw pillows, backrests, armrests & cocoa mug), and also autonomously interact with **8 living room props** — admiring & roaring at themselves in the **🪞 Storybook Floor Mirror** (species-unique comedy!), stalking and toppling — or accidentally crashing right through (along with thrown balls, melons & snowballs, plus kicking tumbled blocks aside!) — the **🧱 4-Cube Wooden Block Tower** (tap blocks to magically spring-stack them back up, or watch them auto-tidy once the rug spot clears after 26 s!), stretching/hopping to spin the **🎐 Hanging Starlight Wind-Chime Mobile**, raiding the **🧺 Woven Toy Basket** to pick real toys onto the rug, playing cheeky DJ on the **🎵 Vintage Record Player** (starting a cozy track when quiet without interrupting Band Jam!), squishing the **🧶 Knitted Floor Pouf**, getting nose-tickled by the **🌿 Potted Monstera**, and gazing in awe at the **✨ Starlight Globe**!
> - **Cheeky Play Invitations:** If a Fetch Ball or Prehistoric Bowling Melon sits idle nearby, a playful dino trots over, **nudges it gently toward you** (`FetchBallSim.nudgeToward` / `BowlingSim.nudgeToward`), and does a cheeky peek to invite a game!
> - **Species Soul & Comedic Memory:** `rex_baby` stalks floating dust motes and practices brave little roars at its own shadow; `ptero_mini` scouts from above and plays magpie inspecting shiny spots; `trike_baby` scrapes the floor in a playful mini-dare; `brachio_baby` sways dreamily under high ceilings. And if a dino recently sneezed from a **Spicy Pepper**, offering another within 90 seconds triggers a funny suspicious `curious_tilt` pause before it bravely chomps it anyway!
> - **Instant 1-Tap Interruptibility:** Every autonomous beat runs in `PetBrain`'s calm tier — petting, calling, feeding, or tossing any toy interrupts cleanly on the very first frame with zero frustration.
>
> **Rare Surprise Moments (`SURPRISE_EMOTE`):** Every **~1 to 1.5 minutes** of calm idle or perched time (`48–90 s` cooldown with an organic `35–42%` chance and anti-repeat variety, after a `24–42 s` initial grace window), any hatched dino (Lv 1–8) may surprise kids with one of **4 spontaneous animations** — **Friendly Wave (`wave_hello`)**, **Silly Wiggle Dance (`silly_wiggle`)**, **Playful Bow (`playful_bow`)**, or **Silly Tail Chase (`tail_chase`, floor/couch only)** — complete with playful chirps/chimes and sparkle bursts! Surprises never interrupt active play and yield instantly if you pet, feed, or toss a toy.

---

## 3. Bonding System v3 ("Heart Moments & Cozy Rhythm"), Keepsakes, Tricks & Wearables

Positive interactions build your bond independently per species through **Bonding System v3** ([`src/core/domain/bondingV3.ts`](../src/core/domain/bondingV3.ts) + [`src/core/domain/petState.ts`](../src/core/domain/petState.ts)), designed for **meaningful multi-session companionship** that stops button-mashing and A/B ping-pong exploits while staying **100% zero-guilt and joyful** for kids and adults!

### Four Additive Reward Channels (`325 BP/day` Normal Ceiling)
1. **Daily Golden Heart Stamps (`125 BP/day` max):** All 12 activity categories map onto **5 Care Pillars** (`CARE_TOUCH`, `FEED`, `PLAY`, `EXPRESS`, `COZY_SOCIAL`). Your first completed bout in each pillar each local calendar day flips that pillar's pictorial **Golden Stamp Medallion** on the 3D Cozy Floor Nest (and Stamp Card) to gold for **`+25 BP`** unconditionally.
2. **Welcome-Back Reunion Spark (`+125 BP` max catch-up bank):** Returning after `2+` calendar days away quietly banks `+25 BP` per missed day (up to `+125 BP`, zero decay!). Each earned Golden Stamp draws `+25 BP` from the bank — **doubling Golden Stamps to `+50 BP`** with homecoming sparkles so weekend-only kids and returning adults feel celebrated!
3. **Expressive Desire Bubbles (`60 BP/day` max):** Every `3–4 min` (min `180 s`, max `4/day`), your dino displays a golden-haloed pictorial **Thought Bubble** craving a ready activity. Fulfilling it awards **`+15 BP` flat** (replacing multiplicative stacking).
4. **Satiated Extended-Play Pool (`140 BP/day` soft cap):** Varied play draws from a soft daily pool (`1.00×` below `65 BP` → `0.50×` → `0.25×` → `0.00×` at `140 BP`), gated by three non-punishing anti-spam layers:
   - **Rolling `W = 6` Category Ring Buffer:** Tracks your last 6 rewarded categories (`k=0: 1.25×`, `k=1: 1.00×`, `k=2: 0.40×`, `k≥3: 0.00×`), mathematically defeating A/B and A/B/C ping-pong farming.
   - **Per-Category Satiation Token Buckets (Zero-Floor + Pokémon-Amie Synergies):** Each category holds `1–3` continuous charges (`1.00 → 0.60 → 0.30 → 0.00`) refilling lazily over `6–15 min`. Active `PLAY` gently digests `feed` (`+0.30` charge) and `rest` refreshes `PLAY` buckets (`+0.25` charge).
   - **Input-Hygiene Bout Gating & Happy Satiation:** Requires genuine completed bouts (e.g., `≥ 1.5 s` / `18 cm` petting stroke, `≥ 3` popped soap bubbles, full treat swallow) with silent `6–20 s` cooldowns. When satiated (`0 BP`), toys remain **100% playable** with soft **pastel musical notes (`♪`)**, a warm hum chime, slow-chew on Treat `#3`, and an adorable full-tummy yawn on Treat `#4` — never a red X or lockout!

### Guided Memory Milestones ("First Moments") & Level Table
Each Heart Stage combines Bond Points with **1 signature First-Moment Sticker** (non-blocking: BP keeps banking safely with zero waste while your dino invites you with a golden Milestone Thought Bubble across Quest 3, Tablet/iOS, and Desktop!). Existing saves migrate losslessly (bumping `140–159` Lv-2 saves to `160 BP` with retroactive stickers).

| Heart Stage | Title | Total BP Needed | First-Moment Milestone | Unlocked Tricks & Emotes | Unlocked Wearables *(3 Slots: `hat` + `neck` + `face`)* | Evolving 3D Nest, Toys & Deep-Bond AI |
| :---: | :--- | :---: | :--- | :--- | :--- | :--- |
| **Lv 1** | Curious Hatchling | `0 BP` | Hatch & First Hello | **Curious Tilt**, **Yawn Stretch**, **Peek-a-Boo** | **Species Signature 3-Piece Costume** *(always available: Rescue Rex / Sky Courier / Sheriff Bumpy / Stargazer!)* + **Santa Hat, Cloak & Beard** *(Winter Season!)* | 5 Amber + 3 Starlight Heart Stones & 5 Daily Stamp Medallions; cautious `1.38 m` orbit & shy peeks |
| **Lv 2** | Playful Pal | `160 BP` | First Snack or Game | **Tiny Rawr**, **Happy Dance** | **Cozy Scarf** *(neck)* | Lush fern fronds; warm `1.05 m` greeting trot & eager dances |
| **Lv 3** | Trusted Friend | `550 BP` | First Trusting Touch | **Happy Spin** | **Explorer Hat** *(hat)* | Glowing teal pebbles; close `0.72 m` orbit, `+8%` recall & play-invite spins |
| **Lv 4** | Close Companion | `1,250 BP` | Signature Triumph | **High-Five** | **Bow Tie** *(neck)* | Coral & buttercup blossoms; `0.52 m` near-play & **Interactive 3D High-Five** |
| **Lv 5** | Soul Dino | `2,400 BP` | Cozy Nap or Playdate | — | **Golden Crown** *(hat)* | Glowing amber crystals; `0.38 m` feet snuggles, `+15%` recall, zoomies & **Spin → Rawr combo!** (Collectible Nest Keepsakes begin every `+250 BP`!) |
| **Lv 6** | Starlight Buddy | `3,800 BP` | Musical Heartbeat | **🎵 Sing-Along** *(multi-part Playdate chorus!)* | **🕶️ Star Shades** *(NEW 3rd `face` slot!)* | **🍄 Glowing Fairy-Ring Mushrooms** around nest; rhythmic melodic serenade & `0.36 m` orbit |
| **Lv 7** | Harmony Pal | `5,500 BP` | Melody Maker | — | **🦸 Hero Cape** *(neck, wind-billow!)* | **💧 Mini Crystal Wishing Pond** on nest + **🪩 Musical Rainbow Fetch Ball** + **🎁 Welcome-Home Gift Bringer**! |
| **Lv 8** | Forever Legend | `7,500 BP` | Golden Rhythm | *(all 8 unlocked)* | **🧙 Wizard Hat** *(hat)* + **🥽 Aviator Goggles** *(face)* | **🌌 Floating Starlight Aurora Arch** on nest + **🎹 Floor Mini-Xylophone** + **🌈 Zoomie & Flight Sparkle Trail**! |
| **Lv 5–8+** | Cozy Keepsakes | `+250 BP` / tier | Endless Keepsake Ceremonies | *(24 named keepsakes / species — Lv 5–8 & Forever Legend!)* | — | Collectible species Nest Keepsakes + orbiting golden firefly motes + emergent Personality Quirk! |

### Complete Tricks & Emotes Catalog (`8` Total)
| Trick ID | Display Name | Unlock Lv | Duration | Animation & Audio Juice |
| :--- | :--- | :---: | :---: | :--- |
| `curious_tilt` | Curious Tilt | Lv 1 | `1.35s` | Puppy head tilt left → blink → curious tilt right (`playCuriousTilt`) |
| `yawn_stretch` | Yawn Stretch | Lv 1 | `1.92s` | Cozy front bow stretch & wide open baby yawn (`playCozyYawn`) |
| `shy_peek` | Peek-a-Boo | Lv 1 | `1.58s` | Ducks shyly behind arms/wings → joyful pop-out grin (`playPeekABoo`) |
| `trick_rawr` | Tiny Rawr | Lv 2 | `1.35s` | Puffs chest, leans forward, dramatic squeaky mini-roar (`playTinyRawr`) |
| `happy_dance` | Happy Dance | Lv 2 | `1.50s` | Bouncy left-right foot-tapping wiggle & arm/wing wave (`playDanceBeat`) |
| `trick_spin` | Happy Spin | Lv 3 | `1.12s` | Joyful 360° tail-chasing spin (`playSpinWhoosh`) |
| `trick_highfive` | High-Five | Lv 4 | `1.20s` | Balances tall and reaches up for a tiny high-five (`playHighFiveSlap`) |
| `trick_serenade` | Sing-Along | Lv 6 | `2.35s` | Melodic 6-note species-voiced song with rhythmic singing head-sway, jaw pulses & floating rainbow notes (`playDinoSerenade`) — harmonizes in **3-part chorus** in Playdate Mode! |

### Complete Wearables Catalog (`23` Total — 3 Mix-and-Match Slots + 1-Tap Full Outfits!)
Wearables live across two unified Cycles-baked KTX2 PBR atlases — `public/assets/models/species_costumes.glb` (the **4 always-available Lv 1 species-exclusive 3-slot costumes**, `12` meshes) and `public/assets/models/wearables.glb` (**8 universal Bond Lv 2–8 classics + 3 Winter Santa pieces**, `12` meshes incl. `wearable_santa_cloak_trike`) — and mount onto **upright counter-rotated anchors** inside `socket_hat`, `socket_neck`, the species-calibrated eye-bridge **`face`** anchor on `head`, or `jaw_beard_upright_anchor` on `jaw` (for `santa_beard`).

In the `👑 Dress-Up` tab (`PlayroomHud` — Handheld & Desktop), items follow an empirical Kids-XR **Spatial Permanence** layout:
- **Top Strip — `✨ Full Outfits` (1-Tap Sets):** Column 0 is always the active dino's tailored **Signature Costume** (1 tap equips/unequips all 3 slots at once!), followed by **🎅 Santa Set** during Winter and a 1-tap **`🧼 Take Off`** pill whenever `≥ 2` pieces are equipped.
- **3 Fixed Body-Part Rows (`🎩 Head`, `🧣 Neck`, `🕶️ Face`):** Visually teaches the 1-item-per-slot rule with zero words; **Column 0** always spotlights the active species' tailored piece, **Columns 1..N** hold universal Bond wearables in fixed ascending unlock order (never shifting across species or seasons!), and **Winter Santa** pieces append cleanly at the trailing end of each row.

#### Species-Tailored Signature Costumes (`12` Pieces — Unlocked Immediately at Lv 1, Always Available!)

| Species | 1-Tap Full Set | `🎩 Head` (`hat`) | `🧣 Neck` (`neck`) | `🕶️ Face` (`face`) |
| :--- | :--- | :--- | :--- | :--- |
| **Baby T-Rex (`rex_baby`)** | **🚒 Rescue Rex** (`rescue_rex`) | `rescue_helmet` — **Fire Helmet** (`wearable_rescue_helmet`, crimson chief dome, yellow rim & brass paw shield) | `rescue_collar` — **Rescue Coat** (`wearable_rescue_collar`, high-vis double-striped crimson capelet & brass clasps) | `rescue_visor` — **Rescue Visor** (`wearable_rescue_visor`, glossy yellow-and-cream open panoramic visor) |
| **Mini Pterodactyl (`ptero_mini`)** | **✉️ Sky Courier** (`sky_courier`) | `courier_cap` — **Mail Cap** (`wearable_courier_cap`, slate-blue winged postman kepi perched ahead of crest) | `courier_satchel` — **Mail Pouch** (`wearable_courier_satchel`, leather chest satchel & rolled parchment scroll clearing wings) | `courier_specs` — **Sky Specs** (`wearable_courier_specs`, antique-brass round navigator specs + flip-down loupe) |
| **Baby Triceratops (`trike_baby`)** | **🤠 Sheriff Bumpy** (`sheriff_bumpy`) | `sheriff_hat` — **Sheriff Hat** (`wearable_sheriff_hat`, curled-brim caramel suede cowboy hat & gold star between horns) | `sheriff_bandana` — **Ranch Saddle** (`wearable_sheriff_bandana`, indigo paisley chest bandana + tooled-leather back saddle with gold stars) | `sheriff_mask` — **Ranger Mask** (`wearable_sheriff_mask`, turquoise-studded leather domino mask above nose horn) |
| **Baby Brachiosaurus (`brachio_baby`)** | **🔭 Stargazer** (`stargazer_cloud`) | `stargazer_beret` — **Star Beret** (`wearable_stargazer_beret`, midnight velvet beret with golden crescent, stars & swaying tassel) | `stargazer_collar` — **Star Collar** (`wearable_stargazer_collar`, pleated indigo & cream ruffle collar with Saturn charm at neck base) | `stargazer_specs` — **Moon Specs** (`wearable_stargazer_specs`, slim golden round specs with corner star accents) |

#### Universal & Seasonal Shared Wearables (`11` Pieces)

| Wearable ID | Display Name | Slot | Unlock Lv | `.glb` Node Name | Availability |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `cozy_scarf` | Cozy Scarf | `neck` | Lv 2 | `wearable_cozy_scarf` | Year-round |
| `explorer_hat` | Explorer Hat | `hat` | Lv 3 | `wearable_explorer_hat` | Year-round |
| `bow_tie` | Bow Tie | `neck` | Lv 4 | `wearable_bow_tie` | Year-round |
| `golden_crown` | Golden Crown | `hat` | Lv 5 | `wearable_golden_crown` | Year-round |
| `star_shades` | Star Shades | `face` | **Lv 6** | `wearable_star_shades` | Year-round |
| `superhero_cape` | Hero Cape | `neck` | **Lv 7** | `wearable_superhero_cape` | Year-round — crimson & gold cape with wind-billow animation during sprints & flight! |
| `wizard_hat` | Wizard Hat | `hat` | **Lv 8** | `wearable_wizard_hat` | Year-round — midnight-indigo starry hat with golden moon & stars |
| `aviator_goggles` | Aviator Goggles | `face` | **Lv 8** | `wearable_aviator_goggles` | Year-round — antique brass goggles with cyan lenses & leather strap |
| `santa_hat` | Santa Hat | `hat` | **Lv 1** | `wearable_santa_hat` | **Winter Season** (`Dec 1 – Feb 28/29`, `?winter=1`) — plush crimson velvet hat with springy pom-pom sway, species-tailored seating & sleigh-bell jingle! |
| `santa_cloak` | Santa Cloak | `neck` | **Lv 1** | `wearable_santa_cloak` *(+ `wearable_santa_cloak_trike`)* | **Winter Season** (`Dec 1 – Feb 28/29`, `?winter=1`) — plush fur-trimmed crimson velvet cloak with Santa belt-buckle clasp & gold sleigh bell (auto-swaps to a custom quadruped Santa Saddle-Cloak on `trike_baby`, narrowed between wings on `ptero_mini`, and pitched cleanly over `brachio_baby`'s back)! |
| `santa_beard` | Santa Beard | `face` | **Lv 1** | `wearable_santa_beard` | **Winter Season** (`Dec 1 – Feb 28/29`, `?winter=1`) — pillowy snow-white Santa beard & curled mustache mounted on `jaw` so it bounces & flexes naturally with roars, chomps, and sing-alongs! |

### High-Bond Starlight Harmony Unlocks (Lv 6–8)
- **🎵 Dino Sing-Along / Serenade (Lv 6):** Trigger from the Tricks bar / Drawer / Quick Ring (`trick_serenade`). Your dino tilts its head up and sings a cute species-pitched pentatonic melody with vibrant rising musical notes — and in **Playdate Mode**, all hatched companions harmonize together in a **3-part chorus**!
- **🪩 Musical Rainbow Fetch Ball (Lv 7):** Automatically upgrades your Fetch Ball to cycle smoothly through glowing rainbow hues and play ascending pentatonic marimba chimes (`playRainbowBallChime`) + rainbow sparkles on every floor, wall, and couch bounce!
- **🎁 Welcome-Home Gift Bringer (Lv 7):** Returning after `5+ min` away prompts your Lv 7+ dino (`GIFT_BRING`) to trot or swoop over carrying a sparkling prehistoric gift (*Star Pebble*, *Meadow Blossom*, *Sky Feather*, or *Cloud Blossom* for `brachio_baby`) in its mouth or talons and drop it at your feet (`playWelcomeGiftDrop`). Tap or pinch the glowing floor gift to collect it for bonus golden hearts!
- **🎹 Interactive Floor Mini-Xylophone (Lv 8):** Place a 6-bar rainbow pentatonic xylophone (`toy_xylophone` in `toys.glb`) anywhere on your floor via Quest 3 Quick Ring, Tablet/iOS **`🎹 Xylophone`**, or Desktop **`Y`**. Poke/click individual rainbow bars yourself — or watch your dinos trot/swoop over (`XYLOPHONE_APPROACH` → `XYLOPHONE_PLAY`) to boop and peck silly melodies with glowing bouncy bars!
- **🌈 Zoomie & Flight Sparkle Trail (Lv 8):** Sprints, hops, dances, and aerial flights leave a gentle trail of shimmering rainbow-starlight motes behind your Forever Legend!

### Picture-Book Stamp Card, Herd Familiarity & Emergent Quirks
- **Picture-Book Stamp Card (`src/ui/stampCardModal.ts`):** Tapping the **💛 Lv badge** on Tablet/iOS/Desktop opens a zero-literacy warm-parchment illustrated card showing 5 Amber + 3 Starlight Heart Gems, Today's 5 Golden Stamp slots, active Milestone Invitation, collected First-Moment Stickers (with warm `🎁` Mystery ribbons for unearned memories instead of lock walls), Nest Keepsakes, and Pairwise Herd Familiarity — plus an instant **`📊`** **Dino Details** view toggle (hidden in Little Explorer 3–6 mode) showing player-friendly AR size & growth, tricks/wardrobe counts, a **Next Stage** unlock preview & milestone tip, plain-English **Today's Guide** for open Golden Stamps, favorite-activity bars explaining the dino's Personality Quirk, and Signature Moves.
- **Pairwise Herd Familiarity (`PlaydateDirector`):** Tracks shared Playdate moments between each pair of hatched species, advancing from **Curious Playmates** → **Best Buddies** → **Pack Family** — celebrated with twin-harmony fanfare (`playHerdTierFanfare`), golden hearts, and a storybook toast!
- **Emergent Personality Quirks:** Based on your dino's lifetime play mix (activating after `6` shared bouts), it crystallizes a signature quirk (**Cuddlebug**, **Spark-Chaser**, **Snack-Lover / Foodie** with eager `1.12×` treat trot, **Little Showoff**, or **Pack Pal**) and announces it with a warm chirp and celebration!
- **Living Body Language, Morph Expressions & Menu ↔ Dino Synergy:**
  - `DinoActor` drives all 4 species' baked morph targets (`happy_smile`, `blink_crescent`, `puff_cheeks`, `brow_fierce`) live alongside natural organic blinking, mood-modulated idle posture/tail-wag speed, hungry lip-lick sniffs, phased chewing cheek-puffs & blissful gulp smiles, Treat #3 visibly slower chewing (`0.68×` mixer speed across all 3 bites + gulp), Treat #4 puffed-cheek full-tummy decline (`full_tummy` bubble, never sleepy `yawn_stretch`!), and eager held-treat/tool anticipation perk-ups (`≤ 50 ms`).
  - `ParticlePool` (`144` slots) renders distinct kid-legible silhouettes (**3D extruded Hearts**, **Musical Eighth-Notes `♪`**, **Sleep `Z` letters**, and **`?` question marks** for unreachable toys) plus soft dust puffs for hops/hideouts instead of reusing generic gold sparkles everywhere.
  - **Bi-Directional Storybook Menu Reactivity & Zero-Text Little Explorer Parity:** Active Golden Desires & Milestones gently beacon their permanent fixed Toy Dock slot (and Quest 3 `QuickRing3D` slot) AND carry the golden visual breadcrumb straight into the exact **Toy Mini-Tray** item or **`🎭 Fun`** tab + gimmick tile without ever reordering buttons; live **Dino Portrait Medallions** and **Off-Screen Peek-a-Boo Bubbles** (2D + Quest 3 3D!) display zero-text activity/desire micro-badges (`💤`, `🙈`, `👀`, `🎁`, `😋`, `❓`, Golden Desire icons); newly unlocked Tricks/Wearables/Xylophone pop an interactive **Picture-Book Celebration** (`👑 Try On!` / `🎪 Try It!`) with pulsing `NEW` (or `✨` in Little Explorer) breadcrumbs into `🎭 Fun`; and **Little Explorer (Ages 3–6)** mode delivers **100% play & gimmick parity** with zero English words across Entry Screen, Playroom HUD, instant Toy Bubble Trays, Storybook SVG `🎭 Fun` tiles, Picture-Book Stamp Card, Off-Screen Bubbles, AR Placement prompts, Egg Tap Lure, and sanitized picture-story toasts!

---

## 4. Shared Core Interactions & Gimmicks (All 4 Species)

### 4.1 Petting & Belly Tickling
- **Touch Zones:** Lightweight bone-bound spherical colliders on `head` (**Head Pat**), `jaw` (**Chin Rub**), and `spine` (**Belly Tickle**).
- **Feedback:**
  - *Head / Chin:* Closes eyes into happy crescents (`pet_purr`), leans gently into your hand, emits floating heart particles, warm purr SFX, and gentle Touch Plus haptics (`pet` category, `CARE_TOUCH` pillar — completed bout `≥ 1.5 s` / `18 cm`).
  - *Belly:* Squirming giggle animation (`tickle_squirm`), playful giggle chirps, rapid hearts (`pet` category).

### 4.2 Feeding, Phased Bite Animations & Fun Treats (3D Hand-Feeding + Floor Toss)
- **3D Mouth-Height Reach & Hand-Bite Magic (Quest 3 AR):** Holding a treat at chest height makes the dino trot over and **wait politely looking up at your hand** (`0.4s` grab grace + vertical reach check `treat.y <= dino.y + 0.44 * scale`). Lower your hand to its snout so it takes **visible sculpted bites straight out of your fingertips** (with per-bite controller haptic taps and flying crumbs; pulling your hand away mid-eat smoothly detaches the remaining piece to the dino's mouth so the meal never aborts!).
- **Synchronized 48-Frame Phased Eating (`getTreatEatingSpec()` + `eat_chomp` / `neck_stretch`):** All 4 species share frame-accurate 48-frame (`2.00 s` @ 24 fps) chomp clips (`f8` / `f19` / `f31` jaw snaps + `f35` chin-up gulp toss + `f41` crescent-eye settle) paired with **10 sculpted bite-stage meshes** in `toys.glb`, directional treat-colored crumbs/juice/leaf bursts (`burstFoodCrumbs`), distinct per-bite tactile audio (`playTreatBite` + `playGulp`), and live `puff_cheeks` → `happy_smile` + `blink_crescent` facial morphs!
- **Treat Varieties (`feed` category, `FEED` pillar; `0.68×` blissful slow-chew on Treat `#3` & puffed-cheek full-tummy decline on Treat `#4`):**
  1. **Prehistoric Berry (`berry` — 3 bites):** Whole berry → scalloped bite revealing juicy pink flesh (`toy_berry_bite_1`) → leafy berry cap (`toy_berry_bite_2`) → happy gulp, with crimson/rose juice droplets and wet juicy pop audio (`-0.35` hunger).
  2. **Crunchy Dino-Biscuit (`biscuit` — 3 bites):** Whole paw-embossed bone → curved cartoon bite-arc exposing golden crumb (`toy_biscuit_bite_1`) → final crunchy bone stub (`toy_biscuit_bite_2`) → gulp, with tumbling golden crumbs and loud crisp crunches (`-0.35` hunger).
  3. **Spicy Volcano Pepper (`pepper` — 1 cheeky tip-bite → SNEEZE!):** Snaps off the fiery chili tip (`toy_pepper_bite_1` exposing bright orange core & yellow seeds!) for a `0.33 s` wide-eyed spicy realization beat, then inhales (`sneeze_inhale`) and unleashes an adorable **ACHOO!** (`sneeze_puff`) with a cartoon smoke/ember cloud (`burstSneezePuff`) and tiny backward hop!
  4. **Silvery Prehistoric Fish (`fish` — 2 ground bites or 1 mid-air gulp):** Ground/hand-fed fish chomps cleanly to a coral-salmon fillet tail-half (`toy_fish_bite_1`) → final gulp; mid-air `ptero_mini` catches briefly flash the wiggling fish tail sticking out of its beak (`0.45 s`) during its triumphant glide!
  5. **Crunchy Leafy Fern (`fern` — 3 bites, Trike favorite `-0.45` hunger):** Full 6-pair frond → half-munched 3-pair frond (`toy_fern_bite_1`) → bare stem with 1 lone leaflet (`toy_fern_bite_2`) → gulp with emerald leaf confetti.
  6. **Treetop Leaf-Branch (`leaf_branch` — 3 bites, Brachio high-reach favorite `-0.45` hunger):** Full 7-leaf canopy branch → half-stripped branch (`toy_leaf_branch_bite_1`) → comedic bare twig with 1 lone leaf (`toy_leaf_branch_bite_2`) → skyward gulp synced to Brachio's 48-frame `neck_stretch`!

### 4.3 Room-Bouncing Fetch
- **Physics:** Toss the **Glowing Soft-Ball** (`toy_ball`) with a cozy indoor speed cap (`4.4 m/s`). It bounces realistically off the floor, real room walls, `BlockedGrid` / OBB obstacles, and couch/table surfaces with impact-scaled bounce audio.
- **Situation-Aware Behavior (`FETCH_CHASE` / `FETCH_RETURN`):**
  - **Wall-Ricochet Heel-Skid Brake:** When a wall bounce flings the ball sharply behind a sprinting ground dino, it slams on the brakes (`stalk_crouch` + `skid_brake` backward brace + `fetch_skid_brake` dust puff) and pivots cleanly back after it!
  - **Bounce & Aerial Snatches:** Ground dinos leap (`pounce` / `neck_stretch`) to snatch high-bouncing balls out of mid-air, while `ptero_mini` takes wing (`fetchFlying`) to scoop bouncing or distant balls mid-flight with `fish_lunge_snap`!
  - **Proud Prance & Drop-Bow:** Carries the ball proudly back (`parade_march` on ground, swoop-in for `ptero_mini`), gives a cute **`playful_bow`** at your feet to set the ball gently down, and springs into `HAPPY_HOP` (`fetch` category, `PLAY` pillar).
- **Easy Re-Grab:** The resting dropped ball highlights when hovered and can be picked straight back up via direct reach, standing distance-pinch (Quest 3), tap (Tablet), or click (Desktop).

### 4.4 Floating Firefly Chaser
- **Behavior:** Summon a warm glowing **Prehistoric Firefly** (`toy_firefly`) with a golden point light and dust trail that hovers `~15 cm` above whatever real floor, couch, or coffee table your finger/cursor aims at.
- **Situation-Aware Pounce Loop (`FIREFLY_STALK` / `FIREFLY_POUNCE`):**
  - **Kitten Butt-Wiggle & Snout-Stare Comedy:** Stalks low (`stalk_crouch`) into strike range and revs up a playful `<= 1.45 Hz` kitten **`butt_wiggle`** tail/hip coil before springing — or freezes into an adorable cross-eyed **`nose_stare`** (`curious_tilt`) if you hover the firefly right on its snout!
  - **Hit vs. Near-Miss Whiff Giggle:** Springs into a joyful pounce (`pounce`, `fireflies` category, `PLAY` pillar), or — if you playfully zip the firefly high away mid-pounce — tumbles into a comical **whiff giggle** (`tug_tumble` on `rex_baby`, `startle_giggle` on other species + `firefly_whiff_giggle` dust puff & belly laugh)! Leading the firefly onto a couch prompts ground dinos to hop up after it.

### 4.5 Beckon, Tricks & Couch/Table Hopping
- **Beckon:** Pinch/tap/click any reachable floor or elevated furniture spot to call your dino over (with sparkle target feedback).
- **Couch & Table Hopping:** Horizontal furniture surfaces `0.16–0.82 m` high and `≥ 0.25 m²` register as `HopSurface`s. Ground dinos pathfind to a perimeter launch point, look up at the cushion during a crisp `0.28 s` crouch-and-wiggle launch coil (`stalk_crouch` + `hop_coil`), play `jump_up` along a parabolic arc (`hide_seek` category, `PLAY` pillar), explore the couch top, and hop cleanly down (`jump_down`).
- **Living Idle Personality:** Between toys, calm floor wanders dynamically adapt to mood — curious/hungry dinos stroll nose-down in a gentle `sniff_explore` bob, while playful dinos burst into joyful `zoomie` sprints that cap off with an excited hop!
- **Tricks:** Trigger any unlocked trick from the Quick Ring, Tablet Fun Drawer, or Desktop HUD (`trick` category, `EXPRESS` pillar). Tapping the dino directly triggers an excited `HAPPY_HOP`.

### 4.6 Floating Soap Bubbles Toy (`BubbleSim` + `BUBBLE_CHASE` / `BUBBLE_POP`)
- **Zero-GC Rainbow Bubble Pool:** Blows up to `16` simultaneous iridescent floating soap bubbles across 3 cozy size tiers (`small 3.8 cm`, `medium 5.4 cm`, `giant 7.5 cm`) with buoyant drift, sinusoidal sway, and direct player fingertip/tap popping (`playBubblePop`).
- **Species- & Size-Aware Reactions:**
  - `rex_baby` chases reachable low bubbles (`≤ 0.78 m`), gives compact nose-boops to `small` bubbles, leaps (`pounce`) at `medium` bubbles, and bursts into a comical *"popped right on my nose!"* surprise giggle (`startle_giggle` + `bubble_surprise`) when popping `giant` bubbles!
  - `ptero_mini` takes wing and snaps high ceiling bubbles (`0.45–2.25 m`) mid-flight with `fish_lunge_snap` + elastic catch-pop bursts!
  - `trike_baby` trots after low & giant bubbles (`≤ 0.64 m`), gently **nose-horn boops** (`spar_boop`) them, and giggles in surprise (`startle_giggle`) on `giant` bubble pops!
  - `brachio_baby` stretches its long neck tall (`≤ 0.94 m`, `neck_stretch`) to pop player-blown bubbles, puffs its cheeks up (`bubble_puff_inhale` + `puff_cheeks` morph) in a skyward inhale wind-up, AND blows **3 giant shimmering soap bubbles** right back into the room (`brachio_bubble_puff`, tagged `spawnedBy: 'brachio_baby'` so players & Playdate buddies can pop them without triggering an endless Brachio self-chase loop)!
- **Bonding v3:** Counts toward the `bubbles` category (`PLAY` pillar — requires a completed bout of `≥ 3` popped bubbles, awarding `14` base BP + `PLAY` digestion synergy for `feed`!).

### 4.7 Diegetic Zero-Text Thought Bubbles (`ThoughtBubble3D`)
- While calm (`IDLE`, `WANDER`, `APPROACH_PLAYER`, `HIGH_ROOSTED`, `WALL_CLINGING`, `HAND_PERCHED`), dinos with a strong dominant mood (`≥ 0.56`) gently pulse a floating zero-text cartoon cloud from a **29-icon concrete atlas** (`food_berry`/`food_fish`/`food_fern`/`food_leaves`, `play_ball`/`play_bubbles`/`play_melon`/`play_ring`/`play_firefly`/`play_hide_seek`/`play_sky_hoops`/`play_hand_perch`/`play_snowball`/`play_tug_rope`/`play_toy_basket`, `pet_heart`/`groom_brush`, `sleep_moon`, `trick_star`/`music_note`/`wearable_hat`, `full_tummy`, `confused_blocked` `?`, and Playdate `buddy_hi`/`buddy_spar`/`buddy_party`/`buddy_pass`/`buddy_band`), cleared dynamically above tall hats, Triceratops frills, and Brachiosaurus's dome!
- **True Golden-Haloed Desire & Milestone Bubbles:** Every `3–4 min` (max `4/day`, auto-rotating after `105 s` and filtered by room capabilities like scanned hideout tables), your dino displays a **golden double-ring halo + rotating sparkle stars** around its **Desire Bubble** (`+15 BP` flat when fulfilled!) or **Guided Milestone Invitation**, simultaneously lighting a gentle golden beacon on the matching permanent fixed Toy Dock / `QuickRing3D` slot!

### 4.7B Portable Woven Toy Basket & 4 Kid-Delight Basket Toys (`toy_basket.glb`, `ToyBasketSim`, `BASKET_TOY_APPROACH` / `BASKET_TOY_PLAY`)
- **Living Room + Portable AR Placement:** Automatically placed on the right rug edge in the **3D Living Room** (seamlessly replacing the legacy static wicker basket mesh once loaded) AND auto-placed at a walkable, furniture- and nest-clear spot near your Cozy Floor Nest in **Meta Quest 3, Android ARCore, iOS Camera AR, and Photo Playroom** (`computeDefaultArBasketSpot`). Players can also summon/relocate or pop toys directly via **`🎭 Fun → Play → Toy Basket`**, Quest 3 **`QuickRing3D`** Toy Basket wing slot, or by tapping/poking the 3D basket directly!
- **Autonomous Dino Basket Picking (`room_toy_basket` + `basket_toy_pick`):** Whenever the basket is placed (Living Room or AR) and no basket toy is already out, calm dinos autonomously trot over, rummage in the basket, and pop out a species-weighted non-repeating toy onto the floor to play with!
- **4 Sculpted KTX2 Basket Toys (all visibly peeking above the basket rim; whichever toy pops out leaves the rim until tucked back after `14 s` of rest):**
  1. **🐥 Squeaky Rubber Duck (`squeaky_duck`):** Squishy squash-and-stretch bounces + pitch-varied rubber-ducky squeaks (`playRubberDuckSqueak`); **T-Rex** terrier-shakes & drops, **Ptero** talon-snatches & squeak-drops, **Trike** horn-boops it skidding across the floor, and **Brachio** curious-nuzzles with a `startle_giggle`!
  2. **🎈 Keepy-Uppy Balloon on Golden Star Weight (`keepy_balloon`):** Low-gravity slow-mo Keepy-Uppy physics (`<= 1.1 Hz` bob) with a 1-draw-call flexing satin ribbon + ascending pentatonic boing chimes (`playBalloonBoing`) and rainbow sparkle streak celebrations at **3 / 5 / 8** bounces! All 4 species bat it skyward alongside players.
  3. **🎪 Musical Jack-in-the-Box (`jack_box`):** Grounded painted wooden box with a spinning brass crank, 6-note escalating celesta wind-up (`playJackBoxWindNote`), rear-hinged lid flying open `-112°`, and elastic spring-popped smiling sun-jester puppet (`playJackBoxPop`) that triggers room-wide Playdate **`startle_giggle`** (and Rex `trick_rawr`) comedy across every nearby dino!
  4. **🧸 Cozy Snuggle Plushie (`cuddle_plush`):** Knitted periwinkle mini plushie with a stitched heart belly; dinos scoop it gently into their mouth or talons, trot proudly over to you or the Cozy Floor Nest, drop it with chimes (`playPlushieCuddleChime`), and lean into a warm `cuddle_nuzzle` with floating hearts!

### 4.8 Under-Table Hideout & Peek-a-Boo Lurking (`HIDE_APPROACH` → `UNDER_HIDE` → `UNDER_PEEK` → `HIDE_POUNCE_OUT`)
- **Spatial Detection (`HideoutSpot`):** Our 12-strata 2.5D spatial mapper (`src/core/spatial/`) automatically identifies open clearance underneath real scanned tables and desks (`0.40–0.92 m` tabletops with clear under-space) — as well as the coffee table in Desktop Preview.
- **Tabletop-Only Occlusion Slabs:** On Android ARCore & Meta Quest 3, each detected table mounts an invisible **tabletop-only depth-mask slab** (`renderOrder = -1`) so ground dinos (`rex_baby`, `trike_baby`) visibly vanish beneath the tabletop when viewed from above while remaining visible underneath from a crouched eye-level!
- **Peek-a-Boo Loop:** Ground dinos (`rex_baby`, `trike_baby`) either wander underneath autonomously or go on command (**`🙈 Table Hide`** in Tablet `🎭 Fun` / **`X`** on Desktop), crouch tucked inside (`UNDER_HIDE`), then scoot forward to **peek out from the table edge facing you** (`UNDER_PEEK`). Tapping, calling, petting, or luring them triggers a joyful **Peek-a-Boo pounce out** (`HIDE_POUNCE_OUT`, `hide_seek` category in the `PLAY` pillar!). *(Tall `brachio_baby` stays grounded and redirects `hideUnderTable` to **Over-Table Peek**, craning its long neck over the tabletop instead!)*

### 4.9 Multi-Dino Playdate Mode 2.0 (`displayMode: 'custom' | 'all'` + `PlaydateDirector`)
- **Choose-Your-Herd Friends Picker (`🐾 Friends`):** Once **2 or more** species are hatched, open the **`🐾 Friends`** picker tray on the Entry Screen, Tablet/iOS Top Bar, Desktop Top Bar (or poke the **4-Orb Friend Arc** on Quest 3's Quick Ring!) to invite or dismiss *individual* hatched dinos (`1`, `2`, `3`, or `All` — with 1-tap **`🐾 All`** and **`1 Solo`** shortcuts, 100% picture-only in Little Explorer 3–6 mode). Newly invited buddies pop in beside the nest with an elastic bloom & eager `BUDDY_GREET`; dismissed buddies turn to face you with a cute `wave_hello` goodbye before twinkling away!
- **Lead Dino Focus:** Petting, tapping, or switching to any in-room dino smoothly focuses it as your Lead Dino (pulsing a brief 1.2 s species-tinted floor ring), while shared toys attract everyone and species-exclusive gestures auto-route to the matching species.
- **Player-in-the-Loop Multi-Dino Co-Play Games:**
  - **🎾 Dino Pass-Around Fetch (`BUDDY_PASS`):** When a ground dino catches your thrown Fetch Ball in Playdate, it telegraphs (`≥ 350 ms`) and **passes the ball to a ground buddy** with species flair (`rex_baby` bouncy snout-bat, `trike_baby` crisp low horn-nudge, `brachio_baby` high-arc dome-boop) before bringing it back to you! **Tap or pinch any waiting ground buddy mid-rally** (Desktop, Tablet, or Meta Quest 3) to call the next pass straight to them for an ascending pentatonic Pass Combo!
  - **🤝 Group Cuddle Chain & Slow-Pet Lullaby (`BUDDY_CUDDLE_JOIN`):** Petting one dino pulls up to 2 nearby calm buddies right beside it to lean in for multi-dino sweep cuddles; **slow gentle strokes** (`< 0.45 m/s` for `~2.6 s`, E7 *Slow Light* pattern) shimmer with calm `~0.4 Hz` breathing & lullaby hums and tuck the huddled group into a **synchronized Cozy Nest Cuddle-Pile Nap**, while **fast belly tickles** spark a contagious giggle-dance ripple!
  - **🥁 4-Piece Dino Band Jam (`band_instruments.glb` + `band_jam` NLA clip + `bandJamMusic.ts` live 120 BPM score, Bond Lv 1!):** Summon your dino band (`Z` on Desktop, `🥁 Band Jam` in `🎭 Fun`, or grab & shake the hand-held **Dino Tambourine** `toy_tambourine` on Meta Quest 3!). After a cheerful 3-tap acoustic count-in, a live **120 BPM 8-bar C-Major Storybook Band Song** (`C – G – Am – F` across two upbeat sections, 3D stereo-panned to each dino!) layers dynamically based strictly on which dinos are in your room and arrived at their sculpted KTX2 instruments: **Baby T-Rex** drums syncopated **Twin Jungle Bongos** (`inst_rex_bongo`, low/high/slap + playful vocal barks), **Baby Triceratops** grooves on a **Tripod Tambourine Stand** (`inst_trike_tambourine`, backbeat thumps & shimmering brass zills), **Baby Brachio** sweeps her long neck across a tall **Golden Bamboo Chime Tree** (`inst_brachio_chimes` + plush upright-bass foot-stomps & floor ripples), and hovering **Mini Pterodactyl** soars through a catchy pentatonic melody on its beak-held **Golden Bamboo Pan-Flute** (`inst_ptero_panflute`, breathy vibrato + avian trills)! Press `Z` / shake your Quest 3 tambourine for sparkling **Conductor Accents**, **tap any dino or its instrument** to gently duck the band while it shreds a showstopping **Solo Riff**, and enjoy a warm **"Ta-Da!" G → C Finale Cadence** + happy dino cheers when the set wraps up!
- **All-6-Pairs Species Chemistry + Player Jump-In Hooks (`playdate` category, `COZY_SOCIAL` pillar + Pairwise Herd Familiarity):**
  - **T-Rex ↔ Triceratops Play-Spar Duel (`BUDDY_SPAR`):** Trike scrapes its foot (`spar_paw`) while T-Rex crouches (`stalk_crouch`), then both dash for a gentle nose-boop & giggle hops — **tap either dino mid-spar** to jump in for a **3-Way Victory High-Five**!
  - **Brachiosaurus ↔ Mini Pterodactyl Sky-High Nose Boop (`BUDDY_SKY_BOOP`):** Ptero swoops up to hover eye-level beside Brachio's dome (`floorY + 0.56 m`) while Brachio stretches its neck for an airborne nose-boop & harmonic duet trill!
  - **Mini Pterodactyl Low Flyby & "Chase My Shadow" (`BUDDY_FLYBY`):** Ptero banks low (`floorY + 0.72 m`) over a ground buddy chasing its shadow — **swipe a Thermal Updraft or blow Soap Bubbles** during the flyby to boost Ptero into a **Turbo Barrel-Roll** + buddy cheers!
  - **Brachiosaurus Bubble Fountain & Melon Bowling Cheer Squad (`BUDDY_CHEER`):** Blowing 1 bubble at Brachio triggers its 3 giant bubbles for buddies to leap-snap & horn-boop alongside you; nearby buddies watch and erupt into spins when Trike lands a Melon Bowling strike!
- **Contagious Social Chains, Playdate Joy Pack Animations & Classic Tools:**
  - **8 Dedicated Playdate Joy Pack Clips (`buddy_boop`, `buddy_cheer`, `parade_march`, `photo_pose`, `startle_giggle`, `cuddle_nuzzle`, `pass_toss` across all 4 species + Ptero `sky_boop_hover`) + Mutual-Gaze & Tail-Wag Sync:**
    - **Friendly Snout-Boop Greetings (`BUDDY_GREET` → `buddy_boop`):** Buddies lock eyes at each other's true species head height, lean in for a tender crescent-eye cheek/snout nuzzle (Trike tilts its horn sideways, Brachio bows in a graceful swan curve, Ptero folds wings for a beak-boop), and pop back in a delighted recoil hop!
    - **Excited Cheer Squad (`BUDDY_CHEER` → `buddy_cheer`):** Seamless looping cheerleader bounce/prance (also used as a crisp `420 ms` receive-pass anticipation cue in Pass-Around Fetch!) with synchronized tail-wag resonance (`≤ 1.25 Hz`) across Playdate buddies.
    - **Follow-the-Leader Conga Parade (`BUDDY_PARADE` → `parade_march`):** Bouncy high-stepping conga prance on ground dinos + banking sky-parade wave-glide on hovering Mini Pterodactyl!
    - **Gather Herd & Group Pose (`BUDDY_GATHER_POSE` → `photo_pose`, `J` / Quest 3 Clap + 📷 Save Photo):** Waits cleanly until every companion (including a taking-off Pterodactyl!) reaches formation, then triggers a staggered signature **"Say Cheese!"** pose with a crisp single-eye cheeky wink (`eyelid_L`, random ambient blinks suppressed) — Rex puffed-chest arm flex, Ptero hovering Royal Wing-Flare Salute, Trike grounded 3-leg heroic paw salute, Brachio heart-curve swan curtsy!
    - **Spicy Pepper Sneeze Chain (`pepper_startle` → `startle_giggle`):** Nearby buddies turn straight toward the sneezer with a 3-beat Pixar comedy reaction — comical wide-eyed startle pop-back → curious realization head-tilt → relieved crescent-eye double belly-giggle!
    - **Group Cuddle Chain (`BUDDY_CUDDLE_JOIN` → `cuddle_nuzzle`):** Arriving cuddle buddies lean warmly sideways cheek-to-shoulder in a soothing `0.67 Hz` crescent-eye purr sway (Rex tucks tiny arms warmly, Trike angles horns gently aside, Brachio drapes its long neck softly, Ptero folds wings sleekly).
    - **Dino Pass-Around Fetch (`BUDDY_PASS` → `pass_toss`):** Continuous 30-frame wind-up → `0.42 s` species-styled pass launch (Rex bouncy snout-bat, Trike crisp low horn-scoop, Brachio high-arc dome-boop, Ptero beak-lob) → proud watch-it-fly follow-through!
    - **Brachio ↔ Ptero Sky-High Nose Boop (`BUDDY_SKY_BOOP` → Ptero `sky_boop_hover`):** Upon reaching eye-level beside Brachio's dome, Mini Pterodactyl shifts into a buoyant wing-heart hover-boop loop with crescent-eye duet trills!
  - Also includes **Contagious Yawn → Cuddle-Pile Nap**, **Copycat Tricks & Buddy High-Five**, **Soft Personal-Space Separation (`0.44 m`)**, **Playful Zoomie Tag (`BUDDY_PLAY`)**, **Staggered Group Chorus (`🎉 Party Dance`)**, **Amber Buddy Gifting**, and **🧺 Picnic Snack Scatter (`K`)**.
- **"Saturday Morning Cartoon" Playdate Stories & Curiosity Contagion (`src/core/gameplay/playdateStories.ts`):**
  - **Curiosity Contagion:** When one dino autonomously investigates an interesting spot in the room, nearby calm buddies pick up the broadcast and wander over to peek too (with loop-proof guards so directed stories never cascade endlessly).
  - **6 Role-Based Multi-Beat Vignettes** (casting any species matching roles like `can_fly`, `grounded`, `bold`, `mischievous`, `gentle`, `curious` — zero hardcoded species walls!):
    1. **Under-Table Peek-a-Boo Ambush (`peekaboo_ambush`):** A cheeky buddy hides under a scanned table while another trots curiously near — then *POP!* out jumps the ambusher for a startle-and-giggle payoff!
    2. **Sky Tease (`sky_tease`):** A cheeky flyer and grounded buddy share a playful face-off wiggle, hop, and friendly boop with sparkling hearts.
    3. **"Look What I Found!" (`look_what_i_found`):** One curious dino discovers a room spot and calls a buddy over for a shared sniff-and-hop celebration.
    4. **Tiny Roar Oops (`tiny_roar_oops`):** A bold dino puffs up for a dramatic mini-roar, startles a friend, then both burst into giggles.
    5. **"Pet Me Too!" (`pet_me_too`):** When you pet one dino, a nearby buddy trots up with a heart bubble nudging politely for its turn!
    6. **Empathy Check-In (`buddy_check_in`):** After a buddy sneezes from a Spicy Pepper or tumbles backward in Tug-of-War, a gentle friend trots over to check in with a warm sniff and cozy `cuddle_nuzzle` with hearts!
  - **Open-Door Player Join & Zero-Orphan Safety:** Petting or tickling any dino mid-vignette smoothly lets you cuddle it while its released buddies pop a delighted celebration hop — no dino is ever left frozen waiting for an interrupted partner.

### 4.10 Winter Season Gimmick: Snowball Fight, Build-a-Snowman & Full Lv 1 Santa Outfit (`SnowballSim` + `Santa Hat/Cloak/Beard`, Dec 1 – Feb 28/29)
Automatically active during **Winter Season** (`Dec 1 – Feb 28/29` local time, or testable year-round via `?winter=1` / `?winter=0` in `src/core/domain/seasons.ts`), bringing a zero-GC 4-slot **Snowball** toy (`toy_snowball`) + melting floor frost patches + **Mini AR Snowman** (`src/core/sims/snowballSim.ts`, `src/render/toys/snowballRenderer.ts`) alongside the full 3-slot Lv 1 **Santa Outfit** (`santa_hat`, `santa_cloak`, `santa_beard` — all non-destructively tucked away outside winter):
- **Soft Powdery POOF vs. Rolling Snowballs:** Fast throws burst into fluffy snow clouds & melting floor frost patches, while gentle floor throws roll across the room inviting each dino to react with its own signature comedy!
- **🦖 Baby T-Rex (`rex_baby`):** Alternates hilarious **Brain-Freeze Chomp** (chomps a rolling snowball → shivering brain freeze → crystalline **frosty-mist ACHOO!**) and **Puppy Snow-Kick** (bats snowballs back at you!). A direct snow-boop sticks a cute **snow puff on its snout** until it tilts curiously and sneezes a snowball right back!
- **🦕 Baby Triceratops (`trike_baby`):** Head-pushes rolling snowballs into a **Cartoon Growing Giant Snowball** (`4.4 cm → 15.5 cm`) with crunching snow trails until it explodes in a giant snow confetti burst! A direct snow-boop skewers a **Snowball Horn-Kebab** right onto its nose horn before it shakes its frill and **flings it flying back at you!**
- **🦅 Mini Pterodactyl (`ptero_mini`):** Swoops to snatch snowballs in its talons as a cheeky **Snowball Bomber** (climbing overhead above you — or above a Playdate buddy! — to drop snow showers from the sky), OR slices high fast throws in a **Mid-Air Snow Shred** glittering snow curtain!
- **🦒 Baby Brachiosaurus (`brachio_baby`):** Catches tossed snowballs as a frosty **`brachio_neck_snow_ring`** snow-collar right around its long neck before shaking off a glittering snow shower (`snow_neck_shake`), and flattens completed Mini AR Snowmen with a joyous **`stomp_dance`**!
- **Snowball Fight Frost Splash:** Whenever a dino kicks, flings, or bombs a snowball back near your camera/headset, cute brief **frosty edge snowflakes** sparkle for `1.5 s` before melting (zero vision blocking; 3D snow flurry on Quest 3).
- **Build-a-Snowman & Dino SMASH (`SNOWMAN_SMASH`):** Tossing or rolling **3 snowballs** near the same spot (or letting Triceratops pop a giant snowball!) visibly stacks a 3-stage **Mini AR Snowman** (base mound → torso, buttons, twig arms & red scarf → smiling head with coal eyes & orange carrot nose). The moment it's complete, your dino locks on, crouches/paws, and **charges, pounces, or dive-bombs straight through it** in an epic snow explosion!
- **Bonding v3:** Snowball reactions & Snowman Smashes route cleanly through the `PLAY` pillar (`aerial_melon` category) and celebrate with sleigh-bell & winter chimes.

---

## 5. Baby T-Rex Signature Gimmick: 🪢 Dino Tug-of-War Rope (`TugRopeSim` + `tug_pull` / `tug_tumble`)

Unlocked immediately at **Lv 1** as `rex_baby`'s signature Play Toy (Fixed Dock Slot 2 `Play Toy` → `['tug_rope', 'ball']`, Quest 3 Quick Ring Slot 4, Desktop `R` key):
- **Live Flexing Braided Rope (`toy_tug_rope` + `toy_tug_knot`):** Renders a zero-GC 14-segment Bishop-frame braided coral-hemp-teal catenary cord connecting your live hand/cursor to Rex's `socket_mouth` (sagging gently when slack, snapping taut with AR-safe elastic vibration `≤ 1.35 Hz` when pulled!).
- **Stalk, Clamp & Terrier Pull (`TUG_APPROACH` → `TUG_PULL`):** Wiggle or hold the rope near T-Rex → it pops a `play_tug_rope` Thought Bubble, drops into a `0.34 s` stalking crouch, and clamps on (`playTugBite`) into a seamless `tug_pull` terrier head-shake loop with `brow_fierce` squints, muffled puppy *"grrr-rawr!"* growl-creaks (`playTugGrowlCreak`), Touch Plus tug haptics, heel-skid floor dust puffs, and playful front-end tiptoe lift when lifted slightly on Quest 3!
- **Two Hilarious Endings (`PLAY` pillar, `tug_rope` → `aerial_melon` category + `first_signature_triumph` milestone):**
  1. **Pull Taut to Pop Free (`tug_player_pop_win`):** Tug steadily or wiggle energetically to peak the tension meter → the rope snaps free with a cartoon rubbery **BOING!** (`playTugPopBoing`), golden hearts, and a startled happy-hop!
  2. **Let Go Mid-Tug (`TUG_TUMBLE` → `TUG_RETURN`):** Release your finger/mouse/pinch mid-tug → Rex loses balance and **tumbles backward onto its cushioned rump** (`tug_tumble` 48f / `2.00 s`) with a goofy butt-plop thud & dust burst (`playTugTumblePlop`), blinks in surprise, springs back up beaming, and trots the rope proudly back to your feet for Round 2!
- **Playdate Chemistry:** Nearby buddies watch and cheer (`BUDDY_CHEER`) during your tug and burst into contagious `startle_giggle` laughs when Rex tumbles! Dropping the rope on the floor in Playdate Mode near a calm ground buddy (`trike_baby` or `brachio_baby`) triggers an autonomous **Dino-vs-Dino Tug-of-War** (tap/grab mid-tug to jump right in!).

---

## 5A. Mini Pterodactyl-Exclusive Aerial & Falconry Gimmicks (`7` Traits)

All 7 traits below are exclusive to flying species (`ptero_mini`). See [CONTROLS.md](./CONTROLS.md) for the exact gesture/button for each on Quest 3, Android/iOS, and Desktop!

### #1 — Situational Mid-Air Fish Catch (`AIR_FISH_INTERCEPT` → `AIR_FISH_CELEBRATE`)
- **Prop:** Iridescent **Silvery Prehistoric Fish** (`toy_fish` in `toys.glb`) simulated with cinematic floaty gravity (`-4.0 m/s²`), camera-frustum-safe arcs in screen views (`computeScreenFramedFishThrow`), and shimmering water droplets.
- **Situational Choreography:** Adapts live to `ptero_mini`'s 3D position relative to the tossed fish across **4 distinct aerial maneuvers**:
  - **Peregrine Dive Stoop (`dive_stoop`):** From high cruise or a High Roost above the fish, tucks wings into a sleek swept-back falcon delta (`fish_dive_stoop`) with an airy dive-whoosh (`playFishDiveWhoosh`), rockets down at `1.98×` speed, flares wide to air-brake & snap (`fish_lunge_snap`), and pulls out into a **360° celebratory victory barrel roll**!
  - **Ground / Perch Spring-Leap (`sky_leap`):** Launches explosively off the rug, sofa, or hand with a brisk `takeoff` vault surge (`1.38×` wingbeat urgency) straight up into the fish's apex!
  - **Banked Cross-Room Swoop (`bank_swoop`):** Carves a curved raptor pursuit arc with expressive wing-banking roll before locking onto the strike line (`fish_lunge_snap`).
  - **Reflex Hover Snatch (`hover_snatch`):** Instantly snaps open-beak into `fish_lunge_snap` when a fish is tossed right beside it.
- **Post-Catch Skyward Gulp (`AIR_FISH_CELEBRATE` → `fish_gulp_soar`):** On impact (`playFishCatchSnap` + water-droplet & gold sparkle burst + snappy elastic wing-surge pop), `ptero_mini` arcs gracefully back into view holding the wiggling fish tail (`socket_mouth`), whips its head skyward to mini-toss & swallow the fish down its gullet (`fish_gulp_toss` + `playGulp` + `puff_cheeks` & `blink_crescent`), lets out a beaming victory chirp, and settles seamlessly into `fly_glide` (`-0.42` hunger, `feed` category). (If the fish hits the floor first, it still swoops down to eat it.)

### #2 — Bare-Hand Thermal Updrafts (`THERMAL_SOAR`)
- **Visual:** Conjures a swirling translucent 5-ring rising air column (`0.56 m` radius, `8.5 s` duration) with ascending golden-cyan sparkles and wind-whoosh audio (`playThermalWhoosh`).
- **Behavior:** The pterodactyl banks into the column, locks its wings wide in `fly_glide`, spirals effortlessly skyward, and performs a celebratory **360° barrel roll** near the top (`playBarrelRollTrill`, `aerial_melon` category).

### #3 — Floating Aerial Sky Hoops (`HOOP_RUN`)
- **Visual:** Zero-GC pool of up to **3 glowing golden-cyan Sky Hoops** (`0.34 m` radius) placed individually in Quest 3 AR or as a 3-hoop aerial course on Tablet/Desktop.
- **Behavior & Escalating Stunts:** Uses a **2-stage flight path** (aligns perpendicular to the hoop normal, then rockets through the center in a sleek swept-wing **`fish_dive_stoop`** bullet-tuck) and chains automatically into the next unpassed hoop with escalating showmanship: **Hoop #1** knife-edge wing-dip, **Hoop #2** steep acrobatic bank-carve, and **Hoop #3+** full celebratory **360° corkscrew barrel roll** (`thermal_barrel_roll`)!
- **Combo Feedback:** Each pass fires ascending musical chimes (`playHoopWhooshChime(combo)`), bursts golden-cyan rings, extends a `6.5 s` combo timer, and awards Bonding v3 `aerial_melon` progress (`PLAY` pillar).

### #4 — Falconry Clap Recall, Two-Hand Shuttle & Boomerang
- **Bare-Hand Clap Recall (`CLAP_RECALL`):** Clapping both open palms together in Quest 3 AR (detected purely via hand-tracking closing velocity `> 0.85 m/s` within `< 8.8 cm` — **zero microphone permissions needed!**) triggers an answering raptor shriek (`playClapRecallShriek`) and an urgent swoop straight back to your face (or directly onto an offered palm!).
- **Dual-Hand Perching (`APPROACH_HAND_PERCH` → `HAND_PERCHED`):** Hold either open flat palm steady (`0.30 s`) to display a subtle golden invite ring. From high cruise above your hand, the pterodactyl folds into a sleek falcon stoop (`fish_dive_stoop`), then throws its wings upright in a crisp **air-brake flare** (`land`) right before landing talons-first on your palm (`aerial_melon` category). While perched, it tracks your eyes, accepts hand-fed treats from your other hand, and loves crest/wing grooming! *(On Android/iOS Touch HUD, tap **🖐️ Perch Close** to invite it onto a close-up **Screen Perch** right in front of the camera.)*
- **Two-Hand Shuttle:** While perched on one hand, hold out your *other* palm `≥ 32 cm` away — it launches off and hops/flies straight across onto the second palm with an anti-ping-pong latch so it won't bounce back until you lower and re-offer the first hand.
- **Boomerang Launch:** Give your perched hand a crisp upward flick (`handVelY > 0.72 m/s` or `speed > 1.25 m/s`) while keeping your palm offered afterward — it rockets out for a joyful 1-waypoint room loop and **boomerangs right back onto your palm**!

### #5 — High-Altitude Roosting & Wing-Claw Wall Clinging
- **High-Altitude Roosting (`FLY_TO_ROOST` → `HIGH_ROOSTED`):** Detects elevated horizontal surfaces (`0.72–2.28 m`: wall shelves, tall furniture, cabinet tops, sofa backs, plus the Desktop wooden wall shelf). The pterodactyl swoops up to survey the room like a hawk (`hide_seek` category, `playHighRoostLand`).
- **Wing-Claw Wall Clinging (`FLY_TO_WALL` → `WALL_CLINGING`):** Detects vertical walls, window frames, and tall cabinets. The pterodactyl flies flush to the surface, faces outward along the wall normal, and activates a **procedural splayed wing-wrist claw pose** clinging right to your real wall or window (`hide_seek` category, `playWallClawCling`)!
- **Autonomous Variety:** After finishing a `FLY_PATROL`, the pterodactyl naturally picks between High Roost (`35%`), Wall Cling (`22%`), Couch/Table (`23%`), and Floor/Nest (`20%`).

### #6 — Shiny Amber Treasure Scavenger (`TREASURE_SWOOP` → `TREASURE_RETURN`)
- **Prop:** Glinting faceted **Prehistoric Amber Gem** (`toy_amber` in `toys.glb`) with warm amber point lighting and glint sparkles.
- **Behavior:** Toss it anywhere in the room; the pterodactyl dives into a sleek falcon stoop (`fish_dive_stoop` + `fish_dive_whoosh`), flares into an osprey **`talon_snatch`** skim-grab (`foot_L`/`foot_R` midpoint), climbs proudly through the air, and delivers the gem as a gift directly into your offered palm or onto the Cozy Floor Nest (`aerial_melon` category, `playTreasureDeliverChime`).

### #7 — Wing-Stretch & Crest-Display Grooming (`GROOMING_PREEN`)
- **Touch Zones:** Two extra pterosaur-specific colliders on `DinoActor` — **`crest`** (behind the cranial crest) and **`wing`** (folded wing shoulders).
- **Behavior:** Gently stroking either zone (on the floor, on a roost, or right on your perched hand/tablet screen!) blends in a procedural affectionate head-lean and graceful wing-shoulder stretch with soft avian preening trills (`playAvianPreenTrill`, `groom` category in `CARE_TOUCH` pillar).

---

## 5B. Baby Triceratops-Exclusive AR Gimmicks (`4` Traits)

All 4 traits below are exclusive to `trike_baby` (Sunset Terracotta Baby Triceratops):

### #1 — Bare-Hand "Play-Spar" / Palm Boop (`SPAR_PREP` → `SPAR_CHARGE` → `SPAR_BOOP`)
- **Trigger:** Hold an open vertical **"shield palm"** steady in front of the Baby Triceratops on Quest 3 (`sparOfferHeld`: `|palmNormal.y| < 0.48`, `speed < 0.45 m/s` for `0.28 s`), tap **🛡️ Play-Spar** in the Tablet/iOS Fun Drawer, or press `B` / click **Play-Spar (B)** on Desktop.
- **Behavior:** Lowers its armored scalloped frill and scrapes its front right foot twice (`spar_paw`, `playSparPawScrape`), charges forward eagerly (`SPAR_CHARGE`), and gently **boops** your palm (`spar_boop`, `playSparBoop`) with a comic bouncy recoil hop, golden sparkles, haptic thump (`0.72` intensity), and `aerial_melon` (`PLAY` pillar) Bond progress!

### #2 — Prehistoric Melon Bowling (`MELON_CHASE` → `MELON_NUDGE`)
- **Props:** Plump striped **Prehistoric Melon** (`toy_melon` in `toys.glb`, radius `6.2 cm`) + zero-GC pool of **3 Soft Prehistoric Bowling Blocks** arranged in a triangle on your floor.
- **Behavior & Bowling Comedy:** Baby Triceratops runs behind the melon, aims straight at standing Bowling Blocks with a playful foot-scrape wind-up (`spar_paw`), head-nudges (`spar_boop` + `playMelonRollNudge`) the melon rolling across the floor, and cranes forward (`bowl_watch`) watching it roll! Knocking over blocks scatters them with wooden clatter SFX (`playBowlingBlocksClatter`), strike confetti, and outcome-aware comedy: a **3-pin Strike** triggers a showstopper **`trick_spin`** victory celebration, **2 pins** (leaving 1 stubborn pin standing!) sparks a puzzled **`curious_tilt`** head-tilt, and **1 pin** gets a cheerful `Happy Hop` (`aerial_melon`, `PLAY` pillar)!

### #3 — Frill & Horn-Base Scratching (`GROOMING_PREEN` / `frill_groom`)
- **Touch Zones:** Two dedicated ceratopsian colliders on `DinoActor` — **`frill`** (wide scalloped frill rim) and **`horns`** (upper forehead & brow horn bases).
- **Behavior:** Gently rubbing either zone plays the dedicated `frill_groom` clip with closed eyes, affectionate head-leaning, warm low Triceratops purr-rumbles (`playFrillPurrRumble`), terracotta-gold sparkles + hearts, and `groom` (`CARE_TOUCH` pillar) Bond progress!

### #4 — Crunchy Leafy Fern Treat (`fern` / `toy_fern`)
- **Prop:** Lush curling emerald **Prehistoric Fern Frond** (`toy_fern` in `toys.glb`).
- **Behavior:** Baby Triceratops's favorite herbivore treat — crisp crunchy chomp SFX, emerald leaf sparkles, extra hunger relief (`-0.45` vs `-0.35`), and `feed` (`FEED` pillar) Bond progress!

---

## 5C. Baby Brachiosaurus-Exclusive AR Gimmicks (`5` Traits)

All 5 traits below are exclusive to `brachio_baby` (Sky Periwinkle Baby Brachiosaurus — **Grounded Gentle Giant**):

### #1 — Treetop Leaf-Branch High-Reach Feeding (`leaf_branch` / `toy_leaf_branch`)
- **Prop:** Lush prehistoric **Treetop Leaf-Branch** (`toy_leaf_branch` in `toys.glb`).
- **Behavior:** Baby Brachiosaurus's favorite herbivore treat — features an extended vertical mouth reach (`+0.92 × scale`, nearly twice as high as small ground dinos!) so kids can hold the branch up high in AR while Brachio cranes its long neck gracefully (`neck_stretch`) to nibble leaves straight from high fingertips (`-0.45` hunger, `feed` category in `FEED` pillar).

### #2 — Over-Table / Over-Couch Peek (`TABLE_PEEK_APPROACH` → `TABLE_PEEK`)
- **Trigger:** Autonomous floor curiosity near scanned tables/couches, tapping/pinching a tabletop or couch top, or triggering **`👀 Peek Table`** (`E` on Desktop / Tablet `🎭 Fun` drawer; also intercepts `X` / `hideUnderTable`).
- **Behavior:** Rather than hopping onto couches or crawling under low tables, Brachio trots to a floor launch point beside the furniture edge and cranes its long neck **over the tabletop** (`table_peek`, `playBrachioTablePeek`) to peek at you with a happy wave (`hide_seek` category in `PLAY` pillar)!

### #3 — Long-Neck Flower Ring-Toss (`flower_ring` / `toy_flower_ring`, `RING_TOSS_CHASE` → `RING_TOSS_CATCH`)
- **Prop:** Glowing pastel **Prehistoric Flower Ring** (`toy_flower_ring` in `toys.glb`, thrown via `D` on Desktop / **Flower Ring** icon on Tablet / Quest 3 Quick Ring Slot 4).
- **Behavior:** Brachio intercepts tossed flower rings and **visibly stacks up to 3 glowing pastel rings right around its long neck** (`ring_catch`, `playRingTossCatch(stackCount)`). Reaching 3 stacked rings triggers a celebratory sparkling **3-Ring Neck Shake** (`brachio_ring_shake`, `playRingStackCelebrate`) and awards `aerial_melon` (`PLAY` pillar) Bond progress!

### #4 — Cozy Long-Neck Hug & Dome/Neck-Sweep Grooming (`NECK_HUG` / `GROOMING_PREEN`)
- **Touch Zones:** Two dedicated sauropod colliders on `DinoActor` — **`dome`** (smooth forehead dome) and **`long_neck`** (sweeping long neck).
- **Trigger:** Stroke `dome` or `long_neck` (or press `P` / tap **✨ Rub Neck**), OR invite a warm **Long-Neck Hug** (`Q` on Desktop / **🤗 Neck Hug** in Tablet `🎭 Fun` drawer / Quest 3 gentle cup near neck).
- **Behavior:** Plays the dedicated `neck_hug` clip with crescent closed eyes, leaning affection, deep bass baritone purr-hums (`0.74×` pitch, `playBrachioNeckHugPurr`), sky-blue hearts, and `groom` (`CARE_TOUCH` pillar) Bond progress!

### #5 — Gentle-Giant Stomp Dance (`STOMP_DANCE`)
- **Trigger:** Press `S` on Desktop, tap **Stomp Dance** in Tablet `🎭 Fun` drawer, or select Quest 3 Quick Ring Slot 3 (`stomp_dance`).
- **Behavior:** Performs playful alternating chubby-foot stomps (`stomp_dance`, `playBrachioStompBeat`) that pulse **expanding pastel-starlight floor ripple rings** (`spawnStompRipple`) beneath its paws (`aerial_melon` category in `PLAY` pillar) — and doubles as Brachio's Snowman-flattening smash dance during Winter Season!

---

## 5D. Pixar/Ghibli 3D Living Room: Time-of-Day & Interactive Easter Eggs (`src/core/gameplay/livingRoom.ts`, `src/render/scene/livingRoomActor.ts`)

When playing in Desktop Preview or iPhone/iPad **Touch 3D Living Room** mode, the lazy-loaded Cycles-baked **`living_room.glb`** diorama comes alive with **3 Time-of-Day lighting moods** and **12 tactile, dino-aware room interactions** (all zero-text and Little Explorer 3–6 friendly!):
- **Time-of-Day Cycle (`☀️ Morning Sun` → `🌅 Golden Hour` → `🌙 Cozy Night`):** Triggered via the top-bar sky button, Desktop **`I`** key, `?timeOfDay=morning|golden|cozy_night`, or tapping the **3D Oak Cuckoo Wall Clock** right inside the room! Smoothly blends directional window shadows (`SceneLightingRig`), the procedural recessed window sky (drifting clouds, hills, glowing sun / crescent moon & twinkling stars `≤ 0.8 Hz`, plus Winter falling snow), volumetric sunbeams, floating golden dust motes, full-wall fairy string lights, rising coffee-table cocoa steam wisps, and the arched brass floor lamp's real-time amber glow.
- **12 Tactile Room Interactions & Hero Corner Nooks:**
  1. **Back-Left Vintage Record Player Credenza (`record_player`):** Mid-century oak vinyl cabinet with spinning LP, pivoting brass tonearm, and glowing turntable halo! Tap to drop the needle and cycle through **3 live acoustic loops** (*Sunny Marimba*, *Dino Ragtime*, *Starlight Lullaby* — with twinkling Winter bells — plus Off). Upbeat records send dinos grooving (`stomp_dance`, `silly_wiggle`, `tail_chase`) with drifting 3D `♪` notes, while the Lullaby coaxes a cozy sleepy bow!
  2. **Back-Right Curiosity Bookshelf & Starlight Projector Globe (`star_globe`):** 3-tier oak-and-brass explorer shelf (holding field journals, a golden ammonite fossil, ceramic keepsake egg, amber crystals, and scrolls) topped by a spinning celestial brass-and-indigo globe! Tap to spin up the **Starlight Projector**, casting gently drifting twinkling stars & pastel constellations across the upper walls (extra magical at Golden Hour & Cozy Night!) while dinos celebrate in wonder!
  3. **Left-Wall Sunlit Window Bench (`window_bench`):** Cushioned oak window seat right inside the volumetric sunbeam — registered as a real **hoppable surface** (`mock_window_bench`)! Tap it to call your dino to hop up and sunbathe directly in the warm window light!
  4. **Oak Storybook Cuckoo Clock (`wall_clock`):** Chimes melodically, pops out a tiny carved wooden **Baby Pterodactyl cuckoo birdie** (`room_clock_birdie`) with a cheerful *"cuck-oo!"* chirp, and cycles Morning → Golden Hour → Cozy Night directly in 3D space!
  5. **Right-Wall Kid-Art & Live Stamp Corkboard (`corkboard`):** Framed oak pinboard with colorful dino-art cards and **5 live glowing 3D Golden Star pins** that automatically light up as you earn today's 5 Bonding v3 Daily Golden Stamps! Tap for a celebratory stamp-scaled chime & sparkle cascade!
  6. **Front-Left Knitted Floor Pouf (`floor_pouf`):** Plump ribbed mustard ottoman tucked near the front-left corner — tap for a squishy bounce, floating hearts, and a playful dino wiggle!
  7. **Portable Woven Wicker Toy Basket (`toy_basket`):** Upgraded to **`toy_basket.glb`** (shared across 3D Living Room AND AR/Photo Playroom)! All 4 sculpted toys peek above its rim; tapping/poking it — or watching dinos autonomously rummage inside — pops out the **🐥 Squeaky Duck**, **🎈 Keepy-Uppy Balloon**, **🎪 Musical Jack-in-the-Box**, or **🧸 Cozy Snuggle Plushie** onto the floor!
  8. **Arched Brass Floor Lamp (`lamp`):** Pull-chain bounce & click SFX toggling cozy amber lamp light on/off — dimming the lamp at Cozy Night nudges awake dinos into a cozy sleepy bow!
  9. **Sunlit Window & Pleated Curtains (`window`):** Summons a breezy wind-chime gust (or snowy gust in Winter) that billows the curtains, swirls dust motes, and makes dinos wave happily!
  10. **Sofa Throw Pillows (`cushion`):** Squishy elastic pillow bounce + hearts on tap — and bounces sympathetically whenever a dino lands on the sofa or Brachio performs a Stomp Dance!
  11. **Framed Oak Dino Portraits (`portrait_frame`):** Dynamically display your active dino + buddy portraits (and update with your latest **`📷 Save Photo`** snapshot!) — tapping a frame swings it with golden sparkles and earns a proud `happy_hop`!
  12. **Potted Monstera/Fern (`plant`):** Elastic leafy rustle + emerald-gold sparkle burst.

---

## 6. Complete Bonding System v3 Category Reference (`src/core/domain/bondingV3.ts`)

Every rewarded interaction routes through **Bonding System v3**'s **5 Care Pillars** and **12 Categories** (Hatching the egg awards an immediate **`+25 BP`** milestone welcome outside the daily soft pool):

- **Daily Golden Stamp:** First completed bout in any of the **5 Care Pillars** each calendar day awards **`+25 BP`** unconditionally (or **`+50 BP`** while the Welcome-Back Reunion Spark bank has balance!).
- **Golden Desire Bubble:** Answering an active Desire Bubble adds **`+15 BP`** flat (up to `4/day`).
- **Satiated Extended-Play Pool (`140 BP/day` soft cap):** Each completed bout draws `baseBp × rollingWindowMultiplier(W=6) × bucketChargeMultiplier × softPoolTierMultiplier`.

| Category ID | Care Pillar | Base BP | Max Bucket Charges | Recharge Time | Cooldown | Triggered By |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| `pet` | `🤚 Care & Cuddle` | **12 BP** | `3` | `6 min` | `6 s` | Head pat, chin rub, belly tickle (bout `≥ 1.5 s` / `18 cm`) |
| `groom` | `🤚 Care & Cuddle` | **14 BP** | `2` | `8 min` | `10 s` | Pterodactyl crest/wing preen, Triceratops frill/horn scratch, Brachiosaurus dome/long-neck sweep & hug |
| `feed` | `🫐 Yummy Snack` | **14 BP** | `3` | `7 min` | `8 s` | Berry, Biscuit, Spicy Pepper, Leafy Fern, Treetop Leaf-Branch, Mid-Air Fish Catch *(digested `+0.30` by `PLAY`!)* |
| `fetch` | `🎾 Playtime` | **16 BP** | `3` | `6 min` | `10 s` | Room-bouncing Fetch Ball return |
| `bubbles` | `🎾 Playtime` | **14 BP** | `3` | `6 min` | `8 s` | Floating Soap Bubbles bout (`≥ 3` popped bubbles) |
| `fireflies` | `🎾 Playtime` | **15 BP** | `3` | `6 min` | `10 s` | Floating Firefly stalk & pounce |
| `aerial_melon` | `🎾 Playtime` | **18 BP** | `3` | `6 min` | `12 s` | **Baby T-Rex Dino Tug-of-War Rope** (`tug_rope`), Sky Hoops, Thermal Barrel Roll, Hand Perch / Shuttle, Amber Delivery, Play-Spar Boop, Melon Bowling Strike, Flower Ring-Toss Catch, Stomp Dance, Winter Snowball Fight & Snowman Smash |
| `hide_seek` | `🎾 Playtime` | **18 BP** | `2` | `7 min` | `15 s` | Under-Table Hideout Peek-a-Boo pounce, Over-Table / Over-Couch Peek (`brachio_baby`), Couch/Table Hop, High Roost, Wall Cling |
| `trick` | `⭐ Tricks & Style` | **14 BP** | `3` | `6 min` | `8 s` | Any of the 7 unlocked Tricks/Emotes, Happy Hop, Interactive Lv 4+ High-Five |
| `wearable` | `⭐ Tricks & Style` | **12 BP** | `1` | `15 min` | `15 s` | Equipping/changing a Hat or Neck wearable |
| `rest` | `🌙 Cozy & Friends` | **16 BP** | `2` | `8 min` | `20 s` | Well-rested natural Cozy Nest / couch nap wake-up *(refreshes `PLAY` buckets `+0.25`!)* |
| `playdate` | `🌙 Cozy & Friends` | **20 BP** | `2` | `8 min` | `20 s` | Multi-Dino Buddy Greet, Play-Spar Duel, Shadow Flyby, Bowling Cheer, Buddy High-Five, Picnic / Gather Pose |

---

## Related Docs
- [HOW_TO_PLAY.md](./HOW_TO_PLAY.md) — Plain-language Player's Guide for kids & adults
- [SPECIES.md](./SPECIES.md) — Profiles, visual styles, scale curves, and speeds for `rex_baby`, `ptero_mini`, `trike_baby` & `brachio_baby`
- [CONTROLS.md](./CONTROLS.md) — Exact Quest 3 hand gestures, Touch Plus controls, Android/iOS touch HUD, and Desktop shortcuts
- [ARCHITECTURE.md](./ARCHITECTURE.md) — `PetBrain` 81-state machine, 12-strata spatial mapping, and persistence
