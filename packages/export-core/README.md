# @nowline/export-core

Shared types, helpers, and font infrastructure used by every Nowline export
package. Intentionally small: zero heavy dependencies and a browser-safe main
entry. The one Node-only side, the font resolver (platform probe, bundled-font
loaders), is the subpath `@nowline/export-core/fonts/node`.

**License:** Apache 2.0
**Part of:** [`lolay/nowline`](../../) monorepo
**Spec:** [`specs/handoffs/m2c.md`](../../specs/handoffs/m2c.md) § 1, § 10

## Install

```bash
pnpm add @nowline/export-core
```

`@nowline/export-core` is a peer of every `@nowline/export-*` package —
install it once and the format packages will use the same types and font
resolution as the CLI.

## What lives here

### Shared types

- `ExportInputs` — the bundle every format exporter consumes: parsed AST,
  resolved-include result, positioned model, source path, and `today`. This
  is the single shape `cli/src/commands/render.ts` builds once and hands to
  each `export*()` function.
- `PdfPageSize`, `PdfPresetName`, `PdfOrientation`, `PdfLength`,
  `PdfLengthUnit` — used by both `@nowline/export-pdf` and the CLI argument
  parser.
- `FontSource`, `FontRole`, `ResolvedFont`, `ResolvedFontPair` — see
  *Font resolution* below.

### Unit conversion

```ts
import { parseLength, lengthToPoints } from '@nowline/export-core';

parseLength('0.5in');         // { value: 0.5, unit: 'in' }
lengthToPoints({ value: 0.5, unit: 'in' });  // 36
lengthToPoints({ value: 12,  unit: 'pt' });  // 12
```

Supported units: `pt`, `in`, `mm`, `cm`, `px` (96 per inch, so 0.75 pt).
`parseLength(text, { allowBareNumber: true, allowZero: true })` reads a bare
number as points and accepts zero, as margins do.

### Page sizes

```ts
import { parsePageSize, parsePptxPageSize, resolvePage, fitContent } from '@nowline/export-core';

parsePageSize('letter');         // { kind: 'preset', name: 'letter' }
parsePageSize('8.5x11in');       // { kind: 'custom', width: { value: 8.5, unit: 'in' }, height: ... }
parsePageSize('content');        // { kind: 'content' }
parsePageSize('16:9');           // throws: a ratio is a PowerPoint size

parsePptxPageSize('widescreen'); // { kind: 'preset', name: 'widescreen' }: 960 x 540 pt
parsePptxPageSize('3:2');        // { kind: 'ratio', width: 3, height: 2 }: 7.5 in tall
parsePptxPageSize('letter');     // throws: a PDF preset is not a slide size

const page = resolvePage({ pageSize, orientation, contentWidthPt, contentHeightPt, margin });
const scale = fitContent({ page, contentWidthPt, contentHeightPt, margin });
```

`parsePageSizeFor(format, text)` picks the grammar by format, and
`pptxSlideSize(size)` gives a slide's points (a slide has no orientation).
`resolvePage()` flips dimensions when `orientation: 'auto'` chooses
landscape over portrait based on the model's aspect ratio. `fitContent()`
returns the scale factor that fits the content inside the page less its
margins without exceeding 1:1 (a small roadmap doesn't bloat to fill the
page). Both take `margin` as four sides in points, or one number for every
side. The grammar is [`specs/paged-export.md` D5](../../specs/paged-export.md).

### Margins

```ts
import { parseMargin, resolveMargin } from '@nowline/export-core';

parseMargin('0.5in', 'pdf');            // { top: 36, right: 36, bottom: 36, left: 36 }
parseMargin('1in,0.5in', 'pdf');        // { top: 72, right: 36, bottom: 72, left: 36 }
parseMargin('title-only', 'pptx');      // 'title-only'
parseMargin('title-only', 'pdf');       // throws: a named margin is PowerPoint's

resolveMargin('title-and-content', { widthPt: 960, heightPt: 540 });
// the body area of PowerPoint's Title and Content layout, in points
```

1 to 4 lengths in CSS order, comma- or space-separated, with mixed units and
zero allowed. The named margins (`blank`, `title-and-content`, `title-only`)
are fractions of the slide; pass `'google'` as the third argument of
`resolveMargin` for Google Slides' layouts (`slideLayoutsFor(size)` says
which a slide uses).

### Font resolution

`resolveFonts()` is the single entry point for picking a sans/mono pair for
a render. Each role resolves on its own; the first source that is set wins
(the order is the contract in [`specs/cli.md` § Font resolution](../../specs/cli.md#font-resolution)):

1. **Explicit flag** — `fontSans: '/path/to/Foo.ttf'` (or alias `'sf'`,
   `'helvetica'`, `'dejavu'`). The VS Code `nowline.export.fonts.*` settings
   arrive here too.
2. **Explicit headless** — `headless: true` (`--headless`, an MCP render, the
   config file's `headless`) or `NOWLINE_HEADLESS=1`: the bundled DejaVu pair,
   ignoring steps 3 and 4. This is why a server with `NOWLINE_FONT_SANS` set
   still renders canonical exports on bundled fonts.
3. **Environment** — `NOWLINE_FONT_SANS`, `NOWLINE_FONT_MONO`.
4. **Config file** — `rcFontSans` / `rcFontMono`, the `font-sans` / `font-mono`
   keys of the config file (`.config/nowline.yaml`). Pass the flag as `fontSans`
   and the config value here, not one merged value, or the environment cannot
   sit between them.
5. **Default** — the bundled DejaVu pair on every OS. `CI=true` (or `1`) with
   stdout not a terminal selects it too (`source: 'headless'`), but only
   when steps 3 and 4 named nothing, so a CI job that sets a font keeps it.
   `disableAutoHeadless` turns the CI rule off.
6. **Platform probe** — opt-in with `useSystemFonts: true` (the config file's
   `use-system-fonts`). macOS: SF Pro → Helvetica → Geneva. Windows: Segoe UI → Arial → Tahoma. Linux: DejaVu Sans
   (Debian, Fedora, Arch paths) → Liberation Sans. The first *static* font
   wins; variable fonts are skipped. If none is found the bundled pair is
   used and `sansFellBackToBundled` is set.

Node only: `resolveFonts()`, the bundled-font loaders (`loadBundledSans`,
`loadBundledMono`, `BUNDLED_SANS_PATH`, `BUNDLED_MONO_PATH`) and the platform
probe list live in `@nowline/export-core/fonts/node`. The main entry stays free
of Node builtins so a browser bundle of an exporter works; in a browser, get the
same bundled DejaVu pair from `loadBundledFontsForBrowser()` (main entry).

```ts
import { resolveFonts } from '@nowline/export-core/fonts/node';

const result = await resolveFonts({
    fontSans: undefined,         // undefined = use the precedence chain
    fontMono: undefined,
    rcFontSans: '/fonts/Foo.ttf', // from the config file; below NOWLINE_FONT_SANS
    headless: false,
    useSystemFonts: false,
});

result.sans;   // { source: 'rc', name: 'Foo', bytes: Uint8Array(...) }
result.mono;   // { source: 'bundled', name: 'DejaVu Sans Mono', bytes: ... }
result.sansFellBackToBundled;  // true only after an opted-in probe found nothing
result.monoFellBackToBundled;
```

A font named by the flag, the environment or the config file that turns out to be a
variable font (an OpenType `fvar` table) cannot be rasterized, and there is
no runtime instancer. The resolver substitutes the bundled DejaVu and sets
`sansVariableFontSubstituted` / `monoVariableFontSubstituted`; the CLI warns,
or fails under `--strict`.

### Bundled font assets

DejaVu Sans (`assets/fonts/DejaVuSans.ttf`) and DejaVu Sans Mono
(`assets/fonts/DejaVuSansMono.ttf`) ship with this package. They're used as
the always-available default and fallback of the resolver.

The DejaVu license (Bitstream Vera + public-domain additions) is
`assets/fonts/LICENSE-DejaVu.txt`. It is MIT-compatible; redistribution is
permitted with notice retained in the package files. SF Pro / SF Mono are
*not* shipped — they're picked up at render time on macOS only and embedded
into the output (PDF subset, PNG raster). See
`specs/handoffs/m2c.md` § 10 for the full font licensing notes.

## Determinism

Every helper in this package is deterministic given identical inputs:

- `parsePageSize`, `parseLength`, `resolvePage`, `fitContent`, `validateMargin`
  are pure functions of their arguments.
- `resolveFonts` returns byte-identical font bytes across calls (variable
  fonts are instanced before being returned).
- The bundled DejaVu cache is process-global; `clearBundledCache()` resets
  it for tests.

## License

Apache-2.0. Shipped with bundled DejaVu fonts (Bitstream Vera license,
`assets/fonts/LICENSE-DejaVu.txt`).
