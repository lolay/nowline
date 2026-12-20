# Nowline agent skill

## Overview

Nowline ships one [Agent Skill](https://agentskills.io/specification), `roadmap`: the workflow for writing, fixing, presenting and converting `.nowline` roadmaps with the Nowline MCP tools. It reaches agents two ways from one folder in this repo:

| Channel | Where | Harnesses | Needs |
|---------|-------|-----------|-------|
| **Plugin skill** | `plugins/nowline/skills/roadmap/` | Claude Code, Codex, GitHub Copilot CLI, Grok Build (any harness that loads skills from the [plugin](./mcp.md#plugin-bundle)) | Nothing new; ships with the plugin |
| **Skill over MCP** | Served by `@nowline/mcp` through the [Skills extension](https://modelcontextprotocol.io/extensions/skills/overview) (`io.modelcontextprotocol/skills`, SEP-2640) | Claude Code v2.1.331+ (public beta); others as they adopt the extension ([client matrix](https://modelcontextprotocol.io/extensions/client-matrix.md)) | MCP protocol revision `2026-07-28` and `@modelcontextprotocol/server` 2.4.0+ |

**Milestone:** m4.16. Depends on m4.8 (`@nowline/mcp`) and m4.9 (plugin bundle). See [`specs/milestones.md`](./milestones.md) § m4.16.

**Why a skill.** The server already primes models three ways: the `instructions` string every client sees, the `get_reference` / `get_examples` / `get_capabilities` tools, and three MCP prompts. None of them loads on its own when a user says "turn this spreadsheet into a roadmap": `instructions` is one paragraph, tools are called only once the model already knows to, and prompts are user-invoked. A skill is loaded by the host when its description matches the task, carries the full workflow, and costs no context until then.

## Name

The skill is named **`roadmap`**, so harnesses that namespace show it as **`nowline:roadmap`** (`/nowline:roadmap` in Claude Code).

Claude Code names a plugin skill `<plugin>:<skill>` and a skill over MCP `<server>:<skill>`, and both the plugin and the server are `nowline`, so the namespace is always `nowline`. The skill's own name only has to say what it does inside that namespace.

| Candidate | Reads as | Why not |
|-----------|----------|---------|
| `roadmap` (chosen) | `nowline:roadmap` | |
| `nowline` | `nowline:nowline` | Stutters; says nothing the namespace doesn't |
| `nowline-roadmap` | `nowline:nowline-roadmap` | Redundant where namespaced. Kept as the fallback if a harness that shows bare names turns out to collide (Open questions 2) |
| `create` / `fix` / `convert` (three skills) | `nowline:create` … | Splits one workflow across three descriptions that trigger on the same requests; the three MCP prompts already give users verb-named slash commands |

The Agent Skills spec and the Skills extension both require `name` to equal the skill's directory name, so the folder is `roadmap/` and the MCP URI is `skill://roadmap/SKILL.md`.

## Contents

```
plugins/nowline/skills/roadmap/
├── SKILL.md
└── references/
    └── conversions.md
```

`references/conversions.md` is the conversion guide that `@nowline/mcp` serves today as `nowline://conversions`. It moves here and becomes the single source: `packages/mcp/scripts/bundle-resources.mjs` reads it from the skill folder instead of `packages/mcp/resources/`. The DSL reference is **not** copied in: the man page is 84 KB, duplicates the `get_reference` tool, and would drift. The skill tells the agent to call `get_reference` instead.

Text only, no scripts, no binaries. That keeps the skill inside Claude Code's scanned-skill limits (100 KB per text file, 400 KB per skill, no archives or other binary files) and means loading it never asks the user to approve code execution.

### Frontmatter

```yaml
---
name: roadmap
description: Create, edit, validate, render and export product and engineering roadmaps in Nowline's plain-text .nowline format, and convert Gantt charts and timelines from Mermaid, MS Project, Excel, Google Sheets or CSV into it. Use when the user asks for a roadmap, timeline, release plan or Gantt chart, mentions a .nowline file, or wants a project plan or spreadsheet turned into one.
---
```

No `allowed-tools`: hosts must ask the user to approve a skill that grants permissions, and the skill needs none beyond the tools the user already approved.

### SKILL.md body

At most 5 KB. Sections, in order:

1. **Before writing.** Call `get_capabilities` once for the themes, icons, locales and templates; call `get_reference` (condensed) for syntax; call `get_examples` with a name when a pattern is needed. Never guess a keyword the reference doesn't list.
2. **Write.** The handful of rules models get wrong, each one checked against `validate_roadmap` when the body is written (not invented here): the `nowline v1` header, two-space indentation, `.nowline` text and never JSON as `source`.
3. **Validate and fix.** Render every `.nowline` file you write or are pointed at, by `path`: `render_roadmap` validates and draws in one call; on `ok: false`, fix by `NL.E####` code using the diagnostic's `suggestion`, then render again. Read the returned layout `insights`, which say what reflowed. Use `render_roadmap` with `review: true` for a final visual check.
4. **Present.** `render_roadmap` is the default presentation. On MCP Apps hosts, point the user at the preview's Download button (all formats and the .nowline source). With no preview, `export_roadmap` produces the artifact, and only sometimes a file ([`mcp.md` § Structured output](./mcp.md#structured-output)): with a configured root folder, `pdf`, `xlsx`, `pptx` and `png` are saved there and the result names the path; without one they come back inline, and `svg`, `html`, `mermaid` and `msproj` come back inline as text by default, to present as a downloadable artifact; `delivery: "file"` or an `output` name writes them instead. Say a file was saved only when the result returns a path. For a tall roadmap in `pdf` or `pptx`, `pdf: { pages: "auto" }` and `pptx` split it onto several pages or slides so text stays readable; `pdf.minTextSize` and `pptx.minTextSize` (points, 1 to 24; defaults 6 and 8, from `get_capabilities`) set how small that text may print, and `pdf.minTextSize` is an error without `pages: "auto"`. For a deck, `format: "pptx"` with `pptx: { pageSize: "google", margin: "title-only" }` (`"widescreen"` for PowerPoint), `background: "none"` and `pageBreak` to start a slide at chosen swimlanes; `share_roadmap` only when the user asks for a link.
5. **Files.** `list_roadmaps`, `read_roadmap`, `create_roadmap`, `update_roadmap` and `delete_roadmap` take paths inside the server's roots. When a path fails with `NL.MCP.OUT_OF_ROOT`, the tools that take `source` (`validate_roadmap`, `render_roadmap`, `export_roadmap`, `share_roadmap`, `convert_roadmap`) can take the text instead. The file tools have no substitute: say the file is outside the folder the server can reach and how to point it at the project (`--root`, or `nowline --mcp-install`); never report the operation done.
6. **Convert.** Read `references/conversions.md` for the source format, write the `.nowline`, then run section 3.

Sections 3 and 4 restate the server `instructions`. They must agree: a PR that changes one changes the other.

## Skill over MCP

`@nowline/mcp` serves the same folder:

- **Bundled at build.** A prebuild step reads `plugins/nowline/skills/roadmap/**` into a generated module, so the npm package serves the skill without the repo. The server builds the catalog once, at module load (`src/skills.ts`: `SkillsExtension.load(memorySkillFiles(files), …)` with `strict: true`), and `createMcpServer` attaches it to each server before connecting. The SDK computes the manifest (SHA-256 digest and size per file) from the served bytes. See [`mcp.md` § Skills](./mcp.md#skills).
- **URIs.** `skill://roadmap/SKILL.md`, `skill://roadmap/references/conversions.md`.
- **Cache hints.** `cacheScope: "public"`, `ttlMs: 86400000`. Content changes only with the package version.
- **Approval.** Claude Code binds an "Allow this version" approval to the manifest, so any byte change asks again in manual modes. Edits to the skill land deliberately, not as drive-by wording tweaks.
- **`--no-skills`.** A new flag on `npx @nowline/mcp` and `nowline --mcp` (and `skills: false` on `createMcpServer` for embedders) leaves the extension off. The plugin's `.mcp.json` and `mcp.json` pass it, so a plugin user in Claude Code gets the plugin skill once instead of the same skill from two channels. Registrations from `nowline --mcp-install` and hand-written configs don't pass it: those users have no plugin skill. Older servers ignore unknown flags, so the plugin config is safe across versions.
- **Claude Desktop `.mcpb`.** Serves the skill; Claude Desktop doesn't load MCP skills from Desktop extensions today. Harmless.

### Protocol prerequisite

The Skills extension is declared in `server/discover`, which exists only in protocol revision `2026-07-28`. `@nowline/mcp` spoke only the 2025 protocol before m2: `start.ts` connected a `StdioServerTransport`, and the SDK serves `2026-07-28` only through `serveStdio(factory)` and `createMcpHandler(factory)`, which m2 below moves both transports to. Two things break silently on a `2026-07-28` connection, because `getClientCapabilities()` returns `undefined` when there is no `initialize`:

- **Path roots** ([`mcp.md` § Path roots](./mcp.md#path-roots)). `createWorkspaceRoots` sees no `roots` capability and falls back to `process.cwd()`, and `listRoots()` would throw: a `2026-07-28` server can't send the client a request. Roots are deprecated in `2026-07-28` (SEP-2577) but keep working through the deprecation window (twelve months at least): the server asks with a multi round-trip request (`inputRequired` with an embedded `roots/list`), and the client answers on its retry. `notifications/roots/list_changed` is removed (SEP-2575), so nothing tells the server the roots changed. Policy for the window: `--root` wins, as today. Otherwise, when the request's client capabilities advertise `roots`, the first tool call that needs a path asks for them by multi round-trip, and a stdio process caches the answer for its life (a stdio process serves one client). Otherwise, cwd. On 2025 connections roots work as today. The stateless HTTP transport keeps `--root`, else cwd, as it does today. When the window closes, configuration is the replacement: a tool parameter would let the model widen its own sandbox, so none is added.
- **MCP Apps detection** (`server.ts`, `io.modelcontextprotocol/ui`). An Apps host would be treated as a plain host and sent the full inline SVG/PNG the lean result exists to avoid. The check reads the client's capabilities from the request (`ctx.mcpReq.envelope`) instead.

## Testing

- **Folder lint** (`packages/integration-tests`): `name` equals the directory name; `description` is 1024 characters or fewer; no `allowed-tools`; every file is text, 100 KB or less, 400 KB or less in total; `SKILL.md` is 5 KB or less.
- **One source**: the catalog the server serves has the same files, byte for byte, as `plugins/nowline/skills/roadmap/`.
- **Smoke** (`packages/mcp/test/mcp.smoke.test.ts`): a client negotiating `2026-07-28` sees the extension in `server/discover` and can `skills/list`, `skills/get` and `resources/read` every file; with `skills: false` the extension is absent. The existing suite also runs against `2026-07-28`, not only the 2025 handshake.
- **Plugin config**: `mcp-metadata.test.ts` asserts both plugin manifests pass `--no-skills`.
- **Inspector**: `make mcp-inspector-smoke` adds the Inspector CLI's skill verification.
- `make mcp-claude-e2e` can't cover skills over MCP: Claude Code doesn't load them under `claude -p`.

## Implementation

Three PRs, one per milestone. m1 and m2 are independent; m3 needs both. Each merges to `main` on its own; the release waits for all three and the m4.16 review of `main`. Steps carry their [tier](https://github.com/GaryRudolph/public/blob/main/plugins/personal/skills/personal-standards/standards/plan-execution.md#tiers); commit subjects start with the step ID (`m2.s3 ...`).

### m1 - Plugin skill

Runs in one session on Sonnet high.

- **s1 `[exec]` Write SKILL.md** per [Contents](#contents). Check every DSL rule the body states against `validate_roadmap`; keep sections 3 and 4 consistent with the server `instructions`.
- **s2 `[fast]` Move the conversion guide** to `references/conversions.md`; point `bundle-resources.mjs` and the `nowline://conversions` source link in [`mcp.md`](./mcp.md#resources) at it.
- **s3 `[exec]` Folder lint** per [Testing](#testing), shown failing on a broken fixture first.
- **s4 `[exec]` Plugin wiring and docs.** Confirm both plugin formats discover `skills/` without a manifest entry; update `plugins/nowline/README.md`; `added` changelog fragment.

### m2 - Serve protocol 2026-07-28

Opus high for s1; s2 to s6 go to one Sonnet high subagent with s1's note as its brief.

- **s1 `[deep]` Design note: both protocol eras.** From the SDK source (`serveStdio`, `createMcpHandler`, `ctx.mcpReq.envelope`, the legacy path), decide how `createMcpServer` becomes the shared factory, how roots and MCP Apps detection read the era and capabilities per request, what `--port` does with 2025 clients, and where each harness starts a plugin's stdio server (Open questions 3).
- **s2 `[exec]` Bump the MCP SDK** (`server` / `client` / `core` 2.4.0, `node` 2.1.2, `ext-apps` 2.1.0), fallout only.
- **s3 `[exec]` Move both transports** to `serveStdio` and `createMcpHandler`, the DNS-rebinding guard still in front.
- **s4 `[exec]` Per-request capabilities** for roots and MCP Apps detection, per s1.
- **s5 `[exec]` Test both eras**, with regressions for the lean Apps result and for roots on 2026: asked once by multi round-trip, never by a pushed `roots/list`, and `--root` still winning.
- **s6 `[exec]` Specs and changelog.** [`mcp.md`](./mcp.md) § Path roots, § Transport, § Branding, § Harness coverage.

### m3 - Skill over MCP

Runs in one session on Sonnet high, after m1 and m2 merge.

- **s1 `[exec]` Serve the catalog**: bundle the skill folder at prebuild and attach `SkillsExtension` per [Skill over MCP](#skill-over-mcp).
- **s2 `[exec]` `--no-skills`** on `@nowline/mcp` and `nowline --mcp` ([`cli.md`](./cli.md)), `skills: false` on `createMcpServer`.
- **s3 `[fast]` Plugin configs pass `--no-skills`**, asserted in `mcp-metadata.test.ts`.
- **s4 `[exec]` Skill tests** per [Testing](#testing).
- **s5 `[exec]` Docs and changelog**: [`mcp.md`](./mcp.md) gains a Skills section; `packages/mcp/README.md`; close the Open questions answered along the way.

## Non-goals

- More than one skill, until the one description demonstrably mis-triggers.
- Scripts or executables in the skill.
- Replacing the MCP prompts, resources or `instructions`: clients without skills still need them.
- Serving the skill from anywhere but this repo and `@nowline/mcp` (the [OSS boundary](../AGENTS.md#oss-boundary-invariant) holds; the hosted Nowline server may serve its own).

## Open questions

1. **Does Claude Code load server skills on a 2025 connection?** The ordering question is moot (m2 merged before m3), and Claude Code probes `2026-07-28` first, so it matters only for a host that connects over 2025. The server declares the extension on both eras (tested). Still unchecked against a real Claude Code: no `claude` binary with skills-over-MCP on the runner.
2. **Do Codex, Copilot CLI and Grok Build namespace plugin skills?** If one shows the bare name `roadmap` and it collides with another plugin's skill in practice, rename to `nowline-roadmap` everywhere. m1 found that Claude Code's plugin reference namespaces every component under the plugin name, and that the Agent Plugins standard (agent-plugins.org) says only that skills live in `skills/`; neither the standard's page nor the other harnesses' docs say how they namespace, so this stays open until someone tries one.
3. **Where does each harness start a plugin's stdio server, and does it answer roots by multi round-trip?** Decided for m2 (the plugin manifests gain no `--root`: none can name the user's project in a harness-neutral way, so a fixed one would pin every user to one path): Claude Code starts it in the project directory and probes `2026-07-28` before falling back to 2025, so it needs nothing. Codex starts it in the plugin cache (0.164.0), sends an empty roots list, and is served by `nowline --mcp-install codex` as before; whether it negotiates `2026-07-28` (reported opt-in from 0.147.0) or answers roots by multi round-trip is unverified. **Still open: Copilot CLI**, whose server working directory is undocumented and not checkable without a `copilot` binary. Recorded in [`mcp.md` § Plugin bundle](./mcp.md#plugin-bundle); re-check Codex and Copilot CLI when a runner has them.

## References

- [Agent Skills specification](https://agentskills.io/specification)
- [Skills extension](https://modelcontextprotocol.io/extensions/skills/overview) and [full spec](https://github.com/modelcontextprotocol/ext-skills/blob/main/specification/beta/skills.mdx)
- [MCP `2026-07-28` changelog](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/specification/2026-07-28/changelog.mdx)
- [TypeScript SDK: supporting `2026-07-28`](https://ts.sdk.modelcontextprotocol.io/v2/migration/support-2026-07-28.md)
- [Claude Code: use skills from MCP servers](https://code.claude.com/docs/en/mcp#use-skills-from-mcp-servers)
