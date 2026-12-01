# Handoff: swimlane id as an after:/before: target

Branch: `claude/modest-babbage-1obstw` (name assigned by the harness). Plan: [`plan-swimlane-refs-velvet.md`](./plan-swimlane-refs-velvet.md).

## Done
- Plan written and tier-tagged (7 `[exec]`, 1 `[fast]`, one Owner gate).
- s1: `tests/swimlane-references.nowline` drafted and rendered on the base commit. Base render confirms the gap: `Ship` and `Verify` start at week 0, the floating milestone sits at the roadmap start, and `Rollout` shows no red tail although it ends past `mobile`'s start.
- "After" mockup (lane refs swapped for equivalent item refs; `web` uses the lane's own `after:` so no arrow): `Ship`/`Verify` start at week 5, the milestone sits on the lane's end, `Rollout` gets a red tail from week 2.

## Pending
- Owner approval of the before/after preview (gate), then s2 onward.
- Found at s1: a new `tests/` fixture also needs `scripts/lib/render-manifest.mjs` and may shift `packages/layout/test/finalize-coverage.json`.

## Decisions
No arrows on a lane dependency; wave-less background work counts toward a lane's end; run as one Sonnet-high agent, no driver (nothing reaches `[deep]`; s2 is the step to re-tag if it stalls).

## Gotchas
The `after` caption on the red tail will read `past <target id>` (the mockup says `past spike`); the real one will name the lane. The fixture is committed as a preview before its manifest entry exists, so `make pre-commit` may fail on it until s8.
