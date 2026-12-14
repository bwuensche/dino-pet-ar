# New Dinosaur Species — Codebase Implementation Checklist

Exact file-by-file wiring map verified against the **AR Dino Pet** repository.
Check off every section so no subtle subsystem (wearables, headroom, Playdate,
Winter Snowballs, Bonding v3 keepsakes, Quick Ring, or CI guardrails) is missed.

---

## 1. Blender Assets & Build Scripts

- [ ] `assets/concept/<species_id>_variants.png` — Selected concept proposal sheet
- [ ] `assets/concept/<species_id>_turnaround.png` — Locked 4-view orthographic turnaround
- [ ] `public/assets/portraits/<species_id>.png` — Square UI portrait (used in Entry Cards & Off-Screen Peek-a-Boo bubbles)
- [ ] `blender/scripts/<species_id>_animations.py` — Armature (`≤ 32` bones) + **25 standard NLA clips** + species-exclusive clips (Blender 5.2 slotted `Action`s, `align_up=(0, 0, -1)` on `-Y` axial/`jaw`/`eyelid_L/R`, bone-local hip offsets, programmatic axis & eyelid-clearance assertions)
- [ ] `blender/scripts/build_<species_id>.py` — High-to-low Cycles PBR sculpt (`≤ 20,000` tris, MikkTSpace normals, exploded-isolation AO, packed ORM, 8-bit sRGB vs float linear rules, `3–5` morph targets, `mesh.data.validate()`) → `public/assets/models/<species_id>.glb`
- [ ] *(If new props/treats)* `blender/scripts/build_toys.py` → regenerate `public/assets/models/toys.glb`
- [ ] *(If new wearables)* `blender/scripts/build_wearables.py` → regenerate `public/assets/models/wearables.glb`
- [ ] `package.json` — Add `"assets:<species_id>"` script and append it to `"assets:all"`
- [ ] Run `pnpm run assets:qa -- public/assets/models/<species_id>.glb --wearables public/assets/models/wearables.glb --toys public/assets/models/toys.glb` and inspect **all** generated PNG sheets + `qa_report.json`

---

## 2. Pure TypeScript Core (`src/core/` — ZERO Three.js / DOM / WebXR Imports!)

- [ ] **`src/core/domain/species.ts`**
  - Add `'<species_id>'` to `SpeciesId` union and `ALL_SPECIES_IDS`
  - Add complete `SPECIES_REGISTRY.<species_id>` config (`displayName`, `shortName`, `paletteName`, `styleBadge`, `tagline`, `description`, `sizeLabel`, `accentHex`, `portraitPath`, `highlights`, `modelPath`, `locomotionMode`, `canPerchOnHand`, `baseHeightMeters`, `wingspanMeters`, `scaleByBondLevel` Lv 1–8, speeds, `turnSpeedRadPerSec`, `eggTapsToHatch`, `hatchAnimDurationSec`, `happyHopDurationSec`, `voicePitchMultiplier`, `eggTintHex`) and `getFavoriteTreatForSpecies('<species_id>')`
- [ ] **`src/core/domain/petState.ts`**
  - Add 5 nickname presets to `SPECIES_NICKNAME_PRESETS.<species_id>`
  - Add any new `ThoughtBubbleKind` IDs (e.g., `food_<treat>`, `play_<toy>`) and wire `getThoughtBubbleForMood()` / `getThoughtBubbleForDesire()` / `getThoughtBubbleForMilestone()` / `isThoughtFulfilledByCategory()`
  - *(If new wearables/tricks)* Add to `WearableId` / `WEARABLE_CATALOG` or `TrickId` / `TRICK_CATALOG` and unlock-level helpers
- [ ] **`src/core/domain/bondingV3.ts`**
  - Add `<species_id>` strings to every entry in `BOND_MILESTONES` (`Lv 1` through `Lv 8` `hintBySpecies`)
  - Add **24 themed keepsakes** to `SPECIES_KEEPSAKES.<species_id>` covering Lv 5–8+ (`id`, `emoji`, `label`, `colorHex`)
  - Wire any new gimmick category/milestone completion checks & `pickDesireCategory` / `pickSuggestedVarietyCategory` pools
- [ ] **`src/core/brain/petBrain.ts`** (and `src/core/brain/*`)
  - Calibrate `computeHeadroomHeight()` (`bareHeightLocal`, `hatBaseY`, `hatSocketScale`, `animHeadroom`) for under-table hideout & headroom clearance
  - Add species capability helper (e.g., `is<Species>()`) and any new `BrainState`s / `BrainEvent`s / gimmick methods
  - Wire `pickWelcomeGiftKind()` (Lv 7 Welcome-Home Gift Bringer item)
  - Ensure `resetToEgg()` and `sanitizePose()` reset all new state-machine fields cleanly!
- [ ] **`src/core/sims/bubbleSim.ts`**
  - Add species height reach & bubble reaction behavior in `findTargetForSpecies()` / pop handling
- [ ] **`src/core/sims/snowballSim.ts`**
  - Add species-specific Winter Snowball Fight comedy (`SnowballSim` + `sourceSpecies`) and Snowman Smash behavior
- [ ] **`src/core/gameplay/playdateDirector.ts`**
  - Verify `computeGatherPoseSlots()` handles 4+ hatched dinos cleanly in a balanced semicircle (no overlapping slots!)
  - Add species-specific Playdate pair chemistry & reaction hooks
- [ ] **`src/core/persistence/saveStore.ts`**
  - Confirm `createInitialRoster()` & `normalizePlayerProfilesSave()` iterate `ALL_SPECIES_IDS` so existing `schemaVersion: 3` saves automatically populate an unhatched profile for the new species without data loss!

---

## 3. 3D Rendering & Synthesized Audio (`src/render/`)

- [ ] **`src/render/dino/speciesRenderProfiles.ts`**, **`src/render/dino/wearableMount.ts`** & **`src/render/dino/dinoActor.ts`**
  - Calibrate `mountSocketAnchor()` scale for `socket_hat` and `socket_neck` (`wearableMount.ts`)
  - Calibrate `face_slot_offset` (`position` + `scale`) for the 3rd `face` slot (`Star Shades`, `Aviator Goggles`, or new face wearables)
  - Calibrate `getThoughtBubbleClearanceMeters()`, `cheerHaloMesh` / `unlockRevealGroup` height, and `hitTarget` collider scale for the species' silhouette (`speciesRenderProfiles.ts`)
  - Ensure baked `.glb` morph targets include standard runtime expression keys (`happy_smile`, `blink_crescent`, and `puff_cheeks` or `brow_fierce`) for `DinoActor` mood/satiation body language
  - Add custom grooming touch-zone colliders (e.g., `plates`, `shell`, `tail_club`) in `speciesRenderProfiles.ts` (`groomZones`)
  - Register any new looping species-exclusive clips in `LOOPING_CLIPS` (`dinoActor.ts`)
  - Add any procedural bone overlays (save each overlaid bone's post-mixer `*AnimQuat` after `mixer.update(dt)` and restore ONLY `*AnimQuat` before the next update — NEVER reset animated bones to T-pose `restQuat`!)
  - *(Optional)* Mount a winter snow-boop prop in `mountWinterSnowProps()`
- [ ] **`src/render/toys/toyManager.ts`** *(if new toys/treats)*
  - Load new `toy_*` nodes from `toys.glb` (or zero-GC procedural Three.js pools)
  - Extend Picnic Snack Scatter (`spawnPicnicScatter`) if 4+ dinos are hatched simultaneously
- [ ] **`src/render/xrUi/thoughtBubble3D.ts`** *(if new thought bubble icons)*
  - Paint new crisp pre-baked canvas icons for the species' favorite treat/toy
- [ ] **`src/core/audio/audioDesign.ts`**, **`src/render/audio/audioEngine.ts`** & **`src/render/audio/*Cues.ts`**
  - Add the species biological formant & vocal profile to `SPECIES_AUDIO_PROFILES` (`src/core/audio/audioDesign.ts`, plus Playdate multi-part Sing-Along harmony) and use `pushSpecies()` / `popSpecies()` (or `pushSpeciesAndWorldSource()` / `popSpeciesAndWorldSource()`) for zero-GC Playdate voice scoping in `AudioEngine`
  - Add synthesized procedural SFX for every new gimmick & grooming zone
- [ ] **`src/render/scene/particlePool.ts`** *(optional)*
  - Add themed burst helpers for signature gimmicks if needed (zero-GC!)

---

## 4. UI, Input, CSS, Kids XR Feedback & Main Orchestration (`src/ui/`, `src/xr/`, `src/app/`, `src/main.ts`, `src/style.css`)

> **Follow [`.agents/skills/kids-xr-ux-and-feedback/SKILL.md`](../../kids-xr-ux-and-feedback/SKILL.md)** so the new species inherits spatial permanence (fixed 5-slot Toy Dock & 8-slot `QuickRing3D`), bi-directional Desire beaconing, Portrait micro-badges, Little Explorer (3–6) zero-reading celebrations, and master-limited species-voiced audio!

- [ ] **`src/core/hud/kidMenu.ts`** & **`src/core/hud/offscreenIndicator.ts`**
  - Add `SPECIES_UI_THEME.<species_id>`, `getTreatToolsForSpecies()`, `getPlayToysForSpecies()`, and map any new `ThoughtBubbleKind` in `getDesireDockSlot()`, `getThoughtBubbleEmoji()`, `getPortraitMicroBadge()`, and `deriveOffscreenCharm()`
- [ ] **`src/style.css`**
  - Add `.overlay-backdrop[data-species='<species_id>']` ambient gradient theme
  - Ensure any new species-scoped Desktop/Tablet buttons respect `.hidden { display: none; }`
- [ ] **`src/ui/entryScreen.ts`**
  - Add species card styling/emoji/showcase camera offset if needed (check that 4+ species cards wrap/scroll cleanly on both Desktop and narrow `390px` iPhone portrait!)
- [ ] **`src/render/xrUi/quickRing3D.ts`** & **`src/xr/inputAdapter.ts`**
  - Configure species-aware Quest 3 Palm-Up Quick Ring slots (Slots 2–4) and any new bare-hand gesture detector (with hysteresis & cooldowns, zero mic permissions)
- [ ] **`src/ui/playroomHud.ts`**
  - Add species emoji & short label to top-bar species switcher (ensure top bar stays compact on `390px` iPhone portrait!)
  - Add species-filtered Bottom Dock tool buttons and a dedicated `🎭 Fun` Drawer section for the species' exclusive gimmicks
- [ ] **`src/ui/stampCardModal.ts`**
  - Add species emoji mapping
- [ ] **`src/ui/offscreenBubbleHud.ts`** & **`src/render/xrUi/offscreenBubble3D.ts`**
  - Verify `ALL_SPECIES_IDS` loop renders portrait, ring color, and balanced side-sign spacing cleanly for 4+ dinos
- [ ] **`index.html`**, **`src/core/input/desktopShortcuts.ts`**, **`src/app/`** & **`src/main.ts`**
  - Wire Desktop HUD species switcher button, species-filtered tool buttons, gimmick action buttons, and non-colliding keyboard shortcuts
  - Wire Quest 3 / Tablet / Desktop event handling (`PetBrain` events in `src/app/brainEventRouter.ts` → SFX, particles, haptics, Bonding v3 awards, Playdate notifications)
  - Wire Winter Snowball & Bubble species reactions in `src/app/`

---

## 5. Automated Tests (`tests/`)

- [ ] **`tests/guardrails/assetContracts.test.ts`**
  - Add species-exclusive clip list assertion (alongside `STANDARD_25_CLIPS`)
  - Add any new `toys.glb` / `wearables.glb` node assertions
- [ ] **`tests/unit/domain/petCore.test.ts`**
  - Add comprehensive species test (registry config, Lv 1–8 scale curve, headroom math, save/load round-trip, signature gimmicks, grooming, favorite treat)
- [ ] **`tests/unit/domain/bondingV3.test.ts`**
  - Verify `BOND_MILESTONES.hintBySpecies` and 24 `SPECIES_KEEPSAKES` entries exist for all `ALL_SPECIES_IDS`
- [ ] **`tests/unit/domain/playdateDirector.test.ts`**
  - Verify `getFavoriteTreatForSpecies`, `computeGatherPoseSlots` with 4+ dinos, and any new Playdate pair chemistry
- [ ] **`tests/unit/sims/bubbleSim.test.ts`** & **`tests/unit/sims/snowballSim.test.ts`**
  - Add tests covering the new species' Soap Bubble and Winter Snowball reactions
- [ ] **`tests/unit/platform/playerProfiles.test.ts`**
  - Verify v3 save/load & nickname presets work cleanly for the new species
