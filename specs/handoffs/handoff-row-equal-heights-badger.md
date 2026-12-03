# Handoff: equal bar heights per row

Branch: `claude/epic-darwin-vjs4l6` (harness-assigned). Plan: `specs/handoffs/plan-row-equal-heights-badger.md`.

## Done
- s1: implementation drafted and rendered; before/after published for sign-off
  (https://claude.ai/artifact/Ey2R1JZnVBWnJjMZTthnGk).
- `packages/layout/src/nodes/row-equalize.ts`: first-row bar collection, row targets,
  `withBarFloor`, context snapshot/restore for a track's second placement.
- `sequenceRowTrack` places a track, and when a row's bars are uneven, restores the
  context and places it again with per-row bar floors. Floors flow into groups
  (`GroupNode.place`), parallels (first track only) and items (`sequenceItem`).
- `firstTrackOffsetY` replaced by `firstBarOffsetY`: an item joining a block's row aligns
  with the block's first bar, not a nested group's header.
- Source guard in `schedule-warm-start.test.ts` allows the snapshot refill.

## Pending (question for the maintainer)
"Sign off on the before and after (or tell me what to change), and I'll do s3."

## Not yet green
- 4 tests in `packages/layout/test/layout.test.ts` pin the old "row-mates stay 56px"
  heights (title wrapping, three same-row arrow tests).
- 11 snapshots: dependencies, isolate-include, text-wraps-inside-bars, title-line-breaks,
  capacity, waves (+dark, grayscale), breaks, break-stress, waves-coarse.
- s3 remains: new `row-equalize` unit tests, join-row-alignment nested-header case,
  `specs/rendering.md`, changelog fragment, snapshots (`UPDATE_LAYOUT_SNAPSHOTS=1`),
  `make determinism-update`. `tests/row-equal-heights.nowline` is the draft fixture.

## Resume
Read this file and the plan, wait for sign-off, then run s3 and `make pre-commit`.
