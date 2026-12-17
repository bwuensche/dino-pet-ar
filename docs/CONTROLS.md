# AR Dino Pet — Controls & Gesture Reference

> **Navigation:** [README](../README.md) · [How to Play](./HOW_TO_PLAY.md) · [Design](./DESIGN.md) · [Species](./SPECIES.md) · [Interactions & Bond](./INTERACTIONS.md) · **Controls & Gestures** · [Architecture](./ARCHITECTURE.md) · [Asset Pipeline](./ASSET_PIPELINE.md)

AR Dino Pet runs from a single URL across **five input modes** — **Meta Quest 3 Bare Hand Tracking**, **Meta Quest Touch Plus Controllers**, **Android Tablet / Phone Handheld AR**, **iPhone & iPad (Safari Camera AR & Touch 3D Room)**, and **Desktop Preview Mode** — unified behind clean gameplay intents in [`src/xr/inputAdapter.ts`](../src/xr/inputAdapter.ts), [`src/core/input/tabletGestures.ts`](../src/core/input/tabletGestures.ts), [`src/core/platform/cameraArMath.ts`](../src/core/platform/cameraArMath.ts), and [`src/main.ts`](../src/main.ts).

---

## 1. Meta Quest 3 — Bare Hand Tracking (Hand-Tracking First)

Designed for **zero text reading** and effortless natural gestures for both kids and adults.

### Palm-Up 3D Quick Ring (8 Species-Aware Slots)
- **Open:** Hold your **left palm face-up toward your face** for **`0.25 s`** (`dot(palmNormal, toHead) > 0.62`, `palmNormal.y > 0.35`). A softly glowing ring (`11.4 cm` radius) of **8 miniature 3D icons** floats `~11 cm` above your palm.
- **Select an Icon (2 Ways):**
  - **Pinch-Grab:** Pinch thumb + index (`< 2.5 cm` start, `> 4.0 cm` hysteresis release) on any icon.
  - **Direct Fingertip Touch:** Touch an icon with your right fingertip for **`160 ms`** (no pinch required!) to pick it up in **Carry Mode**. *(The Species Switch icon requires a longer **`380 ms`** dwell to prevent accidental switches!)*
- **Close:** Simply lower or turn your left hand away.

| Slot # | Baby T-Rex (`rex_baby`) | Mini Pterodactyl (`ptero_mini`) | Baby Triceratops (`trike_baby`) | Baby Brachiosaurus (`brachio_baby`) | Behavior on Select |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **1** | **Prehistoric Berry** *(or **🧺 Picnic** in Playdate)* | **Prehistoric Berry** *(or **🧺 Picnic**)* | **Prehistoric Berry** *(or **🧺 Picnic**)* | **Prehistoric Berry** *(or **🧺 Picnic**)* | Hold/carry Berry — or scatter everyone's favorite snack (Berry + Fish + Fern + Leaf-Branch) in Playdate Mode! |
| **2** | **Crunchy Dino-Biscuit** | **Silvery Prehistoric Fish** | **Crunchy Leafy Fern** | **Treetop Leaf-Branch** | Hand-feed/toss species treat (biscuit / floaty mid-air fish / herbivore fern / high-reach leaf-branch!) |
| **3** | **Spicy Volcano Pepper** | **Floating Sky Hoop** | **Spicy Volcano Pepper** | **🥁 Stomp Dance** | Hand-feed spicy pepper, place a glowing Sky Hoop, or start Brachio's ripple-ring **Stomp Dance**! |
| **4** | **🪢 Dino Tug-of-War Rope** | **Prehistoric Amber Gem** | **Prehistoric Melon Bowling** | **⭕ Flower Ring-Toss** | Hold/pull Tug Rope with Baby T-Rex (release mid-tug for rump-tumble!), toss talon-fetch Amber Gem, spawn Melon Bowling, or toss stackable Flower Rings onto Brachio's neck! |
| **5** | **Floating Firefly** | **Floating Firefly** | **Floating Firefly** | **Floating Firefly** | Toggle floating firefly on/off; aim with right index finger ray |
| **6** | **Tricks Star** | **Tricks Star** | **Tricks Star** | **Tricks Star** | Cycles & performs your unlocked tricks/emotes |
| **7** | **Wearables Crown** | **Wearables Crown** | **Wearables Crown** | **Wearables Crown** | Cycles outfits starting with your dino's **1-tap Full Signature Costume** (`Rescue Rex` / `Sky Courier` / `Sheriff Bumpy` / `Stargazer`), **Winter Santa Set** (Dec–Feb), universal favorites & off |
| **8** | **Species Switch** | **Species Switch** | **Species Switch** | **Species Switch** | Cycles Baby T-Rex → Mini Pterodactyl → Baby Triceratops → Baby Brachiosaurus → **Playdate (All Hatched)** (gold orbit ring when active!) |
| **9 *(Winter)*** | **❄️ Winter Snowball** | **❄️ Winter Snowball** | **❄️ Winter Snowball** | **❄️ Winter Snowball** | *(Winter Season Dec–Feb only)* Grab/carry & throw Snowballs for Snowball Fights & Build-a-Snowman! |
| **Center Hub** | **🫧 Soap Bubble Cluster** | **🫧 Soap Bubble Cluster** | **🫧 Soap Bubble Cluster** | **🫧 Soap Bubble Cluster** | Quick-tap for a 5-bubble fountain right from your palm, or pinch-hold & wave as a magic **Bubble Wand**! |

### Holding, Hand-Feeding & Throwing (Smart Carry + Occlusion Grace)
- **Pinch-Hold vs. Quick-Tap Carry:**
  - Pinching an icon and holding keeps it glued to your fingertips; releasing throws it using a **5-frame rolling velocity average** (clamped to `4.4 m/s`).
  - A **quick pinch-tap (`< 240 ms` with slow hand)** or **direct touch** automatically switches into **Carry Mode** (nestled comfortably in your palm so you don't drop it!).
  - From Carry Mode, either **lower your hand to the dino's snout** to hand-feed, **pinch again** to aim and release-throw, or give a **brisk throwing flick** (`speed > 1.55 m/s` ball, `> 1.35 m/s` fish/amber) to launch directly!
  - **280 ms Hand-Occlusion Grace:** Brief Quest 3 hand-over-hand tracking loss won't prematurely drop or fling your held item.
- **3D Hand-Feeding:** Hold any treat at chest height and watch the dino trot over and look up politely; lower it into mouth reach (`treat.y <= dino.y + 0.44 × scale`, after `0.4 s` grace) for a fingertip chomp.
- **Floor Item Re-Grab:** Pinch directly near a resting floor Fetch Ball (`< 22 cm`), Amber Gem (`< 20 cm`), or floor Treat (`< 18 cm`) — or **point-pinch from standing height** at the highlighted Fetch Ball — to pick it straight back up!
- **Fixed-Angle Anti-Hold-Over Layout:** Core 8 ring slots stay permanently locked to fixed clock angles (`R = 12.5 cm`, `4.6 cm` capture radius, nudged `+5 cm` away from eyes for VAC comfort); seasonal **Winter Snowball**, **Lv 8 Xylophone**, **Playdate Dino Tambourine (`🥁`)**, **4-Orb Quest 3 Friend Arc** (poke any hatched species orb to invite/dismiss that dino individually!), and outer-wing **Fetch Ball** (for all 4 species, including Lv 7 Rainbow Ball!) + **Spicy Pepper** (for Ptero & Brachio) appear on fixed outer bonus positions so core slots never shift under kids' fingers while every species keeps full gimmick access.
- **Touch Plus Controller Parity:** `Y`/`B` toggles Quick Ring, **Trigger/Grip** grabs/throws/beckons, **`X`/`A` (hold)** offers Triceratops Play-Spar, **Thumbstick Click** triggers Clap Recall / Playdate Gather, **Upward Flick** conjures Thermal Updrafts, and **Steady Upright Hold** on either controller offers Hand Perch / Two-Hand Shuttle!

### All Bare-Hand Gestures Summary
| Gesture | How to Perform | Result |
| :--- | :--- | :--- |
| **Hatch Egg** | Tap the glowing egg with either hand (4 taps, `420 ms` debounce) | Wobbles, cracks, and hatches your dino |
| **Play With Cozy Nest** | Poke any unlocked nest feature directly with a fingertip (or ray-pinch from standing height!) | Pat cushion for **Bedtime Tuck-In / Wake**, rustle Lv 2 Ferns for fireflies, puff Lv 4 Blossoms, tap **Lv 6 Musical Toadstools**, splash **Lv 7 Wishing Pond**, ring **Lv 8 Lanterns**, tap unlit **Stamp Tablets** for dino hints, or chime **Keepsake Nook**! |
| **Play With Portable Toy Basket** | Poke or ray-pinch the **Woven Toy Basket** (auto-placed near your nest in AR) or tap the **Toy Basket** outer wing slot on your 3D Quick Ring | Pops out one of 4 surprise toys (**🐥 Squeaky Duck**, **🎈 Keepy-Uppy Balloon**, **🎪 Jack-in-the-Box**, **🧸 Snuggle Plushie**); poke the active toy to squeak, bat the balloon, or re-wind the Jack-in-the-Box! |
| **Open Quick Ring** | Turn **left palm face-up toward headset** (`0.25 s`) | Opens the 8-slot 3D Quick Ring |
| **Pet / Tickle / Groom** | Move either hand gently through `head`, `chin`, `belly`, `crest`, or `wing` zones (`speed > 0.05 m/s` or pinching) | Purrs + hearts, belly giggles, or avian crest/wing preening |
| **Aim Firefly** | Point right index finger at floor, couch, or table while Firefly is active | Firefly glides `15 cm` above the aimed surface |
| **Beckon / Roost / Wall-Cling** | With empty right hand (Quick Ring closed), point at floor, couch, high shelf, or vertical wall and **pinch** | Calls dino to that surface (or sends `ptero_mini` to roost/wall-cling!) |
| **Offer Hand Perch** *(Ptero)* | Hold **right palm** open, flat (`palmNormal.y > 0.55`), and steady (`speed < 0.38 m/s`) for `0.30 s` | Golden palm ring appears; pterodactyl swoops down and perches on your hand! |
| **Two-Hand Shuttle** *(Ptero)* | While perched on one palm, hold your **other palm** flat outward (`≥ 32 cm` away; left palm tilted away from face so it doesn't open Quick Ring) | Pterodactyl hops & flies straight across onto your other hand! |
| **Boomerang Launch** *(Ptero)* | While perched, briskly **flick your hand upward** (`velY > 0.72 m/s` or `speed > 1.25 m/s`) and keep palm offered | Pterodactyl launches into a room loop and boomerangs right back onto your palm! |
| **Bare-Hand Clap Recall / Gather Pose** | **Clap both open palms together** (`closingSpeed > 0.85 m/s`, separation `< 8.8 cm`, zero mic needed!) | Recalls `ptero_mini` in Single Mode — or calls **all hatched dinos** into a tiered **Gather & Group Pose** semicircle in Playdate Mode! |
| **Thermal Updraft Swipe** *(Ptero)* | Sweep either **open upturned palm briskly upward** (`palmNormal.y > 0.35`, `velY > 0.85 m/s`, `1.8 s` cooldown) | Conjures a swirling rising Thermal Updraft column for spiral gliding & a 360° barrel roll! |
| **Vertical Shield-Palm Play-Spar** *(Trike)* | Hold an open **vertical palm** steady in front of the Triceratops (`|palmNormal.y| < 0.48`, below headset, `0.28 s`) | Scrapes foot, lowers frill, mini-charges, and gently **boops** your palm with comic recoil & haptics! |
| **Frill & Horn Scratching** *(Trike)* | Gently stroke its wide scalloped `frill` rim or brow `horns` base | Closes eyes, leans into your hand with warm low purr-rumbles (`frill_groom`)! |
| **Dome & Long-Neck Grooming / High Reach** *(Brachio)* | Gently sweep along its forehead `dome` or tall `long_neck`, or hold a `🌿 Leaf-Branch` up high (`+0.92×` scale) | Cozy leaning neck-hug purr-hums (`neck_hug`) or high-reach neck-stretching nibble (`neck_stretch`)! |

---

## 2. Meta Quest 3 — Touch Plus Controllers

Touch Plus controllers seamlessly mirror bare-hand tracking and add **tactile haptic pulses** on hover, grabs, petting, petting zones, clap/updrafts, and throws:

| Control | Action |
| :--- | :--- |
| **`Y` or `B` Button (`buttons[5]`)** | Toggle the floating 3D Quick Ring near your left controller |
| **Trigger / Grip (`buttons[0]` or `buttons[1]`)** | Pinch-grab Quick Ring icons, pick up floor items, throw on release, tap egg, or beckon/roost/wall-cling along controller ray |
| **Hold `X` or `A` (`buttons[4]`)** | Offer **Play-Spar** shield pose for Baby Triceratops (`trike_baby`) |
| **Press Thumbstick (`buttons[3]`)** | Trigger **Clap Recall** (`ptero_mini`) or **Gather & Group Pose** (Playdate Mode) without clashing controllers |
| **Brisk Upward Flick** | Conjure a rising **Thermal Updraft** column for Mini Pterodactyl (`ptero_mini`) |
| **Move Controller Through Dino Zones** | Pet head/chin, tickle belly, or groom crest/wing/frill/neck with gentle haptic pulses (`260 ms` rhythm) |
| **Hold Left or Right Controller Upright & Steady (`0.45 s`)** | Offer falconry perch (`palmNormal.y > 0.72`, `speed < 0.35 m/s`, trigger & grip released) for Mini Pterodactyl & Two-Hand Shuttle |
| **Index / Controller Pointer Ray** | Guides the active Firefly across floors, couches, and tables |

---

## 3. Android Tablet / Phone — Handheld AR Mode (Chrome + ARCore)

Auto-detected via WebXR `screen-space` / `dom-overlay` (zero impact on Quest 3). You can also preview this HUD on desktop by appending `?tabletUi=1` to the URL (e.g., `http://localhost:5175/?tabletUi=1`).

### Touch Gestures (on the Full-Screen AR Stage)
| Gesture | Active Tool / Context | Result |
| :--- | :--- | :--- |
| **Tap Floor** | Nest Placement Mode | Locks the Cozy Floor Nest at the glowing AR floor reticle |
| **Tap Egg** | Unhatched (`EGG_IDLE`) | Generous kid-finger sphere hit test; 4 taps hatch the dino |
| **Rub / Drag Finger on Dino** | `🤚 Pet` tool | Continuously pets head/chin, tickles belly, or grooms Pterodactyl crest/wings |
| **Tap Dino** | `🤚 Pet` tool | Celebratory `Happy Hop` (`+10 XP`) |
| **Tap Returned Fetch Ball** | `🤚 Pet` tool | Picks up the ball & switches to `🎾 Ball` tool ready to throw again |
| **Tap Anywhere on Floor / Furniture / Wall** | `🤚 Pet` tool | Calls dino over (auto-expands the open AR playpen even when the dino was off-screen!) or sends `ptero_mini` to roost/wall-cling |
| **Pokémon-GO Upward Flick** | `🎾 Ball`, `⭕ Rings`, `🐟 Fish`, `💎 Amber`, `🫐 Berry`, `🦴 Biscuit`, `🌶️ Spicy` | Computes cozy 3D launch velocity (`computeFlickLaunchVelocity`) from swipe speed, height, and lateral aim |
| **Single Tap** | Throwable / Treat tools | Tosses Fish high, places Amber/Treat on floor, or lobs Ball to tapped spot |
| **Touch & Drag Finger** | `✨ Firefly` tool | Glides the glowing Firefly smoothly across floors and scanned furniture |
| **Swipe Upward** | While Pterodactyl is on **Screen Perch** | Launches the pterodactyl back into 3D room flight! |
| **Two-Finger Upward Swipe** | Any time with `ptero_mini` hatched (`≥ 55 px` upward) | Conjures a swirling **Thermal Updraft** right in front of you! |

### Kid-Friendly "Storybook Toy-Box" Entry Screen & Off-Screen "Peek-a-Boo" Bubbles (All Devices)
- **Streamlined Entry Launcher:** Tap your **Player Avatar Pill** in the top-left of the Launch Deck to switch players (up to 6 isolated 4-dino rosters) or add/edit a profile, tap **`🔊`** for instant sound toggle, or **press and hold `⚙️` for 2 seconds** (with a circular progress ring parental gate!) to open **Grown-Up Corner** (Kid Play Style: **Dino Trainer 7+** vs. **Little Explorer 3–6**, volume slider with soft limiter, precautionary cozy break timer, **🖼️ Setup Room Photo**, **📲 Save as App**, 2-tap **🥚 Reset Dino to Egg**, and an expandable **🔒 On-Device Privacy & Saved Data** drawer — all changes save automatically with a pinned **`Done`** footer).
- **1-Tap Play & Mode Switcher:** Pick any of the 4 glossy Dino Portrait cards, optionally toggle **`🐾 Playdate`** (shown automatically once 2+ dinos are hatched), and press the **single big Hero Play button** (which remembers your last play mode for 1-tap return!) — or switch modes cleanly via the compact **`📷 Room AR` · `🖼️ Photo Room` · `🏠 3D Room`** pills underneath, which immediately switch the Entry Showcase background to match (**live rear camera preview**, **saved room photo**, or **3D Living Room**).
- **Optional Dino Nicknames:** Tap **`✏️`** (`44×44 px`) right beside your dino's name on the live 3D showcase to pick a 1-tap preset (`Chompy`, `Sky`, `Bumpy`, `Cloud`, etc.) or type a custom nickname.
- **Cute Off-Screen Dino Indicator Bubbles:** Whenever a dino (or unhatched egg) moves out of view — including up to 4 dinos in Playdate Mode — a glossy portrait cloud-bubble with a rotating teardrop pointer tail and tiny activity charm (`💤`, `🎾`, `💎`, `🪽`, `❤️`, or `↩` when behind) appears smoothly along the edge.
  - **Tablet / Phone / Desktop:** **Tap any off-screen bubble** to call that dino right over into view with a happy chirp!
  - **Meta Quest 3:** A gentle stereo-safe 3D peripheral portrait bubble floats at the edge of gaze (`> 38°` off-axis) and fades smoothly away as you turn toward your dino.

### Kid-Friendly Touch HUD Layout
- **Main Menu 2-Step Room Scan & Browser Save (Android WebXR & Meta Quest 3):**
  - **Android Tablet / Phone:** Select **`📷 Room AR`** and tap **`🔍 Scan Room & Play AR`** on the Launch Deck for a guided 2-step flow: **Step 1/2** locks exact real floor height (`📍 Lock Floor & Scan!`) → **Step 2/2** pans around couches, tables, beds & walls with a `12 Hz` 3×3 ray grid painting live **emerald floor tiles** and **3D height pillars** (`0.10–1.70 m`) → tap **`✅ Done Scanning & Save Room`** to save the layout to your browser (`localStorage`). Next time you press Play in Room AR, a live **translucent Ghost Room outline** appears on the floor reticle so you can line up your saved furniture in 2 seconds before tapping **`📍 Align & Place!`** (or tap **`🔍 Re-Scan Room`** / **`🗑️ Clear Saved Room`** anytime you switch rooms).
  - **Meta Quest 3:** Tap **`🔍 Check Room Mesh & Play AR`** on the Launch Deck to open passthrough with your **3D Room Mesh, Cyan Hop Surfaces & Gold High Roosts** visible alongside the stereo floating 3D **`RoomScanPanel3D`** card — poke or ray-pinch **`✅ Done & Play`** (or **`💾 Save & Play`** when using automatic hit-test scanning in rooms without Quest Space Setup!).
- **Top Bar (Custom Portrait Medallions + Compact Phone Fan-Out):** Glossy circular **Dino Portrait Medallions** (**T-Rex / Ptero / Trike / Brachio**) + **`🐾 All`** Playdate toggle (collapsing cleanly into 1 active portrait pill with tap-to-fan-out on phones `≤ 580 px` so the top bar never wraps!), tappable **💛 Lv 1–8** Bond badge (opens the warm parchment **Picture-Book Stamp Card** modal with custom dino portraits & instant `📊` Dino Details toggle!), short auto-hiding visual hint pill (fades out cleanly after a few seconds if not replaced by a new message), **📍 Move Nest**, **🔊 Mute**, and **🏠 Menu**.
- **Zero-Scroll Fixed 5-Slot Bottom Toy Dock** (collapsible via `🐾` paw button; permanent positions prevent child hold-over mis-taps and keep every species' signature toys immediately visible on every screen!):
  1. **`🤚 Pet`** — Pet, tickle, groom, or call over
  2. **Treats (Bone Biscuit / Fish / Fern / Star-Fruit Leaf Branch)** — Defaults to the active species' favorite treat with an upward pop-up mini-tray for **Species Favorite · `🫐 Berry` · `🌶️ Spicy`**
  3. **Play Toy (Braided Tug-of-War Rope / Golden Amber Gem / Striped Melon / Green-Vine Flower Toss Ring)** — Highlights the active species' signature toy right up front with item-matched storybook icons (with upward mini-tray alongside **Fetch Ball**)
  4. **Magic (`🫧` Bubbles / Glowing Firefly / Round Snowball)** — 1-tap **Soap Bubbles** + upward mini-tray for **Firefly** & **Snowball** *(Winter Dec–Feb)*
  5. **`🎭 Fun`** — Opens the **3-Tab Picture-Book Drawer**
- **3-Tab Picture-Book `🎭 Fun` Drawer (Zero Lock-Wall Clutter):**
  - **Tab 1 (`🎪 Play`):** *🐾 Playdate Party* (`🧺 Picnic Snacks`, `📸 Gather Pose`, `🎉 Party Dance`), active species signature actions (*Sky & Flight* / *Triceratops Play* / *Brachiosaurus Play* with custom icons for Sky Hoops, Grooming Brush, and Starlight Stomp Dance), core moves (**🧺 Toy Basket**, **Happy Hop**, `😴 Cozy Nap`, **Under-Table Hide**, unlocked **Rainbow Xylophone**), **unlocked Tricks**, and a single playful glowing **`🎁 Next Surprise`** mystery tile (wiggles & chimes when tapped instead of showing a dead wall of locked chips!).
  - **Tab 2 (`👑 Dress-Up`):** Research-backed **Spatial Permanence** layout — top **`✨ Full Outfits`** strip for 1-tap complete costumes (Col 0 = active species' Lv 1 Signature Costume `Rescue Rex` / `Sky Courier` / `Sheriff Bumpy` / `Stargazer`, Col 1 = Winter `🎅 Santa Set`, plus `🧼 Take Off` when `≥ 2` items are worn), followed by **3 fixed body-part rows (`🎩 Head`, `🧣 Neck`, `🕶️ Face`)** where Col 0 spotlights the species piece, middle columns keep universal wearables at fixed positions across species/seasons, and Winter Santa pieces trail at the end, plus 1 glowing **`🎁 Next Outfit`** teaser!
  - **Tab 3 (`🏠 Room`):** Separates room admin cleanly from kids' toys — **`📷 Save Photo`**, **`📸 Snap Playroom`**, **`🖼️ Edit Room Photo`**, **`🏠 3D Mock Room`**, **`🔍 Room Scan: On/Off`**, 2-tap **`🗑️ Clear Saved Room`**, and 2-tap **`🥚 New Egg`**.
- **🧒 Little Explorer Mode (Ages 3–6, in Grown-Up Corner or `?littleExplorer=1`):** Delivers **100% play & gimmick parity** with **Dino Trainer (7+)** — every treat, play toy, magic/seasonal tool, species gimmick (incl. Hop Couch, High Roost & Wall Cling on Tablet), Playdate action, Trick, Wearable, and top-bar **`📷`** photo snap — while running **100% picture-only (zero reading)** across Entry Screen, Playroom Top Bar, giant `82 px` Fixed Dock + instant 1-tap icon-only Toy Bubble Trays, giant `72 px` Storybook SVG `🎭 Fun` tiles, Picture-Book Stamp Card, Off-Screen Bubbles, AR Placement prompts, Egg Tap Lure, and deep golden Desire breadcrumbs (while keeping Grown-Up Corner behind the 1.8 s Parental Gate cleanly readable for parents)!

> **Note on Android Tablet Orientation:** Chrome Android's ARCore `SurfaceView` locks to the orientation active when you start AR. If you rotate mid-session, a friendly hint reminds you to rotate back (or tap **✖️** and restart AR in the new orientation). See [LEARNINGS.md](./LEARNINGS.md).

### Photo Playroom Mode (Tabletop Two-Hand Mode — Tablets, Smartphones & Desktop)
Designed especially for **kids with small hands** who find it hard to hold a tablet up while touching the screen:
- **Live Snapshot, Gallery Picker & Multi-Room Library (`📸 Photo Playroom` on Entry Screen):** Tap **`📸 Take Room Snapshot`** for a high-resolution live in-app camera viewfinder (with framing guide, **`🔄 Flip`** rear/front camera toggle, and crisp high-res `ImageCapture` up to `2048px`!), **`🖼️ Choose from Gallery`** to pick an existing room photo straight from your phone/tablet's Photos/Albums (also available as **`🖼️ Gallery`** inside the viewfinder and editor, plus drag-and-drop on iPad/Desktop!), or **`✨ Try Sample Room`**. The built-in on-device room scanner automatically detects the **3D perspective floor grid**, **back-wall floor line**, **dominant window/lamp light direction & realistic shadow softness** (displayed as a draggable **`☀️ Light`** handle with a live perspective shadow preview under the Nest!), and furniture spots (**🛋️ Couch** hop surfaces, **🪑 Table** open-underneath hideouts, and **📚 High Shelves** for Pterodactyl roosting), and **auto-saves up to 3 named rooms** locally in your browser so kids can reuse them across future sessions! *(In live iPhone/iPad Camera AR, **`📸 Snap Playroom`** inside **`🎭 Fun`** also captures, scans, and saves your live camera view in 1 tap!)*
- **Optional Quick-Tune (`🔧 Adjust Room`):** After snapping or choosing a photo, tap **`🦖 Play in This Room!`** right away — or expand **`🔧 Adjust Room`** to name your room, drag the **🥚 Nest**, **☀️ Light**, **⇕ Floor Line**, or furniture boxes/resize handles, add/remove spots (`+ 🛋️ Couch`, `+ 🪑 Table (Hide)`, `+ 📚 Shelf`), or nudge **Floor Tilt / Back Wall Line / Dino Size** sliders. Every tweak auto-saves locally!
- **Hands-Free Tabletop Play:** Camera stays 100% steady and perspective-locked (zero gyro wobble or accidental background orbit) so kids can lay the tablet flat on a table and use both hands for petting, flick-throwing, Firefly/Bubble drawing, hopping onto the photo's couches, Under-Table Peek-a-Boo, and high shelf roosting!
- **In-Play Controls:** Tap **`📍 Move Nest`** to tap a new floor spot right in the photo, or open **`🎭 Fun`** for **`🔍 Room Scan: On/Off`** (3D scanned zone overlay), **`🖼️ Edit Room Photo`**, **`🏠 3D Mock Room` / `🖼️ Room Photo`** toggle, and **`📷 Save Photo`** (composites your dinosaurs onto the room photo!).
- **Entry Screen & In-Room Switching:** Selecting **`🖼️ Photo`** previews your active saved room photo behind the **Entry Showcase** dino and launches **Photo Playroom**, whereas selecting **`🏠 3D Room`** previews and launches directly into the **3D Living Room** (Desktop & Touch) — and you can still flip back and forth in-session anytime via **`🖼️ Photo BG: On/Off`** (Desktop HUD) or **`🏠 3D Mock Room`** (`🎭 Fun` drawer)!

### iPhone & iPad Modes (Safari / Add to Home Screen PWA)
Because iOS/iPadOS Safari does not expose WebXR `immersive-ar`, iPhone and iPad automatically reuse the exact same kid-friendly **Touch HUD** (`PlayroomHud`, `layout: 'handheld'`, with compact iPhone portrait/landscape sizing and a sticky `🎭 Fun` button) across two seamless modes:
- **📷 Camera AR (HTTPS):** Opens the rear camera (`getUserMedia`) behind the transparent 3D scene with smoothed 3DoF gyroscope look-around (`DeviceOrientationEvent`), center-ray floor reticle placement (`📍 Move Nest` also recenters yaw), and touch-pan fallback if motion access is declined.
- **🏠 3D Living Room (works anywhere, zero permissions):** Full interactive cozy 3D living room with **1-finger drag on empty room** to orbit, **2-finger pinch** to zoom/orbit, and all petting, flick-throw, Firefly, and Screen-Perch gestures intact.
- **Desktop Preview Flags:** Add `?iosPreview=1` to preview the iPhone/iPad Entry Card on Mac/PC, or `?tabletUi=1` to open the Touch HUD directly.

---

## 4. Desktop Preview Mode (Mac / PC Browser)

Tests **every single Quest 3 & Pterodactyl feature** inside an interactive 3D mock living room (complete with couch, coffee table, wooden wall shelf, and sunlit window frame!).

### Mouse & Camera Controls
| Input | Action |
| :--- | :--- |
| **Right-Drag** (or Middle-Drag) | Orbit camera around the living room |
| **Mouse Wheel** | Zoom in / out |
| **Left-Drag over Dino** (`1 Pet / Call` tool) | Pet head/chin, tickle belly, or groom Pterodactyl crest/wings (camera auto-locks steady while petting) |
| **Left-Click Dino** (`1 Pet / Call` tool) | Trigger celebratory `Happy Hop` |
| **Left-Click Floor / Couch / Shelf / Wall** | Beckon dino, hop onto couch/table, or command Pterodactyl High Roost / Wall Cling |
| **Left-Click Resting Fetch Ball** | Pick up ball and switch to `5 Fetch Ball` |
| **Left-Click with Tools `2`–`8`** | Toss Berry/Biscuit/Pepper, launch Fetch Ball, aim Firefly (just move mouse!), toss high Fish arc, or place Amber Gem |

### Keyboard Shortcuts
| Key | Action | Species |
| :---: | :--- | :--- |
| **`1`** | `Pet / Call` (Hand tool) | All |
| **`2`** | `Berry` (Sweet treat) | All |
| **`3`** | `Biscuit` (Crunchy treat) | All |
| **`4`** | `Spicy Pepper` (Smoke-puff sneeze!) | All |
| **`5`** | `Fetch Ball` (Room-bouncing ball) | All |
| **`6`** | `Firefly` (Floating firefly chaser) | All |
| **`7`** | `Toss Fish` (High floaty arc for mid-air catch) | `ptero_mini` |
| **`8`** | `Amber Gem` (Talon-fetch treasure gift) | `ptero_mini` |
| **`9`** | `Leafy Fern` (Crunchy herbivore favorite treat) | `trike_baby` |
| **`0`** | `Melon Bowl` (Roll Prehistoric Melon + 3 Soft Bowling Blocks) | `trike_baby` |
| **`A`** | `Leaf Branch` (High-reach Treetop Leaf-Branch favorite treat) | `brachio_baby` |
| **`D`** | `Flower Ring` (Toss glowing Flower Rings to stack up to 3 around neck!) | `brachio_baby` |
| **`E`** | Trigger **Over-Table / Over-Couch Peek** (`table_peek` over furniture edge) | `brachio_baby` |
| **`Q`** | Trigger **Cozy Long-Neck Hug** (`neck_hug` leaning hug & bass purr-hum) | `brachio_baby` |
| **`S`** | Trigger **Gentle-Giant Stomp Dance** (`stomp_dance` + starlight floor ripples!) | `brachio_baby` |
| **`B`** | Trigger **Play-Spar Boop** (foot scrape, mini-charge & palm boop!) | `trike_baby` |
| **`N`** | Spawn **Melon Bowling** lane right in front of the Triceratops | `trike_baby` |
| **`H`** | Toggle **Right Hand Perch** offer (simulated palm) | `ptero_mini` |
| **`L`** | Toggle **Left Hand Perch** offer (for Two-Hand Shuttle!) | `ptero_mini` |
| **`C`** | Trigger **Clap Recall** (shriek & swoop back) | `ptero_mini` |
| **`T`** | Spawn **Thermal Updraft** spiral column | `ptero_mini` |
| **`G`** | Spawn 3-hoop **Sky Hoops** aerial course | `ptero_mini` |
| **`P`** | Trigger **Groom Crest** (`ptero_mini`), **Scratch Frill** (`trike_baby`), or **Rub Neck** (`brachio_baby`) | `ptero_mini`, `trike_baby`, `brachio_baby` |
| **`R`** | Select **🪢 Tug-of-War Rope** (`rex_baby` — click & drag to tug, release mid-tug for tumble!) or command **High Roost** (`ptero_mini`) | `rex_baby`, `ptero_mini` |
| **`W`** | Command **Wall Cling** (fly & cling to wall / window frame) | `ptero_mini` |
| **`F`** | Command **Take Off / Fly** (launches off floor or hand) | `ptero_mini` |
| **`U`** | **`🫧 Bubbles`** tool (click/drag to blow shimmering Soap Bubbles; click bubbles to pop!) | All |
| **`O`** | **`❄️ Snowball`** tool *(Winter Season Dec–Feb / `?winter=1`)* — click dino to snow-boop, click floor to roll & build a Mini Snowman! | All *(Winter)* |
| **`V`** | Toggle **🐾 Playdate Mode** (all hatched dinos roaming together — or use the top-bar **`🐾 Friends`** picker to invite/dismiss individual dinos!) | All (`2+` hatched) |
| **`Z`** | **🥁 Dino Band Jam** (every active dino plays its own grounded/beak-held instrument with a custom `band_jam` loop; press `Z` for full-band beats or click any dino / instrument for a **Solo Riff**!) | Playdate Mode |
| **`K`** | **🧺 Picnic Snack Scatter** (tosses Berry + Fish + Fern + Leaf-Branch for all active dinos!) | Playdate Mode |
| **`J`** | **📸 Gather Herd & Group Pose** (tiered photo formation + **📷 Save Photo**!) | Playdate Mode |
| **`X`** | **🙈 Hide Under Table** (`rex_baby`, `trike_baby`) / **👀 Peek Over Table** (`brachio_baby`) | `rex_baby`, `trike_baby`, `brachio_baby` |
| **`Y`** | **🎹 Floor Mini-Xylophone** *(Bond Lv 8 unlock)* — place/hide the 6-bar rainbow xylophone; click bars yourself or watch your dino jam! | All (`Lv 8+`) |
| **`I`** | Cycle **3D Living Room Time of Day** (`☀️ Morning Sun` → `🌅 Golden Hour` → `🌙 Cozy Night`) with matching sky, sunbeams, fairy lights & floor lamp! | 3D Living Room |
| **`M`** | Toggle **Room Mesh Debug Wireframe** (shows obstacles, hop surfaces, hideouts, high roosts & wall clings) | All |

*(Streamlined Desktop Playroom HUD: top-left **Dino Portrait Medallion Switcher** + **🐾 All** + tappable **💛 Stamp Card** badge; centered **5-Slot Fixed Toy Dock** with upward mini-trays & **🎭 Fun** 2-tab Tricks/Dress-Up popover; top-right **☀️/🌅/🌙 Time-of-Day**, **🔊 Sound**, collapsible **🛠️ Room & Keys** popover with `Room Photo`, `Room Mesh`, `Spatial Lab`, 2-tap `Reset Egg` & shortcut cheat sheet, and **🏠 Menu** — plus 7 clickable 3D Living Room Easter Eggs: Floor Lamp, Window/Curtains, Potted Monstera, Sofa Pillows, Framed Dino Portraits, Toy Basket & Pendulum Wall Clock!)*

### Developer & QA URL Flags
- `?tabletUi=1` — Preview the Android Tablet Touch HUD directly on Desktop.
- `?iosPreview=1` — Preview the iPhone / iPad Safari Entry Card & Touch HUD on Desktop.
- `?photoRoom=1` — Open the **🖼️ Photo Playroom** room-photo scanner modal immediately on load for testing.
- `?testground=1` — Open the interactive **Local Spatial Test Ground** (5 synthetic ground-truth rooms, ARCore/Quest 3 noise simulators, and `.ardtrace.gz` replay scrubber).
- `?animReview=1` (or `?animReview=<species>:<clip>`, e.g. `?animReview=rex_baby:photo_pose`) — Open the interactive **Live 3D Animation Review Studio** running the real `DinoActor` + `SmoothClipBlender` + biological SSS lighting with free orbit/camera presets, 24fps frame stepping/scrubbing, crossfade testing, outfit/costume fit overlays, and live morph/weight telemetry (also linked directly from every card in `animation-review/index.html`).
- `?pwaPreview=android|ios|quest|desktop|native|update` — Preview platform-specific **Save as App (PWA)** install guide modals or the Entry Screen **✨ New update ready!** refresh banner.
- `?winter=1` / `?winter=0` (or `?season=winter` / `?season=off`) — Force **Winter Season** (`❄️ Snowball` gimmick & Lv 1 `🎅 Santa Hat`) on or off year-round for testing!
- `?timeOfDay=morning|golden|cozy_night` (or `?tod=day|sunset|night`) — Launch the Cycles-baked 3D Living Room directly into **Morning Sun**, **Golden Hour**, or **Cozy Night**!
- `?littleExplorer=1` / `?littleExplorer=0` — Preview **🧒 Little Explorer (Ages 3–6)** 100% zero-text picture-only mode (or standard **🦖 Dino Trainer 7+**) across Desktop, `?tabletUi=1`, `?iosPreview=1`, and `?photoRoom=1`!
- `?bondLevel=1..8` — Non-destructive in-memory QA preview at any Bond Heart Stage (e.g. `?bondLevel=8` to test Starlight Harmony Nest upgrades, 3-slot Dress-Up, Sing-Along, Musical Rainbow Fetch Ball & Floor Mini-Xylophone without overwriting `localStorage`).
- `?questDepth=1` — Opt-in developer flag requesting experimental Quest 3 `gpu-optimized` `depth-sensing` during WebXR headset sessions (off by default on Quest 3 to avoid unused GPU depth overhead; Android ARCore `cpu-optimized` depth stays enabled automatically).
- `?perfBench=1` (or `?perfBench=playdate` / `?perfBench=showcase`) — Lazy-loaded cross-device performance benchmark & telemetry overlay (zero production bundle cost) measuring cold-start TTI marks, p50/p95/p99 frame & CPU time, 1% low FPS, `renderer.info` draw calls/triangles/shader program deltas, framebuffer resolution, shadow size, and JS heap across Desktop, iOS/iPadOS, Android ARCore, and Meta Quest 3, with JSON export for before/after comparison.
- `?aiDebug=1` — Lazy-loaded dev-only **DinoMind & Playdate Story Inspector** overlay (`src/dev/aiDebugOverlay.ts`, code-split out of production builds unless passed) displaying each active companion's live `PetBrain` state, `AUTONOMOUS_BEAT` progress, top utility-scored candidate activities, selection reason, and active `PlaydateStoryDirector` vignette cast at 4 Hz with diff-cached DOM writes.

---

## Related Docs
- [HOW_TO_PLAY.md](./HOW_TO_PLAY.md) — Friendly Player's Guide & first 60 seconds
- [INTERACTIONS.md](./INTERACTIONS.md) — Detailed mechanics & Bonding System v3 reference
- [SPECIES.md](./SPECIES.md) — Baby T-Rex, Mini Pterodactyl, Baby Triceratops & Baby Brachiosaurus profiles
- [ARCHITECTURE.md](./ARCHITECTURE.md) — `XrInputAdapter`, `tabletGestures.ts`, and `RoomWorld` raycasting
