# Plan: unset a defaulted scalar key (quill)

Status: waiting on the Owner's pick of spelling (design gate, AGENTS.md: DSL syntax changes get agreement first). Nothing implemented yet.

Branch: `claude/hopeful-mendel-kb817t` (assigned by the runner).

## Problem

`default <entity>` applies `DEFAULT_APPLIED_KEYS` (`packages/core/src/language/value-tables.ts`) through `withDefaultProps` (`packages/core/src/language/default-props.ts`). An entity can't opt out of a scalar key: with `default group owner:sam`, an anonymous `group wave:k` gets an owner header once lolay/nowline#294 lands.

Keys in scope: `owner:` (swimlane, parallel, group, milestone, anchor, footnote), `status:` (item, swimlane, parallel, group, milestone, anchor), `capacity:` (item).

## Facts found

- `labels:[]` does not parse. `PropertyAtom` lists need one atom; `nowline` fails with "Expecting ... but found ']'". `specs/dsl.md` § Defaults promises it as the list opt-out, and `packages/export-msproj/test/export-msproj.test.ts:347` uses it. So today there is no opt-out at all.
- `owner:` is free-form (`validator/references.ts:130`): `owner:none`, `owner:null`, `owner:unset` all parse and validate today and would draw as an owner named that word.
- Ids are global across kinds ("Duplicate identifier"), so `person none` or `status none` is legal today (one of them per file).
- `status:none` / `status:unset` error today (NL.E, not built-in, no declaration) unless declared.
- `capacity:none` errors today (not a number).
- An item with no `status:` draws `planned` (`statusFromProp(undefined)` in `packages/layout/src/nodes/item-measure.ts`).
- `utilization-warn-at:` / `utilization-over-at:` already take `none` = "no colour band". Absent = built-in 80% / 100%. The built-in is reachable by writing it (`utilization-warn-at:80%`), so these keys don't need an unset spelling.
- Every downstream read of these keys goes through `withDefaultProps` (layout) or `withDefaults` (export-core). Stripping the unset token there covers layout, XLSX, MS Project, Mermaid.
- lolay/nowline#294 (owners on groups/parallels) is still open; it must read owners through `withDefaultProps` to get both defaults and the unset.

## Options

| Spelling | Reads | Collision today | Cost |
| --- | --- | --- | --- |
| `owner:none` | Naturally: "no owner". Same bareword as `shadow:none`, `capacity-icon:none`, `utilization-*:none`, so `none` means "no value for this key" everywhere | `owner:none` is a valid free-form owner now; `person none` / `status none` declarable | Reserve `none` on person/team/status declarations (warning). Value-level only, no grammar change |
| `owner:unset` / `owner:null` | Mechanical: says what the parser does, not what the roadmap means | Same as `none`, but nobody names a person "unset" | Same as `none`, plus a second "nothing" word next to `utilization-*:none` |
| `owner:` (empty value) | Looks like a typo at end of line; `owner: sam` already parses with a space, so it is whitespace-sensitive | None | Grammar change (optional value), printer change, poor discoverability |
| `-owner` / `!owner` prefix | Unfamiliar | None | New token, lexer and printer work |

## Recommendation

`none`, as a value, for `owner`, `status`, `capacity`:

- Allowed on any entity that accepts the key, with no warning when no default applies. A per-file check can't see defaults an including file supplies, so "warn unless a default applies" would false-positive on config fragments.
- Misuse diagnostics: `none` inside a list (`owner:[sam, none]`), and `none` on a `default` line itself (a no-op), each a warning. Declaring `person none`, `team none` or `status none` warns that `owner:none` / `status:none` now means "unset".
- AST/JSON carry the raw token (`owner:none`), so text, JSON and the printer round-trip with no change. `withDefaultProps` treats it as set (the default is skipped) and drops it from what it returns, so layout and every exporter read the key as absent.
- XLSX / MS Project: blank, as if never set.
- `status:none` draws as no status, which is `planned`; documented.
- `utilization-*`: no unset spelling (write the built-in value).
- Fold in: make `labels:[]` parse, since the spec already promises it.
