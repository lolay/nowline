# Handoff: footnote indicators on groups and parallels (#280)

Branch: `claude/nice-maxwell-esjnd7` (harness-assigned). Session handoff; remove before the PR is marked ready.

## Status

Stopped at the AGENTS.md "Visual changes" gate, waiting on the maintainer's OK on placement and on how to handle the `on:` targets that draw nothing. Nothing implemented yet.

## Proposed placement

- Superscripts at the right end of the container's title row: right-anchored, rightmost digit `INLINE_DATE_GLYPH_INSET_RIGHT_PX` (6) short of `box.x + box.width`, stepping left by `ITEM_FOOTNOTE_INDICATOR_STEP_PX` (8). 8 px, weight 700 (the wave strip's superscript size), baseline 8 px below `box.y` (2 px above the title's).
- The `before:` glyph moves one gap (4 px) left of the leftmost digit, as on an item bar. The cluster never slides onto the title or the `after:` glyph; when it would, it sits one gap past them (past the bracket's end), and `containerHeaderRightX` reserves it.
- Color: the header's ink (group `fg`, parallel bracket stroke), i.e. the title's color, the same rule items follow (indicator in the text color of the surface it sits on).
- One helper in `container-header-geometry.ts` computes the right-hand slots; `computeContainerInlineDatePins` and the footnote placement both call it; layout carries the positions on `PositionedGroup`/`PositionedParallel`, the renderer draws them.
- Wave-only group with a footnote gets chrome (like `labels:`); untitled `bracket:none` container gains the header band.

## Sweep finding

`on:` accepts any declared id. Rendering `.scratch/sweep.nowline` (one footnote per kind) shows indicators only on item, swimlane, wave. No indicator on: anchor, milestone, person, team (all listed in dsl.md), group, parallel (this issue), label, size, status, footnote, roadmap (not listed). `--dry-run --strict` is clean for all. `examples/teams.nowline` footnotes a team (`on:mobile-team`), which draws nothing today.

## Pending question (verbatim to the maintainer)

1. Placement OK as in the mockups?
2. Unlisted kinds (label, size, status, footnote, roadmap): new validation error?
3. Listed but undrawn (anchor, milestone, person, team): error, draw, or follow-up?

## Resume

Rebuild with `make build-fast`; the mockups are regenerated from `.scratch/repro*.nowline` (gitignored, will be gone). Repro sources are in the issue and in the PR description draft.
