# AR Dino Pet — Controls & Gesture Reference

> **Navigation:** [README](../README.md) · [How to Play](./HOW_TO_PLAY.md) · [Design](./DESIGN.md) · [Species](./SPECIES.md) · [Interactions & Bond](./INTERACTIONS.md) · **Controls & Gestures** · [Architecture](./ARCHITECTURE.md) · [Asset Pipeline](./ASSET_PIPELINE.md)

AR Dino Pet runs from a single URL across **five input modes** — **Meta Quest 3 Bare Hand Tracking**, **Meta Quest Touch Plus Controllers**, **Android Tablet / Phone Handheld AR**, **iPhone & iPad (Safari Camera AR & Touch 3D Room)**, and **Desktop Preview Mode** — unified behind clean gameplay intents in [`src/xr/inputAdapter.ts`](../src/xr/inputAdapter.ts), [`src/core/tabletGestures.ts`](../src/core/tabletGestures.ts), [`src/core/cameraArMath.ts`](../src/core/cameraArMath.ts), and [`src/main.ts`](../src/main.ts).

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
| **4** | **Glowing Fetch Ball** | **Prehistoric Amber Gem** | **Prehistoric Melon Bowling** | **🌸 Flower Ring-Toss** | Throw ball, toss talon-fetch Amber Gem, spawn Melon Bowling, or toss stackable Flower Rings onto Brachio's neck! |
| **5** | **Floating Firefly** | **Floating Firefly** | **Floating Firefly** | **Floating Firefly** | Toggle floating firefly on/off; aim with right index finger ray |
| **6** | **Tricks Star** | **Tricks Star** | **Tricks Star** | **Tricks Star** | Cycles & performs your unlocked tricks/emotes |
| **7** | **Wearables Crown** | **Wearables Crown** | **Wearables Crown** | **Wearables Crown** | Cycles & equips unlocked Hats / Scarves / Face wearables (plus **Santa Hat** during Winter Season!) and off |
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
- **Fixed-Angle Anti-Hold-Over Layout:** Core 8 ring slots stay permanently locked to fixed clock angles (`R = 12.5 cm`, `4.6 cm` capture radius, nudged `+5 cm` away from eyes for VAC comfort); seasonal **Winter Snowball** and **Lv 8 Xylophone** appear on a fixed upper outer arc so core slots never shift under kids' fingers.
- **Touch Plus Controller Parity:** `Y`/`B` toggles Quick Ring, **Trigger/Grip** grabs/throws/beckons, **`X`/`A` (hold)** offers Triceratops Play-Spar, **Thumbstick Click** triggers Clap Recall / Playdate Gather, **Upward Flick** conjures Thermal Updrafts, and **Steady Upright Hold** on either controller offers Hand Perch / Two-Hand Shuttle!

### All Bare-Hand Gestures Summary
| Gesture | How to Perform | Result |
| :--- | :--- | :--- |
| **Hatch Egg** | Tap the glowing egg with either hand (4 taps, `420 ms` debounce) | Wobbles, cracks, and hatches your dino |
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
| **Tap Returned Fetch Ball** | `🤚 Pet` tool | Picks up the ball & switches to `⚾ Ball` tool ready to throw again |
| **Tap Anywhere on Floor / Furniture / Wall** | `🤚 Pet` tool | Calls dino over (auto-expands the open AR playpen even when the dino was off-screen!) or sends `ptero_mini` to roost/wall-cling |
| **Pokémon-GO Upward Flick** | `⚾ Ball`, `🐟 Fish`, `💎 Amber`, `🫐 Berry`, `🦴 Biscuit`, `🌶️ Spicy` | Computes cozy 3D launch velocity (`computeFlickLaunchVelocity`) from swipe speed, height, and lateral aim |
| **Single Tap** | Throwable / Treat tools | Tosses Fish high, places Amber/Treat on floor, or lobs Ball to tapped spot |
| **Touch & Drag Finger** | `✨ Firefly` tool | Glides the glowing Firefly smoothly across floors and scanned furniture |
| **Swipe Upward** | While Pterodactyl is on **Screen Perch** | Launches the pterodactyl back into 3D room flight! |
| **Two-Finger Upward Swipe** | Any time with `ptero_mini` hatched (`≥ 55 px` upward) | Conjures a swirling **Thermal Updraft** right in front of you! |

### Kid-Friendly Entry Screen & Off-Screen "Peek-a-Boo" Bubbles (All Devices)
- **Player Profiles (Entry Screen only):** Tap your avatar/color pill in the **"Who's Playing?"** strip above *Pick Your Dino* to switch players (up to 6 isolated 3-dino rosters), tap **`+ Add Player`** to create a profile (8 icons + 6 colors + optional name), or tap **`✏️ Edit Player`** (with a 2-tap delete safety guard).
- **Optional Dino Nicknames:** Tap **`✏️`** on the Spotlight Card or **`✏️ Name Dino`** on the Entry Screen to pick a 1-tap cute preset (`Chompy`, `Sky`, `Bumpy`, etc.) or type a custom nickname.
- **Cute Off-Screen Dino Indicator Bubbles:** Whenever a dino (or unhatched egg) moves out of view — including up to 3 dinos in Playdate Mode — a glossy portrait cloud-bubble with a rotating teardrop pointer tail and tiny activity charm (`💤`, `⚾`, `💎`, `🪽`, `❤️`, or `↩` when behind) appears smoothly along the edge.
  - **Tablet / Phone / Desktop:** **Tap any off-screen bubble** to call that dino right over into view with a happy chirp!
  - **Meta Quest 3:** A gentle stereo-safe 3D peripheral portrait bubble floats at the edge of gaze (`> 38°` off-axis) and fades smoothly away as you turn toward your dino.

### Kid-Friendly Touch HUD Layout
- **Main Menu 2-Step Room Scan & Browser Save (Android WebXR & Meta Quest 3):**
  - **Android Tablet / Phone:** Tap **`🔍 Scan Room & Play AR`** on the Launch Deck for a guided 2-step flow: **Step 1/2** locks exact real floor height (`📍 Lock Floor & Start Scan!`) → **Step 2/2** pans around couches, tables, beds & walls with a `12 Hz` 3×3 ray grid painting live **emerald floor tiles** and **3D height pillars** (`0.10–1.70 m`) → tap **`✅ Done Scanning & Save Room`** to save the layout to your browser (`localStorage`). Next time you tap **`✨ Start Room AR`**, a live **translucent Ghost Room outline** appears on the floor reticle so you can line up your saved furniture in 2 seconds before tapping **`📍 Align & Place Nest!`** (or tap **`🔍 Re-Scan Room`** / **`🗑️ Clear Saved Room`** anytime you switch rooms).
  - **Meta Quest 3:** Tap **`🔍 Scan / Check Room & Play AR`** on the Launch Deck to open passthrough with your **3D Room Mesh, Cyan Hop Surfaces & Gold High Roosts** visible (now extracted automatically even from Quest 3's unified `'global mesh'`!) alongside a stereo floating 3D **`RoomScanPanel3D`** card — poke or ray-pinch **`✅ Done & Play`** (or **`💾 Save & Start Play`** when using automatic hit-test scanning in rooms without Quest Space Setup!).
- **Top Bar:** Species switcher (**`🦖 T-Rex` / `🦅 Ptero` / `🦕 Trike` / `🦒 Brachio`**) + **`🐾 All`** Playdate Mode toggle, tappable **💛 Lv 1–8** Bond badge (opens the **Picture-Book Stamp Card** modal with discreet adult `📊` details!), live visual hint pill, **📍 Move Nest**, **🔊 Mute**, and **✖️ Exit AR**.
- **Bottom Icon Dock** (collapsible via `🐾` paw button): `🤚 Pet`, `🫐 Berry`, `🦴 Biscuit`, `🌶️ Spicy`, `⚾ Ball`, `✨ Firefly`, `🫧 Bubbles`, `❄️ Snow` *(Winter Season Dec–Feb)*, plus species-filtered `🐟 Fish` & `💎 Amber` (`ptero_mini`), `🌿 Fern` & `🍈 Melon` (`trike_baby`), or `🌿 Leaves` & `🌸 Ring` (`brachio_baby`), and pinned **`🎭 Fun`** drawer toggle.
- **Expandable `🎭 Fun` Drawer:**
  - *🐾 Playdate Party* *(Playdate Mode only)*: **🧺 Picnic Snacks** (scatters Berry + Fish + Fern + Leaf-Branch at once), **📸 Gather Pose** (lines up all hatched dinos for a group pose + **📷 Save Photo** on iOS Camera AR / Touch 3D Room), **🎉 Party Dance**.
  - *🦅 Sky & Flight* (`ptero_mini` only): **🖐️ Perch Close** (toggles close-up Screen Perch), **👏 Call Back** (Clap Recall), **🌪️ Wind Spiral** (Thermal Updraft), **⭕ Sky Hoops** (spawns 3-hoop course), **🪶 Groom Crest**, **🪽 Take Off**.
  - *🦕 Triceratops Play* (`trike_baby` only): **🛡️ Play-Spar** (Palm Play-Spar Boop), **🎳 Melon Bowl** (spawns Melon + 3 Soft Bowling Blocks), **✨ Scratch Frill**.
  - *🦒 Brachiosaurus Play* (`brachio_baby` only): **👀 Peek Table** (cranes long neck over scanned table/couch edge), **🤗 Neck Hug** (warm leaning neck-hug), **🥁 Stomp Dance** (pastel starlight floor ripple stomp), **✨ Rub Neck** (forehead dome & neck grooming).
  - *🎭 Tricks & Play:* **🦘 Happy Hop**, **😴 Cozy Nap**, **🙈 Table Hide** (ground dinos duck underneath scanned tables/desks, disappear under the tabletop, peek out at you, and spring out in a Peek-a-Boo pounce!), and all **7 Tricks/Emotes** (showing lock level `🔒 Lv X` until unlocked).
  - *👑 Dress-Up & Room:* All **4 Year-Round Wearables** + **🎅 Santa Hat** *(Lv 1 Winter Season gift!)*, **🔍 Room Scan: On/Off** (toggles ARCore scanned furniture & obstacle debug overlay), **🗑️ Clear Saved Room** (appears when a browser-saved room is stored), and **🥚 New Egg** (2-tap **Confirm Reset** guard so young kids never wipe their buddy by accident!).

> **Note on Android Tablet Orientation:** Chrome Android's ARCore `SurfaceView` locks to the orientation active when you start AR. If you rotate mid-session, a friendly hint reminds you to rotate back (or tap **✖️** and restart AR in the new orientation). See [LEARNINGS.md](./LEARNINGS.md).

### Photo Playroom Mode (Tabletop Two-Hand Mode — Tablets, Smartphones & Desktop)
Designed especially for **kids with small hands** who find it hard to hold a tablet up while touching the screen:
- **Live Snapshot, Gallery Picker & Multi-Room Library (`📸 Photo Playroom` on Entry Screen):** Tap **`📸 Take Room Snapshot`** for a high-resolution live in-app camera viewfinder (with framing guide, **`🔄 Flip`** rear/front camera toggle, and crisp high-res `ImageCapture` up to `2048px`!), **`🖼️ Choose from Gallery`** to pick an existing room photo straight from your phone/tablet's Photos/Albums (also available as **`🖼️ Gallery`** inside the viewfinder and editor, plus drag-and-drop on iPad/Desktop!), or **`✨ Try Sample Room`**. The built-in on-device room scanner automatically detects the **3D perspective floor grid**, **back-wall floor line**, **dominant window/lamp light direction & realistic shadow softness** (displayed as a draggable **`☀️ Light`** handle with a live perspective shadow preview under the Nest!), and furniture spots (**🛋️ Couch** hop surfaces, **🪑 Table** open-underneath hideouts, and **📚 High Shelves** for Pterodactyl roosting), and **auto-saves up to 3 named rooms** locally in your browser so kids can reuse them across future sessions! *(In live iPhone/iPad Camera AR, **`📸 Snap Playroom`** inside **`🎭 Fun`** also captures, scans, and saves your live camera view in 1 tap!)*
- **Optional Quick-Tune:** Name your room, switch between saved room thumbnails, drag the **🥚 Nest**, **⇕ Floor Line**, or furniture boxes/resize handles directly on the preview, add/remove spots (`+ 🛋️ Couch`, `+ 🪑 Table (Hide)`, `+ 📚 Shelf`), or nudge **Floor Tilt / Back Wall Line / Dino Size** sliders — every tweak auto-saves locally before you tap **🦖 Play in This Room!**.
- **Hands-Free Tabletop Play:** Camera stays 100% steady and perspective-locked (zero gyro wobble or accidental background orbit) so kids can lay the tablet flat on a table and use both hands for petting, flick-throwing, Firefly/Bubble drawing, hopping onto the photo's couches, Under-Table Peek-a-Boo, and high shelf roosting!
- **In-Play Controls:** Tap **`📍 Move Nest`** to tap a new floor spot right in the photo, or open **`🎭 Fun`** for **`🔍 Room Scan: On/Off`** (3D scanned zone overlay), **`🖼️ Edit Room Photo`**, **`🏠 3D Mock Room` / `🖼️ Room Photo`** toggle, and **`📷 Save Photo`** (composites your dinosaurs onto the room photo!).
- **Entry Screen & 3D Living Room Background:** Once a room photo is saved, it automatically appears in the background of the **Entry Showcase** and **3D Living Room** (Desktop & Touch) too — use **`🖼️ Photo BG: On/Off`** (Desktop HUD) or **`🏠 3D Mock Room`** (`🎭 Fun` drawer) to flip back and forth anytime!

### iPhone & iPad Modes (Safari / Add to Home Screen PWA)
Because iOS/iPadOS Safari does not expose WebXR `immersive-ar`, iPhone and iPad automatically reuse the exact same kid-friendly **Touch HUD** (`TabletArHud`, with compact iPhone portrait/landscape sizing and a sticky `🎭 Fun` button) across two seamless modes:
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
| **`R`** | Command **High Roost** (fly to wall shelf / high perch) | `ptero_mini` |
| **`W`** | Command **Wall Cling** (fly & cling to wall / window frame) | `ptero_mini` |
| **`F`** | Command **Take Off / Fly** (launches off floor or hand) | `ptero_mini` |
| **`U`** | **`🫧 Bubbles`** tool (click/drag to blow shimmering Soap Bubbles; click bubbles to pop!) | All |
| **`O`** | **`❄️ Snowball`** tool *(Winter Season Dec–Feb / `?winter=1`)* — click dino to snow-boop, click floor to roll & build a Mini Snowman! | All *(Winter)* |
| **`V`** | Toggle **🐾 Playdate Mode** (all hatched dinos roaming together!) | All (`2+` hatched) |
| **`K`** | **🧺 Picnic Snack Scatter** (tosses Berry + Fish + Fern + Leaf-Branch for all hatched dinos!) | Playdate Mode |
| **`J`** | **📸 Gather Herd & Group Pose** (tiered photo formation + **📷 Save Photo**!) | Playdate Mode |
| **`X`** | **🙈 Hide Under Table** (`rex_baby`, `trike_baby`) / **👀 Peek Over Table** (`brachio_baby`) | `rex_baby`, `trike_baby`, `brachio_baby` |
| **`Y`** | **🎹 Floor Mini-Xylophone** *(Bond Lv 8 unlock)* — place/hide the 6-bar rainbow xylophone; click bars yourself or watch your dino jam! | All (`Lv 8+`) |
| **`M`** | Toggle **Room Mesh Debug Wireframe** (shows obstacles, hop surfaces, hideouts, high roosts & wall clings) | All |

*(Additional HUD buttons: **💛 Stamp Card**, **Hop Couch / Perch Couch**, **Hide Table**, **🎹 Xylophone (Lv 8)**, **Hop**, **Nap**, **Sound On/Off**, **Reset Egg**, **Menu**, plus top-bar Species Switcher and unlocked Tricks/Wearables strip with 3-slot `hat` + `neck` + `face` Dress-Up.)*

### Developer & QA URL Flags
- `?tabletUi=1` — Preview the Android Tablet Touch HUD directly on Desktop.
- `?iosPreview=1` — Preview the iPhone / iPad Safari Entry Card & Touch HUD on Desktop.
- `?photoRoom=1` — Open the **🖼️ Photo Playroom** room-photo scanner modal immediately on load for testing.
- `?testground=1` — Open the interactive **Local Spatial Test Ground** (5 synthetic ground-truth rooms, ARCore/Quest 3 noise simulators, and `.ardtrace.gz` replay scrubber).
- `?pwaPreview=android|ios|quest|desktop|native|update` — Preview platform-specific **Save as App (PWA)** install guide modals or the Entry Screen **✨ New update ready!** refresh banner.
- `?winter=1` / `?winter=0` (or `?season=winter` / `?season=off`) — Force **Winter Season** (`❄️ Snowball` gimmick & Lv 1 `🎅 Santa Hat`) on or off year-round for testing!
- `?bondLevel=1..8` — Non-destructive in-memory QA preview at any Bond Heart Stage (e.g. `?bondLevel=8` to test Starlight Harmony Nest upgrades, 3-slot Dress-Up, Sing-Along, Musical Rainbow Fetch Ball & Floor Mini-Xylophone without overwriting `localStorage`).

---

## Related Docs
- [HOW_TO_PLAY.md](./HOW_TO_PLAY.md) — Friendly Player's Guide & first 60 seconds
- [INTERACTIONS.md](./INTERACTIONS.md) — Detailed mechanics & Bonding System v3 reference
- [SPECIES.md](./SPECIES.md) — Baby T-Rex, Mini Pterodactyl, Baby Triceratops & Baby Brachiosaurus profiles
- [ARCHITECTURE.md](./ARCHITECTURE.md) — `XrInputAdapter`, `tabletGestures.ts`, and `RoomWorld` raycasting
