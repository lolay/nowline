// Per-piece wave membership (specs/break.md §4.4, §12 m2.s2): `WavePlan.pieceWaves`
// and the wave-order rules that read the wave an item starts in or ends in.

import * as path from 'node:path';
import type { AstNode } from 'langium';
import { URI } from 'langium';
import { describe, expect, it } from 'vitest';
import type { ItemDeclaration, NowlineFile } from '../../src/generated/ast.js';
import { isItemDeclaration } from '../../src/generated/ast.js';
import { resolveIncludes } from '../../src/language/include-resolver.js';
import { buildWavePlan } from '../../src/language/waves-plan.js';
import { getServices } from '../helpers.js';
import { check } from './wave-fixtures.js';

const HEAD = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w

wave foundations "Foundations"
wave build "Build"
wave launch "Launch"
wave harden "Harden"

`;

async function planOf(body: string) {
    const text = `${HEAD}${body}\n`;
    const abs = path.resolve('/root/main.nowline');
    const { shared, Nowline } = getServices();
    const doc = shared.workspace.LangiumDocumentFactory.fromString<NowlineFile>(
        text,
        URI.file(abs),
    );
    await shared.workspace.DocumentBuilder.build([doc], { validation: false });
    const result = await resolveIncludes(doc.parseResult.value, abs, {
        services: Nowline,
        readFile: async () => text,
    });
    const plan = buildWavePlan(result);
    if (!plan) throw new Error('no wave plan');
    const items = new Map<string, ItemDeclaration>();
    const walk = (n: AstNode): void => {
        if (isItemDeclaration(n) && n.name) items.set(n.name, n);
        for (const c of Object.values(n)) {
            if (Array.isArray(c)) {
                for (const x of c)
                    if (x && typeof x === 'object' && '$type' in x) walk(x as AstNode);
            }
        }
    };
    for (const lane of result.content.swimlanes.values()) walk(lane);
    const pieces = (id: string) => plan.pieceWaves(items.get(id) as AstNode);
    return { plan, pieces, item: (id: string) => items.get(id) as AstNode };
}

describe('WavePlan.pieceWaves', () => {
    it('an item without breaks has one piece, in its wave', async () => {
        const { pieces, plan, item } = await planOf('swimlane s\n  item a duration:2w wave:build');
        expect(pieces('a')).toEqual([2]);
        expect(plan.memberWave(item('a'))).toBe(2);
    });

    it('one wave-naming break gives two pieces', async () => {
        const { pieces, plan, item } = await planOf(
            [
                'swimlane s',
                '  item a duration:4w wave:foundations',
                '    break after:2w before:launch',
            ].join('\n'),
        );
        expect(pieces('a')).toEqual([1, 3]);
        expect(plan.memberWave(item('a'))).toBe(1);
        expect(plan.isMember(item('a'), 3)).toBe(true);
        expect(plan.isMember(item('a'), 2)).toBe(false);
    });

    it('two wave-naming breaks give three pieces; a break naming no wave keeps the wave', async () => {
        const { pieces } = await planOf(
            [
                'swimlane s',
                '  item a duration:6w wave:foundations',
                '    break after:1w duration:1w',
                '    break after:2w before:launch',
                '    break after:1w before:harden',
            ].join('\n'),
        );
        expect(pieces('a')).toEqual([1, 1, 3, 4]);
    });

    it('an unwaved item stays background in every piece', async () => {
        const { pieces, plan, item } = await planOf(
            ['swimlane s', '  item a duration:6w', '    break after:3w before:launch'].join('\n'),
        );
        expect(pieces('a')).toEqual([undefined, undefined]);
        expect(plan.memberWave(item('a'))).toBeUndefined();
        expect(plan.isMember(item('a'))).toBe(false);
    });

    it('an inherited wave is not moved by a break', async () => {
        const { pieces } = await planOf(
            [
                'swimlane s',
                '  group wave:foundations',
                '    item a duration:4w',
                '      break after:2w before:launch',
            ].join('\n'),
        );
        expect(pieces('a')).toEqual([1, 1]);
    });

    it('a break with an error does not move the wave', async () => {
        const { pieces } = await planOf(
            [
                'swimlane s',
                '  item a duration:6w wave:launch',
                '    break after:1w before:build', // not later: errors
                '    break after:1w', // too few: errors
                '    break after:1w before:harden', // valid
            ].join('\n'),
        );
        expect(pieces('a')).toEqual([3, 3, 3, 4]);
    });

    it('a break that fails the pair rules does not move the wave', async () => {
        const { pieces } = await planOf(
            [
                'swimlane s',
                '  item a duration:6w wave:foundations',
                '    break after:1w before:2w', // two splits
                '    break after:launch duration:1w', // after:<wave> on a waved item
            ].join('\n'),
        );
        expect(pieces('a')).toEqual([1, 1, 1]);
    });

    it('is empty for a node that is not an item', async () => {
        const { plan, item } = await planOf('swimlane s\n  item a duration:2w wave:build');
        const lane = item('a').$container as AstNode;
        expect(plan.pieceWaves(lane)).toEqual([]);
    });
});

describe('wave-order rules read the first or last piece', () => {
    const body = (...lines: string[]) => ['swimlane s', ...lines].join('\n');

    it('WV11 reads the last piece for the item`s own before: cap', async () => {
        // a ends in Launch (3) while b, its cap, is in Build (2): the cap cannot be met.
        // With the first piece only (Foundations) it would read as fine.
        const ds = await check(
            `${HEAD}${body(
                '  item a duration:4w wave:foundations before:b',
                '    break after:2w before:launch',
                '  item b duration:1w wave:build',
            )}\n`,
        );
        expect(ds.filter((d) => d.code === 'NL.W1100')).toHaveLength(1);
    });

    it('WV11 reads the first piece of a before: target', async () => {
        // b starts in Build (2), so a's cap on it from Foundations is met; the last
        // piece of b (Harden) is irrelevant to where b starts.
        const ds = await check(
            `${HEAD}${body(
                '  item a duration:1w wave:foundations before:b',
                '  item b duration:4w wave:build',
                '    break after:2w before:harden',
            )}\n`,
        );
        expect(ds.filter((d) => d.code === 'NL.W1100')).toEqual([]);
    });

    it('WV10 reads the last piece for the work that follows', async () => {
        // a ends in Build, so c, which follows it in the lane, cannot start in Foundations.
        // With the first piece only (Foundations) there would be no error.
        const ds = await check(
            `${HEAD}${body(
                '  item a duration:4w wave:foundations',
                '    break after:2w before:build',
                '  item c duration:1w wave:foundations',
            )}\n`,
        );
        expect(ds.filter((d) => d.code === 'NL.E1103')).toHaveLength(1);
    });

    it('WV10 is silent when the follower is in the last piece`s wave', async () => {
        const ds = await check(
            `${HEAD}${body(
                '  item a duration:4w wave:foundations',
                '    break after:2w before:build',
                '  item c duration:1w wave:build',
            )}\n`,
        );
        expect(ds.filter((d) => d.code === 'NL.E1103')).toEqual([]);
    });
});
