import { describe, expect, it } from 'vitest';
import pkg from '../package.json' with { type: 'json' };
import * as browserFonts from '../src/fonts/index.js';
import * as nodeFonts from '../src/fonts/node.js';
import * as main from '../src/index.js';

// The main entry is browser-safe: the Node font resolver (which reads node:fs,
// node:path and node:url) lives only behind `./fonts/node` (r1.f23). The
// bundle-level proof, esbuild --platform=browser over each exporter, is in
// packages/integration-tests/test/browser-bundle.test.ts.

const NODE_ONLY = [
    'resolveFonts',
    'FontResolveError',
    'loadBundledSans',
    'loadBundledMono',
    'clearBundledCache',
    'BUNDLED_SANS_PATH',
    'BUNDLED_MONO_PATH',
    'probeListFor',
    'aliasCandidate',
    'isAlias',
    'ALIASES',
] as const;

describe('export-core entry points', () => {
    it('keeps the Node font resolver off the main entry', () => {
        for (const name of NODE_ONLY) expect(main, name).not.toHaveProperty(name);
    });

    it('keeps the Node font resolver off the browser-safe ./fonts entry', () => {
        for (const name of NODE_ONLY) expect(browserFonts, name).not.toHaveProperty(name);
    });

    it('still exports the browser-safe font pieces from the main entry', () => {
        expect(main.loadBundledFontsForBrowser).toBeTypeOf('function');
        expect(main.BUNDLED_SANS_FAMILY).toBe('DejaVu Sans');
        expect(main.BUNDLED_MONO_FAMILY).toBe('DejaVu Sans Mono');
        expect(main.isVariableFontBytes).toBeTypeOf('function');
    });

    it('serves the resolver, the loaders and the paths from ./fonts/node', () => {
        for (const name of NODE_ONLY) expect(nodeFonts, name).toBeDefined();
        expect(nodeFonts.BUNDLED_SANS_FAMILY).toBe(main.BUNDLED_SANS_FAMILY);
    });

    it('declares the ./fonts/node subpath', () => {
        expect(pkg.exports['./fonts/node']).toEqual({
            types: './dist/fonts/node.d.ts',
            import: './dist/fonts/node.js',
        });
    });
});
