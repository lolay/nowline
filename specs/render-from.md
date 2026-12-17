# Start a render at a date, and split one into pieces

Status: finished, 2026-12-17 07:05 UTC. m1 to m5 built in five PRs (#431 to #435), all merged by the Owner; the Owner's workstation pass passed (C21). Spent ~$110: root $29.5, drivers $43.9, $6.1, $9.0, $11.7, $9.5; the closing PR's driver is not counted. Owner: needed, the closing PR's merge.
Run branch: `run/render-from`
Root: session_01U87if8qAneQMTWLkYUWcKX https://claude.ai/code/session_01U87if8qAneQMTWLkYUWcKX
Handle: curlew
Budget: about $110 for the run (API-equivalent), raised from $85 by the Owner at the check-in (C9). Spent ~$110 as of 2026-12-17 07:05 UTC: root $29.5, drivers $43.9 (PR 1), $6.1 (PR 2), $9.0 (PR 3), $11.7 (PR 4), $9.5 (PR 5), by the harness or `token_tally.py`; the closing PR's driver is not counted.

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
- **Repacking rows** after a cut. Trigger as render-cutoff.md's. The Owner expects it may come "at some point, but not this time" (C5, D12). It is also where two cases D12 leaves without a title get fixed (C19): a caption wholly left of a left cut with no room to spill, and a natively spilled caption past the budget on a bar a right cut clips.
- **The embed's window** (`from` and `until` in `initialize()`, `render()` and `data-from`/`data-until`, m2.s3): taking the cut out of the bundle's stub list costs about 6 KB gzipped against about 2 KB of headroom (D5). Trigger: an embed user who can't work around it with a smaller roadmap; then raise the budget or load the cut as a lazy chunk.
- **Content-sized pages for split pieces** (`--split` with `--page-size content`, each piece on a page sized to it): refused today (D13, C13). Trigger: a request from someone who exports content-sized pages.
- **Measured text widths** for spilled captions: the status dot sits after the caption's estimated width, about 10% past its ink (C8 did not reproduce as a cut bug; PR 5's regression test guards it). Trigger: a report that the gap reads wrong.
- **The VS Code fallback warning's wording when several fallbacks fire in one render** (computed from the final state; rare). Trigger: a confusing warning reported.
- **The in-chat MCP preview's early mount with a `from`**: it waits for the tool result for any `from` but `-` (PR 5). Trigger: a slow first paint reported in an MCP Apps host.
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
| 5 | [#435](https://github.com/lolay/nowline/pull/435) | `feature/m4.23-cut-captions` | `main` | m5.s1-s3 | `[check]` | merged, `e66bbbe` (squash by the Owner, C18) | session_01U87if4xP1q4SpqTx5v83NU, archived |
| 6 | - | `run/render-from` | `main` | the run record (closing) | `[skim]` | - | - |

## Decision log

- **D5, reversible (Owner, 2026-12-16): the embed's `from` and `until` are deferred; m2.s3 is dropped from this run.** The answer to C2: the cut would cost about 6 KB against 2 KB of headroom, and an embed user who needs a window can author a smaller roadmap. PR 2 ships MCP, VS Code and the browser pipeline; the embed keeps its cut stubbed. Added to Defer with its trigger. Undo: run m2.s3 as a follow-up with a raised budget or a lazy chunk.
- **D6, reversible (Owner, 2026-12-16): the embed's use case is one `.nowline` file, no includes, shown on the page.** The Owner, after C2: "As a principle / intent we can update the embed use case to be able to just point to a single nowline file, no includes, and be able to show it on the screen." m2.s4 gains a `specs/embed.md` edit that says so in its Overview, turns "Single-File Mode"'s future HTTP-fetch include resolver from deferred into out of scope by intent, and cites D5 (view options such as `from` and `until` stay off the embed). Undo: revert that paragraph. PR 2.
- **D8, reversible (PR 1's driver): Q1 on the left spills only where the row has room.** Rows aren't repacked, so a left-cut sliver's caption spills right of the bar only when nothing sits there; otherwise it keeps the in-bar ellipsis, as the mockup drew it. The progress dot is dropped when it can't spill, and the first word must fit before a caption spills. Undo: always spill and accept overlaps. PR 1. C5.
- **D9, reversible (PR 1's driver): a bar the start bound cuts inside a gap starts at its first visible stretch,** drawn closed, not open at the bound. Undo: draw it open at the bound. PR 1. C6: changed by the Owner (2026-12-17): the gap's dotted line is content, so it is cut at the bound, not dropped; the item reads as under way. Built with D12's follow-up.
- **D11, reversible (PR 2's driver): calls in PR 2.** VS Code shows `from` after the roadmap's end or after `until` as an error row over the last good render (D10), not `until`'s before-start warning with a whole-roadmap fallback, so a bad setting shows no diagram until fixed; the in-chat MCP preview takes the resolved `from` (arguments and result payload) as `until` does; the agent skill's `until` paragraph is shorter so `from` fits its 5120-byte lint; error codes `start-bound-after-end` and `start-bound-after-cutoff`. Undo: map the two codes like `cutoff-before-start` in `packages/vscode-extension/src/preview/render-pipeline.ts`; the others are local. PR 2. C11: the Owner chose that mapping for settings (a bad `from` setting warns and falls back like `until`); toolbar picks keep the error row (D14). Built with D12's follow-up.
- **D12, reversible (Owner, 2026-12-17): captions at a cut are never ellipsized; with no room they are sliced by the cut.** The answer to C5, replacing Q1's spill rule and D8's ellipsis on both sides. Left cut: a cut bar's caption moves to start at the cut when it fits in the visible part (D6), spills right of the bar when the row has room (D8's room test), and otherwise stays where the full render draws it, clipped at the cut line. Right cut: the caption may overhang the cut line within `CAPTION_OVERHANG_BUDGET_PX`, as #427 does, and otherwise is clipped at the cut line. svg, png, pdf and html clip; pptx, which can't clip text mid-glyph, cuts at the last whole character that fits, with no ellipsis. Repacking stays deferred ("maybe at some point, not this time"). Visual change to `--until` and `--from` renders on `main`: a follow-up step after the walk, with before and after from the real build. Undo: restore D8. C5.
- **D13, reversible (PR 4's driver): calls in PR 4.** (1) A content-sized page still refuses several pieces; pdf (letter) and pptx (widescreen) default to fixed pages, so `--split` works by default, and the CLI, MCP and VS Code refuse `--page-size content` with it up front. (2) One pixels-per-day through a new `LayoutOptions.pixelsPerDay`: the kernel stages the pieces, takes the smallest density, and re-stages only the wider ones. (3) A "split on or before the roadmap's start" message beside the spec's after-end one. (4) The CLI and MCP stage the whole set before `exportDocument` to enforce `--no-includes` and `--include-root`. (5) `nowline.export.split` takes an array or a comma string; MCP reads config `split:`; `--serve` ignores `--split`. Undo: each is local in #434. PR 4. C13.
- **D14, reversible (PR 3's driver): calls in PR 3.** (1) Reset returns every menu field to its baseline: `setViewBaseline(b, true)` clears the override flags first, which also resets Now, Theme, Non-working and Show links (only VS Code's init passes `true`). (2) A window the reader picked in VS Code that layout refuses is an error row over the last good render; an `until` from a setting keeps #432's warning and whole-roadmap fallback. (3) A cleared bound exports as `--from -` or `--until -` through an external `nowline.export.cliPath`. (4) The shell finds the bad row from the diagnostics' codes, no new handle method. (5) `milestones.md` keeps m4.23 in progress, part 3 implemented. Undo: each is local in #433 (`preview-shell/src/mount.ts`, `vscode-extension/src/preview/render-pipeline.ts`, `option-resolver.ts`). PR 3. C16.

## Deviations

1. **env: the playbook isn't installed in the root's container.** Plan: `personal-plan-orchestrate`. Reality: as in kestrel and godwit, the root reads it from `GaryRudolph/public` cloned read-only (`plugins/personal/skills/personal-plan-orchestrate`). The plugin isn't loaded, so `personal:plan-worker` and its worker guard don't exist: workers run as `general-purpose` subagents with the tier's model, and each brief's Limits carry the guard's rules. Drivers read the briefs from the same clone.
2. **env: git identity.** Setting this checkout's git author to the Owner's was refused by the session's permission classifier, so the run branch's commits carry the container's default author. Code PRs are squash-merged by the Owner, so this touches only the run branch.

## Check-in queue

### C18 Merge PR 5 (#435)
Kind: merge
Rec: (a) merge #435 now: `[check]`, ready at `bae9afa` on `main`, CI green on every cell (Linux, macOS, Windows, embed size, export determinism, MCP harness), mergeable clean, no review threads, review images removed in its last commit (b) hold for changes (name them)
Outcome: decided: merge; the Owner merged #435 on GitHub as `e66bbbe` before answering
Note:

### C19 Two cases where a cut bar shows no title
Kind: decision
Rec: (a) accept D12 as written for now and add these two cases to Defer next to the repack: (1) left cut, the caption sits wholly left of the cut and the row has no room to spill (image 2 in #435: `build` with `--from 2026-03-16` shows a bare 40 px stub), (2) right cut, a caption that natively spills past a bar the cut clips, longer than the 160 px budget, is drawn nowhere (b) in both cases start the caption at the bar's visible part and slice it at the next obstacle or the cut, so some of the title always shows, no ellipsis (another driver pass, ~$5, past the $110 budget)
Outcome: decided: accept D12 as written; both no-title cases deferred next to the repack
Note: Root's view: (b) reads better, since a nameless bar is worse than a sliced one, but it bends "stays where the full render draws it", and the budget is spent. (a) keeps your rule and the repack is where this gets fixed properly. Answer: "a".

### C20 PR 5's other calls
Kind: decision
Rec: (a) confirm as a set: a right-cut spill stops at the uncut axis's end or the 160 px budget, whichever is nearer (the cut view is never wider than the full one); a sliced caption's footnote run and spilled dot clip with it while the link tile, `after:` glyph and chips keep their cut positions; when `from` and `until` both come from settings or config and `from` is after `until`, both are dropped (a toolbar `until` drops only `from`); the in-chat MCP preview skips its early mount for any `from` but `-`; MCP window errors name `config from` without the path. C8 did not reproduce: the dot already sat after the caption's estimated width on `main`; the leftover ~10% gap is the text-width estimate every spilled caption has, and needs measured text (a regression test guards it) (b) name the one to change
Outcome: decided: confirm PR 5's other calls as a set
Note: Answer: "a".

r5.f22 (pptx): a slide can't slice a shape, so where svg, png, pdf and html clip a caption group at the cut, the pptx translator keeps the whole characters of its text that fit and drops, whole, any non-text shape in the group the clip doesn't wholly hold: the item and meta icons, the capacity icon and the spilled status dot. An icon is kept or dropped as one group, never half drawn.

### C21 Live check: the window controls and cut captions in VS Code and an MCP Apps host
Kind: decision
Rec: (a) one pass on your workstation against `main` at `e66bbbe` or later, as C17 decided: in VS Code's preview, pick From and Until, Clear, set an invalid window (From after Until) in the toolbar and then in the `nowline.preview.from` setting (the setting should warn and show the whole roadmap; the toolbar keeps the error row), then Export... to pdf; in an MCP Apps host, the same in the in-chat preview; glance at a cut bar's caption (sliced, no `…`) (b) skip it: unit-tested pieces only
Outcome: decided: passed; nothing broke
Note: Not run by any agent: the VS Code panel methods have no unit test, and no MCP Apps host is available in a cloud session. Report what broke, if anything; a fix goes in the closing PR's driver only if it's small. Answer: "ok i tested it".

## Steps

### ✅ m1 - Start a render at a date on the CLI (done)

Folded into [`render-from-history.md`](render-from-history.md).

- ✅ s1 - [deep] Design check and the visual gate: `7f32425`, PR 1 ([#431](https://github.com/lolay/nowline/pull/431))
- ✅ s2 - [deep] Layout: the start bound and the window: `cfa9133`, PR 1 ([#431](https://github.com/lolay/nowline/pull/431))
- ✅ s3 - [exec] Renderer: the left cut line and open left ends: `2b36498`, PR 1 ([#431](https://github.com/lolay/nowline/pull/431))
- ✅ s4 - [exec] Kernel: the input, the windows seam and the messages: `b056a19`, PR 1 ([#431](https://github.com/lolay/nowline/pull/431))
- ✅ s5 - [exec] CLI, config file and action: `1740b26`, PR 1 ([#431](https://github.com/lolay/nowline/pull/431))
- ✅ s6 - [exec] Corpus test, fixture, specs and the after images: `7ae4c3e`, PR 1 ([#431](https://github.com/lolay/nowline/pull/431))

### ✅ m2 - Every surface (done)

Folded into [`render-from-history.md`](render-from-history.md).

- ✅ s1 - [exec] MCP: `6340607`, PR 2 ([#432](https://github.com/lolay/nowline/pull/432))
- ✅ s2 - [exec] VS Code settings and the browser pipeline: `fd16685`, PR 2 ([#432](https://github.com/lolay/nowline/pull/432))
- ✅ s3 - [exec] Embed: `461a043`, PR 2 ([#432](https://github.com/lolay/nowline/pull/432))
- ✅ s4 - [fast] Changelog and milestone: `8d72200`, PR 2 ([#432](https://github.com/lolay/nowline/pull/432))

### ✅ m3 - Live window controls (done)

Folded into [`render-from-history.md`](render-from-history.md).

- ✅ s1 - [exec] Preview shell: the From and Until rows: `68bbea1`, PR 3 ([#433](https://github.com/lolay/nowline/pull/433))
- ✅ s2 - [exec] Wire it in VS Code, the MCP app and the standalone preview: `7a073be`, PR 3 ([#433](https://github.com/lolay/nowline/pull/433))
- ✅ s3 - [fast] Milestone: `01990b0`, PR 3 ([#433](https://github.com/lolay/nowline/pull/433))

### ✅ m4 - Split a render into pieces in one file (done)

Folded into [`render-from-history.md`](render-from-history.md).

- ✅ s1 - [exec] Kernel: pieces from split, one scale, validation: `ce6f285`, PR 4 ([#434](https://github.com/lolay/nowline/pull/434))
- ✅ s2 - [exec] CLI, config file and action: `6597591`, PR 4 ([#434](https://github.com/lolay/nowline/pull/434))
- ✅ s3 - [exec] MCP and VS Code export: `bb1b924`, PR 4 ([#434](https://github.com/lolay/nowline/pull/434))
- ✅ s4 - [exec] Specs, changelog and the after images: `36879fa`, PR 4 ([#434](https://github.com/lolay/nowline/pull/434))

### ✅ m5 - Captions and gaps at a cut, and PR 2's leftovers (done)

Follow-up from the m1 check-in (C5, C6, C8, C11, C14), in this run by C9.

#### ✅ s1 - [exec] Captions, gap lines and the spilled dot at a cut (done)
State: done `e66bbbe` (PR 5, #435, merged).

D12 on both cuts: no ellipsis on a cut bar's caption. Left cut: the caption moves to start at the cut when it fits in the visible part, spills right of the bar when the row has room (D8's room test), and otherwise stays where the full render draws it, clipped at the cut line. Right cut: the caption overhangs the cut line within `CAPTION_OVERHANG_BUDGET_PX` as #427 does, otherwise it is clipped at the cut line. svg, png, pdf and html clip (an SVG clip path, so the full title stays in the file); pptx cuts at the last whole character that fits, no ellipsis. D9 as changed by C6: when the start bound lands inside a break's gap, the dotted gap line runs from the cut to the first visible stretch. C8: a spilled caption's status dot sits right after the caption's real extent, not after the estimated width. Files: `packages/layout/src/phases/cut.ts`, `packages/layout/src/item-bar-geometry.ts`, `packages/renderer/src/svg/{item,cut-shapes}.ts`, the pptx text translation, their tests. Before and after from the real build, each with its `.nowline` excerpt (AGENTS.md "Visual changes"): `tests/cutoff-crossings.nowline` with `--until 2026-02-15` and with `--from 2026-03-16`, `examples/isolate-include.nowline --from 2026-02-18`, `tests/start-bound-crossings.nowline`, and a fixture with a `break` cut inside its gap. Checks: layout and renderer tests per rule (fits, spills, clipped, sliver, overhang within and past the budget, pptx), the gap line, the dot's x; `cutoff.test.ts` and the corpus test green, snapshots that change named in the PR.

#### ✅ s2 - [exec] VS Code from-setting fallback and PR 2's leftovers (done)
State: done `e66bbbe` (PR 5, #435, merged).

C11: a bad `nowline.preview.from` setting (after the roadmap's end, or after `until`) shows a warning and the whole roadmap, as `until` does; a window picked in the toolbar keeps the error over the last good render (D14). C14: the preview's "shows the whole roadmap" wording when `from` is set (`render-pipeline.ts`, `option-resolver.ts`); MCP and VS Code window errors name the config file when the value came from it, as the CLI does (`packages/mcp/src/server.ts`); `toFromDate` stops aliasing `toUntilDate` (`packages/mcp/src/ui/payload.ts`); the in-chat preview doesn't mount on an invalid `from`. Checks: a test per item that fails without it.

#### ✅ s3 - [fast] Specs and changelog (done)
State: done `e66bbbe` (PR 5, #435, merged).

`specs/rendering.md` "Windowing the time axis" states D12's caption rule and the gap line; `specs/ide.md` the setting fallback; `.changelog/fix-m4.23-cut-captions.txt` (`changed`: captions at a cut are clipped, not ellipsized) and a VS Code fragment for C11.

## Open questions

- **Q1. A cut bar too narrow for its caption.** Answered: (a), 2026-12-16; D6 "A sliver at either cut". The mockups show it on both sides: with `--until 2026-02-15` (as built in #427) a bar with a few days left before the cut draws "B… t…", and the left cut would do the same to a bar with a few days after it. (a) Spill it (Recommended): when the visible part is narrower than the caption's minimum (the width at which placement spills a whole bar's caption, `OVERFLOW_LABEL_MIN_WIDTH_PX` or kin), the caption spills as a short bar's does: right of the bar on a left cut, and past the cut line into the 160 px overhang on a right cut, the "labels extend over the cut" you described. Changes `--until`'s render of such bars, so it's a visual change in PR 1. (b) Keep the ellipsis on both sides, consistent with what shipped.
- **Q2. `--split-at` now or later.** Answered: now, named `split`, after `from` and `until` (m4), 2026-12-16; D12. The seam (D11) is in m1 either way. (a) Later (Recommended): the pieces as separate files cover the need today, and the one-file export wants equal head bands, which is its own design. (b) Now, as m4: `--split-at <date>[,<date>...]` on the CLI, config (`split-at:`), action, MCP and VS Code export, pdf and pptx only, about $15 more and a fourth PR.