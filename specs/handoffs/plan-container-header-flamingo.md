# Shrink the header band of untitled containers

Branch: `claude/stoic-newton-bx42jy` (harness-assigned task branch).

Status: s1 done (before/after rendered), BLOCKED on visual sign-off before s2 | updated 2026-12-03

## Context

A group or parallel with no title, owner, `icon:`, inline-date glyph or footnote, but a visible bracket (an anonymous `parallel` gets a dashed one by default), still reserves the full 18 px header band (`CONTAINER_HEADER_BAND_PX`). The bracket line is drawn 13 px below `box.y`, so the top 13 px is empty: that is the dead space above the dashed line in the screenshot. With the 6 px body pad, the first bar sits 24 px below the container's top when ~12 px is enough.

Cause: `containerChrome` in `packages/layout/src/container-header-geometry.ts:117` treats `hasBracket` like the other header contents and returns the full band; the renderer draws the line at `box.y + CONTAINER_BRACKET_LINE_OFFSET_PX` (`packages/renderer/src/svg/swimlanes.ts:117`), anchored to the top, not the body.

Fix: a bracket-only header gets a short band that holds just the bracket (line plus its 5 px end ticks), and the bracket line is anchored to the body's top so both band sizes draw the same bracket.

## Steps

### s1 [exec] Visual gate (AGENTS.md "Visual changes"): STOP for sign-off (done)
- `make build-fast`, then render on the base commit: `tests/utilization-states.nowline` (anonymous parallels in lanes 3 and 4), `tests/break-stress.nowline` (parallel at line 75), plus one with an anonymous group if one exists, to `.scratch/<name>-before.svg`.
- Quick hack of s2's constants, render the same to `-after.svg`, revert the hack.
- Post each pair with the `.nowline` excerpt that draws the container, and note the integration snapshots expected to move (`break-stress.svg`, `text-wraps-inside-bars.svg`, and any other fixture with an untitled container). Wait for agreement before s2.

### s2 [exec] Layout: bracket-only band
In `container-header-geometry.ts`:
- Add `CONTAINER_BRACKET_TICK_PX = CONTAINER_HEADER_BAND_PX - CONTAINER_BRACKET_LINE_OFFSET_PX` (5) and `CONTAINER_BRACKET_ONLY_BAND_PX = 6` (1 px above the 1.2 px stroke, then the ticks).
- `containerChrome`: full band when there is a title/owner, icon, pins or footnotes; else `CONTAINER_BRACKET_ONLY_BAND_PX` when `hasBracket`; else 0.
- Add `containerBracketLineY(boxY, headerHeight)` = `boxY + headerHeight - CONTAINER_BRACKET_TICK_PX` (equals today's `boxY + 13` for the full band). Export it and the new constants from `packages/layout/src/index.ts`.
- `group-node.ts` / `parallel-node.ts`: pass `hasPins: Boolean(afterDate) || beforeRaw.length > 0`, so a container with a `before:<anchor>` cap (no glyph, but a possible `past <anchor>` caption in the title row, `containerOverrun`) keeps the full band it has today. Everything else downstream already keys off `headerHeight` (body top, dependency-edge header obstacles in `nodes/dependency-edges.ts:106`, the join offset for the next sibling), so it follows automatically.

### s3 [exec] Renderer
`packages/renderer/src/svg/swimlanes.ts:117`: `lineY = containerBracketLineY(c.box.y, c.headerHeight)`. Title, icon, owner, pins and footnotes only paint with a full band, so they stay top-anchored.

### s4 [exec] Tests, snapshots, docs
- Layout unit tests (new cases beside `packages/layout/test/container-span.test.ts`): an anonymous parallel and an untitled group with a bracket get `headerHeight === 6` and the first child at `box.y + 6 + 6`; a titled one stays 18; `bracket:none` stays 0; an untitled parallel with `before:<anchor>` stays 18. Renderer test: bracket path's horizontal line sits at `bodyY - 5` for both band sizes.
- Regenerate the affected integration snapshots (deliberate, named in the PR) and re-render `examples/` + `tests/` via `make build`.
- Specs: `specs/rendering.md` "Parallel and Group Rendering" (header band bullet, bracket bullet, "band is reserved whenever…" bullet, and the join note at line 685 about the untitled parallel's dashed band) and `specs/true-width-layout.md:113`.
- Changelog fragment `.changelog/claude-stoic-newton-bx42jy.txt`, `release-note:changed`: untitled groups and parallels reserve only the bracket's height above their content.

### s5 [exec] Gate and ship
`make pre-commit`, then `make pack-mcpb`; commit and push; before/after report from the real implementation (same fixtures plus any other diagram whose render changed); open a draft PR via personal-ship-pr.

## Verification
- `make pre-commit` green (lint, build, typecheck, Vitest incl. round-trips and snapshots).
- Visual: rendered `tests/utilization-states.nowline` shows the dashed bracket ~1 px under the lane row's top instead of 13 px, the bars 12 px lower than the container top; containers with a title keep their header (`Audit Track` in `examples/platform-2026.nowline` unchanged; that file still moves for its anonymous parallel).
- Dependency edges in `examples/dependencies.nowline` still route clear of container headers.

## Execution
Single session, this model; all steps `[exec]`. STOP after s1 for the visual sign-off.

Chosen: This session, Opus high (2026-12-03)
