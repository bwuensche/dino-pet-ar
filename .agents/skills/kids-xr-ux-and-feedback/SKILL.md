---
name: kids-xr-ux-and-feedback
description: >-
  Evidence-backed Kids XR UX, Storybook Toy-Box menu architecture, diegetic
  character telltales, multimodal feedback (3D morphs, Thought Bubbles,
  particles, species audio, haptics), and pre-reader (ages 3-12) design rules
  for AR Dino Pet across Meta Quest 3, Android/iOS AR, Photo Playroom, and
  Desktop Preview. Use whenever designing, implementing, or auditing menus,
  HUDs, modals, toys, gameplay gimmicks, dino behaviors/moods/tells, bonding
  or satiation cues, audio/VFX feedback, or Little Explorer (3-6) UX.
---

# Kids XR UX, Storybook Menus & Diegetic Dino Feedback

A repeatable design & engineering playbook grounded in our empirical Kids XR research corpus (`research/xr-kids-apps/`, `research/pet_bonding.txt`, `research/kid_menu_redesign.md`, and `research/dino_feedback_and_tells.md`) and wired directly to **AR Dino Pet**'s live architecture.

> **Mandatory Startup:** Before changing UI, toys, interactions, audio, or character feedback, read:
> 1. [`docs/LEARNINGS.md`](../../../docs/LEARNINGS.md) — never repeat logged XR/audio/UX pitfalls.
> 2. [references/empirical-kids-xr-rules.md](./references/empirical-kids-xr-rules.md) — quantitative child ergonomics, cognition, motivation, and safety floors.
> 3. [references/feedback-and-tells-contract.md](./references/feedback-and-tells-contract.md) — exact codebase contracts across `src/core/`, `src/render/`, `src/ui/`, and `tests/`.

---

## 1. The 10 Non-Negotiable Kid-XR Design Guardrails

1. **Immediate Multimodal Acknowledgement (`≤ 50 ms`, ceiling `≤ 100 ms`):**
   - Every tap, poke, tool select, pet stroke, or throw must trigger instant visual squish/perk + audio pop at **input onset** — never after an animation finishes.
   - Pair continuous manipulation (petting, bubble wand, egg tapping) with simultaneous live audio & visual shimmer (`OR = 4.76` retention/comprehension advantage).
   - Size interactive reaction windows for kids (`≥ 300 ms` anticipation telegraph before pounce/boop/catch).
2. **Zero-Reading Pre-Reader Floor (Ages 3–6) & Scanning Floor (7–12):**
   - Ages 3–5 read *"not at all"*; 6–8 read slowly (`~100 wpm`) and drop verbal rules during motor play (`WM = 1.33–2` items); 9–12 skip paragraphs.
   - Every mood, craving, full-tummy boundary, unreachable toy, and unlock must be **100% readable via whole-body motion + concrete icon + sound with zero words**.
   - In **Little Explorer (Ages 3–6)** mode (`.is-little-explorer` on BOTH Tablet & Desktop), hide English hint bars/state readouts and render toasts as compact emoji/icon celebration pills (`opts.iconText`). Keep Dino Trainer (7+) hints to `≤ 5–7` words.
3. **Whole-Body Tells > Subtle Micro-Faces:**
   - Preschoolers miss subtle facial micro-expressions and ambiguous noises. Always combine **live morph targets** (`happy_smile`, `blink_crescent`, `puff_cheeks`, `brow_fierce`) with **exaggerated whole-body posture, tail wag, and a single concrete object icon** — never abstract shapes or embellished icons.
4. **Spatial Permanence (Anti-Hold-Over Rule):**
   - Children tap the *previous* location of a moved button **`38.8%`** of the time (`81%` kids, peaking ages 7–10).
   - **Never reorder or reflow** the 5 fixed Toy Dock slots (`hand`, `treats`, `play_toy`, `magic`, `fun`) or the 8 core `QuickRing3D` clock angles when switching species, toggling seasons, or surfacing a Desire.
   - Guide attention via **gentle warm golden rim-beacons** (`.is-desire-beacon`, `≤ 0.7 Hz`) on the permanent fixed slot instead of moving it!
5. **Child Touch Targets, Contrast Comfort Band & Photosensitive Safety:**
   - Touch buttons `≥ 14.4 mm` (`62–84 px` standard; `≥ 78–96 px` in Little Explorer mode) with **`0–2 px` dead edge gutters** (dead gutters double child miss rates).
   - Live AR/Camera HUD contrast floor **`≥ 7:1`**, target **`10:1`**, ceiling **`< 15:1`** (avoid `#fff` on `#000` halation). When using translucent menus so kids can see dinos behind them, follow the **Frosted Shell + Crisp Toy Tiles** rule: keep outer drawer/dock/card shells gently frosted (`0.56–0.64` dark or `0.79–0.82` warm parchment + `blur(8–10px)`), while every individual icon/label tile keeps a high-opacity local backplate (`≥ 0.72` dark / `≥ 0.90` parchment; `≥ 0.78` in Little Explorer 3–6) so composited contrast stays `≥ 7–13:1` with zero preschool visual crowding.
   - Keep all UI/3D pulses **`≤ 1.5 Hz`** (strictly outside the `3–60 Hz` photosensitive flicker hazard band) and respect `@media (prefers-reduced-motion: reduce)`.
6. **Zero-Guilt Satiation & Zero Failure Rage:**
   - Every touch/toy must always respond warmly — **never** gray out toys, play negative buzzers, or go completely silent.
   - Give regular Extended-Play hearts a soft light confirmation (`3` coral hearts + `playWarmPlink`) while reserving golden arcs & fanfares for Daily Stamps/Desires/Milestones.
   - Distinguish satiation cleanly: Treat #3 = visibly slower blissful chew (`0.66×` mixer speed, `1.68 s`); Treat #4 = cute puffed cheeks (`puff_cheeks`) + `full_tummy` bubble + contented hum (never sleepy `yawn_stretch`!); repeat-variety satiation = floating **Musical Notes `♪`** + friendly fresh-game suggestion bubble.
7. **Unexpected Delights > Lock Walls & Numeric Quotas:**
   - Expected completion quotas & XP pop-ups undermine kids' intrinsic motivation (`d = −0.36` to `−0.48`), whereas **unexpected delights (`d = −0.04 ns`)** and **competence feedback (`d = +0.33..+0.66`)** protect/boost it.
   - Hide raw XP numbers and enum names from kid-facing HUDs; replace walls of disabled `🔒 Lv X` chips with unlocked items + **1 animated `🎁 Next Surprise` mystery tile** (and warm `🎁 Mystery` ribbons in `StampCardModal`).
8. **Ear-Safe, Species-Voiced, Master-Limited Audio:**
   - Default audio ON (under-5s cannot unmute) with a visible mute control and Grown-Up volume slider.
   - **100%** of `AudioEngine` cues MUST route through `this.getOutputNode()` (`masterGain → DynamicsCompressorNode → ctx.destination`) — zero direct `ctx.destination` calls and zero per-tap `createBuffer()` allocations!
   - Scale core emotional vocalizations with `this.voicePitch`, capture `(voicePitch, isPterosaur)` before any `setTimeout`, and ensure every interaction works 100% via visual + audio alone (bare hands have zero haptics; keep Quest controller haptics crisp & gentle).
9. **True Grown-Up Boundary & 2-Tap Destructive Safety:**
   - Keep destructive resets, privacy/data deletion, room-scan admin, and PWA setup inside the **1.8 s press-and-hold Parental Gate** (`⚙️ Grown-Ups`) or behind explicit 2-tap confirmation guards (`Confirm Reset`).
10. **Cross-Platform Diegetic Parity & Quest 3 Performance Budgets:**
    - Never leave Meta Quest 3 players blind to 2D-only toasts: mirror celebrations via 3D Nest Stamp/Geode arcs, 3D Thought Bubbles, `OffscreenBubble3D` corner charms, and `QuickRing3D` dwell/desire/unlock beacons.
    - Respect zero per-frame GC allocations, `≤ 250` Quest 3 / `≤ 200` iPad draw calls, idle-hidden `InstancedMesh` pools, and banned `transmission` shaders.

---

## 2. Interactive 3D Sanctuary & Diegetic Prop Play Pattern

When turning passive 3D environment props (like the **Cozy Floor Nest** in `src/core/gameplay/nestInteractions.ts` + `src/render/scene/eggNestActor.ts`) into playable, child-delighting world objects:

1. **Zero-UI Cause-and-Effect Toy-Box (`≤ 50 ms` Ack):**
   - Every unlocked 3D prop hotspot should react **immediately** to bare-hand fingertip pokes (`resolveHandPokeHotspot`), ray pinches, touch taps, and desktop clicks with a **physical squash/stretch or spring rustle**, a **distinct melodic/tactile sound**, **colored particles**, and a **nearby dino reaction** — with zero tutorial text required.
   - Group musical props on a **kid-friendly pentatonic scale** (e.g. Lv 6 Musical Toadstools `C5–D5–E5–G5–A5–C6` with `0.14 s` per-note cooldown) so random tapping always sounds harmonious, and reward a short 3-note melody streak with a joyful dino `happy_dance`.
2. **Gentle 2-Step Bedtime / Care Rituals:**
   - Give kids a physical way to nurture their pet in 3D space (e.g. patting the nest cushion calls the dino home for a nap or Playdate cuddle-pile; first pat while sleeping gently soothes with purrs & `zZz` hearts without interrupting sleep; a second pat wakes it cleanly with a `yawn_stretch`).
3. **Diegetic 3D Prompts Over Text Hints:**
   - Let pre-readers tap 3D progress markers (like unlit carved **Daily Stamp Medallions**) to prompt the dino to pop up the matching **species-aware pictorial Thought Bubble** (`food_berry`/`food_fish`/`food_fern`/`food_leaves`, `play_ball`/`play_bubbles`/`play_melon`/`play_ring`, etc.).
4. **Elastic "Bloom" Ceremonies & Tangible Collectibles:**
   - Never snap newly unlocked 3D upgrades into view in 1 frame mid-session: snap already-unlocked tiers silently on boot/species-switch, and sprout *newly earned* mid-session upgrades out of the ground via a damped elastic overshoot curve (`evaluateBloomScale()`, `0 → 1.16 → 1.0`), paired with a botanical harp arpeggio and a happy dino celebration trot!
   - Render abstract progression keepsakes physically in the world (e.g. sculpted mini charms inside the **Keepsake Treasure Nook**) so kids can walk around and tap their tangible trophy shelf in AR.
5. **Little Explorer (3–6) Toast Parity:**
   - Every interactive prop toast MUST pass `opts.iconText` (concise emoji pill like `🌙 🪺 zZz`, `💛 zZz`, `☀️ 🦖`, `✨ 🪺`) alongside the short Trainer (7+) copy so pre-readers never see sentence-length banners.

---

## 3. Feature & UX Design Checklist (Run Before Every UI / Interaction PR)

When adding or modifying a menu, toy, gimmick, mood, or progression mechanic:

- [ ] **Input → Instant Ack (`≤ 50 ms`):** Does tapping/selecting/touching produce immediate visual + audio feedback, including `brain.triggerMenuAnticipation()` when picking a toy in the Dock?
- [ ] **Body & Facial Tells:** Does the dino express the state through posture, `lookAtWorldPoint`, and `DinoActor` morph targets (`happy_smile`, `blink_crescent`, `puff_cheeks`, `brow_fierce`)?
- [ ] **Diegetic 3D Cues:** Does it use a distinct concrete `ThoughtBubbleKind` (not overloaded `✨`/`⭐`) with explicit `thoughtBubbleSource` and distinct `ParticlePool` silhouettes (`♥` Hearts vs `♪` Musical Notes vs `Z` Sleep vs `?` Blocked vs dust puffs)?
- [ ] **Blocked / Failure Recovery:** If the dino can't reach or perform the action, does it emit `target_unreachable` / `?` + `playConfusedQuestion()` instead of freezing or failing silently?
- [ ] **Bi-Directional Menu Sync:** Does the new state/desire map cleanly in `getDesireDockSlot()`, `getPortraitMicroBadge()`, `deriveOffscreenCharm()`, and `QuickRing3D` without shifting any fixed button positions?
- [ ] **Queued Non-Clobbering Celebrations:** Do toasts pass `CelebrationToastOptions` (`tone`, `iconText` for Little Explorer 3–6, and optional `actionLabel`/`onAction` CTA for unlocks) and trigger `markNewUnlocks()` breadcrumbs when unlocking items?
- [ ] **Audio Safety & Species Voice:** Does every new sound route via `this.getOutputNode()`, reuse `this.noiseBuffer`, respect `this.voicePitch`, and pass `tests/guardrails/dinoFeedbackTells.test.ts`?
- [ ] **Multi-Device Visual QA:** Verified cleanly on Desktop (`1280×800`), Portrait Tablet (`768×1024`, `?tabletUi=1`), Phone Portrait (`390×844`, `?iosPreview=1`), and **Little Explorer (3–6)** mode with zero console/WebGL errors and zero toast/hint/dino overlaps!
