# Nowline — CLI Specification

## Overview

The `nowline` command-line tool parses `.nowline` files and produces visual output. It is the primary interface for m2 and the foundation that all other tools build on.

The CLI is **verbless** by design: `nowline <input>` renders by default. Operations that aren't render are flags on the same invocation (`--serve`, `--init`, `--dry-run`). One shape, one CLI surface — matching the convention used by mmdc, dot, d2, pandoc, prettier, tsc.

**Package:** `@nowline/cli` in `lolay/nowline` monorepo.
**License:** Apache 2.0.
**Milestones:** the CLI ships in three parts: m2a (scaffold + `validate` / `convert` / `init` / `version` verbs + distribution pipeline), m2b (`render` + `serve` verbs, SVG output), m2b.5 (verbless redesign — current shape), m2c (every other output format on the same verbless invocation). m4.8 adds `--mcp` (MCP server mode; see below). Each depends on m1 DSL.

## Installation

### Package Managers

| Platform | Command |
|----------|---------|
| macOS | `brew trust lolay/tap && brew install lolay/tap/nowline` |
| Linux / WSL | `brew trust lolay/tap && brew install lolay/tap/nowline` or download `.deb` from [GitHub Releases](https://github.com/lolay/nowline/releases/latest) |
| Windows | Direct download from GitHub Releases (`.exe`) |
| npm (any platform) | `npm install -g @nowline/cli` |

Each of the Unix paths (Homebrew, `.deb`, npm) ships the [`packages/cli/man/nowline.1`](../packages/cli/man/nowline.1) and [`packages/cli/man/nowline.5`](../packages/cli/man/nowline.5) man pages, so `man nowline` (CLI flags + LANGUAGE cheatsheet) and `man 5 nowline` (full DSL reference) both work immediately after install. See [`specs/cli-distribution.md`](./cli-distribution.md) for the per-channel install layout.

### Standalone Binaries

`bun compile` produces self-contained binaries (~95 to ~120 MB by platform; see [Binary Size Budget](#binary-size-budget)) with no runtime dependency. Published as GitHub Release assets for:

- macOS arm64 (Apple Silicon)
- macOS x64 (Intel)
- Linux x64
- Linux arm64
- Windows x64
- Windows arm64 (Parallels, Snapdragon laptops)

A single `nowline` binary ships per platform with every export format bundled — see [`specs/cli-distribution.md`](./cli-distribution.md). (The original m2c plan was a tiny/full split; that decision was reversed after measuring that the bun runtime dominates compiled-binary size.)

## CLI Surface

```
nowline <input> [options]

  <input>                Path to .nowline or .json file, or `-` for stdin
                         (required unless --init or --version or --help)

I/O options
  -f, --format <fmt>     Output format: svg, png, pdf, html, mermaid, xlsx, pptx,
                         msproj, json, nowline
                         Default: inferred from -o extension, else the config
                         `format`, else svg
  -o, --output <path>    Output file path. Use `-` for stdout (Unix dash convention)
                         Default: <cwd>/<input-base>.<format>
                         Overwrites existing files without prompting.
  --input-format <fmt>   Force input format: nowline | json (default: by extension)
  --config <file>        Read settings from <file> only. Default: the first of
                         ./.config/nowline/config.yaml, ./.config/nowline.yaml,
                         then the same two in the user config directory (see
                         Configuration).

Mode flags (mutually exclusive)
  --print-config [effective]
                         Print a config file to stdout with every key
                         commented out at its default and explained. With
                         `effective`: the values this command line resolves
                         to, the file used, and where each value came from.
  --init-config [<path>] Write that defaults file to <path>, default the user
                         config file. Never overwrites (exit 3); prints the path.
  --serve [-p <port>]    Live HTTP preview; -o opt-in writes output on each rebuild
                         Default port: 4318. --open to open browser.
  --init [<name>]        Scaffold a starter .nowline file; positional becomes name
                         Default: roadmap.nowline in cwd
                         --template <name> picks the starter: minimal (default),
                         teams, product, or showcase
  --dry-run, -n          Run full pipeline (parse + validate + layout + format)
                         but skip the write step. Subsumes the old `validate` verb.
                         Exit 0 on success, 1 on validation error.
  --mcp [--port <n>]     Start an MCP server in stdio mode (default) or local Streamable HTTP
                         (`--port`). Exposes the CLI's capabilities as a typed MCP
                         tool surface. `npx @nowline/mcp` is the canonical
                         harness-install path; `nowline --mcp` is the power-user
                         equivalent. See [`specs/mcp.md`](./mcp.md).
  --mcp-install [<client>]
                         Register the MCP server with an agent harness
                         (`--scope`, `--server`, `--root`, `-n`). Omit the
                         client to install into every harness found.
  --mcp-uninstall [<client>]
                         Remove it from the same configs.

Render options
  -t, --theme <name>     light | dark | grayscale (greyscale alias)
  --now <date>           "Now" anchor for the now-line. Accepted forms:
                           YYYY-MM-DD                   — floating date (zone-independent)
                           YYYY-MM-DDTHH:MM:SSZ         — UTC instant; embedded Z wins
                           YYYY-MM-DDTHH:MM:SS±HH:MM    — fixed-offset instant; offset wins
                           YYYY-MM-DDTHH:MM:SS          — floating datetime; date part used
                         The date part must be a real calendar day:
                         `2026-02-30` exits 2 (input error) rather than
                         rolling over to March 2.
                         Default: today's local civil date (or --timezone if set).
                         Pass `--now -` to suppress the now-line entirely
                         (Unix-`-` sentinel; same convention as `-o -`).
  --from <date>          First day drawn (YYYY-MM-DD, inclusive). The whole
                         roadmap is scheduled first, so dates stay true; then
                         the axis starts at the date, a bar that began earlier
                         is cut off, and anything that ended earlier is left
                         out. With --until it draws a window. Not the
                         roadmap's start: and not --start (MS Project only).
                         svg, png, pdf, pptx and html only. Config: `from`.
                         Pass `--from -` to clear a config value. See
                         "Starting at a date" below.
  --until <date>         Stop a drawn render at a date (YYYY-MM-DD, inclusive:
                         the last day drawn). The whole roadmap is scheduled
                         first, so dates stay true; then the axis ends at the
                         date, a bar that runs past it is cut off, and anything
                         that starts later is left out. svg, png, pdf, pptx and
                         html only. Config: `until`. Pass `--until -` to clear
                         a config value. See "Stopping at a date" below.
  --split <dates>        Cut a pdf or pptx render into pieces in one file:
                         comma-separated dates (YYYY-MM-DD), each the first day
                         of a new piece, inclusive. Each piece starts a new
                         page or slide, at one shared scale; --from and
                         --until bound the whole set. Needs a fixed
                         --page-size, not content. pdf and pptx only.
                         Config: `split`. Pass `--split -` to clear a config
                         value. See "Splitting into pieces" below.
  --page-break <ids>     Start a new page or slide at each listed swimlane
                         (comma-separated ids). Everything else packs as
                         usual. pdf needs --pages auto, and a fixed
                         --page-size, not content. pdf and pptx only.
                         Config: `page-break`. Pass `--page-break -` to clear
                         a config value. See "Starting pages at swimlanes"
                         below.
  --timezone <zone>      Timezone for the clock-based "today" default. Only
                         consulted when --now is omitted; ignored when --now
                         carries an explicit date or embedded ISO offset.
                         Accepted forms:
                           local                        — host zone (default)
                           UTC                          — UTC
                           Z, +00:00                    — zero-offset (= UTC)
                           ±HH, ±HH:MM, ±HHMM          — fixed offset (DST-naive)
                           America/Los_Angeles          — IANA timezone name
                         Ambiguous abbreviations (PST, IST, …) are rejected on
                         most platforms; use IANA names for portable scripts.
  --no-links             Omit link icons from output
  -s, --scale <n>        Raster scale factor (PNG only; default 1)
  --strict               Promote asset / sanitizer warnings to errors
  -w, --width <px>       Maximum canvas width in pixels (default: fit the
                         content). Best-effort: the timeline shrinks to fit,
                         down to 1 px per day; spilled captions can still
                         overflow. See rendering.md § Canvas width.
  --non-working <mode>   How a business calendar's non-working days appear:
                         `hide` (collapse them; the default) or `show` (draw
                         them as shaded bands). Overrides the file's
                         `default roadmap non-working:` key; omit it to let
                         the key apply. An invalid value exits 2 with
                         `nowline: invalid --non-working "x". Expected hide
                         or show.` Mermaid, MS Project, and XLSX output is the
                         same in both views. `--serve` takes it too.
  --background <mode>    The canvas background: `theme` (the default) paints
                         the theme's page color, `none` leaves it out so svg
                         and png come out transparent and pptx writes no slide
                         background, and a deck's own shows through. svg, png
                         and pptx only; with another format `none` exits 2.
                         Config: `background`. `--serve` ignores it: the preview
                         keeps the page color. See "Leaving out the background"
                         below.
  --asset-root <dir>     Directory from which logo / image assets may be loaded
                         (default: the config `asset-root` key, then the
                         input file's directory). A relative flag resolves
                         against the working directory. `--serve` takes it too.
  --include-root <dir>   Read includes only from inside <dir> (see Include
                         policy). `--serve` takes it too.
  --no-includes          Read no includes: every `include` is NL.E0209 (see
                         Include policy). `--serve` takes it too.

Format-specific options (apply to the format -f or -o picks; a page option
with any other format exits 2)
  --page-size <size>     PDF: letter (default), legal, tabloid, ledger,
                         a1-a5, b3-b5, content, or WxH with a unit
                         (8.5x11in, 210x297mm).
                         PowerPoint: widescreen or 16:9 (default,
                         13.333x7.5in), standard or 4:3 (10x7.5in), 16:10,
                         google (10x5.625in), a W:H or decimal ratio at
                         7.5in tall, WxH with a unit, or content. A slide
                         must be 1 to 56 in each way, else exit 2.
                         Config: `pdf: page-size`, `pptx: page-size`.
  --orientation <name>   PDF only: portrait | landscape | auto. Default: auto.
                         With pptx it exits 2: a slide takes its shape from
                         --page-size. Config: `pdf: orientation`.
  --margin <m>           1 to 4 lengths in CSS order (top, right, bottom,
                         left), comma-separated: 0.5in or 1in,0.5in. Units
                         pt, in, mm, cm, px; a bare number is points.
                         PDF default: 0.5in. PowerPoint also takes blank
                         (default; 0.5in), title-and-content or title-only:
                         the body area of PowerPoint's default layouts.
                         Config: `pdf: margin`, `pptx: margin`.
  --pages <n>            PDF only: 1 (default) fits one page; auto splits
                         between swimlanes when text would print below the
                         floor (--min-text-size, default 6 pt / 8 pt).
                         PowerPoint always splits below the floor, so with
                         pptx it exits 2. Config: `pdf: pages`.
  --min-text-size <pt>   The size the smallest regular text (a 10 px label)
                         prints at, in points: 8 or 7.5pt, from 1 to 24.
                         Default: 6 for PDF, 8 for PowerPoint. PDF: with
                         --pages auto only (an error with --pages 1).
                         Config: `pdf: min-text-size`, `pptx: min-text-size`.
  --font-sans <ref>      Sans font for PNG/PDF: TTF/OTF path, or alias
                         (sf, helvetica, dejavu, etc.). Default: the bundled
                         DejaVu pair. See "Font resolution" below.
  --font-mono <ref>      Mono font for PNG/PDF. Same resolution as --font-sans.
  --use-system-fonts     Opt in to the platform font probe: the first static
                         installed font wins (variable fonts skipped), bundled
                         DejaVu if none. Output then varies by machine.
  --headless             Force the bundled DejaVu pair, ignoring system fonts,
                         NOWLINE_FONT_* and the rc font keys. Byte-stable
                         across machines.
  --start <date>         MS Project start date (YYYY-MM-DD; msproj only, not the
                         first day drawn: that is --from).
                         Default: the roadmap's start:, else --now
                         (today). A value that isn't a real calendar date
                         is a usage error (exit 2) for every output format.

Logging (mutually exclusive)
  -v, --verbose          Print extra diagnostics to stderr: the config file
                         used (`nowline: config=<path>` or `=none`, then
                         `nowline: config-shadowed=<path>` for each file found
                         and not used), pipeline timings, font resolution,
                         fallback decisions
  -q, --quiet            Suppress non-error stderr

Standard
  -h, --help             Print help and exit 0
  -V, --version          Print version and exit 0
```

`nowline` with **zero arguments** prints help and exits 0 (matches git, kubectl, gh, cargo, docker). `nowline -f pdf` (has flags, no input) exits 2 with a "missing input file" error.

`-V` (uppercase) is `--version`; lowercase `-v` is `--verbose`. Matches curl / ssh / wget / gpg convention.

### Leaving out the background

`--background none` (config `background`) draws a render without its canvas background, so what sits under it shows through. Everything else keeps its theme colors: lane bands, the timeline panel, bars and text are drawn as they are, and only the full-canvas rectangle in the theme's page color is left out. The default, `theme`, draws it, and the output is byte-identical to a render without the flag.

- **Formats:** svg, png and pptx. An svg has no background rect. A png is transparent where nothing is drawn (RGBA, alpha 0), and `--background none` with `-s` scales it as before. A pptx writes no `p:bg` and no shape named `background` ([`pptx-export.md`](./pptx-export.md) element map), so the slide shows the background of the deck it is imported into. pdf and html carry the page color themselves, so an explicit `--background none` with them, or with xlsx, msproj, mermaid, json or nowline, is exit 2: `nowline: --background none applies to svg, png and pptx, not pdf.` A config file's `background: none` is not read for those formats, so a project can set it and still export pdf. `--background theme` is never an error. `--serve` always draws the theme background, since the browser page needs its color; it reads neither the flag nor the key. `--print-config effective` shows the resolved value and its source, and checks the value (and an explicit `none` against `-f`, when one is given).
- **The value:** `theme` or `none`, in any case. Anything else is exit 2: `nowline: invalid --background "white". Expected theme or none.` (`config background` for a value from the config file.)
- **Every surface:** MCP `export_roadmap` takes `background`, the VS Code extension takes `nowline.export.background`, and the GitHub Action takes a `background` input; the format rule is `@nowline/config`'s (`background-rules.ts`) and each surface words it with its own name for the value.

### Starting at a date

`--from <YYYY-MM-DD>` (config `from`) starts a drawn render at a date, inclusive: the date is the first day drawn and the axis starts where that day starts ([`render-from.md`](./render-from.md)). It is the left half of the cut `--until` makes, and the two together draw a window. The roadmap is scheduled and laid out whole, then what lies wholly before the date is left out and what crosses it is clipped, so every date stays true and the `.nowline` file never changes. With the flag unset, or on or before the roadmap's natural start, the output is byte-identical to a render without it.

The name is not `--start`, because the repo has two starts already: `--from` is the first day *drawn*, `--start` is the MS Project start date (msproj output only), and the roadmap's `start:` is the schedule's day zero, which `--from` never moves. `--help`, the man pages and `--print-config` say "first day drawn" for `--from` and "MS Project start date" for `--start`.

- **Formats:** as `--until`: svg, png, pdf, pptx, html and `--serve` take it, and an explicit `--from` with xlsx, msproj, mermaid, json or nowline is exit 2: `nowline: --from applies to svg, png, pdf, pptx and html, not xlsx.` A config file's `from:` is not read for those formats. `--from -` with one of them is no error, and a malformed explicit flag with one reports the format error first.
- **The value:** a real calendar day. Anything else is exit 2: `nowline: --from must be YYYY-MM-DD, a real calendar date` (a config key reads `nowline: config from must be ...`). `--from -` is "unset" and clears a config value. The key may be quoted or not in YAML.
- **After `--until`:** exit 2, `nowline: --from 2027-07-01 is after --until 2027-06-30`; a value that came from the config file is named `config from` or `config until`. `--from` equal to `--until` draws one day. It is checked where both are known, before layout, and only for a format that draws.
- **After the roadmap's end** (the last day of the axis, after scheduling): exit 2, `nowline: --from 2028-03-01 is after the roadmap's end, 2027-12-31`; a value that came from the config file is named `config from`.
- **After every item's end** (but not after the axis's): the render draws the axis and the lanes, and a notice says so, `--from 2027-11-01 is after every item's end; only the axis and lanes are drawn.` With `--until` too, one notice names both: `--from 2027-05-01 and --until 2027-05-20 leave out every item; only the axis and lanes are drawn.` It is a notice, not a warning, so `--strict` doesn't fail on it.
- **On or before the natural start** (`start:`, else the now-line date, so `--now` moves it): no cut, no message, byte-identical output. `--from` never extends the axis to the left.
- `--width` fits the visible window. `--start` with a drawn format stays ignored; with msproj it applies, and msproj refuses `--from`.

### Stopping at a date

`--until <YYYY-MM-DD>` (config `until`) draws a roadmap up to a date, inclusive: the date is the last day drawn and the axis ends where the next day starts ([`render-cutoff.md`](./render-cutoff.md)). The roadmap is scheduled and laid out whole, then what falls past the date is left out and what crosses it is clipped, so every date stays true and the `.nowline` file never changes. With the flag unset, or on or after the roadmap's natural end, the output is byte-identical to a render without it.

- **Formats:** svg, png, pdf, pptx, html and `--serve` take it. xlsx, msproj, mermaid, json and nowline carry the schedule or the source, not a view, and an explicit `--until` with one is exit 2: `nowline: --until applies to svg, png, pdf, pptx and html, not xlsx.` A config file's `until:` is not read for those formats, so a project can set it and still export xlsx.
- **The value:** a real calendar day. Anything else is exit 2: `nowline: --until must be YYYY-MM-DD, a real calendar date` (a config key reads `nowline: config until must be ...`). `--until -` is "unset" and clears a config value, as `--now -` does for the now-line. The key may be quoted or not in YAML.
- **Before the roadmap's start** (`start:`, else the now-line date, so `--now` moves it): exit 2, `nowline: --until 2026-01-01 is before the roadmap's start, 2026-03-02`; a value that came from the config file is named `config until`. It is checked after scheduling.
- **Before every item** (on or after the start): the render draws the axis and the lanes, and a notice says so, `--until 2026-01-15 is before every item's start; only the axis and lanes are drawn.` It is a notice, not a warning, so `--strict` doesn't fail on it.
- `--width` fits the visible window, so a cut render still uses the width it was given. Paged pdf and pptx read the narrower model as any other.

### Starting pages at swimlanes

`--page-break <id>[,<id>...]` (config `page-break`, a top-level key like `split`, not inside `pdf:` or `pptx:`) starts a new page or slide at each listed swimlane ([`paged-export.md`](./paged-export.md) D6): `--page-break docs,support` puts `docs` and `support` each at the top of a page, and everything else packs as it does without the flag. It is for putting a roadmap into a slide deck one lane group per slide.

- **Formats:** pdf and pptx. An explicit `--page-break` with any other format is exit 2: `nowline: --page-break applies to pdf and pptx, not svg.` A config file's `page-break:` is not read for other formats, so a project can set it and still render svg. `--page-break -` with one of them is no error. `--serve` shows one window and ignores it.
- **The value:** swimlane ids, comma-separated, or a YAML list in the config file. `--page-break -` is "unset" and clears a config value; an empty id (`docs,,support`) is exit 2: `nowline: --page-break must be swimlane ids, comma-separated`. Duplicates are fine, and so is the order.
- **PDF needs `--pages auto`:** a PDF is one page unless it pages, so `--pages 1` (or `pdf: pages: 1`) with a page break is exit 2: `nowline: --page-break needs --pages auto for pdf.` (`config pdf.pages` names a value from the config file). A `--page-break` flag with `pages` unset is the same error; a config file's `page-break:` with `pages` unset is a stored preference, unused. pptx always pages.
- **A page that cannot start new pages:** `--page-size content` is exit 2, `nowline: --page-break needs a fixed page size, not --page-size content.`
- **The ids** are checked once includes have resolved: the top-level swimlanes, and the swimlanes inside an isolated include region. An id that is neither is exit 2, listing the valid ones: `nowline: --page-break names a swimlane the roadmap does not have: "docz"; the swimlane ids are: docs, support` (`config page-break` for a value from the config file). The first swimlane on the roadmap is allowed and changes nothing. The rules and the wording live once, in `@nowline/config`; the kernel checks the ids.

### Splitting into pieces

`--split <date>[,<date>...]` (config `split`) cuts a pdf or pptx render into pieces in one file ([`render-from.md`](./render-from.md) D12). Each date is the first day of a new piece, inclusive, the convention `--from` uses: `--split 2027-05-01,2027-09-01` writes the pieces up to April 30, May 1 to August 31, and September 1 on, which are the renders `--until 2027-04-30`, `--from 2027-05-01 --until 2027-08-31` and `--from 2027-09-01` make separately, each starting a new page or slide at one shared scale (a week is as wide on every page). `--from` and `--until` still bound the whole set.

- **Formats:** pdf and pptx. An explicit `--split` with any other format is exit 2: `nowline: --split applies to pdf and pptx, not svg.` A config file's `split:` is not read for other formats, so a project can set it and still render svg. `--split -` with one of them is no error, and a malformed explicit flag with one reports the format error first. `--serve` shows one window and ignores it.
- **The value:** real calendar days, comma-separated (spaces after the commas are fine). Anything else is exit 2: `nowline: --split must be dates YYYY-MM-DD, comma-separated` (a config key reads `nowline: config split must be ...`). `--split -` is "unset" and clears a config value. The key is a YAML list of dates, or one comma-separated string, quoted or not.
- **Order:** exit 2, `nowline: --split dates must be ascending with no repeats; 2027-05-01 follows 2027-09-01` (`config split dates ...` for a list from the config file).
- **With `--from` and `--until`:** `--from` must be before the first date, `nowline: --from 2027-05-01 must be before the first --split date, 2027-05-01`, and `--until` on or after the last, `nowline: --until 2027-08-31 must be on or after the last --split date, 2027-09-01`, so no piece is empty. A value that came from the config file is named `config from`, `config until` or `config split`. These are checked before layout, and only for pdf and pptx.
- **Inside the axis** (after scheduling): a date on or before the roadmap's start, or after its end, exit 2, `nowline: --split 2028-01-04 is after the roadmap's end, 2027-12-31` (`config split` for a value from the config file).
- **A page that cannot hold several pieces:** `--page-size content` with a split is exit 2, `nowline: --split needs a fixed page size, not --page-size content.` Each value is named by where it came from: `config split` for a split from the config file, `config pdf.page-size` (`config pptx.page-size`) for a page size from the format's block.
- **A piece with no items:** a notice, `--split piece 2027-05-01 to 2027-08-31 has no items; only the axis and lanes are drawn.` It is a notice, not a warning, so `--strict` doesn't fail on it.

`-q` drops every stderr line that is not an error: `warning:` lines (font substitution, renderer asset warnings under `--serve`), the MS Project lossy-feature summary, the `--mcp --port` listening banner, and warning-severity diagnostics from the text report. It never changes the exit code. Errors still print, and so does machine output: the `--diagnostic-format json` document (including `--dry-run --format=json`) prints whole, warnings included, because a script asked for it. `--serve` still prints its URL to stdout. `-q` and `-v` are command-line only; the config file has no logging key (a `quiet` key is ignored like any unknown key), so a project file cannot silence warnings for everyone who runs it.

## Examples

```bash
nowline roadmap.nowline                          # writes ./roadmap.svg in cwd
nowline roadmap.nowline -f pdf                   # writes ./roadmap.pdf in cwd
nowline roadmap.nowline -o roadmap.pdf           # format inferred from extension
nowline roadmap.nowline -o -                     # stdout (Unix `-` convention)
nowline roadmap.json -f svg                      # JSON-AST input
cat foo.nowline | nowline -                      # stdin → ./roadmap.svg
nowline roadmap.nowline -f json -o roadmap.json  # convert (no separate verb)
nowline roadmap.nowline --dry-run                # validate-only; no file written
nowline roadmap.nowline --serve -p 8080          # live preview server
nowline --init                                   # scaffold ./roadmap.nowline
nowline --init my-project                        # scaffold ./my-project.nowline
nowline roadmap.nowline -f pdf -o report         # writes report.pdf (auto-extension)
nowline                                          # no args → prints help, exits 0
```

## Mode Flags

### Default — render

`nowline <input> [options]`. Renders `<input>` to the resolved format and writes to the resolved output path. This is the most common operation.

### `--serve`

Start a local dev server that watches a `.nowline` file and live-reloads the rendered output in the browser. Primarily for editors without a native preview panel (Neovim, Emacs, Sublime, etc.). It re-renders on every change and reads assets through the same asset-root guard as render, which resolves symlinks but checks before it reads: don't serve a directory that untrusted users can write to (see [`architecture.md`](./architecture.md#local-asset-resolution) on asset resolution).

```bash
nowline roadmap.nowline --serve
nowline roadmap.nowline --serve --port 4400 --theme dark
nowline roadmap.nowline --serve -o roadmap.svg     # also writes file on each rebuild
```

Options:

| Flag | Default | Notes |
|------|---------|-------|
| `-p, --port <n>` | `4318` | Port to bind |
| `--host <host>` | `127.0.0.1` | Interface; `0.0.0.0` exposes on the LAN |
| `--open` | off | Open the browser on start |
| `-t, --theme <name>` | `light` | Same names and validation as for render. The page around the chart is dark only for `dark`; `grayscale` uses the light page. |
| `-o, --output <path>` | none | Opt-in: also write the rendered output to this path on every rebuild. `-o -` is rejected for `--serve`. |
| `--non-working <mode>` | file key, else `hide` | `hide` \| `show`; same meaning and validation as for render. |
| `-w, --width <px>` | the config `width`, else fit the content | Same rule as for render: an integer ≥ 320. |
| `--no-links` | off | Drop the link icons from the served SVG, as for render. |
| `--strict` | off | A render warning, such as a missing logo, is shown as an error instead of a chart, as for render. |
| `--now`, `--timezone`, `--from`, `--until`, `--locale`, `--asset-root` | as for render | Same meaning and validation as for render. `--asset-root` defaults to the config `asset-root`. |
| `--include-root <dir>`, `--no-includes` | off | Same meaning and validation as for render (see Include policy). |

`--serve` resolves these options exactly as render does (flag, then the config file, then the built-in default) and stages the roadmap through the same function, so the served SVG is the SVG `nowline <input>` writes for the same flags. A bad value is the same usage error (exit 2) at start-up. Page size, orientation, margin, fonts and `--format` do not apply: `--serve` shows SVG only.

`--serve` rejects `--dry-run`.

### `--init [<name>]`

Scaffold a starter `.nowline` file in the current directory.

```bash
nowline --init                       # writes ./roadmap.nowline
nowline --init my-project            # writes ./my-project.nowline (extension appended)
nowline --init my-project.nowline    # writes ./my-project.nowline (literal)
nowline --init -o ./roadmaps/q1.nowline   # -o overrides path
nowline --init --template teams      # writes ./roadmap.nowline from the teams starter
```

The positional argument is the project *name*, not an input path.

- No extension → append `.nowline`.
- Already `.nowline` → literal.
- Other extension → exit 2 with `nowline: --init only scaffolds .nowline files; got "..."`.
- Missing positional → name `roadmap`.
- `-o` always overrides the default path.
- `--template <name>` picks the starter: `minimal` (the default), `teams`, `product`, or `showcase`, the same files as `examples/<name>.nowline`. Any other name exits 2 with `nowline: unknown --template "..."`, listing the choices.

Existing files at the destination are silently overwritten.

`--init` rejects `--dry-run`.

### `--print-config [effective]` and `--init-config [<path>]`

`--print-config` writes a config file to stdout: a header with the precedence and lookup order, then every key commented out at its default (or an example, for a key with no default value), each after comment lines giving what it does, its values, its default and its flag, in the sections Output, Fonts, PDF and PowerPoint. The `pdf:` and `pptx:` blocks are commented as blocks, so uncommenting the block line and one key gives valid YAML. `--print-config effective` writes the values this command line resolves to instead, every key with a trailing comment naming its source (`# flag --theme`, `# env NOWLINE_FONT_SANS`, `# file`, `# default`), under a header naming the file used and any shadowed files. It runs the checks a render runs (a `.nowlinerc`, removed keys, bad values), so it also tells whether the setup is valid. Any other positional exits 2.

`--init-config [<path>]` writes the `--print-config` defaults file to `<path>` (relative to the working directory), default the user config file (`$XDG_CONFIG_HOME/nowline/config.yaml`, `%APPDATA%\nowline\config.yaml` on Windows), creating its directory, and prints `wrote <absolute path>`. An existing file is never overwritten: exit 3 with `nowline: <path> already exists; not overwriting it.`

Neither checks for a `.nowlinerc`: they are the migration tools. One generator renders both, from the key docs in `@nowline/config` (`CONFIG_KEY_DOCS`); a test fails when an option spec reads a key with no entry there.

### `--dry-run` (`-n`)

Run the full pipeline (parse + validate + layout + format) but skip the write step. Replaces the old `nowline validate` verb. Works with any format — `nowline roadmap.nowline -f pdf --dry-run` exercises the PDF exporter without producing a file.

```bash
nowline roadmap.nowline --dry-run                     # validate .nowline → svg pipeline
nowline roadmap.nowline -f pdf --dry-run              # validate full PDF pipeline (m2c)
nowline roadmap.nowline --dry-run --format=json       # JSON diagnostics on stderr
nowline roadmap.nowline --dry-run --diagnostic-format json
```

Exit 0 on success, 1 on validation error. Warnings never change the exit code. Diagnostics go to stderr; see [Diagnostics](#diagnostics) for `--diagnostic-format`.

`--dry-run` writes nothing to stdout, `-o -` included; diagnostics still go to stderr. A caller that wants to validate and get the AST from one run drops `--dry-run` and writes to stdout instead, which touches no file (see [Stdout](#stdout)):

```bash
nowline - --format=json -o - --diagnostic-format json --no-includes
# exit 0: AST on stdout, JSON diagnostics (warnings) on stderr, if any
# exit 1: stdout empty, JSON diagnostics on stderr
```

### `--mcp [--port <n>]` (m4.8)

Start a local MCP server that exposes the CLI's capabilities as a typed MCP tool surface.

```bash
nowline --mcp                         # stdio server (default; harness spawns and talks stdin/stdout)
nowline --mcp --port 6789             # local Streamable HTTP server (for harnesses that prefer HTTP transport)
```

Default transport is **stdio** — the harness spawns `nowline --mcp` (or `npx @nowline/mcp`) and communicates over stdin/stdout. This is the MCP CLI form. The `--port` flag switches to local Streamable HTTP (the deprecated standalone SSE transport is not offered), for harnesses that prefer an HTTP transport instead of stdio.

The server exposes snake_case tools named by the OSS/hosted contract in [`specs/mcp-tool-names.md`](./mcp-tool-names.md) (`validate_roadmap`, `render_roadmap`, `export_roadmap`, `convert_roadmap`, the file tools `read_roadmap`, `create_roadmap`, `update_roadmap`, `delete_roadmap` and `list_roadmaps`, `share_roadmap`, and the `get_*` / `list_*` discovery tools), three resources (`nowline://reference`, `nowline://examples`, `nowline://conversions`), and three prompts (`create-roadmap`, `fix-diagnostics`, `convert-to-nowline`). Full surface: [`specs/mcp.md`](./mcp.md).

**CLI-design note for review:** `--mcp` is a mode flag on `nowline` (like `--serve` and `--init`) rather than a verb on the separate `@nowline/mcp` package. The separate package (`npx @nowline/mcp`) is the canonical install path for harness configs because it decouples the MCP server's install lifecycle from the CLI binary — a harness using `npx @nowline/mcp` always gets the published npm version, whereas `nowline --mcp` uses whatever binary the user has installed. Either form is valid; `npx @nowline/mcp` is preferred in MCP config examples. See [`specs/mcp.md`](./mcp.md).

`--mcp` takes `--root <dir>` with the same meaning as `npx @nowline/mcp --root`: the one allowed root, and the folder a binary `export_roadmap` saves into by default. Both start through the same `startMcpServer`, so the two forms behave identically. A `--port` that isn't a whole number from 1 to 65535 exits 2.

`--mcp --no-skills` leaves the MCP [Skills extension](./agent-skill.md#skill-over-mcp) off, so the server doesn't serve the `roadmap` skill (same flag as `npx @nowline/mcp --no-skills`). The Nowline plugin's MCP config passes it, because the plugin already ships the skill; `--mcp-install` doesn't write it.

`--mcp --no-local-files` runs the server in [hosted mode](./mcp.md#hosted-mode) (same flag as `npx @nowline/mcp --no-local-files`): it registers no file tools (`read_roadmap`, `create_roadmap`, `update_roadmap`, `delete_roadmap`, `list_roadmaps`), drops `path` and `output` (and `delivery: "file"`) from the tool schemas, returns every export inline, refuses `include` and `logo:` files, serves no Agent Skill, and never asks the client for roots. The hosted Nowline server starts the released CLI this way (with `--port` on loopback); `--mcp-install` doesn't write it, and `--root` has no effect with it.

`--mcp --share-url <url>` sets where share links open (same flag as `npx @nowline/mcp --share-url`): the `share_roadmap` link and the preview strip's Nowline link. The value is a URL template: an absolute `https` URL with `{text}` exactly once, which the server replaces with the encoded roadmap, after the host (a path or a query is fine, and the tool builds nothing else); the default is `https://free.nowline.io/open#text={text}`. A value with no `{text}`, two, or a scheme other than `https` exits 2 at startup, before the server binds, as `nowline: --share-url must contain {text} exactly once (found 0) (got <value>).` or `... must be an absolute https URL once {text} is replaced ...`. It ranks above `NOWLINE_SHARE_URL`, which is checked the same way (`nowline: NOWLINE_SHARE_URL must be ...`) and ranks above the config key `share-url`, the way `NOWLINE_FONT_SANS` ranks above `font-sans`. The config key keeps the render keys' first-file-wins lookup, so a project's `.config/nowline*.yaml` can point its company's links at its own app (and hides a user-level key), and the flag or the variable is how a person overrides it. A hosted deployment passes its own URL so its links open its own Free app; `--mcp-install` doesn't write it.

`--mcp` rejects `--serve`, `--init`, and `--dry-run`.

### `--mcp-install [<client>]` / `--mcp-uninstall [<client>]`

Register the MCP server with an agent harness, so `brew install nowline && nowline --mcp-install` is the whole setup.

```bash
nowline --mcp-install                          # every harness found on this machine
nowline --mcp-install cursor                   # one harness
nowline --mcp-install claude-code --scope project   # .mcp.json in cwd, for the team
nowline --mcp-install -n                       # print what would change; write nothing
nowline --mcp-uninstall                        # remove the entry from the same configs
```

The positional is a client id: `claude-code`, `claude-desktop`, `cursor` (Grok Build), `vscode`, `codex`, `gemini`, `antigravity`, `muse` (Meta Muse Code), `opencode`, `copilot` (GitHub Copilot CLI), `windsurf`, `zed`, `amp`, `goose`, or `all`. Omitted (or `all`), the CLI installs into every harness it detects: its CLI is on PATH or its config directory exists (for Gemini CLI, its `settings.json`, since Antigravity also lives under `~/.gemini`). An unknown id exits 2. The entry is always named `nowline`, so tools surface as `mcp__nowline__*`.

| Option | Values | Default | Meaning |
|---|---|---|---|
| `--scope` | `user`, `project` | `user` | `user` writes the harness's per-user config (every project); `project` writes the config file in the current directory, for committing. Naming a user-only client (`claude-desktop`, `codex`, `muse`, `windsurf`, `goose`) with `--scope project` exits 2; auto-detection skips them with a note. |
| `--server` | `self`, `npx` | `self` | What gets registered. `self` is the installed `nowline` with `--mcp`, so a Homebrew or `.deb` install needs no Node. `npx` is `npx -y @nowline/mcp` (on Windows, `cmd /c npx …`), which tracks npm independently of the CLI but needs Node visible to the harness. |
| `--root <dir>` | path | none | Resolved against cwd and written into the registered command as `--root <abs>`. Without it the server uses the harness's working directory. |
| `-n`, `--dry-run` | | | Print the change (the entry, the file, or the harness command) without writing or running anything. |

**`self` resolution.** The path is absolute, because GUI harnesses (Claude Desktop, Grok Build, VS Code launched from the Dock) don't inherit the shell PATH. For the compiled binary it is the PATH entry whose realpath is the running binary, so Homebrew's `bin/nowline` symlink is registered rather than `Cellar/nowline/<version>/`, and `brew upgrade` carries the server along. If only a Cellar path is known, it is registered with a `warning:`. Running under Node (an npm install or a checkout), the `nowline` shim is a `#!/usr/bin/env node` script a GUI harness may not be able to run, so the absolute Node and the CLI script are registered, with a `warning:` that removing that Node version breaks the entry.

**Per harness.** JSON and JSONC configs are edited in place: comments, key order, indentation, and line endings survive, siblings are untouched, writes are atomic and go through symlinks, and a file that doesn't parse is reported and left alone. Claude Code's user scope and Codex go through the harness's own `claude mcp add` / `codex mcp add`, since `~/.claude.json` is live state and Codex's config is TOML; the CLI first runs the matching `mcp remove` so a re-run replaces a stale entry, with stdin closed and a 30 s timeout. When that binary isn't on PATH, or the config is YAML (Goose) or has no documented path (Amp on Windows), the CLI prints a paste-ready snippet instead.

| Client | User scope | Project scope | Entry |
|---|---|---|---|
| `claude-code` | `claude mcp add --scope user` | `.mcp.json` | `mcpServers.nowline` `{type: "stdio", command, args}` |
| `claude-desktop` | `claude_desktop_config.json` in the OS app-config dir | none | `mcpServers.nowline` |
| `cursor` | `~/.cursor/mcp.json` | `.cursor/mcp.json` | `mcpServers.nowline` |
| `vscode` | `Code/User/mcp.json` in the OS app-config dir | `.vscode/mcp.json` | `servers.nowline` `{type: "stdio", command, args}` |
| `codex` | `codex mcp add`, else a TOML snippet for `$CODEX_HOME/config.toml` | none | `[mcp_servers.nowline]` |
| `gemini` | `~/.gemini/settings.json` | `.gemini/settings.json` | `mcpServers.nowline` |
| `antigravity` | `~/.gemini/config/mcp_config.json` (shared by the Antigravity app, IDE and CLI) | `.agents/mcp_config.json` | `mcpServers.nowline` |
| `muse` | `~/.config/muse/settings.json` | none | `mcp_servers.nowline` `{transport: "stdio", command, args, mode: "optional"}`; a new file gets `schema_version: 1` |
| `opencode` | `$XDG_CONFIG_HOME/opencode/opencode.json[c]` | `opencode.json[c]` | `mcp.nowline` `{type: "local", command: [...], enabled: true}`, or `mcp.servers.nowline` in a v2-layout file |
| `copilot` | `~/.copilot/mcp-config.json` | `.mcp.json` | `mcpServers.nowline` `{type: "local", command, args, tools: ["*"]}` (project: the Claude Code shape) |
| `windsurf` | `~/.codeium/windsurf/mcp_config.json` | none | `mcpServers.nowline` |
| `zed` | `zed/settings.json` in `$XDG_CONFIG_HOME` (Windows: `%APPDATA%\Zed`) | `.zed/settings.json` | `context_servers.nowline` `{command, args, env}` |
| `amp` | `~/.config/amp/settings.json` (Windows: printed `amp mcp add`) | `.amp/settings.json`, then `amp mcp approve nowline` | `"amp.mcpServers".nowline` |
| `goose` | printed YAML for `config.yaml` | none | `extensions.nowline` |

**Output and exit codes.** One line per client on stdout (`created`, `added … to`, `updated … in`, `already installed in`, `removed … from`, `not installed in`, `registered`, or the printed snippet); these are the requested output and print under `-q`. The `self` warnings are `warning:` lines on stderr that `-q` drops. A client that fails (unparseable config, harness CLI exiting non-zero) is reported on stderr and the rest still run; the run then exits 3. No harness found and none named exits 2.

`--mcp-install` and `--mcp-uninstall` are mutually exclusive with each other and with the other mode flags, and accept `--dry-run`. The `.mcpb` bundle remains the Claude Desktop path for users who want its output-folder picker; the CLI doesn't generate one, since a bundle is a snapshot that goes stale on every `brew upgrade`.

### `--version` / `-V` and `--help` / `-h`

Print version or help to stdout and exit 0. Combined with any other flag, the standard flag wins (matches GNU coreutils).

## Behavior Contracts

### Format resolution

Precedence chain (first hit wins):

1. **`-f` / `--format` flag** — explicit always wins.
2. **`-o <path>` extension** — recognized output extension.
3. **The config `format` key** — project-level default.
4. **`svg`** — built-in fallback.

Recognized extension → format map (also the canonical-extension table for auto-add):

| Extension | Format |
|-----------|--------|
| `.svg` | `svg` |
| `.png` | `png` |
| `.pdf` | `pdf` |
| `.html`, `.htm` | `html` |
| `.md`, `.markdown` | `mermaid` |
| `.xlsx` | `xlsx` |
| `.pptx` | `pptx` |
| `.xml` | **not inferred** — ambiguous; `-f msproj` is required |
| any other | falls through to step 3 |

Conflict handling: if `-f` and `-o` extension disagree (e.g. `nowline foo.nowline -f pdf -o foo.png`), `-f` wins and the output file keeps whatever name the user wrote — no auto-rename. `-o -` (stdout) skips step 2 entirely.

### Output extension auto-add

After format is resolved, the output path may be rewritten:

- `-o <path>` ending in **no extension** → append the canonical extension for the resolved format. (`-o report -f pdf` → `report.pdf`.)
- `-o <path>` ending in the canonical extension for the resolved format → use as-is.
- `-o <path>` ending in any **other** extension → use as-is, no auto-rename. (`-o foo.txt -f pdf` writes PDF bytes to `foo.txt`.)
- Default-named output (no `-o`) is unaffected.
- `-o -` (stdout) skips auto-add.

### Default output filename

All default-named outputs land in **cwd**, never next to the input.

| Mode | Default path |
|------|--------------|
| Render with file input | `<cwd>/<input-base>.<format>` |
| Render with stdin | `<cwd>/roadmap.<format>` |
| Init | `<cwd>/<name>.nowline` (default name `roadmap`) |
| Convert (now `-f` + `-o`) | Same cwd rule |

Existing files are silently overwritten — matches POSIX redirection (`> file`), mmdc, d2, prettier, tsc.

The exception is a default render output that resolves to the input file's real path (a symlink, `./x.nowline` and a hard link all count). `nowline x.nowline -f nowline` from the file's own directory would rewrite the input and drop its comments, and `x.json -f json` would do the same to the JSON, so both exit 2 (`ExitCode.InputError`) before anything is written: `nowline: the default output x.nowline is the input file x.nowline; refusing to overwrite it. Pass -o - for stdout or -o <path> to choose where to write.` The check covers every format, not just `-f nowline`. An explicit `-o` naming the input is the user's choice and still writes; stdin has no input file, so `roadmap.<format>` is unaffected; `--dry-run` writes nothing and is not refused.

### Stdout

- `-o -` is the only way to write to stdout (Unix dash convention; matches mmdc, d2, pandoc, ffmpeg). It never creates or writes a file, so a validator that embeds the CLI can use it as a side-effect-free way to get the output.
- A run that fails validation (exit 1) writes nothing to stdout, so a caller can treat non-empty stdout as the output of a valid source.
- Textual formats (svg, html, mermaid, json, .nowline, msproj) always work on stdout.
- Binary formats (png, pdf, xlsx, pptx) on stdout: work if stdout is a pipe; refused with exit 2 if stdout is a TTY (`nowline: binary output (png) to terminal refused; use -o or pipe to a file`). Curl convention.

### Input

- Detected by extension: `.nowline` → DSL, `.json` → AST.
- `--input-format` overrides for unusual filenames or stdin.
- Stdin (`-`) defaults to `.nowline`. It is read from file descriptor 0, so pipes, shell redirects (`nowline - < roadmap.nowline`) and here-docs all work. On an interactive terminal where the synchronous read reports EAGAIN, it falls back to reading the stream until Ctrl-D. Empty stdin is an input error (exit 2, `nowline: no input on stdin`).
- The standard `--` "end of options" marker handles filenames that start with `-`.

### Include policy

By default an `include` resolves against the including file's directory (stdin: the working directory) and may read any `.nowline` file the process can. Two flags restrict that, for a caller that validates source it does not trust, such as a hosted service running `nowline - --dry-run --format=json`. They are mutually exclusive (exit 2).

- `--no-includes`: every `include`, at any position, is error `NL.E0209` ("Includes are not supported in this context") on its path, and nothing is read from disk. A source without includes is unaffected.
- `--include-root <dir>`: every include, at any depth, must be a relative path that resolves, symbolic links followed, to a file inside `<dir>`. An absolute path, a `..` that leaves `<dir>`, or a symbolic link that points out of it is error `NL.E0208` on the `include` line, and the file is not read (a `..` escape is caught before the disk is touched). A stdin input sits in `<dir>`, so its relative includes resolve against `<dir>`, and logo assets default to it too: with a root set, the working directory never affects resolution. A file input is taken at its real path, and its includes must resolve inside `<dir>` as well. Diagnostics in an included file name it relative to `<dir>` (`teams/web.nowline`), so a multi-file caller can point at the right file. A relative `<dir>` resolves against the working directory; one that does not exist or is not a directory is a usage error (exit 2, `nowline: invalid --include-root "x". Expected an existing directory.`).

Both are flags only, with no config key: the policy belongs to whoever runs the CLI, not to the roadmap. A checked-in key would be set by the same author whose includes it restricts, and the hosted caller passes flags anyway. `--format nowline` does not resolve includes, so neither flag affects it.

Whatever the policy, include resolution is bounded on its own, without relying on a caller's timeout: each file is read once per include edge and resolved once, a cycle is caught before the file that closes it is read again (`NL.E0204`), and a chain deeper than 16 includes stops with `NL.E0210`.

### Lengths, page sizes and margins

One length grammar for `--page-size`, `--margin` and their config keys ([`paged-export.md` D5](./paged-export.md#d5-lengths-sizes-and-margins-pr-4-pr-2-keeps-todays-grammar)): a number with a unit `pt`, `in`, `mm`, `cm` or `px` (96 per inch, so 0.75 pt), or, for a margin, a bare number of points. Case-insensitive.

- **PDF `--page-size`:** a preset (`letter`, `legal`, `tabloid`, `ledger`, `a1`-`a5`, `b3`-`b5`), `content`, or `WxH` with a unit (`8.5x11in`, `210mmx297mm`). A ratio or a PowerPoint name is exit 2: `nowline: invalid --page-size "16:9" for pdf. Expected letter (default), legal, tabloid, ledger, a1-a5, b3-b5, content, or WxH with a unit (8.5x11in, 210x297mm).`
- **PowerPoint `--page-size`:** `widescreen` or `16:9` (13 1/3 × 7.5 in, the default), `standard` or `4:3` (10 × 7.5 in), `16:10` (12 × 7.5 in), `google` (10 × 5.625 in), any `W:H` or decimal ratio (`1.43`) at 7.5 in tall, `WxH` with a unit, or `content`. A slide has no orientation: `3:4` and `7.5x10in` are portrait slides. A PDF preset is exit 2: `nowline: invalid --page-size "letter" for pptx. Expected widescreen (16:9), standard (4:3), 16:10, google, a ratio like 3:2, WxH with a unit, or content.` A slide outside 1 to 56 in either way is exit 2 too.
- **Parsing order**, so a new form can't shadow an old one: `content`; the format's names; `W:H`; a bare decimal; then `WxH`. Every value accepted before these forms existed parses to the same size.
- **`--margin`:** 1 to 4 lengths in CSS order (one: every side; two: top and bottom, then the sides; three: top, the sides, bottom; four: top, right, bottom, left), separated by commas (`1in,0.5in`, spaces after a comma allowed) or by spaces when quoted (`--margin "1in 0.5in"`). Sides may mix units, and zero is allowed. PDF's default is `0.5in`.
- **Named margins** (PowerPoint only; with PDF they are exit 2): `blank` (0.5 in on every side, the default), `title-and-content` (the body placeholder of PowerPoint's Title and Content layout: 26.62 % of the height at the top, 6.875 % of the width at each side, 9.93 % at the bottom) and `title-only` (below the Title Only layout's title, down to the footers: 24.65 %, 6.875 %, 7.31 %). They are fractions of the slide, so they fit any size; on a `google` slide they follow Google Slides' own layouts instead. On a `content` slide the fractions size the slide around the roadmap.
- A margin that leaves no room between the sides or between top and bottom is an error naming `--margin`, as before (exit 2 for pptx, exit 3 for PDF).

### Pages

A tall roadmap can go on several PDF pages or PowerPoint slides instead of one page shrunk until its labels can't be read. How the pages are cut (between swimlanes, every page repeating the date axis, one horizontal scale for all of them, a continued lane's label repeated with a dashed outline) is in [`rendering.md` § Paged Export](./rendering.md#paged-export); this section is the flag.

- **PDF:** `--pages 1` (the default) keeps one page, byte for byte as before. `--pages auto` splits when the labels would print below the floor (`--min-text-size`, 6 pt by default) on one page, using the fewest pages that keep them at the floor or more. Config: `pdf: pages`. Any other value is exit 2: `nowline: invalid --pages "2". Expected 1 or auto.`
- **PowerPoint** has no `--pages`: a pptx export always splits when one slide would print its labels below the floor (`--min-text-size`, 8 pt by default). `--pages` with pptx is exit 2: `nowline: --pages applies to pdf only; PowerPoint export always splits when the text would fall below the floor (--min-text-size, default 8 pt).`
- With a format that doesn't page, `--pages` is exit 2 like the other page flags (`nowline: --pages applies to pdf output, not png.`).
- **`--min-text-size <pt>`** sets the floor: the size the smallest regular text (a 10 px label) prints at, in points, as a bare number or `<n>pt` (decimals allowed), from 1 to 24. The defaults are 6 pt for PDF and 8 pt for PowerPoint. A lower value allows smaller text and fewer pages; a higher one gives larger text and more. Config: `pdf: min-text-size` and `pptx: min-text-size`. Any other value is exit 2: `nowline: invalid --min-text-size "x". Expected a size in points from 1 to 24, like 8 or 7.5pt.` (a config key names itself: `invalid config pptx.min-text-size "x"`).
- **`--min-text-size` with PDF** applies only when the PDF splits. On the command line with `--pages` resolving to `1` it is exit 2: `nowline: --min-text-size applies to pdf with --pages auto, and to pptx.` The config key is a stored preference and is simply unused then, with no error. With a format that doesn't page it is exit 2 like the other page flags (`nowline: --min-text-size applies to pdf and pptx output, not png.`).
- Neither format splits on a `content` page, and neither splits when the width, not the height, keeps the labels small; a notice on stderr then names the cause and what to try (`pdf: labels draw at 2.4 pt, below the 6 pt floor, because the roadmap is 2,220 px wide; try a wider --page-size, --orientation landscape, or --width`). A split prints one notice too, with the page count and the `--min-text-size` that keeps one page (`pptx: split into 2 slides to keep labels at 8 pt; --min-text-size 5 keeps one slide`); a split that is also width-limited puts the cause in that same line (`pptx: split into 16 slides; labels draw at 4.0 pt, below the 8 pt floor, because the roadmap is 2,220 px wide; try a wider --page-size, or --width`). With `--split`, one notice counts every page. Notices don't fail `--strict`.

## Diagnostics

Default text format renders biome / oxc-style frames via `@babel/code-frame`:

```
roadmap.nowline:8:30 error: Wave "bild" is not declared. Declared waves: plan, build. Add "wave bild" above the first swimlane that uses it. Did you mean wave:build ("Build")?
  6 | wave build "Build"
  7 | swimlane a "A"
> 8 |   item one "One" duration:1w wave:bild
    |                               ^^^^^^^^^
```

The header is the message as the operator's locale renders it. A message with a suggestion offers it in its own words, so the header adds nothing for it; the JSON `suggestion` field below carries the bare token.

`--diagnostic-format text|json` selects how diagnostics are written to stderr; any other value is a usage error (exit 2). When the flag is not given, `--dry-run` combined with `--format=json` defaults to `json` (so `nowline - --dry-run --format=json` is the machine-readable invocation), and every other run defaults to `text`. An explicit `--diagnostic-format text` overrides that default.

In `text` mode diagnostics print whenever at least one exists, so a warnings-only source prints its warnings to stderr and exits 0; `-q` drops everything but errors from the text report. In `json` mode the CLI writes exactly one document per run to stderr whenever at least one diagnostic exists, warnings included, and nothing for a clean source. The document is pretty-printed, schema version `1`: `{ "$nowlineDiagnostics": "1", "diagnostics": Diagnostic[] }`. The format never changes the exit code, so a warnings-only source exits 0 with the document on stderr. Diagnostic shape:

```ts
type Diagnostic = {
  file: string;
  line: number;        // 1-based
  column: number;      // 1-based
  severity: 'error' | 'warning';
  code: string;
  message: string;
  suggestion?: string;
  span?: { start: { line: number; column: number }; end: { line: number; column: number } };
};
```

`code` is the stable validator code (`NL.E0600`, `NL.W0700`, ...) when the diagnostic has one, `parse-error` or `lex-error` for syntax errors, and a legacy string such as `validation` for validator messages that predate stable codes. `suggestion` is present when the message offers a "did you mean" target, and holds the bare token to put in place of the offending one (`status` for a misspelled property key, `build` for a misspelled `wave:` value), the same in every locale. A coded diagnostic takes it from the arguments its message is built from (`resolveDiagnosticSuggestion` in `@nowline/core`); only an uncoded one falls back to parsing the message.

**Include diagnostics.** Every include error (a missing or unreadable include `NL.E0203`, a cycle `NL.E0204`, a duplicate `NL.E0205` (a warning: the repeat is ignored), an isolate without a roadmap `NL.E0206`, a `start:` mismatch `NL.E0207`, an include the policy refuses `NL.E0208` / `NL.E0209`, a chain too deep `NL.E0210`; Include rules in `specs/dsl.md`) and the wave rules that need the included files (include rule 12 `NL.E0202`, the wave checks on included files, and the cross-file `NL.E0300`; `specs/waves.md` §6.1) are reported by include resolution, not by the validator, and so are an included file's lexer and parser errors (include rule 13 in `specs/dsl.md`). An include error points at the path string on the `include` line of the file that names it. The CLI reports them exactly like validator diagnostics: `file` is the file the diagnostic points into (an included file is named relative to the input's directory as given, e.g. `examples/teams/web.nowline`, or relative to `--include-root` when it is set), `line` is 1-based and the span covers that line, the message is localized like any validator message, and they share the run's one text report or JSON document with the validator's diagnostics. They are checked only when the input itself has no validation errors. An error among them exits 1; a warning (an included file's `NL.E0413` or `NL.E0804`, say) is reported in that file and does not change the exit code. An included file's syntax error is reported exactly as checking that file on its own reports it (same position, message, and `lex-error` / `parse-error` code). No include problem exits 3. `--format nowline` does not resolve includes and reports none of them.

## Exit Codes

| Code | Meaning |
|------|---------|
| 0 | Success |
| 1 | Validation error (parse failure, invalid references, any include error such as a missing include `NL.E0203`, a coded wave-rule include diagnostic such as `NL.E0202`). Warnings alone never produce it, in either diagnostic format. |
| 2 | Usage error (missing input, invalid flags, mutually-exclusive flags, format unavailable in this build, binary output to TTY, file not found, unreadable input, empty stdin, invalid `--diagnostic-format`) |
| 3 | Output error (cannot write to destination, exporter pipeline failure) |

## Piping and Composability

The CLI is designed for Unix composability:

```bash
# Pipe SVG to clipboard (macOS)
nowline roadmap.nowline -o - | pbcopy

# Validate all .nowline files in a directory
find . -name '*.nowline' -exec nowline {} --dry-run \;

# Render to PNG and open
nowline roadmap.nowline -f png -o /tmp/roadmap.png && open /tmp/roadmap.png

# Pipe AST JSON to jq for analysis
nowline roadmap.nowline -f json -o - | jq '.ast.roadmapEntries[]'

# Convert JSON AST back to .nowline text
nowline roadmap.json -f nowline -o roadmap.nowline
```

## Configuration

The CLI reads one optional config file, YAML (JSON content works too). The first found wins, with no merging and no directory walk:

1. `--config <file>`, relative to the working directory. A missing file is exit 2.
2. In the working directory: `.config/nowline/config.yaml`, then `.config/nowline.yaml`. The input file's directory doesn't matter, and no parent directory is searched.
3. In the user config directory: `$XDG_CONFIG_HOME/nowline/config.yaml`, then `$XDG_CONFIG_HOME/nowline.yaml`, with `XDG_CONFIG_HOME` defaulting to `~/.config` on Linux and macOS; on Windows `%APPDATA%\nowline\config.yaml`, then `%APPDATA%\nowline.yaml`.

When both names exist in one directory, `nowline/config.yaml` is used and `warning: <dir>/nowline.yaml is ignored; using <dir>/nowline/config.yaml.` is printed (not under `-q`). Only `.yaml` is read: a `.yml` at a searched name is exit 2, `nowline: <path>.yml: rename it to <path>.yaml; only .yaml is read.` `nowline --print-config` prints a commented file with every key, and `nowline --init-config` writes one to start from.

The old `.nowlinerc` is no longer read. Render, `--serve` and `--print-config effective` look where the old lookup did (the input file's directory and its parents, the working directory's for stdin, and the home directory) and fail with exit 2 when they find one: `nowline: <file> is no longer read. Move its settings to .config/nowline.yaml with kebab-case keys (nowline --print-config shows them all), then delete it.`

A relative path in the file (`asset-root`, and `font-sans` / `font-mono` when they look like a path) resolves against the directory that holds the file's `.config` directory, so `<repo>/.config/nowline.yaml` with `asset-root: assets` means `<repo>/assets` whichever subdirectory `nowline` runs in. A file outside any `.config` directory (`--config ./ci.yaml`, or Windows `%APPDATA%`) resolves against its own directory. A relative flag resolves against the working directory.

Keys are kebab-case and named exactly as their flags. Shared keys sit at the top level; the page options go under the format they apply to, and a block is read only for its own format:

```yaml
format: pdf
theme: dark
width: 1200
asset-root: assets
pdf:
  page-size: a4
  orientation: auto
  margin: 0.5in
  pages: auto
pptx:
  page-size: 16:9
  margin: title-only
```

Each recognized key is the default for one flag, resolved flag > config file > built-in default:

| Key | Flag | Notes |
|---|---|---|
| `format` | `-f, --format` | Step 3 of the format-resolution chain: used when neither `-f` nor a recognized `-o` extension is present. |
| `theme` | `-t, --theme` | Same names and `greyscale` alias as the flag. Also read by `--serve`. |
| `width` | `-w, --width` | Integer ≥ 320. Best-effort maximum canvas width, passed to `LayoutOptions.width` (see [`rendering.md` § Canvas width](./rendering.md#canvas-width)). Also read by `--serve`. |
| `locale` | `--locale` | Ranks below the locale environment variables (see below). Also read by `--serve`. |
| `asset-root` | `--asset-root` | A directory path. A relative value resolves against the config root (above). Must be a string: any other type is a usage error. Also read by `--serve` and the VS Code preview. |
| `font-sans` / `font-mono` | `--font-sans` / `--font-mono` | Rank below `NOWLINE_FONT_SANS` / `NOWLINE_FONT_MONO` (see [Font resolution](#font-resolution)), not just below the flag. |
| `headless` | `--headless` | Boolean; either source turns it on. |
| `use-system-fonts` | `--use-system-fonts` | Boolean; either source turns it on. |
| `background` | `--background` | `theme` (the default) or `none`, for svg, png and pptx only (see [Leaving out the background](#leaving-out-the-background)); not read for the other formats. |
| `share-url` | `--share-url` | `--mcp` only (and read by `npx @nowline/mcp`): the URL template share links open, `{text}` once and absolute `https` (default `https://free.nowline.io/open#text={text}`). Ranks below the flag and `NOWLINE_SHARE_URL`, and, like the render keys, the first config file found wins; the hosted mode (`--no-local-files`) reads no config file. Not read by a render. `--print-config effective` shows it (`# env NOWLINE_SHARE_URL` when the variable wins) and checks the value that wins (`nowline: config share-url must be an absolute https URL once {text} is replaced.`). |
| `pdf: page-size` | `--page-size` | PDF output only. |
| `pdf: orientation` | `--orientation` | PDF output only. |
| `pdf: margin` | `--margin` | PDF output only. 1 to 4 lengths (see [Lengths, page sizes and margins](#lengths-page-sizes-and-margins)); a bare number (YAML/JSON number or string) is points. |
| `pdf: pages` | `--pages` | PDF output only. `1` (the default; YAML's number or the string) or `auto` (see [Pages](#pages)). |
| `pdf: min-text-size` | `--min-text-size` | PDF output only, and only with `--pages auto`. Points as a number or `7.5pt`, 1 to 24; the default is 6 (see [Pages](#pages)). |
| `pptx: page-size` | `--page-size` | PowerPoint output only. The slide forms below, not the PDF presets. |
| `pptx: margin` | `--margin` | PowerPoint output only. 1 to 4 lengths, or `blank`, `title-and-content`, `title-only`. |
| `pptx: min-text-size` | `--min-text-size` | PowerPoint output only. Points as a number or `7.5pt`, 1 to 24; the default is 8 (see [Pages](#pages)). |

An invalid value is a usage error (exit 2) that names the key, for example `nowline: invalid config theme "sepia". Expected light, dark, or grayscale.` or `nowline: invalid config pptx.page-size "letter" for pptx. Expected ...`, rather than a flag the user never passed. A valid flag still wins over an invalid key. A page block's values are checked only when that format is exported. Unknown top-level keys are ignored. A config file that cannot be parsed (malformed YAML or JSON, or a top level that is not a mapping) is the same usage error, naming the file and the reason; no config file at all is not an error.

Removed and misplaced keys are usage errors (exit 2), one line each, naming the file:

- The camelCase keys of earlier releases: `nowline: <file>: renamed keys: defaultFormat is now format; pdfPageSize is now pdf: page-size. Run nowline --print-config to see every key.` lists every one found, in file order. The full map: `defaultFormat` → `format`, `pdfPageSize` → `pdf: page-size`, `pdfOrientation` → `pdf: orientation`, `pdfMargin` → `pdf: margin`, `fontSans` → `font-sans`, `fontMono` → `font-mono`, `headlessFonts` → `headless`, `useSystemFonts` → `use-system-fonts`, `assetRoot` → `asset-root`.
- A page key at the top level: `nowline: <file>: page-size goes under pdf: or pptx:.`
- An unknown key in a block: `nowline: <file>: unknown key pptx: orientation. Keys under pptx: are page-size, margin, min-text-size.`

The environment inputs are locale (see below) and the font variables in [Font resolution](#font-resolution). Nowline honors `LC_ALL` / `LC_MESSAGES` / `LANG` because every Unix tool author's `man` page reader, terminal, and OS already does. Other environment variables are not supported in m2: keep it simple.

### Font resolution

PNG and PDF export pick a sans and a mono font, each role on its own. The first source that is set wins:

1. `--font-sans` / `--font-mono` (the VS Code `nowline.export.fonts.*` settings rank here too).
2. An explicit headless request: `--headless`, `NOWLINE_HEADLESS=1` (or `true`), the rc `headless`, or MCP's `headless: true`. It forces the bundled DejaVu pair and ignores steps 3 and 4, so a canonical export is byte-stable whatever the operator's environment holds ([`export-determinism.md`](./export-determinism.md)).
3. `NOWLINE_FONT_SANS` / `NOWLINE_FONT_MONO`: a TTF/OTF path or alias, as for the flag.
4. The rc `font-sans` / `font-mono`.
5. With `--use-system-fonts` (or the rc `use-system-fonts`), the platform probe: the first static installed font, variable fonts skipped. Otherwise, and when the probe finds nothing, the bundled DejaVu pair.

So the order is flag, then environment, then rc, with an explicit headless request outranking the environment and the rc, but not a font flag. `CI=true` (or `1`) with stdout not a terminal is a weaker signal: it skips the platform probe, as headless does, but it never overrides a font that `NOWLINE_FONT_*` or the rc names, so a CI job that sets `NOWLINE_FONT_SANS` on purpose keeps it. A relative font path resolves against the working directory, including one from an rc key (unlike `asset-root`, which resolves against the rc file). A variable font named at steps 1, 3 or 4 cannot be rasterized and is replaced by the bundled pair with a warning (an error under `--strict`). A font that cannot be loaded (a path that does not exist, a value that is neither a path nor a known alias, an alias with no file on this platform) is a usage error (exit 2) in one line that names where the value came from, for example `nowline: invalid config font-sans: font path does not exist: ./missing.ttf (resolved to /work/missing.ttf)`, with `--font-sans`, `NOWLINE_FONT_SANS` or `config font-sans` as the source. The same order applies to the VS Code export, in process or through the CLI, and to MCP, which always asks for headless.

## Localization

Nowline localizes axis tick labels, the now-pill text, the quarter prefix, validator messages, and the man page. DSL keywords stay English/ASCII.

Two independent locale chains, one per surface:

- **Content chain** (the rendered SVG / PDF / etc.): file's `nowline v1 locale:` directive → `--locale` → `LC_ALL` / `LC_MESSAGES` / `LANG` → the config `locale` → `en-US`. The file always wins for the artifact so a French roadmap stays French regardless of the operator's shell — same idea as HTML's `lang` and AsciiDoc's `:lang:`.
- **Operator chain** (terminal output: validator diagnostics, `--help`, errors, verbose logs): `--locale` → `LC_ALL` / `LC_MESSAGES` / `LANG` → the config `locale` → `en-US`. The file's directive never enters this chain — operator-facing text follows the operator's environment.

Bundles follow the CLDR locale tree (`root → fr → {fr-CA, fr-FR}`); the loader strips trailing subtags and retries, so any future `fr-BE` resolves through `fr` for free. See [`specs/localization.md`](./localization.md) for the resolution matrix, bundle layout, fallback chain, error-code policy, and translation strategy.

## Distribution Pipeline

1. **npm publish:** `@nowline/cli` published to npm. Users can `npx @nowline/cli roadmap.nowline` without global install.
2. **GitHub Releases:** `bun compile` binaries attached to each GitHub Release tag. Windows `.exe` binaries (x64, arm64) are the primary Windows distribution — direct download, no package manager needed.
3. **Homebrew:** Custom tap (`lolay/tap`) with a formula that downloads the macOS or Linux binary. Also works in WSL.
4. **apt:** `.deb` packages published to a PPA or GitHub Releases.

A single `nowline` binary per platform bundles every export format — see [`specs/cli-distribution.md`](./cli-distribution.md) for the rationale (post-measurement reversal of the original m2c § 11 tiny/full split).

## Binary Size Budget

Ceilings are **per target**, asserted in CI by [`packages/cli/scripts/compile.mjs`](../packages/cli/scripts/compile.mjs). The bun standalone runtime varies by ~25 MB across platforms — with bun 1.4.5 darwin-arm64 ships ~85 MB, linux-x64 is ~102 MB, and windows-x64 is ~110 MB — so a single global ceiling would either let macOS regressions slide or fail every Linux/Windows build. Each target gets ~6 MB headroom over its CI measurement.

| Target          | Measured | Ceiling |
| --------------- | -------- | ------- |
| `darwin-arm64`  | ~94 MB   | 100 MB  |
| `darwin-x64`    | ~102 MB  | 108 MB  |
| `linux-x64`     | ~113 MB  | 119 MB  |
| `linux-arm64`   | ~113 MB  | 119 MB  |
| `windows-x64`   | ~119 MB  | 125 MB  |
| `windows-arm64` | ~104 MB  | 110 MB  |

Measured with bun 1.4.5 (CI for Linux, cross-compiled for the rest), after whitespace minification and the compressed MCP preview page took 2.8 MB off every target. See [`specs/cli-distribution.md`](./cli-distribution.md) "Size budget" for how the ceilings got here, and [`specs/bun-trim.md`](./bun-trim.md) for the next drop.

Comparable runtimes: Deno (~40 MB), Bun standalone (~85 to ~110 MB since 1.4.4) — acceptable for a developer tool installed once. See [`specs/cli-distribution.md`](./cli-distribution.md) for the measurement breakdown that ruled out a tiered split. The npm package is much smaller since it relies on the user's own Node.js / Bun runtime.
