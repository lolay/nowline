# Design note: @nowline/mcp on both protocol eras (m4.16 m2.s1)

Status: decided 2026-12-03, from the `@modelcontextprotocol/server` 2.4.0 sources (read from the package's source maps). Brief for m2.s2 to s6 in [`plan-agent-skill-quartz.md`](./plan-agent-skill-quartz.md). Promoted into [`specs/mcp.md`](../mcp.md) by s6 and removed before the PR is marked ready.

## What the SDK does

- **`serveStdio(factory, opts)`** (`@modelcontextprotocol/server/stdio`) owns one stdio connection. The first message picks the era: `initialize` or a message with no `_meta` envelope claim pins a **legacy** instance; `server/discover` builds a **modern** probe instance (discarded if the client then falls back to `initialize`); any other enveloped request pins a modern instance. ONE instance from the factory serves the connection after that. `legacy: 'serve'` is the default. `opts.transport` replaces the default `StdioServerTransport`, which is the test seam.
- **`createMcpHandler(factory, opts)`** returns `{ fetch, close, notify, bus }`. Every HTTP request gets a fresh instance from the factory. Enveloped (2026) requests go to the modern path, which checks `Mcp-Method` / `Mcp-Name` against the body; everything else goes to the legacy leg. `legacy: 'stateless'` (default) serves 2025 traffic exactly as our hand-wired `NodeStreamableHTTPServerTransport({ sessionIdGenerator: undefined })` does today, and answers GET and DELETE with 405. `toNodeHandler(handler)` from `@modelcontextprotocol/node` adapts it to `(req, res)`.
- **The factory** gets `{ era: 'legacy' | 'modern', authInfo?, requestInfo? }`. Era is instance state: the entry marks the instance before connecting it, and the SDK itself says "there is no per-request era consult". So within one instance, every request has the instance's era.
- **Client capabilities.** `ctx.mcpReq.envelope` holds the reserved `io.modelcontextprotocol/*` keys of a 2026 request (`PROTOCOL_VERSION_META_KEY`, `CLIENT_CAPABILITIES_META_KEY`, both exported from `@modelcontextprotocol/server`); it is absent on 2025 requests. `server.getClientCapabilities()` is deprecated: `createMcpHandler` backfills it from each request's envelope, **but `serveStdio` does not**, so on a modern stdio connection it returns `undefined`. That is the silent failure for both roots and MCP Apps detection, and it is stdio-only, which is exactly the Claude Code plugin path.
- **Server-to-client requests** (`roots/list`) throw a typed error on a modern instance.
- **`serveStdio` overwrites `wire.onclose`** (plain assignment), so today's trick of setting `transport.onclose` before `connect` to learn when stdin closed no longer works.

## Decisions

### 1. One factory for both entry points

`createMcpServer(opts)` keeps its signature and stays the public embedder API (`@nowline/mcp/server`). `startMcpServer` builds `const factory = () => createMcpServer(serverOptions)` once and hands the same function to `serveStdio` and `createMcpHandler`. The factory ignores `ctx.era`: nothing nowline registers differs by era, and decisions 2 and 3 read the era where it is used. An embedder that wraps `createMcpServer` in either SDK entry, or still calls `connect(transport)` itself, gets correct behaviour with no new option.

No `era` option on `McpServerOptions`. It would be a second source of truth for something the request already carries.

### 2. Roots read the era per request

Era test, in one helper (`src/request-era.ts` or inside `workspace-roots.ts`): a request is **modern** when `ctx.mcpReq.envelope?.[PROTOCOL_VERSION_META_KEY]` is a string; otherwise **legacy**. Not `getNegotiatedProtocolVersion()` (deprecated) and not `ctx.era` (decision 1).

`createWorkspaceRoots(server, configuredRoot)` returns `(ctx) => Promise<WorkspaceRoots>`, and every `await workspaceRoots()` in `server.ts` passes the tool handler's `ctx`:

| Request | `--root` set | No `--root` |
|---|---|---|
| Legacy (2025) | the root | today: `roots/list` if the client advertised `roots`, cached until `notifications/roots/list_changed`, else cwd |
| Modern (2026-07-28) | the root | cwd. Never `roots/list`, never `getClientCapabilities()` |

The legacy cache and its `roots/list_changed` handler stay as they are (one instance per stdio connection, so the cache is per connection as before). A modern request never reads or fills that cache. Do not register the `roots/list_changed` notification handler differently by era; if registering it breaks a modern instance, that is a finding to report, not to work around silently.

`staticRoots(process.cwd())` is computed at call time, as today.

### 3. MCP Apps detection reads capabilities per request

`clientSupportsAppsUi(server)` becomes `clientSupportsAppsUi(server, ctx)`, reading capabilities from one helper:

```ts
function requestClientCapabilities(server: McpServer, ctx: ServerContext): ClientCapabilities | undefined {
    const envelope = ctx.mcpReq.envelope;
    if (typeof envelope?.[PROTOCOL_VERSION_META_KEY] === 'string') {
        return envelope[CLIENT_CAPABILITIES_META_KEY] as ClientCapabilities | undefined;
    }
    return server.server.getClientCapabilities();
}
```

Modern: the request's own declaration only (the spec says servers must not infer capabilities from earlier requests). Legacy: the `initialize`-scoped value, as today. The rest of the check (`getUiCapability`, then the `extensions` / `experimental` buckets with `ui` / `apps` aliases) is unchanged. `render`'s explicit `preview` argument still wins.

The same helper is the one place roots would read capabilities if a later change needs them; decision 2 deliberately doesn't on modern requests.

### 4. `--port` serves 2025 clients statelessly

`createMcpHandler(factory)` with the default `legacy: 'stateless'`. `'reject'` would break every 2025 HTTP client, the MCP Inspector CLI included, for nothing: the legacy leg is the same stateless serving we ship today. Keep the DNS-rebinding guard (`localRequestRejection`) in front, unchanged, before `toNodeHandler(handler)` sees the request. The guard's 403 body stays as is.

Lifecycle: `startMcpServer` creates the handler once (not per request) and, on SIGINT/SIGTERM, calls `handler.close()` before `httpServer.close()`. A modern client can hold a `subscriptions/listen` SSE stream open indefinitely, and `httpServer.close()` waits for open connections, so without this a signal would never stop the server. Call `httpServer.closeAllConnections()` too if a test shows `handler.close()` leaves the socket open.

`createMcpHttpHandler` stays exported from `@nowline/mcp/http` with its `(createServer) => (req, res) => Promise<void>` shape, so embedders don't break; it builds the `createMcpHandler` inside. If keeping the shape forces a per-request handler, change it to take the factory and return `{ handle, close }`, and say so in the changelog (`changed`).

### 5. stdio through `serveStdio`

```ts
const wire = new ClosingStdioTransport(); // extends StdioServerTransport; resolves `closed` after super.close()
serveStdio(factory, { transport: wire, onerror: (e) => process.stderr.write(`nowline-mcp: ${e.message}\n`) });
await wire.closed;
```

`startMcpServer` still resolves when stdin closes. Stdin EOF runs `StdioServerTransport._onstdinclose`, which calls `close()`, so overriding `close()` catches it without touching `onclose`, which `serveStdio` owns. `onerror` to stderr: stdout is the protocol. Default `legacy: 'serve'`.

### 6. Server info on 2026

The SDK stamps `_meta['io.modelcontextprotocol/serverInfo']` (our `name`, `version`, `icons`) on every modern response and in `server/discover`. Nothing to code; s5 asserts the icons arrive, s6 rewrites `specs/mcp.md` § Branding.

### 7. Plugin configs don't gain `--root` (open question 3)

The roots change only matters to a client that negotiates 2026-07-28 **and** starts the server outside the project.

| Harness | Starts the plugin's stdio server in | Era | Verdict |
|---|---|---|---|
| Claude Code | the project directory (recorded in `mcp.md` § Plugin bundle) | probes 2026-07-28 first, falls back to 2025 | cwd is the project; no `--root` needed |
| Codex | the plugin cache (`~/.codex/plugins/cache/...`, Codex 0.164.0) | 2025 by default; 2026-07-28 reported opt-in from 0.147.0 (third-party sources only, not verified) | already wrong today: Codex sends an empty roots list. Unchanged; `nowline --mcp-install codex` stays the fix |
| Copilot CLI | not documented; not verifiable here (no `copilot` binary on the runner) | unknown | unverified; record as open |

A plugin manifest can't name the user's project in any harness-neutral way (no shared variable for the project directory), so `--root` in `plugins/nowline/.mcp.json` / `mcp.json` would pin every user to one path. Leave both manifests alone. s6 records this in `specs/mcp.md` § Harness coverage and `specs/agent-skill.md` open question 3 (Copilot CLI stays open).

## Testing (s5)

The in-process seam is `serveStdio(factory, { transport: serverSide })` over `InMemoryTransport.createLinkedPair()`, so the smoke suite exercises the real entry rather than `server.connect`. Run the suite once per era:

- **2025**: `new Client(info)` (default `versionNegotiation` mode is `'legacy'`).
- **2026**: `new Client(info, { versionNegotiation: { mode: { pin: '2026-07-28' } } })`. Assert the connection really is modern (e.g. `server/discover` succeeded or the response `_meta` carries server info), so a silent fallback to 2025 can't pass the suite.

Regressions, each failing on today's code path:

1. An Apps-capable 2026 client (`extensions: { 'io.modelcontextprotocol/ui': {...} }` in its capabilities) gets the lean `nowline.preview` result from `render`, over `serveStdio`.
2. A 2026 client that declares `roots` and has a `roots/list` handler never receives `roots/list`; paths resolve against `--root` when given, else cwd.
3. A 2025 client with roots still gets `roots/list` (today's `workspace-roots.test.ts` cases, over `serveStdio`).
4. HTTP: a 2026 POST without `Mcp-Method` is rejected (status and error per the SDK; assert the 4xx, not a message string); a 2025 POST still works; the DNS-rebinding 403s still fire before the SDK.
5. `startMcpServer` (stdio) resolves when stdin ends.
