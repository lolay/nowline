import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { TESTS } from '../lib/render-manifest.mjs';

// A tests/*.nowline fixture that is in neither TESTS nor the list below is
// never rendered by `make build` or shown in the review gallery, so a
// regression in what it exercises passes silently (r3.f14).

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// Deliberately not in TESTS, with a reason. Include children are not listed
// here: they are derived from the fixtures' own `include` lines below, so
// dropping an include line makes its child fail this test.
const UNLISTED = {
    // Highlighting fixture for the TextMate grammar, opened in an editor, not
    // a render fixture (so its include child is not rendered either).
    'grammar-properties': 'TextMate grammar fixture, not a render fixture',
};

const fixtureSlugs = () =>
    readdirSync(join(repoRoot, 'tests'))
        .filter((f) => f.endsWith('.nowline'))
        .map((f) => f.slice(0, -'.nowline'.length));

/** Slugs another tests/ fixture names in an `include "./<slug>.nowline"` line. */
function includeChildren() {
    const children = new Set();
    for (const slug of fixtureSlugs()) {
        const text = readFileSync(join(repoRoot, 'tests', `${slug}.nowline`), 'utf8');
        for (const m of text.matchAll(/^\s*include\s+"\.\/([^"/]+)\.nowline"/gm))
            children.add(m[1]);
    }
    return children;
}

function slugOf(entry) {
    return entry.source
        ? entry.source.replace(/^tests\//, '').replace(/\.nowline$/, '')
        : entry.slug;
}

test('every tests/*.nowline fixture is rendered, an include child, or explicitly unlisted', () => {
    const listed = new Set(TESTS.map(slugOf));
    const children = includeChildren();
    const missing = fixtureSlugs().filter(
        (slug) => !listed.has(slug) && !children.has(slug) && !Object.hasOwn(UNLISTED, slug),
    );
    assert.deepEqual(
        missing,
        [],
        `add to TESTS in scripts/lib/render-manifest.mjs (or to UNLISTED here with a reason): ${missing.join(', ')}`,
    );
});

test('UNLISTED names only fixtures that exist and are not also in TESTS', () => {
    const listed = new Set(TESTS.map(slugOf));
    const present = new Set(fixtureSlugs());
    for (const slug of Object.keys(UNLISTED)) {
        assert.ok(present.has(slug), `UNLISTED ${slug} has no tests/${slug}.nowline`);
        assert.ok(!listed.has(slug), `UNLISTED ${slug} is in TESTS; remove it from UNLISTED`);
    }
});
