# Plan: honour forward `after:` references (heron)

Status: implemented and gated (make pre-commit green); waiting on the Owner about loops closed by a soft before:. PR not opened yet.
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

## Decisions

- Loops through lane order: error (Owner), rule 25, message names the
  implicit link.
- Validator half done by a subagent (`dependency-graph.ts`); engines by the
  parent.

## Open question for the Owner

A `before:` naming earlier work in the same lane (`item a` then
`item b before:a`) now closes a loop and is an error. It used to render a
painted overrun. Keep it an error, or leave loops closed only by `before:`
edges out of rule 25 (soft, like WV11)?
