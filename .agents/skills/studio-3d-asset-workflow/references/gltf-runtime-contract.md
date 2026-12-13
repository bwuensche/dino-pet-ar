# glTF 2.0, Three.js r170, Meta Quest 3 & Godot 4 Runtime Contract

Use this reference during **Stage 7** of `studio-3d-asset-workflow` to ensure
every exported `.glb` meets performance, visual look-dev, CI, and cross-engine
portability targets.

---

## 1. Hard Performance & Quality Budgets

| Metric | Character Hero `.glb` | Props / Wearables `.glb` | Why |
| :--- | :---: | :---: | :--- |
| **Triangles** | `≤ 20,000` (sweet spot `12k–18k`) | `≤ 10,000` (`< 3k` ideal) | Meta Quest 3 stereo passthrough `72–90 FPS` + Playdate Mode (up to 3 simultaneous dinos!) |
| **Bones (Joints)** | `≤ 32` | `0` | Quest 3 mobile GPU vertex skinning uniform budget |
| **Max Influences / Vertex** | `≤ 4` | `0` | WebGL / glTF `JOINTS_0` + `WEIGHTS_0` single-vec4 skinning |
| **Draw Calls (Materials)** | `≤ 6` (target `2–4`) | `≤ 4` | Minimizes stereo render-pass overhead across 3 companions |
| **Morph Targets** | `0–5` | `0` | Lightweight Pixar facial appeal without blowing vertex bandwidth |
| **Textures** | `1024²–1536²` BaseColor, `512²–1024²` ORM & Normal | `≤ 512²` or flat PBR | Fast LAN/GitHub Pages load & low mobile GPU RAM |
| **File Size** | Target `≤ 4.0 MB` (`≤ 6.0 MB` hard cap) | `≤ 250 KB` | Fast load on Quest Browser, Android Chrome, and iOS Safari |
| **Rest Grounding (`min_z`)** | `abs(min_z) <= 0.002 m` | N/A | Zero floating gap or sunken toes on AR floors & shelves |
| **Loop Continuity Delta** | `<= 0.01 m` pos / `<= 2.0°` rot (frame 1 vs end) | N/A | Zero stutter on seamless looping clips |
| **Foot Floor Clipping** | `min_z >= -0.0025 m` (`-2.5 mm` single-clip, `-9.0 mm` crossfade in 60 FPS Vitest; `-3.0 mm` half-frame in `qa_inspect_glb.py`) across all non-airborne clips | N/A | Prevents feet sinking through real living-room floors |

---

## 2. Three.js r187 & Quest 3 Look-Dev Verification

After exporting a `.glb` and passing `scripts/qa_inspect_glb.py`, verify live in
Three.js (`pnpm run dev:http`, Desktop Preview + `?tabletUi=1`):
1. **Lighting Parity (`RoomEnvironment` IBL):** Blender EEVEE area lights look
   brighter than Three.js `RoomEnvironment` + directional/hemisphere fill. Confirm
   albedo isn't overly dark, eyes retain crisp catchlights without harsh white
   glare, and normal maps don't look inverted or overly bumpy (`normalScale`).
2. **Zero Transmission Materials:** Never export `KHR_materials_transmission` or
   `transmission > 0` — triggers a full-res extra stereo render pass on Quest 3.
3. **Zero Unbaked Procedural Nodes:** All shaders MUST resolve to Principled BSDF
   with packed textures or flat colors.
4. **Frustum Culling & Skinning:** `DinoActor.load()` sets `mesh.frustumCulled = false`
   so skinned meshes never vanish during high hops or flight; still keep the rest
   bounding box tight and free of stray distant vertices (`NaN`/outlier check).
5. **Playdate Mode (3 Dinos Simultaneously):** Check total scene smoothness when
   switching to `🐾 All` (`displayMode = 'all'`) — upgraded models must still run
   smoothly alongside all other species.

---

## 3. Godot 4 OpenXR Portability Checklist

Keeping our `.glb` assets strictly standard makes a future native **Godot 4 OpenXR**
Quest APK drop-in trivial:
- **Units & Axes:** `1 unit = 1 meter`, `+Y Up`, model faces `+Z` in glTF
  (in Godot 4, either use `look_at(..., use_model_front=true)` or rotate root `180°` Y).
- **ORM Channel Layout:** Red = Occlusion, Green = Roughness, Blue = Metallic —
  matches Godot 4's `StandardMaterial3D` glTF importer natively with zero re-baking.
- **NLA Track Names:** Every clip name (`idle`, `walk`, `run`, ..., `trick_rawr`)
  imports directly into Godot's `AnimationPlayer` with identical names.
- **Sockets as Skeleton Bones:** `socket_mouth`, `socket_hat`, `socket_neck` map
  cleanly to Godot `BoneAttachment3D` nodes.
- **Morph Targets:** glTF morph targets map 1:1 to Godot `MeshInstance3D` BlendShapes
  and animate automatically inside imported `AnimationPlayer` tracks.

---

## 4. Automated CI & Documentation Sync

Before finishing any model or animation upgrade:
1. Run the QA harness (`scripts/qa_inspect_glb.py`) and inspect all visual sheets
   + `qa_report.json` (`"status": "PASS"`).
2. Run project checks:
   - `pnpm run lint:py` (Ruff clean on `blender/scripts/*.py`)
   - `pnpm test` (includes `tests/guardrails/assetContracts.test.ts` validating `.glb`
     poly/bone budgets, mandatory nodes, and NLA clip contracts)
   - `pnpm run build` (TypeScript + Vite production bundle)
3. Update docs if triangle counts, bone counts, clip lists, or textures changed:
   - `docs/ASSET_PIPELINE.md` (Section 1 table & species specs)
   - `docs/SPECIES.md` (if visual traits/animations changed)
   - `docs/LEARNINGS.md` (log any newly discovered Blender 5.2 / glTF / Three.js quirk!)
