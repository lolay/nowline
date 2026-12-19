# Deck export

Status: running, 2026-12-19 18:20 UTC. PRs 1 to 6 merged; PR 7 merge-ready (#473). Next: the engineer merges PR 7 (C14), then the closing PR. Owner: needed, C14.
Run branch: `run/deck-export`
Root: session_01U87if65YtyPYfLK4uctH84 https://claude.ai/code/session_01U87if65YtyPYfLK4uctH84
Handle: avocet
Budget: about $70 for the run (API-equivalent; raised from $30 at C7, D8; PR 6 runs past it at C9, D11). Spent ~$85 as of 2026-12-19 18:20 UTC (root and m5.s1 subagent ~$34, PR 1's driver $4.20, PR 2's $5.47, PR 3's $8.46, PR 4's $13.23, PR 5's $15.23, PR 6's $2.03, PR 7's $2.93).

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
- `.changelog/fix-attribution-notice.txt` (m7.s1): changelog fragment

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
| 2 | [#466](https://github.com/lolay/nowline/pull/466) | `feature/empty-title-no-card` | `main` | m2.s1 | `[check]` | merged, `dd10bde` | session_01U87if7WydNbw2mkSobNVFc |
| 3 | [#467](https://github.com/lolay/nowline/pull/467) | `feature/background-none` | `main` | m3.s1-s2 | `[check]` | merged, `434932c` | session_01U87if8oy7JcyahEFeNWwdv |
| 4 | [#468](https://github.com/lolay/nowline/pull/468) | `feature/page-break` | `main` | m4.s1-s2 | `[study]` | merged, `88d1ba1` | session_01U87if59RXP62Zy5AUtR5x6 |
| 5 | [#470](https://github.com/lolay/nowline/pull/470) | `feature/attribution-position` | `main` (PR 2 merged before it started) | m5.s2-s3 | `[study]` | merged, `2b6a2fa` | session_01U87if97Wo8dXHDdfFBj8vD |
| 6 | [#471](https://github.com/lolay/nowline/pull/471) | `feature/deck-recipe` | `main` (`2b6a2fa`, after 1 to 5 merged) | m6.s1 | `[skim]` | merged, `5d9ce9c` | session_01U87if5kCKFkED9CEfKm5X9 |
| 7 | [#473](https://github.com/lolay/nowline/pull/473) | `fix/attribution-notice` | `main` (`9b81a2c`, after 1 to 6 merged) | m7.s1 | `[check]` | ready | session_01U87if4nZuXYGX7XDaCpf8b |

m5.s1 is a design note with no PR: the root pastes it under m5.s2 and stops for the engineer (Q1) before PR 5 starts. PR 5 moves every fixture's render, snapshot, determinism hash and gallery image on purpose (`auto` is the default); its body names the bump and carries the before and after images `AGENTS.md` "Visual changes" asks for. PR 5's header slot reads the empty-title rule PR 2 adds, so it stacks on PR 2. PRs 4 and 5 both touch `packages/layout/src/paginate.ts` (4 the packing loop, 5 the foot band): the root lands 4 first and merges `main` into 5 before it reports merge-ready.

## Decision log

- **D1, reversible: m5.s1's design note runs in an Opus high subagent, not in the root.** Same tier as the root, but reading the layout and paginate code would sit in the root's context for the whole run. Undo: none needed (no code). No PR.
- **D5, one-way (engineer, 2026-12-18): m5 builds the m5.s1 design note without R1.** The answer to C1: the card-less lane-label column stays the widest tab plus padding, so an empty-title roadmap whose widest tab is under about 76 px draws the mark in the bottom band.

- **D7, reversible (confirmed at C6): m6.s1 trims `plugins/nowline/skills/roadmap/SKILL.md` to make room for its deck sentence.** The file is 5,115 of its 5,120-byte lint cap (PR 3's driver couldn't add its `background` line), and `specs/agent-skill.md` line 62 mirrors that text. m6.s1 shortens existing lines rather than raising the cap. Undo: raise the cap in `agent-skill.test.ts` instead. PR 6.
- **D8, one-way (engineer, 2026-12-18): the run's budget is $70.** The answer to C7, at ~$36 spent with PRs 4 to 6 left.

- **D9, reversible (PR 4's driver; confirmed at C13): `--page-break` edges.** PDF with `pages` unset: an explicit flag, MCP argument or VS Code setting is an input error, while a config-only `page-break` is a stored preference the kernel leaves unused; an explicit or config `pages: 1` with ids always errors (so a project with a top-level `page-break:` and `pdf pages: 1` errors on every pdf export, the spec's literal reading). With forced breaks the notice reads `pptx: split into 3 slides at the --page-break swimlanes`, with no floor clause and no "keeps one". A listed first lane of an include region makes the region itself start the page. A forced cut can lower the count (`tests/paged-include.nowline` 16:9 blank: 5 slides, 4 with `--page-break certification`). Undo: `|| explicit` in `checkPageBreakPages` (`config/src/window-rules.ts`) and `effectivePageBreak` (`export/src/index.ts`); the `forced` branch in `splitNotice`. PR 4.

- **D10, reversible (PR 5's driver): `attribution-position` edges.** `swimlane` went into the Langium `StylePropertyValue`/`PropertyAtom` too, since the value tables alone didn't parse it. `NL.I1009`'s text is left out of the embed bundle (`HIDDEN_MESSAGE_CODES`) to stay under its 202 KB budget, leaving 0.09 KB. The room test is strict, under 14 px from the mark's baseline; above-mode ignores logos in it. The slot lives on `MeasuredRoadmap.attribution`. An explicit `swimlane` on a lane-less roadmap draws at the bottom with no notice, and R7 stays (no mark when only include-region lanes). Undo: revert the grammar rule (the value then needs quotes); drop the code from `HIDDEN_MESSAGE_CODES`. PR 5.

- **D11, one-way (engineer, 2026-12-18): PR 6 runs past the $70 budget.** The answer to C9, at ~$71 spent with only PR 6 left; the run ends near $77 to $80.

- **D12, reversible (PR 6's driver): the deck sentence's shape.** The skill names `pptx: { pageSize: "google", margin: "title-only" }`, since `export_roadmap` nests slide size and margin under `pptx`; `background` and `pageBreak` are top-level (the m6 text had them all top-level). The README had no option list, so `--page-break` is named in the new deck section and a new `specs/pptx-export.md` row; the README's stale "later milestone" line is fixed too. Undo: edit the sentence in `SKILL.md` and `specs/agent-skill.md`. PR 6.

- **D13, reversible (PR 7's driver): the notice fix.** The swimlane form now reads `attribution-position: swimlane has no room in the last swimlane; the "Powered by nowline" mark draws at the bottom instead.`, one text for both header positions, en and fr. A paged no-room page is named by the re-packed page holding the bottom of that page's last lane (`drawnPages`), not by re-testing room after the re-pack, which can come out empty. The fragment is `fixed`, though `NL.I1009` is unreleased. Docs touched: `specs/rendering.md`, `specs/paged-export.md`; the man pages quote placement, not the notice, so they didn't change. Undo: restore "under the last swimlane's tab" in `messages.en.ts`/`fr.ts` and its tests; `drawnPages` back to `noRoom.map(i => i + 1)`. PR 7.

## Deviations

1. **env: Node 22, not the `.nvmrc` 26.14.0.** Plan: Node 26. Reality: the cloud container has Node 22.23.5 and no version manager; `engines` asks for >=22 and `make init` succeeds. Did: build and test on 22 locally; CI's Node 26 cell is the gate for 26.
2. **env: the agerpoint plugin loads in child sessions.** Plan: none stated. Reality: this root is itself a `create_session` child and has the plugin's skills and the `agerpoint:plan-worker` agent. Did: drivers load `agerpoint-ship-it` by name, no bok path in their prompts.
3. **PR 4 starts after a driver slot frees, not with PRs 1 to 3.** Plan: m1 to m4 run at once. Reality: three live children is the pool cap, and PR 4's files overlap PR 1's (`page-plan.ts` `planPages`, `specs/paged-export.md` D6) and PR 3's (`@nowline/config` option tables, every CLI, MCP, VS Code and Action surface file, `specs/cli.md`). PRs 1, 2 and 3 touch disjoint code. Did: start PRs 2, 1 and 3; PR 4 starts from `main` when one of them merges, and its driver merges `main` in after the others land.
4. **PR 5 waits for C7.** Plan: PR 5 starts once PR 2 merges. Reality: PR 2 merged at 07:33, with spend already past the $30 budget and C7 (raise it, or stop after m4) open. Did: PR 5, the run's costliest unit, starts only once C7 answers (a); a driver slot is free. C7 answered (a) at 07:46; PR 5's driver started from `main` at 07:47.
5. **PR 4 ran as `[study]`, not `[check]`.** Plan: `[check]`. Reality: the repo's PR template tiers a new CLI flag `[study]`; `/code-review` ran at high (one `[check]` and two `[skim]` findings fixed, one declined). Its worker's commits arrived with a Conventional prefix from a hook; the driver reworded them to the repo's style. Did: merged by the engineer at 08:07 UTC. Seen on PR 4's CI: `export-background.test.ts` "makes a png transparent" (PR 3) hit its 5,000 ms limit once on Node 22 (5.1 s), green on rerun; a longer timeout is a follow-up for the closing PR.
6. **PR 5: the grammar needed an edit, and the corpus counts moved by one.** Plan: the value tables alone carry the key, and single-page `auto` gives 90 swimlane and 1 header. Reality: Langium didn't parse `swimlane` without a grammar rule (D10); single-page `auto` gives 91 swimlane and 1 header (`tests/header-empty-title.nowline`, added by PR 2). Two PR 4 tests moved with the mark (`partner-multi` min text size 5 to 6). The MCP harness gate caught an e2e frame cutoff that `make pre-push` can't (a browser leg). Did: fixed in `b9c06e4`; follow-ups for the closing PR: reword `NL.I1009` (its paged form names page numbers from the pass before re-pack, and "under the tab" reads oddly with `header-position: above`), and note the embed's 0.09 KB headroom.
7. **The embed bundle has 0.09 KB of headroom after PR 5.** Plan: none stated. Reality: `NL.I1009`'s text was hidden from the embed to stay under 202 KB (D10). Did: nothing in this run; the next addition to an embed package needs a lever from `embed-bundle-size-review.md`.
8. **m7 and PR 7 were added at the end of the run.** Plan: six PRs. Reality: PR 5's review found `NL.I1009` naming pages from the pass before the re-pack, and its swimlane wording wrong under `header-position: above`. Did: the engineer chose to fix it in this run (C11); m7.s1 and PR 7 start from `main`. C12 deferred the png test timeout; C13 kept D9.

## Check-in queue

### C14 Merge PR 7: `NL.I1009`'s pages and wording
Kind: merge
Rec: (a) merge [#473](https://github.com/lolay/nowline/pull/473) (`[check]`, one commit; CI 41 green on `e24b460` with the determinism, embed-size and MCP harness gates, mergeable clean; no snapshot or hash moved; /code-review medium, 3 nits declined; the new wording and the page mapping are Decisions to confirm in its body, logged as D13) (b) send it back with a change
Outcome: open
Note:

## Steps

### ✅ m1 - A split says so (done)

Folded into [`deck-export-history.md`](deck-export-history.md).

- ✅ s1 - [exec] Split notice in planPages: `0998ca4`, PR 1 ([#465](https://github.com/lolay/nowline/pull/465))

### ✅ m2 - An empty title draws no header card (done)

Folded into [`deck-export-history.md`](deck-export-history.md).

- ✅ s1 - [exec] Layout and renderer skip an empty card: `88ff3fc`, PR 2 ([#466](https://github.com/lolay/nowline/pull/466))

### ✅ m3 - `--background none` (done)

Folded into [`deck-export-history.md`](deck-export-history.md).

- ✅ s1 - [exec] The option and the renderer: `dc75547`, PR 3 ([#467](https://github.com/lolay/nowline/pull/467))
- ✅ s2 - [exec] Surfaces: `d6b0c03`, PR 3 ([#467](https://github.com/lolay/nowline/pull/467))

### ✅ m4 - `--page-break <swimlane ids>` (done)

Folded into [`deck-export-history.md`](deck-export-history.md).

- ✅ s1 - [exec] The option and its validation: `ae0265b`, PR 4 ([#468](https://github.com/lolay/nowline/pull/468))
- ✅ s2 - [exec] Forced breaks in planPages and paginate: `8263507`, PR 4 ([#468](https://github.com/lolay/nowline/pull/468))

### ✅ m5 - `attribution-position` (done)

Folded into [`deck-export-history.md`](deck-export-history.md).

- ✅ s1 - [deep] The slots' geometry: `7659ef6`, no PR (C1, D5)
- ✅ s2 - [exec] The key, the layout and the renderer: `1a7099b`, PR 5 ([#470](https://github.com/lolay/nowline/pull/470))
- ✅ s3 - [exec] Goldens and the visual report: `378d69c`, PR 5 ([#470](https://github.com/lolay/nowline/pull/470))

### ✅ m6 - The deck recipe (done)

Folded into [`deck-export-history.md`](deck-export-history.md).

- ✅ s1 - [fast] README recipe and skill sentence: `fea90f0`, PR 6 ([#471](https://github.com/lolay/nowline/pull/471))

### ⬜ m7 - `NL.I1009` says the right thing

Added at C11: PR 5's review found the fallback notice wrong in two ways.

#### ✅ s1 - [exec] Fix the fallback notice's pages and wording (done)
State: done `e24b460`, PR 7. Paged notice names the re-packed pages ("pages 2 and 7" where it said "pages 2 and 5"); one swimlane wording for both header positions; no render moved.

The paged `NL.I1009` lists page numbers from `paginate`'s pass before the re-pack (`packages/layout/src/paginate.ts`, the notices `planPagedExport` prefixes with `pptx: ` or `pdf: `); report the pages of the pass that draws, so the numbers match the slides. The swimlane form says "under the last swimlane's tab", which reads wrong under `header-position: above`, where the tab isn't beside the lane; word it for both header positions (en and fr in core's messages, the same code), and keep the C1 wording otherwise. Docs: wherever the wording is quoted (`specs/dsl.md`, `specs/rendering.md`, `packages/cli/man/nowline.5` and its French page). Changelog: `.changelog/fix-attribution-notice.txt` (`fixed`).
Checks: a paginate test whose re-pack moves the last lane, asserting the notice names the drawn page; a test for the swimlane notice under `header-position: above`; `make pre-push` green.

## Open questions

Every product decision was taken in the walk ([outcomes](https://github.com/lolay/nowline/issues/455#issuecomment-7831571238)). One review point the tiering proposed:

### Q1 Stop for the slot design before the all-fixtures build?

Kind: decision
Rec: (a) `Review: stop` on m5.s1 (Recommended): the note fixes where the mark lands in every render, with the per-slot corpus counts, and a wrong call costs a second all-fixtures snapshot bump; m1 to m4 keep running while it waits. (b) `Review: checkpoint`: an FYI, the build goes on, and you see the slots first in PR 5's images.
Outcome: decided: (a), 2026-12-18
