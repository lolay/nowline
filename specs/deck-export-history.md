# Deck export: history

Finished milestones folded out of [`deck-export.md`](deck-export.md) at its check-ins. Ids are the run's own.

## Steps

### ✅ m1 - A split says so (done)

Every pptx split, and every PDF `--pages auto` split, prints one notice with the page count and the `--min-text-size` that keeps one page (walk t5).

#### ✅ s1 - [exec] Split notice in planPages (done)
State: done `0998ca4`, PR 1. One split notice with the page count and the keep-one `--min-text-size`; width-limited splits fold into the same line.

Preflight (outstanding, check at the run's start):
- [x] `make doctor` fails in this cloud environment on `triage not found` (a Homebrew tool); confirm nothing the run uses needs it, or note it as unrelated. Checked 2026-12-18: only `make doctor` calls triage; `make pre-push` and `make ci` don't.
- [x] m5.s3's and every PR body's review images need `soffice` (pptx to PNG) and ImageMagick's `montage`; both were present in the planning container. A run container without them installs ImageMagick or links the review gallery, per `AGENTS.md` "Visual changes". Checked 2026-12-18: both on PATH in the root's container.
- [x] No new hosts or credentials: every step builds and tests offline from the frozen lockfile. Checked 2026-12-18: `make init` installs from the frozen lockfile through the proxy with no new host.

In `packages/export-core/src/page-plan.ts`, `planPages` adds a notice whenever it returns more than one page: `pptx: split into 2 slides to keep labels at 8 pt; --min-text-size 5 keeps one slide` (PDF: `pages`), the value being the single-page label size at k1 rounded down to a whole point; the clause is left out when that value is below 1 pt (the floor's minimum). A width-limited split folds the width notice into the same line (`pptx: split into 16 slides; labels draw at 4.0 pt, below the 8 pt floor, because the roadmap is 2,220 px wide; try a wider --page-size, or --width`) instead of printing two. A single page keeps today's notices exactly. With `--split` pieces, one notice for the whole export, counting every page. Notices go through `onNotice`, so `--strict` doesn't fail on them. Update `specs/paged-export.md` D6 step 3 and 4 with the wording, and `specs/pptx-export.md`'s notice examples. Changelog: `.changelog/feature-split-notice.txt`, `changed`.
Checks: unit tests in `packages/export-core/test/` for a clean split (`examples/platform-2026.nowline` shape: 2 slides, "keeps one" at 5), a width-limited split (one line, no second notice), a split whose single-page size is under 1 pt (no clause), and a one-page export (unchanged); a CLI integration test that `tests/paged-tall.nowline` at `--page-size google --margin title-only` prints exactly one `pptx:` line naming 3 slides; `make pre-push` green.


### ✅ m2 - An empty title draws no header card (done)

`roadmap my-id ""` with no author, owner, logo or link draws no header card, and the lane-label column narrows to the lane tabs (walk t2). A missing title still falls back to the id.

#### ✅ s1 - [exec] Layout and renderer skip an empty card (done)
State: done `88ff3fc`, PR 2. An empty title with no author, owner, logo or link draws no card; checkpoint posted.

Review: checkpoint
In `packages/layout` (`phases/measure.ts:151` keeps `""` as is, `nodes/header-node.ts` `sizeBesideHeader` clamps the card to 120 px at :339-342 and sets `chartLeftX` at :156, finalize f15 `header`), an empty-string title with no author, owner, logo or link measures as no card: `beside` mode drops the 120 px minimum column and sizes the lane-label column by the lane tabs (and the marker-row labels' `chartLeftX` rule that reads the card's right edge), and `above` mode drops the 72 px band. The renderer's header layer (`packages/renderer/src/svg/header.ts` `renderHeader`, which always draws the card rect today) draws nothing for it. The pptx `dc:title` keeps its `'Nowline Roadmap'` fallback. Paged output repeats a head band without the card. Docs: `specs/dsl.md` (the roadmap declaration: an empty title draws no card; a missing one shows the id), `specs/rendering.md` § Roadmap Header. Add `tests/header-empty-title.nowline` (one lane, `roadmap header-empty ""`) so the case renders in the gallery. Changelog: `.changelog/feature-empty-title-no-card.txt`, `changed`.
Checks: layout tests that an empty title gives no header box and a label column no wider than its widest lane tab plus padding, in both `beside` and `above`; that `""` with an `author:` still draws the card; that a missing title still draws the id. No existing snapshot or determinism hash changes (no fixture has an empty title); `make pre-push` green. The PR body shows before and after of the new fixture (before: today's empty 114 px card) per `AGENTS.md` "Visual changes", as a report.

### ✅ m3 - `--background none` (done)

A render option that leaves out the canvas background, so svg and png come out transparent and pptx writes no slide background, and the deck's own shows through (walk t1).

#### ✅ s1 - [exec] The option and the renderer (done)
State: done `dc75547`, PR 3. `background: theme | none` in `@nowline/config`; the renderer omits the canvas rect, png paints transparent, pptx writes no `p:bg`.

Add `background` to `@nowline/config` (`src/export-options.ts` with its `CONFIG_KEY_DOCS` row in `src/option-docs.ts`, which `--print-config` reads; values `theme`, the default, and `none`; flag `--background`, rc key `background`, formats svg, png, pptx; any other format with `none` is an input error naming the formats, the same rule and wording as the other format-limited options). The renderer takes it (`RenderOptions`, `packages/renderer/src/svg/render.ts:70-87`) and, under `none`, omits the full-canvas background rect (`render.ts:149-158`; paged SVGs go through the same function); everything else keeps its theme colors. `@nowline/export`'s `RenderInputs` passes it, and its `exportPng` call passes `background: 'transparent'`, since `export-png` paints `options.background ?? model.backgroundColor` into Resvg whatever the SVG holds. HTML keeps its page color (not in the decided formats). With no background rect the pptx translator's background detection (`packages/export-pptx/src/translate.ts:1364-1410`: only the first root rect, if it covers the canvas) finds none, so the slide gets no `p:bg` and no `background` shape; check that a lane frame or the timeline panel is never mistaken for it, and harden the detection if it could be. Docs: `specs/cli.md`, `specs/rendering.md` (the background rect), `specs/pptx-export.md` element map row.
Checks: renderer test that `none` emits no full-canvas rect and `theme` is byte-identical to today; png test that a corner pixel is transparent; export-pptx test that the slide XML has no `p:bg` and no shape named `background`; config tests for the format check; default output's determinism hashes unchanged.

#### ✅ s2 - [exec] Surfaces (done)
State: done `d6b0c03`, PR 3. CLI, MCP `export_roadmap`, VS Code and the Action take it; man pages en and fr.

Wire `background` through every surface from the config spec, none restating its rule: CLI (`src/cli/argv-options.ts`, `args.ts`, `options.ts`, `commands/render.ts`, `help.ts`, `man/nowline.1`, `man/fr/nowline.1`, `README.md`), MCP (`src/server.ts` schema beside `nonWorkingSchema`, `src/options.ts`, `src/capabilities.ts` for the format limit), VS Code (`package.json` setting, `src/preview/option-resolver.ts`, `src/export/in-process.ts`, `src/export/export-targets.ts`, README), the Action (`action.yml`, `src/flags.ts`, `src/inputs.ts`, README; `make lint` runs its flag-parity check). Changelog: `.changelog/feature-background-none.txt` (`added`) and `packages/vscode-extension/.changelog/feature-background-none.txt`.
Checks: each surface's existing option tests extended (CLI integration, MCP smoke, VS Code export-config, the Action's input lint); `make pre-push` green. The PR body shows a pptx slide before and after on a white page.

### ✅ m4 - `--page-break <swimlane ids>` (done)

Each listed swimlane starts a new page or slide; everything else packs as today (walk t6).

#### ✅ s1 - [exec] The option and its validation (done)
State: done `ae0265b`, PR 4. `page-break` in `@nowline/config` with its format, page-size and unknown-id checks; CLI, MCP, VS Code and the Action take it; man pages en and fr.

Review: checkpoint (reported after the merge; see D9)
Add `page-break` to `@nowline/config` beside `SPLIT_SPEC` (`src/export-options.ts:189-229`, its rules beside `checkSplitPage` in `src/window-rules.ts`, a `CONFIG_KEY_DOCS` row; flag `--page-break <id>[,<id>...]`, rc key `page-break`, `--page-break -` clears a config value like `--split -`; formats pdf and pptx; PDF needs `--pages auto`; a `content` page size is an error, as for `--split`). The ids are checked against the roadmap's swimlanes after includes resolve: the top-level lanes, and the lanes inside an isolated include region (the only nested lanes the positioned model has: `PositionedSwimlane.nested` is always empty, `layout/src/nodes/include-node.ts:89-101`); an unknown id is an input error listing the valid ids; the first lane on the roadmap is allowed and does nothing. Wire it through the same surfaces `--split` reaches (CLI `src/cli/options.ts`, help, man pages en and fr; MCP beside `resolveMcpSplit` in `src/options.ts`; VS Code `src/export/export-options.ts`; the Action `src/inputs.ts`), plus `get_capabilities`. Docs: `specs/cli.md`, `specs/paged-export.md` D11 errors, `specs/mcp.md`. Changelog: `.changelog/feature-page-break.txt` (`added`) and the extension fragment.
Checks: config tests for parsing, clearing, the format and page-size checks and the unknown-id message; CLI and MCP tests that the option reaches the kernel.

#### ✅ s2 - [exec] Forced breaks in planPages and paginate (done)
State: done `8263507`, PR 4. `paginate`, `planPages` and `planPagedExport` take the ids; a listed include-region lane cuts at its top.

`paginate` (`packages/layout/src/paginate.ts`) takes the forced-break ids through `PaginateOptions` and starts a new page before each listed lane: a top-level lane at its block start (the packing loop's branch at :211-216, taken when the lane is listed even if it fits); a lane inside an isolated include region as a forced cut at its top in `blockCuts`, with the region's continuation as for any break between its lanes. `@nowline/export`'s `planPagedExport` calls `paginate` in three places (page counting, single window, multi-window); all three pass the ids. A lane taller than a page still breaks inside itself. `planPages` treats any forced break as a split (step 2's one-page case no longer applies) and keeps D6's search: the largest k at or under the width fit that fits the forced groups in the fewest pages, one k for every page; the m1 notice counts these pages too. With `--split`, the breaks apply inside each piece. Docs: `specs/paged-export.md` D6 (a "Forced breaks" paragraph beside Packing).
Checks: paginate tests on `tests/partner-multi.nowline` (`--page-break docs,support` gives 3 pages, each starting with that lane; no flag gives today's 2), a lane inside an isolated include (`tests/paged-include.nowline`), a forced break on a lane taller than a page, and with `--split`; a CLI integration test for pptx page count; existing paged goldens unchanged; `make pre-push` green. The PR body shows `tests/partner-multi.nowline` before and after at `--page-size google --margin title-only`, as a report.

## Decision log

- **D2, reversible: m1.s1's CLI check pins `--now` and asserts one `pptx:` line with the count that date gives.** The spec says `tests/paged-tall.nowline` at google title-only names 3 slides; that holds only with today's date (a width-limited split, labels at 3.1 pt); with `--now 2026-02-09` it is 13. The point of the check is one notice, not the number. Undo: assert 3 with today's date (a test that changes as the calendar moves). PR 1.
- **D3, reversible (PR 1's driver): the split notice's open edges.** Multi-window and `--split`: one line, only when a piece really draws more than one page, the width sentence from the smallest-scale split piece, and no "keeps one" clause; a piece that stays one page keeps its own width notice. PDF's "floor above 10 pt" sentence folds into the split line. The count is the pages `paginate` drew, through an exported `splitNotice`; `PagePlanResult` gained `pages` and `noticeParts` for m4.s2. PR tier `[check]`, not the planned `[skim]`. Undo: the multi-window branch of `planPagedExport`. PR 1.
- **D4, reversible (PR 2's driver): the empty-title card's edges.** A roadmap `icon:` keeps the card too, beside author, owner, link and logo. The card-less beside column is the widest top-level lane tab's right edge plus 10 px; lanes inside an isolated include region don't count. Only an authored `""` drops the card; no roadmap line or no title keeps today's card, so no snapshot or hash moves. Lane-tab geometry moved to `layout/src/lane-tab.ts` so `measure` can size the column; the printer now prints an authored `""` (round-trip), outside the Shape list. Undo: `!icon` in `HeaderNode.measure`, `laneColumnWidth`. PR 2.
- **D6, reversible (PR 3's driver): `--background` edges.** An explicit VS Code `nowline.export.background=none` on a pdf or html export fails it, like the flag (other window settings are ignored silently). `--serve`, the live preview, MCP `render_roadmap` and the app download keep the theme page; only `export_roadmap` takes it. The pptx background detection takes only the first drawn root element. Undo: the check in `vscode-extension/src/export/in-process.ts`; `backgroundFor('svg')` in `serve.ts`. PR 3.

## Deviations

## Check-in items

### C1 Review m5.s1: the attribution slots
Kind: decision
Rec: (a) go on with the note as written, including R1: with no header card, the lane-label column is at least 86.164 px wide so the mark fits under the last lane's tab (relaxes m2's "no wider than the widest tab plus padding" once m5 lands) (b) go on without R1: an empty-title roadmap with short lane names falls back to the bottom band (c) redirect: name the slot or rule to change
Outcome: decided: (b) go on without R1
Note: b (after a before/after mockup of a short-lane empty-title roadmap)

### C2 m1.s1's slide-count check pins --now (D2)
Kind: decision
Rec: (a) keep D2: pin `--now`, assert one `pptx:` line with the count that date gives (b) assert 3 slides with today's date, as the spec reads
Outcome: decided: (a) keep the pinned date, as merged
Note: a (after the slide-1 comparison of today's date and --now 2026-02-09)

### C3 Merge PR 1: split notice
Kind: merge
Rec: (a) merge [#465](https://github.com/lolay/nowline/pull/465) (`[check]`, CI green, mergeable; Decisions to confirm in its body, logged as D3) (b) send it back with a change
Outcome: decided: merge
Note: merged (engineer, 2026-12-18 06:46 UTC)

### C4 Merge PR 2: an empty title draws no header card
Kind: merge
Rec: (a) merge [#466](https://github.com/lolay/nowline/pull/466) (`[check]`, CI 41 green, mergeable; Decisions to confirm in its body, logged as D4; PR 5 cuts from `main` once it lands) (b) send it back with a change
Outcome: decided: merge
Note: a; merged on GitHub as `dd10bde`, 07:33 UTC

### C5 Merge PR 3: `--background none`
Kind: merge
Rec: (a) merge [#467](https://github.com/lolay/nowline/pull/467) (`[check]`, CI green, mergeable; Decisions to confirm in its body, logged as D6; PR 4 then merges `main` in) (b) send it back with a change
Outcome: decided: merge
Note: merged by the engineer on GitHub, 07:33 UTC, before the walk reached it

### C7 The run's spend is past its $30 budget
Kind: decision
Rec: (a) raise it to $70: spend is ~$36 with PR 4 building, and PR 5 (`[study]`, every fixture's goldens) and PR 6 remain, roughly $25 to $35 more (b) stop after m4: land PRs 2 to 4, leave m5 and m6 for a later run
Outcome: decided: (a) raise to $70
Note: a

### C6 m6.s1 trims the roadmap skill to fit its byte cap (D7)
Kind: decision
Rec: (a) trim existing lines in `SKILL.md` to make room (b) raise the 5,120-byte cap in `agent-skill.test.ts`
Outcome: decided: (a) trim to fit
Note: a
