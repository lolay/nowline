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
  nowline --print-config [effective] [options]
  nowline --init-config [<path>]
  nowline --version
  nowline --help

INPUT
  <input>                 Path to .nowline or .json, or '-' for stdin.
                          Required for render, --serve, and --dry-run.

I/O OPTIONS
  -f, --format <fmt>      Output format: svg, png, pdf, html, mermaid, xlsx,
                          pptx, msproj, json, nowline. Default: inferred from -o
                          extension, else the config 'format' key, else svg.
  -o, --output <path>     Output file path. Use '-' for stdout (Unix dash).
                          Default: <cwd>/<input-base>.<format>.
                          Existing files are silently overwritten.
      --input-format <f>  Force input format: nowline | json. Default: by
                          extension; stdin defaults to nowline.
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
      --from <date>       First day drawn (YYYY-MM-DD, inclusive): the axis
                          starts there, a bar that began earlier is cut off,
                          and anything that ended earlier is left out. The
                          whole roadmap is scheduled first, so dates stay true.
                          With --until it makes a window. Not the roadmap's
                          start: and not --start (MS Project only). svg, png,
                          pdf, pptx and html only; any other format is an
                          error. Config: from. Use --from - to clear it.
      --until <date>      Stop a drawn render at a date (YYYY-MM-DD, inclusive):
                          the axis ends there, a bar that runs past it is cut
                          off, and anything that starts later is left out. The
                          whole roadmap is scheduled first, so dates stay true.
                          svg, png, pdf, pptx and html only; any other format
                          is an error. Config: until. Use --until - to clear it.
      --split <dates>     Cut a pdf or pptx render into pieces in one file:
                          comma-separated dates (YYYY-MM-DD), each the first
                          day of a new piece, so --split 2027-05-01,2027-09-01
                          makes the pieces up to April 30, May 1 to August 31,
                          and September 1 on. Each piece starts a new page or
                          slide, at one scale. --from and --until bound the
                          whole set. Needs a fixed --page-size, not content.
                          pdf and pptx only; any other format is an error.
                          Config: split. Use --split - to clear it.
      --page-break <ids>  Start a new page or slide at each listed swimlane
                          (comma-separated ids), so --page-break docs,support
                          puts docs and support each at the top of a page.
                          Everything else packs as usual; the first lane on the
                          roadmap is allowed and changes nothing. A lane inside
                          an isolated include counts by its own id. pdf needs
                          --pages auto, and a fixed --page-size, not content.
                          pdf and pptx only; any other format is an error.
                          Config: page-break. Use --page-break - to clear it.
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
      --background <theme|none>
                          The canvas background: theme (the default) paints the
                          theme's page color, none leaves it out so svg and png
                          come out transparent and pptx writes no slide
                          background, and a deck's own shows through. svg, png
                          and pptx only; none with another format is an error.
                          Config: background.
      --asset-root <dir>  Root for logo / image assets (default: the
                          config 'asset-root' key, then the input dir).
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
      --page-size <size>  PDF: letter (default), legal, tabloid, ledger,
                          a1-a5, b3-b5, content, or WxH with a unit
                          (8.5x11in, 210x297mm).
                          PowerPoint: widescreen or 16:9 (default,
                          13.333x7.5in), standard or 4:3 (10x7.5in), 16:10,
                          google (10x5.625in), a W:H or decimal ratio at
                          7.5in tall, WxH with a unit, or content. A slide
                          must be 1 to 56 in each way.
                          Config: pdf: page-size, pptx: page-size.
      --orientation <o>   PDF only: portrait | landscape | auto (default).
                          An error with pptx, whose slide shape comes from
                          --page-size. Config: pdf: orientation.
      --margin <m>        1 to 4 lengths in CSS order (top, right, bottom,
                          left), comma-separated: 0.5in or 1in,0.5in. Units
                          pt, in, mm, cm, px; a bare number is points.
                          PDF default: 0.5in. PowerPoint also takes blank
                          (default; 0.5in), title-and-content or title-only:
                          the body area of PowerPoint's default layouts.
                          Config: pdf: margin, pptx: margin.
      --pages <n>         PDF only: 1 (default) fits one page; auto splits
                          between swimlanes when text would print below the
                          floor (--min-text-size, default 6 pt / 8 pt).
                          PowerPoint always splits below the floor.
                          Config: pdf: pages.
      --min-text-size <pt>
                          The size the smallest regular text (a 10 px label)
                          prints at, in points: 8 or 7.5pt, from 1 to 24.
                          Default: 6 for PDF, 8 for PowerPoint. PDF: with
                          --pages auto only (an error with --pages 1).
                          Config: pdf: min-text-size, pptx: min-text-size.
                          A page flag with any other format is an error.
      --start <date>      MS Project start date (YYYY-MM-DD; msproj output
                          only, not the first day drawn: that is --from).
                          Default: the roadmap's start:, else --now.

FONT OPTIONS (png, pdf)
                          Raster/PDF export is bundled-first: by default it
                          renders with the bundled DejaVu pair on every OS, so
                          output is identical cross-platform and matches the
                          live preview.
      --font-sans <ref>   Override the sans font: a .ttf/.otf/.ttc path or a
                          known alias. A variable font is not rasterizable and
                          is replaced by bundled DejaVu (error under --strict).
                          Order: this flag, NOWLINE_FONT_SANS, config font-sans.
      --font-mono <ref>   Override the mono font (path or alias; same rules,
                          NOWLINE_FONT_MONO, config font-mono).
      --use-system-fonts  Opt in to the platform font probe; the first static
                          installed font wins (variable fonts skipped), bundled
                          if none. Output then varies by machine.
      --headless          Force the bundled DejaVu pair, ignoring system fonts,
                          --use-system-fonts, NOWLINE_FONT_* and the config fonts.
                          Also NOWLINE_HEADLESS=1. CI without a TTY only skips
                          the system probe; a font set by env or config is kept.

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
      --share-url <url>   --mcp: where share links open, an https URL template
                          with {text} once for the encoded roadmap. Order:
                          this flag, NOWLINE_SHARE_URL, config share-url.
                          Default https://free.nowline.io/open#text={text}.
      --scope <s>         --mcp-install target: user (default, every
                          project) or project (config files in cwd).
      --server <s>        What --mcp-install registers: self (default, this
                          nowline binary; needs no Node) or npx
                          (npx -y @nowline/mcp, tracks npm).

LOGGING (mutually exclusive)
  -v, --verbose           Extra diagnostics on stderr: the config file used
                          (nowline: config=<path>, or =none), timings, font
                          resolution, fallbacks.
  -q, --quiet             Suppress non-error stderr.

STANDARD
  -h, --help              Print this help and exit 0.
  -V, --version           Print version and exit 0.

CONFIGURATION
  Settings come from flags, then one config file, then built-in defaults.
  The file is --config <file>, else ./.config/nowline/config.yaml or
  ./.config/nowline.yaml, else the same names under $XDG_CONFIG_HOME
  (~/.config; %APPDATA% on Windows). Keys are kebab-case, named as their
  flags; page keys go under pdf: and pptx:. nowline --print-config lists
  every key; nowline --init-config writes that list to start from.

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
