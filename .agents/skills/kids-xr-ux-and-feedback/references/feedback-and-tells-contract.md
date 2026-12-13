# AR Dino Pet — Feedback & Telltales Codebase Contract

Exact file-by-file contracts to preserve whenever adding or modifying interactions, species, menus, audio, or VFX.

---

## 1. Pure-TS Core Tells (`src/core/` — Zero Three.js / DOM / WebXR Imports)

- **Mood Dynamics (`src/core/domain/petState.ts`):**
  - `stepCozyMoods()` gently decays `curiosity` during calm idle (`-0.005/s`) and caps active-play `playfulness`/`curiosity` (`0.95` / `0.92`).
  - `getDominantMood()` gives urgent physiological needs (`hunger >= 0.70`, `sleepiness >= 0.70`) tie-break priority so dinos never freeze on `'curious'`/`'playful'`.
- **Concrete Thought Bubbles (`src/core/domain/petState.ts`, `src/core/brain/petBrain.ts`):**
  - `ThoughtBubbleKind` has **25 concrete icons** (including `full_tummy`, `confused_blocked`, `play_firefly`, `play_hide_seek`, `play_sky_hoops`, `play_hand_perch`, `music_note`, `wearable_hat`, `play_snowball`). Never overload `curious_sparkle` or `trick_star` for distinct concrete toys!
  - Always set `thoughtSource: ThoughtBubbleSource` (`'mood' | 'desire' | 'milestone' | 'stamp_hint' | 'buddy' | 'full_tummy' | 'confused'`) whenever assigning `activeThought`. `thoughtBubbleIsGolden` MUST be true **only** for `'desire' | 'milestone'`.
  - Keep all Playdate states (`BUDDY_GREET`, `BUDDY_SPAR`, `BUDDY_FLYBY`, `BUDDY_PLAY`, `BUDDY_GATHER_POSE`) and transient `'full_tummy'`/`'confused'` bubbles preserved in `updateThoughtBubble()`.
  - Filter room-dependent Desires (e.g. `hide_seek` requires `hasHideout: true`) and rotate stale Desires (`105 s` TTL).
- **Structured Satiation & Lures (`src/core/domain/bondingV3.ts`, `src/core/brain/petBrain.ts`):**
  - `BondBoutResult` returns `satiationReason: 'bucket_empty' | 'variety_repeat' | 'daily_pool_full' | null`. On `'variety_repeat'`, call `pickSuggestedVarietyCategory()` to show a zero-text fresh-game thought bubble.
  - `BrainSnapshot` exposes: `moodIntensity`, `thoughtBubbleSource`, `activeDesireCategory`, `tummyFullness01`, `boutProgress01`, `waitingForHeldTreat`, `awaitingHighFive`, `carryingGiftKind`, `quirk`, `hasReunionSpark`, `isSlowChewing`, `fullTummyDeclineActive`, `menuAnticipationActive`.
  - `BrainEvent` includes: `egg_wiggle_invite`, `target_unreachable`, `desire_started`, `hide_rustle_giggle`, `perch_locator_chirp`, `quirk_emerged`, `menu_anticipation`, `snow_neck_catch`, and `bond_level_up.unlockedFeatures`.
  - Always wire `recordHerdCoopMoment()`'s `tierUp` result into celebratory feedback (`playHerdTierFanfare` + golden hearts + storybook toast).
- **Bi-Directional Menu & Offscreen Helpers (`src/core/hud/kidMenu.ts`, `src/core/hud/offscreenIndicator.ts`):**
  - `getDesireDockSlot(bubble, source)` maps Desires/Milestones onto permanent fixed slots (`'hand' | 'treats' | 'play_toy' | 'magic' | 'fun'`).
  - `getPortraitMicroBadge(params)` computes live top-bar Portrait Medallion micro-badges (`💤`, `🎁`, `🙈`, `👀`, `❓`, `😋`, Golden Desire, `🫐`, `🌙`, `❤️`).
  - `deriveOffscreenCharm(params)` drives BOTH 2D `OffscreenBubbleHud` and Quest 3 `OffscreenBubble3D` charms + golden Desire halos.

---

## 2. 3D Visuals, Audio & Quest 3 Parity (`src/render/`)

- **`DinoActor` (`src/render/dino/dinoActor.ts`):**
  - Caches baked morph targets (`happy_smile`, `blink_crescent`, `puff_cheeks`, `brow_fierce`) and optional tail bones on `.glb` load, saving each procedurally overlaid bone's post-mixer `*AnimQuat` immediately after `mixer.update(dt)` and restoring ONLY `*AnimQuat` before the next `mixer.update(dt)` (never T-pose `restQuat`!).
  - Drives organic blinking, mood-driven idle posture/head-tilt/tail-wag, `0.66×` mixer speed on `isSlowChewing`, `puff_cheeks` on `fullTummyDeclineActive`, and eager perk-up on `waitingForHeldTreat` / `menuAnticipationActive`.
  - Exposes `getThoughtBubbleClearanceMeters(scale)` accounting for species skull/frill/dome height + equipped hat clearance; advances `santaHatClock` unconditionally once per frame.
- **`ThoughtBubble3D` (`src/render/xrUi/thoughtBubble3D.ts`):**
  - Uses one shared `1024×512` (`8×4`) pre-baked `CanvasTexture` atlas + one shared rotating golden halo/stars sprite (`isGolden === true` only).
- **`ParticlePool` (`src/render/scene/particlePool.ts`):**
  - `144`-slot zero-GC instanced pools with **6 distinct meshes** (idle meshes set `visible = false` for 0 draw calls): octahedron sparkles, soft smoke/dust puffs, **3D extruded Hearts**, camera-billboarded **Musical Eighth-Notes `♪`**, **Sleep `Z` letters**, and **`?` Question Marks**. Pass `camera.quaternion` to `particles.update(dt, cameraQuat)`!
  - Reserve gold sparkles for magic/bond peaks; use `burstDustPuffs()` for hops/hideouts, `burstHearts()` for love, `burstMusicalNotes()` for satiation/music, `spawnSleepZzz()` for naps, and `burstQuestionMarks()` for `target_unreachable`.
- **`AudioEngine` (`src/render/audio/audioEngine.ts`):**
  - **Hard Guardrail (tested in `tests/guardrails/dinoFeedbackTells.test.ts`):** Every audio cue MUST connect to `this.getOutputNode()` (`masterGain → DynamicsCompressorNode → ctx.destination`), never `ctx.destination` directly, and MUST reuse `this.noiseBuffer` (zero per-tap `createBuffer`).
  - Scale core vocalizations with `this.voicePitch`, and capture `(voicePitch, isPterosaur)` before any `setTimeout` chirp.
- **Quest 3 3D UI (`src/render/xrUi/quickRing3D.ts`, `src/render/xrUi/offscreenBubble3D.ts`, `src/app/xrInteractionController.ts`):**
  - `QuickRing3D`: feed `setTouchDwellProgress()`, `setActiveTool()`, `setDesireBeacon()`, and `triggerUnlockBeacon()` without moving the 8 fixed clock angles.
  - `OffscreenBubble3D`: renders cached corner `charmEmoji` canvas badges + golden halo pulse on `hasGoldenDesire`.
  - AR telegraphs: pulsing `arRightPerchRing`/`arLeftPerchRing` on Ptero approach, `arSparShieldRing` on Trike vertical shield palm, and exact `eggNest.getHotspotWorldPosition('stamp', idx, ...)` spark arcs.

---

## 3. Storybook 2D HUD & Celebrations (`src/ui/playroomHud.ts`, `src/ui/entryScreen.ts`, `src/ui/stampCardModal.ts`, `src/style.css`)

- **Queued Visual-First Toasts:** `showCelebrationToast(text, durationMs, opts?: CelebrationToastOptions)` uses a FIFO queue (max 3, deduplicated) with `tone: 'celebration' | 'info' | 'action'`, Little Explorer `iconText`, and optional interactive CTA (`actionLabel` + `onAction`, e.g. `👑 Try On!` / `🎪 Try It!`).
  - Position `.bond-toast` cleanly below `.hint-banner` (`top: 118px`, `76px` in Little Explorer) and `.tab-bond-toast` fixed near the top below `.tab-hint-pill` (`top: calc(... + 114px)`, `70px` in Little Explorer) — **never overlapping the dino or hint bar**.
- **Menu ↔ Dino Live Hooks:**
  - `setDesireDockBeacon(slot)` toggles `.is-desire-beacon` on fixed dock slots (zero reordering).
  - `setPortraitMicroBadge(speciesId, badge)` updates diff-cached `.portrait-micro-badge` stickers.
  - `markNewUnlocks({ tricks, wearables, xylophone })` / `clearNewUnlockItem()` lights & clears pulsing `NEW` breadcrumbs on `🎭 Fun` → tab → tile.
  - `syncProfileUnlocks()` toggles `.reunion-spark-active` on the top-bar Stamp Book badge when `reunionBank > 0`.
  - Keep `.tab-bond-label { white-space: nowrap; }` and `🎁 Mystery` tiles (never `🔒`) for unearned First-Moment Stickers in `StampCardModal`.
- **Mandatory Regression Tests:** Keep `tests/guardrails/dinoFeedbackTells.test.ts` and `tests/unit/platform/kidMenu.test.ts` updated whenever changing tells, Desires, satiation, dock slots, or `AudioEngine`.
