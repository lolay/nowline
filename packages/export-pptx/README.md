# @nowline/export-pptx

PowerPoint export for Nowline roadmaps. A slide holds native, editable shapes
(bars, lanes, milestones, arrows and labels you can click, recolor and
retype), not a picture; a tall roadmap splits onto several slides. Opens in
PowerPoint, Keynote, LibreOffice and, after an upload to Drive, Google Slides.

**License:** Apache 2.0
**Part of:** [`lolay/nowline`](../../) monorepo
**Spec:** [`specs/pptx-export.md`](../../specs/pptx-export.md)

## Install

```bash
pnpm add @nowline/export-pptx @nowline/export-core
```

## Usage

```ts
import { exportPptx } from '@nowline/export-pptx';

// `svg` is the renderer's portable SVG (`renderSvg(model)`); `inputs` is the
// same `ExportInputs` every export package takes.
const pptx = await exportPptx(inputs, svg, {
    pageSize: 'widescreen',   // the default: 960 x 540 pt; also '4:3', 'google', '3:2', '10x7.5in', 'content'
    margin: 'blank',          // the default: 36 pt; or 'title-and-content', 'title-only', '1in,0.5in'
    onWarning: (message) => console.warn(message),
});

// `pptx` is a Uint8Array: a zip-formatted Office Open XML presentation.
```

`translateSvg(svg, options)` is the SVG to DrawingML half on its own: it
knows nothing about slides, parts or zips.

## How the SVG becomes shapes

- Every `g[data-id]` becomes a group named `<layer>:<id>` (`item:api`,
  `swimlane:backend`), so a bar is easy to find in the Selection Pane.
- `rect` becomes a rectangle (a rounded rectangle with `rx`), `line` a
  straight connector, `circle` an ellipse, `path` and `polygon` a freeform
  shape (arcs become cubic Beziers), `text` a text box.
- Every coordinate is baked to absolute slide units; a group never carries a
  transform, so font sizes and line widths come out exact.
- Text is set in Arial, with no wrapping and no autofit, anchored at the SVG
  baseline.
- Content that has no PowerPoint equivalent is dropped with one notice per
  kind through `onWarning` (default: stderr).

Shadows, arrowheads, dashes, hatching, hyperlinks, icons and logos are drawn
too.

## Slide size

The page defaults to 13.333 x 7.5 in (landscape, 36 pt margin). Unlike the
PDF export, a fixed page scales the roadmap **up or down** to fill it:
PowerPoint cannot grow text with a group, so the export lands at display size.
`pageSize: 'content'` keeps the roadmap at its size (scaled down only to fit
PowerPoint's 56 in maximum). A fixed page outside 1 to 56 in throws
`PageSizeParseError`.

## Dropping a roadmap into a deck

To land a roadmap on a slide under the deck's own theme, with no hand edits:

```bash
nowline roadmap.nowline -f pptx --page-size google --margin title-only --background none
```

- `--page-size google` sizes the slide like Google Slides (`widescreen` for
  PowerPoint). `--margin title-only` fits the roadmap into the body area
  below a title; for a tighter fit give three lengths, such as
  `--margin 80.1pt,9pt,22pt`. `--background none` leaves the slide's own
  background out, so the deck's shows through.
- An empty roadmap title (`roadmap r ""`) draws no header card.
- `--page-break docs,support` starts a new slide at each listed swimlane id.
  It is an export input (`RenderInputs.pageBreak`), not an `exportPptx` option.
- Import with Google Slides' File > Import slides, or open the `.pptx` from
  Drive. Pasting from PowerPoint or Keynote was reported to land as one
  picture, not shapes.

## Determinism

- The dates in `docProps/core.xml` and the zip come from `options.generated`,
  then `inputs.today`, then 2026-01-05; never the clock.
- The zip is written by `fflate` 0.8.3 with a time-zone-independent entry
  time, so the bytes are the same in every time zone.
- Every number in the XML is an integer.
