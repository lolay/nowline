# PowerPoint export

Status: running m1.s1 (design note). Owner: not needed. Next: m1.s1 lands in this spec, then m1.s2 and m1.s3 on `feature/m1-pptx-package`.
Run branch: `run/pptx-export`
Root: [heron](https://claude.ai/code/session_01U87if5KxnRwcnh6nmAh1kc)
Handle: heron
Budget: about $30 for the run (API-equivalent). Spent: none.

## Goal

`nowline roadmap.nowline -f pptx` writes a one-slide PowerPoint deck whose roadmap is made of native, editable shapes: bars, lanes, milestones, arrows and labels you can click, recolor, retype and move in PowerPoint, and, after uploading the `.pptx` to Drive, in Google Slides. Today the only route to editable shapes is SVG into PowerPoint with Convert to Shape, which Google Slides can't do at all (it imports neither SVG nor PDF), and PNG and PDF are view-only in both. The format joins the other eight on every surface (CLI, `@nowline/export` kernel, MCP `export_roadmap`, VS Code Export…) and holds the export-determinism precedent: same source, same inputs, same bytes, on every surface.

The deck is a view of the `.nowline` file like every other export. Edits made in PowerPoint or Slides don't flow back, and this plan doesn't try to make them (principles.md: the file is the product).

Every merge is the Owner's: `AGENTS.md` reserves them for a maintainer, so the root never merges and every PR waits for the Owner at a check-in.

## End state

Known: partial
Where this goes: pptx stays one slide per roadmap. A later ask might be a multi-slide deck (one slide per swimlane, or a title slide), a `widescreen` page-size preset shared with PDF, or an Office add-in that inserts the deck's shapes into the open presentation (`specs/embed.md` already lists a PowerPoint add-in as a separate host-side integration).
Reuse goals: the SVG to DrawingML translator should serve a future Keynote or ODP export, or a PowerPoint add-in that inserts shapes, without rework.
Built for it now (under ~10% extra): the translator takes an SVG string and returns DrawingML shape XML with no knowledge of slides, parts or zips (`translate.ts` apart from `ooxml.ts`), so an add-in or another slide format reuses it as is.
Deferred, with trigger: multi-slide layouts (an Owner or user ask for one); a `widescreen` preset (the same ask for PDF); round-tripping edits back to `.nowline` (never, by principles.md).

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
| 1 | - | `feature/m1-pptx-package` | `main` | m1.s2-s3 | `[check]` | - | |
| 2 | - | `feature/m1-pptx-wiring` | `feature/m1-pptx-package` | m1.s4 | `[check]` | - | |
| 3 | - | `feature/m2-pptx-fidelity` | `feature/m1-pptx-wiring` | m2.s1-s4 | `[check]` | - | |
| 4 | - | `feature/m3-pptx-surfaces` | `feature/m1-pptx-wiring` | m3.s1-s3 | `[check]` | - | |

PR 1 adds a direct dependency (`fflate`, already in the lockfile through `@nowline/share-link`), so it sits on the dependency floor. PR 1 is inert: nothing imports the package until PR 2. PR 3 changes the pptx determinism hashes PR 2 adds, on purpose: they are new in this plan, and PR 3's body names the bump. PR 3 and PR 4 are independent chains on top of PR 2.

## Decision log

None yet.

## Deviations

- 2026-12-15, root: the `personal-plan-orchestrate` playbook isn't installed in the root's cloud session, so the root runs the plan from this spec alone. Workers are in-session subagents by tier: [deep] on Opus, [exec] on Sonnet, [fast] on Haiku; the root reviews every worker's diff, runs `make pre-push` itself, and owns this spec.

## Check-in queue

None yet.

## Steps

### ⬜ m1 - `nowline -f pptx` end to end

The CLI writes a deterministic one-slide deck of grouped, editable shapes for every `examples/` and `tests/` fixture, opening in PowerPoint, LibreOffice and Google Slides. Shadows, arrowheads, hatching, links and logos wait for m2.

#### ⬜ s1 - [deep] Design note: the SVG to DrawingML contract

Checkpoint: the element mapping, units, slide sizing and text box geometry every later step builds on.

Write the design as a `## Design` section of this spec (the worker returns it; the root writes it). It settles, with the choice and why for each:

- **The element map** for the renderer's own output, measured over all 79 rendered fixtures: `svg`, `g`, `rect`, `line`, `circle`, `path`, `polygon`, `text`, `tspan`, `a`, `title`, `defs`, `filter` (and its `fe*` children), `marker`, `pattern`, nested `svg` (icons, inline logos) and `image` (raster logos). Each row: the DrawingML it becomes (`p:sp` with `a:prstGeom` or `a:custGeom`, `p:cxnSp`, `p:grpSp`, `p:pic`, `a:effectLst`, `a:tailEnd`, `a:pattFill`, `a:hlinkClick`), or skipped, and in which milestone. Anything outside the map is dropped with one `onWarning` notice per element name, never a throw.
- **Grouping**: every `g[data-id]` becomes a `p:grpSp` named `<data-layer>:<data-id>` (`item:api`, `swimlane:backend`) so a user finds a bar in the Selection Pane; a `g` without `data-id` flattens into its parent. Z-order follows document order.
- **Units**: px to EMU at 96 dpi (9525 EMU/px), font px to pt (×0.75), both times the slide scale from Q3; PowerPoint's 56 in slide maximum caps a content-sized slide by scaling.
- **Text boxes**: placement from the SVG baseline `y`, `text-anchor` and font size (the ascent ratio to use), `wrap="none"`, no autofit, zero insets, so the layout's 0.58 em width estimate holds. The font name: the theme's minor font (`+mn-lt`, so the text follows the deck it's pasted into) or a fixed family (Arial, Calibri), weighed against overflow when a real font is wider than the estimate.
- **Paths**: the `d` commands the renderer emits (absolute and relative M, L, H, V, C, Q, A, Z) and how arcs become cubic Béziers in `a:custGeom`.
- **Packaging**: the OOXML part list (one master, one layout, one theme, one slide), stable part order, `docProps/core.xml` dates pinned from `ast.generated`, then `inputs.today` (as `export-xlsx` does), and the zip written by `fflate`'s `zipSync` with every entry's mtime fixed and no extra fields, so no post-pass like xlsx's `zip-normalize.ts` is needed.

Done when the section is in this spec and every later step's text still holds under it (the root fixes any that doesn't and logs it).

#### ⬜ s2 - [exec] Package scaffold, OOXML parts and the deterministic zip

New package `packages/export-pptx`, modeled on `packages/export-xlsx`: `package.json` (`@nowline/export-pptx`, `repository.directory` set for npm provenance, deps `@nowline/export-core`, `@nowline/layout`, `fflate`), `tsconfig.json`, `vitest.config.ts`, `README.md`, `src/index.ts` exporting `exportPptx(inputs: ExportInputs, svg: string, options): Promise<Uint8Array>`, `src/ooxml.ts` (the parts, as string templates), `src/zip.ts`. Browser-safe: no `node:` imports. Add the package to the `pack` and `publish-npm` lists in `Makefile` and to `specs/releasing.md` (the package count and the `npm view` checklist).

Checks, in `packages/export-pptx/test/`: the zip holds exactly the parts the design lists, every relationship target exists, `[Content_Types].xml` covers every part; two exports of one input are byte-identical; `core.xml` dates come from `ast.generated`, then `today`, never the clock (a test that fakes the clock to two values and gets one output).

#### ⬜ s3 - [exec] The translator: shapes, lines, paths, text, groups

`packages/export-pptx/src/svg-parse.ts` (a small parser for the renderer's own well-formed output, or the renderer's sanitizer tokenizer if it can be exported without widening the renderer's API) and `src/translate.ts`: `rect` (rounded by `rx` as `roundRect` with its adjust value), `line` (a straight connector), `circle` (`ellipse`), `path` and `polygon` (`a:custGeom`), `text` (a text box per s1), `g[data-id]` (a group), `transform` translate and scale. Fill and stroke from the renderer's hex colors, `transparent` and `none`; `stroke-width` in EMU; `fill-opacity` as alpha. `src/index.ts` places the translated tree on the slide at the s1 scale.

Checks: a unit test per element kind on the XML it produces; a corpus test that renders every `examples/` and `tests/` fixture, translates it, and asserts each visible SVG element became one shape or is on the design's m2 list, with no notice for any m1 element; the group count equals the SVG's `data-id` count.

#### ⬜ s4 - [exec] Wire the kernel, the CLI and the gates

- `packages/export/src/index.ts`: `ExportFormat` gains `'pptx'`, exported from the portable SVG like PDF (`--page-size`, `--orientation`, `--margin` passed through per Q3); "eight" becomes "nine" in its comments. `packages/export/package.json` takes the dependency.
- CLI: `packages/cli/src/cli/formats.ts` (format, binary set, `.pptx` extension, aliases `powerpoint` and `ms-powerpoint`, matching `excel` and `ms-excel`), `help.ts`, `src/commands/render.ts` (its binary set), `packages/cli/package.json`; a test in `packages/cli/test/cli/formats.test.ts` and an integration case beside the xlsx one in `packages/cli/test/integration/cli.exports.m2c.test.ts`.
- Man pages: `packages/cli/man/nowline.1` and `man/fr/nowline.1`, restamped (the steward skill's translated-man-page rule).
- Gates: `packages/integration-tests/determinism/spec.ts` adds `pptx` to `NODE_FORMATS` and `BROWSER_FORMATS`, `hashes.json` gains the new entries (new goldens, none changed); `packages/integration-tests/test/browser-bundle.test.ts` bundles `export-pptx`.
- Docs: `specs/cli.md` (format list, extension table, binary list, page-size text), `specs/export-determinism.md` (nine formats, eight in the browser), `README.md` and `packages/cli/README.md` format lists, a `.changelog/<branch-slug>.txt` `added` fragment.
- Review images: render three fixtures (`examples/dependencies.nowline`, `tests/style-icons.nowline`, `tests/waves-parallel-group.nowline`) to PNG directly and to pptx then PNG through `soffice --headless --convert-to png`, pair each with `montage` as `AGENTS.md` "Visual changes" lays out (labels `PNG export` and `pptx in LibreOffice`), commit them under `specs/handoffs/pptx-export-review/` for the PR body, and delete the folder in the PR's last commit.

Checks: `make pre-push` green; `make ci` green on the canonical cell (the determinism legs run there).

### ⬜ m2 - Fidelity: the deck looks like the PNG

The effects, line ends, hatching, styled text, links, icons and logos m1 skipped, so a deck and the PNG export of one roadmap read the same. At the m2 check-in the Owner opens the three review decks in PowerPoint (Mac or Windows) and uploads one to Google Slides: a workstation check nothing here can run.

#### ⬜ s1 - [exec] Effects, dashes, arrowheads and hatching

In `translate.ts`: the renderer's shadow filters become `a:effectLst` `a:outerShdw` (blur, offset and alpha read from the filter's `feGaussianBlur`, `feOffset` and `feFuncA`); `stroke-dasharray` becomes `a:prstDash` where one matches, else `a:custDash`; `marker-end` becomes `a:tailEnd` with the marker's arrow type; the wave-hatch `pattern` becomes `a:pattFill` (the closest diagonal preset, the pattern's colors as foreground and background); `opacity`, `stroke-linecap` and `stroke-linejoin` map to their DrawingML attributes. Checks: a unit test per effect; the corpus test's m2 skip list shrinks by these elements.

#### ⬜ s2 - [exec] Styled text, links and alt text

Multi-run text (`tspan` with `dx`/`dy`, footnote superscripts, the `×` glyph) as runs or separate boxes per s1's rule; `font-weight`, `font-style` and the mono family; `<a href>` as `a:hlinkClick` on every shape of the linked group, with an external relationship in the slide's rels (`--no-links` needs nothing: the SVG has no `<a>`); `<title>` as the group's `descr` (alt text). Checks: unit tests per case; a fixture with links (`tests/entity-links.nowline`) exports with its relationships and resolves.

#### ⬜ s3 - [exec] Icons and logos

Nested `<svg>` (entity icons, inline SVG logos) as a group whose child offset and extent come from `viewBox`, through the same translator; a logo's gradients take their first stop as a solid fill, and its `clipPath` and `mask` drop with a notice. A raster logo (`<image href="data:...">`) becomes `p:pic` with its bytes as `ppt/media/image<N>.<ext>` and a content-type default per extension. Checks: `tests/logo-beside.nowline`, `tests/logo-above-xl.nowline` and `tests/style-icons.nowline` translate with no notice for icons; a PNG logo lands in `ppt/media/`.

#### ⬜ s4 - [exec] The LibreOffice smoke check and the golden bump

`make pptx-preview FILE=<path>` renders a `.nowline` file to pptx and then to PNG with `soffice --headless`, for reviewers. A Vitest smoke test in `packages/export-pptx/test/` converts three fixtures with `soffice` and checks each opens and comes out at the slide's aspect ratio; it skips when `soffice` is missing, as the CLI integration tests skip without `dist/`. Regenerate the pptx entries in `hashes.json` and name the bump in the PR body. Checks: `make pre-push` green; the review images from m1.s4 re-rendered for PR 3's body.

### ⬜ m3 - Every surface exports pptx

MCP and the VS Code extension offer pptx like xlsx, and the specs and the milestone register say so.

#### ⬜ s1 - [exec] MCP `export_roadmap`

`packages/mcp/src/capabilities.ts` (formats), `src/server.ts` (`EXPORT_FORMATS`, the extension map, the MIME map with `application/vnd.openxmlformats-officedocument.presentationml.presentation`, the binary set and its smart file delivery, every description that lists formats), `src/path-guard.ts` (`OUTPUT_EXTENSIONS` gains `.pptx`); `plugins/nowline/skills/roadmap/SKILL.md` and `specs/agent-skill.md` where they list binary formats, then `src/generated/skills.ts`, which the mcp package's build regenerates (`make build-fast`); `specs/mcp.md`. The Pro server serves a superset of these schemas (`specs/mcp-tool-names.md`), so it picks pptx up when it takes the release from npm; nothing here touches `nowline-commercial`. Checks: `packages/mcp/test/mcp.smoke.test.ts` exports pptx inline and to a file under the root.

#### ⬜ s2 - [exec] VS Code Export…

`packages/vscode-extension/src/export/export-targets.ts` (a PowerPoint target, its file filter, the aliases), `src/export/in-process.ts` (its binary set), `packages/vscode-extension/package.json` (the dependency), `test/export-config.test.ts`; `specs/ide.md`; a fragment in `packages/vscode-extension/.changelog/`. Checks: the extension's tests and its bundle build in `make pre-push`.

#### ⬜ s3 - [fast] Architecture and the milestone register

`specs/architecture.md` (the package list and graph, the export-kernel line's format count), `specs/milestones.md` (an `m4.18 — PowerPoint export` entry pointing at this spec, and the dependency chain), `packages/renderer/README.md` (its exporter list). Checks: `make pre-push` green.

## Open questions

- **Q1. The review gate is due.** `specs/milestones.md` "Review gate" says the session that starts the next milestone reviews `main` before planning it. m4.17 landed on 2026-12-07 (lolay/nowline#385, lolay/nowline#388) and the last review, r3, stops at 2026-12-02. (a) Run the incremental review now in a separate session, and fold any finding in the export or renderer code into this plan before you approve it (Recommended): honors the rule without holding this draft. (b) Run it in this session before going further: same result, more context here. (c) Waive it for this plan: your call alone, since it's the repo's rule. Answered: (c), 2026-12-15. The Owner waived the gate for this plan; the next milestone's planning session runs it.
- **Q2. Where the shapes come from.** (a) Translate the renderer's SVG (Recommended): one drawing code path, so the deck follows every future renderer change for free; the SVG is already grouped per entity (`data-layer`, `data-id`) and uses a small, attribute-only element set. Cost: a bar's title is a text box over the bar, not text inside it, so retyping a long title doesn't reflow the bar. (b) Draw from the layout model: titles live inside their bars and reflow, but it is a second renderer to keep in step with every visual change (the SVG one is about 5,000 lines today). Answered: (a), 2026-12-15.
- **Q3. Slide size.** PowerPoint doesn't scale text when you resize a group, so the export has to land at the size it will be shown. (a) A 16:9 slide (13.333 × 7.5 in) by default, the roadmap scaled to fit inside `--margin` with its fonts scaled alike; an explicit `--page-size` and `--orientation` win, and `--page-size content` gives a 1:1 slide (Recommended): drops straight into a normal deck. Cost: the median fixture is 2,180 px wide, so its 14 px text lands near 6 pt. (b) Always 1:1, the slide sized to the roadmap: full-size text, but a slide that is 20 or more inches wide and won't sit in a 16:9 deck. (c) Letter, like PDF: consistent with PDF, wrong for slides. Answered: (a), 2026-12-15.
