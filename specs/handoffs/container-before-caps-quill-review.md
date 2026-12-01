## Summary

A `before:` on a `group` or `parallel` now works as a cap, as it already does on an item. When the container ends past the earliest date or entity it names, the chart paints the overrun in red on the container and layout reports `NL.I1003`.

## Motivation

Today the DSL accepts `before:<id|date>` on a group or parallel (specs/dsl.md: "this entity must finish before the referenced entity starts"), but layout ignores it as a cap. `group-node.ts` and `parallel-node.ts` read only an inline date from `before:`, to draw the calendar glyph in the header. Neither looks up an id or checks the container's end. So a group that misses its freeze date looks identical to one that makes it. specs/dsl.md admitted the gap: "on a group or parallel, layout does not apply `before:` as a cap yet". Items already paint a red tail and report `NL.I1003`.

## Before and after

Renders of the new fixture `tests/container-before-caps.nowline` (before, then after) were reviewed with the maintainer before implementing (AGENTS.md "Visual changes"); the review gallery build for this PR has the after render.

| `tests/container-before-caps.nowline` | Before | After |
| --- | --- | --- |
| `group discovery before:2026-02-02`, ends Feb 16 | Calendar glyph only | Red body Feb 2 to Feb 16, red bracket past the cap, `past 2026-02-02` in the header |
| `group build before:launch-prep` (a later lane, cap Mar 2) | Nothing | Red from Mar 2 to Build's end, `past launch-prep` |
| `parallel rollout before:freeze` (anchor Mar 30), EU ends Apr 13, US Mar 2 | Nothing | Red from Mar 30 to Apr 13 across the body, `past freeze` |
| `group hardening before:2026-04-06`, ends Mar 16 | Calendar glyph | Unchanged |
| Every other file in `examples/` and `tests/` | | Unchanged: none has a container that ends past its cap |

```nowline
// tests/container-before-caps.nowline
anchor freeze "Freeze" date:2026-03-30

swimlane product "Product"
  group discovery "Discovery" before:2026-02-02
    item research "Research" duration:2w
    item interviews "Interviews" duration:4w
  group build "Build" before:launch-prep
    item api "API" duration:3w
    item ui "UI" duration:4w

swimlane platform "Platform"
  parallel rollout "Rollout" before:freeze
    item us "US" duration:8w
    item eu "EU" duration:14w
```

## Review guide

Review tier: [study], because it adds new SVG output (the red overrun) and a new field on the exported layout model.
Blast radius: renders of roadmaps whose group or parallel misses a `before:` cap gain red; nothing else moves (no geometry, row or axis change). A revert removes it cleanly.
Review time: ~20 min

1. [study] [`packages/layout/src/container-header-geometry.ts`](https://github.com/lolay/nowline/compare/main...claude/intelligent-mendel-wnicij#diff-275d005e4fe39fa2d644899d26a0f7b7e383eb9eef2ea9594f617c7b9925f9da): `containerOverrun` returns nothing when the end meets the cap, clamps the red to the box, and drops the caption before it reaches the title or `after:` glyph.
2. [study] [`packages/layout/src/types.ts`](https://github.com/lolay/nowline/compare/main...claude/intelligent-mendel-wnicij#diff-f8de308ff045770b918d156ac63bcc533bc4d717f8a307e27780e14c4daff340): `ContainerOverrun` on `PositionedGroup` and `PositionedParallel` is optional, so existing consumers are unaffected.
3. [study] [`packages/layout/src/nodes/group-node.ts`](https://github.com/lolay/nowline/compare/main...claude/intelligent-mendel-wnicij#diff-a6db8a34a35edcf805084b27260e9c73a2f899b6b89c09786baca6dfd4aca6dd), [`parallel-node.ts`](https://github.com/lolay/nowline/compare/main...claude/intelligent-mendel-wnicij#diff-6f69a9258563d5ffecb29bee87952dacfbe7b57224a88e6add458b4f0ab72633): the end compared is the time end (`timeCursorX`, `maxTimeRight`), the same x `after:` the container reads.
4. [study] [`packages/renderer/src/svg/swimlanes.ts`](https://github.com/lolay/nowline/compare/main...claude/intelligent-mendel-wnicij#diff-9d7754b767ec67f2f81f5176d742391f5071c17ae94625d1a018b3414b3496b7): the red body paints before the children, so bars stay on top.
5. [check] [`packages/layout/src/start-rules.ts`](https://github.com/lolay/nowline/compare/main...claude/intelligent-mendel-wnicij#diff-2be614fc176237e0c1e9994169b708398c750da95c10448b072dd036dae3605f), [`sequence-item.ts`](https://github.com/lolay/nowline/compare/main...claude/intelligent-mendel-wnicij#diff-d5d05295cc610683dd940a443a880a79da5c986769d7e3bdf9b83ed3fa120e88): `earliestBeforeCap` is the item loop moved verbatim; items behave the same.
6. [check] [`packages/layout/src/layout-insights.ts`](https://github.com/lolay/nowline/compare/main...claude/intelligent-mendel-wnicij#diff-edb0926794bbf18bd96b2bc32901561f7b9b02ad691c1d2f8d7e82d2738c6eed), [`packages/core/src/i18n/messages.en.ts`](https://github.com/lolay/nowline/compare/main...claude/intelligent-mendel-wnicij#diff-74d8d3ee3a1e9ecc41b978e2bd2fd1a0c9025b3f0dc45d919730082053e7cdcc): `NL.I1003` says Group or Parallel for containers; item text unchanged.
7. [check] [`packages/layout/src/chart-translation.ts`](https://github.com/lolay/nowline/compare/main...claude/intelligent-mendel-wnicij#diff-8b672e40238433380d5ff762d5852549a9059dbc2544cebc7f112647d58ec29d), [`chart-translation.test.ts`](https://github.com/lolay/nowline/compare/main...claude/intelligent-mendel-wnicij#diff-633c5ab69b09ebb5332cf699b8d3b86c6a8110efa990d976fb5f055c14cfeaba): the caption's baseline moves with the chart; the test now counts `baselineY` as a y.
8. [check] [`packages/layout/test/container-before-caps.test.ts`](https://github.com/lolay/nowline/compare/main...claude/intelligent-mendel-wnicij#diff-e4ae6b3cc1796a6d3aa98e7f3b8943523119a1df810c3411c87e78646971864d), [`packages/renderer/test/render.test.ts`](https://github.com/lolay/nowline/compare/main...claude/intelligent-mendel-wnicij#diff-b2e1b4cecbb74cd49a4e6cc81a71ffe93e7a5f71e209065892988498e6bf9f1c): the cases cover date, forward id, earliest of several, exact meet, clamp, caption drop, parallel, and the insight text.
9. [skim] [`specs/dsl.md`](https://github.com/lolay/nowline/compare/main...claude/intelligent-mendel-wnicij#diff-561c60fbf17fd8a6529efa8bdc434f9055131e8d128820e69a026c96f73dd0a8), [`specs/rendering.md`](https://github.com/lolay/nowline/compare/main...claude/intelligent-mendel-wnicij#diff-b90949574cecdb12965bf0d1595224916e4b27fe9c3e6b65922cdcdf2113460b), [`.changelog/claude-intelligent-mendel-wnicij.txt`](https://github.com/lolay/nowline/compare/main...claude/intelligent-mendel-wnicij#diff-66727b07d352740ed669032847da9c09adeb2e5a0579082fdaddea4dc0d6e26f), [`tests/container-before-caps.nowline`](https://github.com/lolay/nowline/compare/main...claude/intelligent-mendel-wnicij#diff-43d4a0dc1a0b3a853d724bb603f256252ccc5753a9f840f015be19937e4d73a0)
10. [skip] [`packages/layout/test/finalize-coverage.json`](https://github.com/lolay/nowline/compare/main...claude/intelligent-mendel-wnicij#diff-baa0e4a76747c97f732520899665c2a4613dd1f1a8209a96fa31f93ac7216879): regenerated by `finalize-coverage.test.ts` for the new fixture; [`packages/layout/src/index.ts`](https://github.com/lolay/nowline/compare/main...claude/intelligent-mendel-wnicij#diff-175de3557d1af2f23aaae4e897ace986df41ac6cc06f577975a2545ff99dd648): one constant export.

## Validation

- `make pre-commit`: pass (lint, build with every `examples/` and `tests/` render, typecheck, all Vitest suites, integration snapshots unchanged).
- `make pack-mcpb`: pass.
- New `container-before-caps.test.ts`: 10 tests; they fail without this change (no `overrun` field existed).
- Probed every `examples/` and `tests/` file for a container ending past its cap before implementing: none, so no existing render changes.
- Hotspot ranking: not run, shallow clone.

## Rollback

Revert the squash commit. Nothing is persisted or published by this change.

<details>
<summary>[study] Drawing</summary>

The overrun is drawn on the container, never on its bars: the body from the cap (or the box's left edge, when the cap falls before the container starts) to the container's end fills with the theme's `overflowTailFill` and `overflowTailStroke`, under the children. The bracket past the cap redraws in `overflowTailStroke`, solid. `past <cap>` is 9 px bold `overflowCaption`, right-aligned in the header's title row one gap short of the `before:` glyph and footnote run. A wave-only group (which draws nothing) draws no overrun but still reports it.

</details>

<details>
<summary>Decisions</summary>

- Tail on the container, not on each late bar: the maintainer picked it from mockups. Tailing bars covered a bar that starts after the cap completely (its title vanished) and read as the item's own `before:`.
- The red stays inside the box: an item's tail can start left of its bar when the cap precedes it; a container's red is clamped so it never paints over a sibling.
- `NL.I1003` gets an optional `kind` argument instead of a new code: the French bundles fall back to English for `NL.I1000` to `NL.I1005`, so no translation changes.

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

https://claude.ai/code/session_01BNKwNbdVzSi9Z5rLCRs6N7

Assisted-by: Claude Code
