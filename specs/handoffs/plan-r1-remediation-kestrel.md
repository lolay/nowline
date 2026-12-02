# Plan: r1 remediation

Source: lolay/nowline#259, register `specs/reviews/2026-11-04-r1-full-findings.md` at 874ad9a (Status and Resolution lines as left by the r3 fix review, lolay/nowline#316). Decisions walked with the Owner in `specs/handoffs/walk-r1-decisions-kestrel.md`.
Queue set: `r1-remediation-kestrel`
Status: planned; cards queued, nothing started

## Verification at 874ad9a

All 16 open items still hold; none dropped.

- r1.f6: third-party actions still tag-pinned (`softprops/action-gh-release@v3` at `release.yml:290`, `oven-sh/setup-bun@v2` at `build.yml:143` and `ci.yml:258`, `korthout/backport-action@v4`); the `lolay/homebrew-tap` checkout (`release.yml:217`) has no `persist-credentials: false`; `Makefile:298,346-347` run `mcpb@latest`, `vsce` and `ovsx` through `npx --yes`; `publish-mcp.yml:167` runs an unpinned `brew install mcp-publisher`.
- r1.f11: #319 (4062bdf) fixed the leading keyword, date and `%` cases (claim `specs/reviews/r1/f11.md`, partial). `escapeTaskName` (`export-mermaid/src/index.ts:887`) still drops `:` and `,` instead of writing entities, and no test runs a real gantt parser.
- r1.f17: kernel `pngScale ?? 2` (`export/src/index.ts:522`, `export-png/src/index.ts:117`); `cli.md:104`, `help.ts:78` and the VS Code setting say 1; `buildCliArgs` omits `--scale` at 1 (`cli-runner.ts:295`). Determinism hashes pass `pngScale: 2` explicitly, so the gate is unaffected by the default.
- r1.f18: `copy-svg` still writes `state.svgString` from the font-pinned preview (`preview-shell/src/mount.ts:1054`).
- r1.f19: blocks still render from `os.tmpdir()` (`markdown-mode.ts:144`); `-t` always passed (`cli.ts:107`); `embed.md` Action inputs table lacks `now` and `args`.
- r1.f26: narrowed by #253 (MCP uses `realpath`); the CLI (`render.ts:364`, `:616`) and VS Code (`in-process.ts:59`, `render-pipeline.ts:144`) copies are lexical; `guessMime` is still copied three times; `render-asset-root.test.ts` asserts no refusal.
- r1.f27: `EXAMPLES` lists 8 of the 26 files under `examples/`; both tests still compare against `print(parse(original))`.
- r1.f28: `scripts/changelog.py` (382 lines) has no tests; `release-cut.test.mjs` checks exit codes only.
- r1.f29: narrowed: `_resetWasmInit` is now used by `export-matches-preview.test.ts`. The extension smoke still only activates; `buildCliArgs` is untested; the Action pack cell only runs `test -s dist/index.cjs` (`build.yml:314`).
- r1.f31: #323 (2d842b5) refreshed zod and undici and added weekly `lockFileMaintenance` (claim partial). No `make audit` target exists.
- r1.f12, f13, f14, f21, f22, f23: see the walk file; each re-read and still true. r1.f14 reproduced without waves: `item y after:fl` (floating `fl`) exits 0 with no diagnostic and Mermaid writes `after fl w`. Since r1, `pageSize` moved into `@nowline/config`'s `SURFACE_OPTION_SPECS` (r1.f21 is half-way), and r3.f4's fix added the `isScheduleTarget` filter that r1.f14 reuses.

## Decisions (Owner, 2026-12-02)

- r1.f12: exit 2 (`InputError`) when the default output resolves to the input's real path, every format; an explicit `-o` naming the input stays allowed.
- r1.f13: remove `label` and `name` from the `scale` block in `dsl.md`, `examples/` and `tests/`; the validator warns `NL.W0700` when either appears (S2). No render changes.
- r1.f14: apply S2: `NL.W1101` fires in every roadmap, not only with waves (WV12 widened), and Mermaid and MS Project drop floating-milestone terms through r3.f4's schedule-target filter, counted as lossy.
- r1.f21: implement: the remaining export option specs move into `@nowline/config`; the extension resolves export settings over the rc layer (settings read through `inspect`, untouched defaults unset), reports bad rc values like the preview's width row, and `buildCliArgs` passes only explicit settings.
- r1.f22: precedence flag, then env, then rc (rc leaves the flag layer); an explicit headless (`--headless`, `NOWLINE_HEADLESS`, MCP's `headless: true`) beats env and rc, the CI-without-TTY heuristic does not; document the env vars, the CI rule and `--use-system-fonts` in `cli.md`, both `nowline.1` pages and the VS Code `fonts.*` descriptions; fix the stale default text.
- r1.f23: make export-html, -mermaid, -msproj and -xlsx browser-safe (Node font resolver behind a Node-only subpath, `Buffer` and `process` guarded, the four added to `BROWSER_FORMATS`); pdf stays Node-only and the specs say so.

Planner's calls, not walked (the Owner can override on the plan comment):

- r1.f17: the default is 1 everywhere (what `cli.md`, `--help`, both man pages and the VS Code setting already say); the kernel default changes, and MCP keeps whatever its spec and tests require by passing its scale explicitly.
- r1.f31: `make audit` runs as its own step in CI's canonical Linux cell rather than inside `make ci`, so `make pre-commit` stays offline-safe.
- r1.f28: a release cut whose fragments render to nothing fails instead of writing an empty heading.

## Shape

13 PRs, all `[exec]` (Sonnet 5.5, high). No `[deep]` step survived: every design choice is decided above, and each build has a pattern to copy. Four PRs are ordered; the other nine can start now.

| Card | Findings | Waits on | Why the wait |
| --- | --- | --- | --- |
| 1 | r1.f17, r1.f21 | | |
| 2 | r1.f22 | 1 | 1 moves the font option specs into `@nowline/config`; 2 changes how they layer |
| 3 | r1.f19 | | |
| 4 | r1.f29 | 1, 3 | the Action smoke covers markdown mode with a relative include (3); `buildCliArgs` tests land with 1 |
| - | r1.f18 | | |
| - | r1.f26 | | |
| - | r1.f23 | | |
| - | r1.f13, r1.f14 | | |
| - | r1.f11 (rest) | | |
| - | r1.f12 | | |
| - | r1.f27 | | |
| - | r1.f28 | | |
| - | r1.f6, r1.f31 (rest) | | |

Expect textual conflicts, not logical ones, between parallel PRs in `export-mermaid` and `export-msproj` (r1.f23, r1.f13/f14, r1.f11), `vscode-extension/src/export/in-process.ts` (1, r1.f26) and `cli/src/commands/render.ts` (1, r1.f12, r1.f26): merge `main` in when GitHub reports one.

None is a visual change: every `examples/` and `tests/` render should stay byte-identical. A PR whose render changes stops and follows AGENTS.md "Visual changes".

## Execution

Recommended: one new session per PR, Sonnet high, each running its own short plan in that session (rule 1, direct-sized). Cards queued from this session; numbered cards wait on their prerequisites' `Queue:` lines.

## PRs

### 1 - VS Code export options and the PNG default (r1.f17, r1.f21)

#### s1 - [exec] One PNG default of 1
Kernel default to 1 (`export/src/index.ts:522`, `export-png/src/index.ts:117`); MCP passes its scale explicitly where its spec or tests need 2; a CLI test on the IHDR width with no `--scale`.

#### s2 - [exec] Export option specs into `@nowline/config`
Move `orientation`, `margin`, `defaultFormat`, `fontSans`, `fontMono`, `headless`, `useSystemFonts` from `CLI_OPTION_SPECS` (`cli/src/cli/options.ts:78`) beside `SURFACE_OPTION_SPECS`; the CLI keeps its behaviour.

#### s3 - [exec] Resolve VS Code export settings over the rc
`readExportSettings` reads through `inspect`; rc values fill unset settings unless `nowline.ignoreRcFile`; bad rc values reported like the preview's width row; `pickExportTarget` pre-selects `defaultFormat`; `buildCliArgs` passes only explicit values, `--scale` included; unit tests for `buildCliArgs` and the resolution; `ide.md` matches.

### 2 - Font precedence (r1.f22), after 1

#### s1 - [exec] Flag, env, rc; explicit headless wins
rc `fontSans`/`fontMono` leave the flag layer; `resolveFonts` takes rc as a layer below env; explicit headless beats env and rc, the CI heuristic does not; tests for each order, MCP's headless with `NOWLINE_FONT_SANS` set included.

#### s2 - [exec] Document it
`cli.md` (options list, `--use-system-fonts`, env vars, CI rule, line 496's "one environment input"), `man/nowline.1` and `man/fr/nowline.1`, the VS Code `fonts.*` descriptions, `export-core/README.md`.

### 3 - Action markdown mode (r1.f19)

#### s1 - [exec] Render each block from the markdown file's directory
Temp file beside the markdown file (or stdin with that `cwd`), so `.nowlinerc`, `include` and `logo:` resolve as in file mode; `-t` only when `theme` is given; tests; `embed.md` gains `now` and `args`.

### 4 - Bundle smokes (r1.f29), after 1 and 3

#### s1 - [exec] VS Code export smoke
Extend `smoke-extension.mjs` to run the bundled export command for PDF and PNG and check magic bytes (and the PNG width at scale 1).

#### s2 - [exec] Action smoke
Run `node dist/index.cjs` with `INPUT_*` set and the built CLI on `PATH`, file mode and markdown mode with a relative include; wire it into a make target and `build.yml`'s pack cell, modeled on `mcp/scripts/verify-mcpb-staging.mjs`.

### Copy SVG through the kernel (r1.f18)

#### s1 - [exec] `onCopySvg` host hook
An `onCopySvg` hook in preview-shell like `onCopyPng`; the extension exports through the kernel and writes with `vscode.env.clipboard.writeText`; a regression test that the copied SVG carries the kernel's font stack.

### One asset-root guard (r1.f26)

#### s1 - [exec] `readAssetUnder(root)` with real paths
One Node-only helper (a `./node` subpath of `@nowline/export`, or beside the include policy) that resolves real paths, plus one exported `guessMime`; used by the CLI (render and `--serve`), MCP and both VS Code paths; tests refusing `../x`, an absolute path, a sibling with the root as prefix and a symlink out, and accepting `sub/x`.

### Browser-safe exporters (r1.f23)

#### s1 - [exec] Node resolver behind a subpath; guards
export-core's main entry stops re-exporting the Node resolver (Node-only subpath, modeled on `./fonts`); `Buffer` (`export-xlsx`) and `process` (`export-msproj`) guarded; Node consumers (CLI, MCP, export-pdf, export-png) import the subpath.

#### s2 - [exec] Gate and docs
html, mermaid, msproj and xlsx join `BROWSER_FORMATS`; an esbuild `--platform=browser` check for each; `architecture.md` and `export-determinism.md` say pdf is Node-only.

### Warn on silently ignored terms (r1.f13, r1.f14)

#### s1 - [exec] `scale` `label`/`name` removed and warned
Out of `dsl.md` and `examples/long`, `product`, `nested`, `tests/grammar-properties`, `nested-both-headers`; `NL.W0700` on either key; LSP completion and the TextMate grammar checked; renders byte-identical.

#### s2 - [exec] `NL.W1101` everywhere; exporters drop floating-milestone terms
WV12's "in a roadmap with waves" scope lifted for floating-milestone references (spec rows and S2 example updated); Mermaid's `expandAfter` and MS Project drop them through `isScheduleTarget`'s path and count them as lossy; tests with and without waves.

### Mermaid task names, the rest (r1.f11)

#### s1 - [exec] Entities and a real parser test
Write `:` and `,` (and `%` where a comment could start) as Mermaid entity codes instead of dropping them; a test that runs Mermaid's own gantt parser on the escaped names if it loads in Node without a DOM, else say why in the claim.

### Don't overwrite the input (r1.f12)

#### s1 - [exec] Exit 2 on a default-output collision
When the default output's real path equals the input's, throw `CliError` with `ExitCode.InputError` naming `-o`; explicit `-o` unchanged; tests; `cli.md` and both man pages.

### Round-trip fidelity (r1.f27)

#### s1 - [exec] Every example and fixture, against the original AST
Glob `examples/**/*.nowline` and `tests/*.nowline`; assert the original's AST equals the printed text's, positions stripped, with property order and `labels:[x]` as `labels:x` normalized; fold the `custom-colors` special case into the glob.

### `changelog.py` tests (r1.f28)

#### s1 - [exec] Release cut, notes and check under test
Node tests in `scripts/test/` spawning `python3 scripts/changelog.py` on a temp repo, like `release-cut.test.mjs`: both changelogs gain the version heading with the fragment's entry, `make release-notes` prints it, `check` on a bad fragment, an in-place edit versus a new entry, and `--require`; a cut whose fragments render to nothing fails.

### Release supply chain (r1.f6, r1.f31 rest)

#### s1 - [exec] Pin what runs beside secrets
SHA-pin third-party actions with Renovate keeping digests; `persist-credentials: false` on the tap checkout, token passed only to the push; the publish cell installs the lockfile and runs locked `vsce` and a pinned `ovsx` devDependency; pin `mcpb` and `mcp-publisher`.

#### s2 - [exec] `make audit`
`pnpm audit --prod --audit-level high` behind a `make audit` target, run as its own step in CI's canonical Linux cell.
