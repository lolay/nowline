# Nowline for VS Code

[Nowline](https://github.com/lolay/nowline) is a small, text-first DSL for **roadmaps and timelines**. This extension adds first-class authoring support to VS Code (and Cursor) for `.nowline` files:

- **Syntax highlighting** via TextMate grammar
- **Language server** with go-to-definition, find-references, rename, hover, completion, and document outline
- **Live preview** of the rendered SVG, side-by-side or in the same tab
- **Snippets** for common patterns (swimlane, item, parallel, group, milestone, anchor, footnote)
- **File icon** for `.nowline` documents
- **Export…** to PDF, PNG, SVG, HTML, Mermaid, XLSX, or MS Project XML by shelling out to the bundled `nowline` CLI
- **New Roadmap…** scaffolds a `.nowline` file from the same templates the CLI's `--init` writes
- **Config file baseline** — the preview and exports honor the Nowline config file (`.config/nowline.yaml` in the workspace folder, else your user config file), as the CLI does; VS Code settings take precedence

For pixel-strict PNG / PDF / XLSX output you still need the `nowline` CLI installed; the in-webview *Save / Copy PNG* buttons use the browser canvas (~95% font fidelity). The Export… command bridges the gap without bundling native dependencies into the `.vsix`.

## Quick start

1. Install the extension from the marketplace (or `code --install-extension dist/nowline-vscode.vsix` for a local build).
2. Open any `.nowline` file. The language server starts automatically.
3. Open the preview (any of the four entry points listed below).
4. Try `Ctrl/Cmd + Click` on an ID inside `after:`, `before:`, `requires:`, `owner:`, `team:`, `on:`, or `at:` to jump to its declaration.
5. Press `Ctrl/Cmd + Space` after `status:` to see built-in and custom status options.
6. Right-click an ID and choose **Rename Symbol** to rename a declaration and every reference at once.

## Live preview

Four ways to open it on a `.nowline` file:

- **Editor title bar** — the preview icon (top-right of the editor) opens a preview to the side.
- **Editor right-click** — *Open Preview* / *Open Preview to the Side*.
- **Editor tab right-click** — same two entries; lets you open the preview without giving the editor focus.
- **Explorer right-click** — same two entries; opens both the source and a side preview from the file tree.

Keybindings (mirroring VS Code's markdown preview):

| Action | Mac | Windows / Linux |
| --- | --- | --- |
| Open preview (same tab) | `Cmd+Shift+V` | `Ctrl+Shift+V` |
| Open preview to the side | `Cmd+K V` | `Ctrl+K V` |

### Zoom & pan

- **Toolbar** (top-right of the preview) — zoom −/+, zoom %, *Fit Width* (`↔`), *Fit Page* (`⛶`), *Save ▾*, *Copy ▾*. Fades after 2 s of inactivity; reappears on mouse move.
- **`Cmd/Ctrl + scroll wheel`** zooms centered on the cursor. Trackpad pinch fires the same path on macOS.
- **Spacebar + drag** pans (useful for trackpad-only setups).
- **Touch screen:** pinch with two fingers to zoom and pan; one finger pans.
- **Keyboard presets** (while the diagram has focus, as it does on open; click it to return): `1` Fit Page, `2` 100%, `3` Fit Width, `0` Fit Page (alias). Matches Figma.
- The current zoom and scroll position survive a re-render so live editing doesn't snap back to the top-left.

### Save & Copy

- **Save SVG…** writes the SVG already in the webview — no re-render. Defaults to `<sourceBasename>.svg` next to the source file.
- **Save PNG…** rasterizes the SVG via the webview's `<canvas>` at devicePixelRatio scale, then writes the PNG.
- **Copy SVG** copies the SVG markup to the clipboard (text).
- **Copy PNG** writes a PNG to the clipboard via `ClipboardItem`. If the clipboard API rejects PNGs in your environment, the extension writes the bytes to a temporary file and surfaces a notification with a *Reveal* action.

> **PNG fidelity caveat.** The preview's PNG export goes through Chromium's
> canvas rasterizer rather than `@resvg/resvg-js`, so fonts and embedded raster
> icons can differ slightly from `nowline --format png`. Acceptable for
> WYSIWYG editor use; for pixel-strict output run the CLI.

### Minimap

The minimap (bottom-right corner) clones the rendered SVG at small scale and tracks the main viewport with a draggable rectangle. Click or tap anywhere in the minimap to recenter the main view, or drag the viewport rect to pan continuously. The minimap **auto-hides** when the entire diagram fits inside the panel — there's no signal value when nothing is off-screen. The default visibility comes from `nowline.preview.showMinimap`.

### Maximize / fullscreen

Use the built-in VS Code shortcuts when you want more space:

- **Maximize the preview pane** — `Cmd+K Cmd+M` (`workbench.action.maximizeEditorHideSidebar`).
- **Zen Mode** — `Cmd+K Z`.
- **OS-level fullscreen** — `Ctrl+Cmd+F` (macOS) or `F11` (Windows / Linux).

### View toolbar overrides (per-panel, not persisted)

The preview's *View ▾* dropdown adds four per-session toggles that override the resolved settings without writing them back:

- **Theme** — `Auto` / `Light` / `Dark` / `Grayscale` (overrides `nowline.preview.theme` for screenshots).
- **Now-line** — `Today` / `Hide` (mirrors `--now` / `--now -`).
- **Non-working days** — `File` / `Hide` / `Show` (mirrors `--non-working`). `File` follows the roadmap's own `default roadmap non-working:` key, so it also overrides a `hide` or `show` value of `nowline.preview.nonWorking`. The saved and exported SVG, PNG and PDF match what the preview shows.
- **Show links** — toggles the link icon tile (mirrors `--no-links`).

Locale, strict, width, and asset-root stay settings-only — they aren't things you flip while skimming a roadmap.

## Export…

`Nowline: Export…` (palette, editor title bar, editor right-click, tab right-click, Explorer right-click) shells out to the bundled `nowline` CLI to produce PDF, pixel-strict PNG, SVG, HTML, Markdown+Mermaid, XLSX, or MS Project XML. The flow:

1. Pick the format from a quickPick (it opens on the `format` of your config file, when it has one).
2. Choose a destination via the standard save dialog.
3. The extension spawns `nowline <source> -f <fmt> -o <path>` with the `nowline.export.*` settings you set (the CLI, run in the workspace folder, reads the rest from the config file itself), streaming stderr to the *Nowline Export* output channel.

If the `nowline` binary isn't on `PATH`, set `nowline.export.cliPath` (supports `${workspaceFolder}` substitution).

## New Roadmap…

`Nowline: New Roadmap…` prompts for a name, target folder, and template (`minimal`, `teams`, or `product`), then asks the CLI to write the same starter file that `nowline --init` produces.

## Configuration & precedence

Render-affecting and export-affecting options are resolved through one chain (highest wins):

1. **Toolbar / session override** (active preview only).
2. **VS Code settings** (`nowline.preview.*`, `nowline.export.*`, `nowline.ignoreConfigFile`).
3. **Config file** — the first of `.config/nowline/config.yaml` and `.config/nowline.yaml` in the workspace folder that holds the source file, else the same two names in your user config directory (`$XDG_CONFIG_HOME` or `~/.config`; `%APPDATA%` on Windows). A file outside any workspace folder reads only the user file. Keys are kebab-case and named as the CLI's flags (`nowline --print-config` lists them). A relative `asset-root` or font path resolves against the folder holding `.config`. Skip with `nowline.ignoreConfigFile: true`.
4. **DSL directive** in the source file (e.g. `nowline v1 locale:fr-CA`).
5. **Built-in defaults** — match the CLI defaults.

The preview byte-matches `nowline render` for the same source under the same chain.

A `.nowlinerc` is no longer read. When one is found above the source file (or in your home directory), or the config file has a `.yml` name, doesn't parse, or uses a removed key, the extension shows the CLI's message in a warning with an **Open** action, once per session, and renders from settings and defaults until it is fixed. `nowline.ignoreRcFile` is now `nowline.ignoreConfigFile`; the old setting still applies until you rename it, and the extension warns once that it should be renamed.

### Locale

Locale uses two chains, mirroring the CLI:

- **Operator chain** (validator-table messages): `nowline.preview.locale` > config file `locale` > `vscode.env.language` > `en-US`.
- **Content chain** (rendered axis labels, now-pill): the file's `nowline v1 locale:` directive wins outright.

`vscode.env.language` plays the role the CLI's `LC_*` / `LANG` env vars play. Leaving `nowline.preview.locale` empty makes a French-installed Cursor render French previews and French diagnostics with no configuration; setting it to `en-US` overrides that.

## Settings

### Preview

| Setting | Default | CLI flag | Description |
| --- | --- | --- | --- |
| `nowline.trace.server` | `off` | — | Trace LSP traffic (`off` / `messages` / `verbose`) — useful when filing issues. |
| `nowline.ignoreConfigFile` | `false` | — | Skip the config file lookup entirely. Replaces `nowline.ignoreRcFile`. |
| `nowline.preview.refreshOn` | `keystroke` | — | When to re-render. `keystroke` = render on every change (debounced); `save` = render only on `Cmd/Ctrl+S`. |
| `nowline.preview.debounceMs` | `200` | — | Debounce window for keystroke renders, in milliseconds. |
| `nowline.preview.theme` | `auto` | `--theme` | Render palette: `auto` follows the active VS Code color theme; force `light`, `dark`, or `grayscale` to override. |
| `nowline.preview.defaultFit` | `fitPage` | — | Initial fit mode: `fitPage`, `fitWidth`, or `actual` (1:1). |
| `nowline.preview.showMinimap` | `true` | — | Show the bottom-right minimap with a viewport indicator. |
| `nowline.preview.locale` | `""` | `--locale` | BCP-47 locale; empty falls through to the config file → `vscode.env.language` → `en-US`. |
| `nowline.preview.now` | `auto` | `--now` | `auto` (today) / `none` (hide) / `YYYY-MM-DD` (snapshot). |
| `nowline.preview.strict` | `false` | `--strict` | Promote asset / sanitizer warnings to errors in the diagnostic table. |
| `nowline.preview.showLinks` | `true` | inverse of `--no-links` | Show link icons inside item bars. |
| `nowline.preview.nonWorking` | `file` | `--non-working` | How a business calendar's non-working days appear: `file` follows the roadmap's `default roadmap non-working:` key (then `hide`); `hide` collapses them; `show` draws shaded bands. Settings-only: there is no config file key. Applies to the preview and to every export. |
| `nowline.preview.from` | empty | `--from` | `YYYY-MM-DD`: start the preview and the drawn exports (SVG, PNG, PDF, PowerPoint, HTML) at that date, inclusive. The whole roadmap is scheduled as usual, then the axis starts there, a bar that began earlier starts at it with an open left end, and anything that finished earlier is left out; dates never change. With `nowline.preview.until` it draws a window. Empty defers to the config file's `from:`; `-` starts at the roadmap's own start even when the file sets one. A date on or before the roadmap's start changes nothing; one after its end, or after the until date, shows an error in the problems table over the last good render. Other export formats ignore it. |
| `nowline.preview.until` | empty | `--until` | `YYYY-MM-DD`: stop the preview and the drawn exports (SVG, PNG, PDF, PowerPoint, HTML) at that date, inclusive. The whole roadmap is scheduled as usual, then the axis ends there, a bar that runs past it ends at it, and later items are left out; dates never change. Empty defers to the config file's `until:`; `-` shows the whole roadmap even when the file sets one. A date before the roadmap's start shows a warning in the problems table and the whole roadmap. Other export formats ignore it. |
| `nowline.preview.width` | `0` | `--width` | Maximum canvas width in px: an integer of at least 320, as for `--width`. `0` leaves it unset, fitting the content (preview has zoom anyway). A smaller value, here or as `width` in the config file, shows a warning in the preview's problems table and fits the content instead. |
| `nowline.preview.assetRoot` | `""` | `--asset-root` | Asset-resolver root. Empty falls through to the config file's `asset-root` (relative to the folder holding `.config`), then the source file's directory. |

### Export

| Setting | Default | CLI flag | Description |
| --- | --- | --- | --- |
| `nowline.export.cliPath` | `nowline` | — | Path to the `nowline` binary. `${workspaceFolder}` substitution supported. |
| `nowline.export.pdf.pageSize` | `letter` | `--page-size` | PDF page size: a preset (`letter`, `a4`, `tabloid`, …), `content`, or `WxHunit`. Left at the default, the config file's `pdf: page-size` applies. |
| `nowline.export.pdf.orientation` | `auto` | `--orientation` | PDF orientation: `auto` / `portrait` / `landscape`. Left at the default, the config file's `pdf: orientation` applies. |
| `nowline.export.pdf.margin` | `36pt` | `--margin` | PDF page margin: 1 to 4 lengths in CSS order, comma-separated (e.g. `0.5in`, `1in,0.5in`); units `pt`, `in`, `mm`, `cm`, `px`. Left at the default, the config file's `pdf: margin` applies. |
| `nowline.export.pdf.pages` | `1` | `--pages` | PDF page count: `1` fits one page; `auto` splits a tall roadmap between swimlanes so its text stays at the floor (`nowline.export.pdf.minTextSize`, 6 pt by default) or more, repeating the date axis on every page. PowerPoint export always splits when a slide's text would fall below its floor (`nowline.export.pptx.minTextSize`, 8 pt by default). Left at the default, the config file's `pdf: pages` applies. |
| `nowline.export.pdf.minTextSize` | unset | `--min-text-size` | PDF text-size floor in points, 1 to 24: the size the smallest regular text (a 10 px label) may print at before a tall roadmap splits onto another page. Used only with `nowline.export.pdf.pages` `auto` (or the config file's `pdf: pages: auto`); with one page it is simply unused. A higher floor gives more pages with larger text. Left unset, the config file's `pdf: min-text-size` applies, then 6. |
| `nowline.export.pptx.pageSize` | `widescreen` | `--page-size` | PowerPoint slide size: `widescreen` or `16:9`, `standard` or `4:3`, `16:10`, `google`, any `W:H` or decimal ratio at 7.5 in tall, `WxH` with a unit, or `content`; 1 to 56 in each way. Left at the default, the config file's `pptx: page-size` applies. |
| `nowline.export.pptx.margin` | `blank` | `--margin` | PowerPoint slide margin: `blank` (0.5 in), `title-and-content` or `title-only` (the body area of the default layouts), or 1 to 4 lengths as for PDF. Left at the default, the config file's `pptx: margin` applies. |
| `nowline.export.pptx.minTextSize` | unset | `--min-text-size` | PowerPoint text-size floor in points, 1 to 24: the size the smallest regular text (a 10 px label) may print at before a tall roadmap splits onto another slide. A higher floor gives more slides with larger text. Left unset, the config file's `pptx: min-text-size` applies, then 8. |
| `nowline.export.fonts.sans` | `""` | `--font-sans` | Sans font for PDF/PNG (path or alias). Empty falls through to `NOWLINE_FONT_SANS`, then the config file's `font-sans`, then the bundled DejaVu. |
| `nowline.export.fonts.mono` | `""` | `--font-mono` | Mono font for PDF/PNG. Empty falls through to `NOWLINE_FONT_MONO`, then the config file's `font-mono`, then the bundled DejaVu. |
| `nowline.export.fonts.headless` | `false` | `--headless` | Force the bundled DejaVu fonts for byte-stable output, ignoring `NOWLINE_FONT_*` and the rc fonts. Off falls through to the config file's `headless`. |
| `nowline.export.png.scale` | `1` | `--scale` | Raster scale factor for PNG export; 1 is the SVG's own pixel size. |
| `nowline.export.split` | `[]` | `--split` | PDF and PowerPoint only: a list of `YYYY-MM-DD` dates, or one comma-separated string, each the first day of a new piece. The export writes the pieces into one file, each starting a new page or slide at one shared scale; `nowline.preview.from` and `nowline.preview.until` bound the whole set. Empty leaves it unset, so the config file's `split:` applies; `-` exports one piece even when the file sets one. The dates must ascend, `from` must be before the first and `until` on or after the last, and the page size must be fixed, not `content`. Other export formats and the live preview ignore it. |
| `nowline.export.pageBreak` | `[]` | `--page-break` | PDF and PowerPoint only: a list of swimlane ids, or one comma-separated string, each starting a new page or slide; everything else packs as usual. A lane inside an isolated include counts by its own id, and the first lane on the roadmap is allowed and changes nothing. A PDF needs `nowline.export.pdf.pages` set to `auto`, and the page size must be fixed, not `content`; an id the roadmap does not have is an export error listing the swimlane ids. Empty leaves it unset, so the config file's `page-break:` applies; `-` breaks nowhere even when the file sets some. Other export formats and the live preview ignore it. |
| `nowline.export.background` | unset | `--background` | `theme` or `none`. `none` leaves the canvas background out of an export, so an SVG or PNG comes out transparent and a PowerPoint slide writes no background of its own, and the deck it is imported into shows through. Everything else keeps its theme colors. Applies to SVG, PNG and PowerPoint; exporting another format with `none` set is an error. Left unset, Export defers to the `background` key of the config file, then `theme`. The live preview always draws the theme's page color. |
| `nowline.export.msproj.start` | `""` | `--start` | MS Project export start date. Empty uses the roadmap's `start:`, else today. |

## Bundled packages

The extension is fully self-contained for live preview and authoring. The `.vsix` ships:

- `@nowline/lsp` — the language server
- `@nowline/core` — grammar, parser, validator
- `@nowline/layout` — layout engine (used by the live preview)
- `@nowline/renderer` — SVG renderer (used by the live preview)
- `@nowline/config` — config file lookup and reader (shared with the CLI)

No external Node runtime, native modules, or fonts are required for the preview. PDF / pixel-strict PNG / XLSX export rely on native bindings; the **Export…** command shells out to the `nowline` CLI for those formats so the extension stays small.

## Reporting issues

File bugs and feature requests at [github.com/lolay/nowline/issues](https://github.com/lolay/nowline/issues).
