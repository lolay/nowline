# Nowline DSL Specification

## Overview

The Nowline DSL is an indentation-significant, human-readable language for defining roadmaps. It is designed to feel like writing a structured outline — keywords read as plain English, and the file is meaningful without a rendering tool.

Parser: **Langium** (TypeScript-native, generates typed AST, provides LSP for free).

File extension: `.nowline`
MIME type: `text/vnd.nowline`
Fenced code block: ````nowline`

## Design Rules

1. **~20 keywords (currently 26).** If the keyword count grows beyond ~20, the language is too complex. The `symbol` declaration was added to support custom-named symbols for `icon:` and `capacity-icon:`, the `wave` declaration to support barriers that span swimlanes (see [`specs/waves.md`](./waves.md) § 4.8 for its justification), and the `non-working` and `working` declarations to take days out of the schedule and put them back, so weekends, holidays and closures are data rather than code (see [`specs/working-calendar.md`](./working-calendar.md) § 4.1 and the handoff's decision 1 for the justification: they are one mechanism with one name, and no existing keyword can carry a dated or recurring list of days), and the `color` declaration to give an author's own colors a value per theme (a style key holds one value, so a per-theme color needs a declaration of its own, and `color` mirrors `symbol` rather than adding syntax inside a value), and the `break` line to pause one item's work for a stretch (it has no id and no title, but real semantics: a window with a shape, a place in the schedule and a seam in the drawing; `item` cannot nest, `after:` only delays, and a property cannot hold records of two keys each, see [`specs/break.md`](./break.md) § 3.5 and § 10); further additions should stay rare.
2. **Indentation-significant.** Two-space or one-tab indent defines nesting. Spaces and tabs must not be mixed within a file — the parser rejects mixed indentation with a clear error identifying the first offending line. No braces, brackets, or explicit block delimiters.
3. **Strings are double-quoted.** `"Auth refactor"`, not `Auth refactor` or `'Auth refactor'`.
4. **Properties are key:value pairs** on the same line as the entity. All key-value pairs use `:` as the single separator — the DSL does not use `=`. Values containing spaces must be double-quoted.
5. **Built-in DSL names are kebab-case.** Property names (`capacity-icon`, `days-per-week`), section keywords, and built-in values (`in-progress`, `at-risk`) all use kebab-case. Author-chosen identifiers may use any combination of letters, digits, underscores, and dashes (must start with a letter or underscore) — `auth-refactor`, `authRefactor`, and `auth_refactor` are all valid.
6. **Order matters.** Items render and execute sequentially in source order within a swimlane.
7. **Comments** use `//` for single-line and `/* */` for multi-line.
8. **Line continuation** uses `\` at the end of a line. The next line continues the same declaration. Indentation on the continuation line is cosmetic. Use `\\` for a literal backslash.
9. **String escapes.** Inside a double-quoted string, `\n` is a line break, `\\` is a literal backslash and `\"` is a literal double quote, so `"Technology\nSelection"` is a two-line title, `"a\\nb"` shows the four characters `a\nb`, and `"Say \"hi\""` shows `Say "hi"`. A `\n` break is honored in item titles, where the title paints on separate lines (see [`specs/rendering.md`](./rendering.md) "Item Bars"); everywhere else it behaves as whitespace: other chart text (lane, group and milestone titles) shows a single space, and the Mermaid and MS Project exports collapse it to one space (an `.xlsx` Title cell keeps it as an in-cell line break). These escapes are distinct from rule 8: the end-of-line `\` continuation sits outside strings, while the escapes are only recognized inside them.

## File Structure

A `.nowline` file has four sections in strict order:

1. `**nowline` directive** — DSL version declaration (optional but recommended, must be first line if present)
2. **Includes** — `include` declarations (optional)
3. **Config** — `config` marker followed by rendering configuration (optional)
4. **Roadmap** — `roadmap` marker followed by content declarations (required)

The `nowline` directive declares which version of the DSL the file targets. It must be the very first non-comment, non-blank line in the file:

```nowline
nowline v1
```

The DSL version is an integer-only major (`v1`, `v2`, `v3`, …) and is **independent of the package version**. The packages (`@nowline/cli`, the VS Code extension, etc.) ship under SemVer (`MAJOR.MINOR.PATCH`, see `specs/releasing.md`); the DSL major exists separately to express format-stability. Within a DSL major, the parser must accept every valid file written for that major: new syntax may be added between package minor/patch releases, but no breaking change to an existing valid `nowline v1` file ships without bumping the directive to `v2`. When the parser encounters a version newer than it supports, it emits an error identifying the required version. When the directive is omitted, the parser assumes the latest version it supports.

The directive line accepts optional file-level properties after the version:

```nowline
nowline v1 locale:fr-CA
```

The only directive property today is `locale:`, a BCP-47 tag controlling localized rendering and validator messages. Unknown directive keys are an error so typos surface immediately. See [`specs/localization.md`](./localization.md) for the full locale model, precedence chain, and bundle structure.

`config` and `roadmap` are section markers, not indent-containers. Config keywords (`scale`, `style`, `symbol`, `color`, `default`, `calendar`, `non-working`, `working`) appear at the top level after `config`. Roadmap keywords (`person`, `team`, `anchor`, `label`, `size`, `status`, `wave`, `swimlane`, `milestone`, `footnote`) appear at the top level after `roadmap`. Indentation is used where nesting is real: style properties under `style`, `scale` and `calendar` block properties under their keyword, team members under `team`, and swimlane contents under `swimlane`.

## Full Example

```nowline
nowline v1

include "shared/teams.nowline"

config

style enterprise "Enterprise readiness"
  bg: blue
  fg: navy
  text: white
  border: solid
  icon: shield

style risky
  border: dashed
  fg: orange

style subtle
  bg: gray

style concurrent
  bracket: solid

default item status:planned shadow:subtle
default label style:subtle
default swimlane padding:sm spacing:none
default roadmap padding:md header-height:md font:sans
default parallel bracket:none

roadmap platform-2026 "Platform 2026" author:"Acme Engineering" logo:"./brand/acme.svg" start:2026-01-06 scale:2w calendar:business

person sam "Sam Chen" link:https://github.com/samchen
person jen "Jennifer Wu"

team engineering "Engineering"
  team platform "Platform Team"
    person sam
    person jen
  team mobile "Mobile Team"

anchor kickoff date:2026-01-06
anchor code-freeze "Code Freeze" date:2026-05-01
anchor ga-date "GA Date" date:2026-06-01

size xs "Extra Small" effort:1d
size s "Small" effort:3d
size m "Medium" effort:1w
size l "Large" effort:2w
size xl "Extra Large" effort:1m

status awaiting-review "Awaiting Review"
status in-review "In Review"

label enterprise "Enterprise readiness" style:enterprise
label security "Security hardening" style:enterprise
label low-confidence style:risky

swimlane platform owner:platform capacity:5
  item auth-refactor "Auth refactor" size:l after:kickoff \
    status:done owner:sam labels:enterprise capacity:3 \
    link:https://github.com/acme/auth/issues/123
  parallel after:auth-refactor
    group audit-track "Audit Track"
      item audit-log "Audit log v2" size:xl before:code-freeze \
        remaining:30% labels:[enterprise, security] capacity:2 \
        link:https://notion.so/acme/audit-log-spec
        description "Comprehensive audit trail for all admin actions"
      item audit-ui "Audit UI" size:m capacity:1
    item sso "SSO plugins" size:m labels:[enterprise, low-confidence] capacity:50%
  item platform-qa "Platform QA" size:s capacity:2

swimlane mobile owner:mobile capacity:2
  item offline "Offline mode" size:l after:kickoff owner:jen status:at-risk remaining:60% capacity:3 link:https://github.com/acme/mobile/pull/87
  item push-v2 "Push notifications v2" size:m owner:mobile capacity:1

milestone beta "Beta" after:auth-refactor
milestone v1-ga "v1 GA" after:[auth-refactor, audit-log]
milestone ga-launch "GA launch" date:2026-06-01 after:[auth-refactor, audit-log]

footnote "Vendor dependency" on:audit-log
  description "Blocked until vendor contract is signed. Expected March resolution."
footnote capacity-risk "Team capacity risk" on:[mobile, platform]
  description "Mobile team is down to 2 engineers through Q2."
```

## Keywords

### Directives


| Keyword   | Purpose                 | Notes                                                                                                                                       |
| --------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `nowline` | DSL version declaration | `nowline v1`. Optional but recommended. Must be the first non-comment, non-blank line. Accepts optional `locale:<bcp47>` (see `localization.md`). |


### Section Markers


| Keyword   | Purpose                                    | Notes                                                                                                 |
| --------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `config`  | Section marker for rendering configuration | Optional. Must appear before `roadmap`. Config keywords follow at the top level (not indented).       |
| `roadmap` | Section marker for content declarations    | `[id] ["title"]`. Optional `author:"string"`, `start:YYYY-MM-DD`, `scale:<duration>`, `calendar:business\|full\|custom`, `logo:"path"`, `logo-size:<preset>`, `owner:id`, `status:<status>`, and an indented `description`. One per file. Roadmap keywords follow at the top level. |


### Config Keywords (after `config`, before `roadmap`)


| Keyword     | Purpose                                                                                        |
| ----------- | ---------------------------------------------------------------------------------------------- |
| `scale`     | Display settings for the timeline axis (properties indented beneath). Optional.                |
| `style`     | Named visual definition (properties indented beneath).                                         |
| `symbol`    | Named declaration of a custom symbol for use by `icon:` and `capacity-icon:` style properties. `[id] ["title"] unicode:"..."` (required) plus optional `ascii:"..."` fallback and universal properties. |
| `color`     | Named color with a value per theme, for use by the `bg`, `fg` and `text` style properties. `id ["title"]` (the id is required) plus at least one of `light:`, `dark:` and `grayscale:` (a hex value, a built-in named color, or `none`) and universal properties. A theme the declaration leaves out keeps the key's default. See "Colors" under Config Section. |
| `default`   | Default property values for a given entity type. One `default <entity> <properties>` declaration per entity type. |
| `calendar`  | Day-arithmetic overrides (properties indented beneath). Only valid when `roadmap` declares `calendar:custom`. |
| `non-working` | Days that consume no work: weekends, holidays, closures. `[id] ["title"]` plus exactly one of `date:` (a date or a list), `start:` and `end:` (an inclusive range), or `every:` (weekdays, with optional `start:` and `end:` bounds). Both id and title are optional. A declaration named `weekend` replaces the business preset's Saturday and Sunday. See "Non-working Declaration" below. |
| `working`   | Days that work again after a `non-working` declaration took them: a crunch Saturday, a make-up day. Same shape and properties as `non-working`. A `working` declaration wins a tie. See "Non-working Declaration" below. |


### Roadmap Keywords (after `roadmap`)


| Keyword     | Purpose                            | Notes                                                                                    |
| ----------- | ---------------------------------- | ---------------------------------------------------------------------------------------- |
| `swimlane`  | Groups items by team/area/stream   | `[id] ["title"]`. Optional `owner:id`, `capacity:N`, `utilization-warn-at:N%`, `utilization-over-at:N%`. Items indented beneath. See "Capacity" below.                           |
| `person`    | Individual contributor declaration | `[id] ["title"]`. May be declared at roadmap top level or nested inside a team. Bare `person <id>` inside a team is a membership reference. Declared at most once per merged scope. |
| `team`      | Team/group declaration             | `[id] ["title"]`. Optional `owner:id`. Nested teams/persons indented beneath.            |
| `anchor`    | Named date on the timeline         | `[id] ["title"] date:YYYY-MM-DD`. `date:` is required. Optional `owner:id`, `status:<status>`. |
| `label`     | Semantic tag / chip vocabulary     | `[id] ["title"]`. Optional `style:id` plus universal properties (`labels:`, `link:`, `description`). Raw style properties are not allowed — declare a `style` in config and reference it. |
| `size`      | Named effort budget calibrated to single-engineer scale | `[id] ["title"]`. Required `effort:<duration literal>` (decimal-aware: `0.5d`, `2w`, `1m`). Universal properties (`description`, `link:`) also allowed. Must be declared before any entity referencing `size:NAME`. An item with `size:` derives its duration as `effort ÷ item_capacity` (item `capacity:` defaults to `1` when absent). |
| `status`    | Custom status value                | `[id] ["title"]`. Extends the built-in set (`planned`, `in-progress` (alias `active`), `done` (alias `completed`), `at-risk`, `blocked`). Universal properties (`description`, `link:`) also allowed. Must be declared before any entity referencing `status:NAME`. |
| `wave`      | Barrier that spans every swimlane  | `id ["title"]` (the id is required). Optional `after:` start floor (anchor, dated milestone, or one ISO date), `length:<duration literal>` minimum span, `owner:id`, `status:<status>`, plus universal properties. Declaration order is time order: no item in wave k+1 starts before every item in wave k ends. Work joins a wave with `wave:<id>` on `item`, `group`, or `parallel`. Must be declared before any entry referencing `wave:NAME`. See "Wave Declaration" below. |
| `milestone` | Achievement marker                 | `[id] ["title"]`. At least one of `date:` or `after:` is required. `after:` accepts a single id or a list of item/milestone/anchor/wave ids. Optional `owner:id`, `status:<status>`. |
| `item`      | Work item inside a swimlane        | `[id] ["title"]`. Indented under a swimlane. May hold an indented `description` and `break` lines. |
| `break`     | Pause in one item's work           | No id, no title. A line nested under an `item`, after its optional `description`. Exactly two of `after:`, `before:` and `duration:`. See "Item breaks" below. |
| `parallel`  | Parallel execution block           | `[id] ["title"]`. Children run in parallel. Implicit join on dedent.                     |
| `group`     | Sequential item bundle             | `[id] ["title"]`. Children run sequentially. Works inside swimlanes, parallel blocks and groups. |
| `footnote`  | Attachable annotation              | `[id] ["title"] on:id` or `on:[id1, id2]`. Attaches to one or more entities. Optional `owner:id`. |


### Include Keyword (before `config` and `roadmap`)


| Keyword   | Purpose                         | Notes                                                                              |
| --------- | ------------------------------- | ---------------------------------------------------------------------------------- |
| `include` | Include another `.nowline` file | Path string with optional `config:` and `roadmap:` mode. `include "teams.nowline"` |


### Items (inside a swimlane)

Items are indented under a swimlane, prefixed with the `item` keyword. Each item follows the universal `keyword [id] ["title"] [properties]` pattern. Items execute in document order within a swimlane.

```nowline
swimlane platform
  item auth-refactor "Auth refactor" size:l status:done
  item "Quick cleanup" size:s
  item sso size:m
```

### Parallel and Group

#### `parallel` — parallel execution

`parallel` is a block inside a swimlane, group or parallel that runs its children in parallel. Children can be bare items, groups or parallel blocks.

```nowline
swimlane platform
  item auth "Auth refactor" size:l
  parallel
    item api-v2 "API v2" size:m
    item sdk-update "SDK update" size:s
  item integration "Integration" size:s
```

- `api-v2` and `sdk-update` start at the same time (after `auth` finishes).
- **Implicit join on dedent** — when the parallel block ends, the next sibling (`integration`) waits for all parallel children to complete.
- Parallel with no subsequent sibling: parallel tracks float to completion independently.
- Parallel follows the universal `[id] ["title"]` pattern (both optional).
- **Drawing** — a parallel is drawn like a group (below), above and around its tracks, which stack top to bottom in its body (a track that starts once everything on the last row has ended shares that row); its header bracket is `dashed` by default. See `specs/rendering.md` "Parallel and Group Rendering".

#### `group` — sequential item bundle

`group` bundles items into a named sequential track. It works inside swimlanes, parallel blocks, or other groups.

```nowline
swimlane platform
  group api-work "API Work"
    item api-v2 "API v2" size:m
    item api-docs "API docs" size:s
  item deploy "Deploy" size:s
```

- Items inside a group execute sequentially (same as swimlane behavior). The renderer uses the same row-pack engine swimlanes use, so an item whose desired start collides with a sibling's logical right edge, an upstream caption's spill reservation, or a slack-arrow corridor drops to the first row below that fits inside the group's content area (a lower track of a parallel or group already on the row, else a new inner row), never above the previous child. The group's body grows vertically to encompass every populated row.
- Inside a swimlane (outside a parallel block), the group is sequential with respect to its siblings — `deploy` starts after `api-docs` finishes. Back-to-back groups share a row when each fits after the one before (its first bar level with the row's, its title clear of the previous header); see `specs/rendering.md` "Group".
- **Drawing** — a group is drawn above and around its items, never beside them: a header (its title over a bracket spanning its dates, each end a 3 px seam inside them) over a body shaded with its `bg`, padded above and below. `style:` changes only the colours; `bracket:` styles the header bracket (`solid` by default, `none` hides it). See `specs/rendering.md` "Parallel and Group Rendering". **Exception:** in a roadmap with waves, a group with no title (an id alone is not one), no `style:`, no footnote naming it and no `owner:` (a `default group owner:` counts, as if written on the group) that carries `wave:` draws nothing at all; it only assigns membership (see "Wave Declaration"). `labels:` does not keep it drawn: a group paints no label chips (Validation Rule 16b).

#### `parallel` with `group` — parallel sequential tracks

Combine parallel and group for parallel tracks where each track has its own sequential items.

```nowline
swimlane platform
  item kickoff-work "Kickoff" size:s
  parallel streams "Parallel Streams"
    group api-track "API Track"
      item api-v2 "API v2" size:m
      item api-docs "API docs" size:s
    group sdk-track "SDK Track"
      item sdk-update "SDK update" size:s
      item sdk-tests "SDK tests" size:m
      item sdk-release "SDK release" size:s
  item integration "Integration testing" size:s
```

- `api-track` and `sdk-track` start in parallel after `kickoff-work`.
- Within each group, items are sequential (`api-v2` then `api-docs`; `sdk-update` then `sdk-tests` then `sdk-release`).
- `integration` starts after **both** groups finish (implicit join).

#### Parallel and Group Properties

Both `parallel` and `group` support universal properties (`labels`, `style`, `link`, `description`) plus:


| Property | Type               | Description                                                        |
| -------- | ------------------ | ------------------------------------------------------------------ |
| `status` | enum or string     | Aggregate/override status for the block as a whole.                |
| `owner`  | person or team ref | Accountable owner for the block. Drawn after the block's header title, as a swimlane draws its owner. |
| `hide`   | list               | `owner` leaves the owner out of the header (`hide:owner`), or `none` on its own. Also a style key (see the style properties table); on the block's own line it wins over its `style:` and `default group` or `default parallel`. |
| `after`  | identifier, ISO date, or list | The entire block starts after the referenced entity finishes (or after the inline ISO date). Single id: `after:kickoff`. Single date: `after:2026-03-15`. List: `after:[a, b, 2026-03-15]` — starts after the latest of all elements. Accepts item, milestone, anchor, parallel, group, or swimlane ids. **At most one inline date per direction**; multiple dates are a validation error. See "Inline date pins" below. |
| `before` | identifier, ISO date, or list | The entire block must finish before the referenced entity starts (or before the inline ISO date). List form finishes before the earliest of all elements. **At most one inline date per direction.** Soft, like every `before:`: nothing moves, and a block that ends past its cap is drawn with the overrun colour behind its children, from the cap to its end (`specs/rendering.md` "Before Constraints"). See "Inline date pins" below. |
| `wave`   | wave ref           | The block and every descendant belong to the referenced wave (`wave:build`), and the block's own start is held at the wave's start. A descendant may repeat the value; a different value is an error. A block without `wave:` may hold children in different waves. Only in a roadmap with waves. See "Wave Declaration" below. |


**Not supported** on parallel/group (computed from children):

- `duration` — derived from children's durations (sum for group, max for parallel).
- `remaining` — derived from children's progress.
- `capacity` — derived from children (sum at each timestep across parallel; pass-through for group).

#### Nesting Rules

- `parallel` is valid inside: swimlane, group, parallel (nesting allowed). A parallel directly inside a parallel is one more track of the outer block: its tracks open where the outer block's do, and its header, `owner:`, `after:`, `before:` and `wave:` apply to its tracks alone.
- `group` is valid inside: swimlane, parallel, group (nesting allowed).
- `item` is valid inside: swimlane, parallel, group.
- Bare items inside a parallel block are each their own parallel track (single-item groups, effectively).

### Item breaks

A `break` is a line nested under an `item` that pauses the item's work for a stretch of time. The item keeps its total `size:` or `duration:`; the break adds elapsed time, never work. The bar draws as several stretches on one row, joined by a dotted line. Nowline never levels resources ([`principles.md`](./principles.md)), so the tool does not choose where the pauses go: the author states them. The design and its decisions are in [`specs/break.md`](./break.md).

```nowline
item search "Search rebuild" duration:6w wave:foundations status:in-progress
  description "Two weeks now, two in Launch, two in Harden."
  break after:2w before:launch
  break after:2w before:harden
```

**Syntax.** `break` has no id and no title (`break "Pause"` is a parse error), cannot be referenced and cannot take a `default`. It sits in the item's block, after the optional `description`; anywhere else, or before the `description`, it is a parse error. An item may hold any number of breaks, in document order. `break` is a reserved word, but a bare-word use (`item break`, `after:break`, `labels:[break]`) still parses.

**Two of three.** A pause has a start, an end and a length; any two fix the third. A break takes exactly two of these keys, each at most once:

| Key | Meaning |
| --- | --- |
| `after:` | When the pause starts (work stops): an offset, a reference, or a list of references. |
| `before:` | When the pause ends (work resumes): the same value forms. **Hard on a break**: it sets the resume date. This is the one place `before:` moves anything; everywhere else it is soft. |
| `duration:` | How long the pause lasts, in working time under the roadmap calendar, like an item duration. |

Any other key is `NL.E1201`, a warning: the key is ignored and the break stands (`size:` has no effort on a pause, `wave:` is replaced by `before:<wave>`; `status:`, `owner:`, `labels:`, `remaining:`, `capacity:`, `style:`, `link:` and `description` stay on the item). A break left with fewer than two of `after:`, `before:`, `duration:` is `NL.E1200` on its own.

**Offsets.** `after:` and `before:` take either an offset into the item's own work (a duration literal such as `2w`, or a percent such as `50%`) or references. An offset counts bar time (the unit of `duration:`, which differs from effort only when `capacity:` is not 1) and never appears inside a list.

| Offset | Meaning |
| --- | --- |
| `after:2w` | Stop after 2w of this item's work, counted from the item's start or from the previous break's resume (relative, never cumulative). |
| `after:50%` | The same, with that share of the item's **total** work. |
| `before:1w` | Stop when 1w of work is left, counted from the end of the item's work. |
| `before:20%` | The same, with that share of the total. |

**References.** The usual forms of "Dependencies and Anchoring": the id of an item, group, parallel, swimlane, milestone, anchor or wave, an inline ISO date, or a list (the latest for `after:`, the earliest for `before:`). `after:x` stops the work when x finishes (for a date or an anchor, on that date; for a wave, when it closes). `before:x` resumes it when x starts (for a date or an anchor, on that date; for a wave, when it opens). A reference may name work declared later, as on an item. A swimlane id is a reference like a group's: `after:<lane>` stops the work when the lane's last work finishes and `before:<lane>` resumes it when the lane's first work starts. The two differences from an item: a reference to a floating milestone, which an item's reference ignores, is an error (`NL.E1205`), since an ignored term would leave the break with one value; and `before:` is an edge of the schedule like `after:`, so a loop through it, lane order included, is the circular-dependency error of rule 25. A `before:` naming the swimlane, group or parallel that holds the item is `NL.E1205` `enclosing`.

**Valid pairs.**

| Pair | Reading |
| --- | --- |
| `after:<offset>` + `duration:` | Stop after that much work, pause for that long. |
| `after:<offset>` + `before:<ref>` | Stop after that much work, resume at the reference. |
| `before:<offset>` + `duration:` | Stop when that much work is left, pause for that long. |
| `after:<ref>` + `duration:` | Stop when the reference finishes, pause for that long. |
| `after:<ref>` + `before:<ref>` | Stop when the first reference finishes, resume when the second starts. |
| `duration:` + `before:<ref>` | Resume at the reference, having paused for that long. |

`after:<offset>` + `before:<offset>` (two split points) and `before:<offset>` + `after:<ref>` (two stop points) are `NL.E1202`. "Stop with 1w left and resume at a reference" has no spelling, and "resume when item x finishes" is not expressible (`before:x` means before x starts).

**Waves.** On a waved item, a break whose `before:` names a later wave moves the work after it into that wave: the work is held at the wave's start and keeps the wave open until it finishes, so one item can be a member of several waves, one per stretch (see [`waves.md`](./waves.md)). The named wave must be later than the wave current at that point, `after:<wave>` is allowed only on an unwaved item, and a break may not name a wave when the item's wave is inherited from a group or parallel (all `NL.E1204`). On an unwaved item `before:<wave>` only times the resume: the item stays background work on both sides.

**Collapse.** A break that opens no gap between two stretches of work draws nothing and raises no diagnostic when the cause depends on the schedule: the stop is at or past the end of the work, the resume is at or before the stop, or one side of the window has no work. A window that covers the item's start just delays the start (the exports carry that date, `rendering.md`). A collapsed break still moves wave membership, so an item can cross a wave boundary as one plain bar.

**Lane order.** The item stays one block in its lane. The next child follows the item's end (the end of the last stretch), `after:<item>` elsewhere waits for that end, and nothing else in the same lane runs inside a gap. Item-level `status:`, `owner:`, `remaining:`, `capacity:` and `labels:` do not vary by stretch; progress fills the stretches in order of work, and lane utilization reads zero load in a gap. Exports are described in [`rendering.md`](./rendering.md): XLSX adds a `Breaks` sheet, and MS Project and Mermaid write one task per stretch.

### Required Properties

Some entity types require specific keyed properties. Omitting a required property is a validation error; the error names the entity by id or title and the missing property.

| Entity      | Required property                            |
| ----------- | -------------------------------------------- |
| `item`      | `size:` or `duration:` (at least one)        |
| `milestone` | `date:` or `after:` (at least one)           |
| `anchor`    | `date:`                                      |
| `footnote`  | `on:`                                        |

All required fields are keyed properties — the language has no "positional required field" concept. Positional slots on entities are only `id` and `title`; at least one of the two must be present (see Universal Declaration Pattern).

### Universal Properties (all entities)

These properties and directives are valid on every entity type: items, swimlanes, parallel blocks, groups, milestones, anchors, persons, teams, and footnotes.


| Property / Directive | Type          | Description                                                                                          |
| -------------------- | ------------- | ---------------------------------------------------------------------------------------------------- |
| `labels`             | list          | Tags. `labels:[enterprise, security]`. `labels:none` or `labels:[]` unsets it (Config Section, Defaults, "Unsetting a key"). Drawn on items only: each label renders as an atomic chiclet inside the bar; chips that don't fit on a single row wrap to additional rows and the bar grows downward. See `specs/rendering.md` "Labels" for the wrapping contract. On every other entity the labels are kept as metadata (AST and JSON; LSP hover also shows a wave's) but paint nothing, and draw the warning `NL.W0706` (Validation Rule 16b); an unset `labels:none` or `labels:[]` keeps nothing and draws no warning. |
| `link`               | URL           | Single URL to external content. Drawn as a link icon on an item, and after the title on the `roadmap` line (the header), a swimlane (its frame tab) and a footnote (its panel entry), where the title and icon open the link together; `--no-links` draws neither. On every entity it is exported: the XLSX workbook's Link column or row, and MS Project's `<Hyperlink>` on the tasks and resources it writes. |
| `style`              | identifier    | Single reference to a named style declared in config. `style:enterprise`. This is the only visual property allowed on an entity. |
| `description`        | sub-directive | Indented under the entity, the `roadmap` line included. Longer explanatory text. `description "Details here"`. Drawn on a footnote (the panel text after its title). On every entity it is exported: the XLSX workbook's Description column or row, and MS Project's `<Notes>` on the tasks and resources it writes. |

`description` is a directive only. Written as a property (`item a duration:1w description:"x"`) it draws the unknown-property warning `NL.W0700`, with a hint to indent `description "x"` under the declaration, because nothing reads the property form.

**Content vs. rendering separation.** Entities in the roadmap section carry only semantic information (identity, ownership, sequencing, sizing, state, categorisation) plus an optional single `style:id` reference. Raw style properties (`bg`, `fg`, `text`, `border`, `icon`, `shadow`, `font`, `weight`, `italic`, `text-size`, `padding`, `spacing`, `header-height`, `corner-radius`, `bracket`, `header-position`, `capacity-icon`, `timeline-position`, `minor-grid`, `attribution-position`, `non-working`, `hide`) may only appear in `style` blocks and `default <entity>` lines — both of which live in `config`. The one exception is `hide:`, which an item, swimlane, group or parallel may also set on its own line, since what an entity leaves off is often about that entity alone. A raw style key on a roadmap-section entity is `NL.E0804`, a warning, and ignored; its value is not checked, so `item a border:wavy` warns once and does not also fail the run. A bad value in a `style` block or on a `default` line is still an error (rule 19). To flag an item in red, declare a named style in config (`style flagged` with `bg: red` properties indented beneath) and reference it (`item blocked-work style:flagged`).


### Item Properties

These properties are specific to items. `status`, `owner`, `after`, and `before` are also valid on swimlanes, parallel blocks, and groups. On a swimlane, `after:` delays the lane's first child and `before:` draws an overrun behind the lane's work (see "Dependencies and Anchoring"); neither takes an inline date there. `owner` and `status` are also valid on the `roadmap` line, a wave, an anchor and a milestone, and `owner` on a team and a footnote. The roadmap line's `owner` is drawn in the header, under the author, and a footnote's `owner` after its title, before its description; the rest are not drawn but are exported (the XLSX workbook, and an MS Project assignment for an owner). A swimlane, group or parallel draws its `owner` in its header and none of the three draws its `status`. `wave` is also valid on parallel blocks and groups, but not on swimlanes. `owner:none`, `status:none` and `capacity:none` unset the key, cancelling a `default` line's value (Config Section, Defaults, "Unsetting a key").


| Property    | Type                  | Description                                                                                                                             |
| ----------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `status`    | enum or string        | Built-in: `planned`, `in-progress` (alias `active`), `done` (alias `completed`), `at-risk`, `blocked`. Custom values allowed: `status:awaiting-review`.                      |
| `owner`     | person or team ref    | References a person or team. `owner:sam` or `owner:platform`. Singular — one accountable owner.                                         |
| `after`     | identifier, ISO date, or list | This item starts after the referenced entity finishes (or after the inline ISO date). Single id: `after:auth-refactor`. Single date: `after:2026-03-15`. List: `after:[auth-refactor, audit-log, 2026-03-15]` — starts after the latest of all elements. Accepts item, milestone, anchor, parallel, group, or swimlane ids. An item, group, or parallel with `after:` in a swimlane or group starts once both the previous item in its lane and every referenced entity have finished, so `after:` only ever delays. **At most one inline date per direction**; multiple dates are a validation error. See "Inline date pins" below. |
| `before`    | identifier, ISO date, or list | This item must finish before the referenced entity starts (or before the inline ISO date). List form (`before:[code-freeze, 2026-05-01]`) finishes before the earliest of all elements. **At most one inline date per direction.** See "Inline date pins" below. |
| `size`      | size alias            | References a `size` roadmap declaration (`size:l`). The item's duration is calculated as `effort ÷ item_capacity` (`capacity:` defaults to `1` when absent). Overridden by an explicit `duration:` literal — see "Sizing precedence" below. Items only — not valid on parallel or group. |
| `duration`  | duration literal      | Raw duration literal only (`duration:2w`, `duration:3m`, `duration:0.5d`). No alias names; `size:` is the alias mechanism. When set alongside `size:`, this wins for bar width and meta-line driver (size chip omitted). Items only — not valid on parallel or group. |
| `remaining` | percentage or literal | Work remaining. Two equivalent forms — author picks whichever reads naturally: percent (`remaining:30%`) or single-eng effort literal (`remaining:1w`, `remaining:0.5d`). When a literal is given, the system computes `remaining_literal ÷ total_effort` to derive the percent (capacity divides the literal: `total_effort = size.effort` for sized items, or `duration × item_capacity` for duration-literal'd items). Both forms render identically — a percent of the bar. `status:done` takes priority. Items only — not valid on parallel or group. |
| `hide` | list | Parts of the item's caption to leave out: any of `remaining`, `duration`, `size`, `owner`, `capacity` (the meta line), `status` (the status dot), or `none` on its own. Also a style key (see the style properties table); on the item's own line it wins over its `style:` and `default item`. |
| `capacity`  | number                | Concurrent capacity consumed by this item while it runs. Positive integer (`capacity:2`), decimal (`capacity:0.5`), or percent literal (`capacity:50%`) which parses to a decimal. Items only — not valid on parallel or group. See "Capacity" below. |
| `wave`      | wave ref              | The wave this item starts in (`wave:build`), and, with breaks, one wave per stretch. Must name a `wave` declared earlier in the roadmap section (Validation Rule 15). Inherited from the nearest enclosing `group` or `parallel` that carries `wave:`; never from a swimlane. An item with no effective wave is background work. An item with `break` lines is one member per stretch: a break's `before:<wave>` moves the work after it into that wave (see "Item breaks" above). See "Wave Declaration" below. |

#### Pinning is not supported

An item cannot be pinned to a fixed start date: `date:` and `start:` are not item properties. On an item, a group or a parallel they draw the unknown-property warning `NL.W0700` with the hint `after:<date>`, and layout ignores them. A pin that lands before the work ahead of it in its lane has finished would overlap the lane's order (Design Rule 6), and drawing that needs resource-level splits of the lane: resource contention and Gantt-chart scheduling, which [`principles.md`](./principles.md) excludes. Use `after:<date>` for "not before this date" (like every `after:`, it only ever delays), and an `anchor` or a `milestone` for a named date. Pinning may be revisited in the future.


### Capacity

`capacity:` is an optional annotation that models per-timestep throughput. Both swimlanes and items may declare it, and the two annotations are fully independent — neither requires the other.

```nowline
swimlane platform capacity:5
  item auth size:l capacity:2
  parallel
    item api size:m capacity:2
    item sdk size:m capacity:1
  item qa size:s capacity:50%
```

The unit is opaque to the DSL — the same way `size:l` is opaque until a `size` declaration gives it meaning. Authors decide whether `5` means engineers, story points, FTE, hours, story budget, or any other measure.

**Where it can appear:**

- `swimlane` — integer or decimal only (no percent form). The lane's per-timestep budget.
- `item` — integer, decimal, or percent literal. The item's concurrent consumption.
- Not valid on `parallel` or `group` — derived from children (sum at each timestep across parallel; pass-through for group), same exclusion family as `size`, `duration`, and `remaining`.

**Numeric formats:**

- Integer (`\d+`): `capacity:2`, `capacity:5`
- Decimal (`\d+\.\d+`, leading and trailing digit required): `capacity:0.5`, `capacity:1.5`
- Percent literal (`\d+(\.\d+)?%`): `capacity:50%`, `capacity:12.5%`. **Authoring sugar only** — the parser converts `50%` to `0.5` at lex time, and the DSL stores a single decimal value with no record of which form the author wrote. There is no resolution step against the lane's capacity.

All values must resolve to a positive number (`> 0`).

**Independence:** an item may declare `capacity:` whether or not its swimlane does, and vice versa. There is no validation rule coupling them.

**Default capacity:**

- **Sized items** (`size:` declared, no explicit `capacity:`): capacity defaults to `1` in both duration derivation (`duration = effort ÷ 1 = effort`) and overload accounting (the item contributes `1` to the per-timestep load).
- **Duration-literal items** (`duration:` declared, no `size:`, no explicit `capacity:`): capacity stays unset and the item contributes `0` to overload (uncounted). The literal duration is the bar width regardless.
- **Explicit `capacity:N`** always wins for both purposes.

**Lifetime:** capacity is constant for the item's full duration. No ramps in v1.

**Utilization thresholds.** Swimlanes that declare `capacity:` paint a tri-state utilization underline (green / yellow / red) along the bottom of the band based on the per-timestep load function `f(x) = Σ items[i].capacity for items active at x`. Two thresholds gate the colors and accept either a percent literal or a decimal in the same value family as `capacity:`:

- `utilization-warn-at:N%` (default `80%`) — at or above this fraction of `capacity:`, the segment paints **yellow**.
- `utilization-over-at:N%` (default `100%`) — at or above this fraction of `capacity:`, the segment paints **red**.

Below `warn-at` (including segments with zero load), segments paint **green** — the underline reads as a continuous health bar wherever the lane has `capacity:` declared. Both thresholds accept the literal value `none` to opt out of that color band: `utilization-warn-at:none` collapses to a binary green/red indicator; `utilization-over-at:none` removes red entirely; setting both to `none` suppresses the underline outright. Use `default swimlane utilization-over-at:none` to disable utilization indicators globally; individual lanes can re-enable by setting their own threshold.

> Removed in this release: `overcapacity:show|hide`. Suppression is now expressed via `utilization-over-at:none` (and/or `utilization-warn-at:none`); the binary `show|hide` form is no longer accepted.

**Cross-reference:** lane capacity renders inside the frame tab; item capacity renders as a `N[glyph]` suffix after the meta line's driver token (duration literal or size chip). When `size:` drives, the suffix follows the chip (`m 2×`, or `M 2×` when the size declares `title:"M"`); when `duration:` drives, it follows the literal (`2w 2×`). The glyph is controlled by the `capacity-icon:` style property (default: `multiplier`, rendering as `×`). The tri-state utilization underline is described in `rendering.md` § Lane utilization underline. See also `rendering.md` § Swimlane Capacity and § Item size chip.

**Examples — switching the glyph:**

```nowline
// People-based capacity (uses default people-icon SVG from the renderer's library)
default swimlane capacity-icon:person

swimlane platform capacity:5
  item auth size:l capacity:2    // renders as: l 2 [person] (effort 2w ÷ capacity 2 = 1w bar; meta driver is chip; suffix uses person glyph)
```

```nowline
// Story-points-based capacity
default swimlane capacity-icon:points

swimlane backend capacity:13
  item rewrite size:l capacity:8   // renders as: l 1.25d 8 ★ (effort 2w ÷ capacity 8 = 1.25d; folds to days when no whole-week match)
```

**Example — custom symbol and inline literal:**

```nowline
config

symbol budget "Budget" unicode:"💰" ascii:"$"

style finance capacity-icon:budget
style adhoc capacity-icon:"⚙"

default swimlane style:finance

roadmap ops "Operations"

swimlane payroll capacity:50000
  item q1-payroll size:m capacity:12000
swimlane tooling style:adhoc capacity:5
  item ci-revamp size:l capacity:2
```

**Example — tri-state utilization underline:**

```nowline
roadmap r "Utilization demo" start:2026-01-05 length:6w

size m effort:2w

// Default thresholds (warn:80%, over:100%) — three lanes show the
// three colors side by side at the same horizontal position.
swimlane healthy capacity:5
  item a size:m capacity:2     // load 2/5 = 40% → green underline
swimlane stressed capacity:5
  item b size:m capacity:4     // load 4/5 = 80% → yellow underline
swimlane overloaded capacity:5
  parallel
    item c size:m capacity:4
    item d size:m capacity:2   // load 6/5 = 120% → red underline
```

```nowline
// Custom thresholds — tighter warn band, slack on over.
default swimlane utilization-warn-at:60% utilization-over-at:120%

swimlane backend capacity:8
  item rebuild size:l capacity:5    // load 5/8 = 62.5% → yellow
```

```nowline
// Opt out of the underline on a specific lane.
swimlane research capacity:3 utilization-warn-at:none utilization-over-at:none
  item explore size:m capacity:5    // no underline; capacity badge still shows "3×"

// Opt out globally; re-enable per lane.
default swimlane utilization-over-at:none
swimlane critical capacity:5 utilization-over-at:100%
  item ship size:l capacity:6       // global default suppresses; lane override re-enables → red
```

#### Sizing precedence

When an item declares both `size:` and `duration:`, the explicit `duration:` literal wins for bar width **and** for the meta line: the size chip is not shown (only the literal appears as the driver token). When only `size:` is declared, the item's duration is calculated as `effort ÷ item_capacity` (item `capacity:` defaults to `1` when absent); the meta line shows the size chip only — calendar span reads from the bar width. When only `duration:` is declared, the bar width is the literal value with no derivation and the meta line shows that literal.

| `size:` | `duration:` | `capacity:` | Resulting duration                                |
| ------- | ----------- | ----------- | ------------------------------------------------- |
| `l`     | —           | —           | `size.l.effort ÷ 1` (e.g. `2w`)                   |
| `l`     | —           | `2`         | `size.l.effort ÷ 2` (e.g. `1w`)                   |
| `l`     | `2w`        | `2`         | `2w` (literal wins; meta line shows `2w` only — no chip) |
| —       | `2w`        | `2`         | `2w` (capacity does not divide a literal duration) |
| —       | —           | —           | Validation error — item needs at least one of `size:`/`duration:` |

### Anchor Declaration

An anchor is a named date on the timeline. Items reference anchors via `after` and `before` to pin their position.

```nowline
anchor kickoff date:2026-01-06
anchor code-freeze "Code Freeze" date:2026-05-01
anchor "Project Kickoff" date:2026-01-06
```

Anchors are the only place absolute dates appear in the DSL (milestones optionally have dates too). The `date:` property is required on every anchor. See `rendering.md` for visual treatment.

### Label Declaration

A `label` is a semantic tag / chip vocabulary item. Labels are declared in the roadmap section so that content and vocabulary live together; their visual defaults live in config via `default label` and referenced `style` blocks.

```nowline
label enterprise "Enterprise readiness" style:enterprise
label security "Security hardening" style:enterprise-red
label low-confidence style:risky-dotted
```

A `label` line follows the universal `[id] ["title"]` pattern and accepts:

- `style:id` — reference to a named style declared in config. Styles the label's own chip/badge.
- Universal properties — `labels:`, `link:`, and the `description` sub-directive.

The id is the lookup key on entities (`labels:enterprise`). The chip renders the label's optional `title` when provided, falling back to the id verbatim, the same rule as size and status chips. That lets the id carry a prefix it needs to stay unique in the file's one namespace (`label team-web "web"` alongside `team web`) while the chip reads `web`. Chip width follows the text, so authors who want compact chips keep titles short or omit them.

Raw style properties (`bg`, `fg`, `text`, `border`, etc.) are **not** allowed on a `label` line. When an author wants a variant — e.g. a red-background `security` chip, or a dotted-border `low-confidence` chip — they declare a fresh named style in config (`style enterprise-red` with `bg: red` indented beneath, etc.) and reference it from the label.

A label's style applies only to the label's own chip/badge as rendered on a host entity — it never styles the host entity itself. If an author wants every entity tagged `enterprise` to appear blue, they set `style:enterprise-look` on those entities directly or via `default item style:enterprise-look`.

Labels used on items without a matching `label` declaration are valid (see Validation Rule 16). They render with chip defaults from `default label` (if declared in config) or system defaults otherwise.

### Size Declaration

A `size` declaration maps a named t-shirt size to a single-engineer **effort** budget. Items reference a size via `size:NAME`; the system divides the effort by the item's `capacity:` to derive the bar's calendar duration. Sizes live in the roadmap section so vocabulary co-locates with content.

```nowline
size xs "Extra Small" effort:0.5d
size s "Small" effort:3d
size m "Medium" effort:1w
size l "Large" effort:2w
size xl "Extra Large" effort:1m
```

A `size` line follows the universal `[id] ["title"]` pattern and accepts:

- `effort:<duration literal>` — **required**. The single-eng effort budget. Decimal-aware (`0.5d`, `1.5w`); positive non-zero.
- Universal properties — `description`, `link:`.

The id is the identifier used as the lookup key (`size:xs`, `size:l`). On items, the on-bar size chip renders the size's optional `title` when provided, falling back to the id verbatim (case as typed). Authors who want the classic uppercased t-shirt look pin it explicitly: `size m "M" effort:1w` renders `M`, `size m effort:1w` renders `m`, `size med effort:1w` renders `med`. The title also surfaces in legends, tooltips, and elsewhere — see `rendering.md` § Item size chip. Changing a `size` declaration's `effort:` later rescales every sized item that hasn't pinned an explicit `duration:` literal.

`size` declarations must appear in the roadmap section before any swimlane or item that references them.

**Effort vs. duration.** A size carries effort calibrated to a single engineer; an item's calendar duration falls out of `effort ÷ capacity:`. An item that overrides with an explicit `duration:LITERAL` ignores the derivation entirely for both bar width and meta-line display (no size chip on the meta line). See "Sizing precedence" under Capacity for the full table.

### Status Declaration

A `status` declaration extends the built-in set of item/swimlane/parallel/group status values (`planned`, `in-progress` / `active`, `done` / `completed`, `at-risk`, `blocked`). The aliases `active` (= `in-progress`) and `completed` (= `done`) canonicalize at the layout boundary — both spellings are valid input. Custom statuses are declared in the roadmap section so that vocabulary lives with the content that uses it.

```nowline
status awaiting-review "Awaiting Review"
status in-review "In Review"
status deferred "Deferred"
```

A `status` line follows the universal `[id] ["title"]` pattern and accepts:

- Universal properties — `description`, `link:`.

The id is the identifier used as the lookup key on entities via `status:NAME`. The optional title is for rendering in legends, chips, and status displays; when absent, renderers fall back to the id.

`status` declarations must appear in the roadmap section before any entity that references them.

Custom statuses have no inherent semantics beyond what renderers assign — the DSL only guarantees the value resolves and can carry a display title. A custom status draws the neutral slate tint and dot unless it takes a `style:` of its own: its `bg`, `fg` and `text` then tint the bars of the items that have it (see "Styles on vocabulary and markers" under Config Section). An item's own `default item` line and `style:` still win.

### Wave Declaration

A `wave` is a strict, sequential barrier that spans every swimlane: **no item in wave k+1 starts before every item in wave k has ended.** A wave opens for every lane at the instant the previous wave's slowest member ends, so lanes that finish early wait at the boundary. Waves are declared once, in order, in the roadmap section, and work joins a wave through the `wave:` property on `item`, `group`, or `parallel`. The rationale, the layout algorithm, and 21 worked examples live in [`specs/waves.md`](./waves.md).

```nowline
anchor fy-budget "FY budget" date:2026-03-02

wave discover "Discover"
wave build "Build"
wave launch "Launch" after:fy-budget

swimlane web "Web"
  item research "UX research" duration:2w wave:discover
  group wave:build
    item checkout "Checkout v2" duration:3w
    item a11y "Accessibility pass" duration:1w
  item launch-page "Launch page" duration:1w wave:launch
swimlane ops "Ops"
  item on-call "On-call and KTLO" duration:10w

milestone beta "Beta" after:build
```

A `wave` line accepts:

| Slot or key | Status | Meaning |
| --- | --- | --- |
| id (positional) | **required** (`NL.E1100`) | The wave's identity. It joins the single shared id namespace (Structural Rule 2). |
| title (positional) | optional | The strip label. Falls back to the id. |
| `after:` | optional; one value or a list | **Start floor.** The wave cannot open before the latest of its elements. Each element must be an anchor id, the id of a milestone that has `date:`, or an ISO date (at most one date). Any other kind of entity is `NL.E1106`, a warning: that element is dropped and the wave waits for the rest. Inline dates follow Validation Rules 24b, 27 and 28. |
| `length:` | optional; one duration literal | **Minimum span.** The wave stays open at least this long after it opens, measured as an item's `duration:` that starts with the wave would be (working time under `calendar:business`). It is a floor, not a cap: work that runs longer grows the wave, with no diagnostic. A value that is not one positive duration literal is `NL.W1102`, a warning, and the key is ignored. `length:none` opts out of `default wave length:` (see "Defaults"). Specified, not built yet ([`specs/waves.md`](./waves.md) § 14). |
| `style:` | optional (universal) | Wave colours: `bg` opts the wave into a column tint, `fg` colours its boundary line, `text` its strip label, `border` sets the boundary dash (`solid`, `dashed`, `dotted`), and `icon` leads the strip label. See [`specs/rendering.md`](./rendering.md) "Waves". |
| `owner:`, `status:` | optional | Not painted. Exported: the XLSX Waves sheet's Owner and Status columns, and the owner as an MS Project assignment on the wave-end task. |
| `labels:`, `link:`, `description` | optional (universal) | Not painted. All three are carried in the AST and JSON; LSP hover shows `labels:` and `description`. The XLSX Waves sheet writes `link:` and `description`, and MS Project writes them on the wave-end task. `labels:` is exported nowhere and draws the warning `NL.W0706` (Validation Rule 16b). |
| `footnote:` | error | Waves host footnotes through `on:`. |
| `before:`, `date:`, `start:`, `duration:`, `size:`, `capacity:`, `remaining:`, `wave:` | **warning** (`NL.E1105`), the key is ignored | A wave's span comes from its items, held open at least its `length:`. To give a wave a deadline, add a dated milestone `after:<wave>`; it turns red when the wave runs late. |
| any other key | warning (`NL.W0700`) | Ignored. |
| raw style properties | error (Validation Rule 20) | — |

**Membership and inheritance.** The `wave:` value is exactly one declared wave id (`wave:[w1]` is the same as `wave:w1`; a list of two or more is an error). The *effective wave* of an item is its own `wave:` value, else that of its nearest enclosing `group` or `parallel` that carries one; swimlanes never contribute.

- `wave:` is allowed on `item`, `group`, and `parallel` only. On a `swimlane` it is a warning and is ignored (a lane spans every wave; wrap its items in `group wave:<id>` instead), and so it is on `milestone` (use `after:<wave>` to mark the end of a wave) and every other entity (`NL.E1104`).
- A descendant may repeat its container's `wave:` value. A **different** value is an error (`NL.E1102`), so a descendant cannot opt out of its container's wave.
- A `group` or `parallel` with no `wave:` may hold children in different waves. That is how a group spans waves and how parallel tracks sit in different waves.
- `group wave:<id>` is the idiom for a run of a lane's work. When it has no title, no `style:`, no footnote naming it and no `owner:` (a `default group owner:` counts), it draws nothing; it only assigns membership. `labels:` does not count, since a group draws no label chips. Prefer per-item `wave:` for one to three items.

**Background work.** An item whose effective wave is empty is *background work* (on-call, KTLO, ongoing support). It produces no diagnostic. A barrier never holds it back and its own end never extends a wave, but it still follows lane order and its own `after:`, so it can delay a later member of its own lane. The renderer draws it hatched.

**Scheduling.** Each wave spans `[S_k, E_k]` on the time axis. `S_1` is the roadmap start (or the wave's floor, if later); `E_k` is the latest of `S_k`, the wave's length end (`S_k` plus its `length:`, when it has one) and the latest end of any member (so an empty wave with no length has zero width); `S_{k+1}` is `E_k`, or the wave's floor if that is later, which leaves a gap. Inside a wave every lane schedules exactly as it does today; an item in wave k simply cannot start before `S_k`. A wave id is a valid `after:`, `before:`, and `on:` target (see "Dependencies and Anchoring").

**Ordering.** Wave order is declaration order (Design Rule 6). A `wave:` property must name a wave declared earlier in the roadmap section than the top-level entry that contains it, the same forward-declaration rule `size:` and `status:` follow (Validation Rule 15). `after:`, `before:`, and `on:` may name waves from anywhere in the file, like any other id. Recommended style: declare all waves together, after sizes and statuses and before the first swimlane. `default wave` sets `length:`, `owner:`, `status:` and style for every wave that does not write its own (see "Defaults"); the `wave:` key is not allowed on any `default <entity>` line, `default wave` included (see "Banned on `default`").

**A roadmap "has waves"** when its file declares at least one wave with a valid id. In a roadmap without waves, every `wave:` key (including one on a `default` line) is ignored with the warning `NL.W0702`, so v1 files that already carry a stray `wave:` key keep rendering. The bare word `wave` stays a valid identifier and value (`item wave`, `after:wave`, `labels:[wave]`); `waves`, `wave-1`, and `wavefront` are ordinary identifiers.

### Milestone Properties


| Property | Type                  | Description                                                                                                                                          |
| -------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `date`   | ISO date              | Fixed date for the milestone. Optional if `after:` is present; required if `after:` is absent.                                                        |
| `after`  | identifier or list    | `after:id` or `after:[id1, id2]` — the milestone is met when all referenced entities finish (i.e. after the latest of them). A wave id means the end of that wave (`milestone beta after:build`). Optional if `date:` is present; required if `date:` is absent. |
| `owner`  | person or team ref    | Optional. Not drawn; exported to the XLSX Milestones sheet and as an MS Project assignment. |
| `status` | status                | Optional. Not drawn; exported to the XLSX Milestones sheet. Rule 15 applies: a custom status is declared above the milestone. |


At least one of `date:` or `after:` is required on every milestone. Three valid forms:

- **Date-fixed** — `milestone v1-ga "v1 GA" date:2026-06-30`. Pinned to a specific date.
- **Dependency-driven** — `milestone v1-ga "v1 GA" after:[core-api, audit-log]`. Occurs when dependencies finish; the date is derived by the renderer.
- **Both** — `milestone v1-ga "v1 GA" date:2026-06-30 after:[core-api, audit-log]`. The `date:` is an intended target, not a hard cap. Slippage (dependencies not converging by the target date) is a rendering concern, not a validation error.

See `rendering.md` for visual treatment.

### Roadmap title and the header card

The roadmap line's title is optional. A missing title shows the id in the header card (`roadmap platform-2026` draws `platform-2026`). An empty one, `roadmap platform-2026 ""`, draws no card when the line has no `author:`, `owner:`, `link:`, `logo:` or `icon:` to put in one: the lane tabs take the left column in `header-position:beside`, and the 72 px band goes in `above`. With any of those set, an empty title still draws the card, without title text. The empty title is for a roadmap dropped into a slide or a page that already carries its own title. See `rendering.md` § Roadmap Header.

### Roadmap `start:` and absolute dates

The `roadmap` declaration accepts an optional `start:YYYY-MM-DD` property that anchors the timeline baseline:

```nowline
roadmap platform-2026 "Platform 2026" start:2026-01-06
```

Rules:

- If the file contains any `anchor` declaration, or any `milestone` with a `date:` property, `start:` is **required** on the roadmap.
- Every such anchor date and every dated milestone's date must be on or after `start:`.
- A roadmap with no absolute dates (schedules expressed purely with `duration:` and `after:`) does not need `start:`.

Renderers treat `start:` as the left edge of the timeline. A roadmap with no `start:` and no dates is purely relative — renderers choose their own reference date (e.g. the day of rendering).

### Roadmap `logo:` and `logo-size:`

The `roadmap` declaration accepts an optional company logo. The logo renders left of the title and author inside the roadmap header card, in both `header-position:beside` and `above`.

```nowline
roadmap platform-2026 "Platform 2026" author:"Acme Engineering" logo:"./brand/acme.svg"
```

- `logo:"path"` — path to the logo file, resolved relative to the `.nowline` file's directory. Forward slashes on all platforms (same rule as `include`). Only local paths are supported. URLs (`http://`, `https://`, `file://`, `data:`) are not special-cased: they validate, are treated as a path, fail to resolve, and draw the missing-file warning at render time. Absolute paths are discouraged but allowed for authoring tools that resolve against a known root.
- `logo-size:<preset>` — size preset (`xs | sm | md | lg | xl`). Defaults to `md`. Sets the drawn logo height (18 to 72 px); the width follows the logo's own aspect ratio, so the logo fills its slot whether the source is larger or smaller. A logo taller than the title and author grows the header card. See `rendering.md` § Company Logo Size Presets.

**Supported formats.** The renderer accepts `.svg`, `.png`, `.jpg` / `.jpeg`, and `.webp`. Format is determined by file extension; content-type is not sniffed. Any other extension draws a render-time warning (below), not a validation error.

**Asset resolution.** Logo resolution happens at render time, not at parse time, so a `.nowline` file referencing a missing logo is still a valid document (`nowline <input> --dry-run` does not require the asset to exist). At render time, when the asset is missing, has an unsupported extension, or cannot be parsed, the renderer emits a warning and renders as if no logo were declared; `nowline <input> --strict` (and the equivalent renderer option) promotes warnings to errors. See `rendering.md` § Company Logo Error Handling.

**Portability.** Because `logo:` is a path, a `.nowline` file is not self-contained. To ship a self-contained artifact, inline the logo at export time (the renderer embeds SVG inline and raster formats as base64 `data:` URIs; see `rendering.md` § Roadmap Header). The DSL has no inline `data:` form, to keep the text readable; a `data:` value is just a path that will not resolve.

### Footnote Declaration

A footnote is an annotation that attaches to one or more entities via `on:`.

```nowline
footnote "Vendor dependency" on:audit-log
  description "Blocked until vendor contract is signed."

footnote capacity-risk "Team capacity risk" on:[mobile, platform]
  description "Both teams are understaffed through Q2."
```

The `on:` property is required and references one or more identifiers of entities the chart can mark with the footnote's number: item, swimlane, group, parallel, anchor, milestone, wave. Any other declared id (a person, team, label, size, status, footnote or the roadmap) is dropped from `on:` with the warning `NL.W0710` when `on:` keeps another element, and is the error `NL.E0506` when it was the only one (rule 13a), since the note would otherwise sit in the footnote panel with nothing on the chart pointing to it. An empty list (`on:[]`) is the warning `NL.E0408` and the key counts as not written, so it leaves the footnote with no `on:` (`NL.E0505`). When referencing multiple entities, use bracket notation: `on:[id1, id2]`. Footnotes follow the universal `[id] ["title"]` pattern. A footnote's id names the footnote only; it cannot be an `on:` target (rule 13a).

Footnotes are numbered sequentially by document order: the file's own footnotes as declared, then each merged include's in include order (an isolated include's continue after those; see [Include Declaration](#include-declaration)). The id does not affect the number. Its number appears on every entity the footnote is attached to: in the upper-right of an item bar, a swimlane's frame tab, a wave's strip cell or a group's or parallel's title row, and as a superscript after an anchor's or milestone's label. An entity with several footnotes shows them as one run in ascending order (`2,4`); past three it shows the first two and `+` (`1,2,+`), and the validator warns (rule 13b). See `rendering.md` § Footnotes. The full footnote text renders in a footnote section below the roadmap. See `rendering.md` for visual treatment.

### Include Declaration

`include` pulls another `.nowline` file into the current file. Two optional properties — `config:` and `roadmap:` — control how the included file's content is handled. They operate on two independent categories:

#### What each mode controls


| Category                             | What it contains                                                                                                     | Examples                                                       |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| **Config** (rendering configuration) | scale block, calendar block, styles, symbols, colors, defaults, `non-working` and `working` declarations                                                                       | Everything between `config` and `roadmap` in the included file |
| **Roadmap** (content)                | `roadmap` declaration, persons, teams, anchors, labels, sizes, statuses, waves, swimlanes (+ contained items/parallel/groups), milestones, footnotes | Everything after `roadmap` in the included file. Waves never merge: every participating file declares the same waves (Include Rule 12). |


#### `config:` mode


| Mode                     | Behavior                                                                                                                                                                                                                                                                    |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `config:merge` (default) | The child's config items are merged into the parent's config. On name collision, the **parent wins** and the parser emits a **warning** per collision identifying the shadowed definition and its source file. A `non-working` or `working` declaration collides only with a parent declaration of the same keyword and name; unnamed ones never collide and always merge. Config is always merged before roadmap content is processed. |
| `config:ignore`          | The child's config items are dropped entirely. If the child's roadmap content is merged (`roadmap:merge`), it resolves styles from the parent's post-merge config.                                                                                                          |
| `config:isolate`         | The child's config items are only available within the child file. The parent's config is only available in the parent file (and to any already-merged roadmap items in the parent). Neither side's config bleeds into the other.                                           |


#### `roadmap:` mode


| Mode                      | Behavior                                                                                                                                                                                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `roadmap:merge` (default) | The child's content entities are merged into the parent. On name collision, the **parent wins** and the parser emits a **warning**. If a swimlane collides, its contained items are also dropped. Merged content resolves styles from the post-merge config. References still stay inside a file: the child's `after:`, `before:` and `on:` name only its own ids (Reference rule 1, `NL.E0302`). |
| `roadmap:ignore`          | The child's content entities are dropped. Only the child's config is processed (subject to `config:` mode). Use for shared style libraries. Shared label, status, and size vocabulary — since they are all roadmap content — uses `roadmap:merge` instead. |
| `roadmap:isolate`         | The child's content stays scoped to the child file. The child uses only the child's config. The child must contain a `roadmap` declaration (needed for the region label). The isolated content renders as a visually distinct region — see `rendering.md`.   |


In all cases, the result renders as a combined drawing as if it were one file.

#### Processing Order

Includes are processed in **file order, depth-first**. When the processor encounters an `include`, it immediately processes that child file (and the child's includes recursively) before continuing with the next declaration in the parent. Config is merged before roadmap content at each level.

```
1. Process includes (depth-first, recursive)
2. Merge/resolve config (per config: mode)
3. Merge/resolve roadmap content (per roadmap: mode, using post-merge config)
```

#### Collision Handling

On `merge`, when the parent and child both declare an entity with the same identifier:

- **Config items** (styles, symbols, colors): parent wins, child's definition is dropped, warning emitted.
- **Calendar declarations** (`non-working`, `working`): collisions are per keyword, so `non-working h` and `working h` coexist. A child's named declaration is dropped with the shadowing warning when the parent already held one with the same keyword and name; the warning reads `Non-working "h" from child.nowline is shadowed by the parent's definition.` (or `Working "h" …`) and has no code. Unnamed declarations never collide, so they all merge, and the order they merge in changes nothing (see "Non-working Declaration"). A child's own duplicate id is `NL.E0907` in the child, not a collision.
- **Roadmap entities** (swimlanes, persons, teams, labels, sizes, statuses, anchors, milestones, footnotes, etc.): parent wins, child's entity is dropped, warning emitted. If a swimlane collides, its contained items are also dropped.
- **Defaults**: `default <entity>` lines can be declared in both parent and child. On collision of entity type, the parent's `default <entity>` wins and a warning is emitted.
- **Waves** are exempt from parent-wins merge. A child's waves are never merged and never draw a shadow warning: Include Rule 12 requires every participating file to declare the same waves (same ids, order and resolved start floors), so the parent's list is the list. Title and other presentation differences are a warning (`NL.W0701`), and the parent's definition is used.

#### Diamond Includes (same file via multiple paths)

When the same file is reachable from multiple parents:

- **Duplicate include in the same file** — `NL.E0205`, a warning: the repeat is ignored. Writing `include "teams.nowline"` twice in one file is a mistake, but the file means the same with one.
- **Diamond** (A includes B and C, both B and C include D) — valid. D is processed once on first encounter (depth-first). Each parent independently controls whether D's config merges into its own scope. Entities from D are not duplicated.
- **Circular includes** — error. Detected when a file appears in the currently-resolving stack (not the completed set).

#### Examples

```nowline
// Shared style library — pull config only, no content
include "brand-styles.nowline" roadmap:ignore

// Shared team definitions — merge everything (default)
include "teams.nowline"

// Strip foreign styling, keep content
include "snippet.nowline" config:ignore

// Fully self-contained foreign roadmap
include "partner.nowline" config:isolate roadmap:isolate

config

roadmap platform-2026 "Platform 2026" scale:1w

swimlane platform owner:platform
  item auth-refactor "Auth refactor" size:l after:kickoff
```

#### Common patterns

- `**include "brand.nowline" roadmap:ignore**` — shared style library. Pull in styles/labels, no content.
- `**include "teams.nowline"**` — merge config and content (both defaults). Brings in team/person declarations and any styles they define.
- `**include "snippet.nowline" config:ignore**` — strip foreign styling. Content merges but resolves against parent's config.
- `**include "partner.nowline" config:isolate roadmap:isolate**` — embed a foreign roadmap as a self-contained visual region with its own styling.

#### Scoping rules for `config:isolate`

- Config items (styles, symbols, colors, defaults) from the isolated file are **not visible** to the parent or other includes.
- Config items from the parent are **not visible** to the isolated file's entities.
- Identifiers (items, swimlanes, anchors, etc.) are governed by `roadmap:` mode, not `config:` mode.

#### Scoping rules for `roadmap:isolate`

- The child's content stays scoped to the child file and uses only the child's config.
- The child's swimlanes, items, anchors and milestones render inside a dashed-border region labeled with the child's roadmap title. Its anchors and milestones take the region's own marker row, under the label, and their cut lines stop at the region's last lane.
- The child's footnotes join the chart's one footnote panel, under the region's title, numbered on after the parent's (and after any isolated include before it).
- References stay inside a file: the child's `after:`, `before:` and `on:` resolve against its own ids, and the parent cannot name the child's (or the reverse). Either one is `NL.E0302` in the file that holds the reference (Reference rule 1).
- The region includes an indicator (icon or badge) to distinguish it from native content.
- Timeline scale is shared — the child's content aligns to the parent's scale/axis.
- Waves are shared like the time axis: the child must declare the same waves (Include Rule 12), and its lanes take part in the global barriers. Its `wave:` values map to the parent's waves by id; its other ids stay invisible to the parent.
- The child must contain a `roadmap` declaration (error if missing).

#### General rules

Includes are resolved relative to the including file's directory. Paths use forward slashes on all platforms. Includes must appear before `config` and `roadmap` — they are the first declarations in a file.

Included files can themselves contain `include` declarations (transitive includes). Circular includes are a validation error.

### Config Section

The optional `config` section marker must appear before `roadmap`. Config keywords follow at the top level (not indented under `config`). It defines:

**Scale** — column width and axis labels are configured in two places:

1. The `roadmap` declaration sets the column width with `scale:<duration>` (e.g. `scale:2w`, `scale:1q`). This is a raw duration literal; it defaults to `1w` when omitted. Items with durations finer than `scale:` remain valid and draw at their true width inside the column, down to a 1 px floor (see `rendering.md` "Item Bars").
2. Axis display settings live in an optional `scale` config block. Every property is optional; anything unspecified is chosen by the renderer.

```nowline
config

scale
  label-every: 2
```

- `label-every` — show an axis label every Nth column. Defaults to the renderer's choice.

`label-every` is the block's only key. Any other key, `name:` and `label:` (an axis label format with `{n}`) included, draws the unknown-property warning `NL.W0700` and is ignored: layout never read them, and they were removed from this specification rather than implemented.

The `scale` config block is optional. A file can declare `scale:2w` on its `roadmap` with no `scale` block and the renderer picks all display defaults.

**Calendar** — day-arithmetic configuration (how many days per week, month, quarter, year). Selected via the `calendar:` property on the `roadmap` declaration. All three modes resolve to the same internal shape — four integer fields — so the rest of the system treats them uniformly.

```nowline
roadmap platform-2026 "Platform 2026" start:2026-01-06 scale:2w calendar:business
```

- `calendar:business` (default) — engineering working-day arithmetic. `days-per-week:5`, `days-per-month:22`, `days-per-quarter:65`, `days-per-year:260`.
- `calendar:full` — calendar-day arithmetic including weekends. `days-per-week:7`, `days-per-month:30`, `days-per-quarter:91`, `days-per-year:365`.
- `calendar:custom` — author-supplied values via the `calendar` config block below.

The default is `business` because engineering roadmaps almost always count working days when sizing work.

**Non-working and working days** — `non-working` and `working` declarations, beside `calendar`, say which dates consume no work and which are exceptions to that. They have their own section, "Non-working Declaration" below.

Under `calendar:business` the date axis counts working days and hides weekends, so a `duration:1m` bar (22 working days) spans about one month column. Month, quarter, and year ticks still sit on real month / quarter / year starts, and a boundary that falls on a weekend sits at the seam (see [`rendering.md` § Timeline Scale](./rendering.md#timeline-scale)). Under `calendar:full` and `calendar:custom` the axis counts calendar days and nothing is hidden.

**No-transitivity rule.** Each `days-per-*` field is independently defined. A duration like `1y` resolves to `days-per-year` directly — not by multiplying through months or weeks. This is why business mode's `1y` = 260d, not `12 × 22d = 264d`. Likewise a quarter is 13 weeks in both presets (business `1q` = 65d, full `1q` = 91d), not three months (`3 × 30d = 90d`). Year, quarter, month, week, and day are each first-class units with their own conversion to days.

**Preset reference** — the values baked into `calendar:business` and `calendar:full`, written in the same shape as a custom `calendar` block. These live hardcoded in the runtime; authors cannot and need not write them in a `.nowline` file:

```nowline
// calendar:business (hardcoded in the runtime; not valid DSL)
calendar
  days-per-week: 5
  days-per-month: 22
  days-per-quarter: 65
  days-per-year: 260

// calendar:full (hardcoded in the runtime; not valid DSL)
calendar
  days-per-week: 7
  days-per-month: 30
  days-per-quarter: 91
  days-per-year: 365
```

**Custom calendars** — when the roadmap declares `calendar:custom`, supply all four `days-per-*` fields in a `calendar` config block:

```nowline
config

calendar
  days-per-week: 6
  days-per-month: 26
  days-per-quarter: 78
  days-per-year: 312

roadmap rotating-shift "Rotating Shift Schedule" calendar:custom
```

All four entries are **required** and must be positive integers. There is no partial form — `custom` means fully specified. Mixing `calendar:business` or `calendar:full` (or the default) with a `calendar` config block is an error.

**Styles** — named visual definitions. Each style follows `[id] ["title"]` and has properties indented beneath it:

```nowline
config

style enterprise "Enterprise readiness"
  bg: blue
  fg: navy
  text: white
  border: solid
  icon: shield

style risky
  border: dashed
  fg: orange

style subtle
  bg: gray
  text: white

style elevated
  shadow: hard
  bg: white

style code-task
  font: mono
  bg: gray

style heading
  weight: bold
  text-size: lg

style concurrent
  bracket: solid
```

Style properties:


| Property        | Type            | Description                                                                                                                                             |
| --------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bg`            | color or `none` | Background/fill color. Named (`red`, `blue`, `yellow`, `green`, `orange`, `purple` (alias `violet`), `gray` (alias `grey`), `navy`, `white`), a declared `color` id, hex (`#2563eb`), or `none` (transparent). |
| `fg`            | color or `none` | Border/outline color. Named, a declared `color` id, hex, or `none` (no border).                                                                         |
| `text`          | color or `none` | Text color. Named, a declared `color` id, hex, or `none` (hides text).                                                                                  |
| `border`        | enum            | Border/line style: `solid`, `dashed`, `dotted`.                                                                                                         |
| `icon`          | identifier or string | Icon drawn in the entity's slot, ahead of the text it leads and in that text's colour: an item's title, a swimlane's frame tab, a group's or parallel's header, a label chip, the roadmap header's title, a wave's strip label, and the vocabulary and marker slots in the table under "Styles on vocabulary and markers" below. Built-in identifiers (rendered from a curated SVG library, identical across platforms): `shield`, `warning`, `lock`, `calendar`, plus the capacity-icon vocabulary (`multiplier` draws `×`). Custom: any identifier declared by a `symbol` declaration in config (draws its `unicode:`). Inline: a double-quoted Unicode literal (`"💰"`, `"\u{1F464}"`), font-dependent. `none` (default) draws nothing and reserves no space. An explicit `icon:` survives `text:none`: the words are hidden and the icon draws alone. Every entity that takes `style:` draws it, so it never warns `NL.W0703`. Slots and sizes: [`rendering.md` § Entity icons](./rendering.md#entity-icons). |
| `shadow`        | enum            | Drop shadow: `none` (default), `subtle`, `soft`, `hard`. `soft` still parses but draws as `subtle`, with the warning `NL.W0712`.                         |
| `font`          | enum            | Font family preset: `sans` (default), `serif`, `mono`.                                                                                                  |
| `weight`        | enum            | Font weight: `thin`, `light`, `normal` (default), `bold`.                                                                                               |
| `italic`        | boolean         | Italic text: `true` or `false` (default).                                                                                                               |
| `text-size`     | enum            | Text size preset: `xs`, `sm`, `md` (default), `lg`, `xl`. System owns the absolute pixel mapping.                                                       |
| `padding`       | enum            | Inset padding: `none`, `xs`, `sm`, `md` (default), `lg`, `xl`.                                                                                          |
| `spacing`       | enum            | Space between children: `none`, `xs`, `sm`, `md`, `lg`, `xl`. Default varies by entity.                                                                 |
| `header-height` | enum            | Timeline date-strip height. Roadmap-only (`NL.W0703` on another entity's `default`): `none` (no date strip, top or bottom; with `timeline-position:bottom` or `both` it draws the warning `NL.W0704`), `xs` 16 px, `sm` 20 px, `md` 24 px (default), `lg` 32 px, `xl` 40 px. |
| `corner-radius` | enum            | Corner rounding: `none`, `xs`, `sm`, `md`, `lg`, `xl`, `full`.                                                                                          |
| `bracket`       | enum            | The header bracket over a group's or parallel's dates: `none`, `solid` (group default), `dashed` (parallel default). Containers only.                   |
| `capacity-icon` | identifier or string | Glyph used as the suffix to capacity numbers on lanes and items. Built-in identifiers (rendered from the same curated SVG library as `icon:`): `none`, `multiplier` (default — `×`), `person`, `people`, `points` (`★`), `time` (`⏱`). Custom: any identifier declared by a `symbol` declaration in config. Inline: a double-quoted Unicode literal — font-dependent. |
| `header-position` | enum          | Where the roadmap header card (title and author) sits. Roadmap-only (`NL.W0703` on another entity's `default`): `beside` (default) puts it in a column left of the chart, 120 to 240 px wide, with the title wrapping to fit and the chart starting to its right; `above` puts it in a full-width 72 px band above the chart, which then spans the whole canvas width. |
| `timeline-position` | enum        | Where the timeline date strip is rendered. Roadmap-only (`NL.W0703` on another entity's `default`): `top` (default), `bottom`, `both`. `both` mirrors the strip at the chart bottom so dates stay readable on tall canvases. `header-height:none` removes every strip, so `bottom` or `both` with it draws no dates and warns `NL.W0704`.   |
| `minor-grid`    | boolean         | When `true`, draws faint dotted grid lines at every tick boundary in addition to the standard major-tick grid. Roadmap-only (`NL.W0703` on another entity's `default`): `true` or `false` (default).                          |
| `attribution-position` | enum     | Where the "Powered by nowline" mark draws. Roadmap-only (`NL.W0703` on another entity's `default`): `auto` (default) takes the first slot with room, in this order; `swimlane` puts it at the bottom of the lane-label column, under the last swimlane's tab (on a paged export, each page's last lane); `header` puts it at the bottom-right of the header card (the card grows one row when its text leaves no room), or in the empty top-left cell when the roadmap draws no card; `bottom` is the band under the content, 35.44 px tall. Only `bottom` adds that band to the canvas, so `auto` drops it whenever another slot fits. There is no `none`: the mark is not optional. An explicit `swimlane` or `header` with no room draws at `bottom` and says so (`NL.I1009`, info); `auto` says nothing. See [`rendering.md` § Attribution](./rendering.md#attribution). |
| `non-working`   | enum            | How non-working days appear under a calendar that has them (`calendar:business`). Roadmap-only (`NL.W0703` on another entity's `default`): `hide` (default) collapses them to a seam; `show` draws them at full width as shaded bands. Set it on `default roadmap`; the render-time `--non-working` option (and its equivalent on each surface) overrides it. See [`working-calendar.md` § 4.2](./working-calendar.md). |
| `hide`          | list            | Parts of an entity's text to leave out, each named by the property that draws it. On an item's meta line: `remaining` (the ` — 30% left` tail; the progress strip stays), `duration` and `size` (the driver token; the bar width stays), `owner` (the owner name and its icon), `capacity` (the `2×` suffix; capacity still sizes the bar and counts toward the lane's utilization). On an item's bar: `status` (the status dot, or a status's `icon:` in its place, and the room it holds; the status still tints the bar and colours its border and meta line). On a swimlane's frame tab: `owner` (the owner badge) and `capacity` (the capacity badge; capacity still draws the utilization underline). On a group's or parallel's header: `owner`. `none` on its own hides nothing. The nearest setting wins whole, not merged: the entity's own `hide:` (the one style key these four may set on their own line, rule 20), then its `style:`, then its `default` line. So `default item hide:remaining` with `style quiet` setting `hide: owner` shows the remaining tail on items that use `quiet`. A part the entity does not draw (`hide:duration` on a group, on its line or its `default` line) warns (`NL.W0703`) and is ignored; a `style` block is not checked, since items and containers can share one. The one style key that takes a list in a `style` block. On any other entity's `default` line it draws nothing and warns (`NL.W0703`). |


All style properties are optional. Unset properties inherit from the system defaults.

**Roadmap-only keys** (`header-height`, `header-position`, `timeline-position`, `minor-grid`, `attribution-position`, `non-working`) are read only from the roadmap's style. Set them on `default roadmap`, or in a `style` block the roadmap references. On any other entity's `default` line they do nothing and draw the warning `NL.W0703` (rule 20). A `style` block is not checked, because one block can serve the roadmap and other entities alike.

**Styles on vocabulary and markers.** A `person`, `team`, `size`, `status`, `anchor`, `milestone` or `footnote` takes `style:` like any other entity, and anchors, milestones and footnotes take a `default` line too. Each draws its style where it shows on the chart, and only the keys that have somewhere to go there:

| Entity | Where it shows | Keys it draws |
| ------ | -------------- | ------------- |
| `person`, `team` | Its name wherever it is an `owner:` that draws: in an item's meta line; in a swimlane's frame tab, a group's or parallel's header, the roadmap header and a footnote's entry, after a person or people glyph | `text` colours the name (and the glyph), `font`, `weight` and `italic` set it, and `icon` replaces the person or people glyph wherever one leads the name, and leads the name in an item's meta line |
| `size` | Its token in an item's meta line, when `size:` drives the bar | `text`, `font`, `weight`, `italic`, and `icon` leads the token (`★ 3`) |
| `status` | The bar of every item that has it | `bg` tints the bar, `fg` colours its border, meta line and status dot, and `text` its title, each only where the item's own chain (`default item`, then its `style:`) left the theme's value. `icon` replaces the status dot, in the dot's colour. A caption that spills out of a narrow bar onto the chart takes the theme's colours, as an item's own `text` does |
| `anchor`, `milestone` | Its diamond, its label in the marker row and its cut line | `bg` fills the diamond, `fg` outlines it and colours the cut line, `border` sets the cut line's dash (`solid` draws it unbroken), `shadow` shades the diamond, `text`, `font`, `weight` and `italic` set the label, and `icon` draws between the diamond and the label |
| `footnote` | Its entry in the footnote panel, and its number on every entity it is attached to | `fg` colours the number, in the panel and on every host, `text` colours the title and description, `font` sets both, `weight` and `italic` set the title, and `icon` draws before the title in the panel entry (not on the numbers on hosts) |

`text:none` on a person, team or size hides its name or token; a person or team with no `icon:` hides its default glyph with the name. An explicit `icon:` survives `text:none` and draws alone in the slot. A milestone that is overrun keeps the theme's overrun colour on the missed date's diamond, and on its label and cut line when it does not slip: the colour marks the slip. `text-size` draws on none of these entities, since their text sits in fixed-size rows the layout is measured from. Every other key draws nothing on them, so it warns `NL.W0703` (rule 20): on the `style:` key, naming every key the style sets that the entity does not draw, and on the key itself on a `default anchor`, `default milestone` or `default footnote` line. The style block itself is not checked, since one block can also serve entities that do draw the key. An entity with no style draws exactly as before. See [`rendering.md` § Styles on vocabulary and markers](./rendering.md#styles-on-vocabulary-and-markers).

`capacity-icon` follows the same value-form contract as `icon:` — a built-in identifier, a custom name from a `symbol` config declaration, or a double-quoted Unicode literal — but applies to the capacity number rendered on lanes and items, not as an entity-leading badge. Default is `multiplier` because it has the cleanest ASCII fallback (`5x`) and reads as a quantity in every context without presupposing a unit type. Roadmaps measuring capacity in people switch via `default swimlane capacity-icon:person`; story-points roadmaps use `capacity-icon:points`; etc. The `none` value renders just the bare number with no glyph.

**Built-in icon names are rendered from a curated SVG library shipped with the renderer**, not from Unicode emoji codepoints. This guarantees consistent visual output across every platform (web, CLI, exports) — emoji rendering otherwise varies dramatically by OS and font (Apple, Google, Microsoft, Linux). Authors who want platform-default emoji rendering can use an inline literal (`capacity-icon:"👤"`) instead of the named `person` icon.

**Symbols** — declare custom named symbols for use by `icon:` and `capacity-icon:`. Each `symbol` line follows the universal `[id] ["title"]` pattern.

```nowline
symbol budget "Budget" unicode:"💰" ascii:"$"
symbol fte unicode:"\u{1F464}" ascii:"@"
symbol star unicode:"⭐"
```

A `symbol` line accepts:

- `unicode:"<string>"` — **required**. The Unicode character (literal or escape, e.g. `"\u{1F464}"`). May be a multi-codepoint grapheme cluster (flag emoji, ZWJ sequences, etc.).
- `ascii:"<string>"` — optional. Short ASCII fallback for terminals/exports that lack the Unicode glyph. Length ≤ 3 ASCII characters. Defaults to `?` when omitted.
- Universal properties — `description`, `link:`.

The id is the lookup key used by `icon:my-symbol` and `capacity-icon:my-symbol`. Custom symbol ids cannot shadow built-in icon names (`none`, `multiplier`, `person`, `people`, `points`, `time`, `shield`, `warning`, `lock`) — the renderer's built-in vocabulary is reserved.

`symbol` declarations must precede any reference in the same file. Authors use the inline Unicode-literal form (`capacity-icon:"💰"`) for one-off symbols; `symbol` declarations are for reusable named ones.

Symbols are config items, so includes treat them as they treat styles. Under `config:merge` (the default) a child's symbols merge into the parent's config and the parent wins a collision, with the shadowing warning. Under `config:ignore` they are dropped. Under `config:isolate` they are visible only inside the child, and the parent's symbols are not visible to the child. A file can reference a symbol declared in a `config:merge` include, at any depth, as well as its own: that is the shared icon set pattern (`include "icons.nowline" roadmap:ignore`). It cannot reference a symbol of the file that includes it. See Validation Rule 17k.

**Colors** declare a named color with its own value in each theme, for use by the color keys `bg`, `fg` and `text`. A named color such as `red` already follows the theme (`#e53935` in light, `#f87171` in dark) and a hex value is the same in every theme; a `color` declaration gives an author's own values the first behaviour, so a customer's brand color reads well in a light CI render and in a dark editor preview from one source.

```nowline
config

color brand "Customer brand" light:#2f855a dark:#48bb78
color brand-ink light:white dark:#0b1220 grayscale:white
color subtle-border dark:none

style brand-chip "Customer"
  bg: brand
  fg: brand
  text: brand-ink

default item fg:subtle-border
```

A `color` line accepts:

- An id, **required**: it is the name `bg:`, `fg:` and `text:` use. The title is optional, as on every declaration.
- `light:`, `dark:` and `grayscale:`, each optional, at least one **required**. Each is the value under that theme. `greyscale:` is accepted for `grayscale:`, as `--theme greyscale` is.
- Universal properties: `description`, `link:`.

A value is anything a color key takes except a `color` id: a hex value (`#2563eb`), a built-in named color or alias (`red`, `grey`, …), or `none`. A named value resolves in its own theme, so `dark:red` is the dark theme's red and `grayscale:blue` the grayscale theme's blue. A `color` id is not a value, so resolution never chains.

A theme the declaration leaves out keeps the default: under it, a key that names the color counts as unset, and the entity keeps the value it would have had without that key (from an earlier `default` line or label style, else the theme's own default). `color subtle-border dark:none` above changes item borders under the dark theme only. A color with a value for every theme is the common case; leaving one out is how an author changes one theme and keeps the others' defaults.

A `color` id is a color name in its own right, in its own namespace (a style, a symbol and a color may share an id). It must not be a built-in color name or alias (`red`, `blue`, `yellow`, `green`, `orange`, `purple`, `violet`, `gray`, `grey`, `navy`, `white`) or `none`, so a built-in name always means the built-in color. `color` declarations must precede any reference, as `symbol` declarations do. `color` is a keyword only where a config declaration starts: it stays valid as an identifier and a value (`item color "Color picker"`, `labels:[color]`, `owner:color`), and a v1 file that uses it that way keeps parsing.

A color id may be used wherever a color key takes a value: `bg`, `fg` and `text` in `style` blocks and on `default <entity>` lines, and through them on every entity a style reaches (label chips, waves, the roadmap). Raw style properties are still banned on roadmap-section entities (rule 20), so a color id is never written on an item line directly. Under each theme the renderer resolves the id to that theme's value; see [`rendering.md` § Custom Colors](./rendering.md#custom-colors).

Colors are config items, so includes treat them as they treat styles and symbols. Under `config:merge` (the default) a child's colors merge into the parent's config and the parent wins a collision, with the shadowing warning (`Color "brand" from brand.nowline is shadowed by the parent's definition.`). Under `config:ignore` they are dropped. Under `config:isolate` they are visible only inside the child, and the parent's colors are not visible to the child. A file can reference a color declared in a `config:merge` include, at any depth, as well as its own: that is the shared-palette pattern (`include "brand.nowline" roadmap:ignore`). It cannot reference a color of the file that includes it. See Validation Rules 17l to 17r for the checks and their codes.

**Defaults** — set default property values for an entity type. Each line declares one default. Supported entity types: `item`, `label`, `swimlane`, `roadmap`, `parallel`, `group`, `milestone`, `footnote`, `anchor`, `wave` (`default wave` is specified, not built yet: [`specs/waves.md`](./waves.md) § 14).

```nowline
default item status:planned shadow:subtle
default label style:subtle corner-radius:full
default swimlane padding:sm spacing:none
default roadmap padding:md header-height:md font:sans
default milestone weight:bold
default footnote style:subtle shadow:subtle
default anchor style:subtle
default parallel bracket:none
default group padding:xs spacing:xs
default wave length:4w
```

`default` is always flat — one declaration per line, one declaration per entity type. When an entity omits a property, the matching default applies. Explicit values on the entity always override defaults. For long default lines, use line continuation (`\`).

**Banned on `default`** — identity-defining, sizing, sequencing, reference, and prose properties cannot be defaulted because they must be explicit on each entity:

| Entity             | Cannot default                                                          | Rationale                                                                                                                                       |
| ------------------ | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `default item`     | `size`, `duration`, `after`, `before`, `remaining`, `link`, `description`, `owner` | `size`/`duration` are sizing properties — at least one is required per item, and they are intentionally explicit. Sequencing creates invisible dependencies. `remaining` is transient progress. `link`/`description` are unique. |
| `default milestone`| `date`, `after`, `link`, `description`                                  | `date`/`after` are identity/sizing properties — at least one is required per milestone.                                                         |
| `default anchor`   | `date`, `link`, `description`                                           | `date` is required and anchor-specific.                                                                                                         |
| `default footnote` | `on`, `link`, `description`                                             | `on` is the attachment target — identity-defining.                                                                                              |
| `default swimlane`, `default parallel`, `default group` | `after`, `before` (and `capacity` on `default swimlane`, below) | Sequencing creates invisible dependencies. |
| `default wave` | `after`, `link`, `description` | A start floor is a fact about one wave. `length:` is allowed: unlike an item's `duration:`, it only sets the shortest a wave may be, and its span still comes from its members ([`specs/waves.md`](./waves.md) § 4.5). |

`description` is banned on every `default <entity>` line, including `default swimlane`, `default roadmap`, `default parallel` and `default group`: it is a per-entity directive, and the `description:` property form is read by nothing.

**The `wave:` key is banned on every `default <entity>` line**, `default wave` included, for the same reason as `after:` (sequencing creates invisible dependencies). The check depends on the roadmap: when it has waves, `default <entity> wave:…` is a warning with the Validation Rule 23 message, and the key is ignored; when it has none, it is the warning `NL.W0702`, because v1 files may already carry the key. On `default wave`, the other keys a wave line does not take (`before:`, `date:`, `start:`, `duration:`, `size:`, `capacity:`, `remaining:`) draw `NL.E1105`, as on a wave line.

Allowed on every `default <entity>`: presentation properties (`style:` and raw style properties — see next paragraph), plus any non-banned property the entity accepts. A default line applies a key the entity draws or exports to every entity of that type that does not set the key itself; the entity's own value wins the whole key, so an item's `labels:[web]` replaces a default `labels:[platform]` rather than adding to it. An entity opts out of a key with `none` (see "Unsetting a key" below). The keys a default applies, beyond presentation:

| Default line | Applies |
| --- | --- |
| `default item` | `status:`, `labels:`, `capacity:` |
| `default swimlane` | `owner:`, `status:`, `utilization-warn-at:`, `utilization-over-at:` |
| `default parallel`, `default group` | `owner:`, `status:` |
| `default milestone`, `default anchor` | `owner:`, `status:` |
| `default wave` | `length:`, `owner:`, `status:` |
| `default footnote` | `owner:` |
| `default label`, `default roadmap` | presentation only |

Any other key the entity accepts is kept as metadata on the default line and draws the warning `NL.W0706` (Validation Rule 16b): `link:` on `default swimlane`, `default parallel`, `default group` and `default roadmap`, `labels:` on every default but `default item` (only items draw label chips), and every non-presentation key on `default roadmap` (one roadmap per file: set `author:`, `start:` and the rest on the `roadmap` line). A key the entity does not accept draws the unknown-property warning `NL.W0700`, as on the entity's own line. A `status:` on a default line is checked like the roadmap line's (Validation Rule 15, `NL.E0303`); a default line merged from a `config:merge` include is checked against the root file's statuses.

**Unsetting a key.** `none` unsets `owner:`, `status:`, `capacity:` and `labels:`, and `length:` on a wave, on the entity that writes it: the entity reads as if it never wrote the key, and as if no default line named it. A defaulted value behaves exactly as if written on the entity, and an unset one exactly as if neither wrote it, so it is drawn, exported and validated the same way as a key that was never there.

```nowline
config

default group owner:sam
default item status:at-risk labels:[platform] capacity:2

roadmap r "R" start:2026-01-05

swimlane core "Core"
  group g "G" owner:none          // no owner
    item a "A" duration:1w status:none labels:none capacity:none
  item b "B" duration:1w labels:[]   // same as labels:none
```

- An empty list is the list spelling of `none` on each of the four keys: `labels:[]` unsets `labels:`, and `owner:[]`, `status:[]` and `capacity:[]` unset their own keys. On any other key an empty list is `NL.E0408`, a warning: the key is ignored, as if unset. If that leaves a construct underdetermined, its own error fires on its own: an item with `duration:[]` and no `size:` is `NL.E0600`, and a footnote with `on:[]` is `NL.E0505`. `none` is written bare: inside a list (`owner:[sam, none]`, `labels:[platform, none]`, `labels:[none]`) it is `NL.E0415`.
- It is valid wherever the key is, whether or not a default applies. Without a default it changes nothing, and it does not warn, since a file's defaults may come from a file that includes it.
- `status:none` draws as no status: `planned`. `capacity:none` is a capacity of 1, as when the key is absent. `owner:none` draws no owner and assigns no MS Project resource.
- The AST and JSON keep the property as written (`owner:none`, `labels:[]`), and the printer writes it back the same way. Layout and the exporters read the key as absent: XLSX leaves the cell blank, MS Project writes no assignment, and Mermaid counts nothing as dropped.
- On a `default` line it sets nothing (an entity without the key is already unset) and draws the warning `NL.W0708`.
- `none` is reserved as an id (`NL.E0305`), so `owner:none` can never name a person or team called `none`, nor `status:none` a declared status.
- `utilization-warn-at:none` and `utilization-over-at:none` keep their own meaning, "no colour band" (Validation Rule 17d). To get the built-in threshold back on a lane under a `default swimlane` threshold, write it: `utilization-warn-at:80%`.

`capacity` is allowed on `default item` (e.g. `default item capacity:1`). It is **not** allowed on `default swimlane` because each lane's budget is intentionally explicit at its declaration site. `utilization-warn-at:` and `utilization-over-at:` (the capacity-adjacent properties), in contrast, are allowed on `default swimlane` (rule 17d); `capacity-icon:` is a style key, allowed on any `default` line.

**Raw style properties are allowed on `default`** as a catch-all escape hatch (e.g. `default item shadow:subtle padding:md`). `default` lives in config, which is the presentation section, so the ban on raw style properties applies to roadmap-section entities, not to `default` lines.

All config entries are optional. If `config` is omitted, all built-in defaults apply.

### Non-working Declaration

A `non-working` declaration takes days out of the schedule, and a `working` declaration puts them back. Durations count working days only, so an item that spans a non-working day ends later, and an item that spans a working exception ends sooner. Both keywords are config entries, declared in the `config` section beside `calendar`, and both share one shape. The rationale, the layout and the worked examples live in [`specs/working-calendar.md`](./working-calendar.md).

```nowline
config

non-working weekend "Weekend" every:[fri, sat]
non-working new-year "New Year's Day" date:2027-01-01
non-working summit "Company summit" start:2026-09-14 end:2026-09-16
non-working shutdown "Year-end shutdown" date:[2026-12-24, 2026-12-25, 2026-12-28]
non-working fridays every:fri start:2026-07-01 end:2026-08-31
working crunch "Crunch Saturday" date:2026-01-10

roadmap r "Platform" start:2026-01-05 calendar:business
```

A declaration accepts:

| Slot or key | Status | Meaning |
| --- | --- | --- |
| id (positional) | optional | Needed only to be the file's `weekend` or to tell two declarations apart in an include collision. It joins no shared namespace: `non-working x` and `working x` are fine together, and `NL.E0907` reports a duplicate within one keyword and one file. |
| title (positional) | optional | The label the chart draws for the day. A dated `non-working` declaration with a title (`date:`, or `start:` with `end:`, without `every:`) is labelled on the chart as its titles joined with `, `, then ` · Nd`, where N is the number of working days it removes (`Thanksgiving · 2d`; the suffix is dropped when N is 0). Under `hide` the label sits on a thin cut line at the seam, under `show` at the band's left edge, both in the marker row. A dated `working` declaration with a title is labelled at the days it turns from non-working to working, as its titles, then ` · +Nd` for the N days (`Release crunch · +1d`), in the marker row with no cut line in either view; a weekday make-up day inside a dated closure counts. A title on a bounded recurrence (`every:` with `start:` or `end:`) is not drawn on the chart, and the editor's hover on such a declaration says so. MS Project names an exception with the titles of the dated declarations behind it, `working` ones included. |
| `date:` | one ISO date, or a list | The dates the declaration covers. Each element is a real calendar day (`NL.E0405`). |
| `start:` | one ISO date | Inclusive. The first day of a range, or the day a recurrence begins. |
| `end:` | one ISO date | Inclusive. The last day of a range, or the day a recurrence stops. Not before `start:` (`NL.E0903`; equal is fine). |
| `every:` | one weekday or a list of `sun`, `mon`, `tue`, `wed`, `thu`, `fri`, `sat` | A weekly recurrence. A name that is not a weekday is `NL.E0904`, and a weekday listed twice is `NL.E0905`. |
| any other key | warning (`NL.E0901`), ignored | Including `style:`, `labels:`, `link:`, `wave:` and raw style properties such as `bg:`. The declaration checks its own keys, so Rule 20 does not apply. |

**Three shapes (`NL.E0900`).** A declaration is exactly one of:

- **dates:** `date:` alone;
- **a range:** `start:` and `end:` without `every:`, the same as listing every date between them;
- **a recurrence:** `every:`, with `start:` and `end:` both optional. With neither it is **open-ended**: it holds in every week of the file. With one it is open on the other side, and with both it holds only inside the window.

Anything else is `NL.E0900`, once on the declaration: no properties, `date:` with any other key, or a lone `start:` or `end:`. `start:` and `end:` take one date each; a list of two or more is `NL.E0902` (a one-element bracket is that date).

**Precedence.** On a given day the most specific declaration decides, and a `working` declaration wins a tie:

1. a dated declaration (`date:`, or a range);
2. a bounded recurrence (`every:` with `start:` and/or `end:`);
3. the open-ended week.

Order never matters: the declarations in any order in the file, or merged from includes in any order, give the same schedule. `calendar:business` supplies `non-working weekend "Weekend" every:[sat, sun]` at level 3; `calendar:full` and `calendar:custom` supply nothing.

**The weekend.** A `non-working` declaration named `weekend` replaces the preset's Saturday and Sunday (for any preset), so a Friday and Saturday week is `non-working weekend every:[fri, sat]`, with no custom calendar. A declaration with any other name adds to the preset. The replacement counts every `non-working` named `weekend`, malformed ones included.

**The open-ended week must keep a working day.** Take the open-ended recurrences of the file, plus the business weekend unless the file replaces it, minus the open-ended `working … every:`. If that covers all seven days, `NL.E0906` is reported on each open-ended `non-working` declaration. A recurrence with exactly one bound that would close the last open weekday is reported too. A recurrence bounded on both sides may close all seven days. `days-per-week` should agree with the working weekdays that remain; when it does not, the warning is `NL.W0705` (a custom calendar with `days-per-week: 6` and no `every:`, or business with `working every:sat`). Business, `calendar:full` and the Friday and Saturday week above are quiet.

**Diagnostics.** The kind in a message is `non-working` or `working`, verbatim in every language.

| Code | Severity | Meaning |
| --- | --- | --- |
| `NL.E0900` | error | Not one of the three shapes. |
| `NL.E0901` | warning | A key other than `date`, `start`, `end` and `every`. |
| `NL.E0902` | error | `start:` or `end:` given a list. |
| `NL.E0903` | error | `end:` is before `start:`. |
| `NL.E0904` | error | An `every:` value that is not a weekday name. |
| `NL.E0905` | warning | A weekday listed twice in one `every:`; the repeat is ignored. |
| `NL.E0906` | error | The open-ended week leaves no working day. |
| `NL.E0907` | error | Duplicate id within one keyword in one file. |
| `NL.W0705` | warning | `days-per-week` differs from the working days the open-ended week leaves. |
| `NL.E0405` | error | A date that is not a real calendar day (`2026-02-30`), on a calendar declaration as on every other entity's `date:`, `start:` or `end:`, and in an inline date pin (`after:2026-02-30`). |
| `NL.W0700` | warning | `end:` or `every:` on any other entity: the key is ignored. |

**Includes.** Calendar declarations follow `config:` modes (see "Include Declaration"). On `config:merge` they merge, a named child declaration is shadowed by the parent's of the same keyword and name, and unnamed ones always merge. `config:ignore` merges none. On `config:isolate` the child's declarations stay in its region's config and have no effect on the chart yet: an isolated region is laid out on the host's calendar, and per-region calendars are not part of this release. The validator reads only its own file, so a `non-working weekend` or an open-ended recurrence in an include is not counted by `NL.E0906` and `NL.W0705`; the calendar falls back to the preset if an included file closes the whole week. A malformed declaration in an include is skipped.

**Bare words.** `non-working` and `working` are keywords where a declaration starts, but stay valid as identifiers and values (`item non-working`, `after:working`, `labels:[working]`). `non-working-team`, `working-group`, `nonworking` and `workings` are ordinary identifiers. A bare `style`, `symbol`, `non-working` or `working` line takes the next line's keyword as its id, as with `wave`.

### Person & Team Declarations

`person` and `team` declarations provide metadata for person and team references. A `person` can be declared either at the roadmap top level or nested inside a `team`; either form is valid. `team` declarations can nest other teams and reference persons as members.

**Declaration vs. reference — the parser rule for `person`:**

- `person <id>` alone (no title, no keyed properties) — a **reference**. Inside a `team` it denotes membership; at the roadmap top level it is a no-op (the parser may emit a warning).
- `person <id> ["title"] [properties]` — a **declaration**. Creates the person. If nested inside a `team`, the declaration also establishes membership of that person in the enclosing team.

**Identity and scoping.** Person identifiers are global within the merged file scope regardless of where they are declared — a person declared inside `team platform` is still a valid target for `owner:sam` anywhere in the roadmap. Team-nesting the declaration does not scope the id.

A person may be declared **at most once** in the merged scope. Duplicate declarations of the same person id are a validation error, even if the metadata matches. Authors must pick a single canonical declaration location.

Three ergonomic patterns:

```nowline
// Multi-team member — declare once at top level, reference in each team
person sam "Sam Chen" link:https://github.com/samchen
team platform "Platform Team"
  person sam
team mobile "Mobile Team"
  person sam

// Single-team member — declare inline under the team
team platform "Platform Team"
  person sam "Sam Chen" link:https://github.com/samchen

// Reference-only, no declaration anywhere — valid, renders as the bare id
team platform "Platform Team"
  person sam
```

`team` nesting inside another `team` is always a declaration (as today). Teams cannot be referenced with a bare `team <id>` line.

Declarations are optional. If `owner:sam` or `owner:platform` appears without a matching declaration, the reference is still valid — just without a display name or metadata. The `link` property and `description` directive are supported on both `person` and `team`.

## Grammar Notes

### `nowline` Directive

The `nowline` directive is a simple two-token line: the keyword `nowline` followed by a version string matching `v\d+` (e.g., `v1`, `v2`). It does not follow the universal declaration pattern — no identifier, no title, no properties. It must be the first non-comment, non-blank line in the file if present.

### Universal Declaration Pattern

Every entity declaration (`item`, `anchor`, `label`, `duration`, `status`, `wave`, `milestone`, `footnote`, `swimlane`, `parallel`, `group`, `person`, `team`, `roadmap`) follows the same pattern:

```
keyword [id] ["title"] [key:value ...]
```

- **Positional slots are only `id` and `title`.** At least one of the two must be present. A `wave` must have an id, because work references it with `wave:<id>` (WV1), and so must a `color`, because styles name it (rule 17l).
- **Identifier** — unquoted, matches `[a-zA-Z_][a-zA-Z0-9_-]*`. Used for referencing. Optional — auto-generated from the title (kebab-cased) if omitted.
- **Title** — a double-quoted string. Human-readable display name. Optional. **Titles are always double-quoted, even single-word titles** (the quote is how the parser distinguishes id from title).
- The parser distinguishes them by format: unquoted = identifier, quoted = title.
- Every other input (`date:`, `duration:`, `status:`, `after:`, `before:`, `on:`, `owner:`, `style:`, `labels:`, `link:`, etc.) is a keyed property using `key:value`.
- Required-ness is enforced by validation (see Required Properties), not by grammar shape.

Examples:

- `item auth-refactor "Auth refactor" size:l` — both id and title
- `item "Auth refactor" size:l` — title only, auto-id: `auth-refactor`
- `item auth-refactor size:l` — id only, display name: `auth-refactor`

The `nowline` directive is the only construct without an id or title; every other declaration follows the Universal Declaration Pattern. The directive accepts optional `key:value` properties after the version (currently just `locale:`) using the same `BlockProperty` shape as the indented `scale` and `calendar` blocks.

### Identifiers

Identifiers match `[a-zA-Z_][a-zA-Z0-9_-]*` — letters, digits, underscores, and dashes, starting with a letter or underscore. Idiomatic Nowline uses kebab-case (`auth-refactor`, `push-v2`, `ga-launch`), but `authRefactor`, `auth_refactor`, and `MED` are equally valid; pick what reads best for your team. They must be unique across the merged result (the file and all its includes).

When omitted, the parser generates one by slugifying the title to kebab-case: `"Audit log v2"` becomes `audit-log-v2`. Auto-generated ids are always kebab-case for stability across reruns. These internal keys make title-only declarations render and participate in include merge maps, but they are **not referenceable** — declare an explicit id on an entity before using it in `after:`, `before:`, or `on:`. An explicit id always claims its key ahead of any auto-derived slug (regardless of source order), and two title-only entities whose titles slugify to the same key de-dupe silently (`platform`, `platform-2`, …) without a shadowing warning. Id-less `parallel` and title-less `group` blocks receive internal positional handles (`parallel-1`, `group-1`, …) for layout flow segmentation only; likewise not referenceable. An id-less **item** that itself declares `after:`/`before:` still renders its own dependency arrow — layout gives it an internal, non-referenceable handle so it registers as a dependency-edge target — but, being non-referenceable, it cannot be the *target* of another entity's `after:`/`before:`/`on:` until you give it an explicit id.

### Lists

Any list-typed property accepts a single value without brackets or multiple values with bracket notation. Both forms are equivalent when there is one item:

- Single: `labels:enterprise`
- Multiple: `labels:[enterprise, security]`

No quotes around identifiers in lists. Comma-separated, optional spaces.

In a `style` block only `hide:` takes a list (`hide: [owner, duration]`); a list on any other style key is `NL.E0802`.

### Links

The `link` property takes a bare URL (no quotes). One link per entity. The URL is absolute and its scheme is `http` or `https`, or it is a `mailto:` URL, which has to be quoted (`link:"mailto:ops@acme.example"`) because the bare URL token only matches `http(s)://`. Any other value, such as a `javascript:` or `data:` URL, a relative path or a bare identifier, is `NL.E0414` (Validation Rule 16a).

### Dependencies and Anchoring

Both `after:` and `before:` accept a single identifier, a single ISO date literal, or a bracketed list mixing both. References may target items, milestones, anchors, parallel blocks, groups, swimlanes, or waves.

- `after:id` — this entity starts after the referenced entity finishes (or after the referenced anchor date).
- `after:2026-03-15` — **inline date pin.** This entity starts on the given date with no `anchor` declaration required. See "Inline date pins" below.
- `after:[id1, id2, ...]` — this entity starts after **all** referenced entities finish (i.e. after the latest of them). List elements may be ids, an ISO date literal, or a mix.
- `before:id` — this entity must finish before the referenced entity starts (or before the referenced anchor date).
- `before:2026-05-01` — **inline date pin.** This entity must finish on or before the given date. See "Inline date pins" below.
- `before:[id1, id2, ...]` — this entity must finish before the **earliest** of the referenced entities starts. List elements may be ids, an ISO date literal, or a mix.
- `after:<wave>` — this entity starts no earlier than the **end** of the wave (for a wave with no members, its start). Use it for background work and milestones that wait for a whole wave; a floating `milestone … after:<wave>` sits exactly on the wave's closing boundary. On work in the same wave or an earlier one it is an error (`NL.E1103`).
- `before:<wave>` — this entity should finish before the **start** of the wave. Like every `before:`, it is soft: nothing moves, and a miss paints the existing red overflow.
- `after:<swimlane>` — this entity starts no earlier than the end of the lane's last work: everything in the lane, wave-less background work included (unlike `after:<wave>`, which leaves it out). A floating `milestone … after:<swimlane>` sits on that end.
- `before:<swimlane>` — this entity should finish before the start of the lane's first work (which already carries the lane's own `after:`). Soft, like every `before:`.

An item, group, or parallel with `after:` in a swimlane or group starts once both the previous item in its lane and every referenced entity have finished, so `after:` only ever delays: it never starts a lane child before the item that precedes it in the lane.

A swimlane's own `after:` works like a group's: the lane's first child starts no earlier than every referenced entity has finished, and the rest follow in order. A child's own `after:` still applies on top, so it only ever delays. It draws no arrow. Naming work inside the lane itself is a circular dependency (rule 25).

**A swimlane as a target.** A lane id in `after:` or `before:` reads like a group's: the lane's start is its first work's start (its own start when it holds none) and its end is its last work's end. An empty lane ends where it starts, as an empty group does. `after:<lane>` waits for **everything** inside, so work added to the bottom of a lane, wave-less background work included, moves every dependent: name the item instead when only that item matters. It draws no arrow, as the lane's own `after:` and a wave reference draw none: an arrow from the lane's latest bar would suggest a dependency on that one item. A lane's own `before:` overrun reads the same start and end. An item naming its own lane in `after:` is a circular dependency (rule 25), as for an enclosing group.

A `before:` never moves anything. An item that ends past its cap is drawn with a red tail over its late part. A group or parallel that ends past its cap is drawn with the same colour over its body from the cap (or from its start, if it starts later) to its end, behind its children, with its header bracket red past the cap and a `past <cap>` caption when it fits; a swimlane gets the same colour over its full height. A child turns red only through its own `before:`; it does not inherit its container's. Layout reports `NL.I1003` for each in the main lanes (not inside an isolated include region, as for items).

**Lane order is presentation.** A reference may name work declared anywhere in the roadmap: in a later swimlane, or in a later track of the same `parallel`. Layout honours it exactly as it honours a reference to earlier work, so moving a swimlane up or down never changes a date. The same holds for a `before:`, which caps at the target's scheduled start: on an item, its end is compared with the cap; on a group, its last child's end; on a parallel, its latest track's end; on a swimlane, its last work's end. An `after:` loop that stays a loop without any `before:` is a circular dependency (rule 25), including a loop that runs through lane order: `item a after:b` where `b` comes later in the same lane, an `after:` naming the group or parallel that encloses the entity, a swimlane's `after:` naming work inside that swimlane, an item's `after:` naming its own swimlane, or a chain such as `a1 after:q`, `q after:a2` where `a2` follows `a1` in its lane. Layout ignores the forward references of the lanes such a loop runs through (the main lanes, or one isolated region's); a loop that passes through a floating milestone needs no fallback, since layout ignores references to a floating milestone anyway. A `before:` is soft, so a loop that needs a `before:` to close (`item a`, then `item b before:a`; two items naming each other in `before:`; or a `before:` on the lane or group that holds the work its own item waits for) is not an error: the deadline cannot be met, and layout paints the overrun. A reference to a floating milestone (one with no `date:`) from an item, group, parallel or swimlane is still ignored: floating milestones are placed after all work. A milestone's own `after:` reads a floating milestone declared before it, but not one declared after it: layout resolves milestones in declaration order, so the later one has no day yet and the term counts as the roadmap start. `NL.W1101` says so in every roadmap (WV12) and the exports leave the term out.

A `break`'s `after:` and `before:` take the same references with the meanings in "Item breaks": `after:x` stops the work when x finishes and `before:x` resumes it when x starts. Here `before:` is **hard** (it sets the resume date), the one place a `before:` moves anything. A break's references draw no arrow and no inline-date glyph; the dotted connector says it.

Wave references draw no dependency arrow. A wave's own `after:` accepts only constants (an anchor, a dated milestone, or one ISO date); see "Wave Declaration".

Circular dependencies across the full graph (including every element of list-form references, lane and group order, and containment) are a validation error, but only the loops that remain once `before:` edges are removed (a break's `before:` stays hard); a loop that needs a `before:` to close is an overrun (rule 25). Inline date literals are not graph nodes and do not participate in cycle detection, and neither are a wave's own `after:` edges (their targets are constants).

#### Inline date pins

An inline date literal pins the entity directly without a named `anchor` declaration. The form is intentionally lightweight — useful for one-off date constraints that don't deserve a named, chart-spanning anchor.

```nowline
item ship "Ship release" size:m after:2026-03-15
item code-review size:s before:2026-05-01
item integration size:l after:[auth-refactor, 2026-04-01]
group api-track after:2026-02-01
parallel rollouts before:2026-06-30
```

**Rules:**

- Inline dates are valid on `item`, `parallel`, and `group`, and on a wave's `after:` (a start floor). They are **not** valid on `milestone` (which already has its own `date:`), `swimlane`, `anchor`, `footnote`, `person`, or `team`. Using an inline date on those entity types is a validation error. (A wave's `before:` is rejected outright by `NL.E1105`.)
- **At most one inline date per direction.** `after:[2026-03-15, 2026-04-01]` is a validation error — collapse to a single binding date instead. Mixing one date with any number of id references in the same list (`after:[kickoff, 2026-03-15]`) is allowed.
- The roadmap must declare `start:` whenever the file contains any inline date (same rule as for `anchor` declarations and dated `milestone`s — see Validation Rule 27).
- Every inline date must be on or after the roadmap's `start:` (Validation Rule 28).
- ISO 8601 format only (`YYYY-MM-DD`); the date literal terminal already enforces this. The date must also name a real calendar day: `after:2026-02-30` is `NL.E0405` (Validation Rule 1), and the layout ignores it.

**Visual treatment.** Each inline-date pin renders as a small `calendar` glyph on the entity's left (`after`) or right (`before`): in an item bar's top-left / top-right decoration row, joining the existing status-dot / footnote-indicator family, and in a group's or parallel's title row, beside its title. There is no inline date caption next to the glyph and no chart-spanning vertical cut line — the lightweight form deliberately stays quiet. The ISO date is available as a tooltip and lives in the source. Authors who want a louder, chart-spanning visual should declare a real `anchor`. See [`specs/rendering.md`](./rendering.md) "Inline-date glyph" for full geometry.

### Line Continuation

A `\` at the end of a line means the next line continues the same declaration. Indentation on the continuation line is cosmetic (ignored by the parser). Only valid at the end of a property line — not inside strings or comments. Use `\\` for a literal backslash. Inside a string, `\` starts an escape instead (`\n`, `\\`, `\"`); see Design Rule 9.

```nowline
item auth "Auth refactor" duration:2w status:in-progress \
  owner:sam labels:[security,enterprise] \
  link:https://github.com/acme/auth/issues/123 \
  style:flagged
```

### Comments

```nowline
// This is a single-line comment

/* This is a
   multi-line comment */
```

A comment's own indentation has no meaning: on a line of its own it neither opens nor closes a block, so a comment at column 0 can sit between two items of a lane.

## Validation Rules

The parser enforces these rules and produces clear error messages with file position and suggestions (e.g., fuzzy-match "did you mean X?").

### Structural rules

1. Exactly one `roadmap` declaration per file. Included files' `roadmap` declarations are governed by the `roadmap:` mode.
2. All identifiers are unique across the merged result (items, parallel blocks, groups, anchors, persons, teams, milestones, footnotes, waves share one namespace). On merge collision, parent wins and a warning is emitted (waves excepted; see Include Rule 12). `none` is not an identifier: it unsets a key (`owner:none`), so declaring it is `NL.E0305`.
3. Every entity must have at least an identifier or a title (or both).
4. File structure must follow the section order: `nowline` directive (optional), includes, `config`, `roadmap`. The `nowline` directive, if present, must be the first non-comment, non-blank line.
5. The `nowline` directive version must match `v\d+`. If the version is newer than the parser supports, emit an error identifying the required version.
6. At least one swimlane is required in the merged result (`NL.E0004`, on the `roadmap` declaration). Swimlanes from `roadmap:merge` includes and from `roadmap:isolate` regions count, so a file whose only content comes from includes is valid; `roadmap:ignore` includes do not. The validator reads only its own file, so it applies the rule only to a file with no includes or only `roadmap:ignore` ones; for any other file `resolveIncludes` applies it after every include is resolved, and stays silent when it has already reported an error (an unreadable or unparsable include may be the one that holds the swimlane).
7. Indentation must be consistent within a file — either spaces or tabs, not both. Mixed indentation is a parse error identifying the first offending line.
8. `label` declarations must appear in the roadmap section, not under `config`. A `label` line placed before `roadmap` is an error. The error message should suggest moving the declaration under `roadmap`.
9. `size` declarations must appear in the roadmap section, not under `config`. A `size` line placed before `roadmap` is an error. The error message should suggest moving the declaration under `roadmap`.
10. `status` declarations must appear in the roadmap section, not under `config`. A `status` line placed before `roadmap` is an error. The error message should suggest moving the declaration under `roadmap`.
11. `wave` declarations must appear in the roadmap section, like `label`, `size`, and `status`. A `wave` line placed before `roadmap` makes the following `roadmap` line a parse error.

### Reference rules

1. All elements of `after:`, `before:`, and `on:` properties (whether single or list) resolve to identifiers declared in the same file. An element that does not is `NL.E0302`. References never cross a file boundary, in either direction and in any include mode: a parent cannot name a child's ids, a child cannot name its parent's or a sibling include's, and `roadmap:merge` does not change that, even though the merged content shares one timeline. The validator reads only its own file and an included file is parsed without validation, so `resolveIncludes` applies this rule to every file it reaches through a `merge` or `isolate` include, each file once, and reports `NL.E0302` in that file, at the same line, column and span as the file's own validation (the whole property), with the same message. A file reached only through `roadmap:ignore` is not checked (its content is dropped), and neither is one that failed to parse (its syntax errors are reported instead, Include rule 13).
2. No circular dependencies in `after`/`before` chains. Detection operates on the full dependency graph, including every element of list-form references.

### Value rules

**Dates, durations, sizes, scales**

1. `date:`, `start:` and `end:` values (on the roadmap, an anchor, a milestone or a calendar declaration; on an item they are unknown keys, see "Pinning is not supported"), and inline date pins in `after:` / `before:` (on an item, group or parallel, and a wave's `after:`), are ISO 8601 dates that name a real calendar day: `2026-02-30` is `NL.E0405`, not March 2, and the layout reads it as no date. An impossible inline pin is checked by this rule only, not by Rules 27 and 28, and layout ignores it: it neither moves nor caps the entity and draws no glyph.
2. `duration:` property values must match the raw duration pattern (`\d+(\.\d+)?[dwmqy]`) — literal only, no alias name lookup. `scale:` property values use the same raw duration pattern.
3. `size:` property values must reference a `size` declaration in the roadmap section. Forward references are an error (rule 15 applies to `size:` the same way it applied to `duration:`).
4. A `size` declaration's id must not match the raw duration pattern `\d+(\.\d+)?[dwmqy]` and must not be a bare `d`, `w`, `m`, `q`, or `y`. This avoids ambiguity at the call site.
5. Every `size` declaration must specify an `effort:` property, and its value must match the raw duration pattern `\d+(\.\d+)?[dwmqy]` (positive, non-zero). A `size` declaration without `effort:` is a validation error. Duplicate `size` declaration ids within a single file are an error (same rule as duplicate `status` or `label` ids).

**Calendar**

6. `calendar:` on `roadmap` must be one of `business`, `full`, or `custom`. Omitted defaults to `business`.
7. A `calendar` config block is only meaningful when the roadmap declares `calendar:custom`. Presence of a `calendar` config block when the roadmap declares `calendar:business`, `calendar:full`, or the default is an error.
8. When `calendar:custom` is declared, the `calendar` config block must be present and must declare **all four** entries: `days-per-week`, `days-per-month`, `days-per-quarter`, `days-per-year`. Missing any entry is an error. Empty or absent block is an error.
9. `days-per-week`, `days-per-month`, `days-per-quarter`, `days-per-year` values must be positive integers.
9a. A `non-working` or `working` declaration is exactly one of three shapes: `date:` alone; `start:` and `end:` without `every:`; or `every:` with optional `start:` and `end:` (`NL.E0900`). Its only keys are `date`, `start`, `end` and `every` (`NL.E0901`), and `start:` and `end:` take one date each (`NL.E0902`).
9b. Every date on a calendar declaration is a real calendar day (`NL.E0405`), and `end:` is not before `start:` (`NL.E0903`).
9c. `every:` values are `sun`, `mon`, `tue`, `wed`, `thu`, `fri` or `sat` (`NL.E0904`), each at most once per `every:` (`NL.E0905`). The open-ended week keeps at least one working weekday (`NL.E0906`), and `days-per-week` agrees with the weekdays it leaves working (`NL.W0705`, a warning).
9d. A `non-working` or `working` id is unique within its keyword in one file (`NL.E0907`). The two keywords do not share a namespace.

**Required properties per entity**

10. `item` declarations must include at least one of `size:` or `duration:`. Omitting both is an error that identifies the item by id/title and line number. Declaring both is valid; the explicit `duration:` literal wins for bar width and meta-line display (size chip omitted; see Sizing Precedence in the Capacity section).
11. `anchor` declarations must include a `date:` property.
12. `milestone` declarations must include at least one of `date:` or `after:`.
13. `footnote` declarations must include an `on:` property referencing one or more valid identifiers. Single: `on:id`. Multiple: `on:[id1, id2]`.
13a. Each `on:` id must name an item, swimlane, group, parallel, anchor, milestone or wave: the entities that draw the footnote's number. Naming a person, team, label, size, status, footnote or the roadmap names nothing the chart can mark. When another `on:` target is drawn, the bad one is dropped with the warning `NL.W0710`; when none is, the footnote has nowhere to attach and it is the error `NL.E0506`. An id that names nothing is `NL.E0302` (Reference rule 1) only. An included file's footnotes are checked the same way and reported in that file, as its unresolved references are.
13b. An entity named by more than three footnotes is a warning (`NL.W0707`): the chart shows its first two numbers and `+`, and only the footnote panel lists the rest. It is reported once, at the `on:` of the fourth footnote naming it. An `on:` resolves in its own file, so the count is the file's; an included file's are reported in that file.

**Status, labels, remaining**

14. `status` values are a built-in value (`planned`, `in-progress` (alias `active`), `done` (alias `completed`), `at-risk`, `blocked`) or a value declared by a `status` declaration in the roadmap section, or `none`, which unsets the key (Config Section, Defaults, "Unsetting a key").
15. A `size:`, `status:`, or `wave:` property reference must resolve to a declaration that appears **earlier in the same file**. The check never looks in another file, in any include mode: a parent cannot name a size or status only a child declares, and an included file's sizes and statuses are checked against its own (below). Forward references are a validation error. The error message should point to both the reference site and suggest the declaration location. The `roadmap` line and the `default` lines come before every declaration, so their `status:` may name a status declared anywhere in the roadmap section. A file with no roadmap section is a shared config: its default lines' `status:` values are left to the files that include it. A `status:` that names neither a built-in nor a declared status, or names one declared at or after the entry, is `NL.E0303`. A `size:` that names no size declared in the file, or one declared at or after the entry, is `NL.E0304` (one code, the wording says which). An included file is parsed without validation, so `resolveIncludes` checks the `status:` values of every file it reaches through a `merge` or `isolate` include, each file once and against that file's own statuses, and reports `NL.E0303` in that file, at the same line, column and span as the file's own validation, with the same message; a file reached only through `roadmap:ignore` and one that failed to parse are skipped, as for Reference rule 1. `resolveIncludes` checks every `size:` in those files the same way, against that file's own `size` declarations, and reports `NL.E0304` in that file, on the value, with the same message as the file's own validation: a size the root declares does not satisfy an included file's `size:`, nor the reverse. A `default` line the root's merged config takes from a `config:merge` include (one the root's own line for that entity does not shadow) applies to the root's entities, so its `status:` must name a built-in or a status the root file itself declares: otherwise it is `NL.E0303` in the included file, naming the root (`Status "shipped" on "default item" is not a built-in, and main.nowline, the roadmap it applies to, does not declare it.`). A `roadmap:isolate` region keeps its own config, so a default line its file merges from an include is checked the same way against the region file's statuses, naming that file. A property the included file's own check already reported is not reported again, and a root with no roadmap section checks no merged default. For `wave:`, "earlier" means earlier in the roadmap section of the same file than the top-level entry that contains the reference (includes never contribute waves; see Include Rule 12), and the error is `NL.E1101` (WV6).
16. `labels` values are identifiers (rule 5). Undeclared labels are valid (no config entry required). `labels:none` and `labels:[]` unset the key.
16a. A `link:` value, on any entity, is an absolute `http://` or `https://` URL, or a quoted `mailto:` URL (`NL.E0414`). Quoted or bare, the scheme is what counts: `link:"javascript:alert(1)"`, `link:"./spec.md"` and `link:spec` are errors. The rendered link is a live `<a href>` in the embed, the preview and the HTML export, so the layout and the renderer also drop a non-web link when a caller skips validation.
16b. `NL.W0706` marks a key an entity accepts but neither draws nor exports: the value stays in the AST and JSON as metadata, the warning sits on the key, and the file still validates and renders. On entity lines it covers `labels:`: it draws chips only on an `item`, and only the XLSX Items sheet exports it, so `labels:` on any other entity (`roadmap`, `swimlane`, `parallel`, `group`, `milestone`, `anchor`, `footnote`, `wave`, `label`, `size`, `status`, `person`, `team`) warns. `owner:`, `status:`, `link:` and the `description` directive are exported wherever they are accepted (see Universal Properties and Item Properties), so they don't draw it. On a `default <entity>` line it covers every key the entity accepts that the default does not apply (see Config Section, Defaults): `"link" on "default swimlane" is not applied: set it on each swimlane. It is kept as metadata.` A key the entity does not accept is `NL.W0700` there, as on the entity's own line. `description:` written as a property instead of the directive is not this warning: it draws the unknown-property warning `NL.W0700` on an entity line (see Universal Properties) and is an error on every `default <entity>` line (Validation Rule 23).
17. `remaining` values are either a percentage (`0%`–`100%`) or a single-eng effort literal (`\d+(\.\d+)?[dwmqy]`, e.g. `1w`, `0.5d`). Both forms normalize to a percent of the item's total effort during layout: `percent = remaining_literal ÷ total_effort`, where `total_effort = size.effort` for sized items, or `duration_literal × item_capacity` for duration-literal'd items (`item_capacity` defaults to `1`). When the literal exceeds total effort (computed percent `> 100%`), the layout step emits a soft warning and clamps the painted bar to 100% remaining; rendering is never blocked.

**Capacity**

17a. `capacity:` on a `swimlane` must match a positive number literal (integer `\d+` or decimal `\d+\.\d+`). Percent form is not allowed on swimlanes. `capacity:none` and `capacity:[]` are also valid: they unset the key, and the lane has no capacity (Config Section, Defaults, "Unsetting a key").
17b. `capacity:` on an `item` must match a positive number literal or percent literal (`\d+(\.\d+)?%`). The percent literal is parsed to its decimal equivalent (`50%` → `0.5`). `capacity:none` and `capacity:[]` are also valid: they unset the key, and the item has capacity 1, as when it is absent (Config Section, Defaults, "Unsetting a key").
17c. `capacity:` is not valid on `parallel` or `group` (same exclusion as `size`, `duration`, and `remaining`): a warning, and the key is ignored.
17d. `utilization-warn-at:` and `utilization-over-at:` on a `swimlane` (or `default swimlane`) must each match either a positive percent literal (`\d+(\.\d+)?%`), a positive decimal (`\d+(\.\d+)?`, interpreted as a fraction — `0.8` ≡ `80%`), or the bareword `none`. Defaults: `utilization-warn-at:80%`, `utilization-over-at:100%`. When both numeric thresholds are present on the same lane (or merged from a `default swimlane`), `utilization-warn-at` must be ≤ `utilization-over-at`; otherwise it is a validation error. Not valid on any other entity type.
17e. `capacity-icon:` value must be a built-in identifier (`none`, `multiplier`, `person`, `people`, `points`, `time`), an identifier matching a `symbol` declaration in scope, or a double-quoted Unicode literal. Like all raw style properties, it is only valid inside `style` blocks and `default <entity>` lines — not inline on entities. Defaults to `multiplier` when omitted. The same value-form rule applies to `icon:`.

Non-rules (intentionally not validated):

- Item and swimlane capacity are independent. An item declaring `capacity:` without its swimlane declaring one is **valid** and produces no diagnostic.
- A lane declaring `utilization-warn-at:` or `utilization-over-at:` without a `capacity:` value is **valid** but produces no underline (the load function has no denominator). Renderer treats it as a silent no-op; consider adding `capacity:` to make the threshold meaningful.
- A lane being over capacity — concurrent item capacity exceeding swimlane capacity at any timestep — is **not** a validation error and produces no parser output. It is rendered visually per `rendering.md`.
- `utilization-warn-at:none` and/or `utilization-over-at:none` on a swimlane that has no `capacity:` (or no items contributing load) is valid and a no-op — there is nothing to color.

**Symbol declarations**

17f. Every `symbol` declaration must specify a `unicode:"<string>"` property. Missing `unicode:` is a validation error (`NL.E0806`).
17g. `unicode:` value must be a non-empty quoted string. May contain Unicode escapes (`\u{...}`) or literal Unicode characters. May be a multi-codepoint grapheme cluster. An empty value is `NL.E0807`.
17h. `ascii:` value, if present, must be a quoted string of length ≤ 3 ASCII characters (`NL.E0808`). A `symbol` line takes only `unicode:`, `ascii:`, `link:`, and `description`; any other property is `NL.E0809`, a warning: it is ignored. `description:` as a property is the unknown-property warning `NL.W0700` pointing to the `description` directive (indented under the line), the only form anything reads.
17i. A `symbol` id must not match any built-in icon name (`none`, `multiplier`, `person`, `people`, `points`, `time`, `shield`, `warning`, `lock`, `calendar`, plus any other built-ins the renderer reserves). Shadowing is an error (`NL.E0805`).
17j. Duplicate `symbol` declaration ids within a single file are an error (same rule as duplicate `status` or `label` ids), reported as `NL.E0810`.
17k. A `symbol` reference (`icon:NAME` or `capacity-icon:NAME`) whose value is an identifier must resolve to a built-in, to a `symbol` declared earlier in the same file's config, or to a `symbol` in a file the file includes with `config:merge` (directly or through further `config:merge` includes; an include's symbols count as declared before every config entry, since includes come first). A name that resolves to none of these is `NL.E0811`, and a name declared later in the same file is a forward reference, `NL.E0812`. A file never sees the symbols of a file that includes it, and `config:ignore` and `config:isolate` includes contribute none. The validator reads only its own file, so in a file with a `config:merge` include it leaves a name it cannot find to `resolveIncludes`, which reports `NL.E0811` in that file, at the same line, column and span and with the same message, once the file's includes have merged (the pattern of Structural rule 6 and Reference rule 1). It reports nothing while a `config:merge` include of the file, directly or through further `config:merge` includes, could not be merged (`NL.E0203`, `NL.E0204`, `NL.E0208`, `NL.E0209`, `NL.E0210`) or failed to parse, since that file may be the one that declares the name; a failed `config:ignore` or `config:isolate` include, or any other error, leaves the check running. An included file's symbol references are checked the same way, in that file (Include rule 17). A double-quoted Unicode literal is not a reference (rule 17e).

**Color declarations**

17l. Every `color` declaration has an id (`NL.E0813`): the id is what `bg:`, `fg:` and `text:` name, so a title-only `color "Brand" light:… dark:…` can never be used.
17m. A `color` id must not be a built-in color name or alias (`red`, `blue`, `yellow`, `green`, `orange`, `purple`, `violet`, `gray`, `grey`, `navy`, `white`) or `none` (`NL.E0814`).
17n. Every `color` declaration has at least one of `light:`, `dark:` and `grayscale:` (`NL.E0815`). A theme it leaves out keeps the key's default.
17o. `light:`, `dark:` and `grayscale:` values are hex colors (`#` and three to eight hex digits, the form rule 19 accepts), built-in named colors or aliases, or `none`. A `color` id or any other value is `NL.E0816`, one error per value.
17p. A `color` line takes only `light:`, `dark:`, `grayscale:` (or its alias `greyscale:`), `link:` and `description`; any other property is `NL.E0817`, a warning: it is ignored. `description:` as a property is the unknown-property warning `NL.W0700` pointing to the `description` directive, as on a `symbol` line.
17q. Duplicate `color` declaration ids within a single file are an error (same rule as duplicate `symbol` ids), reported as `NL.E0818`. A color id never collides with a style, symbol or entity id.
17r. A color key (`bg`, `fg`, `text`) whose value is an identifier that is not a built-in color name, alias or `none` names a `color`. It resolves to a `color` declared earlier in the same file's config, or in a file the file includes with `config:merge` (directly or through further `config:merge` includes; an include's colors count as declared before every config entry, since includes come first). A name that resolves to neither is `NL.E0801`, and a name declared later in the same file is a forward reference, `NL.E0819`. An included file is checked the same way, in that file (Include rule 17). A file never sees the colors of a file that includes it, and `config:ignore` and `config:isolate` includes contribute none. The validator reads only its own file, so in a file with a `config:merge` include it leaves a name it cannot find to `resolveIncludes`, which reports `NL.E0801` in that file, at the same line, column and span and with the same message, once the file's includes have merged (the pattern of Structural rule 6 and Reference rule 1). It reports nothing while a `config:merge` include of the file, directly or through further `config:merge` includes, could not be merged (`NL.E0203`, `NL.E0204`, `NL.E0208`, `NL.E0209`, `NL.E0210`) or failed to parse, since that file may be the one that declares the name; a failed `config:ignore` or `config:isolate` include, or any other error, leaves the check running.

**Styles and content/rendering separation**

18. `style:` references on entities and labels must resolve to a style declared in the applicable `config` scope.
19. Style property values must be valid for their type: color properties (`bg`, `fg`, `text`) must be named colors (including aliases `grey` for `gray` and `violet` for `purple`), hex values, `none`, or the id of a `color` declaration (rule 17r); `border` must be `solid`, `dashed`, or `dotted`; `shadow` must be `none`, `subtle`, `soft`, or `hard`; `font` must be `sans`, `serif`, or `mono`; `weight` must be `thin`, `light`, `normal`, or `bold`; `italic` must be `true` or `false`; `text-size`, `padding`, `spacing`, `header-height` must be `none`, `xs`, `sm`, `md`, `lg`, or `xl`; `corner-radius` must be `none`, `xs`, `sm`, `md`, `lg`, `xl`, or `full`; `bracket` must be `none`, `solid`, or `dashed`; `header-position` must be `beside` or `above`; `capacity-icon` must be `none`, `multiplier`, `person`, `people`, `points`, `time`, a custom `symbol` id, or a double-quoted Unicode literal; `timeline-position` must be `top`, `bottom`, or `both`; `minor-grid` must be `true` or `false`; `attribution-position` must be `auto`, `swimlane`, `header` or `bottom` (there is no `none`); `non-working` must be `hide` or `show` (any other value is `NL.E0800`, one error per value); `hide` must be `none` on its own or a list of `remaining`, `duration`, `size`, `owner`, `capacity` and `status` (any other element is `NL.E0802`, `none` inside a list `NL.E0415`, an empty list `NL.E0408`); a list on any other style key in a `style` block is `NL.E0802`. An invalid color is `NL.E0801` and a value outside an enumerated key's list is `NL.E0802`, in a `style` block or on a `default` line; a key in a `style` block that is not a style property is `NL.E0803`. `shadow:soft`, in a `style` block or on a `default` line, stays valid so no file breaks, but draws as `subtle`: the warning `NL.W0712`, on the value; the shadow is still drawn, as `subtle`.
20. Raw style properties (`bg`, `fg`, `text`, `border`, `icon`, `shadow`, `font`, `weight`, `italic`, `text-size`, `padding`, `spacing`, `header-height`, `corner-radius`, `bracket`, `header-position`, `capacity-icon`, `timeline-position`, `minor-grid`, `attribution-position`, `non-working`, `hide`) may only appear in `style` blocks and `default <entity>` lines (both in config). Using them on any roadmap-section entity is `NL.E0804`, a warning: the key is ignored and the entity is styled as if it were absent, including `non-working` on the `roadmap` line itself: write `default roadmap non-working:show` in config. The exception is `hide:` on an `item`, `swimlane`, `group` or `parallel` line, which is allowed and wins over the entity's `style:` and `default` line. The roadmap-only keys (`header-height`, `header-position`, `timeline-position`, `minor-grid`, `attribution-position`, `non-working`) are ignored on another entity's `default` line, which draws the warning `NL.W0703` (`default item minor-grid:true`); the file still validates. `hide` warns the same way on any `default` line but `default item`, `default swimlane`, `default group` and `default parallel` (`default milestone hide:owner`), and on those four for a part the entity does not draw (`default group hide:duration`). `default roadmap` takes them without a warning, and `style` blocks are not checked, since one block can be referenced by the roadmap and by other entities. The same warning covers every style key a person, team, size, status, anchor, milestone or footnote does not draw (the table under "Styles on vocabulary and markers" in the Config Section): on `default anchor`, `default milestone` and `default footnote` it sits on the key (`default footnote bg:red`), and on any of the seven entities' `style:` it sits on that key and names every undrawn key the style sets (`Style "loud" sets "shadow" and "padding", which status "hold" does not draw.`). A style the file does not declare (one from an include) is not checked. When the roadmap's resolved style (its `default roadmap` line, then its own `style:`, a later key winning; labels on the `roadmap` line draw nothing, per rule 16b) sets `header-height:none` together with `timeline-position:bottom` or `both`, no date strip is drawn at all, which draws the warning `NL.W0704` on the `timeline-position` value. The check reads only styles the file declares: a roadmap `style:` from an include could reset either key, so it stays silent then.

**Defaults**

21. The first positional argument after `default` must be one of the supported entity types: `item`, `label`, `swimlane`, `roadmap`, `parallel`, `group`, `milestone`, `footnote`, `anchor`.
22. Duplicate `default <entity>` declarations for the same entity type within a single file are an error. On include with `config:merge`, the parent's `default <entity>` wins over the child (existing merge semantics apply).
23. A `default <entity>` declaration that sets a banned property (see the "Banned on `default`" table, which bans `after` and `before` on every default whose entity takes them) is a warning, and the property is ignored. The warning names the banned property, the entity type, and points to the table. the `wave:` key is banned on every `default <entity>` line, `default wave` included, when the roadmap has waves; when it has none, the key draws the warning `NL.W0702` instead (WV8 and WV9).
23a. `none` (or `[]`) on `owner:`, `status:`, `capacity:` or `labels:` on a `default <entity>` line, or on `length:` on `default wave`, sets nothing and draws the warning `NL.W0708`. On an entity it unsets the key; written inside a list with other values, or alone in brackets (`owner:[sam, none]`, `labels:[none]`), it is `NL.E0415` (Config Section, Defaults, "Unsetting a key").

**Dependencies**

24. `after:` and `before:` on any entity accept a single identifier, a single ISO date literal, or a bracketed list mixing both. Each non-date element must resolve to an item, milestone, anchor, parallel, group, swimlane, or wave identifier declared in the same file (`NL.E0302`, Reference rule 1). A wave's own `after:` is narrower: see WV4. These seven are the **schedule targets** (`isScheduleTarget` in `@nowline/core/internal`); see rule 24c for a declared id that is not one.
24a. **Inline date pins are valid only on `item`, `parallel`, and `group`, and on a wave's `after:`.** An ISO date literal in `after:` or `before:` on `milestone`, `swimlane`, `anchor`, `footnote`, `person`, or `team` is a validation error (`NL.E0411`: "Allowed only on item, parallel, and group, and on a wave's after:"). A wave's `before:` is reported only by `NL.E1105`, never by `NL.E0411`.
24b. **At most one inline date per direction.** A list with two or more ISO date literals in the same `after:` or the same `before:` property is a validation error (`NL.E0410`). Mixing one date with any number of id references in the same list is allowed.
24c. **A declared id that is not a schedule target.** An `after:` or `before:` on an item, group, parallel, swimlane or milestone that names a person, team, label, size, status, footnote or the roadmap resolves (so `NL.E0302` stays quiet) but nothing schedules against it: layout ignores it and the Mermaid and MS Project exports leave it out. It draws the warning `NL.W0709` on the property, naming the entity kind. On a break the same mistake is the warning `NL.W0711` when the list keeps another term, and the error `NL.E1205 not-schedulable` ([`break.md`](./break.md) BK7) when it was the only one, because the break would be left with one of its two values. Inline dates and a break's duration offsets are not ids and stay valid.
25. Circular dependency detection operates on the full graph across all `after:`/`before:` references (including every element of list-form references), plus the order layout imposes: each child of a swimlane or group follows the previous one (the tracks of a `parallel` do not), a reference to a group or swimlane waits for its last child and one to a parallel for every track, and a child cannot start before its group, parallel or swimlane does. So a loop through lane order is an error too, and the message names the implicit link (`a2 follows a1 in swimlane "x"`). **A loop is an error only if it holds without the `before:` references:** a `before:` never moves a date, so a loop that needs one to close (`item a`, then `item b before:a`; `a before:b` with `b before:a`; `item a after:b before:b`; `item x after:a before:s` where `a` is inside lane `s`; a `group g before:api` holding `item polish after:api`) is an unmeetable deadline, painted as an overrun. A break's `before:` moves a date, so it counts as an `after:` here (BK8). **Inline date literals are not graph nodes** and do not participate in cycle detection. **A wave's own `after:` edges are skipped**: their targets are constants, so `wave w2 after:gate` together with `milestone gate date:… after:w2` (the wave-deadline idiom) is not a cycle. Cycles that run through wave barriers are WV10.

**Roadmap `start:`**

26. `roadmap` `start:` values are valid ISO 8601 dates (format `YYYY-MM-DD`, calendar-valid).
27. If a file contains any `anchor` declaration, any `milestone` with a `date:` property, any `item`/`parallel`/`group` with an inline date literal in `after:` or `before:`, or any `wave` with an inline date literal in `after:`, the `roadmap` declaration must also declare `start:`. One error is emitted per offending dated entity (`NL.E0412` for inline-date offenders).
28. Every `anchor` date, every dated `milestone`'s `date:`, and every inline date literal in `after:`/`before:` (including a wave's `after:`) must be on or after the roadmap's `start:`. One diagnostic is emitted per offender: an inline date before `start:` is `NL.E0413`, a warning, and the date is ignored; an anchor or milestone date is `NL.E0503` / `NL.E0504`, an error. An inline date with no `start:` at all is `NL.E0412`, an error (likely a missing `start:`).
29. If `start:` is present but fails the date-format rule, the two rules above are suppressed for that file — the user sees only the format error until they fix it.

**Persons and teams**

30. A `person` may be declared at most once in the merged file scope. A declaration is identified by the presence of a title or any keyed property on the `person` line. Multiple declarations of the same person id (regardless of whether metadata matches) are an error that identifies both declaration locations.
31. A bare `person <id>` inside a `team` denotes membership and is valid with or without a separate declaration.
32. A bare `person <id>` at roadmap top level with no matching declaration anywhere is a no-op; the parser may emit a warning suggesting the author either add properties or remove the line.

### Include rules

Every include error is coded and reported on the path of the `include` line that names it, in the including file, so every surface reports it like a validator error (CLI exit 1): rules 1, 2, 4, 10, 11 and 14 to 16 below.

1. `include` paths must resolve to an existing `.nowline` file relative to the including file's directory. A path that does not end in `.nowline`, or a file that cannot be found or read, is `NL.E0203`; the message names the reason (not found, a directory, permission denied, not a `.nowline` file) and never the absolute path. The file is not read when its extension is wrong.
2. No circular includes (A includes B includes A). Detected when a file appears in the currently-resolving stack, before that file is read again: `NL.E0204` on the `include` that closes the cycle, with the chain.
3. `include` declarations must appear before `config` and `roadmap` (after the `nowline` directive if present).
4. Duplicate `include` of the same file in a single file is `NL.E0205`, a warning: the repeat is ignored. Diamond includes (same file via different parents) are valid — the file is processed once.
5. `config:` on `include` must be `merge`, `ignore`, or `isolate`.
6. `roadmap:` on `include` must be `merge`, `ignore`, or `isolate`.
7. On `config:merge`, if a child config entry collides with a parent entry, the parent wins and the parser emits a warning with the source file path and shadowed name. A `non-working` or `working` declaration collides only with a parent declaration of the same keyword and name; an unnamed declaration never collides and always merges.
8. On `roadmap:merge`, if a child entity collides with a parent entity, the parent wins and the parser emits a warning. Swimlane collisions also drop contained items.
9. On `config:isolate`, `style:` references within the isolated file must resolve within that file's own config. References to parent config are a validation error. Label, size, and status references are governed by `roadmap:isolate`, not `config:isolate`, because labels, sizes, and statuses are roadmap content.
10. On `roadmap:isolate`, the included file must contain a `roadmap` declaration (needed for the region label; `NL.E0206`). A child that failed to parse (rule 13) is not checked.
11. For any `include` whose `roadmap:` mode is not `ignore` (i.e. `merge` or `isolate`), if the child file declares a `roadmap`, the parent and child must agree on `start:`: both absent, or both present with identical values. A mismatch is an error (`NL.E0207`) reported on the parent's `include` line. **This is an explicit exception to rule 8's "parent wins with warning" merge behaviour.** `start:` defines the shared timeline baseline, so silently shadowing a child's `start:` would cause rendered dates to drift from what the author wrote. `roadmap:ignore` is exempt because the child's roadmap content is dropped entirely. A child that failed to parse (rule 13) is not compared: the parser may have lost its `start:`.
12. For any `include` whose `roadmap:` mode is not `ignore` (i.e. `merge` or `isolate`), if the child *participates* (it declares a `roadmap`, has at least one swimlane, or declares at least one wave), the parent and child must declare the same waves: the same ids, in the same order, with the same resolved start floors and the same resolved minimum lengths (a wave's own `length:`, else its file's `default wave length:`, compared in days, so `5w` and `25d` agree under a five-day week). Floors are compared by the date they resolve to, not by how they are written (`after:fy-budget` and `after:2026-02-02` agree when the anchor is on that date); a wave with no floor matches only a wave with no floor. Both directions are errors (`NL.E0202`), reported on the parent's `include` line: a parent with waves and a participating child without them (its work would silently become background work), and a child with waves and a parent without them (its waves would vanish in the merge). Two files with no waves pass. **Like rule 11, this is an explicit exception to rule 8's "parent wins with warning" merge behaviour.** Waves are barriers across the whole canvas, so a silently shadowed wave list would move every lane's columns. When ids, order, floors and lengths agree, a differing title, `style:`, `labels:`, `link:`, or `description` is a warning (`NL.W0701`) and the parent's definition is used. Each edge is compared against its direct parent, so by induction every file agrees with the root, and the check runs after all of a file's includes, so include order does not matter. A vocabulary-only child (persons, teams, labels, sizes, statuses, anchors; no roadmap, no swimlanes, no waves) does not participate. `roadmap:ignore` is exempt because the child's roadmap content is dropped entirely. A child that failed to read or to parse (rule 13), or whose waves lack ids (`NL.E1100`), is not compared.
13. An included file must parse. An included file is parsed without validation, so `resolveIncludes` reports each of its lexer and parser errors itself: in that file, at the error's line and column, with the same message and code that checking the file on its own gives, and an error fails the run like a validator error (CLI exit 1). This holds in every `config:` and `roadmap:` mode, `roadmap:ignore` included, since an ignored child's config is still merged (and a file the parent names must stay valid on its own), and at every depth; a file reached through several includes is reported once. A file that failed to parse still contributes whatever the parser recovered, but the checks that read its declarations skip it (rules 10, 11 and 12, and Reference rule 1's `NL.E0302`), so a lost `roadmap` or `start:` never surfaces as a second, misleading error. The root file's own syntax errors are the validator's.
14. A caller can turn includes off (`resolveIncludes`' `includePolicy: { kind: 'disabled' }`, the CLI's `--no-includes`). Every `include` is then `NL.E0209` and nothing is read. A file that names no includes is unaffected. `includePolicy: { kind: 'skipped' }` instead drops every include without a diagnostic and reads nothing, so a surface that draws only the file's own content (the MCP preview's Download, like the browser preview) isn't reported an error for it; a `config:merge` include that is skipped defers the color and symbol checks (rules 17r and 17k) as one that failed does.
15. A caller can confine includes to a root directory (`includePolicy: { kind: 'rooted', root }`, the CLI's `--include-root`). Every include, at any depth, must be a relative path that resolves, symbolic links followed, to a file inside the root. An absolute path, a `..` that leaves the root, or a symbolic link that points out of it is `NL.E0208`, and the file is not read. A file reached through two spellings (a symlink inside the root) is one file for rules 2 and 4, and diagnostics name it by its real path.
16. An include chain is at most 16 includes deep (the root's own includes are depth 1). A deeper include is `NL.E0210` and is not read, so a chain the cycle check cannot see, such as a symbolic link to a directory that contains it, still ends.
17. An included file's property values are checked like the root file's. An included file is parsed without validation, so `resolveIncludes` runs the validator's value checks over every property of every file it reaches, each file once, at any depth: `NL.E0400` to `NL.E0408` (duration, size, effort, remaining, dates, scale, calendar, an empty `on:`/`after:`/`before:`, and the elements of a `non-working` or `working` declaration's `date:` list or one-element `start:`/`end:` bracket), `NL.E0414` (link), `NL.E0415` (`none` inside a list), `NL.E0800` and `NL.E0802` (`non-working:` and style enum values), `NL.E0801` for a color value that is not a name, and the uncoded capacity, utilization and `overcapacity:` errors, plus the inline-date pin checks on `after:` and `before:` (`NL.E0405` for an impossible day, `NL.E0410` for two dates in one direction, `NL.E0411` for an entity that takes no inline date, and, against the roadmap `start:`, `NL.E0412` and `NL.E0413`: Validation Rules 27 and 28). Each is reported in the included file, at the property's line, column and span, with the same code, severity and message that checking the file on its own gives: an error fails the run like a validator error (CLI exit 1), a warning (such as `NL.E0413`, `NL.E0804` and the other warnings in this rule) is reported in the child file and does not. Like rule 13, this holds in every `config:` and `roadmap:` mode, `roadmap:ignore` included, since an ignored child's config is still merged and a file the parent names must stay valid on its own. A file that failed to parse is skipped (rule 13 reports its syntax errors, and a partial AST could report a value the parser mangled). The root file's own values are the validator's. An included file's color keys and symbol references are checked too (Validation Rules 17r and 17k, by one walk): a color name that resolves to no declaration is `NL.E0801` and one declared later in the file is `NL.E0819`; an `icon:` or `capacity-icon:` name that resolves to none is `NL.E0811` and one declared later is `NL.E0812`. Each file is read against its own merged config, the colors and symbols it declares and those of its own `config:merge` includes, never those of the file that includes it, and the deferral of rules 17r and 17k holds: an unknown name stays unreported while a `config:merge` include of that file could not be merged. An inline date is judged against the start the file renders under: the `start:` on the file's own `roadmap` line if it has one, else its parent's start, and the parent's in turn by the same rule up to the root. In `merge` and `isolate` the two cannot differ, since a child that declares a `roadmap` must agree with its parent's `start:` (rule 11); if they do differ, `NL.E0207` is the error and the child's dates are not judged. A `roadmap:ignore` child is exempt from rule 11 and its content is dropped, so a `start:` of its own, when it declares one, judges it in place of the parent's (with none it takes the parent's, like any other child): its dates may sit before the parent's start, and a date before its own is `NL.E0413`. A file reached through both a rendered and an ignored include is judged by the start it renders under, whichever include comes first; a file reachable only through `ignore` includes is judged by the first one reached. A raw style key on an entity in an included file is `NL.E0804`, a warning, reported in that file and ignored there too (an included `item a duration:2w bg:red` draws the default fill). Not checked in an included file: the unknown-key and metadata warnings (`NL.W0700`, `NL.W0706`) and an unknown key in a `style` block (`NL.E0803`) are not reported either.

### Parallel and group rules

1. `parallel` must contain at least 2 children (items, groups or parallel blocks). A single-child parallel is a warning.
2. `group` must contain at least 1 child (item, parallel, or nested group).
3. `size`, `duration`, and `remaining` are not valid on `parallel` or `group` (computed from children); each is a warning and the key is ignored.
4. `parallel` and `group` are each valid inside swimlane, parallel, or group.

### Wave rules

These rules apply to files that use `wave` or `wave:`, except WV12, which runs in every roadmap. A roadmap *has waves* when its file declares at least one wave with a valid id. Every wave rule has a stable diagnostic code; messages are listed in [`specs/waves.md`](./waves.md) § 6.4. WV1–WV9 and WV19 run per file (and, through `resolveIncludes`, on every participating included file, which is parsed without validation); WV10–WV12 run over a *layout scope* (the merged main lanes, and each isolated region), so they see `after:` edges that cross merged files (each such edge is also `NL.E0302` in the file that holds it, Reference rule 1); WV13–WV14 run on include edges. The WV numbers match [`specs/waves.md`](./waves.md) § 6.2, which also defines the layout insights WV16–WV18 (WV15 is retired).

| # | Rule | Severity | Code |
| --- | --- | --- | --- |
| WV1 | A `wave` declaration has an explicit id. | error | `NL.E1100` |
| WV2 | Wave ids share the global id namespace (Structural Rule 2). Across includes, a participating file's explicit ids must not equal the root's wave ids. | error | `NL.E0300` |
| WV3 | A `wave` declaration (or `default wave` line) does not take `before:`, `date:`, `start:`, `duration:`, `size:`, `capacity:`, `remaining:`, or `wave:`. On `default wave`, `wave:` is WV8 or WV9 instead. | warning | `NL.E1105` |
| WV4 | Each element of a wave's `after:` resolves to an anchor, a milestone with `date:`, or (at most once) an ISO date. Rules 24b, 27 and 28 apply to the date. | warning | `NL.E1106` |
| WV5 | `wave:` appears only on `item`, `group`, and `parallel`. | warning | `NL.E1104` |
| WV6 | A `wave:` value is exactly one wave declared earlier (Value Rule 15): not a list of two or more, not undeclared, not declared below the referencing entry, not an id of another kind. | error | `NL.E1101` |
| WV7 | A descendant's `wave:` equals its container's `wave:`. | error | `NL.E1102` |
| WV8 | When the roadmap has waves, the `wave:` key is banned on every `default <entity>` line, `default wave` included. | error | Rule 23 message |
| WV9 | When the roadmap has no waves, every `wave:` key is ignored. This replaces WV5–WV8 for the file. | warning | `NL.W0702` |
| WV10 | The wave order can be realized: no member is forced to start at or after the end of its own wave. In every lane or group flow, assigned waves must not decrease, a block's successor must not be in an earlier wave than any of its tracks, and no `after:` may name the item's own wave, a later wave, or work in a later wave, directly or through a chain of other work. | error | `NL.E1103` |
| WV11 | A `before:` that the wave structure guarantees can never be met (for example, work in wave 2 with `before:` an item in wave 1). Misses that depend on durations or dates stay the layout-time `NL.I1003`. | warning | `NL.W1100` |
| WV12 | In every roadmap, with waves or without, an `after:` or `before:` that layout ignores: on an item, group, parallel or swimlane, a reference to a floating milestone; on a milestone, an `after:` naming a floating milestone declared after it (layout resolves milestones in declaration order, so that one has no day yet and the term reads as the roadmap start; the hint is to declare the target first). A forward reference from work is honoured (see "Dependencies and Anchoring"), a milestone's `after:` on a floating milestone declared before it is honoured and not checked, and a reference that closes a loop is left to rule 25. The term is dropped from the exports too (Mermaid, MS Project; each counts it as lossy) and the milestone is written at the day the chart gives it. | warning | `NL.W1101` |
| WV13 | Include wave agreement (Include Rule 12). | error | `NL.E0202` |
| WV14 | An included wave's presentation (title, `style:`, `labels:`, `link:`, `description`) differs from the parent's. | warning | `NL.W0701` |
| WV19 | A `length:` on a wave or on `default wave` is one positive duration literal (`\d+(\.\d+)?[dwmqy]`, not zero), or `none`. Otherwise the key is ignored, and a wave falls back to `default wave length:`. `none` is not checked here: on a wave it unsets the default, and on `default wave` it is `NL.W0708` (rule 23a). | warning | `NL.W1102` |

WV10 reports one diagnostic per root cause, in one of five forms: `sequence` (a run of items placed after work in a later wave), `join` (an item after a `parallel` block with a track in a later wave), `after-item`, `after-wave`, and `chain` (a hidden route through background work, which the cycle check in rule 25 cannot see). An item with no wave never produces a diagnostic.

**No duplicate diagnostics.** `wave` never draws the generic unknown-property warning `NL.W0700`; a wave's `before:` gets only `NL.E1105` (never `NL.E0411`); an element of a wave's `after:` that resolves to nothing gets only the "does not resolve" error (`NL.E0302`), and one that resolves to the wrong kind gets only `NL.E1106`; an invalid `length:` on a wave or on `default wave` gets only `NL.W1102`. An invalid `wave:` value makes the item background work for the later rules, and a container's wave wins over a conflicting descendant's.

**Layout insights (WV16–WV18).** Three more codes come from layout, not validation: `NL.W1002` (the barrier solver hit its pass cap; unreachable for valid input), `NL.I1006` (one or more waves have no members and no length, so they are not drawn), and `NL.I1007` (a wave overruns a dated milestone whose `after:` names it). See [`specs/rendering.md`](./rendering.md) "Waves". `NL.W1001` (a barrier moved an item's `date:`/`start:` pin, WV15) is retired with item pins (see "Pinning is not supported"). Outside the wave rules, layout also reports `NL.I1008` (info) when the date in an item's `after:` falls on a non-working day under `calendar:business` and sets its start: the item starts on the next working day instead (see [`working-calendar.md` §6](./working-calendar.md)). And `NL.I1009` (info) when an explicit `attribution-position:swimlane` or `header` has no room for the mark, which then draws at the bottom (see [`rendering.md` § Attribution](./rendering.md#attribution)); `auto` falling through to `bottom` reports nothing.

### Break rules

These rules apply to files that use `break`. BK1 is a parse error; BK2 to BK7 run per file (and, through `resolveIncludes`, on every participating included file); BK8 is part of rule 25; BK9 is a layout-time warning. The full messages are in [`specs/break.md`](./break.md) § 5.

| # | Rule | Severity | Code |
| --- | --- | --- | --- |
| BK1 | `break` appears only in an item's block, after the optional `description`, with no id and no title. | error | parse error |
| BK2 | Exactly two of `after:`, `before:`, `duration:`, each at most once (variants `too-few`, `too-many`, `repeated`). | error | `NL.E1200` |
| BK3 | A break takes no other key (variants `size`, `wave`, `other`). The key is ignored, so a break left with one pause key also reports `too-few`. | warning | `NL.E1201` |
| BK4 | No `after:<offset>` + `before:<offset>` (`two-splits`), no `before:<offset>` + `after:<ref>` (`two-stops`). | error | `NL.E1202` |
| BK5 | An offset or `duration:` is positive, a percent is in (0%, 100%], and an offset is not one element of a list, and `duration:` is a single value, not a list (variants `zero`, `percent`, `list`, `duration-list`). | error | `NL.E1203` |
| BK6 | Wave order: a named wave is later than the current wave; `after:<wave>` only on an unwaved item; no named wave when the wave is inherited (variants `not-later`, `after-wave`, `container-wave`). | error | `NL.E1204` |
| BK7 | References resolve (`NL.E0302`), do not name a floating milestone (`floating-milestone`) or an id that is no schedule target (`not-schedulable`: a person, team, label, size, status, footnote or the roadmap; rule 24c), and a `before:` does not name a swimlane, group or parallel that encloses the item (`enclosing`). A reference to later-declared work is fine. An id no schedule reads is dropped with the warning `NL.W0711` when its list keeps another term; it is the error only when it was the only one. | error | `NL.E1205` |
| BK8 | A break's references are edges of the item in rule 25, so a loop through them (a self reference, `after:<enclosing>`, a lane-order loop through `before:`) is reported, a break's `before:` being hard. | error | rule 25 message |
| BK9 | A barrier that does not settle with breaks present. | warning | `NL.W1002` |

A break with an error resolves as collapsed for layout and moves no wave; a break with only warnings proceeds with the ignored terms dropped. A break that fails BK2 skips BK4 to BK6; a list with an offset (BK5 `list`) and a `duration:` that is malformed or a list (BK5 `duration-list`) skip BK4 and BK6. `break` never draws the generic unknown-property warning `NL.W0700`, and a break's inline dates follow rules 24b, 27 and 28 (`NL.E0410`, `NL.E0412`, `NL.E0413`).

## Diagnostic severity

Pick the severity of a diagnostic by what the file means once the offending term is dropped. Cite a rule as `S1` to `S4`.

- **S1. Error.** The file has no single meaning, or the output would be wrong: a syntax error, an id that resolves to nothing, a contradiction nothing can schedule (a loop that holds without `before:` edges), or a construct left underdetermined once the offending term is ignored. Errors fail the run (exit 1).
- **S2. Warning.** If the term is dropped or ignored in processing and the result is the same as if it weren't written, it's a warning. The chart is well defined, but something written has no effect or is probably a mistake: an ignored key or reference term. The term is dropped from the schedule, the drawing and the scheduled exports (Mermaid, MS Project), and the rest means exactly what it says. XLSX is the exception: its columns record the source as written (the Breaks, Footnotes and Waves sheets keep the text of a dropped term), because it is a data export of the file, not of the schedule.
- **S3. Info.** A true fact about the plan, such as an overrun (`NL.I1003`). Info comes only from layout insights, which read the scheduled plan; a validator diagnostic is always an error or a warning (the CLI's diagnostic model has no info level).

**S4. The test.** Drop the offending term. If the output is the same as for a file that never had it, it is a warning. If the meaning changes, or becomes ambiguous, contradictory or underdetermined, it is an error.

**Lists of references.** In a list of references, a bad term is dropped with a warning when at least one good term remains; when none remains, it's an error.

- `item b after:[a, sam]` with `sam` a person: `NL.W0709`, a warning. Dropping `sam` leaves `after:a`.
- `break after:[a, sam] duration:2w`: `NL.W0711`, a warning. `sam` is dropped and the break keeps its two terms. `break after:sam duration:2w`: `NL.E1205` (`not-schedulable`), an error, because dropping `sam` leaves the break with one.
- `footnote n on:[a, sam]`: `NL.W0710`, a warning. `footnote n on:sam`: `NL.E0506`, an error, because the footnote has nowhere to attach.
- `wave w2 after:[gate, item]`, `gate` an anchor: `NL.E1106`, a warning. `item` is dropped and the wave waits for `gate`.
- A loop closed only by a `before:` is not an error: `before:` never moves anything, so it is an overrun (`NL.I1003`).
- A reference to a floating milestone on an item, group, parallel or swimlane, in any roadmap: `NL.W1101`, a warning. So is a milestone's own `after:` naming a floating milestone declared after it. Dropping it leaves the schedule as written, and the Mermaid and MS Project exports leave it out and write the milestone at the day the chart gives it. On a break: `NL.E1205` (`floating-milestone`), an error.

**Codes keep their names.** A code's letter is not its severity: a code never changes once shipped, so a rule that moved from error to warning keeps its `NL.E` number (`NL.E1106`, `NL.E0803`, ...). The severity is the one in the codes table and in this specification.

**Deliberate exceptions and near misses.** These are kept as they are, each for a stated reason.

- `NL.E0102` stays an error although dropping an unknown directive key would leave the rest exact: "unknown directive keys are an error so typos surface immediately".
- `NL.E0412` stays an error: an inline date with no roadmap `start:` is most likely a missing `start:`, and every date on the chart would be unplaceable. (`NL.E0413`, a date before a `start:` that exists, is a warning: the date is dropped.)
- `NL.W1100` stays a warning although it is a true fact about the plan: it flags a plan that cannot work as written (`before:` is unmeetable by structure), and the overrun is still drawn. A miss driven by dates is `NL.I1003`.
- `NL.W1002` stays a warning: it is a defensive cap on the barrier solver that valid input does not reach.
