# Handoff: swimlane id as an after:/before: target

Branch: `claude/modest-babbage-1obstw` (name assigned by the harness). Plan: [`plan-swimlane-refs-velvet.md`](./plan-swimlane-refs-velvet.md).

## Done
- Plan written and tier-tagged (7 `[exec]`, 1 `[fast]`, one Owner gate).
- s1: `tests/swimlane-references.nowline` drafted and rendered on the base commit. Base render confirms the gap: `Ship` and `Verify` start at week 0, the floating milestone sits at the roadmap start, and `Rollout` shows no red tail although it ends past `mobile`'s start.
- "After" mockup (lane refs swapped for equivalent item refs; `web` uses the lane's own `after:` so no arrow): `Ship`/`Verify` start at week 5, the milestone sits on the lane's end, `Rollout` gets a red tail from week 2.

- s2: `dependency-graph.ts` gives a swimlane start/end nodes (`ends`/`span` edges like a group); item `after:<lane>`/`before:<lane>` now add edges. Core tests rewritten and extended (1384 pass). The break-reference skip stays until s5.
- s3: `schedule.ts` `walkSwimlane` registers each named lane's start (first work) and end (last work) like a group; 8 engine C tests in `packages/layout/test/lane-references.test.ts` (item/group/parallel/milestone/lane, forward ref, trailing parallel, empty lane, wave-less background). Pixel-layout assertions and the `before:` overrun test arrive with s4.
- s4: `nodes/swimlane-node.ts` records a named lane's left/right edge (first work start, last work end) in `ctx.entityLeftEdges`/`entityRightEdges`. No arrow code needed: item and milestone arrows resolve only placed items, markers and waves, so a lane target draws none (asserted in `lane-references.test.ts`, 9 new engine A tests incl. `before:<lane>` overrun, `NL.I1003`, lane-on-lane cap). `finalize-coverage.json` updated (the new fixture joins `attribution`, `header`, `nowline`). Layout suite green, engine-divergence register unchanged.
- s5: the `swimlane` reason of NL.E1205 is gone (core `breaks.ts`, message type, en/fr strings). A break's `after:<lane>` stops at the lane end and `before:<lane>` resumes at its start, in both engines (no layout code change: they read the same end/start maps). `before:<own lane>` now falls to NL.E1205 `enclosing`; `after:<own lane>` is a rule-25 cycle; the break skip in `dependency-graph.ts` is gone. Fixtures `AFTER_SWIMLANE`/`BEFORE_SWIMLANE` rewritten as valid; `break-swimlane.test.ts` and five core tests rewritten.
- s6: MS Project exporter no longer excludes lane ids from its predecessor lookup, so `after:<lane>` links to the lane's summary task (MS Project finishes it with its last child). XLSX and Mermaid read schedule dates and needed no change. Full `make test` is green (integration snapshots untouched).
- s7: `specs/dsl.md`, `specs/break.md` (new decision 52 supersedes 51), `specs/rendering.md`, and `nowline.5` en/fr (French restamped after translating the new bullets, `NL.E1205` text and target lists).

## Pending
- s8: `render-manifest.mjs` entry for the fixture; edit `.changelog/claude-friendly-edison-taz3ot.txt` (the `break` entry still says a swimlane id is rejected) and add `.changelog/claude-modest-babbage-1obstw.txt`. Then merge `main`, `make pre-commit`, `make changelog-check BASE=origin/main REQUIRE=1`, remove `specs/handoffs/*swimlane-refs*` in the last commit.
- Found at s1: a new `tests/` fixture also needs `scripts/lib/render-manifest.mjs` and may shift `packages/layout/test/finalize-coverage.json`.

## Decisions
No arrows on a lane dependency; wave-less background work counts toward a lane's end; run as one Sonnet-high agent, no driver (nothing reaches `[deep]`; s2 is the step to re-tag if it stalls).

## Gotchas
A lane reference now matches a group's exactly, including a quirk: `item x after:a before:s` with `a` inside `s` is a rule-25 error (the soft `before:` counts in the loop), as it already is for a group. Flag to the Owner; out of scope here.
The `after` caption on the red tail will read `past <target id>` (the mockup says `past spike`); the real one will name the lane. The fixture is committed as a preview before its manifest entry exists, so `make pre-commit` may fail on it until s8.
