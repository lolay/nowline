# PowerPoint export

Status: done 2026-12-15. #405, #406, #407 and #408 merged. Owner: not needed. Next: none; the follow-up below (schema validation of every deck) is the Owner's call.
Run branch: `run/pptx-export`
Root: [heron](https://claude.ai/code/session_01U87if5KxnRwcnh6nmAh1kc)
Handle: heron
Budget: about $30 for the run (API-equivalent). Spent: none.

## Goal

`nowline roadmap.nowline -f pptx` writes a PowerPoint deck whose roadmap is made of native, editable shapes: bars, lanes, milestones, arrows and labels you can click, recolor, retype and move in PowerPoint, and, after uploading the `.pptx` to Drive, in Google Slides. Today the only route to editable shapes is SVG into PowerPoint with Convert to Shape, which Google Slides can't do at all (it imports neither SVG nor PDF), and PNG and PDF are view-only in both. The format joins the other eight on every surface (CLI, `@nowline/export` kernel, MCP `export_roadmap`, VS Code Export…) and holds the export-determinism precedent: same source, same inputs, same bytes, on every surface.

The deck is a view of the `.nowline` file like every other export. Edits made in PowerPoint or Slides don't flow back, and this plan doesn't try to make them (principles.md: the file is the product).

Every merge is the Owner's: `AGENTS.md` reserves them for a maintainer, so the root never merges and every PR waits for the Owner at a check-in.

## End state

Known: partial
Where this goes: a roadmap that reads on one slide stays on one slide; since m4.19 a tall one splits onto several slides, between swimlanes, when one slide would print its labels below its floor, 8 pt by default (`--min-text-size`; [`paged-export.md`](./paged-export.md) D6; what the reader sees is [`rendering.md` § Paged Export](./rendering.md#paged-export)). A later ask might be another multi-slide layout (one slide per swimlane, or a title slide), or an Office add-in that inserts the deck's shapes into the open presentation (`specs/embed.md` already lists a PowerPoint add-in as a separate host-side integration).
Reuse goals: the SVG to DrawingML translator should serve a future Keynote or ODP export, or a PowerPoint add-in that inserts shapes, without rework.
Built for it now (under ~10% extra): the translator takes an SVG string and returns DrawingML shape XML with no knowledge of slides, parts or zips (`translate.ts` apart from `ooxml.ts`), so an add-in or another slide format reuses it as is.
Deferred, with trigger: multi-slide layouts beyond readability splits (an Owner or user ask for one); round-tripping edits back to `.nowline` (never, by principles.md).

## Shape

Creates:
- `packages/export-pptx/package.json`, `tsconfig.json`, `vitest.config.ts`, `README.md` — a new format package, the shape every `export-*` package has
- `packages/export-pptx/src/index.ts` — `exportPptx`, the package's entry
- `packages/export-pptx/src/ooxml.ts` — the OOXML parts; nothing in the repo writes PresentationML
- `packages/export-pptx/src/zip.ts` — the deterministic zip; xlsx's `zip-normalize.ts` patches exceljs output instead of writing a zip
- `packages/export-pptx/src/svg-parse.ts` — parses the renderer's SVG (guess: may reuse the renderer's sanitizer tokenizer instead)
- `packages/export-pptx/src/translate.ts` — SVG to DrawingML, kept apart from the parts so an add-in can reuse it
- `packages/export-pptx/test/` (`ooxml.test.ts`, `translate.test.ts`, `corpus.test.ts`, `determinism.test.ts`, `soffice-smoke.test.ts`) — the package's own tests
- `.changelog/<branch-slug>.txt` — the `added` fragment
- `packages/vscode-extension/.changelog/<branch-slug>.txt` — the extension's fragment
- `specs/handoffs/pptx-export-review/` — PR review images, deleted in each PR's last commit
Modifies:
- `Makefile`
- `specs/releasing.md`
- `packages/export/src/index.ts`
- `packages/export/package.json`
- `packages/cli/src/cli/formats.ts`
- `packages/cli/src/cli/help.ts`
- `packages/cli/src/commands/render.ts`
- `packages/cli/package.json`
- `packages/cli/test/cli/formats.test.ts`
- `packages/cli/test/integration/cli.exports.m2c.test.ts`
- `packages/cli/man/nowline.1`
- `packages/cli/man/fr/nowline.1`
- `packages/cli/README.md`
- `README.md`
- `packages/integration-tests/determinism/spec.ts`
- `packages/integration-tests/determinism/hashes.json`
- `packages/integration-tests/test/browser-bundle.test.ts`
- `specs/cli.md`
- `specs/export-determinism.md`
- `packages/mcp/src/capabilities.ts`
- `packages/mcp/src/server.ts`
- `packages/mcp/src/path-guard.ts`
- `packages/mcp/src/generated/skills.ts`
- `packages/mcp/test/mcp.smoke.test.ts`
- `plugins/nowline/skills/roadmap/SKILL.md`
- `specs/agent-skill.md`
- `specs/mcp.md`
- `packages/vscode-extension/src/export/export-targets.ts`
- `packages/vscode-extension/src/export/in-process.ts`
- `packages/vscode-extension/package.json`
- `packages/vscode-extension/test/export-config.test.ts`
- `specs/ide.md`
- `specs/architecture.md`
- `specs/milestones.md`
- `packages/renderer/README.md`
- `pnpm-lock.yaml`

## Execution

Recommended: personal-plan-orchestrate, Opus high. One repo, 11 steps (1 deep, 9 exec, 1 fast) in about 6 prospective waves, no [xdeep]; it lands as 4 PRs of roughly 1,500 changed lines in all, and after m1 the m2 and m3 chains run at once (rule 2). m1 runs in order: s2 and s3 share `src/index.ts`, and s4 needs both.
Runner-up: Execute, one session on Opus high (m1.s1 is the highest tier) landing one PR, if you'd rather review one large PR than four; it is past the 400-line line for one review, so I wouldn't.
Chosen: personal-plan-orchestrate, Opus high (2026-12-15)

## PRs

| # | PR | Branch | Base | Steps | Tier, risk | State | Driver |
|---|---|---|---|---|---|---|---|
| 1 | #405 | `feature/m1-pptx-package` | `main` | m1.s2-s3 | `[check]` | merged 2026-12-15 | root |
| 2 | #406 | `feature/m1-pptx-wiring` | `feature/m1-pptx-package` | m1.s4 | `[check]` | merged 2026-12-15 | root |
| 3 | #408 | `feature/m2-pptx-fidelity` | `main` | m2.s1-s4 | `[check]` | merged 2026-12-15 | root |
| 4 | #407 | `feature/m3-pptx-surfaces` | `main` (retargeted) | m3.s1-s3 | `[check]` | merged 2026-12-15 (with the lockfile fix) | root |

PR 1 adds a direct dependency (`fflate`, already in the lockfile through `@nowline/share-link`), so it sits on the dependency floor. PR 1 is inert: nothing imports the package until PR 2. PR 3 changes the pptx determinism hashes PR 2 adds, on purpose: they are new in this plan, and PR 3's body names the bump. PR 3 and PR 4 are independent chains on top of PR 2.

## Decision log

- 2026-12-15, m1.s1: pptx reads the portable SVG, not PDF's font-pinned one, so it needs no fonts and runs in the browser.
- 2026-12-15, m1.s1: text is fixed Arial, not the theme's `+mn-lt`. Measured over 3,535 labels, Arial is narrower than the 0.58 em estimate and than the PNG's DejaVu at every percentile; a theme font pasted into another deck has no width bound.
- 2026-12-15, m1.s1: every coordinate is baked to absolute slide EMU and groups carry no child transform, because PowerPoint doesn't scale text or line widths through a group.
- 2026-12-15, m1.s1: fixed pages scale the roadmap up as well as down (PDF only scales down), so the deck lands at display size. Measured at 16:9: median k 1.02, 43 of 83 renders at 1:1 or more.
- 2026-12-15, m1.s1: the zip's `mtime` is the generated date built with the local-time constructor at noon, because fflate encodes DOS time with local getters (a UTC date gave four hashes across four zones).
- 2026-12-15, m1.s1: dropped elements report through `inputs.onNotice` (lossy-artifact notices), not `onWarning`, so `--strict` doesn't fail on them.
- 2026-12-15, after the run: text boxes are sized to the measured Arial width (bold-aware) plus 5 %, at the size each run is written (after the 1 pt clamp, and a footnote superscript at its 1.6× size), not the 0.58 em estimate, because Google Slides ignores `wrap="none"` and wrapped the attribution's bold "now" as "no" / "w". `@nowline/layout` moved to `devDependencies` (only the tests use it now). The attribution's red bar still sits at a fixed offset, so a font wider than the renderer's estimate draws the "w" into it in every format; see `specs/milestones.md` "Rendering candidates (unscheduled)".

## Deviations

- 2026-12-16, m4.19 PR 4 ([`paged-export.md`](./paged-export.md) D6, D7): the deck is no longer always one slide. A tall roadmap splits onto as many slides as keep its labels at 8 pt or more, one SVG per slide at a shared scale, with no flag (`--pages` is PDF's and an error with pptx). A one-slide deck is byte-identical to before.
- 2026-12-15, m4.19 pr4.s2 ([`paged-export.md`](./paged-export.md) D5): `--page-size` for pptx takes the slide names and ratios (`widescreen`, `16:9`, `standard`, `4:3`, `16:10`, `google`, `W:H`) and no longer the PDF presets, and a slide has no orientation, so a portrait `WxH` such as `7.5x10in` is now a portrait slide where `layoutSlide` used to turn it landscape. `PptxOptions` lost `orientation`, and `marginPt` became `margin` (1 to 4 lengths or a named margin). Default output is byte-identical: `widescreen` is exactly 960 × 540 pt and `blank` 36 pt.
- 2026-12-15, m2 check-in: PowerPoint for Mac opened `dependencies.pptx` with a repair prompt (it looked right after repair). Cause: `ppt/viewProps.xml` had an empty `<p:normalViewPr/>`, which ECMA-376 `pml.xsd` requires to hold `p:restoredLeft` and `p:restoredTop`; LibreOffice, the only consumer the run could execute, ignores it. The template came from m1, so decks from `main` prompt until #408 lands. #408 fixes it with a regression test, and all 89 fixtures' decks plus a PNG-logo deck pass the ECMA-376 transitional XSDs. Retrospective: no gate validates the parts against the schema; LibreOffice is too lenient to stand in for PowerPoint. Proposed follow-up (Owner's call, it adds the XSDs and an XSD validator as dev dependencies): a corpus test that validates every part of every fixture's deck.
- 2026-12-15, m2.s3-s4: rotation and skew are allowed only inside a nested `svg` (icon or logo); raster logos stretch to their box (the renderer already sizes it to the image's aspect); gradient `stop-opacity` is ignored; `make pptx-preview` takes `FILE=`, `NOW=` and `PPTX_PREVIEW_DIR=`; `determinism/cli-surface.ts` gained the `pptx` extension (its CLI leg named temp files `.undefined`). #408 carries the same lockfile repair as #407 so it builds on its own.
- 2026-12-15, after #406 merged: `main` went red. #406 was merged after #405's squash but before its branch had `main` merged in, so the squash carried #405's lockfile hunk a second time and `pnpm-lock.yaml` held the `packages/export-pptx` importer twice (frozen install fails). #407 fixes it (one importer, plus `export-pptx`'s `@types/node` and `vitest` moved to #391's versions). #406's CI had run against its old base, so no check saw the post-squash merge. For the rest of the run, every stacked PR gets `main` merged in and CI green on the retargeted base before it's offered for merge; branch protection's "require branches to be up to date" would enforce it repo-wide (the Owner's call).
- 2026-12-15, m2.s2: a baseline-shifted run (the footnote superscript) is drawn at 1.6× its size, because LibreOffice draws shifted runs at about 58 % and the numbers were unreadable. PowerPoint shrinks to about two thirds, so there they may come out slightly large; the m2 check-in decides (one constant, `SHIFTED_RUN_SCALE`). A `g[data-id]` inside an `a` carries `hlinkClick` on the group as well as its shapes.
- 2026-12-15, m3.s2: VS Code's `buildCliArgs` passes `--page-size`, `--orientation` and `--margin` for pptx as well as pdf, so a `cliPath` override sizes slides like the in-process path; the PDF settings' descriptions (and MCP's `pageSize`/`orientation`/`marginPt`) now say they size slides too. m3.s3's m4.18 entry depends on m2c, m3e, m4.8, m4.16 and m4.17.
- 2026-12-15, m1.s4: `PageSizeParseError` maps to `InputError` (exit 2) for pptx only; PDF keeps exit 3 for an oversized margin, which an existing test pins. The worker also found format lists the step text missed (`specs/principles.md`, `specs/cli-distribution.md`, `specs/releasing.md`, `packages/renderer/README.md`, `packages/cli/man/nowline.5` and its French page, `scripts/smoke-binary.sh`) and updated them. The `added` fragment says shadows, arrowheads, hatching, links and logos aren't drawn yet; m2 edits that sentence in the same fragment rather than adding a new one.
- 2026-12-15, m1.s2: `fflate` pinned exactly at 0.8.3 (share-link takes `^0.8.3`), because byte determinism depends on the deflate implementation; `src/path.ts` split out of `translate.ts` for size. PR 1 carries no changelog fragment and the `no-changelog` label: nothing is user-observable until PR 2.
- 2026-12-15, root: the `personal-plan-orchestrate` playbook isn't installed in the root's cloud session, so the root runs the plan from this spec alone. Workers are in-session subagents by tier: [deep] on Opus, [exec] on Sonnet, [fast] on Haiku; the root reviews every worker's diff, runs `make pre-push` itself, and owns this spec.

## Check-in queue

- m1 (2026-12-15): PRs #405 (package) and #406 (CLI wiring, review images in its body) are done: CI gate and Changelog green, no conflict. Merge #405, then #406. Both marked ready by the Owner 2026-12-15. #405's Windows cell failed once on `perf.test.ts` (layout of a dense roadmap, fastest of 15 samples 105 ms against a 100 ms budget; the PR touches neither layout nor the renderer); its one re-run is in flight.
- m3 (2026-12-15): #407 (MCP and VS Code, plus the lockfile fix that turns `main` green) is ready to merge once its CI is green. Merge it before #408.
- m2 (2026-12-15): #408. Open the four review decks (sent in the session; `dependencies`, `style-icons`, `waves-parallel-group`, `entity-links`) in PowerPoint on Mac or Windows and upload one to Google Slides. Check: no repair prompt; bars, groups (Selection Pane names like `item:api`) and text editable; footnote superscript size (`SHIFTED_RUN_SCALE` 1.6 is tuned for LibreOffice); links clickable in `entity-links`; bold item titles acceptable (weight 600 maps to bold; the PNG export draws them regular).

## Design

Settled by m1.s1 (2026-12-15). Every count below was measured over the renderer's portable SVG (`nowline <file> -f svg`, the `portableSvg()` the kernel makes) for the 83 renders in `scripts/lib/render-manifest.mjs` (77 sources, with their theme and `now`) plus the 12 `.nowline` files the manifest skips (7 include children under `examples/nested/` and `examples/waves-program/`, 5 `tests/` files), 95 SVGs in all; every one of the 89 files renders standalone. The measuring scripts live in `.scratch/pptx-m/` (gitignored); a LibreOffice 24.2 prototype in `.scratch/pptx-proto/` checked the part list, the fflate zip, the text-box baseline and the anchor overflow.

### Input and pipeline

- pptx reads the **portable SVG**, as svg and html do. PDF reads the font-pinned SVG (`rasterSvg(fonts)`), which differs only in `font-family` values; pptx ignores those values except to spot a mono family, so it needs no `inputs.fonts` and runs in the browser.
- `translate.ts` parses the SVG into a tree, walks it in document order with a computed-style stack, and emits DrawingML shape XML. It knows nothing about slides, parts or zips: `index.ts` gives it the EMU mapping and callbacks for relationship ids.
- Every coordinate is baked to absolute slide EMU. A DrawingML group never carries a child transform (`chOff` = `off`, `chExt` = `ext`), because PowerPoint doesn't scale text or line widths through a group transform. So font sizes and stroke widths come out exact.

### Element map

The m2 entries (and `title`) are known: m1 skips them with no notice. Any element name not in this table, wherever it is, is dropped with its subtree and gives one `onWarning` notice per element name. It never throws. An element in `defs` is never drawn; m2 reads it by id.

| SVG element (count / files of 95) | DrawingML | When |
|---|---|---|
| root `svg` (95/95) | the canvas: `width`/`height` (else `viewBox`) give the content size; not a shape | m1 |
| the first drawn root element after `defs`, when it is a `rect` covering `0,0,W,H` (95/95; absent under `--background none`) | a shape named `background`, and also `p:bg` solid fill, so the margins match the theme (dark fixtures). With none of it, the slide has no `p:bg` and no `background` shape, and the deck's own background shows through; no other rect is taken for it | m1 |
| `g[data-id]` (1,744/95; 920 nested in another) | `p:grpSp` (see Grouping) | m1 |
| `g` without `data-id` (715: 573 `data-layer` only, 95 `transform`, 47 `inline-date-pin`) | flattened into its parent, with its transform baked in | m1 |
| `a` (117/95: 95 attribution, 22 link tiles) | flattened in m1. In m2, `a:hlinkClick r:id` on the `p:cNvPr` of every shape inside it, plus an external hyperlink relationship | m1 / m2 |
| `rect` (2,519 main + 52 in icons) | `p:sp` with `prstGeom rect`; with `rx` > 0 (1,704; always `rx` = `ry`; 232 are pills), `roundRect` with `adj` = round(min(r, min(w,h)/2) / min(w,h) × 100000) | m1 |
| `line` (1,326 main, 0 diagonal) | `p:cxnSp` with `prstGeom line`: `off` = min corner, `ext` = abs(Δ), `flipH`/`flipV` when x2 < x1 or y2 < y1 | m1 |
| `circle` (846 main) | `p:sp` with `prstGeom ellipse`, box (cx−r, cy−r, 2r, 2r) | m1 |
| `path` (483 main) | `p:sp` with `a:custGeom` (see Paths) | m1 |
| `polygon` (0 main, 4 in icons) | `custGeom`: moveTo the first point, lnTo the rest, close | m1 (first used by icons in m2) |
| `text` (4,222 main + 1 in a logo) | a text box (see Text boxes) | m1 |
| `tspan` (62/15) | m1: its characters join the parent's single run. m2: runs or boxes (see Text boxes) | m1 / m2 |
| `title` (153/31) | m2: `descr` (alt text) on the `p:cNvPr` of its `g[data-id]` group (106), or else of every shape its parent `g` yields (47 `inline-date-pin`) | m2 |
| `defs` (95/95) | not drawn | - |
| `data-shadow="subtle"` or `"hard"` on a shape (the renderer draws a shadow as copies in a `<g data-layer="shadow">` before the shape, which the export skips; it once drew an SVG filter, `feGaussianBlur` and friends) | `a:effectLst/a:outerShdw`: `blurRad` = 2σ, `dist` = hypot(dx,dy), `dir` = atan2(dy,dx) in 60000ths of a degree, black at `alpha` = opacity × 100000, `rotWithShape="0"`; the numbers are `SHADOW_PARAMS` in `@nowline/layout` (subtle: 0,1 px, σ 1.5, 0.2; hard: 2,2 px, σ 0, 0.45); lengths go px to EMU. A logo's own `filter` has no form and is dropped with a notice | m2 |
| `marker` + its `path` (95/95; `marker-end` on 16 paths) | `a:tailEnd type="triangle" w="lg" len="lg"` (`markerWidth` 7 is in stroke widths; `lg` is the largest) | m2 |
| `pattern` + its `line` (11/11; `fill="url(#…)"` on 47 shapes, none stroked) | `a:pattFill prst="wdUpDiag"`: the line's stroke color at its `opacity` as `fgClr`, transparent white as `bgClr`. In m1 the fill counts as none, so these 47 shapes are invisible and not emitted | m2 |
| nested `svg`, icon (102 in 30 files: `x y width height viewBox style="color:…"`) | `p:grpSp` named `<layer>:icon`. Its children go through the viewport transform (viewBox to x/y/width/height, `xMidYMid meet` by default), baked in. `currentColor` resolves from the nearest `style="color:#hex"` | m2 |
| nested `svg`, logo (2: `data-layer="logo"`, `overflow="hidden"`, wrapping the sanitized `<svg>`) | `p:grpSp` named `logo`, same viewport rule. An inner `svg` with no size fills its parent's viewport. Clipping is ignored | m2 |
| `image` (0 in corpus; the renderer emits it for PNG, JPEG and WebP logos) | `p:pic` with its bytes at `ppt/media/image<N>.png\|jpeg`. WebP is dropped with a notice | m2 |
| logo-only sanitizer elements: `ellipse`, `polyline` | `prstGeom ellipse` / open `custGeom` | m2 |
| `linearGradient`/`radialGradient`/`stop` | as a fill: the first `stop`'s color, solid | m2 |
| `clipPath`, `mask`, `use`, `symbol`, other `fe*` | dropped with a notice; `desc` is skipped silently | m2 |

**Paint and style.** Fill, stroke, `stroke-width`, `fill-opacity`, `stroke-opacity`, the `font-*` attributes, `text-anchor` and `color` are inherited down a computed-style stack. The renderer sets none of them on a `g`, but logos may. SVG defaults apply: `fill` #000000, `stroke` none, `stroke-width` 1. A paint value is `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa` (`a:srgbClr`, uppercase; the alpha digits become an `<a:alpha>` that multiplies with `fill-opacity`, `stroke-opacity` and `opacity`, so an author's `bg:#2563eb80` or `text:#0008` draws translucent), `none` or `transparent` (no fill or `a:ln/a:noFill`), or, from m2, `currentColor`. Any other value counts as none and gives one notice per distinct value. `fill-opacity` and `stroke-opacity` (m1) become `<a:alpha val="round(o × 100000)"/>`. `opacity` multiplies into both (m2; 99 rects at 0.55). A shape with neither fill nor stroke isn't emitted. Inside `p:spPr` the order is: xfrm, geometry, fill, `a:ln` (always written; `a:noFill` when there's no stroke), then `effectLst`. m2 adds `cap="rnd"` for `stroke-linecap="round"` and `a:round` for `stroke-linejoin="round"`. A `stroke-dasharray` (m2: line 195, path 63, rect 10) divided by the stroke width that equals a preset ratio (`sysDot` 1:1, `sysDash` 3:1, `dot` 1:3, `dash` 4:3, `lgDash` 8:3) becomes that `a:prstDash`. Otherwise it becomes `a:custDash` with `<a:ds d sp>` = round(len / width × 100000).

**Transforms.** One kind occurs: `translate(N N) scale(N)`, 95 times, on the attribution's inner `g`. m1 composes `translate` and `scale` (uniform or not) into a current transform matrix (CTM) and bakes it into every descendant. This applies equally to flattened `g`s and to groups. Font size and stroke width are multiplied by s = sqrt(abs(det)) of the CTM. m1 drops an element carrying `rotate`, `skewX`, `skewY` or `matrix` with its subtree and gives one notice per function name. m2.s3 lifts that for logo content: points are mapped through the full affine (`rect` and `circle` become custGeom first), and text under rotation or skew is dropped with a notice.

**Caption clip.** A `g[data-layer="caption-clip"]` whose `clipPath` child holds one plain `rect` is a caption the cut slices ([`render-from.md` D12](./render-from.md)). DrawingML has no clipping, so inside it the translator keeps the whole characters of each text that lie inside the rect's x range (no ellipsis) and drops, whole, a non-text shape whose box isn't wholly inside it: the item and meta icons (an icon is its nested `svg` group, kept or dropped as one), the capacity icon and the spilled status dot. A `clip-path` anywhere else is still ignored with a notice.

### Grouping and naming

- `g[data-id]` becomes `p:grpSp` named `<layer>:<data-id>`, where `<layer>` is the `data-layer` of the `g` itself or of its nearest ancestor that has one. Without one, the name is `group:<data-id>`. 53 wave segments have no `data-layer` of their own and come out as `wave-strip:<id>`. Its `xfrm` is the union of its children's boxes, with `chOff`/`chExt` equal to `off`/`ext`.
- A group whose children all drop out isn't emitted. None does in the m1 corpus, so the s3 check (group count = `data-id` count) holds.
- Z-order is document order: `spTree` children in SVG order, the first at the back.
- Shape ids: translate builds the shape tree first and assigns ids while serializing, pre-order in document order, from `firstId` (2 on a slide; id 1 is the `spTree`'s own `nvGrpSpPr`). A group takes its id before its children. No gaps; the same SVG always gives the same ids.
- Names of non-group shapes: `<svg element> <id>` (`rect 12`, `line 13`, `text 14`, `path 15`, `circle 16`), plus `background` (above), `<layer>:icon` and `logo`. Names are XML-attribute-escaped.

### Units and slide size

| Quantity | Rule |
|---|---|
| content size | Wpt = svgWidth × 0.75, Hpt = svgHeight × 0.75 (96 dpi) |
| page | `parsePptxPageSize` from export-core, `pageSize ?? widescreen` (960 × 540 pt, 13 1/3 × 7.5 in), the slide as written with no orientation (`3:4` is portrait), then the margin: `margin ?? 'blank'` (36 pt each side), a named margin resolved against the slide (`resolveMargin`; Google's layouts on a `google` slide), then `validateMargin`. Sizes, ratios and named margins: [`paged-export.md` D5](./paged-export.md#d5-lengths-sizes-and-margins-pr-4-pr-2-keeps-todays-grammar) (m4.19) |
| fixed page | k = min((pageW − l − r)/Wpt, (pageH − t − b)/Hpt), scaling **up or down** (a deliberate departure from PDF's `fitContent`, which never upscales), centered in the area inside the margins. The upscale is the point: PowerPoint can't grow text with a group, so the export lands at display size. Measured at 16:9: k max 2.92, median 1.02; 43 of 83 renders fit at 1:1 or more; min 0.06 (`examples/long.nowline`, 10,456 px tall). A fixed page outside 1–56 in in either dimension throws `PageSizeParseError` |
| `--page-size content` | k = min(1, (4032 − l − r)/Wpt, (4032 − t − b)/Hpt), where 4032 pt = 56 in, PowerPoint's maximum. slide = scaled content + the margins, raised to at least 72 pt (1 in) with the content centered. A named margin's fractions size the slide instead: slide width = scaled content width / (1 − left − right fractions), and likewise the height |
| `--page-break <ids>` | not a translator input: the kernel plans the slides, one SVG per slide, and each listed swimlane starts a new slide ([`paged-export.md`](./paged-export.md) D6, forced breaks); pptx needs no `--pages`, but a fixed `--page-size`, not `content` |
| slide | `p:sldSz cx/cy` = round(pt × 12700), with no `type` attribute |
| coordinates | emuPerPx = 9525 × k. X(px) = round(offXemu + px × emuPerPx), and likewise Y. A box's ext = X(right) − X(left): endpoints are rounded, not lengths, so adjacent shapes stay flush |
| stroke | `a:ln w` = round(sw × s × emuPerPx), at least 1 when sw > 0 |
| font | `sz` = round(fs × s × emuPerPx / 127) in hundredths of a point (= fs × 0.75 × k × 100). Clamped to 100–400000; any clamp gives one notice per export, suggesting `--page-size content` (`long.nowline` hits it at 16:9) |

Every number written to XML is an integer, so the output never depends on float formatting.

### Text boxes

- **Font: a fixed `Arial`** on every run (`<a:latin typeface="Arial"/>`). The theme's major and minor fonts are Arial too, so text a user adds matches. Measured over 3,535 sans labels, actual width ÷ the layout's 0.58 em estimate is p50/p90/p99 = 0.90/1.15/1.25 for Arial (Liberation Sans metrics), 0.80/1.05/1.14 for Calibri (Carlito), and 1.05/1.29/1.40 for DejaVu Sans, which is what the PNG and PDF exports draw with.
  - Arial is narrower than the PNG at every percentile, so a label that fits in the PNG fits in the deck. It ships with PowerPoint (Windows and Mac) and Google Slides, and LibreOffice substitutes the metric-compatible Liberation Sans.
  - The theme minor font (`+mn-lt`) is rejected: pasted into another deck, the text takes that deck's font, whose width nothing bounds, and with `wrap="none"` an overflow spills across neighboring bars.
  - Calibri is rejected: it reads visibly smaller than the PNG.
  - Mono text (13 labels): `Courier New` (m2).
- **Geometry.** In px after the CTM: fs = font-size × s, and (bx, by) = the CTM applied to (`x`, `y`) (first value of a list); `by` is the baseline. `dominant-baseline` never occurs. w = 1.05 × the sum, over the runs, of each run's width in the font it names at the size it is written (after the clamp below, and a shifted run at its 1.6× size) (`src/font-width.ts`): Arial advances (Liberation Sans 2.x metrics, regular or bold by `b`) for U+0020 to U+00FF and the punctuation the renderer draws, 0.6 em a character for Courier New, 0 for combining marks, zero-width joiners and variation selectors, and 1 em for any other character. Until 2026-12-15 it was the layout's flat estimate (content.length × fs × 0.58), which Google Slides exposed: Slides ignores `wrap="none"` and wraps at the box edge, so a short bold label wider than 0.58 em a character ("now" in the attribution mark is 2.0 em against 1.74 em, "MVP" 2.17 em) broke onto a second line.

  | `text-anchor` (absent 2,965, middle 1,173, end 83, start 2) | box left | `a:pPr algn` |
  |---|---|---|
  | start / absent | bx | `l` |
  | middle | bx − w/2 | `ctr` |
  | end | bx − w | `r` |

  The box top is by − 0.905·fs and its height is 1.15·fs. 0.905 is Arial's ascender (1854/2048); 1.15 is its hhea line height ((1854 + 434 + 67)/2048). In the LibreOffice prototype the baseline lands on the SVG baseline. With `wrap="none"`, a centered label overflows the box evenly on both sides and an end-anchored one overflows to the left, so the anchor point holds however wide the real font is. That holds in PowerPoint and LibreOffice; Google Slides ignores `wrap="none"`, which is why w is the measured width rather than an estimate.
- **XML.** `p:sp` with `<p:cNvSpPr txBox="1"/>`, `prstGeom rect`, `a:noFill`, `<a:ln><a:noFill/></a:ln>`. Then `<p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t" rtlCol="0"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr algn="…"/><a:r><a:rPr sz="…"><a:solidFill>…</a:solidFill><a:latin typeface="Arial"/></a:rPr><a:t>…</a:t></a:r></a:p></p:txBody>`. No `lang` and no run-level hyperlinks. East Asian and complex scripts fall back to the theme's empty `ea`/`cs` faces, which means the application default.
- **Content.** XML entities are decoded (the corpus has only `&quot;` and `&amp;`). Tabs and newlines become spaces, runs of spaces collapse to one, and the ends are trimmed (SVG's default `xml:space`). Empty content means no shape. The text is re-escaped (`& < >`) in `a:t`.
- **Styled runs (m2).** `font-weight` ≥ 600 sets `b="1"` (600 appears 1,628 times, 700 307 times), `italic` sets `i="1"`, and a mono family sets Courier New. A `tspan` with an absolute `x` or `y` (3 occurrences, owner columns) starts a new text box at its own anchor. The text before it is its own box, and whitespace-only text between segments is dropped. Every other `tspan` is a run in the same paragraph, with its own `fill`, `sz`, `b` and `i`:
  - `dy` sets `baseline` = round(−dy / parent fs × 100000). This is the footnote superscript, `dy="-5"` at 10 px, giving +50000; `dy` only appears on a last child.
  - `dx` (54 occurrences, the `×` count suffix at 6.6 px and the superscript gap at 2 px) becomes a leading run of n = max(1, round(dx / (0.278 × fs))) U+0020 spaces at the run's size. 0.278 em is Arial's space advance. Real-font flow beats an estimated box position here.

### Paths

- **Commands.** The main drawing uses only absolute `M L H V Q A Z` plus `z` (M 529, L 664, H 364, V 418, Q 54, A 196, Z 269, z 36). 38 paths have 2 or 4 subpaths. Relative `m l h v a c z` and `C` occur only inside icons (M 89, a 132, v 66, C 16, c 16, …), and S/T don't occur at all.
- **Parser.** It handles all of `MmLlHhVvCcSsQqTtAaZz`: implicit repeats (extra pairs after `M` are `L`), compact numbers (`-3.48`, `.67-.01`, `1.17`) and arc flags packed as single digits (`0 011`). Logos (m2) bring the rest, which is why S/T reflection is in it.
- **Mapping.** One `a:path` per `d`, with one `a:moveTo` per subpath. `L`/`H`/`V` become `lnTo`. `C` becomes `cubicBezTo`. `Q` is raised to cubic exactly (c1 = p0 + ⅔(q − p0), c2 = p + ⅔(q − p)), so every curve is a `cubicBezTo`, the form every consumer supports. `Z`/`z` become `close`. `polygon`, `polyline` and m2's transformed rect and circle reuse the same builder.
- **Arcs.** Endpoint-to-center conversion per SVG 1.1 appendix F.6.5: radii scaled up when Λ > 1, x-axis rotation φ applied. Split into n = ceil(abs(Δθ) / 90°) segments, each a cubic with handle length (4/3)·tan(δ/4)·r. An arc with rx or ry = 0 becomes `lnTo`; one ending at its start point is skipped. In the corpus every arc has φ = 0 and r ≤ 10 px, but the general form costs nothing.
- **Coordinate space.** All points are computed in px floats and mapped through the CTM and the slide mapping, X()/Y() above, to absolute EMU. The shape's `off`/`ext` is the box around every resulting point, anchors and control points. That is a superset of the curve and needs no root-finding. Each point is written relative to `off` as an integer EMU, with `<a:path w="cx" h="cy">` equal to the ext, so path units are EMU 1:1. `cx`, `cy`, `w` and `h` are clamped to at least 1: a horizontal dependency arrow (`M250 231 H324`) has zero height, and w = 0 or h = 0 divides by zero in consumers.
- **Geometry XML.** `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="l" t="t" r="r" b="b"/><a:pathLst><a:path w h>…</a:path></a:pathLst></a:custGeom>`. Trig goes through `Math.*`; the browser determinism leg runs Vitest browser mode in Chromium, the same V8 as Node.

### Packaging

With one slide the zip holds 16 parts, in this order (entry order = insertion order into the object passed to `zipSync`):

| # | Part | Content type (Override unless noted) |
|---|---|---|
| 1 | `[Content_Types].xml` | - (Defaults: `rels` = `application/vnd.openxmlformats-package.relationships+xml`, `xml` = `application/xml`; m2 adds `png` = `image/png`, `jpeg` = `image/jpeg` when used) |
| 2 | `_rels/.rels` | (Default rels) |
| 3 | `docProps/core.xml` | `application/vnd.openxmlformats-package.core-properties+xml` |
| 4 | `docProps/app.xml` | `application/vnd.openxmlformats-officedocument.extended-properties+xml` |
| 5 | `ppt/presentation.xml` | `application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml` |
| 6 | `ppt/_rels/presentation.xml.rels` | (Default rels) |
| 7 | `ppt/slideMasters/slideMaster1.xml` | `…presentationml.slideMaster+xml` |
| 8 | `ppt/slideMasters/_rels/slideMaster1.xml.rels` | (Default rels) |
| 9 | `ppt/slideLayouts/slideLayout1.xml` | `…presentationml.slideLayout+xml` |
| 10 | `ppt/slideLayouts/_rels/slideLayout1.xml.rels` | (Default rels) |
| 11 | `ppt/slides/slide1.xml` | `…presentationml.slide+xml` |
| 12 | `ppt/slides/_rels/slide1.xml.rels` | (Default rels) |
| 13 | `ppt/theme/theme1.xml` | `application/vnd.openxmlformats-officedocument.theme+xml` |
| 14 | `ppt/presProps.xml` | `…presentationml.presProps+xml` |
| 15 | `ppt/viewProps.xml` | `…presentationml.viewProps+xml` |
| 16 | `ppt/tableStyles.xml` | `…presentationml.tableStyles+xml` |
| (m2) | `ppt/media/image<N>.<ext>` | (Default per extension) |

**Relationships.** `R` is `http://schemas.openxmlformats.org/officeDocument/2006/relationships/`.

| Rels part | Ids |
|---|---|
| `_rels/.rels` | rId1 `R officeDocument` → `ppt/presentation.xml`; rId2 `http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties` → `docProps/core.xml`; rId3 `R extended-properties` → `docProps/app.xml` |
| `presentation.xml.rels` | rId1 `slideMaster` → `slideMasters/slideMaster1.xml`; rId2 `slide` → `slides/slide1.xml`; rId3 `presProps`; rId4 `viewProps`; rId5 `theme` → `theme/theme1.xml`; rId6 `tableStyles`. With N slides (m4.19), rId2 to rId(N+1) are the slides and the four after them shift up; `sldIdLst` ids run 256 upward, `app.xml` says `<Slides>N</Slides>`, and each `slide<n>.xml` and its rels follow the layout parts in order (`ooxml.ts` `partOrder`) |
| `slideMaster1.xml.rels` | rId1 `slideLayout` → `../slideLayouts/slideLayout1.xml`; rId2 `theme` → `../theme/theme1.xml` |
| `slideLayout1.xml.rels` | rId1 `slideMaster` → `../slideMasters/slideMaster1.xml` |
| `slide1.xml.rels` | rId1 `slideLayout` → `../slideLayouts/slideLayout1.xml`. From m2, rId2 upward go to each distinct hyperlink URL (`R hyperlink`, `TargetMode="External"`; the `Target` is percent-encoded to a valid URI by `uriTarget`, so a `link:` with a space, `|` or non-ASCII text doesn't make PowerPoint offer a repair, and a valid URL is written unchanged) and each distinct image (`R image` → `../media/image<N>.<ext>`; one media part per distinct bytes, shared by every slide that draws it), in first-occurrence document order, handed out by the callbacks `index.ts` passes to translate |

**Part contents.** Each part starts with `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` and a newline and is UTF-8 encoded. The namespaces are `a`, `r` and `p` on every PresentationML root.

- `presentation.xml`: `sldMasterIdLst` (`id="2147483648" r:id="rId1"`), `sldIdLst` (`id="256" r:id="rId2"`), `sldSz`, `<p:notesSz cx="6858000" cy="9144000"/>` (required by the schema), and `<p:defaultTextStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:defaultTextStyle>`.
- Master:
  - an empty `spTree`;
  - `clrMap` mapping `bg1`=lt1, `tx1`=dk1, `bg2`=lt2, `tx2`=dk2, the 6 accents, `hlink` and `folHlink`;
  - `sldLayoutIdLst` (`id="2147483649" r:id="rId1"`);
  - a minimal `txStyles` (title, body and other styles, each with one `lvl1pPr/defRPr`).
- Layout: `type="blank" preserve="1"`, `cSld name="Blank"`, an empty `spTree`, `<a:masterClrMapping/>`.
- Slide: `cSld` (the `p:bg` from the background rect, `<a:effectLst/>` inside `bgPr`), then the `spTree` (`nvGrpSpPr` with id 1 and a zero `xfrm`, then the translated shapes), then `<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>`.
- Theme `Nowline`: an `srgbClr` color scheme (no `sysClr`), Arial major and minor fonts with empty `ea`/`cs`, and a `fmtScheme` with exactly 3 entries in each of `fillStyleLst`, `lnStyleLst`, `effectStyleLst` and `bgFillStyleLst`. PowerPoint repairs a theme with fewer.
- `presProps`: an empty `p:presentationPr`. `viewProps`: 100 % scale, origin 0,0, `gridSpacing 76200`. `tableStyles`: an empty `a:tblStyleLst` with the default `def` GUID `{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}`.
- PowerPoint doesn't strictly need `presProps`, `viewProps`, `tableStyles`, `app.xml`, `txStyles` or `defaultTextStyle`. They're tiny, every PowerPoint-written deck has them, and they remove guesswork about repair prompts. LibreOffice opens the set as is (checked). PowerPoint and Google Slides get checked at the m2 check-in; if either prompts, `txStyles`/`defaultTextStyle` content is the first suspect.

**`core.xml`.**
- `dc:title`: `options.title ?? (model.header.title || 'Nowline Roadmap')`.
- `dc:creator`: the author, omitted when there is none.
- `dcterms:created` and `dcterms:modified`, both `xsi:type="dcterms:W3CDTF"`, equal `YYYY-MM-DDT00:00:00Z` of the UTC date of `options.generated ?? inputs.today ?? 2026-01-05`. No source path and no `lastModifiedBy`. `ast.generated` doesn't exist: neither the grammar nor the AST has it, and xlsx really pins from `options.generated` (the kernel passes `inputs.today`), then `inputs.today`, then 2026-01-05.

`app.xml` holds `<Application>nowline</Application><Slides>1</Slides>` and no version.

**Zip.** `zipSync(parts, { level: 6, mtime, os: 0, attrs: 0 })` from fflate 0.8.3, the version already locked through share-link, with no `extra` and no `comment`. Keys are ASCII, so the UTF-8 flag stays clear. The keys hold the `/` paths, so no directory entries are written. Deflate in fflate is pure JS: same version, same input, same bytes.

The trap: fflate encodes `mtime` into a DOS time with *local-time* getters (`getFullYear()`, `getHours()`, …). A UTC `Date` therefore gives different bytes per time zone; measured: 4 hashes across UTC, Asia/Tokyo, America/Los_Angeles and America/Santiago. Pass `mtime = new Date(g.getUTCFullYear(), g.getUTCMonth(), g.getUTCDate(), 12, 0, 0)` instead, the generated date built with the local constructor: one hash across all four. Noon is used because local midnight doesn't exist on some zones' DST days. No post-pass like xlsx's `zip-normalize.ts` is needed.

### API

```ts
// packages/export-pptx/src/index.ts
export interface PptxOptions {
    pageSize?: PageSize | string;     // undefined: widescreen, 960 × 540 pt; a PDF preset throws
    margin?: PageMargin | string;     // undefined: 'blank', 36 pt each side (m4.19; was marginPt)
    generated?: Date;                 // core.xml + zip dates; then inputs.today, then 2026-01-05
    title?: string;                   // then model.header.title, then 'Nowline Roadmap'
    author?: string;                  // then model.header.author; omitted if none
    onWarning?: (message: string) => void; // lossy-translation notices; default: stderr, else console.warn (msproj's sink)
    pagedScale?: number;              // m4.19: a paged deck's shared scale (planPages); slides top-aligned
}
// One SVG: one slide, today's bytes. Several: one slide per SVG (m4.19 paged export).
export function exportPptx(inputs: ExportInputs, svgs: string | readonly string[], options?: PptxOptions): Promise<Uint8Array>;
// The fixed slide's printable area, for planPages; null for a `content` slide (never splits).
export function slideGeometry(options?: Pick<PptxOptions, 'pageSize' | 'margin'>): SlideGeometry | null;

// packages/export-pptx/src/translate.ts — no slide, part or zip knowledge
export interface TranslateOptions {
    emuPerPx: number;              // 9525 × k
    offsetX: number;               // EMU of SVG (0,0)
    offsetY: number;
    firstId?: number;              // default 2
    linkRel?: (url: string) => string;  // m2: returns an rId
    imageRel?: (bytes: Uint8Array, ext: 'png' | 'jpeg') => string; // m2
    onWarning?: (message: string) => void;
}
export interface TranslateResult {
    shapesXml: string;      // spTree children
    nextId: number;
    background?: string;    // RRGGBB of the background rect
    groupCount: number;
}
export function translateSvg(svg: string, options: TranslateOptions): TranslateResult;
```

- export-core has no `onWarning`. `RenderInputs` has `onWarning` (asset problems, promoted to errors under `--strict`) and `onNotice` (lossy-artifact notices; msproj's `onLossy` is wired to it). A dropped element is a lossy-artifact notice, so the kernel passes `onWarning: inputs.onNotice`, and `--strict` doesn't fail on it.
- Notices are collected during the walk and emitted once each, after it, in first-occurrence order. Examples: `pptx: dropped 3 <foo> elements: no PowerPoint equivalent`, `pptx: dropped 2 elements with transform rotate()`, `pptx: unsupported paint "rgb(1,2,3)" drawn as none`, `pptx: 412 text labels below PowerPoint's 1 pt minimum were set to 1 pt; try --page-size content`. A paged export's own notice comes from `planPages`, not the translator, once per export: `pptx: split into 2 slides to keep labels at 8 pt; --min-text-size 5 keeps one slide` (see [`paged-export.md`](./paged-export.md) D6 step 3 and 4).
- The kernel call: `exportPptx(exportInputs, await portableSvg(), { pageSize: inputs.pageSize, margin: inputs.margin, generated: inputs.today, onWarning: inputs.onNotice })`. Until m4.19 it also passed `orientation` and took `marginPt`; a slide now takes its shape from its size alone.
- The package is browser-safe: no `node:` imports. Its dependencies are `@nowline/export-core` (page helpers, types), `@nowline/layout` (`estimateTextWidth`) and `fflate`.

## Steps

### ✅ m1 - `nowline -f pptx` end to end

The CLI writes a deterministic one-slide deck of grouped, editable shapes for every `examples/` and `tests/` fixture, opening in PowerPoint, LibreOffice and Google Slides. Shadows, arrowheads, hatching, links and logos wait for m2.

#### ✅ s1 - [deep] Design note: the SVG to DrawingML contract

Checkpoint: the element mapping, units, slide sizing and text box geometry every later step builds on.

Write the design as a `## Design` section of this spec (the worker returns it; the root writes it). It settles, with the choice and why for each:

- **The element map** for the renderer's own output, measured over all rendered fixtures: `svg`, `g`, `rect`, `line`, `circle`, `path`, `polygon`, `text`, `tspan`, `a`, `title`, `defs`, `filter` (and its `fe*` children), `marker`, `pattern`, nested `svg` (icons, inline logos) and `image` (raster logos). Each row: the DrawingML it becomes (`p:sp` with `a:prstGeom` or `a:custGeom`, `p:cxnSp`, `p:grpSp`, `p:pic`, `a:effectLst`, `a:tailEnd`, `a:pattFill`, `a:hlinkClick`), or skipped, and in which milestone. Anything outside the map is dropped with one `onWarning` notice per element name, never a throw.
- **Grouping**: every `g[data-id]` becomes a `p:grpSp` named `<data-layer>:<data-id>` (`item:api`, `swimlane:backend`) so a user finds a bar in the Selection Pane; a `g` without `data-id` flattens into its parent. Z-order follows document order.
- **Units**: px to EMU at 96 dpi (9525 EMU/px), font px to pt (×0.75), both times the slide scale from Q3; PowerPoint's 56 in slide maximum caps a content-sized slide by scaling.
- **Text boxes**: placement from the SVG baseline `y`, `text-anchor` and font size (the ascent ratio to use), `wrap="none"`, no autofit, zero insets, so the layout's 0.58 em width estimate holds. The font name: the theme's minor font (`+mn-lt`, so the text follows the deck it's pasted into) or a fixed family (Arial, Calibri), weighed against overflow when a real font is wider than the estimate.
- **Paths**: the `d` commands the renderer emits (absolute and relative M, L, H, V, C, Q, A, Z) and how arcs become cubic Béziers in `a:custGeom`.
- **Packaging**: the OOXML part list (one master, one layout, one theme, one slide), stable part order, `docProps/core.xml` dates pinned from `ast.generated`, then `inputs.today` (as `export-xlsx` does), and the zip written by `fflate`'s `zipSync` with every entry's mtime fixed and no extra fields, so no post-pass like xlsx's `zip-normalize.ts` is needed.

Done when the section is in this spec and every later step's text still holds under it (the root fixes any that doesn't and logs it).

#### ✅ s2 - [exec] Package scaffold, OOXML parts and the deterministic zip

New package `packages/export-pptx`, modeled on `packages/export-xlsx`: `package.json` (`@nowline/export-pptx`, `repository.directory` set for npm provenance, deps `@nowline/export-core`, `@nowline/layout`, `fflate`), `tsconfig.json`, `vitest.config.ts`, `README.md`, `src/index.ts` exporting `exportPptx(inputs: ExportInputs, svg: string, options): Promise<Uint8Array>`, `src/ooxml.ts` (the parts, as string templates), `src/zip.ts`. Browser-safe: no `node:` imports. Add the package to the `pack` and `publish-npm` lists in `Makefile` and to `specs/releasing.md` (the package count and the `npm view` checklist).

Checks, in `packages/export-pptx/test/`: the zip holds exactly the parts the design lists, every relationship target exists, `[Content_Types].xml` covers every part; two exports of one input are byte-identical; `core.xml` dates come from `options.generated` (the kernel passes `inputs.today`), then `inputs.today`, then the fixed 2026-01-05, never the clock (a test that fakes the clock to two values and gets one output); exports under `TZ=UTC` and `TZ=America/Santiago` are byte-identical (fflate's local-time `mtime` trap, see Design: Packaging).

#### ✅ s3 - [exec] The translator: shapes, lines, paths, text, groups

`packages/export-pptx/src/svg-parse.ts` (a small parser for the renderer's own well-formed output, or the renderer's sanitizer tokenizer if it can be exported without widening the renderer's API) and `src/translate.ts`: `rect` (rounded by `rx` as `roundRect` with its adjust value), `line` (a straight connector), `circle` (`ellipse`), `path` and `polygon` (`a:custGeom`), `text` (a text box per s1), `g[data-id]` (a group), `transform` translate and scale. Fill and stroke from the renderer's hex colors, `transparent` and `none`; `stroke-width` in EMU; `fill-opacity` and `stroke-opacity` as alpha; a `tspan`'s characters join its text's single run (m1). `src/index.ts` places the translated tree on the slide at the s1 scale.

Checks: a unit test per element kind on the XML it produces; a corpus test that renders all 89 `.nowline` files under `examples/` and `tests/` (they all render standalone), translates it, and asserts each visible SVG element became one shape or is on the design's m2 list, with no notice for any m1 element; the group count equals the SVG's `data-id` count.

#### ✅ s4 - [exec] Wire the kernel, the CLI and the gates

- `packages/export/src/index.ts`: `ExportFormat` gains `'pptx'`, exported from the portable SVG as svg and html are (no `inputs.fonts` needed), passing `pageSize`, `orientation`, `marginPt`, `generated: inputs.today` and `onWarning: inputs.onNotice` (Design: API); "eight" becomes "nine" in its comments. `packages/export/package.json` takes the dependency.
- CLI: `packages/cli/src/cli/formats.ts` (format, binary set, `.pptx` extension, aliases `powerpoint` and `ms-powerpoint`, matching `excel` and `ms-excel`), `help.ts`, `src/commands/render.ts` (its binary set), `packages/cli/package.json`; a test in `packages/cli/test/cli/formats.test.ts` and an integration case beside the xlsx one in `packages/cli/test/integration/cli.exports.m2c.test.ts`.
- Man pages: `packages/cli/man/nowline.1` and `man/fr/nowline.1`, restamped (the steward skill's translated-man-page rule).
- Gates: `packages/integration-tests/determinism/spec.ts` adds `pptx` to `NODE_FORMATS` and `BROWSER_FORMATS`, `hashes.json` gains the new entries (new goldens, none changed); `packages/integration-tests/test/browser-bundle.test.ts` bundles `export-pptx`.
- Page size: `--page-size`/`--orientation`/`--margin` now cover pptx (defaults 13.333 × 7.5 in, landscape, 36 pt) in `help.ts`, `specs/cli.md` and the man pages; the `.nowlinerc` `pdfPageSize` key sizes slides too; a slide outside 1–56 in throws `PageSizeParseError`, mapped to `InputError` like the other page-size errors.
- Docs: `specs/cli.md` (format list, extension table, binary list, page-size text), `specs/export-determinism.md` (nine formats, eight in the browser), `README.md` and `packages/cli/README.md` format lists, a `.changelog/<branch-slug>.txt` `added` fragment.
- Review images: render three fixtures (`examples/dependencies.nowline`, `tests/style-icons.nowline`, `tests/waves-parallel-group.nowline`) to PNG directly and to pptx then PNG through `soffice --headless --convert-to png`, pair each with `montage` as `AGENTS.md` "Visual changes" lays out (labels `PNG export` and `pptx in LibreOffice`), commit them under `specs/handoffs/pptx-export-review/` for the PR body, and delete the folder in the PR's last commit.

Checks: `make pre-push` green; `make ci` green on the canonical cell (the determinism legs run there).

### ✅ m2 - Fidelity: the deck looks like the PNG

The effects, line ends, hatching, styled text, links, icons and logos m1 skipped, so a deck and the PNG export of one roadmap read the same. At the m2 check-in the Owner opens the three review decks in PowerPoint (Mac or Windows) and uploads one to Google Slides: a workstation check nothing here can run.

#### ✅ s1 - [exec] Effects, dashes, arrowheads and hatching

In `translate.ts`: the renderer's shadows become `a:effectLst` `a:outerShdw` (blur, offset and alpha from the shape's `data-shadow`; before the shadow was copies instead of a filter they were read from the filter's `feGaussianBlur`, `feOffset` and `feFuncA`); `stroke-dasharray` becomes `a:prstDash` where one matches, else `a:custDash`; `marker-end` becomes `a:tailEnd type="triangle" w="lg" len="lg"`; the wave-hatch `pattern` becomes `a:pattFill prst="wdUpDiag"` ( the pattern's colors as foreground and background); `opacity`, `stroke-linecap` and `stroke-linejoin` map to their DrawingML attributes. Checks: a unit test per effect; the corpus test's m2 skip list shrinks by these elements.

#### ✅ s2 - [exec] Styled text, links and alt text

Multi-run text (`tspan` with `dx`/`dy`, footnote superscripts, the `×` glyph) as runs or separate boxes per s1's rule; `font-weight`, `font-style` and the mono family; `<a href>` as `a:hlinkClick` on every shape of the linked group, with an external relationship in the slide's rels (`--no-links` leaves only the attribution link, which the deck keeps as the SVG does); `<title>` as the group's `descr` (alt text), or each shape's `descr` when the titled `g` has no `data-id` (the `inline-date-pin` titles). Checks: unit tests per case; a fixture with links (`tests/entity-links.nowline`) exports with its relationships and resolves.

#### ✅ s3 - [exec] Icons and logos

Nested `<svg>` (entity icons, inline SVG logos) as a group (`<layer>:icon` / `logo`) whose children are mapped through the viewport transform (`viewBox` + `preserveAspectRatio` meet), baked into their coordinates, through the same translator; general affine transforms in logo content (m1 drops `rotate`/`skew`/`matrix` with a notice), `ellipse` and `polyline`; a logo's gradients take their first stop as a solid fill, and its `clipPath` and `mask` drop with a notice. A raster logo (`<image href="data:...">`) becomes `p:pic` with its bytes as `ppt/media/image<N>.<ext>` and a content-type default per extension; WebP drops with a notice. Checks: `tests/logo-beside.nowline`, `tests/logo-above-xl.nowline` and `tests/style-icons.nowline` translate with no notice for icons; a PNG logo lands in `ppt/media/` (the corpus has no raster logo, so the check brings its own PNG-logo input).

#### ✅ s4 - [exec] The LibreOffice smoke check and the golden bump

`make pptx-preview FILE=<path>` renders a `.nowline` file to pptx and then to PNG with `soffice --headless`, for reviewers. A Vitest smoke test in `packages/export-pptx/test/` converts three fixtures with `soffice` and checks each opens and comes out at the slide's aspect ratio; it skips when `soffice` is missing, as the CLI integration tests skip without `dist/`. Regenerate the pptx entries in `hashes.json` and name the bump in the PR body. Checks: `make pre-push` green; the review images from m1.s4 re-rendered for PR 3's body.

### ✅ m3 - Every surface exports pptx

MCP and the VS Code extension offer pptx like xlsx, and the specs and the milestone register say so.

#### ✅ s1 - [exec] MCP `export_roadmap`

`packages/mcp/src/capabilities.ts` (formats), `src/server.ts` (`EXPORT_FORMATS`, the extension map, the MIME map with `application/vnd.openxmlformats-officedocument.presentationml.presentation`, the binary set and its smart file delivery, every description that lists formats), `src/path-guard.ts` (`OUTPUT_EXTENSIONS` gains `.pptx`); `plugins/nowline/skills/roadmap/SKILL.md` and `specs/agent-skill.md` where they list binary formats, then `src/generated/skills.ts`, which the mcp package's build regenerates (`make build-fast`); `specs/mcp.md`. The Pro server serves a superset of these schemas (`specs/mcp-tool-names.md`), so it picks pptx up when it takes the release from npm; nothing here touches the hosted service. Checks: `packages/mcp/test/mcp.smoke.test.ts` exports pptx inline and to a file under the root.

#### ✅ s2 - [exec] VS Code Export…

`packages/vscode-extension/src/export/export-targets.ts` (a PowerPoint target, its file filter, the aliases), `src/export/in-process.ts` (its binary set), `packages/vscode-extension/package.json` (the dependency), `test/export-config.test.ts`; `specs/ide.md`; a fragment in `packages/vscode-extension/.changelog/`. Checks: the extension's tests and its bundle build in `make pre-push`.

#### ✅ s3 - [fast] Architecture and the milestone register

`specs/architecture.md` (the package list and graph, the export-kernel line's format count), `specs/milestones.md` (an `m4.18 — PowerPoint export` entry pointing at this spec, and the dependency chain), `packages/renderer/README.md` (its exporter list). Checks: `make pre-push` green.

## Open questions

- **Q1. The review gate is due.** `specs/milestones.md` "Review gate" says the session that starts the next milestone reviews `main` before planning it. m4.17 landed on 2026-12-07 (lolay/nowline#385, lolay/nowline#388) and the last review, r3, stops at 2026-12-02. (a) Run the incremental review now in a separate session, and fold any finding in the export or renderer code into this plan before you approve it (Recommended): honors the rule without holding this draft. (b) Run it in this session before going further: same result, more context here. (c) Waive it for this plan: your call alone, since it's the repo's rule. Answered: (c), 2026-12-15. The Owner waived the gate for this plan; the next milestone's planning session runs it.
- **Q2. Where the shapes come from.** (a) Translate the renderer's SVG (Recommended): one drawing code path, so the deck follows every future renderer change for free; the SVG is already grouped per entity (`data-layer`, `data-id`) and uses a small, attribute-only element set. Cost: a bar's title is a text box over the bar, not text inside it, so retyping a long title doesn't reflow the bar. (b) Draw from the layout model: titles live inside their bars and reflow, but it is a second renderer to keep in step with every visual change (the SVG one is about 5,000 lines today). Answered: (a), 2026-12-15.
- **Q3. Slide size.** PowerPoint doesn't scale text when you resize a group, so the export has to land at the size it will be shown. (a) A 16:9 slide (13.333 × 7.5 in) by default, the roadmap scaled to fit inside `--margin` with its fonts scaled alike; an explicit `--page-size` and `--orientation` win, and `--page-size content` gives a 1:1 slide (Recommended): drops straight into a normal deck. Cost: the median fixture is 2,180 px wide, so its 14 px text lands near 6 pt (corrected by m1.s1: the median is 656 px wide, median scale 1.02, so 10 px text lands near 7.5 pt; only `examples/long.nowline` falls below 1 pt). (b) Always 1:1, the slide sized to the roadmap: full-size text, but a slide that is 20 or more inches wide and won't sit in a 16:9 deck. (c) Letter, like PDF: consistent with PDF, wrong for slides. Answered: (a), 2026-12-15.
