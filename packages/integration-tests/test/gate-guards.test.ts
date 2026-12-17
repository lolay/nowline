// The two regression gates must not pass silently when their baseline or
// subject is missing (r1.f30). Both guards take an env so they are testable
// without spawning the gates; the determinism suite itself is excluded from the
// default config.

import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { binaryRequired } from '../determinism/cli-surface.js';
import { FIXTURES } from '../determinism/spec.js';
import { mayWriteMissingBaseline } from './snapshot.helpers.js';

describe('snapshot gate', () => {
    it('writes a missing baseline only outside CI', () => {
        expect(mayWriteMissingBaseline({})).toBe(true);
        expect(mayWriteMissingBaseline({ CI: 'true' })).toBe(false);
    });
});

describe('determinism binary leg', () => {
    it('is required in CI or with REQUIRE_CLI_BINARY=1, optional otherwise', () => {
        expect(binaryRequired({})).toBe(false);
        expect(binaryRequired({ CI: 'true' })).toBe(true);
        expect(binaryRequired({ REQUIRE_CLI_BINARY: '1' })).toBe(true);
    });
});

// A windowed determinism fixture pins the cut the gallery draws (r5.f51): its `from`
// and `until` are the ones `scripts/lib/render-manifest.mjs` gives the same source.
// `split` has no manifest date, so it is not compared.
describe('windowed determinism fixtures take their bounds from the render manifest', () => {
    const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
    interface ManifestEntry {
        source?: string;
        slug: string;
        from?: string;
        until?: string;
    }
    const windowed = FIXTURES.filter((f) => f.dir === 'tests' && (f.from || f.until));

    it('has windowed fixtures to check', () => {
        expect(windowed.length).toBeGreaterThan(0);
    });

    for (const fixture of windowed) {
        it(`${fixture.id} matches its manifest entry`, async () => {
            const manifest = (await import(
                pathToFileURL(path.join(REPO_ROOT, 'scripts', 'lib', 'render-manifest.mjs')).href
            )) as { TESTS: ManifestEntry[] };
            const entry = manifest.TESTS.find(
                (e) => (e.source ?? `tests/${e.slug}.nowline`) === `tests/${fixture.sourceFile}`,
            );
            expect(entry, `no manifest entry for ${fixture.sourceFile}`).toBeDefined();
            expect({ from: fixture.from, until: fixture.until }).toEqual({
                from: entry?.from,
                until: entry?.until,
            });
        });
    }
});
