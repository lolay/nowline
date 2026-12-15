import { fullVersionString } from '../version.js';

// Use the dev-aware string here too: a contributor running `pnpm dev`
// against a feature branch should see e.g. `0.1.0+abc1234.dirty` in
// `--help` so it's obvious which build they're looking at.
const HELP_TEXT = `nowline ${fullVersionString()} — render, validate, and serve .nowline roadmaps.

USAGE
  nowline <input> [options]
  nowline --serve <input> [options]
  nowline --init [--template <name>] [<name>]
  nowline --mcp-install [<client>] [options]
  nowline --version
  nowline --help

INPUT
  <input>                 Path to .nowline or .json, or '-' for stdin.
                          Required for render, --serve, and --dry-run.

I/O OPTIONS
  -f, --format <fmt>      Output format: svg, png, pdf, html, mermaid, xlsx,
                          pptx, msproj, json, nowline. Default: inferred from -o
                          extension, else .nowlinerc 'format', else svg.
  -o, --output <path>     Output file path. Use '-' for stdout (Unix dash).
                          Default: <cwd>/<input-base>.<format>.
                          Existing files are silently overwritten.
      --input-format <f>  Force input format: nowline | json. Default: by
                          extension; stdin defaults to nowline.

MODE FLAGS (mutually exclusive)
      --serve             Live HTTP preview server. -o opt-in writes the
                          rendered output to disk on each rebuild.
      --init [<name>]     Scaffold a starter .nowline file in cwd. Positional
                          becomes project name; .nowline appended if missing.
      --template <name>   Starter for --init: minimal (default), teams,
                          product, or showcase.
      --mcp               Start a Model Context Protocol (MCP) stdio server
                          exposing validate, render, export, and file tools.
                          Shares the same @nowline/mcp server code as
                          \`npx @nowline/mcp\`.
      --mcp-install [<client>]
                          Register the MCP server with an agent: claude-code,
                          claude-desktop, cursor, vscode, codex, gemini,
                          antigravity, muse, opencode, copilot, windsurf, zed,
                          amp, goose, or all. Omitted: every agent found on this machine.
                          Re-running is safe; -n previews the change.
      --mcp-uninstall [<client>]
                          Remove the server from the same configs.
  -n, --dry-run           Run the full pipeline (parse + validate + layout +
                          format) but skip the write step. Subsumes the old
                          'validate' verb. Exit 0 on success, 1 on errors.
      --diagnostic-format <f>
                          Diagnostics on stderr: text | json. json prints one
                          { "$nowlineDiagnostics": "1", ... } document per run
                          (warnings included). Default: json with --dry-run
                          --format=json, else text.

RENDER OPTIONS
  -t, --theme <name>      light | dark | grayscale (greyscale alias)
      --now <date>        Date for the now-line. Default: today (local civil date).
                          Accepts YYYY-MM-DD (floating date, zone-independent) or a
                          full ISO 8601 instant: YYYY-MM-DDTHH:MM:SSZ or with a
                          ±HH:MM offset. A bare date or ISO date without an offset is
                          treated as floating (written date part used, --timezone
                          ignored). An embedded Z or ±offset overrides --timezone.
                          Use --now - to suppress the now-line entirely.
      --timezone <zone>   Timezone for the clock-based "today" default.
                          Only consulted when --now is omitted; ignored when --now
                          carries an explicit date or embedded ISO offset.
                          Accepted forms:
                            local          — host/viewer zone (default)
                            UTC            — UTC
                            Z, +00:00      — zero-offset shorthand (= UTC)
                            ±HH, ±HH:MM, ±HHMM  — fixed offset (DST-naive)
                            America/Los_Angeles   — IANA timezone name
                          Ambiguous abbreviations (PST, IST, CET) are rejected.
      --no-links          Omit link icons from rendered items.
  -s, --scale <n>         Raster scale factor (PNG only; default 1).
      --strict            Promote asset / sanitizer warnings to errors.
  -w, --width <px>        Maximum canvas width in pixels. Default: fit the
                          content. A wider roadmap shrinks its timeline to
                          fit; long captions can still overflow it.
      --non-working <hide|show>
                          How a business calendar's non-working days appear:
                          hide collapses them (the default), show draws them
                          as shaded bands. Overrides the file's
                          'default roadmap non-working:' key; omit it to let
                          the key apply. Mermaid, MS Project, and XLSX output
                          is the same in both views.
      --asset-root <dir>  Root for logo / image assets (default: the
                          .nowlinerc asset-root key, then the input dir).
      --include-root <dir>
                          Read includes only from inside <dir>. An absolute
                          path, a '..' or a symlink that leaves it is error
                          NL.E0208. Stdin includes resolve against <dir>,
                          never the cwd; included files are named relative
                          to it.
      --no-includes       Read no includes: every include is error NL.E0209.
                          For validating untrusted source.
      --locale <bcp47>    BCP-47 locale (e.g. fr, fr-CA) for CLI message
                          output (validator diagnostics, --help, errors).
                          Used as a fallback for the rendered drawing only
                          when the file does not declare its own
                          'nowline v1 locale:' directive — the file always
                          wins for content. Falls back to LC_ALL /
                          LC_MESSAGES / LANG, then en-US.

FORMAT OPTIONS (apply to the format -f or -o picks; exit 2 if invalid)
      --page-size <size>  PDF page and PowerPoint slide size: letter (PDF
                          default), legal, tabloid, ledger, a1-a5, b3-b5,
                          content, or WxHunit (e.g. 8.5x11in, 210x297mm).
                          PowerPoint default: 13.333x7.5in; a slide must be
                          1 to 56 in each way. .nowlinerc: pdf: page-size,
                          pptx: page-size.
      --orientation <o>   PDF only: portrait | landscape | auto (default).
                          An error with pptx, whose slide shape comes from
                          --page-size. .nowlinerc: pdf: orientation.
      --margin <length>   PDF and PowerPoint page margin: points, or in /
                          mm / cm. Default: 36pt. .nowlinerc: pdf: margin,
                          pptx: margin.
                          A page flag with any other format is an error.
      --start <date>      MS Project start date (YYYY-MM-DD). Default: the
                          roadmap's start:, else --now.

FONT OPTIONS (png, pdf)
                          Raster/PDF export is bundled-first: by default it
                          renders with the bundled DejaVu pair on every OS, so
                          output is identical cross-platform and matches the
                          live preview.
      --font-sans <ref>   Override the sans font: a .ttf/.otf/.ttc path or a
                          known alias. A variable font is not rasterizable and
                          is replaced by bundled DejaVu (error under --strict).
                          Order: this flag, NOWLINE_FONT_SANS, rc font-sans.
      --font-mono <ref>   Override the mono font (path or alias; same rules,
                          NOWLINE_FONT_MONO, rc font-mono).
      --use-system-fonts  Opt in to the platform font probe; the first static
                          installed font wins (variable fonts skipped), bundled
                          if none. Output then varies by machine.
      --headless          Force the bundled DejaVu pair, ignoring system fonts,
                          --use-system-fonts, NOWLINE_FONT_* and the rc fonts.
                          Also NOWLINE_HEADLESS=1. CI without a TTY only skips
                          the system probe; a font set by env or rc is kept.

SERVE OPTIONS
  -p, --port <n>          Port (default: 4318).
      --host <host>       Bind address (default: 127.0.0.1).
      --open              Open the browser on start.

MCP OPTIONS
      --root <dir>        Allowed-root directory for file tools (default: cwd).
                          File paths are resolved and restricted to this root.
                          With --mcp-install, written into the registered
                          command.
      --no-skills         Don't serve the roadmap Agent Skill through MCP. The
                          Nowline plugin passes this; it has its own copy.
      --no-local-files    Hosted mode: no file tools, no path or output
                          arguments, every export returned inline, no Agent
                          Skill.
      --scope <s>         --mcp-install target: user (default, every
                          project) or project (config files in cwd).
      --server <s>        What --mcp-install registers: self (default, this
                          nowline binary; needs no Node) or npx
                          (npx -y @nowline/mcp, tracks npm).

LOGGING (mutually exclusive)
  -v, --verbose           Print extra diagnostics to stderr.
  -q, --quiet             Suppress non-error stderr.

STANDARD
  -h, --help              Print this help and exit 0.
  -V, --version           Print version and exit 0.

EXAMPLES
  nowline roadmap.nowline                   # writes ./roadmap.svg
  nowline roadmap.nowline -f pdf            # writes ./roadmap.pdf
  nowline roadmap.nowline -o roadmap.pdf    # format inferred from extension
  nowline roadmap.nowline -o -              # SVG to stdout
  cat foo.nowline | nowline -               # stdin → ./roadmap.svg
  nowline roadmap.nowline -f json -o -      # JSON AST to stdout
  nowline roadmap.nowline --dry-run         # validate-only
  nowline roadmap.nowline --serve -p 8080   # live preview
  nowline --init my-project                 # scaffold ./my-project.nowline
  nowline --init --template teams           # scaffold the teams starter
  nowline --mcp                             # start MCP stdio server
  nowline --mcp --root ./roadmaps           # MCP server with custom root
  nowline --mcp-install                     # register with every agent found
  nowline --mcp-install cursor --scope project -n   # preview .cursor/mcp.json

EXIT CODES
  0  Success
  1  Validation error
  2  Usage error (missing input, bad flags, format unavailable)
  3  Output error (cannot write to destination)
`;

export function renderHelp(): string {
    return HELP_TEXT;
}

export function renderVersion(): string {
    return `${fullVersionString()}\n`;
}
