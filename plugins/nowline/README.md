# Nowline plugin

Gives an AI agent the Nowline Local MCP server ([`@nowline/mcp`](../../packages/mcp/)): tools to create, validate, render, and export `.nowline` roadmaps, plus the DSL reference as MCP resources, and a `roadmap` skill that tells the agent how to use them. The server runs locally over stdio and needs Node 22 or later on `PATH` (the plugin starts it with `npx -y @nowline/mcp@latest --no-skills`).

## Install

This repository is its own plugin marketplace, named `nowline`.

**Claude Code:**

```text
/plugin install nowline --marketplace lolay/nowline
```

Or from a shell: `claude plugin marketplace add lolay/nowline`, then `claude plugin install nowline@nowline`.

**GitHub Copilot CLI:**

```bash
copilot plugin marketplace add lolay/nowline
copilot plugin install nowline@nowline
```

**Codex:** `codex plugin marketplace add lolay/nowline`, then `codex plugin add nowline@nowline`. Codex starts plugin servers in the plugin's install folder rather than your project, and doesn't send the MCP roots the server would otherwise use to find your project, so file tools won't see your roadmaps. Register the server with `nowline --mcp-install codex` instead.

**Everything else** (Claude Desktop, Grok Build, VS Code, Gemini CLI, Windsurf, Zed, Goose, and more): see [`specs/mcp.md` § Harness coverage](../../specs/mcp.md#harness-coverage-oss-tier-only), or run `nowline --mcp-install` with the CLI installed.

## Skill

The plugin ships one [Agent Skill](https://agentskills.io/specification), `roadmap` (`nowline:roadmap`, or `/nowline:roadmap` in Claude Code). Hosts load it when a request matches its description: asking for a roadmap, timeline, release plan or Gantt chart, mentioning a `.nowline` file, or wanting a spreadsheet or Mermaid chart turned into one. It carries the workflow (read the reference, write `.nowline`, render, fix diagnostics, present, convert) and the conversion guide for Mermaid, MS Project, Excel, Google Sheets and CSV, and costs no context until it loads. It is plain text, grants no tools and runs no code. The server can serve the same skill itself, through the MCP [Skills extension](https://modelcontextprotocol.io/extensions/skills/overview), to hosts that load skills from MCP servers; the plugin's server config passes `--no-skills` so you get it once, from the plugin. A server you register with `nowline --mcp-install` or write by hand has no plugin beside it, so it serves the skill. Design: [`specs/agent-skill.md`](../../specs/agent-skill.md).

## Layout

The plugin carries the same server in two manifest formats so one folder loads everywhere:

- `.claude-plugin/plugin.json` and `.mcp.json`: the Claude Code plugin format.
- `plugin.json` and `mcp.json`: the [Agent Plugins](https://agent-plugins.org) open standard, read by Codex, Grok Build, and Copilot CLI.

`skills/roadmap/` holds the skill. Both formats find it in that default location, so neither manifest lists it, and `packages/integration-tests/test/agent-skill.test.ts` lints the folder (name, size and text-only limits).

Keep the two manifests in step; `packages/integration-tests/test/mcp-metadata.test.ts` fails if they drift. The release cut sets `version` in both (`scripts/sync-mcp-metadata.mjs`). Design notes: [`specs/mcp.md` § Plugin bundle](../../specs/mcp.md#plugin-bundle).
