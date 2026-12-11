## Summary
<!-- Briefly describe what changed and why. -->

## Verification
- [ ] `pnpm run check` passes (Oxlint, `oxfmt --check`, Vitest unit/asset/doc guardrails, `tsc` + Vite build)
- [ ] Tested in Desktop Preview (`pnpm run dev:http`)
- [ ] *(If touching Blender scripts)* `pnpm run lint:py` and `pnpm run assets:qa` verified

## Documentation & Player Guide Checklist (Required Part of Done)
> Check every box that applies (or mark N/A if strictly internal refactoring with zero user/architecture impact). See [`AGENTS.md`](../AGENTS.md#4-documentation-as-part-of-done-mandatory-development-process).

- [ ] **Player Guide & Mechanics:** Updated [`docs/HOW_TO_PLAY.md`](../docs/HOW_TO_PLAY.md) and [`docs/INTERACTIONS.md`](../docs/INTERACTIONS.md) for any new/changed mechanics, toys, moods, or Bonding rules
- [ ] **Controls & Shortcuts:** Updated [`docs/CONTROLS.md`](../docs/CONTROLS.md) for any new gestures, HUD buttons, Quick Ring slots, keyboard shortcuts, or URL flags
- [ ] **Species & Assets:** Updated [`docs/SPECIES.md`](../docs/SPECIES.md) and [`docs/ASSET_PIPELINE.md`](../docs/ASSET_PIPELINE.md) for any species, model, rig, prop, or clip changes
- [ ] **Architecture & Overview:** Updated [`docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md), [`README.md`](../README.md), and [`AGENTS.md`](../AGENTS.md) for any structural, spatial, or dependency changes
- [ ] **Roadmap & Learnings:** Updated [`docs/ROADMAP.md`](../docs/ROADMAP.md) and appended any non-obvious pitfalls/rules to [`docs/LEARNINGS.md`](../docs/LEARNINGS.md)

## Contributor License
- [ ] I agree to the Contributor License terms in [`CONTRIBUTING.md`](../CONTRIBUTING.md) and understand this repository uses the Split License in [`LICENSE`](../LICENSE).
