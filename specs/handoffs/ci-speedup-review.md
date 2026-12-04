## Summary

Cuts the time from "agent is done" to "CI is green" by about half: agents run a fast `make pre-push` instead of the full gate before each push, the CLI starts faster, and `examples/` + `tests/` render in parallel. It also moves macOS and Windows from the merge queue onto every non-draft PR, so they still gate the merge once the queue is gone, and stops `main` runs from queueing behind and cancelling each other.

## Motivation

Today an agent runs `make pre-commit` (the same full gate as CI's canonical cell) plus `make pack-mcpb` before every push: about 5 minutes on a runner. Then CI runs the same gate again: 5.0 minutes median and 7.3 at p90 over 31 PR runs on December 3 (`specs/ci.md` still says 2.5). Each push and each review fix-up costs about 10 minutes, half of it repeated work.

Inside both, the Vitest phase is the critical path, and in it the CLI integration suite (about 96s), which spawns `node dist/index.js` per test. Every spawn loaded every command handler, the MCP SDK included: `nowline --version` took 0.7s. The render step spawned the CLI once per fixture, one at a time (about 65s locally).

macOS and Windows only run in the merge queue, and merges have been bypassing it (no `merge_group` run from December 1 to 3 while PRs merged). So platform failures surfaced only on `main`: 31 of the last 100 `main` runs failed, mostly `bin-macos-arm64`, `bin-windows-arm64` and the macOS/Windows Vitest cells. The queue is being removed from the ruleset.

`ci.yml` grouped `main` runs by `github.ref`, which is `refs/heads/main` for every push, despite a comment saying each push got its own group. Each `main` run waited for the one before it, and a waiting run was cancelled when the next push arrived (7 of the last 100).

## Before and after

| | Before | After |
| --- | --- | --- |
| Agent gate before a push | `make pre-commit` + `make pack-mcpb`: lint, build + render, typecheck, every suite; ~5 min | `make pre-push`: lint, `build-fast`, typecheck, suites of changed packages and their dependents; ~2 min for an exporter change, seconds for a leaf, every suite when a root file changes |
| Draft PR push | Linux cells | Linux cells |
| Non-draft PR push, and marking ready | Linux cells; macOS, Windows and 4 more binaries only in the merge queue | Full matrix |
| Two pushes to `main` | The second waits; a waiting run is cancelled by a third | Each runs on its own |
| `nowline --version` | 0.7s | 0.24s |
| CLI test suite (local, 5 cores) | 100s | 66s |
| Render `examples/` + `tests/` (local) | 65s | 14s |
| Full `make pre-commit` (local) | 301s | 203s |

## Review guide

Review tier: [check], because CI triggers and gating change, and the CLI entry point is restructured.
Blast radius: a wrong `ci.yml` expression could skip macOS/Windows on ready PRs (merges untested on those platforms) or run them on drafts (slower, not unsafe). A broken CLI entry fails every CLI test and binary smoke in CI. Revert restores both.
Review time: ~20 min

1. [check] [`.github/workflows/ci.yml`](#diff-b803fcb7f17ed9235f1e5cb1fcd2f5d3b2838429d4368ae4c57ce4436577f03f): `ready_for_review` is in the trigger types; `github.event.pull_request.draft` picks Linux-only for drafts and the full matrix otherwise (null on push and `merge_group`, so full); the concurrency group is per PR or per commit.
2. [check] [`.github/workflows/build.yml`](#diff-5c3fa597431eda03ac3339ae6bf7f05e1a50d6fc7333679ec38e21b337cb6721): the group keeps a tag push and the `main` push of the same commit apart.
3. [check] [`scripts/test-affected.sh`](#diff-5627222c45ad66cf67b374ae4680769fccba6c6a03a231eec4080a91e1fe196e) and [`scripts/test/test-affected.test.mjs`](#diff-ffb74c2a4d569a86fd92de21fa272d55723c6a512f7d1e3d8a9d8435d1606aa5): which paths select nothing, which select a package, and which fall back to every suite. A path wrongly skipped is a test the agent no longer runs before pushing (CI still does).
4. [check] [`packages/cli/src/index.ts`](#diff-2fb448d11702324cc59d657d5945d59cd325540eb87b71f2e66a5bc01ada834c), [`main.ts`](#diff-79567c60a701dd642531b599dee81fc4b0829920af74fd352277f88f65693527) and [`cli.startup.test.ts`](#diff-b475250f90a25de6e098913686c5e1518b324a405a0d27086a02296404b63056): the launcher's top-level await under `bun compile`, the optional `enableCompileCache` call, and handler imports that behave as the static ones did.
5. [check] [`Makefile`](#diff-76ed074a9305c04054cdebb9e9aad2d818052b07091de1f20cad0bbac34ffb52): `pre-push` order (lint first, build before typecheck and tests); `pre-commit` stays the alias of `ci`.
6. [skim] [`scripts/lib/render-pool.mjs`](#diff-c256467dd5936680b7c6a8addc03e1302c6913ee947e9fe59d3c72456fb52622), the three render scripts and [`render-pool.test.mjs`](#diff-bb0d8e52efb1c488c0bc5026b489672646b83f5d683b11d9cc49baf5e39e3600): log in manifest order, all failures named.
7. [skim] [`bundle-parity.test.ts`](#diff-377e2d049801149d8888d4bd4dbd9669e100e1c95cc20c93d6c3b5b1d0cf7372): the bundle import moves to `beforeAll`.
8. [skim] [`AGENTS.md`](#diff-a54ff182c7e8acf56acfd6e4b9c3ff41e2c41a31c9b211b2deb9df75d9a478f9), [`specs/ci.md`](#diff-6ff7f7306f89ab0efc47ff5c63f33c9eb01516ae1726546d384e725f0bd516aa), `CONTRIBUTING.md`, `Makefile.md`, the steward and optimize-docs skills, the PR template, `.changelog/cli-startup.txt`.

## Validation

- `make pre-commit`: pass, 203s (301s on the same runner before the change).
- `make pre-push` with only `packages/export-mermaid` changed: pass, 116s (the CLI suite runs because the CLI depends on that exporter). On this branch it runs every suite, because `Makefile` and `scripts/` changed.
- `cli.startup.test.ts`: passes; fails with a static import of the MCP handler put back in `main.ts`.
- `scripts/test/render-pool.test.mjs`, `scripts/test/test-affected.test.mjs`: pass.
- Parallel render against the serial render's SVGs: 81 of 82 byte-identical; `tests/defaults-no-start-no-now.svg` differs because it renders today's date by design, and the day changed between runs.
- `actionlint`, `shellcheck`: pass.
- Draft-versus-ready matrix and the `main` concurrency groups: not run locally; this PR's own runs exercise them (draft runs Linux only, marking it ready runs the full matrix).
- Bun binaries with the new launcher: not run locally (no Bun here); the Linux binary cells build and smoke them on this draft, the other four once it's ready.

## Rollback

Revert the squash commit. Nothing is published, and the compile cache only writes to the OS temp directory.

<details>
<summary>[check] Where CI time went (December 3, 40 runs)</summary>

| Phase, canonical cell | Time |
| --- | --- |
| Setup and install | 11s |
| Lint + typecheck | 5s |
| Build + render | 50s (render about 44s) |
| `pnpm -r test` | 212s, of which the CLI suite ran alone at the end for 96s |

Running the suites outside dependency order (`pnpm -r --no-sort`) saved only 10% (229s to 205s): the phase is CPU-bound, and the CLI suite doubled once it shared the cores. So the change cuts work per spawn instead. Lazy handlers took the CLI suite from 100s to 75s, and the compile cache to 68s.

</details>

<details>
<summary>Decisions</summary>

- `pre-commit` stays the alias of `ci` (the Makefile vocabulary), and the fast gate is a new `pre-push`.
- `pack-mcpb` left the agent gate: the `pack-mcp-mcpb` cell packs it on every PR.
- `test-affected.sh` fetches `origin/main` when the checkout lacks it, as runner checkouts do; offline, it runs every suite.
- The compile cache is turned on in a separate launcher, because static imports are evaluated before a module's body runs; `main.ts` is then loaded through a dynamic import. The same call TypeScript's `tsc` makes.
- `merge_group` stays in `ci.yml` until the ruleset drops the queue; `specs/ci.md` says to remove it then.
- Drafts stay Linux-only so an agent's iteration pushes stay fast; the full matrix starts at `ready_for_review`.

</details>

## Checklist

- [x] I ran `make pre-commit` locally.
- [x] I added or updated tests where the change affects observable behavior.
- [x] I updated documentation (READMEs, `specs/`, inline comments) where the change affects observable behavior.
- [x] I added a `.changelog/` fragment for any user-observable change.
- [x] I have disclosed any AI assistance below with an `Assisted-by:` line.
- [x] I have read CONTRIBUTING.md and agree to license my contribution under Apache 2.0.

## AI assistance

https://claude.ai/code/session_01BNKwNXLXvMuyF3rWW957Pc

Assisted-by: Claude Code
