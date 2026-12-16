# Paged export refinements: include regions, footnote flow, a text-size floor

Status: check-in, 2026-12-16 05:15 UTC. m2 done: PR 2 ([#423](https://github.com/lolay/nowline/pull/423)) merged by the Owner. m1.s1 done, the visual gate agreed (C1); C2 answered (D7); m1.s2-s4 wait on C3. Next: m1.s2-s4 to PR 1's driver once C1 and C2 are answered. Owner: needed, C3 (the budget).
Run branch: `run/paged-export-refinements`
Root: session_01U87if8SBRziWcpL7wqmeNg https://claude.ai/code/session_01U87if8SBRziWcpL7wqmeNg
Handle: kestrel
Budget: about $15 for the run (API-equivalent). Spent ~$20 as of the m2 check-in, 05:15 UTC (root $11.6 with the m1.s1 subagent, PR 2's driver ~$8, from the harness; the driver's three subagents are not in that figure, unknown).

## Goal

Three follow-ups to m4.19's paged export ([`paged-export.md`](./paged-export.md) D6, D7), as milestone m4.20:

1. **Include regions across pages.** An isolated include taller than a page already breaks like a lane, but its marker row (its own anchors and milestones) stays on its first slice and its dashed border closes at the cut (Decision log, "Include regions, as built"). Build the two parts of D6 that waited: the marker row repeats at the top of each slice, and the border is open at the cut on both pages.
2. **Footnotes flow entry by entry.** They still come after the last lane, but fill the space left on the last lane page one entry at a time and continue on the next page, each part repeating the panel's "Footnotes" header. A region heading stays with its first entry.
3. **A readability-floor setting.** The floors (6 pt PDF, 8 pt pptx, for a 10 px label) become a per-format setting on every surface, with today's values as defaults. D6 deferred this "until a user needed one"; the Owner is that user.

**Pushback on change 2's expected payoff, measured.** The flow alone never removes a page. A footnotes-only page appears only when the footnotes can't all fit beside the last lanes, and the flow moves some of them onto the lane page while the rest still need a page. Over the 16 footnoted fixtures, as pptx 16:9 `blank`, pptx `title-and-content` and PDF letter `--pages auto`, the flow (prototyped against the built output) changes one render (`footnote-runs` as `title-and-content`: entry 1 moves onto slide 2) and no page count. `examples/platform-2026.nowline` as 16:9 `title-and-content` keeps its 4th slide: at the 8 pt floor, slide 3 has room for footnote 1 but not footnote 2, and today's scale search then grows the text to 8.25 pt to fill the 4 slides it needs anyway, which pushes footnote 1 off slide 3 too (by 2 px). Fitting both footnotes on slide 3 needs 7.66 pt. Five cases end on a footnotes-only page:

| Fixture, pptx | Text now | Text that drops the footnotes page |
|---|---|---|
| `platform-2026`, `title-and-content` | 8.25 pt, 4 slides | 7.66 pt (4 % under the floor) |
| `inline-date-corners`, `title-and-content` | 8.45 pt, 8 slides | 7.98 pt (0.3 % under) |
| `entity-owner-styles`, `title-and-content` | 9.22 pt, 4 slides | 7.36 pt (8 % under) |
| `footnote-runs`, `title-and-content` | 8.71 pt, 3 slides | 6.60 pt |
| `footnote-runs`, `blank` | 9.01 pt, 2 slides | 5.75 pt |

(`break-stress` also ends on one, but it is width-limited at 5.3 pt, so no rule here changes it.) So removing the near-empty page would need the text to go under the floor. Q1 settled it: the text size doesn't move for footnotes, so those pages stay, and the setting (change 3) is how a user trades text size for pages.

Every merge is the Owner's (`AGENTS.md`). Nothing here touches the DSL.

## End state

Known: partial
Where this goes: paged export's remaining Defer items (time-axis splitting, per-page footnotes, more named margins) wait on their triggers; nothing here is built toward them.
Reuse goals: the floor travels as one number from every surface to `planPages`, so a later format that pages (a print HTML view) takes the same key.
Built for it now (under ~10% extra): `planPages` takes the floor as an input instead of reading `PAGE_FLOOR_PT` (which stays as the defaults table), so a new paged format adds a default row and nothing else.
Deferred, with trigger: a pptx one-slide switch (`--pages 1` for pptx) waits for an ask; a floor of 1 pt already gives one slide in practice.

## Shape of the change

Expected tier: [study] (PR 1 changes paged renders; PR 2 adds a CLI flag, two config keys, two MCP fields and two VS Code settings)

| Area | Tag | Change |
|---|---|---|
| `packages/layout/src/paginate.ts` | [study] | region continuation inset holds its marker row; footnotes placed entry by entry |
| `packages/export-core/src/page-plan.ts` | [study] | the floor is an input |
| `packages/renderer/src/svg/page.ts`, `svg/include-region.ts` | [check] | region marker row repeated per slice; border open at the cut |
| `packages/integration-tests/test/paged-export.test.ts` | [check] | corpus properties for both |
| `packages/config/src/export-options.ts`, `option-docs.ts` | [study] | `pdf.min-text-size`, `pptx.min-text-size` |
| `packages/cli/src/cli/{argv-options,options,help}.ts` | [study] | `--min-text-size`, its `--pages` rule |
| `packages/mcp/src/{server,capabilities}.ts` | [study] | `pdf.minTextSize`, `pptx.minTextSize` |
| `packages/vscode-extension/package.json` and export code | [check] | `nowline.export.{pdf,pptx}.minTextSize` |
| `packages/nowline-action/src/flags.ts` | [skim] | `min-text-size` joins the svg/png-only exceptions |
| man pages, specs, READMEs, changelog | [skim] | wording |

Before and after for PR 1 come from the visual gate (m1.s1); PR 2 draws nothing new at its defaults.

| Surface | Today | After PR 2 |
|---|---|---|
| CLI | floor fixed: 6 pt PDF, 8 pt pptx | `--min-text-size 7.5` (points, for the format `-f`/`-o` picks) |
| Config | none | `pdf: min-text-size: 6`, `pptx: min-text-size: 8` |
| MCP `export_roadmap` | none | `pdf: { minTextSize }`, `pptx: { minTextSize }` |
| VS Code | none | `nowline.export.pdf.minTextSize`, `nowline.export.pptx.minTextSize` |
| Action | n/a | exception: "the action renders svg and png only" |

## Shape

Creates:
- `packages/layout/test/paginate-footnotes.test.ts` (m1.s3): unit cases for the flow; layout has no paginate test file today
- `.changelog/feature-m4.20-paged-regions-footnotes.txt` (m1.s4)
- `.changelog/feature-m4.20-min-text-size.txt` (m2.s4)
- `packages/vscode-extension/.changelog/feature-m4.20-min-text-size.txt` (m2.s3)
- `specs/handoffs/paged-export-refinements-review/` (m1.s4): review images, deleted in PR 1's last commit

Modifies:
- m1: `packages/layout/src/paginate.ts`, `packages/renderer/src/svg/{page,include-region}.ts`, `tests/paged-include-child.nowline`, `packages/integration-tests/test/paged-export.test.ts`, `packages/cli/test/integration/cli.paged.test.ts`, `packages/integration-tests/determinism/{spec.ts,hashes.json}`, `specs/{paged-export,rendering}.md`
- m2: `packages/export-core/src/{page-plan,index}.ts` and a parse module (guess: `page-grammar` or `units.ts`), `packages/export/src/index.ts`, `packages/config/src/{export-options,option-docs,index}.ts`, `packages/cli/src/cli/{argv-options,options,help}.ts`, `packages/cli/src/commands/render.ts`, `packages/cli/man/nowline.1`, `packages/cli/man/fr/nowline.1`, `packages/cli/README.md`, `packages/nowline-action/src/flags.ts`, `packages/mcp/src/{server,capabilities}.ts`, `packages/mcp/src/generated/skills.ts`, `plugins/nowline/skills/roadmap/SKILL.md`, `packages/vscode-extension/{package.json,README.md}`, `packages/vscode-extension/src/export/{export-options,export-targets,in-process}.ts`, their tests (`page-plan.test.ts`, `cli.paged.test.ts`, `mcp.smoke.test.ts`, `export-config.test.ts`, `export-options.test.ts`), `specs/{paged-export,cli,mcp,agent-skill,ide,milestones}.md`

## Execution

Recommended: personal-plan-orchestrate, Opus high. One repo, 2 PRs (one per milestone: PR 1 is a visual change with its own gate, PR 2 a public-surface change), 8 steps (7 exec, 1 fast), no [deep] or [xdeep]. The two PRs share only `specs/paged-export.md`, so they build at once; m1 stops at s1 for the visual gate while m2 goes on (rule 2).
Runner-up: two Execute sessions on Sonnet high, one per PR, started by hand in order (PR 2 after PR 1 merges). About half the cost (no root), but serial, and the visual-gate stop then idles its session.
Chosen: personal-plan-orchestrate, Opus high (2026-12-16)

## PRs

| # | PR | Branch | Base | Steps | Tier, risk | State | Driver |
|---|---|---|---|---|---|---|---|
| 1 | - | `feature/m4.20-paged-regions-footnotes` | `main` | m1.s1-s4 | `[study]`: changes paged renders and possibly pptx goldens | - | |
| 2 | [#423](https://github.com/lolay/nowline/pull/423) | `feature/m4.20-min-text-size` | `main` | m2.s1-s4 | `[study]`: new public flag, config keys, MCP fields | merged, `c675b0c` by the Owner 2026-12-16 05:04 UTC | session_01U87if5cCbDLPXHwdeBnoWs |

PR 1 and PR 2 touch different code and share only `specs/paged-export.md`. They can be built at once; whichever merges second merges `main` in and resolves that file, then reruns its checks. PR 2's `make lint` fails until the action's `FLAG_EXCEPTIONS` names `min-text-size` (D4's lint doing its job).

## Decision log

- **D1, reversible: m1.s1 runs as a root subagent, and PR 1's driver starts only after the visual gate.** Its result (the mockups and any change to D6) decides whether s2-s4 build as written, so it isn't worth a child's cold start, and the images land on the root's disk where the Owner can be shown them. Undo: none needed; s2-s4 still go to a driver. PR 1.
- **D2, reversible: a continued region reserves a 40 px band.** m1.s1 measured chrome plus marker row at 40 px (`tests/paged-include.nowline`, title-and-content scale 1.1437), the tab's lower half included; `continuationInset` = band + max(0, lane tab need - (first nested lane top - cut)), counting nested lane hosts only (today's `continuationTabs` counts the region as host 0 and reserves a blank 26 px slot). The band costs a slice: `paged-include` goes from 4 to 5 pages as pptx 16:9 `blank` and 6 to 7 as `title-and-content` (letter PDF stays 3). The half-tab overhang clears the head band (2 px to the marker labels, timeline ticks end 23 px above). Repeated markers shift `center.y` and `labelBox.y` and clip `cutBottomY` to the slice; a continuation drops `predecessorPoints` and `slackArrows`. Undo: reserve nothing and leave markers on the first slice, as today. PR 1. Confirmed by the Owner (C1).
- **D3, reversible: nested lane continuation tabs draw above the region fill.** Today they render in the lanes layer under the region's opaque fill, so a region's "(continued)" tab never shows; s2 moves them into the includes layer. Undo: move them back. PR 1. Confirmed by the Owner (C1).
- **D4, reversible: no content-free continued tab inside a region.** Cuts can land in a nested lane's 12 px bottom padding, giving a continued tab with nothing under it that collides with the next lane's own tab (mockup slide 4). s2 skips a host whose remaining height is under a tab, or snaps the cut to the next lane top, whichever keeps today's non-region cuts unchanged. Undo: draw every host's tab. PR 1. Confirmed by the Owner (C1).
- **D5, reversible: PR 2's nine calls the spec left open**, as its body lists them under "Decisions to confirm", each with its undo: the floor as its own `minTextSizeSpec(format)`; VS Code passes the PDF floor only when `pages` resolves to `auto`; MCP validates the range in zod and in the resolver; the parse error before Q3's; `--print-config` behaviour; the misplaced-flag message reuses the `--page-size` template; the m4.19 fragments edited, not contradicted; a sentence in the roadmap skill and `specs/agent-skill.md`; a PDF floor above 10 pt accepted with its own notice. Undo: each as #423 says, in a follow-up step. PR 2. Confirmed by the Owner (C4).
- **D7, reversible (Owner, 2026-12-16, C2): the scale search keeps today's footnote-agnostic page count; the flow only places entries.** `paginate` keeps a counting mode that treats the footnote panel as one block, `planPages` counts with it, and the flow places entries after the scale is chosen. s3's `footnote-runs` check reads: text stays 8.33 pt, entries 1-7 on slide 2, 8-13 on slide 3, 3 slides. Undo: count through the flow-aware `paginate`. PR 1.
- **D6, reversible: m1.s4 also brings `specs/milestones.md` up to date.** Line 5 still says "m1-m4.19", m4.20 has no Dependency Chain line, and the m4.20 entry is struck once PR 1 merges. PR 2's driver found it; it belongs to the milestone's last PR. Undo: drop it from s4. PR 1.

## Deviations

1. **env: the playbook wasn't in the root's container.** Plan: `personal-plan-orchestrate`, Opus high. Reality: the skill isn't installed in this cloud session; the Owner had the root clone `GaryRudolph/public` read-only, and the root runs from `plugins/personal/skills/personal-plan-orchestrate` there. The plugin isn't loaded, so `personal:plan-worker` and its worker guard don't exist: workers run as `general-purpose` subagents with the tier's model set on the call, and the brief's Limits carry the guard's rules.
2. **env: Node 22, not 26.** The container has Node 22.23; `.nvmrc` pins 26.14. `make init` installs cleanly on 22. CI's canonical cell (Node 26) stays the gate.
3. **The spec's footnote-runs and slice figures.** Plan: `footnote-runs` as `title-and-content` draws at 8.71 pt today, and `paged-include` is 2, 3 and 5 slices. Reality (m1.s1, `--now 2026-01-05`, the `pptx-preview` default; without it the fixtures render width-limited): `footnote-runs` draws at 8.33 pt today, and 8.71 pt is what a flow-aware page count gives; 2, 3 and 5 are the region's slices, 3, 4 and 6 the decks' pages with the Core lane's page. Did: C2 asks which count the scale search uses.
4. **PR 2 as built.** The floor is `minTextSizeSpec(format)`, not part of `pageOptionSpecs`; there is no `tools/list` schema snapshot, so `mcp.smoke.test.ts` asserts the new fields' bounds instead; m4.20 is in `specs/milestones.md` unstruck. PR 1 merges `main` in and resolves `specs/paged-export.md` and one line of `specs/rendering.md`, which both PRs edit.
5. **Stray branch after PR 2.** The Owner merged #423 during the driver's post-ready CI wait, so no merge-ready report came. The driver then merged `main` into its branch and pushed after GitHub had deleted it, recreating `feature/m4.20-min-text-size` at `6fa11ff` (merged work only); its delete was refused (403). Left for the Owner to delete.

## Check-in queue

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

## Steps

### ⬜ m1 - Include regions and footnotes across pages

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

#### ⬜ s2 - [exec] Include regions across pages
State: todo, waits on C3 (the budget) before PR 1's driver starts.

`paginate.ts`: `continuationInset` reserves a continued region's chrome and marker band (s1's geometry). `page.ts` `sliceRegion`: on a continuation the region keeps its anchors and milestones, moved to the repeated row, with cut lines clipped to the slice; the region is drawn with open edges at each cut. `include-region.ts`: the border takes `openTop`/`openBottom` and draws the dashed path from s1 when either is set; with neither, today's `rect` byte for byte. Update `PositionedIncludeRegion` only if a flag must ride the model; prefer passing it as an argument.

Checks (each fails on `main`): in `paged-export.test.ts`, for every fixture with an include region and every page height in the corpus loop, each page whose slice starts inside a region draws every region anchor and milestone once (by `data-id`), and the region's border on a cut page carries `data-page-break` with no stroke on the cut edge; a render test on `tests/paged-include.nowline` at a pptx `title-and-content` page height; the one-page path still byte-identical to `renderSvg` (the existing test).

#### ⬜ s3 - [exec] Footnotes flow entry by entry
State: todo, waits on C3 (the budget). Build per D7.

`paginate.ts` `placeFootnotes`: from the last lane page on, each page takes entries while its lane slice, inset, the panel gap and header, and the entries so far fit the body; the rest go on the next page, which repeats the header; an entry taller than a page goes alone with a notice (today's "taller than a page" notice is kept only for that case). `footnoteEntryTop` already includes a region heading, so a heading moves with its first entry; keep it that way. `page.ts` `footnotePart` already draws a part; check the last part on a lane page closes the panel the same way. The scale choice (`page-plan.ts`) doesn't change (Q1).

Checks (each fails on `main`): corpus properties at the three page heights: no page's slice, inset and footnote part exceed the page body; each page's footnote part is maximal (the next entry would not have fit), so no page starts footnotes whose first entry fitted on the page before; every entry with a region heading starts its part or follows an entry of the same region. Unit tests in `packages/layout/test/` for 0, 1 and all entries fitting the last lane page. In `cli.paged.test.ts`: `tests/footnote-runs.nowline` as 16:9 `title-and-content` puts entry 1 on the last lane slide and the rest on the next, with the slide count unchanged; `examples/platform-2026.nowline` the same way stays 4 slides at today's text size.

#### ⬜ s4 - [exec] Goldens, docs and the after images
State: todo, waits on s2 and s3.

Add `paged-include` as a pptx determinism cell (`packages/integration-tests/determinism/spec.ts`, Node and browser legs) and regenerate any paged hash that moves; list every changed key in the PR body. `specs/paged-export.md`: D6's include and footnote paragraphs as built, the "Include regions, as built" and "A footnote panel taller than a page" entries replaced by pointers here. `specs/rendering.md` § Paged Export. `.changelog/feature-m4.20-paged-regions-footnotes.txt` (`changed`: footnotes fill the last lane page entry by entry; a broken include region repeats its markers and opens its border at the cut). The after images per `AGENTS.md`, under `specs/handoffs/paged-export-refinements-review/`, deleted in the PR's last commit.

Checks: `make pre-push` green; `make ci` green on the canonical cell (the determinism legs).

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

## Open questions

- **Q1. A footnotes-only last page.** Answered: (b), 2026-12-16. The Owner's intent: footnotes never change the text size; they break between entries where the last lane page has room, and when not even the first fits, all of them move on. The flow (change 2) never saves a page by itself (Goal). (a) Flow, plus: when the last page would hold only footnotes, every page may draw up to 5 % under the floor to fold them onto the last lane page (Recommended): `platform-2026` as 16:9 `title-and-content` becomes 3 slides at 7.66 pt, `inline-date-corners` 7 slides at 7.98 pt; the other three keep their footnotes page. It mirrors `MIN_SPLIT_GAIN`, a page traded against a few percent of text size, and it bends the floor you set, so the floor's docs say "footnotes alone may pull text up to 5 % under it". (b) Flow only: the floor is strict; `platform-2026` keeps its 4th slide, which holds both footnotes, and a user who wants 3 slides sets the floor to 7.5 (change 3). (c) Flow, and on a footnotes-only last page hold the scale at the floor instead of growing it, so slide 3 keeps footnote 1 and slide 4 holds only footnote 2: smaller text for no fewer pages.
- **Q2. The setting's name and grammar.** Answered: (a), 2026-12-16. (a) `--min-text-size <pt>`, config `min-text-size` under `pdf:` and `pptx:`, MCP and VS Code `minTextSize`; the size the smallest regular text (a 10 px label) prints at, in points, as a bare number or `<n>pt`, 1 to 24 (Recommended): it says what the reader sees, the value reads the same in every format whatever its px-to-pt ratio, and it doesn't claim to be a font setting. (b) `--floor <pt>`: shorter, but means nothing without the docs. (c) A scale (`--min-scale 0.6`): exact, but the user must know PDF draws 1 px as 1 pt and pptx as 0.75 pt to pick one.
- **Q3. The floor with PDF `--pages 1`.** Answered: (a), 2026-12-16. (a) `--min-text-size` on the command line, or `pdf.minTextSize` in an MCP call, with PDF whose `--pages` resolves to `1` is exit 2 (`nowline: --min-text-size applies to pdf with --pages auto, and to pptx.`); a config key or VS Code setting is a stored preference and is simply unused then (Recommended): matches D1's answered Q3 (an explicit flag that can't apply is an error) and `--pages` with pptx. (b) Setting a floor implies `--pages auto`: one fewer flag, but two keys then decide whether PDF splits. (c) Accepted and ignored everywhere: silent.

### C3 Budget: about $20 of $15 spent with m1.s2-s4 still to build
Kind: decision
Rec: (a) raise it to about $40 (PR 1's driver and review round, the root's wakes, and the incremental main review this check-in calls for) (b) raise it to about $32 and skip the main review until the run's end (c) stop after this check-in and leave m1 for a later run
Outcome: pending
Note:

### C4 Confirm PR 2's decisions (D5)
Kind: decision
Rec: (a) confirm all nine as merged (b) undo the ones you name, as a follow-up step in PR 1
Outcome: decided: (a), confirm all nine (Owner, 2026-12-16)
Note: "c4: ok"
