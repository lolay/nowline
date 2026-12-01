# Handoff: warn on accepted properties that draw nothing (kestrel)

Branch: `claude/beautiful-clarke-cehnm4` (harness-assigned). Base: `main` at `58bd13c`
(after lolay/nowline#288 `NL.W0706` and lolay/nowline#285).

Status: Step 1 (inventory) done; Owner answered the first dialog (below). Split and PR 1
scope approved; cards 2-4 and two unnumbered cards queued. PR 1 in progress. Nothing implemented yet.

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

## Owner's answers (first dialog, 2026-12-01)

- Code shape: **generalize `NL.W0706`** (unreleased) instead of a new code.
- Principle: "When something is Meta, if there is a way to export the value that isn't
  forced or silly then do so. If not, warn." Style is never Meta: apply each style key
  the entity can show (e.g. a size's text colour), warn on keys it can't (a size's bg).
- link: roadmap Display + Meta; person, team Meta; item Display + Meta.
- description: Meta on every entity (roadmap, person, team, label, size, status, wave,
  anchor, milestone, footnote, swimlane, parallel, group, item).
- style: Display on person, team, size, status, anchor, milestone, footnote.
- owner: roadmap Meta + Display; person stays W0700; team Meta; wave Meta; anchor,
  milestone Meta; footnote Meta; parallel, group Display + Meta.
- status: roadmap Meta; wave Meta; anchor, milestone Meta.
- Marker/footnote style and default lines: "see the previous question".
- Second dialog: PR 1 adds XLSX sheets (Swimlanes and Groups; Footnotes; Labels,
  Sizes and Statuses) so every Meta cell exports.
- Unmarked cells: link: exports everywhere; footnote and swimlane link: also Display
  (Owner, 2026-12-01). status: on person/team/footnote stays W0700.

## Proposed split (awaiting approval)

Runner pushes only to this branch, so PRs 2-4 become cards for new sessions.

1. This branch, no visual change: new keys (owner on roadmap/team/wave/anchor/
   milestone/footnote; status on roadmap/wave/anchor/milestone; `description` directive
   on roadmap, a grammar change), XLSX export of every Meta cell, generalized
   `NL.W0706` wherever no sensible export exists.
2. Display (visual, gated): link on roadmap, swimlane and footnote; roadmap owner in
   the header; owner on group and parallel headers.
3. Display (visual, gated): style on person, team, size, status, anchor, milestone,
   footnote, plus a warning for style keys an entity can't apply.
4. Default lines (likely visual, gated): apply bulk state per `dsl.md:1024`
   (`default item status:/labels:/capacity:`), warn on inert keys via `NL.W0706`.
Unnumbered cards: `description:` property form to `NL.W0700` with a directive hint;
inert `after:`/`before:` ids on swimlanes and `before:<id>` on groups/parallels.

## First question (asked and answered above)

Scope and code shape; see the session's question dialog. Proposed: one generic
`NL.W0707` (key, entity, isDefault) for Meta/Inert/Data-not-drawn cells; decide
separately on marker/footnote `style:`, default-line bulk state, `description:`
property, and the inert sequencing keys.

## Resume

Read this file, then `packages/core/src/language/validator/properties.ts`
`checkUndrawnLabels` and `validator/style.ts` `checkDefaultDeclaration` (the
lolay/nowline#288 pattern). Probe scripts were in the session scratchpad and are gone;
rebuilding the probe is quick (see "How the facts were gathered").
