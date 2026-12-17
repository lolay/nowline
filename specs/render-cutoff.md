# Stop a render at a date

Status: done 2026-12-16. #427 and #428 merged. Owner: not needed. Next: none in this run; the Defer list holds the follow-ups (`--from`, time-axis paging, the embed's `until`), plus two small VS Code gaps in the Deviations (the cuts-everything notice in the preview, `until` in the disagreement toast) and the embed bundle's owed 1.15 KB (`specs/handoffs/embed-bundle-size-review.md`).
Run branch: `run/render-cutoff`
Root: [godwit](https://claude.ai/code/session_01U87if84ed96WxK8TX1sdqY)
Handle: godwit
Budget: about $30 for the run (API-equivalent). Spent: none.

Milestone **m4.21** in [`milestones.md`](./milestones.md). Depends on m4.20 ([`paged-export-refinements.md`](./paged-export-refinements.md), run `kestrel`): its open dashed include-region border at a cut is the drawing this plan's right cut reuses, and both runs edit `renderer/src/svg/{page,include-region}.ts`, the CLI options and the man pages. The m4.19 review (r4, [`paged-export.md`](./paged-export.md) header) is at the Owner's call and doesn't gate this plan.

## Goal

A drawn render can stop at a date. `nowline roadmap.nowline --until 2027-06-30 -o h1.svg` schedules and lays out the whole roadmap as usual, then draws only what falls on or before June 30: the axis ends there, the canvas narrows, a bar that runs past the date ends at it with a dashed right edge, and anything that starts later is left out. Dates stay true, because the full schedule runs before anything is cut, and the `.nowline` file never changes (principles.md: the file is the product, this is a view of it).

It's a render option beside `--now`, `--width`, `--theme` and `--pages`, so it reaches every surface in the same shape, the way m4.19 did ([`paged-export.md`](./paged-export.md) D1, D8, D9): a CLI flag, a config key, MCP arguments, a VS Code setting and a GitHub Action input. The drawn formats (svg, png, pdf, pptx, html) honour it; the formats that carry schedule data (xlsx, msproj, mermaid) and `json` refuse it.

Every merge is the Owner's (`AGENTS.md`).

## End state

Known: partial
Where this goes: a drawn view can be bounded on the time axis by a date the reader picks. The start bound (`--from`) has since shipped, in [`render-from.md`](./render-from.md) (m4.23), which also splits one render into pieces in one file; time-axis paging (one page per quarter), which m4.19 deferred, would compute split dates.
Reuse goals: the cut is a finalize phase over the positioned model, given a date and returning the model with the past-the-cut parts dropped or clipped and their cut edges flagged. `--from` reuses it with a left cut; time-axis paging reuses the clip and the cut-edge drawing per page.
Built for it now (under ~10% extra): the cut descriptor on the model carries a side (`right` now), so a left cut adds a value, not a shape. The renderer's dashed cut edge is one helper shared with paged export's `PAGE_BREAK_DASH`.
Deferred, with trigger: see [Defer](#defer).

## Shape of the change

| Surface | Before | After |
|---|---|---|
| CLI | the axis runs to the content's end (or `length:`, a floor) | `--until <YYYY-MM-DD>` caps it; `--until -` clears a config value |
| Config file | no key | top-level `until:` (drawn formats only) |
| MCP | `render_roadmap`, `export_roadmap` take `now`, `width`, ... | both also take `until` |
| VS Code | `nowline.preview.now` | also `nowline.preview.until`, read by the preview and by Export... for drawn formats |
| Action | `now`, `width`, ... inputs | also `until` |
| Layout | `LayoutOptions` has `today`, `width`, ... | also `until?: Date`; the model gains `cut?: { side: 'right', x, date }` and `cutRight` flags on clipped entities |
| Export kernel | `RenderInputs` | also `until?: Date` |

With `until` unset, or on or after the natural end, every render stays byte-identical. That is the run's main invariant, and a corpus test checks it.

## Design

### D1. A render option, not DSL

`until` changes what is drawn, never what is scheduled. Truncation is a view of the same roadmap, like `--now` or paging, and two decks from one file (H1 and the full year) must agree on every date. The DSL already has the other half: `roadmap ... length:<duration>` is a **floor** on the axis (`computeDateWindow`, `packages/layout/src/phases/date-window.ts:138-185`; content past it still grows the window). `until` is a **cap**, and it wins over `length:`. Specs call this "the cutoff".

### D2. The name and the date (Q1)

`--until <YYYY-MM-DD>`, **inclusive**: the date is the last day drawn, and the axis ends where the next day starts.

- `--end` reads as the pair of `--start`, which only sets MS Project's start date ([`cli.md`](./cli.md)), so a reader would expect it to affect msproj. Rejected.
- `--through` says inclusive outright but reads oddly outside US English.
- A `--from`/`--until` pair is the end state; `--from` is deferred, and `--until` already reads as half of it.
- Inclusive, because a milestone or anchor dated on the cutoff must be drawn: `--until 2027-06-30` keeps a June 30 launch milestone. An exclusive cutoff would put it on the edge or cut it.
- The value is a real calendar day, `YYYY-MM-DD`, the check `--start` uses (`isRealIsoDate`). No instants and no relative forms (Defer). `-` means unset, so a flag can clear a config value, like `--now -`.
- Under `calendar:business` with non-working days hidden, a weekend cutoff ends the axis where the next working day starts, at the same x as Friday's end. Under `non-working:show` the weekend draws.

### D3. Schedule first, cut second

1. `scheduleRoadmap` is unchanged: every date comes from the full roadmap.
2. `computeDateWindow` caps the window's end at `until + 1 day`. `length:` and `today` can't extend the window past it. The cap can end the axis mid-column; the last column is then partial, labelled by the rule an explicit `length:` already follows (`axis-columns.ts`).
3. `measureRoadmap` fits `--width` to the visible window, so a cut render still uses the width it was given, and paged export gets the same benefit (D6).
4. Finalize f2 (`extendTimeline`) never grows the axis past the cutoff. A kept caption, spilled or in-bar, may overhang the cutoff by up to `CAPTION_OVERHANG_BUDGET_PX` (the canvas grows, the axis doesn't) and is ellipsized past that; a crossing bar's spilled caption is placed the same way. f3 (marker labels) keeps growing the canvas as today, so a label near the edge still fits; the axis stays put.
5. A new finalize phase, **the cut**, runs after placement and before f4 (`fitWidths`): it drops what is wholly past the cutoff, clips what crosses it, and flags each clipped edge (D4). Rows are **not repacked** ("laid out as usual, then truncated"): lanes and regions keep their heights, so two cuts of one file line up row for row. Repacking is deferred.
6. Without `--width`, every element left of the cutoff keeps the x it has in the full render. A corpus property test checks this.

Layout insights (`layout-insights.ts`) describe the roadmap, not the view: they read the model before the cut. The one exception is `NL.W1000` (the now-line is out of range), which isn't raised when the cutoff is the reason.

### D4. What draws at the cut

Visual change: s1 shows mockups of this table and stops for the Owner's agreement before any of it is built (`AGENTS.md` "Visual changes"). The table is the recommendation going into that gate.

| Element | Wholly past the cutoff | Crossing it |
|---|---|---|
| Item bar | left out, with its pins, chips and footnote numbers | fill ends at the cutoff, open on the right (square corners, no right stroke, `data-cut="right"`); progress strip and overrun tail clipped; its caption overhangs the cut within the budget (D3 step 4), then ellipsized |
| Item bar with a break, the cutoff in a gap | left out | the last visible stretch keeps its closed, stroked gap edge (no `data-cut`) and the gap's dotted line runs from it to the cut (`trailGapToX`, the mirror of `leadGapFromX` in [`render-from.md` D9](./render-from.md)); a cut through a stretch is the open end above |
| Group, parallel | left out | body open on the right (square corners, no right stroke, `data-cut="right"`); header kept |
| Milestone, anchor | left out with its cut line, label and slack arrows | n/a (a point); one dated on the cutoff is drawn |
| Dependency arrow | left out when its source is past | clipped at the cutoff as a stub with no head (`data-layer="edge-stub"`, as paged export draws one) |
| Now-line | not drawn when today is past the cutoff | n/a |
| Wave | left out of the strip, the columns and the legend | column and strip cell clipped; no right boundary line |
| Non-working band, working-exception label | left out | clipped |
| Top and bottom timeline | ticks end at the cutoff | the last column may be partial |
| Swimlane | kept, even when empty, with its tab, owner and badge, so the lane list doesn't change between views | utilization segments clipped; no right edge of its own (the cut line marks it) |
| Include region | kept, as a lane is | right border open (square corners), by m4.20's open-at-a-cut path |
| The cut line | n/a | one dashed vertical line (`PAGE_BREAK_DASH`, `data-layer="cut"`) at the axis end, full chart height; drawn only when a cut happens |
| Footnote entry | left out when every entity it is on is left out; the others keep their numbers (gaps allowed, so two views of one file agree) | kept |

### D5. Formats

| Format | `until` |
|---|---|
| svg, png, pdf, pptx, html, `--serve` | cut |
| xlsx, msproj, mermaid | usage error: they carry the schedule, not a view, and a partial schedule would mislead whoever imports it |
| json (the AST), `nowline` | usage error |

The error names the formats it applies to, as a page flag with a format that doesn't page does ([`paged-export.md`](./paged-export.md) D1): `nowline: --until applies to svg, png, pdf, pptx and html, not xlsx.` A config file's `until:` is simply not read for those formats, so a project can set it and still export xlsx.

### D6. Validation, messages and interactions

- **A malformed date**: exit 2, `nowline: --until must be YYYY-MM-DD, a real calendar date`.
- **Before the roadmap's start** (`start:`, else the now-line date): exit 2, `nowline: --until 2026-01-01 is before the roadmap's start, 2026-03-02`. It is checked after scheduling, because the start can come from `--now`. MCP returns it as a tool error; VS Code shows it as the preview's error and falls back to the uncut preview.
- **On or after the natural end**: no cut, no message, byte-identical output. `until` never extends the axis (Defer).
- **Cuts every item** (the cutoff is on or after the start but before any item): a notice through `onNotice`, so `--strict` doesn't fail on it: `--until 2026-01-15 is before every item's start; only the axis and lanes are drawn.`
- **`--now`**: sets today, and the start when there is no `start:`. `--now -` and `--until` combine freely.
- **`--width`**: fits the visible window (D3 step 3).
- **Paging**: `planPages` and `paginate` read the narrower model as they read any model. The width fit `k` rises, so paged PDF and pptx draw larger text and hit the width-limited notice less. The corpus test checks `k(cut) >= k(full)`.

### D7. Surfaces

| Surface | Name | Notes |
|---|---|---|
| CLI | `--until <date>`, `--until -` | render and `--serve`; checked by `assertExportSettingsValid` with the format |
| Config file | `until:` (top level) | a quoted or unquoted date; `--print-config` documents it from its option spec |
| MCP | `until` on `render_roadmap` and `export_roadmap` | a string, as `now`; a drawn-only error on other formats; `get_capabilities` lists the formats that take it; the agent skill says when to use it |
| VS Code | `nowline.preview.until` | empty means unset; read by the preview and by Export... for drawn formats, as `nowline.preview.now` is; an untouched setting defers to the config file |
| GitHub Action | `until` input (`value`) | passed only when set, so an older `cli-version` never sees it |
| Browser pipeline | `until` in `renderSource`'s options | what the VS Code preview webview passes; the embed's `initialize()` doesn't offer it yet (Defer) |
| Export kernel | `RenderInputs.until?: Date` | in `STAGE_LAYOUT_KEYS` and `StageLayout`, so a stage made without it isn't reused with it |

The OSS/Pro contract ([`mcp-tool-names.md`](./mcp-tool-names.md)) allows an additive argument pre-1.0; Pro picks it up from the release.

## Defer

- **`--from`**, a left cut: hides finished work. Built in [`render-from.md`](./render-from.md) (m4.23).
- **Extending the axis to the cutoff** (a fixed window, so every roadmap in a deck ends on the same date): `until` only caps. Trigger: a request for aligned windows across files.
- **Repacking rows** after the cut. Trigger: complaints about empty rows in cut views.
- **Relative and period forms** (`+6m`, `2027-Q2`, `end-of-quarter`). Trigger: a request.
- **The embed's `initialize({ until })`**: adds bytes under `check-size.mjs` for no known user. Trigger: an embed user asks.
- **Time-axis paging**: still deferred from m4.19.

## Shape

Creates:
- `packages/layout/src/phases/cut.ts` (m1.s2): the cut phase; finalize.ts is already 1,300 lines
- `packages/layout/test/cutoff.test.ts` (m1.s2)
- `packages/renderer/test/cutoff.test.ts` (m1.s3)
- `packages/integration-tests/test/cutoff.test.ts` (m1.s6): the corpus property test
- `tests/cutoff-crossings.nowline` (m1.s6): one fixture that stresses the cut
- `.changelog/feature-m4.21-render-cutoff.txt` (m1.s6), `.changelog/feature-m4.21-cutoff-surfaces.txt` (m2.s3), `packages/vscode-extension/.changelog/feature-m4.21-cutoff-surfaces.txt` (m2.s2)
- `specs/handoffs/render-cutoff-review/` (m1.s1, m1.s6): review images, deleted in PR 1's last commit

Modifies:
- m1.s2: `packages/layout/src/{layout,types,index,layout-insights}.ts`, `packages/layout/src/phases/{date-window,measure,finalize}.ts`, `packages/layout/test/finalize-coverage.json`
- m1.s3: `packages/renderer/src/svg/{item,swimlanes,include-region,edges,page,waves,timeline}.ts`
- m1.s4: `packages/export/src/index.ts`, `packages/renderer/src/stage.ts`, `packages/export-core/src/page-plan.ts` (guess: tests only)
- m1.s5: `packages/cli/src/cli/{argv-options,args,options,help}.ts`, `packages/cli/src/commands/{render,serve}.ts`, `packages/config/src/{option-docs,index}.ts`, `packages/nowline-action/{action.yml,README.md,src/flags.ts}`, `packages/cli/man/{nowline.1,nowline.5}`, `packages/cli/man/fr/{nowline.1,nowline.5}`, `packages/cli/README.md`, `specs/cli.md`
- m1.s6: `specs/{rendering,paged-export,milestones,render-cutoff}.md`
- m2.s1: `packages/mcp/src/{server,capabilities}.ts`, `plugins/nowline/skills/roadmap/SKILL.md`, `packages/mcp/src/generated/skills.ts`, `packages/mcp/README.md`, `specs/mcp.md`
- m2.s2: `packages/browser/src/pipeline.ts`, `packages/vscode-extension/{package.json,README.md}`, `packages/vscode-extension/src/preview/{option-resolver,preview-panel}.ts`, `packages/vscode-extension/src/export/{export-options,in-process,cli-runner}.ts`, `specs/ide.md`
- m2.s3: `specs/{milestones,render-cutoff}.md`

## Execution

Recommended: personal-plan-orchestrate, Opus high. One repo, 2 PRs (PR 1 well past 400 changed lines, and `[study]` against PR 2's `[check]`), 9 steps in 3 prospective waves (2 deep, 6 exec, 1 fast), no [xdeep] (rule 2). s1 stops for the visual gate before anything is built; PR 2 stacks on PR 1 once it's built.
Runner-up: this session (Execute), Opus high, as one PR, if one review of a large `[study]` PR beats two smaller ones for you. Saves the root's overhead (about $10).
Chosen: personal-plan-orchestrate, Opus high (2026-12-16)

## PRs

| # | PR | Branch | Base | Steps | Tier, risk | State | Driver |
|---|---|---|---|---|---|---|---|
| 1 | #427 | `feature/m4.21-render-cutoff` | `main` | m1.s1-s6 | `[study]` | merged 2026-12-16 | godwit root |
| 2 | #428 | `feature/m4.21-cutoff-surfaces` | `main` (was PR 1's branch) | m2.s1-s3 | `[check]` | merged 2026-12-16 | godwit root |

PR 1 is the feature end to end on the CLI: layout, renderer, kernel, the flag, the config key and the action input (the action rides here because the flag-parity lint in `make lint` fails a new flag without an input or an exception). PR 2 adds MCP and VS Code. PR 1 is `[study]`: new geometry over every positioned entity, and a visual change.

## Decision log

- 2026-12-16, root: the `personal-plan-orchestrate` playbook isn't installed in the root's cloud session, so the root runs the plan from this spec alone, as heron did for pptx-export. Workers are in-session subagents by tier: [deep] on Opus, [exec] on Sonnet, [fast] on Haiku; the root reviews every worker's diff, runs `make pre-push` itself, and owns this spec on `run/render-cutoff`.
- 2026-12-16, m1.s2: insights are precomputed. `cut.insights` holds the uncut roadmap's insights as data (lanes, items and regions taken before `cutPlacement`, waves before `cutModel` drops them), and `collectLayoutInsights` formats them in the caller's locale, so insights come out the same, in the same order, as uncut. Chosen over carrying the dropped entities' inputs: no bookkeeping of what was dropped, and it stays right as cut handling grows.
- 2026-12-16, root: while m1.s3 waits for #425, m2.s1 and m2.s2 start on `feature/m4.21-cutoff-surfaces`, cut from PR 1's branch at `fce3a27`: they need only the kernel (s4). PR 2 merges PR 1's branch in again once s3 and s6 land.
- 2026-12-16, root: m1.s3 split in two while #425 waited for review. Part a (`0072e13`) drew the cut line, the open right ends, headless stubs and waves without a right boundary; part b, the include region's open border, waits for #425's open-at-a-cut path. s6 ran between them: none of its gate fixtures has an include region.
- 2026-12-16, root: m1.s3 part b (`f9362bc`) opened the include region's right border through #425's `openBorder`, now `open: { top, bottom, right? }`, after `main` (#425, #426) merged into PR 1 cleanly. The review folder is deleted in PR 1's last commit (`759671b`); the description links the images at `08a763f`. m2.s3 the root did itself (`c8bfb1e`, `9c7c12e`).
- 2026-12-16, m1.s3 parked: kestrel's PR 1 (m4.20 regions and footnotes) is still being built and not open, so s3 waits as planned; s4 and s5 go first on the same branch, with `main` (#420, the action's every-format change) merged in.
- 2026-12-16, m1.s1 gate: the Owner agreed to D4 ("agree with D4"), read by the root as the recommended version from the check-in: one dashed cut line at the axis end, full chart height, instead of per-entity dashed edges; crossing bars, containers and include regions open on the right with square corners; kept captions overhang the cut by up to `CAPTION_OVERHANG_BUDGET_PX` before ellipsizing. D3 step 4 and D4's table now say so. Why: per-entity edges all land on the axis end and merge into the canvas edge, a lane band's edge falls half outside the viewBox, a `border:dashed` bar already strokes `4 3`, and spilled titles of crossing bars were lost. The Owner confirmed this reading the same day ("yes, one cut line and caption overhang").

## Deviations

Found by m1.s1's design check (2026-12-16), against the code at `9d9fa9b`. They change how s2 and s3 build D3 and D4, not what the reader sees, except where the Check-in queue asks the Owner.

- **D3 step 2: placement stays on the natural window.** Capping `computeDateWindow` would make the capped end the placement scale's domain (`measure.ts:199-204`), and `forwardWithinDomain` returns null past it (`time-scale.ts:103-106`). Dated anchors and milestones past the cut would then never seed `after:` edges (`marker-band.ts:66-67`, `place.ts:125-130`), inline `after:`/`before:` dates past it would be ignored (`start-rules.ts:72-73`, `:127-129`), and an item dated after the cut could be placed before it. Caption fitting also reads the window (`place.ts:95`, `item-measure.ts:809`), which would change row packing and break steps 5 and 6. s2 instead keeps the natural window for placement, carries the cutoff on `DateWindow` for the `--width` day count (`measure.ts:167-172`) and the starting canvas only, and swaps in a capped scale at f2. The window cap D3 step 2 describes is then the final timeline's, not placement's.
- **D3 step 5: the cut is two finalize steps, not one before f4.** f1 grows the canvas to the whole placement (`finalize.ts:554`) and f3 grows it for every marker label (`finalize.ts:680-743`), and milestones (f6), waves (f9), anchors (f10), edges (f11), the now-line (f12), the wave legend (f13) and the footnote panel (f14) don't exist before f4. So cut-a runs after placement and before f1 (lanes, items, containers, regions, placement milestones, date-pinned marker entries, `maxRightX`), and cut-b after f14 (edges, anchors, milestone slack and slip, waves with their boundaries, crossings and legend, footnote entries, region markers and edges). Both join `FINALIZE_STEPS`, `SLOT_RULES` and `finalize-coverage.json`. Both live in `phases/cut.ts`.
- **D3, insights.** Callers run `collectLayoutInsights` on the returned model (`browser/src/pipeline.ts:323`, `mcp/src/diagnostics.ts:225`), which is already cut, and NL.W1000 reads `timeline.endDate`. `cut` gains `naturalEndDate`, and the insights get the pre-cut inputs they need (s2 picks: precomputed pre-cut insights on the model, or the dropped entities' inputs); NL.W1000 compares against the natural end when `cut` is set.
- **D3 step 2, the partial last column.** The label rule is in `view-preset.ts` (`:373-381`, `:643-650`), not `axis-columns.ts`. The fixed-stride tick path (`:279-297`) draws no closing tick at a mid-column end; s2 adds one only when there is a cut.
- **D3 step 6 holds for geometry, not labels.** Bars, containers, diamonds and waypoints keep their x; marker labels can flip side against the narrower canvas (`finalize.ts:823`), the now-pill can switch to flag mode, the partial tick's and wave label's x move, regions refit (`finalize.ts:807`), and `ppd` is recomputed (`time-scale.ts:54-60`). The corpus property (s6 check 3) compares entity geometry only, with a float tolerance.
- **D4, entities the table and s2's list missed:** break stretches and connectors (the last stretch's rounded right end, `item.ts:307-310`); the overrun label, chips, link tile and status dot; `inlineDatePins`; milestone `slip` when the cut falls between planned and slipped; anchor `predecessorPoints`; wave strip `superscripts` and `gapLabel`; the lane `overflowBox` tint; run and exception labels (dropped or kept whole, never clipped); region `waveCrossings`. Right-aligned decorations on a crossing host (item and container footnote runs, `before:`/`after:` glyphs) re-anchor to `min(x, cutX - pad)`, so a kept footnote entry keeps a visible number.
- **m1.s2, when there's no cut.** The cutoff is compared with the uncut axis end including f2's extension (spilled captions, a diamond on the last day), not the natural window, so a cutoff on the uncut end gives a deep-equal model. A cutoff between the window's end and f2's extension does cut. `cut.naturalEndDate` is that extended end.
- **m1.s2, edges.** f11 routes around a copy of the uncut lanes and regions, so a kept stub follows its uncut route exactly (otherwise showcase's integrate→ship changed port and leg). An edge whose source is clipped, not only dropped, is left out: a source ending past the cut counts as past.
- **m1.s2, markers by date.** Dated anchors, milestones and date-pinned markers are kept when dated on or before `until`, not by x: with hidden weekends a later day can share the cut's x. After-only milestones are kept by x ≤ `cut.x`.
- **m1.s2, the hidden-weekend end.** The capped axis ends at the next working day's start (a Friday, Saturday or Sunday cutoff ends at Monday 00:00, at Friday's end); under `show` at the calendar day after the cutoff. This is D2's last bullet, now exact.
- **m1.s2, measure.** Besides the `--width` day count, the now-pill row isn't reserved when today is past a cutoff inside the window (y only). The starting canvas, min(natural, `cut.x` + gutter), is set in `FinalizeContext`, since placement reads `naturalChartRightX` for regions and the marker estimate.
- **m1.s2, slips, overruns and chips.** A milestone slip past the cut is removed, so the milestone draws at its planned date in the overrun colour (a region milestone's label box moves back too). A container overrun starting past the cut is dropped, otherwise its caption moves left with the box. In-bar chips that would pass `cut.x` + `CAPTION_OVERHANG_BUDGET_PX` are dropped whole; an outside chip row moves with the bar's end.
- **m1.s2, shapes as built.** `PositionedRoadmap.cut` is `{ side: 'right', x, date, naturalEndDate, insights }`. `cutRight` is `true` on groups, parallels, include regions, waves and every lane of a cut model; on an item it is `CutBar { width, stretches? }`, the bar before the cut, which the renderer measures the progress strip against. `CutoffBeforeStartError { until, start }` is exported; its message is surface-neutral and each surface words its own. The finalize steps are `cutPlacement` (before f1) and `cutModel` (after the footnote panel); `placement` is final after `cutPlacement`, product slots gain `trimmedBy`, and there's a `cut` slot. `finalize-coverage.json` records the two cut steps from a second pass of every sample cut at its axis midpoint (both fire on all 94). The footnote panel is rebuilt only when an entry is left out; the "before every item" notice (D6) is s4's to work out, not layout's.
- **m1.s4, kernel.** The kernel exports the shared wording (`UNTIL_FORMATS`, `untilFormatMessage`, `describeCutoffBeforeStart`, `cutsEverythingNotice`) and re-exports `CutoffBeforeStartError`, so every surface says the same thing; called directly, the format gate throws a `TypeError` prefixed `@nowline/export:`. Kernel tests live in `packages/integration-tests/test/export-until.test.ts` (the export package has no fonts or wasm, as `export-min-text-size.test.ts` already found). The `k` check compares the width-fit scale with `split: false`.
- **m1.s5, CLI and config.** `--until -` with a non-drawn format is no error (it means unset), and a malformed explicit flag with xlsx reports the format error first. A config `until:` is validated only for drawn formats; for others even a bad value is ignored. The config key accepts a YAML date as well as a string (js-yaml parses a bare `2027-06-30` as a `Date`); `--print-config` prints it quoted. The malformed-date message is D6's wording, not `--start`'s `invalid --start "x". Expected ...` form. `--serve` checks `until` with its own `assertUntilValid('svg')`, so it doesn't start rejecting page flags; a before-start cutoff there is the browser error and stderr. The action pre-checks `until` against the format beside the page inputs. `--print-config effective` reports `until`'s source. `specs/ci.md` lists no action inputs, so it is unchanged.
- **m2.s1, MCP.** MCP had no notice channel, so `render_roadmap` and `export_roadmap` gain an optional `notices: string[]` in their structured output, plus a text block, for the cuts-everything notice; `get_capabilities` gains `untilFormats`. `packages/mcp/src/generated/skills.ts` is regenerated on `prebuild` and gitignored, so only `SKILL.md` changes. The worker left the in-chat MCP Apps preview uncut (it re-renders from its payload, which had no `until`); the root closed that (`d003dd9`): the result payload carries the resolved `until`, an arguments payload carries a date argument, and a changed `until` remounts the widget.
- **m2.s2, VS Code and the browser pipeline.** A before-start cutoff in the preview is a warning row, not an error row (the shell dims the diagram on any error row, as for width problems), worded for the setting rather than with `--until`, and the preview falls back to the uncut render. An in-process export with a before-start cutoff fails instead (a silently uncut deck is worse than an error). `renderSource` returns it as a diagnostics result, code `cutoff-before-start`. `until` reaches exports through the resolved preview options (`ResolvedRenderOptions` → `ExportSource.options`), so `export-options.ts` and `cli-runner.ts` didn't change; `buildCliArgs` (`export-targets.ts`) adds `--until` for drawn formats only. Not done: the cuts-everything notice isn't shown in the preview, and `until` isn't in the setting-versus-config disagreement toast (`disagreement-check.ts`), because YAML dates arrive as `Date` values. Both are small follow-ups if anyone asks.
- **m1.s3 part a, the cut line.** One helper, `renderCutLine`, beside `PAGE_BREAK_DASH` in `page.ts`, for the single-page and paged paths (each page draws its own segment). It runs from the tick panel's top, so it crosses the axis labels and the marker row as well as the lanes, to the last lane's bottom. Its stroke is the include region's border colour, not the lane border's, which almost vanished against the grid. It paints after bands, grid and wave marks and before edges, bars and regions, so an overhanging caption isn't struck through. A cut wave's strip cell keeps its rounded right corner where the strip panel ends. The pptx exporter needed no change: the line comes through as a dashed line, the open shapes as `custGeom`.
- **m1.s6, `k` for paged pptx.** D6's `k(cut) >= k(full)` holds for the width fit only. A narrower canvas can wrap a footnote onto another line, so a cut model can be taller (`tests/entity-links.nowline`, 451 to 469 px at its midpoint), and when the height fit governs, the page scale can fall slightly. The corpus test checks the width fit.
- **m1.s6, the corpus and the gallery.** The corpus test covers all 86 fixtures directly under `examples/` and `tests/`, about 4 s; the render manifest takes an `until` per entry (`render-pool.mjs` passes `--until`), so `tests/cutoff-crossings.nowline` builds and shows cut in the gallery.
- **m1.s6 fix, in-bar captions on a clipped bar** (`50950b7`). The new fixture showed a clipped bar's in-bar caption keeping its full-width wrap and running under the status dot, which moves to the cut. An in-bar caption is now refitted to the visible width with the fitter placement uses (line 1 keeps the dot and footnote reserve), and ellipsized when the lines the bar has don't hold it; only a spilled caption overhangs the cut, as D3 step 4 says. The meta line isn't wrapped or truncated, as uncut. The corpus test asserts line 1 clears the dot for every clipped in-bar bar, skipping bars too narrow for one letter and an ellipsis.
- **PR 1 CI, the embed's size.** PR 1's first push failed the embed bundle-size gate: 206.17 KB gzipped against 202 KB (`main` 201.42 KB). The embed doesn't offer `until` (Defer), so `bundle.mjs` gained an embed-only `stub-layout-cut` that passes the no-cut path through and throws on any cut, plus two Langium leftovers from the review doc's "Next levers" (the hydrator, vscode-jsonrpc's `ResponseError`); `check-size.mjs` asserts each stub held and `bundle-parity.test.ts` holds embed renders byte-identical. 201.15 KB after PR 1, 201.21 KB after PR 2; the 200 KB the review doc owes is still 1.15 KB away. Retrospective: `make pre-push` didn't run the gate, so it now runs `make bundle-size` when an embed-bundled package changes (`scripts/bundle-size-affected.sh`, `EMBED_PACKAGES` in the Makefile).
- **#428 CI, a slow test.** `export-until.test.ts` "cuts every drawn format" (from m1.s4, merged in #427) made twelve renders in one test and timed out on macOS at 5.18 s against Vitest's 5 s default. #428 splits it into one test per format (`2211bcc`), assertions unchanged.
- **s3, edge stubs.** The stub path isn't in `edges.ts` or keyed on x: it is `page.ts` `pageEdge`/`clipPrefix`/`crossAt` (`:487-560`), clipping on y, and `renderEdge` always draws a head (`edges.ts:36-61`). s2 clips the waypoints and adds `head: 'none'` (`types.ts:1154`); s3 makes `renderEdge` skip the head in both the single-page and paged paths.

## Check-in queue

None open.

## Steps

### ✅ m1 - Cut a render at a date on the CLI

`nowline <file> --until <date>` (or the config's `until:`) draws svg, png, pdf, pptx and html cut at the date, in CLI, `--serve` and the action.

#### ✅ s1 - [deep] Design check and the visual gate

Read the D3 and D4 code paths (`date-window.ts`, `measure.ts`, `finalize.ts` f2 to f4, `paginate.ts` and `renderer/src/svg/page.ts` for the page-break drawing to reuse) and confirm D3 and D4 hold, recording any change in Deviations. Then the gate, as `AGENTS.md` "Visual changes" says: render three fixtures on `main` and pair each with an `After (mockup)` (a hand-edited SVG or a throwaway hack, reverted after), one cut each through bars, groups, arrows, waves and a footnote: `examples/showcase.nowline`, `tests/waves-parallel-group.nowline`, and a fixture with dependency arrows and footnotes (`tests/container-footnotes.nowline` or similar). Each pair goes in one PNG via `montage`, laid out by the iPhone Duo score, committed under `specs/handoffs/render-cutoff-review/`, with its `.nowline` excerpt. **Stop for the Owner's agreement**: the root parks s2 to s6 and checks in with the images. Checkpoint: D4's table as agreed is the shape s2 and s3 build.

#### ✅ s2 - [deep] Layout: the cap and the cut

`LayoutOptions.until?: Date` (`packages/layout/src/layout.ts`); the window cap in `computeDateWindow`; f2 capped at the cutoff with caption truncation; the cut phase as a new `packages/layout/src/phases/cut.ts`, called from `finalize.ts` before f4, over every entity in D4's table (the explorer's list: items, groups, parallels, swimlanes, anchors, milestones, edges, footnote entries, include regions and their own markers and edges, waves and their strip, boundaries, crossings and legend, non-working runs, working exceptions, ticks, now-line, pins, utilization segments); `PositionedRoadmap.cut` and the `cutRight` flags in `types.ts`, set only when a cut happens; insights read before the cut, `NL.W1000` suppressed for a cutoff (`layout-insights.ts`); the before-start check as a typed layout error the kernel maps. Checks: `packages/layout/test/cutoff.test.ts` with one case per D4 row, the window cap under `weeks` and `months` scales and `calendar:business`, `length:` past the cutoff, today past the cutoff, `--width` fitting the visible window, a cutoff on or after the natural end giving a deep-equal model, and the before-start error; `finalize-coverage.json` updated for the new phase.

#### ✅ s3 - [exec] Renderer: the cut edges

Waits for m4.20's PR 1 (kestrel) to merge, then merges `main` in first, so the region border's open-at-a-cut path exists to reuse; s1 and s2 don't wait. If kestrel's PR 1 hasn't merged when s2 is done, the root parks s3 and logs it. Draw each `cutRight` flag: the dashed right edge of a bar, a container body, a lane band and an include region, with one shared helper beside `PAGE_BREAK_DASH` (`renderer/src/svg/{item,swimlanes,include-region,page}.ts`); edge stubs through `edges.ts`'s existing stub path, keyed on x; `data-cut` attributes for tests. With no `cut` on the model the output is byte-identical. Checks: `packages/renderer/test/cutoff.test.ts` (one assertion per drawn edge kind, and no-cut identity on a few fixtures); `pptx` translation of the dashed edges checked as paged export's are.

#### ✅ s4 - [exec] Kernel: the input and the format gate

`RenderInputs.until` (`packages/export/src/index.ts`), its key in `STAGE_LAYOUT_KEYS` and `StageLayout` (`renderer/src/stage.ts`); the drawn-formats gate; the before-start error and the cuts-everything notice through `onNotice`; paged export reading the cut model unchanged. Checks: kernel tests for each format (cut for drawn ones, the error for the others), a stage made without `until` not reused with it, and `planPages` on a cut model giving `k` at least the full model's.

#### ✅ s5 - [exec] CLI, config file and action

`--until` in `argv-options.ts`, `args.ts` and `options.ts` (a `CLI_OPTION_SPECS` entry with `rcKey: 'until'` and the `-` sentinel; `FLAG_NAMES`); the format check in `assertExportSettingsValid`; `render.ts` and `serve.ts` passing it; the config key's docs entry so `--print-config` lists it (`packages/config/src/option-docs.ts`); `help.ts`; the action's `until` input (`flags.ts`, `action.yml`, `README.md`). Docs: `specs/cli.md`, `specs/ci.md` if it lists inputs, `packages/cli/man/nowline.1` and `nowline.5` with `fr/` carried over and restamped (`translation-parity.test.ts`), `packages/cli/README.md`. Checks: CLI tests for parsing, `-`, the config key, flag over config, every error message above, the format gate, and `--serve`; `packages/nowline-action/test/flags.test.ts`; `make lint` (flag parity, man lint).

#### ✅ s6 - [exec] Corpus test, specs, changelog and the after images

`packages/integration-tests/test/cutoff.test.ts` over every `examples/` and `tests/` fixture: (1) `until` on the natural end date is byte-identical to no `until`; (2) at the window's midpoint no drawn x passes the canvas, nothing past the cutoff is drawn, and every item starting on or before it is; (3) without `--width`, every kept element left of the cutoff has its full-render x; (4) paged pptx `k(cut) >= k(full)`. A new fixture `tests/cutoff-crossings.nowline` stressing the cut (bars, a group and a parallel across it, an arrow to an item past it, a wave across it, a footnote only on a dropped item, a milestone on the cutoff date). Specs: `rendering.md` gets a "Stopping at a date" section (D3 to D5), `paged-export.md` a line under D6 on the interaction, `milestones.md` an m4.21 entry, this spec's Status. `.changelog/feature-m4.21-render-cutoff.txt` (`added`). Before and after from the real build for s1's fixtures and every other diagram whose render changed (none expected without `until`), embedded in the PR description by commit SHA; the review folder is deleted in the PR's last commit.

### ✅ m2 - Every surface

MCP and VS Code take `until` in the same shape as the CLI.

#### ✅ s1 - [exec] MCP

`until` on `render_roadmap` and `export_roadmap` (`packages/mcp/src/server.ts`), passed to the kernel; the drawn-only error; `get_capabilities` (`capabilities.ts`); the agent skill (`plugins/nowline/skills/roadmap/SKILL.md`, regenerated `packages/mcp/src/generated/skills.ts`); `specs/mcp.md`, `packages/mcp/README.md`. Checks: MCP tests for both tools, the error, and config `until:` read from `--root`.

#### ✅ s2 - [exec] VS Code and the browser pipeline

`until` in `@nowline/browser`'s `renderSource` options; `nowline.preview.until` in `packages/vscode-extension/package.json`, `option-resolver.ts`, the preview payload and the export path (`export-options.ts`, `in-process.ts`, `cli-runner.ts`), drawn formats only, an untouched setting deferring to the config file; the before-start error shown as the preview's error with the uncut preview. Docs: `specs/ide.md`, `packages/vscode-extension/README.md`, `packages/vscode-extension/.changelog/feature-m4.21-cutoff-surfaces.txt`. Checks: option-resolver and export-args tests.

#### ✅ s3 - [fast] Changelog and milestone

`.changelog/feature-m4.21-cutoff-surfaces.txt` (`added`, MCP); `milestones.md` m4.21 marked implemented; this spec's Status.

## Open questions

- **Q1. The flag's name and whether the date is drawn.** (a) `--until`, inclusive (Recommended): reads as half of a future `--from`/`--until`, doesn't pair with msproj's `--start`, and keeps a milestone dated on the cutoff. (b) `--through`, inclusive: unambiguous, but odd outside US English. (c) `--end`, inclusive: reads as `--start`'s pair, so people expect it to change msproj. (d) `--until`, exclusive: clean at period starts (`--until 2027-07-01` ends on Q3's first day), but drops a milestone dated on the cutoff to the edge.
  Answered: (a), 2026-12-16.
