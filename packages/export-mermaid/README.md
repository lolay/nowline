# @nowline/export-mermaid

Markdown + Mermaid `gantt` export. Transpiles a Nowline AST into a Markdown
page that renders in any Mermaid-aware viewer (GitHub, GitLab, Obsidian,
mermaid.live, etc.). Pure strings — no Node-only dependencies.

**License:** Apache 2.0
**Part of:** [`lolay/nowline`](../../) monorepo
**Spec:** [`specs/handoffs/m2c.md`](../../specs/handoffs/m2c.md) § 6

## Install

```bash
pnpm add @nowline/export-mermaid @nowline/export-core
```

## Usage

```ts
import { exportMermaid } from '@nowline/export-mermaid';

const md = exportMermaid(inputs, {
    lossyComment: true,           // default; emits the trailing `%%` comment
});

// `md` is a Markdown string. Write to disk as roadmap.md, or stdin → stdout.
```

CLI:

```bash
nowline roadmap.nowline -f mermaid -o roadmap.md
nowline roadmap.nowline -f md      -o -          # alias; stdout
nowline roadmap.nowline -o roadmap.md            # extension-inferred
```

`md` and `markdown` are CLI aliases for `mermaid`.

## Output shape

```markdown
# <Roadmap title>

<description paragraph if any>

```mermaid
gantt
    title <title>
    dateFormat YYYY-MM-DD
    excludes saturday, sunday
    section <swimlane>
    Item one : done, item-one, 2026-01-06, 5d
    Item two : active, item-two, after item-one, 10d
```

%% Lossy export — Mermaid does not support: labels (3), footnotes (1)
```

The first line of the Markdown is the roadmap title. The fenced
```` ```mermaid ```` block contains a valid `gantt` diagram. Under
`calendar:business` (the default) `excludes saturday, sunday` follows
`dateFormat`, so Mermaid counts each `Nd` in working days like the chart;
`calendar:full` and `calendar:custom` have no days off and emit no
`excludes` line, unless the file declares days off: each day of a
`non-working` closure follows the weekday names as an ISO date
(`excludes saturday, sunday, 2026-11-26, 2026-11-27`). A `working`
exception can't be written, so its days are counted as `working-day` in the
`%%` comment. Durations are the chart's own day count for the item
(sizes, `q` and `capacity:` included), written as `Nd` with up to two
decimals (`10d`, `7.5d`), so a `full` `4w` is `28d`. The roadmap start and
wave-end milestones fall on working days; anchor and milestone dates are
written as declared. Each task's id is its
Nowline id, or for a title-only entity a slug of its title made unique
within the export (`design`, `design-2`, never an explicit id), so a
repeated title can't redirect an `after`. An id that is a Mermaid gantt tag
word (`active`, `done`, `crit`, `milestone`, `vert`; the match is case-sensitive, so `Done` stays) would be read
as a tag, so that task gets a free alias (`done-2`) and `after` follows it.
A task name that opens like a gantt statement, date or comment (`Section`,
`Title`, `Call`, `accDescription`, `href "`, a leading date, `%`) has its first
character written as a numeric entity (`#83;`). Inside a name, every `#`, `:`
and `,` is written as an entity (`#35;`, `#58;`, `#44;`), as is each `%` of a
`%%` run (`#37;`), so a name keeps its characters and stays one task. The trailing
`%%` comment line lists Nowline features that don't have a Mermaid
equivalent and have been dropped.

An item with a `break` that opens a gap is one task per stretch (a Gantt
task has no gap): ids `{id}-1` to `{id}-N`, titled `{title} (k/N)`. Later
parts start on their engine C date. `after` tokens and the lane chain read
the last part. Each pause is counted once as `break-fixed` in the `%%`
comment.

## Lossy export policy

Mermaid `gantt` is intentionally a much simpler model than Nowline. The
following Nowline features are dropped (silently inside the gantt block,
named in the trailing `%%` comment):

- `label`, `style` declarations
- `footnote` annotations
- `description` directives on items
- Custom `status` definitions beyond Mermaid's `done` / `active` /
  `crit`
- Per-`person` / `team` ownership styling

Per spec Resolution 4, `--strict` does *not* escalate these drops to
errors. The export succeeds on any valid AST and the comment makes the
loss visible to the reader.

## Options

| Option         | Default | Notes |
|----------------|---------|-------|
| `lossyComment` | `true`  | Append the trailing `%%` comment listing dropped features. Set `false` to omit (e.g., for snapshots in environments where Mermaid is the canonical view). |

## Determinism

- No `new Date()`, no random.
- Item ordering follows AST order (already deterministic from
  `@nowline/core`).
- Snapshots in `test/__snapshots__/` regenerate via `vitest -u`.

## License

Apache-2.0.
