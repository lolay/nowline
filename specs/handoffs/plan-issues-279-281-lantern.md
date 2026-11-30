# Plan: issues 279, 280, 281 (lantern)

Status: decided. Three cards queued (one per issue, each from main, each opens its own PR): task_f50de5ce (#279), task_7cc74ff3 (#280), task_1a3cfd2b (#281, config `color` declaration chosen). Discussions: enable it in lolay/infrastructure (prompt handed to the Owner). Nothing implemented in this session.

Branch: `claude/optimistic-volta-sllhmk` (harness-assigned), holds only this file.

## lolay/nowline#279 label style fills the host bar

Real bug, and a spec conflict. `specs/dsl.md` (Label Declaration) says a label's style styles only its chip. `specs/rendering.md` § Style Precedence level 3 and § Status indicator say it also styles the host, and `packages/core/src/language/style-chain.ts` (level 3 of `styleLayers`) implements rendering.md. dsl.md is the canonical language reference, so the fix is: drop level 3 from `styleLayers`, renumber rendering.md's precedence, rewrite the Status indicator / footnote indicator lines that assume label-driven fills, check NL.W0704 (`validator/style.ts`) still predicts right.

Visual change, wide: `examples/long`, `platform-2026`, `product`, `nested/*` all style labels with `bg:`; their tagged bars lose the fill. Snapshot bump is deliberate. Changelog: `changed` (breaking on 0.x). AGENTS.md "Visual changes" gate applies: before/after first, then stop.

Tier: `[deep]` (contract change across core, layout, validator, two specs).

## lolay/nowline#280 footnotes on groups and parallels

Accept. `on:` already resolves a group id and the panel lists it; only the indicator is missing. Draw the superscript in the container header row using `container-header-geometry.ts` (the inline-date glyph's helpers), add `group` and `parallel` to dsl.md's `on:` target list and to rendering.md's footnote-indicator section. Edge: a wave-only group (untitled, unstyled, `wave:` only) draws nothing; a footnote on it should give it chrome the way `labels:` does. Also sweep `on:` for any other accepted-but-undrawn target.

Visual change (new fixture under `tests/`, no existing render should move). Changelog: `fixed`. Tier: `[deep]` for geometry, could drop to `[exec]` once the slot is decided.

## lolay/nowline#281 per-theme hex colors

Worth doing, but not in the proposed shape. Recommend a config-level color declaration that becomes a named color, mirroring `symbol`:

```nowline
config
color brand light:#2f855a dark:#48bb78
style brand-chip
  bg: brand
```

Defined once, reused across styles, keeps every style key single-valued (the `bg: #x dark:#y` form puts a `key:value` inside a value, which the grammar reads as a second property), and plugs into the existing `resolveColor` named-color path. Grayscale falls back to light unless given. Owner decision. After #279 lands, the issue's third alternative (a `default` color value) is unneeded.

Touches grammar, validator, printer round-trip, LSP completion, TextMate grammar, dsl.md. Changelog: `added`. Tier: `[deep]`.

## Combine?

No. Three PRs. #279 and #281 both touch style resolution and dsl.md's style section, but #279 is a bug fix that shouldn't wait on #281's syntax decision; their overlap is a trivial merge. Run #279 and #280 in parallel; #281 after its syntax is picked (parallel with the others is fine).

## Support email

No `hello@nowline.io` anywhere. Don't add `support@nowline.io`: SUPPORT.md already says community-supported, no SLA, and a support address implies a staffed channel the OSS doesn't have. Keep `security@nowline.io` (disclosure, not support). Found instead: SUPPORT.md and `.github/ISSUE_TEMPLATE/config.yml` point to GitHub Discussions, which is disabled on the repo, so both links 404.

## Status colors vs label colors (Owner question)

`status:` tints the bar by design: `applyStatusTheme` in `packages/layout/src/nodes/item-measure.ts` sets `bg` to `theme.statusTint` and `fg` to `theme.status` only while both are still the theme's item defaults. A label style that sets `bg` today suppresses the status tint. After #279, labels never touch the bar, so the status tint shows again. `status:blocked` is the intended way to make a bar read as blocked.

## Second pass: lolay/nowline#280 verified, lolay/nowline#282 added

Rendered at 0.13.0 with a footnote on every documented `on:` target: only item, swimlane and wave draw a number. Group and parallel (the issue) and also anchor, milestone, person and team are accepted by `--strict` and draw nothing. Anchors and milestones have a label to hang a number on; persons and teams have no drawn entity, so they need a decision (drop from dsl.md's target list with a warning, or a place to draw). The #280 session (started from its card) was told to sweep targets and report.

lolay/nowline#282 reproduces exactly (fixed 8 px step per number; `pair` draws 12 at 210.09 and 13 at 218.09; `many` runs past its bar). Same code as #280. Folded into the #280 session's PR (session_01BNKwNY1TEQNSzBXGjXupJr) at the Owner's request; the separate card (task_3ed946da) was withdrawn.

## lolay/nowline#286 group and parallel owner

Reproduced at 0.13.0: passes `--strict`, no owner in the SVG. Accept as filed (no DSL change). Same header code as lolay/nowline#287, so it's a separate card (task_249e27c2) gated on #287 merging. Additions beyond the issue: an untitled container or wave-only group with `owner:` gains a header row (the issue's own repro uses an untitled parallel); define what gives way in a narrow header; the MS Project exporter drops group owners (`emitGroup` writes `ownerRefs: []` while lane summaries keep theirs).
