// Layout's work, counted rather than timed. A wall-clock budget measures the
// machine as much as the code: on a CI runner that is running other suites
// side by side, every sample of a 12 ms layout can take over 100 ms. The
// number of text measurements a layout makes depends only on its input, so
// this gate gives the same answer on every machine and under any load, and
// work that layout repeats (a second pass, a measurement inside a loop that
// should sit outside it) raises the count in proportion. The wall-clock check
// (`make perf`, packages/integration-tests/test/perf.test.ts) still covers a
// slowdown that makes no extra calls.
//
// Calls between the other layout modules and `text-measure.js` are counted;
// calls inside `text-measure.js` itself (wrapText's default measure) are not,
// the same on every run.

import { readFile } from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

const counter = vi.hoisted(() => ({ calls: 0 }));

vi.mock('../src/text-measure.js', async (importOriginal) => {
    const original = await importOriginal<typeof import('../src/text-measure.js')>();
    const counted =
        <Args extends unknown[], Result>(fn: (...args: Args) => Result) =>
        (...args: Args): Result => {
            counter.calls++;
            return fn(...args);
        };
    return {
        ...original,
        estimateTextWidth: counted(original.estimateTextWidth),
        ellipsizeToWidth: counted(original.ellipsizeToWidth),
        wrapText: counted(original.wrapText),
    };
});

const { layoutRoadmap } = await import('../src/layout.js');
const { parseAndResolve } = await import('./helpers.js');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LONG = path.resolve(HERE, '../../../examples/long.nowline');

// Today's count for examples/long.nowline is 4,849; the ceiling leaves 20% for
// layout to grow. A change that legitimately adds measurements raises this
// constant in the same PR, as a deliberate decision, like a snapshot bump.
const MAX_TEXT_MEASURES = 5_819;

// Pinned so the count doesn't move with the calendar: whether the today line
// falls in the roadmap's window changes what layout measures.
const TODAY = new Date(Date.UTC(2026, 0, 5));

async function measuresForOneLayout(): Promise<number> {
    const source = await readFile(LONG, 'utf8');
    const { file, resolved } = await parseAndResolve(source, LONG, (p) => readFile(p, 'utf8'));
    counter.calls = 0;
    layoutRoadmap(file, resolved, { theme: 'light', today: TODAY });
    return counter.calls;
}

describe('layout work', () => {
    it('lays out examples/long.nowline within its text-measurement budget', async () => {
        const first = await measuresForOneLayout();
        expect(first, 'the count wrapper saw no calls; the mock is not wired').toBeGreaterThan(0);
        expect(
            first,
            `layout made ${first} text measurements, over the ceiling of ${MAX_TEXT_MEASURES}`,
        ).toBeLessThanOrEqual(MAX_TEXT_MEASURES);

        // A second layout of the same input does the same work: no hidden cache
        // that would let the gate measure a cheaper run than users get.
        expect(await measuresForOneLayout()).toBe(first);
    });
});
