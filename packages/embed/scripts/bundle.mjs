#!/usr/bin/env node

// Produces the browser bundle for `@nowline/embed`:
//
//   dist/nowline.min.js       — minified IIFE, exposes window.nowline
//   dist/nowline.min.js.map   — source map (served alongside the IIFE)
//   dist/nowline.esm.js       — ESM entry for bundler consumers
//   dist/meta.json            — esbuild metafile (used by check-size.mjs)
//
// Build env:
//   NOWLINE_EMBED_SHA   short git SHA to bake into the banner.
//                       Defaults to GITHUB_SHA.slice(0, 7) when in CI,
//                       falls back to `git rev-parse --short HEAD`.
//
// Mirrors `packages/vscode-extension/scripts/bundle.mjs` but targets
// browsers: platform=browser, format=iife, globalName=nowline.
// Node-only modules are marked external so an accidentally retained
// `import('node:fs')` (e.g. through include-resolver) becomes a runtime
// error rather than a build failure — `check-size.mjs` separately
// asserts no `node:*` literal survived in the IIFE output.

import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const outDir = resolve(root, 'dist');

const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf-8'));
const version = pkg.version;

function resolveSha() {
    const fromEnv = process.env.NOWLINE_EMBED_SHA ?? process.env.GITHUB_SHA;
    if (fromEnv && fromEnv.length >= 7) return fromEnv.slice(0, 7);
    try {
        return execSync('git rev-parse --short=7 HEAD', {
            cwd: root,
            stdio: ['ignore', 'pipe', 'ignore'],
        })
            .toString()
            .trim();
    } catch {
        // git not available (e.g. shallow clone without history). Fall back
        // to a stable sentinel so the banner stays well-formed and the
        // verification curl in the infrastructure deploy runbook still
        // parses.
        return 'unknown';
    }
}

const sha = resolveSha();

// builtAt must be deterministic so two builds from the same commit (e.g.
// the `pack-npm` CI cell and a local build) produce byte-identical
// bundles. Resolution order:
//   1. NOWLINE_EMBED_BUILT_AT env var — explicit override (CI pin or testing).
//   2. Commit date from `git show -s --format=%cI HEAD` — same across all
//      cells that check out the same tag.
//   3. new Date() — local dev fallback; non-deterministic but harmless.
function resolveBuiltAt() {
    const fromEnv = process.env.NOWLINE_EMBED_BUILT_AT;
    if (fromEnv) return fromEnv;
    try {
        return execSync('git show -s --format=%cI HEAD', {
            cwd: root,
            stdio: ['ignore', 'pipe', 'ignore'],
        })
            .toString()
            .trim();
    } catch {
        return new Date().toISOString();
    }
}

const builtAt = resolveBuiltAt();
const bannerJs = `/*! @nowline/embed ${version} sha=${sha} built=${builtAt} */`;

// Stubs out `@nowline/core/util/node-read-file.js` for the embed bundle.
// The Node fallback is never reached in browser (`@nowline/embed` always
// injects its own `readFile` into `resolveIncludes`), but esbuild still
// bundles the module because of the dynamic `await import()` site in
// `include-resolver.ts`. Replacing it with a throwing stub keeps the
// IIFE free of any `node:fs` literal.
const stubNodeReadFile = {
    name: 'stub-node-read-file',
    setup(build) {
        build.onResolve({ filter: /node-read-file(\.js)?$/ }, (args) => {
            if (!args.path.includes('node-read-file')) return undefined;
            return { path: args.path, namespace: 'stub-node-read-file' };
        });
        // The thrown message intentionally avoids the literal `node:fs` /
        // `node:path` strings so the bundle-size check's regex doesn't
        // false-positive on this stub.
        build.onLoad({ filter: /.*/, namespace: 'stub-node-read-file' }, () => ({
            contents:
                'export async function nodeReadFile() { ' +
                'throw new Error("nowline: filesystem readers are unavailable in the browser embed"); }',
            loader: 'js',
        }));
    },
};

// Narrows Langium's `vscode-languageserver-protocol` imports to the
// vscode-jsonrpc modules that define the names it uses. Langium's core
// (`utils/cancellation`, `utils/event`, `workspace/document-builder`)
// imports CancellationToken, CancellationTokenSource, Emitter,
// LSPErrorCodes and ResponseError from the package root, a CommonJS
// barrel esbuild cannot tree-shake, so without this the IIFE carries the
// whole LSP protocol and JSON-RPC connection layer (~100 KB raw, ~17 KB
// gzipped) that a browser render never runs. The shim re-exports the
// same module instances the barrel would, and copies LSPErrorCodes from
// the installed package at build time rather than hard-coding it. If a
// Langium upgrade imports another name, the build fails with esbuild's
// "No matching export" error; add the name here.
//
// ResponseError is the exception: the shim defines one that throws when
// constructed instead of re-exporting `vscode-jsonrpc`'s `messages.js`, a
// CommonJS module esbuild keeps whole (~1 KB gzipped) for that one class.
// Outside `langium/lib/lsp/`, only `DocumentBuilder.awaitDocumentState`
// constructs it, and only `DocumentBuilder.waitUntil(state, uri)` calls
// that: an LSP request waiting on a document. Nothing in core, browser or
// embed calls `waitUntil`, and no non-LSP Langium module does either.
const narrowLspProtocol = {
    name: 'narrow-lsp-protocol',
    setup(build) {
        build.onResolve({ filter: /^vscode-languageserver-protocol$/ }, async (args) => {
            if (args.pluginData?.narrowLspProtocol) return undefined;
            const protocol = await build.resolve(args.path, {
                kind: args.kind,
                resolveDir: args.resolveDir,
                pluginData: { narrowLspProtocol: true },
            });
            if (protocol.errors.length > 0) return { errors: protocol.errors };
            const jsonrpc = await build.resolve('vscode-jsonrpc', {
                kind: 'require-call',
                resolveDir: dirname(protocol.path),
            });
            if (jsonrpc.errors.length > 0) return { errors: jsonrpc.errors };
            return {
                path: args.path,
                namespace: 'narrow-lsp-protocol',
                pluginData: { protocolPath: protocol.path, jsonrpcDir: dirname(jsonrpc.path) },
            };
        });
        build.onLoad({ filter: /.*/, namespace: 'narrow-lsp-protocol' }, (args) => {
            const { protocolPath, jsonrpcDir } = args.pluginData;
            const { LSPErrorCodes } = createRequire(protocolPath)(protocolPath);
            const from = (file) => JSON.stringify(resolve(jsonrpcDir, file));
            return {
                contents: [
                    `export { CancellationToken, CancellationTokenSource } from ${from('cancellation.js')};`,
                    `export { Emitter } from ${from('events.js')};`,
                    'export class ResponseError extends Error { constructor() { super(); throw new Error(' +
                        '"nowline: LSP request errors are unavailable in the browser embed"); } }',
                    `export const LSPErrorCodes = ${JSON.stringify(LSPErrorCodes)};`,
                ].join('\n'),
                loader: 'js',
                resolveDir: jsonrpcDir,
            };
        });
    },
};

// Replaces Langium's JSDoc documentation provider with one that throws.
// Only LSP hover and completion ask for documentation, and the embed has
// neither. The real provider is also the sole importer of
// `vscode-languageserver-types`, whose ESM build esbuild cannot
// tree-shake, so keeping it costs ~8 KB gzipped for two helpers a
// browser render never calls. Throwing rather than returning undefined
// makes a future render path that asks for documentation fail the embed
// parity test (`test/bundle-parity.test.ts`) instead of quietly losing it.
const stubDocumentationProvider = {
    name: 'stub-documentation-provider',
    setup(build) {
        build.onLoad(
            { filter: /[\\/]langium[\\/]lib[\\/]documentation[\\/]documentation-provider\.js$/ },
            () => ({
                contents:
                    'export class JSDocDocumentationProvider { getDocumentation() { ' +
                    'throw new Error("nowline: documentation is unavailable in the browser embed"); } }',
                loader: 'js',
            }),
        );
    },
};

// Empties the non-English diagnostic bundles. Every validator and
// include diagnostic is formatted in en-US at parse time (see
// `@nowline/core`'s accept-tr.ts and specs/localization.md); only the
// CLI re-formats in the operator's locale. The one `tr(locale, …)` the
// embed reaches is layout insights, which are warnings the embed drops.
// With the bundles empty, `tr`'s fallback walk lands on en-US. Saves
// ~6.5 KB gzipped; `test/bundle-parity.test.ts` fails if French text
// ever becomes visible through the embed.
const englishOnlyDiagnostics = {
    name: 'english-only-diagnostics',
    setup(build) {
        build.onLoad({ filter: /[\\/]i18n[\\/]messages\.fr(-[A-Z]{2})?\.js$/ }, () => ({
            contents: 'export const messages = {};',
            loader: 'js',
        }));
    },
};

// langium-cli writes the serialized grammar pretty-printed inside a
// template literal, where a minifier can't reach the whitespace. Re-emit
// the same JSON without it (~1 KB gzipped). The build fails if the
// generated file stops matching the expected shape, so a langium-cli
// upgrade that changes it surfaces here rather than silently skipping.
const compactGrammar = {
    name: 'compact-grammar',
    setup(build) {
        build.onLoad(
            { filter: /[\\/]core[\\/]dist[\\/]generated[\\/]grammar\.js$/ },
            async (args) => {
                const text = await readFile(args.path, 'utf-8');
                const open = 'loadGrammarFromJson(`';
                const start = text.indexOf(open);
                const end = text.lastIndexOf('`));');
                if (start === -1 || end < start) {
                    return {
                        errors: [
                            {
                                text: `compact-grammar: no loadGrammarFromJson(\`…\`) literal in ${args.path}`,
                            },
                        ],
                    };
                }
                // The literal is generated by langium-cli from our own grammar;
                // evaluating it as a template literal undoes its escaping.
                const json = new Function(`return \`${text.slice(start + open.length, end)}\`;`)();
                const compact = JSON.stringify(JSON.parse(json));
                return {
                    contents: `${text.slice(0, start)}loadGrammarFromJson(${JSON.stringify(compact)}));\n`,
                    loader: 'js',
                    resolveDir: dirname(args.path),
                };
            },
        );
    },
};

// Replaces Langium's AST hydrator with a class that throws when
// constructed. Langium's DI builds a service on first access, and outside
// `langium/lib/lsp/` the only reader of `serializer.Hydrator` is
// `AbstractThreadedAsyncParser` (worker-thread parsing). `@nowline/core`
// keeps Langium's default `DefaultAsyncParser`, which never reads it, and
// the LSP's `eagerLoad` of every service never runs in the embed. (The
// JSON serializer next to it stays: `loadGrammarFromJson` deserializes the
// grammar with it.) Saves ~1 KB gzipped.
const stubHydrator = {
    name: 'stub-hydrator',
    setup(build) {
        build.onLoad({ filter: /[\\/]langium[\\/]lib[\\/]serializer[\\/]hydrator\.js$/ }, () => ({
            contents:
                'export class DefaultHydrator { constructor() { ' +
                'throw new Error("nowline: threaded parsing is unavailable in the browser embed"); } }',
            loader: 'js',
        }));
    },
};

// Replaces `@nowline/layout`'s cut (`phases/cut.js`, specs/render-cutoff.md)
// with pass-throughs. A cut needs `LayoutOptions.until` or `from`, and the
// embed never sets them: `@nowline/browser`'s pipeline builds the layout
// options from theme, today, locale, width and nonWorking only, so the date
// window has no `cutoff` or `startBound`, `FinalizeContext.cut` stays
// undefined, and finalize only ever
// calls `cutPlacement` and `cutModel` on their no-cut path, which returns
// `false` and touches nothing (`planCut` and `routingLanes` are called only
// under a cutoff). The stub keeps that path and throws on any other, so a
// future embed `until` fails `test/bundle-parity.test.ts` instead of
// rendering uncut. The module resolves into its own namespace, so the real
// file is not a metafile input and `check-size.mjs` can assert the stub
// held. If finalize imports a name the stub lacks, the build fails with
// esbuild's "No matching export"; add it here, throwing.
//
// Besides the cut proper, `cut.ts` holds what only a cut reaches, moved there
// so this stub drops it with the rest: `capTimeline` and
// `startTimelineAtBound` (f2 under a bound; `extendTimeline` calls them only
// behind `fx.cut?.right` and `fx.cut?.left`), `positionedCut` (behind
// `fx.cut`), `resolveCutoff` and `resolveStartBound` (`resolveDateWindow`
// calls them only behind `options.until` and `options.from`), and the three
// errors `layoutRoadmap` throws only for those options. The stub keeps the
// errors as plain classes so `@nowline/layout`'s re-exports resolve; nothing
// in the embed constructs one. The filter matches `./cut.js` (finalize) and
// `./phases/cut.js` (layout.ts), `../phases/cut.js` the same way.
const LAYOUT_CUT_MODULE = /[\\/]layout[\\/]dist[\\/]phases[\\/]cut\.js$/;
const stubLayoutCut = {
    name: 'stub-layout-cut',
    setup(build) {
        build.onResolve({ filter: /^\.\.?\/(?:phases\/)?cut\.js$/ }, (args) => {
            if (!LAYOUT_CUT_MODULE.test(resolve(args.resolveDir, args.path))) return undefined;
            return { path: 'layout/dist/phases/cut.js', namespace: 'stub-layout-cut' };
        });
        build.onLoad({ filter: /.*/, namespace: 'stub-layout-cut' }, () => ({
            contents: [
                'function unavailable() { throw new Error(' +
                    '"nowline: a render cutoff (until) is unavailable in the browser embed"); }',
                'export function planCut(window) { if (!window.cutoff && !window.startBound) return undefined; unavailable(); }',
                'export function cutPlacement(fx) { if (!fx.cut) return false; unavailable(); }',
                'export function cutModel(fx) { if (!fx.cut) return false; unavailable(); }',
                'export function routingLanes() { unavailable(); }',
                'export function capTimeline() { unavailable(); }',
                'export function startTimelineAtBound() { unavailable(); }',
                'export function positionedCut() { unavailable(); }',
                'export function resolveCutoff() { unavailable(); }',
                'export function resolveStartBound() { unavailable(); }',
                'export class CutoffBeforeStartError extends Error {}',
                'export class StartBoundAfterEndError extends Error {}',
                'export class StartBoundAfterCutoffError extends Error {}',
            ].join('\n'),
            loader: 'js',
        }));
    },
};

// Replaces `@nowline/renderer`'s open-side shapes (`svg/cut-shapes.js`) with
// throwing ones. They draw a bar, body, band or tint with one side left open
// by a cut, and every caller reaches them only on a cut flag: `renderItem`
// and `renderSwimlane` read `cutLeft`/`cutRight` (set only by layout's cut,
// which `stub-layout-cut` above makes unreachable: no `until` or `from`, so
// `PositionedRoadmap.cut` and every `cutLeft`/`cutRight` stay undefined) and
// call `openFrame`, `openRect` or `openRightRect` behind an `open.left ||
// open.right` test; `renderOverrunTint` and the lane background behind
// `openRight || openLeft`. `cutAttr`, which every layer calls with no cut,
// stays in `primitives.ts`. The module resolves into its own namespace so
// `check-size.mjs` can assert the stub held. If a renderer file imports a
// name the stub lacks, the build fails with esbuild's "No matching export";
// add it here, throwing.
const RENDERER_CUT_SHAPES_MODULE = /[\\/]renderer[\\/]dist[\\/]svg[\\/]cut-shapes\.js$/;
const stubRendererCutShapes = {
    name: 'stub-renderer-cut-shapes',
    setup(build) {
        build.onResolve({ filter: /^\.\/cut-shapes\.js$/ }, (args) => {
            if (!RENDERER_CUT_SHAPES_MODULE.test(resolve(args.resolveDir, args.path))) {
                return undefined;
            }
            return {
                path: 'renderer/dist/svg/cut-shapes.js',
                namespace: 'stub-renderer-cut-shapes',
            };
        });
        build.onLoad({ filter: /.*/, namespace: 'stub-renderer-cut-shapes' }, () => ({
            contents: [
                'function unavailable() { throw new Error(' +
                    '"nowline: a render cutoff (until or from) is unavailable in the browser embed"); }',
                'export function openFrame() { unavailable(); }',
                'export function openRect() { unavailable(); }',
                'export function openRightRect() { unavailable(); }',
            ].join('\n'),
            loader: 'js',
        }));
    },
};

// Replaces four Langium default services with classes that throw when
// constructed. Langium's DI builds a service on first access, and nothing a
// browser render runs reads these:
//   - `references.References` (find-references and rename): read only by
//     `langium/lib/lsp/` and Langium's own grammar tooling (`langium/grammar`).
//   - `workspace.WorkspaceManager` (workspace folder scan): outside
//     `langium/lib/lsp/`, read only by `DocumentBuilder.findChangedUris`, which
//     `DocumentBuilder.update` calls once per changed URI. Core's one call is
//     `update([], [uri])`, to drop a finished document
//     (`transient-document.ts`), so it has no changed URI to look up.
//   - `workspace.WorkspaceLock`: outside `langium/lib/lsp/`, read only by
//     the workspace manager.
//   - `workspace.ConfigurationProvider` (client settings): outside
//     `langium/lib/lsp/`, read only by Langium's grammar tooling.
// The LSP's `eagerLoad` of every service never runs in the embed. Saves
// ~1.7 KB gzipped.
const EDITOR_SERVICES = {
    'references/references.js': 'DefaultReferences',
    'workspace/workspace-manager.js': 'DefaultWorkspaceManager',
    'workspace/workspace-lock.js': 'DefaultWorkspaceLock',
    'workspace/configuration.js': 'DefaultConfigurationProvider',
};
const stubEditorServices = {
    name: 'stub-editor-services',
    setup(build) {
        build.onLoad(
            {
                filter: /[\\/]langium[\\/]lib[\\/](references[\\/]references|workspace[\\/](workspace-manager|workspace-lock|configuration))\.js$/,
            },
            (args) => {
                const file = args.path.split(/[\\/]/).slice(-2).join('/');
                return {
                    contents:
                        `export class ${EDITOR_SERVICES[file]} { constructor() { ` +
                        'throw new Error("nowline: editor services are unavailable in the browser embed"); } }',
                    loader: 'js',
                };
            },
        );
    },
};

// Drops the English text of the warning and info codes the embed never
// shows. `tr` (`@nowline/core`'s i18n) returns the code itself for a code
// with no entry, "rather than throwing", so a removed entry costs nothing at
// run time but the text. Reachability, per code: the embed surfaces only
// error rows. `parseSource` and `renderSource` both keep
// `severity === 'error'` rows, and `renderSource` drops the SVG's warnings
// (`browser`'s `RenderResult.warnings`); layout insights reach a row only at
// `diagnosticLevel`, which defaults to `error` and the embed never sets, and
// `strict` (which would promote render warnings to errors) is unset. So the
// text of a code is visible only if some site emits it as an error. Every
// code listed is emitted only with a literal `warning` or `info`: the core
// validators (`acceptTr(accept, 'warning', ..., code)` in `validator/*.ts`,
// `language/property-values.ts`, `references.ts`), the include resolver's
// `codedResolveDiagnostic('warning', ...)` and `coded('warning', ...)`
// (`include-references.ts`, `include-waves.ts`), the wave and break findings
// (`waves.ts`, `waves-order.ts`, `breaks.ts`: `severity: 'warning'` beside
// the code), and layout's `insightData(code, 'warning' | 'info', ...)`
// (`layout-insights.ts`). NL.W0710 shares a site with NL.E0506
// (`othersRemain ? 'warning' : 'error'`) but each code keeps its own
// severity, and E0506 is not listed. A code's letter is not its severity
// (specs/dsl.md "Diagnostic severity"): NL.E0104, E0413, E0803, E0804, E0809,
// E0817, E0901, E0905, E1104, E1105, E1106 and E1201 are warnings at every
// site that emits them (`validator/structure.ts`, `inline-date-pins.ts`,
// `property-values.ts`, `raw-style.ts`, `validator/symbols.ts`,
// `validator/colors.ts`, `validator/calendar.ts`, `waves.ts`, `breaks.ts`), so
// they are listed too; NL.E0408 is not, because `property-values.ts` also emits it
// as an error. Nothing reads a message's text to
// decide anything for these rows: the one dedupe that includes `message`
// (`include-waves.ts`) also keys on `args`. If the embed ever exposes
// warnings or info, drop this plugin and add them to
// `test/bundle-parity.test.ts`. The build fails if a listed code is not found
// in the bundle's `messages.en.js`, so a renamed or reshaped entry surfaces
// here rather than silently skipping.
const HIDDEN_MESSAGE_CODES = [
    'NL.E0104',
    'NL.E0413',
    'NL.E0803',
    'NL.E0804',
    'NL.E0809',
    'NL.E0817',
    'NL.E0901',
    'NL.E0905',
    'NL.E1104',
    'NL.E1105',
    'NL.E1106',
    'NL.E1201',
    'NL.W0700',
    'NL.W0701',
    'NL.W0702',
    'NL.W0703',
    'NL.W0704',
    'NL.W0705',
    'NL.W0706',
    'NL.W0707',
    'NL.W0708',
    'NL.W0709',
    'NL.W0710',
    'NL.W0711',
    'NL.W0712',
    'NL.W1000',
    'NL.W1002',
    'NL.W1100',
    'NL.W1101',
    'NL.I1000',
    'NL.I1001',
    'NL.I1002',
    'NL.I1003',
    'NL.I1004',
    'NL.I1005',
    'NL.I1006',
    'NL.I1007',
    'NL.I1008',
    'NL.I1009',
];
const hiddenDiagnosticText = {
    name: 'hidden-diagnostic-text',
    setup(build) {
        build.onLoad({ filter: /[\\/]i18n[\\/]messages\.en\.js$/ }, async (args) => {
            let text = await readFile(args.path, 'utf-8');
            const missing = [];
            for (const code of HIDDEN_MESSAGE_CODES) {
                // tsc writes each entry from a 4-space `'NL.X':` line to the
                // next entry's line (or the closing `};` of the object).
                const start = text.indexOf(`\n    '${code}':`);
                if (start === -1) {
                    missing.push(code);
                    continue;
                }
                const next = /\n(?: {4}'NL\.|\};)/.exec(text.slice(start + 1));
                if (!next) {
                    missing.push(code);
                    continue;
                }
                text = text.slice(0, start) + text.slice(start + 1 + next.index);
            }
            if (missing.length > 0) {
                return {
                    errors: [
                        {
                            text: `hidden-diagnostic-text: no entry for ${missing.join(', ')} in ${args.path}`,
                        },
                    ],
                };
            }
            return { contents: text, loader: 'js', resolveDir: dirname(args.path) };
        });
    },
};

// Replaces `@nowline/layout`'s insights with none. Insights are `info` or
// `warning` rows (`LayoutInsightSeverity`), and `@nowline/browser`'s
// pipeline drops those unless the caller raises `diagnosticLevel` or sets
// `strict`; the embed's `renderSource` does neither and returns only the
// SVG, or the error rows. A future embed option that surfaces warnings has
// to drop this stub. Saves ~1 KB gzipped.
const stubLayoutInsights = {
    name: 'stub-layout-insights',
    setup(build) {
        build.onLoad({ filter: /[\\/]layout[\\/]dist[\\/]layout-insights\.js$/ }, () => ({
            contents: 'export function collectLayoutInsights() { return []; }',
            loader: 'js',
        }));
    },
};

const shared = {
    bundle: true,
    sourcemap: true,
    platform: 'browser',
    target: ['es2020'],
    legalComments: 'linked',
    banner: { js: bannerJs },
    define: {
        'process.env.NODE_ENV': '"production"',
        __NOWLINE_EMBED_VERSION__: JSON.stringify(version),
        __NOWLINE_EMBED_SHA__: JSON.stringify(sha),
    },
    plugins: [
        stubNodeReadFile,
        narrowLspProtocol,
        stubDocumentationProvider,
        englishOnlyDiagnostics,
        compactGrammar,
        stubLayoutCut,
        stubRendererCutShapes,
        stubHydrator,
        stubEditorServices,
        hiddenDiagnosticText,
        stubLayoutInsights,
    ],
    logLevel: 'info',
};

const iifeConfig = {
    ...shared,
    entryPoints: [resolve(root, 'src/index.ts')],
    outfile: resolve(outDir, 'nowline.min.js'),
    minify: true,
    format: 'iife',
    globalName: 'nowline',
    metafile: true,
};

const esmConfig = {
    ...shared,
    entryPoints: [resolve(root, 'src/index.ts')],
    outfile: resolve(outDir, 'nowline.esm.js'),
    minify: false,
    format: 'esm',
};

const fs = await import('node:fs/promises');

async function run() {
    await fs.mkdir(outDir, { recursive: true });
    const [iifeResult] = await Promise.all([build(iifeConfig), build(esmConfig)]);
    if (iifeResult.metafile) {
        await fs.writeFile(
            resolve(outDir, 'meta.json'),
            JSON.stringify(iifeResult.metafile, null, 2),
        );
    }
    console.log(`built dist/nowline.min.js (IIFE) + dist/nowline.esm.js (ESM)`);
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
