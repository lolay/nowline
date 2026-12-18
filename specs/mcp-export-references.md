# Nowline MCP — Export delivery: prior art & client behavior

Reference notes so we don't re-research "how do MCP tools deliver downloadable
files / session artifacts" every session. Companion to [`specs/mcp.md`](./mcp.md)
(§ Structured output → export delivery, § `.mcpb` bundle packaging, § Optional
MCP Apps UI variant).

Last verified: 2026-06-18; the `downloadFile` section 2026-12-17.

## TL;DR — what Nowline does and why

- **Binary formats (png, pdf, xlsx) → write to disk, return the path.** This is
  the near-universal MCP pattern ("return a reference, not the bytes"). Local
  stdio servers share the agent's filesystem, so a saved file + path is the most
  portable deliverable across every local/agentic host.
- **Text formats (svg, html, mermaid, msproj) → return inline text.** On Claude
  hosts these get promoted to downloadable artifacts by Claude itself; elsewhere
  the inline text still appears and IDE agents can save it.
- **Inline bytes are a last-resort fallback** (no configured root), because
  Claude Desktop silently drops binary blocks and large base64 bloats context.
- **`share_roadmap` link** covers hosts with no disk (ChatGPT / remote connectors).

## The core constraint (Claude Desktop)

Claude Desktop's MCP client renders only `TextContent` and inline images from a
tool result. It **silently drops `EmbeddedResource` and `resource_link`** blocks
(they still enter the model context, but produce no visible/downloadable UI).
"Artifacts" are created by **Claude the model**, not by the tool's content block:
Claude wraps content in an artifact when "the user will want to copy/paste this
outside the conversation." UI-rendering artifact types: `.html`, `.jsx` (React),
`.mermaid`, `.svg`, `.pdf`. So a tool cannot *force* an artifact; it can only
return clean text and nudge the model via `instructions` / tool description.

- Claude Desktop drops EmbeddedResource as artifacts — [anthropics/claude-ai-mcp#287](https://github.com/anthropics/claude-ai-mcp/issues/287)
- Claude Desktop rejects mixed `TextContent` + `ResourceLink` — [modelcontextprotocol/modelcontextprotocol#1638](https://github.com/modelcontextprotocol/modelcontextprotocol/issues/1638)
- Claude Agent SDK content handling (converts `resource_link`→text, skips binary embedded resource) — [anthropics/claude-agent-sdk-python#725](https://github.com/anthropics/claude-agent-sdk-python/pull/725)
- Claude artifacts overview — [support.claude.com/articles/9487310](https://support.claude.com/en/articles/9487310-what-are-artifacts-and-how-do-i-use-them)

## Client / host behavior matrix

| Host | Filesystem? | Inline image? | Binary block (pdf/xlsx)? | Artifacts? | MCP Apps UI? | Best Nowline path |
|------|-------------|---------------|--------------------------|-----------|--------------|-------------------|
| Claude Desktop | yes (via `.mcpb` `--root`) | yes | dropped | yes (model-made) | yes (SEP-1865) | binary→disk; text→artifact; preview UI |
| Claude Code | yes (terminal) | as base64 in context | skipped w/ warning | no | yes | binary→disk; text inline |
| Cursor | yes (agentic IDE) | yes (+ download btn) | not rendered | no | partial | binary→disk; inline image fallback |
| VS Code Copilot | yes (IDE) | yes (thumbnails) | save/download via `ui/download-file` | no | yes (host) | binary→disk; `ui/download-file` works here |
| Goose | yes (local) | yes | — | no | no (uses MCP-UI, not MCP Apps) | binary→disk |
| ChatGPT (Apps SDK) | **no** (remote) | widget-only | n/a | no | widget model | preview widget + `share_roadmap` link |

Notes:
- Cursor can gate inline images off per-server (e.g. playwright-mcp's
  `imageResponses: "allow"`); Nowline does not gate, so images work.
- VS Code has **implemented `ui/download-file`** — the one cross-host mechanism
  for in-chat binary downloads via the MCP Apps preview. Claude documents it too
  (see [Which hosts advertise `downloadFile`](#which-hosts-advertise-downloadfile)),
  and the preview's Download uses it.
- ChatGPT downloads happen inside the widget via
  `window.openai.getFileDownloadUrl({ fileId })` (ChatGPT-only; "not yet
  implemented" in the cross-host MCP Apps bridge).

## Which hosts advertise `downloadFile`

The preview's Download hands a file to the host with `ui/download-file`, so it
needs to know which hosts offer it. A host says so in the `ui/initialize` result:
`hostCapabilities.downloadFile` (an empty object), which the view reads with
`app.getHostCapabilities()?.downloadFile` after `app.connect()`. Nothing else
signals it: a host without it answers `ui/download-file` with `-32601 Method not
found`. Sources: the installed `@modelcontextprotocol/ext-apps` 2.1.0
(`McpUiHostCapabilities.downloadFile`, `McpUiDownloadFileRequest`, `App.downloadFile`,
`AppBridge.ondownloadfile`) and the spec it generates from
([apps.mdx](https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/draft/apps.mdx)).

The request is `{contents: (EmbeddedResource | ResourceLink)[]}` and the result
`{isError?: boolean}`. `isError: true` covers a user who cancels, a host that
refuses and a failed download, and the view can't tell them apart. The host
SHOULD show its own confirmation dialog before saving.

| Host | `downloadFile` | Source |
|------|----------------|--------|
| Claude (web) and Claude Desktop | **Advertises, but not in every view.** Claude's docs say it "doesn't offer downloads everywhere that your view can appear", so check the capability on each start; where it is set Claude shows a **Download file** dialog and the user confirms. Which surfaces lack it isn't documented. | [Claude docs: Download files from your MCP App](https://claude.com/docs/connectors/building/mcp-apps/download-files) |
| VS Code GitHub Copilot | **Advertises.** Merged 2026-03-03 (March 2026 milestone), adding the capability flag and the request and result types. The exact key wasn't read from the page; the flag is the spec's `downloadFile`. | [microsoft/vscode#298838](https://github.com/microsoft/vscode/issues/298838) |
| Claude Code | **Unknown.** Listed as an MCP Apps host; no source says what it advertises. | [MCP client matrix](https://modelcontextprotocol.io/extensions/client-matrix.md) (the page's cells didn't survive a text fetch; no per-capability column) |
| Cursor, Goose, ChatGPT, Microsoft 365 Copilot, Postman, MCPJam | **Unknown.** No source found. ChatGPT's widget uses `window.openai.getFileDownloadUrl` instead. | [OpenAI Apps SDK reference](https://developers.openai.com/apps-sdk/reference) |

What the Claude docs add, for building the call:

- Put the file in `contents` as an embedded resource: `text` for text, `blob`
  (standard base64, no `data:` prefix) for binary. The file name is the last
  path segment of `uri`, so end it with a name and extension
  (`file:///roadmap.pdf`); a literal space stays a space, `%20` isn't decoded.
- Claude doesn't fetch `resource_link` items: a request of only links is
  refused, a mixed one can be.
- Claude refuses a file whose extension is on its blocked list (programs,
  installers, shortcuts, some script types such as `.exe`, `.bat`, `.js`), and
  one refused file refuses the whole request, with no dialog and `isError: true`.
  Whether `.html` is on that list isn't documented: try it on Claude first.
- One request at a time per view; a second while the dialog is open ends one
  of the two with `isError: true`. The SDK's default 60 s timeout is shorter
  than a person's confirmation, so pass a longer `timeout`.
- A tool called from the view returns to the view, not the chat, so the
  Claude Desktop drop of `EmbeddedResource` in a tool result above doesn't
  apply: the bytes never enter the model's context.

Not yet checked: a live run in Claude Desktop and claude.ai, which needs a
workstation. The Download is built behind the capability check with the share
link as the fallback, so the answer changes what shows, not what works.

## Example MCP servers that handle file / image / export delivery

- **evalstate/mcp-hfspace** — canonical "Claude Desktop Mode": returns images
  inline, saves other files to a `WORK_DIR` and returns the path; exposes an
  "Available Resources" prompt. — [github.com/evalstate/mcp-hfspace](https://github.com/evalstate/mcp-hfspace)
- **mapbox/mcp-server** — dual output for portability: base64 PNG for standard
  clients (Cursor) + MCP-UI `UIResource` (Goose) + MCP Apps. Excellent client
  matrix writeup. — [docs/mcp-ui.md](https://github.com/mapbox/mcp-server/blob/main/docs/mcp-ui.md)
- **cloudflare/playwright-mcp #40** — image saving, Cursor image gating, and an
  "artifact store" (R2) idea for durable URLs. — [issue #40](https://github.com/cloudflare/playwright-mcp/issues/40)
- **Rick-Thompson/MCP-File-Bridge** — base64 bridge to write binary files to the
  local filesystem from Claude's container without corruption. — [github.com/Rick-Thompson/MCP-File-Bridge](https://github.com/Rick-Thompson/MCP-File-Bridge)
- **Mintplex-Labs/anything-llm #5273** — rendering MCP images
  (`image` / `resource_link` / `resource`) inline, bypassing the LLM to save
  tokens, with a download button. — [PR #5273](https://github.com/Mintplex-Labs/anything-llm/pull/5273)
- **markdown-vault-mcp** — one-time HTTP transfer links (download/upload without
  passing bytes through context; HTTP/SSE transport only). — [transfer-links guide](https://pvliesdonk.github.io/markdown-vault-mcp/guides/transfer-links/)

## Protocol mechanisms

- **MCP tool content types** (`text`, `image`, `audio`, `resource_link`,
  `resource`/EmbeddedResource) — [spec 2025-11-25 / tools](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)
- **MCP Apps (SEP-1865)** — `ui/download-file`, `ui/open-link`, host capability
  flags (`downloadFile`, `openLinks`); sandboxed iframe blocks direct downloads,
  so `ui/download-file` is the host-mediated path. — [ext-apps spec (draft) apps.mdx](https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/draft/apps.mdx)
- **VS Code `ui/download-file` implementation** — [microsoft/vscode#298838](https://github.com/microsoft/vscode/issues/298838)
- **VS Code MCP dev guide** (resources, MCP Apps, icons, image rendering) — [vscode-docs api/.../mcp.md](https://github.com/microsoft/vscode-docs/blob/main/api/extension-guides/ai/mcp.md)
- **Cursor MCP images-as-context** — [cursor.com/docs/context/mcp](https://cursor.com/docs/context/mcp)
- **OpenAI Apps SDK reference** (`uploadFile`, `selectFiles`,
  `getFileDownloadUrl`, `structuredContent` / `_meta`) — [developers.openai.com/apps-sdk/reference](https://developers.openai.com/apps-sdk/reference)
- **Apps SDK → MCP Apps migration** (which `window.openai.*` APIs are portable) — [migrate-openai-app](https://apps.extensions.modelcontextprotocol.io/api/documents/migrate-openai-app.html)

## Best-practice writeups (return a reference, not bytes)

- "Your MCP server can't take a file as an argument — here's why, and the fix" — [dev.to/stelaspace](https://dev.to/stelaspace/your-mcp-server-cant-take-a-file-as-an-argument-heres-why-and-the-fix-13no)
- "File handling in AI agents with MCP: lessons learned" — [gelembjuk.com](https://gelembjuk.com/blog/post/file-handling-in-ai-agents-with-mcp-lessons-learned/)
- "What Are MCP Resources?" (the disk→templated-resource-URI 2-step) — [apigene.ai/blog/mcp-resources](https://apigene.ai/blog/mcp-resources)
- "MCP structuredContent: return large results without flooding context" — [futuresearch.ai](https://futuresearch.ai/blog/mcp-results-widget/)

## Internal references (our code)

- Export tool + delivery logic, `buildExportInlineContentBlocks` — [`packages/mcp/src/server.ts`](../packages/mcp/src/server.ts)
- `--root` token expansion — [`packages/mcp/src/root-path.ts`](../packages/mcp/src/root-path.ts)
- `.mcpb` manifest (`user_config.output_dir`, `--root` injection) — [`packages/mcp/manifest.json`](../packages/mcp/manifest.json)
- Spec: export delivery + packaging + preview — [`specs/mcp.md`](./mcp.md)
