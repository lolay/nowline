# Action output formats

Status: done 2026-12-16 (PR pending). Owner: not needed.
Branch: `claude/pensive-keller-k0c4vr`
Handle: kestrel
Budget: about $3 for the run (API-equivalent). Spent: not measured.

## Goal

The GitHub Action (`packages/nowline-action/`) renders only `svg` and `png`, so `--page-size`, `--orientation`, `--margin`, `--pages` and `--start` sit in its flag-parity exception list with the reason "the action renders svg and png only" (`SVG_PNG_ONLY` in `src/flags.ts`). The CLI writes ten formats. This plan decides, per format and per mode, what the action should render, then makes the action render it: file mode takes every output format, guarded so it never writes over its own input; markdown mode stays images only and says so; and the page and MS Project flags become inputs with the CLI's validation. It closes `specs/paged-export.md`'s Defer entry "pdf and pptx in nowline-action".

The action stays an OSS consumer of `@nowline/cli` and pushes nowhere (`AGENTS.md` "OSS boundary invariant"): nothing here adds a workflow, token or dispatch.

## End state

Known: yes
Where this goes: the action renders whatever the CLI renders, in file mode; the parity lint fails when the CLI gains a format or flag the action hasn't placed, as it already does for flags.
Reuse goals: the format lists live beside the flag table in `src/flags.ts` and the lint checks them, so a new CLI format is a one-line decision, not a forgotten gap.
Built for it now (under ~10% extra): the format parity check in the existing lint (about 15 lines), and an empty `FORMAT_EXCEPTIONS` table the check reads, so a future format the action shouldn't render has a place to say why.
Deferred, with trigger: see [Defer](#defer).

## Design

### F1. Formats, by mode

Every CLI output format (`ALL_OUTPUT_FORMATS` in `packages/cli/src/cli/formats.ts`), judged by what someone would do with it from a workflow:

| Format | File mode | Markdown mode | Why |
|---|---|---|---|
| `svg` | yes (today) | yes (today) | The default image; GitHub renders it inline. |
| `png` | yes (today) | yes (today) | For viewers that won't render SVG. |
| `pdf` | **add** | no | A printable or attachable report, kept current on every push. Paged with `pages: auto`. |
| `pptx` | **add** | no | A deck kept current for a review meeting; opens in PowerPoint and Slides. |
| `xlsx` | **add** | no | The roadmap as rows for stakeholders who live in a spreadsheet. |
| `msproj` | **add** | no | MS Project XML for a PMO import; needs the `start` input to pin its start date. |
| `html` | **add** | no | A self-contained page to publish with GitHub Pages. |
| `mermaid` | **add** | no | A `.md` holding a Mermaid gantt, which GitHub renders natively; a lossy but zero-dependency view. |
| `json` | **add** | no | The AST for a downstream build (a docs site, a dashboard) that shouldn't parse the DSL. |
| `nowline` | **add** | no | Converts a generated JSON AST into a `.nowline` file to commit. The printer drops comments, so the output-is-input guard (F6) blocks the in-place rewrite that would delete them. |

File mode takes every format, because the action adds nothing per format beyond F6's guard: it passes `-f` and the CLI does the work, every exporter is deterministic by contract (`specs/export-determinism.md`), and `render-if-changed.ts` compares bytes, which works for binary output as well as text. A curated subset would need a reason per excluded format, and "nobody asked yet" isn't one when the cost is a list entry.

**Markdown mode renders images only** (`svg`, `png`) and rejects any other format at input parsing, before the CLI install, with: `markdown mode embeds each block as an image, so format must be "svg" or "png" (got "pdf"). Render pdf from a .nowline file in file mode.` Why reject rather than link:

- Markdown mode's contract is "each fenced block shows as a picture under itself" (`markdown-edit.ts` writes `![...](path)` between markers). A PDF, deck or workbook can't render inline on GitHub; a link would change what the marker holds and give every block its own document, which isn't something anyone has asked for and is easy to add later.
- Silently rendering SVG instead would hide a misconfiguration.
- Rejecting is reversible: a later link mode turns the error into a feature without breaking any workflow that works today.

### F2. Format resolution

Today `format` defaults to `svg` in `action.yml`, so `output: roadmap.pdf` with no `format` writes SVG bytes into `roadmap.pdf` (the CLI's rule: `-f` wins, the name is kept). With pdf in reach that footgun gets likely. The `format` input's default becomes `''`, and:

- File mode: the `format` input, else the output path's extension by the CLI's map (`.svg`, `.png`, `.pdf`, `.html`/`.htm`, `.md`/`.markdown` → mermaid, `.xlsx`, `.pptx`, `.json`), else `svg`. An empty `format` with a `.xml` output fails, as in the CLI (`set format: msproj`), rather than writing SVG into it. The action always passes the resolved `-f`, as today.
- Markdown mode: the `format` input, else `svg`.

The action accepts canonical names only (`msproj`, not `ms-project`); the error lists them. The CLI's aliases can follow on an ask (Defer).

The config file's `format` key still doesn't apply to the action, because the action always passes `-f`. Unchanged from today (Defer).

### F3. Page and MS Project inputs

`page-size`, `orientation`, `margin`, `pages` and `start` become `value` inputs in `FLAG_INPUTS`, default `''`, passed only when set (so an older `cli-version` never sees them, and the config file's `pdf:` and `pptx:` blocks apply when they're empty: the action passes the repo-root config as `--config`, `src/config.ts`, and the CLI reads the block of the format it exports, flag over block). They leave `FLAG_EXCEPTIONS`; `SVG_PNG_ONLY` goes.

Validation matches the CLI's exit-2 cases (`packages/cli/src/cli/options.ts` `misplacedPageFlag` and the page specs), checked once in `parseInputs` after the format resolves, so a bad combination fails before the CLI install with one message naming the input:

- Any page input with a format that doesn't page: `page-size applies to pdf and pptx output, not svg.` (`orientation` and `pages`: `pdf output`.)
- `orientation` or `pages` with pptx: the CLI's reasons, reworded for inputs (`orientation applies to pdf only; a PowerPoint slide's shape comes from page-size.`).
- A bad value: parsed with `@nowline/config`'s own `pageOptionSpecs(format)` parsers, the ones the CLI uses, so the action accepts exactly what the CLI does (the same reuse as `theme` through `@nowline/layout`). If bundling them pulls `@nowline/export-core`'s fonts or more than a few KB into `dist/index.cjs`, the step drops value parsing and leaves values to the CLI, whose one file-mode render reports them with the CLI's message; the step records which in the Decision log.

`start` stays the CLI's to check: the CLI validates it for every format and ignores it for all but msproj, so the action passes it through like `width` (D4's rule: switches checked here, values by the CLI).

### F4. Fonts and determinism

No change, and no forced `--headless`. PDF and PNG take the bundled DejaVu pair by default (`packages/export-core/src/fonts/resolve.ts` step 5, no `use-system-fonts`), and on a GitHub runner the CI-without-a-TTY rule picks it too. A font reaches the output only when the workflow asks for one (`font-sans`, `NOWLINE_FONT_*`, the config file's `font-sans`), and forcing `--headless` would override exactly those choices. `headless: true` remains the switch for a workflow that wants byte-stability whatever the config says. pptx names Arial and embeds no font; xlsx, msproj, html, mermaid and json draw no glyphs.

Dates: PDF `CreationDate`, xlsx `created` and the pptx core properties come from the render's "today", which is the `now` input, or a fixed 2026-01-05 with `now: -`. So the README's existing advice (pin `now`, or `-`, for committed output) covers every format; it gets one sentence saying so.

### F5. The lint

`check-flag-parity.mjs` also loads `formats.ts` (its only import is `node:path`, which type stripping loads) and fails when a CLI output format is neither in `FILE_MODE_FORMATS` nor in `FORMAT_EXCEPTIONS` (empty today) with a reason, or when either list names a format the CLI lacks. `MARKDOWN_FORMATS` must be a subset of `FILE_MODE_FORMATS`. It stays a lint, not a Vitest test, for the reason the script gives: `test-affected` would skip it when only `packages/cli` changes.

### F6. Output is never the input

File mode refuses to render when `output` resolves to the same file as `input`, for every format, before the CLI install: `output resolves to the input file roadmap.nowline; the action won't overwrite its own source. Choose another output path.` The CLI's own guard (`packages/cli/src/commands/render.ts`) covers only its default output, since an explicit `-o` naming the input is the user's choice, and the action always passes `-o`. It couldn't fire anyway: `render-if-changed.ts` has the CLI write a temp file and copies it over `output` itself. The test is the CLI's `isSameFile` (`packages/cli/src/cli/output-path.ts`: same real path, or same device and inode for a hard link; a missing output is no collision; an unreadable one fails closed), ported into the action because the original throws the CLI's `CliError`. It matters most for `nowline` and `json`, which would otherwise rewrite the source in place and drop its comments, but `output: roadmap.nowline` with `format: svg` would destroy the source just as surely.

Markdown mode needs no guard: it writes only under `output-dir`, with generated names, and rewrites the markdown file between its markers.

## Shape

New:

- `.changelog/action-formats.txt`: the `added` fragment, unless the pending `feature-m4.19-action-flag-parity.txt` is the right home (the rule in `.changelog/README.md`: a tweak to a feature unreleased since the last release goes in its original fragment); s3 decides and may edit that one instead.

Modified:

- `packages/nowline-action/src/flags.ts`
- `packages/nowline-action/src/inputs.ts`
- `packages/nowline-action/src/file-mode.ts`
- `packages/nowline-action/src/cli.ts`
- `packages/nowline-action/scripts/check-flag-parity.mjs`
- `packages/nowline-action/scripts/smoke-action.mjs`
- `packages/nowline-action/action.yml`
- `packages/nowline-action/README.md`
- `packages/nowline-action/test/inputs.test.ts`
- `packages/nowline-action/test/flags.test.ts`
- `packages/nowline-action/test/file-mode.test.ts`
- `packages/nowline-action/test/markdown-mode.test.ts`
- `specs/ci.md`
- `specs/paged-export.md` (the Defer entry points here)
- `specs/milestones.md` (an m4.22 entry)
- `specs/action-formats.md` (markers, Decision log)

## Execution

Recommended: this session, Sonnet high (every step is [exec]). One repo, one PR, 3 steps in 3 waves (s2 builds on s1's format resolution, s3 documents both), no [xdeep] (rule 1, direct-sized).
Runner-up: this session with subagents, if s3's docs sweep grows past the code; not expected.
Chosen: this session (Execute), Sonnet high (2026-12-16)

## Decision log

- 2026-12-16, s2: value parsing stays in the action. Bundling `pageOptionSpecs` and `isPageFormat` from `@nowline/config` grew `dist/index.cjs` from 1,433,247 to 1,436,803 bytes (+3.5 KB, and most of that is the action's own messages and tables, not the parsers), with no fonts pulled in, so F3's fallback of leaving values to the CLI isn't needed. `PAGE_KEYS` went unused: the checks need only `isPageFormat` and the per-format specs.
- 2026-12-16, s2: the CLI-parity test covers the four page inputs, not `start`. The CLI validates `start` for every format and the action leaves it to the CLI (F3), so `--start soon` exits 2 in the CLI and passes the action by design.
- 2026-12-16, s3: changelog. The five new inputs go into the pending `feature-m4.19-action-flag-parity.txt` (the inputs feature is unreleased, so the README rule says edit it); the formats, the extension inference and the output-is-input guard go in a new `action-formats.txt`, with a `changed` entry for the `format` default moving from `svg` to empty.
- 2026-12-16, review: `/code-review` found that F2 as planned wrote SVG into `output: plan.xml` when `format` was empty, where the CLI refuses. The action now refuses too, with the CLI's pointer to `format: msproj`.
- 2026-12-16, s3: error wording for a bad page value follows the CLI's `formatOptionError` templates with the input's name for the flag, so a workflow author sees the same text with `page-size` in place of `--page-size`.
- 2026-12-16, merge with `main`: main took m4.20 for paged-export refinements and reserved m4.21 for render cutoff, so this work is **m4.22** (the file keeps its name). Main also added `--min-text-size`, a pdf and pptx page flag, with the action's old "svg and png only" exception on it. It is now a sixth page input rather than an exception: checked with `minTextSizeSpec` from `@nowline/config`, rejected with a format that doesn't page, and with pdf beside `pages: 1`, as the CLI rejects it. With pdf and no `pages` input the check is left to the CLI, because the config file's `pdf: pages` may make it `auto`; the CLI-parity test covers the cases the action can decide.

## Deviations

None. s1 also edited `action.yml` and the `FLAG_INPUTS` table for the five page inputs, which the plan lists under s2, because the parity lint fails a table entry that `action.yml` lacks and `make lint` has to stay green at each step.

## Steps

### ✅ m4.22 - The action renders every output format

One PR, branch `claude/pensive-keller-k0c4vr` (the harness's), tier `[check]`, no risk tag: it adds inputs and widens one validator in a package with unit tests, a smoke test and a lint, and changes no render.

#### ✅ s1 - [exec] Formats by mode

`src/flags.ts`: `FILE_MODE_FORMATS` (every CLI format), `MARKDOWN_FORMATS` (`svg`, `png`), `FORMAT_EXCEPTIONS` (empty), and the extension map of F2 (plus `.json` and `.nowline`, as the CLI maps them), all import-free. `src/inputs.ts`: `Format` widens to the file-mode list; `readFormat` resolves per F2 after the mode is read and rejects a markdown-mode format outside `MARKDOWN_FORMATS` with F1's message; `action.yml`'s `format` default becomes `''`. `src/cli.ts`: `RenderArgs.format` takes the wider type. `scripts/check-flag-parity.mjs`: F5. `src/file-mode.ts`: F6's guard, a ported `isSameFile` with a comment naming the original.

Done when: tests in `test/inputs.test.ts` cover each file-mode format accepted, an unknown name rejected with the list, inference from each mapped extension, `.xml` refused and an unknown extension falling back to `svg`, an explicit `format` beating the extension, markdown mode rejecting `pdf` (and accepting `png`) before `ensureCli` runs; `test/file-mode.test.ts` renders a `pdf` through the mocked CLI and lists it in `changed-files`; `test/file-mode.test.ts` also covers F6: `output` equal to `input`, a symlink to it and a hard link to it are each refused before the CLI runs, with the input untouched; a `json` input rendered to a new `.nowline` output passes; the lint passes, and fails on a scratch copy of `flags.ts` with `xlsx` removed (run by hand, as PR 1 did).

#### ✅ s2 - [exec] Page and start inputs

`src/flags.ts`: `page-size`, `orientation`, `margin`, `pages`, `start` as `value` entries in `FLAG_INPUTS`, removed from `FLAG_EXCEPTIONS` with `SVG_PNG_ONLY`. `action.yml`: the five inputs, in the style of the others (empty leaves the flag off, so the config file's `pdf:` or `pptx:` block applies). `src/inputs.ts`: F3's checks, run once after the format resolves, reusing `isPageFormat`, `PAGE_KEYS` and `pageOptionSpecs` from `@nowline/config`. Measure `dist/index.cjs` before and after (`make build-fast`); if the parsers drag in more than a few KB, drop value parsing per F3 and log it.

Done when: `test/inputs.test.ts` covers every exit-2 case in `misplacedPageFlag` (each page input with `svg`; `orientation` and `pages` with `pptx`), a bad `page-size`, `margin` and `pages` value for each paged format (or, if value parsing was dropped, a test that they pass through untouched), and good values passing; `test/flags.test.ts` shows the five inputs passed after the existing flags only when set, and none passed when empty (so a config block applies); a CLI-parity test in `test/flags.test.ts` (skipped when `packages/cli/dist/index.js` is missing, like the other CLI tests) runs each case through `nowline --dry-run` and asserts the action rejects exactly the cases the CLI exits 2 on.

#### ✅ s3 - [exec] Docs, smoke and changelog

`README.md`: a Formats section with F1's table (file mode, markdown mode, why) and F6's rule, a file-mode PDF quick start (`output: docs/roadmap.pdf`, `pages: auto`, `now: '-'`), the five input rows, the F2 inference rule, F4's sentence on dates. `action.yml` descriptions reviewed against the README. `scripts/smoke-action.mjs`: a file-mode `pdf` render with `page-size: letter`, checked for a `%PDF-` header, and a markdown-mode `pdf` run that must fail with F1's message. `specs/ci.md`: the smoke line names the pdf case; the `make lint` line names the format check. `specs/paged-export.md`: the Defer entry gains "Done in `specs/action-formats.md`". `specs/milestones.md`: an m4.22 entry and its chain line. The changelog fragment (Shape). This spec: markers, Status, and a closing Decision log entry. `make pre-push`, then `make smoke-action`.

Done when: `make pre-push` and `make smoke-action` pass; `make lint` prints the new format count.

## Defer

- **CLI format aliases** (`excel`, `powerpoint`, `ms-project`) in the `format` input. Trigger: an ask, or a workflow copied from CLI usage failing on one.
- **The config file's `format` key in the action.** Trigger: an ask. It needs a rule for which wins between the key and the output extension, and markdown mode would need the key to name its images.
- **A link mode for paged and binary formats in markdown mode** (each block gets a `[Download PDF](...)` line in its marker). Trigger: an ask naming the use.
- **In-place formatting** (`format: nowline` rewriting a `.nowline` file to canonical form, which F6 refuses). Trigger: the printer keeping comments, then an ask.

## Open questions

- **Q1. Which formats file mode renders.** (a) Every CLI format but `nowline` (Recommended): the action adds nothing per format, every exporter is deterministic, and the lint keeps it in step with the CLI. (b) Documents only (`pdf`, `pptx`, `xlsx`, `msproj`), leaving `html`, `mermaid`, `json` as exceptions until asked: smaller README, but three exceptions whose only reason is "not asked". (c) `pdf` and `pptx` only, as the Defer entry said: `--start` stays an exception. Answered: (a), 2026-12-16, then widened by the Owner the same day to every format, `nowline` included, behind an output-is-input guard (F6).
- **Q2. What markdown mode does with a non-image format.** (a) Reject it before the CLI install with a message pointing at file mode (Recommended): F1's reasons; reversible. (b) Render the file and write a link in the marker instead of an image: a new marker shape and a per-block document nobody has asked for. (c) Render SVG and warn: hides a misconfiguration. Answered: (a), 2026-12-16.
