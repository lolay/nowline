# Plan: honour forward `after:` references (heron)

Status: design proposed, waiting on the Owner's go-ahead (cycle handling).
Branch: `claude/nice-mayer-s6usob` (harness-assigned).

## Problem

An `after:` naming work in a later swimlane is ignored by both engines
(lane-order walk resolves only work already placed). Without waves it is
silent; the arrow still draws, backwards in time. Mermaid and MS Project
honour the link, so exports disagree with the chart. Repro in
`.scratch/repro.nowline` (and the issue text). Corpus probe: no file under
`examples/` or `tests/` has a forward reference, so no existing render moves.

## Decision so far

Owner picked (b): honour the reference, so swimlane order stays a
presentation choice.

## Design

- Engine C (`packages/layout/src/schedule.ts`): repeat the lane walk; a
  reference to work not yet placed in this walk reads its end from the
  previous walk. Ends only grow, so the walk settles at the least fixpoint
  in at most (forward refs + 1) walks. Same pattern as the wave barrier;
  nested inside each barrier pass. A cap (items + 1 walks) is the backstop
  for a loop the validator missed.
- Engine A: floor each item, group and parallel start by C's start, so the
  pixel layout follows without its own look-ahead. C records container
  starts for that.
- `before:` a later item caps at that item's scheduled start.
- Validator: rule 25 (circular dependencies) also counts lane and group
  order, so a loop that closes through lane order is reported. A forward
  reference later in the same sequential flow is always such a loop.
- Waves: WV12 `forward-lane` and cross-track `forward-flow` stop firing
  (honoured); WV10's lower bounds include the forward edges. `ancestor` and
  `floating-milestone` stay WV12 warnings (still ignored).
- Specs: dsl.md "Dependencies and Anchoring", rule 25, WV12 row; waves.md
  §8 table and WV12; scheduler-unification.md note.
- Tests: regression for the repro in C and A (dates equal, arrow forward),
  validator tests for the new loop error, waves interplay.
- Changelog fragment `.changelog/claude-nice-mayer-s6usob.txt`.

## Open question for the Owner

Loops that close through lane order: error (consistent with rule 25) or
warning that drops the closing reference (today's behaviour, now reported).
