# AR Dino Pet

A cross-device WebXR and 3D living-room virtual pet application where kids hatch, bond with, and play alongside four dinosaur species across Meta Quest 3, Android ARCore, iPhone/iPad, and Desktop Preview.

## Language

### Play Sessions & Spatial Room

**Play Session Mode**:
The exclusive runtime mode of the application (`menu_showcase`, `desktop_3d`, `touch_3d`, `photo_playroom`, `camera_ar`, `xr_handheld`, or `xr_quest`), including its active placement and room-scanning phase.
_Avoid_: Session flags, mode booleans

**Photo Playroom**:
A hands-free tabletop play mode backed by a user-supplied room photo with a locked perspective camera, extracted furniture zones, and real-photo occlusion slabs.
_Avoid_: Photo background, wallpaper mode

**Cozy Floor Nest**:
The physical-scale floor anchor where an egg hatches, dinosaurs nap, and Bonding progress milestones bloom.
_Avoid_: Spawn point, home base

**Room Play Area**:
The unified floor, wall, obstacle, and elevated-surface spatial model of the active room used for navigation, toy collisions, and dinosaur behaviors.
_Avoid_: Navmesh, room bounds

**Saved Room Scan**:
A nest-local persisted snapshot of scanned furniture, hop surfaces, roosts, and hideouts reused across Android ARCore and Quest fallback sessions.
_Avoid_: Room cache, depth dump

**Ghost Room**:
The translucent alignment wireframe preview of a Saved Room Scan shown while locking the floor reticle at session start.
_Avoid_: Debug mesh, scan wireframe

**Hop Surface**:
An elevated horizontal furniture surface, such as a couch cushion or tabletop, that ground dinosaurs can jump onto and off of.
_Avoid_: Jump pad, ledge

**Hideout Spot**:
An open-underside table shelter with a tabletop-only occlusion slab where dinosaurs crouch, lurk, and play peek-a-boo.
_Avoid_: Crawl space, under-table zone

**High Roost**:
An elevated shelf or ledge (`0.72–2.28 m`) where flying species land and perch above the room.
_Avoid_: Air perch, shelf spot

**Wall Cling Spot**:
A vertical wall or window-frame anchor where flying species cling with splayed wing claws.
_Avoid_: Wall perch, vertical anchor

**Playroom Runtime**:
The shared orchestration seam connecting active companions, session state, toys, world audio, particles, and HUD across `src/app/`.
_Avoid_: Host bag, binding dump, app context

### Companions, Behavior & Playdate

**Companion Slot**:
A live dinosaur instance pairing one pure-TS `PetBrain`, one Three.js `DinoActor`, and its diegetic `ThoughtBubble3D`.
_Avoid_: Companion view, pet entry, dino handle

**State Spec**:
The authoritative descriptor for one of `PetBrain`'s behavioral states, defining its step behavior, priority tier, flight status, look-at rule, clip, and facial morph profile.
_Avoid_: State switch, state metadata table

**Frame Inputs**:
The single pre-allocated bundle of per-frame toy, hand, and environment stimuli passed into `PetBrain` on each simulation tick.
_Avoid_: Stimulus setters, per-frame pushes

**Playdate Mode**:
A multi-companion session where two or more hatched species roam, share toys, and interact socially in the same room.
_Avoid_: Multi-pet mode, show-all mode

**Trio Chemistry**:
A species-specific multi-dino interaction choreographed between companions, such as a T-Rex and Triceratops Play-Spar Duel or a Pterodactyl Shadow Flyby.
_Avoid_: Group emote, buddy animation

**Contagious Chain**:
A social ripple behavior triggered by one companion and copied by others in Playdate Mode, such as a parade march, yawn-to-cuddle nap, or pepper sneeze startle.
_Avoid_: Chain emote, social cascade

**Herd Familiarity**:
Persisted pairwise social familiarity earned between two species across shared Playdate sessions.
_Avoid_: Buddy XP, friendship score

**Dino Mind**:
The offline pure-TS autonomous deliberation layer (`src/core/mind/`) that gives each species distinct personality-driven curiosity, short-term comedic memory, and Pixar-readable multi-beat behavior on top of `PetBrain`'s motor states.
_Avoid_: Idle RNG, script queue

**Room Interest**:
A typed, scored affordance extracted from the active `RoomPlayArea`, resting toys, sunbeams, nest props, or player presence that a dinosaur can autonomously notice, inspect, poke, or bask in.
_Avoid_: Waypoint tag, prop anchor

**Beat Activity**:
A bounded, instantly interruptible declarative sequence of readable Pixar beats (`notice`, `approach`, `act`, `cheeky_check`, `payoff`) executed inside `PetBrain`'s calm `AUTONOMOUS_BEAT` state.
_Avoid_: Cutscene, idle macro

**Playdate Vignette**:
A role-based multi-dino cartoon story (`PlaydateStoryDirector`) casting 2+ companions into synchronized setup, cheeky escalation, and warm payoff beats with an open door for player jump-ins and zero-orphan interruption.
_Avoid_: Scripted event, buddy cutscene

**Curiosity Contagion**:
The lightweight Playdate blackboard broadcast through which one dinosaur's solo discovery invites nearby calm buddies to wander over and investigate too without triggering feedback loops.
_Avoid_: Swarm follow, herd mimicry

### Bonding & Cozy Progression

**Heart Stage**:
A dinosaur's primary Bond level (Lv 1–8), governing physical growth, closer AI proxemics, unlocked tricks, wearables, and Nest Sanctuary upgrades.
_Avoid_: XP level, affection rank

**Daily Golden Stamp**:
One of five daily Care Pillar milestones awarding Bond Points and lighting a golden medallion on the Cozy Floor Nest and Stamp Card.
_Avoid_: Daily quest, achievement

**Reunion Spark**:
A non-punishing catch-up bank earned after days away that doubles Daily Golden Stamp rewards upon return.
_Avoid_: Comeback bonus, streak recovery

**Desire Bubble**:
A golden-haloed diegetic Thought Bubble signaling an immediate play or care wish that awards bonus Bond Points when fulfilled.
_Avoid_: Request icon, mood prompt

**Satiation Bucket**:
A per-activity extended-play cap whose Bond Point gain tapers cleanly to zero without punishing continued play, encouraging gentle activity variety.
_Avoid_: Cooldown nerf, XP throttle

**Cozy Keepsake**:
An endless post-max-stage Bond milestone earned after reaching Heart Stage Lv 8 and collected in the Stamp Card.
_Avoid_: Prestige level, overflow XP

### Toys, Gimmicks & Input

**Playroom Toy Sims**:
The single pure-TS simulation owner (`PlayroomToySims`) composing all nine active playroom toy simulations, their stimulus types, and shared ballistic physics, paired with a visual-only `ToyManager` seam.
_Avoid_: World sims, toy physics bag

**Gimmick**:
A registered interactive play activity with an explicit lifecycle policy (`persist_until_switched`, `consumable`, `active_to_passive_rest`, `time_bounded`, or `instant_action`), conflict group, and coordinated teardown.
_Avoid_: Toy mode, interactive feature

**Held Item Controller**:
The pure-TS Quest 3 hand-tracking state machine governing pinch-hold, carry promotion, occlusion grace, flick launches, and drop re-grab cooldowns.
_Avoid_: Held-item helpers, XR grab flags

**Screen Perch**:
A close-up, camera-pinned resting pose for handheld `ptero_mini` falconry on tablets, phones, and desktop.
_Avoid_: Camera attach, face perch

### Diegetic XR, UI & Assets

**Playroom HUD**:
The single user-interface seam presenting desktop and handheld WebXR `dom-overlay` playroom controls from one shared wearable and tool catalog.
_Avoid_: Desktop/handheld HUD pair, dual HUD

**Quick Ring**:
The Quest 3 palm-up, fixed-angle 3D radial tool menu and center Soap Bubble hub used for zero-text bare-hand interaction.
_Avoid_: Radial HUD, wrist menu

**Peek-a-Boo Bubble**:
A tappable 2D or stereo 3D peripheral portrait indicator pointing toward an off-screen dinosaur.
_Avoid_: Offscreen arrow, compass badge

**Stamp Card**:
The zero-literacy picture-book progress modal displaying Heart Stage, Daily Golden Stamps, Keepsakes, and an optional plain-English Details view for grown-ups.
_Avoid_: Stats screen, progress dialog

**Little Explorer Mode**:
A simplified Grown-Up Corner preset reducing HUD density for younger pre-readers (ages 3–6).
_Avoid_: Easy mode, kid mode

**Shared Prototype Registry**:
The explicit owner of loaded glTF wearable, mounted-prop, and icon mesh prototypes shared across `DinoActor`, `QuickRing3D`, and toy renderers.
_Avoid_: Initial actor prototypes, clone source

**Socket Anchor**:
An upright, inverse-rest-quaternion child anchor under a character socket bone that isolates wearable orientation and fit from Blender bone roll.
_Avoid_: Bone mount, attachment node
