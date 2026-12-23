# Nowline — Architecture Specification

## Organization and Repositories

The core tooling lives under the **lolay** GitHub organization. Copyright **Lolay, Inc.**

| Repo | Type | License | Contents |
|------|------|---------|----------|
| `lolay/nowline` | OSS monorepo | Apache 2.0 | Engine packages (core, layout, renderer, exporters), CLI, LSP, in-tree VS Code extension, browser embed (`@nowline/embed`), GitHub Action source (`packages/nowline-action/`), examples, docs |
| `lolay/nowline-action` | OSS Marketplace mirror | Apache 2.0 | Compiled GitHub Action — `action.yml` and minified `dist/` populated by `release.yml` on every tag. No source code; the source lives in this monorepo at `packages/nowline-action/`. The mirror exists so the Action is listable on GitHub Marketplace (which requires `action.yml` at repo root). |
| `lolay/nowline-obsidian` | OSS Marketplace mirror | Apache 2.0 | *Planned (m4.5).* Obsidian plugin — `manifest.json`, `README.md`, `LICENSE`, and release assets populated by `release.yml` on every tag. No source code; the source will live in this monorepo at `packages/obsidian-plugin/`. The mirror exists because Obsidian's community directory requires `manifest.json` and release assets at repo root — the same root-repo constraint as `lolay/nowline-action`. |
| Infrastructure repository | Cloud control plane | Apache 2.0 (private during bootstrap) | Terraform for every GCP project, billing link, IAM grant, Workload Identity Federation pool, org policy, and Firebase Hosting resource Lolay operates for Nowline. **No application code, no cloud resources outside of TF.** This monorepo deploys nothing into it: the embed ships through npm and jsDelivr, not a Lolay-hosted CDN (see [`embed.md`](./embed.md) § Distribution). |

This shape mirrors [Mermaid's split](https://github.com/mermaid-js): parser-coupled packages (parser, layout, renderer, embed, plugins, and IDE extensions) live together in the monorepo because cross-package changes are common; write-only mirror repos exist only where a registry or marketplace requires files at a repository root (the GitHub Action and the Obsidian plugin).

Proprietary web apps (free viewer, Pro editor, enterprise) are developed in private repositories owned by Lolay, Inc. They consume the OSS packages documented here via npm.

### Dependency Rule

Dependencies flow one direction: downstream consumers depend on OSS, never the reverse. All paid apps consume OSS packages via npm. No OSS package may import from a proprietary repo.

Infrastructure dependencies flow the same way: the infrastructure repository provisions the cloud projects every other repo's deploy pipeline targets. This repo's `release.yml` *consumes* the infra repo's `terraform output` values (wired into GitHub environment-scoped variables per the infra repo's `ops/runbook.md`); it never reaches back to mutate cloud state directly. The only documented exception is Squarespace DNS — no Terraform provider exists, so DNS edits are manual against the infra repo's `ops/dns.md` inventory.

### Discoverability

`lolay/nowline` is the hub. Its README links to all satellite OSS repos. Each satellite repo links back to `lolay/nowline`. GitHub topics (`nowline`, `roadmap`, `dsl`) reinforce discoverability under the `lolay` org.

## OSS Monorepo Structure (`lolay/nowline`)

Managed with **pnpm workspaces**. All packages share a single version and release cycle.

```
nowline/
  packages/
    core/                        # @nowline/core — Langium grammar, parser, AST, validation
    layout/                      # @nowline/layout — Positioning engine (AST → positioned model)
    renderer/                    # @nowline/renderer — SVG renderer (positioned model → SVG)
    export-core/                 # @nowline/export-core — Shared types, unit converter, PDF page-size parser, font resolver
    export-png/                  # @nowline/export-png — PNG via @resvg/resvg-wasm (pure WASM, byte-reproducible across hosts)
    export/                      # @nowline/export — shared export kernel: parse→resolve→layout→renderSvg→format adapter; one code path for every surface (see export-determinism.md). The `./node` subpath is the Node-only asset reader (`readAssetUnder`, `createAssetResolver`); the main entry stays browser-safe
    export-pdf/                  # @nowline/export-pdf — Vector PDF via PDFKit + svg-to-pdfkit
    export-html/                 # @nowline/export-html — Self-contained HTML page with inline pan/zoom
    export-mermaid/              # @nowline/export-mermaid — Markdown + Mermaid `gantt` block
    export-xlsx/                 # @nowline/export-xlsx — Five-sheet workbook via ExcelJS
    export-msproj/               # @nowline/export-msproj — MS Project import XML
    export-pptx/                 # @nowline/export-pptx — One-slide PowerPoint deck of native, editable shapes; OOXML zipped by fflate
    config/                      # @nowline/config — config file lookup and loader, and the option schema the surfaces share (see surface-options.md)
    cli/                         # @nowline/cli — `nowline` CLI, every export format, ~95 to ~120 MB standalone binary
    lsp/                         # @nowline/lsp — Language server (validation, completion, navigation)
    vscode-extension/            # VS Code / Cursor extension wrapping @nowline/lsp
    embed/                       # @nowline/embed — esbuild IIFE that renders `nowline` blocks in the browser
    nowline-action/              # GitHub Action source (mirrored to lolay/nowline-action on release)
    browser/                     # @nowline/browser (m4.7) — single-call browser pipeline (renderSource / parseSource); consolidates embed + VS Code render-pipeline glue
    preview-shell/               # @nowline/preview-shell (m4.7) — framework-agnostic viewport chrome (zoom/pan/fit/minimap/diagnostic table); consumed by VS Code webview and downstream browser apps
    preview/                     # @nowline/preview — live-preview controller over preview-shell + browser
    share-link/                  # @nowline/share-link — packs a roadmap into a share URL; no deps
    lsp-worker/                  # @nowline/lsp-worker (m4.7) — Web Worker packaging of @nowline/lsp + CodeMirror client adapter
    mcp/                         # @nowline/mcp (m4.8) — MCP server: typed tool surface over the CLI's capabilities (validate/render/read/create/update/delete/list/export); nowline://reference + nowline://examples resources; stdio + .mcpb; local only, no auth
    integration-tests/           # private — end-to-end and determinism suites; never published
  grammars/
    nowline.tmLanguage.json      # TextMate grammar for syntax highlighting
  examples/                      # Example .nowline files (also `nowline --init` templates) — m4.7 adds showcase.nowline as the canonical "couple of swimlanes + linear flow + one parallel block + anchor + milestone" sample
  tests/                         # Renderer manual-validation fixtures (one stressed axis per file)
  scripts/                       # Repo-wide build / packaging scripts
  specs/                         # Design specs for the OSS tooling
  package.json                   # Workspace root
  LICENSE                        # Apache 2.0
```

## Package Dependency Graph

Drawn from each package's `src/` imports. Every node is `@nowline/<name>` except `vscode-extension` and `nowline-action`. Solid arrows are runtime imports; dotted ones are type-only imports, dynamic `import()`, or (for the Action) a CLI it installs and runs. There are no cycles.

The engine:

```mermaid
graph TD
  layout --> core
  renderer --> layout & core
  browser --> renderer
  exportcore["export-core"] --> core
  exportcore -.->|types| layout
  formats["export-html, -pdf,<br/>-mermaid, -msproj, -pptx, -xlsx"] --> exportcore
  png["export-png"] -.->|dynamic| exportcore
  export --> renderer & config
  export -.->|dynamic| formats & png
  config --> exportcore & layout & sharelink["share-link"]
  lsp --> core
  lspworker["lsp-worker"] --> lsp
```

The surfaces and their browser-side building blocks:

```mermaid
graph TD
  previewshell["preview-shell"] -.->|types| browser
  preview --> browser & previewshell
  embed --> browser & sharelink["share-link"]
  mcp --> export & config & sharelink & preview
  cli --> export & mcp & config & renderer
  vscode["vscode-extension"] --> export & config & browser & previewshell & lsp
  action["nowline-action"] --> layout
  action -.->|"npm + exec"| cli
```

To keep the pictures small, they leave out an edge to `core`, `layout` or `export-core` from a package that already reaches it through a drawn edge: `browser`, the exporters, `mcp`, `cli`, `embed` and `vscode-extension` all import those three directly for types, theme names and date helpers. `share-link` has no dependencies. The private `integration-tests` package depends on the engine for its suites and is never published.

- **@nowline/export** (the shared kernel) imports core, layout, renderer and the browser-safe `@nowline/config/window-rules` subpath (the window and split rules; it never reaches config's main entry, which pulls in `node:fs`), and loads each `@nowline/export-*` adapter by dynamic `import()` when its format is asked for. It is the single export code path; `@nowline/cli`, `@nowline/mcp`, `vscode-extension` and the downstream web apps all call it rather than each re-implementing parse → layout → render → format. See [`export-determinism.md`](./export-determinism.md).
- **@nowline/config** holds the config file lookup and loader (`.config/nowline.yaml` or `.config/nowline/config.yaml` in the working directory, else the same names in the user config directory; `--config <file>` overrides) and the option schema the CLI, `--serve`, MCP and the extension share ([`surface-options.md`](./surface-options.md)). It also owns the window and split rules (`window-rules.ts`, also the `@nowline/config/window-rules` subpath): which formats take `from`, `until` and `split`, the date order, and the sentence for each violation, naming each value by its source. The kernel and the CLI call them rather than each carrying a copy. It also owns the `share-url` template rule (the MCP server's share links), so it depends on `@nowline/share-link` for the default.
- **@nowline/preview-shell** imports `@nowline/browser` and `@nowline/layout` for types only, so a shell-only bundle carries no engine code. `@nowline/preview` adds the runtime render loop on top.
- **@nowline/mcp** (m4.8) runs `validate_roadmap`, `read_roadmap`, `create_roadmap`, `update_roadmap`, `delete_roadmap` and `list_roadmaps` on `@nowline/core`, and `render_roadmap` and `export_roadmap` in-process through `@nowline/export`, with no `nowline` CLI shell-out on the canonical `npx @nowline/mcp` path, so its bytes match the CLI's and the extension's per `export-determinism.md`. It also depends on `@nowline/config` (options), `@nowline/share-link` (the `share_roadmap` tool) and `@nowline/preview` (bundled into the MCP Apps UI, with `browser` and `preview-shell` under it). These are hard dependencies; only showing the UI is up to the host. No cloud deps; local only.
- **@nowline/cli** depends on `@nowline/export` for every format, `@nowline/mcp` for `--mcp`, `@nowline/config` for the config file, and `@nowline/renderer` for `--serve`. It imports no `@nowline/export-*` adapter directly.

pnpm's strict linking is what's enforced: a package can import only what its `package.json` declares, so an undeclared import fails to resolve. The reverse isn't checked, and some declared dependencies go unused (the CLI declares every `@nowline/export-*` adapter but reaches them only through `@nowline/export`), so read the graph from the imports, not the manifests. Dependencies flow downward only; nothing imports upward or sideways.

### Core layers

- **@nowline/core** — Langium grammar, parser, typed AST, and validator. Pure TypeScript; no DOM, no Node-specific APIs in the hot path. Zero internal deps.
- **@nowline/layout** — Layout engine. Takes the AST and produces a positioned model (x/y coordinates, dimensions, connection points). Pure computation, no rendering.
- **@nowline/renderer** — SVG renderer. Takes the positioned model and produces a deterministic SVG string. Reads local assets referenced from the roadmap (e.g. company logos) via an injectable asset resolver so the package stays browser-safe — see § Local Asset Resolution. Also owns `stageRoadmap`, the one staging function (parse and validate, resolve includes, include-error precedence, logo load, layout) that the render pipelines share — see [`surface-options.md`](./surface-options.md) §3.3. It therefore depends on core as well as layout.

### Export packages

- **@nowline/export-core** — Shared types, unit converter, PDF page-size parser, AST helpers, the bundled DejaVu fonts (decoded for the browser by `loadBundledFontsForBrowser`) and the font resolver. The main entry is browser-safe: it imports no Node builtin and reads no `Buffer` or `process`. The Node font resolver (`resolveFonts`), the bundled-font loaders and paths and the platform probe list are the Node-only subpath `@nowline/export-core/fonts/node`, which the CLI, MCP, the VS Code extension, export-pdf and export-png's fallback import. The other `export-*` packages depend on this for common plumbing.
- **@nowline/export-png** — PNG via [`@resvg/resvg-wasm`](https://github.com/yisibl/resvg-js) (pure WebAssembly; byte-reproducible across hosts and bundlable into a single universal artifact, unlike the native `@resvg/resvg-js` `.node` addon). See [`export-determinism.md`](./export-determinism.md) § PNG rasterizer correction.
- **@nowline/export** — Shared export kernel. The single code path from `.nowline` source to any of the nine artifacts (parse → resolve includes → layout → `renderSvg` → format adapter), parameterized by a runtime-agnostic `HostEnv`. Every surface (CLI, MCP, extension, web apps) calls this rather than re-implementing the pipeline; this is what enforces [`export-determinism.md`](./export-determinism.md).
- **@nowline/export-pdf** — Vector PDF via [`pdfkit`](https://github.com/foliojs/pdfkit) + `svg-to-pdfkit`. Node-only by decision (PDFKit, `node:stream`, the Node font resolver): it is not part of the browser surface and is not in the browser determinism leg.
- **@nowline/export-html** — Self-contained HTML page with inline pan/zoom JS. Browser-safe, as are `export-mermaid`, `export-msproj`, `export-pptx` and `export-xlsx`: `packages/integration-tests/test/browser-bundle.test.ts` bundles each of the five with esbuild `--platform=browser`, and the browser determinism leg exports them in Chromium (as it does `export-png`).
- **@nowline/export-mermaid** — Markdown file with a Mermaid `gantt` block, for embedding in READMEs and wikis that already render Mermaid.
- **@nowline/export-xlsx** — Five-sheet workbook via [`exceljs`](https://github.com/exceljs/exceljs).
- **@nowline/export-msproj** — MS Project import XML.
- **@nowline/export-pptx** — One-slide PowerPoint deck of native, editable shapes (bars, lanes, milestones, arrows, labels): OOXML parts written by hand and zipped by `fflate`. Browser-safe; it reads the portable SVG, so it needs no fonts. Spec: [`pptx-export.md`](./pptx-export.md).

### Surfaces

- **@nowline/cli** — Command-line entry point. Renders and exports through `@nowline/export`, hosts `@nowline/mcp` for `--mcp`, and reads the config file through `@nowline/config`. Compiled to standalone binaries via `bun compile`. See [`cli.md`](./cli.md) and [`cli-distribution.md`](./cli-distribution.md).
- **@nowline/lsp** — Language server. Reuses core's parser/validator behind the LSP wire protocol so editors get the same diagnostics as the CLI. See [`ide.md`](./ide.md) and [`lsp.md`](./lsp.md).
- **vscode-extension** — VS Code / Cursor extension that boots `@nowline/lsp` and registers commands. Lives in this monorepo at `packages/vscode-extension/`. Published as `nowline.vscode-nowline` on both the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=nowline.vscode-nowline) and [Open VSX](https://open-vsx.org/extension/nowline/vscode-nowline) from monorepo CI (`release.yml`) via `vsce publish` and `ovsx publish`. No standalone `lolay/nowline-vscode` repo is planned: both marketplaces publish from a built package directory and impose no repo-root constraint. After m4.7, the webview's render pipeline is a thin shim over `@nowline/browser` and the inline shell template is replaced by `@nowline/preview-shell`.
- **@nowline/embed** — Browser bundle (esbuild IIFE) that finds ` ```nowline ` fenced code blocks in a page and renders them client-side. Mirrors [Mermaid's](https://mermaid.js.org) embed surface (`initialize` / `render` / `parse` / `init`). Renders through `@nowline/browser` (its `render` / `parse` are re-exports) and builds share links with `@nowline/share-link`. See [`embed.md`](./embed.md).
- **GitHub Action** (`packages/nowline-action/`, mirrored to `lolay/nowline-action`) — Renders `.nowline` files in CI for hosts that strip `<script>` tags (GitHub READMEs, issue comments). Renders by installing `@nowline/cli` and running `nowline`, so rendering couples to the engine only through the command-line interface. It also bundles `@nowline/layout` to validate its `theme` and `now` inputs before it runs the CLI (`packages/nowline-action/src/inputs.ts`). Source ships in the monorepo for lock-step PRs with the CLI it drives; the mirror repo carries the compiled `action.yml` + `dist/` for Marketplace listing. See [`embed.md`](./embed.md) § GitHub Action.
- **@nowline/browser** (m4.7) — Single-call browser pipeline. Public API: `renderSource(source, options)` and `parseSource(source, options)`. Consolidates today's `packages/embed/src/pipeline.ts` and `packages/vscode-extension/src/preview/render-pipeline.ts`; keeps the VS Code branch's Node `fs`-backed include resolver as a pluggable hook. Re-exports the canonical showcase example (see `examples/showcase.nowline`) as a string so downstream apps don't copy-paste it.
- **@nowline/preview-shell** (m4.7) — Framework-agnostic viewport chrome. Public API: `mountPreview(rootEl, options) → { setSvg, setDiagnostics, dispose, fitPage, fitWidth, ... }`. Its `gestures` option (`'full'` or `'cooperative'`, also `setGestures`) picks what one finger does on a touch screen ([`ide.md`](./ide.md)). Hoists ~1000 LOC of zoom/pan/fit/minimap/diagnostic-table logic out of the VS Code webview's inline template into a reusable ES module. No opinion on text editor or message bus. Also exports the shared render-convention helpers: `applyRenderResult`, `classifyRenderResult`, `themeOverrideToDiagramTheme`, `nowOverrideToToday` (type-only `@nowline/browser` and `@nowline/layout` deps, so shell-only bundles remain engine-free).
- **@nowline/preview** — Layer 2 live-preview controller. `mountLivePreview(rootEl, opts)` wraps `mountPreview` and owns the `renderSource → applyRenderResult` loop with optional debounce; an empty source clears the diagram. Every entry point is injectable: `render?`, `apply?`, `beforeRender?`. Returns the raw `PreviewHandle` for direct imperative control. Depends on `@nowline/preview-shell` + `@nowline/browser`; kept in a separate package so importing `mountPreview` alone never pulls in the render engine.
- **@nowline/lsp-worker** (m4.7) — Browser-side packaging of `@nowline/lsp`. Ships a Web Worker entry (`@nowline/lsp-worker/worker`) and a thin client adapter (`@nowline/lsp-worker/client`) that CodeMirror's `@codemirror/lint` / `@codemirror/autocomplete` / hover extensions can consume via standard LSP-over-`postMessage`. The Node-side `@nowline/lsp` continues to power the VS Code extension; the worker package only adds a browser packaging without changing what the language server does. See [`lsp.md`](./lsp.md) for the wire-protocol contract (range deltas on `textDocument/didChange`).
- **@nowline/mcp** (m4.8) — MCP server. Entry point: `npx @nowline/mcp` (MCP CLI, stdio) or the `.mcpb` bundle (MCP Desktop, Claude Desktop one-click). Tools and their names: [`specs/mcp-tool-names.md`](./mcp-tool-names.md) (the OSS/Pro contract); arguments and behavior: [`specs/mcp.md`](./mcp.md). `render_roadmap`/`export_roadmap` run **in-process** via the shared `@nowline/export` kernel — no `nowline` binary dependency on the canonical path — so output is byte-identical to the CLI per [`export-determinism.md`](./export-determinism.md). Resources: `nowline://reference` (DSL grammar / man page from `nowline.5`) and `nowline://examples` (canonical roadmap examples from `examples/`). For hosts that support MCP Apps, `render_roadmap` also returns an HTML resource that mounts `@nowline/preview` (over `@nowline/browser` and `@nowline/preview-shell`) for a live in-chat preview; the bundle always ships, and the host decides whether to show it. Local only: no network, no auth, no cloud endpoints; open-core boundary enforced. The `nowline` binary's `--mcp` flag starts the same server code hosted by the CLI (power-user path). See [`mcp.md`](./mcp.md) and [`cli-distribution.md`](./cli-distribution.md) § MCP distribution.

## Technology Choices

| Concern | Choice | Rationale |
|---------|--------|-----------|
| Language | TypeScript | Single language across parser, renderer, CLI, embed. Langium requires TS. |
| Parser | Langium | TypeScript-native, generates typed AST from a grammar file, provides LSP server for free. |
| Package manager | pnpm | Strict dependency resolution prevents phantom imports. Fast installs, content-addressable store, superior workspace filtering. Pinned by the `packageManager` field in the root `package.json`, the one place the version is written. |
| CLI binary | `bun compile` | Produces standalone binaries (~95 to ~120 MB by platform; see [`cli.md`](./cli.md) § Binary Size Budget) from TypeScript. No Node.js install required for end users. |
| SVG rendering | Custom (TypeScript) | SVG is a text format — template-based generation is simpler than a rendering library dependency. |
| PNG conversion | resvg-wasm | SVG → PNG rasterization via [`@resvg/resvg-wasm`](https://github.com/yisibl/resvg-js). Pure WebAssembly: one binary works in Node, Bun, and the browser, bundles into a single universal artifact, and rasterizes bit-reproducibly across hosts (native `@resvg/resvg-js` is faster but is a platform-specific `.node` addon and can vary by CPU/SIMD). Chosen so every surface shares one rasterizer per [`export-determinism.md`](./export-determinism.md). |
| PDF generation | PDFKit | Pure JS, no native deps (~2MB). Walks the positioned model to produce true vector PDFs. Bundles cleanly with `bun compile` — no Chromium dependency. |
| XLSX generation | ExcelJS | Mature (13M weekly downloads), excellent data/formatting/auto-filter support. ~1 MB JS — negligible impact on the ~100+ MB CLI binary. No chart support; stacked-bar Gantt sheet deferred. |
| Embed bundling | esbuild | Fast, zero-config bundling of core + layout + renderer into a single IIFE browser script. Same toolchain the VS Code extension already uses; one esbuild config covers both. |
| Embed CDN | jsDelivr | Serves `@nowline/embed` straight from the npm tarball, so the CDN bytes are the published bytes and there is nothing to deploy or host. Embedders pick a patch pin (`@X.Y.Z`), the minor channel (`@X.Y`), latest, or the `@next` canary. See [`embed.md`](./embed.md) § Distribution for the URL patterns. |
| Testing | Vitest | Fast, TypeScript-native, compatible with the monorepo structure. |
| Lint and format | Biome | Single Rust binary handling lint, format, and import organization. Type-aware rules in v2.4 cover the promise hygiene we want (`noFloatingPromises`, `noMisusedPromises`) without a typescript-eslint dependency. Replaces the aspirational ESLint+Prettier reference that was never wired up. |
| CI | GitHub Actions | Standard for GitHub-hosted repos. |

## Local Asset Resolution

The DSL allows local file references for assets rendered inside the chart — currently the roadmap `logo:` property (`dsl.md` § Roadmap `logo:` and `logo-size:`). These files must be read, sanitized, and inlined into the output artifact so the result is self-contained.

To keep `@nowline/renderer` browser-safe (no `fs`, no `path`, no `process`), the renderer never reads files directly. It accepts an **`AssetResolver`** — an injectable function with the signature `(relPath: string) => Promise<AssetBytes>` that rejects when the asset cannot be read — and the caller supplies an environment-appropriate implementation:

| Environment | Resolver implementation |
|-------------|-------------------------|
| Node hosts (`@nowline/cli` including `--serve`, `@nowline/mcp`, the VS Code preview and export) | `readAssetUnder(root, ref)` from `@nowline/export/node`, the one Node reader every host shares. The root is the input file's directory, or `--asset-root`. It resolves the real paths of the root and of the file and rejects a file outside the root: a `..` out of it, an absolute path elsewhere, a sibling directory that merely shares the root's name as a prefix, or a symlink that points out (a symlink that stays inside is fine). It rejects on missing files too, so the caller can emit its warning. **Known limit:** the check and the read are two steps, so a link swapped in between during a render is not caught. That takes write access to the asset root, so keep untrusted users out of it (under `--serve`, which re-renders on every change, and for an MCP root alike). Node has no portable way to pin every component of a path while reading it. |
| Browser embed (m4) | Resolver that looks up assets in an author-supplied map (inline `data:` URIs or pre-bundled bytes). No network fetches — the embed script never hits disk or remote servers for DSL-referenced assets. |

Downstream consumers (e.g. a hosted editor or an MCP server) plug in their own resolvers against the same contract without adding new environment coupling to `@nowline/renderer`.

The logo is resolved twice per render. Before layout, the pipeline calls `loadLogo` (in `@nowline/renderer`) to read the asset's intrinsic size from its header and passes it to `layoutRoadmap` as `LayoutOptions.logo`, so `@nowline/layout` sizes the header without ever touching asset bytes; a failed load is a warning and the render proceeds without the logo. The renderer then resolves the same path again to embed the bytes. Embedding format is decided from the original extension:

- `.svg` — parsed, sanitized (strip `<script>`, `<foreignObject>`, event handlers and any external `href` / `url()`; fold `style` and simple `<style>` class rules into presentation attributes; drop editor metadata silently), namespaced, and inlined inside a nested `<svg>` viewport that scales it to the logo box. See `rendering.md` § Company Logo Formats and Embedding.
- `.png`, `.jpg` / `.jpeg`, `.webp` — wrapped in `<image href="data:image/<type>;base64,...">` at the logo box size. The renderer does not re-encode; it passes the raw bytes through.

The resolver abstraction is reused for any future asset-bearing property (e.g. per-entity icons) without adding new environment coupling to `@nowline/renderer`.

## Build and Release

- **Build:** TypeScript compilation, plus an esbuild step in `packages/embed/` and (m3.5) `packages/nowline-action/`. Both bundlers emit minified JS plus source maps.
- **Test:** Vitest across all packages. A workspace-wide `pack-and-smoke` CI job runs `pnpm pack` on every publishable package, installs the resulting tarballs into a scratch project, and runs a smoke render against them. This catches `package.json` `exports` mistakes and missing `dist/` files that workspace symlinks would otherwise mask — the dogfooding signal that a sibling-repo split would buy, recovered without leaving the monorepo.
- **Lint and format:** Biome (single tool, type-aware rules, single config). See `CONTRIBUTING.md` § "Linting and formatting" for the rule overrides we adopted and why.
- **Release:** Single version across all packages in this repo. npm publish for library packages. GitHub Releases for CLI binaries.
- **CLI distribution:** `bun compile` produces binaries for macOS (arm64, x64), Linux (x64, arm64), Windows (x64, arm64). Published to Homebrew (macOS, Linux, WSL), apt-get, GitHub Releases (Windows .exe direct download), and npm.
- **Embed distribution:** Built in `packages/embed/`, published as `@nowline/embed` on npm via `release.yml` and served from jsDelivr (`cdn.jsdelivr.net/npm/@nowline/embed@…/dist/nowline.min.js`). `canary.yml` publishes `0.0.0-dev.*` builds to the `@next` dist-tag on every push to `main`. See [`embed.md`](./embed.md) §Distribution.
- **Action distribution:** Built in `packages/nowline-action/` (m3.5). On each release, `release.yml` pushes the compiled `action.yml` + `dist/` to the `lolay/nowline-action` mirror repo so the Action is listable on GitHub Marketplace. The mirror is a publish target; PRs land in this monorepo.
