# New Dinosaur Species — Mandatory Documentation & QA Gate

In **AR Dino Pet**, documentation is a **first-class deliverable enforced by CI**
(`tests/guardrails/architectureGuardrails.test.ts` & `tests/guardrails/assetContracts.test.ts`). A new dinosaur species is **NOT done**
until every file below is updated in the same commit/PR and all automated and
visual QA checks pass.

---

## 1. Mandatory Documentation Update Matrix

Update **every** file in this table before finishing:

| File | Required Updates | CI-Checked? |
| :--- | :--- | :---: |
| **`docs/SPECIES.md`** | Add column to Side-by-Side Comparison table; add full dedicated species section with turnaround image, visual/material specs, Lv 1–8 scale table, wearables fit, and all signature gimmicks; update species switcher/count text. | Yes (`speciesId`) |
| **`docs/HOW_TO_PLAY.md`** | Introduce the new dinosaur in the kid-friendly species showcase, list its favorite treat & signature fun gimmicks in plain language, and note its Playdate/Winter fun. | Yes (`speciesId`) |
| **`docs/INTERACTIONS.md`** | Add a dedicated `5X. <Species>-Exclusive AR Gimmicks` section (matching 5 & 5B); add its Soap Bubble reaction, Winter Snowball comedy, Playdate chemistry, Picnic treat, and any new wearables/tricks/Lv 1–8 unlocks. | Yes (`speciesId`) |
| **`docs/CONTROLS.md`** | Add column to Quest 3 Palm-Up Quick Ring table; add any new bare-hand gestures; update Tablet/iOS top bar, Bottom Dock & `🎭 Fun` Drawer sections; add **every** new Desktop keyboard shortcut using the exact `\| **\`X\`** \|` table format! | Yes (`speciesId` + **every key in `main.ts`**!) |
| **`docs/ASSET_PIPELINE.md`** | Add `pnpm run assets:<species_id>` row to Section 1 (exact size, tris, bones, morphs, clips); add armature & mesh contract section (`5c` etc.); add species-exclusive clips table in Section 6; add any new `toys.glb` / `wearables.glb` nodes in Section 7. | Yes (`speciesId`) |
| **`README.md`** | Update species roster highlight, feature list, and turnaround/screenshot references if applicable. | Yes (`speciesId`) |
| **`AGENTS.md`** | Add the new species summary (tris, bones, morphs, NLA clip count, scripts, turnaround, gimmicks) under Section 2 ("Playable Species") and update Section 5 clip-count note if needed. | Yes (links) |
| **`docs/ROADMAP.md`** | Log the completed species milestone item with verified specs and passing test count. | Yes (links) |
| **`docs/ARCHITECTURE.md`** | Update if `PetBrain` state count, core modules, or persistence details changed meaningfully. | Yes (links) |
| **`docs/DESIGN.md`** | Update if the species count / core roster vision section mentions specific species. | Yes (links) |
| **`docs/LEARNINGS.md`** | Append a concise entry to Section 1 for **any** non-obvious Blender 5.2, Three.js, WebXR, spatial, or UX snag discovered during build/QA, ending with a concrete **Rule (Never Again)**. | — |

---

## 2. Automated Verification Commands

Run all three checks and confirm **zero errors and zero warnings**:

```bash
# 1. Headless Blender QA harness (mesh budgets, bone axes, eyelids, sockets, animations)
pnpm run assets:qa -- public/assets/models/<species_id>.glb \
  --wearables public/assets/models/wearables.glb \
  --toys public/assets/models/toys.glb

# 2. Python lint for Blender scripts
pnpm run lint:py

# 3. Full repo quality gate: Oxlint (incl. src/core/ purity), oxfmt, Vitest (incl. .glb & doc guardrails), tsc + Vite build
pnpm run check
```

---

## 3. Live Visual QA Checklist (Desktop Preview + Emulated Modes)

Start the zero-TLS local server (`pnpm run dev:http` on `http://localhost:5175`)
and visually verify every view with zero console/WebGL errors:

1. **Entry Screen Showcase (`http://localhost:5175/`):**
   - Species card renders crisp portrait, accent theme, highlights, and 1-tap nickname presets.
   - Selecting the new species frames the 3D showcase model cleanly (feet grounded, eyes bright, smooth idle).
   - Multi-species card strip wraps/scrolls cleanly without clipping.
2. **Core Loop & Exclusive Gimmicks (`http://localhost:5175/`):**
   - Egg tint matches design → 4 taps hatch cleanly into `hatch_pop` with zero floor clipping.
   - Test **every** exclusive gimmick, favorite treat, custom grooming touch zone, couch hop, and Under-Table Hideout (if applicable).
   - Toggle **🐾 Playdate Mode (`V`)** with 2+ dinos hatched → verify **🧺 Picnic Snack Scatter (`K`)**, **📸 Gather Herd (`J`)**, and pair chemistry.
3. **Wearables & Lv 8 Starlight Harmony (`http://localhost:5175/?bondLevel=8`):**
   - Equip one `hat` + one `neck` + one `face` wearable simultaneously (e.g., **Wizard Hat + Hero Cape + Star Shades**, then **Explorer Hat + Cozy Scarf + Aviator Goggles**) and inspect from Front, Side, and 3/4 angles — zero clipping through eyes, horns, crests, or plates!
   - Trigger **🎵 Sing-Along** (`trick_serenade`) and **🎹 Floor Mini-Xylophone (`Y`)**.
4. **Tablet / Phone Touch HUD (`http://localhost:5175/?tabletUi=1` and narrow `390px` portrait):**
   - Top bar species switcher + `🐾 All` fits cleanly.
   - Bottom Dock shows species-specific tools; `🎭 Fun` Drawer shows the new species gimmick section; Stamp Card (`💛 Lv`) shows species milestone hints & keepsakes.
   - Off-screen Peek-a-Boo bubble displays the new portrait cleanly and calls the dino back on tap.
5. **Winter Season (`http://localhost:5175/?winter=1`):**
   - **Santa Hat** mounts upright with springy pom-pom sway and zero clipping.
   - **Snowball (`O`)** triggers the new species' signature snowball comedy & Snowman Smash.
