---
name: new-wearable
description: >-
  End-to-end 3D sculpting, unified KTX2 cloth+metal PBR baking, 4-species
  anatomical socket fit calibration, non-clipping GPU vertex-flex secondary
  motion, Thought Bubble clearance, Storybook UI icon & Bonding/seasonal unlock
  wiring for creating or upgrading hats, scarves, capes, eyewear, or costumes
  in AR Dino Pet (`wearables.glb`). Use whenever designing, sculpting, fitting,
  or adding any dinosaur wearable accessory.
---

# New Dino Wearable — Design, 4-Species Fit & Single-Atlas PBR Playbook

A focused, repeatable playbook for creating or upgrading **hats, neckwear,
eyewear, and seasonal costumes** in **AR Dino Pet** (`public/assets/models/wearables.glb`)
that look Pixar/Ghibli-crafted, stay inside the **1 unified `1024²` KTX2 PBR
atlas** budget, flex naturally without clipping, and fit cleanly across all 4
playable dinosaur species (`rex_baby`, `ptero_mini`, `trike_baby`,
`brachio_baby`).

> **Mandatory Startup:**
> 1. [`docs/LEARNINGS.md`](../../../docs/LEARNINGS.md) — never repeat logged Blender/socket/shader pitfalls.
> 2. [`kids-xr-ux-and-feedback`](../kids-xr-ux-and-feedback/SKILL.md) — pre-reader (ages 3–6) Dress-Up UX, `≤ 1.5 Hz` safety caps, and non-clobbering unlock celebrations.
> 3. [`studio-3d-asset-workflow`](../studio-3d-asset-workflow/SKILL.md) — Blender 5.3 headless Cycles PBR + KTX2 pipeline.

---

## 1. Exact 3-Slot Socket & 4-Species Calibration Contract

Every wearable lives at the origin `(0, 0, 0)` in `blender/scripts/build_wearables.py`
with **Blender forward = `-Y`**, **up = `+Z`**, and meter scale (`1 unit = 1 m`),
and mounts onto upright counter-rotated anchors in `src/render/dino/wearableMount.ts` (orchestrated by `src/render/dino/dinoActor.ts`)
(`+Y = up`, `+Z = forward` in glTF):

| Slot | Runtime Anchor | Blender Local Geometry Convention | Per-Species Calibration (`DinoActor.mountWearablesFromPrototypes`) |
| :--- | :--- | :--- | :--- |
| **`hat`** | `socket_hat` upright anchor | Crown contact at **`Z = 0`**, brim/cuff radius `~0.044–0.086 m`, cone/droop leans toward **`+Y` (back)** | `rex_baby`: `1.00×` · `ptero_mini`: `0.56×` · `trike_baby`: `0.86×` + `trike_hat_seat_offset (0, -0.0325, +0.014)` · `brachio_baby`: `0.88×` |
| **`neck`** | `socket_neck` upright anchor | Collar torus centered at **`(0, +0.008, 0)`**, radius **`0.048–0.049 m`**; chest tails/bows sit at **`-Y, -Z`**; capes drape backward along **`+Y, -Z`** | `rex_baby`: `1.00×` · `ptero_mini`: `0.56×` · `trike_baby`: `1.12×` · `brachio_baby`: `0.96×` |
| **`face`** | `head_face_upright_anchor` → `face_slot_offset` | Lenses centered at **`(±0.029–0.031, -0.002, 0)`** facing **`-Y`**; arms/strap sweep backward along **`+Y`** | `rex_baby`: `(0, 0.045, 0.068) @ 1.22×` · `ptero_mini`: `(0, 0.011, 0.036) @ 0.54×` · `trike_baby`: `(0, 0.016, 0.072) @ 1.42×` · `brachio_baby`: `(0, 0.022, 0.075) @ 1.06×` |

> **Never skip the 4-species measurement!** `trike_baby`'s `socket_hat` sits
> `+24.4 mm` above its skull dome while `rex_baby`/`ptero_mini`/`brachio_baby`
> nestle `-9` to `-36 mm` into their crowns. Always run Stage 2's automated
> fit-check script before shipping!

---

## 2. 5-Stage Wearable Creation Workflow

### Stage 0 — Slot, Unlock & Single-Atlas Budget Check
1. Check `WEARABLE_CATALOG` in `src/core/domain/petState.ts` (`11` shipped wearables + 1 species variant mesh:
   `santa_hat`, `santa_cloak` (+ `wearable_santa_cloak_trike`), `santa_beard`, `cozy_scarf`, `explorer_hat`, `bow_tie`, `golden_crown`,
   `star_shades`, `superhero_cape`, `wizard_hat`, `aviator_goggles`).
2. Decide unlock path:
   - **Bonding v3 Heart Stage** (`Lv 1–8` in `src/core/domain/petState.ts` / `src/core/domain/bondingV3.ts`),
   - **Cozy Keepsake / Milestone reward**, or
   - **Seasonal auto-unlock** (`src/core/domain/seasons.ts` + `?season=1` QA flag, like
     Winter Lv 1 `santa_hat`).
3. Check `wearables.glb` pack budgets (enforced in `tests/guardrails/assetContracts.test.ts`):
   - **Total triangles:** `≤ 18,000` tris across ALL wearables (`~1,200–1,800` tris
     per wearable; currently `16,848` tris across 12 wearable meshes).
   - **Materials:** **`1` unified Cycles KTX2 PBR atlas material** (`mat_wearables_atlas`),
     `1` primitive per wearable mesh, `doubleSided: false`.
   - **File size:** `≤ 2.0 MiB` KTX2 (currently `1.52 MiB`).

### Stage 1 — Continuous Sculpting & Mixed Cloth+Metal Baking (`build_wearables.py`)
1. **No Sphere Bead-Chains:** Build continuous watertight geometry:
   - Curved cones/tubes/straps → `make_lofted_tube()` using **Parallel Transport
     (Bishop frames)** (`prev_tang.rotation_difference(tang)`) so curved hats
     never twist mid-cone!
   - Ribbed scarves / fur cuffs → `make_torus_sculpt()` with harmonic ribs/lumps.
   - Capes / ribbons / brims → thickened solid closed meshes (top + bottom +
     stitched perimeter edges) so `doubleSided: false` backface culling stays ON.
   - Stars / moons / buckles → true beveled extruded shapes (`make_five_point_star`,
     `make_crescent_moon`, `make_beveled_box`).
2. **Apply Full Transform on Join:** `join_parts()` MUST call
   `bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)` so
   the wearable's origin stays strictly at `(0, 0, 0)`.
3. **Bake Unified Cloth + Metal Atlas (`nest_bake_utils.py`):**
   - Call `bake_shared_pbr_atlas(wearables, prefix="wearables_atlas", tex_size=1024, orm_size=512, isolate_ao_per_object=True, bake_metallic=True, bake_emission=True, sheen_weight=0.10, sheen_tint_hex="#C8A298", double_sided=False)`.
   - `bake_metallic=True` automatically zeros BSDF `Metallic` during Cycles
     `DIFFUSE` color bake (preventing blackened gold/brass!) and packs true
     per-pixel metallic into ORM channel `B`.
   - Keep `sheen_weight ≤ 0.12` with hue-matched tint so dark velvet/indigo
     cloth never washes out pastel.
4. **Export & Inspect Gallery Preview:**
   - Run `/Applications/Blender.app/Contents/MacOS/Blender --background --python blender/scripts/build_wearables.py`
   - Visually inspect `blender/work/wearables_pbr_preview.png` via `read_file`.

### Stage 2 — Automated 4-Species Fit & Clearance Check
Run the bundled headless Blender fit checker to verify seating, height, and
frill/horn/beak clearance across all 4 species (optionally rendering a 2×2
studio contact sheet):

```bash
/Applications/Blender.app/Contents/MacOS/Blender --background \
  --python .agents/skills/new-wearable/scripts/check_wearable_fit.py -- \
  --wearable wearable_<id> --slot <hat|neck|face> \
  --render blender/work/fit_wearable_<id>.png
```

- **Target hat clearance:** `-35 mm` to `+4 mm` (`skull_top` vs wearable bottom
  `z_min` at anchor XY). Any gap `> +8 mm` will visibly float — adjust the
  wearable's `Z` seating in `build_wearables.py` (if all 4 float) or add a
  parent offset group inside `hatAnchor` in `DinoActor` (if species-specific).
- Inspect `blender/work/fit_wearable_<id>.png` with `read_file` to confirm zero
  floating and zero awkward clipping on all 4 species!

### Stage 3 — Runtime Wiring, Non-Clipping Motion & UI
1. **Catalog & Unlock (`src/core/domain/petState.ts`, `src/core/domain/bondingV3.ts`, `src/core/domain/seasons.ts`):**
   - Add `<id>` to `WearableId` and `WEARABLE_CATALOG` (`id`, `label`, `slot`,
     `unlockLevel`, `nodeName: 'wearable_<id>'`, distinct `emoji`).
   - Update unlock milestone/keepsake or seasonal helper if applicable.
2. **Non-Clipping Secondary Motion & Shadows (`src/render/dino/wearableMount.ts`, `src/render/dino/dinoActor.ts`):**
   - **Elastic Equip Bloom:** Handled automatically by `wearableBloomAge` in
     `applyWearables()` (`evaluateBloomScale`, `0 → 1.16 → 1.0`).
   - **Flexible Trailing Parts (hats with tall cones/plumes, capes, scarves):**
     Wire `installWearableFlexShader(mounted, 'hat_cone' | 'cape_sheet' | 'scarf_tail')`
     (or add a new `WearableFlexMode` whose `smoothstep` mask is strictly `0.0`
     at the brim/collar!) and integrate phase continuously (`phase += dt * freq`,
     **strictly `≤ 1.2 Hz`**) — NEVER rotate the whole root mesh of a hat or cape!
   - **Rigid Wearables (crowns, safari hats, eyewear, bow ties):** Add subtle
     non-clipping micro-motion (`position.y >= 0` upward hop-lift, tiny bow-tie
     squash flutter, or `≤ 0.035 rad` trick swagger).
   - **Silhouette Shadows:** Include in `castsSilhouetteShadow` if the wearable
     meaningfully changes the dino's silhouette (all `hat` items, capes, scarves).
   - **Thought Bubble Clearance (`getThoughtBubbleClearanceMeters`):** If it's a
     `hat`, add an `equippedHatId === '<id>'` branch with exact `hatExtra` meters
     so `ThoughtBubble3D` floats cleanly above tall crowns, plumes, or cones!
3. **Storybook UI & Quest 3 Parity (`src/ui/`):**
   - Add a crisp 48×48 concrete **Storybook SVG** in `src/ui/itemIcons.ts` so
     Little Explorer (3–6) and Trainer (7+) Dress-Up tiles look lush and iconic.
   - Verify Dress-Up tab (`src/ui/playroomHud.ts`), `QuickRing3D` wearable cycling
     (`src/render/xrUi/quickRing3D.ts`), unlock celebration toast (`iconText` emoji-only, `👑 Try On!`
     shortcut), and `NEW` unlock badge clearing on equip!

### Stage 4 — Guardrail Contracts, Live QA & Mandatory Docs
1. Add `'wearable_<id>'` to `requiredWearables` in
   `tests/guardrails/assetContracts.test.ts` (and bump the primitive cap `<= 10` →
   `<= N` only when intentionally adding a new wearable beyond 10).
2. Run all automated gates (`ruff check`, `oxfmt --check`, `oxlint --deny-warnings`,
   `vitest run`, `tsc --noEmit`, `vite build`).
3. Verify live in Desktop Preview (`http://localhost:5175/` or `5177`, `?winter=1`
   if seasonal, plus `?tabletUi=1&littleExplorer=1`) equipping the wearable on
   all 4 species with **0 console / WebGL / GLSL errors**.
4. Update in the **same commit** (`AGENTS.md` §4):
   - `docs/HOW_TO_PLAY.md`, `docs/INTERACTIONS.md`, `docs/ASSET_PIPELINE.md`,
     `docs/ROADMAP.md`, `AGENTS.md` (if wearable count changes), and
     `docs/LEARNINGS.md` (if a new fit/shader pitfall emerged).
