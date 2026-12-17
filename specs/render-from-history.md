# Start a render at a date, and split one into pieces: history

Finished milestones folded out of [`render-from.md`](render-from.md) at its check-ins. Ids are the run's own.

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

## Decision log

- **D1, reversible: PR 1's driver reports `PR 1 reviewed` after its draft round's `/code-review`, not `built` before it.** PR 1 is `[study]`, so PRs 2 and 4 stack on it only once its review has finished (prs.md "Stacks" 1). Undo: none needed; the later PRs would just cut earlier.
- **D2, reversible (PR 1's driver): the embed bundle brought back under budget by moving cut code behind stubs and dropping text.** PR 1 took the embed to 202.43 KB gzipped, over the unchanged 202 KB budget. `6aa78dd` moves the cut's layout helpers into `phases/cut.ts` (behind `stub-layout-cut`), the open-side shapes into a new `renderer/src/svg/cut-shapes.ts` behind a new `stub-renderer-cut-shapes`, and drops the English text of 25 warning and info codes the embed never surfaces (-1.74 KB); 199.84 KB now. m2.s3 un-stubs the cut for the embed and weighs it against this headroom. Undo: revert `6aa78dd`. PR 1. C1.
- **D3, reversible: PR 4 stacks on PR 2, not PR 1.** m4.s3 edits the same files as m2.s1 and s2 (`packages/mcp/src/{server,schemas,options,capabilities}.ts`, `packages/vscode-extension/{package.json,src/export/*}`, `specs/{mcp,ide}.md`), so the two can't run side by side; PR 4 cuts from PR 2's built head instead of waiting for PR 2 to merge. Merge order stays 1, 2, 3, 4. Undo: cut PR 4 from PR 1's branch and resolve the MCP and VS Code files at restack.
- **D4, reversible: PR 1's D4 choice is (a), the shifted scale.** s1 found five absolute-x reads (the lane-tab clamp in `swimlane-node.ts`, the marker estimate pack in `measure.ts`, the wave state origin in `place.ts`, f2's axis extension and `capTimeline`, the edge-routing lanes in `dependency-edges.ts`) and handled each; a corpus check holds every kept element at its full-render x minus one constant. Undo: none needed. PR 1.
- **D7, reversible (PR 1's driver): an include region crossing the start bound is kept whole, not opened on the left with its tab moved to the cut.** Departs D6's include-region row. Opening it put the file chip past the canvas and broke `k(window) >= k(full)`; the agreed mockups had no region. Render in #431's description (`examples/isolate-include.nowline --from 2026-02-18`). Undo: open the left border as D6 says and keep the chip inside the canvas. PR 1. C4: confirmed by the Owner, who expects includes and swimlanes to stay where they are on the left: "It's really just the content part that gets cut." The principle for both bounds: structure (lanes, include regions, their tabs and chips) stays put; only the time-axis content is cut.
- **D10, reversible (PR 1's driver): smaller calls in PR 1.** One combined notice when both bounds leave out every item; a config-sourced from-after-until message names `config from`; the kernel's window type is `RenderWindow`; several windows on a content-sized page throw (pdf and pptx size pages per window only on fixed sizes); the widest window picks the orientation; the pieces-agree corpus check compares y within the lane, since head bands differ per piece. Undo: each is local to its file in #431. PR 1. C7.

## Deviations

3. **The embed's scope narrowed mid-run.** Plan: the embed takes `from` and `until` (Goal, D9, D10, m2.s3). Reality: the Owner deferred that (C2, D5) and set the embed's use case as one file, no includes, shown on the page (D6); m2.s4 records it in `specs/embed.md`. Goal, D9 and D10's embed rows stand as the approved text and are superseded by D5 and D6.
4. **PR 1 against the plan.** D6's include-region row departed (D7); Q1's left rule needed a room test (D8); the embed went 0.43 KB over and `6aa78dd` (an unplanned `m1.fix`) brought it back (D2); the seam's type is `RenderWindow`. Dropped follow-up: a window lying wholly on hidden weekend days draws a thin strip; no caller produces one (clamp it as `until` does if one ever does).
5. **PR 4 against the plan.** Its driver couldn't attach the playbook repo (refused by its permission classifier), so it wrote the brief and shipped from the repo's own review skill. It took `main` in after #432's squash with `merge -s ours`, checked by the root: `main`'s tree equals PR 2's reviewed head `d4558ff`, so nothing was lost. CI didn't run while #434 was based on a feature branch (`ci.yml` targets `main`); it ran once GitHub retargeted it. The empty-last-piece notice names the day before the axis end when `until` is unset, without adjusting for hidden weekends.

## Check-in items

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
Outcome: decided: the Owner runs the pass on a workstation after the follow-up PR merges
Note: Not run by any agent: the VS Code panel methods (`applyToolbarOverrides`, `postWindowBaseline`) have no unit test, and no MCP Apps host is available in a cloud session. Answer: "a".
