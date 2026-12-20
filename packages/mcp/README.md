# @nowline/mcp

Nowline's [Model Context Protocol](https://modelcontextprotocol.io) server: lets AI agents create, edit, validate, render and export `.nowline` roadmaps. Runs locally over stdio (or localhost HTTP) and serves MCP protocol revisions 2025-11-25 and 2026-07-28.

**License:** Apache 2.0
**Part of:** [`lolay/nowline`](../../) monorepo
**Spec:** [`specs/mcp.md`](../../specs/mcp.md)

## Use

```bash
npx @nowline/mcp [--root <path>] [--port <N>] [--no-skills] [--no-local-files] [--share-url <url>]
```

| Flag | Meaning |
|------|---------|
| `--root <path>` | The one folder the file tools may read and write, and where binary exports are saved. Default: the client's MCP roots, else the working directory. |
| `--port <N>` | Serve Streamable HTTP on `127.0.0.1:<N>` instead of stdio. |
| `--no-skills` | Don't serve the `roadmap` Agent Skill through the MCP Skills extension. |
| `--no-local-files` | Hosted mode: no file tools, no `path` or `output` arguments, every export returned inline, and no Agent Skill. The hosted Nowline server runs this way ([`specs/mcp.md`](../../specs/mcp.md#hosted-mode)). |
| `--share-url <url>` | Where share links open: the `share_roadmap` link and the preview's Nowline link. An https URL template with `{text}` once, which becomes the encoded roadmap; default `https://free.nowline.io/open#text={text}`. Ranks above the `NOWLINE_SHARE_URL` environment variable (same template, checked the same way) and the `share-url` config key (not read in hosted mode). |
| `--version`, `--help` | Print the version, or the usage. |

`nowline --mcp` is the same server from the `nowline` CLI, with the same flags. To register it with an agent, run `nowline --mcp-install`, or install the [Nowline plugin](../../plugins/nowline/README.md). The Claude Desktop extension, the plugin and the MCP registry list the server as **Nowline Local**; its id, `io.nowline/nowline`, is unchanged.

## Tools

Tool names are snake_case `verb_noun`. The names, the OSS/Pro contract and the rules behind them are in [`specs/mcp-tool-names.md`](../../specs/mcp-tool-names.md); arguments and behavior are in [`specs/mcp.md`](../../specs/mcp.md).

| Group | Tools |
|-------|-------|
| Check, draw, export | `validate_roadmap`, `render_roadmap`, `export_roadmap`, `convert_roadmap`, `share_roadmap` (and `export_roadmap_file`, which only the preview's Download button calls: hidden from the model on hosts that honour tool visibility) |
| Local files | `list_roadmaps`, `read_roadmap`, `create_roadmap`, `update_roadmap`, `delete_roadmap` |
| Reference data | `get_capabilities`, `get_reference`, `get_examples`, `get_schema`, `list_themes`, `list_icons`, `list_locales`, `list_formats`, `list_templates` |

**Stopping at a date.** `render_roadmap` and `export_roadmap` take `until` (`YYYY-MM-DD`, inclusive) for svg, png, pdf, pptx and html: the whole roadmap is scheduled, then the picture ends at that day. The config file's `until:` is read for those formats too, `-` clears it, and `get_capabilities` lists them as `untilFormats`. **Starting at a date.** `from` (`YYYY-MM-DD`, inclusive) takes the same formats, `-` and config key (`from:`), and `get_capabilities` lists them as `fromFormats`: the picture starts at that day, a bar that began earlier begins there with an open left end, and anything that finished earlier is left out. With `until` it draws a window, so a wide roadmap prints in pieces that agree on every date and row. **Splitting into pieces.** `export_roadmap` takes `split` (an array of `YYYY-MM-DD` strings) for pdf and pptx: each date is the first day of a new piece, and the pieces are written into one file, each on its own page or slide at one scale. The config file's `split:` is read for those formats too, `[]` clears it, and `get_capabilities` lists them as `splitFormats`. **Starting pages at lanes.** `export_roadmap` also takes `pageBreak` (an array of swimlane ids) for pdf and pptx: each listed lane starts a new page or slide. The config file's `page-break:` is read too, `[]` clears it, a pdf needs `pdf.pages: "auto"`, an unknown id is an input error listing the valid ones, and `get_capabilities` lists the formats as `pageBreakFormats`. **Leaving out the background.** `export_roadmap` takes `background` (`theme` or `none`): `none` draws an svg or png transparent and a pptx slide with no background of its own, for a deck's own to show through. The config file's `background:` is read for those formats too, and `get_capabilities` lists them as `backgroundFormats`. Details: [`specs/mcp.md`](../../specs/mcp.md).

**Renamed.** Each tool used to have a bare or kebab-case name (`render`, `list-themes`). The old names are gone, with no alias release, so change prompts and allowlists such as `mcp__nowline__render` to `mcp__nowline__render_roadmap`.

## The roadmap skill

The server serves the plugin's `roadmap` [Agent Skill](https://agentskills.io/specification) (`skill://roadmap/SKILL.md`) to hosts that load skills from MCP servers, such as Claude Code. The plugin ships the same skill itself, so its MCP config passes `--no-skills`. Details: [`specs/mcp.md` § Skills](../../specs/mcp.md#skills).
