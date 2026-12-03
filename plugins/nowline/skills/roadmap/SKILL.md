---
name: roadmap
description: Create, edit, validate, render and export product and engineering roadmaps in Nowline's plain-text .nowline format, and convert Gantt charts and timelines from Mermaid, MS Project, Excel, Google Sheets or CSV into it. Use when the user asks for a roadmap, timeline, release plan or Gantt chart, mentions a .nowline file, or wants a project plan or spreadsheet turned into one.
---

# Nowline roadmaps

Roadmaps are `.nowline` text, a plain-text DSL. It is not JSON, YAML or Mermaid. Every `source` parameter takes `.nowline` text. Use the Nowline MCP tools; don't draw a roadmap by hand.

## 1. Before writing

Call `capabilities` once for the themes, icons, locales and templates. Call `reference` (condensed) for syntax, and `examples` with a name when you need a pattern. Never use a keyword or property the reference doesn't list.

## 2. Write

- Start with `nowline v1`, then `roadmap <id> "<title>" start:YYYY-MM-DD`. Indent two spaces per level, consistently.
- Comments are `//` or `/* */`. `#` is an error.
- Ids are unquoted words with no spaces (`api-v2`); titles are double-quoted. Ids must be unique, and `after:` and `before:` must point at ids you declared, so give an item an id before anything refers to it.
- Every `item` needs `duration:` (`2w`, `1.5w`, `3d`) or `size:`. Durations are not dates and not words.
- Progress is `status:` plus `remaining:` (`status:in-progress remaining:40%`). There is no `progress:` or `color:`; unknown properties only warn, and the renderer drops them. Custom statuses need a `status` declaration first.
- Colors and fonts go in a named `style` under `config`, referenced with `style:<id>`. Never inline `bg:` or `fg:` on an item.
- `milestone` and `anchor` sit at the top level of the roadmap, not inside a swimlane.
- `description` is a line indented under its entity, not a property.

## 3. Validate and fix

`render` validates and draws in one call. When it returns `ok: false`, fix each diagnostic by its `NL.E####` code, using the `suggestion` when there is one, then render again. Warnings (`NL.W####`) don't fail the render but usually mean something was ignored, so read them too. Read the returned layout `insights`: they say what reflowed. For a final visual check, call `render` with `review: true`. Use `validate` alone only when nothing needs drawing.

## 4. Present

`render` is the default presentation. Use `export` to make a file: leave `delivery` and `output` unset for pdf, xlsx and png so the server saves them to its folder and returns the path. Hand svg, html and mermaid text to the user as a downloadable file of that type. Call `share` only when the user asks for a link.

## 5. Files

`list`, `read`, `create` and `update` work inside the server's folder. If a path fails with `NL.MCP.OUT_OF_ROOT`, pass the text as `source` instead, and tell the user to point the server at their project: `--root <dir>` on the server, or `nowline --mcp-install`.

## 6. Convert

For Mermaid, MS Project, Excel, Google Sheets or CSV, read `references/conversions.md`, write the `.nowline`, then run section 3. `convert` with JSON is AST conversion only. It does not read those formats.
