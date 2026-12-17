# Start a render at a date, and split one into pieces

Status: check-in, 2026-12-17 03:25 UTC. All four planned PRs merged (#431, #432, #433, #434); every child archived. Next: the rest of the walk (C7 open), then the C5/C6/C14 follow-up if C9 allows, and the closing PR. Owner: needed, 8 items to walk.
Run branch: `run/render-from`
Root: session_01U87if8qAneQMTWLkYUWcKX https://claude.ai/code/session_01U87if8qAneQMTWLkYUWcKX
Handle: curlew
Budget: about $110 for the run (API-equivalent), raised from $85 by the Owner at the check-in (C9). Spent ~$93 as of 2026-12-17 03:25 UTC: root $21.9, drivers $43.9 (PR 1), $6.1 (PR 2), $9.0 (PR 3), $11.7 (PR 4), all final, by the harness or `token_tally.py`.

Milestone **m4.23** in [`milestones.md`](./milestones.md). Depends on m4.21 ([`render-cutoff.md`](./render-cutoff.md), run `godwit`): `--from` is the left half of the cut `--until` made, and reuses its cut phase, its cut line, its open-edge drawing and every surface it threaded `until` through. Both m4.21 PRs are on `main` (lolay/nowline#427, lolay/nowline#428).

## Goal

A drawn render can start at a date. `nowline roadmap.nowline --from 2027-07-01 -o h2.svg` schedules and lays out the whole roadmap as usual, then draws only what falls on or after July 1: the axis starts there behind one dashed cut line, the canvas narrows, a bar that started earlier begins at the date with a square, open left end, and anything that finished earlier is left out. With `--until` beside it, a render is a window, so a wide roadmap prints in pieces the author chooses:

```
nowline roadmap.nowline --until 2027-04-30                   -o part1.pdf
nowline roadmap.nowline --from 2027-05-01 --until 2027-08-31 -o part2.pdf
nowline roadmap.nowline --from 2027-09-01                    -o part3.pdf
```

The pieces agree on every date and every row, because the full schedule and the full row packing run before anything is cut. The `.nowline` file never changes (principles.md: the file is the product, this is a view of it). Breaks are explicit: the author knows where a wide roadmap should split, so nothing here pages the time axis automatically.

Then `--split` puts the pieces in one file: `nowline roadmap.nowline --split 2027-05-01,2027-09-01 -o roadmap.pdf` writes the same three pieces as one PDF (or one deck), each piece on its own pages at one shared scale. A split date is the first day of a new piece, so `--split 2027-05-01` is `--until 2027-04-30` and `--from 2027-05-01` in one command. `--from` and `--until` still bound the whole set: `--from 2027-02-01 --split 2027-05-01 --until 2027-10-31` is two pieces, February to April and May to October.

It reaches every surface in the shape `until` has (a CLI flag, a config key, MCP arguments, a VS Code setting, an action input, the browser pipeline), and two places get it live: the preview toolbar that VS Code and the MCP in-chat app share gains From and Until rows that re-render as they change, and the embed takes both bounds in `initialize()`, `render()` and per-diagram attributes. The drawn formats (svg, png, pdf, pptx, html) honour `from` and `until`; xlsx, msproj, mermaid, json and `nowline` refuse them. `split` makes one file of several pieces, so it is for the formats that hold pages, pdf and pptx, on the CLI, config, the action, MCP `export_roadmap` and VS Code's Export....

Every merge is the Owner's (`AGENTS.md`).

## End state

Known: partial
Where this goes: a drawn view is bounded on both sides of the time axis by dates the reader picks, and split into pieces at dates the reader picks, in one file (this plan builds both). Later, optionally: a common head-band height across a split's pieces, automatic split dates (one piece per quarter), and pieces as separate files for the single-page formats.
Reuse goals: the cut is one finalize phase that cuts either side or both. The kernel's paged path takes a list of windows and plans them with one shared scale, so `split` is a list of length three instead of one, and automatic split dates would only compute the list. The surfaces treat `from` and `until` as one window.
Built for it now (under ~10% extra): `PositionedCut` becomes a two-sided window (D5), not a second `cut` field. The kernel's paged path (`planPagedExport` and the pdf and pptx branches of `exportRoadmap`) takes `windows: Window[]`, staging and planning each and concatenating their pages under one scale (D11); `from` and `until` pass a list of one; m4's `split` passes the pieces. The format gate and messages take the option name, so `from` and `until` share one list of drawn formats.
Deferred, with trigger: see [Defer](#defer).

## Shape of the change

| Surface | Before | After |
|---|---|---|
| CLI | `--until <YYYY-MM-DD>` caps the axis's end | also `--from <YYYY-MM-DD>` moves its start; `--from -` clears a config value |
| Config file | top-level `until:` | also top-level `from:` (drawn formats only) |
| MCP | `render_roadmap`, `export_roadmap` take `until` | both also take `from`; `get_capabilities` adds `fromFormats` |
| VS Code | `nowline.preview.until` | also `nowline.preview.from`; the preview's More menu edits both live |
| MCP in-chat app | renders the tool's arguments | its More menu edits From and Until live |
| Embed | neither bound (the cut is stubbed out of the bundle) | `from` and `until` in `initialize()` and `render()`, `data-from` and `data-until` per diagram |
| Action | `until` input | also `from` and `split` |
| Split (CLI, config, MCP `export_roadmap`, VS Code Export...) | none | `--split <date>[,<date>...]`, `split:`, `split`, `nowline.export.split`: pdf and pptx only |
| Browser pipeline | `until` in `renderSource`'s options | also `from` |
| Layout | `LayoutOptions.until`; model `cut?: { side: 'right', x, date, ... }`; `cutRight` flags | also `LayoutOptions.from`; `cut` becomes a window (D5); `cutLeft` flags beside `cutRight` |
| Export kernel | `RenderInputs.until`; the paged path plans one stage | also `RenderInputs.from` and `RenderInputs.split`; the paged path plans a list of windows under one scale |

With `from` unset, or on or before the axis's natural start, every render stays byte-identical. That is the run's main invariant, and the corpus test checks it beside `until`'s.

## Design

### D1. A render option, not DSL

`from` changes what is drawn, never what is scheduled, for the reasons `until` is one (render-cutoff.md D1): views of one file must agree on every date. Specs call `from` "the start bound", the pair "the window"; "the cutoff" stays `until`'s.

### D2. Not `start`: three different starts

The repo already has two things called start, and `--from` must not be read as either:

| Name | What it sets | Effect of `--from` on it |
|---|---|---|
| `roadmap ... start:YYYY-MM-DD` (DSL) | the schedule's day zero: relative dates count from it, anchors and dated milestones fall on or after it (dsl.md "Roadmap `start:`") | none. The schedule runs from `start:` as always; `--from` only hides what lies before its date. A `--from` on or before `start:` is no cut at all (D8). |
| `--start <YYYY-MM-DD>` (CLI, action `start`) | MS Project's project start date, msproj output only | none: msproj refuses `--from` (D7), so the two never apply to one output. `--start` with a drawn format stays ignored, as today. |
| `--from <YYYY-MM-DD>` (new) | the first day a drawn render shows | n/a |

Consequences the run keeps:

- The flag is `--from`, never `--start-*` or `--begin`: it pairs with `--until` in plain English and can't be mistaken for msproj's `--start`.
- `--help`, the man pages, `--print-config`, the action README and the preview menu say "first day drawn" for `--from` and "MS Project start date" for `--start`, so a reader scanning flags can't swap them. The config key is `from:`, top level, beside `until:`; there is no config `start:` (it's flag-only) to collide with.
- The DSL keeps sole ownership of the schedule's start. Moving the schedule (render a plan as if it began later) is a different feature and out of scope.

### D3. The date

`--from <YYYY-MM-DD>`, **inclusive**: the first day drawn; the axis starts where that day starts. Inclusive on both bounds makes adjacent views meet at a period boundary with no arithmetic: `--until 2027-06-30` and `--from 2027-07-01` share no day and skip none, and a milestone dated on either bound is drawn in that view.

- A real calendar day, the check `--until` and `--start` use (`isRealIsoDate`). No instants, no relative forms (Defer). `-` means unset.
- Under `calendar:business` with non-working days hidden, a weekend `--from` starts the axis at the next working day. Under `non-working:show` the weekend draws.
- `--from` equal to `--until` draws one day.

### D4. Schedule first, cut second

The order `until` uses (render-cutoff.md D3), with the left bound added:

1. `scheduleRoadmap` is unchanged.
2. `computeDateWindow` keeps the natural window; `resolveDateWindow` resolves the start bound beside the cutoff: the visible window starts at `from` (moved on to the next working day when hidden) and runs to `until + 1` or the natural end.
3. `measureRoadmap` fits `--width` to the visible window, both bounds counted.
4. Placement and rows run on the full roadmap. Rows are **not repacked**, so the pieces in Goal line up row for row.
5. The cut phase (`phases/cut.ts`) drops what lies wholly before the start bound, clips what crosses it, and flags each clipped left edge, in the same two parts as the right cut (part a on the placement, part b after the footnote panel), in one pass with the right cut when both are set.
6. Without `--width`, every kept element has its full-render x shifted left by one constant, `x(from) - originX`. A corpus property test checks this.

**How the shift is made (s1 decides, s2 builds):**

- (a) **Place on a shifted scale (Recommended).** The time scale's origin moves to `from`: `scale.forward(from) = originX`, and every earlier date maps left of the origin. Placement, row packing and caption spills depend only on x differences, so they come out as the full render's translated, and every later finalize step (ticks, waves, edges, now-line, markers) reads the same scale unchanged. The cut then works at `originX`, the mirror of the right cut at the axis end. Risk: a place in placement that clamps to the chart's origin or reads an absolute x. s1 lists every such place and proves (a) holds or records a deviation.
- (b) **Place on the natural scale, translate after.** Needs a translate-x walker over every positioned type (the model has only y walkers, `translate*Y` in f7); a field added later and missed draws in the wrong place with no test failing. Runner-up, if (a) fails s1.

Layout insights read the model before the cut, as under `until`. `NL.W1000` (the now-line is out of range) is not raised when the start bound is why today isn't drawn.

### D5. The model

`PositionedRoadmap.cut` holds one side today: `{ side: 'right', x, date, naturalEndDate, insights... }`. With both bounds on one render it becomes a window:

```ts
interface PositionedCut {
    /** The right bound, when `until` cut the view: where the axis ends. */
    right?: { x: number; date: Date; naturalEndDate: Date };
    /** The left bound, when `from` cut the view: where the axis starts (originX). */
    left?: { x: number; date: Date; naturalStartDate: Date };
    /** The uncut roadmap's insights, once for both sides. */
    insights: ...;
}
```

The positioned model isn't a published contract (the AST JSON is; architecture.md); its readers are the renderer, the exporters and the kernel in this repo, and pre-1.0 the change lands in one PR across them. Entities gain `cutLeft` beside `cutRight`: an item's keeps the bar as it was before the left clip, as `CutBar` does on the right, so the renderer draws the progress strip measured from the bar's true start.

### D6. What draws at the start bound

Visual change, mocked in [the review mockups](https://github.com/lolay/nowline/tree/83f586ace3dd213e1c7103f7e9c3c5130a0150e3/specs/handoffs/render-from-review) (s1 makes them from the real build once the shift is chosen; the Owner's agreement on these mockups is the gate, `AGENTS.md` "Visual changes"). It mirrors render-cutoff.md D4 and rendering.md "Stopping at a date".

| Element | Wholly before the start bound | Crossing it |
|---|---|---|
| The axis | starts at the start bound; a partial first column keeps its label, centred in what is left, when it fits, and drops it otherwise | n/a |
| The cut line | one dashed vertical line, the right cut line's stroke (`PAGE_BREAK_DASH`, `data-layer="cut"`, `data-cut="left"`), at the axis start, drawn only when a left cut happens. It spans exactly what the right cut line spans (the grid's extent, from the top of the timeline to the chart's foot), so with both bounds set the two lines start and end at the same y; the renderer draws both from one helper so they can't drift | n/a |
| Item bar | left out, with its pins, chips and footnote numbers | cut straight through: square left corners and no left stroke, its top and bottom strokes running to the cut line (`data-cut="left"`); the progress strip is measured from the bar's true start, so a bar 70% done whose first weeks are hidden shows the rest; the caption, link icon and `after:` glyph move to the visible part, refitted to its width as a right-clipped bar's in-bar caption is; a visible part too narrow for the caption spills it right of the bar, as a short bar's does (Q1) |
| Group, parallel | left out with everything in it | body open on the left (its header bracket loses its left hook); the title moves to start at the cut, so the reader sees whose body it is |
| Milestone, anchor | left out with its cut line, label and slack arrows | n/a (a point); one dated on the start bound is drawn |
| Dependency arrow | left out when its target is before the bound | one from before the bound to a target after it enters at the cut with its head, on the route it takes uncut, as a paged export draws an arrow on its target's page |
| Now-line | not drawn (and its pill row not reserved) when today is before the bound | n/a |
| Wave | left out of the strip, the columns and the legend | column and strip cell clipped, no left boundary line; the strip label centres in the visible part |
| Non-working band, working-exception label | left out | clipped |
| Swimlane | kept, even when empty, with its tab, owner and badge, which stay left of the axis | utilization segments clipped |
| Include region | kept, as a lane is | left border open, its label tab moved to the cut |
| Footnote entry | left out when every entity it is on is left out; the others keep their numbers | kept |

An entity crossing both bounds is cut on both sides: a bar spanning the window is square and open at both ends (`data-cut="both"`).

**A sliver at either cut (Q1, both sides).** When the visible part of a cut bar is narrower than its caption needs (the width below which placement spills a whole bar's caption), the caption leaves the bar the way a short bar's does: on a left cut it spills right of the bar; on a right cut it spills past the cut line into the 160 px overhang (`CAPTION_OVERHANG_BUDGET_PX`), ellipsized only past that. This changes `--until`'s drawing of such bars (today "B… t…"), so it is part of PR 1's visual change and its before and after.

### D7. Formats

The same as `until` (render-cutoff.md D5), from one list: svg, png, pdf, pptx, html and `--serve` draw the window; xlsx, msproj, mermaid, json and `nowline` refuse `--from` with `nowline: --from applies to svg, png, pdf, pptx and html, not xlsx.` A config file's `from:` is not read for those formats. `UNTIL_FORMATS` becomes the shared `WINDOW_FORMATS` (the old name kept as an alias while its readers move), and the message helper takes the option name.

### D8. Validation, messages and interactions

- **A malformed date**: exit 2, `nowline: --from must be YYYY-MM-DD, a real calendar date`.
- **On or before the axis's natural start** (`start:`, else the now-line date): no cut, no message, byte-identical. `--from` never extends the axis left (Defer).
- **After the axis's natural end**: exit 2, `nowline: --from 2028-03-01 is after the roadmap's end, 2027-12-31`. Checked after scheduling and f2's extension, as a typed layout error the kernel maps, like `CutoffBeforeStartError`.
- **After `--until`**: exit 2, `nowline: --from 2027-07-01 is after --until 2027-06-30`. Checked where both are known (the CLI's option resolution, the kernel for MCP, VS Code and the embed), before layout; the message names the config file when a value came from it.
- **Leaves out every item** (every item ends before the bound, but a marker or the now-line keeps the axis long enough): a notice through `onNotice`, so `--strict` doesn't fail on it: `--from 2027-11-01 is after every item's end; only the axis and lanes are drawn.`
- **`--now`**: sets today. A today before `--from` draws no now-line. Without `start:`, `--now` is also the schedule's start, so a `--from` before it is no cut.
- **`--width`**: fits the visible window (D4 step 3).
- **Paging**: `planPages` and `paginate` read the narrower model, so the width fit `k` rises; the corpus test checks `k(window) >= k(full)`.
- **In a live surface** (D10), an error is the preview's error over the last good render, and the bad field is marked, so typing a date never blanks the diagram.

### D9. Surfaces

| Surface | Name | Notes |
|---|---|---|
| CLI | `--from <date>`, `--from -` | render and `--serve`; `CLI_OPTION_SPECS` entry with `rcKey: 'from'`; `FLAG_NAMES`; checked by `assertExportSettingsValid` with the format |
| Config file | `from:` (top level) | `--print-config` documents it beside `until:` |
| MCP | `from` on `render_roadmap` and `export_roadmap` | a string, as `until`; the drawn-only error; `get_capabilities` adds `fromFormats` (additive; `untilFormats` stays); the agent skill shows the three-piece example |
| VS Code | `nowline.preview.from` | empty means unset; preview and Export... for drawn formats; an untouched setting defers to the config file; edited live in the preview (D10) |
| GitHub Action | `from` input | passed only when set, so an older `cli-version` never sees it; flag-parity lint |
| Browser pipeline | `from` in `renderSource`'s options | what the preview shell and the embed pass |
| Embed | `initialize({ from, until })`, `render(source, { from, until })`, `data-from` and `data-until` on a diagram's element | a diagram's attributes win over `initialize()`; changing an attribute re-renders that diagram (D10); the cut leaves its bundle stub, measured against `check-size.mjs` |
| Export kernel | `RenderInputs.from?: Date` | in `STAGE_LAYOUT_KEYS` and `StageLayout`; the paged path takes `windows` (D11) |

The OSS/Pro contract ([`mcp-tool-names.md`](./mcp-tool-names.md)) allows an additive argument pre-1.0.

### D10. Live window controls

The preview shell (`@nowline/preview-shell`) is the toolbar VS Code's preview and the MCP in-chat app share. Its More menu gains two rows under Now, in the shape Now has ([`5-ui-mock.png`](https://github.com/lolay/nowline/tree/83f586ace3dd213e1c7103f7e9c3c5130a0150e3/specs/handoffs/render-from-review/5-ui-mock.png)):

```
Now:    Today ▾
From:   Feb 16, 2026 ▾
Until:  Mar 15, 2026 ▾
```

- Each opens the calendar Now's picker uses, with a Clear action; unset reads "Start" and "End". Choosing a date re-renders at once, through the same override path as Now and Non-working days (`ViewOptionsOverrides`, `mountPreview`), with no file edit.
- The baseline comes from the surface's own settings (`nowline.preview.from` and `until`, the MCP tool's arguments, the config file), shown as the row's value until the reader overrides it; Reset returns to it, as for Now.
- An invalid window (From after Until, From past the end, Until before the start) shows D8's message as the preview's error over the last good render and leaves the bad row marked.
- Export... from the preview uses the window on screen, so what you see is what you export.
- VS Code: the override is the panel's, like Now's; it doesn't write the setting.
- MCP in-chat app: the override re-renders in the app; the model's next tool call is unaffected.
- Embed: no toolbar (the embed draws no chrome); live means the host page sets `data-from` or `data-until` on a diagram's element, or calls `render()` again, and the diagram re-renders. A `MutationObserver` on those two attributes is the whole mechanism.

### D11. Several windows, one file (the seam)

Built in m1, used by one window until m4's `split` passes several. The kernel's pdf and pptx branches take `windows: Window[]` (default: the one window from `from` and `until`). Each window is staged and laid out; `planPagedExport` plans them together with **one** scale, the smallest any window needs, so a week is the same width on every page of the file and text never shrinks below the floor; their pages concatenate in window order into one `exportPdf` or `exportPptx` call, which already take a list of page SVGs. A one-window list gives today's output byte for byte.

### D12. `split`

`--split <date>[,<date>...]`: each date is the first day of a new piece, inclusive, the convention `from` uses. With dates s1 < s2 < ... < sN, the pieces are `[from, s1 - 1]`, `[s1, s2 - 1]`, ..., `[sN, until]`, where an unset `from` or `until` is the axis's natural start or end. Each piece is laid out as that `from` and `until` would lay it out (D4 to D6), and D11 puts them in one file.

- **Formats.** pdf and pptx: each piece starts a new page or slide, and a tall piece still pages between lanes within itself. The single-page formats refuse it (`nowline: --split applies to pdf and pptx, not svg.`), as do the schedule formats; writing pieces as numbered files is deferred. A config file's `split:` is not read for other formats, so a project can set it and still render svg.
- **One scale.** Every piece uses one pixels-per-day, the one the longest piece needs to fit `--width` (or the natural one without it), and one page scale (D11), so a week is the same width on every page and the pieces butt together if laid side by side. Each piece's canvas is as wide as its own window.
- **Head bands are per piece.** Each piece's header holds what falls in its window (its markers, waves, now-pill), so heights can differ between pieces. A common head-band height across pieces is an opt-in for later (Defer), not the default.

**Validation** (all exit 2, checked before layout except where noted):

- A malformed date: `nowline: --split must be dates YYYY-MM-DD, comma-separated`.
- **Order.** The dates must be strictly ascending: `nowline: --split dates must be ascending with no repeats; 2027-05-01 follows 2027-09-01`. See "Must the splits be consecutive" below.
- **`from` before the earliest split**: `nowline: --from 2027-05-01 must be before the first --split date, 2027-05-01`. Equal would leave the first piece empty.
- **`until` on or after the latest split**: `nowline: --until 2027-08-31 must be on or after the last --split date, 2027-09-01`. Equal is allowed: the last piece is that one day, as `--from` equal to `--until` draws one day (D3). Before it would leave the last piece empty. This is the same rule as the one before, counted in days: every piece has at least one.
- **Inside the axis** (after scheduling): a split on or before the natural start, or after the natural end, would leave an empty piece: `nowline: --split 2028-01-04 is after the roadmap's end, 2027-12-31`.
- **A piece with no items** (only markers, or empty lanes): a notice, not an error, like `from`'s: `--split piece 2027-05-01 to 2027-08-31 has no items; only the axis and lanes are drawn.`

**Must the splits be consecutive?** Three readings, and the answer for each:

- *In order*: yes, required. The list is read left to right as the pieces' boundaries, and a list out of order is almost always a typo (a 2026 for a 2027). Sorting it silently would hide that; refusing names the date. Repeats are refused too: a repeat makes an empty piece.
- *Contiguous, no gaps or overlaps between pieces*: yes, by construction. Boundaries can only describe pieces that meet, each ending the day before the next begins, which is the point: together the pieces are the whole window, every item drawn in exactly the pieces its dates touch. Skipping a range (Q1 and Q3 but not Q2) or overlapping pieces (each repeating the last week of the one before, for context) would need explicit ranges, not split dates. Deferred, with its trigger.
- *Evenly spaced*: no. Uneven pieces are the reason to choose dates by hand; the pieces' pages differ in width, at one scale.

| Surface | Name | Notes |
|---|---|---|
| CLI | `--split <date>[,<date>...]`, `--split -` | `-` clears a config value; pdf and pptx |
| Config file | `split:` | a YAML list of dates or one comma-separated string |
| GitHub Action | `split` input | a comma-separated string, passed only when set |
| MCP | `split` on `export_roadmap` | an array of date strings; `render_roadmap` returns one svg, so it doesn't take it |
| VS Code | `nowline.export.split` | read by Export... for PDF and PowerPoint; the live preview shows one window and doesn't take it (Defer) |
| Export kernel | `RenderInputs.split?: Date[]` | turned into D11's windows with `from` and `until`, validated there for MCP and VS Code |

## Defer

- **A common head-band height across a split's pieces**, as an opt-in (a flag or config key, off by default): pieces then line up at the chart top when laid side by side. Per-piece heights are the default and simpler; it isn't clear the option is wanted. Recorded in `milestones.md` "Rendering candidates (unscheduled)". Trigger: a request from someone laying pieces side by side.
- **Gapped or overlapping pieces**: explicit ranges (`--pieces 2027-01-01..2027-03-31,2027-07-01..2027-09-30`) for skipping a range or repeating context. Trigger: a request.
- **Split pieces as numbered files** for svg, png and html (`roadmap-1.svg`, `roadmap-2.svg`). Trigger: a request.
- **Split in the live preview** (a piece selector beside From and Until). Trigger: a request.
- **Extending the axis left of the roadmap's start** (aligned windows across files): `from` only trims. Trigger: a request for aligned windows.
- **Automatic split dates** (one piece per quarter, or as many as the page needs): computes the `split` list. Trigger: a request to split automatically.
- **Repacking rows** after a cut. Trigger as render-cutoff.md's. The Owner expects it may come "at some point, but not this time" (C5, D12).
- **The embed's window** (`from` and `until` in `initialize()`, `render()` and `data-from`/`data-until`, m2.s3): taking the cut out of the bundle's stub list costs about 6 KB gzipped against about 2 KB of headroom (D5). Trigger: an embed user who can't work around it with a smaller roadmap; then raise the budget or load the cut as a lazy chunk.
- **Content-sized pages for split pieces** (`--split` with `--page-size content`, each piece on a page sized to it): refused today (D13, C13). Trigger: a request from someone who exports content-sized pages.
- **Relative and period forms** (`2027-Q3`, `-3m`). Trigger: a request; the preview's picker would then grow quarter presets.

## Shape

Creates:
- `packages/layout/test/start-bound.test.ts` (m1.s2): one case per D6 row, both bounds together, the shift invariant
- `packages/renderer/test/start-bound.test.ts` (m1.s3)
- `packages/integration-tests/test/export-from.test.ts` (m1.s4): formats, errors, the windows seam
- `packages/cli/test/integration/cli.from.test.ts` (m1.s5)
- `tests/start-bound-crossings.nowline` (m1.s6): one fixture that stresses the left cut
- `packages/mcp/test/render-from.test.ts` (m2.s1)
- `packages/vscode-extension/test/from.test.ts` (m2.s2)
- `packages/embed/test/window.test.ts` (m2.s3)
- `packages/preview-shell/test/window-controls.test.ts` (m3.s1)
- `packages/integration-tests/test/export-split.test.ts` (m4.s1)
- `packages/cli/test/integration/cli.split.test.ts` (m4.s2)
- `.changelog/feature-m4.23-split.txt` (m4.s4), `packages/vscode-extension/.changelog/feature-m4.23-split.txt` (m4.s3)
- `.changelog/feature-m4.23-render-from.txt` (m1.s6), `.changelog/feature-m4.23-from-surfaces.txt` (m2.s4), `packages/vscode-extension/.changelog/feature-m4.23-from-surfaces.txt` (m2.s2), `packages/vscode-extension/.changelog/feature-m4.23-window-controls.txt` (m3.s2)
- `specs/handoffs/render-from-review/` (s1, s6, m3.s1): review images, deleted in each PR's last commit

Modifies:
- m1.s2: `packages/layout/src/{layout,types,index,layout-insights,axis-columns}.ts`, `packages/layout/src/phases/{date-window,measure,finalize,cut}.ts`, `packages/layout/test/{cutoff,finalize-coverage}.test.ts`, `packages/layout/test/finalize-coverage.json`
- m1.s3: `packages/renderer/src/svg/{item,swimlanes,include-region,edges,page,waves,timeline,render,primitives}.ts`, `packages/renderer/test/cutoff.test.ts`
- m1.s4: `packages/export/src/index.ts`, `packages/renderer/src/stage.ts`, `packages/renderer/test/stage.test.ts`
- m1.s5: `packages/cli/src/cli/{argv-options,args,options,help}.ts`, `packages/cli/src/commands/{render,serve,config}.ts`, `packages/config/src/{option-docs,export-options,load-config,index}.ts`, `packages/nowline-action/{action.yml,README.md}`, `packages/nowline-action/src/{flags,inputs}.ts`, `packages/nowline-action/test/flags.test.ts`, `packages/cli/man/{nowline.1,nowline.5}`, `packages/cli/man/fr/{nowline.1,nowline.5}`, `packages/cli/README.md`, `packages/cli/test/cli/options.test.ts`, `packages/config/test/{export-options,option-docs}.test.ts`, `specs/cli.md`
- m1.s6: `packages/integration-tests/test/cutoff.test.ts`, `specs/{rendering,render-cutoff,milestones,render-from}.md` (milestones also gets the deferred common head-band height under "Rendering candidates (unscheduled)")
- m2.s1: `packages/mcp/src/{server,capabilities,schemas,options}.ts`, `plugins/nowline/skills/roadmap/SKILL.md`, `packages/mcp/src/generated/skills.ts`, `packages/mcp/README.md`, `packages/mcp/test/mcp.smoke.test.ts`, `specs/mcp.md`
- m2.s2: `packages/browser/src/pipeline.ts`, `packages/browser/test/pipeline.test.ts`, `packages/vscode-extension/{package.json,README.md}`, `packages/vscode-extension/src/preview/{option-resolver,preview-panel,render-pipeline}.ts`, `packages/vscode-extension/src/export/{export-targets,in-process}.ts`, `packages/vscode-extension/src/extension.ts`, `packages/vscode-extension/test/{option-resolver,export-config}.test.ts`, `specs/ide.md`
- m2.s3: `packages/embed/src/{index,pipeline,auto-scan}.ts`, `packages/embed/scripts/{bundle,check-size}.mjs`, `packages/embed/README.md`, `specs/embed.md`, `specs/handoffs/embed-bundle-size-review.md`
- m2.s4: `specs/{milestones,render-from}.md`
- m3.s1: `packages/preview-shell/src/{markup,mount,styles,apply-result,index}.ts`, `packages/preview-shell/test/` (guess: the mount tests)
- m3.s2: `packages/vscode-extension/src/preview/{preview-panel,webview/entry}.ts`, `packages/mcp/src/ui/{entry,payload}.ts`, `packages/preview/src/{controller,index}.ts` (guess), `specs/{ide,mcp}.md`
- m3.s3: `specs/{milestones,render-from}.md`
- m4.s1: `packages/export/src/index.ts`, `packages/export-core/src/page-plan.ts` (guess), `packages/layout/src/layout.ts` (guess: a shared pixels-per-day input)
- m4.s2: `packages/cli/src/cli/{argv-options,args,options,help}.ts`, `packages/cli/src/commands/{render,config}.ts`, `packages/config/src/{option-docs,export-options,load-config}.ts`, `packages/nowline-action/{action.yml,README.md}`, `packages/nowline-action/src/{flags,inputs}.ts`, `packages/cli/man/{nowline.1,nowline.5}`, `packages/cli/man/fr/{nowline.1,nowline.5}`, `packages/cli/README.md`, `specs/cli.md`
- m4.s3: `packages/mcp/src/{server,capabilities,schemas,options}.ts`, `packages/mcp/README.md`, `plugins/nowline/skills/roadmap/SKILL.md`, `packages/mcp/src/generated/skills.ts`, `packages/vscode-extension/{package.json,README.md}`, `packages/vscode-extension/src/export/{export-targets,in-process}.ts`, `specs/{mcp,ide}.md`
- m4.s4: `specs/{rendering,paged-export,milestones,render-from}.md`

## Execution

Recommended: personal-plan-orchestrate, Opus high, four PRs: m1 `[study]` (layout, renderer, kernel seam, CLI), m2 `[check]` (MCP, VS Code settings, browser pipeline, embed), m3 `[check]` (the live controls), m4 `[check]` (`split`). 17 steps (2 deep, 13 exec, 2 fast), no [xdeep]. Rule 2: well past 400 lines and a `[study]` area beside `[check]` ones. m4 needs only m1's seam, so it stacks on PR 1 and runs beside m2 and m3 when the root has the room. s1 stops for the visual gate once the real build replaces the mockups.
Runner-up: this session (Execute), Opus high, as one PR off `main`. Saves the root's overhead (about $10) but makes one very large review.
Chosen: personal-plan-orchestrate, Opus high (2026-12-16)

## PRs

| # | PR | Branch | Base | Steps | Tier, risk | State | Driver |
|---|---|---|---|---|---|---|---|
| 1 | [#431](https://github.com/lolay/nowline/pull/431) | `feature/m4.23-render-from` | `main` | m1.s1-s6 | `[study]` | merged, `45d5dcd` (squash by the Owner, C3) | session_01U87if6wNYhZABX72Loj7nq, archived |
| 2 | [#432](https://github.com/lolay/nowline/pull/432) | `feature/m4.23-from-surfaces` | `main` (was PR 1's branch) | m2.s1-s4 | `[check]` | merged, `3019d00` (squash by the Owner, C10) | session_01U87if5zKNVfJWMy32Mafx4, archived |
| 3 | [#433](https://github.com/lolay/nowline/pull/433) | `feature/m4.23-window-controls` | `main` (was PR 2's branch) | m3.s1-s3 | `[check]` | merged, `a5294be` (squash by the Owner, C15) | session_01U87if7povqhiCyNT5TZBUm, archived |
| 4 | [#434](https://github.com/lolay/nowline/pull/434) | `feature/m4.23-split` | `main` (was PR 2's branch, D3) | m4.s1-s4 | `[check]` | merged, `8baf168` (squash by the Owner, C12) | session_01U87if793We1G6LTh561VPA, archived |

## Decision log

- **D1, reversible: PR 1's driver reports `PR 1 reviewed` after its draft round's `/code-review`, not `built` before it.** PR 1 is `[study]`, so PRs 2 and 4 stack on it only once its review has finished (prs.md "Stacks" 1). Undo: none needed; the later PRs would just cut earlier.
- **D2, reversible (PR 1's driver): the embed bundle brought back under budget by moving cut code behind stubs and dropping text.** PR 1 took the embed to 202.43 KB gzipped, over the unchanged 202 KB budget. `6aa78dd` moves the cut's layout helpers into `phases/cut.ts` (behind `stub-layout-cut`), the open-side shapes into a new `renderer/src/svg/cut-shapes.ts` behind a new `stub-renderer-cut-shapes`, and drops the English text of 25 warning and info codes the embed never surfaces (-1.74 KB); 199.84 KB now. m2.s3 un-stubs the cut for the embed and weighs it against this headroom. Undo: revert `6aa78dd`. PR 1. C1.
- **D3, reversible: PR 4 stacks on PR 2, not PR 1.** m4.s3 edits the same files as m2.s1 and s2 (`packages/mcp/src/{server,schemas,options,capabilities}.ts`, `packages/vscode-extension/{package.json,src/export/*}`, `specs/{mcp,ide}.md`), so the two can't run side by side; PR 4 cuts from PR 2's built head instead of waiting for PR 2 to merge. Merge order stays 1, 2, 3, 4. Undo: cut PR 4 from PR 1's branch and resolve the MCP and VS Code files at restack.
- **D4, reversible: PR 1's D4 choice is (a), the shifted scale.** s1 found five absolute-x reads (the lane-tab clamp in `swimlane-node.ts`, the marker estimate pack in `measure.ts`, the wave state origin in `place.ts`, f2's axis extension and `capTimeline`, the edge-routing lanes in `dependency-edges.ts`) and handled each; a corpus check holds every kept element at its full-render x minus one constant. Undo: none needed. PR 1.
- **D5, reversible (Owner, 2026-12-16): the embed's `from` and `until` are deferred; m2.s3 is dropped from this run.** The answer to C2: the cut would cost about 6 KB against 2 KB of headroom, and an embed user who needs a window can author a smaller roadmap. PR 2 ships MCP, VS Code and the browser pipeline; the embed keeps its cut stubbed. Added to Defer with its trigger. Undo: run m2.s3 as a follow-up with a raised budget or a lazy chunk.
- **D6, reversible (Owner, 2026-12-16): the embed's use case is one `.nowline` file, no includes, shown on the page.** The Owner, after C2: "As a principle / intent we can update the embed use case to be able to just point to a single nowline file, no includes, and be able to show it on the screen." m2.s4 gains a `specs/embed.md` edit that says so in its Overview, turns "Single-File Mode"'s future HTTP-fetch include resolver from deferred into out of scope by intent, and cites D5 (view options such as `from` and `until` stay off the embed). Undo: revert that paragraph. PR 2.
- **D7, reversible (PR 1's driver): an include region crossing the start bound is kept whole, not opened on the left with its tab moved to the cut.** Departs D6's include-region row. Opening it put the file chip past the canvas and broke `k(window) >= k(full)`; the agreed mockups had no region. Render in #431's description (`examples/isolate-include.nowline --from 2026-02-18`). Undo: open the left border as D6 says and keep the chip inside the canvas. PR 1. C4: confirmed by the Owner, who expects includes and swimlanes to stay where they are on the left: "It's really just the content part that gets cut." The principle for both bounds: structure (lanes, include regions, their tabs and chips) stays put; only the time-axis content is cut.
- **D8, reversible (PR 1's driver): Q1 on the left spills only where the row has room.** Rows aren't repacked, so a left-cut sliver's caption spills right of the bar only when nothing sits there; otherwise it keeps the in-bar ellipsis, as the mockup drew it. The progress dot is dropped when it can't spill, and the first word must fit before a caption spills. Undo: always spill and accept overlaps. PR 1. C5.
- **D9, reversible (PR 1's driver): a bar the start bound cuts inside a gap starts at its first visible stretch,** drawn closed, not open at the bound. Undo: draw it open at the bound. PR 1. C6: changed by the Owner (2026-12-17): the gap's dotted line is content, so it is cut at the bound, not dropped; the item reads as under way. Built with D12's follow-up.
- **D10, reversible (PR 1's driver): smaller calls in PR 1.** One combined notice when both bounds leave out every item; a config-sourced from-after-until message names `config from`; the kernel's window type is `RenderWindow`; several windows on a content-sized page throw (pdf and pptx size pages per window only on fixed sizes); the widest window picks the orientation; the pieces-agree corpus check compares y within the lane, since head bands differ per piece. Undo: each is local to its file in #431. PR 1. C7.
- **D11, reversible (PR 2's driver): calls in PR 2.** VS Code shows `from` after the roadmap's end or after `until` as an error row over the last good render (D10), not `until`'s before-start warning with a whole-roadmap fallback, so a bad setting shows no diagram until fixed; the in-chat MCP preview takes the resolved `from` (arguments and result payload) as `until` does; the agent skill's `until` paragraph is shorter so `from` fits its 5120-byte lint; error codes `start-bound-after-end` and `start-bound-after-cutoff`. Undo: map the two codes like `cutoff-before-start` in `packages/vscode-extension/src/preview/render-pipeline.ts`; the others are local. PR 2. C11: the Owner chose that mapping for settings (a bad `from` setting warns and falls back like `until`); toolbar picks keep the error row (D14). Built with D12's follow-up.
- **D12, reversible (Owner, 2026-12-17): captions at a cut are never ellipsized; with no room they are sliced by the cut.** The answer to C5, replacing Q1's spill rule and D8's ellipsis on both sides. Left cut: a cut bar's caption moves to start at the cut when it fits in the visible part (D6), spills right of the bar when the row has room (D8's room test), and otherwise stays where the full render draws it, clipped at the cut line. Right cut: the caption may overhang the cut line within `CAPTION_OVERHANG_BUDGET_PX`, as #427 does, and otherwise is clipped at the cut line. svg, png, pdf and html clip; pptx, which can't clip text mid-glyph, cuts at the last whole character that fits, with no ellipsis. Repacking stays deferred ("maybe at some point, not this time"). Visual change to `--until` and `--from` renders on `main`: a follow-up step after the walk, with before and after from the real build. Undo: restore D8. C5.
- **D13, reversible (PR 4's driver): calls in PR 4.** (1) A content-sized page still refuses several pieces; pdf (letter) and pptx (widescreen) default to fixed pages, so `--split` works by default, and the CLI, MCP and VS Code refuse `--page-size content` with it up front. (2) One pixels-per-day through a new `LayoutOptions.pixelsPerDay`: the kernel stages the pieces, takes the smallest density, and re-stages only the wider ones. (3) A "split on or before the roadmap's start" message beside the spec's after-end one. (4) The CLI and MCP stage the whole set before `exportDocument` to enforce `--no-includes` and `--include-root`. (5) `nowline.export.split` takes an array or a comma string; MCP reads config `split:`; `--serve` ignores `--split`. Undo: each is local in #434. PR 4. C13.
- **D14, reversible (PR 3's driver): calls in PR 3.** (1) Reset returns every menu field to its baseline: `setViewBaseline(b, true)` clears the override flags first, which also resets Now, Theme, Non-working and Show links (only VS Code's init passes `true`). (2) A window the reader picked in VS Code that layout refuses is an error row over the last good render; an `until` from a setting keeps #432's warning and whole-roadmap fallback. (3) A cleared bound exports as `--from -` or `--until -` through an external `nowline.export.cliPath`. (4) The shell finds the bad row from the diagnostics' codes, no new handle method. (5) `milestones.md` keeps m4.23 in progress, part 3 implemented. Undo: each is local in #433 (`preview-shell/src/mount.ts`, `vscode-extension/src/preview/render-pipeline.ts`, `option-resolver.ts`). PR 3. C16.

## Deviations

1. **env: the playbook isn't installed in the root's container.** Plan: `personal-plan-orchestrate`. Reality: as in kestrel and godwit, the root reads it from `GaryRudolph/public` cloned read-only (`plugins/personal/skills/personal-plan-orchestrate`). The plugin isn't loaded, so `personal:plan-worker` and its worker guard don't exist: workers run as `general-purpose` subagents with the tier's model, and each brief's Limits carry the guard's rules. Drivers read the briefs from the same clone.
2. **env: git identity.** Setting this checkout's git author to the Owner's was refused by the session's permission classifier, so the run branch's commits carry the container's default author. Code PRs are squash-merged by the Owner, so this touches only the run branch.
3. **The embed's scope narrowed mid-run.** Plan: the embed takes `from` and `until` (Goal, D9, D10, m2.s3). Reality: the Owner deferred that (C2, D5) and set the embed's use case as one file, no includes, shown on the page (D6); m2.s4 records it in `specs/embed.md`. Goal, D9 and D10's embed rows stand as the approved text and are superseded by D5 and D6.
4. **PR 1 against the plan.** D6's include-region row departed (D7); Q1's left rule needed a room test (D8); the embed went 0.43 KB over and `6aa78dd` (an unplanned `m1.fix`) brought it back (D2); the seam's type is `RenderWindow`. Dropped follow-up: a window lying wholly on hidden weekend days draws a thin strip; no caller produces one (clamp it as `until` does if one ever does).
5. **PR 4 against the plan.** Its driver couldn't attach the playbook repo (refused by its permission classifier), so it wrote the brief and shipped from the repo's own review skill. It took `main` in after #432's squash with `merge -s ours`, checked by the root: `main`'s tree equals PR 2's reviewed head `d4558ff`, so nothing was lost. CI didn't run while #434 was based on a feature branch (`ci.yml` targets `main`); it ran once GitHub retargeted it. The empty-last-piece notice names the day before the axis end when `until` is unset, without adjusting for hidden weekends.

## Check-in queue

### C3 Merge PR 1 (#431)
Kind: merge
Rec: (a) merge #431 now: `[study]`, ready at `1bae11c`, CI green, review round done; PRs 2 to 4 sit on it (b) hold for changes (name them)
Outcome: decided: merge #431 now; merged by the Owner as `45d5dcd`
Note: "a". AGENTS.md reserves the merge for the maintainer (never `gh pr merge` from an agent), so the Owner merges it on GitHub; the root restacks PR 2 after.

### C10 Merge PR 2 (#432)
Kind: merge
Rec: (a) merge #432 now: `[check]`, ready at `d4558ff` on `main`, CI green (24 passed), `/code-review` 3 nits declined, no threads; PRs 3 and 4 sit on it (b) hold for changes (name them)
Outcome: decided: merge; the Owner merged #432 on GitHub as `3019d00` before the walk reached it
Note:

### C15 Merge PR 3 (#433)
Kind: merge
Rec: (a) merge #433, then #434: `[check]`, ready at `18b9da6` on `main`, CI green (41 passed), `/code-review` 5 findings (3 fixed, 2 declined with no trigger). #433 and #434 both touch `export-targets.ts`, `specs/{ide,mcp,milestones}.md`: whichever merges second takes `main` in and resolves them, its driver's job (b) hold for changes (name them)
Outcome: decided: merge; the Owner merged #433 on GitHub as `a5294be` before the walk reached it
Note:

### C12 Merge PR 4 (#434)
Kind: merge
Rec: (a) merge #434 now (ready at `1328522` with #433 merged in, CI green on every cell): `[check]`, ready at `e4e70c3` on `main`, `/code-review` high 5 nits (1 fixed, 3 belong to PR 2, 1 pre-existing) (b) hold for changes (name them)
Outcome: decided: merge; the Owner merged #434 on GitHub as `8baf168` before the walk reached it
Note:

### C1 The embed drops 25 diagnostic texts to stay under its size budget
Kind: decision
Rec: (a) keep D2: the embed never shows those codes' text, and the 2.16 KB it frees is what m2.s3 needs to un-stub the cut (b) restore the text and let m2.s3 park on the budget instead
Outcome: decided: keep the trim (D2 confirmed)
Note: "a"

### C2 The embed's window costs about 6 KB against 2 KB of headroom
Kind: decision
Rec: (a) defer the embed's `from` and `until` (m2.s3) to the Defer list, trigger: a request from an embed user; PR 2 ships MCP, VS Code and the browser pipeline (b) raise the embed budget to about 206 KB and run m2.s3 as planned (c) a new step to load the cut as a separate lazy chunk, then m2.s3
Outcome: decided: (a) defer the embed's window, 2026-12-16; D5
Note: "C2: a, that's fine, likely they would create a small roadmap with less if they need that. Or can revisit it then."

### C4 Include region kept whole at the start bound
Kind: decision
Rec: (a) keep D7: whole region, chip inside the canvas, paging invariant holds (b) open it on the left as D6 says, with the chip moved inside the canvas, in a follow-up step
Outcome: decided: keep the region whole (D7 confirmed)
Note: "a, I would expect includes, swimlanes, to stay where they are on the left. ... It's really just the content part that gets cut." Compared against a mockup of (b): the tab clipped and the chip lost past the narrowed canvas.

### C5 A left-cut sliver spills only where the row has room
Kind: decision
Rec: (a) keep D8 (b) always spill and accept overlaps with the next bar
Outcome: decided: no ellipsis at either cut. Left: the caption moves to the cut when it fits, spills right when the row has room, else it stays where the full render puts it and the cut line slices it (literal paper-cut). Right: overhang the cut line within the 160 px budget, as #427 does, else slice at the cut line. No repack this run; D12
Note: "Actually, I would do b, but change it slightly. If there is room for it to fit, like #427 did, that would be fine, there's no harm. But if there's no room, then it keeps it there, but rather than a `...` it would just cut the text as if you used a paper cutter through it." Then, from the four-scenario mockup: "do (a) for (1) and (2) when it fits or there is room. I would do (b) when there is not for (3) and (4). I suspect at some point we may restock [repack], but not this time."

### C6 A bar cut inside a gap starts closed at its first visible stretch
Kind: decision
Rec: (a) keep D9 (b) draw it open at the bound
Outcome: decided: draw the break's dotted gap line from the cut to the first visible stretch (D9 changed); rides in the C5 follow-up step
Note: "a" (the walk's options were re-lettered: (a) here is draw the cut gap line)

### C7 PR 1's smaller calls
Kind: decision
Rec: (a) confirm D10 as a set (b) name the one to change
Outcome: decided: confirm D10 as a set
Note: "a"

### C8 A spilled sliver's status dot lands at the canvas's right edge
Kind: finding
Rec: (a) fix: a new step on PR 2 (or its own small PR) to keep the dot right after the spilled caption, with a regression test on `examples/isolate-include.nowline --from 2026-02-18` (b) accept as is
Outcome: fix: with C5
Note: "a". The dot follows the estimated caption width (max of title and meta) in `spillCutCaption`; place it after the caption's real extent, with a regression test on `examples/isolate-include.nowline --from 2026-02-18`.

### C9 The run will cross its $85 budget
Kind: decision
Rec: (a) raise the budget to about $110 for the follow-up and the closing PR (b) stop at the four PRs: close the run now and plan the follow-up (C5, C6, C14) as a separate run
Outcome: decided: raise the budget to about $110 and do the follow-up in this run
Note: ~$93 spent with all four PRs merged (2026-12-17 03:25 UTC): root $21.9, PR 1's driver $43.9 (its Opus subagent for s1 and s2, and the 91-fixture corpus work), PR 2's $6.1, PR 3's $9.0, PR 4's $11.7. Left: the C5/C6/C14 follow-up (~$10 to $15) and the closing PR, about $105 to $110 in all. Answer: "a".

### C11 PR 2's calls
Kind: decision
Rec: (a) confirm D11 as a set (b) name the one to change (the likeliest: a bad `nowline.preview.from` falls back to the whole roadmap with a warning, as `until` does, instead of an error row)
Outcome: decided: a bad `nowline.preview.from` setting warns and falls back to the whole roadmap, as `until` does; toolbar picks keep the error over the last good render; the rest of D11 confirmed; built in the C5 follow-up
Note: "a"

### C13 PR 4's calls
Kind: decision
Rec: (a) confirm D13 as a set (b) name the one to change (the likeliest: let a content-sized page take several pieces, each piece its own page size)
Outcome: decided: confirm D13 as a set; content-sized pages for split pieces deferred
Note: "a"

### C14 PR 2's leftover nits, found in PR 4's review
Kind: fix
Rec: (a) fix: one small `[exec]` step with the C5 follow-up or its own PR: the VS Code preview's "shows the whole roadmap" wording when `from` is set (`render-pipeline.ts`, `option-resolver.ts`); MCP and VS Code window errors naming `--from` when the value came from config (`packages/mcp/src/server.ts`); `toFromDate` aliasing `toUntilDate` (`packages/mcp/src/ui/payload.ts`); the in-chat preview mounting early on an invalid `from` (b) accept as is
Outcome: fix: with C5
Note: "a"

### C16 PR 3's calls
Kind: decision
Rec: (a) confirm D14 as a set (b) name the one to change (the likeliest: Reset clearing Now, Theme and the other overrides too, not just the window)
Outcome: decided: confirm D14 as a set
Note: "a"

### C17 Live check: the window controls in VS Code and an MCP Apps host
Kind: decision
Rec: (a) one pass on your workstation after #433 merges: in VS Code's preview, pick From and Until, Clear, set an invalid window (From after Until), then Export... to pdf; in an MCP Apps host, the same in the in-chat preview (b) skip it: unit-tested pieces only
Outcome: pending
Note: Not run by any agent: the VS Code panel methods (`applyToolbarOverrides`, `postWindowBaseline`) have no unit test, and no MCP Apps host is available in a cloud session.

## Steps

### ✅ m1 - Start a render at a date on the CLI

`nowline <file> --from <date>` (or the config's `from:`), alone or with `--until`, draws svg, png, pdf, pptx and html windowed, in the CLI, `--serve` and the action.

#### ✅ s1 - [deep] Design check and the visual gate (done)
State: done `7f32425`, PR 1. Decision only (D4): the shifted scale held; s2's first commit carries it. Real renders checked against the mockups; the include region departs (D7).

Read placement for every read of the chart's origin or an absolute x (`phases/place.ts`, `nodes/`, `item-bar-geometry.ts`, `axis-columns.ts`, lane-tab geometry) and decide D4's (a) or (b), recording the choice and every clamp found in Deviations; confirm D5 against every reader of `cut`. The Owner agreed [the mockups](https://github.com/lolay/nowline/tree/83f586ace3dd213e1c7103f7e9c3c5130a0150e3/specs/handoffs/render-from-review) on 2026-12-16 (the dashed left cut line spanning what the right one spans, bars cut square with no stroke on the cut side, captions moved into the visible part, Q1's sliver spill): once s2 and s3 draw the real thing, re-render the same fixtures (`tests/cutoff-crossings.nowline` with `--from 2026-02-16`, its three pieces, `examples/showcase.nowline` with `--from 2026-02-15`, and the one-bar close-up) and check them against the mockups. Checkpoint: D6 as agreed is the shape s2 and s3 build.

#### ✅ s2 - [deep] Layout: the start bound and the window (done)
State: done `cfa9133`, PR 1. Start bound, `PositionedCut` as a window, the left cut over every D6 row, Q1 on both sides (D8); also `63d5d7e`, `42cfdd4`, `7f32425`.

`LayoutOptions.from?: Date` (`layout.ts`) and its errors (after the natural end, after `until`) as typed layout errors; the start bound in `resolveDateWindow` beside `resolveCutoff`; `measure.ts` fitting the width to the visible window; the shift by D4's chosen way; the left cut in `cut.ts` (part a and part b) over every entity in D6, sharing one pass with the right cut; `PositionedCut` as D5's window and `cutLeft` flags in `types.ts`, with the right cut's readers moved to `cut.right`; the partial first column (`axis-columns.ts`); the now-pill row not reserved for a hidden now-line; insights before the cut and `NL.W1000` suppressed for the bound; Q1's sliver rule on both sides. Checks: `packages/layout/test/start-bound.test.ts`, one case per D6 row, under `weeks` and `months` scales and `calendar:business` (a weekend `--from`), both bounds on one render, a bound on or before the natural start giving a deep-equal model, the two errors, the every-item notice, the shift invariant on a few fixtures; `cutoff.test.ts` green against `cut.right`; `finalize-coverage.json` updated.

#### ✅ s3 - [exec] Renderer: the left cut line and open left ends (done)
State: done `2b36498`, PR 1. Left cut line, open left ends, `data-cut="left"`/`"both"`.

The cut line at the axis start (`page.ts`, beside the right one); open left ends on bars with the progress strip from the true start (`item.ts`), container bodies and their header brackets, lane utilization, include-region borders (`openBorder` gains a left side); edge stubs entering at the cut with their head (`edges.ts`); wave columns with no left boundary (`waves.ts`); `data-cut="left"` and `"both"`. No `cut` gives byte-identical output; `cut.right` alone gives m4.21's output. Checks: `packages/renderer/test/start-bound.test.ts` (one assertion per drawn edge kind), `renderer/test/cutoff.test.ts` green; pptx translation of the left dashed edges checked as the right ones are.

#### ✅ s4 - [exec] Kernel: the input, the windows seam and the messages (done)
State: done `b056a19`, PR 1. `RenderInputs.from`, `WINDOW_FORMATS`, the messages, and the windows seam (`RenderWindow`, D10); also `d100704`, `ca7118c`.

`RenderInputs.from` (`packages/export/src/index.ts`), its key in `STAGE_LAYOUT_KEYS` and `StageLayout` (`renderer/src/stage.ts`); `WINDOW_FORMATS` with the `UNTIL_FORMATS` alias and a message helper taking the option name; the after-end and after-until errors and the every-item notice through `onNotice`; D11's seam: `planPagedExport` over a list of windows with one shared scale, the pdf and pptx branches staging each and concatenating pages, a list of one from `from` and `until`. Checks: `packages/integration-tests/test/export-from.test.ts` (each format, both bounds, the errors, the notice; a hand-built three-window list into one pdf and one pptx with one scale across pages and the pages in order; one window byte-identical to before), a stage made without `from` not reused with it, `planPages` on a windowed model giving `k` at least the full model's.

#### ✅ s5 - [exec] CLI, config file and action (done)
State: done `1740b26`, PR 1. `--from`, config `from:`, the action input, man pages with `fr/`.

`--from` in `argv-options.ts`, `args.ts`, `options.ts` (`CLI_OPTION_SPECS` with `rcKey: 'from'` and the `-` sentinel, `FLAG_NAMES`), the format check and the from-after-until check in `assertExportSettingsValid`; `render.ts`, `serve.ts` and `config.ts` passing it; `option-docs.ts`, `export-options.ts`, `load-config.ts`; `help.ts` with D2's wording beside `--start`; the action's `from` input (`flags.ts`, `inputs.ts`, `action.yml`, `README.md`). Docs: `specs/cli.md`, `packages/cli/man/nowline.1` and `nowline.5` with `fr/` carried over and restamped (`translation-parity.test.ts`), `packages/cli/README.md`. Checks: `packages/cli/test/integration/cli.from.test.ts` (parsing, `-`, the config key, flag over config, every message in D8, the format gate, `--serve`, `--from` with `--start`: refused on msproj, the bound applied on svg), `options.test.ts`, `flags.test.ts`, `make lint` (flag parity, man lint).

#### ✅ s6 - [exec] Corpus test, fixture, specs and the after images (done)
State: done `7ae4c3e`, PR 1. Corpus test over 91 fixtures (found and fixed three layout bugs), `tests/start-bound-crossings.nowline`, specs, changelog; also `464963b`, `d6c3a41`, `eac9d16`, `2ac1ea6`, `212d518`; images at `0cb3b83`, removed in `1bae11c`.

Extend `packages/integration-tests/test/cutoff.test.ts` over every `examples/` and `tests/` fixture: (1) `from` on the natural start is byte-identical to no `from`; (2) at the window's third points no drawn x leaves the canvas, nothing before the bound is drawn, and every item ending on or after it is; (3) without `--width`, every kept element's x is its full-render x minus one constant per fixture; (4) the three pieces of Goal agree on every kept item's row y; (5) paged pptx `k(window) >= k(full)`. New fixture `tests/start-bound-crossings.nowline` (bars, a group and a parallel across the bound, an arrow from an item before it, a wave across it, a footnote only on a dropped item, a milestone on the bound, a progress bar whose done part is hidden, a sliver for Q1). Specs: `rendering.md` "Stopping at a date" becomes "Windowing the time axis", `render-cutoff.md`'s End state and Defer point here, `milestones.md` an m4.23 entry. `.changelog/feature-m4.23-render-from.txt` (`added`, CLI and action). Before and after from the real build for s1's fixtures and every other diagram whose render changed (none without `from`, unless Q1 changes `until`'s slivers), embedded in the PR description by commit SHA; the review folder is deleted in the PR's last commit.

### ✅ m2 - Every surface

MCP, VS Code settings, the browser pipeline and the embed take `from` in the shape the CLI does.

#### ✅ s1 - [exec] MCP (done)
State: done `6340607`, PR 2. `from` on both MCP tools, the drawn-only error, `fromFormats`, the skill's example; also `310f2e5`.

`from` on `render_roadmap` and `export_roadmap` (`server.ts`, `schemas.ts`, `options.ts`), passed to the kernel; the drawn-only error; `fromFormats` in `get_capabilities`; the agent skill's three-piece example (`plugins/nowline/skills/roadmap/SKILL.md`, regenerated `packages/mcp/src/generated/skills.ts`); `specs/mcp.md`, `packages/mcp/README.md`. Checks: `packages/mcp/test/render-from.test.ts` (both tools, both bounds, the errors, config `from:` read from `--root`), `mcp.smoke.test.ts`.

#### ✅ s2 - [exec] VS Code settings and the browser pipeline (done)
State: done `fd16685`, PR 2. `from` in `renderSource`, `nowline.preview.from`, export, and the in-chat MCP preview payload (D11).

`from` in `@nowline/browser`'s `renderSource` options; `nowline.preview.from` in `package.json`, `option-resolver.ts`, the preview payload (`preview-panel.ts`, `render-pipeline.ts`) and the export path (`export-targets.ts`, `in-process.ts`), drawn formats only, an untouched setting deferring to the config file; the errors as the preview's error over the last good render. Docs: `specs/ide.md`, `packages/vscode-extension/README.md`, its changelog fragment. Checks: `packages/vscode-extension/test/from.test.ts`, option-resolver and export-config tests, `packages/browser/test/pipeline.test.ts`.

#### ✅ s3 - [exec] Embed (done)
State: done `461a043` (the run-branch commit recording the drop; no code), PR 2. Dropped by the Owner's answer to C2 (D5): the embed's window is deferred; the measurement was: taking the cut out of the stub list costs about +6.0 KB gzipped against 2.14 KB of headroom after PR 1 (199.86 of 202 KB), about 3.9 KB over. Before: parked C2. Taking the cut out of the stub list measures about +6.0 KB gzipped against 2.14 KB of headroom after PR 1 (199.86 of 202 KB): about 3.9 KB over.

Take the cut out of the bundle's stub list (`scripts/bundle.mjs`, `stub-layout-cut`) and measure the cost against `check-size.mjs`'s budget, recording it in `specs/handoffs/embed-bundle-size-review.md`; `from` and `until` in `initialize()` and `render()` (`index.ts`, `pipeline.ts`); `data-from` and `data-until` read by the auto-scan, winning over `initialize()`, with a `MutationObserver` re-rendering a diagram when either changes (`auto-scan.ts`); the errors shown as the embed's error block. Docs: `packages/embed/README.md`, `specs/embed.md`. Checks: `packages/embed/test/window.test.ts` (options, attributes, attribute change re-renders, the errors), the bundle-size gate. If the cut costs more than the budget's headroom, stop and park it for the Owner with the measured number.

#### ✅ s4 - [fast] Changelog and milestone (done)
State: done `8d72200`, PR 2. MCP fragment, milestones entry, and `specs/embed.md`'s use case (D6); also `e77d06c`.

`.changelog/feature-m4.23-from-surfaces.txt` (`added`: MCP and embed); `milestones.md` m4.23 updated; this spec's Status. Changed by D5 and D6: the fragment covers MCP only; `specs/embed.md` states the embed's use case (one `.nowline` file, no includes, shown on the page), makes the future HTTP-fetch include resolver out of scope by intent, and says view options such as `from` and `until` stay off the embed (D5).

### ✅ m3 - Live window controls

The preview's More menu edits From and Until and re-renders at once, in VS Code and in the MCP in-chat app.

#### ✅ s1 - [exec] Preview shell: the From and Until rows (done)
State: done `68bbea1`, PR 3. From and Until rows under Now with the shared calendar, Clear, Reset to baseline, the error row; also `33a21db`. The real menu matches `5-ui-mock.png`.
Two rows under Now in `markup.ts`, sharing Now's calendar picker with a Clear action (`mount.ts`); `from` and `until` in `ViewOptionsOverrides` and the baseline, through `apply-result.ts` to the render call; Reset back to the baseline; the error path keeping the last good render and marking the row (`styles.ts`); Export... using the window on screen. Before and after of the menu from the real build, as `5-ui-mock.png` shows it. Checks: `packages/preview-shell/test/window-controls.test.ts` (rows render with the baseline, choosing re-renders with the override, Clear and Reset, an invalid window keeps the last render).

#### ✅ s2 - [exec] Wire it in VS Code, the MCP app and the standalone preview (done)
State: done `7a073be`, PR 3. VS Code panel, the MCP app through `@nowline/preview`'s controller, Export... with the window on screen (D14).
VS Code's webview passes `nowline.preview.from` and `until` as the baseline and the overrides to the render (`preview-panel.ts`, `webview/entry.ts`); the MCP app passes the tool's arguments as the baseline (`ui/entry.ts`, `ui/payload.ts`); `@nowline/preview` if it mounts the shell (`controller.ts`). Docs: `specs/ide.md`, `specs/mcp.md`, the VS Code changelog fragment. Checks: the extension's preview tests and the MCP UI payload tests with an override set.

#### ✅ s3 - [fast] Milestone (done)
State: done `01990b0`, PR 3. `milestones.md` m4.23 names part 3 implemented; the milestone stays in progress until split lands (D14).
`milestones.md` m4.23 marked implemented; this spec's Status.

### ✅ m4 - Split a render into pieces in one file

`nowline <file> --split <date>[,<date>...] -f pdf` (or pptx), with or without `--from` and `--until`, writes one file with each piece on its own pages, on every surface that exports pdf or pptx.

#### ✅ s1 - [exec] Kernel: pieces from split, one scale, validation (done)
State: done `ce6f285`, PR 4. `RenderInputs.split` into windows, one pixels-per-day through `LayoutOptions.pixelsPerDay`, every D12 message (D13).
`RenderInputs.split?: Date[]`, turned with `from` and `until` into D11's windows (`packages/export/src/index.ts`); every D12 validation that needs no layout there, the inside-the-axis check and the empty-piece notice after scheduling; one pixels-per-day across pieces (the longest piece's fit to `--width`; a shared input to layout if `width` alone can't carry it, s1's call, logged) and one page scale (D11); the refusal for formats other than pdf and pptx. Checks: `packages/integration-tests/test/export-split.test.ts`: pieces in order with a new page or slide at each, one scale across pages, a week the same width in every piece, `from` and `until` with `split`, every D12 message, the notice, a split equal to `until` drawing a one-day piece, and the pieces' content equal to the same `--from`/`--until` renders made separately.

#### ✅ s2 - [exec] CLI, config file and action (done)
State: done `6597591`, PR 4. `--split`, config `split:` (list or comma string), the action input, man pages.
`--split` in `argv-options.ts`, `args.ts`, `options.ts` (a list-valued `CLI_OPTION_SPECS` entry, `rcKey: 'split'`, the `-` sentinel, a YAML list or a comma string), the format gate and the order, from and until checks in `assertExportSettingsValid`; `render.ts`, `config.ts`; `option-docs.ts`, `export-options.ts`, `load-config.ts`; `help.ts`; the action's `split` input. Docs: `specs/cli.md`, the man pages with `fr/` carried over, `packages/cli/README.md`. Checks: `packages/cli/test/integration/cli.split.test.ts` (parsing, `-`, the config key in both shapes, flag over config, every message, the format gate), `flags.test.ts`, `make lint`.

#### ✅ s3 - [exec] MCP and VS Code export (done)
State: done `bb1b924`, PR 4. `split` on `export_roadmap`, `splitFormats`, `nowline.export.split`.
`split` on `export_roadmap` (an array of date strings) and in `get_capabilities` as `splitFormats`; the agent skill's example becomes one `export_roadmap` call with `split`; `nowline.export.split` read by Export... for PDF and PowerPoint. Docs: `specs/mcp.md`, `specs/ide.md`, `packages/mcp/README.md`, `packages/vscode-extension/README.md`, its changelog fragment. Checks: an MCP test for `split` with each format and each error, an export-config test for the setting.

#### ✅ s4 - [exec] Specs, changelog and the after images (done)
State: done `36879fa`, PR 4. Specs, changelog fragments; images at `90b473f`, removed in `6d8425f`.
`rendering.md` "Windowing the time axis" gains the split; `paged-export.md` a line on pieces and the shared scale; `milestones.md` m4.23 marked implemented; this spec's Status; `.changelog/feature-m4.23-split.txt` (`added`). Before and after: `tests/start-bound-crossings.nowline` split in three to pdf, its pages shown side by side, in the PR description.

## Open questions

- **Q1. A cut bar too narrow for its caption.** Answered: (a), 2026-12-16; D6 "A sliver at either cut". The mockups show it on both sides: with `--until 2026-02-15` (as built in #427) a bar with a few days left before the cut draws "B… t…", and the left cut would do the same to a bar with a few days after it. (a) Spill it (Recommended): when the visible part is narrower than the caption's minimum (the width at which placement spills a whole bar's caption, `OVERFLOW_LABEL_MIN_WIDTH_PX` or kin), the caption spills as a short bar's does: right of the bar on a left cut, and past the cut line into the 160 px overhang on a right cut, the "labels extend over the cut" you described. Changes `--until`'s render of such bars, so it's a visual change in PR 1. (b) Keep the ellipsis on both sides, consistent with what shipped.
- **Q2. `--split-at` now or later.** Answered: now, named `split`, after `from` and `until` (m4), 2026-12-16; D12. The seam (D11) is in m1 either way. (a) Later (Recommended): the pieces as separate files cover the need today, and the one-file export wants equal head bands, which is its own design. (b) Now, as m4: `--split-at <date>[,<date>...]` on the CLI, config (`split-at:`), action, MCP and VS Code export, pdf and pptx only, about $15 more and a fourth PR.