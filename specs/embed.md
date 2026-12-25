# Nowline — Embed Specification

## Overview

The Nowline embed script is a browser JavaScript bundle that finds ` ```nowline ` fenced code blocks in a web page and replaces them with rendered SVG roadmaps. It works like Mermaid's embed script — add a `<script>` tag and roadmaps render client-side with no server.

**Use case:** point it at one `.nowline` file, with no includes, and show it on the screen. That is the embed's whole job, so what a multi-file or windowed view needs stays out of it: the CLI, the GitHub Action, MCP and the VS Code extension cover those. View options such as `from` and `until` (the window of [`render-from.md`](./render-from.md)) stay off the embed too: taking the cut out of its stubbed bundle costs about 6 KB gzipped against about 2 KB of headroom ([`handoffs/embed-bundle-size-review.md`](./handoffs/embed-bundle-size-review.md)), and a reader who needs a piece of a roadmap can author a smaller one. They come back only if an embed user can't work around it that way.

**Package:** `@nowline/embed`, in this monorepo at `packages/embed/`, published to npm in lock-step with the rest of the workspace.
**License:** Apache 2.0.
**Milestone:** m4. (The GitHub Action is its own milestone — m3.5 — built in this monorepo at `packages/nowline-action/` and mirrored to the `lolay/nowline-action` repo for GitHub Marketplace listing. See `specs/milestones.md` for the m3.5 / m4 split.)

## How It Works

1. Page loads the embed script via `<script>` tag.
2. Script scans the DOM for `<pre><code class="language-nowline">` blocks (the standard HTML output of ` ```nowline ` in markdown renderers).
3. For each block, it extracts the text content and runs it through `parseSource` / `renderSource` from [`@nowline/browser`](./architecture.md#surfaces) (the shared parse → resolveIncludes → layout → render → diagnostics pipeline introduced in m4.7); the embed passes the no-op include reader so `include` directives degrade to a single deduped `console.warn` per page load.
4. The original `<pre>` block is replaced with the rendered SVG.

`nowline.render(source)` and `nowline.parse(source)` are thin
Mermaid-shaped wrappers around the same `@nowline/browser` calls —
the embed package owns the auto-scan loop, the Mermaid surface, the
warn-once latch, and the esbuild bundle, but the actual transform
lives in `@nowline/browser` so VS Code (via a `node:fs`-backed
`readFile` shim) and downstream browser surfaces (Free SPA) get the
same behaviour without re-implementing the pipeline. See
[`specs/handoffs/handoff-m4.7-browser-pipeline.md`](./handoffs/handoff-m4.7-browser-pipeline.md)
for the consolidation details.

## Usage

### Basic

```html
<!-- pin an exact version for production stability -->
<script src="https://cdn.jsdelivr.net/npm/@nowline/embed@0.4.2/dist/nowline.min.js"></script>
```

That's it. Any ` ```nowline ` block in the page will render automatically on `DOMContentLoaded`.

### With Configuration

```html
<script src="https://cdn.jsdelivr.net/npm/@nowline/embed@0.4.2/dist/nowline.min.js"></script>
<script>
  nowline.initialize({
    theme: 'dark',           // 'light' | 'dark' | 'grayscale' | 'auto' (reads prefers-color-scheme once); 'greyscale' accepted as alias
    nonWorking: 'show',      // 'hide' | 'show'; optional, see below
    startOnLoad: true,
    selector: 'pre code.language-nowline'  // custom selector
  });
</script>
```

**Non-working days.** Under `calendar:business`, `nonWorking` chooses how weekends appear on every block: `'hide'` collapses them to a seam, `'show'` draws them as shaded bands that bars paint across (see [`rendering.md` § Timeline Scale](./rendering.md#timeline-scale)). Precedence, first hit wins: the per-call `nonWorking` option (`nowline.render(source, { nonWorking })`, or the `overrides` argument to `nowline.init()`), then the value given to `initialize`, then each roadmap's own `default roadmap non-working:` key, then `hide`. Leave it unset to let each file's key apply. It is a render-time view only: the schedule, and therefore every exporter's output, is the same either way. `NonWorkingDisplay` is exported as a type.

**Theme vocabulary.** `'auto'` (shown as **Auto** in UIs) is the follow-ambient value on the Theme axis everywhere — no per-surface rename. `system` is the Mode-axis counterpart, used only where tooling chrome exists (e.g. the interactive preview-shell or Free SPA); the embed has no Mode axis. The vocabulary is identical across surfaces; only sampling cadence differs: the embed samples `prefers-color-scheme` **once on init** (deterministic, screenshot-stable), the interactive preview-shell (IDE/Free SPA) samples **live**, and CLI / GitHub Action offer `light` / `dark` only (no `auto`). The hosted web app's own specs (not public) define the full Mode/Theme axes.

### Manual Rendering

```html
<script src="https://cdn.jsdelivr.net/npm/@nowline/embed@0.4.2/dist/nowline.min.js"></script>
<script>
  const svg = await nowline.render(`
    roadmap "My Roadmap"
    swimlane team
      item a "Task A" duration:1w
      item b "Task B" duration:2w after:a
  `);
  document.getElementById('target').innerHTML = svg;
</script>
```

### API Surface

| Call                            | Returns                  | Use for |
|---------------------------------|--------------------------|---------|
| `nowline.initialize(options?)`  | `void`                   | Configure theme / selector / locale / non-working display once on page load. |
| `nowline.render(source, opts?)` | `Promise<string>` (SVG)  | Render a single source string to SVG (custom containers, dynamic loads). |
| `nowline.parse(source)`         | `Promise<{ ast, errors }>` | Parse without layout / render — for editor experiences. |
| `nowline.init()` / `.run()`     | `Promise<{ rendered, failed }>` | Manually re-scan after the page mutates. |

## Share on Nowline

Every rendered roadmap can carry a small **"Share on Nowline"** link beneath it. The link encodes the diagram's source into a URL so that opening it lands the viewer in a Nowline editor with that exact roadmap loaded — the same pattern Kroki, PlantUML, and Mermaid use for shareable diagrams.

The feature has two independent halves:

1. **An encoding grammar** — fixed, OSS-owned, and immutable. Every receiver (the Free SPA today, Pro tomorrow, any third party) implements *exactly* this grammar, so a link is portable across origins.
2. **A destination** — configurable through the `share` option, defaulting to Nowline's own Free app.

```html
<script src="https://cdn.jsdelivr.net/npm/@nowline/embed@0.4/dist/nowline.min.js"></script>
<script>
  nowline.initialize({
    share: true,                  // default; see the share matrix below
    sourceUrl: undefined          // optional; enables #url= links (see below)
  });
</script>
```

### Encoding grammar

This grammar is the canonical, OSS-owned contract. It is defined here and only here; downstream receivers implement it verbatim. It MUST NOT change without a coordinated, versioned migration across every receiver (see [Wire-format compatibility](#wire-format-compatibility-with-downstream-receivers)).

The source rides in the URL **fragment** (the `#…` part), which browsers never send to a server, so the payload stays client-side end to end.

- **`#text=<payload>`** — the inline-encoded source, where `payload = base64url( zlib( utf8(source) ) )`:
  - `utf8(source)` — the roadmap source text encoded as UTF-8 bytes.
  - `zlib(…)` — an RFC 1950 zlib stream (2-byte header + DEFLATE body + Adler-32 trailer). Produced by fflate's `zlibSync`, consumed by fflate's `unzlibSync`. These are the **zlib-framed** variants (not raw DEFLATE), chosen so the output is **byte-compatible with the browser-native `CompressionStream('deflate')`** — a future native or third-party implementation interoperates without changing the grammar.
  - `base64url(…)` — standard base64 with `+`→`-`, `/`→`_`, and trailing `=` padding stripped.
- **`#url=<https-url>`** — a percent-encoded `https:` URL of the source file. The receiver fetches the file and renders it. Only the `https:` scheme is accepted.
- **Receiver precedence:** a receiver reads `location.hash` and resolves in this order — **`#text=` first, then `#url=`, then none → showcase.** "Showcase" is the no-hash default landing experience, which preserves the shipped m5a behavior. A link the embed generates carries *exactly one* of `#text=` / `#url=`; the precedence rule governs the general case (e.g. hand-crafted or future links that carry both).

The block below is **illustrative** — the prose grammar above is normative, and O2 owns the production-grade implementation (e.g. chunked base64 for large payloads):

```js
// Encode (embed side; imports only fflate `zlibSync`)
function encodeText(source) {
  const zlib = zlibSync(new TextEncoder().encode(source)); // RFC 1950 stream
  let bin = '';
  for (const byte of zlib) bin += String.fromCharCode(byte);
  return '#text=' + btoa(bin)
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Decode (receiver side; imports only fflate `unzlibSync`)
function decodeText(fragmentValue) {
  let b64 = fragmentValue.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(unzlibSync(bytes));
}
```

### Reference implementation — `@nowline/share-link`

[`@nowline/share-link`](../packages/share-link/README.md) owns both halves of the grammar, so a receiver imports it instead of re-implementing the decoder:

| Export | Role |
|---|---|
| `encodeText(source)` | Source → `#text=<payload>`. |
| `buildShareLink({ source, sourceUrl, share })` | The full "Share on Nowline" URL for a `share` option (below). |
| `decodeText(payload)` | The inverse of `encodeText`. Takes the payload with or without the `#text=` prefix. Throws `ShareDecodeError` (`code`: `invalid-base64url`, `invalid-zlib` or `invalid-utf8`). |
| `parseLocationHash(hash)` | Receiver precedence in one call: `{ kind: 'text', source }`, `{ kind: 'url', url }` or `{ kind: 'none' }`. The leading `#` is optional, `#text=` wins over `#url=`, and a `#url=` that isn't `https:` reads as `none`. A malformed `#text=` throws `ShareDecodeError` rather than falling through to `#url=`. |
| `ShareDecodeError` | The typed error above. |
| `embedBundleUrl(tagOrVersion)` | `https://cdn.jsdelivr.net/npm/@nowline/embed@<tag>/dist/nowline.min.js`, for a receiver that loads the embed bundle itself. Rejects a tag that could change the URL path. |

The `none` result is where a receiver shows its showcase; `parseLocationHash` does not decide what a destination does with a `url`, only that it is an `https:` URL.

### Share destination — the `share` option

`share` is an `initialize()` option that selects where the link points. The default-base constant is named **`DEFAULT_SHARE_BASE`**.

| `share` value | Rendered link | Notes |
|---------------|---------------|-------|
| `true` *(default)* | `DEFAULT_SHARE_BASE` + fragment | `"https://free.nowline.io/open"`. |
| `"https://editor.foo.com"` / `"https://foo.com/open"` *(string)* | base + fragment | A **base URL that may include a path** (a "root URI"). The link is built with the `URL` API and the `#text=`/`#url=` fragment is set on it, so `https://foo.com/open` → `https://foo.com/open#text=…`. Lets a self-hoster whose editor lives under a subpath receive shares. |
| `false` / `"none"` | *(none)* | No "Share on Nowline" link is rendered. |
| `{ textUrl, remoteUrl }` *(template)* | substituted template | Escape hatch for hosts needing a non-hash URL shape. `{text}` is substituted with the base64url payload; `{url}` with the percent-encoded source URL. e.g. `{ textUrl: 'https://x.com/o?d={text}', remoteUrl: 'https://x.com/o?u={url}' }`. |

#### Why the default base is `/open`

The default base is `/open`, **not** bare root. The Free SPA already serves every path from one bundle (the `firebase.json` catch-all rewrite `** → /index.html`) and reads `location.hash` regardless of path, so `/open#text=` costs zero new infrastructure and bare `/#text=` keeps resolving too. We emit `/open` as the canonical default because the path — unlike the server-invisible hash — is the *immutable* part of a share URL once it's frozen into a CLI-baked export, a pasted toolbar link, or a bookmark. Embed-generated links self-heal (recomputed on each load by the minor-pinned bundle), but those frozen surfaces want the future-proof shape from day one. `/open` reserves bare root for a future landing/redirect and keeps other paths free for the paid editor's persisted-diagram routes. Semantically, `/open` = open an *ephemeral* shared payload (the free viewer never persists a diagram), which `/edit` (implies durability) and `/view` (implies read-only) both misdescribe.

#### `/open` is a cross-app Nowline convention

`/open` is a cross-app Nowline convention, not Free-only. Both `free.nowline.io/open` and (in m6) `pro.nowline.io/open` implement the *same* path + grammar, so a share link is origin-portable: the only thing that differs between tiers is the host. Because the payload rides in the fragment (client-side, never sent to a server), the Free→Pro handoff for a signed-in Pro user is a pure origin swap that carries the hash verbatim — `location.replace('https://pro.nowline.io/open' + location.hash)` — with no decode/re-encode and no diagram ID.

### Source-URL links — the `sourceUrl` option

By default a link carries `#text=` (the inline-encoded source) — it always works and needs no network. When a canonical source URL is known, the embed can instead emit a `#url=` link pointing at that file, which keeps the URL short and lets the receiver fetch the freshest source.

- **`sourceUrl`** — a global `initialize()` option. When set, generated links use `#url=<sourceUrl>` instead of `#text=`. Suited to the common case of one roadmap per page (a docs page embedding its own `.nowline` file).
- **`data-nowline-source-url`** — a per-block attribute on the source element. It overrides the global `sourceUrl` for that one block, so a page with many roadmaps can point each share link at its own source file.

Per-block resolution order: `data-nowline-source-url` → global `sourceUrl` → fall back to `#text=` (inline encoding). Only `https:` URLs are emitted as `#url=`.

### The rendered "Share on Nowline" link

When `share` is not `false`/`'none'`, the embed appends a small anchor immediately after each replaced `<svg>`, as its next sibling:

```html
<a class="nowline-share"
   href="https://free.nowline.io/open#text=eJx…"
   target="_blank"
   rel="noopener noreferrer">Share on Nowline</a>
```

- **Placement** — inserted as the next sibling of the rendered SVG, so it renders as a small link directly below the diagram. (Recall from [How It Works](#how-it-works) that the embed replaces each `<pre>` block with the SVG; the share link is added alongside it.)
- **`class="nowline-share"`** is the single styling hook. The embed ships minimal styling so hosts can theme the link with their own CSS.
- **`href`** is the URL built from the `share` destination + the encoding-grammar fragment.
- Opens in a new tab (`target="_blank"`, `rel="noopener noreferrer"`) so the host page is not navigated away.
- When `share` is `false`/`'none'`, no anchor is inserted.

### Wire-format compatibility with downstream receivers

The encoding grammar is shared, by construction, with every downstream receiver:

- The **embed** (this package) only *encodes*. It imports a single fflate function — `zlibSync` — plus a few lines of base64url normalization, keeping it well within the [≤ 202 KB gzipped bundle budget](#bundle-size-target).
- **The hosted web app** (the Free SPA at `free.nowline.io/open`, and in m6 the Pro app at `pro.nowline.io/open`) only *decodes*. It imports `unzlibSync` from the **same `fflate` library** and applies the inverse base64url normalization.

Because both sides use the same library and the same zlib (RFC 1950) framing, encode and decode are byte-identical by construction — there is no second format to keep in sync. The grammar is also byte-compatible with the native `CompressionStream('deflate')` / `DecompressionStream`, so either side can migrate to the platform API later without a wire-format change. This compatibility is what makes the cross-app origin swap described in [§`/open` is a cross-app Nowline convention](#open-is-a-cross-app-nowline-convention) safe: the fragment is identical on both origins.

## Distribution

`@nowline/embed` is published to npm on every release. **jsDelivr** is the documented CDN channel — the bytes are byte-identical to the npm registry because jsDelivr serves directly from the npm tarball.

> **Decision record (wave-1).** The earlier plan specified a branded `embed.nowline.{io,dev}` Firebase Hosting CDN (infrastructure repository m7). That approach was reversed: the sole material loss is branding (`embed.nowline.io` goes away in favour of `cdn.jsdelivr.net/npm/@nowline/embed@…`), but it severs the only `nowline → nowline-infra` deploy dependency and eliminates the Firebase Hosting stack, the WIF wiring, the CDN history-reconstruction scripts, and the dev auth gate entirely. The `canary.yml` workflow publishes `0.0.0-dev.*` canaries to the `@next` dist-tag on every push to `main`, providing a live HEAD-tracking channel in place of `embed.nowline.dev`.

### URL patterns

| URL | Stability | Audience |
|-----|-----------|----------|
| `https://cdn.jsdelivr.net/npm/@nowline/embed@X.Y.Z/dist/nowline.min.js` | immutable per patch | production embedders pinning a known-good build |
| `https://cdn.jsdelivr.net/npm/@nowline/embed@X.Y/dist/nowline.min.js` | mutable within minor (jsDelivr tag alias) | embedders who want patch fixes auto-rolled in (pre-1.0 the minor is the breaking-change boundary) |
| `https://cdn.jsdelivr.net/npm/@nowline/embed/dist/nowline.min.js` | mutable, latest stable | docs site, demos, prototypes |
| `https://cdn.jsdelivr.net/npm/@nowline/embed@next/dist/nowline.min.js` | HEAD-tracking canary (`0.0.0-dev.*`), published on every push to `main` | internal preview, early adopters opting into HEAD |

> **unpkg** also works (`https://unpkg.com/@nowline/embed@X.Y.Z/dist/nowline.min.js`) and serves the same bytes.

### Bundle provenance

Every built bundle includes a banner injected at the top:

```js
/*! @nowline/embed 0.4.2 sha=<short-sha> built=<iso-utc> */
```

Open the URL in DevTools or `curl` it to confirm exactly which build is running.

## Bundle Size Target

**≤ 202 KB gzipped.** First measurement landed at ~163 KB under a 175 KB ceiling, and the m4 plan named 200 KB as the line for a serious review. Feature growth (waves in m2o, `break`, schedule-target validation in r3) took the bundle past it to ~210.4 KB, under a budget raised step by step to 215 KB. The review (lolay/nowline#306, [`handoffs/embed-bundle-size-review.md`](./handoffs/embed-bundle-size-review.md)) found ~16 KB the embed carried but never ran and cut it at build time, bringing the bundle to ~195.5 KB with byte-identical output, and the budget went back to 200 KB. Lower row-pack tracks (lolay/nowline#402) took it to ~200.1 KB, and the budget went to 202 KB with one of the review's next levers owed as a follow-up cut. The render cutoff (m4.21, [`render-cutoff.md`](./render-cutoff.md)) took it to ~206.2 KB; three more build-time stubs (below) brought it to ~201.2 KB, still under the 202 KB loan but ~1.2 KB short of paying it back. The next overage works the review's "next levers" list before anyone raises the budget; a hand-rolled `.nowline` parser is the last resort. The `bundle-size` CI job (`packages/embed/scripts/check-size.mjs`) gates every PR.

After m4.11 and m4.13 the IIFE sat at ~198 KB. Most of the last stretch was not Nowline code: Langium's core imports `CancellationToken`, `Emitter`, `ResponseError` and `LSPErrorCodes` from the `vscode-languageserver-protocol` root, a CommonJS barrel esbuild cannot tree-shake, so the bundle carried the whole LSP protocol and JSON-RPC connection layer (~100 KB raw, ~20 KB gzipped) that a browser render never runs. The `narrow-lsp-protocol` plugin in `packages/embed/scripts/bundle.mjs` resolves that import to the vscode-jsonrpc modules that define those names, which brought the IIFE to ~178 KB with byte-identical output. `check-size.mjs` fails if any protocol or connection module reappears, so a Langium upgrade that routes around the shim shows up as a named leak instead of creeping toward the budget.

The #306 review added three more plugins to `bundle.mjs`, each for code the embed bundled but could not reach:

- `stub-documentation-provider` replaces Langium's JSDoc documentation provider with one that throws (~8 KB gzipped). Only LSP hover and completion ask for documentation, and the provider was the sole importer of `vscode-languageserver-types`, which esbuild cannot tree-shake.
- `english-only-diagnostics` empties the French message bundles (~6.5 KB gzipped). **The embed's diagnostics are en-US only**, as they already were in practice: the validator and include resolver format en-US at parse time, and only the CLI re-formats in the operator's locale ([`localization.md`](./localization.md)). The `locale` option still localizes axis labels and the now-pill, which come from `@nowline/layout`, not these bundles.
- `compact-grammar` re-emits the serialized Langium grammar without the whitespace langium-cli writes into it (~1 KB gzipped).

m4.21 added three more, again for code the embed cannot reach:

- `stub-layout-cut` replaces `@nowline/layout`'s cut module (`phases/cut.js`) with pass-throughs (~3 KB gzipped). **The embed has no `until`**: `initialize()` and `render()` don't offer it, and `@nowline/browser`'s pipeline never sets `LayoutOptions.until`, so no embed render is ever cut. The finalize steps `cutPlacement` and `cutModel` return their input unchanged when there is no cut, as the real ones do; reached with a cutoff, every stubbed function throws, so adding `until` to the embed fails the parity test below until the stub goes.
- `stub-hydrator` replaces Langium's AST hydrator with a class that throws when constructed (~1 KB gzipped). Only worker-thread parsing reads it, and the embed parses on the main thread.
- `narrow-lsp-protocol` defines Langium's `ResponseError` as a class that throws when constructed instead of carrying vscode-jsonrpc's `messages.js` for it (~1 KB gzipped). Only `DocumentBuilder.waitUntil` with a document URI, an LSP request path, constructs one.

Keeping a wide `parallel` in bounded memory cost about 1 KB gzipped, and one more stub paid for it:

- `stub-layout-insights` replaces `@nowline/layout`'s layout insights with an empty list (~1 KB gzipped). Insights are `info` or `warning` rows, which the browser pipeline drops unless the caller raises `diagnosticLevel` or sets `strict`; the embed's `renderSource` does neither. An embed option that surfaces warnings has to drop this stub.

`check-size.mjs` fails if any trimmed module contributes bytes again (or, for the cut, if the real module is an input or the stub is not), and `packages/embed/test/bundle-parity.test.ts` renders and parses every `.nowline` under `examples/` and `tests/` and a set of broken sources through both `src/` and the built bundle, in the default locale and `fr-CA`, and requires identical output. If a change ever makes French diagnostics, documentation or a cut visible through the embed, that test fails; then decide whether the embed should ship the text (and pay for it) rather than dropping the plugin silently.

What is left, largest first (raw bytes, `make bundle-size` prints the current list): `@nowline/core` (~162 KB, a fifth of it the serialized grammar), `@nowline/layout` (~158 KB), the Langium runtime (~111 KB), chevrotain and its deps (~132 KB, including lodash-es), the renderer (~57 KB), and the `vscode-*` URI and text-document helpers Langium needs (~19 KB).

For comparison:
- Mermaid embed: ~200KB gzipped
- D2 WASM: ~2MB

## Single-File Mode (`include` directive)

The browser embed runs in single-file mode: it cannot fetch other `.nowline` files. When an `include "./other.nowline"` directive is encountered, the embed:

1. Emits a one-shot `console.warn` describing the limitation.
2. Skips the include and renders whatever survived without it.

An HTTP-fetch resolver that would resolve relative includes via `fetch()` is out of scope by intent, not deferred: the embed's use case is one `.nowline` file with no includes (see the Overview), and CORS, relative-URL semantics and waterfall performance are costs it doesn't need to carry. Use the CLI or the GitHub Action for multi-file rendering.

## Platform Integration

### Markdown Renderers

The embed works anywhere that markdown renders ` ```nowline ` as `<pre><code class="language-nowline">`:

- GitHub Pages (Jekyll, Hugo, Docusaurus, etc.)
- Notion (via embedded HTML blocks)
- Confluence (via HTML macro)
- Any static site generator

### Limitations

The embed script **does not work** in contexts where you cannot inject a `<script>` tag:

- GitHub.com (READMEs, issues, PRs) — use the GitHub Action instead
- Slack, Discord, Teams messages
- Email

## GitHub Action (`packages/nowline-action/`)

The GitHub Action is the solution for contexts where the embed script cannot run (GitHub READMEs, CI pipelines).

**Source:** `packages/nowline-action/` in this monorepo.
**Marketplace mirror:** `lolay/nowline-action` (write-only; populated by `release.yml` on each tag with the compiled `action.yml` + `dist/`. Exists because GitHub Marketplace requires `action.yml` at repo root).
**License:** Apache 2.0.
**Milestone:** m3.5 — sequenced before m4 so the GitHub-bound rendering path lands first. The action shells out to `@nowline/cli`. At dev time that's a workspace symlink so cross-cutting PRs stay atomic; at runtime the action `npm install`s the CLI version that matches its tag into a prefix under `$RUNNER_TEMP` and adds its `node_modules/.bin` to PATH (never `-g`: a global install links the man pages into `/usr/local/share/man`, which a stock runner can't write), so the published artifact consumes the CLI exactly the way an external user would.

### Render-only contract

The action **renders** Nowline files. It does not commit, push, or open pull requests. Persisting the rendered output is the user's job, composed downstream of the action via a purpose-built helper:

- [`stefanzweifel/git-auto-commit-action`](https://github.com/stefanzweifel/git-auto-commit-action) — the canonical "stage, commit, push" composer (signed commits, branch protection, fork-PR detection all built-in).
- [`peter-evans/create-pull-request`](https://github.com/peter-evans/create-pull-request) — when the rendered output should land via PR review rather than direct push.
- A bare `git diff --exit-code` step — for "fail CI when committed renders drift from source" workflows where no commit ever happens.

This shape was chosen deliberately. Rendering and persisting are independent concerns, and the persistence side has a deep, well-maintained ecosystem of specialized actions (signed commits, GPG signing, PR mode, fork detection, retry-on-conflict, `[skip ci]` semantics, etc.). Bundling commit logic into this action would duplicate a thin slice of that surface and force users to live with our defaults; chaining lets every team compose the exact commit semantics they want with the action they already trust.

### Two Modes

#### File Mode

Render a single `.nowline` file to SVG/PNG. The chained commit action picks up the result.

```yaml
- uses: lolay/nowline-action@v1
  with:
    mode: file
    input: docs/roadmap.nowline
    output: docs/roadmap.svg
    format: svg

- uses: stefanzweifel/git-auto-commit-action@v5
  with:
    commit_message: 'render nowline diagrams [skip ci]'
    file_pattern: 'docs/roadmap.svg'
```

The README then references the generated image:

```markdown
![Roadmap](docs/roadmap.svg)
```

#### Markdown Mode

Scan markdown files for ` ```nowline ` fenced code blocks, render each one, and insert the generated image adjacent to the block.

```yaml
- uses: lolay/nowline-action@v1
  with:
    mode: markdown
    files: '**/*.md'
    format: svg

- uses: stefanzweifel/git-auto-commit-action@v5
  with:
    commit_message: 'render nowline diagrams [skip ci]'
    file_pattern: '**/*.md .nowline/'
```

The action:

1. Finds all ` ```nowline ` blocks in the matched markdown files.
2. Renders each block to an SVG/PNG file under a configurable output directory, mirroring the markdown file's directory relative to the repo root, and named by a content-derived 12-char SHA-256 slug: `<output-dir>/<markdown-dir>/nowline-<slug>.<format>` (`<output-dir>/nowline-<slug>.<format>` for markdown at the repo root). Identical blocks in one directory share one image.
3. Inserts an HTML-comment-fenced image reference below each block, or refreshes an existing one in place. Idempotent across runs — same input means same output, no duplicated markdown.

Each block renders as if it were a `.nowline` file beside its markdown file: the action pipes it to `nowline -` with the markdown file's directory as the working directory, so a relative `logo:` path resolves against that directory. A block is a single file, like the embed's: every block renders with `--no-includes`, so an `include` in it fails the block with the include error, and the `include-root` input is refused in markdown mode with an input error naming it (under `--include-root` the CLI would place the block's stdin at the include root, moving the logo base there). A logo above the markdown file's directory needs `asset-root`. The config file is the repo's: the action looks for `.config/nowline/config.yaml`, then `.config/nowline.yaml`, once at the repo root and passes the one it finds (or the `config` input) to every render as `--config`. When the repo root has neither, it passes nothing, and the CLI's own lookup applies from the markdown file's directory (its `.config/`, else the runner user's config directory). Nothing is written next to the markdown file. That's why images are kept per directory: two markdown files in one directory resolve the same config and logos, so identical blocks there render the same bytes, but identical blocks in different directories can render differently and would overwrite each other's image if they shared a name. Paths are resolved through symlinks first: a markdown file whose real path is outside the repo root has no place under the output directory, so its blocks fail, and a file the glob reaches by two paths renders once, under its real directory.

### Action Inputs

| Input | Description | Default |
|-------|-------------|---------|
| `mode` | `file` or `markdown` | `file` |
| `input` | Path to `.nowline` file (file mode) | required in file mode |
| `output` | Output path (file mode) | required in file mode |
| `files` | Glob pattern for markdown files (markdown mode) | `**/*.md` |
| `output-dir` | Directory for markdown-mode rendered images, relative to repo root | `.nowline/` |
| `format` | `svg` or `png` | `svg` |
| `config` | Path to a config file, relative to the repo root (`--config`); a missing file fails the run. Empty finds `.config/nowline/config.yaml` or `.config/nowline.yaml` at the repo root and passes it to every render. | (empty) |
| `theme` | `light`, `dark`, or `grayscale` (`greyscale` alias). Empty passes no `--theme`, so the config file's theme applies, then the CLI's own default, `light`. A value overrides the config file. | (empty) |
| `now` | `-` hides the now-line; a date pins it (`YYYY-MM-DD` or an ISO 8601 instant). Empty draws today, so the image changes daily. Use `-` or a fixed date for committed images. | (empty) |
| `args` | Extra arguments appended to every `nowline` render call, for options with no input here (e.g. `--width 1600`). Whitespace-split, quotes group, nothing expanded; appended last, so a repeated flag overrides the action's own. In markdown mode a relative path in `args` resolves against the markdown file's directory. | (empty) |
| `non-working` | `hide` or `show`: how a business calendar's non-working days appear. Empty follows the roadmap's own `default roadmap non-working:` key, then `hide`. Any other value fails the input check. | (empty) |
| `cli-version` | Version of `@nowline/cli` to install on the runner | (action version) |

### Action Outputs

| Output | Description |
|--------|-------------|
| `rendered` | Number of diagrams rendered |
| `failed` | Number of diagrams that failed to render |
| `changed-files` | Newline-separated list of files whose content the action changed, including files it created. Each diagram renders to a temp file first; one that is byte-identical to the file on disk is left untouched and not listed. Pair with `git-auto-commit-action` or `create-pull-request` to commit them. |
| `changed` | `'true'` if any file changed (`changed-files` is non-empty), else `'false'`. Gate follow-up steps on this. |

### How It Works Under the Hood

The action installs the `nowline` CLI (from npm) on the runner — skipped when the requested version is already on PATH — then runs `nowline <input> -o <output> -f <format>` for each render, adding `--config <file>` when the `config` input is set or the repo root has a config file, and `--theme <theme>`, `--non-working <value>`, `--now <value>` and the other flag inputs only when they are set (an unset `theme` must not override the config file's theme, and an older CLI rejects unknown flags, so a workflow that does not use an input keeps working against it), then whatever `args` holds. No Docker image required; it runs directly on the GitHub Actions runner.

## Host-Side Add-In Integrations

`@nowline/embed` is the foundation for a planned set of **host-side add-ins**: native integrations that embed a rendered Nowline diagram inside a third-party host tool — in a Jira issue panel, a Confluence page, a Notion block, a Google Docs document, a Word document, a PowerPoint slide, or a Linear issue.

**Direction note:** this is the reverse of the Pro OAuth link-enrichment feature in the hosted web app, which fetches metadata *from* those tools to render links *inside* a Nowline diagram. Host-side add-ins go the other direction — they put a Nowline diagram *into* the host. Do not conflate the two; they involve different APIs, different OAuth scopes, and live in different parts of the product.

### Planned hosts

| Host | Add-in surface |
|------|---------------|
| Jira | Issue panel or project page macro (Atlassian Forge or Connect framework) |
| Confluence | Page macro — a first-class Forge macro, superseding the current HTML-macro workaround listed under [§ Platform Integration](#platform-integration) |
| Notion | Block integration (Notion integration platform) |
| Google Docs | Workspace Add-on (Apps Script or add-on API) |
| Microsoft Word | Office Add-in (task pane or content add-in) |
| Microsoft PowerPoint | Office Add-in — embeds a diagram as a slide element; this is not `.pptx` export, which is a separate CLI exporter feature |
| Linear | Issue attachment or document embed |

GitHub is already covered by the [GitHub Action](#github-action-packagesnowline-action) (available now, m3.5). No additional host-side add-in is planned for GitHub.

### How they extend `@nowline/embed`

Each add-in consumes `@nowline/embed` (or `@nowline/browser`, the shared parse → layout → render pipeline) for client-side rendering. The add-in layer is responsible only for:

1. The host's native embedding API — inserting the rendered SVG into the document, issue, or slide.
2. A source-editing surface appropriate to the host — inline code block, file reference, or editor field.

Packaging and marketplace distribution (Atlassian Marketplace, Google Workspace Marketplace, Microsoft AppSource, and equivalents) are commercial concerns and are not in scope for this OSS spec. All seven integrations listed above are planned; none have been built or submitted to a marketplace.
