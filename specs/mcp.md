# Nowline — MCP Server (OSS)

## Overview

The Nowline MCP server exposes the CLI's capabilities to AI agent harnesses through a typed, discoverable **Model Context Protocol** tool surface. Agents get structured inputs and outputs, schema discovery, and an optional in-chat rendered preview — instead of shelling out to `nowline` and parsing unstructured text.

**Package:** `@nowline/mcp`, in this monorepo at `packages/mcp/`.
**License:** Apache 2.0.
**Milestone:** m4.8. Depends on m1 (core), m2a/m2b (CLI/layout/renderer), m3a (LSP — optional for richer navigation tools), m4.7 (`@nowline/browser` + `@nowline/preview-shell` + `@nowline/preview` — required only for the optional MCP Apps UI variant). See [`specs/milestones.md`](./milestones.md) § m4.8.

> **Naming.** Two servers, two display names. This package is **Nowline Local**: local, stdio, no account, every local-file tool; no "OSS" suffix. Its ids did not change with the display name: publishing id `nowline` (bare, never `-oss`), registry id `io.nowline/nowline`, `.mcpb` manifest `name: nowline`, so existing installs keep working. The hosted server at `https://mcp.nowline.io/mcp` is **Nowline** (display name) with listing id `nowline-cloud` (registry id `io.nowline/nowline-cloud`). It runs this package in [hosted mode](#hosted-mode) and needs no account for the source-in, result-out tools; its Pro tools sign in lazily ([Hosted server](#hosted-server-nowline)). Enterprise naming is deferred. Full convention: [`specs/releasing.md`](./releasing.md) § MCP publishing artifacts and [`specs/cli-distribution.md`](./cli-distribution.md) § MCP server distribution.

## Why MCP (not "just call the CLI")

Shelling out to `nowline` works, but agent harnesses lose:

- **Discoverability** — no typed tool list; the model must already know every flag, and no way to enumerate valid themes, icons, locales, or formats.
- **Structured I/O** — diagnostics, render output, and file paths come back as unstructured text the model re-parses.
- **Resources** — no way to prime the model with the DSL grammar, canonical examples, or conversion guidance before it writes `.nowline`.
- **Prompts** — no reusable, server-authored workflow templates (create-a-roadmap, fix-these-diagnostics, convert-this-Gantt) the harness can surface as slash-commands.

`@nowline/mcp` wraps `@nowline/core` and the same export capabilities the human-facing `nowline` binary exposes, behind the stable tool names shared with the hosted server (see [Shared tool contract](#shared-tool-contract)), with [tool annotations](#tool-annotations) and [structured outputs](#structured-output) so harnesses can reason about each tool's risk and parse results without guessing. It also ships MCP [resources](#resources) (to prime the model) and [prompts](#prompts) (to script the common create / fix / convert workflows). The hosted server runs this package without local file access ([Hosted mode](#hosted-mode)) and adds sign-in-gated Pro tools for search and cloud storage; this package itself stays free of network, auth and cloud code per [Open core](#open-core-boundary).

**In-process, not a CLI shell-out.** `@nowline/mcp` runs as a Node process (`npx @nowline/mcp`), the same runtime as the CLI and the VS Code extension host, so it imports the shared `@nowline/export` kernel and `@nowline/core` directly and produces every artifact in-process — there is no `nowline` binary dependency on the canonical path. This is what lets `render_roadmap`/`export_roadmap` honor the byte-for-byte [export-determinism](./export-determinism.md) precedent: the MCP server, the CLI, and the extension all run the *same* kernel, so identical source + inputs yield identical bytes. The `nowline --mcp` power-user path is the one exception — it *is* the CLI hosting the same server code (see [MCP CLI vs MCP Desktop](#mcp-cli-vs-mcp-desktop)).

## MCP CLI vs MCP Desktop

One codebase, two install wrappers: not two servers. (The hosted connector is a third way to run the same code, with no install: [Hosted mode](#hosted-mode).)

| Form | What it is | How it installs | Transport |
|------|------------|-----------------|-----------|
| **MCP CLI** | `@nowline/mcp` spawned by the harness | `npx @nowline/mcp` in the Grok Build desktop app's `.cursor/mcp.json`, VS Code MCP settings, Claude Code `.mcp.json`, Codex `config.toml`, Gemini CLI extension | stdio (primary) |
| **MCP Desktop** | The same package as a one-click bundle | `.mcpb` release asset, installed by hand in Claude Desktop | stdio (Claude Desktop spawns it locally) |

Which form a harness uses depends on whether it is a terminal/IDE harness (MCP CLI) or a GUI desktop app (MCP Desktop). The server code, tool surface, and resources are identical.

**CLI path:** `nowline --mcp` starts the same server in stdio mode using an already-installed CLI binary, and `nowline --mcp-install [<client>]` writes that registration into each harness's config (Claude Code, Claude Desktop, Grok Build (client id `cursor`), VS Code, Codex, Gemini CLI, Antigravity, Muse Code, OpenCode, GitHub Copilot CLI, Windsurf, Zed, Amp, Goose), defaulting to the installed binary so a Homebrew install needs no Node. `npx @nowline/mcp` stays the canonical path for hand-written configs and the MCP registry because it decouples the server's install lifecycle from the CLI binary; `--mcp-install --server npx` registers that form instead. See [`specs/cli.md`](./cli.md) § `--mcp` and § `--mcp-install`.

## Branding and icons

The Nowline mark appears on every MCP surface that supports icons (MCP spec `2025-11-25`, SEP-973):

| Surface | Where | Format | Notes |
|---------|-------|--------|-------|
| **Runtime server** | `serverInfo.icons` in the `initialize` response (2025); `_meta['io.modelcontextprotocol/serverInfo']` (name, version, `icons`) on every response and in `server/discover` (`2026-07-28`, which has no `initialize`) | Inline `data:` URIs (128×128 PNG + SVG) | No network dependency for stdio/local clients. The SDK stamps the `_meta` entry itself; the server only supplies the info. Source: `packages/mcp/src/branding.ts`, generated from `branding/marketplace-publisher-icon.png` and `branding/favicon.svg`. |
| **Claude Desktop `.mcpb`** | `manifest.json` `"icon": "icon.png"` | Local PNG in the bundle (`packages/mcp/icon.png`) | Rendered by Claude Desktop today. Copied into the bundle by `make pack-mcpb`. |
| **MCP registry** | `packages/mcp/server.json` `icons` | HTTPS `https://nowline.io/branding/icon-128.png` | Registry schema requires HTTPS URLs (no data URIs). Hosted on the nowline.io website. |
| **Claude.ai web custom connector** | Connector URL registrable domain | Root favicon at `https://nowline.io/favicon.ico` | Claude.ai currently ignores `serverInfo.icons` for custom connectors and derives the icon from the root-domain favicon. |
| **Connectors Directory / ChatGPT App** | Submission metadata | Uploaded PNG at publish time | Same brand asset; not wired through the protocol. |

**Per-tool / per-prompt icons** are still deferred, but no longer blocked: `@modelcontextprotocol/server` 2.x exposes an `icons` field on the `registerTool` / `registerPrompt` config types (the v1 `@modelcontextprotocol/sdk` did not). Add `icons: [...NOWLINE_MCP_ICONS]` to each tool/prompt descriptor in `packages/mcp/src/server.ts` and `prompts.ts` as its own change.

## Shared tool contract

Tool names are snake_case `verb_noun` (`render_roadmap`, `list_themes`) and follow the OSS/Pro contract in [`specs/mcp-tool-names.md`](./mcp-tool-names.md): the name table, the naming rules, and which tools the hosted server serves anonymously ("same") and which only behind sign-in ("redefined"). This section holds each tool's arguments and behavior, as this local server runs them. The hosted server serves the "same" tools anonymously with the same shapes, minus the file arguments (`path`, `output`, `delivery: "file"` and `"both"`, which [hosted mode](#hosted-mode) removes); the tools that touch local files exist only here, and the hosted server gives their names the cloud meaning (a roadmap addressed by `id`) only behind sign-in.

| Tool | Args (OSS) | Returns | Notes |
|------|------------|---------|-------|
| `validate_roadmap` | `{ source?: string, path?: string, now?, timezone? }` | `{ ok: boolean, diagnostics: Diagnostic[], insights?: Insight[] }` | Parse + validate via `@nowline/core`. On success, returns layout `insights` (informational reflow consequences) by default; `now` and `timezone` mean what they mean on `render_roadmap`, so the insights come from the layout a render on the same day would draw. At least one of `source` or `path` required. Diagnostics carry stable `NL.E####` codes and optional `suggestion`. |
| `render_roadmap` | `{ source?: string, path?: string, format?: 'svg' \| 'png' = svg, theme?, now?, timezone?, width?, from?, until?, nonWorking?: 'hide' \| 'show', review?, ... }` | image resource + `{ path?: string, insights?: Insight[], notices?: string[] }` metadata | Validates first; on error returns `{ ok: false, diagnostics }` (same shape as `validate_roadmap`). On success renders in-process via `@nowline/export` and returns layout `insights`. Optional `review: true` attaches a downscaled inspection PNG for multimodal self-review. The PNG is always in the result, including with `output` or an MCP Apps preview; the only call that does not repeat it is a bare inline PNG at or under 1024 px, where the returned image is that PNG. `now` is the now-line date as `YYYY-MM-DD`; omit it to draw the now-line at today's civil date, or pass `-` to suppress it, the same sentinel as the CLI's `--now -`. Any other value is rejected by the input schema. Today's date is the local one, as in the CLI, the VS Code preview and the browser pipeline ([`surface-options.md`](./surface-options.md) §7, decision 2): the server's local zone, or the zone in the optional `timezone` argument, which takes `--timezone`'s forms (`local`, `UTC`, an ISO 8601 offset such as `+05:30` or `Z`, or an IANA name such as `America/Los_Angeles`) and is read only when `now` is omitted. An unrecognised zone is an input error (`NL.MCP.INPUT`, `Invalid timezone: …`). A roadmap with no `start:` begins on the now-line date, so the zone decides which day that is. `width` is the maximum canvas width in px: an integer of at least 320, the rule `--width` and the VS Code `nowline.preview.width` setting share ([`surface-options.md`](./surface-options.md)). A smaller or non-integer value is an input error (`NL.MCP.INPUT`, `Invalid width "100": must be an integer ≥ 320`); leave it out to fit the content. `nonWorking` chooses how a business calendar's non-working days appear (`hide` collapses them, `show` draws shaded bands) and overrides the file's `default roadmap non-working:` key; leave it out to follow the key, then `hide`. The same value feeds the layout `insights`, so a caption-spill insight matches the picture; they are read from the one layout a call stages and draws (parse, include resolution, logo and layout once per call), so a `logo:` in the header counts. Any other value is rejected by the input schema. `scale` is the PNG pixel-density multiplier and defaults to 2 on this surface (the kernel and the CLI default to 1); `export_roadmap` takes the same `scale` and default. `until` stops the drawing at a date, `YYYY-MM-DD` and inclusive, as `--until` does ([`render-cutoff.md`](./render-cutoff.md)): the whole roadmap is scheduled, then the axis ends there and what starts later is left out. `-` clears the config file's value; any other shape is rejected by the input schema, and a string that is not a calendar date is an input error (`Invalid until "2025-02-30": must be YYYY-MM-DD, a real calendar date`). A date before the roadmap's start is an input error (`--until 2024-12-01 is before the roadmap's start, 2025-01-06`); a date before every item's start is not an error but a notice, carried in the structured result's `notices` and as a text block (`--until … is before every item's start; only the axis and lanes are drawn.`). The in-chat MCP Apps preview is cut too: the result's preview payload carries the resolved `until` (argument, else the config file's), and a payload from the arguments carries a date argument. `from` starts the drawing at a date the same way (`YYYY-MM-DD`, inclusive; [`render-from.md`](./render-from.md)): the whole roadmap is scheduled, then the axis starts there, a bar that began earlier begins at the date with an open left end, and what finished earlier is left out. It shares `until`'s rules: `-` clears the config file's value, the string must be a calendar date (`Invalid from "2025-02-30": must be YYYY-MM-DD, a real calendar date`), a date on or before the roadmap's start changes nothing, and the config file's `from:` is read for the drawn formats only. A date after the roadmap's end is an input error (`--from 2026-01-01 is after the roadmap's end, 2025-12-12`), and so is one after `until` (`--from 2025-03-10 is after --until 2025-02-14`; `config from` names a value that came from the config file); a window that leaves out every item is a notice, as for `until` (`--from 2025-06-01 is after every item's end; only the axis and lanes are drawn.`, or one notice for both bounds). The in-chat preview's payload carries the resolved `from` as it does `until`. |
| `read_roadmap` | `{ path: string }` | `{ path, source }` | Reads a local `.nowline` file. Rejects a path outside the allowed roots, symlinks resolved, and any file that is not `.nowline` ([Path roots](#path-roots)). |
| `create_roadmap` | `{ path: string, source: string }` | `{ path }` | Writes a new `.nowline` file after validation. Overwrites if the path already exists (same silent-overwrite posture as the CLI). |
| `update_roadmap` | `{ path: string, source: string }` | `{ path }` | Replaces an existing file after validation. |
| `delete_roadmap` | `{ path: string }` | `{ path }` | Deletes a local `.nowline` file. |
| `list_roadmaps` | `{ directory?: string, recursive?: boolean = false }` | `{ paths: string[] }` | Lists `.nowline` files under `directory` (default: the primary root, see [Path roots](#path-roots)). |
| `export_roadmap` | `{ source?: string, path?: string, format: 'svg' \| 'pdf' \| 'html' \| 'mermaid' \| 'xlsx' \| 'pptx' \| 'msproj' \| 'png', now?, from?, until?, split?: string[], timezone?, delivery?: 'file' \| 'inline' \| 'both', nonWorking?: 'hide' \| 'show', pdf?: { pageSize?, orientation?: 'portrait' \| 'landscape' \| 'auto', margin?: string \| number, pages?: 1 \| 'auto', minTextSize?: number }, pptx?: { pageSize?, margin?: string \| number, minTextSize?: number }, ... }` | file resource + metadata | Same `@nowline/export` kernel and format adapters as `nowline <input> -f <format>`, run in-process. Byte-identical to the CLI for the same source + inputs ([export-determinism](./export-determinism.md)). `svg` is accepted here (in addition to `render_roadmap`) so agents can save a vector file via `delivery:"file"`. `now`, `from`, `until` and `timezone` have the same meaning and validation as on `render_roadmap`; `from` and `until` apply to the picture formats (`svg`, `png`, `pdf`, `html`, `pptx`), and with `xlsx`, `msproj` or `mermaid` an explicit date is an input error (`--until applies to svg, png, pdf, pptx and html, not xlsx.`, likewise `--from`; `-` is no error, it means unset), because those formats carry the schedule, not a view. `split` cuts a pdf or pptx export into pieces in one file ([`render-from.md`](./render-from.md) D12): an array of `YYYY-MM-DD` strings, each the first day of a new piece, so `["2027-05-01", "2027-09-01"]` writes the pieces up to April 30, May 1 to August 31 and September 1 on, one page or slide each at one shared scale, which are the exports `until`, `from` with `until`, and `from` make separately; `from` and `until` still bound the whole set. `render_roadmap` returns one svg, so it takes no `split`. A string that is not a date is rejected by the input schema, or, if it has the shape but names no day, is an input error (`Invalid split "2025-02-30": must be dates YYYY-MM-DD, comma-separated`). With any other format a non-empty list is an input error (`--split applies to pdf and pptx, not svg.`; `[]` is no error, it means unset and clears the config file's value). The kernel's checks come back as input errors in its words: dates out of order (`--split dates must be ascending with no repeats; 2025-02-10 follows 2025-03-10`), a `from` on or after the first date (`--from 2025-02-10 must be before the first --split date, 2025-02-10`), an `until` before the last (`--until 2025-03-09 must be on or after the last --split date, 2025-03-10`), and a date on or before the roadmap's start or after its end (`--split 2026-01-01 is after the roadmap's end, 2025-04-27`). A content-sized page cannot hold several pieces, so `pdf.pageSize` or `pptx.pageSize` `content` with a split is an input error (`split needs a fixed page size, not pdf.pageSize "content".`). A piece with no items is a notice in `notices` (`--split piece 2025-05-15 to 2025-06-30 has no items; only the axis and lanes are drawn.`). The result carries `notices` as on `render_roadmap`. The optional `delivery` parameter controls file vs. inline delivery (see [Structured output](#structured-output) § export delivery). `nonWorking` has the same meaning and validation as on `render_roadmap` and changes only the picture formats (`svg`, `png`, `pdf`, `html`, `pptx`); `mermaid`, `xlsx` and `msproj` bytes are identical for `show` and `hide`, because the schedule does not depend on the view. `validate_roadmap` takes no `nonWorking`. The page options nest under the format they size, as in the config file's `pdf:` and `pptx:` blocks ([`paged-export.md`](./paged-export.md) D8): `pdf` takes `pageSize` (default `letter`; a preset, `content`, or `WxH` with a unit, as `--page-size`), `orientation` (default `auto`), `margin` and `pages` (`1`, the default, or `"auto"`, as `--pages`: `"auto"` splits a tall roadmap between swimlanes when its text would print below the floor, 6 pt by default; see [`rendering.md` § Paged Export](./rendering.md#paged-export)) and `minTextSize` (a number of points from 1 to 24, as `--min-text-size`: the size the smallest regular text, a 10 px label, may print at before the export splits; default 6; it needs `pages: "auto"`, and an explicit `pdf.minTextSize` with a PDF whose `pages` resolves to `1` is an input error, `pdf.minTextSize applies to pdf with pdf.pages "auto", and to pptx.`, while the config key `pdf.min-text-size` is a stored preference and simply unused then; a value outside 1 to 24 is rejected by the input schema, or, from the config file, by the parser); `pptx` takes `pageSize` (default `widescreen`; also `16:9`, `standard` or `4:3`, `16:10`, `google`, any `W:H` or decimal ratio at 7.5 in tall, `WxH` with a unit, or `content`, as `--page-size` for pptx; a PDF preset is an error), `margin` and `minTextSize` (the same grammar and range; default 8), and no orientation, since a slide's shape comes from its size, nor `pages`, since a pptx export always splits when one slide would print text below its floor (`minTextSize`, 8 pt by default). `margin` is a string in `--margin`'s grammar, 1 to 4 lengths in CSS order (`"0.5in"`, `"1in,0.5in"`, `"36pt"`, `"12mm"`), or a number of points for every side (the old `marginPt`); `pptx.margin` also takes the named margins `"blank"` (the default, 0.5 in), `"title-and-content"` and `"title-only"` ([`cli.md` § Lengths, page sizes and margins](./cli.md#lengths-page-sizes-and-margins)). PDF's default is `0.5in` (36 pt). Only the block matching `format` is read: a `pdf` block on a pptx export, or either block on a format that doesn't page, is ignored. Values go through the CLI's parsers, and a bad one is an input error naming the argument (`NL.MCP.INPUT`, `Invalid pdf.pageSize "bogus". Expected one of: letter (default), …`). Below the arguments, the [config file](#config-file) under the root supplies `theme`, `width` and the format's page block. The flat `pageSize`, `orientation` and `marginPt` arguments are gone; passing one is an input-schema error. `convert_roadmap` takes neither `now` nor `timezone`: its JSON does not depend on today's date. |
| `convert_roadmap` | `{ source?: string, path?: string, to: 'json' \| 'nowline' }` | `{ result: string }` (+ structured AST when `to: 'json'`) | Bidirectional text ↔ JSON AST, the same round-trip-stable conversion the CLI does (`nowline … -f json` / JSON → text). Lets an agent fetch the typed AST, manipulate structure programmatically, and re-emit canonical `.nowline`. |
| `get_capabilities` | `{}` | `{ themes, icons, locales, formats, untilFormats, fromFormats, splitFormats, templates, pageSizes: { pdf, pptx }, margins: { pdf, pptx }, pages: { pdf }, minTextSize: { pdf: { default }, pptx: { default }, range } }` | The whole option vocabulary in one call — the cheap way to prime a model before it writes `.nowline`: theme names (`light`, `dark`, `grayscale`), the `capacity-icon` vocabulary + reserved built-in icon names, available locales (`en`, `fr`), export formats, the formats `until` and `from` apply to (`untilFormats` and `fromFormats`, the same list: `svg`, `png`, `pdf`, `pptx`, `html`), the formats `split` applies to (`splitFormats`: `pdf`, `pptx`), `--init` template names (`minimal`, `teams`, `product`, `showcase`), the page sizes `pdf.pageSize` and `pptx.pageSize` take (the PDF presets, then `content` and `<W>x<H><unit>`; the slide names and ratios, then the free forms as patterns), the margins (the 1-to-4-length form, plus PowerPoint's named margins), the values `pdf.pages` takes (`[1, "auto"]`), and the text-size floor: `minTextSize: { pdf: { default: 6 }, pptx: { default: 8 }, range: [1, 24] }` (points). |
| `list_themes` / `list_icons` / `list_locales` / `list_formats` / `list_templates` | `{}` | the matching slice of the `get_capabilities` payload | Granular discovery tools — thin projections of `get_capabilities`, one vocabulary each. For harnesses that surface options individually (a `list_themes` slash-command) or agents that want just one slice without the full payload. Mirrors Mermaid's `listSupportedTypes` and D2's `list_themes` / `list_icons` shape. Same underlying data as `get_capabilities`; pick whichever fits the call. |
| `get_reference` | `{ format?: 'condensed' \| 'full' = condensed }` | `{ format, text }` | Callable DSL reference (condensed cheatsheet or full man page). Mirrors Mermaid's `getMermaidSyntaxGuide`. **Tools mirror** the `nowline://reference` resource because agents call tools but often skip resources. |
| `get_examples` | `{ name?: string }` | `{ names?, name?, source? }` | Example catalog (no `name`) or one example's source by name. Mirrors Mermaid's `get_examples`. Mirrors `nowline://examples`. |
| `get_schema` | `{}` | `{ directiveKeys, entityTypes, itemPropertyKeys, breakPropertyKeys, configKeywords, calendarDeclarationKeys }` | Structured key vocabulary for the DSL (`breakPropertyKeys` is `['after', 'before', 'duration']`, the only keys a `break` takes; `entityTypes` includes `break`; `configKeywords` includes `color`). Mirrors Mermaid's frontmatter-schema discovery pattern. |
| `share_roadmap` | `{ source?: string, path?: string }` | text: a markdown link `[Open "<title>" in Nowline](<shareUrl>)`; `structuredContent`: `{ shareUrl: string, markdown: string }` (`markdown` is the same link as the text) | Sole share surface. Validates first, then returns a client-side-encoded link (`#text=` / `#url=`, see [`specs/embed.md`](./embed.md) § Share on Nowline) opening the Free app's `/open` viewer (`free.nowline.io` unless `--share-origin` says otherwise) for view + export. No upload, account, or network call. The text content is the markdown link `[Open "<title>" in Nowline](<shareUrl>)`, where `<title>` is the roadmap's title (`"roadmap"` when the roadmap line has none), so an agent shows a link, not the bare URL. The title is put on one line and escaped (`\`, `[`, `]`, `"`, backtick, `*`, `_`, `<` and `&` get a backslash) and the URL's `(` and `)` are percent-encoded, so the text stays one link. Tool description and server `instructions` steer agents to prefer `render_roadmap` for in-chat presentation and call `share_roadmap` only when the user explicitly wants a portable link. |

**Why both forms.** `get_capabilities` is one round-trip for the full picture (ideal for priming and for token-frugal agents); the `list_*` family is granular for harnesses that expose each vocabulary as its own affordance and for agents that need a single slice. They never disagree — the `list_*` tools are projections of the same source enums `get_capabilities` returns.

### Path roots

The OSS tools take local paths, and every path must land inside an allowed root. (In [hosted mode](#hosted-mode) there are no paths and no roots; this section does not apply.) The server picks its roots in this order:

1. **`--root <dir>`** (or `allowedRoot` from an embedder of `createMcpServer`): the one root. The client is never asked. The [`.mcpb` bundle](#mcpb-bundle-packaging) relies on this to point the server at the folder picked in Claude Desktop.
2. **The client's MCP roots.** When the client has the `roots` capability, the server asks on the first tool call that needs a path, as the next table says. Every `file://` root is allowed; relative paths, the default `list_roadmaps` directory, and the default `export_roadmap` output resolve against the **first** root, so a client that lists the project first gets project-relative paths. Non-`file://` roots are ignored.
3. **`process.cwd()`**, when the client has no `roots` capability, lists no `file://` roots, or the question fails, is declined or takes longer than 5 seconds (2025).

How the question is asked depends on the protocol era of the request ([Transport](#transport)). A request is `2026-07-28` when its `_meta` carries `io.modelcontextprotocol/protocolVersion`; otherwise it is 2025. Roots are deprecated in `2026-07-28` (SEP-2577) but keep working through the deprecation window.

| Request | `--root` set | No `--root`, client has `roots` | No `--root`, no `roots` |
|---|---|---|---|
| 2025, stdio | the root | the server sends `roots/list`, caches the answer until `notifications/roots/list_changed` | cwd |
| `2026-07-28`, stdio | the root | the first tool call that needs a path returns `input_required` with an embedded `roots/list`; the client answers and retries; the answer is cached for the life of the process (one stdio process serves one client) | cwd |
| Either era, `--port` | the root | cwd: never asked | cwd |

On `2026-07-28` the server may not send a request of its own, and `notifications/roots/list_changed` is gone (SEP-2575), so nothing tells it that the roots changed: the first answer stands until the process ends. A retry with no usable answer (declined, malformed, no `file://` root) resolves to cwd and is cached, so a client cannot make the server ask in a loop. Whether to ask is decided by the request's own `roots` declaration, never an earlier one; once answered, the answer stands for the process whatever later requests declare, so paths don't flip between the project and cwd mid-session. When the deprecation window closes, `--root` is the replacement: a tool parameter would let the model widen its own sandbox, so none is added. `createMcpServer({ clientRoots: false })` turns the question off for an embedder; `--port` does so itself.

Client roots change where paths resolve, not how `export_roadmap` delivers binary formats: a client root never counts as the configured root folder that switches the smart `pdf`/`xlsx`/`pptx`/`png` default to writing a file ([Structured output](#structured-output) § export delivery). The stateless Streamable HTTP transport (`--port`) builds a server per request, so there is no connection to keep an answer on: it always uses `--root` or cwd, on both eras.

`nowline --mcp` follows the same order. Both entry points start the server through one `startMcpServer` (`@nowline/mcp/start`), which expands `--root`, marks it as the configured root, picks the transport from `--port`, and reports the `@nowline/mcp` package version, so `nowline --mcp --root <dir>` and `npx @nowline/mcp --root <dir>` deliver exports the same way.

**What the roots guard.** Every path is checked twice: as written (resolved against the primary root) and again with every symlink resolved, so a link inside a root cannot reach a file outside every root. A path that fails either check is `NL.MCP.OUT_OF_ROOT`. For a path that does not exist yet (`create_roadmap`, an `output`), the deepest existing ancestor is resolved, and a dangling link resolves to where it points, so a write cannot land outside a root either. On top of that:

- `read_roadmap`, `create_roadmap`, `update_roadmap`, `delete_roadmap`, and the `path` input of `validate_roadmap`, `render_roadmap`, `export_roadmap`, `share_roadmap` and `convert_roadmap` (`to: "json"`) accept only `.nowline` files; `convert_roadmap` with `to: "nowline"` reads only `.json`. Both the requested path and the file a link points at must have the extension. Anything else is `NL.MCP.INPUT`.
- A `render_roadmap` or `export_roadmap` `output` (and the default `delivery: "file"` name) must end in the extension of the format being written, compared case-insensitively: `svg` `.svg`, `png` `.png`, `pdf` `.pdf`, `html` `.html`, `mermaid` `.md`, `msproj` `.xml`, `xlsx` `.xlsx`, `pptx` `.pptx` (`NL.MCP.INPUT` otherwise, naming the expected extension). So `render_roadmap` cannot overwrite a `README.md` with SVG, and a `.md`, `.html` or `.xml` file in the root is only ever replaced by the format that owns the extension. The default name is `<roadmap id><ext>` in the first root and replaces an existing file of that name (a roadmap named `README` exported as mermaid replaces `README.md`). The real path behind a link is held to the same extension, so a link `x.svg` to `README.md` is refused.
- Includes are confined to the root the roadmap lies in, as the CLI's `--include-root` confines them ([`dsl.md`](./dsl.md) Include rules 14 and 15): an absolute include, or one that leaves the root before or after symlinks are resolved, is `NL.E0208` and is not read. Inline `source` sits in the primary root.
- A `logo:` asset must stay in the roadmap's own directory, symlinks resolved; one that leaves it is reported as a missing logo. The check and the read are separate steps, so a root that untrusted users can write to is not safe: a link swapped in during a render is not caught (see [`architecture.md`](./architecture.md#local-asset-resolution) on asset resolution).

The hosted server's Pro tools (`search_roadmaps`, and the cloud meaning of the file tools by `id`) are not part of this package; [Hosted server](#hosted-server-nowline) says where they sit. This doc covers the OSS surface: local mode, and hosted mode as this package runs it.

### Config file

`render_roadmap` and `export_roadmap` read the Nowline config file the CLI reads ([`paged-export.md`](./paged-export.md) D2, D8), looked up from the **primary root** ([Path roots](#path-roots)) as the CLI looks it up from its working directory: `<root>/.config/nowline/config.yaml`, then `<root>/.config/nowline.yaml`, then the user's (`$XDG_CONFIG_HOME/nowline/config.yaml` or `nowline.yaml`, `~/.config` by default; `%APPDATA%` on Windows). First found wins; nothing is merged and no directory is walked. With `--root` the root is that directory; without it, the client's first root, else the server's cwd. The file is read again on every call, so an edit applies to the next render or export without a restart.

- **Precedence:** tool arguments, then the file, then the defaults. An argument always wins, so `theme: "light"` on a call renders light whatever the file says.
- **Keys read:** `theme` and `width` (both tools), `from` and `until` (both tools, drawn formats only: they are not read for `xlsx`, `msproj` or `mermaid`, so a project can set them and still export those; a bare YAML date works), `split` (`export_roadmap` only, for pdf and pptx: it is not read for the other formats; a YAML list of dates or one comma-separated string), and the export format's page block (`export_roadmap` only): `pdf: page-size`, `orientation`, `margin`, `pages` and `min-text-size` under the `pdf` argument block, `pptx: page-size`, `margin` and `min-text-size` under the `pptx` block. A theme the file sets also seeds the MCP Apps preview, as a `theme` argument does. The font keys (`font-sans`, `font-mono`, `headless`, `use-system-fonts`) don't apply: the server always renders with the bundled headless fonts, so its output stays byte-stable across machines. `format`, `asset-root` and `locale` aren't read either. `validate_roadmap`, `convert_roadmap` and `share_roadmap` don't read the file.
- **Errors** are input errors (`NL.MCP.INPUT`) with the CLI's text, without its `nowline: ` lead: a `.nowlinerc` the old lookup would have read (walking up from the root, then `~/.nowlinerc`) is `<file> is no longer read. Move its settings to .config/nowline.yaml with kebab-case keys (nowline --print-config shows them all), then delete it.`, even when a new file also exists; a `.yml` at a searched name, a file that doesn't parse, and a removed or misplaced key (`<file>: renamed keys: pdfPageSize is now pdf: page-size. …`) are refused the same way. A value its parser rejects names the key and the file: `Invalid config pdf.margin "wide" in /repo/.config/nowline.yaml: …`.
- **[Hosted mode](#hosted-mode)** never reads a config file.

### Tool annotations

Every tool declares the standard MCP behavior hints ([spec](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) § annotations) so harnesses can reason about risk and idempotency. These are advisory hints, never a security boundary — the path-root sandbox in [Open core](#open-core-boundary) is the real guard.

Every tool also sets a human-readable `annotations.title` (Title Case, base-verb label — e.g. "Validate Roadmap", "View Roadmap Reference") and `openWorldHint: false` (the OSS server is a closed local world). See [Anthropic Software Directory Policy](https://support.claude.com/en/articles/13145358-anthropic-software-directory-policy) § 5.E.

| Tool | `title` | `readOnlyHint` | `idempotentHint` | `destructiveHint` | `openWorldHint` |
|------|---------|:--:|:--:|:--:|:--:|
| `validate_roadmap`, `read_roadmap`, `list_roadmaps`, `share_roadmap`, `convert_roadmap`, `get_capabilities`, `list_*`, `get_reference`, `get_examples`, `get_schema` | ✓ | ✓ | ✓ | — | ✗ |
| `render_roadmap`, `export_roadmap` | ✓ | — | ✓ | ✓² | ✗ |
| `create_roadmap` | ✓ | — | ✓ | ✓¹ | ✗ |
| `update_roadmap` | ✓ | — | ✓ | ✓ | ✗ |
| `delete_roadmap` | ✓ | — | — | ✓ | ✗ |

¹ `create_roadmap` is marked `destructiveHint` because it silently overwrites an existing file at the same path (same posture as the CLI). Whole-document writes are idempotent (same args → same end state), so `idempotentHint` is also true.

² `render_roadmap` and `export_roadmap` write a file when given an `output` (or `delivery: "file"`), replacing one that exists, so they are not read-only; the output extension must match the format (see [Path roots](#path-roots)).

### Structured output

Every tool declares an `outputSchema` and returns [structured content](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) (the typed object in the table above) alongside a human-readable text block. This is the point of the server: harnesses get a machine-checkable shape (e.g. `validate_roadmap` → `{ ok, diagnostics }` with stable `NL.E####` codes, optional `suggestion`, and optional layout `insights`) instead of re-parsing prose. `render_roadmap`/`export_roadmap` validate first and return the same `{ ok: false, diagnostics }` shape on error-severity input (never a raw kernel error string). On success, `render_roadmap`/`validate_roadmap` also return layout `insights` (informational reflow consequences, not errors). `render_roadmap`/`export_roadmap` additionally return the image or document as inline content: SVG/PNG for `render_roadmap`; text formats inline for `export_roadmap`.

**export delivery.** Binary `export_roadmap` formats support an explicit `delivery` parameter (`"file"` / `"inline"` / `"both"`):

- `"file"` — writes to `output` (if provided) or `<primary root>/<roadmap-id>.<ext>` ([Path roots](#path-roots)) and returns the path in `structuredContent`. No inline bytes.
- `"inline"` — returns bytes in the response: embedded MCP resource block for `pdf`/`xlsx`/`pptx`, image block for `png`. No file written.
- `"both"` — writes to disk and also attaches inline bytes.
- **smart default (no `delivery` specified):** `pdf`/`xlsx`/`pptx`/`png` write to disk when the server has a configured root folder (e.g. the Claude Desktop `.mcpb` bundle with an output folder set); otherwise return inline bytes. Text formats (`svg`/`html`/`mermaid`/`msproj`) always return inline so the host can surface them as downloadable artifacts. This follows the MCP "return a reference, not the bytes" convention — binary bytes bloat context and Claude Desktop silently drops inline binary documents anyway.

In [hosted mode](#hosted-mode) the only delivery is inline: `output` is not an argument and `delivery` accepts only `"inline"`, so every binary export comes back as a resource block or image whatever the format. The hint then points at `share_roadmap` for a link, and says nothing about folders or files.

When no file is written for a binary inline export, a context-aware hint in the response tells agents what to do next: when a root folder is configured, the hint directs agents to omit `delivery` (or use `"file"`) to save to the configured folder; when no root is configured, the hint points at `output:`/`delivery:"file"` and `share_roadmap`. Inline `png` carries no hint.

Text exports (`svg`/`html`/`mermaid`) are returned as typed `TextContent` (with `mimeType` set for client correctness). The server `instructions` and tool description steer Claude to present them as downloadable artifacts of the matching type (`.svg`/`.html`/`.mermaid`) rather than plain prose.

For why this shape (Claude Desktop drops binary blocks; artifacts are model-created), how other MCP servers deliver files, and per-client behavior (Cursor, VS Code, Claude Code, Goose, ChatGPT), see [`specs/mcp-export-references.md`](./mcp-export-references.md).

`read_roadmap`, `delete_roadmap`, `list_roadmaps`, and path/IO guard failures return `{ ok: false, error: { code, message } }` with `isError: true` and stable `NL.MCP.*` codes (e.g. `NL.MCP.NOT_FOUND`, `NL.MCP.OUT_OF_ROOT`, `NL.MCP.INPUT`) rather than raw JSON-RPC error strings — per [Anthropic Software Directory Policy](https://support.claude.com/en/articles/13145358-anthropic-software-directory-policy) § 5.A.

### Share links

The dedicated [`share_roadmap`](#shared-tool-contract) tool is the **sole** share surface — there is no `share` parameter on `render_roadmap` or `export_roadmap`. It validates the roadmap, then returns a `shareUrl` built from the OSS share-link grammar (`#text=` / `#url=`, see [`specs/embed.md`](./embed.md) § Share on Nowline) pointing at the Free app's `/open` viewer (`https://free.nowline.io/open` by default), where anyone with the link can view the roadmap and export to PDF/PNG/SVG. The tool's text content is that link as markdown, `[Open "<title>" in Nowline](<shareUrl>)`, and `structuredContent` carries `shareUrl` and the same string as `markdown`; the tool description tells agents to show the link, not the URL. Generation is client-side only (no upload, account, or network call) and stays inside the [Open core](#open-core-boundary).

The origin the links open is a server option, `--share-origin <https-origin>` (`shareOrigin` on `createMcpServer` and `startMcpServer`; the same flag on `nowline --mcp`). It is an origin only (scheme, host, optional port; no path, query or fragment: the server appends `/open`), `https` is required, and the default is `https://free.nowline.io`. A value that is not an https origin is refused at startup with `--share-origin must be an https origin ...`. Both link surfaces take it: the `share_roadmap` result and the Nowline link in the preview strip (`previewResultMeta`, [MCP Apps UI](#optional-mcp-apps-ui-variant)). The rule lives once, in `src/share-origin.ts`, and the standalone entry and the CLI both call it. Server `instructions` and the `share_roadmap` tool description steer agents to prefer `render_roadmap` for in-chat presentation and call `share_roadmap` only when the user explicitly wants a portable link.

## Resources

Three MCP resources prime models to emit valid `.nowline` without out-of-band documentation — the DSL is the product.

| URI | Content | Source |
|-----|---------|--------|
| `nowline://reference` | Full DSL reference (section-5 man page) | [`packages/cli/man/nowline.5`](../packages/cli/man/nowline.5) |
| `nowline://examples` | Canonical example roadmaps | [`examples/`](../examples/) — including `showcase.nowline` from m4.7 |
| `nowline://conversions` | Mapping guide from common Gantt / timeline formats into `.nowline` | hand-authored in [`plugins/nowline/skills/roadmap/references/conversions.md`](../plugins/nowline/skills/roadmap/references/conversions.md), shared with the [agent skill](./agent-skill.md#contents) (see [Conversion guidance](#conversion-guidance)) |

Harnesses that support MCP resources should expose all three by default. The reference resource is the grammar/man-page vocabulary; the examples resource is concrete syntax patterns to sample from; the conversions resource is the source-format → DSL mapping that powers the [`convert-to-nowline`](#prompts) prompt.

### Conversion guidance

Nowline already exports *to* Mermaid, XLSX, and MS Project XML; the inverse — importing *from* those and other planning tools — is deliberately **not** a set of native parsers (see [Non-goals](#non-goals)). Instead, `nowline://conversions` is a documented mapping cheatsheet that, paired with `nowline://reference`, gives an LLM everything it needs to do the conversion itself and then validate the result. The guide covers:

- **Mermaid `gantt`** — `section` → swimlane; task lines → `item` (`:id, after dep, 5d` → `after:dep` + derived duration); `done` / `active` / `crit` → status; the date axis → `roadmap start:`.
- **MS Project** (XML export, or a tasks CSV) — tasks → items; summary tasks → groups / swimlanes; finish-to-start predecessor links → `after:`; assigned resources → `person` / `team` + owner; zero-duration tasks → `milestone`.
- **Excel / XLSX Gantt tables** — column mapping (`Task`, `Start`, `End` or `Duration`, `Dependencies`, `Owner`, `% Complete`) → item fields; a grouping column → swimlane / group; `% Complete` → progress / status.
- **Google Sheets timeline view** — the Timeline view's Card title / Start / Duration / Dependencies / Resource columns map directly to the same item fields as the Excel path.
- **Generic CSV exports** (Asana, Jira, Smartsheet, Monday timelines) — the same task-table mapping, with a documented fallback for unknown columns.
- **General rules** — always emit `roadmap start:`; prefer `size` + `effort` when durations are derived rather than explicit; preserve dependency ids verbatim; map assignees to `person` / `team`; and surface anything ambiguous as a `#` comment in the output rather than guessing silently.

## Prompts

MCP prompts are reusable, server-authored workflow templates a harness can surface as slash-commands (the PlantUML and UML-MCP precedent). All three compose the [resources](#resources) and [tools](#shared-tool-contract) above; none require the network.

| Prompt | Args | What it does |
|--------|------|--------------|
| `create-roadmap` | `{ description: string }` | Turns a natural-language description into a valid `.nowline` file. Primes the model with `nowline://reference` + `nowline://examples`, then expects a `validate_roadmap` call to confirm before writing. |
| `fix-diagnostics` | `{ source: string, diagnostics?: Diagnostic[] }` | The validate → fix → re-validate loop. Feeds the model the source plus the `NL.E####`-coded diagnostics (and their suggestions) and asks for a corrected document. Mirrors PlantUML's `plantuml_error_handling` auto-fix prompt. |
| `convert-to-nowline` | `{ source: string, from?: 'mermaid-gantt' \| 'ms-project' \| 'xlsx' \| 'gsheets-timeline' \| 'csv' \| 'auto' = auto }` | Converts another Gantt / timeline format into `.nowline`. Primes the model with `nowline://conversions` (the mapping for the given `from`) + `nowline://reference`, emits the `.nowline`, then expects a `validate_roadmap` pass. `auto` lets the model detect the source shape. This is the LLM-mediated importer — no native parser ships. |

Each prompt embeds its resources **in full**, as `resource` messages whose `text` is exactly what `resources/read` returns for that URI (both paths share `src/resource-content.ts`); a client shows the model the message as-is and does not resolve the URI. `nowline://reference` is embedded as the full `nowline.5` man page, not the condensed cheatsheet the `get_reference` tool returns by default: the man page is the only copy that lists the `NL.E####` rules `fix-diagnostics` tells the model to consult, and the cheatsheet defers to the full reference for includes, styles and labels, which a one-shot prompt cannot fetch. The cost is roughly 21k tokens of reference per prompt invocation. `nowline://examples` (several entries on `resources/read`) is embedded as one message with the entries joined by a blank line.

The point of `convert-to-nowline` is leverage: rather than maintaining brittle importers for every planning tool's export format, the server hands the model a precise mapping and a validator, and the model does the transcription. New source formats are added by extending `nowline://conversions`, not by writing code.

The same workflows ship as an Agent Skill, `roadmap`, which a host loads on its own when a request matches instead of waiting for the user to pick a prompt: [`specs/agent-skill.md`](./agent-skill.md), served as described under [Skills](#skills).

## Skills

The server serves the `roadmap` Agent Skill through the MCP [Skills extension](https://modelcontextprotocol.io/extensions/skills/overview) (`io.modelcontextprotocol/skills`, SEP-2640), so a host that loads skills from MCP servers (Claude Code v2.1.331+, in public beta) gets the workflow from the server it already connected. The skill's design, name and contents are in [`specs/agent-skill.md`](./agent-skill.md); this section is what the server does with it.

- **Source and catalog.** The skill is the plugin's folder, [`plugins/nowline/skills/roadmap/`](../plugins/nowline/skills/roadmap/). The prebuild step (`packages/mcp/scripts/bundle-resources.mjs`) reads every file in it into `src/generated/skills.ts`, so the npm package and the `.mcpb` serve it without the repo. `src/skills.ts` builds the catalog from those bytes once, when the module loads (`SkillsExtension.load(memorySkillFiles(...), { strict: true })`, so a skill the SDK would warn about fails the first test run), and `createMcpServer` attaches that one catalog to each server it builds, before the transport connects. The SDK computes each file's size and SHA-256 digest from the bytes it serves, so the manifest cannot disagree with the content.
- **Surface.** The extension is declared in `server/discover` on protocol `2026-07-28` and in the `initialize` result on 2025. `skills/list` and `skills/get` return the one entry, and `resources/read` returns each file: `skill://roadmap/SKILL.md` and `skill://roadmap/references/conversions.md`. List, get and file results carry `cacheScope: "public"` and `ttlMs: 86400000` on `2026-07-28`: the content changes only with the package version. Claude Code binds its "Allow this version" approval to the manifest, so any byte change in the skill asks again in manual permission modes; edit the skill deliberately.
- **`--no-skills`.** `npx @nowline/mcp --no-skills` and `nowline --mcp --no-skills` (and `skills: false` on `createMcpServer` and `startMcpServer`) leave the extension off: no capability, no `skills/*` methods, no `skill://` files. The plugin's two MCP manifests pass it, so a plugin user gets the plugin's copy of the skill once. `nowline --mcp-install` and hand-written configs don't pass it, since those users have no plugin skill. Older servers ignore an unknown flag, so the plugin config works across versions.
- **Claude Desktop `.mcpb`.** Serves the skill. Claude Desktop doesn't load MCP skills from Desktop extensions today, so it is harmless.
- **Tests.** The smoke suite reads every file through the SDK's `SkillsClient` (size and digest checked) on both protocol eras and compares the bytes with the plugin folder; `skills: false` and the `--no-skills` flag on both entry points are tested; `mcp-metadata.test.ts` asserts both plugin manifests pass the flag; `make mcp-inspector-smoke` runs the Inspector CLI's `skills/list --verify` on both eras. `make mcp-claude-e2e` can't cover this: Claude Code doesn't load skills from MCP servers under `claude -p`.

## Transport

- **stdio (primary)** — the harness spawns `npx @nowline/mcp` (or `nowline --mcp`) and communicates over stdin/stdout. This is the default for every MCP CLI harness. The server goes through the SDK's `serveStdio`, which picks the protocol era from the connection's first message and serves it for the life of the connection: an `initialize` request opens a 2025 session, and a request carrying the `io.modelcontextprotocol/*` `_meta` envelope (or a `server/discover` probe followed by one) opens a `2026-07-28` session. Both eras are served (`legacy: 'serve'`, the SDK default). `startMcpServer` resolves when the client closes stdin; errors go to stderr, since stdout is the protocol.
- **Streamable HTTP (optional, local)** — `nowline --mcp --port <n>` or `@nowline/mcp --port <n>` binds a localhost listener speaking the current MCP **Streamable HTTP** transport for harnesses that prefer HTTP over stdio. Not the default; no TLS; localhost only. It binds `127.0.0.1`, and because a web page can reach that socket by DNS rebinding, every request must carry a `Host` of `localhost`, `127.0.0.1`, or `[::1]` with the listening port; an `Origin`, when present, must be `http://` on one of those names and the same port. Anything else gets `403` before the MCP layer sees it. Non-browser clients send no `Origin`; a browser page served from another port (another local dev server, a web-based inspector) is refused. The deprecated standalone SSE transport is **not** offered — Streamable HTTP supersedes it.

  The handler is the SDK's `createMcpHandler` behind `toNodeHandler`, with the guard in front. It serves both eras: a `2026-07-28` request (it carries the `_meta` envelope) takes the SDK's modern path, which rejects it with a 4xx unless the `MCP-Protocol-Version` and `Mcp-Method` headers (and `Mcp-Name`, where the method has one) agree with the body. Every other request is 2025 and is served statelessly (`legacy: 'stateless'`, the SDK default): a fresh server per request, no `initialize` needed, `GET` and `DELETE` answered `405`. `'reject'` would turn every 2025 HTTP client away, the MCP Inspector CLI included, for nothing. One handler serves the process; on SIGINT or SIGTERM `startMcpServer` closes it before the listener, because a `2026-07-28` client can hold a `subscriptions/listen` stream open indefinitely and the listener would otherwise never stop. `createMcpHttpHandler` (`@nowline/mcp/http`) returns the request handler with a `close()` for the same reason.

No remote transport, no OAuth, no network calls to Lolay infrastructure. The server runs as the user with the user's file permissions.

### Hosted mode

`nowline --mcp --no-local-files` and `npx @nowline/mcp --no-local-files` (`localFiles: false` on `createMcpServer` and `startMcpServer`) run the server with no access to the local filesystem. It is the mode a hosted deployment runs, so that the tools anyone may call can be served from a machine with no user files on it. It changes what the server offers, not how a tool computes:

- **No file tools.** `read_roadmap`, `create_roadmap`, `update_roadmap`, `delete_roadmap` and `list_roadmaps` are not registered, so `tools/list` carries the other 14.
- **No file arguments.** `validate_roadmap`, `render_roadmap`, `export_roadmap`, `convert_roadmap` and `share_roadmap` lose `path`; `render_roadmap` and `export_roadmap` lose `output`; `export_roadmap`'s `delivery` accepts only `"inline"`. The input schemas are strict, so a call that still passes one is an input error rather than silently ignored.
- **Inline delivery.** Every binary export comes back in the response ([Structured output](#structured-output) § export delivery). `rootConfigured` is never true.
- **No roots.** The server never asks the client for roots, and `--root` has no effect on what tools may read.
- **No real paths.** Paths in diagnostics and in the AST's `uri` are under a made-up root (`/nowline`), so the server's own working directory is never reported.
- **No config file.** No [config file](#config-file) is read, from the working directory or the user directory, and a `.nowlinerc` is not looked for: tool arguments, then the defaults.
- **No file reads from source.** An `include` is refused (`NL.E0209`) and a `logo:` file is not read, because inline `source` would otherwise resolve them against the server's working directory.
- **No skill.** The `roadmap` Agent Skill is not served ([Skills](#skills)): it teaches the file tools and `delivery: "file"`, which this mode removes. `--no-local-files` implies `--no-skills`.
- **`instructions`.** The server `instructions` text carries no file-delivery guidance: no auto-save, no configured folder, no `output`.
- **Share origin.** A hosted deployment passes `--share-origin <its own https origin>` so its share links, and the preview strip's Nowline link, open its own Free app instead of production's. It is independent of `--no-local-files`: a local server may pass it too ([Share links](#share-links)).

Everything else is unchanged: the same results and structured errors, resources, prompts, and the MCP Apps preview (`ui://nowline/preview-v2`). The Streamable HTTP guard in [Transport](#transport) is unchanged too: a hosted deployment starts the server with `--port` on loopback and puts its own front door (limits, logging, sign-in) in front, so `Host` and `Origin` are rewritten there, not relaxed here. Hosted mode adds no network, auth or cloud code to this package; the front door is not part of it ([Open core](#open-core-boundary)).

## Optional MCP Apps UI variant

When the harness supports the MCP Apps interactive-UI protocol (SEP-1865), `render_roadmap` auto-renders an in-chat preview on hosts that advertise the `io.modelcontextprotocol/ui` extension. The wiring follows the official four-piece model:

1. **`_meta.ui.resourceUri`** on the `render_roadmap` tool (plus the legacy `openai/outputTemplate` alias for older ChatGPT surfaces) points at a pre-declared UI resource.
2. **`ui://nowline/preview-v2`** — a versioned `ui://` resource registered at server startup, served with MIME type `text/html;profile=mcp-app`. The HTML is static (bundle only); bump the URI suffix when the bundle changes so hosts invalidate their aggressive UI-resource cache.
3. **`ontoolinput` + `ontoolresult` handshake** — per-call data (`source`, `theme`, `now`, `width`, `locale`, `nonWorking`) reaches the widget two ways. `App.ontoolinput` paints immediately from the LLM's `render_roadmap` arguments (fast path, before the server finishes rendering); `App.ontoolresult` reconciles from the authoritative lean `{ kind: 'nowline.preview', … }` JSON block in the tool result (also covers `path:`-only calls and hosts that never deliver tool-input). Both feed one idempotent `mountLivePreview` mount. When `theme` is omitted (the default **`auto`**), the widget resolves the diagram palette from the harness's `getHostContext().theme` (`light` / `dark`), re-rendering on `onhostcontextchanged`; if the host reports no theme, `auto` falls back to the iframe's `prefers-color-scheme`.
4. **Lean result on apps hosts** — when a UI-capable client is detected, `render_roadmap` omits the inline SVG/PNG artifact from the result content (keeping results under the host's ~150K inline cap). Non-apps hosts still receive the full SVG/PNG inline; degradation is automatic. Detection reads the capabilities of the request being served: on `2026-07-28` that is the `io.modelcontextprotocol/clientCapabilities` entry in the request's `_meta` (each request declares its own, and nothing is inferred from an earlier one), on 2025 the value from `initialize`. The SDK does not backfill `getClientCapabilities()` on a `2026-07-28` stdio connection, so reading the connection instead would treat every Apps host as a plain one. `render_roadmap`'s explicit `preview` argument wins over detection.

The widget stack:

- [`@nowline/preview`](./architecture.md#surfaces) — `mountLivePreview(rootEl, opts)` Layer 2 controller (owns the `renderSource → applyRenderResult` loop)
  - Which in turn uses [`@nowline/browser`](./architecture.md#surfaces) — `renderSource(source, options)` and [`@nowline/preview-shell`](./architecture.md#surfaces) — `mountPreview(rootEl, options)` viewport chrome

This path requires these packages and is **optional** — basic stdio operation does not depend on `@nowline/browser`, `@nowline/preview-shell`, or `@nowline/preview`.

The convention used by the in-chat preview is encoded in `@nowline/preview-shell`'s `applyRenderResult` helper: **a successful render shows the diagram; warnings do not trigger the diagnostics overlay; only errors dim the canvas**. This is intrinsic to `mountLivePreview`'s default apply policy and is also hardened in `mountPreview`'s `setDiagnostics` implementation, so the veil cannot reappear from stale hand-rolled call sequences.

**The strip.** One row under the diagram (`packages/mcp/src/ui/strip.ts`), top border, small muted text, three slots: **start** (empty for now; Download goes here), **center** ("⌄ Expand"), **end** (the Nowline mark and "Nowline ↗"). It fits at 360 px. The strip draws the **actions the tool result lists** (`actions` under `_meta["nowline/preview"]` of the result, built by `previewResultMeta` in `packages/mcp/src/preview-actions.ts`; in `_meta`, not the content, because the share link holds the whole source and would cost the model context on every render; a result without it offers nothing) and assumes no caller and no tier: a later result for a signed-in caller can list one more action (a Save) and the view draws it unchanged. Each action carries an `id`, a `slot`, a `label` and a `kind`; the view knows two kinds and drops any other (and any malformed entry, and a `link` whose `href` isn't `http(s)`, since the result is data):

| kind | a press does | shown |
|------|--------------|-------|
| `link` | opens `href` through the host (`ui/open-link`; the iframe's sandbox has no popups) | always |
| `display-mode` | sends `ui/request-display-mode` with `mode` | only while the host's `availableDisplayModes` offers `mode` and the view isn't already in it |

Today every caller's result lists **Expand** (`display-mode`, `fullscreen`) and **Nowline** (`link`): the share link for the current source at the server's [share origin](#share-links) (`@nowline/share-link`, the Free app; `https://free.nowline.io` by default). The strip's height is part of the iframe height (see [Sizing](#sizing-in-size-to-content-hosts)): the diagram's area plus the strip, with the strip inside the space a pane or fullscreen fills. The view declares `availableDisplayModes: ['inline', 'fullscreen']` in its `ui/initialize` app capabilities (where the protocol puts the app's own list; the host's list is in its context).

The in-chat preview mounts with `exportControls: 'hide'` — the toolbar is view-only (zoom, pan, fit, theme, non-working days, now-line, from, until, show-links). The More menu's **From** and **Until** rows ([`render-from.md`](./render-from.md) D10) show the tool's `from` and `until` (argument, else the config file's) as their baseline, an unset bound reading **Start** or **End**, and choosing a date, or **Clear**, re-renders the app at once; the override lives in the app (the model's next `render_roadmap` call is unaffected, and a new call with a different window remounts the widget on its own). A window the layout refuses (From after Until, From past the roadmap's end, Until before its start) keeps the last good render, dimmed under the error, and marks the row. A `nonWorking` argument seeds the toolbar's non-working menu as its baseline; the menu's **File** entry means "no override", so the roadmap's own key applies. There is no download/export button in the widget. Clipboard and in-iframe download are unreliable in the MCP Apps sandbox; artifacts come from the `export_roadmap` tool and openable links from the `share_roadmap` tool. Server `instructions` and the `render_roadmap` tool description tell agents the same.

### Sizing in size-to-content hosts

Web hosts (Claude Desktop) load the widget into an **opaque-origin** `sandbox="allow-scripts"` iframe and size that iframe from the widget's `ui/notifications/size-changed` notification. The shell is a fill-the-container layout (`html` / `body` / `#nl-preview-root` are all `height:100%`), so it has **no intrinsic content height**. The `@modelcontextprotocol/ext-apps` SDK's **default `autoResize` measures `documentElement` at `max-content`**, where that `height:100%` chain collapses to **0** — the host then shrinks the iframe to nothing: a **blank preview with no console error**.

The MCP App entry (`packages/mcp/src/ui/entry.ts`) therefore constructs `App` with **`autoResize: false`** and reports a height itself, by the policy in `packages/mcp/src/ui/sizing.ts`:

- **Inline (the chat): the diagram, floored and capped.** It mounts at `fitWidth` and measures the rendered SVG's `viewBox`, so the diagram's area is `naturalHeight × (width / naturalWidth)`: the diagram shown at full width, with no padding. The strip (32 px) is added under it. It never goes below the **menu floor** (`MIN_HEIGHT_PX`, 240 px) and never above the host's limit (`containerDimensions.maxHeight`, default 640 px). The floor exists because a one-lane roadmap asks for about 100 px, which clips the open More menu: measured with the menu open, its panel is 176 px tall and its deepest option list (Non-working days, Show links) reaches 236 px. The From / Until date pickers scroll inside the frame (`placeFlyout`), so they don't set the floor. A short roadmap above the floor sits at the top of the frame with plain background below it.
- **Side pane and fullscreen: fill the space.** When the host gives a fixed `containerDimensions.height` (a side pane), or the host context's `displayMode` is `fullscreen`, the view reports that height (in fullscreen with no dimensions, the iframe's own viewport height) instead of the diagram's. `onhostcontextchanged` re-runs the policy, so a pane opening or closing, or a switch to or from fullscreen, resizes at once.

A `ResizeObserver` + `MutationObserver` re-report on width changes and re-renders; because the measurement is `viewBox`-based (not the live zoom scale), **user zoom never resizes the iframe**. A tall roadmap is capped and scrolls internally. VS Code and embed are unaffected: they own the panel height and never mount this entry.

### Debugging the in-chat preview (Claude Desktop)

Claude Desktop's logs do **not** capture anything inside the widget iframe — iframe `console.*`, uncaught errors, and CSP violations are invisible there. The server log (`~/Library/Logs/Claude/mcp-server-nowline.log`) confirms the tool call and the lean result; the renderer log (`~/Library/Logs/Claude/claude.ai-web.log`) shows host-side approval/CSP noise but **not** the iframe's own errors. A blank widget is therefore almost always a **silent** sandbox failure — sizing (above), CSP, or an opaque-origin API throw — not something you can grep a log for.

Two ways to get ground truth without Claude:

- **MCP Inspector** — `npx @modelcontextprotocol/inspector npx @nowline/mcp`. Its **Apps** tab loads `ui://nowline/preview-v2` in a sandboxed iframe and exposes that iframe's console + CSP violations directly. Use it to eyeball rendering and read the real error behind a blank widget.
- **`make mcp-app-e2e`** — the automated equivalent. A headless-Chromium Playwright leg (`packages/integration-tests/test/mcp-app-preview.e2e.test.ts`) reproduces the opaque-origin `sandbox="allow-scripts"` iframe **under a strict CSP** and drives the official `AppBridge` + `PostMessageTransport` handshake (`ui/initialize → initialized → tool-input → tool-result → size-changed`). It asserts the widget reports a **non-zero** height and actually paints, holds the menu floor for a short roadmap (the open More menu fits), and fills the host's height in fullscreen and in a fixed-height pane, re-running when the host context changes. This leg caught the `autoResize` height-0 collapse and guards against its return. It runs in the dedicated **`mcp-harness` CI job** (not `make ci` / the multi-OS matrix) because it needs a browser.

**Keyboard focus.** Claude shows "Typing goes to <server>, not Claude" once a view in its iframe holds focus, and a press on a toolbar button or a strip action is enough: the button takes focus and the frame takes the keyboard from the composer. `packages/mcp/src/ui/focus.ts` gives it back after a **pointer** press (not after Tab): once the click's handlers have run, it blurs the active element unless that is a place to type (text input, textarea, select, contenteditable); and when the press was on a control (a toolbar button, a menu row, a strip action) it also calls `window.parent.focus()`, one of the few calls an opaque-origin iframe may make on its parent, so the frame no longer holds the keyboard. A press on the diagram leaves the frame's focus alone, so the diagram's keyboard shortcuts (`0` to `3`, space to pan) keep working after it. The shell has no text field today (From and Until are buttons and a calendar), so the exemption is for one a later change adds. The e2e leg asserts `document.activeElement` is `body` after a press and that a text field keeps focus. What it cannot show is whether Claude's composer takes the keyboard back: that is the host's to do, and only a try in Claude confirms it. If the notice persists after this, the host alone can return focus to its composer, and nothing in the view can do more.

### Testing the MCP server

Three harness legs exercise the OSS MCP server beyond the in-process Vitest suite (`packages/mcp/test/mcp.smoke.test.ts`, which runs every case once per protocol era through `serveStdio`, the `2026-07-28` client pinning the revision so a silent fallback to 2025 fails it). None are part of `make ci` / `make test` locally; the deterministic legs run in CI's **`mcp-harness`** job (ubuntu, headless Chromium for the UI leg).

| Leg | Make target | What it proves | CI |
|-----|-------------|----------------|-----|
| **AppBridge UI e2e** | `make mcp-app-e2e` | Preview widget paints and sizes under strict CSP via official `AppBridge` (not hand-rolled JSON-RPC) | `mcp-harness` job |
| **Inspector CLI smoke** | `make mcp-inspector-smoke` | Cross-process stdio, once per protocol era (`--protocol-era legacy` and `modern`, which pins `2026-07-28`): `tools/list`, `validate_roadmap`, `render_roadmap` (preview payload, then `preview:false` SVG) via `@modelcontextprotocol/inspector --cli` | `mcp-harness` job |
| **Real-Claude headless** | `make mcp-claude-e2e` | `claude -p --bare --strict-mcp-config` invokes at least one `mcp__nowline__*` tool | Gated workflow only (see below) |

**Shared cross-process client:** `packages/mcp/scripts/inspector-cli.mjs` wraps MCP Inspector CLI. It backs `make mcp-inspector-smoke` and the PNG/PDF export checks in `packages/mcp/scripts/verify-mcpb-staging.mjs` (run during `make pack-mcpb`). The AppBridge leg uses a stub MCP client (required for `AppBridge.connect()` to attach the transport) and passes `hostContext` via constructor options before the widget loads.

**Real-Claude leg gating:** `make mcp-claude-e2e` no-ops with exit 0 when `ANTHROPIC_API_KEY` is unset. In GitHub Actions, run [`.github/workflows/mcp-claude.yml`](../.github/workflows/mcp-claude.yml) via `workflow_dispatch`; it reads `ANTHROPIC_API_KEY` from the `claude-mcp` environment (or repo secret). Set locally or in CI:

```bash
gh secret set ANTHROPIC_API_KEY --repo lolay/nowline --env claude-mcp
```

## Harness coverage (OSS tier only)

The OSS local server ships wherever a harness can run a **local** stdio server with filesystem access. Web-only harnesses (ChatGPT web, Gemini app/Spark, MS Copilot) have no local runtime and are out of scope for this table.

The hosted connector (Nowline, `https://mcp.nowline.io/mcp`) is the route for hosts that run no local process: Claude on the web and on mobile, and cloud Claude Code sessions, add it as a custom connector with no account and get the source-in, result-out tools and the in-chat preview. It is not in the table below because it has no install form, and it serves no local files; a harness that can run a local server still uses Nowline Local for those.

| Harness | OSS install form | Config / marketplace | CI (m4.9) |
|---------|------------------|----------------------|-----------|
| Grok Build (desktop app) | MCP CLI (stdio) | Cursor Marketplace → `io.nowline/nowline` (registry-sourced) or manual `.cursor/mcp.json` | Registry automated |
| VS Code | MCP CLI (stdio) | VS Code MCP gallery → `io.nowline/nowline` (registry-sourced) or manual MCP config | Registry automated |
| Claude Code | MCP CLI (stdio) via plugin | `/plugin install nowline --marketplace lolay/nowline` ([plugin bundle](#plugin-bundle)), or `nowline --mcp-install claude-code`, `claude mcp add`, `.mcp.json` | Version synced at release cut |
| Claude Desktop | MCP Desktop (`.mcpb`) | GitHub Release `nowline.mcpb`, installed by hand (the Extensions directory takes no `.mcpb` submissions) | `.mcpb` built in CI and attached to the release |
| Gemini CLI | MCP CLI (stdio) + extension bundle | Gemini CLI extension channel (`name: nowline`) | Gallery crawler; version synced at release cut |
| GitHub Copilot CLI | MCP CLI (stdio) via plugin | `copilot plugin marketplace add lolay/nowline`, then `copilot plugin install nowline@nowline` ([plugin bundle](#plugin-bundle)), or `nowline --mcp-install copilot` | Version synced at release cut |
| Codex CLI | MCP CLI (manual) | `nowline --mcp-install codex` or a `~/.codex/config.toml` entry. The [plugin bundle](#plugin-bundle) installs, but Codex starts plugin servers in the plugin cache, not the project, and sends no MCP roots to correct it (checked on Codex 0.164.0) | npm only |
| Antigravity, Muse Code, OpenCode, Windsurf, Zed, Amp, Goose | MCP CLI (stdio) | `nowline --mcp-install <client>` or the harness's own config ([`specs/cli.md`](./cli.md) § `--mcp-install`) | n/a (user config) |
| ChatGPT / Gemini app / MS Copilot | — | not supported (no local stdio) | — |

Marketplace distribution status and the release pipeline: [`specs/milestones.md`](./milestones.md) § m4.9, [`specs/releasing.md`](./releasing.md) § MCP publishing artifacts, [`ops/mcp-marketplace.md`](../ops/mcp-marketplace.md).

Marketplace-first: where a harness has an official marketplace, publish there and **only** there — no community directories (`cursor.directory`). Unlike a `.vsix` Marketplace item, an MCP server has no public per-server *record* page to link to (Grok Build and VS Code surface MCP servers through an in-editor, registry-backed gallery only). Official-client install deep links — `Add to Cursor` (`cursor://anysphere.cursor-deeplink/mcp/install`) and `Install in VS Code` (`vscode:mcp/install`) — **are** therefore permitted on Nowline-owned surfaces (e.g. the `nowline.io/install/mcp` page) as a one-click shortcut to the same registry/`npx @nowline/mcp` config. Manual config is the fallback where neither a marketplace listing nor a deep link applies.

### Open questions

1. **Which file does the Grok Build CLI read for MCP servers under `.grok`?** The desktop app reads `.cursor/mcp.json`, which `nowline --mcp-install cursor` writes. Whether the CLI reads that file too, or its own file under `.grok` at user and project scope, is not checked yet.
2. **Should `nowline --mcp-install grok` exist?** There is no `grok` client id today, and `cursor` writes only the desktop app's `.cursor/mcp.json`. A new target is a code change, so it waits on question 1 and a decision.

### Plugin bundle

[`plugins/nowline/`](../plugins/nowline/) packages the OSS server as an agent plugin, listed by the repo-root marketplace [`.claude-plugin/marketplace.json`](../.claude-plugin/marketplace.json) (marketplace `nowline`, plugin `nowline`, so the plugin id is `nowline@nowline`). The marketplace is the repo itself: there is no submission step and no registry. Users add `lolay/nowline` as a marketplace in their harness and install from it.

The plugin carries the server in two formats so one directory loads in every harness that reads plugins:

| Files | Format | Read by |
|-------|--------|---------|
| `.claude-plugin/plugin.json` + `.mcp.json` | Claude Code plugin | Claude Code; Copilot CLI and Codex as a legacy fallback |
| `plugin.json` + `mcp.json` | [Agent Plugins 1.0.0](https://agent-plugins.org) | Codex and Grok Build natively; Copilot CLI prefers it when present |

Both launch `npx -y @nowline/mcp@latest --no-skills`, like `gemini-extension.json` but for the flag, so the server tracks npm without a manifest change. `--no-skills` keeps the server from serving the `roadmap` skill the plugin already ships ([Skills](#skills)). The two manifests' `version` is the `@nowline/mcp` version, synced at the release cut by [`scripts/sync-mcp-metadata.mjs`](../scripts/sync-mcp-metadata.mjs); a changed `version` is what tells an installed plugin there is an update. [`packages/integration-tests/test/mcp-metadata.test.ts`](../packages/integration-tests/test/mcp-metadata.test.ts) keeps the versions in lock-step and the two formats from drifting apart.

Where each harness starts the server matters, because the OSS server resolves file paths against its working directory ([Shared tool contract](#shared-tool-contract)). Claude Code starts plugin stdio servers in the project directory, which is what the server expects, so the plugin needs no `--root` on either protocol era. The server also honors the client's MCP roots ([Path roots](#path-roots)), which covers a harness that starts it elsewhere but tells it where the project is: pushed `roots/list` on 2025, multi round-trip on `2026-07-28` (roots there are deprecated, so this is a bridge, not the long-term answer). Codex does neither: it starts plugin servers in the plugin's install cache (`~/.codex/plugins/cache/nowline/nowline/<version>`), and as of Codex 0.164.0 its `initialize` advertises no `roots` capability and it answers `roots/list` with an empty list, so in Codex `read_roadmap`/`list_roadmaps`/`create_roadmap` see the cache rather than the project. Codex's `2026-07-28` support is reported opt-in from 0.147.0 (third-party sources only; not verified here); whether it answers roots by multi round-trip is unverified, and the plugin is unchanged either way. Codex users should register the server with `nowline --mcp-install codex` instead: a `config.toml` server with no `cwd` starts in the directory Codex runs in. Copilot CLI's working directory for a plugin server is not documented and couldn't be checked here (no `copilot` binary on the runner), so it is unverified. Neither manifest carries `--root`: a plugin manifest can't name the user's project in any harness-neutral way (there is no shared variable for it), so a fixed `--root` would pin every user to one path. A plugin manifest can't set a platform-specific command, so on native Windows, where a harness can't spawn `npx` without `cmd /c`, `nowline --mcp-install` is the fallback.

The OSS plugin is not submitted to Anthropic's plugin directory; the repo marketplace is its only listing. The repo marketplace lists OSS plugins only. The hosted Nowline server, and any other hosted Nowline service (such as the free viewer at `free.nowline.io`, which consumes the OSS packages but isn't part of OSS), publishes from the proprietary side: Anthropic's directory or a proprietary marketplace, never this one. A plugin for the hosted server takes the id `nowline-cloud`, which also keeps it installable next to the OSS plugin: two plugins with the same name can't be installed side by side, because each one's MCP servers and skills are namespaced by its name.

Distribution detail (release pipeline, naming ids, `.mcpb` build): [`specs/cli-distribution.md`](./cli-distribution.md) § MCP server distribution and [`specs/releasing.md`](./releasing.md) § MCP publishing artifacts.

### `.mcpb` bundle packaging

Claude Desktop installs the OSS server as a one-click `.mcpb` bundle (`make pack-mcpb` → `dist-mcpb/nowline.mcpb`). The bundle is **not** a deployed pnpm workspace tree — that approach (`pnpm deploy --prod --legacy`) produced ~608 MiB / 55k files because every `@nowline/*` package nested its own full `node_modules`, including devDependencies such as `typescript` duplicated dozens of times.

**Decision: hybrid esbuild bundle.** `packages/mcp/scripts/bundle-server.mjs` bundles the compiled server into a single `dist/index.js` (~7 MiB) via esbuild (`platform: node`, `format: esm`). Everything reachable from the server entry is inlined and tree-shaken: all `@nowline/*` workspace code, Langium, ExcelJS, the MCP SDK, Zod, and the in-chat preview UI bundle. This matches how the rest of the estate ships runtime code (embed → single esbuild bundle; CLI → `bun compile` binary; npm → `dist/` only, no `node_modules`).

**External allowlist** — the only packages kept in `staging/node_modules` (installed via a minimal `package.json` + `npm install --omit=dev`):

| Package | Why external |
|---------|--------------|
| `@resvg/resvg-wasm` | Ships `index_bg.wasm` on disk; loaded via `createRequire(import.meta.url).resolve(...)` in `packages/export-png` and `packages/mcp/src/server.ts`. |
| `pdfkit` | Reads AFM font-metric files from `js/data/` at runtime; bundling breaks path resolution. |
| `langium` (+ vscode-jsonrpc / chevrotain transitives) | Langium's Node entry uses dynamic `require()` that esbuild cannot fold into an ESM bundle; kept external so the bundled server still starts. `@nowline/core` remains inlined — only the langium runtime is external. |

**Not external:** DejaVu fallback fonts — embedded as base64 in `@nowline/export-core/generated/bundled-fonts.js` at build time; no on-disk TTF read at runtime.

**User-configurable output folder.** The manifest declares a `user_config.output_dir` directory picker (default `${HOME}/Downloads`). Claude Desktop prompts the user to select a folder on first install and injects it as `--root <dir>` in the server arguments. This makes `--root` govern both the export destination and the read/create/list/delete sandbox for the bundle — users can re-point the picker at their roadmaps folder. With a root configured, the smart export default writes `pdf`/`xlsx`/`pptx` files to disk instead of returning inline bytes (which Claude Desktop drops silently). Manifest version bumped to `0.4` (adds `user_config` support).

**Root token expansion.** Claude Desktop's mcpb variable substitution is single-pass: when the user installs without opening the directory picker, the optional `output_dir` default reaches the server with `${HOME}` *unexpanded* (literal `${HOME}/Downloads`). To stay robust, [`packages/mcp/src/root-path.ts`](../packages/mcp/src/root-path.ts) expands the mcpb path tokens (`${HOME}`, `${DESKTOP}`, `${DOCUMENTS}`, `${DOWNLOADS}`, `${pathSeparator}`/`${/}`), a leading `~`, and generic `${NAME}`/`$NAME` environment variables before constructing the server, resolving the result to an absolute path. A blank value (optional field left unset, passed as `""`) collapses to `undefined` so the server falls back to cwd with inline delivery rather than a bogus root.

**Size guard:** `make pack-mcpb` fails if `nowline.mcpb` exceeds 30 MiB (regression guard against the deploy-based layout returning). Staging is smoke-verified by `packages/mcp/scripts/verify-mcpb-staging.mjs` (PNG via resvg WASM, PDF via pdfkit AFM, bundled DejaVu fonts) via MCP Inspector CLI before packing.

The `.vsix` (`nowline.vscode-nowline`) is a **separate product** for human authoring (grammar, LSP, live preview, export commands). It is not an MCP server and does not write `mcp.json`. Users who want both install both via their native channels.

## Non-goals

Capabilities other diagram MCP servers ship that Nowline's OSS server deliberately omits, recorded so they read as decisions rather than oversights:

- **Native format importers.** No built-in parser for Mermaid `gantt`, MS Project XML, XLSX, Google Sheets, or CSV. Import is **LLM-mediated** through the [`convert-to-nowline`](#prompts) prompt + [`nowline://conversions`](#conversion-guidance) resource. Maintaining a mapping cheatsheet scales to new source formats far better than maintaining brittle parsers, and it keeps the OSS surface small.
- **Stateful incremental editing.** No equivalent of D2's Oracle API (`create` / `set` / `move` / `rename` shape-level mutations on a live in-memory diagram). The `.nowline` file is the unit of state; agents read the whole document, edit text (or the AST via [`convert_roadmap`](#shared-tool-contract)), and write it back. This matches the repo's file-is-the-product principle.
- **Batch render.** One source per `render_roadmap` / `export_roadmap` call (no `generate_batch`). An agent loops; the determinism guarantee makes the loop predictable.
- **Title / summary helper tools.** No `get_diagram_title` / `get_diagram_summary` (Mermaid Chart ships these). The host model already does this well from the source; a dedicated tool adds surface without adding capability.

## Open-core boundary

Per [`specs/principles.md`](./principles.md) § Open core:

- `@nowline/mcp` is **purely local code**: no network code, no auth, no proprietary dependencies, no cloud endpoints. Hosted mode removes capabilities; it adds none.
- Push/pull to cloud is **not** implemented inside this package. A user who needs both local files and cloud storage runs **two connectors**: Nowline Local (this server) and Nowline (the hosted server, signed in). The agent calls `read_roadmap` on this server and the cloud tools on the hosted one with the returned `source`.
- The hosted server runs this package's CLI in `--no-local-files` mode, as a separate process behind a proprietary front door that adds limits, logging and sign-in. Nothing in that front door lives in this repo, and `nowline` never pushes to or triggers it: the hosted side pulls a released CLI binary ([`AGENTS.md`](../AGENTS.md#oss-boundary-invariant)).

The OSS package may carry a **docs-only** pointer to the hosted server (text only, no commercial wiring).

## Hosted server (Nowline)

Lolay also ships a hosted MCP server, display name **Nowline**, at `https://mcp.nowline.io/mcp`. One URL serves two tiers:

- **Anonymous.** Anyone adds it as a connector with no account and gets this package's "same" tools ([`specs/mcp-tool-names.md`](./mcp-tool-names.md)) and the MCP Apps preview, from the released CLI run in [hosted mode](#hosted-mode). It saves nothing and holds no user data.
- **Pro tools, signed in lazily.** Saving, search and cloud editing are Pro tools on the same server: the "redefined" tools by `id`, plus `search_roadmaps`. A call to one without a sign-in gets an HTTP 401, which Claude turns into a Connect card in the conversation, so a free user never signs in and a Pro user never reconnects. A signed-in user without a subscription gets a tool error with the upgrade link, not a 403, which would loop the sign-in. This tier is a later milestone; until it ships the server lists only anonymous tools.

The hosted side is proprietary and ships from there: the service, its sign-in, its listings (registry id `io.nowline/nowline-cloud`, listing id `nowline-cloud`) and its cloud tools. This repo owns the tool contract the hosted server follows and the CLI it runs.

## Local development

```bash
# Canonical harness path
npx @nowline/mcp

# Power-user path (requires @nowline/cli on PATH)
nowline --mcp

# Optional local Streamable HTTP
nowline --mcp --port 6789

# Hosted mode: no file tools, every export inline
nowline --mcp --port 6789 --no-local-files
```

No account, no API keys, no cloud project. Operates on the developer's local `.nowline` files with their file permissions.

## Cross-references

- Milestone delivery plan: [`specs/milestones.md`](./milestones.md) § m4.8
- Monorepo placement: [`specs/architecture.md`](./architecture.md) (`packages/mcp/`, dependency graph, Surfaces)
- CLI `--mcp` mode flag: [`specs/cli.md`](./cli.md)
- Release + naming convention: [`specs/releasing.md`](./releasing.md) § MCP publishing artifacts
- Per-channel distribution: [`specs/cli-distribution.md`](./cli-distribution.md) § MCP server distribution
- The hosted server and its two tiers: [Hosted server](#hosted-server-nowline); the contract it follows: [`specs/mcp-tool-names.md`](./mcp-tool-names.md)
- Export delivery prior art + per-client behavior matrix (so we don't re-research it): [`specs/mcp-export-references.md`](./mcp-export-references.md)
