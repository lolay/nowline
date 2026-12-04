# Shrinking the compiled CLI with `bun build --compile --trim`

Plan for [lolay/nowline#367](https://github.com/lolay/nowline/issues/367) (Bun 1.4.4+ adds 16 to 18 MB to the compiled binaries), which stays open until m2 lands. Also answers most of [lolay/nowline#363](https://github.com/lolay/nowline/issues/363) (macOS arm64 under 80 MB).

Status: investigation done, nothing implemented. Decision (2026-12-04): take Bun 1.4.5 and the larger binaries now. The short-term fixes are done: [lolay/nowline#368](https://github.com/lolay/nowline/pull/368) raised the macOS and Linux ceilings, [lolay/nowline#370](https://github.com/lolay/nowline/pull/370) restored the Windows ones, and [lolay/nowline#265](https://github.com/lolay/nowline/pull/265) moved CI to Bun 1.4.5. m1 can start now; m2 waits for the first stable Bun that ships `--trim`.

## Findings

### What Bun 1.4.4 added

The growth is Bun's own executable, not our bundle. The base `bun` binary (linux-x64, from `@oven/bun-linux-x64` on npm) went from 84.9 MB on 1.4.3 to 102.3 MB on 1.4.4 (+17.4 MB; 1.4.5 adds 0.1 MB more). ELF sections: `.text` 65.5 to 81.7 MB (+16.2), `.rodata` 20.6 to 22.6 MB (+2.0). Our bundle's share is unchanged at about 14 MB.

The binaries are stripped, so attribution is by strings. The 13k new strings in 1.4.4 are almost all developer tooling: the `bun fmt` formatter (the headline of the [1.4.4 release notes](https://bun.com/blog/bun-v1.4.4)), plus more of the linter (`--native-plugin-rules=@typescript-eslint`), the type checker (`bun_sema::*`, `bun check`) and the React Compiler port (`BuildHIR::lower*`, `CodegenReactiveFunction`). `bun build --compile` copies the whole `bun` executable as the base, so every compiled program carries all of it. None of it runs in `nowline`.

No option on 1.4.5 removes it. `bun build --help` on 1.4.5 has no trim, slim or feature flag.

### The upstream answer: `--trim` (canary only)

Bun's current docs ([Smaller executables](https://bun.com/docs/compiler/size)) describe `--trim`, which removes the `bun` command line and the Bun and Node APIs a program never calls. It is in canary (`1.4.6-canary.1+eb788fcfe`, npm `canary` tag `1.4.5-canary.20261203.1`) and not in any stable release yet.

Canary also grows the untrimmed base again, by about 50 MB (the AOT compiler and more tooling): a plain `bun build --compile` of our CLI on canary is 145 to 167 MB. **The next Bun bump without `--trim` will fail every ceiling by 25 to 41 MB** (macos-arm64 40.5, macos-x64 41.0, linux-x64 40.3, linux-arm64 24.6, windows-x64 36.8, windows-arm64 28.7, from the table below). The size gate in `compile.mjs` will catch it, which is the gate doing its job, but it means the bump and `--trim` have to land in the same PR.

### Measurements

Same bundle (1202 modules, `main` at 7f59696), `bun build scripts/bun-entry.mjs --compile`, cross-compiled on linux-x64 with `--compile-executable-path` pointing at each target's runtime from npm. The 1.4.3 and 1.4.5 linux-x64 numbers match CI to the tenth (99.0 and 116.5), and the other 1.4.5 numbers match the CI figures in `compile.mjs`, so the method was sound for that commit.

These are not the shipped build path. Production compiles through `packages/cli/scripts/bun-compile.mjs`, whose `Bun.build` call registers the `unicodePropertiesInlineTrie` plugin that the plain `bun build` CLI can't take (it landed with the pdfkit 0.21 upgrade in [lolay/nowline#373](https://github.com/lolay/nowline/pull/373), after the commit measured here). Read the table as sizes of the same bundle without that plugin: the trie data adds to every row by an amount not measured here, and the same trimmed-versus-untrimmed comparison should hold. m2 s1 re-measures every target through `bun-compile.mjs` and replaces this table.

| Target | 1.4.3 | 1.4.5 | canary | canary `--trim` | canary `--trim --minify` | ceiling today |
| --- | --- | --- | --- | --- | --- | --- |
| macos-arm64 | ~80 (CI) | 97.5 | 145.5 | 80.2 | 76.7 | 105 |
| macos-x64 | | 106.1 | 155.0 | 86.5 | 83.0 | 114 |
| linux-x64 | 99.0 | 116.5 | 165.3 | 96.4 | 92.9 | 125 |
| linux-arm64 | | 116.6 | 149.6 | 89.2 | 85.6 | 125 |
| windows-x64 | | 122.4 | 166.8 | 101.1 | 97.6 | 130 |
| windows-arm64 | | 108.0 | 153.7 | 93.9 | 90.3 | 125 |

MB is MiB, as `compile.mjs` reports it. Only linux-x64 (99.0) and macos-arm64 (about 80, from #363) have a 1.4.3 number here. Plain `--trim` takes linux-x64 below its 1.4.3 size and leaves macos-arm64 at about it (80.2 against about 80), not under. `--trim --minify` puts both below, and macos-arm64 under the 80 MB that #363 asks for. The other four targets weren't measured on 1.4.3.

### What still works on a trimmed binary (linux-x64, canary)

- `scripts/smoke-binary.sh`: passes for `--trim`, `--trim --minify` and `--trim-locales=en`.
- Byte identity against the 1.4.3 binary, 5 examples (`minimal`, `minimal.fr`, `showcase`, `long`, `working-calendar`) by 7 formats, plus `--locale de-DE` and `ja-JP` SVGs: SVG, PNG, HTML, Mermaid, XLSX and MS Project are identical with and without `--minify`. 1.4.3 and 1.4.5 are identical on all of them, PDF included.
- PDF differs on canary, and the decompressed content streams are identical. Canary's zlib emits different deflate bytes. The untrimmed canary gives the same PDF hash as the trimmed one, so it's the Bun version, not `--trim`. This is the existing caveat in [`specs/export-determinism.md` § The PDF compression caveat](./export-determinism.md): the pinned per-`pdf` overrides need refreshing in the bump PR.
- `--init`, `--mcp` (initialize handshake answers) and `--serve` (HTTP 200 on `/`) all work.

### Rejected

- **`--trim-locales=en`** (another 5 MB). Any non-English render dies with "the locale data this program needs was removed by --trim": `minimal.fr`, `--locale de-DE`, `ja-JP`. A file's `locale:` directive takes any BCP-47 tag and the render uses `Intl` for tick labels, so no fixed list is safe. Out.
- **AOT `bun compile --trim`.** 116.2 MB, bigger than `bun build --compile --trim`, because the trim is blocked: `eval`/`new Function` in `lodash-es/_freeGlobal.js` and `export-png/dist/index.js:55`, and code loaded from outside the executable at `export-png/dist/index.js:58`. It also warns that `dist/resvg.wasm` isn't embedded (it wants `--asset`), and it compiles everything to machine code, a much larger behavior change. Worth a look only after `--trim` has shipped and if we want more. Note that `bun compile` runs `package.json`'s `compile` script unless given `--no-script`.
- **Holding Bun at 1.4.3** until `--trim` ships. Decided against: the Owner takes 1.4.5 and the larger binaries now, and `--trim` re-tightens the ceilings later.
- **Leaving Bun** (Node SEA, Deno compile). Their runtimes are no smaller than a trimmed Bun, and it rewrites the WASM embedding and the cross-compile matrix.

## m1 - Give Bun its own Renovate group  [fast]

Bun is tracked by the regex manager in `.github/renovate-shared.json` (`depNameTemplate: oven-sh/bun`) and rides in the "all minor and patch updates" PR, as it did in lolay/nowline#265. When the next Bun lands, that PR will fail `make compile` by 25 to 41 MB and hold every other dependency hostage, as #265 did until #368 raised the ceilings. Add a `packageRules` entry matching `oven-sh/bun` with its own `groupName` and `automerge: false`, so a Bun bump is its own PR. No changelog fragment (`no-changelog`).

Can land now, independent of m2. Check whether `renovate-shared.json` is shared with other repos before editing it; if it is, put the rule in `renovate.json`.

## m2 - Bump Bun and compile with `--trim`  [exec]

Starts when a stable Bun release ships `--trim` for `bun build --compile` (check `bun build --help | grep -- --trim`). Probably 1.4.6; Renovate's PR from m1 is the trigger.

#### s1 - Bump and flag

Set `bun-version` in `.github/workflows/ci.yml` and `build.yml`, and turn trimming on in `packages/cli/scripts/bun-compile.mjs`, not `compile.mjs`: `compile.mjs` only forwards `--target` and `--outfile`, and the build goes through `Bun.build({ compile })` so it can register the trie plugin. Canary's `bun-types` declares `compile.trim?: boolean | TrimOptions` (the equivalent of `--trim`), so the change is `trim: true` inside the `compile` object; confirm the name against the stable release's types before relying on it. Then measure every target through that script and replace the measurements table with the result.

`--minify` is a separate call: it saves another 3.5 MB per target and kept every non-PDF output byte-identical here, but it renames identifiers, so check error messages and stack traces that print class or function names, or pass `--keep-names`. It's #363's question, so it can land there instead; the table says `--trim` alone already gets macos-arm64 to about 80 MB.

#### s2 - Smoke the paths `--trim` can break

`--trim` keeps what the bundle calls statically. A feature reached only dynamically (`Bun[name]()`, a computed import) is removed and throws `ERR_FEATURE_REMOVED` at run time, and no Vitest suite can see it because they run on Node. Extend `scripts/smoke-binary.sh` with what it doesn't cover today: a render of `examples/minimal.fr.nowline` (a non-English locale), `--init` in a temp dir, and an `--mcp` initialize handshake over stdin. `--serve` needs a free port and a kill; add it if it stays simple. Run `bun check --aot --explain=trim packages/cli/scripts/bun-entry.mjs` once and paste the "kept" report in the PR.

#### s3 - PDF overrides

Refresh the pinned per-`pdf` overrides in the determinism gate for the new zlib output (`make determinism` after `make compile TARGET=local`). Content streams are unchanged; only deflate bytes move.

#### s4 - Re-tighten the ceilings

Set each `maxMb` to the CI measurement plus about 6 MB, as #368 did, and rewrite the comment block above `ALL_TARGETS`. From the canary numbers, roughly: macos-arm64 86, macos-x64 93, linux-x64 103, linux-arm64 96, windows-x64 108, windows-arm64 100. Use CI's numbers, not these.

#### s5 - Docs and changelog

- `specs/cli-distribution.md`: the size table, the "bun runtime is still the floor" paragraph, and "When to revisit" item 1, which predicted exactly this (`bun --compile --slim`); re-run its tier math.
- Size ranges in `specs/cli.md`, `specs/architecture.md` and `packages/cli/README.md` (the files #370 touched).
- `.changelog/<branch-slug>.txt`, `changed`: standalone binaries are about 20 MB smaller; a trimmed binary no longer reads a `bunfig.toml` from the working directory at startup (Bun's documented `--trim` behavior; arguably a fix).

Review tier `[check]`: it loosens nothing, but it changes what's inside every shipped binary.

## m3 - Close out  [fast]

Close lolay/nowline#367 with the before/after table from m2's CI run. Close lolay/nowline#363 if macos-arm64 is under 80 MB (with `--minify` if m2 took it), else update it with the new baseline.

## Open questions

1. Take `--minify` in m2, or leave it to #363?
