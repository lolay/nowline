# Plan: upgrade pdfkit to 0.21 with working PDF export

Issue: [lolay/nowline#371](https://github.com/lolay/nowline/issues/371). Renovate PR: [lolay/nowline#265](https://github.com/lolay/nowline/pull/265). Hold: `.github/renovate-shared.json` (`pdfkit` `<0.21.0`, from [lolay/nowline#372](https://github.com/lolay/nowline/pull/372)).

Status: proposed, nothing implemented. Prototypes only (below), all reverted.

## Summary

The upgrade is a packaging problem, not an output problem. pdfkit 0.21.0 (the latest release) produces byte-identical PDFs to 0.20.2, in Node and in the compiled binary. Two bundled surfaces each need one resolve-time redirect, and the VS Code extension's source-rewrite plugin can be deleted instead of patched. One PR, no golden or snapshot changes.

## Findings

Prototyped on 2026-12-04 with Bun 1.4.3 (CI's pin), esbuild 0.28 and Node 26.14.

| Check | Result |
| --- | --- |
| Node export of all 19 `examples/*.nowline`, 0.20.2 vs 0.21.0 | Byte-identical, 19 of 19 |
| `@nowline/export-pdf` Vitest on 0.21 | 17 of 17 pass |
| Compiled CLI on 0.21, unchanged | `ENOENT /$bunfs/root/data.trie`, reproduced. Thrown at module init, so any pdfkit import dies |
| Compiled CLI on 0.21 with the recommended fix | PDF and PNG export work. `make determinism`: every `pdf` CLI cell matches its existing pinned `cli` override |
| Extension bundle on 0.21, unchanged | Build fails: "pdfkit.node.mjs changed shape" |
| Extension bundle with the rewrites taught the 0.21 spelling (the issue's route) | Builds, but export fails at runtime with `TypeError: Invalid URL` from `unicode-properties` (`import.meta.url` is `{}` in a CJS bundle). The issue's "fixed it" covered the build only |
| Extension bundle with the recommended fix | Builds. `smoke-extension.mjs` exports SVG, PNG and PDF |
| Binary size | About +16 KB (the inlined trie) |

One local-only failure: `make determinism`'s kernel-in-Node `pdf` cells (13) fail on this runner on both 0.20 and 0.21. The runner has Node 26.14 (zlib-ng 1.3.1) and `.nvmrc` pins 26.13, so Node's deflate bytes differ. This is the environment, not this change; CI on 26.13 is the judge.

## Root cause

Of the packages 0.21 moves, only `unicode-properties` reads a file at runtime:

| Package | 0.21 pulls | Runtime file read? |
| --- | --- | --- |
| `unicode-properties` | 2.0.2 (via fontkit 3) | Yes. `imports["#binary-trie"]`: `node` resolves to `binaryTrie.node.js`, which runs `readFileSync(new URL('./data.trie', import.meta.url))`. `browser` and `default` resolve to `binaryTrie.browser.js`, which inlines the same 12 KB trie as base64 |
| `brotli` | 2.x | No. The `#dictionary-data` node variant is inline JS |
| `linebreak` | 2.x | No. `classes-trie-data.js` is inline |
| `fontkit` 3, `png-js` 3 | | Only for caller-supplied paths. We pass bytes |
| `pdfkit` 0.21 ESM entry | | ICC profile via `import.meta.url` (throws when it is null, used only for PDF/A). Standard fonts via `createRequire(import.meta.url ?? '/')` |
| `pdfkit` 0.21 CJS entry (`js/pdfkit.js`) | | The same two, located with `__filename` |

Only the two surfaces that bundle pdfkit are affected:

- **Compiled CLI** (`bun build --compile`). Bun does not embed a file read through `new URL(..., import.meta.url)`.
- **VS Code extension** (esbuild, CJS). `import.meta` becomes `{}`.

The MCP bundle keeps pdfkit external (`MCPB_EXTERNAL_ALLOWLIST`), so it runs on plain Node and is fine. The GitHub Action bundle contains no pdfkit. `pdf` is Node-only, so the browser and embed builds are out of scope.

## Options for the compiled CLI

| Option | Prototyped | Verdict |
| --- | --- | --- |
| A. Embed `data.trie` from `bun-entry.mjs` (`import ... with { type: 'file' }`) and pass `--asset-naming=[name].[ext]` so it lands at `/$bunfs/root/data.trie` | Works | No. It depends on Bun flattening every module into `/$bunfs/root` (undocumented). `unicode-properties` would also become a direct CLI dependency, since pnpm's strict layout hides it, and its range would have to track fontkit's by hand. It renames every asset too |
| **B. `Bun.build({ compile })` with a resolve plugin that sends `#binary-trie` to `binaryTrie.browser.js`, for importers inside `unicode-properties` only** | Works, determinism green | **Recommended.** Scoped to one specifier in one package. The same plugin object runs in esbuild |
| C. `pnpm patch` `unicode-properties`' `package.json` | No | No. The patch is keyed to an exact version, so every transitive bump breaks install |
| D. `--conditions=browser` | No | No. It also flips pdfkit, fontkit, png-js and brotli to their browser builds |
| E. Upstream fix in `foliojs/unicode-properties` | No | Worth an issue after this lands. Not on the critical path |

## Options for the extension bundle

The issue's route was to teach the `onLoad` rewrites the 0.21 spelling. That still needs the trie fix, and it keeps a source-rewrite plugin that breaks on every pdfkit release that changes the entry's shape.

**Recommended:** resolve `pdfkit` to its CJS entry, which is the path `bundle.mjs` already computes as `pdfkitEntry`, and add the same trie redirect. The CJS entry finds the ICC profile with `__filename`, so the existing `copyPdfkitData()` to `dist/data/` keeps working. That deletes the rewrite plugin.

Trade-off: pdfkit's standard-14 fonts (Helvetica and the rest) can't load in the bundle, and pdfkit throws a clear error if anything tries. We don't use them. `export-pdf` passes `font: null`, `fontCallback` maps every family to Sans or Mono, and `@kittl/svg-to-pdfkit` never names a standard font. If that ever changes, the fix is pdfkit 0.21's `registerStdFonts()` with `pdfkit/standard-fonts/<Name>`.

## Shape

Creates:
- `scripts/lib/unicode-properties-inline-trie.mjs`: one plugin shared by two bundlers in two packages; no shared bundler module exists to extend
- `scripts/test/unicode-properties-inline-trie.test.mjs`: the regression test; `SCRIPT_TESTS` already runs `scripts/test/*.test.mjs`
- `packages/cli/scripts/bun-compile.mjs`: `Bun.build` has to run under Bun and `compile.mjs` runs under Node. Trim candidate: run `compile.mjs` itself under Bun (the Makefile `compile` target) and call `Bun.build` there instead

Modifies:
- `packages/cli/scripts/compile.mjs`
- `packages/cli/scripts/bun-entry.mjs`
- `packages/vscode-extension/scripts/bundle.mjs`
- `packages/export-pdf/package.json`
- `pnpm-lock.yaml`
- `.github/renovate-shared.json`
- `specs/handoffs/plan-pdfkit-021-lantern.md` (removed before the PR is marked ready)

## Execution

Recommended: this session, Sonnet high (s1 to s3 and s5 [exec] are the highest tier). One repo, one PR, 5 steps in 1 prospective wave (s4 [fast] folds into the [exec] wave), no [xdeep]: direct-sized (rule 1). Expect about an hour plus a CI round.
Runner-up: this session with subagents, Sonnet high, with s1 to a Sonnet high subagent (self-contained new file plus test). It flips only if s2 needs the asset-naming fallback and grows; at this size the brief costs about what the step does.
Chosen: this session, Sonnet high (2026-12-04)

## m1 - Upgrade pdfkit to 0.21

One PR. Highest tier `[exec]`.

#### s1 - [exec] Shared resolve plugin

Add `scripts/lib/unicode-properties-inline-trie.mjs`, a plugin object that works in both esbuild and `Bun.build`, since both use `onResolve` with `{ filter }`:

```js
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

// unicode-properties 2.x reads data.trie from disk under the `node` condition,
// which neither `bun build --compile` nor a CJS esbuild bundle can carry. Its
// browser variant inlines the same trie, so send only its own `#binary-trie`
// import there. lolay/nowline#371.
export const unicodePropertiesInlineTrie = {
    name: 'unicode-properties-inline-trie',
    setup(build) {
        build.onResolve({ filter: /^#binary-trie$/ }, (args) => {
            if (!/[\\/]unicode-properties[\\/]/.test(args.importer)) return undefined;
            const path = join(dirname(args.importer), 'binaryTrie.browser.js');
            if (!existsSync(path)) {
                throw new Error(`unicode-properties changed layout: ${path} is missing`);
            }
            return { path };
        });
    },
};
```

The missing-file throw makes a `unicode-properties` 3 layout change fail the build instead of a user's export. Add `scripts/test/unicode-properties-inline-trie.test.mjs` (run by `SCRIPT_TESTS`): an esbuild CJS bundle of `unicode-properties` with the plugin loads and answers `getScript(0x41)`, and the same bundle without the plugin throws. That's the regression test the bug-fix rule asks for, and it covers both bundlers' resolution path at once.

#### s2 - [exec] Compiled CLI through `Bun.build`

- Add `packages/cli/scripts/bun-compile.mjs`, run by Bun: `Bun.build({ entrypoints: ['scripts/bun-entry.mjs'], compile: { target, outfile }, plugins: [unicodePropertiesInlineTrie] })`. Exit non-zero on `!result.success` and print its logs.
- In `compile.mjs`, spawn `bun scripts/bun-compile.mjs --target <id> --outfile <path>` instead of `bun build <entry> --compile ...`. The size ceilings and the loop stay as they are.
- Refresh the comments in `compile.mjs` and `bun-entry.mjs`. The `resvg.wasm` embed is unchanged and still needs the static `with { type: 'file' }` import.
- Verify: `make compile TARGET=local`, then `nowline -f pdf` on an example, `make smoke`, and `make determinism` (in CI if the runner's Node isn't 26.13).

#### s3 - [exec] Extension bundle: CJS entry and trie redirect

- In `packages/vscode-extension/scripts/bundle.mjs`, replace `pdfkitForCjs`'s `onLoad` rewrites with `onResolve({ filter: /^pdfkit$/ }) -> { path: pdfkitEntry }`, and add `unicodePropertiesInlineTrie` to `extensionConfig.plugins`. Delete `PDFKIT_NODE_ENTRY` and the "changed shape" guard.
- Rewrite the comment block above it to say what's true now: the CJS entry, `__filename` for the ICC profile, and no standard fonts.
- Verify: `make build-fast`, then the extension's test script (`smoke-extension.mjs` exports a PDF through the bundle).

#### s4 - [fast] Bump and lift the hold

- `packages/export-pdf/package.json`: `"pdfkit": "^0.21.0"`, plus the lockfile. `@types/pdfkit` is versioned separately and stays where it is.
- Delete the `pdfkit` rule from `.github/renovate-shared.json`.
- Changelog: none. Output is byte-identical and no UX changes, so the PR takes the `no-changelog` label.
- [lolay/nowline#265](https://github.com/lolay/nowline/pull/265) groups other deps too. After merge, Renovate rebases it and drops pdfkit, so leave it alone.

#### s5 - [exec] Gates

- `make pre-push`, then CI. The `determinism` job (Linux, Node 26.13) has to pass without `make determinism-update`. If a `pdf` `node` hash or `cli` override moves, stop: that is an output change, and the AGENTS.md visual-change rule applies.
- The CI build matrix compiles all six targets. The prototype covered `bun-linux-x64` only, so the first PR run is the check that `Bun.build`'s `compile.target` matches the CLI on darwin and windows.

## Risks and notes

- `Bun.build`'s `compile` API is newer than the CLI flag. Cross-target parity is the main unknown, and s5's matrix run settles it. If it fails, fall back to option A for the binary only. The extension fix doesn't depend on it.
- CI pins Bun 1.4.3 (`ci.yml`, `build.yml`) while `compile.mjs`'s size comment cites 1.4.5 measurements. This is unrelated to the upgrade, but worth reconciling separately.
- The issue's closing note ("take the `bundle.mjs` change in, it is the 0.21 spelling of the same rewrites") is superseded: s3 deletes the rewrites rather than respelling them.
