# Paged export refinements: include regions, footnote flow, a text-size floor

Status: check-in, 2026-12-16 07:10 UTC. m1 done: PR 1 ([#425](https://github.com/lolay/nowline/pull/425)) merged by the Owner at 07:08 UTC; m2 done and folded. The m1 boundary is the run's last check-in. Owner: needed, 1 item to walk.
Run branch: `run/paged-export-refinements`
Root: session_01U87if8SBRziWcpL7wqmeNg https://claude.ai/code/session_01U87if8SBRziWcpL7wqmeNg
Handle: kestrel
Budget: about $40 for the run (API-equivalent), raised from $15 by the Owner at the m2 check-in (C3). Spent ~$41 as of 07:10 UTC, over (C8): root $16.3 with the m1.s1 subagent, PR 1's driver $9.0, PR 2's driver $8.8, the r4 review $6.8; both drivers' subagents unknown (PR 1's s2+s3 subagent used about 330k tokens).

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
| 1 | [#425](https://github.com/lolay/nowline/pull/425) | `feature/m4.20-paged-regions-footnotes` | `main` | m1.s1-s5 | `[study]`: changes paged renders and possibly pptx goldens | merged, `a315199` by the Owner 2026-12-16 07:08 UTC | session_01U87if7c2jiB2mTEEzk4Wb9 |
| 2 | [#423](https://github.com/lolay/nowline/pull/423) | `feature/m4.20-min-text-size` | `main` | m2.s1-s4 | `[study]`: new public flag, config keys, MCP fields | merged, `c675b0c` by the Owner 2026-12-16 05:04 UTC | session_01U87if5cCbDLPXHwdeBnoWs |

PR 1 and PR 2 touch different code and share only `specs/paged-export.md`. They can be built at once; whichever merges second merges `main` in and resolves that file, then reruns its checks. PR 2's `make lint` fails until the action's `FLAG_EXCEPTIONS` names `min-text-size` (D4's lint doing its job).

## Decision log

- **D1, reversible: m1.s1 runs as a root subagent, and PR 1's driver starts only after the visual gate.** Its result (the mockups and any change to D6) decides whether s2-s4 build as written, so it isn't worth a child's cold start, and the images land on the root's disk where the Owner can be shown them. Undo: none needed; s2-s4 still go to a driver. PR 1.
- **D2, reversible: a continued region reserves a 40 px band.** m1.s1 measured chrome plus marker row at 40 px (`tests/paged-include.nowline`, title-and-content scale 1.1437), the tab's lower half included; `continuationInset` = band + max(0, lane tab need - (first nested lane top - cut)), counting nested lane hosts only (today's `continuationTabs` counts the region as host 0 and reserves a blank 26 px slot). The band costs a slice: `paged-include` goes from 4 to 5 pages as pptx 16:9 `blank` and 6 to 7 as `title-and-content` (letter PDF stays 3). The half-tab overhang clears the head band (2 px to the marker labels, timeline ticks end 23 px above). Repeated markers shift `center.y` and `labelBox.y` and clip `cutBottomY` to the slice; a continuation drops `predecessorPoints` and `slackArrows`. Undo: reserve nothing and leave markers on the first slice, as today. PR 1. Confirmed by the Owner (C1).
- **D3, reversible: nested lane continuation tabs draw above the region fill.** Today they render in the lanes layer under the region's opaque fill, so a region's "(continued)" tab never shows; s2 moves them into the includes layer. Undo: move them back. PR 1. Confirmed by the Owner (C1).
- **D4, reversible: no content-free continued tab inside a region.** Cuts can land in a nested lane's 12 px bottom padding, giving a continued tab with nothing under it that collides with the next lane's own tab (mockup slide 4). s2 skips a host whose remaining height is under a tab, or snaps the cut to the next lane top, whichever keeps today's non-region cuts unchanged. Undo: draw every host's tab. PR 1. Confirmed by the Owner (C1).
- **D6, reversible: m1.s4 also brings `specs/milestones.md` up to date.** Line 5 still says "m1-m4.19", m4.20 has no Dependency Chain line, and the m4.20 entry is struck once PR 1 merges. PR 2's driver found it; it belongs to the milestone's last PR. Undo: drop it from s4. PR 1.
- **D8, reversible: the r4 register ships in the run's closing PR.** It is two Markdown files under `specs/reviews/`, on `review/m4.20-min-text-size` at `45270f0`; a PR of its own costs a driver, and PR 1 is a `[study]` visual change. Undo: open a PR from that branch. Closing PR.
- **D9, reversible: PR 1's driver's six calls.** (1) The scale search counts footnotes as one block (D7) through `footnotes: 'block'` passed from `packages/export/src/index.ts`, one hunk outside the spec's file list, because `page-plan.ts` has no layout types. (2) The continuation band is the region's real first-lane top less its top (40 px in the fixture, 14 px with no markers), not a fixed 40 px (D2). (3) D4 by skipping a nested lane's tab when nothing is left below the cut, not by snapping the cut. (4) A region heading stays with that region's first footnote only, not repeated when a later entry of the region starts a new part. (5) One existing assertion in `paged-export.test.ts` changed: `platform-2026` at 430 px drew "Footnotes" once and now draws it once per page with footnotes, since the header repeats. (6) On a page so short that a continued region's head band is over half the body, the band is dropped (the fix for the `paginate` hang its review found). Undo: each as #425's body says, in a follow-up step. PR 1. Confirmed by the Owner (C7).
- **D7, reversible (Owner, 2026-12-16, C2): the scale search keeps today's footnote-agnostic page count; the flow only places entries.** `paginate` keeps a counting mode that treats the footnote panel as one block, `planPages` counts with it, and the flow places entries after the scale is chosen. s3's `footnote-runs` check reads: text stays 8.33 pt, entries 1-7 on slide 2, 8-13 on slide 3, 3 slides. Undo: count through the flow-aware `paginate`. PR 1.

## Deviations

1. **env: the playbook wasn't in the root's container.** Plan: `personal-plan-orchestrate`, Opus high. Reality: the skill isn't installed in this cloud session; the Owner had the root clone `GaryRudolph/public` read-only, and the root runs from `plugins/personal/skills/personal-plan-orchestrate` there. The plugin isn't loaded, so `personal:plan-worker` and its worker guard don't exist: workers run as `general-purpose` subagents with the tier's model set on the call, and the brief's Limits carry the guard's rules.
2. **env: Node 22, not 26.** The container has Node 22.23; `.nvmrc` pins 26.14. `make init` installs cleanly on 22. CI's canonical cell (Node 26) stays the gate.
3. **The spec's footnote-runs and slice figures.** Plan: `footnote-runs` as `title-and-content` draws at 8.71 pt today, and `paged-include` is 2, 3 and 5 slices. Reality (m1.s1, `--now 2026-01-05`, the `pptx-preview` default; without it the fixtures render width-limited): `footnote-runs` draws at 8.33 pt today, and 8.71 pt is what a flow-aware page count gives; 2, 3 and 5 are the region's slices, 3, 4 and 6 the decks' pages with the Core lane's page. Did: C2 asks which count the scale search uses.
6. **The main review's register stays on its branch.** Plan (checkin.md): the register ships through a driver like any PR. Did: the review session commits it on `review/m4.20-min-text-size` and opens no PR (D8). It reviewed d3821b9..9d9fa9b as briefed, not from r3's anchor 6a3c9d2 as the skill would, so it added no log row (C5). Findings: r4.f1 medium, a fix in this run's code, is m1.s5; r4.f2 (stale `make ci` wording from #422, not this run's code) and r4.f3 (the PDF `pages: auto` gate restated on five surfaces, D5's calls stand) are declined for this run and stay open in the register.

7. **PR 1 as built.** Plan: s4 before s5, and D2's 40 px band. Reality: s5 was built before s4's commit (`1fd5198`, then `6029835`), and the band is measured (D9). Decks after s2 as planned: `paged-include` 7 slides as `title-and-content`, 5 as `blank`, letter PDF 3; `footnote-runs` as `title-and-content` 3 slides at 8.33 pt, entries 1-7 on slide 2, 8-13 on slide 3 (D7); `platform-2026` byte-identical (4 slides). One determinism key added (`paged-include:pptx`, Node leg only, since includes need the filesystem); no existing hash or snapshot moved. The PR review (`/code-review` high, 7 findings) fixed a `paginate` hang on very short pages, a stale doc comment and a spec claim that region tabs say "(continued)"; it declined a sliver-slice claim (swept both region fixtures from 350 px up, none found), a notice for a multi-page footnote panel (s3 asks for one only for an entry taller than a page) and a duplicate zip reader in two test files. No changelog fragment for s5: it fixes the unreleased floor setting. Main was merged in twice (`539e2d9`, `c32e08a`; the second brought m4.22, conflict only in `specs/milestones.md`, both kept). Not queued, left for later: repeating a region heading on a later part (D9 (4) is the call), sharing the zip reader, and `specs/milestones.md` still says m4.19 is "Status: planned" though struck.

## Check-in queue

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
Outcome: pending
Note:

## Steps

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

### ✅ m2 - A text-size floor setting (done)

Folded into [`paged-export-refinements-history.md`](paged-export-refinements-history.md).

- ✅ s1 - [exec] The floor as an input: `52ebb39`, PR 2 ([#423](https://github.com/lolay/nowline/pull/423))
- ✅ s2 - [exec] Config and CLI: `235a26a`, PR 2 ([#423](https://github.com/lolay/nowline/pull/423))
- ✅ s3 - [exec] MCP and VS Code: `1c86a4e`, PR 2 ([#423](https://github.com/lolay/nowline/pull/423))
- ✅ s4 - [fast] Docs sweep and changelog: `b8155ce`, PR 2 ([#423](https://github.com/lolay/nowline/pull/423))

## Open questions

- **Q1. A footnotes-only last page.** Answered: (b), 2026-12-16. The Owner's intent: footnotes never change the text size; they break between entries where the last lane page has room, and when not even the first fits, all of them move on. The flow (change 2) never saves a page by itself (Goal). (a) Flow, plus: when the last page would hold only footnotes, every page may draw up to 5 % under the floor to fold them onto the last lane page (Recommended): `platform-2026` as 16:9 `title-and-content` becomes 3 slides at 7.66 pt, `inline-date-corners` 7 slides at 7.98 pt; the other three keep their footnotes page. It mirrors `MIN_SPLIT_GAIN`, a page traded against a few percent of text size, and it bends the floor you set, so the floor's docs say "footnotes alone may pull text up to 5 % under it". (b) Flow only: the floor is strict; `platform-2026` keeps its 4th slide, which holds both footnotes, and a user who wants 3 slides sets the floor to 7.5 (change 3). (c) Flow, and on a footnotes-only last page hold the scale at the floor instead of growing it, so slide 3 keeps footnote 1 and slide 4 holds only footnote 2: smaller text for no fewer pages.
- **Q2. The setting's name and grammar.** Answered: (a), 2026-12-16. (a) `--min-text-size <pt>`, config `min-text-size` under `pdf:` and `pptx:`, MCP and VS Code `minTextSize`; the size the smallest regular text (a 10 px label) prints at, in points, as a bare number or `<n>pt`, 1 to 24 (Recommended): it says what the reader sees, the value reads the same in every format whatever its px-to-pt ratio, and it doesn't claim to be a font setting. (b) `--floor <pt>`: shorter, but means nothing without the docs. (c) A scale (`--min-scale 0.6`): exact, but the user must know PDF draws 1 px as 1 pt and pptx as 0.75 pt to pick one.
- **Q3. The floor with PDF `--pages 1`.** Answered: (a), 2026-12-16. (a) `--min-text-size` on the command line, or `pdf.minTextSize` in an MCP call, with PDF whose `--pages` resolves to `1` is exit 2 (`nowline: --min-text-size applies to pdf with --pages auto, and to pptx.`); a config key or VS Code setting is a stored preference and is simply unused then (Recommended): matches D1's answered Q3 (an explicit flag that can't apply is an error) and `--pages` with pptx. (b) Setting a floor implies `--pages auto`: one fewer flag, but two keys then decide whether PDF splits. (c) Accepted and ignored everywhere: silent.
