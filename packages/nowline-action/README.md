# @nowline/action

GitHub Action that renders [Nowline](https://github.com/lolay/nowline)
roadmap diagrams in CI. Two modes:

- **File mode** — render a single `.nowline` file to any format the CLI
  writes: SVG, PNG, PDF, PowerPoint, Excel, MS Project, HTML, Mermaid,
  JSON or `.nowline`. See [Formats](#formats).
- **Markdown mode** — scan markdown files for ` ```nowline ` fenced
  code blocks, render each one, and insert / refresh an image
  reference adjacent to the block.

The action is the answer for hosts that strip `<script>` tags
(GitHub READMEs, GitHub issues, GitHub PRs, email, Slack, Discord,
Confluence rich text). For pages that *can* run scripts, see the
[browser embed](../embed) instead.

The action's contract is **render only.** It writes / refreshes
output files and emits the list of changed paths via the
`changed-files` output. Committing the result is the user's
responsibility — chain a purpose-built commit action like
[`stefanzweifel/git-auto-commit-action`](https://github.com/stefanzweifel/git-auto-commit-action)
or [`peter-evans/create-pull-request`](https://github.com/peter-evans/create-pull-request)
right after this one. The composition examples below show both.

## Quick start (file mode + auto-commit)

```yaml
- uses: lolay/nowline-action@v0
  with:
      mode: file
      input: docs/roadmap.nowline
      output: docs/roadmap.svg
      now: '-'

- uses: stefanzweifel/git-auto-commit-action@v5
  with:
      commit_message: 'render nowline diagrams [skip ci]'
      file_pattern: 'docs/roadmap.svg'
```

`now: '-'` hides the now-line. Without it the CLI draws today's date, so
the image changes every day even when the roadmap hasn't. See
[Commit only when the roadmap changes](#commit-only-when-the-roadmap-changes).

Then in `README.md`:

```markdown
![Roadmap](docs/roadmap.svg)
```

## Quick start (PDF)

```yaml
- uses: lolay/nowline-action@v0
  with:
      mode: file
      input: docs/roadmap.nowline
      output: docs/roadmap.pdf
      pages: auto
      now: '-'

- uses: stefanzweifel/git-auto-commit-action@v5
  with:
      commit_message: 'render roadmap pdf [skip ci]'
      file_pattern: 'docs/roadmap.pdf'
```

The format comes from the output's extension (`.pdf`), so `format` is
optional. `pages: auto` splits a roadmap too long for one page across
pages; add `page-size`, `orientation` and `margin` to taste. The
[Formats](#formats) section lists the rest.

## Quick start (markdown mode + auto-commit)

```yaml
- uses: lolay/nowline-action@v0
  with:
      mode: markdown
      files: '**/*.md'
      now: '-'

- uses: stefanzweifel/git-auto-commit-action@v5
  with:
      commit_message: 'render nowline diagrams [skip ci]'
      file_pattern: '**/*.md .nowline/'
```

The action finds every ` ```nowline ` block, renders each to
`./.nowline/<markdown-dir>/nowline-<slug>.svg` (mirroring the markdown
file's directory; `./.nowline/nowline-<slug>.svg` for markdown at the
repo root), and inserts an image reference below the block. Subsequent
runs idempotently refresh the rendered image without duplicating the
markdown.

## Formats

File mode renders every format the CLI writes. Markdown mode embeds each
block as an image, so it renders `svg` and `png` only.

| `format` | File mode | Markdown mode | What it is for |
| -------- | --------- | ------------- | -------------- |
| `svg`    | yes | yes | The default image; GitHub renders it inline. |
| `png`    | yes | yes | For viewers that won't render SVG. |
| `pdf`    | yes | no  | A printable or attachable report. Paged with `pages: auto`. |
| `pptx`   | yes | no  | A deck kept current for a review meeting; opens in PowerPoint and Slides. |
| `xlsx`   | yes | no  | The roadmap as rows for stakeholders who live in a spreadsheet. |
| `msproj` | yes | no  | MS Project XML for a PMO import; set `start` to pin its start date. |
| `html`   | yes | no  | A self-contained page to publish with GitHub Pages. |
| `mermaid` | yes | no | A `.md` holding a Mermaid gantt, which GitHub renders natively; a lossy but dependency-free view. |
| `json`   | yes | no  | The AST, for a downstream build (a docs site, a dashboard) that shouldn't parse the DSL. |
| `nowline` | yes | no | Converts a JSON AST (`input` ending in `.json`) into a `.nowline` file to commit. |

Names are the canonical ones: `msproj`, not `ms-project`. When `format`
is empty, file mode takes it from the `output` extension as the CLI does
(`.svg`, `.png`, `.pdf`, `.html` or `.htm`, `.md` or `.markdown` for
mermaid, `.xlsx`, `.pptx`, `.json`, `.nowline`), else `svg`. An
`output` ending in `.xml` with no `format` fails the run, as in the CLI:
MS Project output needs `format: msproj`. Markdown mode with
no `format` renders `svg`, and any other format fails the run before the
CLI is installed, with a pointer to file mode.

File mode never writes over its own input: if `output` resolves to the
`input` file (the same path, a symlink to it or a hard link), the run fails
before it renders. It matters most for `nowline` and `json` output, which
would otherwise rewrite the source and drop its comments.

`pages`, `orientation`, `page-size` and `margin` apply to `pdf` (and
`page-size` and `margin` to `pptx`); the action rejects them with any other
format, and `orientation` or `pages` with `pptx`, as the CLI does. Left
empty, the config file's `pdf:` and `pptx:` blocks apply.

`from` and `until` apply to the formats that draw (`svg`, `png`, `pdf`,
`pptx`, `html`) and are rejected with any other, as in the CLI. They bound
the render to a window of dates: the whole roadmap is scheduled first, so
dates stay true. `from` is the first day drawn: the axis starts there, a bar
that began earlier is cut off, and anything that ended earlier is left out.
`until` is the last day drawn: the axis ends there, a bar that runs past it
is cut off, and anything that starts later is left out. Both are inclusive,
so `until: 2027-06-30` and `from: 2027-07-01` split a roadmap with no day
shared or skipped. `from` is not `start`, the MS Project start date, and not
the roadmap's own `start:`. Pass each only when set, so an older
`cli-version` never sees it.

`split` applies to `pdf` and `pptx` and is rejected with any other format,
as in the CLI. It takes comma-separated dates, each the first day of a new
piece: `split: 2027-05-01,2027-09-01` writes the pieces up to April 30, May 1
to August 31, and September 1 on, into one file, each piece starting a new
page or slide at one shared scale. `from` and `until` bound the whole set.
It needs a fixed `page-size`, not `content`. Pass it only when set, so an
older `cli-version` never sees it.

`page-break` applies to `pdf` and `pptx` and is rejected with any other
format, as in the CLI. It takes comma-separated swimlane ids, each of which
starts a new page or slide: `page-break: docs,support` puts those two lanes
at the top of a page, and everything else packs as usual. A lane inside an
isolated include counts by its own id, and the first lane on the roadmap is
allowed and changes nothing. A PDF needs `pages: auto` (`pages: 1` is an
error), and the page size must be fixed, not `content`; an id the roadmap
does not have fails the run and lists the swimlane ids. Pass it only when
set, so an older `cli-version` never sees it.
`background` leaves the canvas background out when set to `none` (`theme`
is the default): an `svg` or `png` comes out transparent and a `pptx` slide
writes no background of its own, so a deck's own shows through. It applies to
`svg`, `png` and `pptx`; `none` with any other format fails the run, as in the
CLI, and the config file's `background:` key is not read for them. Pass it
only when set, so an older `cli-version` never sees it.

Dates in the output (a PDF's creation date, a workbook's `created`, a
deck's core properties) come from the render's "today", the `now` input.
Pin `now` to a date, or `-`, for any output you commit, whatever its
format.

Fonts need no setting: PDF and PNG use the bundled DejaVu pair unless
the workflow asks for another (`font-sans`, `use-system-fonts`, the config
file). `headless: true` forces the bundled pair whatever the config says.

## Open a pull request instead of committing

```yaml
- uses: lolay/nowline-action@v0
  with:
      mode: markdown
      files: '**/*.md'

- uses: peter-evans/create-pull-request@v6
  with:
      branch: render-nowline-diagrams
      commit-message: 'render nowline diagrams'
      title: 'Render Nowline diagrams'
      add-paths: |
          **/*.md
          .nowline/
```

## Commit only when the roadmap changes

Rendering is byte-deterministic: the same source, inputs and CLI version
produce the same bytes. The one input that moves on its own is the
now-line, which defaults to today. Hide it (`now: '-'`) or pin it to a
date, and an unchanged roadmap renders an identical image: the action
leaves the file alone, `changed-files` comes back empty and `changed` is
`'false'`, and the commit step finds nothing to commit. The action doesn't need to know what the PR
touched; git does that.

```yaml
on:
    pull_request:
        paths: ['**/*.nowline', '.config/nowline.yaml', '.config/nowline/config.yaml']

jobs:
    render:
        runs-on: ubuntu-latest
        permissions:
            contents: write
        steps:
            - uses: actions/checkout@v4
              with:
                  ref: ${{ github.head_ref }}

            - uses: lolay/nowline-action@v0
              with:
                  input: docs/roadmap.nowline
                  output: docs/roadmap.svg
                  now: '-'

            - uses: stefanzweifel/git-auto-commit-action@v5
              with:
                  commit_message: 'render roadmap'
                  file_pattern: docs/roadmap.svg
```

The `paths` filter only saves runner time; the byte comparison is what
decides whether to commit, so a change to an included file or a CLI
upgrade still lands.

To keep a now-line that only moves when the roadmap does, pin it to the
date of the last commit that touched the file. That needs the full
history (`fetch-depth: 0` on checkout); in a shallow clone every file's
last commit is the head commit, and the date moves on every push:

```yaml
- id: date
  run: echo "date=$(git log -1 --format=%ad --date=short -- docs/roadmap.nowline)" >> "$GITHUB_OUTPUT"

- uses: lolay/nowline-action@v0
  with:
      input: docs/roadmap.nowline
      output: docs/roadmap.svg
      now: ${{ steps.date.outputs.date }}
```

Things that bite:

- Pushing back to the PR branch needs `ref: ${{ github.head_ref }}`, and
  doesn't work for PRs from forks: `GITHUB_TOKEN` can't write to them.
- Commits made with `GITHUB_TOKEN` don't trigger workflows. No loop, but
  required checks won't rerun on the render commit either.
- A new CLI version can change the bytes. Pin the action tag
  (`@vX.Y.Z`) or `cli-version` if you'd rather take those renders on
  purpose.

## Drift detection (no commit, fail CI on drift)

```yaml
- uses: lolay/nowline-action@v0
  with:
      mode: markdown
      files: '**/*.md'
      now: '-'

- name: Fail if rendered output drifted from committed
  shell: bash
  run: |
      git diff --exit-code -- '**/*.md' .nowline/
```

## Config file

The action reads the same config file as the CLI: YAML with kebab-case
keys (`theme`, `width`, `locale`, `asset-root`, ...; `nowline
--print-config` lists them all). Inputs that are set override it, as
flags do.

The action looks for it once, at the repo root (the action's working
directory): `.config/nowline/config.yaml`, then `.config/nowline.yaml`.
A file found there is passed as `--config <file>` to every render, so
markdown blocks, which render from their markdown file's directory, use
it too. Relative paths in it (`asset-root`, font paths) resolve against
the repo root. Set the `config` input to use another file instead; a
missing file fails the run.

When the repo root has neither file and `config` is empty, the action
passes nothing and the CLI's own lookup applies to each render: a
`.config/nowline/config.yaml` or `.config/nowline.yaml` in the render's
working directory (in markdown mode, the markdown file's directory),
else the same names in the runner user's config directory
(`$XDG_CONFIG_HOME`, or `~/.config`).

## Inputs

| Input          | Description                                                                                | Default            |
| -------------- | ------------------------------------------------------------------------------------------ | ------------------ |
| `mode`         | `file` or `markdown`                                                                       | `file`             |
| `input`        | Path to the `.nowline` file (file mode only; required). A `.json` AST is read too, to render as `nowline` | —                  |
| `output`       | Output path for the rendered diagram (file mode only; required)                            | —                  |
| `files`        | Glob pattern for markdown files to scan (markdown mode)                                    | `**/*.md`          |
| `output-dir`   | Directory where markdown-mode rendered images are written, relative to the repo root       | `.nowline/`        |
| `format`       | File mode: `svg`, `png`, `pdf`, `pptx`, `xlsx`, `msproj`, `html`, `mermaid`, `json` or `nowline`. Markdown mode: `svg` or `png`. Empty infers it from `output`'s extension in file mode, then `svg`. See [Formats](#formats). | (empty)            |
| `config`       | Path to a config file, relative to the repo root (`--config`); a missing file fails the run. Empty finds `.config/nowline/config.yaml` or `.config/nowline.yaml` at the repo root and passes it to every render (see [Config file](#config-file)). | (empty) |
| `theme`        | `light`, `dark`, or `grayscale` (`greyscale` alias). Empty follows the config file's theme, then the CLI's own default, `light`; a value overrides the config file. | (empty)            |
| `now`          | `-` hides the now-line; a date pins it (`YYYY-MM-DD` or an ISO 8601 instant). Empty draws today, so the image changes daily. | (empty)            |
| `from`         | Start a drawn render at a date (`--from`), `YYYY-MM-DD`, inclusive: the first day drawn. The axis starts there, a bar that began earlier is cut off, and what ended earlier is left out. Not `start`. `svg`, `png`, `pdf`, `pptx` and `html` only; another format fails the run. `-` clears the config file's `from:`. Empty draws from the roadmap's own start, or follows the config file. | (empty)            |
| `until`        | Stop a drawn render at a date (`--until`), `YYYY-MM-DD`, inclusive: the axis ends there and anything later is left out. `svg`, `png`, `pdf`, `pptx` and `html` only; another format fails the run. `-` clears the config file's `until:`. Empty draws the whole roadmap, or follows the config file. | (empty)            |
| `split`        | Cut a `pdf` or `pptx` render into pieces in one file (`--split`): comma-separated dates, `YYYY-MM-DD`, each the first day of a new piece, each piece on a new page or slide at one scale. `from` and `until` bound the whole set. Needs a fixed `page-size`, not `content`. Another format fails the run. `-` clears the config file's `split:`. Empty renders one piece, or follows the config file. | (empty)            |
| `page-break`   | Start a new page or slide at each of these swimlanes of a `pdf` or `pptx` render (`--page-break`): comma-separated swimlane ids. Everything else packs as usual. A `pdf` needs `pages: auto`, and a fixed `page-size`, not `content`. Another format fails the run, and so does an id the roadmap does not have. `-` clears the config file's `page-break:`. Empty breaks only where the text needs it, or follows the config file. | (empty)            |
| `background`   | `theme` or `none` (`--background`): the canvas background. `none` leaves it out, so an `svg` or `png` is transparent and a `pptx` slide writes no background of its own. `svg`, `png` and `pptx` only; `none` with another format fails the run. Empty follows the config file's `background:`, then `theme`. | (empty)            |
| `args`         | Extra arguments appended to every `nowline` call, for options without an input here (e.g. `--verbose`). Whitespace-split, quotes group; appended last, so they override (but leave `-o` alone: the action renders to a temp file and compares it with `output`). In markdown mode a relative path resolves against the markdown file's directory. | (empty)            |
| `non-working`  | `hide` or `show`: how a business calendar's non-working days appear. Empty follows the roadmap's own `default roadmap non-working:` key, then `hide`. | (empty)            |
| `cli-version`  | Version of `@nowline/cli` to install on the runner. Defaults to the action version.        | (action version)   |
| `width`        | Maximum canvas width in pixels, an integer of at least 320 (`--width`). Empty fits the content. | (empty) |
| `scale`        | PNG pixel-density multiplier (`--scale`). Empty uses the CLI default, 1. | (empty) |
| `locale`       | BCP-47 locale for the drawing (`--locale`), used only when the roadmap declares none. Empty follows the runner's `LANG`, then `en-US`. | (empty) |
| `timezone`     | Zone for the default "today" (`--timezone`): an IANA name, `UTC`, or an offset. Ignored when `now` is set. Empty uses the runner zone (UTC on GitHub-hosted runners). | (empty) |
| `no-links`     | `true` omits link icons (`--no-links`). | (empty) |
| `strict`       | `true` fails a render on asset and sanitizer warnings (`--strict`). | (empty) |
| `no-includes`  | `true` reads no includes, so every `include` is an error (`--no-includes`). For untrusted source; not with `include-root`. | (empty) |
| `use-system-fonts` | `true` lets PNG use the runner's installed fonts (`--use-system-fonts`); output then depends on the runner image. | (empty) |
| `headless`     | `true` forces the bundled DejaVu fonts (`--headless`), byte-stable across runners. | (empty) |
| `asset-root`   | Directory logo and image assets may be read from (`--asset-root`), relative to the repo root. Empty uses the CLI default: the roadmap's own folder, or in markdown mode the markdown file's folder, so a logo above that folder needs this. | (empty) |
| `include-root` | Read includes only from inside this directory (`--include-root`), relative to the repo root. File mode only: markdown blocks read no includes, and markdown mode refuses this input. | (empty) |
| `font-sans`    | Sans font for PNG (`--font-sans`): a TTF/OTF path relative to the repo root, or an alias such as `dejavu`. | (empty) |
| `font-mono`    | Mono font for PNG (`--font-mono`): a path relative to the repo root, or an alias. | (empty) |
| `page-size`    | Page or slide size (`--page-size`; pdf and pptx): a PDF paper name such as `letter` or `a4`, or a slide size such as `16:9`. Empty follows the config file's `pdf:` or `pptx:` block, then the CLI default. | (empty) |
| `orientation`  | `portrait`, `landscape` or `auto` (`--orientation`; pdf only). | (empty) |
| `margin`       | Page margin (`--margin`; pdf and pptx): one to four lengths, or a named PowerPoint margin. | (empty) |
| `pages`        | `1` or `auto` (`--pages`; pdf only): fit one page, or split across pages. | (empty) |
| `min-text-size` | Text-size floor in points (`--min-text-size`; pdf with `pages: auto`, and pptx): the smallest regular text before the export splits across pages or slides. Empty follows the config file's `pdf:` or `pptx:` block, then the CLI default (6 pt, 8 pt). | (empty) |
| `start`        | MS Project start date (`--start`; MS Project output only), `YYYY-MM-DD`. Not the first day a drawn render shows: that is `from`. | (empty) |

Every render flag of the CLI is an input here, named exactly as the flag, except the ones that belong to another mode (`--serve`, `--mcp`, `--init` and their options, `--print-config`, `--init-config`, `--help`, `--dry-run`, logging). `make lint` checks that against the CLI's flag list, and the format list against the CLI's output formats, so a new render flag or format can't ship without an input, a place in the table above, or a stated reason. Each input is passed only when set, so an older `cli-version` never sees a flag it doesn't know. Path inputs resolve against the repo root even in markdown mode, where the CLI runs from the markdown file's directory.

## Outputs

| Output          | Description                                                                                                                                                                                                                       |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rendered`      | Number of diagrams rendered                                                                                                                                                                                                       |
| `failed`        | Number of diagrams that failed to render                                                                                                                                                                                          |
| `changed-files` | Newline-separated list of files whose content changed, including files created. A diagram that renders byte-identical to the file on disk is left untouched and not listed. Pair with `git-auto-commit-action` or `create-pull-request` to commit them. |
| `changed`       | `'true'` if any file changed, else `'false'`. Gate follow-up steps on this.                                                                                                                                                       |

## How it works under the hood

1. Installs `@nowline/cli@<cli-version>` into a directory under
   `$RUNNER_TEMP` and adds it to PATH (skipped when the requested version
   is already on PATH). It never installs globally, so it needs no
   `actions/setup-node` step and works with the runner image's own Node.
2. Shells out to `nowline <input> -o <output> -f <format>` for each
   render, adding `--config <file>` when the `config` input is set or
   the repo root has a config file, and `--theme <theme>`,
   `--non-working <value>`, `--now <value>` and the other flag inputs
   only when they are set (an unset `theme` must not override the config
   file's theme, and older CLIs reject unknown flags, so a workflow that
   does not use the input keeps working against them), then whatever
   `args` holds.
3. (Markdown mode) parses each markdown file with
   [`remark`](https://github.com/remarkjs/remark), finds ` ```nowline `
   fenced code blocks, and for each block:
    - Computes a stable slug from the block's source (12-char
      SHA-256, so identical blocks in one directory share one
      image).
    - Renders the block via the CLI to
      `<output-dir>/<markdown-dir>/nowline-<slug>.svg`, piped on stdin
      with the markdown file's directory as the working directory. The
      block behaves as a `.nowline` file beside the markdown: the repo's
      config file applies (or, when the repo root has none, the CLI's
      own lookup from that directory), and a relative `logo:` path
      resolves against that directory. A block is a single file, like
      the embed's: it renders with `--no-includes`, so an `include` in
      it fails the block, and `include-root` is refused in markdown
      mode. A logo above the markdown file's directory needs
      `asset-root`. `<markdown-dir>` is
      that directory relative to the repo root (empty at the root), so
      identical blocks in directories with different logos or config
      files get separate images.
      Paths are resolved through symlinks first: a markdown file whose
      real path is outside the repo root fails, and a file matched
      twice through a symlinked directory renders once.
    - Inserts (or refreshes) an HTML-comment-fenced image reference
      below the block. Idempotent across runs — the same input
      produces the same output and the same markdown.
4. Renders each diagram to a temp file and replaces the target only
   when the bytes differ (a missing target counts as different), so
   an unchanged diagram keeps its file and mtime. A replaced file
   keeps the rendered file's timestamps.
5. Emits the files that changed via the `changed-files` output (and
   `changed: 'true'`), ready to feed into the commit / PR action of
   your choice.

## Source

This action's source lives in the
[`lolay/nowline` monorepo](https://github.com/lolay/nowline) at
[`packages/nowline-action/`](https://github.com/lolay/nowline/tree/main/packages/nowline-action).
The `lolay/nowline-action` repo is a write-only Marketplace mirror —
file issues and PRs against the monorepo, not the mirror.

## License

Apache-2.0. See [LICENSE](../../LICENSE).
