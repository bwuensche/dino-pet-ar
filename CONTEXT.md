# AR Dino Pet

A cross-device WebXR and 3D living-room virtual pet application where kids hatch, bond with, and play alongside four dinosaur species across Meta Quest 3, Android ARCore, iPhone/iPad, and Desktop Preview.

## Language

### Play Sessions & Spatial Room

**Play Session Mode**:
The exclusive runtime mode of the application (`menu_showcase`, `desktop_3d`, `touch_3d`, `photo_playroom`, `camera_ar`, `xr_handheld`, or `xr_quest`), including its active placement and room-scanning phase.
_Avoid_: Session flags, mode booleans

**Cozy Floor Nest**:
The physical-scale floor anchor where an egg hatches, dinosaurs nap, and Bonding progress milestones bloom.
_Avoid_: Spawn point, home base

**Saved Room Scan**:
A nest-local persisted snapshot of scanned furniture, hop surfaces, roosts, and hideouts reused across Android ARCore and Quest fallback sessions.
_Avoid_: Room cache, depth dump

**Playroom Runtime**:
The shared orchestration seam connecting active companions, session state, toys, world audio, particles, and HUD across `src/app/`.
_Avoid_: Host bag, binding dump, app context

### Companions & Behavior

**Companion Slot**:
A live dinosaur instance pairing one pure-TS `PetBrain`, one Three.js `DinoActor`, and its diegetic `ThoughtBubble3D`.
_Avoid_: Companion view, pet entry, dino handle

**State Spec**:
The authoritative descriptor for one of `PetBrain`'s 79 behavioral states, defining its step behavior, priority tier, flight status, look-at rule, clip, and facial morph profile.
_Avoid_: State switch, state metadata table

**Frame Inputs**:
The single pre-allocated bundle of per-frame toy, hand, and environment stimuli passed into `PetBrain` on each simulation tick.
_Avoid_: Stimulus setters, per-frame pushes

### Toys, Gimmicks & Input

**Playroom Toy Sims**:
The single pure-TS simulation owner (`PlayroomToySims`) composing all 9 active playroom toy simulations (`bubbles`, `snowball`, `treats`, `bowling`, `tugRope`, `fetchBall`, `aerial`, `flowerRing`, `keepsakes`), their stimulus types, and shared ballistic physics (`toyPhysics.ts`), paired with a visual-only `ToyManager` seam.
_Avoid_: World sims, toy physics bag

**Gimmick**:
A registered interactive play activity with an explicit lifecycle policy (`persist_until_switched`, `consumable`, `active_to_passive_rest`, `time_bounded`, or `instant_action`), conflict group, and coordinated teardown.
_Avoid_: Toy mode, interactive feature

**Held Item Controller**:
The pure-TS Quest 3 hand-tracking state machine governing pinch-hold, carry promotion, occlusion grace, flick launches, and drop re-grab cooldowns.
_Avoid_: Held-item helpers, XR grab flags

### Presentation & Assets

**Playroom HUD**:
The single user-interface seam presenting desktop and handheld WebXR `dom-overlay` playroom controls from one shared wearable and tool catalog.
_Avoid_: Desktop/handheld HUD pair, dual HUD

**Shared Prototype Registry**:
The explicit owner of loaded glTF wearable, mounted-prop, and icon mesh prototypes shared across `DinoActor`, `QuickRing3D`, and toy renderers.
_Avoid_: Initial actor prototypes, clone source
