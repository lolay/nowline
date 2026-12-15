# CLI distribution — single binary

**Status:** active. Supersedes [`specs/handoffs/m2c.md`](./handoffs/m2c.md) § 11 ("Tiny and Full CLI Distribution") and Resolution § 5 ("Tiny and full CLI distribution — two binaries from day one").

## Decision

Ship **one** compiled `nowline` binary per platform, bundling every `@nowline/export-*` package (SVG, PNG, PDF, HTML, Markdown+Mermaid, XLSX, PowerPoint, MS Project XML).

No `nowline-full` companion binary. No `@nowline/cli-full` npm package. No tiered Homebrew formulas. One Debian package. One artifact name pattern (`nowline-<os>-<arch>`).

## Why we reversed m2c

m2c § 11 was written with a budgeted assumption that `bun --compile` produced a small standalone binary on top of which the JS payload (parser, layout, renderer, exporters) and the heavy native deps (`resvg-js`, `pdfkit`, `exceljs`) would be the dominant size contributors. Under that assumption a "tiny" binary at ~50 MB and a "full" binary at ~58–62 MB looked like a meaningful 8–12 MB win for the most-installed download path.

Empirical measurement after m2k (macOS arm64, bun 1.3.13, current source) showed the assumption was wrong:

| Build | Compiled binary | JS payload (non-compiled) | Native asset |
|---|---|---|---|
| Bun runtime alone (`/opt/homebrew/Cellar/bun/.../bun`) | 60 MB | n/a | n/a |
| SVG-only (every `@nowline/export-*` external) | 61.6 MB | 1.5 MB | none |
| Tiny as m2c specified (PNG only) | 65.0 MB | 1.5 MB | resvg.node 3.5 MB |
| Full as m2c specified (every format) | 69.6 MB | 6.3 MB | resvg.node 3.5 MB |

Or as arithmetic: `60 (bun runtime) + ~1.5–6.3 (our JS) + 3.5 (resvg native) ≈ measured size`.

The bun runtime is **92% of the tiny binary**. The full set of optional exporters (PDFKit + ExcelJS + svg-to-pdfkit + the three pure-string exporters) adds only **5 MB** to the compiled binary because bun's tree-shaker is effective — ExcelJS shows 22 MB on disk but only ~1.7 MB ends up in the binary.

So the m2c split was paying:

- A doubled CI matrix (every PR ran 6 compile-smoke jobs instead of 3).
- A doubled release matrix (12 platform builds instead of 6).
- A second `.deb` per arch with `Conflicts:` / `Replaces:` plumbing.
- A second Homebrew formula with `conflicts_with` plumbing.
- A second npm package (`@nowline/cli-full`) as a shim.
- README + spec maintenance: every export package documenting "tiny vs full" status; CLI README documenting the runtime "not available in this build" error path; install copy explaining when to pick which.
- Source code: `compile.mjs` `--variant` plumbing; CLI render dispatch's `isMissingExporterError` / `buildMissingExporterMessage` machinery; tests for that machinery.

…in exchange for a **5 MB / 7%** size delta on the default download (or ~3.4 MB / 5% if we'd dropped only PNG from tiny).

The win didn't justify the surface area. We collapsed.

## What's preserved

- **Dynamic `import()` format dispatch** in [packages/cli/src/commands/render.ts](../packages/cli/src/commands/render.ts). Each format-specific exporter is loaded on demand. This costs nothing at runtime (bun bundles them all anyway), but it keeps the door open if a future profile change ever justifies re-introducing a tier — re-extracting an exporter would be a `compile.mjs` `--external` flag, not a source refactor.
- **Per-package boundary**: every `@nowline/export-*` package keeps its own `package.json`, README, dependencies, and tests. Library consumers (a Mermaid-only embed site, an LSP that wants only PDF) still install only the package they need; they don't inherit the CLI's "ship everything" choice. The collapse is purely a CLI distribution choice, not an architectural change.
- **The bun runtime is still the floor.** It was ~60 MB when this was decided and is ~85 to ~110 MB by platform on Bun 1.4.5 (see Size budget). We can't shrink it without leaving `bun --compile`. If we ever did, the calculus that produced this single-binary decision would change.

## Size budget

Ceilings are **per target** rather than global, asserted in CI by [`packages/cli/scripts/compile.mjs`](../packages/cli/scripts/compile.mjs). Bun's standalone runtime varies by ~25 MB across platforms (with Bun 1.4.5, darwin-arm64 is the smallest at ~85 MB; linux-x64 is ~102 MB; windows-x64 is ~110 MB), so a single global cap would either let darwin regressions slide or fail every Linux/Windows build.

| Target          | Measured | Ceiling | Headroom |
| --------------- | -------- | ------- | -------- |
| `darwin-arm64`  | ~94 MB   | 100 MB  | ~6 MB    |
| `darwin-x64`    | ~102 MB  | 108 MB  | ~6 MB    |
| `linux-x64`     | ~113 MB  | 119 MB  | ~6 MB    |
| `linux-arm64`   | ~113 MB  | 119 MB  | ~6 MB    |
| `windows-x64`   | ~119 MB  | 125 MB  | ~6 MB    |
| `windows-arm64` | ~104 MB  | 110 MB  | ~6 MB    |

Measured sizes are from Bun 1.4.5 (CI for Linux; macOS and Windows cross-compiled on linux-x64, which matches CI to the tenth), and each ceiling is that plus about 6 MB. Bun 1.4.4 grew the macOS and Linux binaries by 16 to 18 MB with the same bundle (linux-x64 went from 99.0 MB on 1.4.3 to 116.5 MB on 1.4.5, [lolay/nowline#367](https://github.com/lolay/nowline/issues/367)), and the ceilings were raised once to accept it. Whitespace minification and storing the MCP preview page compressed then took 2.8 MB off every target ([lolay/nowline#363](https://github.com/lolay/nowline/issues/363)). Getting macOS arm64 under 80 MB needs Bun's `--trim`, which waits for a stable Bun release ([`bun-trim.md`](./bun-trim.md) m2).

Headroom comfortably absorbs Bun patch versions and most minor bumps; a new exporter, native dependency, or Bun major bump should still trip the ceiling and force the explicit conversation called out below.

If a build breaches its target's ceiling, the next conversation re-opens the tier question — but with measurements, not assumptions.

## When to revisit

Re-read this doc and re-measure if any of the following becomes true:

1. **Bun runtime drops materially** (e.g. `bun --compile --slim` lands a 20 MB runtime). Then the 5 MB exporter delta becomes a 25 MB delta and a tier potentially earns its keep. Bun's `--trim` (canary as of 1.4.6) is this case: it takes linux-x64 below its Bun 1.4.3 size and macOS arm64 under 80 MB, and every target 14 to 27 MB below its 1.4.5 size. Plan in [`bun-trim.md`](./bun-trim.md).
2. **A new exporter adds > 5 MB to the compiled binary.** The current "darwin-arm64 fits in 100 MB / linux-x64 in 119 MB" math depends on each exporter being small once tree-shaken; a heavyweight format would re-open the question.
3. **A new distribution channel emerges with hard size limits.** Today every channel (Homebrew, .deb, GitHub Release, npm) tolerated ~70 MB without complaint when this was written; re-check it against the ~95 to ~120 MB binaries now.
4. **Profile data shows users actually want a smaller download.** No one has asked yet; the current premise is "if we measured wrong, fix it; don't speculate."

## Distribution channels (current)

- **GitHub Releases:** six binaries per release (`nowline-macos-arm64`, `nowline-macos-x64`, `nowline-linux-x64`, `nowline-linux-arm64`, `nowline-windows-x64.exe`, `nowline-windows-arm64.exe`), plus the `nowline.1` (CLI surface) and `nowline.5` (full DSL reference) man pages (mdoc, hand-authored — see m2l in [`specs/milestones.md`](./milestones.md)).
- **Checksums and provenance:** a `SHA256SUMS` asset and build-provenance attestations for the binaries and `.deb`; see [Verify a download](#verify-a-download).
- **Homebrew:** one `Formula/nowline.rb` in `lolay/tap`. Auto-updated by [`.github/workflows/release.yml`](../.github/workflows/release.yml). Installs the binary at `bin/nowline`, the section-1 man page at `share/man/man1/nowline.1` via a `resource "manpage"` block, and the section-5 man page at `share/man/man5/nowline.5` via a `resource "manpage5"` block.
- **Debian/Ubuntu:** one `nowline_<version>_<arch>.deb` per arch. Installs the binary at `/usr/bin/nowline`, the section-1 man page at `/usr/share/man/man1/nowline.1.gz`, and the section-5 man page at `/usr/share/man/man5/nowline.5.gz` (`gzip -n -9` for byte-stable output, per Debian policy 12.3). No `Conflicts:` / `Replaces:` plumbing.
- **npm:** `@nowline/cli` (a JS package that runs on user-installed Node 22+ or Bun). Much smaller than the standalone binary because the runtime is the user's. The `"man"` field in `package.json` lists both `nowline.1` and `nowline.5`, so `npm install -g` installs both pages on Unix.
- **Library packages:** every `@nowline/core`, `@nowline/layout`, `@nowline/renderer`, `@nowline/export-core`, and `@nowline/export-*` continues to ship to npm independently.

## Verify a download

Every release from the one that introduced them carries a `SHA256SUMS` asset and a signed build-provenance attestation for each binary and `.deb`. Neither covers the man pages. Releases before that have neither.

Checksums, from the folder holding the downloads (`--ignore-missing` skips the files you didn't download):

```bash
curl -LO https://github.com/lolay/nowline/releases/latest/download/SHA256SUMS
sha256sum -c SHA256SUMS --ignore-missing
```

On macOS, `shasum -a 256 -c SHA256SUMS --ignore-missing` does the same.

Provenance proves the file was built by this repository's release workflow from a tagged commit, which a checksum fetched from the same release page can't (anyone who could swap the binary could swap the list):

```bash
gh attestation verify nowline-linux-x64 --repo lolay/nowline
```

For the npm packages, npm publishes a provenance statement with each version (source commit and workflow run, shown on the package's npm page). In a project that depends on them, this verifies the registry signatures and those statements:

```bash
npm audit signatures
```

The Homebrew formula embeds the same SHA-256s and Homebrew verifies them on install. Provenance covers where the files were built, not what the code does.

## Related decisions retained from m2c

- **Per-format package boundary** (m2c Resolution § 1): unchanged. Seven packages plus `@nowline/export-core` is still the right shape because it serves **library** consumers (browsers, LSPs, embed scripts) that want format granularity. The CLI happens to bundle all of them; that's a CLI choice, not a packaging change.
- **Dynamic `import()` for format dispatch** (m2c § 3 "CLI import strategy"): unchanged. Still useful for cold-path avoidance and future flexibility.
- **Font resolver, asset pipeline, determinism contracts** (m2c § 10, etc.): unchanged. The collapse is only about which export packages bundle into the CLI binary; nothing about how those packages work.

## MCP server distribution (`@nowline/mcp`)

m4.8 adds `@nowline/mcp` — a separate npm package (`packages/mcp/`) that ships as an MCP server. Its distribution is distinct from and independent of the CLI binary distribution described above. `@nowline/mcp` installs via npm (not `bun compile`), so it is not a standalone binary and has no size budget analogous to the CLI's.

### Two install forms, one codebase

- **MCP CLI** — harnesses reference `npx @nowline/mcp` in their MCP config (the Grok Build desktop app's `.cursor/mcp.json`, VS Code settings, Claude Code). The harness spawns the server as a child process and communicates over stdin/stdout.
- **MCP Desktop** — the same `@nowline/mcp` package bundled as a `.mcpb` file, which Claude Desktop installs from the GitHub Release asset (double-click, or Settings > Extensions > Advanced settings > Install Extension…) and runs locally.

Neither form requires a separate binary download. The `nowline` CLI binary's `--mcp` flag serves the same server for users who already have the CLI installed, and `nowline --mcp-install [<client>]` registers it with their harnesses; `npx @nowline/mcp` is the canonical path for hand-written harness configs.

### Distribution channels (marketplace-first)

Where a harness has an official marketplace, publish there and **only** there. Skip community directories (cursor.directory). MCP servers have no public per-server marketplace record page (Grok Build and VS Code surface them through in-editor, registry-backed galleries only), so official-client install deep links — "Add to Cursor" (`cursor://anysphere.cursor-deeplink/mcp/install`) and "Install in VS Code" (`vscode:mcp/install`) — are permitted on Nowline-owned surfaces (the `nowline.io/install/mcp` page) as a one-click shortcut to the same registry/`npx @nowline/mcp` config. Manual config is a fallback where neither applies.

| Channel | Form | How | CI |
|---------|------|-----|-----|
| npm | npm package | Published in the `pack-npm` / `publish` (npm) cells | Automated |
| Public MCP registry (`io.nowline/nowline`) | Registry entry | `publish-mcp.yml` via DNS domain auth + `mcp-publisher publish` | Automated |
| Official Cursor Marketplace | Registry-sourced | Reads the public MCP registry | Automated (registry-sourced) |
| Official VS Code MCP gallery | Registry-sourced | Reads the public MCP registry | Automated (registry-sourced) |
| GitHub Release | `nowline.mcpb` | Built in `pack-mcp-mcpb`; attached by `publish-mcp.yml` | Automated |
| Claude Desktop | `.mcpb` | Users install the release asset; the directory no longer accepts `.mcpb` submissions | Automated (release asset) |
| Gemini CLI Extension channel | `gemini-extension.json` | Gallery crawls repos with the `gemini-cli-extension` topic | Automated (crawler) |
| Repo plugin marketplace (`lolay/nowline`) | Agent plugin (`plugins/nowline/`) | Claude Code `/plugin install nowline --marketplace lolay/nowline`; Copilot CLI `copilot plugin marketplace add lolay/nowline`; Codex reads the same marketplace. See [`specs/mcp.md`](./mcp.md) § Plugin bundle | Version synced at release cut; no publish step |
| Claude Code | MCP CLI (manual) | `nowline --mcp-install claude-code`, `claude mcp add nowline -- npx -y @nowline/mcp`, or `.mcp.json` when not using the plugin | n/a (user config) |
| Codex CLI | MCP CLI (manual) | `nowline --mcp-install codex` or a `~/.codex/config.toml` entry (preferred over the plugin: Codex starts plugin servers in the plugin cache and sends no MCP roots; see [`specs/mcp.md`](./mcp.md) § Plugin bundle) | n/a (user config) |
| Other local harnesses | MCP CLI (manual) | `nowline --mcp-install <client>` (Antigravity, Muse Code, OpenCode, GitHub Copilot CLI, Windsurf, Zed, Amp, Goose; [`specs/cli.md`](./cli.md) § `--mcp-install`) | n/a (user config) |

Note: Cursor Marketplace and VS Code MCP gallery are both fed by the public MCP registry. Updating the registry entry is the single action that surfaces the MCP server in both IDEs.

### Naming and publishing-id convention (going-forward)

This section is the authoritative record for artifact ids. Already-published VS Code/Cursor `.vsix` artifacts keep their existing ids and are **not** renamed to apply this convention.

| Channel | OSS id (Nowline Local) | Hosted id (Nowline) |
|---------|--------|--------|
| npm | `@nowline/mcp` | n/a (the hosted server is a Go remote server, not an npm package) |
| Public MCP registry | `io.nowline/nowline` | `io.nowline/nowline-cloud` |
| Claude Desktop Extensions | `name: nowline` in `.mcpb` manifest (display name "Nowline Local") | n/a (the hosted server is remote; no `.mcpb`) |
| Anthropic's directory (plugins and connectors) | n/a (OSS isn't submitted; repo marketplace only) | `nowline-cloud` |
| Cursor Marketplace | `nowline` (local/stdio entry) | `nowline-cloud` (remote entry) |
| VS Code MCP gallery | `nowline` (local/stdio entry) | `nowline-cloud` (remote entry) |
| Gemini CLI extension | `name: nowline` | `name: nowline-cloud` (separate extension, shipped from the proprietary side) |
| Agent plugin (Claude Code, Copilot CLI, Codex, Grok Build) | `nowline` in marketplace `nowline` (`nowline@nowline`) | `nowline-cloud`, never in this repo's marketplace |
| VS Code / Cursor `.vsix` | `nowline.vscode-nowline` (unchanged) | n/a |

**Display names:** "Nowline Local" for the OSS server (no "OSS" suffix; its ids did not change with the display name), and "Nowline" for the hosted server at `https://mcp.nowline.io/mcp`. Enterprise naming is deferred.

**Hard rules:**
- The OSS id is the bare `nowline`, never suffixed `-oss`. The hosted id is `nowline-cloud` on every channel; it stays changeable until a listing is first published.
- The OSS/hosted tool contract is [`specs/mcp-tool-names.md`](./mcp-tool-names.md); the hosted server adds sign-in-gated Pro tools (`search_roadmaps`, cloud save).
- Hosted artifacts ship only from the proprietary side, never from `lolay/nowline`. This repo's plugin marketplace lists OSS plugins only. The hosted server runs a released CLI with `--no-local-files`; the hosted side pulls that release.

See [`specs/releasing.md`](./releasing.md) § MCP publishing artifacts for the release pipeline integration and [`specs/mcp.md`](./mcp.md) for the full harness coverage matrix.
