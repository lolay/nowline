# Swimlane as an `after:` / `before:` target

Status: s1 to s8 done, main merged, `make pre-commit` green. Next: before/after report, remove handoff files, open draft PR. Branch `claude/modest-babbage-1obstw` (name assigned by the harness).

## Context

Today a swimlane id in an item's, group's, parallel's or milestone's `after:`/`before:` resolves (no NL.E0302) and is silently ignored: `packages/core/src/language/dependency-graph.ts` skips it (~line 203), neither scheduler records a lane start/end, and the MS Project exporter drops lane ids from predecessor lookup on purpose (`packages/export-msproj/src/index.ts` ~216). Only a `break` rejects it (NL.E1205 `swimlane`). Goal: a lane reference behaves like a group reference. No committed `.nowline` file references a lane id today, so no existing render changes.

## Decisions

- `after:<lane>`: end of the lane's last work (latest end of any child; lane order makes that the last child or a trailing parallel's latest track).
- `before:<lane>`: start of the lane's first work (first child's start, which already carries the lane's own `after:`). Soft, like every non-break `before:`.
- Empty lane: same as an empty group.
- **No arrows** on a lane dependency (Owner, 2026-12-01). Matches the lane's own `after:` and wave references.
- Accepted on item, group, parallel, milestone, swimlane, break. Not on a wave's `after:` (constants only). Footnote `on:` already accepts lanes.
- `after:<enclosing lane>` from inside is a cycle (rule 25), as an enclosing group. `before:<enclosing lane>` mirrors an enclosing group.

- Wave-less background work counts toward a lane's end (Owner, 2026-12-01): literal "everything inside", consistent with the lane's own `before:` overrun. Unlike `after:<wave>`, which excludes it; the spec says so.

## Shape

Creates:
- `tests/swimlane-references.nowline` — renderer fixture, one stressed axis (lane as a reference target); `tests/swimlane-after.nowline` covers the lane's own `after:`, a different axis
- `packages/layout/test/lane-references.test.ts` — both engines on lane targets; `lane-after.test.ts` covers the lane's own `after:` (guess: may fold into it)
- `.changelog/claude-modest-babbage-1obstw.txt` — changelog fragment (required per PR)

Modifies:
- `packages/core/src/language/dependency-graph.ts`
- `packages/core/src/language/breaks.ts`
- `packages/core/src/i18n/break-message-types.ts`
- `packages/core/src/i18n/messages.en.ts`
- `packages/core/src/i18n/messages.fr.ts`
- `packages/core/test/validation/validation.test.ts` (guess)
- `packages/core/test/validation/break-dependency-graph.test.ts`
- `packages/core/test/validation/breaks.test.ts`
- `packages/core/test/i18n/break-messages.test.ts`
- `packages/core/test/include/include-breaks.test.ts` (guess)
- `scripts/lib/render-manifest.mjs` (a new `tests/` fixture needs a manifest entry, like `swimlane-after`)
- `packages/layout/test/finalize-coverage.json` (the register may shift when the fixture is added; found at s1)
- `packages/layout/src/schedule.ts`
- `packages/layout/src/break-inputs.ts` (guess)
- `packages/layout/src/nodes/swimlane-node.ts`
- `packages/layout/src/edge-routing.ts` (guess)
- `packages/layout/test/break-swimlane.test.ts`
- `packages/layout/test/break-roadmaps.ts`
- `packages/export-msproj/src/index.ts`
- `packages/export-msproj/test/` (guess: its predecessor test)
- `specs/dsl.md`
- `specs/break.md`
- `specs/rendering.md`
- `packages/cli/man/nowline.5`
- `packages/cli/man/fr/nowline.5`

## m1 - Swimlane references

#### ✅ s1 - [exec] Build the visual preview

Per AGENTS.md "Visual changes": draft `tests/swimlane-references.nowline` (an item `after:<lane>`, an item `before:<lane>` that overruns, a floating `milestone after:<lane>`, a lane `after:<other lane>`). Render it on the base commit (`node packages/cli/dist/index.js tests/swimlane-references.nowline -o .scratch/swimlane-refs-before.svg`) and pair it with an "after" (hand-edited SVG or a throwaway hack, reverted). Show both with the fixture excerpt and one or two sentences on what moves.

#### Gate - Owner approves the preview

Stop until the Owner agrees with the before/after.

#### ✅ s2 - [exec] Dependency graph: lane start/end nodes

In `dependency-graph.ts`, give a swimlane a start and an end node like a group (`ends` edges from each child, `span` edge), remove the item-reference `isSwimlaneDeclaration(target) → continue` skip (the break-reference skip stays until s5, so a break naming a lane is still only NL.E1205), and route `after:<lane>` to the lane end, `before:<lane>` to the lane start. Keep `hasScheduleLoop` and the wave rules' use of the graph working. Tests: `after:<own lane>` is a rule-25 cycle naming the implicit link; a cross-lane loop through a lane reference is a cycle; a `before:`-only loop is not.

#### ✅ s3 - [exec] Engine C: register lane spans

In `schedule.ts` `walkScope`, register each named lane's start (first work start) and end (last work end) in the scope's start/end maps after `walkLane`, so `endOfRef`/`startOfRef` resolve lane ids, forward references settle through `settleForwardRefs`, and `recordSpans` hands the spans to engine A. Milestones `after:<lane>` read the end. Tests in `lane-references.test.ts`: item/group/parallel/milestone/lane referencing a later and an earlier lane, empty lane, `before:<lane>` overrun reported (`NL.I1003`), and in a roadmap with waves, a trailing wave-less item extends the lane's end.

#### ✅ s4 - [exec] Engine A: lane edges, no arrows

In `nodes/swimlane-node.ts`, set `ctx.entityLeftEdges` / `entityRightEdges` for a named lane from its first work's left and last work's right, matching how `group-node.ts` does it. Make sure `edge-routing.ts` draws no arrow to a lane target. `engine-divergence-register.test.ts` stays green with no new divergence; update `finalize-coverage.json` once layout is final (it already fails on the s1 fixture: two steps gain one sample); extend `lane-references.test.ts` to assert pixel positions agree with engine C and that no arrow is emitted.

#### ✅ s5 - [exec] Breaks: lift NL.E1205 `swimlane`

Drop the `swimlane` reason from BK7 in `breaks.ts` and its message type and en/fr strings; let a break's `after:<lane>` stop at the lane end and `before:<lane>` resume at the lane start in both engines (`break-inputs.ts` ref lookup). Rewrite `break-swimlane.test.ts` from "collapses with an error" to "honoured in both engines"; update `breaks.test.ts`, `break-messages.test.ts`, `break-dependency-graph.test.ts`, `include-breaks.test.ts`.

#### ✅ s6 - [exec] Exporters

Remove the lane exclusion from the MS Project predecessor lookup so `after:<lane>` links to the lane's summary task; add a test. Confirm XLSX and Mermaid exports need no change (they read schedule dates).

#### ✅ s7 - [exec] Specs and man pages

`specs/dsl.md`: Dependencies and Anchoring (lane target semantics, the background-work hazard, no arrow), Item Properties `after`/`before` rows, rule 24's target list, rule 25 (lane as start/end), BK7 row, break References paragraph. `specs/break.md` BK7. `specs/rendering.md`: lane references draw no arrow. Man pages `nowline.5` en and fr in step (see the `steward` skill on translated man pages).

#### ✅ s8 - [fast] Fixture and changelog

Finalize `tests/swimlane-references.nowline` (committed as a preview at s1): add its `render-manifest.mjs` entry and update `finalize-coverage.json` if the register shifts. Add `.changelog/claude-modest-babbage-1obstw.txt` with a `release-note:changed` block: a swimlane id in `after:`/`before:` now schedules (was silently ignored), and a break may name a lane.

## Verification

`make pre-commit`, then `make pack-mcpb`. Render `tests/swimlane-references.nowline` and post the before/after report from the real implementation (AGENTS.md). Engine-divergence register unchanged. Round-trip test green (no grammar change expected).
