#!/usr/bin/env node

// Bundle-size gate for `@nowline/embed`. Runs in CI on every PR and
// reports a failure if the gzipped IIFE exceeds the budget.
//
//   prod IIFE (dist/nowline.min.js)  ≤ 202 KB gzipped
//
// Also asserts:
//   - no `node:*` literal survived in the IIFE (the
//     `include-resolver.ts` browser-safety refactor in
//     packages/core/src/util/node-read-file.ts must keep holding).
//   - the LSP protocol and JSON-RPC connection layer stayed out of the
//     IIFE (the `narrow-lsp-protocol` plugin in bundle.mjs must keep
//     holding; without it they add ~17 KB gzipped).
//   - the three #306 trims held: no `vscode-languageserver-types` or
//     JSDoc parser (stub-documentation-provider, ~8 KB), no French
//     diagnostic text (english-only-diagnostics, ~6.5 KB), and no
//     pretty-printed grammar JSON (compact-grammar, ~1 KB).
//   - the m4.21 trims held: the real `@nowline/layout` cut module is not
//     an input and its stub is (stub-layout-cut, ~3 KB), Langium's AST
//     hydrator is the stub (stub-hydrator, ~1 KB), and vscode-jsonrpc's
//     `messages.js` stayed out (narrow-lsp-protocol's ResponseError, ~1 KB).
//   - the render-from trims held: the renderer's open-side shapes are the
//     stub (stub-renderer-cut-shapes, ~0.3 KB), and the English text of the
//     warning and info codes the embed never shows is gone
//     (hidden-diagnostic-text, ~1.7 KB). The layout cut stub also covers the
//     helpers moved into `cut.ts` for it (the capped and bounded axis, the
//     cut's model window, the date window's bounds, its errors).
//   - the layout insights the embed computes and then drops are stubbed out
//     (stub-layout-insights, ~1 KB).
//   - Langium's find-references, workspace-scan, workspace-lock and
//     client-settings services are stubs (stub-editor-services, ~1.7 KB).
//
// Budget rationale: the m4 plan started at 150 KB gzipped (vs.
// Mermaid's ~200 KB) and named 200 KB as the line for a serious review.
// Feature growth (waves, `break`, schedule targets) took the IIFE past
// it to ~210.4 KB under a budget raised step by step to 215 KB. The
// review (lolay/nowline#306, specs/handoffs/embed-bundle-size-review.md)
// found ~16 KB the embed carried but never ran, cut it with three
// build-time plugins in bundle.mjs (byte-identical output), and brought
// the IIFE to ~195.5 KB. The budget went back to 200 KB. Lower row-pack
// tracks (lolay/nowline#402) took the IIFE to ~200.1 KB, and the budget
// went to 202 KB with a cut from the review's "next levers" list owed
// as a follow-up. The render cutoff (m4.21) took it to ~206.2 KB; stubbing
// the cut the embed can't reach, plus two levers from that list (the
// hydrator and vscode-jsonrpc's ResponseError), brought it to ~201.2 KB.
// The 202 KB loan stands. The next overage is not another bump: work that
// list first; a hand-rolled `.nowline` parser is the last resort.
//
// The `--print-attribution` flag walks the esbuild metafile and prints
// the top contributors so a Langium runtime regression surfaces with
// a directional fix.

import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

const PROD_BUDGET = 202 * 1024;

const PROD_BUNDLE = resolve(root, 'dist/nowline.min.js');
const META_PATH = resolve(root, 'dist/meta.json');

function fmtKB(bytes) {
    return `${(bytes / 1024).toFixed(2)} KB`;
}

async function loadMetafile() {
    try {
        const raw = await readFile(META_PATH, 'utf-8');
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

function attributionFromMeta(meta) {
    if (!meta?.outputs) return [];
    const out = meta.outputs[Object.keys(meta.outputs).find((k) => k.endsWith('nowline.min.js'))];
    if (!out?.inputs) return [];
    const buckets = new Map();
    for (const [path, info] of Object.entries(out.inputs)) {
        const bytes = info.bytesInOutput ?? 0;
        const bucket = bucketize(path);
        buckets.set(bucket, (buckets.get(bucket) ?? 0) + bytes);
    }
    return [...buckets.entries()].sort((a, b) => b[1] - a[1]);
}

function bucketize(path) {
    if (path.includes('node_modules/langium/')) return 'langium runtime';
    if (path.includes('node_modules/chevrotain/')) return 'chevrotain';
    if (path.includes('node_modules/d3-')) return 'd3';
    if (path.includes('node_modules/vscode-')) return 'vscode-language-* (langium dep)';
    // Workspace inputs appear relative to packages/embed (`../core/dist/...`,
    // `src/index.ts`), not under a `packages/` prefix.
    const workspace = /^(?:\.\.\/([^/.][^/]*)\/|(src)\/)/.exec(path);
    if (workspace) return `@nowline/${workspace[1] ?? 'embed'}`;
    if (path.includes('node_modules/')) {
        const m = /.*node_modules\/(@[^/]+\/[^/]+|[^/]+)\//.exec(path);
        return m ? m[1] : 'other (node_modules)';
    }
    return 'other';
}

const printAttribution = process.argv.includes('--print-attribution');

const prodBuf = await readFile(PROD_BUNDLE).catch(() => {
    console.error(`check-size: ${PROD_BUNDLE} not found. Run 'pnpm build' first.`);
    process.exit(2);
});

const raw = prodBuf.length;
const gz = gzipSync(prodBuf).length;
console.log(`[prod (dist/nowline.min.js)]`);
console.log(`  raw     : ${fmtKB(raw)}`);
console.log(`  gzipped : ${fmtKB(gz)} (budget ${fmtKB(PROD_BUDGET)})`);

const text = prodBuf.toString('utf-8');

const nodeImportRe = /node:(fs|path|url|os|crypto)/g;
const nodeLeaks = [...text.matchAll(nodeImportRe)].map((m) => m[0]);
if (nodeLeaks.length > 0) {
    console.error(
        `  check-size: ${nodeLeaks.length} node:* import(s) leaked: ${[...new Set(nodeLeaks)].join(', ')}`,
    );
    process.exit(1);
}

// Modules that only reach the IIFE through Langium's import of the
// `vscode-languageserver-protocol` barrel. A browser render never runs
// them, so finding one means the narrowing in bundle.mjs stopped working.
const LSP_LEAK_PATTERNS = [
    /vscode-languageserver-protocol\//,
    /vscode-jsonrpc\/lib\/common\/(connection|messageReader|messageWriter|api)\.js$/,
];

const meta = await loadMetafile();
if (!meta?.inputs) {
    console.error(`  check-size: ${META_PATH} not found. Run 'pnpm build' first.`);
    process.exit(2);
}
const lspLeaks = Object.keys(meta.inputs).filter((path) =>
    LSP_LEAK_PATTERNS.some((re) => re.test(path)),
);
if (lspLeaks.length > 0) {
    console.error(`  check-size: ${lspLeaks.length} LSP protocol module(s) leaked into the IIFE:`);
    for (const path of lspLeaks) console.error(`    ${path}`);
    console.error(
        '  check-size: see the narrow-lsp-protocol plugin in packages/embed/scripts/bundle.mjs.',
    );
    process.exit(1);
}

// What the #306 trims keep out of the IIFE. These modules stay metafile
// inputs (Langium's barrel imports them), so the check is on the bytes
// each contributes to the output. Finding one means a plugin in
// bundle.mjs stopped matching (a Langium or core layout change). The
// last column is the most a module may contribute: nothing, except each
// emptied French bundle, which minifies to its `{}` stub (~10 bytes).
const TRIM_LEAK_PATTERNS = [
    [/vscode-languageserver-types\//, 'stub-documentation-provider', 0],
    [/langium\/lib\/documentation\/jsdoc\.js$/, 'stub-documentation-provider', 0],
    [/i18n\/messages\.fr(-[A-Z]{2})?\.js$/, 'english-only-diagnostics', 16],
    // The stub class minifies to ~130 bytes; the real hydrator is ~3.8 KB.
    [/langium\/lib\/serializer\/hydrator\.js$/, 'stub-hydrator', 256],
    // Each stub class minifies to ~130 bytes; the real modules are 1.2 to 2 KB.
    [
        /langium\/lib\/(references\/references|workspace\/(workspace-manager|workspace-lock|configuration))\.js$/,
        'stub-editor-services',
        256,
    ],
    [/vscode-jsonrpc\/lib\/common\/messages\.js$/, 'narrow-lsp-protocol (ResponseError)', 0],
    // The stub is one empty function; the real module is ~2.8 KB.
    [/layout\/dist\/layout-insights\.js$/, 'stub-layout-insights', 256],
];
const iifeInputs =
    meta.outputs[Object.keys(meta.outputs).find((k) => k.endsWith('nowline.min.js'))]?.inputs ?? {};
const trimLeaks = Object.entries(iifeInputs).flatMap(([path, info]) =>
    TRIM_LEAK_PATTERNS.filter(([re, , limit]) => re.test(path) && info.bytesInOutput > limit).map(
        ([, plugin]) => `${path} (${plugin})`,
    ),
);
if (/\n {2,}"\$type"/.test(text)) trimLeaks.push('pretty-printed grammar JSON (compact-grammar)');
// stub-layout-cut resolves the cut into its own namespace, so the real file
// must not be an input and the stub must be: a missing stub means the
// plugin stopped matching (the module moved or was renamed).
const LAYOUT_CUT_STUB = 'stub-layout-cut:layout/dist/phases/cut.js';
for (const path of Object.keys(meta.inputs)) {
    if (path !== LAYOUT_CUT_STUB && /layout\/dist\/phases\/cut\.js$/.test(path)) {
        trimLeaks.push(`${path} (stub-layout-cut)`);
    }
}
if (!(LAYOUT_CUT_STUB in iifeInputs)) {
    trimLeaks.push(`no ${LAYOUT_CUT_STUB} input (stub-layout-cut)`);
}
// stub-renderer-cut-shapes: the same, for the renderer's open-side shapes.
const RENDERER_CUT_SHAPES_STUB = 'stub-renderer-cut-shapes:renderer/dist/svg/cut-shapes.js';
for (const path of Object.keys(meta.inputs)) {
    if (path !== RENDERER_CUT_SHAPES_STUB && /renderer\/dist\/svg\/cut-shapes\.js$/.test(path)) {
        trimLeaks.push(`${path} (stub-renderer-cut-shapes)`);
    }
}
if (!(RENDERER_CUT_SHAPES_STUB in iifeInputs)) {
    trimLeaks.push(`no ${RENDERER_CUT_SHAPES_STUB} input (stub-renderer-cut-shapes)`);
}
// hidden-diagnostic-text drops the English text of warning and info codes
// (the plugin fails the build when a listed entry is missing). One phrase
// each from four of the larger entries stands for the rest: NL.W0704,
// NL.W0702, NL.W0705 and NL.E1105 (a warning, like the other E-numbered
// codes hidden with it).
for (const phrase of [
    'removes every timeline date strip',
    'this roadmap declares no waves',
    'but the week leaves',
    "A wave's span comes from its items",
]) {
    if (text.includes(phrase)) trimLeaks.push(`message text "${phrase}" (hidden-diagnostic-text)`);
}
if (trimLeaks.length > 0) {
    console.error(`  check-size: ${trimLeaks.length} trimmed input(s) came back into the IIFE:`);
    for (const leak of trimLeaks) console.error(`    ${leak}`);
    console.error('  check-size: see the trim plugins in packages/embed/scripts/bundle.mjs.');
    process.exit(1);
}

let ok = true;

if (gz > PROD_BUDGET) {
    const overage = gz - PROD_BUDGET;
    console.error(
        `  check-size: bundle is ${fmtKB(gz)}, ${fmtKB(overage)} over the ${fmtKB(PROD_BUDGET)} budget.`,
    );
    console.error(
        '  check-size: run `pnpm --filter @nowline/embed check-size --print-attribution` to see the largest contributors.',
    );
    console.error(
        '  check-size: work the next levers in specs/handoffs/embed-bundle-size-review.md before raising the budget.',
    );
    ok = false;
} else {
    console.log(`  check-size: OK (${fmtKB(PROD_BUDGET - gz)} headroom)`);
}

if (printAttribution) {
    const buckets = attributionFromMeta(meta);
    if (buckets.length > 0) {
        console.log('\nTop contributors to prod IIFE (raw bytes):');
        for (const [name, bytes] of buckets.slice(0, 10)) {
            const pct = ((bytes / prodBuf.length) * 100).toFixed(1);
            console.log(`  ${name.padEnd(36)} ${fmtKB(bytes).padStart(10)}  (${pct}%)`);
        }
    }
}

if (!ok) process.exit(1);
