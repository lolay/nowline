# Makefile Reference

The [`Makefile`](./Makefile) is the single source of truth for this repo's
build / test / lint / package / publish command strings. Humans, local agents,
cloud agents, and CI all run the same verbs — the GitHub Actions workflows call
`make <target>`, so a green `make ci` locally runs the same gate CI runs.

`make help` is the fast terminal lookup; this file is the narrative reference.

## Target Dependencies

```mermaid
graph LR
    %% solid = hard prerequisite (make runs the left target first)
    build --> test
    lint --> ci
    build --> ci
    typecheck --> ci
    test --> ci
    perf --> ci
    build_fast["build-fast"] --> ci_platform["ci-platform"]
    build --> gallery

    %% dotted = consumes the left target's output but is not a hard make
    %% prerequisite: typecheck is ordered after build inside ci instead, and
    %% the release artifacts come from a separate CI job (see "Why publish-*
    %% don't hard-depend on build" below)
    build -.-> typecheck
    build -.-> compile
    compile -.-> smoke
    compile -.-> deb
    build -.-> pack
    build -.-> vsix
    pack -.-> publish_npm["publish-npm"]
    vsix -.-> publish_vscode["publish-vscode"]
    build -.-> gallery_collect["gallery-collect"]
    gallery_collect -.-> gallery
    gallery_collect -.-> gallery_publish["gallery-publish"]

    %% standalone
    gallery_serve["gallery-serve"]
    pptx_preview["pptx-preview"]
    gallery_e2e["gallery-e2e"]
    init
    format
    clean
    audit
    lint_workflows["lint-workflows"]
    lint_man["lint-man"]
    bundle_size["bundle-size"]
    bump
    install_mcp_publisher["install-mcp-publisher"]
    release_changelog["release-changelog"]
    release_notes["release-notes"]
    changelog_check["changelog-check"]
    changelog_preview["changelog-preview"]
    release_check["release-check"]
    gh_runs_list["gh-runs-list"]
    gh_runs_watch["gh-runs-watch"]
```

Solid arrows are hard prerequisites — running a target automatically runs
everything to its left (`make ci` runs `lint`, `build`, `typecheck`, `test`,
in that order; `make test` runs `build` first; `make ci-platform` runs
`build-fast` first and never reaches `build`). Dotted arrows mark a softer
relationship: the target consumes another's output but does not hard-depend on
it. `typecheck` reads sibling packages' built `dist/` types, so `ci` orders it
after `build` rather than making every standalone `make typecheck` rebuild.
`publish-npm` publishes the tarballs `pack` produces, but in the release
pipeline that artifact is built in a separate CI job and handed over — see
[Why `publish-*` don't hard-depend on `build`](#why-publish-dont-hard-depend-on-build).

## Targets

### Develop

| Target | Description |
|--------|-------------|
| `help` | List targets, grouped (the default goal) |
| `init` | Install workspace dependencies from the frozen lockfile (`pnpm install --frozen-lockfile`) |
| `build` | Build every package and render `examples/` + `tests/` to SVG (`pnpm build`) |
| `build-fast` | Build every package but skip rendering `examples/` + `tests/` — the inner dev loop (`NOWLINE_SKIP_RENDER=1 pnpm build`) |
| `lint` | Static check: biome lint + format-drift + import organization, no writes (`pnpm check`), then the GitHub Action's flag-parity check (`packages/nowline-action/scripts/check-flag-parity.mjs`: every long CLI flag is an action input of the same name or a listed exception; needs no build) |
| `format` | Auto-fix formatting, lint, and import order (`pnpm check:fix`) |
| `typecheck` | Type-check the packages that opt in (`pnpm typecheck`). Needs a prior `build`: several packages resolve sibling `@nowline/*` types from `dist/` |
| `test` | Run every package's Vitest suite (`pnpm -r test`) and the `node:test` specs under `scripts/gallery/test/` and `scripts/test/` (the latter guards the `engines` floors); depends on `build` |
| `perf` | The wall-clock budget for layout and render (`packages/integration-tests/test/perf.test.ts` through `vitest.perf.config.ts`), run alone: the default Vitest config excludes it, because timings taken while every package's suite shares the cores measure the runner. The last step of `ci`; needs a prior build. It catches only a gross slowdown; repeated work is caught on every cell by the text-measurement count in `packages/layout/test/layout-work.test.ts` ([`specs/ci.md` § Performance checks](./specs/ci.md#performance-checks)) |
| `doctor` | Check the tools in `triage.yaml` (read-only): errors below a floor, warns below a pin. `MODE=default\|release\|ci\|lint` picks the profile; `STRICT=1` adds `triage --strict` so warnings fail, which is how CI's `triage` job runs it on the `.nvmrc` pin |
| `ci` | The full gate: `lint` + `build` + `typecheck` + `test` + `perf`, in that order. The canonical CI cell (`ubuntu-latest`, Node 26) runs this target directly on a clean checkout |
| `ci-platform` | Slim gate for the other build-test cells (`ubuntu-latest` Node 22, macOS, Windows): `build-fast`, then `pnpm -r test` and the script tests. No lint, typecheck, or render: those have never differed by OS or Node version, while every platform bug so far was a Windows path bug that Vitest caught. Calls `pnpm -r test` itself rather than depending on `test`, so it never re-runs the full `build` |
| `pre-commit` | Local alias of `ci`, the full gate |
| `pre-push` | The fast gate to run before each push: `lint` + `build-fast` + `typecheck` + `test-affected` + `bundle-size-affected` + the script tests. It skips the `examples/` + `tests/` render, the suites of packages the branch didn't touch, and the embed bundle-size gate when nothing the embed bundles changed; CI still runs everything on every push |
| `test-affected` | The Vitest suites of the packages changed since `origin/main` (`BASE=<ref>` to compare with another ref) and of every package that depends on them, through `scripts/test-affected.sh`. Docs, `.changelog/`, `specs/` and `.github/` select nothing, except `specs/dsl.md` and `plugins/`, which tests read and so run every suite; any other change outside `packages/` (`examples/`, `tests/`, `scripts/`, the lockfile, a root config) runs every suite, as does a checkout with no `origin/main`. Needs a prior build |
| `bundle-size-affected` | The embed bundle-size gate (`check-size.mjs`, as `bundle-size` runs it) when the branch changed a package the embed bundles (`EMBED_PACKAGES` in the Makefile: core, share-link, layout, renderer, browser, embed) or `pnpm-lock.yaml` since `origin/main` (`BASE=<ref>`), through `scripts/bundle-size-affected.sh`; it skips otherwise, and runs with no `origin/main`. It reads the bundle `build-fast` already built, so it adds about a second. Added after the m4.21 cut escaped to CI over budget because `pre-push` never ran the gate |
| `audit` | Fail on a high or critical advisory in the production dependency tree (`pnpm audit --prod --audit-level high`). Needs the registry, so it is not part of `ci` or `pre-commit`, which stay offline-safe: CI runs it as its own step in the canonical Linux cell. An advisory accepted with a reason is listed under `audit:` in `pnpm-workspace.yaml`, with the reason and when to drop it beside it |
| `gallery` | Render everything (`build`), then `gallery-collect`, then `scripts/gallery/publish.mjs` adds the snapshot to the history in `$(GALLERY_DIR)/data` and regenerates `$(GALLERY_DIR)/site`. Every build belongs to a line: `main`, `pr-<n>` in CI, or locally the current git branch. A `main` build compares against the previous `main` build; a local branch's first build compares against the newest `main` build and later ones against the branch's previous build; a PR build compares against the `main` build at the PR's base sha (else the newest retained `main` ancestor of it). So `make gallery` on `main` and then on a branch shows the branch's render drift. Retention: the newest `GALLERY_KEEP` (default 100) per `main` and local branch line, `GALLERY_KEEP_PR` (default 10) per PR line. `publish.mjs` treats the raw build as untrusted and needs exactly one trust flag: `gallery` passes `--trusted-local` (your own tree, any line; refused under GitHub Actions), while a publishing workflow passes `--pr <n>` (the build must be PR n's) or `--trusted-main` (it must be a `main` build). Open `.gallery/site/index.html`, or use `gallery-serve` |
| `gallery-collect` | Collect only, with no `build` prerequisite: `scripts/gallery/collect.mjs` snapshots the already-rendered SVGs, their sources and the commit into `$(GALLERY_DIR)/raw`. In CI the workflow sets `GALLERY_LINE`, `GALLERY_PR_NUMBER`, `GALLERY_PR_TITLE`, `GALLERY_PR_URL`, `GALLERY_HEAD_REF`, `GALLERY_HEAD_SHA`, `GALLERY_BASE_SHA`, `GALLERY_AUTHOR` and `GALLERY_DATE`, because a PR is checked out as its merge commit; the build's sha is then the PR head |
| `gallery-publish` | CI half of `gallery`, run by `.github/workflows/gallery.yml`: `scripts/gallery/publish.mjs` adds the build in `$(GALLERY_DIR)/raw` (downloaded from the CI run) to the history in `$(GALLERY_DIR)/data` (checked out from the `gallery-data` branch) and regenerates `$(GALLERY_DIR)/site`. `GALLERY_TRUST` is required and comes from the triggering run, never the build: `--pr <n>` or `--trusted-main`. `GALLERY_REPO` (owner/name) and `GALLERY_SHA` (the run's head sha) pin the build to the repository and commit. Every PR line not in `GALLERY_OPEN_PRS` is dropped, so an empty value drops them all except the line just published |
| `gallery-serve` | Serve `$(GALLERY_DIR)/site` over http on every interface at `GALLERY_PORT` (default 8080), so a phone on the same network can browse it; http also enables the pixel diff and per-item history strip, which `file://` blocks |
| `gallery-e2e` | Browser leg for the review gallery, next to `mcp-app-e2e`: publishes a synthetic three-build history with `scripts/gallery`, serves it with `scripts/gallery/serve.mjs`, and drives `gallery.js` in headless Chromium (view settings carried across pages, source toggle, Changed only, history links, Diff pixel count, layout and no horizontal scroll at phone and tablet sizes, range compare). Installs Chromium through Playwright unless `NOWLINE_E2E_CHROMIUM` points at an existing binary. Needs a browser, so it is not part of `make ci` or `make test` |
| `pptx-preview` | The deck as LibreOffice draws it, for a reviewer: `make pptx-preview FILE=tests/style-icons.nowline` renders the file to `.pptx` with the built CLI (`--now $(NOW)`, default `2026-01-05`, so the date line matches the review images) and then to a PNG of the slide with `soffice --headless`, both into `$(PPTX_PREVIEW_DIR)` (default `.scratch/pptx-preview`, gitignored). soffice runs with its own profile under that directory, so it neither waits on nor disturbs an open LibreOffice. Needs a prior `build` or `build-fast` and LibreOffice (`soffice`) on PATH; not part of `ci`. The same conversion backs `packages/export-pptx/test/soffice-smoke.test.ts`, which skips without `soffice` |
| `clean` | Remove build / binary / package artifacts (keeps `node_modules`) |
| `lint-workflows` | actionlint the GitHub Actions workflows (`pnpm lint:workflows`); fails fast without shellcheck on PATH, since actionlint would otherwise skip the `run:` script checks CI does |
| `lint-man` | `mandoc -T lint` every man page at warning level, minus the two warnings translated pages raise for their localized `NAME` section. Needs `mandoc` on PATH (apt `mandoc`; ships with macOS). Not part of `ci`: Windows has no mandoc, so CI runs it in one Linux job |
| `bundle-size` | Build the embed dependency graph (`EMBED_PACKAGES`) and run the CDN bundle-size + `node:*` leak gate. `pre-push` runs the gate through `bundle-size-affected` when one of those packages changed |

### GitHub

Local-only dev tools for monitoring this repo's GitHub Actions runs. Not invoked
by any CI workflow. Requires `gh` on PATH and authentication (`gh auth login`).

| Target | Description |
|--------|-------------|
| `gh-runs-list` | List in-flight Actions runs in this repo (`status != completed`: queued, in_progress, waiting, requested, pending). Columns: status, workflow, branch, event, URL. Tunable via `GH_LIMIT` (default 50). |
| `gh-runs-watch` | Watch each in-flight run until it completes (`gh run watch --compact`). Prints `no active runs` when idle. |

### Release

| Target | Description |
|--------|-------------|
| `compile` | Compile standalone CLI binaries (`TARGET=bun-<os>-<arch>` or `local`; omit for all). Needs Bun and a prior `build`. |
| `smoke` | Smoke-test a compiled binary across every export format (host-derived, or `MATRIX_*` from CI). Runs it only if the host can execute it (same OS and arch, or darwin-x64 under Rosetta) and skips otherwise; under GitHub Actions a skip fails unless `SMOKE_ALLOW_CROSS_TARGET=1`. |
| `smoke-action` | Run the bundled GitHub Action (`node packages/nowline-action/dist/index.cjs`) with `INPUT_*` set and the built CLI on `PATH`, in file mode and in markdown mode with a logo beside the markdown file. Needs a prior build; the `pack-action` cell runs it. |
| `deb` | Build a `.deb` wrapping the compiled binary (`ARCH=amd64\|arm64`) |
| `pack` | Pack the publishable `@nowline/*` npm tarballs into `dist-pack/` (dependency order) |
| `vsix` | Package the VS Code / Cursor extension into a `.vsix` |
| `pack-mcpb` | Bundle `@nowline/mcp` and pack it into `dist-mcpb/nowline.mcpb` with the `@anthropic-ai/mcpb` pinned in the root `package.json` (never `npx`, never `latest`) |
| `install-mcp-publisher` | Install the `mcp-publisher` release pinned by `MCP_PUBLISHER_VERSION` into `MCP_PUBLISHER_DIR` (default `~/.local/bin`), refusing a tarball that doesn't match `MCP_PUBLISHER_SHA256`. Linux amd64 only: it is the CI runner's install for `publish-mcp.yml`. To bump, change the version and copy the new hash from the release's `registry_<version>_checksums.txt`; Renovate does not manage either |
| `bump` | Bump every package version (`LEVEL=patch\|minor\|major`); prints the new version |
| `release-changelog` | Fold every `.changelog/` fragment into a dated `## [X.Y.Z]` section of the `CHANGELOG.md` beside it, then delete the fragments (`VERSION=X.Y.Z`) |
| `release-notes` | Print the body of the root `CHANGELOG.md`'s `[X.Y.Z]` section, the GitHub Release page's text (`VERSION=X.Y.Z`; `LINK_BASE=<url>` makes relative links absolute) |
| `changelog-check` | Validate `.changelog/` fragments; `BASE=<ref>` also fails on new entries in a `CHANGELOG.md`, and `REQUIRE=1` on a branch with no fragment |
| `changelog-preview` | Print the section each `CHANGELOG.md` would gain at the next release |
| `release-check` | Read-only pre-flight for a release, run on `main` (or a `release/v*` line branch) before dispatching the Release workflow: branch, clean tree and `HEAD` equal to the remote, `make doctor MODE=release`, `make changelog-check REQUIRE=1` plus something pending, CI on `HEAD` (the ruleset's required checks), and the secrets in [`specs/releasing.md`](./specs/releasing.md#required-secrets). Prints `PASS`/`FAIL`/`SKIP` per check, then the changelog preview, entry counts, current version and the dispatch command as text (`LEVEL=patch\|minor\|major` fills it in). Never commits, tags, pushes or dispatches; exits non-zero on any `FAIL`. See [`specs/releasing.md` § Pre-flight](./specs/releasing.md#pre-flight) |

### Danger

Remote-mutating targets. Each refuses to run unless its action-specific
`CONFIRM_*` variable is set, and prints what it would touch + how to proceed.
CI sets the variable inline in the release / deploy workflow; a human or agent
running it by hand hits the friction. Excluded from `make ci`.

| Target | Guard | Description |
|--------|-------|-------------|
| `publish-npm` | `CONFIRM_PUBLISH` | Publish the `@nowline/*` tarballs in `dist-pack/` to npmjs.com with `--provenance` (needs the CI OIDC token; `NPM_PROVENANCE=` drops the flag for a run outside CI) |
| `publish-vscode` | `CONFIRM_PUBLISH` | Publish the extension to the VS Code Marketplace + Open VSX (`VSIX=` path). Runs `vsce` and `ovsx` through `pnpm exec` from `packages/vscode-extension`'s devDependencies, so it needs a prior `make init` (the release cell runs one before the tokens are set). `ovsx` reads `OVSX_PAT` from the environment, so the token never appears in a process listing |

Example: `make publish-npm` prints

```
Refusing to run "make publish-npm": Publishes @nowline/* to npmjs.com
This pushes to a remote. Re-run with CONFIRM_PUBLISH=1 (CI sets this in the release/deploy workflow).
```

The guard protects the sanctioned path (`make publish-*`); a raw `npm publish`
still works, so it complements rather than replaces npm-native guards. It is the
friction for the command people and agents actually reach for.

### Why `publish-*` don't hard-depend on `build`

The standard convention chains heavier targets onto lighter gates so they can't
be skipped (`ci: lint build typecheck test`, `test: build`). The guarded
`publish-*` targets are the one deliberate exception in this repo: nowline's
release pipeline builds artifacts **once** in [`build.yml`](./.github/workflows/build.yml)
and hands them to a separate, pure-push publish job
([`release.yml`](./.github/workflows/release.yml)) that has no build
toolchain installed. A hard `build` prerequisite would make those CI steps fail
(and re-running the whole build on a publish runner defeats the artifact
handoff). Instead each guarded target asserts its prebuilt input exists
(`dist-pack/*.tgz`, the `.vsix`) and fails loudly if
not — preserving the "never ship an unbuilt artifact" guarantee for a manual
run while keeping CI's job separation intact. For a clean local publish, run the
producing target first (`make build pack` then `CONFIRM_PUBLISH=1 make publish-npm`).

## GitHub Actions

YAML owns orchestration (triggers, concurrency, permissions, toolchain setup +
caching, the OS/Node matrix, WIF auth, artifact upload, PR comments); the
Makefile owns the command strings. Each gate step is `run: make <target>`, which
keeps per-step logs and the matrix while sourcing the command from one place.

| Workflow | Trigger | What it does | make targets |
|----------|---------|--------------|--------------|
| [`ci.yml`](./.github/workflows/ci.yml) | push to `main`, pull requests | Strict env doctor on the `.nvmrc` pin; lint workflows; lint man pages; the full `make ci` gate (lint + build + typecheck + test) on a clean checkout on `ubuntu-latest` Node 26, and `make ci-platform` (build-fast + Vitest) on the Node 22, macOS, and Windows cells (macOS and Windows run on a ready PR and on `main`; a draft PR runs the Linux cells only); embed bundle-size gate; export-determinism and MCP harness gates; release-build smoke (calls `build.yml`, in parallel with the test matrix; Linux cells only on a draft PR); a docs-only PR (Markdown outside `packages/`, `.github/` and `plugins/`, except `specs/dsl.md`) skips every build and test job, while push to `main` always runs everything; the aggregate `CI gate` job, the only check the `main` ruleset requires | `doctor` (as `MODE=ci STRICT=1`, through `lolay/triage-action`), `lint-workflows`, `lint-man`, `ci`, `ci-platform`, `audit`, `bundle-size`, `build-fast`, `compile`, `determinism`, `determinism-browser`, `mcp-inspector-smoke`, `mcp-app-e2e` |
| [`build.yml`](./.github/workflows/build.yml) | reusable (called by `ci.yml` smoke + `release.yml`) | 10-cell build/package matrix: compile per-OS/arch binaries and smoke each on a runner that can execute it (native `ubuntu-24.04-arm` / `windows-11-arm` for arm64, Rosetta for macOS x64), build `.deb`s, pack npm tarballs, package the `.vsix`, smoke-test and stage the action mirror | `compile`, `smoke`, `smoke-action`, `deb`, `pack`, `vsix` |
| [`release.yml`](./.github/workflows/release.yml) | `v*` tag push, manual dispatch | Cut release (bump + tag), call `build.yml` with upload, publish to npm + Marketplace + Open VSX, GitHub release + Homebrew tap + action mirror | `bump`, `release-changelog`, `release-notes`, `publish-npm`, `publish-vscode` (guarded with `CONFIRM_PUBLISH=1`) |
| [`publish-mcp.yml`](./.github/workflows/publish-mcp.yml) | reusable (called by `release.yml`, and by `publish-mcp-standalone.yml` for maintainer re-runs) | Attach `nowline.mcpb` to the release, install the pinned `mcp-publisher`, publish to the MCP registry | `install-mcp-publisher`, `publish-mcp-registry` (guarded with `CONFIRM_PUBLISH=1`) |
| [`changelog.yml`](./.github/workflows/changelog.yml) | pull requests (including label changes) | Validate `.changelog/` fragments; on a PR, require one unless it's labelled `no-changelog`, and reject new entries written straight into a `CHANGELOG.md`. The `Changelog` check is required by the `main` ruleset | `changelog-check` |

Other workflows (`copilot-pr-*`, `agent-*`, `editor-release-monitor.yml`,
`vscode-extension-engine-bump.yml`, the generated `agent-*.lock.yml`) run
label/issue/PR plumbing or agent-runtime setup, not product build/test/deploy
commands, so they call no make target. The Makefile is the source of truth:
change a command there, not in the workflow.
