#!/usr/bin/env node
// Bundle the MCP Apps in-chat preview entry (src/ui/entry.ts) into a
// self-contained browser IIFE, wrap it in the static text/html document the
// server returns as the MCP Apps ui:// resource, and inline that document into
// src/generated/ui-bundle.ts, brotli-compressed, so no runtime file I/O or
// external fetch is needed.
//
// Mirrors the webview config in packages/vscode-extension/scripts/bundle.mjs:
// a browser-targeted IIFE with no host API. The difference is that this entry
// renders source → SVG in-browser via @nowline/browser, so the bundle pulls
// in the full parse/layout/render stack — the same browser-safe stack the
// embed CDN bundle ships. Runs as part of prebuild, after bundle-resources.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants as zlibConstants } from 'node:zlib';
import { build } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const packageRoot = path.resolve(__dirname, '..');
const pkg = JSON.parse(readFileSync(path.join(packageRoot, 'package.json'), 'utf-8'));
const entry = path.join(packageRoot, 'src', 'ui', 'entry.ts');
const outDir = path.join(packageRoot, 'src', 'generated');

mkdirSync(outDir, { recursive: true });

// Stubs out `@nowline/core/util/node-read-file.js`. The preview always renders
// with the no-op include resolver (renderSource is called without a `readFile`),
// so the Node fallback is never reached — but esbuild still bundles it because of
// the dynamic `await import('node:fs')` site. Replacing it with a throwing stub
// keeps the browser IIFE free of any `node:*` literal. Mirrors the same plugin in
// packages/embed/scripts/bundle.mjs.
const stubNodeReadFile = {
    name: 'stub-node-read-file',
    setup(buildApi) {
        buildApi.onResolve({ filter: /node-read-file(\.js)?$/ }, (args) => {
            if (!args.path.includes('node-read-file')) return undefined;
            return { path: args.path, namespace: 'stub-node-read-file' };
        });
        buildApi.onLoad({ filter: /.*/, namespace: 'stub-node-read-file' }, () => ({
            contents:
                'export async function nodeReadFile() { ' +
                'throw new Error("nowline: filesystem readers are unavailable in the in-chat preview"); }',
            loader: 'js',
        }));
    },
};

// Ships only the Zod the view uses. ext-apps imports Zod as one object
// (`import { z } from "zod/v4"`), which no bundler can tree-shake, so every
// validator and all of Zod's locales come along: about 340 KB the view never runs,
// its credit card validator included. Anthropic's directory scan reads this
// page and refuses one with card fields, so that dead code is not harmless.
// The namespace form binds the same names and does tree-shake. What is left is
// Zod's English label for the credit card format, which its error messages
// look up by format name; nothing here has that format, so the label goes too.
// test/preview-page.test.ts checks the result, so if a dependency changes shape
// and a pattern below stops matching, that test fails rather than the scan.
const trimZod = {
    name: 'trim-zod',
    setup(buildApi) {
        buildApi.onLoad({ filter: /[\\/]ext-apps[\\/]dist[\\/]src[\\/]app\.js$/ }, (args) => ({
            contents: readFileSync(args.path, 'utf8').replace(
                /\bimport\s*\{\s*z(?:\s+as\s+([\w$]+))?\s*\}\s*from\s*(["']zod\/v4["'])/g,
                (_match, alias, from) => `import * as ${alias ?? 'z'} from ${from}`,
            ),
            loader: 'js',
        }));
        buildApi.onLoad({ filter: /[\\/]zod[\\/]v4[\\/]locales[\\/]en\.js$/ }, (args) => ({
            contents: readFileSync(args.path, 'utf8').replace(/^\s*credit_card:.*\n/m, ''),
            loader: 'js',
        }));
    },
};

const result = await build({
    entryPoints: [entry],
    bundle: true,
    platform: 'browser',
    target: 'es2020',
    format: 'iife',
    sourcemap: false,
    legalComments: 'none',
    minify: true,
    // The document declares UTF-8. esbuild's default writes every non-ASCII
    // character as an escape, 19,000 of them, which costs 70 KB and reads as
    // obfuscation to a scanner.
    charset: 'utf8',
    write: false,
    logLevel: 'silent',
    plugins: [stubNodeReadFile, trimZod],
    define: { __MCP_VERSION__: JSON.stringify(pkg.version) },
});

const bundle = result.outputFiles[0].text;

// Static HTML served as the pre-declared ui:// resource (no per-call data).
// Per-call render inputs arrive via the ext-apps ontoolresult handshake.
const previewHtml = [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    '<title>Nowline preview</title>',
    // #nl-app is a column: the preview takes what the strip (src/ui/strip.ts) leaves.
    '<style>html,body,#nl-app{margin:0;padding:0;height:100%;width:100%;overflow:hidden;}' +
        '#nl-app{display:flex;flex-direction:column;}' +
        '#nl-preview-root{flex:1 1 0;min-height:0;width:100%;}' +
        // A diagram shorter than the frame (the toolbar floor, a pane, fullscreen) sits
        // at the top with plain background below, not centred in the frame.
        '#nl-preview-root .canvas{margin:0 auto auto;}</style>',
    '</head>',
    '<body>',
    '<div id="nl-app"><div id="nl-preview-root"></div><div id="nl-strip" hidden></div></div>',
    `<script>${bundle}</script>`,
    '</body>',
    '</html>',
    '',
].join('\n');

// Stored brotli-compressed (1.2 MB of minified JS down to about 0.4 MB of
// base64) because this string rides in every compiled CLI binary and is read
// only when an MCP host fetches the ui:// resource. src/preview-html.ts
// decompresses it once, lazily, and the SHA-256 lets a test prove the served
// HTML is byte-identical to what this script built. lolay/nowline#363.
const previewBytes = Buffer.from(previewHtml, 'utf8');
const previewBrotli = brotliCompressSync(previewBytes, {
    params: {
        [zlibConstants.BROTLI_PARAM_QUALITY]: zlibConstants.BROTLI_MAX_QUALITY,
        [zlibConstants.BROTLI_PARAM_SIZE_HINT]: previewBytes.length,
    },
});
const previewSha256 = createHash('sha256').update(previewBytes).digest('hex');

const lines = [
    '// GENERATED — do not edit. Re-run `pnpm --filter @nowline/mcp build` to regenerate.',
    '//',
    '// Source: packages/mcp/src/ui/entry.ts, bundled as a browser IIFE by',
    '//         packages/mcp/scripts/bundle-ui.mjs.',
    '//',
    '// Served as the pre-declared ui:// resource; per-call data flows via ontoolresult.',
    '// Read it through previewHtml() in src/preview-html.ts, which decompresses it.',
    '',
    '/** Brotli-compressed, base64-encoded text/html;profile=mcp-app document for the ui:// preview resource. */',
    `export const PREVIEW_HTML_BROTLI_BASE64: string = ${JSON.stringify(previewBrotli.toString('base64'))};`,
    '',
    '/** Hex SHA-256 of the decompressed UTF-8 HTML. */',
    `export const PREVIEW_HTML_SHA256: string = ${JSON.stringify(previewSha256)};`,
];

writeFileSync(path.join(outDir, 'ui-bundle.ts'), `${lines.join('\n')}\n`);
console.log(
    `bundled mcp preview UI (${(bundle.length / 1024).toFixed(0)} KiB, ${(previewBrotli.length / 1024).toFixed(0)} KiB brotli) → src/generated/ui-bundle.ts`,
);
