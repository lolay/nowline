# Changelog

## [0.15.0] - 2026-12-08

## [0.14.0] - 2026-12-03

### Added

- Highlighting and completion for `color` declarations: `color` and its `light:`, `dark:` and `grayscale:` keys are highlighted, `bg:`, `fg:` and `text:` complete the file's declared colors, the theme keys complete the built-in color names, and hovering a `color` declaration shows its value per theme.
- Highlighting, completion, hover and snippets for `break` lines under an item: `break` is highlighted, completes as a child of an item with `after:`, `before:` and `duration:`, hover states the pause in words, and the `break` and `item-break` snippets insert one.

### Changed

- The `nowline.export.fonts.sans` and `.mono` descriptions no longer say an empty value uses the platform font probe: it uses `NOWLINE_FONT_SANS` / `NOWLINE_FONT_MONO` if set, then the `.nowlinerc` `fontSans` / `fontMono`, then the bundled DejaVu pair. `nowline.export.fonts.headless` now says it also ignores those variables and the rc fonts, and Export applies them in that order.

### Fixed

- Export… (and Save and the copy-PNG fallback) now read the export-only `.nowlinerc` keys the docs always said they did: `pdfPageSize`, `pdfOrientation`, `pdfMargin`, `fontSans`, `fontMono` and `headlessFonts` fill any `nowline.export.*` setting you have not set, unless `nowline.ignoreRcFile` is on, and the format picker opens on the rc `defaultFormat`. A setting left at its default no longer shadows the rc, and an external CLI set in `nowline.export.cliPath` is no longer handed `--page-size letter`, `--margin 36pt` or the like for settings you never touched. A bad value in the rc or a setting is reported in a warning (with an Open `.nowlinerc` action for an rc key) and the export runs with the default, the way the preview reports a bad width.
- PNG export from VS Code is now the size `nowline.export.png.scale` says: the default of 1 is the SVG's own pixel width on both the in-process and the external-CLI path, which used to render at 2 when `--scale` was left off.
- Copy SVG in the preview copies the same SVG as Save SVG and `nowline -f svg`, with the portable font stack, instead of the preview's own SVG, which names a font a pasted copy cannot load and so no longer fit its laid-out text.
- Export to PDF works again. The bundled extension failed with "Invalid URL" when building a PDF, because pdfkit 0.20 resolves its data and standard fonts from `import.meta.url`, which the CommonJS bundle does not have.

### Security

- The preview and Export now refuse a `logo:` that is a symbolic link to a file outside the asset root (`nowline.preview.assetRoot`, the `.nowlinerc` `assetRoot`, or the roadmap's folder). It is reported as a missing logo instead of being embedded.

## [0.13.0] - 2026-11-13

### Fixed

- Save, the copy-PNG fallback and Export… write what the preview shows: the `.nowlinerc` theme and locale, the `nowline.preview.timezone` today, the `.nowlinerc` asset root on the copy fallback, and the editor's unsaved text. An untitled document can be saved and exported.
- The preview no longer grows in memory as you type: each re-render used to keep the full syntax tree and source text of every keystroke's parse for as long as the preview stayed open.

## [0.12.1] - 2026-11-04

## [0.12.0] - 2026-11-04

## [0.11.0] - 2026-10-26

### Fixed

- The preview reports a missing or unreadable include, a circular or duplicate include, and a `start:` mismatch with its code (`NL.E0203` to `NL.E0207`) at the include's path, alongside any wave-rule errors, instead of an uncoded `include` row that hid them.
- The preview's diagnostics table suggests the bare wave id for a misspelled `wave:` value (`Did you mean 'build'?`, not `'wave:build ('`).

## [0.10.0] - 2026-10-24

## [0.9.0] - 2026-10-23

### Added

- Waves (strict barriers across every swimlane): `wave` declarations and the
  `wave:` property are highlighted, with new `wave` and `item-wave` snippets.
  Go to definition, find references and rename work from a wave and from
  `wave:`, `after:`, `before:` and `on:` references; `wave:` completes the
  declared waves in order; waves appear in the outline; hover shows a wave's
  position and members and an item's wave or background status. The live
  preview draws the wave strip, boundaries and background hatch.
- `non-working` and `working` declarations: both keywords are highlighted at
  the start of a declaration line, with `end:` and `every:` as property keys,
  and new `non-working` and `working` snippets. In `config` they complete as
  keywords, `every:` completes the weekday names and `non-working:` completes
  `hide` and `show`. Hovering a declaration shows its id, title and `date:`,
  `every:`, `start:` and `end:`, and notes when the chart never draws its
  title (a titled bounded recurrence). The live preview labels a dated, titled
  closure (`Thanksgiving · 2d`) and a dated, titled working day (`Release crunch · +1d`).
- Non-working days display: the new `nowline.preview.nonWorking` setting
  (`file`, `hide` or `show`, default `file`) and a **Non-working days** menu in
  the preview toolbar (**File** / **Hide** / **Show**) draw a business
  calendar's weekends as shaded bands that bars paint across, or collapse
  them. Precedence is the toolbar, the setting, the roadmap's own
  `default roadmap non-working:` key, then `hide`; **File** means no override,
  so it wins over the setting. Save, copy and Export use the same value, and
  `--non-working` is passed to an explicit `nowline.export.cliPath` binary only
  when the value is `hide` or `show`. `non-working:` is highlighted as a style
  key with `hide` and `show` as its values. Files without the key render
  exactly as before.
- Completion offers the values of every enumerated style key (`border:`, `shadow:`, `font:`, `corner-radius:` and the rest), the built-in color names after `bg:`, `fg:` and `text:`, the modes after `calendar:`, and the modes after `config:` and `roadmap:` on an `include` line.

### Changed

- A `nowline.preview.width` setting or `.nowlinerc` `width` that is not an integer of at least 320 now shows a warning in the preview's problems table and the preview fits its content, instead of drawing at that width. Use `0` (or omit the setting) for fit-to-content.
- `nowline.export.width` follows the same rule as the preview and the CLI: `0` fits the content, and any other value must be an integer of at least 320. A bad value is reported before the export starts, on both the in-process and the external-CLI export paths, instead of one path drawing at that width and the other failing.
- Requires VS Code 1.128 or later (Cursor has embedded 1.128 since 3.12.10). Editors on an older engine keep the extension version they already have.

### Fixed

- Snippets offer only valid values: the `roadmap` snippet's `scale:` choices
  offer `1m` instead of `1mo`, and the `item` snippets no longer offer
  `backlog`, which is not a built-in status.
- `status:` completion offers the `active` and `completed` aliases for
  `in-progress` and `done`.
- `status:active` and `status:completed` highlight like the other built-in
  statuses, and a status word inside a longer id (`done-api`) is no longer
  highlighted on its own.
- Keywords, keys and enum values no longer highlight inside a hyphenated
  word: in `#fff-team` or `2w-item` the tail is no longer coloured as the
  `team` or `item` keyword.
- The preview and exports now draw the roadmap's `logo:` in the header card, sized by `logo-size:`. A missing or unreadable logo is skipped (an error in the diagnostics table when `nowline.preview.strict` is on).
- A relative `assetRoot` in `.nowlinerc` resolves against the directory of that file instead of the extension host's working directory, matching `nowline --asset-root`. An `assetRoot` that is not a string is ignored.
- An impossible now-line date such as `2026-02-30` no longer moves the preview's now-line to March 2. A `nowline.preview.now` setting that names no real day falls back to today, like any other value the setting can't read, and the same date from the toolbar is ignored.
- In-process exports (the Export… command and the preview's Save button) load logo and image assets from the same asset root as the preview: the `nowline.preview.assetRoot` setting, then the `.nowlinerc` `assetRoot`, then the source file's directory. Before, they always used the source file's directory, so a logo the preview found could be missing from the exported file.
- MS Project export writes the roadmap's `start:` as the project start date when `nowline.export.msproj.start` is empty, instead of today, so the project start matches its tasks. The setting still overrides it.
- A `nowline v1 locale:fr-CA` directive line highlights again: `nowline` and `v1` lost their colour whenever the line carried a `locale:` property, and `locale:` now colours as a key. The `label:` key of a `scale` block colours like `label-every:`.
- `depends:` and `team:` no longer offer id completions, go-to-definition or rename. Neither is a Nowline property; both draw an unknown-property warning.
- `icon:` completion offers the built-in `calendar` icon, and the `timeline-position` values `top`, `bottom` and `both` highlight like the other style values.

## [0.8.6] - 2026-10-01

## [0.8.5] - 2026-06-20

## [0.8.4] - 2026-06-19

## [0.8.3] - 2026-06-19

## [0.8.2] - 2026-06-18

## [0.8.1] - 2026-06-17

## [0.8.0] - 2026-06-17

### Added

- `nowline.export.width` setting: an optional canvas-width cap (px) for exports.
  Defaults to `0` (the layout's 1280 default, matching the `nowline` CLI). This
  is deliberately independent of `nowline.preview.width` — preview width is an
  ergonomic, pan/zoom-softened choice, whereas export width is a fidelity knob.
  For PNG resolution/DPI use `nowline.export.png.scale` instead.

### Changed

- All VS Code exports (toolbar save, file menu, code-editor command) now match
  what the preview is showing for theme, now-line, locale, and link visibility.
  Toolbar overrides (theme, pinned/hidden now-line, link toggle) and the
  `nowline.preview.*` settings flow into every export surface; when no preview
  is open the settings are resolved directly so exports stay consistent.
  Previously the now-line defaulted to today, the locale to `en-US`, and links
  were always shown regardless of the preview.
- Preview now renders with the same bundled DejaVu fonts as PNG/PDF export.
  `@font-face` rules are injected into the webview (fonts served from
  `dist/fonts/` via `asWebviewUri`) and the SVG is rendered with the pinned
  DejaVu family names — preview and raster export are now WYSIWYG.
- "Save SVG" from the preview re-exports through the kernel so the saved SVG
  uses the portable `system-ui` font stack, not the webview's pinned families.
- `.vsix` size increases by ~1.1 MB (two bundled TTFs: DejaVu Sans +
  DejaVu Sans Mono) to support font-injected preview.
- `Nowline: Export…` now runs entirely in-process — no `nowline` CLI install
  required for any format (PDF, PNG, SVG, HTML, Mermaid, XLSX, MS Project XML,
  JSON). PNG is rasterized via `@resvg/resvg-wasm` (WASM build of resvg;
  visually identical to the CLI, sub-pixel anti-aliasing can differ ≤ 2%).
- `nowline.export.cliPath` is now an optional override: when set to a
  non-default value the command shells out to that binary; the default
  `'nowline'` sentinel triggers the new in-process path.
- `.vsix` size is approximately 2.5 MB compressed (up from ~0.4 MB; the
  increase comes from bundled exporter packages and the resvg WASM binary).

### Fixed

- PDF export crashed with `ENOENT … dist/data/Helvetica.afm`. PDFKit reads its
  standard-14 Adobe Font Metrics and sRGB ICC profile from `__dirname/data/`
  via `fs.readFileSync`; esbuild rewrites that path to the bundle dir, so the
  files must ship in `dist/data/`. The bundle step now copies pdfkit's `data/`
  alongside the resvg WASM and DejaVu fonts.
- Preview showed no now-line by default. The default (`now: 'auto'`) resolved
  to `undefined`, which the browser pipeline treats as "no anchor" so the
  layout omitted the now-line — even though the rasterized export drew it. The
  now-line anchor is now resolved once (shared by the live render and export)
  and the default is today's UTC date, so the preview shows the now-line out of
  the box and matches the export. The toolbar "Today" toggle now works too.
- Preview text was rendered with `system-ui` (the browser/webview default)
  while PNG/PDF export used the bundled DejaVu pair. The preview now uses
  DejaVu, matching what the exported image looks like.

## 0.3.0 — Unreleased

Preview parity, export from VS Code, and authoring commands (m3d / m3e / m3f):

- Preview now honors a project-local `.nowlinerc` (read via the new
  `@nowline/config` package, watched via a workspace `FileSystemWatcher`).
  Disable with `nowline.ignoreRcFile: true`.
- Six new preview-affecting settings: `nowline.preview.locale`, `now`,
  `strict`, `showLinks`, `width`, and `assetRoot`. Mirror their CLI
  counterparts and resolve through a single chain
  (toolbar → settings → `.nowlinerc` → DSL directive → defaults).
- Locale auto-detects from `vscode.env.language` when
  `nowline.preview.locale` is empty, so a French-installed Cursor renders
  French previews and French diagnostics with no configuration.
- Preview toolbar adds a *View ▾* dropdown with per-session overrides for
  theme, now-line, and link visibility (not persisted to settings).
- Preview toolbar polish: separate **Fit width** (`↔`) and **Fit page**
  (`⤢`) buttons; a **collapse** control (`«`) that shrinks the toolbar to
  a translucent puck with a `»` restore; the toolbar defaults to the
  upper-right and shifts left (rather than squishing) when the panel
  narrows; the Now calendar and all dropdowns stay within the panel
  gutters instead of running off-screen; an Export download glyph; and a
  centred Copy / Export action row.
- Preview minimap: the `×` session-dismiss control is removed; the minimap
  still auto-hides when the diagram fits and still follows
  `nowline.preview.showMinimap`.
- **Expand / collapse preview** button in the tab title bar: `⛶` fills
  the editor area with the preview (maximizes the editor group); `⊡`
  restores the previous layout. Mirrors the fullscreen toggle on the free
  web app. Commands: `nowline.preview.expand` / `nowline.preview.collapse`.
- `nowline.preview.theme` now offers `grayscale` alongside `auto` / `light` /
  `dark`, and the toolbar *Theme ▾* `Grayscale` selection now actually renders
  the grayscale palette (previously it silently fell back to light/dark). The
  UK spelling `greyscale` is accepted as an alias. The chrome/workbench Mode is
  unaffected — it stays light/dark.
- **Nowline: Export…** command (palette, editor title bar, editor /
  tab / Explorer context menus) shells out to the `nowline` CLI to produce
  PDF, pixel-strict PNG, SVG, HTML, Markdown+Mermaid, XLSX, or MS Project
  XML. Configurable via `nowline.export.*` settings; CLI path defaults to
  the bare `nowline` command on `PATH`.
- **Nowline: New Roadmap…** scaffolds a `.nowline` file from the same
  templates the CLI's `--init` writes (`minimal`, `teams`, `product`).
- One-time info notification when a `.nowlinerc` value is shadowed by an
  explicit VS Code setting (suppressed when `nowline.ignoreRcFile` is `true`).

## 0.2.0 — Unreleased

Live preview (m3c):

- **Open Preview** (`Cmd/Ctrl+Shift+V`) and **Open Preview to the Side**
  (`Cmd/Ctrl+K V`) commands. Mirrors VS Code's markdown preview UX.
- Editor title-bar button, editor body / tab right-click menus, and Explorer
  right-click menu all expose both commands.
- Host-side render pipeline (`parseSource` → `resolveIncludes` →
  `layoutRoadmap` → `renderSvg`) with the same asset-resolver behavior the CLI
  uses; the webview only displays the SVG. Updates on keystroke (debounced) or
  save, and re-renders on theme change.
- Diagnostics surface as a clickable table inside the panel (severity,
  location, code, message, optional "did you mean" suggestion) with a link
  to the Problems panel; rows jump to the offending line.
- Viewport: toolbar zoom, `Cmd/Ctrl + wheel` and trackpad pinch zoom,
  spacebar-drag pan, and Figma-style keyboard presets (`1`/`2`/`3`/`0`).
  Default fit is configurable.
- Minimap (bottom-right) with a viewport indicator, click-to-recenter, and
  drag-to-pan; auto-hides when the diagram fully fits.
- Save and Copy dropdowns: SVG goes through the SVG already in the webview;
  PNG is rasterized via the webview's `<canvas>` (~95% fidelity to
  `nowline --format png` — see README for the strict-PNG workflow).
- New settings: `nowline.preview.refreshOn`, `nowline.preview.debounceMs`,
  `nowline.preview.theme`, `nowline.preview.defaultFit`,
  `nowline.preview.showMinimap`.
- The `.vsix` grows from ~800 KB to ~2 MB because layout + renderer now ship
  alongside the language server. Marketplace headroom is 100 MB.

## 0.1.0 — Unreleased

Initial scaffold (m3b):

- TextMate grammar, language configuration, and snippets for `.nowline`.
- Bundled Nowline language server (`@nowline/lsp`):
  - Validation diagnostics
  - Go-to-definition, find-references, rename
  - Hover, document symbols, completion (IDs and status values)
- File icon for `.nowline` documents.
- LSP trace setting (`nowline.trace.server`).
