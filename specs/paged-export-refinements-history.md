# Paged export refinements: include regions, footnote flow, a text-size floor: history

Finished milestones folded out of [`paged-export-refinements.md`](paged-export-refinements.md) at its check-ins. Ids are the run's own.

## Steps

### ✅ m2 - A text-size floor setting (done)

Every surface sets the smallest size a paged export's text may print at, per format, with today's floors as defaults.

#### ✅ s1 - [exec] The floor as an input (done)
State: done `52ebb39`, PR 2. `planPages` takes `floorPt`; `parseMinTextSize`; `RenderInputs.minTextSize`.

`page-plan.ts`: `PlanPagesInput.floorPt` (default `PAGE_FLOOR_PT[format]`, which stays as the defaults table); the width notice and every message that names 6 pt or 8 pt names the floor in use. `export-core`: `parseMinTextSize` per Q2's grammar (a bare number or `<n>pt`, decimals allowed, 1 to 24 pt; anything else is `invalid --min-text-size "x". Expected a size in points from 1 to 24, like 8 or 7.5pt.`). `@nowline/export` `RenderInputs.minTextSize?: number` (points), passed to `planPages` for the format being exported.

Checks: `page-plan.test.ts` for a raised floor (more pages), a lowered one (fewer), and the notice text; a parse table test; a kernel test that `minTextSize` changes a pptx export's slide count for `tests/paged-tall.nowline`.

#### ✅ s2 - [exec] Config and CLI (done)
State: done `235a26a`, PR 2. `--min-text-size`, `pdf.min-text-size` and `pptx.min-text-size`, help, man pages (en, fr), action exception (`35f2a5f`, plus a VS Code config-lookup test fix).

`@nowline/config`: `pdf.min-text-size` and `pptx.min-text-size` specs with full `option-docs.ts` metadata (so `--print-config` documents them), `PAGE_KEYS`. CLI: `--min-text-size <pt>` in `argv-options.ts`, fed to the resolved format's spec like `--margin`; with a format that doesn't page, D11's page-flag error; with PDF and `--pages` resolved to `1`, Q3's rule. Help (FORMAT OPTIONS, after `--pages`), `nowline.1` and `man/fr/nowline.1` with the translation stamp (the steward skill's man-page rule), `specs/cli.md` (CLI Surface block, the key table, D11 rows), `packages/cli/README.md`. Action: `min-text-size` in `FLAG_EXCEPTIONS` as svg/png-only. Update the `--pages` help, the `--pages`-with-pptx error and the `pdf.pages` description so they say "the floor (`--min-text-size`, default 6 pt / 8 pt)".

Checks: integration tests in `cli.paged.test.ts`: `-f pptx --min-text-size 10` gives more slides than the default for `tests/paged-tall.nowline`; `-f pdf --pages auto --min-text-size 4` fewer pages; `-f svg --min-text-size 8` exit 2; `--min-text-size 30` exit 2 with the parse message; Q3's case; a config file with `pptx: min-text-size: 10` used, `min-text-size` at the top level exit 2 naming both blocks. The help/man coverage test and `make lint` (parity) pass.

#### ✅ s3 - [exec] MCP and VS Code (done)
State: done `1c86a4e`, PR 2. MCP `pdf`/`pptx` `minTextSize` and `get_capabilities`; VS Code `nowline.export.{pdf,pptx}.minTextSize`.

MCP `export_roadmap`: `minTextSize` (number, points) in the `pdf` and `pptx` blocks, described with its default and range; Q3's rule for PDF; `get_capabilities` gains `minTextSize: { pdf: { default: 6 }, pptx: { default: 8 }, range: [1, 24] }`; `plugins/nowline/skills/roadmap/SKILL.md` and its references, regenerated `src/generated/skills.ts`; `specs/mcp.md`, `specs/agent-skill.md`. VS Code: `nowline.export.pdf.minTextSize` and `nowline.export.pptx.minTextSize` (number, no default value so an untouched setting defers to the config file, as D9's other page settings), `export-options.ts`, `buildCliArgs` passes `--min-text-size` for the matching format; `specs/ide.md`, `packages/vscode-extension/README.md`, `packages/vscode-extension/.changelog/feature-m4.20-min-text-size.txt` (`added`).

Checks: `mcp.smoke.test.ts` exports pptx with `pptx.minTextSize: 10` (more slides) and rejects `minTextSize: 0`; the `tools/list` schema snapshot changes only in these fields; extension tests for `buildCliArgs` and the in-process export reading the setting.

#### ✅ s4 - [fast] Docs sweep and changelog (done)
State: done `b8155ce`, PR 2. Docs sweep, milestones m4.20 entry, changelog fragments (`96b6c7a`); review fixes `b8155ce`.

`rg -n "6 pt|8 pt|PAGE_FLOOR_PT"` across `specs/`, `packages/*/README.md`, help, skills and man pages: each mention names the setting where it states a default. `specs/paged-export.md`: D6's floor table gains the setting, the Defer list drops "a readability-floor flag", D1's key table and D8's MCP block gain the field. `specs/milestones.md`: m4.20 with a pointer here, marked implemented once both PRs merge. `.changelog/feature-m4.20-min-text-size.txt` (`added`: `--min-text-size`, the config keys, the MCP fields).

Checks: `make pre-push` green.

### ✅ m1 - Include regions and footnotes across pages (done)

A paged PDF or pptx repeats a broken include region's markers and leaves its border open at the cut, and fills the last lane page with footnotes before starting another.

#### ✅ s1 - [exec] Design check and the visual gate (done)
State: done `0e973ff`, PR 1. Design check recorded as D2-D4, fixture milestone added; the Owner agreed to the mockups (C1). The footnote scale count is C2, for s3.

Confirm against real layouts, then record any change to D6 in the Decision log:

- **Region continuation geometry.** On a continued slice the region's chrome (label tab and badge, `includeChromeGeometry`) draws at the slice top, straddling it by half a tab as on its first slice; the marker row follows (its height is the region's first nested lane top less `region.box.y`, measured as 40 px in `tests/paged-include.nowline`); then the lanes. `continuationInset` must reserve that band for a continued region (it reserves only tab rows today, and measures 0 for every `paged-include` slice), plus any nested lane tabs below it. Check the half-tab overhang doesn't touch the head band's bottom ticks.
- **Marker cut lines.** A repeated anchor or milestone draws its diamond and label in the repeated row and its cut line from there to the slice's bottom (or the region's last lane, whichever is higher), using the existing `cutTopY`/`cutBottomY` fields shifted.
- **Open border.** Today's border is one dashed `rect` with `rx 8`. Open at a cut means a dashed path: the two sides run to the cut, there is no stroke along it, and the corners at that end are square. Both pages: bottom open on the first, top open on the continuation, both on a middle slice. Same dash (`ACCENT_DASH_PATTERN`); `data-page-break` as lane bands carry it.
- **Footnotes** (Q1 answered (b)): placement only, never the scale. `planPages` still picks the scale from the page count, and the flow then puts whatever fits on the last lane page; when not even the first entry fits there, all of them move on.
- **The fixture.** `tests/paged-include.nowline` already breaks at real sizes (its region is 1,284 px tall: 2 slices as letter PDF, 3 as 16:9 pptx, 5 as `title-and-content`), so it stays this height. Its child has one anchor and no milestone: add a dated milestone to `tests/paged-include-child.nowline` so both marker kinds repeat, and re-check the slice counts.

Then follow `AGENTS.md` "Visual changes": before (today) and after (a mockup or quick hack, reverted after) for `tests/paged-include.nowline` as pptx 16:9 `title-and-content` (slides 2 and 3, the continuation), `examples/platform-2026.nowline` as pptx `title-and-content` (all slides), and `tests/footnote-runs.nowline` as pptx `title-and-content`, each as one combined image with its `.nowline` excerpt. **Stop until the Owner agrees** (a check-in item; the run holds m1 there and goes on with m2).

Done when the Owner has agreed to the mockups and this spec records any change.

#### ✅ s2 - [exec] Include regions across pages (done)
State: done `5450563`, PR 1 ([#425](https://github.com/lolay/nowline/pull/425)).

`paginate.ts`: `continuationInset` reserves a continued region's chrome and marker band (s1's geometry). `page.ts` `sliceRegion`: on a continuation the region keeps its anchors and milestones, moved to the repeated row, with cut lines clipped to the slice; the region is drawn with open edges at each cut. `include-region.ts`: the border takes `openTop`/`openBottom` and draws the dashed path from s1 when either is set; with neither, today's `rect` byte for byte. Update `PositionedIncludeRegion` only if a flag must ride the model; prefer passing it as an argument.

Checks (each fails on `main`): in `paged-export.test.ts`, for every fixture with an include region and every page height in the corpus loop, each page whose slice starts inside a region draws every region anchor and milestone once (by `data-id`), and the region's border on a cut page carries `data-page-break` with no stroke on the cut edge; a render test on `tests/paged-include.nowline` at a pptx `title-and-content` page height; the one-page path still byte-identical to `renderSvg` (the existing test).

#### ✅ s3 - [exec] Footnotes flow entry by entry (done)
State: done `1782796`, PR 1 ([#425](https://github.com/lolay/nowline/pull/425)).

`paginate.ts` `placeFootnotes`: from the last lane page on, each page takes entries while its lane slice, inset, the panel gap and header, and the entries so far fit the body; the rest go on the next page, which repeats the header; an entry taller than a page goes alone with a notice (today's "taller than a page" notice is kept only for that case). `footnoteEntryTop` already includes a region heading, so a heading moves with its first entry; keep it that way. `page.ts` `footnotePart` already draws a part; check the last part on a lane page closes the panel the same way. The scale choice (`page-plan.ts`) doesn't change (Q1).

Checks (each fails on `main`): corpus properties at the three page heights: no page's slice, inset and footnote part exceed the page body; each page's footnote part is maximal (the next entry would not have fit), so no page starts footnotes whose first entry fitted on the page before; every entry with a region heading starts its part or follows an entry of the same region. Unit tests in `packages/layout/test/` for 0, 1 and all entries fitting the last lane page. In `cli.paged.test.ts`: `tests/footnote-runs.nowline` as 16:9 `title-and-content` puts entry 1 on the last lane slide and the rest on the next, with the slide count unchanged; `examples/platform-2026.nowline` the same way stays 4 slides at today's text size.

#### ✅ s4 - [exec] Goldens, docs and the after images (done)
State: done `6029835`, PR 1 ([#425](https://github.com/lolay/nowline/pull/425)). Then review fixes `2c551e7` (the `paginate` hang), review folder deleted `8cf80fa`.

Add `paged-include` as a pptx determinism cell (`packages/integration-tests/determinism/spec.ts`, Node and browser legs) and regenerate any paged hash that moves; list every changed key in the PR body. `specs/paged-export.md`: D6's include and footnote paragraphs as built, the "Include regions, as built" and "A footnote panel taller than a page" entries replaced by pointers here. `specs/rendering.md` § Paged Export. `.changelog/feature-m4.20-paged-regions-footnotes.txt` (`changed`: footnotes fill the last lane page entry by entry; a broken include region repeats its markers and opens its border at the cut). The after images per `AGENTS.md`, under `specs/handoffs/paged-export-refinements-review/`, deleted in the PR's last commit.

Checks: `make pre-push` green; `make ci` green on the canonical cell (the determinism legs).

#### ✅ s5 - [exec] Cap the PDF floor for the split decision (r4.f1) (done)
State: done `1fd5198`, PR 1 ([#425](https://github.com/lolay/nowline/pull/425)).

From the m2 check-in's main review (`specs/reviews/2026-12-16-r4-incremental-findings.md` r4.f1 on `review/m4.20-min-text-size`): in `page-plan.ts` a PDF floor above 10 pt isn't capped at `maxScale` (1), so the `MIN_SPLIT_GAIN` early return keeps one page whenever k1 > 0.83: `--min-text-size 12` gives 9 pt labels on 1 page where 10 gives 10 pt on 2, under a notice that says labels draw at 10 pt. Cap `floorScale` at `maxScale` for the split decision and keep the uncapped value for D5's PDF-above-10-pt notice.

Checks (each fails on `main`): a `page-plan.test.ts` case with k1 between 0.84 and 1 and a floor of 12 pt that splits like a floor of 10 pt; the notice text unchanged.

## Decision log

- **D5, reversible: PR 2's nine calls the spec left open**, as its body lists them under "Decisions to confirm", each with its undo: the floor as its own `minTextSizeSpec(format)`; VS Code passes the PDF floor only when `pages` resolves to `auto`; MCP validates the range in zod and in the resolver; the parse error before Q3's; `--print-config` behaviour; the misplaced-flag message reuses the `--page-size` template; the m4.19 fragments edited, not contradicted; a sentence in the roadmap skill and `specs/agent-skill.md`; a PDF floor above 10 pt accepted with its own notice. Undo: each as #423 says, in a follow-up step. PR 2. Confirmed by the Owner (C4).

- **D1, reversible: m1.s1 runs as a root subagent, and PR 1's driver starts only after the visual gate.** Its result (the mockups and any change to D6) decides whether s2-s4 build as written, so it isn't worth a child's cold start, and the images land on the root's disk where the Owner can be shown them. Undo: none needed; s2-s4 still go to a driver. PR 1.
- **D2, reversible: a continued region reserves a 40 px band.** m1.s1 measured chrome plus marker row at 40 px (`tests/paged-include.nowline`, title-and-content scale 1.1437), the tab's lower half included; `continuationInset` = band + max(0, lane tab need - (first nested lane top - cut)), counting nested lane hosts only (today's `continuationTabs` counts the region as host 0 and reserves a blank 26 px slot). The band costs a slice: `paged-include` goes from 4 to 5 pages as pptx 16:9 `blank` and 6 to 7 as `title-and-content` (letter PDF stays 3). The half-tab overhang clears the head band (2 px to the marker labels, timeline ticks end 23 px above). Repeated markers shift `center.y` and `labelBox.y` and clip `cutBottomY` to the slice; a continuation drops `predecessorPoints` and `slackArrows`. Undo: reserve nothing and leave markers on the first slice, as today. PR 1. Confirmed by the Owner (C1).
- **D3, reversible: nested lane continuation tabs draw above the region fill.** Today they render in the lanes layer under the region's opaque fill, so a region's "(continued)" tab never shows; s2 moves them into the includes layer. Undo: move them back. PR 1. Confirmed by the Owner (C1).
- **D4, reversible: no content-free continued tab inside a region.** Cuts can land in a nested lane's 12 px bottom padding, giving a continued tab with nothing under it that collides with the next lane's own tab (mockup slide 4). s2 skips a host whose remaining height is under a tab, or snaps the cut to the next lane top, whichever keeps today's non-region cuts unchanged. Undo: draw every host's tab. PR 1. Confirmed by the Owner (C1).
- **D6, reversible: m1.s4 also brings `specs/milestones.md` up to date.** Line 5 still says "m1-m4.19", m4.20 has no Dependency Chain line, and the m4.20 entry is struck once PR 1 merges. PR 2's driver found it; it belongs to the milestone's last PR. Undo: drop it from s4. PR 1.
- **D9, reversible: PR 1's driver's six calls.** (1) The scale search counts footnotes as one block (D7) through `footnotes: 'block'` passed from `packages/export/src/index.ts`, one hunk outside the spec's file list, because `page-plan.ts` has no layout types. (2) The continuation band is the region's real first-lane top less its top (40 px in the fixture, 14 px with no markers), not a fixed 40 px (D2). (3) D4 by skipping a nested lane's tab when nothing is left below the cut, not by snapping the cut. (4) A region heading stays with that region's first footnote only, not repeated when a later entry of the region starts a new part. (5) One existing assertion in `paged-export.test.ts` changed: `platform-2026` at 430 px drew "Footnotes" once and now draws it once per page with footnotes, since the header repeats. (6) On a page so short that a continued region's head band is over half the body, the band is dropped (the fix for the `paginate` hang its review found). Undo: each as #425's body says, in a follow-up step. PR 1. Confirmed by the Owner (C7).
- **D7, reversible (Owner, 2026-12-16, C2): the scale search keeps today's footnote-agnostic page count; the flow only places entries.** `paginate` keeps a counting mode that treats the footnote panel as one block, `planPages` counts with it, and the flow places entries after the scale is chosen. s3's `footnote-runs` check reads: text stays 8.33 pt, entries 1-7 on slide 2, 8-13 on slide 3, 3 slides. Undo: count through the flow-aware `paginate`. PR 1.

## Deviations

3. **The spec's footnote-runs and slice figures.** Plan: `footnote-runs` as `title-and-content` draws at 8.71 pt today, and `paged-include` is 2, 3 and 5 slices. Reality (m1.s1, `--now 2026-01-05`, the `pptx-preview` default; without it the fixtures render width-limited): `footnote-runs` draws at 8.33 pt today, and 8.71 pt is what a flow-aware page count gives; 2, 3 and 5 are the region's slices, 3, 4 and 6 the decks' pages with the Core lane's page. Did: C2 asks which count the scale search uses.
4. **PR 2 as built.** The floor is `minTextSizeSpec(format)`, not part of `pageOptionSpecs`; there is no `tools/list` schema snapshot, so `mcp.smoke.test.ts` asserts the new fields' bounds instead; m4.20 is in `specs/milestones.md` unstruck. PR 1 merges `main` in and resolves `specs/paged-export.md` and one line of `specs/rendering.md`, which both PRs edit.
5. **Stray branch after PR 2.** The Owner merged #423 during the driver's post-ready CI wait, so no merge-ready report came. The driver then merged `main` into its branch and pushed after GitHub had deleted it, recreating `feature/m4.20-min-text-size` at `6fa11ff` (merged work only); its delete was refused (403). Left for the Owner to delete.

7. **PR 1 as built.** Plan: s4 before s5, and D2's 40 px band. Reality: s5 was built before s4's commit (`1fd5198`, then `6029835`), and the band is measured (D9). Decks after s2 as planned: `paged-include` 7 slides as `title-and-content`, 5 as `blank`, letter PDF 3; `footnote-runs` as `title-and-content` 3 slides at 8.33 pt, entries 1-7 on slide 2, 8-13 on slide 3 (D7); `platform-2026` byte-identical (4 slides). One determinism key added (`paged-include:pptx`, Node leg only, since includes need the filesystem); no existing hash or snapshot moved. The PR review (`/code-review` high, 7 findings) fixed a `paginate` hang on very short pages, a stale doc comment and a spec claim that region tabs say "(continued)"; it declined a sliver-slice claim (swept both region fixtures from 350 px up, none found), a notice for a multi-page footnote panel (s3 asks for one only for an entry taller than a page) and a duplicate zip reader in two test files. No changelog fragment for s5: it fixes the unreleased floor setting. Main was merged in twice (`539e2d9`, `c32e08a`; the second brought m4.22, conflict only in `specs/milestones.md`, both kept). Not queued, left for later: repeating a region heading on a later part (D9 (4) is the call), sharing the zip reader, and `specs/milestones.md` still says m4.19 is "Status: planned" though struck.

## Check-in items

### C1 Visual gate: include regions across pages
Kind: decision
Rec: (a) agree to the mockups as shown, with D2-D4 (the band, tabs above the fill, no empty continued tab) (b) agree, but without the extra slice: keep the marker row on the first slice only (c) changes first (say which)
Outcome: decided: (a), agree to the mockups with D2-D4 (Owner, 2026-12-16)
Note: "c1: a"

### C2 Footnote flow: which page count picks the scale
Kind: decision
Rec: (a) the scale search keeps today's footnote-agnostic count and the flow only places entries: `footnote-runs` stays 8.33 pt, entries 1-7 on slide 2, 8-13 on slide 3, same slide count; s3's check reads that way (b) the search counts through the flow-aware paginate, as the spec's s3 check reads: entry 1 on slide 2, the rest on slide 3, but text grows 8.33 to 8.71 pt, so footnotes do change the text size
Outcome: decided: (a), the scale search keeps today's count (Owner, 2026-12-16)
Note: "a"

### C3 Budget: about $20 of $15 spent with m1.s2-s4 still to build
Kind: decision
Rec: (a) raise it to about $40 (PR 1's driver and review round, the root's wakes, and the incremental main review this check-in calls for) (b) raise it to about $32 and skip the main review until the run's end (c) stop after this check-in and leave m1 for a later run
Outcome: decided: (a), raise it to about $40, everything included (Owner, 2026-12-16)
Note: "a"

### C4 Confirm PR 2's decisions (D5)
Kind: decision
Rec: (a) confirm all nine as merged (b) undo the ones you name, as a follow-up step in PR 1
Outcome: decided: (a), confirm all nine (Owner, 2026-12-16)
Note: "c4: ok"

### C5 The r4 review's log row and the unreviewed gap
Kind: decision
Rec: (a) log r4 with a note that 6a3c9d2..d3821b9 (104 commits, ~52.5k lines) was not reviewed, and leave the gap to the next full review (b) run an incremental review of 6a3c9d2..d3821b9 (about $10 on Opus) before logging, outside this run (c) leave r4 unlogged
Outcome: decided (c), 2026-12-16
Note: r4 gets no log row. Its register still ships in the closing PR (D8); the gap 6a3c9d2..d3821b9 stays for the next full review.

### C6 Merge PR 1 (#425)
Kind: merge
Rec: (a) merge #425 as is: `[study]`, every check green including macOS and Windows, D9's calls in its body (b) hold it for a change named in your answer
Outcome: decided: merge, 2026-12-16 (the Owner merged #425 on GitHub, `a315199`, 07:08 UTC)
Note: https://github.com/lolay/nowline/pull/425, head `c32e08a`. Merges are the Owner's (`AGENTS.md`).

### C7 PR 1's six calls (D9)
Kind: decision
Rec: (a) confirm all six (b) change one or more, named in your answer; each becomes a follow-up step
Outcome: decided (a), 2026-12-16, confirm all six
Note:

### C8 The budget is crossed
Kind: decision
Rec: (a) finish the run: what's left is the closing PR (a Sonnet driver, about $2) and the root's last turns (about $3), so ~$46 in all (b) stop here: you merge #425, and the spec, history and r4 register stay on the run branch unshipped
Outcome: decided (a), 2026-12-16, finish the run (about $46)
Note:
