# @nowline/mcp

Nowline's [Model Context Protocol](https://modelcontextprotocol.io) server: lets AI agents create, edit, validate, render and export `.nowline` roadmaps. Runs locally over stdio (or localhost HTTP) and serves MCP protocol revisions 2025-11-25 and 2026-07-28.

**License:** Apache 2.0
**Part of:** [`lolay/nowline`](../../) monorepo
**Spec:** [`specs/mcp.md`](../../specs/mcp.md)

## Use

```bash
npx @nowline/mcp [--root <path>] [--port <N>] [--no-skills]
```

| Flag | Meaning |
|------|---------|
| `--root <path>` | The one folder the file tools may read and write, and where binary exports are saved. Default: the client's MCP roots, else the working directory. |
| `--port <N>` | Serve Streamable HTTP on `127.0.0.1:<N>` instead of stdio. |
| `--no-skills` | Don't serve the `roadmap` Agent Skill through the MCP Skills extension. |
| `--version`, `--help` | Print the version, or the usage. |

`nowline --mcp` is the same server from the `nowline` CLI, with the same flags. To register it with an agent, run `nowline --mcp-install`, or install the [Nowline plugin](../../plugins/nowline/README.md).

## The roadmap skill

The server serves the plugin's `roadmap` [Agent Skill](https://agentskills.io/specification) (`skill://roadmap/SKILL.md`) to hosts that load skills from MCP servers, such as Claude Code. The plugin ships the same skill itself, so its MCP config passes `--no-skills`. Details: [`specs/mcp.md` § Skills](../../specs/mcp.md#skills).
