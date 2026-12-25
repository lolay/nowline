// A track that joins a parallel's row is added in place where it can be,
// instead of placing every row again (`appendToRow` in parallel-node.ts).
// The conditions for that are subtle, so lay out seeded roadmaps both ways
// and require the same model.

import { afterEach, describe, expect, it } from 'vitest';
import { layoutRoadmap } from '../src/layout.js';
import { setRowAppendInPlace } from '../src/nodes/parallel-node.js';
import { mulberry32 } from './generated-roadmaps.js';
import { parseAndResolve } from './helpers.js';

const ROADMAPS = 150;
const TODAY = new Date(Date.UTC(2026, 1, 9));

afterEach(() => setRowAppendInPlace(true));

/**
 * Nested parallels and groups, titled and unnamed, with `after:` edges to
 * earlier and later work, uneven bar heights, breaks and slack arrows: what
 * makes tracks share rows, or fail to.
 */
function generate(seed: number): string {
    const rand = mulberry32(seed);
    const int = (lo: number, hi: number): number => lo + Math.floor(rand() * (hi - lo + 1));
    const chance = (p: number): boolean => rand() < p;
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];

    const back = pick([0.2, 0.5, 0.8]);
    const forward = pick([0, 0, 0.1]);
    const groups = pick([0.1, 0.25]);
    const parallels = pick([0.1, 0.3]);
    const durations = pick([
        ['1d', '2d', '3d'],
        ['1d', '1w', '2w'],
    ]);
    const total = int(8, 40);
    const items: string[] = [];
    const lines: string[] = [];
    let blocks = 0;

    const afterRefs = (): string => {
        const refs = new Set<string>();
        if (items.length > 0 && chance(back)) {
            refs.add(chance(0.6) ? items[items.length - 1] : pick(items));
        }
        if (items.length < total && chance(forward)) refs.add(`i${int(items.length + 1, total)}`);
        return refs.size > 0 ? ` after:[${[...refs].join(', ')}]` : '';
    };
    const item = (indent: string): void => {
        const id = `i${items.length}`;
        const title = chance(0.1) ? ` "Two\\nlines"` : chance(0.1) ? ` "A title that spills"` : '';
        lines.push(`${indent}item ${id}${title} duration:${pick(durations)}${afterRefs()}`);
        if (chance(0.04)) lines.push(`${indent}  break after:1d duration:1w`);
        items.push(id);
    };
    const header = (word: string): string => {
        const id = chance(0.3) ? ` ${word[0]}${blocks}` : '';
        const title = chance(0.5) ? ` "Block ${blocks}"` : '';
        blocks++;
        return `${word}${id}${title}`;
    };
    const child = (indent: string, depth: number): void => {
        if (depth < 3 && chance(groups)) {
            lines.push(`${indent}${header('group')}`);
            const count = int(1, 3);
            for (let i = 0; i < count; i++) child(`${indent}  `, depth + 1);
        } else if (depth < 3 && chance(parallels)) {
            lines.push(`${indent}${header('parallel')}`);
            const count = int(2, depth === 0 ? 10 : 4);
            for (let i = 0; i < count; i++) child(`${indent}  `, depth + 1);
        } else {
            item(indent);
        }
    };

    lines.push('swimlane one', `  ${header('parallel')}`);
    while (items.length < total) {
        if (chance(0.05)) lines.push('swimlane more', `  ${header('parallel')}`);
        child('    ', 1);
    }
    const milestones = Array.from({ length: int(0, 3) }, (_, m) => {
        const refs = new Set(Array.from({ length: int(1, 3) }, () => pick(items)));
        return `milestone m${m} "M${m}" after:[${[...refs].join(', ')}]`;
    });
    // Two `swimlane more` lanes would share an id.
    let lane = 0;
    const body = lines.map((l) => (l === 'swimlane more' ? `swimlane more${lane++}` : l));
    return [
        'nowline v1',
        '',
        `roadmap r "Rows ${seed}" start:2026-01-05 scale:1w`,
        '',
        ...milestones,
        ...body,
        '',
    ].join('\n');
}

const plain = (_key: string, value: unknown): unknown =>
    value instanceof Map || value instanceof Set ? [...value] : value;

describe('adding a track to a row in place', () => {
    it(`lays out ${ROADMAPS} roadmaps as placing every row again does`, async () => {
        const writes = { inPlace: 0, again: 0 };
        const original = Map.prototype.set;
        for (let seed = 1; seed <= ROADMAPS; seed++) {
            const source = generate(seed);
            const { file, resolved } = await parseAndResolve(source);
            const lay = (inPlace: boolean): string => {
                setRowAppendInPlace(inPlace);
                const key = inPlace ? 'inPlace' : 'again';
                Map.prototype.set = function (this: Map<unknown, unknown>, k, v) {
                    writes[key]++;
                    return original.call(this, k, v);
                };
                try {
                    const laid = layoutRoadmap(file, resolved, { theme: 'light', today: TODAY });
                    return JSON.stringify(laid, plain);
                } finally {
                    Map.prototype.set = original;
                }
            };
            expect(lay(true), source).toBe(lay(false));
        }
        // The roadmaps do take the in-place path: it places less.
        expect(writes.inPlace).toBeLessThan(writes.again * 0.9);
    }, 60_000);
});
