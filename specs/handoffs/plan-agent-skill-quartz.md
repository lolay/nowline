# Plan: m4.16 agent skill and MCP protocol 2026-07-28

Spec: [`specs/agent-skill.md`](../agent-skill.md). Milestone: m4.16 in [`specs/milestones.md`](../milestones.md).

Status: tagged, not started. Spec PR not yet opened (branch `claude/charming-wright-rkqh2s`).

Release: held until m1, m2 and m3 have all merged to `main` and `main` has had its m4.16 review. Each milestone merges on its own PR; none needs to be releasable alone.

## Shape

Creates:
- `plugins/nowline/skills/roadmap/SKILL.md` — the skill itself; nothing existing holds it
- `plugins/nowline/skills/roadmap/references/conversions.md` — moved from `packages/mcp/resources/conversions.md` (a move, not a copy)
- `packages/integration-tests/test/agent-skill.test.ts` — folder lint and one-source checks; no existing test covers the plugin's skills (guess: may fold into `mcp-metadata.test.ts`)
- `.changelog/<branch-slug>.txt` — one fragment per milestone PR (three)

Modifies:
- `packages/mcp/scripts/bundle-resources.mjs`
- `packages/mcp/package.json`
- `pnpm-lock.yaml`
- `packages/mcp/src/start.ts`
- `packages/mcp/src/http.ts`
- `packages/mcp/src/server.ts`
- `packages/mcp/src/workspace-roots.ts`
- `packages/mcp/src/index.ts`
- `packages/mcp/test/mcp.smoke.test.ts`
- `packages/mcp/test/workspace-roots.test.ts`
- `packages/mcp/test/http.test.ts`
- `packages/mcp/scripts/inspector-smoke.mjs`
- `packages/mcp/README.md`
- `packages/cli/src/cli/args.ts`
- `packages/cli/src/cli/help.ts`
- `packages/integration-tests/test/mcp-metadata.test.ts`
- `plugins/nowline/.mcp.json`
- `plugins/nowline/mcp.json`
- `plugins/nowline/README.md`
- `specs/mcp.md`
- `specs/cli.md`
- `specs/agent-skill.md`

## Execution

Recommended: three plans, one per milestone and one PR each, run as three sessions rather than under `personal-plan-orchestrate`. One repo; m1 and m2 are independent chains, m3 follows both. Each milestone is a day or less of single-repo work against a written spec, which [Driver fit](https://github.com/GaryRudolph/public/blob/main/plugins/personal/skills/personal-standards/standards/plan-execution.md#driver-fit) says to run directly: orchestrate's per-wave parent turn, review subagent and handoff would cost more than the `[exec]` waves they wrap, and splitting each milestone across workers produces more code than one session would. The parallelism is between milestones, so it comes from starting m1 and m2 as separate sessions, not from a driver.
- m1: this session, Sonnet high. 4 steps, 1 prospective wave (s2 `[fast]` folds into `[exec]`), direct-sized (rule 1).
- m2: this session with subagents, Opus high (s1 `[deep]` stays here). 6 steps, 2 prospective waves (rule 5).
  - s1 stays here: the design note that the rest applies.
  - s2 to s6 -> one Sonnet high subagent: the design note is the brief, and the work is applying it across the package.
- m3: this session, Sonnet high. 5 steps, 1 prospective wave (s3 `[fast]` folds into `[exec]`), direct-sized (rule 1).
- After m3 merges: a `[deep]` review of `main` for m4.16 (Opus high), then the release.

Runner-up: `personal-plan-model-tiers` for m2 if you want to drive the one Opus-to-Sonnet swap yourself; m2 as `this session`, Opus high, if s1's note ends up longer than the code it governs.

No consolidation step: in every milestone the code changes sit in one wave.

Chosen: three sessions, m1 Sonnet high, m2 Opus high with a Sonnet high subagent for s2 to s6, m3 Sonnet high (2026-12-03). m1 and m2 start now, stacked on the spec PR; m3 queued as a card after both. Queue set: `agent-skill-quartz`.

## m1 - Plugin skill

#### s1 - [exec] Write SKILL.md

Write `plugins/nowline/skills/roadmap/SKILL.md` to [`agent-skill.md` § Contents](../agent-skill.md#contents): the frontmatter as specified, the six body sections, 5 KB or less. Check every DSL rule the body states against the `validate` tool (or `nowline` on a scratch file); state nothing the reference doesn't. Keep sections 3 and 4 consistent with the server `instructions` in `packages/mcp/src/server.ts`.

#### s2 - [fast] Move the conversion guide

`git mv packages/mcp/resources/conversions.md plugins/nowline/skills/roadmap/references/conversions.md`. Point `packages/mcp/scripts/bundle-resources.mjs` (the read and its header comment) at the new path, and the `nowline://conversions` source link in `specs/mcp.md` § Resources. `nowline://conversions` serves the same bytes.

#### s3 - [exec] Folder lint

Add the folder lint from [`agent-skill.md` § Testing](../agent-skill.md#testing) to `packages/integration-tests`: `name` equals the directory, `description` 1024 characters or fewer, no `allowed-tools`, text files only, 100 KB per file, 400 KB total, `SKILL.md` 5 KB or less. Make it fail on a deliberately broken fixture before it passes on the real folder.

#### s4 - [exec] Plugin wiring and docs

Confirm Claude Code and the Agent Plugins format both discover `skills/` with no manifest entry; add one to `plugin.json` / `.claude-plugin/plugin.json` only if a format requires it (and keep `mcp-metadata.test.ts` green). Update `plugins/nowline/README.md` (Layout, and what the skill does). Add an `added` changelog fragment. Record the answer to open question 2 in the spec if you find it.

## m2 - Serve protocol 2026-07-28

#### s1 - [deep] Design note: both protocol eras

Read the SDK's `serveStdio`, `createMcpHandler`, `ctx.mcpReq.envelope` and its legacy path in `@modelcontextprotocol/server` 2.4.0, then write a short design note (in the PR description or `specs/mcp.md`) deciding: how `createMcpServer` becomes a factory both entry points share; how the roots policy in [`agent-skill.md` § Protocol prerequisite](../agent-skill.md#protocol-prerequisite) reads the era per request; how MCP Apps detection reads capabilities per request on both eras; what `--port` does with 2025 clients (`legacy: 'stateless'` vs `'reject'`); and where Claude Code, Codex and Copilot CLI start a plugin's stdio server (open question 3), which decides whether the plugin configs need `--root`.

#### s2 - [exec] Bump the MCP SDK

`@modelcontextprotocol/server`, `client`, `core` 2.4.0, `node` 2.1.2, `ext-apps` 2.1.0. Fix compile and test fallout only; no behaviour change.

#### s3 - [exec] Move both transports

Per s1: stdio through `serveStdio(factory)` in `start.ts`, HTTP through `createMcpHandler(factory)` in `http.ts` with the DNS-rebinding guard still in front. `nowline --mcp` goes through the same `startMcpServer`, so it follows.

#### s4 - [exec] Per-request capabilities

Per s1: MCP Apps detection and the roots policy read the request's era and capabilities. On 2025 connections roots behave as today; on 2026, `--root`, else cwd.

#### s5 - [exec] Test both eras

Run `mcp.smoke.test.ts` against a 2025 client and a `versionNegotiation` client. Add the regressions: an Apps-capable 2026 client gets the lean result; a 2026 client never triggers `roots/list`; HTTP rejects a 2026 POST with missing `Mcp-Method`. Extend `make mcp-inspector-smoke` if the Inspector CLI can pin an era.

#### s6 - [exec] Specs and changelog

Update `specs/mcp.md` § Path roots, § Transport, § Branding (server info in `_meta` on 2026), and the harness table with s1's open-question-3 findings. Add a changelog fragment (`added`: protocol 2026-07-28; `changed` if roots behaviour moves for any client).

## m3 - Skill over MCP

#### s1 - [exec] Serve the catalog

Bundle `plugins/nowline/skills/roadmap/**` at prebuild (extend `bundle-resources.mjs` or a sibling script) and attach `SkillsExtension.load(memorySkillFiles(files), { cacheHint })` in `createMcpServer` before connect, per [`agent-skill.md` § Skill over MCP](../agent-skill.md#skill-over-mcp).

#### s2 - [exec] `--no-skills`

Add `--no-skills` to `npx @nowline/mcp` (`index.ts`, help text) and `nowline --mcp` (`args.ts`, `help.ts`, `specs/cli.md`), and `skills: false` on `createMcpServer`. Default on.

#### s3 - [fast] Plugin configs pass `--no-skills`

Add `"--no-skills"` to `args` in `plugins/nowline/.mcp.json` and `plugins/nowline/mcp.json`; assert it in `mcp-metadata.test.ts`.

#### s4 - [exec] Skill tests

One-source check (served files equal the folder, byte for byte); smoke on a 2026 client (`server/discover` declares the extension; `skills/list`, `skills/get`, `resources/read` every file); `skills: false` leaves it out; the Inspector CLI's skill verification in `make mcp-inspector-smoke`.

#### s5 - [exec] Docs and changelog

`specs/mcp.md` gains a Skills section; `packages/mcp/README.md` documents `--no-skills`; `specs/agent-skill.md` records the answers to open questions 1 to 3 and drops the ones closed; `added` changelog fragment.
