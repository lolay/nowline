# Embed bundle size review (lolay/nowline#306)

Status: implemented as recommended on the same branch (`bundle.mjs` plugins, 200 KB budget, `check-size.mjs` trim checks, `test/bundle-parity.test.ts`, `specs/embed.md`). The built IIFE measures 194.75 KB gzipped (the harness numbers below omit the banner and source-map comment).

Evaluation of whether `@nowline/embed`'s IIFE (`dist/nowline.min.js`) can get back under 200 KB gzipped without losing functionality. Measured at `2d842b5` on 2026-12-02.

## Answer

Yes. Three build-time changes in `packages/embed/scripts/bundle.mjs`, none touching runtime code, take the IIFE from **210.37 KB to 194.29 KB gzipped** (-16.08 KB), leaving 5.7 KB under a 200 KB budget. Rendered SVG and error text are byte-identical before and after across every `.nowline` file under `examples/` and `tests/` (84 files, rendered and parsed in `en-US` and `fr-CA`, plus a deliberately broken source: 340 of 340 comparisons identical).

The structural options the issue names (pre-bundled grammar, hand-rolled parser) aren't needed to get under the line, and one of them is already in place.

## Where the bytes go

`make bundle-size` attribution, raw bytes in the minified IIFE (745 KB raw, 210.4 KB gzipped):

| Bucket | Raw | Share |
|---|---:|---:|
| `@nowline/core` | 226 KB | 30% |
| `@nowline/layout` | 144 KB | 19% |
| Langium runtime | 120 KB | 16% |
| chevrotain | 91 KB | 12% |
| `@nowline/renderer` | 54 KB | 7% |
| `vscode-language-*` | 46 KB | 6% |
| lodash-es (via chevrotain-allstar) | 19 KB | 3% |

Largest single files: the serialized grammar (`core/dist/generated/grammar.js`, 72 KB), French diagnostics (`messages.fr.js`, 29 KB), English diagnostics (`messages.en.js`, 23 KB), and `vscode-languageserver-types` (21 KB).

## What each candidate saves

Each measured on its own against the baseline, gzipped:

| Change | Saves | Loses anything in the embed? |
|---|---:|---|
| Stub Langium's `JSDocDocumentationProvider` | 8.02 KB | No. Only LSP hover and completion call it. It's the sole importer of `vscode-languageserver-types`, whose namespace-IIFE ESM esbuild can't tree-shake, so the whole 21 KB file rides along for `Position.create` and `Range.create`. |
| Empty the `fr`, `fr-CA`, `fr-FR` message bundles | 6.49 KB | No. Every validator and include diagnostic is formatted with `tr('en-US', ...)` (`accept-tr.ts`, `include-*.ts`); the browser pipeline calls `fromResolveDiagnostic` without a locale. The only `tr(locale, ...)` the embed reaches is layout insights, which are warnings and info, and the embed's `renderSource` returns the SVG and drops them. |
| Compact the serialized grammar JSON | 1.06 KB | No. langium-cli writes it pretty-printed (2-space) in a template literal that minifiers can't touch. Same JSON, no whitespace. |
| Stub Langium's completion parser | 0.31 KB | No, but not worth a stub. |
| **First three together** | **16.08 KB** | **194.29 KB** |

A narrower alternative to the documentation stub, shimming `vscode-languageserver-types` down to `Position.create` and `Range.create` (the same pattern as the existing `narrow-lsp-protocol` plugin), keeps the JSDoc provider working and saves 5.81 KB instead of 8.02 KB: 196.85 KB total, 3.2 KB of headroom. That's about one feature PR, so the full stub is the recommendation.

## Recommendation

Add three plugins to `bundle.mjs`, in the style of `stubNodeReadFile` and `narrowLspProtocol`:

1. `stub-documentation-provider`: replace `langium/lib/documentation/documentation-provider.js` with a class whose `getDocumentation` throws. Throwing rather than returning `undefined` means a future core path that starts using documentation fails a test instead of silently rendering without it.
2. `en-only-diagnostics`: replace `core/dist/i18n/messages.fr*.js` with `export const messages = {};`. `tr`'s fallback walk then lands on `en-US`, which is what the embed already shows.
3. `compact-grammar`: re-serialize the JSON in `core/dist/generated/grammar.js` without whitespace. Fail the build if the `loadGrammarFromJson(\`...\`)` shape isn't found, so a langium-cli upgrade that changes the output format surfaces at once.

Then set `PROD_BUDGET` back to 200 KB, update the rationale comment in `check-size.mjs`, extend its leak checks to assert the three stubs held (no `vscode-languageserver-types` input in the metafile, no `messages.fr` input), and record the decision in `specs/embed.md` (the embed's diagnostics are en-US only, as they already are in practice). Add a parity test, or extend `make determinism-browser`, so a later change that makes French text reachable in the embed fails rather than quietly rendering English.

Not recommended:

- **Langium `mode: production`** in `langium-config.json` gets the same 1 KB of grammar whitespace, but it also turns on chevrotain's `skipValidations` for every consumer (CLI, LSP, tests), dropping the grammar sanity checks the test suite currently runs. The embed-only plugin gets the bytes without that.
- **Loading locale strings per locale** is moot: the embed never formats French, and English has to ship.
- **Pre-bundled grammar**: this is what `grammar.js` already is. Langium 4 loads a serialized grammar; it has no serialized-parser format beyond that, and the only fat left in it was whitespace.
- **A hand-rolled parser for the embed** would remove Langium, chevrotain, `vscode-*` and lodash-es (about 300 KB raw, roughly 80 KB gzipped), but the validator is written against Langium's AST and `ValidationRegistry`, so the embed would either lose validation diagnostics or carry a second validator. Two parsers to keep in lock-step with `nowline.langium` is a standing cost every grammar PR pays. Revisit only if feature growth eats the 5.7 KB again and the cheaper levers below are spent.

## Next levers, if growth eats the headroom

Unmeasured beyond a first look: other Langium default-module services the embed may never call (the hydrator and JSON serializer, the latter pulling `vscode-uri`), and English text for diagnostic codes only the CLI or LSP can produce (the whole `en` bundle prices at 5.4 KB gzipped). Each needs the same reachability proof as above before it's stubbed. The hand-rolled parser stays last.

Growth has eaten the headroom once: lower row-pack tracks (lolay/nowline#402) took the IIFE from 198.93 KB to 200.07 KB gzipped, and the budget went to 202 KB. That raise is a loan: the next embed PR works one of these levers and brings the budget back to 200 KB.

The render cutoff (m4.21) ate it again: 201.42 KB on `main` to 206.17 KB, most of it `@nowline/layout`'s cut module, which the embed can't reach (it has no `until`, so finalize only calls `cutPlacement` and `cutModel` on their no-cut path). Three plugins in `bundle.mjs`, each with the reachability proof in its comment, took it to 201.16 KB, byte-identical on the parity test: `stub-layout-cut` (pass-throughs that throw under a cutoff, -3.05 KB), `stub-hydrator` (the first lever above: only worker-thread parsing reads Langium's hydrator, -1.00 KB), and a throwing `ResponseError` in `narrow-lsp-protocol` (only the LSP's `DocumentBuilder.waitUntil(state, uri)` builds one; it kept vscode-jsonrpc's whole `messages.js`, -1.02 KB). That is under the 202 KB loan but 1.16 KB short of 200 KB, so the budget stays at 202 KB. Measured and not taken: the renderer's cut drawing (`renderCutLine`, the `openRight*` primitives: -0.15 KB, spread over two shared modules), the rest of the layout's cut code (`capTimeline`, `uncutAxisEnd`, `resolveCutoff`: -0.24 KB, in shared modules); together they still leave ~200.8 KB. The English text of warning and info codes (about 6 KB raw) is the largest lever left, since the embed shows only errors, but severity is set at each emitting site rather than by the code's letter, so it needs a proof per code.

Render-from (m4.23) took it to 202.43 KB, 0.43 KB over, because the left cut grew the same shared modules. Four changes, all byte-identical on the parity test, measured with `make bundle-size` (gzipped, each on top of the one above): moving what only a cut reaches into `cut.ts`, where `stub-layout-cut` drops it with the rest (`capTimeline`, `startTimelineAtBound`, `positionedCut` out of finalize; the uncut axis end into `planCut`, which now takes a thunk for `axisExtension`'s padded days) took 202.43 to 202.04 KB (-0.39); the date window's `resolveCutoff` and `resolveStartBound` and the three cut errors (`CutoffBeforeStartError`, `StartBoundAfterEndError`, `StartBoundAfterCutoffError`, re-exported from `layout.ts`), with the stub's resolve filter widened to `./phases/cut.js`, took it to 201.84 (-0.20); the renderer's open-side shapes (`openFrame`, `openRect`, `openRightRect` and their helpers, moved to `svg/cut-shapes.ts`, behind `stub-renderer-cut-shapes`) took it to 201.58 (-0.26); and `hidden-diagnostic-text`, the English text of the 25 warning and info codes (every site emits them as `warning` or `info`, the embed reads only error rows; the per-code proof is in the plugin's comment), took it to 199.84 KB (-1.74). That is 2.16 KB under the 202 KB budget and 0.16 KB under the 200 KB this document owes; the budget stays at 202 KB, because lowering it to 200 would leave 0.16 KB of headroom. The embed's `until` and `from` (taking the cut out of the stub list) price at about 205.6 KB with `stub-layout-cut` gone and 205.9 KB with `stub-renderer-cut-shapes` gone too, +5.8 and +6.0 KB, so they need roughly 4 KB more from the levers (the rest of the layout and renderer cut code that sits inline in shared modules, `item.ts`'s progress clipping and `edges.ts`' entering edges, is the next candidate) or a budget decision.

Langium 4.5.0 took it from 201.82 to 202.74 KB, 0.74 KB over: about 5 KB raw, nearly all in its parser modules for a parse mode that builds no CST, which the embed doesn't use but can't drop from the shared classes. `stub-editor-services` (find-references, the workspace manager, its lock and the configuration provider; the reachability proof is in the plugin's comment) took it to 201.00 KB (-1.74), byte-identical on the parity test. The budget stays at 202 KB.

## How it was measured

A throwaway harness built the embed IIFE exactly as `bundle.mjs` does (same esbuild options and the two production plugins), with extra `onLoad` stubs per variant, and gzipped the output (level 6, as `check-size.mjs` does). The parity check built baseline and slim ESM bundles the same way, imported both in Node, and compared `render(source, { today: '2026-06-01' })` and `parse(source).errors` for every fixture with and without `locale: 'fr-CA'`.
