import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { TESTS } from '../lib/render-manifest.mjs';

// A tests/*.nowline fixture that is in neither TESTS nor the list below is
// never rendered by `make build` or shown in the review gallery, so a
// regression in what it exercises passes silently (r3.f14).

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// Deliberately not in TESTS. Every entry needs a reason.
const UNLISTED = {
    // Include children: named by another fixture's `include`, rendered as part
    // of that composite fixture rather than standalone.
    'grammar-properties-include': 'include child of grammar-properties',
    'marker-predecessor-partner': 'include child of marker-predecessor-arrows',
    'partner-multi': 'include child of isolate-include-multi',
    'waves-isolate-team': 'include child of waves-isolate',
    // Highlighting fixture for the TextMate grammar, opened in an editor, not
    // a render fixture.
    'grammar-properties': 'TextMate grammar fixture, not a render fixture',
};

function slugOf(entry) {
    return entry.source
        ? entry.source.replace(/^tests\//, '').replace(/\.nowline$/, '')
        : entry.slug;
}

test('every tests/*.nowline fixture is rendered or explicitly unlisted', () => {
    const listed = new Set(TESTS.map(slugOf));
    const missing = readdirSync(join(repoRoot, 'tests'))
        .filter((f) => f.endsWith('.nowline'))
        .map((f) => f.slice(0, -'.nowline'.length))
        .filter((slug) => !listed.has(slug) && !(slug in UNLISTED));
    assert.deepEqual(
        missing,
        [],
        `add to TESTS in scripts/lib/render-manifest.mjs (or to UNLISTED here with a reason): ${missing.join(', ')}`,
    );
});

test('UNLISTED names only fixtures that exist and are not also in TESTS', () => {
    const listed = new Set(TESTS.map(slugOf));
    const present = new Set(
        readdirSync(join(repoRoot, 'tests'))
            .filter((f) => f.endsWith('.nowline'))
            .map((f) => f.slice(0, -'.nowline'.length)),
    );
    for (const slug of Object.keys(UNLISTED)) {
        assert.ok(present.has(slug), `UNLISTED ${slug} has no tests/${slug}.nowline`);
        assert.ok(!listed.has(slug), `UNLISTED ${slug} is in TESTS; remove it from UNLISTED`);
    }
});
