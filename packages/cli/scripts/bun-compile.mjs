#!/usr/bin/env bun
// Compile one standalone CLI binary: `bun scripts/bun-compile.mjs --target <bun-target> --outfile <path>`.
//
// compile.mjs spawns this once per target instead of `bun build --compile`,
// because only the `Bun.build` API takes plugins, and the binary needs one:
// unicodePropertiesInlineTrie makes unicode-properties (pdfkit 0.21 ->
// fontkit 3) carry its data instead of reading `data.trie` from disk, which a
// compiled binary can't serve (ENOENT on /$bunfs/root/data.trie when the module
// loads, so `nowline -f pdf` fails). lolay/nowline#371.
//
// The entry is scripts/bun-entry.mjs, whose `with { type: 'file' }` import
// still embeds resvg.wasm.
//
// Whitespace-only minification takes about 2.8 MB off every target
// (lolay/nowline#363). Leave the syntax and identifier minifiers off: they drop
// the name of the inline `function PDFPattern() {}` that @kittl/svg-to-pdfkit
// creates and later checks with `constructor.name === 'PDFPattern'`, even with
// `keepNames`, so every SVG pattern fill vanishes from PDF output (the
// determinism gate's waves:pdf cell catches it). specs/bun-trim.md.

import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unicodePropertiesInlineTrie } from '../../../scripts/lib/unicode-properties-inline-trie.mjs';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
    const out = {};
    for (const arg of argv.slice(2)) {
        const match = /^--(target|outfile)=(.+)$/.exec(arg);
        if (match) out[match[1]] = match[2];
    }
    if (!out.target || !out.outfile) {
        console.error('usage: bun bun-compile.mjs --target=<bun-target> --outfile=<path>');
        process.exit(2);
    }
    return out;
}

const { target, outfile } = parseArgs(process.argv);

const result = await Bun.build({
    entrypoints: [join(packageRoot, 'scripts', 'bun-entry.mjs')],
    compile: { target, outfile },
    minify: { whitespace: true },
    plugins: [unicodePropertiesInlineTrie],
    // unzipper 0.12 (exceljs's zip reader) lazily requires the AWS S3 client
    // for its Open.s3_v3 entry point, which the CLI never calls.
    external: ['@aws-sdk/client-s3'],
});

if (!result.success) {
    for (const log of result.logs) console.error(String(log));
    process.exit(1);
}
