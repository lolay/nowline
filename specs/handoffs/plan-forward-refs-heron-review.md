## Summary

Honour an `after:` or `before:` that names work declared later (a later swimlane, or a later track of the same `parallel`), so swimlane order no longer changes the schedule. A loop that closes through lane order with an `after:` becomes a circular-dependency error; a loop closed only by `before:` stays a painted overrun.

## Motivation

Today both layout engines walk swimlanes in declaration order and resolve only work they have already placed. A forward `after:` reads as "nothing yet" and is dropped. Without waves this is silent; the renderer still draws the dependency arrow, which runs backwards in time from the predecessor's end to a target that starts earlier. The Mermaid (`after p a`) and MS Project (predecessor link) exports honour the link, so they schedule the item later than the chart and the XLSX. Roadmaps with waves get a warning (`NL.W1101`), but the item is still misplaced. Authors had to order swimlanes by dependency, not by importance.

Repro: lane `data` holds `a` (2w) then `b after:p` (2w); lane `partner`, declared below it, holds `p` (10w). `b` starts in week 2, not week 10.

## Before and after

| Input | Before | After |
| --- | --- | --- |
| `b after:p`, `p` in a later lane (repro) | `b` weeks 2 to 4, arrow runs backwards; Mermaid/MS Project put `b` after `p` | `b` weeks 10 to 12 in chart, XLSX, Mermaid and MS Project; arrow runs forward |
| Same file with the two lanes swapped | `b` weeks 10 to 12 | Same dates: lane order is presentation |
| Track 1 of a parallel `after:` track 2 | Ignored | Honoured |
| `before:` naming work in a later lane | Ignored (no cap) | Caps at the target's scheduled start; overrun painted |
| `item a after:b`, `b` later in the same lane | Ignored; `NL.W1101` only with waves | Error: `Circular dependency detected: a → b → a (b follows a in swimlane "s").` |
| `after:` naming the enclosing group or parallel | Ignored; `NL.W1101` only with waves | Error, naming the containment link |
| `a1 after:q`, `q after:a2`, `a2` follows `a1` in its lane | `a1`'s reference ignored, silently | Error: `a1 → q → a2 → a1 (a2 follows a1 in swimlane "x")` |
| `item a`, then `item b before:a` (loop closed only by `before:`) | Overrun painted | Unchanged: overrun painted, no error |
| `after:`/`before:` a floating milestone | Ignored; `NL.W1101` with waves | Unchanged |

No file under `examples/` or `tests/` has a forward reference, so no existing render, snapshot or golden changes. The new fixture `tests/forward-references.nowline` shows the honoured shapes in the review gallery.

## Review guide

Review tier: [study], because it changes when DSL entities start and makes some files that validated yesterday fail with a new error.
Blast radius: every roadmap's schedule goes through the new walk; a bug misdates bars and exports, or (validator) rejects valid files. Revert restores today's behaviour; nothing is persisted or published.
Review time: ~45 min. Over the 30-minute bar; a split into "engines honour" and "validator reports loops" was considered and rejected: the engines rely on the validator to report the loops they fall back on, and each half alone ships a confusing state.

1. [study] [`packages/layout/src/schedule.ts`](https://github.com/lolay/nowline/compare/main...claude/nice-mayer-s6usob#diff-adc6aa899405bb13638912905f3a5b5bed097c32b29b451b316172ed44226c0b): `settleForwardRefs` always terminates (cap = named ids + 1 walks), costs one walk when nothing reads ahead, falls back to a no-look-ahead walk on a loop, and settles inside each wave-barrier pass.
2. [study] [`packages/core/src/language/dependency-graph.ts`](https://github.com/lolay/nowline/compare/main...claude/nice-mayer-s6usob#diff-43f9ae6ae64586c1196c8f635a48f3e30943a2821a3b33976b1dc80488920676): the implicit edges (sequence, inside, ends, span) match the order the engines schedule in, and `findCycles` skips a loop through an implicit edge unless it holds an `after:`.
3. [check] [`packages/layout/src/start-rules.ts`](https://github.com/lolay/nowline/compare/main...claude/nice-mayer-s6usob#diff-2be614fc176237e0c1e9994169b708398c750da95c10448b072dd036dae3605f), [`layout-context.ts`](https://github.com/lolay/nowline/compare/main...claude/nice-mayer-s6usob#diff-211a3b9510e0abeb72baf278ad52993190215181da20878d5627028b4787642a), [`nodes/sequence-item.ts`](https://github.com/lolay/nowline/compare/main...claude/nice-mayer-s6usob#diff-d5d05295cc610683dd940a443a880a79da5c986769d7e3bdf9b83ed3fa120e88): the pixel engine falls back to the schedule's span only when its edge maps lack the id, so placed references behave exactly as before.
4. [check] [`packages/core/src/language/validator/references.ts`](https://github.com/lolay/nowline/compare/main...claude/nice-mayer-s6usob#diff-6b74e710caec6f8edcd5b9e225067bb11138c4eb9a5d39b4c24f05d57878a80d): explicit-only cycles still read exactly as before; the implicit-link explanation names entities a reader can find.
5. [check] [`packages/core/src/language/waves-order.ts`](https://github.com/lolay/nowline/compare/main...claude/nice-mayer-s6usob#diff-89bc1db5e5aadc603c670fb947bd728c92c5ab5d3b31cdbda31a0d2f8756b89a): a forward reference now feeds the WV10 bounds (`NL.E1103`); `NL.W1101` keeps only `floating-milestone`.
6. [check] Rewritten tests: [`validation/waves-order.test.ts`](https://github.com/lolay/nowline/compare/main...claude/nice-mayer-s6usob#diff-365d2b574fbcdc5e2d1983dff4d031d753a64d5cf1e9d9805faa13e01d0d2426), [`include/include.test.ts`](https://github.com/lolay/nowline/compare/main...claude/nice-mayer-s6usob#diff-d79f8e409009b94eab78613b32c0096f2f0f0d7bb819302f017eb06f990abb7d), [`i18n/wave-messages.test.ts`](https://github.com/lolay/nowline/compare/main...claude/nice-mayer-s6usob#diff-521a0d20a89857817befb519acb38803c9db49e037a5b944d7da844b47393d78), the waves Example 7 cases in [`schedule.test.ts`](https://github.com/lolay/nowline/compare/main...claude/nice-mayer-s6usob) and [`waves.test.ts`](https://github.com/lolay/nowline/compare/main...claude/nice-mayer-s6usob): each changed expectation follows from the new rule, not loosened to pass.
7. [check] New tests: [`layout/test/forward-refs.test.ts`](https://github.com/lolay/nowline/compare/main...claude/nice-mayer-s6usob#diff-802245b648ae2243e9e836a3faf4eab1f037a4078183961326e4d36252f0935d) and the "Rule 25: loops through lane order" block in [`validation.test.ts`](https://github.com/lolay/nowline/compare/main...claude/nice-mayer-s6usob#diff-6e8e990486fed3efcecbfb642905e8e15dbd9862f4715c066e78274f1f40332b).
8. [skim] Specs (`dsl.md`, `waves.md`, `scheduler-unification.md`), man pages (en, fr, restamped), i18n messages, the changelog fragment, the fixture and its `tests/README.md` and render-manifest rows.
9. [skip] [`packages/layout/test/finalize-coverage.json`](https://github.com/lolay/nowline/compare/main...claude/nice-mayer-s6usob#diff-baa0e4a76747c97f732520899665c2a4613dd1f1a8209a96fa31f93ac7216879): the new fixture added to the seven steps the coverage test says fire on it.

## Validation

- `make pre-commit`: pass at the head commit (core 1063, layout 1874, cli 539, integration-tests 242; exporter goldens and renderer snapshots unchanged).
- `forward-refs.test.ts`: the repro case expects `b` at weeks 10 to 12; before this change it was weeks 2 to 4.
- Corpus probe: none of the `examples/` and `tests/` files has a forward reference; `--dry-run` on all of them reports no circular dependency.
- Rendered the repro and `tests/forward-references.nowline` to PNG and checked by eye: bars on the honoured dates, arrows forward, overrun tail from `Contract`'s start.
- Byte-identity of the existing `examples/` and `tests/` SVGs against `main`: not run separately; the integration snapshots are the byte gate and are unchanged.

## Rollback

Revert the squash commit. Nothing is published or migrated.

<details open>
<summary>[study] How the look-ahead works</summary>

Engine C (`scheduleRoadmap`) walks the lanes; a reference to work this walk has not placed yet reads that work's end from the previous walk. Ends only grow, so the walks reach the least fixpoint; a chain of forward references settles within one walk per named entity. A loop never settles: after the cap, C returns a walk with no look-ahead (today's behaviour) and publishes no spans for that scope. C publishes each settled scope's spans as `RoadmapSchedule.spansByContent` (keyed by the scope's `ResolvedContent`), and engine A's `aheadEdgeX` reads them for an id its edge maps lack: the end for `after:`, the start for a `before:` cap. So A needs no look-ahead of its own and still equals C, which `date-truth` and `forward-refs` check. With waves the settle runs inside each barrier pass over the main lanes and the first-level isolated regions together, so a pass stays a function of the wave starts.

</details>

<details>
<summary>[check] The loop check</summary>

Rule 25 used to build a graph over ids from `after:`/`before:` only. The new graph adds the order layout schedules in: each child of a swimlane or group follows the previous one (parallel tracks do not); a child starts no earlier than its container; a group ends with its last child, a parallel with every track. Nodes are AST nodes, so unnamed entities take part. Tarjan finds the components; each explicit edge in a component reports its shortest loop, deduplicated by its set of explicit edges. A loop through an implicit edge is reported only if one of its explicit edges is an `after:`, since `before:` never moves a date. In the wave rules, `NL.W1101`'s `forward-lane`, `forward-flow` and `ancestor` variants are retired: the first two are now honoured or are loops, the third is a loop.

</details>

<details>
<summary>Decisions</summary>

- Honour forward references rather than only warn about them in every roadmap: lane order should be presentation. The waves spec had rejected honouring them "for now" because behaviour would change once a wave was added; honouring them everywhere removes that concern.
- Loops through lane order with an `after:` are errors, consistent with explicit cycles; loops closed only by `before:` stay a painted overrun, because `before:` is soft.
- Settle by repeated walks rather than a topological sort over lanes: references can run both ways between two lanes without forming a loop, which a lane-level sort cannot order.

</details>

## Checklist

- [x] I ran `make pre-commit` locally.
- [x] I added or updated tests where the change affects observable behavior.
- [x] I updated documentation (READMEs, `specs/`, inline comments) where the change affects observable behavior.
- [x] I added a `.changelog/` fragment for any user-observable change, or the PR is labelled `no-changelog` (see [`.changelog/README.md`](../.changelog/README.md)).
- [x] If this changes or removes behaviour a pending `.changelog/` fragment or `[Unreleased]` entry describes, I edited or deleted that entry instead of adding a contradicting one.
- [x] I have disclosed any AI assistance below with an `Assisted-by:` line (see [AI_POLICY.md](../AI_POLICY.md)).
- [x] I have read [CONTRIBUTING.md](../CONTRIBUTING.md) and agree to license my contribution under Apache 2.0.

## AI assistance

https://claude.ai/code/session_01BNKwNbNwPnSf6Z8s1ad9X2

Assisted-by: Claude Code
