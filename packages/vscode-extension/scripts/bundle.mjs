#!/usr/bin/env node

// Bundles the VS Code extension entry, the Nowline LSP server, and the
// preview-shell webview script into self-contained files under dist/.
// The extension marks the `vscode` API as external (provided by the
// host); the server bundles every workspace package so the .vsix is
// fully self-contained. The webview bundle is a browser-targeted IIFE
// imported by `shell-html.ts` via `webview.asWebviewUri`.
//
// Also copies the @resvg/resvg-wasm binary (index_bg.wasm) to dist/resvg.wasm
// so the in-process PNG exporter can load it at runtime without bundling the
// binary inline.

import { copyFile, mkdir, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, context } from 'esbuild';
import { unicodePropertiesInlineTrie } from '../../../scripts/lib/unicode-properties-inline-trie.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const dist = resolve(root, 'dist');
const watch = process.argv.includes('--watch');

// Resolve the @resvg/resvg-wasm WASM binary via require() so this script works
// from any working directory and doesn't assume a fixed node_modules path.
// The package exports './index_bg.wasm' in its exports map, so we resolve
// the JS entry and derive the package directory from it.
const require = createRequire(import.meta.url);
const resvgWasmEntry = require.resolve('@resvg/resvg-wasm');
const resvgWasmSrc = resolve(dirname(resvgWasmEntry), 'index_bg.wasm');

// Bundled DejaVu TTFs (the same files the export resolver embeds) so the
// live preview webview can `@font-face` them via `asWebviewUri` and render
// with the identical face the PNG/PDF raster export uses — WYSIWYG.
// @nowline/export-core is ESM-only (no CJS `main`), so resolve its workspace
// source directory directly rather than going through require.resolve.
const bundledFontsSrc = resolve(
    here,
    '..',
    '..',
    '..',
    'packages',
    'export-core',
    'assets',
    'fonts',
);
const BUNDLED_FONT_FILES = ['DejaVuSans.ttf', 'DejaVuSansMono.ttf'];

// PDFKit's `data/` directory (the sRGB ICC profile, and the standard-14 Adobe
// Font Metrics `*.afm` before 0.20 bundled those as modules) is read from
// `__dirname/data/` via real `fs.readFileSync`. esbuild rewrites that
// `__dirname` to the bundle dir (`dist/`), so the files are copied to
// `dist/data/`; before 0.20 a missing copy made PDF export throw `ENOENT …
// dist/data/Helvetica.afm` (PDFKit's constructor initialises a default
// Helvetica font before our Sans/Mono faces are registered). The smoke now
// exports a PDF through the bundle. pdfkit is a transitive dep via
// @nowline/export-pdf, so resolve it from that package's node_modules.
const pdfkitEntry = require.resolve('pdfkit', {
    paths: [resolve(here, '..', '..', 'export-pdf')],
});
const pdfkitDataSrc = resolve(dirname(pdfkitEntry), 'data');

// pdfkit's ESM entry (`js/pdfkit.node.mjs`, the one esbuild would pick for the
// ESM-only @nowline/export-pdf) can't run in a CJS bundle: `import.meta.url` is
// `{}` once bundled, so its ICC-profile URL throws `Invalid URL`, and its
// standard fonts load through `createRequire(import.meta.url)`, which a bundle
// can't follow. Rewriting that source breaks on every pdfkit release that
// changes the entry's shape (0.21 did). So resolve `pdfkit` to its CJS entry
// (`js/pdfkit.js`) instead: it locates the ICC profile from `__filename`, which
// esbuild points at the bundle, so the `dist/data/` copy above is where it is
// found. The one cost is pdfkit's built-in standard-14 fonts (Helvetica etc.),
// which can't load from a bundle and fail with a clear error. We never use
// them: export-pdf passes `font: null`, maps every family to the bundled Sans
// or Mono, and @kittl/svg-to-pdfkit names no standard font. If that changes,
// pass the fonts to pdfkit's `registerStdFonts()` from
// `pdfkit/standard-fonts/<Name>`.
//
// fontkit 3 pulls unicode-properties 2, which reads `data.trie` from disk at
// load; unicodePropertiesInlineTrie swaps in its inlined variant (see the
// plugin; lolay/nowline#371). The smoke (smoke-extension.mjs) exports a PDF
// through the bundle, so a pdfkit change that breaks either fails the build
// instead of a user's export.
const pdfkitForCjs = {
    name: 'pdfkit-for-cjs',
    setup(b) {
        b.onResolve({ filter: /^pdfkit$/ }, () => ({ path: pdfkitEntry }));
    },
};

const sharedOptions = {
    bundle: true,
    platform: 'node',
    target: 'node18',
    format: 'cjs',
    sourcemap: true,
    logLevel: 'info',
    legalComments: 'none',
    minify: process.env.NODE_ENV === 'production',
};

const extensionConfig = {
    ...sharedOptions,
    entryPoints: [resolve(root, 'src', 'extension.ts')],
    outfile: resolve(root, 'dist', 'extension.cjs'),
    // unzipper (exceljs's zip reader) lazily requires the AWS S3 client for
    // its Open.s3_v3 entry point, which nothing here calls. Leave it
    // unresolved instead of failing the build.
    external: ['vscode', '@aws-sdk/client-s3'],
    plugins: [pdfkitForCjs, unicodePropertiesInlineTrie],
};

const serverConfig = {
    ...sharedOptions,
    entryPoints: [resolve(root, 'src', 'server-launcher.ts')],
    outfile: resolve(root, 'dist', 'server.cjs'),
    external: [],
};

// Browser-targeted bundle for the preview webview. Loaded via
// `webview.asWebviewUri` from `shell-html.ts`; runs inside the
// webview's isolated context with `acquireVsCodeApi()` provided by VS
// Code. IIFE so we can drop it into a single `<script>` tag without
// declaring `type="module"` (CSP-friendly).
const webviewConfig = {
    bundle: true,
    platform: 'browser',
    target: 'es2020',
    format: 'iife',
    sourcemap: true,
    logLevel: 'info',
    legalComments: 'none',
    minify: process.env.NODE_ENV === 'production',
    entryPoints: [resolve(root, 'src', 'preview', 'webview', 'entry.ts')],
    outfile: resolve(root, 'dist', 'preview-webview.js'),
};

async function copyWasm() {
    await mkdir(dist, { recursive: true });
    await copyFile(resvgWasmSrc, resolve(dist, 'resvg.wasm'));
    console.log('copied resvg.wasm to dist/');
}

async function copyFonts() {
    const fontsDist = resolve(dist, 'fonts');
    await mkdir(fontsDist, { recursive: true });
    for (const file of BUNDLED_FONT_FILES) {
        await copyFile(resolve(bundledFontsSrc, file), resolve(fontsDist, file));
    }
    console.log('copied bundled DejaVu fonts to dist/fonts/');
}

async function copyPdfkitData() {
    const dataDist = resolve(dist, 'data');
    await mkdir(dataDist, { recursive: true });
    const files = await readdir(pdfkitDataSrc);
    await Promise.all(
        files.map((file) => copyFile(resolve(pdfkitDataSrc, file), resolve(dataDist, file))),
    );
    console.log(`copied ${files.length} pdfkit data files to dist/data/`);
}

async function run() {
    if (watch) {
        const ctxA = await context(extensionConfig);
        const ctxB = await context(serverConfig);
        const ctxC = await context(webviewConfig);
        await Promise.all([ctxA.watch(), ctxB.watch(), ctxC.watch()]);
        await copyWasm();
        await copyFonts();
        await copyPdfkitData();
        console.log('watching extension + server + preview-webview bundles…');
    } else {
        await Promise.all([
            build(extensionConfig),
            build(serverConfig),
            build(webviewConfig),
            copyWasm(),
            copyFonts(),
            copyPdfkitData(),
        ]);
        console.log('built extension + server + preview-webview bundles');
    }
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
