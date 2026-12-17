# r3 incremental review: findings

- Kind: incremental
- Range: a5287055ac8da4a7312d2e780f3aff5ff648547d..6a3c9d2f2b5e1a033c48c26dbf024091cfc4bda1 (72 commits, 37,114 insertions, 4,551 deletions)
- Repo: lolay/nowline
- Follows: r1 (full, at a528705); r2 is an estate row whose register lives in nowline-workspace
- Slices: 1 `packages/core/`; 2 `packages/layout/`; 3 `packages/renderer/`, `lsp/`, `export-*`, `browser/`, `integration-tests/`; 4 `packages/cli/` (man pages included), `mcp/`, `vscode-extension/`, `nowline-action/`, `embed/`, `preview-shell/`; 5 `.github/`, `scripts/`, `ops/`, `Makefile`, `triage.yaml`. Slices 1 and 2 run over the 8,000-line cap only because of their tests (about half of each); they were kept whole so each reviewer read a package's code with its tests.
- Reviewers: correctness per slice (fresh Agent reviewers with the correctness prompt, at `high` because the range holds `[study]` commits; the harness's `/code-review` takes one target, so each slice got a reviewer over `git diff a528705..6a3c9d2 -- <paths>`), then drift, tests and duplication across the whole range; Opus, high, fresh context, severity floor low
- Verifier: two fresh verifier instances (split by area, one pass), Opus, high. 34 reviewer findings merged to 29 candidates (5 duplicates across reviewers: the `break.md` swimlane text was raised by three); dropped 3 (r3 K28 owner-glyph duplication, all copies agree and the cleanup isn't trivial; K29 text diagnostics hide warnings, intended per `specs/cli.md:417`; the inline-date half of K7, a documented known gap in `specs/scheduler-unification.md:403` and `specs/rendering.md:990`); folded 1 into an open r1 finding (CONTRIBUTING's pnpm pin, now cited under r1.f32); 0 re-rated
- Accepted, not raised again: none

Locations are at 6a3c9d2. Every behavior finding was reproduced by its reviewer or the verifier with the CLI built at 6a3c9d2 (`packages/cli/dist/index.js`), or with an in-process MCP client; doc findings were confirmed by reading both the doc line and the code.

## correctness

### r3.f1 - MCP `render` and `export` overwrite any `.md`, `.html` or `.xml` file in the root with another format, and are marked read-only

- Severity: medium
- Dimension: correctness (security)
- Kind: decision
- Location: `packages/mcp/src/path-guard.ts:22` at 6a3c9d2
- Evidence: #253 limits writes to `OUTPUT_EXTENSIONS = ['.svg', '.png', '.pdf', '.html', '.md', '.xml', '.xlsx']` but never compares the extension with the format being written: `guardPath(args.output, roots, OUTPUT_EXTENSIONS)` (`server.ts:861-866` for `render`, `:1122-1128` for `export`) is the only check before `fs.writeFile`. The default `delivery:"file"` path (`:1072-1085`) is `<root>/<roadmapId><ext>`, so `roadmap readme` with `format:"mermaid"` writes `readme.md`, which is `README.md` on a case-insensitive filesystem. Both tools are annotated `readOnlyHint: true` (`server.ts:753`, `:1005`; `specs/mcp.md:116`), and harnesses tend to auto-approve read-only tools. `specs/mcp.md:83` only requires "an export extension".
- Verified: an in-process MCP client ran `render {path:"r.nowline", format:"svg", output:"README.md"}`, which replaced `README.md` with SVG, and `export {format:"png", output:"notes.html"}`, which wrote PNG bytes to `notes.html`.
- Recommendation: options: (a) the output extension must match the format (svg `.svg`, png `.png`, pdf `.pdf`, html `.html`, mermaid `.md`, msproj `.xml`, xlsx `.xlsx`, through the existing `FORMAT_EXT` table at `server.ts:1073`), else `NL.MCP.INPUT`, and drop `readOnlyHint` on `render` and `export`; (b) (a) plus refusing to overwrite an existing `.md`, `.html` or `.xml` without an `overwrite: true` argument; (c) document today's behavior. Recommended: (a).
- Status: fixed
- Resolution: lolay/nowline#320 (5209772): decided (a), `assertOutputMatchesFormat` on render and export output; both tools drop `readOnlyHint` for `destructiveHint` (r5 fix review)

### r3.f2 - Wave-order checks ignore an item's `after:<swimlane>` and `before:<swimlane>`, so an impossible wave order validates and renders past its strip

- Severity: medium
- Dimension: correctness
- Kind: fix
- Location: `packages/core/src/language/waves-order.ts:228` at 6a3c9d2
- Evidence: #314 made a lane id in `after:`/`before:` schedule, but `evaluateWaveOrder`'s placement walk (`:228-269`) registers only items, groups and parallels in `byId`, so `resolve(ref)` returns undefined for a lane id and the reference loop (`:300-330`) drops it: no WV10 lower bound, no WV11 cap. With waves `found` and `build`, lane `platform` holding `item p duration:2w wave:build`, and lane `other` holding `item x duration:1w wave:found after:platform`, `--dry-run` exits 0 with no diagnostic, while `after:p` gives `NL.E1103` ("x could never start"). The render draws `x`, a `found` member, after `p` and past the `found` strip. The include resolver's merged scopes call the same function.
- Verified: reproduced with the CLI; `tests/swimlane-references.nowline`, the only fixture with lane references, has no waves.
- Recommendation: give each named swimlane a slot (start at its first child's start, end after its last child, like a group with no wave) so `resolve` finds it, and add WV10 and WV11 tests with `after:<lane>` and `before:<lane>`.
- Status: fixed
- Resolution: lolay/nowline#322 (fc1b7d0): `evaluateWaveOrder` gives named lanes a slot; tested (r5 fix review)

### r3.f3 - A break's `after:` or `before:` naming a person, label, team, size, status, footnote or the roadmap is silently a no-op

- Severity: medium
- Dimension: correctness
- Kind: fix
- Location: `packages/core/src/language/breaks.ts:442` at 6a3c9d2
- Evidence: `checkReferences` (`:442-475`) relies on `unresolvedReferences`, which treats any declared id as resolved (`references.ts:47`), and BK7 checks only floating milestones and `before:<enclosing>`. Layout can't resolve the id, so per decision 29 the break collapses. `person sam`, then `item a duration:6w` with `break after:sam duration:2w` indented under it, validates with exit 0 and renders an SVG byte-identical to the file without the break; `after:<label>` does the same. `specs/break.md` §3.3 and `specs/dsl.md:332` list the allowed targets, and BK7's rationale is that "an ignored term leaves the pair underdetermined, so it is an error".
- Verified: reproduced with the CLI; `after:2w` on the same break does change the SVG.
- Recommendation: report `NL.E1205` with a new reason (`not-schedulable`, en and fr) when the target is none of item, group, parallel, swimlane, milestone, anchor or wave, add the break to `erroredBreaks`, and add a test.
- Status: fixed
- Resolution: lolay/nowline#322 (fc1b7d0): a non-target break reference is NL.E1205 or NL.W0711 (r5 fix review)

### r3.f4 - An item, group, parallel, milestone or swimlane's own `after:`/`before:` accepts ids no scheduler reads, and Mermaid writes them as task ids

- Severity: medium
- Dimension: correctness
- Kind: decision
- Location: `packages/core/src/language/references.ts:47` at 6a3c9d2
- Evidence: `NL.E0302` passes any id from `declarations(file, { roadmap: true })` (`referenceableIds`, `ast-walk.ts:165`): the roadmap and every person, team, label, size, status and footnote. The schedulers resolve only work, lanes, anchors, milestones and waves (`layout/src/schedule.ts:359-372`), and only a wave's `after:` gets a kind check (`NL.E1106`). `person sam` then `item b after:sam` or `milestone m after:sam` exits 0 with no diagnostic; the chart ignores the term, and the Mermaid export writes `after sam` (`export-mermaid/src/index.ts:664` passes unknown ids through), so a milestone whose only term is `sam` lands on the day Mermaid renders. This is the silent-no-op class #314 removed for lane ids, and the exporter half is the r1.f14 class. The validator half predates the range.
- Verified: reproduced with the CLI (`--dry-run`, `-f mermaid`).
- Recommendation: options: (a) one core predicate for schedule targets (work, swimlane, anchor, milestone, wave), used by the validator for a new error like `NL.E1106`, and by both exporters to drop non-targets; (b) the same predicate, but a warning, so files that render today keep rendering; (c) document the no-op. Recommended: (b) for the validator and the exporter filter from (a), since a new error would stop renders that work today; the Owner can promote it to an error later.
- Status: fixed
- Resolution: lolay/nowline#322 (fc1b7d0): decided (b), `isScheduleTarget` drives NL.W0709; Mermaid and MS Project drop non-targets (r5 fix review)

### r3.f5 - A forward reference to work with a fractional duration lands up to a day early, depending on lane order

- Severity: medium
- Dimension: correctness
- Kind: fix
- Location: `packages/layout/src/schedule.ts:597` at 6a3c9d2
- Evidence: engine C keeps fractional working-day offsets (effort `1w` at `capacity:2` is 2.5 days), but `recordSpans` stores each span as UTC-midnight `Date`s (`pointAt`, `endAt`), and `dateAtWorkingIndex`/`spanEndDate` floor fractions (`working-calendar.ts:150`). Engine A reads a forward reference through `aheadEdgeX` (`start-rules.ts:90`), which projects the floored `Date`, while a backward reference reads A's own fractional edge. With `size med effort:1w`, lane `web` holding `item ship duration:1w after:build` and lane `platform` holding `item build size:med capacity:2`, `ship` is drawn at x=149; swap the lanes and it is at x=153, where engine C puts it. A `before:` cap's overrun tail moves the same way (x=148 against x=152). `specs/dsl.md:1319` says moving a swimlane never changes a date.
- Verified: reproduced against the built layout; the verifier saw the lane-order shift for both `after:` and `before:`, but not a spurious `NL.I1003`. Fixtures with forward references point at whole-day work, so no committed render is expected to move.
- Recommendation: carry the working-day offsets on `ScheduledSpan` (`startDay`/`endDay`) and have `aheadEdgeX` project them the way engine A projects its own edges (`scale.advanceX`, or `originX + day * ppd` under `hide`); add a `forward-refs` test with a fractional duration compared in both lane orders.
- Status: fixed
- Resolution: lolay/nowline#318 (b38f5b7): fractional `startDay`/`endDay` projected as engine A does; tested (r5 fix review)

### r3.f6 - A loop that needs a soft `before:` edge to close is reported as a circular dependency and fails the render

- Severity: medium
- Dimension: correctness
- Kind: decision
- Location: `packages/core/src/language/dependency-graph.ts:336` at 6a3c9d2
- Evidence: `findCycles` reports a loop through an implicit edge whenever one of its explicit edges is an `after:`, even when it also needs a `before:` edge to close. `hasScheduleLoop` (`:362`) drops `before:` edges, so layout finds no loop. Lane `before:` (#298) and lane ids as targets (#314) make it easy to hit: `swimlane design before:build` holding `item polish after:api`, with `api` in lane `build`, fails with "Circular dependency detected: polish → api → build → design → polish". The group form fails the same way. This is what `specs/dsl.md:1483` rule 25 says literally, but it contradicts "a `before:` is soft" (dsl.md "Lane order is presentation"); #314's description saw it and kept it.
- Verified: reproduced with the CLI, lane and group forms.
- Recommendation: options: (a) report a loop only if it survives with `before:` edges removed (the graph `hasScheduleLoop` uses), so a loop that needs a `before:` becomes the overrun it already draws, and edit rule 25; (b) keep the error but word it as an unmeetable `before:`; (c) keep it. Recommended: (a).
- Status: fixed
- Resolution: lolay/nowline#324 (51507b7): decided (a), `findCycles` searches the schedule graph without `before:` edges (r5 fix review)

### r3.f7 - Mermaid task ids equal to a gantt tag word (`active`, `done`, `crit`, `milestone`, `vert`) lose their id, so `after` chains fall back to the render day

- Severity: medium
- Dimension: correctness
- Kind: fix
- Location: `packages/export-mermaid/src/index.ts:582` at 6a3c9d2
- Evidence: `assignTaskIds` (#262) keeps an explicit id as written (`:607-609`) and slugs a title (`:611-613`) without avoiding Mermaid's tag words. Mermaid's ganttDb strips every leading field that is a tag before reading `[id, start, duration]`, so the id becomes a tag. `item active`, `item crit`, `milestone done after:crit` exports `Crit path :crit, after active, 5d` and `Done :milestone, done, after crit, 0d`: both `after` targets name no task. `examples/waves-program.nowline:18` (`milestone done`) loses its id today, a title-only `item "Milestone"` slugs to `milestone`, and `export-mermaid.test.ts:65` pins the broken output (`'Done :milestone, done, 2026-03-15, 0d'`). The file header (`:36-43`) and README promise every `after` id is declared. Distinct from r1.f11, which is about task names.
- Verified: reproduced with the CLI; checked against Mermaid's ganttDb `getTaskTags`.
- Recommendation: treat tag words (case-insensitive) as taken in `assignTaskIds`, alias an explicit id that equals one (`done-2` and up, checked against `taken`), use the alias everywhere the id is written, and test that `item done` and `milestone milestone` keep their `after` chains.
- Status: fixed
- Resolution: lolay/nowline#319 (4062bdf): tag-word ids are aliased; `tag-word-ids.test.ts` (r5 fix review)

### r3.f8 - A break with a zero-working-day pause draws a gap over the weekend under `non-working:show`

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `packages/layout/src/break-windows.ts:207` at 6a3c9d2
- Evidence: under `show`, engine A's stop is an exclusive end (the Saturday x) and the resume is the snapped Monday x, so `gt(resume, t)` (px) opens a window. Engine C compares working days and collapses the break, as `specs/break.md` §4.2 says. `build duration:3w` with `break after:mocks before:review` (mocks ends Friday, review starts Monday) draws two stretches and a connector over the weekend with no "Paused" line; under `hide` it draws one bar.
- Verified: reproduced; `tests/break-stress.nowline`, the only `show` fixture with breaks, has no zero-day pauses.
- Recommendation: compare the gap in working days on engine A's axis (`axis.workBetween(t, resume) > 0`), merge stretches whose gap holds no working day, and add a `show` case to `break-stretches.test.ts`.
- Status: fixed
- Resolution: lolay/nowline#318 (b38f5b7): a gap opens only when the resume is past `axis.advance(t, 0)`; tested (r5 fix review)

### r3.f9 - The validator's BK6 walk advances the wave on a break layout treats as errored, so it reports a false `not-later`

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `packages/core/src/language/breaks.ts:540` at 6a3c9d2
- Evidence: `evaluateBreaks` (`:540-548`) skips only `!pairKnown` breaks, while `breakStatus` (`:389-403`) skips every `erroredBreaks` break, as decision 27 says. With waves `found`, `build`, `launch` and `item a duration:6w wave:found` holding `break after:0w before:launch` then `break after:1w before:build`, the output is `NL.E1203` on `0w` (right) plus a cascade `NL.E1204` claiming the work before the second break is in `launch` (wrong: layout ignores the first break).
- Verified: reproduced with the CLI.
- Recommendation: use `erroredBreaks(item, lookup)` as `evaluateBreaks`'s skip set.
- Status: fixed
- Resolution: lolay/nowline#324 (51507b7): the BK6 walk skips errored breaks; tested (r5 fix review)

### r3.f10 - `description:` written as a property is still silent on `symbol` and `color` lines

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `packages/core/src/language/validator/symbols.ts:53` at 6a3c9d2
- Evidence: #295 made `description:` as a property warn `NL.W0700` on every entity. `symbols.ts:52-55` and `COLOR_DECLARATION_KEYS` (`value-tables.ts:124-129`) whitelist the key, so `symbol rocket unicode:"R" description:"x"` and `color brand light:#123456 description:"y"` draw nothing. The symbol case predates the range (0a3e5fc); the color key list is new in it (a3548c1). `specs/dsl.md:378` says the property form warns.
- Verified: reproduced with the CLI.
- Recommendation: treat a `description` property key on both lines like the other entities do (`NL.W0700`), and reword dsl.md rules 17h and 17p to say "the `description` directive".
- Status: fixed
- Resolution: lolay/nowline#324 (51507b7): `warnDescriptionProperty` on symbol and color lines (r5 fix review)

### r3.f11 - An undeclared `icon:` symbol in an included file is never reported, though the matching color case is

- Severity: low
- Dimension: correctness
- Kind: decision
- Location: `packages/core/src/language/include-symbols.ts:58` at 6a3c9d2
- Evidence: `include-symbols.ts:58-71` checks only the root, while `checkIncludedColors` (`include-colors.ts:107-147`) walks every child. A child whose style has `icon:nosuchsym bg:nosuchcolor` reports only `NL.E0801` from the root; validated alone, the child also reports `NL.E0811`. `specs/dsl.md:1518` (Include rule 17) lists colors for included files but not symbols, so the spec leaves the gap open.
- Verified: reproduced with the CLI.
- Recommendation: options: (a) check symbols in included files with the same walk and deferral as colors (rules 17k and 17r are written as twins); (b) state in Include rule 17 that symbols aren't checked there. Recommended: (a), reusing the color walk rather than adding another copy (r3.f23).
- Status: fixed
- Resolution: lolay/nowline#324 (51507b7): decided (a), included symbols checked on the shared config-references walk; tested (r5 fix review)

### r3.f12 - LSP completion leaves swimlane ids out of `after:` and `before:`

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `packages/lsp/src/providers/completion.ts:47` at 6a3c9d2
- Evidence: `REF_KEY_TO_KINDS.after` and `.before` omit `swimlane`, so `item ship after:` offers no lane id, though #314 made lane ids valid there (`specs/dsl.md:282`). `completion.test.ts:6-32` still asserts the exclusion.
- Verified: read; `item b after:web` validates at 6a3c9d2.
- Recommendation: add `swimlane` to both sets, exclude the item's own lane (a loop), and flip the test.
- Status: fixed
- Resolution: lolay/nowline#322 (fc1b7d0): `after`/`before` completion includes swimlanes (r5 fix review)

### r3.f13 - The agent-deep and agent-exec plan gate trusts the newest `## Plan` from any org member, read-only ones included

- Severity: low
- Dimension: correctness (security)
- Kind: decision
- Location: `.github/agent-prompts/agent-deep.md:26` at 6a3c9d2 (also `agent-exec.md:26`)
- Evidence: #251 gave the verdict gate an `admin`/`write` permission check (`verdict-author-gate.sh:67-71`), because association "alone also admits read-only org members and collaborators". The plan gate in both prompts trusts `OWNER`, `MEMBER` or `COLLABORATOR` and takes "the most recent" trusted plan, so a read-only org member can post a `## Plan` after the bot's and have it pinned as the plan of record and handed to Copilot. The check is a prompt instruction, and the result is a Copilot PR a maintainer still reviews, so the impact is bounded.
- Verified: read both prompts and the gate script; `lolay` is an organization with public members.
- Recommendation: options: (a) accept only a plan from `github-actions[bot]` (what `agent-plan.md` posts) or from an author whose collaborator permission is `admin` or `write`, the same check `verdict-author-gate.sh:67-71` runs (association alone isn't enough, and the `agent-verdict:` first line can be copied by anyone); (b) accept only plans by the login that fired the label event, or `github-actions[bot]`; (c) take the oldest trusted plan after the last label event. Recommended: (a).
- Status: fixed
- Resolution: lolay/nowline#329 (47c2dbd): decided (a), a `plan_gate` job accepts only the bot or an admin/write author (r5 fix review)

### r3.f14 - Four fixtures added in the range never render in `make build` or on the review gallery

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `scripts/lib/render-manifest.mjs:153` at 6a3c9d2
- Evidence: `tests/README.md:81` says a new fixture needs a `TESTS` entry; `tests/container-before-caps.nowline` (#291), `tests/entity-links.nowline` and `tests/entity-owners.nowline` (#294) and `tests/entity-owner-styles.nowline` (#304) have none, and only the last has a `tests/README.md` row. Link tiles, owner styles and container caps never appear on review.nowline.dev, and nothing catches the omission, three PRs running.
- Verified: diffed the manifest against `tests/*.nowline`; the other unlisted files are include children or excluded on purpose (`grammar-properties`).
- Recommendation: add the four entries and README rows, and a `scripts/test/` check that every `tests/*.nowline` is in `TESTS` or an explicit include-child list.
- Status: fixed
- Resolution: lolay/nowline#321 (2b24cd4): the four fixtures are in the render manifest; `tests-manifest.test.mjs` gates it (r5 fix review)

### r3.f15 - `nowline --mcp --port N` on a busy port prints a raw stack and exits 1

- Severity: low
- Dimension: correctness
- Kind: fix
- Location: `packages/cli/src/commands/mcp.ts:27` at 6a3c9d2
- Evidence: `startMcpServer` now rejects on the listener's `error` event (`mcp/src/start.ts:758-760`); `mcpHandler` maps only `InvalidPortError` to a `CliError`, so `EADDRINUSE` reaches `handleError`, which prints the stack and returns 1, the man page's validation-error code. AGENTS.md requires a `CliError` with the right `ExitCode`.
- Verified: reproduced with a port held open.
- Recommendation: map listen errors to `CliError(ExitCode.OutputError, 'nowline: cannot listen on 127.0.0.1:<port>: <reason>')`, with a CLI test that occupies the port.
- Status: fixed
- Resolution: lolay/nowline#320 (5209772): a busy port is `CliError(OutputError)`; tested for mcp and serve (r5 fix review)

## tests

### r3.f16 - The MCP root sandbox from #253 is untested on `convert` paths, `delete` through a link, `export` and `list` outside the root, directory-link logos and multiple roots

- Severity: low
- Dimension: tests
- Kind: fix
- Location: `packages/mcp/test/root-sandbox.test.ts:144` at 6a3c9d2
- Evidence: `convert` with `to:"nowline"` is the only tool that calls the guard itself, with `['.json']` (`server.ts:1286-1297`), and no test passes it a `path`. #253 claims `delete` unlinks only the link, but no test deletes through a link out of the root (`server.ts:631-639`). The out-of-root write is tested for `render` only, not `export` (`:1126`); `list {directory}` outside the roots is untested (`:676`); the outside-logo case uses a file symlink and skips where those aren't allowed, though a junction would run everywhere; every test uses one root, so `includePolicyFor`'s per-root confinement (`path-guard.ts:105-108,125-133`) is unpinned; the `convert to:json` case (`:341-342`) asserts only that a marker is absent.
- Verified: read the tests against the code.
- Recommendation: add those cases to `root-sandbox.test.ts`, and assert `NL.E0208` on the convert case.
- Status: fixed
- Resolution: lolay/nowline#320 (5209772): `root-sandbox.test.ts` covers the listed paths (r5 fix review)

## drift

### r3.f17 - `break.md` still says a break may not name a swimlane and that a lane reference adds no edge

- Severity: low
- Dimension: drift
- Kind: fix
- Location: `specs/break.md:84` at 6a3c9d2 (and the BK8 row at `:242`)
- Evidence: `:84` lists break targets "(not a swimlane, §5 BK7)" and `:242` says a lane reference "adds no edge (BK7 reports it)". Decision 52 (`:584`), `:85`, `:168`, `:220`, `specs/dsl.md:332` and `dependency-graph.ts:229-247` all say the opposite since #314. Raised by three reviewers.
- Verified: read both.
- Recommendation: drop the parenthetical at `:84`, and say in the BK8 row that a lane reference is an edge to the lane's end or start, as a group's is.
- Status: fixed
- Resolution: lolay/nowline#317 (a330edc) (r5 fix review)

### r3.f18 - The wave-only group rule is stated five different ways, and the canonical spec misses two conditions

- Severity: low
- Dimension: drift
- Kind: fix
- Location: `specs/dsl.md:249` at 6a3c9d2
- Evidence: `group-node.ts:83-89` draws nothing for a group only when the roadmap has waves and the group has no title, has `wave:`, no own `style:`, no footnote naming it and no owner (the default included). #287 added the footnote condition and #294 the owner one, each updating some statements: `rendering.md:696` and `waves.md:173`/`:1053` are complete, but `dsl.md:249` omits the footnote, `dsl.md:664` and `rendering.md:744` omit both, `rendering.md:50` omits the owner, `nowline.5` (en and fr) omits the footnote, and the `waveOnly` comment at `layout/src/types.ts:788-793` omits both.
- Verified: read every statement against the code.
- Recommendation: state the full rule in each place, or point each at `rendering.md` § Wave-only groups.
- Status: fixed
- Resolution: lolay/nowline#317 (a330edc): the full rule is in `dsl.md`, `rendering.md`, both `nowline.5` (r5 fix review)

### r3.f19 - `architecture.md` says export-core uses core for types only, but it now imports core at runtime

- Severity: low
- Dimension: drift
- Kind: fix
- Location: `specs/architecture.md:80` at 6a3c9d2
- Evidence: the graph draws `exportcore -.->|types| layout & core`; #296 added `import { withDefaultProps } from '@nowline/core/internal'` to `export-core/src/ast-helpers.ts:7`, a runtime import, so every exporter now loads core.
- Verified: read both.
- Recommendation: draw a solid `exportcore --> core` edge and keep the dotted `layout` edge.
- Status: fixed
- Resolution: lolay/nowline#317 (a330edc) (r5 fix review)

### r3.f20 - `ide.md` doesn't mention `break` completion, hover or snippets

- Severity: low
- Dimension: drift
- Kind: fix
- Location: `specs/ide.md:48` at 6a3c9d2
- Evidence: #299 added `break` completion under an item (`lsp/src/providers/completion.ts:98-153`), a break hover and the `break` and `item-break` snippets, and its extension changelog fragment claims them; `ide.md`'s Autocomplete and Hover rows don't mention `break`.
- Verified: read both; the reviewer's companion claims (`on:` anchors, `none` completion) are already covered by `ide.md:48` and were dropped.
- Recommendation: add `break` to the Autocomplete and Hover rows.
- Status: fixed
- Resolution: lolay/nowline#317 (a330edc) (r5 fix review)

### r3.f21 - `rendering.md`'s MS Project row doesn't say `after:<swimlane>` links to the lane's summary task

- Severity: low
- Dimension: drift
- Kind: fix
- Location: `specs/rendering.md:772` at 6a3c9d2
- Evidence: #314 made `after:<lane>` a predecessor link to the lane's summary task (`export-msproj/src/index.ts:216-222`) and updated the Mermaid bullet (`:991`) but not the MS Project row.
- Verified: read both.
- Recommendation: add "`after:` a swimlane links to its summary task" to the row.
- Status: fixed
- Resolution: lolay/nowline#317 (a330edc) (r5 fix review)

### r3.f22 - `mcp.md` lists four `schema` output fields; the tool returns six

- Severity: low
- Dimension: drift
- Kind: fix
- Location: `specs/mcp.md:100` at 6a3c9d2
- Evidence: the row lists `{ directiveKeys, entityTypes, itemPropertyKeys, breakPropertyKeys }`; `schemas.ts:104-111` and `server.ts:1526-1533` also return `configKeywords` (which gained `color` in #284) and `calendarDeclarationKeys`. #299 rewrote the row without them, and `color` is discoverable only through `configKeywords`.
- Verified: read both.
- Recommendation: list all six fields.
- Status: fixed
- Resolution: lolay/nowline#317 (a330edc) (r5 fix review)

## duplication

### r3.f23 - Each "check X in included files" PR copied the include walk

- Severity: low
- Dimension: duplication
- Kind: fix
- Location: `packages/core/src/language/include-references.ts:38` at 6a3c9d2
- Evidence: the same `seen` set and recursive walk over `edges.get(abs)` appear at `include-references.ts:38` and `:150`, `include-breaks.ts:43`, `include-colors.ts:106`, `include-values.ts:114` and `include-waves.ts:333`, each hand-building the same coded diagnostic record. The edge filters differ on purpose (ignore, `!participates`, none, deferred ignore), so nothing disagrees today; the next rule has to pick and copy the right variant.
- Verified: read all six.
- Recommendation: one `forEachIncludedFile(rootAbs, edges, { edgeFilter, skipUnparsed }, visit)` helper and one diagnostic builder.
- Status: fixed
- Resolution: lolay/nowline#327 (ca149b5): one `forEachIncludedFile` and one `codedResolveDiagnostic` (r5 fix review)

### r3.f24 - #307 left dead copies of the value tables and `isIdentifier`

- Severity: low
- Dimension: duplication
- Kind: fix
- Location: `packages/core/src/language/validator/tables.ts:51` at 6a3c9d2
- Evidence: `property-values.ts:46-56` rebuilds `NON_WORKING_VALUES`, `STYLE_PROP_ENUMS`, `CALENDAR_MODES` and `COLOR_NAMES` and redefines `isIdentifier`; the `tables.ts` copies (`:51`, `:62`, `:66`, `:68`) and `support.ts:52` `isIdentifier` are no longer imported anywhere. The identifier regex has six copies, and `lsp/src/providers/completion.ts:61,228` redeclares `COLOR_KEYS` and `BREAK_KEYS` that core exports.
- Verified: searched every package for imports.
- Recommendation: delete the dead exports, import the shared sets and one `isIdentifier`, and have the LSP import the key lists from core.
- Status: open
- Resolution: r5 fix review: lolay/nowline#324 (51507b7) claimed partial; the dead tables and `isIdentifier` are gone, but the identifier regex has five copies (`property-values.ts:62`, `include-symbols.ts:21`, `include-colors.ts:22`, `convert/printer.ts:372`, `lsp/src/providers/rename.ts:113`) and `property-values.ts:54` rebuilds `COLOR_NAMES`

### r3.f25 - `schedule.ts` doubled into one 600-line closure, and the start rule is copied five times

- Severity: low
- Dimension: duplication
- Kind: fix
- Location: `packages/layout/src/schedule.ts:252` at 6a3c9d2
- Evidence: the file went from 468 to 959 lines; `scheduleRoadmap` runs from `:252` to `:860` with the walker and the wave pass nested as closures. `after.length > 0 ? Math.max(floor, ...after.map(resolveAfterDay)) : floor` is copied at `:421`, `:504`, `:521`, `:555` and `:574`, and `makeWalker` is rebuilt three times only to reach `resolveAfterDay` for milestones.
- Verified: read the file at both ends of the range.
- Recommendation: hoist the start rule into one helper now; move the walker and the wave-pass driver to their own module when the next scheduling change lands.
- Status: fixed
- Resolution: lolay/nowline#318 (b38f5b7) one start-rule helper; lolay/nowline#387 (aac900c) split the walker and waves out, `schedule.ts` is 433 lines (r5 fix review; #318's claim said partial)
