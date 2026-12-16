# Start a render at a date

Status: draft, 2026-12-16. Next: the Owner's review. Owner: needed, approval.
Run branch: `claude/peaceful-euler-86g8ou`
Root: none yet
Handle: curlew
Budget: about $40 for the run (API-equivalent). Spent: none.

Milestone **m4.23** in [`milestones.md`](./milestones.md). Depends on m4.21 ([`render-cutoff.md`](./render-cutoff.md), run `godwit`): `--from` is the left half of the cut `--until` made, and reuses its cut phase, its cut line, its open-edge drawing and every surface it threaded `until` through. It builds on `feature/m4.21-cutoff-surfaces` (lolay/nowline#428), which is open against `main`.

## Goal

A drawn render can start at a date. `nowline roadmap.nowline --from 2027-07-01 -o h2.svg` schedules and lays out the whole roadmap as usual, then draws only what falls on or after July 1: the axis starts there, the canvas narrows, a bar that started earlier begins at the date open on the left, and anything that finished earlier is left out. With `--until` beside it, a render is a window: a wide roadmap prints in three pieces the author chooses,

```
nowline roadmap.nowline --until 2027-04-30                   -o part1.pdf
nowline roadmap.nowline --from 2027-05-01 --until 2027-08-31 -o part2.pdf
nowline roadmap.nowline --from 2027-09-01                    -o part3.pdf
```

and the three agree on every date and every row, because the full schedule and the full row packing run before anything is cut. The `.nowline` file never changes (principles.md: the file is the product, this is a view of it). Breaks are explicit: the author knows where a wide roadmap should split, so there is no automatic time-axis paging here (Defer).

It's a render option in the same shape as `until` on every surface: a CLI flag, a config key, MCP arguments, a VS Code setting, a GitHub Action input and the browser pipeline. The drawn formats (svg, png, pdf, pptx, html) honour it; xlsx, msproj, mermaid, json and `nowline` refuse it.

Every merge is the Owner's (`AGENTS.md`).

## End state

Known: partial
Where this goes: a drawn view is bounded on both sides of the time axis by dates the reader picks. The likely next steps are time-axis paging (one page per quarter, a set of views made in one run, deferred since m4.19) and equal head bands across a set of views.
Reuse goals: the cut is one finalize phase that cuts either side or both; paging reuses it once per page with the shared scale. The surfaces' option threading treats `from` and `until` as one window, so paging adds a list of windows, not a third option.
Built for it now (under ~10% extra): `PositionedCut` becomes a two-sided window (D5) rather than a second `cut` field, so a page of a time-paged export is one value of it. The kernel's format gate and messages take the option name, so `from` and `until` share one list of drawn formats.
Deferred, with trigger: see [Defer](#defer).

## Shape of the change

| Surface | Before | After |
|---|---|---|
| CLI | `--until <YYYY-MM-DD>` caps the axis's end | also `--from <YYYY-MM-DD>` moves its start; `--from -` clears a config value |
| Config file | top-level `until:` | also top-level `from:` (drawn formats only) |
| MCP | `render_roadmap`, `export_roadmap` take `until` | both also take `from`; `get_capabilities` adds `fromFormats` |
| VS Code | `nowline.preview.until` | also `nowline.preview.from`, read by the preview and by Export... for drawn formats |
| Action | `until` input | also `from` |
| Browser pipeline | `until` in `renderSource`'s options | also `from` |
| Layout | `LayoutOptions.until`; model `cut?: { side: 'right', x, date, ... }`; `cutRight` flags | also `LayoutOptions.from`; `cut` gains the left bound (D5); `cutLeft` flags beside `cutRight` |
| Export kernel | `RenderInputs.until` | also `RenderInputs.from`, in `STAGE_LAYOUT_KEYS` |

With `from` unset, or on or before the axis's natural start, every render stays byte-identical. That is the run's main invariant, and the corpus test checks it beside `until`'s.

## Design

### D1. A render option, not DSL

`from` changes what is drawn, never what is scheduled, for the reasons `until` is one (render-cutoff.md D1): views of one file must agree on every date. Specs call `from` "the start bound" and the pair "the window"; "the cutoff" stays `until`'s.

### D2. Not `start`: three different starts

The repo already has two things called start, and `--from` must not be read as either:

| Name | What it sets | Effect of `--from` on it |
|---|---|---|
| `roadmap ... start:YYYY-MM-DD` (DSL) | the schedule's day zero: every relative date counts from it, anchors and dated milestones must fall on or after it (dsl.md "Roadmap `start:`") | none. The schedule runs from `start:` as always; `--from` only hides what lies before its date. A `--from` on or before `start:` is no cut at all (D6). |
| `--start <YYYY-MM-DD>` (CLI, action `start`) | MS Project's project start date, msproj output only | none: msproj refuses `--from` (D7), so the two never apply to one output. `--start` with a drawn format stays ignored, as today. |
| `--from <YYYY-MM-DD>` (new) | the first day a drawn render shows | n/a |

Consequences the run keeps:

- The flag is `--from`, never `--start-*` or `--begin`: the user named it, it pairs with `--until` in plain English, and it can't be mistaken for msproj's `--start`.
- `--help`, the man pages, `--print-config` and the action README say "first day drawn" for `--from` and "MS Project start date" for `--start`, each line naming the other's difference in a few words, so a reader scanning flags can't swap them. The config key is `from:`, top level, beside `until:`; there is no config `start:` (it's flag-only) to collide with.
- The DSL keeps sole ownership of the schedule's start. Moving the schedule (render a plan as if it began later) is a different feature and out of scope.

### D3. The date

`--from <YYYY-MM-DD>`, **inclusive**: the date is the first day drawn, and the axis starts where that day starts. Inclusive on both bounds makes adjacent views meet at a period boundary with no arithmetic: `--until 2027-06-30` and `--from 2027-07-01` share no day and skip none, and a milestone dated on either bound is drawn in that view.

- The value is a real calendar day, the check `--until` and `--start` use (`isRealIsoDate`). No instants, no relative forms (Defer). `-` means unset.
- Under `calendar:business` with non-working days hidden, a weekend `--from` starts the axis at the next working day, at the same x as Monday's start. Under `non-working:show` the weekend draws.
- `--from` equal to `--until` draws one day.

### D4. Schedule first, cut second

The same order as `until` (render-cutoff.md D3), with the left bound added:

1. `scheduleRoadmap` is unchanged.
2. `computeDateWindow` keeps the natural window; `resolveDateWindow` resolves the start bound against it beside the cutoff: the visible window's start is `from` (moved on to the next working day when hidden), and its day count is `from` to the visible end (`until + 1`, else the natural end).
3. `measureRoadmap` fits `--width` to the visible window, both bounds counted, so a window of a wide roadmap uses the whole width it was given.
4. Placement and rows run on the full roadmap. Rows are **not repacked**, so the three views in Goal line up row for row.
5. The cut phase (`phases/cut.ts`) drops what lies wholly before the start bound, clips what crosses it, and flags each clipped left edge, in the same two parts as the right cut (part a on the placement, part b after the footnote panel), and in the same pass as the right cut when both are set.
6. Without `--width`, every kept element has its full-render x shifted left by one constant, `x(from) - originX`: the visible window starts at the chart's origin, where the uncut axis starts. A corpus property test checks this.

**How the shift is made (s1 decides, s2 builds).** Two ways, with the recommendation going into s1:

- (a) **Place on a shifted scale (Recommended).** The time scale's origin moves to `from`: `scale.forward(from) = originX`, and every date before it maps left of the origin. Placement, row packing and caption spills depend only on x differences, so they come out as the full render's translated, and every later finalize step (ticks, waves, edges, now-line, markers) reads the same scale with no change. The cut then works at `originX`, the mirror of the right cut at the axis end. Risk: any place placement clamps to the chart's origin or reads an absolute x (a caption or overflow label kept inside the chart's left edge, a lane tab's reserve). s1 lists every such place and proves (a) holds or records a deviation.
- (b) **Place on the natural scale, translate after.** Cut at `x(from)`, then move every x of the model left. Simple to reason about, but it needs a translate-x walker over every positioned type (the model has only y walkers today, `translate*Y` in f7), and a field added later and missed by it draws in the wrong place with no test failing. Runner-up, if (a) fails s1.

Layout insights read the model before the cut, as under `until`. `NL.W1000` (the now-line is out of range) is not raised when the start bound is why today isn't drawn.

### D5. The model

`PositionedRoadmap.cut` (render-cutoff.md) holds one side today: `{ side: 'right', x, date, naturalEndDate, insights... }`. With both bounds possible on one render it becomes a window:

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

`side`, `x`, `date` and `naturalEndDate` move under `right`. The positioned model isn't a published contract (the AST JSON is; architecture.md), its consumers are the renderer, the exporters and the kernel in this repo, and pre-1.0 the change is made in one PR across them. Entities gain `cutLeft` beside `cutRight`: an item's `cutLeft` keeps the bar as it was before the left clip, as `CutBar` does on the right, so the renderer can draw a progress strip measured from the bar's true start.

### D6. What draws at the start bound

Visual change: s1 shows mockups of this table and stops for the Owner's agreement before any of it is built (`AGENTS.md` "Visual changes"). The table is the recommendation going into that gate; it mirrors render-cutoff.md D4 and rendering.md "Stopping at a date".

| Element | Wholly before the start bound | Crossing it |
|---|---|---|
| The axis | starts at the start bound; the first column may be partial, labelled by the rule an explicit `length:`'s partial last column follows (`axis-columns.ts`) | n/a |
| The cut line | one dashed vertical line (`PAGE_BREAK_DASH`, `data-layer="cut"`, `data-cut="left"`) at the axis start, the chart's full height, drawn only when a left cut happens | n/a |
| Item bar | left out, with its pins, chips and footnote numbers | starts at the cut with square left corners and no left stroke (`data-cut="left"`); its progress strip is measured from the bar's true start, so a bar 60% done whose first 40% is hidden shows the rest of its progress; the caption, the link icon and the `after:` glyph move to the visible part, refitted to its width (ellipsized as a clipped bar's in-bar caption is on the right) or spilled right as placement would spill it |
| Group, parallel | left out with everything in it | body open on the left; its header title moves to start at the cut, so the reader sees whose body it is |
| Milestone, anchor | left out with its cut line, label and slack arrows | n/a (a point); one dated on the start bound is drawn |
| Dependency arrow | left out when its target is before the bound | one whose source is before it and target after it enters at the cut with its head, as a paged export draws an arrow on its target's page (`data-layer="edge-stub"`) |
| Now-line | not drawn when today is before the bound | n/a |
| Wave | left out of the strip, the columns and the legend | column and strip cell clipped; no left boundary line |
| Non-working band, working-exception label | left out | clipped |
| Swimlane | kept, even when empty, with its tab, owner and badge, which stay where they are left of the axis | utilization segments clipped |
| Include region | kept, as a lane is | left border open, its label tab kept where it is |
| Footnote entry | left out when every entity it is on is left out; the others keep their numbers | kept |

With both bounds set, an entity can be clipped on both sides: a bar running the whole window draws open at both ends.

### D7. Formats

The same as `until` (render-cutoff.md D5), and from one list: svg, png, pdf, pptx, html and `--serve` draw the window; xlsx, msproj, mermaid, json and `nowline` refuse `--from` with `nowline: --from applies to svg, png, pdf, pptx and html, not xlsx.` A config file's `from:` is not read for those formats. `UNTIL_FORMATS` becomes the shared `WINDOW_FORMATS` (the old name kept as an alias while #428's consumers move), and the message helper takes the option name.

### D8. Validation, messages and interactions

- **A malformed date**: exit 2, `nowline: --from must be YYYY-MM-DD, a real calendar date`.
- **On or before the axis's natural start** (`start:`, else the now-line date): no cut, no message, byte-identical. `--from` never extends the axis left (Defer). This mirrors an `until` on or after the natural end.
- **After the axis's natural end**: exit 2, `nowline: --from 2028-03-01 is after the roadmap's end, 2027-12-31`. Checked after scheduling and f2's extension, as a typed layout error the kernel maps, like `CutoffBeforeStartError`. MCP returns it as a tool error; VS Code shows it as the preview's error over the unwindowed preview.
- **After `--until`**: exit 2, `nowline: --from 2027-07-01 is after --until 2027-06-30`. Checked where both are known (the CLI's option resolution, the kernel for MCP and VS Code), before layout. The message says which source each came from when one is the config file's (`until: in .config/nowline.yaml`).
- **Leaves out every item** (every item ends before the bound, but a marker or the now-line keeps the axis long enough): a notice through `onNotice`, so `--strict` doesn't fail on it: `--from 2027-11-01 is after every item's end; only the axis and lanes are drawn.`
- **`--now`**: sets today. A today before `--from` draws no now-line. When the roadmap has no `start:`, `--now` is also the schedule's start, so `--from` before it is no cut.
- **`--width`**: fits the visible window (D4 step 3).
- **Paging**: `planPages` and `paginate` read the narrower model, so the width fit `k` rises; the corpus test checks `k(window) >= k(full)`.

### D9. Surfaces

| Surface | Name | Notes |
|---|---|---|
| CLI | `--from <date>`, `--from -` | render and `--serve`; `CLI_OPTION_SPECS` entry with `rcKey: 'from'`; `FLAG_NAMES`; checked by `assertExportSettingsValid` with the format |
| Config file | `from:` (top level) | `--print-config` documents it from its option spec, beside `until:` |
| MCP | `from` on `render_roadmap` and `export_roadmap` | a string, as `until`; the drawn-only error; `get_capabilities` adds `fromFormats` (additive; `untilFormats` stays); the agent skill shows the three-view example |
| VS Code | `nowline.preview.from` | empty means unset; preview and Export... for drawn formats; an untouched setting defers to the config file |
| GitHub Action | `from` input | passed only when set, so an older `cli-version` never sees it; flag-parity lint |
| Browser pipeline | `from` in `renderSource`'s options | the embed's `initialize()` still doesn't offer either bound (Defer) |
| Export kernel | `RenderInputs.from?: Date` | in `STAGE_LAYOUT_KEYS` and `StageLayout` |

The OSS/Pro contract ([`mcp-tool-names.md`](./mcp-tool-names.md)) allows an additive argument pre-1.0.

## Defer

- **Extending the axis left of the roadmap's start** (aligned windows across files): `from` only trims. Trigger: a request for aligned windows.
- **Equal head bands across a set of views.** Each view packs only its own markers, so a marker-heavy third can have a taller head band than its neighbours, and pages laid side by side step at the chart top. Trigger: a complaint from someone tiling views.
- **Time-axis paging** (`--pages` along time, or a list of windows in one run): still deferred from m4.19. Trigger: a request to split automatically.
- **Repacking rows** after a cut. Trigger as render-cutoff.md's.
- **Relative and period forms** (`2027-Q3`, `-3m`). Trigger: a request.
- **The embed's `initialize({ from, until })`**. Trigger: an embed user asks.

## Shape

Creates:
- `packages/layout/test/start-bound.test.ts` (m1.s2): one case per D6 row, both bounds together, the shift invariant
- `packages/renderer/test/start-bound.test.ts` (m1.s3)
- `packages/cli/test/integration/cli.from.test.ts` (m1.s5)
- `packages/integration-tests/test/export-from.test.ts` (m1.s4)
- `packages/mcp/test/render-from.test.ts` (m2.s1)
- `packages/vscode-extension/test/from.test.ts` (m2.s2)
- `tests/start-bound-crossings.nowline` (m1.s6): one fixture that stresses the left cut
- `.changelog/claude-peaceful-euler-86g8ou.txt` (m1.s6), `packages/vscode-extension/.changelog/claude-peaceful-euler-86g8ou.txt` (m2.s2)
- `specs/handoffs/render-from-review/` (m1.s1, m1.s6): review images, deleted in the PR's last commit

Modifies:
- m1.s2: `packages/layout/src/{layout,types,index,layout-insights,axis-columns}.ts`, `packages/layout/src/phases/{date-window,measure,finalize,cut}.ts`, `packages/layout/test/{cutoff,finalize-coverage.test}.ts`, `packages/layout/test/finalize-coverage.json`
- m1.s3: `packages/renderer/src/svg/{item,swimlanes,include-region,edges,page,waves,timeline,render,primitives}.ts`, `packages/renderer/test/cutoff.test.ts`
- m1.s4: `packages/export/src/index.ts`, `packages/renderer/src/stage.ts`, `packages/renderer/test/stage.test.ts`
- m1.s5: `packages/cli/src/cli/{argv-options,args,options,help}.ts`, `packages/cli/src/commands/{render,serve,config}.ts`, `packages/config/src/{option-docs,export-options,load-config,index}.ts`, `packages/nowline-action/{action.yml,README.md}`, `packages/nowline-action/src/{flags,inputs}.ts`, `packages/nowline-action/test/flags.test.ts`, `packages/cli/man/{nowline.1,nowline.5}`, `packages/cli/man/fr/{nowline.1,nowline.5}`, `packages/cli/README.md`, `packages/cli/test/cli/options.test.ts`, `packages/config/test/{export-options,option-docs}.test.ts`, `specs/cli.md`
- m1.s6: `packages/integration-tests/test/cutoff.test.ts`, `specs/{rendering,render-cutoff,milestones,render-from}.md`
- m2.s1: `packages/mcp/src/{server,capabilities,schemas,options}.ts`, `packages/mcp/src/ui/{entry,payload}.ts`, `plugins/nowline/skills/roadmap/SKILL.md`, `packages/mcp/src/generated/skills.ts`, `packages/mcp/README.md`, `packages/mcp/test/mcp.smoke.test.ts`, `specs/mcp.md`
- m2.s2: `packages/browser/src/pipeline.ts`, `packages/browser/test/pipeline.test.ts`, `packages/vscode-extension/{package.json,README.md}`, `packages/vscode-extension/src/preview/{option-resolver,preview-panel,render-pipeline}.ts`, `packages/vscode-extension/src/export/{export-targets,in-process}.ts`, `packages/vscode-extension/src/extension.ts`, `packages/vscode-extension/test/{option-resolver,export-config}.test.ts`, `specs/ide.md`
- m2.s3: `.changelog/claude-peaceful-euler-86g8ou.txt`, `specs/{milestones,render-from}.md`

## Execution

Recommended: this session (Execute), Opus high, as one PR stacked on lolay/nowline#428 (`feature/m4.21-cutoff-surfaces`), on this session's branch. 9 steps (2 deep, 6 exec, 1 fast), no [xdeep]. The ladder's rule 2 would split it into two PRs under personal-plan-orchestrate, as m4.21 did; Execute wins here because the base is an unmerged stack (the orchestrator's run branch and spec PR assume `main`), m4.21 already solved every design question but the left geometry, and m2 is a near-mechanical copy of #428 that the review guide tags `[skim]`. s1 stops for the visual gate before anything is built.
Runner-up: personal-plan-orchestrate, Opus high, two PRs (m1 `[study]`, m2 `[check]`), started once #428 merges to `main`. Better if you want two smaller reviews and can wait for #428; costs the root's overhead (about $10).

## Steps

### ⬜ m1 - Start a render at a date on the CLI

`nowline <file> --from <date>` (or the config's `from:`), alone or with `--until`, draws svg, png, pdf, pptx and html windowed, in the CLI, `--serve` and the action.

#### ⬜ s1 - [deep] Design check and the visual gate

Read placement for every read of the chart's origin or an absolute x (`phases/place.ts`, `nodes/`, `item-bar-geometry.ts`, `axis-columns.ts`, lane tabs in `swimlanes`' geometry) and decide D4's (a) or (b), recording the choice and every clamp found in Deviations; confirm D5 against the renderer's and exporters' reads of `cut`. Then the gate, as `AGENTS.md` "Visual changes" says: render three fixtures on the base commit and pair each with an `After (mockup)` (a throwaway hack, reverted after), one window each through bars, groups, arrows, waves and a footnote: `examples/showcase.nowline` with `--from`, `tests/waves-parallel-group.nowline` with `--from`, and `tests/cutoff-crossings.nowline` with both bounds. Each pair in one PNG via `montage`, laid out by the iPhone Duo score, committed under `specs/handoffs/render-from-review/`, with its `.nowline` excerpt. **Stop for the Owner's agreement.** Checkpoint: D6 as agreed is the shape s2 and s3 build.

#### ⬜ s2 - [deep] Layout: the start bound and the window

`LayoutOptions.from?: Date` (`layout.ts`) and its errors (after the natural end, after `until`) as typed layout errors; the start bound in `resolveDateWindow` (`date-window.ts`) beside `resolveCutoff`; `measure.ts` fitting the width to the visible window; the shift by D4's chosen way; the left cut in `cut.ts` (part a and part b) over every entity in D6, sharing one pass with the right cut; `PositionedCut` as D5's window and `cutLeft` flags in `types.ts`, with the right cut's readers moved to `cut.right`; the partial first column (`axis-columns.ts`); insights before the cut and `NL.W1000` suppressed for the bound (`layout-insights.ts`). Checks: `packages/layout/test/start-bound.test.ts`, one case per D6 row, under `weeks` and `months` scales and `calendar:business` (a weekend `--from`), both bounds on one render, a bound on or before the natural start giving a deep-equal model, the two errors, the every-item-left-out notice, and the shift invariant on a few fixtures; `cutoff.test.ts` still green against `cut.right`; `finalize-coverage.json` updated.

#### ⬜ s3 - [exec] Renderer: the left cut line and open left ends

The cut line at the axis start (`page.ts`, beside the right one); open left ends on bars (with the progress strip from the true start, `item.ts`), container bodies, lane utilization and include-region borders (`openBorder` gains a left side, `include-region.ts`); edge stubs entering at the cut with their head (`edges.ts`); wave columns with no left boundary (`waves.ts`); `data-cut="left"`, and `"both"` for an entity cut on both sides. No `cut` on the model gives byte-identical output; `cut.right` alone gives today's output. Checks: `packages/renderer/test/start-bound.test.ts` (one assertion per drawn edge kind), `renderer/test/cutoff.test.ts` green; pptx translation of the left dashed edges checked as the right ones are.

#### ⬜ s4 - [exec] Kernel: the input, the format gate and the messages

`RenderInputs.from` (`packages/export/src/index.ts`), its key in `STAGE_LAYOUT_KEYS` and `StageLayout` (`renderer/src/stage.ts`); `WINDOW_FORMATS` with the `UNTIL_FORMATS` alias and a message helper taking the option name; the after-end and after-until errors and the every-item-left-out notice through `onNotice`. Checks: `packages/integration-tests/test/export-from.test.ts` (each format, both bounds, the errors, the notice), a stage made without `from` not reused with it, and `planPages` on a windowed model giving `k` at least the full model's.

#### ⬜ s5 - [exec] CLI, config file and action

`--from` in `argv-options.ts`, `args.ts`, `options.ts` (`CLI_OPTION_SPECS` with `rcKey: 'from'` and the `-` sentinel, `FLAG_NAMES`), the format check and the from-after-until check in `assertExportSettingsValid`; `render.ts`, `serve.ts` and `config.ts` passing it; `option-docs.ts`, `export-options.ts`, `load-config.ts`; `help.ts` with D2's wording beside `--start`; the action's `from` input (`flags.ts`, `inputs.ts`, `action.yml`, `README.md`). Docs: `specs/cli.md`, `packages/cli/man/nowline.1` and `nowline.5` with `fr/` carried over and restamped (`translation-parity.test.ts`), `packages/cli/README.md`. Checks: `packages/cli/test/integration/cli.from.test.ts` (parsing, `-`, the config key, flag over config, every message in D8, the format gate, `--serve`, `--from` with `--start` on msproj refused and on svg the bound applied), `options.test.ts`, `flags.test.ts`, `make lint` (flag parity, man lint).

#### ⬜ s6 - [exec] Corpus test, fixture, specs and the after images

Extend `packages/integration-tests/test/cutoff.test.ts` over every `examples/` and `tests/` fixture: (1) `from` on the natural start is byte-identical to no `from`; (2) at the window's third points no drawn x leaves the canvas, nothing before the bound is drawn, and every item ending on or after it is; (3) without `--width`, every kept element's x is its full-render x minus one constant per fixture; (4) the three views of Goal agree on every kept item's row y; (5) paged pptx `k(window) >= k(full)`. New fixture `tests/start-bound-crossings.nowline` (bars, a group and a parallel across the bound, an arrow from an item before it, a wave across it, a footnote only on a dropped item, a milestone on the bound, a progress bar whose done part is hidden). Specs: `rendering.md` "Stopping at a date" becomes "Windowing the time axis" with the left side, `render-cutoff.md`'s End state and Defer point here, `milestones.md` an m4.23 entry, this spec's Status. `.changelog/claude-peaceful-euler-86g8ou.txt` (`added`, CLI and action). Before and after from the real build for s1's fixtures and every other diagram whose render changed (none expected without `from`), embedded in the PR description by commit SHA; the review folder is deleted in the PR's last commit.

### ⬜ m2 - Every surface

MCP, VS Code and the browser pipeline take `from` in the same shape as the CLI.

#### ⬜ s1 - [exec] MCP

`from` on `render_roadmap` and `export_roadmap` (`server.ts`, `schemas.ts`, `options.ts`), passed to the kernel, with the in-chat preview windowed (`ui/entry.ts`, `ui/payload.ts`); the drawn-only error; `fromFormats` in `get_capabilities`; the agent skill's three-view example (`plugins/nowline/skills/roadmap/SKILL.md`, regenerated `packages/mcp/src/generated/skills.ts`); `specs/mcp.md`, `packages/mcp/README.md`. Checks: `packages/mcp/test/render-from.test.ts` (both tools, both bounds, the errors, config `from:` read from `--root`), `mcp.smoke.test.ts`.

#### ⬜ s2 - [exec] VS Code and the browser pipeline

`from` in `@nowline/browser`'s `renderSource` options; `nowline.preview.from` in `package.json`, `option-resolver.ts`, the preview payload (`preview-panel.ts`, `render-pipeline.ts`) and the export path (`export-targets.ts`, `in-process.ts`), drawn formats only, an untouched setting deferring to the config file; the errors shown as the preview's error over the unwindowed preview. Docs: `specs/ide.md`, `packages/vscode-extension/README.md`, `packages/vscode-extension/.changelog/claude-peaceful-euler-86g8ou.txt`. Checks: `packages/vscode-extension/test/from.test.ts`, option-resolver and export-config tests, `packages/browser/test/pipeline.test.ts`.

#### ⬜ s3 - [fast] Changelog and milestone

The MCP entry in `.changelog/claude-peaceful-euler-86g8ou.txt`; `milestones.md` m4.23 marked implemented; this spec's Status.

## Open questions

None. The one call left before building, what the left edge looks like, is s1's visual gate.
