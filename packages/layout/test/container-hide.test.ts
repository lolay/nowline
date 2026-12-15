// `hide:` on containers (specs/dsl.md style table, specs/rendering.md): a
// swimlane can leave its owner and capacity badges out of its frame tab, a
// group or parallel its owner out of its header. The nearest setting wins
// whole, and a hidden capacity still drives the utilization underline.

import type { NowlineFile } from '@nowline/core';
import { describe, expect, it } from 'vitest';
import { layoutRoadmap } from '../src/layout.js';
import type { PositionedRoadmap, PositionedSwimlane } from '../src/types.js';
import { parseAndResolve } from './helpers.js';

function diagnosticsOf(file: NowlineFile): string[] {
    return (file.$document?.diagnostics ?? []).map((d) => d.message);
}

async function lay(source: string): Promise<PositionedRoadmap> {
    const { file, resolved } = await parseAndResolve(source);
    expect(diagnosticsOf(file)).toEqual([]);
    return layoutRoadmap(file, resolved, {});
}

function lane(model: PositionedRoadmap, id: string): PositionedSwimlane {
    const found = model.swimlanes.find((s) => s.id === id);
    if (!found) throw new Error(`no lane ${id}`);
    return found;
}

function blockOwner(model: PositionedRoadmap, laneId: string, id: string): string | undefined {
    const found = lane(model, laneId).children.find(
        (c) => (c.kind === 'group' || c.kind === 'parallel') && c.id === id,
    );
    if (found?.kind !== 'group' && found?.kind !== 'parallel') throw new Error(`no block ${id}`);
    return found.owner;
}

// Two items over the lane's capacity of 2, so the lane draws its underline.
const laneItems = (lane: string) =>
    `  item ${lane}-a duration:3w capacity:3\n  item ${lane}-b duration:2w capacity:1`;

const source = (config: string, body: string) => `nowline v1

config
${config}
roadmap plan start:2026-01-05 length:12w

person sam "Sam"
person kim "Kim"

${body}
`;

describe('hide: on containers', () => {
    it('shows the lane owner and capacity badges with no hide:', async () => {
        const s = lane(
            await lay(source('', `swimlane s "S" owner:sam capacity:2\n${laneItems('s')}`)),
            's',
        );
        expect(s.owner).toBe('Sam');
        expect(s.capacity?.text).toBe('2');
    });

    it('drops the lane badges, narrows the tab and keeps utilization', async () => {
        const model = await lay(
            source(
                '',
                [
                    `swimlane shown "S" owner:sam capacity:2\n${laneItems('shown')}`,
                    `swimlane quiet "S" owner:sam capacity:2 hide:[owner, capacity]\n${laneItems('quiet')}`,
                ].join('\n\n'),
            ),
        );
        const shown = lane(model, 'shown');
        const quiet = lane(model, 'quiet');
        expect(quiet.owner).toBeUndefined();
        expect(quiet.capacity).toBeNull();
        expect(quiet.tab?.rightX ?? 0).toBeLessThan(shown.tab?.rightX ?? 0);
        expect(quiet.utilization).toEqual(shown.utilization);
    });

    it('takes a lane hide: from a style, and its own line wins whole', async () => {
        const model = await lay(
            source(
                'style quiet\n  hide: [owner, capacity]\n',
                [
                    `swimlane styled "S" owner:sam capacity:2 style:quiet\n${laneItems('styled')}`,
                    `swimlane own "S" owner:sam capacity:2 style:quiet hide:owner\n${laneItems('own')}`,
                ].join('\n\n'),
            ),
        );
        expect(lane(model, 'styled').owner).toBeUndefined();
        expect(lane(model, 'styled').capacity).toBeNull();
        expect(lane(model, 'own').owner).toBeUndefined();
        expect(lane(model, 'own').capacity?.text).toBe('2');
    });

    it('hides a group or parallel owner from its default, its line, or not with hide:none', async () => {
        const model = await lay(
            source(
                'default group hide:owner\n',
                [
                    'swimlane s',
                    '  group g1 "G1" owner:kim',
                    '    item x duration:1w',
                    '  group g2 "G2" owner:kim hide:none',
                    '    item y duration:1w',
                    '  parallel p1 "P1" owner:kim hide:owner',
                    '    item u duration:1w',
                    '    item v duration:1w',
                    '  parallel p2 "P2" owner:kim',
                    '    item w duration:1w',
                    '    item z duration:1w',
                ].join('\n'),
            ),
        );
        expect(blockOwner(model, 's', 'g1')).toBeUndefined();
        expect(blockOwner(model, 's', 'g2')).toBe('Kim');
        expect(blockOwner(model, 's', 'p1')).toBeUndefined();
        expect(blockOwner(model, 's', 'p2')).toBe('Kim');
    });
});
