# Contributing to AR Dino Pet

Thank you for your interest in **AR Dino Pet**! Forks, experiments, bug fixes, and pull requests for noncommercial learning and development are welcome.

---

## License & Contributor Grant (CLA)

This project uses a **Split License** (see [`LICENSE`](./LICENSE)):
- **Source code** is licensed under the **PolyForm Noncommercial License 1.0.0**.
- **Game assets, 3D models, artwork, and branding** are **All Rights Reserved** (commercial use and app-store distribution are reserved exclusively by the project owner).

### Contributor License Agreement
Because official builds of AR Dino Pet may be published commercially on platforms such as the **Google Play Store**, **Meta Horizon Store**, and **Apple App Store**, **by submitting a Pull Request, patch, asset, or other contribution to this repository, you agree that:**

1. Your contribution is your original work (or you have the legal right to submit it under these terms).
2. You grant the project owner (**Boris**) a **perpetual, worldwide, non-exclusive, royalty-free, irrevocable copyright and patent license** to use, reproduce, modify, adapt, sublicense, and distribute your contribution under any license — including both the repository's public license and proprietary or commercial store releases.
3. You retain copyright ownership of your own contribution.

If you do not agree to these terms, please do not submit a Pull Request (you are still welcome to fork and experiment locally under [`LICENSE`](./LICENSE)).

---

## Development Checklist

Before opening a Pull Request:
1. Read [`AGENTS.md`](./AGENTS.md) and [`docs/LEARNINGS.md`](./docs/LEARNINGS.md) to avoid known Quest 3, Android ARCore, iOS Safari, Three.js, and Blender pitfalls.
2. Keep `src/core/` 100% pure TypeScript (zero Three.js or WebXR DOM imports).
3. Update any matching documentation in the same PR (see the **Documentation-as-Part-of-Done** matrix in [`AGENTS.md`](./AGENTS.md)).
4. Run the full verification suite and make sure everything passes:
   ```bash
   pnpm run check
   ```
   *(And `pnpm run lint:py` if you modified `blender/scripts/*.py`.)*
