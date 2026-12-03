# Research: MCP 2026-07-28 ("MCP 2.0") and @nowline/mcp

Status: research only, nothing implemented. Written 2026-12-03 on branch `claude/charming-wright-rkqh2s`.

## What "MCP 2.0" actually is

There is no MCP 2.0. MCP versions by date. The thing people call 2.0 is spec revision `2026-07-28` (final July 28, 2026), shipped alongside v2 of the TypeScript SDK (`@modelcontextprotocol/server` / `client` / `node`, replacing the monolithic `@modelcontextprotocol/sdk`). The spec is governed by the Agentic AI Foundation, not Anthropic alone. Anthropic's separate Nov 24, 2026 announcement put Skills over MCP into public beta and made Tasks and Elicitation GA in Claude and Claude Code.

Core changes in 2026-07-28 that matter here:

- Stateless: no `initialize` handshake, no `Mcp-Session-Id`. Version, client info and capabilities ride in each request's `_meta`. New `server/discover`.
- Server-to-client requests (`roots/list`, `sampling/createMessage`, `elicitation/create`) replaced by Multi Round-Trip Requests: the server returns `resultType: "input_required"`, the client retries with `inputResponses`.
- Roots, Sampling and Logging deprecated (SEP-2577), minimum 12-month window. `notifications/roots/list_changed` removed.
- Streamable HTTP requires `Mcp-Method` / `Mcp-Name` headers; GET stream and SSE resumability removed; `subscriptions/listen` replaces unsolicited notifications.
- `ttlMs` / `cacheScope` cache hints on list and read results.
- Formal extensions framework: MCP Apps (`io.modelcontextprotocol/ui`), Tasks, Skills (`io.modelcontextprotocol/skills`, SEP-2640).

## Where @nowline/mcp stands

- Already on TS SDK v2 (`server` 2.3.1, `node` 2.1.1, `ext-apps` 2.0.3). Latest: `server` 2.4.0 (adds `./ext/skills`), `ext-apps` 2.1.0.
- But it speaks only the 2025-era protocol: `start.ts` uses `new StdioServerTransport()` + `connect`, and the SDK only serves 2026-07-28 through `serveStdio(factory)` / `createMcpHandler(factory)`. Nothing breaks today: Claude Code's v2 runtime probes stdio servers for 2026-07-28 and falls back.
- `http.ts` is already stateless per-request (`sessionIdGenerator: undefined`), which maps directly onto `createMcpHandler(factory)` with the default `legacy: 'stateless'`.
- No use of sampling or protocol logging.

## Exposure when moving to 2026-07-28

1. Roots (`workspace-roots.ts`, `specs/mcp.md` § Path roots). On a 2026 connection `getClientCapabilities()` returns `undefined`, so `createWorkspaceRoots` silently falls back to `process.cwd()`; `listRoots()` would throw a typed local error. The `roots/list_changed` handler is dead. The deprecated feature's replacements per the spec are server config, tool params or resource URIs. A path-root tool param would let the model widen its own sandbox, so config (`--root`) is the only safe replacement.
2. MCP Apps detection (`server.ts` ~line 108, `isAppsHost`-style check on `getClientCapabilities().extensions`). Same `undefined` on 2026 connections: an Apps host would be treated as non-Apps and get the full inline SVG/PNG, which the lean-result path exists to avoid. Must read capabilities from `ctx.mcpReq.envelope` per request.
3. Spec doc drift: `specs/mcp.md` describes `serverInfo.icons` "in the `initialize` response"; on 2026 it is `_meta['io.modelcontextprotocol/serverInfo']` on every response.

## Opportunities

- Skills over MCP: serve a `nowline` skill (SKILL.md + references reusing `nowline://reference`, examples, conversions) via `SkillsExtension` / `loadSkills()` from `@modelcontextprotocol/server/ext/skills/node`. Claude Code v2.1.331+ only, public beta. Not supported in Desktop extensions (`.mcpb`), `claude -p` (so `make mcp-claude-e2e` can't cover it), cloud sessions, or the Agent SDK. Name collision to design around: Claude Code names MCP skills `<server>:<skill>` and plugin skills `<plugin>:<skill>`, and both are `nowline`.
- Plugin skill: the same SKILL.md under `plugins/nowline/skills/` works today in Claude Code, Codex, Copilot CLI and Cursor with no protocol work.
- Cache hints: `ServerOptions.cacheHints` with `cacheScope: 'public'` and a long TTL for tools/list and the static resources. Cheap, low value on stdio.
- Elicitation via MRTR for `create` overwrite / `delete` confirmation: possible, low priority; harness tool approval already gates these.
- Tasks: not needed; render/export are in-process and fast.

## Sources

- Changelog: https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/specification/2026-07-28/changelog.mdx
- Release post: https://blog.modelcontextprotocol.io/posts/2026-07-28/
- TS SDK migration: https://ts.sdk.modelcontextprotocol.io/v2/migration/support-2026-07-28.md
- Skills extension: https://modelcontextprotocol.io/extensions/skills/overview
- Extension client matrix: https://modelcontextprotocol.io/extensions/client-matrix.md
- Anthropic, Nov 24: https://claude.com/resources/articles/skills-over-mcp-tasks-and-more
- Claude Code MCP docs: https://code.claude.com/docs/en/mcp
