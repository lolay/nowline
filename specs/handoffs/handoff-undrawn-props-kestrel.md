# Handoff: warn on accepted properties that draw nothing (kestrel)

Branch: `claude/beautiful-clarke-cehnm4` (harness-assigned). Base: `main` at `58bd13c`
(after lolay/nowline#288 `NL.W0706` and lolay/nowline#285).

Status: Step 1 (inventory) done. **Waiting on the Owner** to pick scope and code
shape before Step 2. Nothing implemented yet.

## How the facts were gathered

- Code: `propValue`/`propValues`/`findProp` in `packages/layout/src` and
  `packages/renderer/src`, `resolveStyle` call sites, `style-chain.ts`, and the
  renderer's reads of each positioned model's `.style`.
- Data consumers: exporters (`export-xlsx`, `export-mermaid`, `export-msproj`,
  `export-html`, `export-pdf`, `export-png`), `lsp/src`, `mcp/src`.
- Empirical: a probe file with every entity type, each key added in turn, rendered to
  SVG, HTML, Mermaid, MS Project and XLSX (sheet XML) and diffed against the base,
  plus `--dry-run --strict --diagnostic-format json` for diagnostics. The style probe
  used a style that sets every raw style key.

## Inventory: universal keys and owner/status, per entity

D = drawn. Data = not drawn, but read as data (where). Meta = read by nothing but
LSP hover/definition and the JSON AST. Inert = read by nothing at all.
W0700 = already the unknown-property warning (out of scope).

| Entity | `link:` | `description` directive | `style:` | `owner:` | `status:` |
|---|---|---|---|---|---|
| roadmap | Inert (no hover either) | n/a (grammar has none) | D | W0700 | W0700 |
| person | Data: XLSX People sheet | Inert | Inert | W0700 | W0700 |
| team | Data: XLSX People sheet | Inert | Inert | W0700 | W0700 |
| label | Meta | Inert | D (chip) | W0700 | W0700 |
| size | Meta | Inert | Inert | W0700 | W0700 |
| status | Meta | Inert | Inert | W0700 | W0700 |
| wave | Meta | Data: XLSX Waves sheet, LSP hover | D | W0700 | W0700 |
| anchor | Meta | Inert | Resolved, never drawn | W0700 | W0700 |
| milestone | Meta | Inert | Resolved, never drawn (Mermaid counts it as a drop) | W0700 | W0700 |
| footnote | Meta | D (panel text) | Resolved, never drawn | W0700 | W0700 |
| swimlane | Meta | Inert (Mermaid/MSProj drop count) | D | D (+ MSProj assignment) | Meta |
| parallel | Meta | Inert (Mermaid drop count) | D | Meta | Meta |
| group | Meta | Inert (Mermaid/MSProj drop count) | D | Meta | Meta |
| item | D (icon) | Data: XLSX Items, Mermaid drop count; not drawn | D | D | D |

"Resolved, never drawn": layout calls `resolveStyle` for anchor, milestone and footnote
(`anchor-node.ts:36`, `milestone-node.ts:236`, `footnote-node.ts:112`), but
`renderer/src/svg/markers.ts` and `footnotes.ts` never read `.style`. Probe: a style
setting every raw key leaves those SVGs byte-identical.

## Other findings outside the candidate list

1. **`description:` as a property key** is in `UNIVERSAL_ENTITY_PROPS`, so it passes
   the unknown-key check on every entity and on most default lines, and nothing reads
   it, not even XLSX (exporters read the `description "..."` directive). Silent no-op.
2. **`default` lines are read only by the style chain** (`style:` plus raw style keys,
   `style-chain.ts:52`) and by `lane-utilization.ts:216` (`utilization-*` on
   `default swimlane`). Every other key on a default line is inert, including
   `default item status:`, `default item labels:` and `default item capacity:`.
   `specs/dsl.md:1024` says defaults carry bulk state (`status:`, `labels:`), so this
   is a spec/implementation gap, and lolay/nowline#288's exemption for
   `default item labels:` rests on it. Default lines also run no unknown-key check:
   `default milestone owner:sam` and `default roadmap author:"x"` are silent.
3. **Inert sequencing keys.** `after:<id>`/`before:<id>` on a swimlane do nothing
   (an inline date there is already `NL.E0411`). `before:<id>` on a group or parallel
   does nothing, while `before:<date>` draws the pin and `after:<id>` schedules. These
   are not metadata: the author expects a constraint. Out of scope for a "kept as
   metadata" warning.

Entity-specific keys in `ENTITY_KNOWN_PROPS` not listed above are drawn or used
(roadmap `author`/`start`/`length`/`scale`/`calendar`/`logo*`, anchor `date`,
milestone `date`/`after`, footnote `on`, size `effort`, wave `after`, swimlane
`capacity`/`utilization-*`, all item keys).

## Pending question (verbatim to the Owner)

Scope and code shape; see the session's question dialog. Proposed: one generic
`NL.W0707` (key, entity, isDefault) for Meta/Inert/Data-not-drawn cells; decide
separately on marker/footnote `style:`, default-line bulk state, `description:`
property, and the inert sequencing keys.

## Resume

Read this file, then `packages/core/src/language/validator/properties.ts`
`checkUndrawnLabels` and `validator/style.ts` `checkDefaultDeclaration` (the
lolay/nowline#288 pattern). Probe scripts were in the session scratchpad and are gone;
rebuilding the probe is quick (see "How the facts were gathered").
