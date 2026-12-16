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
const LAYOUT_CUT_MODULE = /[\\/]layout[\\/]dist[\\/]phases[\\/]cut\.js$/;
const stubLayoutCut = {
    name: 'stub-layout-cut',
    setup(build) {
        build.onResolve({ filter: /^\.\/cut\.js$/ }, (args) => {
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
                'export function cutEdges() { unavailable(); }',
                'export function clipTicksLeft() { unavailable(); }',
            ].join('\n'),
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
        stubHydrator,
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
