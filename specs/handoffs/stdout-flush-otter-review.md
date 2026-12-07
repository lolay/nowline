## Summary

`nowline <file> -o -` now writes its whole output when stdout is a pipe. Before, anything past the pipe buffer (64 KiB on Linux) was silently dropped and the run still exited 0.

## Motivation

lolay/nowline#376: piping a large render (`nowline big.nowline -f json -o - | jq`) cut the output at 65,536 bytes with exit code 0, so a caller couldn't tell it was incomplete. Redirecting to a file was fine. Cause: the entry point (`packages/cli/src/main.ts`) calls `process.exit` as soon as a command returns, and pipe writes complete asynchronously, so the queued tail is dropped. Same on the release binary, which is Bun-compiled.

Closes #376

## Before and after

300-item source from the issue, reader starts 1 s late (`| { sleep 1; wc -c; }`):

| Case | Before | After |
| --- | --- | --- |
| `-f json -o -`, Node | 65,536 of 305,835 bytes, exit 0 | 305,835, exit 0 |
| `-f png -o -`, Node | 65,536 of 5,530,779, exit 0 | 5,530,779, exit 0 |
| `-f json -o -`, Bun binary | 65,536, exit 0 | 305,835, exit 0 |
| `-o - \| head -c 20` | exit 0, nothing on stderr | exit 0, nothing on stderr |
| Invalid source | exit 1 | exit 1 |

## Review guide

Review tier: [study] [concurrency], because it changes when output is delivered relative to process exit.
Blast radius: every `nowline` invocation that writes to stdout or prints diagnostics. Worst case is a hang or a lost write at exit; a revert is clean.
Review time: ~10 min

1. [study] [`packages/cli/src/io/stdio.ts`](https://github.com/lolay/nowline/compare/main...claude/friendly-tesla-6p9xaa#diff-cb93b6219a7e35c8e3ab1245b1ee8a2bb332531b11072872fed97be24df770c9): confirm waiting on the write's own callback is enough. It resolves on error too, so a closed reader can't hang it.
2. [study] [`packages/cli/src/io/write.ts`](https://github.com/lolay/nowline/compare/main...claude/friendly-tesla-6p9xaa#diff-d12c67bdb25e25e980bb676065a1b6524d4cc6f4a0a9eaa683800f7fcbb8aa2e) and [`packages/cli/src/commands/render.ts`](https://github.com/lolay/nowline/compare/main...claude/friendly-tesla-6p9xaa#diff-efff7af76ad71f31bb29a03652ec824c63c348777911fe42bd16a7e2014cba04): stdout output and the diagnostics document are now awaited before the command returns.
3. [check] [`packages/cli/src/main.ts`](https://github.com/lolay/nowline/compare/main...claude/friendly-tesla-6p9xaa#diff-79567c60a701dd642531b599dee81fc4b0829920af74fd352277f88f65693527): EPIPE on stdout/stderr is ignored. Awaiting writes exposed it on `| head`, where the old early exit raced past it. Any other stream error still throws.
4. [check] [`packages/cli/test/cli/diagnostic-format.test.ts`](https://github.com/lolay/nowline/compare/main...claude/friendly-tesla-6p9xaa#diff-f8be5c82d64f621810714463582763c3e2717cc9de49fa91f1820b72b7b5df0e): the stderr mock now calls the write callback, as a real stream does. Assertions unchanged.
5. [skim] [`packages/cli/test/integration/cli.stdout-pipe.test.ts`](https://github.com/lolay/nowline/compare/main...claude/friendly-tesla-6p9xaa#diff-dbd46871de90f4a3ed0779f84aa5d4d4791a781cfd0bbb8e7fa872f9ce8e355c), [`packages/cli/test/helpers.ts`](https://github.com/lolay/nowline/compare/main...claude/friendly-tesla-6p9xaa#diff-a00272516c347deb100cdbf4a6ca9560a9045640575decdfce131e3885816295): late-reader and early-close regression tests.

Docs: no docs map in `AGENTS.md`; no spec describes stdout flushing. Changelog fragment added.

## Validation

- `make pre-push`: pass (873 CLI tests).
- New late-reader test: fails without the fix (255,808 of 305,760 bytes), passes with it.
- New early-close test: fails without the EPIPE handler (unhandled `EPIPE` on stderr), passes with it.
- `make compile TARGET=local` (Bun 1.4.5): JSON, SVG, PNG and PDF through a late pipe all complete; `| head` quiet; invalid source exits 1.
- `make changelog-check BASE=origin/main REQUIRE=1`: pass.
- macOS and Windows: not run locally; CI covers them once the PR is ready.

## Rollback

Revert the squash commit. Nothing else to undo.

<details>
<summary>Decisions</summary>

- `process.exitCode` and a natural exit: works in Node and Bun, but any handle a command leaves open becomes a hang. Kept the explicit exit.
- Flushing with a final empty `write('', cb)` before exit: works in Node, not in Bun, which completes an empty write immediately. Measured: still 65,536 bytes.
- Waiting on `drain` / `writableLength`: Bun reports 0 pending bytes and never emits `drain` on stdout. Measured.
- Awaiting the callback of the write that carries the data is the one signal both runtimes honor, so the large writes (render output, diagnostics) await it. Help, version and one-line log writes stay fire-and-forget; they're far under a pipe buffer.

</details>

## Checklist

- [x] I ran `make pre-push` locally.
- [x] I added or updated tests where the change affects observable behavior.
- [x] I updated documentation (READMEs, `specs/`, inline comments) where the change affects observable behavior.
- [x] I added a `.changelog/` fragment for any user-observable change, or the PR is labelled `no-changelog` (see [`.changelog/README.md`](../.changelog/README.md)).
- [x] If this changes or removes behaviour a pending `.changelog/` fragment or `[Unreleased]` entry describes, I edited or deleted that entry instead of adding a contradicting one.
- [x] I have disclosed any AI assistance below with an `Assisted-by:` line (see [AI_POLICY.md](../AI_POLICY.md)).
- [x] I have read [CONTRIBUTING.md](../CONTRIBUTING.md) and agree to license my contribution under Apache 2.0.

## AI assistance

Assisted-by: Claude Code

https://claude.ai/code/session_01BNKwNZaMvnvJAH61nXG8WJ
