// The exporters that run in the browser must stay browser-safe (r1.f23).
//
// specs/architecture.md and specs/export-determinism.md § Surfaces promise a
// runtime-agnostic kernel that web apps run in the browser. A Node builtin
// (`node:fs`, `node:path`, ...) reachable from an exporter's static module
// graph breaks `esbuild --platform=browser`, which is what a web app's bundler
// does. This bundles each browser-capable package from its built `dist/` and
// fails on the first unresolved Node builtin, so a stray import is caught here
// instead of by a consumer. The headless-browser determinism leg
// (`make determinism-browser`) then proves those formats produce the same bytes.
//
// Scope: the five exporters made browser-safe (html, mermaid, msproj, xlsx,
// pptx) plus export-core's main entry. export-pdf is Node-only by decision
// (PDFKit, `node:stream`). export-png and the `@nowline/export` kernel reach
// the browser through the determinism leg's Vite build, which only loads what
// a format asks for; their lazy Node-only paths (`resolveFonts`, the WASM
// auto-init) are not bundle-clean and are not claimed here.
//
// `@nowline/core`'s default include reader (`util/node-read-file`) sits behind a
// dynamic import that a browser caller never takes because it injects its own
// `readFile`. It is stubbed here the way `@nowline/embed` and the MCP UI stub
// it (packages/embed/scripts/bundle.mjs), so a bundle never carries it.

import * as path from 'node:path';
import { build, type Plugin } from 'esbuild';
import { describe, expect, it } from 'vitest';

const NODE_BUILTIN_IMPORT = /(?:from|import\(|require\()\s*["']node:/;

const PACKAGES = path.resolve(import.meta.dirname, '..', '..');

const stubNodeReadFile: Plugin = {
    name: 'stub-node-read-file',
    setup(b) {
        b.onResolve({ filter: /node-read-file(\.js)?$/ }, (args) => ({
            path: args.path,
            namespace: 'stub-node-read-file',
        }));
        b.onLoad({ filter: /.*/, namespace: 'stub-node-read-file' }, () => ({
            contents:
                'export async function nodeReadFile() {}\nexport async function nodeRealPath() {}',
            loader: 'js',
        }));
    },
};

async function bundleForBrowser(pkg: string): Promise<string> {
    const result = await build({
        entryPoints: [path.join(PACKAGES, pkg, 'dist', 'index.js')],
        bundle: true,
        platform: 'browser',
        format: 'esm',
        write: false,
        logLevel: 'silent',
        plugins: [stubNodeReadFile],
    });
    return result.outputFiles.map((f) => f.text).join('\n');
}

describe('browser bundle (esbuild --platform=browser)', () => {
    for (const pkg of [
        'export-core',
        'export-html',
        'export-mermaid',
        'export-msproj',
        'export-pptx',
        'export-xlsx',
    ]) {
        it(`${pkg} bundles without Node builtins`, async () => {
            const out = await bundleForBrowser(pkg);
            // The build itself fails on an unresolved builtin; this also catches one
            // that a plugin or `external` would let through.
            expect(out).not.toMatch(NODE_BUILTIN_IMPORT);
        });
    }

    it('export-core keeps the Node font resolver off its main entry', async () => {
        const main = await bundleForBrowser('export-core');
        expect(main).not.toContain('resolveFonts');
        expect(main).toContain('loadBundledFontsForBrowser');
    });
});
