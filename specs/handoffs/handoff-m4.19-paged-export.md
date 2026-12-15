# Handoff to m4.19: paged export (PDF and PPTX), config files, action flag parity

Scoping done 2026-12-15 in the session that ran m4.18 (PowerPoint export, [`../pptx-export.md`](../pptx-export.md), PRs #405 to #408). The milestone number is a proposal; confirm it against [`../milestones.md`](../milestones.md).

## Your job

Plan, don't implement. Write [`../paged-export.md`](../paged-export.md) in the shape of [`../pptx-export.md`](../pptx-export.md): Status block, Goal, End state, Shape, Execution, PRs, Steps with tiers, Open questions.

1. **Review gate first.** [`../milestones.md`](../milestones.md) "Review gate": m4.17 and m4.18 landed after the last review (r3). Ask the Owner whether to run the review before planning. Don't waive it yourself; m4.18's plan already had it waived once.
2. **Read first:** `AGENTS.md`, [`../principles.md`](../principles.md), [`../pptx-export.md`](../pptx-export.md) (Design, Decision log, Deviations), [`../rendering.md`](../rendering.md), [`../cli.md`](../cli.md) (including Font resolution), [`../surface-options.md`](../surface-options.md), [`../mcp-tool-names.md`](../mcp-tool-names.md), `packages/export-core/src/pdf-page.ts`, `packages/export-core/src/units.ts`, `packages/export-core/src/fonts/resolve.ts`, `packages/config/src/{surface-options,export-options,load-config}.ts`, `packages/cli/src/cli/args.ts`, `packages/nowline-action/{action.yml,src/}`.
3. **Delete this file when you're done.** Cut your plan branch from `run/pptx-export` (where this file lives) and delete `specs/handoffs/handoff-m4.19-paged-export.md` in your plan PR's last commit, so only `specs/paged-export.md` (plus the milestone entry) lands on `main`.

Everything under "Decided" was settled with the Owner. Don't reopen it; flag a conflict if the code contradicts it.

## Where things stand

This section is how `main` works today, before m4.19. Several of these things go away; see Decided.

- **pptx:** `nowline -f pptx` writes one slide, 13.333 × 7.5 in (16:9). It scales the roadmap up or down to fit inside a uniform margin and bakes text sizes into absolute points. PowerPoint doesn't change font sizes when a pasted group is resized, so a deck has to be exported at the size it will be shown. pptx is merged but not yet in a release.
- **PDF:** writes one page. `--page-size` (presets `letter`, `legal`, `tabloid`, `ledger`, `a1`-`a5`, `b3`-`b5`, case-insensitive; `content`; or `WxH` with a unit) defaults to `letter`, `--orientation` defaults to `auto`, and the roadmap shrinks to fit. `--page-size`, `--orientation` and `--margin` are shared by PDF and pptx today. Lengths take `pt`, `in`, `mm`, `cm`; a bare number is points.
- **Config today (replaced by Decided §4 and §5; `.nowlinerc` is removed):** a single `.nowlinerc` (YAML, JSON also accepted), found by walking up from the input file's directory; the first match wins. Keys are camelCase, and several don't match their flags: `pdfPageSize`, `pdfOrientation`, `pdfMargin`, `headlessFonts` (flag `--headless`), `defaultFormat` (flag `-f, --format`). An apparently unused `format` field also exists in the rc type. The repo itself has no `.nowlinerc`.
- **Environment variables read at runtime today (`NOWLINE_LOCALE` is removed by Decided §5):** `NOWLINE_FONT_SANS`, `NOWLINE_FONT_MONO`, `NOWLINE_HEADLESS`, `NOWLINE_LOCALE`. `NOWLINE_SKIP_RENDER` is build-internal; other `NOWLINE_*` names in the code are constants, not environment variables.
- **VS Code and MCP:** VS Code settings are `nowline.export.pdf.*`. #407 changed their descriptions to "PDF and PowerPoint"; they're reverted under Decided §3. MCP `export_roadmap` takes `pageSize`, `orientation` and `marginPt` per call.
- **CLI verbosity flags:** `-v, --verbose` already exists; `-V` is `--version`.
- **nowline-action** has 11 inputs (`mode`, `input`, `output`, `files`, `output-dir`, `format`, `theme`, `non-working`, `now`, `args`, `cli-version`) and renders svg and png only.
  - **File mode** runs the CLI at the repo root.
  - **Markdown mode** pipes each block on stdin, with the working directory set to the markdown file's directory, so relative `include` and `logo:` paths resolve beside it.
  - **No working-directory input.** GitHub's `working-directory` applies only to `run:` steps, not `uses:`.
- **Layout model:** swimlanes are positioned separately from the header and timeline (`PositionedSwimlane`, `PositionedHeader`, `PositionedTimelineScale` in `packages/layout/src/types.ts`). No surface filters or subsets swimlanes today.

## Evidence

Measured over the 89 `.nowline` files under `examples/` and `tests/`. `tests/` skews toward stress cases.

| Measure | Value |
| --- | --- |
| Diagram width ÷ height | p10 0.53, median 1.32, p90 2.80 (16:9 = 1.78, 4:3 = 1.33) |
| Limited by height on a 16:9 slide | 70 of 89 |
| 10 px label lands below 7 pt at 16:9 | 38 of 89; 35 of those are height-limited, and 7 of the 35 have a single swimlane |
| With about 1 in of title band and 0.5 in of footer | Median label 8.0 pt → 7.1 pt; 44 of 89 below 7 pt |

So the problem is tall roadmaps, and breaking between swimlanes is the right cut. The single-lane cases need breaks inside a lane.

What other tools do:

- **Slide sizes:** PowerPoint offers named sizes (Widescreen 13.333 × 7.5 in, Standard 4:3 at 10 × 7.5 in) plus custom sizes in in or cm, with no ratio entry. Google Slides' default 16:9 is 10 × 5.625 in. Beamer and Marp take a bare ratio because they scale fonts themselves.
- **Margins:**
  - Word, Docs and Pages: 1 in on every side.
  - Chrome's PDF: about 0.4 in on every side.
  - PowerPoint's default "Title and Content" body: about 2.0 in top, 0.92 in sides, 0.75 in bottom at 16:9 (from memory; verify).
- **Config layout:**
  - Quarto nests options per output format.
  - rustfmt and clang-format print their config to stdout; `tsc --init` writes commented defaults.
  - Prettier, ESLint v10, Ruff and EditorConfig search for config from the processed file. ESLint switched for monorepos with per-package rules, a reason that doesn't apply to nowline's presentation config.
  - make, Terraform and MkDocs look only in the working directory.
- **The repo-level `.config/` convention** ([pi0/config-dir](https://github.com/pi0/config-dir), [tracker](https://github.com/pi0/config-dir/discussions/6)): supported by c12- and cosmiconfig-based tools, Nuxt, Nitro, RuboCop, mise, GoReleaser, cargo-nextest, Lefthook and hk. Not yet by ESLint, Biome, Vite or Vitest. Real and growing, but a minority.

## Decided (by the Owner)

### PRs

Four PRs, in this order. Each updates every spec, man page (English and French), README and test its change touches, and carries its own changelog fragment, or the `no-changelog` label when nothing user-observable changes. PRs 2 and 3 ship in the same release, so users migrate once.

| PR | Scope | Items |
| --- | --- | --- |
| 1 | nowline-action flag parity lint, plus the missing inputs | §12 |
| 2 | Config keys | §3, §4 |
| 3 | Config files and seeding, including the action's new `config` input (PR 1's lint will require it) | §5 |
| 4 | Paged export, using the new key format from the start | §1, §2, §6 to §11 |

### 1. Formats

Pagination is for PDF and PPTX only. Every other format stays out of it.

### 2. Where pagination lives

In the layout and renderer. They produce N page SVGs; PDF writes one page per SVG and PPTX one slide per SVG. The pptx translator stays unchanged.

### 3. CLI flags

- **Short names that follow the format:** flags stay short and apply to the format chosen by `-f` or the `-o` extension:
  - `--page-size` and `--margin` apply to PDF and PPTX;
  - `--orientation` and `--pages` are PDF only, and an error with `-f pptx`.
- **Precedence:** flags always override config files, which override built-in defaults. Environment variables keep their current place in font resolution.
- **VS Code:**
  - keeps its own convention: `nowline.export.pdf.pageSize`, plus new `nowline.export.pptx.pageSize` and `.margin`;
  - revert the PDF setting descriptions #407 changed to "PDF and PowerPoint";
  - `buildCliArgs` stops passing page flags for pptx.
- **MCP** keeps per-call parameters. Every surface shares one structure (format, then option) and differs only in letter case.

### 4. Config keys

- **kebab-case,** each key named exactly as its flag.
- **Format-specific settings nested** under the format's name:

  ```yaml
  format: pdf            # renamed from defaultFormat
  theme: light
  font-sans: dejavu      # shared keys stay top level: width, locale, asset-root, font-mono, headless, use-system-fonts
  pdf:
    page-size: letter
    orientation: auto
    margin: 0.5in
    pages: 1
  pptx:
    page-size: widescreen
    margin: blank
  ```

- **Old keys removed, not aliased:** every old camelCase key is removed. Reading one fails with an error naming its replacement.

### 5. Config files and seeding

- **Lookup:** first found wins. No merging, no directory walk.
  1. `--config <file>` always wins.
  2. Otherwise, `./.config/` in the current working directory (cwd). The input file's directory doesn't matter, and no parent directories are searched. Surfaces without a meaningful cwd use:
     - VS Code: the workspace folder containing the file;
     - MCP: `--root` (defaults to the server's cwd).
  3. Otherwise, the user directory `$XDG_CONFIG_HOME/` (defaults to `~/.config/` on Linux and macOS; `%APPDATA%\nowline\config.yaml` on Windows).
- **File names:** the same rule in both `.config/` directories: `nowline/config.yaml` first, then `nowline.yaml`.
  - If both exist, use `nowline/config.yaml` and warn that `nowline.yaml` is ignored.
  - Only `.yaml` is accepted; a `.yml` file is an error naming the `.yaml` path.
  - JSON content still works (JSON is YAML).
- **This replaces today's walk** up from the input file's directory: a `changed` changelog entry.
- **Removed, with no deprecation period:**
  - `.nowlinerc`; finding one is an error that names `.config/nowline.yaml`;
  - `~/.nowlinerc`;
  - no `NOWLINE_CONFIG` variable; `--config` is the override.
- **Environment variables:**
  - keep `NOWLINE_FONT_SANS`, `NOWLINE_FONT_MONO` and `NOWLINE_HEADLESS`: per-machine fonts and the CI determinism switch, which a first-found project config would otherwise block;
  - remove `NOWLINE_LOCALE`; `LANG`/`LC_ALL`, `--locale` and the `locale` key cover it.
- **Which file was used** stays silent by default:
  - `-v`/`--verbose` prints `config: <path>` (or `config: none`) and lists any file found but shadowed;
  - `--print-config effective` shows the same plus where each key's value came from.
- **`nowline --print-config`** prints a self-documenting config in YAML to stdout:
  - every key commented out at its built-in default;
  - before each key, comment lines giving what it does, its allowed values and their forms (presets, aliases, ratio and `WxH` forms, the 1-to-4-value margin forms with an example of each), its default and its flag;
  - sections: Output, Fonts, PDF, PowerPoint; the `pdf:` and `pptx:` blocks are commented as blocks;
  - a header states the precedence and the lookup order.
- **`nowline --print-config effective`** prints the resolved values, the config file used, and for each key whether a flag, an environment variable, the file or the default set it.
- **`nowline --init-config [path]`** writes the same defaults file:
  - with no path: the user file, creating its directory;
  - with a path (e.g. `.config/nowline.yaml`): there;
  - refuses to overwrite an existing file, naming it in the error;
  - on success prints `wrote <absolute path>`.
- **One generator** serves both commands, driven by the option spec tables: each spec gains a description, its value list and an example. A test fails when an option lacks them.
- **nowline-action:**
  - resolves the config once at the repo root with the same `.config/` rule;
  - passes `--config <path>` to every render, so markdown-mode blocks (each run from its markdown file's directory) still get the repo config;
  - adds a `config` input (a path; default: that repo-root discovery), documented in its README and `action.yml`.

### 6. Sizes

All names are case-insensitive.

- **PDF `--page-size`:** the existing presets (no `a0` or `a6`), `content`, or `WxH` with a unit. Default `letter`, unchanged.
- **PPTX `--page-size`:** no orientation option.

| Value | Size |
| --- | --- |
| `widescreen` or `16:9` (default) | 13.333 × 7.5 in (PowerPoint Widescreen) |
| `standard` or `4:3` | 10 × 7.5 in (PowerPoint Standard) |
| `16:10` | 12 × 7.5 in |
| `google` | 10 × 5.625 in (Google Slides' default 16:9) |
| any ratio, `W:H` or decimal (`1.43`) | that ratio at a height of 7.5 in |
| `WxH` with a unit | as given |
| `content` | one slide sized to the roadmap, up to PowerPoint's 56 in |

### 7. Margins

`--margin`, and `margin:` in each format block, takes 1 to 4 lengths in CSS order (top, right, bottom, left).

- **Syntax:** comma-separated; spaces work when the value is quoted. Units can be mixed per side.
- **Units:** one length grammar everywhere: `pt`, `in`, `mm`, `cm`, plus new `px` (96 per inch). A bare number is points.
- **Defaults:** PDF is 0.5 in on every side. PPTX defaults to `blank`.
- **PPTX named margins,** after PowerPoint's default Office-theme layouts and resolved per slide size:
  - `blank`: the full slide at 0.5 in on every side;
  - `title-and-content`: the content box of the default "Title and Content" layout, about 2.0 in top, 0.92 in sides, 0.75 in bottom at 16:9;
  - `title-only`: everything below the title of "Title Only" down to the footers, about 1.85 in top, 0.92 in sides, 0.55 in bottom at 16:9.
- **The `title-and-content` and `title-only` figures are from memory.** Read the real values from a blank PowerPoint deck's `slideLayout` parts, and from Google Slides' default deck for the `google` size, and record them in the spec.

### 8. Pages

- **`--pages auto|1`** (PDF only): default `1`, so today's PDF output and determinism goldens don't change; `auto` splits.
- **PPTX always splits.**
- **No readability-floor flag.** The plan fixes a floor per format, likely higher for slides than for print.

### 9. Splitting

- **Packing:** pack as many whole swimlanes onto a page as fit at a scale that keeps text at or above the format's floor, in document order.
- **Breaking inside a swimlane:** only when that swimlane alone doesn't fit on a page.
- **One horizontal scale** for all pages, so dates line up from page to page.

### 10. Footnotes

At the end only: on the last page if they fit, else on a final page of their own.

### 11. Dependency arrows across a break

Drawn as unlabelled stubs from the edge of the page's content area, never across the repeated header or footer.

### 12. nowline-action flag parity, enforced by a lint

- **The rule:** every long CLI flag (from `ARGV_OPTIONS` in `packages/cli/src/cli/args.ts`; short names ignored) must either be an input in `packages/nowline-action/action.yml` with the flag's long name verbatim (e.g. `no-links`), or be in an exceptions list with a one-line reason. A stale exception (the flag is gone, or now has an input) also fails.
- **One declarative table** in the action maps each input to its flag. It builds the CLI arguments and is what the lint reads, so no input can exist without being wired.
- **The check runs in `make lint`,** so in pre-push and CI too. It is not a nowline-action test: the action installs the CLI from npm, so `test-affected` would skip such a test when only `packages/cli` changes.
- **Missing inputs to add** (13 render flags): `--width`, `--scale`, `--locale`, `--timezone`, `--no-links`, `--strict`, `--asset-root`, `--include-root`, `--no-includes`, `--font-sans`, `--font-mono`, `--use-system-fonts`, `--headless`.
- **Exceptions, each with its reason:**
  - format-specific flags the action can't use while it renders svg and png only: `--page-size`, `--orientation`, `--margin`, `--start`, and later `--pages`;
  - flags for other modes or the action's own concerns: `--help`, `--version`, `--verbose`, `--quiet`, `--dry-run`, `--input-format`, `--diagnostic-format`, `--serve`, `--host`, `--port`, `--open`, `--mcp`, `--mcp-install`, `--mcp-uninstall`, `--root`, `--no-skills`, `--scope`, `--server`, `--init`, `--template`, and later `--print-config` and `--init-config`.
- **Docs:** the new inputs go in the action's README and `action.yml`. `args` stays for anything else.

## Settle in the plan

State the choice and why for each:

- **MCP `export_roadmap`:**
  - how `marginPt` (a number of points) takes the 1-to-4-value and named margins;
  - how `pages` is exposed for PDF;
  - check the OSS/Pro superset contract in [`../mcp-tool-names.md`](../mcp-tool-names.md).
- **Breaking inside a swimlane:** where to break (track rows, keeping groups and parallels whole where they fit), and how a continuation page names the lane.
- **What repeats on every page:** the roadmap header card, timeline, milestone and anchor rows, now-line and wave strip. Also whether the attribution goes on every page or only the last.
- **The shared scale:** how it's chosen when width alone would push text below the floor. Time-axis splitting is deferred, so fall back with a notice.
- **Isolated includes:** how `roadmap:isolate` include regions stay whole.
- **Parsing:** how the ratio form, `px` and named margins parse alongside the existing grammar without breaking any value accepted today.
- **Migration errors** for removed keys, a `.nowlinerc` found, `NOWLINE_LOCALE` set, and a `.yml` file, plus the changelog kinds (`changed`, `removed`).
- **Determinism goldens:** how they grow. Existing PDF goldens must not change.
- **Docs text:** the exact CLI help, man-page and [`../cli.md`](../cli.md) wording for every flag and key above.

## Defer, each with its trigger

- Splitting along the time axis for wide roadmaps.
- Per-page footnotes.
- A readability-floor flag.
- More named margins.
- Accepting more config file names.
- pdf and pptx support in nowline-action, which turns its page flags from exceptions into inputs.

## First visual step (PR 4)

Follow `AGENTS.md` "Visual changes": pagination is visual. PR 4's first step shows before/after renders for 2 or 3 tall fixtures before anything is implemented: one PDF at `letter` with `--pages auto`, one PPTX at 16:9 with `--margin title-and-content`.

## Gotchas

- `main` went red once in m4.18: a stacked PR was merged after its base squash-merged but before `main` had been merged into it, which duplicated a lockfile importer. Merge `main` into each stacked branch and get CI green on the retargeted base before offering it for merge.
- LibreOffice is lenient and is not PowerPoint. m4.18 shipped a deck PowerPoint had to repair (an empty `p:normalViewPr`). Validate new OOXML against the ECMA-376 schemas; a corpus schema-validation test is still an open follow-up in [`../pptx-export.md`](../pptx-export.md).
