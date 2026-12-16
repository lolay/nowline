// Parity between the built embed bundle and its source.
//
// Compares what a page can see: the rendered SVG, `EmbedRenderError`
// messages and `parse().errors`. Warnings are not on the embed's surface
// (render keeps only the SVG, parse only errors), so French text in a
// warning would change nothing a page shows; if the embed ever exposes
// warnings, add them here.
//
// `scripts/bundle.mjs` trims what the embed carries but never runs
// (lolay/nowline#306): Langium's documentation provider is stubbed to
// throw, the French diagnostic bundles are emptied, and the grammar JSON
// is compacted. Those trims are only safe while they change nothing a
// page can see, so this renders and parses the same sources through
// `src/` (full `@nowline/core`) and through `dist/nowline.esm.js` (built
// with the same plugins as the IIFE) and requires identical output,
// including in a French locale. If a later change makes French text or
// documentation reachable from the embed, this fails rather than the
// bundle quietly showing English or dropping it.
//
// The same holds for the trims that followed the render cutoff: the layout's
// cut and the renderer's open-side shapes are stubbed to throw
// (`stub-layout-cut`, `stub-renderer-cut-shapes`), so a render the embed
// makes must never reach them, and the English text of warning and info
// codes is dropped (`hidden-diagnostic-text`), which only a page that could
// see those rows would notice.
//
// Needs the built bundle; `make test` builds first. Skipped when
// `dist/nowline.esm.js` is missing, like the CLI's integration tests.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as source from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const bundlePath = resolve(here, '../dist/nowline.esm.js');
const repoRoot = resolve(here, '../../..');

type EmbedApi = Pick<typeof source, 'render' | 'parse' | '__resetForTests'>;

// A parse error, coded validator errors, and an unknown reference: the
// diagnostic paths the embed surfaces through `EmbedRenderError` and
// `parse().errors`.
const BROKEN_SOURCES: Record<string, string> = {
    'parse error': 'nowline v1\nthis is not a valid roadmap line\n',
    'bad duration and duplicate id':
        'nowline v1\n\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a duration:zz\n  item a duration:1w\n',
    'unknown after reference':
        'nowline v1\n\nroadmap r "R" start:2026-01-05\nswimlane s\n  item a duration:1w after:missing\n',
};

// Every `.nowline` under examples/ and tests/, nested ones included.
const exampleSources = ['examples', 'tests']
    .flatMap((dir) =>
        readdirSync(join(repoRoot, dir), { recursive: true, encoding: 'utf-8' })
            .filter((name) => name.endsWith('.nowline'))
            .map((name) => join(dir, name)),
    )
    .sort()
    .map((name) => [name, readFileSync(join(repoRoot, name), 'utf-8')] as const);

const LOCALES = [undefined, 'fr-CA'] as const;

async function outcome(api: EmbedApi, text: string, locale: string | undefined): Promise<string> {
    api.__resetForTests();
    let rendered: string;
    try {
        rendered = await api.render(text, { today: '2026-06-01', idPrefix: 'parity', locale });
    } catch (err) {
        rendered = `${(err as Error).name}: ${(err as Error).message}`;
    }
    const parsed = await api.parse(text);
    return `${rendered}\n--\n${JSON.stringify(parsed.errors)}`;
}

describe.skipIf(!existsSync(bundlePath))('built embed bundle matches its source', () => {
    let built: EmbedApi;

    // Importing the built bundle takes seconds on a loaded macOS runner. Done
    // inside the first test, it counted against that test's 5s timeout and
    // failed it; a hook gets its own, longer budget.
    beforeAll(async () => {
        built = (await import(pathToFileURL(bundlePath).href)) as EmbedApi;
    }, 60_000);

    afterEach(() => {
        source.__resetForTests();
        built?.__resetForTests();
    });

    it('finds the example roadmaps', () => {
        expect(exampleSources.length).toBeGreaterThan(50);
    });

    for (const locale of LOCALES) {
        for (const [name, text] of Object.entries(BROKEN_SOURCES)) {
            it(`reports the same errors for ${name} (${locale ?? 'default locale'})`, async () => {
                const expected = await outcome(source, text, locale);
                expect(expected).toContain('Error');
                expect(await outcome(built, text, locale)).toBe(expected);
            });
        }

        it(`renders every example and test fixture identically (${locale ?? 'default locale'})`, async () => {
            for (const [name, text] of exampleSources) {
                const expected = await outcome(source, text, locale);
                expect(await outcome(built, text, locale), name).toBe(expected);
            }
        }, 300_000);
    }
});
