# @nowline/cli

The `nowline` command-line tool parses, validates, and renders `.nowline` roadmap files.

**License:** Apache 2.0
**Part of:** [`lolay/nowline`](https://github.com/lolay/nowline) monorepo

## Install

A single `nowline` binary ships every export format (SVG, PNG, PDF, HTML,
Markdown+Mermaid, XLSX, PowerPoint, MS Project XML) plus AST round-trip
(`json` ↔ `nowline`). Approximate size: ~95 to ~120 MB by
platform (the bun runtime is ~85 to ~110 MB of that — see
[`specs/cli-distribution.md`](../../specs/cli-distribution.md) for why
we don't ship a smaller "tiny" tier).

```bash
# macOS / Linux / WSL — Homebrew
brew install lolay/tap/nowline

# Debian / Ubuntu — download .deb from GitHub Releases
curl -L -o nowline.deb \
  https://github.com/lolay/nowline/releases/latest/download/nowline_amd64.deb
sudo dpkg -i nowline.deb

# Windows — direct .exe download from GitHub Releases
#   nowline-windows-x64.exe
#   (unsigned; see SmartScreen walkthrough below)

# npm (any platform)
npm install -g @nowline/cli
# or one-shot: npx @nowline/cli roadmap.nowline -o -
```

After any of the package-manager installs above, `man nowline` shows the
CLI manual (flags + a `LANGUAGE` cheatsheet) and `man 5 nowline` shows
the full `.nowline` DSL reference. The Homebrew formula's
`resource "manpage"` / `resource "manpage5"`, the `.deb`'s
`/usr/share/man/man1/nowline.1.gz` / `/usr/share/man/man5/nowline.5.gz`,
and npm's `"man"` field (which lists both files) all install the same
hand-authored mdoc sources from [`man/nowline.1`](./man/nowline.1) and
[`man/nowline.5`](./man/nowline.5). For direct binary downloads from
GitHub Releases, both man pages ship as separate `nowline.1` and
`nowline.5` assets alongside the platform binaries.

## Usage

`nowline` is **verbless**: rendering is the default. Other modes are flags on the same command:

```bash
nowline <input> [options]              # render (default)
nowline <input> --serve [-p <port>]    # live HTTP preview
nowline --init [<name>]                # scaffold a starter file
nowline <input> --dry-run              # validate-only (no write)
nowline --mcp                          # MCP stdio server for AI agents
nowline --mcp-install [<client>]       # register that server with your agents
nowline --help                         # print help
nowline --version                      # print version
nowline                                # no args → print help
```

### Examples

```bash
nowline roadmap.nowline                          # writes ./roadmap.svg in cwd
nowline roadmap.nowline -f png                   # writes ./roadmap.png
nowline roadmap.nowline -f pdf                   # writes ./roadmap.pdf
nowline roadmap.nowline -f html                  # writes ./roadmap.html
nowline roadmap.nowline -f mermaid               # writes ./roadmap.md
nowline roadmap.nowline -f xlsx                  # writes ./roadmap.xlsx
nowline roadmap.nowline -f pptx                  # writes ./roadmap.pptx (one slide of editable shapes)
nowline roadmap.nowline -f msproj                # writes ./roadmap.xml
nowline roadmap.nowline -o roadmap.pdf           # format inferred from extension
nowline roadmap.nowline -o -                     # SVG → stdout (Unix dash)
nowline roadmap.json -f svg                      # JSON-AST input
cat foo.nowline | nowline -                      # stdin → ./roadmap.svg
nowline roadmap.nowline -f json -o roadmap.json  # convert text → JSON
nowline roadmap.nowline --dry-run                # validate-only; nothing written
nowline roadmap.nowline --serve -p 8080          # live preview on :8080
nowline --init                                   # ./roadmap.nowline
nowline --init my-project                        # ./my-project.nowline
nowline roadmap.nowline -f pdf -o report         # auto-extension → report.pdf
nowline roadmap.nowline -f pdf --page-size a4 --orientation landscape --margin 0.5in
nowline roadmap.nowline -f pdf --pages auto      # tall roadmap → several readable pages
nowline roadmap.nowline -f png --scale 3         # 3x raster
nowline roadmap.nowline --headless               # bundled DejaVu fonts (deterministic)
```

## Flags

### I/O

| Flag                       | Default                                | Notes                                          |
|----------------------------|----------------------------------------|------------------------------------------------|
| `-f, --format <fmt>`       | inferred                               | `svg`, `png`, `pdf`, `html`, `mermaid`, `xlsx`, `pptx`, `msproj`, `json`, `nowline`. |
| `-o, --output <path>`      | `<cwd>/<input-base>.<format>`           | `-` for stdout. Existing files silently overwritten. |
| `--input-format <fmt>`     | by extension; stdin → `nowline`        | `nowline` or `json`.                            |

### Mode flags (mutually exclusive)

| Flag                | Description                                                       |
|---------------------|-------------------------------------------------------------------|
| `--serve`           | Live HTTP preview. Opt-in `-o <path>` writes on each rebuild.     |
| `--init [<name>]`   | Scaffold a starter `.nowline` in cwd. Auto-appends `.nowline`.    |
| `-n, --dry-run`     | Run pipeline; skip the write. Replaces the old `validate` verb.   |
| `--mcp`             | MCP stdio server (`--port <n>` for local HTTP), same as `npx @nowline/mcp`. |
| `--mcp-install [<client>]` | Register the MCP server with an agent; omit the client for every agent found. `-n` previews. |
| `--mcp-uninstall [<client>]` | Remove it again.                                       |

### Render options

| Flag                  | Default      | Notes                                       |
|-----------------------|--------------|---------------------------------------------|
| `-t, --theme <name>`  | `light`      | `light` \| `dark` \| `grayscale`.            |
| `--now YYYY-MM-DD`    | today (local) | Override the now-line anchor date. Use `--now -` to suppress it. Without `--now`, today is the local civil date, or the date in `--timezone` when set. |
| `--from YYYY-MM-DD`    | roadmap start | First day drawn: start a drawn render (svg, png, pdf, pptx, html) at a date, inclusive. The axis starts there, a bar that began earlier is cut off, and items that ended earlier are left out. Dates stay true: the whole roadmap is scheduled first. With `--until` it draws a window. Not the roadmap's `start:` and not `--start` (the MS Project start date). Config: `from`. `--from -` clears a config value. Any other format is exit 2. Also accepted by `--serve`. |
| `--until YYYY-MM-DD`   | whole roadmap | Stop a drawn render (svg, png, pdf, pptx, html) at a date, inclusive: the axis ends there, a bar that runs past it is cut off, and later items are left out. Dates stay true: the whole roadmap is scheduled first. Config: `until`. `--until -` clears a config value. Any other format is exit 2. Also accepted by `--serve`. |
| `--split <dates>`      | one piece    | Cut a pdf or pptx render into pieces in one file: comma-separated `YYYY-MM-DD` dates, each the first day of a new piece. Each piece starts a new page or slide at one shared scale; `--from` and `--until` bound the whole set. Needs a fixed `--page-size`, not `content`. Config: `split` (a YAML list, or one comma-separated string). `--split -` clears a config value. Any other format is exit 2. |
| `--page-break <ids>`    | none         | Start a new page or slide at each listed swimlane: comma-separated ids, so `--page-break docs,support` puts each of those lanes at the top of a page, and everything else packs as usual. A swimlane inside an isolated include counts by its own id; the first lane on the roadmap is allowed and changes nothing. A pdf needs `--pages auto`, and a fixed `--page-size`, not `content`. An id the roadmap does not have is exit 2 and lists the swimlane ids. Config: `page-break` (a YAML list, or one comma-separated string). `--page-break -` clears a config value. Any other format is exit 2. |
| `--no-links`          | (off)        | Omit link icons from items.                 |
| `-s, --scale <n>`     | `1`          | Raster scale (PNG only).                    |
| `--strict`            | (off)        | Promote asset / sanitizer warnings to errors. |
| `-w, --width <px>`    | fit content  | Maximum canvas width. The timeline shrinks to fit (down to 1 px/day); spilled captions can still overflow. |
| `--non-working <mode>` | (file key, else `hide`) | `hide` \| `show`. How a business calendar's non-working days appear: collapsed, or drawn as shaded bands. Overrides the file's `default roadmap non-working:` key; omit it to let the key apply. Also accepted by `--serve`. |
| `--background <mode>` | `theme` | `theme` \| `none`. The canvas background: `theme` paints the theme's page color, `none` leaves it out so svg and png come out transparent and a pptx slide writes no background of its own, and the deck's own shows through. `none` with any other format is exit 2; a config `background: none` is not read for them. Config: `background`. Not used by `--serve`. |
| `--asset-root <dir>`  | config `asset-root`, else input dir | Root for `logo:` / image refs. |
| `--include-root <dir>` | (off)       | Read includes only from inside `<dir>`: an absolute path, a `..` or a symlink that leaves it is `NL.E0208`, and nothing outside is read. Stdin includes resolve against `<dir>`, never the cwd; included files are named relative to it. Flag only. |
| `--no-includes`       | (off)        | Read no includes: every `include` is `NL.E0209` ("includes are not supported in this context"). For validating untrusted source. Flag only; exclusive with `--include-root`. |

### Format-specific options

Each applies only to the formats listed; with any other format it is a usage error (exit 2).

| Flag                       | Default      | Applies to | Notes |
|----------------------------|--------------|------------|-------|
| `--page-size <size>`       | `letter` (pdf), `widescreen` (pptx) | pdf, pptx | PDF: a preset (`letter`, `legal`, `tabloid`, `ledger`, `a1`–`a5`, `b3`–`b5`), `content` for auto-fit, or `WxH` with a unit (`8.5x11in`, `210x297mm`). PowerPoint: `widescreen` or `16:9`, `standard` or `4:3`, `16:10`, `google`, any `W:H` or decimal ratio at 7.5 in tall, `WxH` with a unit, or `content`; a slide must be 1 to 56 in each way. |
| `--orientation <name>`     | `auto`       | pdf        | `portrait` \| `landscape` \| `auto`. An error with pptx, whose slide shape comes from `--page-size`. |
| `--margin <m>`             | `0.5in` (pdf), `blank` (pptx) | pdf, pptx  | 1 to 4 lengths in CSS order, comma-separated (`0.5in`, `1in,0.5in`); units `pt`, `in`, `mm`, `cm`, `px`, and a bare number is points. PowerPoint also takes `blank`, `title-and-content` or `title-only`, the body area of its default layouts. |
| `--pages <n>`              | `1`          | pdf        | `1` fits one page; `auto` splits a tall roadmap between swimlanes when its text would print below the floor (`--min-text-size`, default 6 pt / 8 pt), repeating the date axis on every page ([Paged Export](../../specs/rendering.md#paged-export)). An error with pptx, which always splits when a slide's text would fall below the floor. |
| `--min-text-size <pt>`     | `6` (pdf), `8` (pptx) | pdf, pptx | The size the smallest regular text (a 10 px label) prints at, in points: `8` or `7.5pt`, from 1 to 24. A lower value allows smaller text and fewer pages or slides. With PDF it applies only with `--pages auto` and is an error with `--pages 1`. |
| `--font-sans <path\|alias>` | platform-resolved | png, pdf | TTF/OTF path, or alias `sf`, `helvetica`, `dejavu`, etc. |
| `--font-mono <path\|alias>` | platform-resolved | png, pdf | TTF/OTF path or alias for monospace. |
| `--headless`               | (off)        | png, pdf   | Skip platform font probe; use bundled DejaVu pair. Byte-stable across machines. |
| `--start YYYY-MM-DD`       | `start:`, else today | msproj    | Project start date. Defaults to the roadmap's `start:`, else the `--now` date. |

### Serve options

| Flag                 | Default     |
|----------------------|-------------|
| `-p, --port <n>`     | `4318`      |
| `--host <host>`      | `127.0.0.1` |
| `--open`             | (off)       |
| `-w, --width <px>`   | config `width`, else fit content |
| `--no-links`         | (off)       |
| `--strict`           | (off)       |

### MCP options

`nowline --mcp-install` edits each agent's own config: `claude-code`, `claude-desktop`, `cursor` (Grok Build), `vscode`, `codex`, `gemini`, `antigravity`, `muse` (Meta Muse Code), `opencode`, `copilot` (GitHub Copilot CLI), `windsurf`, `zed`, `amp`, `goose`. Re-running is safe, and comments in JSON configs survive. Details: [`specs/cli.md` § `--mcp-install`](../../specs/cli.md).

| Flag                 | Default | Meaning |
|----------------------|---------|---------|
| `--root <dir>`       | cwd     | Folder the MCP file tools may use; with `--mcp-install`, written into the registered command. |
| `--no-skills`        | off     | `--mcp` only: don't serve the `roadmap` Agent Skill through MCP. The Nowline plugin passes it; `--mcp-install` doesn't write it. |
| `--no-local-files`   | off     | `--mcp` only: run without local file access, as the hosted server does. No file tools, no `path` or `output`, every export inline, no Agent Skill. |
| `--share-url <url>` | `https://free.nowline.io/open#text={text}` | `--mcp` only: where share links open, an https URL template with `{text}` once for the encoded roadmap. Ranks above `NOWLINE_SHARE_URL` and the config key `share-url`. A hosted deployment passes its own. |
| `--scope <s>`        | `user`  | `user` (every project) or `project` (config files in cwd, for committing). |
| `--server <s>`       | `self`  | `self` registers this `nowline` binary, so a Homebrew install needs no Node; `npx` registers `npx -y @nowline/mcp`. |

### Logging (mutually exclusive)

| Flag             | Description                          |
|------------------|--------------------------------------|
| `-v, --verbose`  | Extra diagnostics on stderr.         |
| `-q, --quiet`    | Suppress non-error stderr.           |

### Standard

| Flag             | Description                          |
|------------------|--------------------------------------|
| `-h, --help`     | Print help, exit 0.                  |
| `-V, --version`  | Print version, exit 0.               |

## Behavior contracts

### Format resolution (precedence chain)

1. **`-f / --format` flag** — explicit always wins.
2. **`-o <path>` extension** — recognized: `.svg`, `.png`, `.pdf`, `.html`/`.htm`, `.md`/`.markdown` (mermaid), `.xlsx`, `.pptx`, `.json`, `.nowline`. `.xml` is **ambiguous** and requires `-f msproj`.
3. **The config `format` key** — project default.
4. **`svg`** — built-in fallback.

If `-f` and `-o` extension disagree, `-f` wins and the output filename is preserved as written (no auto-rename).

### Output extension auto-add

- `-o report -f pdf` → `report.pdf` (no extension → append canonical).
- `-o report.pdf -f pdf` → `report.pdf` (matching → leave alone).
- `-o foo.txt -f pdf` → `foo.txt` (mismatched → leave alone, write PDF bytes there).
- `-o -` (stdout) is never rewritten.

### Default output paths

All default-named outputs land in **cwd**:

- File input: `<cwd>/<input-base>.<format>`.
- Stdin input: `<cwd>/roadmap.<format>`.
- `--init` (no `-o`): `<cwd>/<name>.nowline` (default name `roadmap`).

Existing files are silently overwritten — no `--force` flag, matching POSIX redirection and peer tools (mmdc, d2, prettier, tsc).

### Stdout

- `-o -` is the only way to write to stdout (Unix dash convention).
- Binary formats (png, pdf, xlsx, pptx) on a TTY are refused with exit 2 (`nowline: binary output (png) to terminal refused; use -o or pipe to a file`). Pipes / redirects are fine.

### Mode dispatch

Mutual exclusivity rules (all exit 2 with a message):

- `--serve` + `--init`.
- `--dry-run` + `--serve` (serve doesn't write by default).
- `--dry-run` + `--init` (init *is* the write).
- `-v / --verbose` + `-q / --quiet`.

`nowline` (no args) prints help and exits 0 (matches git, kubectl, gh, cargo, docker).

### Exit codes

| Code | Meaning |
|------|---------|
| 0    | Success |
| 1    | Validation error (including any include error, e.g. a missing include `NL.E0203`, and a wave rule across included files, e.g. `NL.E0202`) |
| 2    | Usage error (missing input, bad flags, unsupported format, file not found, empty stdin, invalid `--diagnostic-format`, binary→TTY refusal) |
| 3    | Output error (cannot write to destination, exporter failure, page too small for margin) |

## Configuration: `.config/nowline.yaml`

`nowline` reads one config file, first found wins: `--config <file>`; then `.config/nowline/config.yaml` or `.config/nowline.yaml` in the working directory (not the input file's directory, and no parent is searched); then the same two names in the user config directory (`$XDG_CONFIG_HOME`, default `~/.config`; `%APPDATA%` on Windows). `nowline --print-config` prints every key with what it does, and `nowline --init-config [<path>]` writes that file to start from (default the user file). Keys are kebab-case and named as their flags; the page options go under the format they apply to (`pdf:` or `pptx:`). Each key is the default for its flag: a flag on the command line wins, then the key, then the built-in default. An invalid value is a usage error that names the key. A relative path in the file resolves against the directory holding its `.config` directory, so it means the same thing from any subdirectory. `--serve` reads `theme`, `width`, `locale` and `asset-root`. Environment variables are not consulted, except the locale variables, which rank above the `locale` key, and the font variables (`NOWLINE_FONT_SANS`, `NOWLINE_FONT_MONO`, `NOWLINE_HEADLESS`), which rank between the flags and the font keys. `-v` prints `nowline: config=<path>` (or `=none`).

```yaml
# .config/nowline.yaml
theme: dark
format: svg                # -f, --format
width: 1200
font-sans: sf              # --font-sans  (alias or path)
font-mono: sf-mono         # --font-mono
headless: false            # --headless
use-system-fonts: false    # --use-system-fonts
asset-root: assets         # --asset-root (relative to the project root)

pdf:                       # read only for PDF output
  page-size: a4            # --page-size
  orientation: landscape   # --orientation
  margin: 0.5in            # --margin
  pages: auto              # --pages (1 or auto)
  min-text-size: 6         # --min-text-size (points)
pptx:                      # read only for PowerPoint output
  page-size: 16:9          # --page-size
  margin: title-only       # --margin
  min-text-size: 8         # --min-text-size (points)
```

```json
{
  "theme": "dark",
  "format": "svg",
  "width": 1200,
  "font-sans": "sf",
  "asset-root": "assets",
  "pdf": { "page-size": "a4", "orientation": "landscape", "margin": "0.5in", "pages": "auto" },
  "pptx": { "page-size": "16:9", "margin": "title-only" }
}
```

Unknown top-level keys are ignored. The old `.nowlinerc` is no longer read: finding one beside or above the input, or in the home directory, is a usage error that points here. The camelCase keys of earlier releases (`defaultFormat`, `pdfPageSize`, `pdfOrientation`, `pdfMargin`, `fontSans`, `fontMono`, `headlessFonts`, `useSystemFonts`, `assetRoot`) are errors that name their replacement, as are a page key at the top level and an unknown key under `pdf:` or `pptx:`.

## Validation (`--dry-run`)

```bash
nowline roadmap.nowline --dry-run
nowline roadmap.nowline -n                       # short alias
nowline roadmap.nowline -n --diagnostic-format json
nowline - -n --format=json < roadmap.nowline     # json is the default here
```

Each diagnostic is rendered in a biome/oxc-style frame via `@babel/code-frame`:

```
roadmap.nowline:7:37 error: Unknown reference 'auth-refactro' in after — did you mean 'auth-refactor'?
  5 |   item auth-refactor "Auth refactor" size:l
  6 |   parallel after:auth-refactor
> 7 |     group audit-track "Audit Track" after:auth-refactro
    |                                     ^^^^^^^^^^^^^^^^^^^
  8 |       item audit-log "Audit log v2" size:xl before:code-freeze
```

`--diagnostic-format text|json` picks the stderr format; any other value is exit 2. With `--dry-run --format=json` it defaults to `json`, otherwise `text`; an explicit `--diagnostic-format text` wins. JSON mode writes one document per run to stderr whenever any diagnostic exists, warnings included (a clean source prints nothing), using the stable schema, version `1`:

```json
{ "$nowlineDiagnostics": "1", "diagnostics": [ /* Diagnostic[] */ ] }
```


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

Exit 0 if no errors; exit 1 if any errors. Warnings never change the exit code, in either format, so a warnings-only source exits 0 (with the report on stderr: the JSON document in `json` mode, the text frames in `text` mode; `-q` drops the text-mode warnings).

## JSON AST round-trip

`-f json` emits the JSON AST; `-f nowline` re-prints canonical `.nowline`:

```bash
nowline roadmap.nowline -f json -o roadmap.json   # text → JSON
nowline roadmap.json -f nowline -o roadmap.nowline # JSON → text (canonical)
```

The JSON form is a **versioned, published contract** (`$nowlineSchema: "1"`) intended for MCP (m7) and editor (m5) round-trips:

```ts
type NowlineDocument = {
  $nowlineSchema: "1";
  file: { uri: string; source: string };
  ast: NowlineFileNode;
};
```

Every node carries `$type`, `$position`, and the properties defined by the corresponding `@nowline/core` AST interface. Container back-references (`$container`, `$containerProperty`, `$containerIndex`) are omitted — parent-child relationship is captured by document structure.

### Canonical `.nowline` printer rules

- **Indent:** 2 spaces.
- **Positional order on declaration lines:** `id` → `title` → keyed properties.
- **Keyed-property order:** `date, length, on, duration, status, owner, after, before, remaining, labels, style, hide, link, (any remaining keys, alphabetical)`.
- **List shape:** single-element lists render as bare (`labels:enterprise`); multi-element lists use bracket form (`labels:[enterprise, security]`).
- **`description` sub-directive:** rendered on its own line indented one level under its host.
- **Comments:** not preserved across round-trips. Documented limitation; a follow-up grammar ticket will add trivia support.

Round-trip property: for every file in `examples/`, `text → json → text` and `json → text → json` are idempotent modulo comment loss. Enforced by the test suite.

## `--serve`

Live-reload preview. Opens a minimal HTML shell at `http://<host>:<port>/` that fetches `/svg` and subscribes to `/events` (SSE). On file changes, the server re-parses, re-validates, re-lays-out, and re-renders; clients refresh automatically. Validation errors appear as an overlay on top of the most recent successful render.

```bash
nowline roadmap.nowline --serve
nowline roadmap.nowline --serve -p 4400 -t dark --open
nowline roadmap.nowline --serve -o latest.svg     # rewrites latest.svg on each rebuild
```

`--serve` is intended for local authoring only. It is not a production preview service. `-o -` (stdout) is rejected.

## `--init`

Create a starter `.nowline` file in the current directory. Three templates (`minimal`, `teams`, `product`) correspond to the three files in `examples/` and are embedded into the CLI at build time — binaries are self-contained.

- Positional argument is the **project name**, not a file path.
- `.nowline` is auto-appended if missing.
- Other extensions (`.txt`, `.json`) are rejected with exit 2.
- Existing files are silently overwritten.

```bash
nowline --init                    # ./roadmap.nowline (default name)
nowline --init my-project         # ./my-project.nowline (auto-append)
nowline --init my-plan.nowline    # ./my-plan.nowline (literal)
nowline --init --template product # use the product template
```

## Arg parser choice

`@nowline/cli` parses arguments with Node's native [`util.parseArgs`](https://nodejs.org/api/util.html#utilparseargsconfig). Reasons:

- Zero runtime dependency.
- Native short/long flag support, kebab-case option names, mixed-position positionals, and the `--` end-of-options sentinel.
- Verbless dispatch is straightforward — modes are just boolean flags resolved after parsing.

Supporting libraries:

- [`@babel/code-frame`](https://babeljs.io/docs/babel-code-frame) — biome/oxc-style source excerpts with caret/tilde underlines for `--dry-run` text output.
- [`js-yaml`](https://github.com/nodeca/js-yaml), through `@nowline/config` — config file YAML parsing (JSON also supported).

## Distribution

A single `nowline` binary ships per platform, bundling every
`@nowline/export-*` package. Compiled with `Bun.build({ compile })` (`scripts/bun-compile.mjs`); the
CLI's format dispatch uses dynamic `import()` of each per-format package
so the heavy exporter deps stay off cold paths and the binary stays
straightforward to slim down later if a profile change ever justifies
re-introducing a tier (see
[`specs/cli-distribution.md`](../../specs/cli-distribution.md)).

Six platform binaries ship per release (macOS arm64/x64, Linux
x64/arm64, Windows x64/arm64), attached to every GitHub Release. Size
budgets are per target (Bun's standalone runtime varies by ~25 MB across
platforms): macOS-arm64 ~94 MB, macOS-x64 ~102 MB, Linux ~113 MB, Windows
~104–119 MB. CI asserts on disk for every target via
[`packages/cli/scripts/compile.mjs`](./scripts/compile.mjs). See
[`specs/cli-distribution.md`](../../specs/cli-distribution.md#size-budget)
for the full ceiling table.

### Windows SmartScreen walkthrough

The shipped `.exe` binaries are **unsigned**. Windows may show a SmartScreen warning ("Windows protected your PC"). To run the downloaded binary:

1. Right-click the `.exe` → **Properties**.
2. Check **Unblock** at the bottom of the **General** tab → **OK**.
3. Run the binary from a terminal (`cmd` or PowerShell).

Corporate endpoints may block unsigned binaries entirely. In that case, `npm install -g @nowline/cli` (which runs on Node/Bun) is an alternative.

### Verify a download

Each GitHub Release carries a `SHA256SUMS` asset and a build-provenance attestation for every binary and `.deb`:

```bash
sha256sum -c SHA256SUMS --ignore-missing
gh attestation verify nowline-linux-x64 --repo lolay/nowline
```

For the npm install, `npm audit signatures` checks the provenance npm records. Details and what each check proves: [`specs/cli-distribution.md` § Verify a download](../../specs/cli-distribution.md#verify-a-download).
