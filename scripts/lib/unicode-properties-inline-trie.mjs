// esbuild / Bun.build plugin: make `unicode-properties` carry its own data.
//
// unicode-properties 2.x (pdfkit 0.21 -> fontkit 3) reads `data.trie` from disk
// through `new URL('./data.trie', import.meta.url)` under the `node` import
// condition. Neither `bun build --compile` (it does not embed a file read that
// way, so the binary dies with ENOENT on /$bunfs/root/data.trie at module load)
// nor a CJS esbuild bundle (`import.meta` is `{}`) can supply that path. Its
// `browser` variant inlines the same trie as base64, so route only that
// package's own `#binary-trie` import there. Scoping it to one specifier in one
// package keeps every other package on its `node` build, unlike a global
// `--conditions=browser`. lolay/nowline#371.
//
// Both bundlers pass `{ filter }` to `onResolve`, so one object serves both.

import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

const UNICODE_PROPERTIES = /[\\/]unicode-properties[\\/]/;

export const unicodePropertiesInlineTrie = {
    name: 'unicode-properties-inline-trie',
    setup(build) {
        build.onResolve({ filter: /^#binary-trie$/ }, (args) => {
            if (!UNICODE_PROPERTIES.test(args.importer)) return undefined;
            const path = join(dirname(args.importer), 'binaryTrie.browser.js');
            // A layout change in a later unicode-properties must fail the build,
            // not a user's PDF export.
            if (!existsSync(path)) {
                throw new Error(
                    `unicode-properties-inline-trie: ${path} is missing; unicode-properties changed layout, update scripts/lib/unicode-properties-inline-trie.mjs`,
                );
            }
            return { path };
        });
    },
};
