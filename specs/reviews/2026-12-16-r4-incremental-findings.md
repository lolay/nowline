# r4 incremental review: findings

- Kind: incremental
- Range: d3821b912fbe92801f949b2838c8458800dbc70d..9d9fa9b8646088ca51047a92bb6e066a2fb6705c
- Repo: lolay/nowline
- Follows: r3 (logged anchor 6a3c9d2; this range starts at d3821b9, so 6a3c9d2..d3821b9, 104 commits, is not covered here: see the summary)
- Scope: three merges, #422 (layout perf gate), #423 (text-size floor setting, m4.20 part 2, weighted), #424 (m4.21 plan, spec only)
- Reviewers: correctness (`/code-review high --max-findings all d3821b9..9d9fa9b8`, level from #423's `[study]`); drift, tests and duplication in the review session, not separate agents; Opus, high
- Verifier: in the review session; dropped 2 of 5
- Accepted, not raised again: none registered. Owner-confirmed in the run (`specs/paged-export-refinements-history.md` D5, C4): #423's nine calls, among them the separate `minTextSizeSpec`, the VS Code PDF gate and a PDF floor above 10 pt accepted with its own notice

## correctness

### r4.f1 - A PDF floor above 10 pt can draw smaller text than a 10 pt floor, and its notice states the wrong size

- Severity: medium
- Dimension: correctness
- Kind: fix
- Location: `packages/export-core/src/page-plan.ts:128` at 9d9fa9b
- Evidence: `floorScale = floorPt / (LABEL_PX * ptPerPx)` (`:114`) is not capped by `maxScale`, which is 1 for PDF. With a floor above 10 pt, `floorScale > 1` while `kF = min(floorScale, widthFit)` is at most 1 (`:128`), so `kF < floorScale` always holds, and the `MIN_SPLIT_GAIN` early return (`:129`) keeps one page whenever `k1 > 1/1.2`. That page draws at `k1`, below 10 pt, and `widthNotice` (`:165-168`) says "labels draw at 10 pt". With a 10 pt floor the same roadmap reaches the split path and draws at 10 pt on more pages. When the uncapped width fit is between 1 and `floorScale`, the notice falls to the width message (`:176-178`) and advises a wider page, which can't help: PDF never draws a label above 10 pt. `page-plan.test.ts:156` covers only a roadmap that fits at scale 1.
- Verified: reproduced against the source at 9d9fa9b (`planPages` run directly): PDF, 400x800 px content, 540x720 pt printable, `pages: auto`. Floor 10: label 10.00 pt, split. Floor 12: label 9.00 pt, one page, notice "the 12 pt floor is above the 10 pt a label draws at ... labels draw at 10 pt". D5.9 accepted the floor and the notice; neither the inversion nor the wrong size was part of it.
- Recommendation: cap the floor scale at `maxScale` for the split decision (`const floorScale = Math.min(floorPt / (LABEL_PX * ptPerPx), maxScale)`, keeping the uncapped value for the notice test), so a 12 pt PDF floor plans exactly as 10 pt does, plus D5.9's notice; skip the width message when the uncapped width fit already reaches `maxScale`. Add a `page-plan.test.ts` case with `k1` between 0.84 and 1 asserting floor 12 gives the same plan as floor 10.
- Status: open
- Resolution: r5 fix review: lolay/nowline#425 (a315199) capped the split decision at `maxScale`, so a 12 pt PDF floor plans as 10 pt; the notice half remains: `widthNotice` tests `uncappedWidthFit >= floorScale` instead of `>= maxScale` (`page-plan.ts:168`) and still advises a wider page, pinned by `page-plan.test.ts:178-180`

## drift

### r4.f2 - #422 left `make ci`'s composition stale in Makefile.md and both agent prompts

- Severity: low
- Dimension: drift
- Kind: fix
- Location: `Makefile.md:183` at 9d9fa9b (also `.github/agent-prompts/agent-deep.md:62`, `.github/agent-prompts/agent-exec.md:77`)
- Evidence: #422 made `ci: lint build typecheck test perf` (`Makefile:139`) and updated `Makefile.md:87,89` and `specs/ci.md:35`, but the `ci.yml` row at `Makefile.md:183` and the two agent prompts still say `make ci` is "lint + build + typecheck + test". An agent following the prompt is told the gate is narrower than it is.
- Verified: grep at 9d9fa9b; `Makefile.md:161` is an illustration of the chaining convention and is left out.
- Recommendation: add "+ perf" in the three places.
- Status: open
- Resolution: r5 fix review: unchanged at 744a168 (`Makefile.md:184`, `agent-deep.md:62`, `agent-exec.md:77`)

## duplication

### r4.f3 - The PDF floor's `pages: auto` gate is written five times

- Severity: low
- Dimension: duplication
- Kind: fix
- Location: `packages/cli/src/cli/options.ts:240` at 9d9fa9b (also `packages/cli/src/commands/config.ts:242`, `packages/mcp/src/options.ts:167`, `packages/vscode-extension/src/export/export-options.ts:336`, `packages/vscode-extension/src/export/export-targets.ts:164`)
- Evidence: each surface restates "a PDF floor applies only when `pages` resolves to `auto`", with its own error or drop, and three of them (`options.ts:425`, `mcp/src/options.ts:208`, `export-options.ts:280`) special-case the floor's "Expected ..." detail. The copies agree today. D5.1 (a separate `minTextSizeSpec`) and D5.2 (VS Code passes the PDF floor only with `auto`) are the Owner's and stand; this is only that the rule has no single home, the class r1.f26, r3.f23 and r3.f25 raised.
- Verified: read all five at 9d9fa9b; no behavior differs, so this is cost only, kept at low.
- Recommendation: a `pdfFloorApplies(pages)` predicate (or a `minTextSize` resolver that takes the resolved `pages`) in `@nowline/config`, used by the five; and let the spec's parse failure carry the full sentence so the three formatters drop their special case.
- Status: open
- Resolution: r5 fix review: unchanged; the gate is still written in five surfaces

## Dropped by the verifier

- VS Code's CLI path passes an out-of-range `minTextSize` setting to the CLI, which exits 2, while the in-process path warns and uses the default: the same holds for every other export setting (`pdfMargin` and the rest) since m4.19, so not new in this range.
- With `nowline.ignoreConfigFile`, VS Code's CLI path can omit a PDF floor the external CLI would apply from the config file's `pages: auto`: documented in `specs/ide.md:239` ("cannot stop it applying a config key the extension does not pass").
