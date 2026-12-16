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

## Decision log

- **D5, reversible: PR 2's nine calls the spec left open**, as its body lists them under "Decisions to confirm", each with its undo: the floor as its own `minTextSizeSpec(format)`; VS Code passes the PDF floor only when `pages` resolves to `auto`; MCP validates the range in zod and in the resolver; the parse error before Q3's; `--print-config` behaviour; the misplaced-flag message reuses the `--page-size` template; the m4.19 fragments edited, not contradicted; a sentence in the roadmap skill and `specs/agent-skill.md`; a PDF floor above 10 pt accepted with its own notice. Undo: each as #423 says, in a follow-up step. PR 2. Confirmed by the Owner (C4).

## Deviations

4. **PR 2 as built.** The floor is `minTextSizeSpec(format)`, not part of `pageOptionSpecs`; there is no `tools/list` schema snapshot, so `mcp.smoke.test.ts` asserts the new fields' bounds instead; m4.20 is in `specs/milestones.md` unstruck. PR 1 merges `main` in and resolves `specs/paged-export.md` and one line of `specs/rendering.md`, which both PRs edit.
5. **Stray branch after PR 2.** The Owner merged #423 during the driver's post-ready CI wait, so no merge-ready report came. The driver then merged `main` into its branch and pushed after GitHub had deleted it, recreating `feature/m4.20-min-text-size` at `6fa11ff` (merged work only); its delete was refused (403). Left for the Owner to delete.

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
