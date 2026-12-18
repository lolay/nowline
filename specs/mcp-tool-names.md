# Nowline MCP tool names and the OSS/Pro contract

## Overview

`@nowline/mcp` names its tools with bare verbs (`validate`, `render`, `read`, `create`) and kebab-case (`list-themes`). Every comparable diagram server names tools in snake_case `verb_noun` form that says what the tool acts on (`save_diagram`, `get_screenshot`, `create_view`). This spec renames the OSS tools to that form. It also writes down the contract between this server (Nowline Local) and the hosted server (Nowline), which this repo owns and the hosted side follows.

**Milestone:** m4.17. Depends on m4.8 (`@nowline/mcp`) and m4.16 (the `roadmap` skill names the tools). Source: decision r1.f5 of the r1 estate review (lolay/nowline#245).

**Status:** done. s1 (the rename) in lolay/nowline#385; s2 (remove the aliases #385 added) in lolay/nowline#388. The two ship in one release, so no release ever carries an alias.

## Why rename

- **Bare verbs have no subject.** `read`, `list`, `create`, `update` and `delete` say nothing about what they touch. A user running both connectors gets two `create` tools, one writing a local file and one saving to the cloud, told apart only by the server prefix. `create_roadmap` and a clear description carry the meaning on their own.
- **Peers agree on the form.** Figma (`get_design_context`, `create_new_file`), Excalidraw (`create_view`, `read_me`), draw.io (`create_diagram`, `get_drawio_reference`), Mermaid Chart (`display_mermaid`, `save_diagram`) and Miro (`board_create`, `content_search`) all use snake_case. MCP itself does not mandate a format; [SEP-986](https://modelcontextprotocol.io/community/seps/986-specify-format-for-tool-names) proposes one and lists snake_case as the common choice.
- **The Figma model fits.** Figma's desktop server and remote server use the same names where they overlap, and the remote server is a superset. That is the relationship between Nowline Local and the hosted Nowline server.

Peer tool lists, as of 2026-12: [Figma](https://developers.figma.com/docs/figma-mcp-server/tools-and-prompts), [Excalidraw](https://claude.com/connectors/excalidraw-app-demo), [draw.io](https://github.com/jgraph/drawio-mcp), [Mermaid Chart](https://claude.com/connectors/mermaid-chart), [Miro](https://developers.miro.com/docs/miro-mcp-tools).

## Naming rules

1. snake_case, `verb_noun`.
2. A tool that acts on a roadmap ends in `_roadmap` (`_roadmaps` for a collection).
3. A tool that returns reference data starts with `get_` (one payload) or `list_` (one vocabulary).
4. No two tools in either server share a name unless they share a meaning (see the contract categories).

## The contract

This repo owns the contract. The hosted server's own spec refers to this section and does not restate it. The hosted server is a **superset** of the local one: every tool here exists there, and it adds cloud tools.

The hosted server has two tiers on one URL. **Anonymous:** it serves the "same" tools to anyone, with no account, by running the released CLI in hosted mode ([`specs/mcp.md`](./mcp.md) § Hosted mode). **Signed in:** it serves the "redefined" tools and its own Pro-only tools only behind a sign-in that the host triggers lazily, on the first call to one of them. A free user therefore never signs in, and a Pro user never reconnects.

Each OSS tool is in one of two categories:

- **Same.** Works on `source` and returns a result. Its only local-file inputs are optional (`path`, and `output` or `delivery: "file"` on the tools that write); the hosted server removes them and keeps everything else. It serves the tool under the same name, anonymously, accepts every remaining OSS argument with the same meaning, and returns the same result shapes. It may add optional arguments (such as an `id` to render a saved roadmap) but never removes or reinterprets one other than those file arguments. The OSS `inputSchema` and `outputSchema` (published by `tools/list` of the released `@nowline/mcp`) are the reference it conforms to.
- **Redefined.** Works on local files by `path`. The hosted server is remote and cannot see the user's disk, so it keeps the name and gives it the cloud meaning behind sign-in: the same operation on a cloud roadmap addressed by `id`. It owns those arguments, and serves none of these tools anonymously.

A Pro-only tool takes a name no OSS tool uses, and is served only behind sign-in.

| Purpose | Today | New name | Category | Hosted server |
|---|---|---|---|---|
| Check source | `validate` | `validate_roadmap` | same | same |
| Draw in chat | `render` | `render_roadmap` | same | same |
| Export a file format | `export` | `export_roadmap` | same | same (returns bytes; it writes no local file) |
| Download from the preview | none | `export_roadmap_file` | same | same; app-only (`_meta.ui.visibility: ["app"]`), hidden from the model: the preview's Download calls it with `{source, format}` and the view's optional `now`, `from`, `until`, `theme`, `nonWorking` (`export_roadmap`'s own), and passes the embedded file to the host |
| Text and AST JSON | `convert` | `convert_roadmap` | same | same |
| Option vocabulary | `capabilities` | `get_capabilities` | same | same |
| One vocabulary each | `list-themes`, `list-icons`, `list-locales`, `list-formats`, `list-templates` | `list_themes`, `list_icons`, `list_locales`, `list_formats`, `list_templates` | same | same |
| DSL reference | `reference` | `get_reference` | same | same |
| Example roadmaps | `examples` | `get_examples` | same | same |
| DSL key vocabulary | `schema` | `get_schema` | same | same |
| Portable link | `share` | `share_roadmap` | same | same; may add an optional `id` to link a saved cloud roadmap |
| Library | `list` | `list_roadmaps` | redefined | the caller's cloud roadmaps |
| Open one | `read` | `read_roadmap` | redefined | by `id` |
| Save a new one | `create` | `create_roadmap` | redefined | in the cloud; the agent asks the user before saving |
| Save changes | `update` | `update_roadmap` | redefined | by `id` |
| Remove | `delete` | `delete_roadmap` | redefined | by `id` |
| Find | none | none | Pro only | `search_roadmaps`, behind sign-in |

`share_roadmap` moved from redefined to same: it builds its link entirely on the client from `source`, and only its `path` input is local. Its output is a markdown link as the text content (`[Open "<title>" in Nowline](<url>)`), and `structuredContent` gains `markdown` beside `shareUrl`. `export_roadmap`'s and `render_roadmap`'s file delivery (`output`, `delivery: "file"`) writes to the local disk, and every "same" tool's `path` reads it; the hosted server drops those arguments and returns the bytes inline instead. That is the one exception to "accepts every OSS argument", and `--no-local-files` makes the local server produce exactly that schema (15 tools: the "same" rows above).

Out of scope here: the server display names and registry ids (`specs/releasing.md` § MCP publishing artifacts), resources, prompts and the skill's own name.

The one app-only tool, `export_roadmap_file`, is listed by `tools/list` like any other (`visibility` is metadata a host applies); a host that honours it never offers it to the model. It is in the "same" category: it works on `source`, takes no file argument (no `path`; the options it shares with `export_roadmap` mean the same), and the hosted server serves it as is. It was added after the rename: the milestone's counts above (19, 14) are the rename's, and the lists now are 20 and 15.

**When OSS adds a tool**, it is in the "same" category unless it touches local files, and the hosted server picks it up. A new tool takes a name under the rules above.

## Migration

Pre-1.0, so a minor release carries the change.

The plan was two releases: rename with deprecated aliases, then remove the aliases in the next minor. The alias release was skipped because there were no users of the old names yet. #385 added the aliases and m4.17 s2 removed them before a release was cut, so the rename ships alone: each tool is registered once, under its new name, and the old names (`render`, `list-themes`, and so on) do not exist in any release. A prompt or allowlist that names one (`mcp__nowline__render`) changes to the new name (`mcp__nowline__render_roadmap`); the changelog says so.

## Changes

The worker greps for every old name; this list is the known set at the time of writing, not a substitute for the grep.

- `packages/mcp/src/server.ts`: the 19 tool registrations (18 `registerTool`, plus `registerAppTool` for render), the server `instructions` text, and tool descriptions that mention other tools. `_meta.ui.resourceUri` stays on the render tool.
- `packages/mcp/src/prompts.ts`, `capabilities.ts`, `diagnostics.ts`, `ui/payload.ts`: tool-name references.
- `packages/mcp/scripts/mcp-claude-e2e.mjs` (`--allowedTools mcp__nowline__validate,mcp__nowline__render`) and `verify-mcpb-staging.mjs`.
- `packages/mcp/README.md`. (`manifest.json` lists no tools today; check it still doesn't.)
- `plugins/nowline/skills/roadmap/` (`SKILL.md` and `references/`): about 22 tool-name mentions.
- Specs: `specs/mcp.md` (the Shared tool contract and Additional OSS tools tables become one table that points here; the annotations table; every prose mention), `specs/releasing.md` (the hard rule "Tool names stay identical across OSS and Pro" becomes "The OSS/Pro tool contract is `specs/mcp-tool-names.md`"), `specs/agent-skill.md`, `specs/architecture.md`, `specs/cli.md`, `specs/rendering.md`, `specs/working-calendar.md`. Leave `specs/handoffs/` and `CHANGELOG.md` history alone.
- `.changelog/`: one fragment with a `changed` block (the rename, and that the old names are gone).

## Testing

- A test asserts the exact `tools/list` name set: the 20 names (19 plus the app-only `export_roadmap_file`) and nothing else. It fails if a tool is added or renamed without updating it.
- The existing suites (`mcp.smoke.test.ts` and the others under `packages/mcp/test/`) pass with the new names; update their call sites, not their assertions.
- `make pre-push`, plus the MCP harness gate CI runs.

## Implementation

### s1 - Rename with aliases [exec] (done, lolay/nowline#385)

The rename, aliases (removed again by s2), tests, skill, specs and changelog above, in one PR. Review tier [study]: it changes the published tool contract.

Done when (as written for s1; s2 later removed the aliases, see its Done when below): `tools/list` returns the new names and the aliases; the name-set and alias tests pass; no old name remains outside the alias registration, the changelog fragment, `CHANGELOG.md` history and `specs/handoffs/`; `specs/mcp.md` and `specs/releasing.md` state the contract by pointing here; `make pre-push` is green; the PR is merge-ready.

### s2 - Remove the aliases [fast] (done, lolay/nowline#388)

Done without waiting for a release: the Owner decided there are no users of the old names, so there is no alias release and s1 and s2 ship together. Deleted the alias registration (`tool-names.ts` and its call in `server.ts`), the alias test cases, and the `deprecatedAliases` list in `scripts/expected-tools.json`; edited the pending changelog fragment instead of adding a `removed` block, because the aliases were never released.

Done when: `tools/list` returns only the new names and `make pre-push` is green.
