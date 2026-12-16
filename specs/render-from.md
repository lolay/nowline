# Start a render at a date

Status: draft, 2026-12-16. Next: the Owner's review. Owner: needed, approval.
Run branch: `run/render-from`
Root: none yet
Handle: curlew
Budget: about $70 for the run (API-equivalent). Spent: none.

Milestone **m4.23** in [`milestones.md`](./milestones.md). Depends on m4.21 ([`render-cutoff.md`](./render-cutoff.md), run `godwit`): `--from` is the left half of the cut `--until` made, and reuses its cut phase, its cut line, its open-edge drawing and every surface it threaded `until` through. It builds on `feature/m4.21-cutoff-surfaces` (lolay/nowline#428), open against `main`.

## Goal

A drawn render can start at a date. `nowline roadmap.nowline --from 2027-07-01 -o h2.svg` schedules and lays out the whole roadmap as usual, then draws only what falls on or after July 1: the axis starts there behind one dashed cut line, the canvas narrows, a bar that started earlier begins at the date with a square, open left end, and anything that finished earlier is left out. With `--until` beside it, a render is a window, so a wide roadmap prints in pieces the author chooses:

```
nowline roadmap.nowline --until 2027-04-30                   -o part1.pdf
nowline roadmap.nowline --from 2027-05-01 --until 2027-08-31 -o part2.pdf
nowline roadmap.nowline --from 2027-09-01                    -o part3.pdf
```

The pieces agree on every date and every row, because the full schedule and the full row packing run before anything is cut. The `.nowline` file never changes (principles.md: the file is the product, this is a view of it). Breaks are explicit: the author knows where a wide roadmap should split, so nothing here pages the time axis automatically.

It reaches every surface in the shape `until` has (a CLI flag, a config key, MCP arguments, a VS Code setting, an action input, the browser pipeline), and two places get it live: the preview toolbar that VS Code and the MCP in-chat app share gains From and Until rows that re-render as they change, and the embed takes both bounds in `initialize()`, `render()` and per-diagram attributes. The drawn formats (svg, png, pdf, pptx, html) honour it; xlsx, msproj, mermaid, json and `nowline` refuse it.

Every merge is the Owner's (`AGENTS.md`).

## End state

Known: partial
Where this goes: a drawn view is bounded on both sides of the time axis by dates the reader picks, and a set of windows can go to one file: `--split-at 2027-05-01,2027-09-01` writes the three pieces of Goal as one PDF or one deck, each window on its own pages. Automatic time-axis paging (one page per quarter) may follow; it is a way to choose the split dates, on the same machinery.
Reuse goals: the cut is one finalize phase that cuts either side or both. The kernel's paged path takes a list of windows and plans them with one shared scale, so a split export is a list of length three instead of one. The surfaces treat `from` and `until` as one window.
Built for it now (under ~10% extra): `PositionedCut` becomes a two-sided window (D5), not a second `cut` field. The kernel's paged path (`planPagedExport` and the pdf and pptx branches of `exportRoadmap`) takes `windows: Window[]`, staging and planning each and concatenating their pages under one scale (D11); every surface passes a list of one. The format gate and messages take the option name, so `from` and `until` share one list of drawn formats.
Deferred, with trigger: `--split-at` on the surfaces, unless Q2 brings it in as m4; see [Defer](#defer).

## Shape of the change

| Surface | Before | After |
|---|---|---|
| CLI | `--until <YYYY-MM-DD>` caps the axis's end | also `--from <YYYY-MM-DD>` moves its start; `--from -` clears a config value |
| Config file | top-level `until:` | also top-level `from:` (drawn formats only) |
| MCP | `render_roadmap`, `export_roadmap` take `until` | both also take `from`; `get_capabilities` adds `fromFormats` |
| VS Code | `nowline.preview.until` | also `nowline.preview.from`; the preview's More menu edits both live |
| MCP in-chat app | renders the tool's arguments | its More menu edits From and Until live |
| Embed | neither bound (the cut is stubbed out of the bundle) | `from` and `until` in `initialize()` and `render()`, `data-from` and `data-until` per diagram |
| Action | `until` input | also `from` |
| Browser pipeline | `until` in `renderSource`'s options | also `from` |
| Layout | `LayoutOptions.until`; model `cut?: { side: 'right', x, date, ... }`; `cutRight` flags | also `LayoutOptions.from`; `cut` becomes a window (D5); `cutLeft` flags beside `cutRight` |
| Export kernel | `RenderInputs.until`; the paged path plans one stage | also `RenderInputs.from`; the paged path plans a list of windows under one scale |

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

Visual change, mocked in `specs/handoffs/render-from-review/` (s1 makes them from the real build once the shift is chosen; the Owner's agreement on these mockups is the gate, `AGENTS.md` "Visual changes"). It mirrors render-cutoff.md D4 and rendering.md "Stopping at a date".

| Element | Wholly before the start bound | Crossing it |
|---|---|---|
| The axis | starts at the start bound; a partial first column keeps its label, centred in what is left, when it fits, and drops it otherwise | n/a |
| The cut line | one dashed vertical line, the right cut line's stroke (`PAGE_BREAK_DASH`, `data-layer="cut"`, `data-cut="left"`), at the axis start, from the top of the head band to the chart's foot, drawn only when a left cut happens | n/a |
| Item bar | left out, with its pins, chips and footnote numbers | cut straight through: square left corners and no left stroke, its top and bottom strokes running to the cut line (`data-cut="left"`); the progress strip is measured from the bar's true start, so a bar 70% done whose first weeks are hidden shows the rest; the caption, link icon and `after:` glyph move to the visible part, refitted to its width as a right-clipped bar's in-bar caption is (Q1 for a sliver) |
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

### D7. Formats

The same as `until` (render-cutoff.md D5), from one list: svg, png, pdf, pptx, html and `--serve` draw the window; xlsx, msproj, mermaid, json and `nowline` refuse `--from` with `nowline: --from applies to svg, png, pdf, pptx and html, not xlsx.` A config file's `from:` is not read for those formats. `UNTIL_FORMATS` becomes the shared `WINDOW_FORMATS` (the old name kept as an alias while #428's readers move), and the message helper takes the option name.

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

The preview shell (`@nowline/preview-shell`) is the toolbar VS Code's preview and the MCP in-chat app share. Its More menu gains two rows under Now, in the shape Now has (`specs/handoffs/render-from-review/5-ui-mock.png`):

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

Built now, used by one window until `--split-at` arrives (End state, Q2). The kernel's pdf and pptx branches take `windows: Window[]` (default: the one window from `from` and `until`). Each window is staged and laid out; `planPagedExport` plans them together with **one** scale, the smallest any window needs, so a week is the same width on every page of the file and text never shrinks below the floor; their pages concatenate in window order into one `exportPdf` or `exportPptx` call, which already take a list of page SVGs. A one-window list gives today's output byte for byte.

## Defer

- **`--split-at <date>[,<date>...]` on the surfaces**: the End state's one-file export, on D11's seam. Trigger: Q2's answer, or a request.
- **Extending the axis left of the roadmap's start** (aligned windows across files): `from` only trims. Trigger: a request for aligned windows.
- **Equal head bands across a set of views.** Each view packs only its own markers, so a marker-heavy piece can have a taller head band and pages laid side by side step at the chart top. Trigger: a complaint from someone tiling views. D11's one-file export may want it first.
- **Automatic time-axis paging** (one page per quarter): a way to pick split dates on D11. Trigger: a request to split automatically.
- **Repacking rows** after a cut. Trigger as render-cutoff.md's.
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
- `.changelog/feature-m4.23-render-from.txt` (m1.s6), `.changelog/feature-m4.23-from-surfaces.txt` (m2.s4), `packages/vscode-extension/.changelog/feature-m4.23-from-surfaces.txt` (m2.s2), `packages/vscode-extension/.changelog/feature-m4.23-window-controls.txt` (m3.s2)
- `specs/handoffs/render-from-review/` (s1, s6, m3.s1): review images, deleted in each PR's last commit

Modifies:
- m1.s2: `packages/layout/src/{layout,types,index,layout-insights,axis-columns}.ts`, `packages/layout/src/phases/{date-window,measure,finalize,cut}.ts`, `packages/layout/test/{cutoff,finalize-coverage}.test.ts`, `packages/layout/test/finalize-coverage.json`
- m1.s3: `packages/renderer/src/svg/{item,swimlanes,include-region,edges,page,waves,timeline,render,primitives}.ts`, `packages/renderer/test/cutoff.test.ts`
- m1.s4: `packages/export/src/index.ts`, `packages/renderer/src/stage.ts`, `packages/renderer/test/stage.test.ts`
- m1.s5: `packages/cli/src/cli/{argv-options,args,options,help}.ts`, `packages/cli/src/commands/{render,serve,config}.ts`, `packages/config/src/{option-docs,export-options,load-config,index}.ts`, `packages/nowline-action/{action.yml,README.md}`, `packages/nowline-action/src/{flags,inputs}.ts`, `packages/nowline-action/test/flags.test.ts`, `packages/cli/man/{nowline.1,nowline.5}`, `packages/cli/man/fr/{nowline.1,nowline.5}`, `packages/cli/README.md`, `packages/cli/test/cli/options.test.ts`, `packages/config/test/{export-options,option-docs}.test.ts`, `specs/cli.md`
- m1.s6: `packages/integration-tests/test/cutoff.test.ts`, `specs/{rendering,render-cutoff,milestones,render-from}.md`
- m2.s1: `packages/mcp/src/{server,capabilities,schemas,options}.ts`, `plugins/nowline/skills/roadmap/SKILL.md`, `packages/mcp/src/generated/skills.ts`, `packages/mcp/README.md`, `packages/mcp/test/mcp.smoke.test.ts`, `specs/mcp.md`
- m2.s2: `packages/browser/src/pipeline.ts`, `packages/browser/test/pipeline.test.ts`, `packages/vscode-extension/{package.json,README.md}`, `packages/vscode-extension/src/preview/{option-resolver,preview-panel,render-pipeline}.ts`, `packages/vscode-extension/src/export/{export-targets,in-process}.ts`, `packages/vscode-extension/src/extension.ts`, `packages/vscode-extension/test/{option-resolver,export-config}.test.ts`, `specs/ide.md`
- m2.s3: `packages/embed/src/{index,pipeline,auto-scan}.ts`, `packages/embed/scripts/{bundle,check-size}.mjs`, `packages/embed/README.md`, `specs/embed.md`, `specs/handoffs/embed-bundle-size-review.md`
- m2.s4: `specs/{milestones,render-from}.md`
- m3.s1: `packages/preview-shell/src/{markup,mount,styles,apply-result,index}.ts`, `packages/preview-shell/test/` (guess: the mount tests)
- m3.s2: `packages/vscode-extension/src/preview/{preview-panel,webview/entry}.ts`, `packages/mcp/src/ui/{entry,payload}.ts`, `packages/preview/src/{controller,index}.ts` (guess), `specs/{ide,mcp}.md`
- m3.s3: `specs/{milestones,render-from}.md`

## Execution

Recommended: personal-plan-orchestrate, Opus high, three PRs: m1 `[study]` (layout, renderer, kernel seam, CLI), m2 `[check]` (MCP, VS Code settings, browser pipeline, embed), m3 `[check]` (the live controls). 13 steps (2 deep, 9 exec, 2 fast), no [xdeep]. Rule 2: well past 400 lines and a `[study]` area beside `[check]` ones. The run branch is cut from `feature/m4.21-cutoff-surfaces` and PR 1 bases on it until #428 merges, then retargets to `main` (a deviation from the plan standard's cut-from-`main`, logged by the root). The spec PR alone goes to `main`. s1 stops for the visual gate once the real build replaces the mockups.
Runner-up: this session (Execute), Opus high, as one PR stacked on #428. Saves the root's overhead (about $10) but makes one very large review.

## PRs

| # | PR | Branch | Base | Steps | Tier, risk | State | Driver |
|---|---|---|---|---|---|---|---|
| 1 | - | `feature/m4.23-render-from` | `feature/m4.21-cutoff-surfaces`, then `main` | m1.s1-s6 | `[study]` | - | |
| 2 | - | `feature/m4.23-from-surfaces` | `feature/m4.23-render-from` | m2.s1-s4 | `[check]` | - | |
| 3 | - | `feature/m4.23-window-controls` | `feature/m4.23-from-surfaces` | m3.s1-s3 | `[check]` | - | |

## Decision log

None yet.

## Deviations

None yet.

## Check-in queue

None yet.

## Steps

### ⬜ m1 - Start a render at a date on the CLI

`nowline <file> --from <date>` (or the config's `from:`), alone or with `--until`, draws svg, png, pdf, pptx and html windowed, in the CLI, `--serve` and the action.

#### ⬜ s1 - [deep] Design check and the visual gate

Read placement for every read of the chart's origin or an absolute x (`phases/place.ts`, `nodes/`, `item-bar-geometry.ts`, `axis-columns.ts`, lane-tab geometry) and decide D4's (a) or (b), recording the choice and every clamp found in Deviations; confirm D5 against every reader of `cut`. The Owner agreed the mockups in `specs/handoffs/render-from-review/` (or record what changed): once s2 and s3 draw the real thing, re-render the same fixtures (`tests/cutoff-crossings.nowline` with `--from 2026-02-16`, its three pieces, `examples/showcase.nowline` with `--from 2026-02-15`, and the one-bar close-up) and check them against the mockups. Checkpoint: D6 as agreed is the shape s2 and s3 build.

#### ⬜ s2 - [deep] Layout: the start bound and the window

`LayoutOptions.from?: Date` (`layout.ts`) and its errors (after the natural end, after `until`) as typed layout errors; the start bound in `resolveDateWindow` beside `resolveCutoff`; `measure.ts` fitting the width to the visible window; the shift by D4's chosen way; the left cut in `cut.ts` (part a and part b) over every entity in D6, sharing one pass with the right cut; `PositionedCut` as D5's window and `cutLeft` flags in `types.ts`, with the right cut's readers moved to `cut.right`; the partial first column (`axis-columns.ts`); the now-pill row not reserved for a hidden now-line; insights before the cut and `NL.W1000` suppressed for the bound; Q1's sliver rule on both sides. Checks: `packages/layout/test/start-bound.test.ts`, one case per D6 row, under `weeks` and `months` scales and `calendar:business` (a weekend `--from`), both bounds on one render, a bound on or before the natural start giving a deep-equal model, the two errors, the every-item notice, the shift invariant on a few fixtures; `cutoff.test.ts` green against `cut.right`; `finalize-coverage.json` updated.

#### ⬜ s3 - [exec] Renderer: the left cut line and open left ends

The cut line at the axis start (`page.ts`, beside the right one); open left ends on bars with the progress strip from the true start (`item.ts`), container bodies and their header brackets, lane utilization, include-region borders (`openBorder` gains a left side); edge stubs entering at the cut with their head (`edges.ts`); wave columns with no left boundary (`waves.ts`); `data-cut="left"` and `"both"`. No `cut` gives byte-identical output; `cut.right` alone gives #428's output. Checks: `packages/renderer/test/start-bound.test.ts` (one assertion per drawn edge kind), `renderer/test/cutoff.test.ts` green; pptx translation of the left dashed edges checked as the right ones are.

#### ⬜ s4 - [exec] Kernel: the input, the windows seam and the messages

`RenderInputs.from` (`packages/export/src/index.ts`), its key in `STAGE_LAYOUT_KEYS` and `StageLayout` (`renderer/src/stage.ts`); `WINDOW_FORMATS` with the `UNTIL_FORMATS` alias and a message helper taking the option name; the after-end and after-until errors and the every-item notice through `onNotice`; D11's seam: `planPagedExport` over a list of windows with one shared scale, the pdf and pptx branches staging each and concatenating pages, a list of one from `from` and `until`. Checks: `packages/integration-tests/test/export-from.test.ts` (each format, both bounds, the errors, the notice; a hand-built three-window list into one pdf and one pptx with one scale across pages and the pages in order; one window byte-identical to before), a stage made without `from` not reused with it, `planPages` on a windowed model giving `k` at least the full model's.

#### ⬜ s5 - [exec] CLI, config file and action

`--from` in `argv-options.ts`, `args.ts`, `options.ts` (`CLI_OPTION_SPECS` with `rcKey: 'from'` and the `-` sentinel, `FLAG_NAMES`), the format check and the from-after-until check in `assertExportSettingsValid`; `render.ts`, `serve.ts` and `config.ts` passing it; `option-docs.ts`, `export-options.ts`, `load-config.ts`; `help.ts` with D2's wording beside `--start`; the action's `from` input (`flags.ts`, `inputs.ts`, `action.yml`, `README.md`). Docs: `specs/cli.md`, `packages/cli/man/nowline.1` and `nowline.5` with `fr/` carried over and restamped (`translation-parity.test.ts`), `packages/cli/README.md`. Checks: `packages/cli/test/integration/cli.from.test.ts` (parsing, `-`, the config key, flag over config, every message in D8, the format gate, `--serve`, `--from` with `--start`: refused on msproj, the bound applied on svg), `options.test.ts`, `flags.test.ts`, `make lint` (flag parity, man lint).

#### ⬜ s6 - [exec] Corpus test, fixture, specs and the after images

Extend `packages/integration-tests/test/cutoff.test.ts` over every `examples/` and `tests/` fixture: (1) `from` on the natural start is byte-identical to no `from`; (2) at the window's third points no drawn x leaves the canvas, nothing before the bound is drawn, and every item ending on or after it is; (3) without `--width`, every kept element's x is its full-render x minus one constant per fixture; (4) the three pieces of Goal agree on every kept item's row y; (5) paged pptx `k(window) >= k(full)`. New fixture `tests/start-bound-crossings.nowline` (bars, a group and a parallel across the bound, an arrow from an item before it, a wave across it, a footnote only on a dropped item, a milestone on the bound, a progress bar whose done part is hidden, a sliver for Q1). Specs: `rendering.md` "Stopping at a date" becomes "Windowing the time axis", `render-cutoff.md`'s End state and Defer point here, `milestones.md` an m4.23 entry. `.changelog/feature-m4.23-render-from.txt` (`added`, CLI and action). Before and after from the real build for s1's fixtures and every other diagram whose render changed (none without `from`, unless Q1 changes `until`'s slivers), embedded in the PR description by commit SHA; the review folder is deleted in the PR's last commit.

### ⬜ m2 - Every surface

MCP, VS Code settings, the browser pipeline and the embed take `from` in the shape the CLI does.

#### ⬜ s1 - [exec] MCP

`from` on `render_roadmap` and `export_roadmap` (`server.ts`, `schemas.ts`, `options.ts`), passed to the kernel; the drawn-only error; `fromFormats` in `get_capabilities`; the agent skill's three-piece example (`plugins/nowline/skills/roadmap/SKILL.md`, regenerated `packages/mcp/src/generated/skills.ts`); `specs/mcp.md`, `packages/mcp/README.md`. Checks: `packages/mcp/test/render-from.test.ts` (both tools, both bounds, the errors, config `from:` read from `--root`), `mcp.smoke.test.ts`.

#### ⬜ s2 - [exec] VS Code settings and the browser pipeline

`from` in `@nowline/browser`'s `renderSource` options; `nowline.preview.from` in `package.json`, `option-resolver.ts`, the preview payload (`preview-panel.ts`, `render-pipeline.ts`) and the export path (`export-targets.ts`, `in-process.ts`), drawn formats only, an untouched setting deferring to the config file; the errors as the preview's error over the last good render. Docs: `specs/ide.md`, `packages/vscode-extension/README.md`, its changelog fragment. Checks: `packages/vscode-extension/test/from.test.ts`, option-resolver and export-config tests, `packages/browser/test/pipeline.test.ts`.

#### ⬜ s3 - [exec] Embed

Take the cut out of the bundle's stub list (`scripts/bundle.mjs`, `stub-layout-cut`) and measure the cost against `check-size.mjs`'s budget, recording it in `specs/handoffs/embed-bundle-size-review.md`; `from` and `until` in `initialize()` and `render()` (`index.ts`, `pipeline.ts`); `data-from` and `data-until` read by the auto-scan, winning over `initialize()`, with a `MutationObserver` re-rendering a diagram when either changes (`auto-scan.ts`); the errors shown as the embed's error block. Docs: `packages/embed/README.md`, `specs/embed.md`. Checks: `packages/embed/test/window.test.ts` (options, attributes, attribute change re-renders, the errors), the bundle-size gate. If the cut costs more than the budget's headroom, stop and park it for the Owner with the measured number.

#### ⬜ s4 - [fast] Changelog and milestone

`.changelog/feature-m4.23-from-surfaces.txt` (`added`: MCP and embed); `milestones.md` m4.23 updated; this spec's Status.

### ⬜ m3 - Live window controls

The preview's More menu edits From and Until and re-renders at once, in VS Code and in the MCP in-chat app.

#### ⬜ s1 - [exec] Preview shell: the From and Until rows

Two rows under Now in `markup.ts`, sharing Now's calendar picker with a Clear action (`mount.ts`); `from` and `until` in `ViewOptionsOverrides` and the baseline, through `apply-result.ts` to the render call; Reset back to the baseline; the error path keeping the last good render and marking the row (`styles.ts`); Export... using the window on screen. Before and after of the menu from the real build, as `5-ui-mock.png` shows it. Checks: `packages/preview-shell/test/window-controls.test.ts` (rows render with the baseline, choosing re-renders with the override, Clear and Reset, an invalid window keeps the last render).

#### ⬜ s2 - [exec] Wire it in VS Code, the MCP app and the standalone preview

VS Code's webview passes `nowline.preview.from` and `until` as the baseline and the overrides to the render (`preview-panel.ts`, `webview/entry.ts`); the MCP app passes the tool's arguments as the baseline (`ui/entry.ts`, `ui/payload.ts`); `@nowline/preview` if it mounts the shell (`controller.ts`). Docs: `specs/ide.md`, `specs/mcp.md`, the VS Code changelog fragment. Checks: the extension's preview tests and the MCP UI payload tests with an override set.

#### ⬜ s3 - [fast] Milestone

`milestones.md` m4.23 marked implemented; this spec's Status.

## Open questions

- **Q1. A cut bar too narrow for its caption.** The mockups show it on both sides: with `--until 2026-02-15` (as built in #427) a bar with a few days left before the cut draws "B… t…", and the left cut would do the same to a bar with a few days after it. (a) Spill it (Recommended): when the visible part is narrower than the caption's minimum (the width at which placement spills a whole bar's caption, `OVERFLOW_LABEL_MIN_WIDTH_PX` or kin), the caption spills as a short bar's does: right of the bar on a left cut, and past the cut line into the 160 px overhang on a right cut, the "labels extend over the cut" you described. Changes `--until`'s render of such bars, so it's a visual change in PR 1. (b) Keep the ellipsis on both sides, consistent with what shipped.
- **Q2. `--split-at` now or later.** The seam (D11) is in m1 either way. (a) Later (Recommended): the pieces as separate files cover the need today, and the one-file export wants equal head bands, which is its own design. (b) Now, as m4: `--split-at <date>[,<date>...]` on the CLI, config (`split-at:`), action, MCP and VS Code export, pdf and pptx only, about $15 more and a fourth PR.
