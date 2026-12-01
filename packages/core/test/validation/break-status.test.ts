// `breakStatus` (specs/break.md §5, §6, decision 32): the breaks layout resolves
// as collapsed, and the wave of each piece. Layout (both engines) reads it, so
// a BK6 error (a wave rule, not a per-break one) must count as errored here.

import * as path from 'node:path';
import type { AstNode } from 'langium';
import { URI } from 'langium';
import { describe, expect, it } from 'vitest';
import type { ItemDeclaration, NowlineFile } from '../../src/generated/ast.js';
import { isItemDeclaration } from '../../src/generated/ast.js';
import { breakStatus } from '../../src/language/breaks.js';
import { resolveIncludes } from '../../src/language/include-resolver.js';
import { buildWavePlan } from '../../src/language/waves-plan.js';
import { getServices } from '../helpers.js';

const HEAD = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w

wave build "Build"
wave launch "Launch"

`;

async function statusOf(body: string, id: string) {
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
    let found: ItemDeclaration | undefined;
    const walk = (n: AstNode): void => {
        if (isItemDeclaration(n) && n.name === id) found = n;
        for (const c of Object.values(n)) {
            if (Array.isArray(c)) {
                for (const x of c)
                    if (x && typeof x === 'object' && '$type' in x) walk(x as AstNode);
            }
        }
    };
    for (const lane of result.content.swimlanes.values()) walk(lane);
    const item = found as ItemDeclaration;
    const lookup = (ref: string) =>
        result.content.anchors.get(ref) ??
        result.content.milestones.get(ref) ??
        result.content.waves?.get(ref);
    const status = breakStatus(
        item,
        {
            ids: plan.index,
            names: plan.waves.map((w) => w.name as string),
            waveOf: plan.waveOf,
        },
        lookup,
    );
    return { item, status, errored: [...status.errored].map((b) => item.breaks.indexOf(b)) };
}

describe('breakStatus', () => {
    it('an item without breaks has nothing errored and one piece', async () => {
        const { status } = await statusOf('swimlane s\n  item a duration:2w wave:build', 'a');
        expect(status.errored.size).toBe(0);
        expect(status.pieces).toEqual([1]);
    });

    it('a valid break that names a later wave moves the piece wave', async () => {
        const { status, errored } = await statusOf(
            'swimlane s\n  item a duration:4w wave:build\n    break after:1w before:launch',
            'a',
        );
        expect(errored).toEqual([]);
        expect(status.pieces).toEqual([1, 2]);
    });

    it('counts a wave-rule error (after:<wave> on a waved item) as errored', async () => {
        // BK6 is decided by the wave walk, not `erroredBreaks`: without the
        // merge layout would time this break normally.
        const { status, errored } = await statusOf(
            'swimlane s\n  item a duration:4w wave:build\n    break after:launch duration:1w',
            'a',
        );
        expect(errored).toEqual([0]);
        expect(status.pieces).toEqual([1, 1]);
    });

    it('counts a shape error and a break that names an earlier wave as errored', async () => {
        const { errored } = await statusOf(
            `swimlane s
  item a duration:4w wave:launch
    break after:1w
    break after:1w before:build
    break after:1w duration:1w`,
            'a',
        );
        expect(errored).toEqual([0, 1]);
    });

    it('counts a malformed duration: as errored, and moves no wave', async () => {
        const { errored, status } = await statusOf(
            'swimlane s\n  item a duration:4w wave:build\n    break duration:wat before:launch',
            'a',
        );
        expect(errored).toEqual([0]);
        expect(status.pieces).toEqual([1, 1]);
    });

    it('counts a list-valued duration: as errored', async () => {
        const { errored } = await statusOf(
            'swimlane s\n  item a duration:4w\n    break after:1w duration:[1w, 2w]',
            'a',
        );
        expect(errored).toEqual([0]);
    });
});
