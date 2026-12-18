---
name: roadmap
description: Create, edit, validate, render and export product and engineering roadmaps in Nowline's plain-text .nowline format, and convert Gantt charts and timelines from Mermaid, MS Project, Excel, Google Sheets or CSV into it. Use when the user asks for a roadmap, timeline, release plan or Gantt chart, mentions a .nowline file, or wants a project plan or spreadsheet turned into one.
---

# Nowline roadmaps

Roadmaps are `.nowline` text, a plain-text DSL. It is not JSON, YAML or Mermaid. Every `source` parameter takes `.nowline` text, except `convert_roadmap` with `to: "nowline"`, which takes a JSON AST. Use the Nowline MCP tools; don't draw a roadmap by hand.

## 1. Before writing

Call `get_capabilities` once for the themes, icons, locales and templates. Call `get_reference` (condensed) for syntax, and `get_examples` with a name when you need a pattern. Never use a keyword or property the reference doesn't list.

## 2. Write

- Start with `nowline v1`, then `roadmap <id> "<title>" start:YYYY-MM-DD`. Indent two spaces per level, consistently.
- Comments are `//` or `/* */`. `#` is an error.
- Ids are unquoted words with no spaces (`api-v2`); titles are double-quoted. Ids must be unique, and `after:` and `before:` must name an id declared somewhere in the roadmap (order doesn't matter), so give an item an explicit id before pointing at it.
- Every `item` needs `duration:` (`2w`, `1.5w`, `3d`) or `size:`. Durations are not dates and not words.
- Progress is `status:` plus `remaining:` (`status:in-progress remaining:40%`). There is no `progress:` or `color:`; unknown properties only warn, and the renderer drops them. Custom statuses need a `status` declaration first.
- Colors and fonts go in a named `style` under `config`, referenced with `style:<id>`. Never inline `bg:` or `fg:` on an item.
- `milestone` and `anchor` sit at the top level of the roadmap, not inside a swimlane.
- `description` is a line indented under its entity, not a property.

## 3. Validate and fix

Render every `.nowline` file you write or are pointed at, by `path`: `render_roadmap` validates and draws in one call. When it returns `ok: false`, fix each diagnostic by its `NL.E####` code, using the `suggestion` when there is one, then render again. Warnings (`NL.W####`) don't fail the render but usually mean something was ignored, so read them too. Read the returned layout `insights`: they say what reflowed. For a final visual check, call `render_roadmap` with `review: true`. Use `validate_roadmap` alone only when nothing needs drawing.

## 4. Present

`render_roadmap` is the default presentation. On MCP Apps hosts, point the user at the preview's Download button (all formats and the .nowline source). With no preview, `export_roadmap` produces the artifact, and only sometimes a file. With a configured root folder, pdf, xlsx, pptx and png are saved there and the result names the path, so leave `delivery` and `output` unset. Without one they come back inline. Svg, html, mermaid and msproj come back inline as text by default; hand that to the user as a downloadable file of that type. When the user wants a file saved on disk, pass `delivery: "file"` (or an `output` name). Say a file was saved only when the result returns a path. For a tall roadmap in pdf or pptx, `pdf: { pages: "auto" }` and pptx split it onto several pages or slides so text stays readable; `minTextSize` (points, 1 to 24, see `get_capabilities`) sets how small that text may print; `pdf.minTextSize` needs `pages: "auto"`. For a view that starts or stops at a date, pass `from` and/or `until` (`"YYYY-MM-DD"`, inclusive) to `render_roadmap` or `export_roadmap`: the roadmap is scheduled in full, then cut, so a bar crossing a bound is clipped and items outside it are dropped. To print a wide roadmap in pieces, make ONE `export_roadmap` call with `split`, dates that each start a new piece (`format: "pdf"` or `"pptx"`, `split: ["2027-05-01", "2027-09-01"]`): one page or slide each, at one scale. Only svg, png, pdf, pptx and html take `from` and `until`, and only pdf and pptx `split` (`get_capabilities`); other formats refuse them. A window with no items draws the axis and lanes with a notice. Never use them to change dates: edit the `.nowline` source. Call `share_roadmap` only when the user asks for a link.

## 5. Files

`list_roadmaps`, `read_roadmap`, `create_roadmap`, `update_roadmap` and `delete_roadmap` take paths inside the server's roots. When a path fails with `NL.MCP.OUT_OF_ROOT`, the tools that take `source` (`validate_roadmap`, `render_roadmap`, `export_roadmap`, `share_roadmap`, `convert_roadmap`) can take the text instead. The file tools have no substitute: say the file is outside the folder the server can reach, and how to point it at the project (`--root <dir>` on the server, or `nowline --mcp-install`). Never report the operation done.

## 6. Convert

For Mermaid, MS Project, Excel, Google Sheets or CSV, read `references/conversions.md`, write the `.nowline`, then run section 3. `convert_roadmap` with JSON is AST conversion only. It does not read those formats.
