# Handoff: swimlane id as an after:/before: target

Branch: `claude/modest-babbage-1obstw` (name assigned by the harness). Plan: [`plan-swimlane-refs-velvet.md`](./plan-swimlane-refs-velvet.md).

## Done
- Plan written and tier-tagged (7 `[exec]`, 1 `[fast]`, one Owner gate).
- s1: `tests/swimlane-references.nowline` drafted and rendered on the base commit. Base render confirms the gap: `Ship` and `Verify` start at week 0, the floating milestone sits at the roadmap start, and `Rollout` shows no red tail although it ends past `mobile`'s start.
- "After" mockup (lane refs swapped for equivalent item refs; `web` uses the lane's own `after:` so no arrow): `Ship`/`Verify` start at week 5, the milestone sits on the lane's end, `Rollout` gets a red tail from week 2.

- s2: `dependency-graph.ts` gives a swimlane start/end nodes (`ends`/`span` edges like a group); item `after:<lane>`/`before:<lane>` now add edges. Core tests rewritten and extended (1384 pass). The break-reference skip stays until s5.
- s3: `schedule.ts` `walkSwimlane` registers each named lane's start (first work) and end (last work) like a group; 8 engine C tests in `packages/layout/test/lane-references.test.ts` (item/group/parallel/milestone/lane, forward ref, trailing parallel, empty lane, wave-less background). Pixel-layout assertions and the `before:` overrun test arrive with s4.

## Pending
- s4 onward. `make test` is red in layout until the register is updated: `finalize-coverage.json` fails on the s1 fixture (planned for s4).
- Found at s1: a new `tests/` fixture also needs `scripts/lib/render-manifest.mjs` and may shift `packages/layout/test/finalize-coverage.json`.

## Decisions
No arrows on a lane dependency; wave-less background work counts toward a lane's end; run as one Sonnet-high agent, no driver (nothing reaches `[deep]`; s2 is the step to re-tag if it stalls).

## Gotchas
A lane reference now matches a group's exactly, including a quirk: `item x after:a before:s` with `a` inside `s` is a rule-25 error (the soft `before:` counts in the loop), as it already is for a group. Flag to the Owner; out of scope here.
The `after` caption on the red tail will read `past <target id>` (the mockup says `past spike`); the real one will name the lane. The fixture is committed as a preview before its manifest entry exists, so `make pre-commit` may fail on it until s8.
