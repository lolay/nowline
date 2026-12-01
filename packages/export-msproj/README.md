# @nowline/export-msproj

Microsoft Project XML export. Projects a Nowline AST onto Microsoft
Project's import schema (`.xml`, the format that opens directly in MS
Project Standard / Pro and imports cleanly into Project Online and
Project for the Web). Pure strings — no Node-only dependencies.

**License:** Apache 2.0
**Part of:** [`lolay/nowline`](../../) monorepo
**Spec:** [`specs/handoffs/m2c.md`](../../specs/handoffs/m2c.md) § 8

## Install

```bash
pnpm add @nowline/export-msproj @nowline/export-core
```

## Usage

```ts
import { exportMsProjXml } from '@nowline/export-msproj';

const xml = exportMsProjXml(inputs, {
    projectName: 'Q1 2026 Plan',
    startDate: '2026-01-06',         // YYYY-MM-DD; default: the roadmap's start:, else today
});

// `xml` is a UTF-8 XML string. Save as roadmap.xml.
```

CLI:

```bash
nowline roadmap.nowline -f msproj -o roadmap.xml
nowline roadmap.nowline -f ms-project -o roadmap.xml   # alias
```

`.xml` is *intentionally not* an inferred extension — `nowline -o
roadmap.xml` without `-f msproj` exits 2 with a "use `-f msproj`" message
because XML is ambiguous (could be SVG-XML, generic XML, etc.).

## Output shape

```xml
<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <Name>Q1 2026 Plan</Name>
  <StartDate>2026-01-06T00:00:00</StartDate>
  <Calendars>
    <!-- Standard base calendar (the file's working weekdays, 8h) + Standard resource calendar -->
  </Calendars>
  <Tasks>
    <Task><UID>1</UID><Name>Auth refactor</Name>...</Task>
    ...
  </Tasks>
  <Resources>
    <Resource><UID>1</UID><Name>Sam</Name>...</Resource>
    ...
  </Resources>
  <Assignments>
    ...
  </Assignments>
</Project>
```

## Calendar fidelity

Per spec Resolution 6, this exporter emits a **single Standard base
calendar** (`UID="1"`, 08:00–12:00 / 13:00–17:00 on each working day)
plus a Standard resource calendar (`UID="2"`) that every `<Resource>`
references. This matches Microsoft's own default template and reliably
imports across MS Project versions.

The base calendar's working weekdays come from the file's calendar:
Mon–Fri under `calendar:business` (the default, weekends off), and all
seven days under `calendar:full` and `calendar:custom`. Each task's
duration is the chart's own day count for the item (sizes, `q` and
`capacity:` included) times 480 minutes, so a `duration: 2w` item lasts
`PT4800M0S` on `business` (10 working days) and `PT6720M0S` on `full`
(14). An item with no duration stays a one-day task.

Declared days off and working exceptions are written as `<Exceptions>` in
the base calendar, right after `<WeekDays>`: one `<Exception>` per run of
days the file's calendar differs from its open week, with a `<Name>` from
the titles of the dated declarations behind it. A holiday is
`<DayWorking>0</DayWorking>`; a working Saturday is `<DayWorking>1</DayWorking>`
with the usual two `<WorkingTime>` blocks. There is no `<WorkWeeks>`: a
bounded recurrence becomes one exception per run of days it changes. Half-days
are not projected. The export still starts at the export date or `--start`,
not the roadmap's `start:`.

## Lossy export policy

The following Nowline features are dropped from the export:

- `label`, `size` and custom `status` declarations, their `link:` and
  `description` included, and `style`
- `footnote` annotations, with their `link:`, `owner:` and `description`
- The `description`, `link:` and `owner:` of the `roadmap` line and of a
  parallel (neither has a task), and a `link:` that isn't a web or
  `mailto:` link
- Half-days (a `non-working` declaration covers whole days only)

`link:` is written as `<Hyperlink>` and `<HyperlinkAddress>`, and the
`description` directive as `<Notes>`, on items, swimlanes, groups,
milestones, anchors and wave-end tasks, and on person and team resources.
`owner:` on a swimlane, group, item, milestone, anchor or wave becomes an
`<Assignment>`.

An item with a `break` that opens a gap is one task per stretch at the
item's outline level, named `{title} (part k of N)`, each with its
stretch's duration. Part k+1 follows part k with the pause as a fixed
`<LinkLag>`; links to the item name the last part, and the item's own
predecessors go on the first. Owner, link and description are written on
every part. Each pause is counted once as `break-fixed`.

When any drops occur, the exporter emits a single stderr summary line
(via the CLI; the library function returns the XML and lets the caller
decide). Per Resolution 9, `--strict` does *not* escalate; lossy export
always succeeds.

The export is one-way only — there is no MS Project XML → Nowline
importer. Round-tripping is a future-milestone concern.

## Options

| Option        | Default                       | Notes |
|---------------|-------------------------------|-------|
| `projectName` | roadmap title                 | `<Name>` element. |
| `startDate`   | `inputs.today` or `2026-01-05`| Anchors relative-only roadmaps. Defaults to `today` if set, otherwise `2026-01-05` (a deterministic Monday) so tests are stable. |

## Determinism

- No `new Date()`. The anchor date is `options.startDate` → `inputs.today`
  → fixed `2026-01-05` fallback.
- Calendar UIDs are fixed (`1`, `2`); Tasks/Resources are numbered
  sequentially in AST order.
- Snapshots in `test/__snapshots__/` regenerate via `vitest -u`. A
  secondary test asserts the root element name and namespace.

## License

Apache-2.0.
