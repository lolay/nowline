# Continuous integration

This document explains what CI runs, on which platforms and events, and why. The workflows are [`.github/workflows/ci.yml`](../.github/workflows/ci.yml), the reusable [`.github/workflows/build.yml`](../.github/workflows/build.yml), the changelog fragment check in [`.github/workflows/changelog.yml`](../.github/workflows/changelog.yml), and the review gallery publish in [`.github/workflows/gallery.yml`](../.github/workflows/gallery.yml). Every command they run is a `make` target ([`Makefile.md`](../Makefile.md)). The branch ruleset is Terraform in a private lolay org repo.

## Principles

- **Every platform gates `main`.** macOS, Windows, and every shipped binary are tested on the PR before it merges, and again on `main` itself.
- **A draft PR waits on Linux only.** An agent opens its PR as a draft and pushes several times while it iterates, so those pushes run only the Linux cells. Marking the PR ready, and every push after that, runs the full matrix, so macOS and Windows gate the merge.
- **`main` always gets the full run.** Every push to `main` runs the whole matrix, docs-only changes included. A release is cut from a commit that was fully tested on `main`.
- **Only work that can differ by platform runs on more than one platform.** Lint, typecheck and the SVG render run once, on Linux. The Vitest suites run on every platform.
- **Every shipped binary runs on a runner that can execute it.** A binary that only compiled hasn't been tested.

## What runs where

| Job | draft PR | ready PR | push to `main` |
|---|---|---|---|
| `changes` (docs-only detection) | yes | yes | yes (always reports a code change) |
| Lint workflows, lint man pages, triage | yes | yes | yes |
| Build & test, `ubuntu-latest` Node 26: `make ci` | yes | yes | yes |
| Build & test, `ubuntu-latest` Node 22: `make ci-platform` | yes | yes | yes |
| Build & test, macOS and Windows Node 26: `make ci-platform` | no | yes | yes |
| Dependency audit (`make audit`), a step of the canonical cell | yes | yes | yes |
| Bundle size, export determinism, MCP harness | yes | yes | yes |
| Release build smoke (`build.yml`) | Linux cells (`platforms: linux`) | all ten cells | all ten cells |
| `CI gate` (`CI gate (draft)` on a draft) | yes | yes | yes |
| Review gallery collect (canonical cell) and publish (`gallery.yml`) | same-repo PRs | same-repo PRs | yes |
| `Changelog` (`changelog.yml`): fragment check | yes, and on label changes | yes, and on label changes | no |

A ready PR is any PR that isn't a draft. `ci.yml` also runs on `ready_for_review`, so marking a draft ready starts the full run on the same commit; a PR opened ready runs it from the first push.

On a PR, a docs-only change skips every job in that table except `changes`, the two lint jobs, triage and `CI gate`.

`changelog.yml` reads the PR's labels from the API, not the event payload, and has no concurrency group. A PR opened and labelled within a second starts two runs; cancelling one left a cancelled run as the latest `Changelog` result, and the required check then blocked the merge.

`make ci` is lint (Biome, then the GitHub Action's parity check of CLI flags against its inputs and of CLI output formats against the formats it renders, which needs no build), build, typecheck, test and the wall-clock perf check (see [Performance checks](#performance-checks)), and equals `make pre-commit`, so a local gate run matches the canonical cell exactly. `make ci-platform` is `build-fast` plus the Vitest suites, with no lint, typecheck or render.

Before a push, an agent runs `make pre-push`, not `make ci`: lint, `build-fast`, typecheck, the Vitest suites of the packages the branch changed plus their dependents (`scripts/test-affected.sh`, which runs every suite when a change outside `packages/` could feed a test), and the embed bundle-size gate when the branch changed a package the embed bundles or the lockfile (`scripts/bundle-size-affected.sh`; m4.21's cut reached CI over budget when `pre-push` skipped it). CI runs the full gate on every push anyway, so running all of it locally first only doubled the wait; the checks kept are the ones that fail a push most often and cost seconds.

## Concurrency

A new push to a PR cancels that PR's in-flight `ci.yml` run, and its `build.yml` call with it: the group is `ci-<PR number>` with `cancel-in-progress` on `pull_request`. Marking a draft ready does the same, so the Linux-only draft run gives way to the full one.

Every other run is grouped by its commit (`ci-<sha>`; `build.yml` adds the ref, so a tag push and the `main` push of the same commit don't share a group). Pushes to `main` run side by side, and none waits for or cancels another. Until December 2026 the group was `github.ref`, which is `refs/heads/main` for every push: each run waited for the one before it, and a waiting run was cancelled when the next push arrived, so some `main` commits never got a full run.

`make audit` (`pnpm audit --prod --audit-level high`) is its own step in the canonical cell, after the gate, not part of `make ci`: it needs the registry, and `make pre-commit` has to stay runnable offline. It fails the cell on any high or critical advisory in the production tree, so a newly published advisory turns every PR red until the lockfile moves or the advisory is listed under `audit:` in `pnpm-workspace.yaml` with its reason and the date to drop it. Advisories in `devDependencies` are not gated.

`release.yml` calls `build.yml` with the default `platforms: all`, so a release always builds every cell.

## Action and tool pinning

Third-party actions in the hand-written workflows (`softprops/action-gh-release`, `actions/attest-build-provenance`, `oven-sh/setup-bun`, `korthout/backport-action`) are pinned to a full commit SHA with the release it resolves to in a trailing comment (`@<sha> # v3.0.5`). A mutable tag lets whoever controls the action repository change what runs next to `contents: write` or a registry token. Renovate keeps the digests current in a manually reviewed group (`.github/renovate-shared.json`, no automerge). GitHub's own `actions/*` and the repo's `lolay/*` actions stay on version tags. The generated gh-aw `.lock.yml` files pin their own actions and are left to `gh aw compile`.

The release path runs no unpinned tool next to a secret. `vsce` and `ovsx` come from `packages/vscode-extension`'s devDependencies, and the `vscode` publish cell installs the frozen lockfile before `VSCE_PAT` and `OVSX_PAT` reach any step. `make pack-mcpb` runs the `@anthropic-ai/mcpb` pinned in the root `package.json`. Renovate moves `vsce`, `ovsx` and `mcpb` in their own non-automerged group, so a new version reaches a release only through a reviewed PR; `ovsx` reads `OVSX_PAT` from its environment, never from the command line. `publish-mcp.yml` installs `mcp-publisher` with `make install-mcp-publisher`, a pinned release checked against a SHA-256 in the Makefile. The `github-release` cell checks out `lolay/homebrew-tap` with `persist-credentials: false`, so `HOMEBREW_TAP_TOKEN` never lands in `.git/config` where `softprops/action-gh-release` could read it; only the final push step receives it, through its own env.

## Why lint, typecheck and render run on Linux only

The repo's history has a list of every platform-specific fix:

- `29d358e`: config file discovery tests (cli, config).
- `f5d4115`: include-resolver `sourcePath` assertion (core).
- `a309680`, `6a37df1`: font-resolve tests (export-core).
- `7bbd78d`: POSIX paths in the action's changed-files output (nowline-action).
- `4cf7e24`: `pathToFileURL` for `--import` (lsp-worker).
- `26129db`: the PDF Subject leaked the absolute path (export-pdf).
- `7997950`: CRLF checkout drift, fixed by `.gitattributes`.

Every one of them is Windows, and every one is filesystem or path handling that a Vitest suite or Biome caught. There are no macOS-specific fixes. Lint, typecheck and the SVG render have never behaved differently by OS. Biome is a native binary and TypeScript 7 is the native compiler, so neither depends on the Node version either.

So the Vitest suites stay on every cell, Windows included, and lint, typecheck and render run once. Don't trim the Windows Vitest suite: it is the check that has caught every platform bug so far.

## `CI gate`

`CI gate` is the last job in `ci.yml` and the only check the `main` ruleset requires. It `needs:` every other job in the workflow, runs `if: always()`, and fails when any of them failed or was cancelled. A skipped job counts as a pass, because skips are deliberate:

- the build and test jobs on docs-only changes;
- `release-build-smoke` on release-bot version-bump pushes.

If `changes` itself fails, the gate fails.

On a draft PR the job reports as `CI gate (draft)`. The draft run builds Linux only, and marking the PR ready keeps its commit, so a green draft run under the required name would satisfy the ruleset before macOS and Windows had run. Under its own name it gates nothing: the required `CI gate` stays Expected until the ready run's full matrix reports it.

Requiring only this one check means adding, renaming or reshaping a job or matrix cell never needs a ruleset edit. **A job missing from `CI gate`'s `needs:` list is not gated.** Add every new `ci.yml` job to that list. Nothing checks this automatically.

No approving review is required: GitHub never lets a PR's author approve it, so the human gate is the maintainer merging the PR.

Bypass actors skip every check. `release.yml`'s direct version-bump push to `main` relies on that; routine merges shouldn't, because a bypassed merge reaches `main` without the macOS and Windows run.

## The docs-only fast path

The `changes` job lists the changed files with a three-dot compare against the PR base.

A change is docs-only when every file is `*.md`, with these exceptions, which count as code:

| Path | Why it counts as code |
|---|---|
| `packages/**` | Package READMEs ship in npm tarballs, the `.vsix` (where `vsce` checks the README) and the action mirror. Test fixtures live here too. |
| `.github/**` | The `agent-*.md` files compile to workflow lock files. |
| `specs/dsl.md` | `packages/layout/test/calendar.test.ts` reads it. |
| `plugins/**` | `packages/integration-tests` checks the agent skill's Markdown (`agent-skill.test.ts`, `mcp-metadata.test.ts`). |

Renames count both the old and the new path. A compare that lists 300 files, the GitHub API's limit, is treated as code. Lint has nothing to check on a docs-only change, because Biome ignores Markdown.

When a test or build step starts reading a Markdown file outside `packages/`, add that file to the exception list in the `changes` job (and to the table above), and to `scripts/test-affected.sh`, which `make pre-push` uses to pick suites.

## Bundle smoke tests

Two bundles are built from ESM-only dependencies into CommonJS, and a unit test of their `src/` cannot see what that build breaks, so each is run from `dist/`.

- The VS Code extension: `packages/vscode-extension/scripts/smoke-extension.mjs` loads `dist/extension.cjs` with a stubbed `vscode`, activates it, then runs the registered `nowline.export` command for SVG, PNG and PDF and checks what it writes: the PNG signature, the PNG width against the SVG's (the default scale of 1), and `%PDF` with its `%%EOF` trailer. It runs inside the extension's `pnpm test`, so `make test` and every Vitest cell run it. PNG needs `dist/resvg.wasm` and PDF needs pdfkit loaded through `bundle.mjs`, so a missing copy or a pdfkit change fails here.
- The GitHub Action: `make smoke-action` runs `node packages/nowline-action/dist/index.cjs` with `INPUT_*` set and the built CLI on `PATH` behind a `nowline` shim, in file mode (an SVG, then a PDF with `page-size: letter` whose `%PDF-` header it checks) and in markdown mode with a logo beside the markdown file, and checks that markdown mode refuses `format: pdf`, an `include` in a block and `include-root`, each with its message. The `pack-action` cell of `build.yml` runs it after `pnpm -r build`. It needs `sh`, so it is not part of `make test` or the Windows cell.

## Binary smoke tests

`build.yml` compiles six standalone binaries, and `scripts/smoke-binary.sh` (via `make smoke`) runs each one to render `examples/minimal.nowline` to every export format.

| Binary | Runner | How it runs |
|---|---|---|
| `macos-arm64` | `macos-latest` | native |
| `macos-x64` | `macos-latest` | Rosetta 2 |
| `linux-x64` | `ubuntu-latest` | native |
| `linux-arm64` | `ubuntu-24.04-arm` | native |
| `windows-x64` | `windows-latest` | native, under Git Bash |
| `windows-arm64` | `windows-11-arm` | native, under Git Bash |

The script decides whether it can execute a binary from the host's `uname`, not from the runner label. Under GitHub Actions, a binary it would skip as cross-target fails the step instead. The exception is a cell that sets `SMOKE_ALLOW_CROSS_TARGET=1`, so a mistake in host detection can't quietly leave a shipped binary untested.

The ten-cell list lives once, in the `plan` job of `build.yml`, and the `platforms: linux` subset is filtered from it. A matrix `include` can't be filtered by an input any other way.

## Review gallery

Every push to `main` and every push to a same-repo PR publishes its rendered `examples/` and `tests/` to [review.nowline.dev](https://review.nowline.dev): each `.nowline` beside its SVG, compared with a baseline build, with a changes digest per build. The site, its data model and its validation are specified in [`review-gallery.md`](./review-gallery.md); `make gallery` runs the same collect and publish locally ([`Makefile.md`](../Makefile.md)).

- **Collect.** The canonical Build & test cell already rendered everything in `make ci`, so it runs `make gallery-collect` and uploads the snapshot as the `gallery-raw` artifact (7-day retention), with `!cancelled()` so a red build still shows what it drew. A PR is checked out as its merge commit, so the PR's number, title, head and base come from the event in `GALLERY_*` variables, and the build's sha is the PR head. Never on fork PRs.
- **Publish.** [`gallery.yml`](../.github/workflows/gallery.yml) runs on `workflow_run` when CI completes. It checks out the default branch and never runs PR code. It downloads the run's `gallery-raw`, restores the history from the orphan `gallery-data` branch, runs `make gallery-publish`, force-pushes the new history as a single orphan commit, deploys the regenerated site with `actions/deploy-pages`, and posts an informational `review/renders` commit status on the head sha linking to the build's changes page. No ruleset requires that status. A run without the artifact (docs-only, or a build that failed before rendering) publishes nothing.
- **Trust.** Same-repo PR builds are served from the gallery's origin; only collaborators can open those, and fork PRs never get a build. The artifact is still treated as untrusted: `publish.mjs` validates every id, path and link before writing, and accepts only the build the event describes. `--pr <n>` comes from the event's PR whose head is the run's head sha (none or several: skip), `--trusted-main` only for a push to `main`, `--sha` is the run's head sha and `--repo` this repository. Diagrams are embedded as `<img>`, so script inside an SVG never runs in the page.
- **Retention.** 100 builds on `main`, 10 pushes per open PR. A PR's line goes when the PR closes, except a `main` build that a retained PR build still compares against. The site is rebuilt from the history on every publish, so every page carries the current templates.
- **Concurrency.** One publish at a time (`gallery-publish`, never cancelled midway). GitHub keeps one pending run per group, so a burst of CI completions can skip a middle run; its build never lands, and the next build compares against whatever came before it. Rerunning the skipped `gallery.yml` run adds it back.
- **Browser leg.** `make gallery-e2e` runs in the MCP harness job, which already provisions Chromium.
- **One-time setup.** Pages source is **GitHub Actions** with the custom domain `review.nowline.dev` and HTTPS enforced. The domain is verified for the `lolay` org, and its CNAME and verification TXT live in nowline-infra (pull direction: nowline never writes there). Deploy notifications come from the GitHub Slack app: `/github subscribe lolay/nowline deployments`.

## Node versions

Every OS runs Node 26, the dev and CI major pinned in `.nvmrc`. One extra Linux cell runs Node 22, the published consumer floor (`engines.node: ">=22"`). The floor cell exists only on Linux: the macOS and Windows cells are there to catch OS-specific issues, not Node regressions. The two-tier policy is in [`CONTRIBUTING.md` § Toolchain & Supported Versions](../CONTRIBUTING.md#toolchain--supported-versions).

## Performance checks

Two checks guard layout speed, split by what a shared runner can measure reliably.

- **Work count, every cell.** `packages/layout/test/layout-work.test.ts` counts the text measurements one layout of `examples/long.nowline` makes and fails over a ceiling (today's count plus 20%, with `today` pinned so the calendar can't move it). The count depends only on the input, so it is the same on every OS, Node version and load, and repeated work (a second layout pass, a measurement moved inside a loop) raises it in proportion. A change that legitimately adds measurements raises the ceiling in the same PR. The same file counts the `Map.set` calls of one layout of wide blocks, a parallel or a lane with many children, at two sizes, and fails when four times the children cost more than six times the writes: placement records each child in maps, so placing children again, or copying those maps, shows up there.
- **Wall-clock budget, canonical cell only.** `make perf` times layout and render against a 100 ms budget, fastest of 15 warm samples, as the last step of `make ci`. It used to run inside `pnpm -r test`, where every package's suite shares the runner's cores: on #416 all 15 layout samples on both Linux cells came in over budget for a layout that takes about 12 ms on a quiet machine. Run alone, it catches a gross slowdown that makes no extra calls (a slow regex, a deep clone per node). It is too loose to catch a 2x change; the work count is what catches that. `ci-platform` and `pre-push` don't run it.

## Cost

The repo is public, so GitHub-hosted standard runners, including the arm runners, cost nothing. The run usage API reports 0 billable milliseconds on every OS. CI's real costs are wall-clock latency and the concurrency limits shared by every PR that agents and humans have open at once.

Before this design, a PR push started 19 jobs (three macOS, three Windows) and took about 5.4 minutes, two of them spent waiting on a `needs:` edge behind the slowest OS cell. In December 2026, 31 PR runs took 5.0 minutes at the median (7.3 at p90), not the 2.5 measured earlier on #111: the Build & test cells had grown to about 4 minutes, nearly all of it Vitest, and the CLI integration suite, which spawns the CLI for each test, ran alone at the end for about 96 seconds. The CLI now imports each command's handler only when it runs and turns on Node's compile cache, which cut that suite by about 30%, and `scripts/render.mjs` renders `examples/` and `tests/` one per CPU (about 65s down to 14s locally). Export determinism, at about 2m20s, is the next critical path. A docs-only PR skips the build and test jobs entirely.

The Vitest phase is CPU-bound, not order-bound: running the packages' suites outside dependency order (`pnpm -r --no-sort`) saved only 10%, because the CLI suite took twice as long once it shared the cores.

## How this compares to other projects

In 2026 we read the workflows of 15 JS/TS monorepos (vite, vitest, biome, TypeScript, prettier, eslint, pnpm, astro, turborepo, rollup, sveltejs/kit, nuxt, typescript-eslint, mermaid, vscode) and bun's Buildkite config. The common patterns:

- **Lint, format and typecheck run on Linux only.** Almost every project does this.
- **macOS is the first thing cut from PRs.** pnpm, nuxt, typescript-eslint and mermaid run none. TypeScript, biome and bun run full macOS only after merge.
- **Windows stays, sometimes trimmed.** The reason given is path and line-ending bugs, which matches this repo's history.
- **The Node version matrix lives on Linux.**
- **A changed-files job plus one aggregate required check**, so a skipped job never blocks a merge (vite, vitest, astro, nuxt, pnpm).

Nowline follows all five.
