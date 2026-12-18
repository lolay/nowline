# Deck export

Status: check-in, 2026-12-18 06:52 UTC. PR 1 merged; PR 2 merge-ready (C4); PR 3 building; PR 4 building; m5 waits on the walk (C2 open) and PR 2's merge. Owner: needed, 2 items to walk.
Run branch: `run/deck-export`
Root: session_01U87if65YtyPYfLK4uctH84 https://claude.ai/code/session_01U87if65YtyPYfLK4uctH84
Handle: avocet
Budget: about $30 for the run (API-equivalent). Spent ~$14.65 as of check-in 1 (root $4.99, m5.s1 subagent $5.46, PR 1's driver $4.20).

## Goal

A roadmap drops into a slide deck under the deck's own titles without post-processing: the slide shows the deck's background, the header card can be left out, the "Powered by nowline" mark stops costing a band of height, the author chooses which lanes start a new slide, and a split says so. Source: [lolay/nowline#455](https://github.com/lolay/nowline/issues/455), decided item by item in a walk whose outcomes are posted on the issue ([comment](https://github.com/lolay/nowline/issues/455#issuecomment-7831571238)). Every PR cites `Part of #455`, never a closing keyword.

Not planned:
- **#455 ask 6, smaller `title-only` margins.** Declined: a named margin is its template's own body area, so the roadmap lines up with the title text, and the reporter's theme differs from Simple Light. `--margin 80.1pt,9pt,22pt` already does it; m6 documents it.
- **A swimlane filter** (render only some lanes). Deferred until someone asks to render a subset of lanes; it needs its own rules for edges, markers and footnotes into hidden lanes, as `specs/render-cutoff.md` D6 had for `--until`.
- **A flag override for `attribution-position`** (like `--non-working` over `default roadmap non-working:`). Deferred until someone needs one roadmap rendered two ways.

## End state

Known: partial
Where this goes: pptx and PDF land at deck size with no hand edits. The next asks are likely the swimlane filter and a per-export attribution override, both deferred above, and the `specs/milestones.md` candidate to outline the attribution mark as paths.
Reuse goals: the forced-break list in `paginate` should serve the swimlane filter's page planning; the attribution slots should serve the outlined mark unchanged.
Built for it now (under ~10% extra): `paginate` takes the forced breaks as a set of lane ids, not a flag, so a filter can pass the lanes it keeps through the same planner. The slot choice is one function over the positioned model returning a box, so a different mark drawing reuses it.
Deferred, with trigger: the swimlane filter (a user ask for a subset of lanes); `--attribution-position` (one roadmap needed in two placements).

## Shape

Created:

- `tests/header-empty-title.nowline` (m2.s1): a gallery fixture for the empty-title case; no fixture has one
- `packages/layout/test/paginate-page-break.test.ts` (m4.s2): forced-break packing; the only paginate test file covers footnotes
- `packages/layout/test/attribution-position.test.ts` (m5.s2): one test per slot and fallback; no layout test covers the mark
- `.changelog/feature-split-notice.txt` (m1.s1): changelog fragment
- `.changelog/feature-empty-title-no-card.txt` (m2.s1): changelog fragment
- `.changelog/feature-background-none.txt` (m3.s2): changelog fragment
- `packages/vscode-extension/.changelog/feature-background-none.txt` (m3.s2): the extension's fragment for its new setting
- `.changelog/feature-page-break.txt` (m4.s1): changelog fragment
- `packages/vscode-extension/.changelog/feature-page-break.txt` (m4.s1): the extension's fragment for its new setting
- `.changelog/feature-attribution-position.txt` (m5.s2): changelog fragment
- `specs/handoffs/attribution-position-review/` (m5.s3): PR review images, deleted in the PR's last commit

Modified:

- `packages/export-core/src/page-plan.ts`
- `packages/export-core/test/page-plan.test.ts`
- `packages/layout/src/phases/measure.ts`
- `packages/layout/src/nodes/header-node.ts`
- `packages/layout/src/phases/finalize.ts`
- `packages/layout/src/paginate.ts`
- `packages/layout/src/style-resolution.ts`
- `packages/layout/src/types.ts`
- `packages/layout/test/header-node.test.ts`
- `packages/renderer/src/svg/header.ts`
- `packages/renderer/src/svg/render.ts`
- `packages/renderer/src/svg/page.ts`
- `packages/renderer/test/render.test.ts`
- `packages/core/src/language/value-tables.ts`
- `packages/core/src/convert/printer.ts`
- `packages/config/src/export-options.ts`
- `packages/config/src/option-docs.ts`
- `packages/config/src/window-rules.ts`
- `packages/config/test/export-options.test.ts`
- `packages/config/test/window-rules.test.ts`
- `packages/export/src/index.ts`
- `packages/export-pptx/src/translate.ts`
- `packages/export-pptx/test/translate.test.ts`
- `packages/export-pptx/README.md`
- `packages/cli/src/cli/argv-options.ts`
- `packages/cli/src/cli/args.ts`
- `packages/cli/src/cli/options.ts`
- `packages/cli/src/cli/help.ts`
- `packages/cli/src/commands/render.ts`
- `packages/cli/man/nowline.1`
- `packages/cli/man/fr/nowline.1`
- `packages/cli/man/nowline.5`
- `packages/cli/man/fr/nowline.5`
- `packages/cli/README.md`
- `packages/mcp/src/server.ts`
- `packages/mcp/src/options.ts`
- `packages/mcp/src/capabilities.ts`
- `packages/vscode-extension/package.json`
- `packages/vscode-extension/src/preview/option-resolver.ts`
- `packages/vscode-extension/src/export/in-process.ts`
- `packages/vscode-extension/src/export/export-targets.ts`
- `packages/vscode-extension/src/export/export-options.ts`
- `packages/vscode-extension/syntaxes/nowline.tmLanguage.json`
- `packages/vscode-extension/README.md`
- `packages/nowline-action/action.yml`
- `packages/nowline-action/src/flags.ts`
- `packages/nowline-action/src/inputs.ts`
- `packages/nowline-action/README.md`
- `grammars/nowline.tmLanguage.json`
- `packages/integration-tests/test/__snapshots__/`
- `packages/integration-tests/determinism/hashes.json`
- `plugins/nowline/skills/roadmap/SKILL.md`
- `specs/dsl.md`
- `specs/rendering.md`
- `specs/layout-phases.md`
- `specs/paged-export.md`
- `specs/pptx-export.md`
- `specs/cli.md`
- `specs/mcp.md`

## Execution

Recommended: agerpoint-plan-orchestrate, Opus high (the root; m5.s1 [deep] is the highest tier). One repo, 10 steps (1 deep, 8 exec, 1 fast) in about 5 prospective waves, landing as 6 PRs (rule 2): m1 to m4 are independent and run at once, m5 stacks on m2 and lands after m4, m6 waits for the rest. Workers by tier: [deep] Opus high, [exec] Sonnet high, [fast] Haiku medium.
Runner-up: this session with subagents, Opus high, landing one PR, if you'd rather review one large diff; with m5's all-fixtures bump in it, I wouldn't.
Chosen: agerpoint-plan-orchestrate, Opus high (2026-12-18)

## PRs

| # | PR | Branch | Base | Steps | Tier, risk | State | Driver |
|---|---|---|---|---|---|---|---|
| 1 | [#465](https://github.com/lolay/nowline/pull/465) | `feature/split-notice` | `main` | m1.s1 | `[check]` | merged, `7e8633e` | session_01U87if6tQx4hWtmLaYEUJEK |
| 2 | [#466](https://github.com/lolay/nowline/pull/466) | `feature/empty-title-no-card` | `main` | m2.s1 | `[check]` | ready, waits for the engineer (C4); head `21970e6` | session_01U87if7WydNbw2mkSobNVFc |
| 3 | - | `feature/background-none` | `main` | m3.s1-s2 | `[check]` | - | session_01U87if8oy7JcyahEFeNWwdv |
| 4 | - | `feature/page-break` | `main` | m4.s1-s2 | `[check]` | - | session_01U87if59RXP62Zy5AUtR5x6 |
| 5 | - | `feature/attribution-position` | `feature/empty-title-no-card` until #2 merges, then `main` | m5.s2-s3 | `[study]` | - | |
| 6 | - | `feature/deck-recipe` | `main`, after 1 to 5 merge | m6.s1 | `[skim]` | - | |

m5.s1 is a design note with no PR: the root pastes it under m5.s2 and stops for the engineer (Q1) before PR 5 starts. PR 5 moves every fixture's render, snapshot, determinism hash and gallery image on purpose (`auto` is the default); its body names the bump and carries the before and after images `AGENTS.md` "Visual changes" asks for. PR 5's header slot reads the empty-title rule PR 2 adds, so it stacks on PR 2. PRs 4 and 5 both touch `packages/layout/src/paginate.ts` (4 the packing loop, 5 the foot band): the root lands 4 first and merges `main` into 5 before it reports merge-ready.

## Decision log

- **D1, reversible: m5.s1's design note runs in an Opus high subagent, not in the root.** Same tier as the root, but reading the layout and paginate code would sit in the root's context for the whole run. Undo: none needed (no code). No PR.
- **D2, reversible: m1.s1's CLI check pins `--now` and asserts one `pptx:` line with the count that date gives.** The spec says `tests/paged-tall.nowline` at google title-only names 3 slides; that holds only with today's date (a width-limited split, labels at 3.1 pt); with `--now 2026-02-09` it is 13. The point of the check is one notice, not the number. Undo: assert 3 with today's date (a test that changes as the calendar moves). PR 1.

- **D3, reversible (PR 1's driver): the split notice's open edges.** Multi-window and `--split`: one line, only when a piece really draws more than one page, the width sentence from the smallest-scale split piece, and no "keeps one" clause; a piece that stays one page keeps its own width notice. PDF's "floor above 10 pt" sentence folds into the split line. The count is the pages `paginate` drew, through an exported `splitNotice`; `PagePlanResult` gained `pages` and `noticeParts` for m4.s2. PR tier `[check]`, not the planned `[skim]`. Undo: the multi-window branch of `planPagedExport`. PR 1.

- **D4, reversible (PR 2's driver): the empty-title card's edges.** A roadmap `icon:` keeps the card too, beside author, owner, link and logo. The card-less beside column is the widest top-level lane tab's right edge plus 10 px; lanes inside an isolated include region don't count. Only an authored `""` drops the card; no roadmap line or no title keeps today's card, so no snapshot or hash moves. Lane-tab geometry moved to `layout/src/lane-tab.ts` so `measure` can size the column; the printer now prints an authored `""` (round-trip), outside the Shape list. Undo: `!icon` in `HeaderNode.measure`, `laneColumnWidth`. PR 2.

## Deviations

1. **env: Node 22, not the `.nvmrc` 26.14.0.** Plan: Node 26. Reality: the cloud container has Node 22.23.5 and no version manager; `engines` asks for >=22 and `make init` succeeds. Did: build and test on 22 locally; CI's Node 26 cell is the gate for 26.
2. **env: the agerpoint plugin loads in child sessions.** Plan: none stated. Reality: this root is itself a `create_session` child and has the plugin's skills and the `agerpoint:plan-worker` agent. Did: drivers load `agerpoint-ship-it` by name, no bok path in their prompts.
3. **PR 4 starts after a driver slot frees, not with PRs 1 to 3.** Plan: m1 to m4 run at once. Reality: three live children is the pool cap, and PR 4's files overlap PR 1's (`page-plan.ts` `planPages`, `specs/paged-export.md` D6) and PR 3's (`@nowline/config` option tables, every CLI, MCP, VS Code and Action surface file, `specs/cli.md`). PRs 1, 2 and 3 touch disjoint code. Did: start PRs 2, 1 and 3; PR 4 starts from `main` when one of them merges, and its driver merges `main` in after the others land.

## Check-in queue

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
Outcome: pending
Note:

## Steps

### ⬜ m1 - A split says so

Every pptx split, and every PDF `--pages auto` split, prints one notice with the page count and the `--min-text-size` that keeps one page (walk t5).

#### ✅ s1 - [exec] Split notice in planPages (done)
State: done `0998ca4`, PR 1. One split notice with the page count and the keep-one `--min-text-size`; width-limited splits fold into the same line.

Preflight (outstanding, check at the run's start):
- [x] `make doctor` fails in this cloud environment on `triage not found` (a Homebrew tool); confirm nothing the run uses needs it, or note it as unrelated. Checked 2026-12-18: only `make doctor` calls triage; `make pre-push` and `make ci` don't.
- [x] m5.s3's and every PR body's review images need `soffice` (pptx to PNG) and ImageMagick's `montage`; both were present in the planning container. A run container without them installs ImageMagick or links the review gallery, per `AGENTS.md` "Visual changes". Checked 2026-12-18: both on PATH in the root's container.
- [x] No new hosts or credentials: every step builds and tests offline from the frozen lockfile. Checked 2026-12-18: `make init` installs from the frozen lockfile through the proxy with no new host.

In `packages/export-core/src/page-plan.ts`, `planPages` adds a notice whenever it returns more than one page: `pptx: split into 2 slides to keep labels at 8 pt; --min-text-size 5 keeps one slide` (PDF: `pages`), the value being the single-page label size at k1 rounded down to a whole point; the clause is left out when that value is below 1 pt (the floor's minimum). A width-limited split folds the width notice into the same line (`pptx: split into 16 slides; labels draw at 4.0 pt, below the 8 pt floor, because the roadmap is 2,220 px wide; try a wider --page-size, or --width`) instead of printing two. A single page keeps today's notices exactly. With `--split` pieces, one notice for the whole export, counting every page. Notices go through `onNotice`, so `--strict` doesn't fail on them. Update `specs/paged-export.md` D6 step 3 and 4 with the wording, and `specs/pptx-export.md`'s notice examples. Changelog: `.changelog/feature-split-notice.txt`, `changed`.
Checks: unit tests in `packages/export-core/test/` for a clean split (`examples/platform-2026.nowline` shape: 2 slides, "keeps one" at 5), a width-limited split (one line, no second notice), a split whose single-page size is under 1 pt (no clause), and a one-page export (unchanged); a CLI integration test that `tests/paged-tall.nowline` at `--page-size google --margin title-only` prints exactly one `pptx:` line naming 3 slides; `make pre-push` green.

### ⬜ m2 - An empty title draws no header card

`roadmap my-id ""` with no author, owner, logo or link draws no header card, and the lane-label column narrows to the lane tabs (walk t2). A missing title still falls back to the id.

#### ✅ s1 - [exec] Layout and renderer skip an empty card (done)
State: done `88ff3fc`, PR 2. An empty title with no author, owner, logo or link draws no card; checkpoint posted.

Review: checkpoint
In `packages/layout` (`phases/measure.ts:151` keeps `""` as is, `nodes/header-node.ts` `sizeBesideHeader` clamps the card to 120 px at :339-342 and sets `chartLeftX` at :156, finalize f15 `header`), an empty-string title with no author, owner, logo or link measures as no card: `beside` mode drops the 120 px minimum column and sizes the lane-label column by the lane tabs (and the marker-row labels' `chartLeftX` rule that reads the card's right edge), and `above` mode drops the 72 px band. The renderer's header layer (`packages/renderer/src/svg/header.ts` `renderHeader`, which always draws the card rect today) draws nothing for it. The pptx `dc:title` keeps its `'Nowline Roadmap'` fallback. Paged output repeats a head band without the card. Docs: `specs/dsl.md` (the roadmap declaration: an empty title draws no card; a missing one shows the id), `specs/rendering.md` § Roadmap Header. Add `tests/header-empty-title.nowline` (one lane, `roadmap header-empty ""`) so the case renders in the gallery. Changelog: `.changelog/feature-empty-title-no-card.txt`, `changed`.
Checks: layout tests that an empty title gives no header box and a label column no wider than its widest lane tab plus padding, in both `beside` and `above`; that `""` with an `author:` still draws the card; that a missing title still draws the id. No existing snapshot or determinism hash changes (no fixture has an empty title); `make pre-push` green. The PR body shows before and after of the new fixture (before: today's empty 114 px card) per `AGENTS.md` "Visual changes", as a report.

### ⬜ m3 - `--background none`

A render option that leaves out the canvas background, so svg and png come out transparent and pptx writes no slide background, and the deck's own shows through (walk t1).

#### ⬜ s1 - [exec] The option and the renderer
State: running session_01U87if8oy7JcyahEFeNWwdv (PR 3's driver), since 06:13 UTC, PENDING a runner.

Add `background` to `@nowline/config` (`src/export-options.ts` with its `CONFIG_KEY_DOCS` row in `src/option-docs.ts`, which `--print-config` reads; values `theme`, the default, and `none`; flag `--background`, rc key `background`, formats svg, png, pptx; any other format with `none` is an input error naming the formats, the same rule and wording as the other format-limited options). The renderer takes it (`RenderOptions`, `packages/renderer/src/svg/render.ts:70-87`) and, under `none`, omits the full-canvas background rect (`render.ts:149-158`; paged SVGs go through the same function); everything else keeps its theme colors. `@nowline/export`'s `RenderInputs` passes it, and its `exportPng` call passes `background: 'transparent'`, since `export-png` paints `options.background ?? model.backgroundColor` into Resvg whatever the SVG holds. HTML keeps its page color (not in the decided formats). With no background rect the pptx translator's background detection (`packages/export-pptx/src/translate.ts:1364-1410`: only the first root rect, if it covers the canvas) finds none, so the slide gets no `p:bg` and no `background` shape; check that a lane frame or the timeline panel is never mistaken for it, and harden the detection if it could be. Docs: `specs/cli.md`, `specs/rendering.md` (the background rect), `specs/pptx-export.md` element map row.
Checks: renderer test that `none` emits no full-canvas rect and `theme` is byte-identical to today; png test that a corner pixel is transparent; export-pptx test that the slide XML has no `p:bg` and no shape named `background`; config tests for the format check; default output's determinism hashes unchanged.

#### ⬜ s2 - [exec] Surfaces
State: running session_01U87if8oy7JcyahEFeNWwdv (PR 3's driver), since 06:13 UTC, PENDING a runner.

Wire `background` through every surface from the config spec, none restating its rule: CLI (`src/cli/argv-options.ts`, `args.ts`, `options.ts`, `commands/render.ts`, `help.ts`, `man/nowline.1`, `man/fr/nowline.1`, `README.md`), MCP (`src/server.ts` schema beside `nonWorkingSchema`, `src/options.ts`, `src/capabilities.ts` for the format limit), VS Code (`package.json` setting, `src/preview/option-resolver.ts`, `src/export/in-process.ts`, `src/export/export-targets.ts`, README), the Action (`action.yml`, `src/flags.ts`, `src/inputs.ts`, README; `make lint` runs its flag-parity check). Changelog: `.changelog/feature-background-none.txt` (`added`) and `packages/vscode-extension/.changelog/feature-background-none.txt`.
Checks: each surface's existing option tests extended (CLI integration, MCP smoke, VS Code export-config, the Action's input lint); `make pre-push` green. The PR body shows a pptx slide before and after on a white page.

### ⬜ m4 - `--page-break <swimlane ids>`

Each listed swimlane starts a new page or slide; everything else packs as today (walk t6).

#### ⬜ s1 - [exec] The option and its validation
State: running session_01U87if59RXP62Zy5AUtR5x6 (PR 4's driver), since 06:47 UTC.

Review: checkpoint
Add `page-break` to `@nowline/config` beside `SPLIT_SPEC` (`src/export-options.ts:189-229`, its rules beside `checkSplitPage` in `src/window-rules.ts`, a `CONFIG_KEY_DOCS` row; flag `--page-break <id>[,<id>...]`, rc key `page-break`, `--page-break -` clears a config value like `--split -`; formats pdf and pptx; PDF needs `--pages auto`; a `content` page size is an error, as for `--split`). The ids are checked against the roadmap's swimlanes after includes resolve: the top-level lanes, and the lanes inside an isolated include region (the only nested lanes the positioned model has: `PositionedSwimlane.nested` is always empty, `layout/src/nodes/include-node.ts:89-101`); an unknown id is an input error listing the valid ids; the first lane on the roadmap is allowed and does nothing. Wire it through the same surfaces `--split` reaches (CLI `src/cli/options.ts`, help, man pages en and fr; MCP beside `resolveMcpSplit` in `src/options.ts`; VS Code `src/export/export-options.ts`; the Action `src/inputs.ts`), plus `get_capabilities`. Docs: `specs/cli.md`, `specs/paged-export.md` D11 errors, `specs/mcp.md`. Changelog: `.changelog/feature-page-break.txt` (`added`) and the extension fragment.
Checks: config tests for parsing, clearing, the format and page-size checks and the unknown-id message; CLI and MCP tests that the option reaches the kernel.

#### ⬜ s2 - [exec] Forced breaks in planPages and paginate
State: running session_01U87if59RXP62Zy5AUtR5x6 (PR 4's driver), since 06:47 UTC.

`paginate` (`packages/layout/src/paginate.ts`) takes the forced-break ids through `PaginateOptions` and starts a new page before each listed lane: a top-level lane at its block start (the packing loop's branch at :211-216, taken when the lane is listed even if it fits); a lane inside an isolated include region as a forced cut at its top in `blockCuts`, with the region's continuation as for any break between its lanes. `@nowline/export`'s `planPagedExport` calls `paginate` in three places (page counting, single window, multi-window); all three pass the ids. A lane taller than a page still breaks inside itself. `planPages` treats any forced break as a split (step 2's one-page case no longer applies) and keeps D6's search: the largest k at or under the width fit that fits the forced groups in the fewest pages, one k for every page; the m1 notice counts these pages too. With `--split`, the breaks apply inside each piece. Docs: `specs/paged-export.md` D6 (a "Forced breaks" paragraph beside Packing).
Checks: paginate tests on `tests/partner-multi.nowline` (`--page-break docs,support` gives 3 pages, each starting with that lane; no flag gives today's 2), a lane inside an isolated include (`tests/paged-include.nowline`), a forced break on a lane taller than a page, and with `--split`; a CLI integration test for pptx page count; existing paged goldens unchanged; `make pre-push` green. The PR body shows `tests/partner-multi.nowline` before and after at `--page-size google --margin title-only`, as a report.

### ⬜ m5 - `attribution-position`

A roadmap-only style key `attribution-position: auto | swimlane | header | bottom`, default `auto`, in every format; no `none` (walk t3). `auto` takes the first slot with room, so the 35.44 px band under the last lane goes away whenever another slot fits.

#### ✅ s1 - [deep] The slots' geometry (done)
State: done `7659ef6` (measured on main), no PR. The design note is pasted under m5.s2 (`#### m5.s1 design note`); its review is C1.

Why deep: the slot rules decide every fixture's render and snapshot, and getting the room checks wrong means a second all-fixtures bump.
Review: stop
A design note, no code: for each slot, the box the mark takes and the room test. `swimlane`: the bottom of the lane-label column under the last lane's tab (on a paged render, each page's last lane), inset like the tab, when the column is at least the mark's width (`ATTRIBUTION_GLYPH_WIDTH`) plus insets wide and the gap between the tab's bottom and the lane's bottom holds its height plus insets; how nested lanes, an isolated include region as the last block, the footnote panel and `timeline-position: bottom` or `both` change the answer. `header`: the empty top-left cell when m2's rule leaves no card; with a card, its bottom-right inside the card, growing the card one row when the title, author or owner leaves no room, and whether that growth moves the chart (beside) or the band (above). `bottom`: today's band. `auto`: swimlane, then header, then bottom. An explicit slot with no room falls back to `bottom` with an info notice (wording given). What `paginate` changes: the foot band holds only the bottom timeline when the mark isn't in the band. Measure the note against the corpus (how many fixtures land in each slot under `auto`) and include the counts.

#### ⬜ s2 - [exec] The key, the layout and the renderer
State: parked C1, m5.s1's review (Review: stop).

Build s1's note. The key: `@nowline/core`'s `src/language/value-tables.ts` (`STYLE_PROP_ENUMS`, `STYLE_PROP_KEYS`, `ROADMAP_ONLY_STYLE_KEYS`, so `NL.W0703` and `NL.E0804` apply and the value check and LSP completion read it with no edit of their own), the printer's key order (`src/convert/printer.ts`), layout's `src/style-resolution.ts` and `src/types.ts`, and both TextMate grammars (`grammars/nowline.tmLanguage.json`, `packages/vscode-extension/syntaxes/nowline.tmLanguage.json`). Layout: finalize f16 `attribution` (`phases/finalize.ts:1221-1240`) picks the slot and grows the canvas only for `bottom`; `paginate`'s `pageBands` (:128-161) and the renderer's per-page shift (`renderer/src/svg/page.ts:221-231`) follow. Renderer: `renderAttributionMark` (`svg/header.ts:199`) draws at the chosen box. Docs: `specs/dsl.md` (the style table row, the roadmap-only key list, rule 19's value list, rule 20's), `packages/cli/man/nowline.5` and its French page, `specs/rendering.md` (§ Roadmap Header's attribution line, which today wrongly puts the mark in the card's corner, and the attribution section), `specs/layout-phases.md` f16, `specs/paged-export.md` D6's foot band. Changelog: `.changelog/feature-attribution-position.txt`, `added` and `changed` (the default moves the mark).
Checks: core validator tests for the values, `NL.W0703`, `NL.E0804`; LSP completion test; layout tests per slot and per fallback on small inputs (a one-lane roadmap, a nested lane, an include region last, footnotes, a long title for the card's growth); paginate test that a split's pages have no band when the slot is `swimlane`.

##### m5.s1 design note

Written by the m5.s1 subagent (Opus high, D1), 2026-12-18; measured on `main` at `7659ef6` with `--now 2026-02-09`. Builds on m2's empty-title rule as the spec states it (m2 was building in parallel). R1 below waits on C1.

**Constants.** W = `ATTRIBUTION_GLYPH_WIDTH` = 76.164; H = `ATTRIBUTION_GLYPH_HEIGHT` = 11.44; B = `ATTRIBUTION_WORDMARK_FONT_SIZE × ATTRIBUTION_SCALE` = 8.8 (mark top to baseline); G = `GUTTER_PX` = 12; BAND = 2G + H = 35.44; T = `FRAME_TAB_OFFSET_FROM_BOX_PX` = 10 (the tab's left inset, also its top offset); TAB_FOOT = 10 + `FRAME_TAB_HEIGHT_PX` + 6 = 38 (swimlane-node's `TAB_BOTTOM_Y`). So MIN_COL = T + W = 86.164 and MIN_LANE = TAB_FOOT + H + T = 59.44.

**`swimlane`.** L is the last leaf lane: of every lane in `model.swimlanes` (descending into `nested`; a leaf has no `nested`) and every `includes[].nestedSwimlanes`, the one with the greatest `box.y + box.height`; on a tie, the later in document order.

- Box: `{x: L.box.x + T, y: L.box.y + L.box.height − T − H, w: W, h: H}`, the bottom-left of the label column, aligned with L's tab.
- Room, all three: L exists; `box.x + W ≤ chartLeftX` (`measured.header.chartLeftX` = `model.chartBox.x`), i.e. chartLeftX ≥ 86.164 (bars start at chartLeftX + G, so G stays clear); `box.y ≥ L.box.y + (L.tab ? TAB_FOOT : T)`, i.e. L.box.height ≥ 59.44 (31.44 with no tab).
- The third test always holds on one page (the lane floor is `max(step + 32, …)` = 96 with the fixed 64 px step), so f16 asserts it rather than branching. A single page has room exactly when a lane exists and the header is beside with a card (a card column is at least 120 px). Above mode never has room (chartLeftX = 0).
- Nested lanes: the leaf rule; `lane.nested` is always empty today, so this only future-proofs it.
- An isolated include region as the last block: L is the region's last lane (box.x = 0, so the mark sits at x = 10, inside the dashed frame at x = 8, level with that lane's tab); the region's 14 px bottom inset stays below it. 7 corpus files.
- Footnote panel: untouched; the mark sits in L above it.
- `timeline-position: bottom` or `both`: the bottom tick panel sits under L (f8), the mark stays in L above it. They only affect the no-card `header` cell.

**`header`, with a card** (m2 leaves one):

- cardX = `header.box.x + cardBox.x`, cardY likewise; mb (the mark's baseline) = `cardY + cardBox.height − HEADER_CARD_PADDING_BOTTOM` (14). On a beside card that hugs its text, mb is the last text line's baseline.
- Box: `{x: cardX + cardBox.width − HEADER_CARD_PADDING_X − W, y: mb − B, w: W, h: H}`.
- Room: every text line whose baseline is within 14 of mb ends at or before `box.x − G`. Line ends from textX = cardX + 16 + `logoSlot`: title `(i==0 ? iconLead : 0) + estimateTextWidth(line, 16)`, or `linkOffsetX + 14` on the last title line with a link; author `estimateTextWidth(line, 11)`; owner `headerOwnerIndent + estimateOwnerNameWidth(line, 11, ownerStyle)`. A logo whose box meets the mark's y-range counts as a line ending at its right edge.
- No room: the card grows one row. `sizeBesideHeader` adds `HEADER_AUTHOR_LINE_HEIGHT_PX` (14) to `textCardHeight`, so the mark row joins the text block; `cardHeight = max(textCardHeight, logo + 2·pad)` as today, `textInset.y` re-centres, and mb lands on the new empty row. It then always fits: a card is at least 114 px wide and needs 2·16 + W = 108.16.
- With a logo and a text column narrower than W, the card widens to `logoSlot + 32 + W`; in beside mode that widens chartLeftX too.
- Beside, growth moves the chart: the card's bottom is pinned to `rowsBottomY`, so it grows upward; `minRowsBottomY` (card + 4) rises by 14, and rows and chart move down by `max(0, cardHeight' + 4 − natural rowsBottom)`, 0 to 14 px (capacity and sizing 10 px, teams 0).
- Above, growth moves the band: `aboveHeight = max(logoHeight, cardHeight')` with the row added (as owner and link do today), and `chartTopY = aboveHeight + 8` follows. Measure doesn't know the final canvas width, so in above mode any text line on mb's row means growth, with no width test. A normal 72 px band (title plus author) has nothing on row 58 and never grows.

**`header`, no card** (m2): beside, the empty top-left cell, `{x: T, y: rowsBottomY − H, w: W, h: H}`, its bottom where a card's bottom would be, level with the tabs below; room: chartLeftX ≥ 86.164 and rowsBottomY − H ≥ 4. Above: no cell, never room.

**`bottom`.** Today's band, unchanged: `{x: canvas.final − G − W, y: contentBottomY + G, w: W, h: H}`, height = box.y + H + G (35.44 px under the content); `contentBottomY` is the footnote box's bottom when there are entries, else `chartY.bottom`.

**Canvas height for `swimlane` and `header`:** `contentBottomY + G`, a 12 px tail, 23.44 px less than today.

**`auto` and fallback.**

- `auto`: `swimlane`, then `header`, then `bottom`, with no notice.
- An explicit `swimlane` or `header` with no room draws at `bottom`. An explicit `header` with a card never falls back (growth is part of the slot); `bottom` never falls back.
- The fallback is info insight `NL.I1009` (the next free code; S3: info comes from layout insights), its wording once in core messages (en and fr). The export kernel also emits it through `onNotice`, read from `model.attribution.fallback` the way `cutsEverythingNotice` works, so the CLI shows it. English:
  - `attribution-position: swimlane has no room under the last swimlane's tab; the "Powered by nowline" mark draws at the bottom instead.`
  - `attribution-position: header has no room: the roadmap has no header card and the top-left corner is too small; the "Powered by nowline" mark draws at the bottom instead.`
  - Paged, from `paginate` notices (`planPagedExport` prefixes `pptx: ` or `pdf: `): `attribution-position: swimlane has no room in the last swimlane on page 2; the "Powered by nowline" mark draws at the bottom of every page.` Lists read `pages 2 and 5`, `pages 2, 5 and 7`.

**Order of operations.**

- Measure (phase 1) decides the slot, since header growth feeds `minRowsBottomY`, `aboveHeight` and `chartTopY`. Its inputs are all known there: `roadmapStyle.attributionPosition`; whether a lane exists (`resolved` swimlanes, or any isolated region's lanes); the m2 card rule; `chartLeftX`; the text lines. The single-page lane-height test is the invariant above.
- Measure passes `markRow` into `HeaderNode`; `MeasuredHeader` carries `{requested, slot, fallback?}`. Placement is unchanged; f15 places the card, grown if needed.
- f16 `attribution` (reads footnotes, chartBottom, canvas, header, laneY) computes the slot's box from the f7-translated lanes and the placed card, and sets the height to `contentBottomY + (bottom ? BAND : G)`.
- The model keeps `header.attributionBox` as the box drawn, so the single-page renderer is unchanged, and adds `attribution: {requested, slot, fallback?, bottomBox}`, `bottomBox` being the `bottom` formula, for band pages.

**`paginate` and the renderer.**

- `pageBands` needs no code change: `footA` and `footB` end at `model.height`, so they hold the mark only when the slot is `bottom`; otherwise the foot band is the bottom timeline, the wave legend and the 12 px tail.
- `header`: the head band repeats unshifted, so the same box on every page.
- `swimlane`: per lane page, L is the leaf with the greatest visible bottom vB = `min(L bottom, y1)`. In page coordinates, with dy = laneTop + inset − y0: box `{x: L.box.x + T, y: vB + dy − T − H}`; room: `box.y ≥ tabBottom + 6`, where tabBottom is `L.box.y + dy + 32` when L starts on the page, and, when L continues from the page before, the repeated tab's bottom: `laneTop + regionBand + PAGE_TAB_TOP_PX + k·(FRAME_TAB_HEIGHT_PX + PAGE_TAB_GAP_PX) + FRAME_TAB_HEIGHT_PX`, k being L's index among the `continuedHosts` lane hosts and regionBand the continued region's `regionContinuationBand`, else 0. The result goes in `PageSlice.attribution = {kind: 'lane', box}`.
- If any lane page has no room, `paginate` re-packs the whole export in band mode (R4): the last foot segment gets `BAND − G` added, every page draws at `bottomBox`, and the notice fires if the slot was explicit. This runs inside `paginate`, so `countPages` agrees.
- A footnotes-only page (y1 = y0) is `{kind: 'band'}` (R5); `placeFootnotes` and `placeFootnotesAsBlock` pack such pages against `body − (BAND − G)`, and the page grows by `BAND − G`.
- Renderer, `page.ts:221-231`: `lane` draws at `page.attribution.box` with no shift; `head`, no shift; `band`, today's `attributionShift` applied to `bottomBox`.

**Corpus under `auto`** (`--now 2026-02-09`, measured from the positioned model).

- Single-page SVG, 91 files (19 examples, 72 tests): `swimlane` 90 (7 with a region's lane last, 18 with footnotes, 3 with a bottom tick panel, 10 with a wave legend); `header` 1, `tests/logo-above-xl.nowline` (above mode, 224×92 band, nothing on row 78, so no growth; box x 131.8, y 69.2); `bottom` 0. Every beside chartLeftX is at least 120, every lane at least 96 px tall, and nothing in any lane sits left of chartLeftX + 1.
- pptx `--page-size google --margin title-only`: 34 files fit one slide (33 `swimlane`, 1 `header`). 57 split into 223 slides: 211 lane slides take `swimlane`; 9 footnotes-only slides take a band (examples/platform-2026 slide 5, container-footnotes 6, entity-owner-styles 4, footnote-runs 3 and 4, inline-date-corners 9, paged-tall 13, start-bound-crossings 5, title-line-breaks 3); tests/marker-predecessor-arrows falls back to the band on all 3 slides (on slide 2 its last lane, the include region's "plugin", shows only its tab).
- Losing the 23.44 px changes the slide count of 12 files: examples/waves-program 3→2; capacity-items 5→4; capacity-lanes 5→3; entity-owner-styles 5→4; inline-date-corners 11→9; isolate-include-multi 4→3; item-hide, non-working-hide and non-working-show 2→1; parallel-in-parallel 4→3; swimlane-after 4→3; utilization-states 5→4.
- PR 5's report fixtures: sizing (pptx google title-only) 1 slide, `swimlane` in "web"; capacity (svg) `swimlane` in "engineering", box (10, 140.56), canvas height 197.44→174; paged-tall (pptx, one content-sized slide) `swimlane` in "docs", above the footnote panel.
- Unsure: tests/header-empty-title.nowline (not on main; its slot depends on R1); footnote-runs slide 3 has 12 px spare, so reserving the band moves an entry (probably still 4 slides); marker-predecessor-arrows depends on R4.

**Risks and two-way readings** (the note's reading first).

- **R1, waits on C1.** m2 narrows the label column to the widest tab plus padding, so a short lane title (a tab under about 76 px) fails the width test and an empty-title roadmap falls back to `bottom`, which is the deck case itself. Reading: with no card and the slot not `bottom`, floor chartLeftX at 86.164, relaxing m2's "no wider than its widest tab plus padding" once m5 lands.
- **R2.** "The band goes away" reads as content plus a G = 12 tail; a 0 tail half-clips the lane's bottom stroke.
- **R3.** Header growth counts as room under `auto`. Only logo-above-xl reaches `header` and it doesn't grow, so the counts are the same either way.
- **R4.** A paged lane page with no room sends the whole export to the band. The alternative, a per-page re-pack with a reserved band, can turn a clean cut into a row cut; `header` can't be a paged fallback without re-laying out the roadmap.
- **R5.** A footnotes-only page has no lane, so it takes a band, and is left out of the explicit-slot notice.
- **R6.** The above-mode same-row test can't see the final canvas width (a `--until` canvas can end narrower than natural), so any text on the mark's row means growth.
- **R7.** Today `renderAttributionMark` returns '' when `model.swimlanes` is empty, even with region lanes. Left as is.
- **R8.** `specs/rendering.md:118` puts the mark in the header box's corner; s2's doc fix covers it.

#### ⬜ s3 - [exec] Goldens and the visual report
State: parked C1, builds on m5.s2.

Regenerate the integration snapshots (no Makefile target: `UPDATE_LAYOUT_SNAPSHOTS=1` on the integration-tests run, `packages/integration-tests/test/snapshot.helpers.ts`), the determinism hashes (`make determinism-update`) and the review gallery (`make gallery`), and list in the PR body every changed snapshot and hash key. Report per `AGENTS.md` "Visual changes": before and after PNG pairs from the real build for `examples/sizing.nowline` (pptx at `--page-size google --margin title-only`), `examples/capacity.nowline` (svg) and `tests/paged-tall.nowline` (pptx, one page), each with its `.nowline` excerpt, committed under `specs/handoffs/attribution-position-review/` and deleted in the PR's last commit. Include s1's per-slot counts.
Checks: `make pre-push` green (the snapshot and determinism gates pass on the new goldens), and `make pre-commit` once, since every suite's goldens moved.

### ⬜ m6 - The deck recipe

#### ⬜ s1 - [fast] README recipe and skill sentence

In `packages/export-pptx/README.md`: fix the stale lines (it says the export is one slide, and that shadows, arrowheads, dashes, hatching, hyperlinks, icons and logos arrive later), and add about four lines under "Slide size" for a deck: `--page-size google` (or `widescreen` for PowerPoint) with `--margin title-only` and `--background none`; an empty roadmap title to leave out the header card; `--page-break` for chosen lanes; an explicit 3-value `--margin` for a tighter fit than `title-only`; import with Slides' File > Import slides or open the .pptx from Drive (the reporter found that paste from PowerPoint or Keynote lands as one image; say it's their report). In `plugins/nowline/skills/roadmap/SKILL.md` § 4, one sentence: for a deck, `export_roadmap` with `pageSize: "google"` or `"widescreen"`, `margin: "title-only"`, `background: "none"`, and `pageBreak` for chosen lanes; `packages/mcp/src/generated/skills.ts` is gitignored and regenerates at build. No changelog fragment (docs only; `no-changelog` label).
Checks: `make pre-push` green; every flag the text names exists in `nowline --help`.

## Open questions

Every product decision was taken in the walk ([outcomes](https://github.com/lolay/nowline/issues/455#issuecomment-7831571238)). One review point the tiering proposed:

### Q1 Stop for the slot design before the all-fixtures build?

Kind: decision
Rec: (a) `Review: stop` on m5.s1 (Recommended): the note fixes where the mark lands in every render, with the per-slot corpus counts, and a wrong call costs a second all-fixtures snapshot bump; m1 to m4 keep running while it waits. (b) `Review: checkpoint`: an FYI, the build goes on, and you see the slots first in PR 5's images.
Outcome: decided: (a), 2026-12-18
