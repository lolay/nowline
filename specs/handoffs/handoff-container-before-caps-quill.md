# Handoff: container before: caps (quill)

Branch: `claude/intelligent-mendel-wnicij` (harness-assigned). Base: `main` at 7acbce9 (#290 merged).

## Done

- `earliestBeforeCap(refs, ctx)` in `packages/layout/src/start-rules.ts`: the earliest `before:` cap (inline date, `entityLeftEdges`, else `aheadEdgeX(ref, 'start')`). `sequence-item.ts` now uses it; no behaviour change.
- `tests/container-before-caps.nowline`: Discovery (date cap, 2w over), Build (forward id cap on `launch-prep`, 5w over), Rollout (anchor cap, EU track 2w over, US under), Hardening (under its cap). Finalize coverage register updated for the new sample.
- No existing `examples/` or `tests/` fixture has a container that overruns its cap (probed every file), so the change moves no current render or snapshot.

## Pending question (asked the maintainer, verbatim)

How should a group or parallel draw its `before:` overrun?
- A (recommended): on the container. The body from the cap to the box's right edge fills with the overflow tail colour behind the children, the bracket segment past the cap turns red, and `past <cap>` sits in the header row, right-aligned (left of the `before:` date glyph when there is one).
- B: on the bars. Every descendant bar whose end passes the cap gets the item tail. Hides the whole caption of a bar that starts after the cap (Build's UI in the mock).

## Then

Implement the pick: `overflowBox` / `overflowAnchorId` on `PositionedGroup` / `PositionedParallel`, renderer, NL.I1003 for containers, Vitest in `packages/layout/test/`, specs/dsl.md (drop "does not apply `before:` as a cap yet"), specs/rendering.md "Before Constraints", `.changelog/claude-intelligent-mendel-wnicij.txt` (`added`), `make pre-commit`, after renders.

## Gotchas

- A fixture child with an inline `after:` date is a documented MS Project export loss (`KNOWN_LOSSES` in `packages/export-msproj/test/lane-links.test.ts`); the fixture uses a leading item instead.
- New fixtures need `packages/layout/test/finalize-coverage.json` regenerated (no auto-update flag; patch the test to write the actual register, run, revert).
