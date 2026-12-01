# AR Dino Pet 🦖✨

A joyful, tactile **Meta Quest 3 Augmented Reality** companion app where a stylized Pixar-cute **Baby T-Rex** hatches from an egg on your floor, roams your real living room, peeks around your furniture, hops onto your couch, and plays with your bare hands — built to delight **both kids and adults**.

> **Current Phase:** **Milestones 0–5 Complete ✅** — Full v1 AR Dino Pet with Pixar-Sculpted Lagoon Teal Baby T-Rex (soulful amber eyes, `1536×1536` painterly PBR, **21 NLA animations**), Quest 3 Hand Tracking (3D hand-feeding & floor-ball grab), Real-Room `global mesh` `BlockedGrid` Obstacle Avoidance & Furniture Occlusion, All 5 Toys, Cozy Moods, Tricks & Wearables! → Ready for **Milestone 6A** (**Create a Second Dinosaur Species** — see [`docs/ASSET_PIPELINE.md`](./docs/ASSET_PIPELINE.md) Section 9)

---

## Highlights

- **Living Room AR Playground:** Uses Meta Quest 3 passthrough, room planes, and room meshes for wall/obstacle avoidance, real furniture occlusion (peek-a-boo behind your couch!), and couch/coffee-table hopping — with automatic floor-playpen & desktop preview fallbacks.
- **Egg Hatching → Cozy Floor Nest:** Tap a glowing speckled egg on your floor to hatch your puppy-sized (~35–45 cm) Baby T-Rex; the cracked shell becomes its cozy nap nest.
- **Hand-Tracking First + Controller Haptics:** Pet its head, tickle its belly, pinch snacks straight out of a floating **Palm-Up 3D Quick Ring** (zero text/reading required!), toss a room-bouncing glowing ball, or guide a floating firefly for it to stalk and pounce on.
- **Cozy & Guilt-Free:** Expressive diegetic moods and Bond Level unlocks (tricks like Tiny Rawr, Happy Spin, Stubby High-Five + cute hats/scarves) with zero punishing decay.
- **Fast WebXR + Portable Blender Pipeline:** Rapid iteration in Meta Quest Browser over local Wi-Fi HTTPS (Three.js + TypeScript + Vite), with clean glTF `.glb` assets and pure-TS core logic ready for a future native **Godot 4 OpenXR** port.

---

## Documentation Index

Start here when continuing this project in a new session:

| Document | Purpose |
| :--- | :--- |
| [`AGENTS.md`](./AGENTS.md) | Session handoff checklist, locked decisions, and engineering guardrails |
| [`docs/DESIGN.md`](./docs/DESIGN.md) | Hero character, egg hatching, cozy mood/bond loop, 5 interactions, and AR UX |
| [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) | WebXR session setup, `RoomWorld`, `InputAdapter`, `petBrain`, and Godot 4 portability |
| [`docs/ASSET_PIPELINE.md`](./ASSET_PIPELINE.md) | Concept art → Blender `bpy` v0.1 rig & animation contract → Hero mesh upgrade path |
| [`docs/ROADMAP.md`](./docs/ROADMAP.md) | Phased milestones with concrete Quest 3 & Desktop exit criteria |
| [`docs/LEARNINGS.md`](./docs/LEARNINGS.md) | Living mistake & gotcha journal (**read before coding!**) |

---

## Quickstart

1. Install dependencies (`pnpm` is used on this machine):
   ```bash
   pnpm install
   ```
2. Start the local Wi-Fi **HTTPS** server for Meta Quest 3:
   ```bash
   pnpm run dev
   ```
   Open `https://<your-mac-ip>:5174` in **Meta Quest Browser** on Quest 3 (accept the one-time local dev certificate warning) and tap **Enter Living Room AR**!
3. For zero-cert-warning **Desktop Preview Mode** on Mac:
   ```bash
   pnpm run dev:http
   ```
   Open `http://localhost:5175` and click **Open Desktop Preview Room**.
4. Run unit tests & build check:
   ```bash
   pnpm test && pnpm run build
   ```
5. Rebuild Blender `.glb` assets headlessly:
   ```bash
   pnpm run assets:all
   ```
