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
// as a follow-up. The next overage is not another bump: work that list
// first; a hand-rolled `.nowline` parser is the last resort.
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
];
const iifeInputs =
    meta.outputs[Object.keys(meta.outputs).find((k) => k.endsWith('nowline.min.js'))]?.inputs ?? {};
const trimLeaks = Object.entries(iifeInputs).flatMap(([path, info]) =>
    TRIM_LEAK_PATTERNS.filter(([re, , limit]) => re.test(path) && info.bytesInOutput > limit).map(
        ([, plugin]) => `${path} (${plugin})`,
    ),
);
if (/\n {2,}"\$type"/.test(text)) trimLeaks.push('pretty-printed grammar JSON (compact-grammar)');
if (trimLeaks.length > 0) {
    console.error(`  check-size: ${trimLeaks.length} trimmed input(s) came back into the IIFE:`);
    for (const leak of trimLeaks) console.error(`    ${leak}`);
    console.error('  check-size: see the #306 plugins in packages/embed/scripts/bundle.mjs.');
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
