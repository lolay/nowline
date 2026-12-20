# Paged export, config files and action flag parity

Status: implemented 2026-12-16. PRs 1 to 3 (#413, #416, #418) merged; PR 4 open. Owner: open questions answered 2026-12-15. Next: the Owner's merge of PR 4, then r4.
Review: waived for now by the Owner (2026-12-15). r4, an incremental review of `6a3c9d2..main`, runs after all four PRs have merged, at the Owner's call.
Run branch: none yet.
Budget: not set.

## Goal

A tall roadmap exports to several PDF pages or PowerPoint slides whose text stays readable, instead of one page shrunk until labels fall to 4 pt. Pages break between swimlanes, every page repeats the date axis so it reads alone, and all pages share one horizontal scale so a date sits at the same x on every page. `nowline -f pdf --pages auto` opts in; pptx always splits when it has to.

Two cleanups ship first because paging adds settings and the current settings layer can't carry them well. Config keys become kebab-case and match their flags, with format-specific keys nested under the format (`pdf:`, `pptx:`). The config file moves from a walked-up `.nowlinerc` to `.config/nowline.yaml` in the working directory, with a self-documenting `--print-config`. Before either, a lint makes the GitHub Action expose every render flag as an input (or say why not), so the action can't fall behind the CLI again.

The `.nowline` file stays the product (principles.md). Paging is a view concern: layout and the renderer cut the positioned model into page SVGs, and the PDF and pptx exporters place them. Nothing here touches the DSL.

Every merge is the Owner's (`AGENTS.md`).

## End state

Known: mostly
Where this goes: PDF and pptx export tall roadmaps on as many pages as readability needs. Wide roadmaps still shrink to fit the page width, with a notice; a later milestone may split along the time axis. The action exposes every render flag; when it learns pdf and pptx, its page flags turn from exceptions into inputs.
Reuse goals: the page planner (`paginate` in layout) takes a body height in px and returns page slices of the positioned model, with no knowledge of PDF, pptx, points or EMU, so a future format (a paged HTML print view, a Keynote export) reuses it.
Built for it now (under ~10% extra): the page plan carries each page's y-range and the edges it cuts, so time-axis splitting later adds an x-range without reshaping it. The option spec tables carry the description, values and example `--print-config` needs, so docs, help and the generated file can't drift.
Deferred, with trigger: see [Defer](#defer).

## Shape

Creates:
- `packages/cli/src/cli/argv-options.ts` (PR 1): `ARGV_OPTIONS` moved out of `args.ts` into an import-free module, so the parity check loads it with Node's type stripping and no build
- `packages/nowline-action/src/flags.ts` (PR 1): the declarative input-to-flag table
- `packages/nowline-action/scripts/check-flag-parity.mjs` (PR 1): the lint
- `packages/nowline-action/test/flags.test.ts` (PR 1)
- `packages/config/src/config-keys.ts` (PR 2): the key table, the renamed-key map and the migration check
- `packages/config/src/find-config.ts` (PR 3): the `.config/` lookup
- `packages/config/src/print-config.ts` (PR 3): the one generator behind `--print-config` and `--init-config`
- `packages/cli/src/commands/config.ts` (PR 3): the two modes
- `packages/nowline-action/src/config.ts` (PR 3): repo-root discovery
- `packages/export-core/src/margins.ts` (PR 4): the 1-to-4-value and named margin grammar
- `packages/export-core/src/pptx-page.ts` (PR 4): pptx sizes, ratios and named-margin geometry
- `packages/export-core/src/page-plan.ts` (PR 4): the scale and page-count choice
- `packages/layout/src/paginate.ts` (PR 4): slicing the positioned model into pages
- `packages/renderer/src/svg/page.ts` (PR 4): one page SVG from a page slice
- `tests/paged-*.nowline` (PR 4): fixtures that stress one paging axis each (a lane taller than a page, an isolated include across a break, an arrow across a break, footnotes on their own page)
- `.changelog/<branch-slug>.txt` per PR, `packages/vscode-extension/.changelog/<branch-slug>.txt` for PRs 2, 3 and 4
- `specs/handoffs/paged-export-review/` (PR 4): review images, deleted in the PR's last commit

Modifies (main files; each PR also updates every spec, man page in English and French, README and test its change touches):
- PR 1: `packages/nowline-action/{action.yml,README.md,package.json,src/inputs.ts,src/cli.ts,src/markdown-mode.ts,src/file-mode.ts}`, `packages/cli/src/cli/args.ts`, `Makefile` (`lint`), `specs/ci.md`
- PR 2: `packages/config/src/{surface-options,export-options,load-config,index}.ts`, `packages/cli/src/cli/{options,formats,help}.ts`, `packages/cli/src/commands/{render,serve}.ts`, `packages/mcp/src/{server,capabilities,diagnostics}.ts`, `plugins/nowline/skills/roadmap/SKILL.md`, `packages/mcp/src/generated/skills.ts`, `packages/vscode-extension/{package.json,src/export/export-options.ts,src/export/export-targets.ts,src/export/in-process.ts,src/export/cli-runner.ts}`, `specs/{cli,surface-options,mcp,ide,agent-skill}.md`
- PR 3: `packages/config/src/load-config.ts`, `packages/cli/src/cli/{args,options,help}.ts`, `packages/cli/src/commands/{render,serve}.ts`, `packages/cli/src/i18n/locale.ts` (a stale comment), `packages/mcp/src/server.ts`, `packages/vscode-extension/src/{extension.ts,preview/option-resolver.ts,export/export-options.ts}`, `packages/nowline-action/{action.yml,README.md,src/inputs.ts,src/cli.ts}`, `specs/{cli,surface-options,localization,ide,mcp,ci,architecture}.md`, every README that names `.nowlinerc`
- PR 4: `packages/export-core/src/{units,pdf-page,types,index}.ts`, `packages/layout/src/{types,index,i18n}.ts`, `packages/renderer/src/{index.ts,svg/render.ts,svg/edges.ts,svg/swimlanes.ts,svg/include-region.ts}`, `packages/export/src/index.ts`, `packages/export-pdf/src/index.ts`, `packages/export-pptx/src/{index,ooxml}.ts`, the CLI, MCP and VS Code surfaces again, `packages/integration-tests/determinism/{spec.ts,hashes.json}`, `specs/{rendering,cli,export-determinism,pptx-export,mcp,ide,milestones}.md`

## Execution

Recommended: personal-plan-orchestrate, Opus high. One repo, 4 PRs in a fixed order, 17 steps (3 deep, 14 exec). PR 1 and PR 2 touch disjoint files and can be built at once; PR 3 builds on PR 2 and PR 4 on PR 3. PR 4 is the large one (roughly 2,000 changed lines plus goldens) and stops at its first step for the visual-change gate.
Runner-up: one session per PR, run by hand in order. Simpler, but PR 1 and PR 2 then run in series.
Chosen: not yet.

## PRs

| # | PR | Branch | Base | Steps | Tier, risk | State | Driver |
|---|---|---|---|---|---|---|---|
| 1 | #413 | `feature/m4.19-action-flag-parity` | `main` | pr1.s1-s2 | `[check]` | merged 2026-12-15 | root |
| 2 | #416 | `feature/m4.19-config-keys` | `main` | pr2.s1-s4 | `[study]`: renames every config key and the MCP page arguments | merged 2026-12-15 | root |
| 3 | #418 | `feature/m4.19-config-files` | `main` (after PR 2 merged) | pr3.s1-s4 | `[study]`: removes `.nowlinerc` | merged 2026-12-15 | root |
| 4 | #419 | `feature/m4.19-paged-export` | `main` after PR 3 | pr4.s1-s7 | `[study]`: visual, changes pptx goldens | open | root |

PRs 2 and 3 ship in the same release, so users migrate their config once; the release cut checks both are merged before tagging. PR 3 stacks on PR 2: merge `main` into PR 3 after PR 2's squash and get CI green on the retargeted base before offering it (the m4.18 lockfile gotcha). PR 1's lint lists `--config`, `--print-config` and `--init-config` nowhere, so PR 3 must add the `config` input and the two exceptions or `make lint` fails; that is the lint doing its job. PR 4 adds the `--pages` exception the same way.

## Design

Settled here, each with its reason. Numbers come from the 82 top-level `.nowline` files under `examples/` and `tests/` (the handoff's 89 include the 7 include children under subdirectories), laid out at `now` 2026-02-09, light theme; the scripts are in `.scratch/paged/` (gitignored).

### Conflicts with the handoff

- **`NOWLINE_LOCALE` is not read today.** The only mention is a stale comment in `packages/cli/src/cli/options.ts:108`; `resolveLocaleOverride` reads `LC_ALL`, `LC_MESSAGES` and `LANG` only. So there's nothing to remove and no migration error to give: PR 3 fixes the comment, adds no changelog entry, and the "`NOWLINE_LOCALE` set" error the handoff asks for isn't written (it would add a read of a variable that never worked).
- **PDF draws 1 px as 1 pt; pptx draws 1 px as 0.75 pt.** `exportPdf` passes `model.width` as points (`packages/export-pdf/src/index.ts:91`), so a 10 px label prints at 10 pt at scale 1. pptx uses 96 dpi. The floors below are stated in printed points per format, so this doesn't matter to them, and changing PDF's unit would move every PDF golden. It stays.
- **"`buildCliArgs` stops passing page flags for pptx"** is read as: it stops passing the PDF settings for pptx (the m3.s2 deviation in `pptx-export.md`) and passes the new `nowline.export.pptx.pageSize` and `.margin` as `--page-size` and `--margin` instead, never `--orientation`. Otherwise a `cliPath` override would ignore the pptx settings.

### D1. Config keys (PR 2)

Every key is kebab-case and named exactly as its flag. Shared keys stay at the top level; format-specific keys nest under the format.

| Key | Flag | Values | Default |
|---|---|---|---|
| `format` | `-f, --format` | an output format or alias | `svg` |
| `theme` | `-t, --theme` | `light`, `dark`, `grayscale` (`greyscale`) | `light` |
| `width` | `-w, --width` | integer ≥ 320 | fit the content |
| `locale` | `--locale` | BCP-47 tag | `LC_ALL`/`LC_MESSAGES`/`LANG`, then `en-US` |
| `asset-root` | `--asset-root` | directory | the input file's directory |
| `font-sans` | `--font-sans` | TTF/OTF path or alias | bundled DejaVu Sans |
| `font-mono` | `--font-mono` | TTF/OTF path or alias | bundled DejaVu Sans Mono |
| `headless` | `--headless` | `true`, `false` | `false` |
| `use-system-fonts` | `--use-system-fonts` | `true`, `false` | `false` |
| `pdf.page-size` | `--page-size` | see D5 | `letter` |
| `pdf.orientation` | `--orientation` | `portrait`, `landscape`, `auto` | `auto` |
| `pdf.margin` | `--margin` | see D5 | `0.5in` |
| `pdf.pages` | `--pages` (PR 4) | `1`, `auto` | `1` |
| `pptx.page-size` | `--page-size` | see D5 | `widescreen` (PR 2: `13.333x7.5in`) |
| `pptx.margin` | `--margin` | see D5 | `blank` (PR 2: `0.5in`) |
| `pdf.min-text-size` | `--min-text-size` (m4.20) | `1` to `24` pt: a bare number or `<n>pt` | `6` pt |
| `pptx.min-text-size` | `--min-text-size` (m4.20) | `1` to `24` pt: a bare number or `<n>pt` | `8` pt |

- **No new keys** beyond the format blocks, `pdf.pages` and the two `min-text-size` keys (m4.20; see D6). `now`, `timezone`, `non-working`, `scale`, `strict`, `no-links`, the include flags and `start` stay flag-only, as today.
- **Old keys are errors, all reported at once,** so one run lists everything to change. The map: `defaultFormat` → `format`; `pdfPageSize` → `pdf: page-size`; `pdfOrientation` → `pdf: orientation`; `pdfMargin` → `pdf: margin`; `fontSans` → `font-sans`; `fontMono` → `font-mono`; `headlessFonts` → `headless`; `useSystemFonts` → `use-system-fonts`; `assetRoot` → `asset-root`. `theme`, `width` and `locale` keep their names.
- **A page key at the top level is an error** naming both blocks (`page-size`, `orientation`, `margin` and `pages` belong under `pdf:` or `pptx:`).
- **Unknown keys:** ignored at the top level, as today. Inside `pdf:` and `pptx:` they're an error: the blocks are new, so nothing depends on leniency there, and `pptx: orientation:` (which doesn't exist) should fail loudly.
- **`format`** was an unused field of the old rc type; it now means the default format. A file that carried a stray `format:` key would start applying it. No known file does; the changelog says so.
- **Flags per format.** The flag layer feeds `--page-size` and `--margin` to the spec of the format `-f` or `-o` resolved (format resolution runs first, as it already does for `defaultFormat`), so `pdf.page-size` and `pptx.page-size` are two specs with one flag. `--orientation` (and `--pages` from PR 4) with pptx is a usage error. With a format that doesn't page (svg, png, html, mermaid, xlsx, msproj, json, nowline), any page flag is a usage error naming the formats it applies to (Q3, answered (b)). Today such a flag is accepted and ignored when valid. Config keys under `pdf:` and `pptx:` are simply not read for other formats.
- **Precedence** is unchanged: flag, then config file, then built-in default. Fonts keep their order (flag, explicit headless, `NOWLINE_FONT_*`, config, probe).

### D2. Config files (PR 3)

- **Lookup, first found wins, no merging, no walk:**
  1. `--config <file>`.
  2. In the working directory: `.config/nowline/config.yaml`, then `.config/nowline.yaml`.
  3. In the user directory: `$XDG_CONFIG_HOME/nowline/config.yaml`, then `$XDG_CONFIG_HOME/nowline.yaml`, with `XDG_CONFIG_HOME` defaulting to `~/.config` on Linux and macOS. On Windows, `%APPDATA%\nowline\config.yaml`, then `%APPDATA%\nowline.yaml`.
- **The working directory per surface:** the CLI's cwd; VS Code's workspace folder that holds the file (no folder: user file only); MCP's `--root` (default: the server's cwd). `--serve` reads the file once at start-up, like today's rc.
- **Both names in one directory:** `nowline/config.yaml` is used, with `warning: <dir>/nowline.yaml is ignored; using <dir>/nowline/config.yaml.` (dropped under `-q`).
- **Relative paths in a config file** (`asset-root`, `font-sans`, `font-mono` when they look like a path) resolve against the directory that holds the file's `.config` directory, so `<repo>/.config/nowline.yaml` with `asset-root: assets` means `<repo>/assets` whichever subdirectory `nowline` runs in, and whether the file was found or passed with `--config`. A file outside any `.config` directory (Windows `%APPDATA%`, or `--config ./ci.yaml`) resolves against its own directory. Today's rc resolved `assetRoot` against the rc's directory but fonts against the cwd; one rule for every path is simpler, and the action needs it (markdown-mode renders run from subdirectories).
- **Removed, no deprecation period:** `.nowlinerc` (and `~/.nowlinerc`). To catch an un-migrated project, render, `--serve`, `--dry-run` and `--print-config effective` look where the old walk did (the input file's directory up to the filesystem root, or the cwd's for stdin, plus `~`) and fail with exit 2 when they find one, even if a new file also exists. `--print-config` and `--init-config` don't check: they're the migration tools. The check is removed later (see Defer).
- **`.yml`:** a `nowline.yml` or `nowline/config.yml` at a searched place is exit 2 naming the `.yaml` path, even if the `.yaml` also exists. JSON content still parses (JSON is YAML). A file named with `--config` may have any name. A file that holds only comments (what `--init-config` writes) loads as no settings; js-yaml 5 would otherwise reject it as an empty document.
- **As built (PR 3):** a bad value now names the key as `config <key>` (`nowline: invalid config pdf.page-size "huge": ...`), since the file may be the project's or the user's, and an unparseable file reads `nowline: Invalid YAML in <file>: ...`. `findConfig` takes `project: false` for VS Code with no workspace folder (the user file only). MCP reads the config from its primary root (`--root`, else the client's first root, else its cwd), where it already resolves relative paths, rather than strictly the cwd; hosted mode reads none. With `nowline.export.cliPath` set, VS Code runs the CLI in the workspace folder so it finds the same file.
- **`-v`/`--verbose`** prints `nowline: config=<path>` or `nowline: config=none`, then `nowline: config-shadowed=<path>` for each file found later in the lookup and not used, in the style of the CLI's other verbose lines (`nowline: format=svg (resolved)`). Nothing prints without `-v`.

### D3. `--print-config` and `--init-config` (PR 3)

Both are mode flags (mutually exclusive with `--serve`, `--init` and the MCP modes) that take an optional positional, like `--init [<name>]` and `--mcp-install [<client>]`. `parseArgs` can't express an optional flag value, and the positional pattern is already the CLI's.

- `nowline --print-config` writes the defaults file to stdout. `nowline --print-config effective [flags]` writes the resolved values for that command line. Any other positional is exit 2.
- `nowline --init-config [<path>]` writes the defaults file to `<path>`, default the user file (`$XDG_CONFIG_HOME/nowline/config.yaml`), creating parent directories. An existing file is exit 3 (`OutputError`) naming it; nothing is written. Success prints `wrote <absolute path>` to stdout.
- **One generator** (`print-config.ts`) renders both from the option spec tables. Each spec gains `key` (`pdf.page-size`), `section` (Output, Fonts, PDF, PowerPoint), `description`, `values` (every form, with presets, aliases and the margin forms), `example`, `default` and `flag`. A test walks every spec and fails when one lacks any of them, and a second test checks every key in the generated file parses back to its default.
- **The defaults file:**

  ```yaml
  # Nowline config, generated by nowline 0.16.0.
  # Precedence: command-line flags, then this file, then built-in defaults.
  # NOWLINE_FONT_SANS, NOWLINE_FONT_MONO and NOWLINE_HEADLESS rank as in
  # nowline(1), Font resolution. NOWLINE_SHARE_URL ranks above this file
  # and below --share-url.
  # Lookup, first found wins: --config <file>; ./.config/nowline/config.yaml;
  # ./.config/nowline.yaml; the same two under $XDG_CONFIG_HOME (~/.config),
  # or %APPDATA% on Windows. Every key below is commented out at its default.

  # ---- Output ----

  # Output format when neither -f nor a known -o extension gives one.
  # Values: svg, png, pdf, html, mermaid (md), xlsx (excel), pptx (powerpoint),
  #   msproj, json, nowline.
  # Default: svg. Flag: -f, --format.
  # format: svg
  ...

  # ---- PDF ----

  # pdf:
  #   # Page size. Values: letter, legal, tabloid, ledger, a1-a5, b3-b5;
  #   #   content (one page sized to the roadmap); or WxH with a unit
  #   #   (8.5x11in, 210x297mm). Default: letter. Flag: --page-size.
  #   page-size: letter
  #   ...
  #   # Margin: 1 to 4 lengths, comma-separated, in CSS order (top, right,
  #   #   bottom, left). Units pt, in, mm, cm, px; a bare number is points.
  #   #   One: 0.5in. Two (top and bottom, then sides): 1in,0.5in.
  #   #   Three (top, sides, bottom): 1in,0.5in,0.75in. Four: 1in,0.5in,0.75in,0.5in.
  #   #   Default: 0.5in. Flag: --margin.
  #   margin: 0.5in
  ```

  The `pdf:` and `pptx:` blocks are commented as blocks so uncommenting the block line and one key gives valid YAML. Sections are Output (`format`, `theme`, `width`, `locale`, `asset-root`), Fonts (`font-sans`, `font-mono`, `headless`, `use-system-fonts`), PDF, PowerPoint.
- **`effective`** prints YAML with every key set, and a trailing comment per key naming its source: `# flag --theme`, `# env NOWLINE_FONT_SANS`, `# file`, `# default`. A header comment names the file used (or `none`) and any shadowed files. It applies the same migration checks as a render, so it doubles as "is my setup valid".

### D4. Action flag parity (PR 1, extended by PR 3 and PR 4)

- **The table** (`packages/nowline-action/src/flags.ts`, no runtime imports) lists every input that becomes a flag as `{ input, kind }`; the flag is `--<input>`, so the name rule is the wiring. `kind` is `value` (`--flag <v>` when non-empty), `switch` (`--flag` when the input is `true`; `false` or empty passes nothing), `path` (resolved against the repo root, the action's working directory, before it's passed, because markdown-mode renders run from the markdown file's directory) or `font` (like `path`, but only when the value looks like a file path by the CLI's own test, so an alias such as `dejavu` passes as written). The module also holds the inputs the action passes itself (`output`, `format`), the inputs that aren't flags, and the exceptions, each with a reason. `buildRenderArgs` builds its arguments from the table in table order, so an input without an entry has no effect and the lint catches it.
- **Inputs that aren't flags** (`mode`, `input`, `files`, `output-dir`, `args`, `cli-version`) are listed with a reason, so the lint can also check every `action.yml` input appears in the module.
- **The lint** (`check-flag-parity.mjs`) loads `argv-options.ts` with Node's built-in type stripping (the module has no imports, so its `.ts` path loads directly) and `flags.ts` the same way, reads the input names under `action.yml`'s `inputs:` with a line parser (four-space keys, as the file is written; no new dependency), and fails when: a long flag is neither an input with the same name nor an exception; an exception names a flag that's gone or now has an input; an `action.yml` input isn't in the table; a table input isn't in `action.yml`. It runs from `make lint` after `pnpm check`, so in `pre-push` and CI, and needs no build.
- **Inputs added in PR 1** (all default `''`, passed only when set, so an older `cli-version` never sees an unknown flag): `width`, `scale`, `locale`, `timezone` (value); `no-links`, `strict`, `no-includes`, `use-system-fonts`, `headless` (switch); `asset-root`, `include-root` (path); `font-sans`, `font-mono` (font). The action validates switches (`true`, `false` or empty) and leaves values to the CLI, whose error lands in the log.
- **Exceptions in PR 1:** `--page-size`, `--orientation`, `--margin`, `--start`: "the action renders svg and png only"; `--help`, `--version`, `--verbose`, `--quiet`, `--dry-run`, `--diagnostic-format`, `--input-format`, `--serve`, `--host`, `--port`, `--open`, `--mcp`, `--mcp-install`, `--mcp-uninstall`, `--root`, `--no-skills`, `--scope`, `--server`, `--init`, `--template`: each with a one-line reason (another mode, or the action owns it: it always passes `-o` and `-f`, and reads stdin itself). PR 3 adds `--print-config` and `--init-config`; PR 4 adds `--pages`. Since m4.22 ([`specs/action-formats.md`](./action-formats.md)) the page flags and `--start` are inputs and the exception list no longer holds them.
- **`output` and `format`** are inputs named as their flags, so they satisfy the rule; the table marks them `value` and `buildRenderArgs` keeps passing them first, as today.

### D5. Lengths, sizes and margins (PR 4; PR 2 keeps today's grammar)

One length grammar everywhere: a number with a unit `pt`, `in`, `mm`, `cm` or the new `px` (96 per inch, so 0.75 pt), or a bare number meaning points. Everything accepted today still parses to the same value; nothing accepted today changes meaning.

- **PDF `--page-size`:** today's presets (`letter`, `legal`, `tabloid`, `ledger`, `a1`-`a5`, `b3`-`b5`), `content`, or `WxH` with a unit (`8.5x11in`, `210mmx297mm`, now also `px`). Case-insensitive. A ratio, or a pptx name, is an error that lists the PDF forms.
- **PPTX `--page-size`:** `widescreen` or `16:9` (13.333 × 7.5 in, the default), `standard` or `4:3` (10 × 7.5 in), `16:10` (12 × 7.5 in), `google` (10 × 5.625 in), any `W:H` or decimal ratio (`1.43`) at 7.5 in tall, `WxH` with a unit, or `content`. A PDF preset is an error that lists the pptx forms: pptx has no orientation, so `letter` would be a portrait slide nobody asked for, and pptx export is unreleased, so nothing depends on it. A slide outside 1 to 56 in either way stays exit 2.
- **Parsing order,** so the new forms can't shadow an old one: trim and lowercase; `content`; a preset name for the format; `^\d+(\.\d+)?:\d+(\.\d+)?$` is a ratio (pptx only); `^\d+(\.\d+)?$` is a decimal ratio (pptx only; never a valid page size before); then today's `WxH` regex with `px` added to the unit list. No input that parses today matches the ratio forms (none contain `:`, and a bare number was always an error).
- **Margin:** 1 to 4 lengths in CSS order (one: all sides; two: top and bottom, sides; three: top, sides, bottom; four: top, right, bottom, left). Separated by commas, or by spaces when quoted, with optional spaces after commas; units may differ per side. Zero is allowed (`0`, `0in`). Today's single value is the one-length case. PDF default `0.5in` (36 pt, today's value).
- **Named pptx margins** (pptx only; a named margin with PDF is an error): `blank` (0.5 in on every side, the default and today's value), `title-and-content` and `title-only`, the body areas of PowerPoint's default Office Theme layouts. As fractions of the slide, from the 16:9 layouts (12,192,000 × 6,858,000 EMU):

  | Name | Top | Sides | Bottom | From |
  |---|---|---|---|---|
  | `title-and-content` | 1,825,625 EMU (26.62 % of height; 2.00 in at 7.5 in) | 838,200 EMU (6.875 % of width; 0.92 in) | 681,037 EMU (9.93 %; 0.74 in) | "Title and Content" body placeholder |
  | `title-only` | 1,690,688 EMU (24.65 %; 1.85 in) | 6.875 % (0.92 in) | 501,650 EMU (7.31 %; 0.55 in) | below "Title Only"'s title, down to the footer placeholders' top |

  **Read from PowerPoint** (2026-12-15): a 16:9 deck the Owner saved from PowerPoint for Mac 16.0 (Office Theme, Aptos fonts) has exactly these values. Its slide master's title placeholder is at (838,200, 365,125) with extent 10,515,600 × 1,325,563, its body at (838,200, 1,825,625) with extent 10,515,600 × 4,351,338, and its date, footer and slide-number placeholders at y 6,356,350, height 365,125. The "Title and Content" and "Title Only" layouts inherit those positions. So `title-and-content` fits the roadmap in the content box, `title-only` may use the content box's space and down to the footers, and `blank` uses the whole slide less 0.5 in. PowerPoint's 4:3 Office Theme layouts are the same fractions (its body is 628,650 EMU from each side of 9,144,000), so fractions resolve every size. `google` uses Google Slides' own default layouts instead, read the same day from a new deck in the Simple Light theme (9,144,000 × 5,143,500 EMU) through the Slides API:

  | Name, `google` | Top | Sides | Bottom | From |
  |---|---|---|---|---|
  | `title-and-content` | 1,152,475 EMU (22.41 %; 1.26 in) | 311,700 EMU (3.41 %; 0.34 in) | 574,625 EMU (11.17 %; 0.63 in) | "Title and body" body placeholder, 8,520,600 × 3,416,400 |
  | `title-only` | 1,017,725 EMU (19.79 %; 1.11 in) | 3.41 % (0.34 in) | 480,283 EMU (9.34 %; 0.53 in) | below "Title only"'s title (445,025 + 572,700) down to the slide-number placeholder's top (4,663,217); Google's master has no date or footer placeholders |

  `blank` is 0.5 in on every side at every size.
- **The margin is validated after resolving,** as today: margins that leave no printable width or height are exit 2 naming `--margin`.
- **As built (pr4.s2):** `widescreen` and the ratios resolve in points (`540 × W / H`), so `16:9` is exactly 960 × 540 pt and the default deck keeps its bytes, while a `13.333x7.5in` written out stays 959.976 pt as before. A fixed slide outside 1 to 56 in is caught when the value is parsed (so MCP and VS Code report it too), not only when the slide is laid out. A slide has no orientation: `layoutSlide` no longer turns a portrait `WxH` landscape, and `PptxOptions` has no `orientation`. On a `content` slide a named margin's fractions size the slide around the roadmap (slide width = content width / (1 − left − right)), with PowerPoint's fractions. A margin's names are case-insensitive, like units. With no paged `-f`, `--print-config effective` shows `--page-size` and `--margin` under each format whose grammar takes the value, and reports one neither takes. `get_capabilities` gains `pageSizes` and `margins`. A PDF page size that is no PDF form reads like the pptx one (`invalid --page-size "huge" for pdf. Expected ...`).

### D6. Pagination (PR 4)

**Where it lives.** `paginate(model, plan)` in layout returns page slices of the positioned model; the renderer turns each slice into one SVG; the PDF exporter writes one page per SVG and the pptx exporter one slide per SVG. The pptx translator is unchanged. The kernel chooses the scale and page body height (D7) before calling `paginate`, because those depend on the page size, which layout doesn't know.

**Readability floors,** for a 10 px label (the item meta and marker label size; the smallest regular text):

| Format | Floor | Scale that meets it |
|---|---|---|
| PDF | 6 pt (`--min-text-size`, `pdf.min-text-size`) | k ≥ 0.6 (1 px prints as 1 pt) |
| PPTX | 8 pt (`--min-text-size`, `pptx.min-text-size`) | k ≥ 1.067 (1 px is 0.75 pt) |

Slides get the higher floor because they're read across a room and pasted into decks at their export size. Measured over the 82 fixtures: PDF letter (0.5 in margins, `auto` orientation) splits 6, median 2 pages, max 4; pptx 16:9 `blank` splits 35, median 2 slides, max 16 (`examples/long.nowline`), with a median split-page label of 9.1 pt; `title-and-content` splits 45, median 3. The floors are per-format settings (m4.20, `--min-text-size`; D1, D8, D9), not flags of their own: a higher one splits more, a lower one fewer.

**The scale and page count:**

1. k₁ = today's single-page fit (PDF: `fitContent`, never above 1; pptx: m4.18's fit, up or down).
2. One page when the label at k₁ meets the floor, when the format doesn't split (PDF `--pages 1`, either format with `--page-size content`), or when width binds (k₁ equals the width fit, so more pages wouldn't help). Pixel-for-pixel today's output, so single-page goldens don't move.
3. Otherwise split. N = the page count at k_F = min(floor scale, width fit). The final k is the largest scale ≤ min(width fit, PDF's cap of 1) that still fits in N pages (bisection; packing is monotone in k). So the fewest pages that keep text at the floor, then the largest text that keeps that count. **A split says so,** with one notice naming the page count and the `--min-text-size` that keeps one page: `pptx: split into 2 slides to keep labels at 8 pt; --min-text-size 5 keeps one slide` (PDF says `pages` and `page`). The value is the single-page label size at k₁ rounded down to a whole point; the clause is left out when that is below 1 pt, the floor's minimum, and with forced breaks (below), since no size keeps one page. N is the count of the pages drawn: the kernel rebuilds the line with the real count when footnote entries add a page the planner's block count didn't.
4. **Width-limited:** when the width fit is below the floor scale, every page draws at the width fit and a notice says so: `pptx: labels draw at 5.6 pt, below the 8 pt floor, because the roadmap is 2,180 px wide; try a wider --page-size, or --width`. PDF's adds `or --orientation landscape`. When that export also splits, the sentence is folded into the split notice instead of printing a second line: `pptx: split into 16 slides; labels draw at 4.0 pt, below the 8 pt floor, because the roadmap is 2,220 px wide; try a wider --page-size, or --width` (it replaces the floor clause, since the floor is not what the split kept). The same goes for D5's PDF floor above 10 pt: `pdf: split into 2 pages; the 12 pt floor is above the 10 pt a label draws at, ...`. A single page keeps the notices above exactly. Notices go through `onNotice`, so `--strict` doesn't fail on them. Time-axis splitting is deferred.

**With `--until`** (m4.21, [`render-cutoff.md`](./render-cutoff.md) D6): `planPages` and `paginate` read the cut model as they read any model, so nothing here changes. A narrower model raises the width fit k, so paged PDF and pptx draw larger text and reach the width-limited notice less often; the corpus test checks that k never falls. Each page draws the cut line over its own slice of the chart, and a break inside a bar's row never meets the cut, since the cut is vertical and the breaks are horizontal.

**With `--split`** (m4.23, [`render-from.md`](./render-from.md) D11 and D12): each piece is staged and laid out as its own window, planned on its own, and then every piece takes the smallest scale any of them needs, so one `k` holds across the pieces' pages as it does across one piece's. A piece starts a new page or slide even when it fits the page above it, and a tall piece still pages between lanes within itself, at the shared `k`'s page height. The pieces also share one pixels-per-day in layout (a `LayoutOptions.pixelsPerDay` input the kernel sets, from the longest piece's fit to `--width`), so a week is the same width on every page and each page is as wide as its own window. The widest piece sets the page's orientation. A content-sized page holds one piece and refuses several. With one piece (no `--split`) the plan is the single-window one above, byte for byte. With several pieces the split notice is one line for the whole export, counting every page of every piece, and drops "keeps one" (the pieces are separate pages whatever the floor); it prints only when some piece's own plan split, and its width sentence, if any, is that of the piece with the smallest scale, which is the scale every page draws at. A piece that stays one page keeps its own width notice.

One k for every page, so dates line up. Pages share the model's x coordinates; only y differs.

**What repeats on every page** (the head band is everything above the first lane, the foot band everything below the last lane that isn't footnotes):

- **The head band, whole:** the header card (title, author, owner, link, logo), the timeline, the milestone and anchor marker rows, the now-pill and the wave strip. It's one cut at the first lane's y, so layout needs no second header geometry; with the default `beside` header the card shares its rows with the timeline, so dropping it on later pages would save little (head band p50 82 px, p90 118 px); and a page or slide taken out alone still says which roadmap it is.
- **The foot band:** the bottom timeline under `timeline-position: bottom` or `both`, the wave legend, and a 12 px tail. It holds the attribution mark only when the mark's slot is `bottom` (35.44 px: a gutter above and below it, at the page's bottom right). The mark goes on every page, because slides get pasted into other decks one at a time and PDF pages get printed alone; it's small (scale 0.22). Where it draws follows `attribution-position` ([`rendering.md` § Attribution](./rendering.md#attribution)):
  - `header`: the head band repeats unshifted, so the mark is in the same place on every page.
  - `swimlane` (what `auto` takes when the label column is wide enough): on each lane page, at the bottom of that page's last visible lane, inset like its tab and clear of the tab (the lane's own, or the repeated tab of a lane continued from the page before). The foot band then has no band, so a split's pages are 23.44 px shorter than with `bottom` and the page count can drop. A footnotes-only page has no lane: it takes a band of its own (`placeFootnotes` and `placeFootnotesAsBlock` pack such pages against the body less 23.44 px).
  - If any lane page has no room (its last lane shows only its tab), `paginate` packs the whole export again in band mode, `PagePlan.footExtraPx` = 23.44 added to the last foot segment of every page, so every page draws at the bottom and the page count agrees (`countPages` runs `paginate`). An explicit `swimlane` says so in a notice (`pdf: ` or `pptx: ` and `attribution-position: swimlane has no room in the last swimlane on pages 2 and 5; the "Powered by nowline" mark draws at the bottom of every page.`); `auto` does not. The numbers are the pages of that re-packed export, the slides that draw: each page with no room in the first pass is named by the re-packed page that holds the bottom of its last lane, since the shorter body moves the cuts.
  - `bottom`: the band on every page, as before.
- **Per lane slice:** the now-line, grid, non-working bands, wave boundaries and crossings and marker cut lines span the page's lanes only.

Single pages keep today's vertical centering. On a multi-page export every page is top-aligned in the printable area with the same x offset, so the axis sits at the same place on every page.

**Packing.** Whole top-level swimlanes and isolated include regions, in document order, onto each page's body (printable height ÷ k, minus the head and foot bands). A block that doesn't fit on the current page starts the next one.

**Forced breaks** (`--page-break <id>[,<id>...]`, m4). Each listed swimlane starts a new page or slide, whether or not it would have fit on the one above. `paginate` takes the lanes as a set of swimlane ids (`PaginateOptions.forcedBreaks`), not a flag, so a later swimlane filter can pass the lanes it keeps through the same planner. A top-level lane starts a page at its block start, the packing rule's "doesn't fit" branch taken because it is listed. A lane inside an isolated include region is a forced cut at its top, with the region's head repeated on the continuation as at any cut between its lanes; when the region's first lane is listed, the region itself starts the page, since its chrome sits above that lane. The first lane on the roadmap does nothing (no empty first page), and a lane taller than a page still breaks inside itself: the break only guarantees that it starts a page. `planPages` treats a break that takes effect as a split, so step 2's one-page case does not apply and step 4's gain rule does not hold the export to one page; it keeps step 3's search: N is the page count at k_F, and the final k is the largest scale at or under the width fit that fits the forced groups in N pages, one k for every page. When only the first lane is listed, no break takes effect and the plan is the unforced one, byte for byte. The split notice counts the forced pages and names the breaks instead of a floor (`pptx: split into 3 slides at the --page-break swimlanes`), since the split is not keeping labels at a size and no size keeps one page; a width-limited split still says its width sentence. A pdf breaks only when it may split (`pages: auto`): with one page the ids are a stored preference the kernel leaves unused, so a project-wide `page-break:` neither fails nor pages a one-page pdf (the surfaces refuse an explicit id with one page). With `--split`, the breaks apply inside each piece, so a roadmap of 3 lane groups in 2 pieces is 6 pages; the pieces' count is the one notice above. `tests/partner-multi.nowline` at `--page-size google --margin title-only` is 2 slides, and 3 with `--page-break docs,support`.

**Breaking inside a swimlane,** only when that swimlane alone is taller than a page body:

- Nested swimlanes are the first break points: break between child lanes before breaking inside one.
- Otherwise between track rows: a cut y is valid when no child's box (bar, spilled caption, inline-date pin, group or parallel with its bracket and body) straddles it. Take the lowest valid cut that fits. Groups and parallels stay whole where a valid cut exists outside them; when none does, cut between the container's own rows and draw its body open (no edge stroke) at the cut on both pages.
- A row taller than a page (not seen in the corpus) is cut at the page edge with a notice.
- **The continuation names the lane:** the lane's frame tab is repeated at the top of the continuation with its owner, capacity badge and footnote numbers, and the title followed by a localized ` (continued)` (`fr`: ` (suite)`, from layout's message bundle). The lane's band tint and utilization underline continue on every slice.

**Isolated includes** (`roadmap:isolate`) are packing blocks like lanes: kept whole when they fit a page, else moved to the next page, and broken only when alone taller than a page. Then they break between their nested lanes first, then inside a lane as above. The dashed border is open at the cut on both sides, the label tab is repeated on the continuation (the open border is what says it continues; unlike a lane's tab, the region's keeps its plain label), and the region's own marker row repeats at the top of each of its slices so its anchors and milestones stay readable (built in m4.20; see "Include regions across pages, as built" in the Decision log). A region's edges never cross its border, so only its internal edges can cross a break (below). A region that `--until` also cuts (m4.21) is open on the right as well, square-cornered with no right stroke, so its border is open at the page break and at the cut.

**Footnotes** go after the last lane and flow entry by entry: the last lane page takes as many entries as fit under the panel's "Footnotes" header, and each following page (with the head band, so it still reads as the same roadmap) repeats the header and takes what fits. When not even the first entry fits beside the last lane, all of them move on. A region heading stays with its first entry. An entry taller than a page goes alone, with a notice. The flow only places entries: the scale search counts the panel as one block, so footnotes never change the text size or the page count (m4.20, D7 of [`paged-export-refinements.md`](./paged-export-refinements.md)).

**Dependency arrows across a break:** the edge's routed polyline is clipped to the page body on the source's page and on the target's page. The source page shows the route from the source to the body's bottom edge; the target page shows it from the body's top edge to the target, with the arrowhead. Pages the edge only passes through draw nothing. Stubs carry no label and never cross the head or foot band.

### D7. Kernel and exporter API (PR 4)

- `RenderInputs` keeps one export per call, so its page fields stay flat: `pageSize?: PageSize` (PDF or pptx forms), `orientation?: PdfOrientation` (PDF only), `margin?: PageMargin` replacing `marginPt?: number`, and `pages?: 'auto' | 1` (PDF only; pptx ignores it and always splits). `PageMargin` is `{ top, right, bottom, left }` in points or a named pptx margin. The rename from `marginPt` is breaking for `@nowline/export` callers, pre-1.0 and lock-step like m4.17's renames, with a `changed` changelog entry; the kernel's consumers are this repo's surfaces and the hosted web app (via npm).
- `planPages(model, page, format)` in export-core returns `{ k, offsetX, pages: { y0, y1 }[] | null, notices }` (D6 steps 1 to 4); `paginate(model, bodyHeightPx)` in layout does the packing it calls back into, so export-core stays free of layout types beyond the model's numbers.
- `exportPdf(inputs, svgs: string[], options)` adds one PDF page per SVG with the shared fit. `exportPptx(inputs, svgs: string[], options)` writes one slide per SVG. A single SVG gives byte-identical output to today in both.
- **pptx packaging for N slides:** `slide<n>.xml` and its rels, inserted in order after the layout parts; `presentation.xml.rels` keeps rId1 for the master, takes rId2 to rId(N+1) for the slides, then the parts that follow today (presProps, viewProps, theme, tableStyles) shift up; `sldIdLst` ids 256 upward; `app.xml` `<Slides>N</Slides>`. With N = 1 every byte matches today. A logo repeated on every page is one media part shared by the slides' rels. The m4.18 gotcha applies: new parts are checked against the ECMA-376 transitional schemas before PR 4 is offered, because LibreOffice won't catch a repair prompt.

### D8. MCP `export_roadmap` (PR 2, widened in PR 4)

- **One structure, camelCase:** the flat `pageSize`, `orientation` and `marginPt` arguments are replaced by `pdf: { pageSize, orientation, margin, pages, minTextSize }` and `pptx: { pageSize, margin, minTextSize }` (only the block matching `format` is read; the other is ignored, because the structure already says which format each value is for), matching the config file's `pdf: page-size` and VS Code's `nowline.export.pdf.pageSize`. A flat argument is a schema error. Pre-1.0 and m4.17's precedent: no alias; `changed` changelog entry; the skill and `specs/mcp.md` are updated.
- **`margin`** is a string in the CLI grammar (`"0.5in"`, `"1in,0.5in"`, `"title-and-content"`) or a number of points. The number keeps today's `marginPt` meaning, so an agent that sent points still has a one-key change. Rejected: four numeric fields (`marginTop` ...), which named margins can't express.
- **`pages`** (PR 4) is `"auto"` or `1` under `pdf`; default `1`, as the CLI.
- **`minTextSize`** (m4.20) is the floor in points, a number from 1 to 24, under `pdf` (default 6) and `pptx` (default 8). With PDF and `pages` resolving to `1` it is an input error, as the CLI's flag is (Q3 of m4.20, [`paged-export-refinements.md`](./paged-export-refinements.md)).
- **The OSS/Pro contract** (`mcp-tool-names.md`): `export_roadmap` is "same", Pro conforms to the released OSS schema, and OSS may change its own schema pre-1.0. The Pro side picks this up from the release; nothing here touches the hosted service. Per the contract, Pro returns bytes inline and ignores file delivery.
- **Config:** MCP reads the config file from `--root` (D2) on every call, so a project's `pdf.page-size` applies to agent exports too. Precedence: tool arguments, then the file, then defaults. MCP still always asks for headless fonts.
- `get_capabilities` lists the pptx sizes, the named margins and `pages` alongside the PDF presets, and `minTextSize: { pdf: { default: 6 }, pptx: { default: 8 }, range: [1, 24] }`.

### D9. VS Code (PR 2, PR 3, PR 4)

- Settings keep VS Code's convention: `nowline.export.pdf.pageSize`, `.orientation`, `.margin` (descriptions go back to PDF-only, reverting #407), plus `nowline.export.pptx.pageSize` and `nowline.export.pptx.margin` (PR 2) and `nowline.export.pdf.pages` (PR 4; not listed in the handoff, added so every surface has the same structure). "Only a value you set counts" stays: an untouched setting defers to the config file.
- `buildCliArgs` passes the pdf settings for pdf and the pptx settings for pptx (see Conflicts).
- PR 3: the extension looks up the config in the workspace folder holding the file, then the user directory. `nowline.ignoreRcFile` becomes `nowline.ignoreConfigFile`; when the old setting is set the extension shows a one-time warning naming the new one. A `.nowlinerc` found is the same error as the CLI's, shown as a notification with an Open action, and the export falls back to settings and defaults.

### D10. Determinism goldens (PR 4)

- PDF goldens don't change: `--pages` defaults to `1`, and step 2 of D6 reproduces today's page exactly.
- pptx goldens change only for fixtures that now split. By the simulation, 5 of the gate's 13 cells: `platform-2026` and `platform-2026-dark`, `nested-both-headers`, `waves` and `weekends-show`, 2 slides each. pr4.s7 regenerates the pptx entries and lists every changed key in the PR body.
- New cells: `pdf-paged` (`--pages auto`) for `platform-2026` and a new `tests/paged-tall.nowline`, and `pptx` for the same fixture, in both the Node and browser legs (pptx runs in the browser; PDF stays Node-only). The cell key is `<id>:pdf-paged`, so no existing key moves.
- A test asserts a one-page pptx is byte-identical whether the kernel took the single-SVG path or the paged path with N = 1.

### D11. Migration errors and changelog kinds

Exit 2 (`InputError`) unless stated. `<file>` is the absolute path.

| Case | Message | PR |
|---|---|---|
| Old keys | `nowline: <file>: renamed keys: defaultFormat is now format; pdfPageSize is now pdf: page-size. Run nowline --print-config to see every key.` (all found, in file order; PR 2 ships it without the last sentence, and PR 3 adds it with `--print-config`) | 2 |
| Page key at top level | `nowline: <file>: page-size goes under pdf: or pptx:.` | 2 |
| Unknown key in a format block | `nowline: <file>: unknown key pptx: orientation. Keys under pptx: are page-size, margin, min-text-size.` | 2 |
| `--orientation` with pptx | `nowline: --orientation applies to pdf only; a PowerPoint slide's shape comes from --page-size.` | 2 |
| A page flag with a format that doesn't page | `nowline: --page-size applies to pdf and pptx output, not svg.` (`--orientation`: `applies to pdf output`) | 2 |
| `.nowlinerc` found | `nowline: <file> is no longer read. Move its settings to .config/nowline.yaml with kebab-case keys (nowline --print-config shows them all), then delete it.` | 3 |
| `.yml` found | `nowline: <file>: rename it to <same path>.yaml; only .yaml is read.` | 3 |
| `--init-config` target exists | `nowline: <file> already exists; not overwriting it.` (exit 3) | 3 |
| `--config` file missing | `nowline: --config <file>: no such file.` | 3 |
| `--pages` with pptx | `nowline: --pages applies to pdf only; PowerPoint export always splits when the text would fall below the floor (--min-text-size, default 8 pt).` | 4 |
| `--page-break` with a format that doesn't page | `nowline: --page-break applies to pdf and pptx, not svg.` (a config file's `page-break:` is not read for it) | m4 |
| `--page-break` with a PDF that stays one page | `nowline: --page-break needs --pages auto for pdf.` for `--pages 1` or `pdf: pages: 1`, and for a `--page-break` flag with `pages` unset; a config `page-break:` with `pages` unset is unused, not an error (`config pdf.pages` names a config value) | m4 |
| `--page-break` with a `content` page size | `nowline: --page-break needs a fixed page size, not --page-size content.` | m4 |
| `--page-break` names no swimlane | `nowline: --page-break names a swimlane the roadmap does not have: "docz"; the swimlane ids are: docs, support` (`config page-break` for a config value; the ids are the top-level lanes, then the lanes inside an isolated include region; the first lane is allowed) | m4 |
| pptx size given a PDF preset, or the reverse | `nowline: invalid --page-size "letter" for pptx. Expected widescreen (16:9), standard (4:3), 16:10, google, a ratio like 3:2, WxH with a unit, or content.` | 4 |

In PR 2 the old-key error says `.nowlinerc` where `<file>` is; PR 3 makes it the new file. Changelog fragments:

- PR 1: `added` (the 13 action inputs).
- PR 2: `changed` (config keys are kebab-case and named as their flags, page keys nest under `pdf:`/`pptx:`, `defaultFormat` is `format`; MCP page arguments nest under `pdf`/`pptx` and `margin` replaces `marginPt`; `--orientation` with pptx, and any page flag with a format that doesn't page, is an error), `removed` (the camelCase keys), and an extension fragment (`added` pptx settings, `changed` PDF setting descriptions).
- PR 3: `changed` (config is read from `.config/` in the working directory, not found by walking up from the input; relative paths resolve against the project root), `removed` (`.nowlinerc` and `~/.nowlinerc`), `added` (`--config`, `--print-config`, `--init-config`, the action's `config` input), and an extension fragment (`changed` lookup, setting renamed).
- PR 4: `added` (`--pages`, paged PDF, multi-slide pptx, pptx size names and ratios, named margins, 1-to-4-value margins, `px`), `changed` (pptx splits tall roadmaps; pptx `--page-size` no longer takes PDF presets; `@nowline/export` `marginPt` is `margin`), and an extension fragment (`added` `nowline.export.pdf.pages`).

### D12. Docs text

The CLI help is the canonical wording; `nowline.1` carries the same text in roff and `man/fr/nowline.1` its translation, restamped (the steward skill's man-page rule); `specs/cli.md`'s CLI Surface block mirrors the help. Changed and new entries, in help order:

```
I/O OPTIONS
  -f, --format <fmt>      Output format: svg, png, pdf, html, mermaid, xlsx,
                          pptx, msproj, json, nowline. Default: inferred from -o
                          extension, else the config 'format' key, else svg.
      --config <file>     Read settings from <file> only. Default: the first of
                          ./.config/nowline/config.yaml, ./.config/nowline.yaml,
                          then the same two in the user config directory.
                          See CONFIGURATION.

MODE FLAGS (mutually exclusive)
      --print-config [effective]
                          Print a config file to stdout with every key
                          commented out at its default and explained. With
                          'effective': the values this command line resolves
                          to, the file used, and where each value came from.
      --init-config [<path>]
                          Write that defaults file to <path>, default the user
                          config file. Never overwrites; prints the path.

RENDER OPTIONS
      --asset-root <dir>  Root for logo / image assets (default: the config
                          'asset-root' key, then the input dir).

FORMAT OPTIONS (apply to the format -f or -o picks; exit 2 if invalid)
      --page-size <size>  PDF: letter (default), legal, tabloid, ledger,
                          a1-a5, b3-b5, content, or WxH with a unit
                          (8.5x11in, 210x297mm).
                          PowerPoint: widescreen or 16:9 (default,
                          13.333x7.5in), standard or 4:3 (10x7.5in), 16:10,
                          google (10x5.625in), a W:H or decimal ratio at
                          7.5in tall, WxH with a unit, or content.
      --orientation <o>   PDF only: portrait | landscape | auto (default).
      --margin <m>        1 to 4 lengths in CSS order (top, right, bottom,
                          left), comma-separated: 0.5in or 1in,0.5in. Units
                          pt, in, mm, cm, px; a bare number is points.
                          PDF default: 0.5in. PowerPoint also takes blank
                          (default; 0.5in), title-and-content or title-only:
                          the body area of PowerPoint's default layouts.
      --pages <n>         PDF only: 1 (default) fits one page; auto splits
                          between swimlanes when text would print below the
                          floor (--min-text-size, default 6 pt / 8 pt).
                          PowerPoint always splits below the floor.

FONT OPTIONS (png, pdf)
      --font-sans <ref>   ... Order: this flag, NOWLINE_FONT_SANS, config
                          font-sans.
      --font-mono <ref>   ... NOWLINE_FONT_MONO, config font-mono.
      --headless          ... ignoring system fonts, --use-system-fonts,
                          NOWLINE_FONT_* and the config fonts.

LOGGING
  -v, --verbose           Extra diagnostics on stderr: the config file used
                          (config: <path> or config: none), timings, font
                          resolution, fallbacks.

CONFIGURATION
  Settings come from flags, then one config file, then built-in defaults.
  The file is --config <file>, else ./.config/nowline/config.yaml or
  ./.config/nowline.yaml, else the same names under $XDG_CONFIG_HOME
  (~/.config; %APPDATA% on Windows). Keys are kebab-case, named as their
  flags; page keys go under pdf: and pptx:. nowline --print-config lists
  every key; nowline --init-config writes that list to start from.
```

PR 2 writes the key names into the existing help (`.nowlinerc 'format'`, `rc font-sans`); PR 3 writes the text above apart from `--pages` and the pptx size and margin forms, which PR 4 adds.

`specs/cli.md` § Configuration is replaced by: the lookup list from D2; the key table from D1 with a Values and a Default column; one example file:

```yaml
format: pdf
theme: dark
asset-root: assets
pdf:
  page-size: a4
  margin: 0.75in,0.5in
pptx:
  page-size: 16:9
  margin: title-only
```

then the precedence sentence, the relative-path rule, the migration errors from D11, and the verbose line. Its "Environment inputs" paragraph keeps `NOWLINE_FONT_SANS`, `NOWLINE_FONT_MONO` and `NOWLINE_HEADLESS` and adds why they survive a first-found project file: per-machine fonts and the CI determinism switch, which a project file would otherwise shadow. § Format resolution step 3 reads "the config `format` key". Font resolution steps 2 and 4 name `headless` and `font-sans`/`font-mono`.

## Steps

### PR 1 - Action flag parity

#### pr1.s1 - [exec] The table, the inputs and the lint

Move `ARGV_OPTIONS` to `packages/cli/src/cli/argv-options.ts` (no imports; `args.ts` and the help/man test import it from there). Add `packages/nowline-action/src/flags.ts` per D4, rewrite `buildRenderArgs` over it (keeping `-o`, `-f` first and `args` last), and read the 13 new inputs in `inputs.ts` (switch validation; path inputs resolved against the repo root). Add the inputs to `action.yml` with descriptions in the style of the existing ones (empty means "leave the flag off"). Write `scripts/check-flag-parity.mjs` and call it from the `Makefile`'s `lint` target after `pnpm check`.

Checks: `flags.test.ts` (each kind builds the right argv; empty inputs add nothing; a path input in markdown mode resolves against the workspace, not the markdown directory); the lint run against a copy with a flag added to `argv-options.ts`, with a stale exception, and with an unwired `action.yml` input, each failing with a message naming the item; `make pre-push` green.

#### pr1.s2 - [exec] Docs

`packages/nowline-action/README.md` (an inputs table with the new rows; `args` stays for anything else), `specs/ci.md` (what `make lint` runs), the `added` fragment.

Checks: `make pre-push` green.

### PR 2 - Config keys

#### pr2.s1 - [exec] The key table and the migration check

In `@nowline/config`: each option spec's `rcKey` becomes its kebab key path (`pdf.page-size`); `pageSize` and `margin` split into `pdfPageSize`, `pptxPageSize`, `pdfMargin`, `pptxMargin` specs (one grammar each; in PR 2 both use today's); `orientation` becomes `pdfOrientation`; `defaultFormat` becomes `format`. `rcLayer` reads nested paths. `config-keys.ts` holds the renamed-key map and returns every D1 migration error at once. The `NowlineRc` type follows.

Checks: unit tests per renamed key, the top-level page key, an unknown key in a block, an unknown top-level key (ignored), and a file with five old keys giving one error listing all five in file order.

#### pr2.s2 - [exec] CLI

`options.ts`, `formats.ts` and `render.ts`/`serve.ts`: the flag layer feeds `--page-size` and `--margin` to the resolved format's spec; `--orientation` with pptx, and any page flag with a format that doesn't page, is exit 2 (D11). Help, `nowline.1` and its French page, `specs/cli.md` (§ Configuration key table and format resolution), `packages/cli/README.md`, `specs/surface-options.md` (rc key names), the `changed` and `removed` fragment.

Checks: integration cases for `-f pptx --orientation landscape` (exit 2), `-f pptx --page-size 10x7.5in` (sizes the slide), `-f svg --page-size letter` (exit 2, new), `-f png --margin 1in` (exit 2, new), a `.nowlinerc` with `pdf: page-size: a4` (used) and with `pdfPageSize` (exit 2 with the D11 text). The help/man coverage test passes.

#### pr2.s3 - [exec] MCP

`server.ts`: `export_roadmap` takes `pdf` and `pptx` objects (D8); `margin` string or number; descriptions name the defaults per format. `capabilities.ts`, `diagnostics.ts` (error text), `plugins/nowline/skills/roadmap/SKILL.md` and its references, regenerated `src/generated/skills.ts`, `specs/mcp.md`, `specs/agent-skill.md`.

Checks: `mcp.smoke.test.ts` exports pdf with `pdf.margin: "1in"` and pptx with `pptx.pageSize`; a flat `pageSize` argument is a schema error; the `tools/list` schema snapshot changes only in these arguments.

#### pr2.s4 - [exec] VS Code

`package.json` settings per D9 (pptx settings added, PDF descriptions reverted), `export-options.ts` (reads the new keys from the rc layer), `export-targets.ts` (`buildCliArgs` per D9), `in-process.ts`, `test/export-config.test.ts`, `specs/ide.md`, `packages/vscode-extension/README.md`, the extension fragment.

Checks: `buildCliArgs` passes `--page-size`/`--margin` from the pptx settings for pptx and never `--orientation`; the extension's tests and bundle build in `make pre-push`.

### PR 3 - Config files and seeding

#### pr3.s1 - [exec] Lookup, removal checks and relative paths

`find-config.ts` per D2 (injectable fs, `env`, `homedir` and `platform`, so the Windows path and `XDG_CONFIG_HOME` are unit-tested on Linux); the `.nowlinerc` and `.yml` checks; the relative-path rule for path keys. `loadConfig` is replaced, not kept beside it. CLI: `--config <file>`, the `-v` lines, render and `--serve` wiring, the stale `NOWLINE_LOCALE` comment in `options.ts`.

Checks: unit tests for each lookup step and both names in one directory (warning), `--config` winning over a cwd file, the `.nowlinerc` walk finding one two levels up (exit 2) and in `~`, a `.yml` beside a `.yaml` (exit 2), `asset-root` from `<repo>/.config/nowline.yaml` resolving to `<repo>/assets` when run from `<repo>/docs`; an integration test that a render in a directory with `.config/nowline.yaml` uses its theme and that the input file's directory no longer matters.

#### pr3.s2 - [deep] `--print-config`, `--init-config` and the spec metadata

The spec fields from D3 on every option spec, `print-config.ts` and `commands/config.ts`, the two modes in `args.ts` (and the parity exceptions). The descriptions are the docs: write them once here and have `--help`'s CONFIGURATION section and `specs/cli.md`'s key table checked against them by a test, so wording lives in one place. Deep because the generated file is a user-facing document whose every line is an editorial choice, and the metadata shape fixes how PR 4 adds keys.

Checks: the spec-completeness test (D3); a golden test of the default output; every key in it parses back to its default when uncommented; `effective` shows `# flag --theme` for `-t dark`, `# env NOWLINE_FONT_SANS` when set, `# file` and `# default`; `--init-config` creates parent directories, refuses an existing file with exit 3, and prints `wrote <path>`.

#### pr3.s3 - [exec] VS Code and MCP

VS Code: lookup from the workspace folder, `nowline.ignoreConfigFile` with the old-setting warning, the `.nowlinerc` notification (D9). MCP: config from `--root` on each export (D8). Specs `ide.md`, `mcp.md`; the extension fragment.

Checks: extension tests for a workspace `.config/nowline.yaml` theme reaching the preview and export; MCP smoke test that a `pdf: page-size: a4` file under `--root` sizes an export and that an argument overrides it.

#### pr3.s4 - [exec] Action `config` input and the docs sweep

The action resolves the config once at the repo root (its working directory) with `find-config.ts` (project steps only; bundled), and passes `--config <abs path>` to every render; a `config` input (path, relative to the repo root) overrides discovery, and a missing file fails the run. When the repo root has no file, nothing is passed, so a markdown file's own directory's `.config/` or the runner's user file can apply; the README says so. `action.yml`, `README.md`, `flags.ts` (`config` as a `path` input). Then every README and spec that names `.nowlinerc` (the list in Shape), `specs/localization.md`, `specs/architecture.md`; the fragments.

Checks: action test that markdown-mode renders get `--config <repo>/.config/nowline.yaml` while running in a subdirectory; `make lint` (parity) green; `rg -n nowlinerc` outside `CHANGELOG.md`, `specs/handoffs/`, `specs/reviews/` and the migration code and tests finds nothing; `make pre-push` green.

### PR 4 - Paged export

#### pr4.s1 - [deep] Design check and the visual gate

Confirm D6's cut rules against real layouts: which child boxes the cut test reads (captions, inline-date pins, utilization underline), how the head band's bottom is found when the timeline is at the bottom only, and what the corpus's tallest row is. Both decks' layout values are recorded in D5. Then follow `AGENTS.md` "Visual changes": render `examples/platform-2026.nowline` as PDF at `letter` with `--pages auto`, and `tests/size-and-capacity.nowline` as pptx at 16:9 with `--margin title-and-content`, before (today) and after (a hand-cut mockup), combined into one image each with their `.nowline` excerpts, and **stop until the Owner agrees**. Record any change to D6 in a Decision log.

Done when the Owner has agreed to the mockups and this spec reflects any change.

#### pr4.s2 - [exec] Lengths, sizes and margins

`units.ts` (`px`, zero allowed for margins), `margins.ts` (1 to 4 values, named margins resolved per slide size), `pptx-page.ts` (D5 sizes and ratios), `pdf-page.ts` (format-aware parse); the config specs and the CLI, MCP and VS Code validation switch to them.

Checks: a table test of every form in D5, and a test that every page size and margin string accepted on `main` parses to the same points.

#### pr4.s3 - [deep] `paginate` and `planPages`

`page-plan.ts` (D6 scale and page count, the notices) and `layout/src/paginate.ts` (packing, breaks inside lanes and regions, footnote placement, edge clipping data). Deep because the cut rules decide every multi-page render and the edge cases (nested lanes, regions, containers) interact.

Checks: unit tests on synthetic models for each D6 rule; property tests over all 89 fixtures at three body heights: every item, milestone, anchor and footnote appears on exactly one page (or, for a lane's tab, on each slice), no cut crosses a child box except a container's documented open cut, and pages × body height covers the lanes.

#### pr4.s4 - [exec] Page SVGs

`renderer/src/svg/page.ts`: one SVG per slice with the head band, the slice, the continuation tabs and region labels, open container and region edges, clipped edge stubs, and the foot band with the attribution. A single-page plan renders through today's path.

Checks: per-rule render tests on the `tests/paged-*.nowline` fixtures; the single-page path byte-identical to `renderSvg` for every fixture.

#### pr4.s5 - [exec] Kernel and exporters

`RenderInputs` per D7; `exportPdf` and `exportPptx` take `string[]`; pptx N-slide packaging; shared media for a repeated logo. Validate every part of a 3-slide deck against the ECMA-376 transitional XSDs before the PR is offered (a manual check unless the m4.18 corpus-validation follow-up has landed).

Checks: `ooxml.test.ts` for N slides (rels, content types, `sldIdLst`, `app.xml`), a one-slide deck byte-identical to `main`'s, the soffice smoke test on a 3-slide deck (slide count, aspect).

#### pr4.s6 - [exec] Surfaces and docs

CLI `--pages` (exit 2 with pptx), `pdf.pages` config key and its spec metadata, MCP `pdf.pages`, VS Code `nowline.export.pdf.pages`, `get_capabilities`; help, man pages (English and French), `specs/cli.md`, `specs/rendering.md` (a Paged export section with D6), `specs/pptx-export.md` (End state: multi-slide now exists, pointing here), `specs/mcp.md`, `specs/ide.md`; the parity exception for `--pages`; fragments.

Checks: integration tests for `--pages auto` writing several PDF pages for `tests/paged-tall.nowline`, `-f pptx --pages auto` (exit 2), and the width-limited notice; `make pre-push` green.

#### pr4.s7 - [exec] Goldens, review images and the milestone

Regenerate the pptx entries in `hashes.json` and add the D10 cells; list every changed key in the PR body. Show the before and after from the real implementation for the pr4.s1 fixtures plus every other fixture whose pptx changed, per `AGENTS.md` (images under `specs/handoffs/paged-export-review/`, deleted in the PR's last commit). `specs/milestones.md`: mark m4.19 implemented. `specs/export-determinism.md`: the paged cells.

Checks: `make ci` green on the canonical cell (the determinism legs run there).

## Decision log

- **2026-12-15, pr4.s1, the visual gate (Owner agreed).** Fixtures swapped from the step text: `examples/platform-2026.nowline` doesn't split as a letter PDF at the 6 pt floor, so the gate showed `tests/size-and-capacity.nowline` as PDF (1 page at 5.4 pt becomes 2 at 9.5 pt) and `platform-2026` as pptx with `title-and-content` (1 slide at 5.1 pt becomes several at 8.3 pt). The Owner asked for the continued lane's label to repeat, flagged as continued without taking room that would bump a bar.
- **The continuation flag is a line style, not text.** A continued lane repeats its frame tab at the top of the slice at exactly its first-page size, with its owner, capacity badge and footnote numbers. What says "continued" is that the tab's outline is dashed, as is the lane band's edge at the break on both pages (`PAGE_BREAK_DASH`). The localized ` (continued)` / ` (suite)` goes in the tab's accessible name (a `<title>`, which pptx keeps as the shape's alt text), not in the drawing. This replaces D6's "the title followed by a localized ` (continued)`", which would widen the tab. A small notch on the tab was tried first and dropped: at slide size it read as a speech-bubble pointer.
- **Repeated tabs take vertical room only when they would land on content.** A continuation slice moves down by just enough for the stacked tabs (outermost lane first) to clear the first bar under their x-range; usually that is zero, because bars start right of the tab column.
- **Cut level preference fills half a page.** Inside a block, a cut that breaks less (between nested lanes, then outside containers) wins only when it fills at least half the space left on the page (`LEVEL_PREFERENCE_FILL`); otherwise the lowest cut of any level does. Strict preference left most of a page empty: platform-2026's first slide would hold only "Auth refactor" because the only cut outside the parallel sits just below it.
- **A width-limited split must grow the text by 20 %** (`MIN_SPLIT_GAIN`). D6 step 4 drew every page of a too-wide roadmap at the width fit, even when one page already drew within a few percent of it: `tests/nested-both-headers.nowline` (1,700 px wide) went to 2 slides for 5 % larger text. Now it stays one slide with the width notice, so D10's predicted 5 changed pptx cells are 4 (`platform-2026`, `platform-2026-dark`, `waves`, `weekends-show`).
- **A container's header stays with its first row.** A cut between a group's or parallel's header (title, bracket) and its first row of children left the header alone at a page's foot; the header's solid span now runs to the bottom of the first row, and the corpus test checks it.
- **The gap above the footnote panel is drawn only on a page with footnotes.** Other pages close up to the attribution.
- **The approved mockup's slide count was off by one.** Its third slide ran about 30 px into the bottom margin, hidden by `title-and-content`'s deep bottom inset. The implementation measures it: platform-2026 at 16:9 `title-and-content` was 3 lane slides at 8.2 pt plus a footnotes slide; with the attribution mark out of the foot band (m5.s2) it is 3 slides at 8.08 pt, the footnotes on the last lane slide.
- **`paginate(model, { pageHeightPx, locale })`,** not a body height: layout owns the head and foot band heights (`pageBands`), so the caller passes the page height at the chosen scale.
- **Include regions across pages, as built (m4.20; this replaces the m4.19 entry, where the marker row stayed on the first slice and the border closed at the cut).** A region taller than a page breaks like a lane. On each continuation slice the region draws its chrome (label tab and badge) straddling the slice top, then its marker row (its anchors and milestones, with cut lines clipped to the slice), then its lanes. `continuationInset` reserves that band: the first nested lane's top less the region's top (40 px in `tests/paged-include.nowline`; 14 px for a region without markers), plus any nested lane tabs that need more room below it. A continuation draws no predecessor points or slack arrows. The border is a dashed path with square corners and no stroke along the cut, open at the bottom on a first slice, at the top on a continuation and at both on a middle slice (`data-page-break` says which); a region that doesn't break draws today's `rect` byte for byte. Nested lane continuation tabs draw above the region's fill, so they show (before, they sat under it). A nested lane with nothing below the cut gets no continuation tab. The band costs a slice: `tests/paged-include.nowline` was 4 region slices as pptx 16:9 `blank` (5 slides with Core's), 6 as `title-and-content` (7 slides) and 2 as letter PDF; with the attribution mark out of the foot band (m5.s2) it is 4 slides as `blank` and 6 as `title-and-content` (Core's, then five region slices).
- **Footnote flow, as built (m4.20; this replaces the m4.19 entry on a panel taller than a page).** `placeFootnotes` fills the last lane page entry by entry and continues on later pages, each part repeating the "Footnotes" header; the panel closes at the next entry's top on a lane page. `paginate`'s `footnotes: 'block'` option keeps the old one-block placement for the scale search (`planPages` counts with it), so `footnote-runs` as pptx `title-and-content` stays 8.33 pt on 3 slides, with entries 1 to 8 on slide 2 and 9 to 13 on slide 3 (1 to 7 and 8 to 13 before the attribution mark left the foot band, m5.s2). A region's later entries can start a part without repeating its heading: the heading stays with the region's first entry only.
- **pptx media is shared by bytes:** the N-slide packaging gives one media part per distinct image (extension and bytes), referenced from each slide that draws it; within one slide, two draws of the same bytes now share a part too. No fixture changes.
- **pr4.s6, `pages` on each surface.** The CLI and the config parse `1` from the number (YAML) or the string (the flag) and `auto` in any case; anything else is `nowline: invalid --pages "2". Expected 1 or auto.` MCP's schema takes exactly `1` or `"auto"` (a string `"1"` is a schema error), and `get_capabilities` lists them as `pages: { pdf: [1, "auto"] }`, with no pptx key because pptx has no such option. VS Code's `nowline.export.pdf.pages` is a string enum (`"1"`, `"auto"`) so the settings UI shows a dropdown; it parses through the same spec. A top-level `pages:` gets D1's message naming both blocks, though only `pdf:` takes it; `pptx: pages` is the unknown-key error listing `page-size, margin`.

## Defer

- **Splitting along the time axis** for wide roadmaps. Trigger: a user report of a width-limited notice they can't fix with page size, or the Owner's ask. The page plan already carries a y-range per page; an x-range joins it.
- **Per-page footnotes.** Trigger: a request to keep a footnote beside its item.
- **More named margins** (`two-content`, `section-header`). Trigger: an ask naming a layout.
- **More config file names** (`nowline.config.yaml`, `.nowlinerc.yaml`). Trigger: a user ask.
- **pdf and pptx in nowline-action.** Trigger: an ask; then `--page-size`, `--orientation`, `--margin` and `--pages` become inputs and leave the exception list. Done in [`specs/action-formats.md`](./action-formats.md) (m4.22), which also adds `start` and every other output format.
- **Removing the `.nowlinerc` detection.** Trigger: two minor releases after PR 3 ships.
- **Warning on unknown top-level config keys.** Trigger: a user tripping over a typo; `--print-config effective` already shows what took effect.

## Open questions

- **Q1. Floors.** (a) PDF 6 pt, pptx 8 pt for a 10 px label (Recommended): PDF splits 6 of 82 fixtures, pptx 35, with a median of 2 pages each. (b) PDF 7 pt, pptx 8 pt: PDF splits 9. (c) pptx 7 pt: matches m4.18's threshold and splits about 30. Answer before pr4.s1. Answered: (a), 2026-12-15.
- **Q2. The named-margin values.** No session here can run PowerPoint or download a fresh Google Slides deck. (a) Attach a deck saved from PowerPoint's Blank Presentation (16:9) and a new Google Slides deck downloaded as pptx to PR 4, and pr4.s1 reads the layouts (Recommended). (b) Ship the from-memory values in D5 and correct them if a user reports a mismatch. Answered: (a), 2026-12-15. Both decks came the same day: the PowerPoint one confirmed D5's values, and the Google one gave the `google` rows.
- **Q3. Page flags with non-paged formats.** (a) Keep today's rule: accepted and ignored if they parse as either format's grammar, exit 2 otherwise (Recommended): no script that passes page flags for every format breaks. (b) Exit 2 for any page flag with a format that doesn't page: consistent with `--orientation` on pptx, but breaks such scripts. Answered: (b), 2026-12-15. D1, D11 and pr2.s2 follow it.
