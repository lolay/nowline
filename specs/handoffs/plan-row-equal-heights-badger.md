# Equal-height item bars per row

## Context

Items that share a row already share a top edge, but each bar is `bandwidth + its own barExtra` tall (56 px plain, 72 px with a wrapped title plus meta, more with spilled chip rows). A short neighbour next to a wrapped one looks ragged (screenshot: "Billing" 56 px beside "Capture Flywheel / TBD 1, TBD 2" 72 px). Goal: every item bar in a visual row grows downward to the tallest bar in that row. Tops never move. This holds across container nesting: an item that joins a group/parallel's row matches that block's first-row bars.

Why it's cheap in the common case: the packer's row height is already `contentOffsetY + max(pitch)` where `pitch = step + barExtra > bandwidth + barExtra`, so stretching shorter bars to the row's tallest bar never needs more vertical room. No reflow, no lane height change.

Visual change per AGENTS.md: s1 shows before/after and stops for sign-off.

## Approach

### Rule
A visual row = one `PackedRow` of a track, plus, when that row was opened by a block, the bars of the block's first row (recursively through nested first children). Target height = max `box.height` of the item bars in it. Each shorter bar gets `box.height = target` (and `overflowBox.height` when present). Content stays top-anchored: title, meta, dot, icon, footnotes keep their `box.y` offsets; the progress strip rides the new bottom automatically (renderer reads `box.y + box.height`). In-bar label chips: keep anchored at the original bandwidth (current comment in `sequence-item.ts:220-224` says chip y is relative to the bar top, not the grown height); shown in s1 for a call.

### Where
- `packages/layout/src/nodes/row-track.ts` `sequenceRowTrack`: record each child's `rowIndex`. After the loop, run a new `equalizeRowHeights(children, rowIndexes, packer)` pass. Runs before the parent reads `usedHeight()` and before any arrow is built (ports derive from `placedItems`' boxes at build time, `layout-context.ts:183-195`), so arrows to/from the stretched bar's bottom follow.
- New helper module `packages/layout/src/nodes/row-equalize.ts`: groups items by row, collects a block's first-row bars via the block's own children whose `box.y` equals its first child's top (recursing into a nested first child), computes the target, stretches in place (the model is already mutated in place for row growth; `placedItems` holds the same object so it stays in sync).
- `firstTrackOffsetY` (`row-track.ts:182`): fix to recurse to the first item's top, so an item beside a parallel whose first child is a titled group aligns with that group's first bar, not its header band (agent flagged this as a likely existing misalignment; s1 confirms with a render before fixing).

### Cross-container, taller outsider
Decided: inside and outside bars always match. When the item joining a block's row is taller than the block's first-row bars, the block is re-sequenced with a minimum first-row bar height so its first row grows and its later rows shift down. Mechanics: `sequenceRowTrack` runs once; if any block row has a taller joiner, it records `blockKey -> minFirstRowBarHeight` in a hint map and re-runs that track's sequencing (deterministic; ctx maps are overwritten with the same keys, as the wave loop in `phases/place.ts` already re-runs placement). The hint flows into the block's own `sequenceRowTrack` (group) or first sub-track (parallel) as a floor on its first row's target height and pitch, recursively for a nested first child. Converges in one extra pass since a hint only grows rows downward and never changes which row an item joins (row joins depend on x extents, not heights; slack corridors are the one exception to check in tests).

### Specs and docs
- `specs/rendering.md` ~265-297 (wrapped-bar sizes) and ~682-692 (sibling after a block): add the equal-height rule and the top-anchor invariant.
- `.changelog/claude-epic-darwin-vjs4l6.txt` with `release-note:changed`.

### Tests
- `packages/layout/test/row-equalize.test.ts`: two items in one track row (wrapped + short) end with equal `box.height` and equal `box.y`; item after a group whose first bar is taller gets stretched; nested-group-first-child top alignment; a bar alone in its row is untouched.
- Extend `packages/layout/test/join-row-alignment.test.ts` for the nested header case.
- Snapshot bump in `packages/integration-tests/test/__snapshots__/` (deliberate; `text-wraps-inside-bars` will change) via `UPDATE_LAYOUT_SNAPSHOTS=1`, plus `make determinism-update`.
- New fixture `tests/row-equal-heights.nowline`: wrapped title beside a short spilled caption, the same beside a group, and beside a parallel whose first child is a titled group.

## Steps

- s1 [deep] Fabricate 3 to 4 example `.nowline` files (same track; short item after a group with a wrapped bar; wrapped item after a group of short bars; parallel whose first child is a titled group). Render before on base, hand-edit or hack the after, publish the pairs with their `.nowline` excerpts for feedback. STOP for sign-off. The examples that survive become `tests/row-equal-heights.nowline`.
- s2 [deep] Implement `row-equalize.ts`, wire into `sequenceRowTrack`, fix `firstTrackOffsetY`.
- s3 [exec] Tests, fixture, spec, changelog fragment, snapshot + determinism update.
- s4 [exec] `make pre-commit`, then report before/after from the real implementation; open draft PR.

## Verification

`make pre-commit` green; `node packages/cli/dist/index.js tests/row-equal-heights.nowline -o .scratch/after.svg` and eyeball each row's bottoms align; diff the snapshot SVGs to confirm only bar `height` and progress-strip `y` attributes moved (plus the nested-header alignment fix).
