import { describe, expect, it } from 'vitest';
import type { NowlineFile } from '../../src/generated/ast.js';
import type { IncludeMode } from '../../src/language/include-resolver.js';
import {
    forEachIncludedFile,
    type IncludeEdgeFilter,
    type WaveIncludeEdge,
} from '../../src/language/include-waves.js';
import { parse } from '../helpers.js';

// forEachIncludedFile reads only an edge's parentAbs, childAbs, mode,
// participates and childFile; the rest of a WaveIncludeEdge is cast.
let good: NowlineFile;
let broken: NowlineFile;

async function files(): Promise<void> {
    good ??= (await parse('nowline v1\n', { validate: false })).ast;
    broken ??= (await parse('nowline v1\n@@@ ???\n', { validate: false })).ast;
}

type EdgeSpec = [
    parent: string,
    child: string,
    opts?: { mode?: IncludeMode; participates?: boolean; unparsed?: boolean },
];

function graph(specs: EdgeSpec[]): Map<string, WaveIncludeEdge[]> {
    const edges = new Map<string, WaveIncludeEdge[]>();
    for (const [parentAbs, childAbs, opts = {}] of specs) {
        const edge = {
            parentAbs,
            childAbs,
            mode: opts.mode ?? 'merge',
            participates: opts.participates ?? true,
            childFile: opts.unparsed ? broken : good,
        } as unknown as WaveIncludeEdge;
        edges.set(parentAbs, [...(edges.get(parentAbs) ?? []), edge]);
    }
    return edges;
}

function walkOrder(
    edges: Map<string, WaveIncludeEdge[]>,
    edgeFilter: IncludeEdgeFilter,
    skipUnparsed = false,
): string[] {
    const order: string[] = [];
    forEachIncludedFile('/root', edges, { edgeFilter, skipUnparsed }, (edge) => {
        order.push(edge.childAbs);
    });
    return order;
}

describe('forEachIncludedFile', () => {
    it('visits each file once, depth first in include order, never the root', async () => {
        await files();
        const edges = graph([
            ['/root', '/a'],
            ['/root', '/b'],
            ['/a', '/c'],
            ['/b', '/c'],
        ]);
        expect(walkOrder(edges, 'any')).toEqual(['/a', '/c', '/b']);
    });

    it('ends a cycle where it comes back, including back to the root', async () => {
        await files();
        const edges = graph([
            ['/root', '/a'],
            ['/a', '/b'],
            ['/b', '/a'],
            ['/b', '/root'],
        ]);
        expect(walkOrder(edges, 'any')).toEqual(['/a', '/b']);
    });

    it('returns nothing for a root with no edges', async () => {
        await files();
        expect(walkOrder(graph([]), 'any')).toEqual([]);
    });

    describe('edge filters', () => {
        const specs: EdgeSpec[] = [
            ['/root', '/merged'],
            ['/root', '/ignored', { mode: 'ignore' }],
            ['/root', '/quiet', { participates: false }],
            ['/ignored', '/below-ignored'],
            ['/merged', '/shared'],
            ['/ignored', '/shared'],
        ];

        it("'any' follows every edge", async () => {
            await files();
            expect(walkOrder(graph(specs), 'any')).toEqual([
                '/merged',
                '/shared',
                '/ignored',
                '/below-ignored',
                '/quiet',
            ]);
        });

        it("'rendered' drops roadmap:ignore edges and what only they reach", async () => {
            await files();
            expect(walkOrder(graph(specs), 'rendered')).toEqual(['/merged', '/shared', '/quiet']);
        });

        it("'participating' also drops edges whose child does not participate", async () => {
            await files();
            expect(walkOrder(graph(specs), 'participating')).toEqual(['/merged', '/shared']);
        });

        it("'ignored-last' walks ignore edges after every other edge", async () => {
            await files();
            const edges = graph([
                ['/root', '/ignored', { mode: 'ignore' }],
                ['/root', '/merged'],
                ['/ignored', '/below-ignored'],
                ['/ignored', '/shared'],
                ['/merged', '/shared'],
            ]);
            // /shared renders through /merged, so /ignored does not claim it.
            expect(walkOrder(edges, 'ignored-last')).toEqual([
                '/merged',
                '/shared',
                '/ignored',
                '/below-ignored',
            ]);
        });

        it("'ignored-last' takes the first ignored edge to reach a file that only ignores reach", async () => {
            await files();
            const edges = graph([
                ['/root', '/i1', { mode: 'ignore' }],
                ['/root', '/i2', { mode: 'ignore' }],
                ['/i1', '/only-ignored'],
                ['/i2', '/only-ignored'],
            ]);
            const parents: string[] = [];
            forEachIncludedFile('/root', edges, { edgeFilter: 'ignored-last' }, (edge) => {
                if (edge.childAbs === '/only-ignored') parents.push(edge.parentAbs);
            });
            expect(parents).toEqual(['/i1']);
        });

        it("'ignored-last' stops deferring below an ignored file", async () => {
            await files();
            const edges = graph([
                ['/root', '/i1', { mode: 'ignore' }],
                ['/i1', '/i2', { mode: 'ignore' }],
                ['/i2', '/leaf'],
                ['/root', '/merged'],
            ]);
            expect(walkOrder(edges, 'ignored-last')).toEqual(['/merged', '/i1', '/i2', '/leaf']);
        });
    });

    describe('skipUnparsed', () => {
        const specs: EdgeSpec[] = [
            ['/root', '/bad', { unparsed: true }],
            ['/bad', '/below-bad'],
            ['/root', '/ok'],
        ];

        it('visits an unparsed child by default', async () => {
            await files();
            expect(walkOrder(graph(specs), 'any')).toEqual(['/bad', '/below-bad', '/ok']);
        });

        it('skips the visit to an unparsed child but still walks below it', async () => {
            await files();
            expect(walkOrder(graph(specs), 'any', true)).toEqual(['/below-bad', '/ok']);
        });
    });

    describe('state', () => {
        it('hands each child what its parent returned, and the root state at the top', async () => {
            await files();
            const edges = graph([
                ['/root', '/a'],
                ['/a', '/b'],
                ['/root', '/c'],
            ]);
            const seen: Array<[string, string]> = [];
            forEachIncludedFile(
                '/root',
                edges,
                { edgeFilter: 'any', rootState: 'root' },
                (edge, inherited) => {
                    seen.push([edge.childAbs, inherited]);
                    return `${inherited}>${edge.childAbs}`;
                },
            );
            expect(seen).toEqual([
                ['/a', 'root'],
                ['/b', 'root>/a'],
                ['/c', 'root'],
            ]);
        });

        it('passes the parent state on when visit returns nothing, and below a skipped file', async () => {
            await files();
            const edges = graph([
                ['/root', '/bad', { unparsed: true }],
                ['/bad', '/below-bad'],
            ]);
            const seen: Array<[string, string]> = [];
            forEachIncludedFile(
                '/root',
                edges,
                { edgeFilter: 'any', skipUnparsed: true, rootState: 'root' },
                (edge, inherited) => {
                    seen.push([edge.childAbs, inherited]);
                },
            );
            expect(seen).toEqual([['/below-bad', 'root']]);
        });
    });
});
