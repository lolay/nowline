// BK8 (specs/break.md §4.5, §5): a break's references are edges of its item in the
// rule 25 graph, both as `after:`-class edges (a break's `before:` is hard), so
// `findCycles` and `hasScheduleLoop` (which turns look-ahead off in layout) see them.

import { describe, expect, it } from 'vitest';
import { isSwimlaneDeclaration } from '../../src/generated/ast.js';
import {
    buildDependencyGraph,
    findCycles,
    hasScheduleLoop,
} from '../../src/language/dependency-graph.js';
import { parse } from '../helpers.js';

async function lanesOf(body: string) {
    const r = await parse(`roadmap r start:2026-01-05\n${body}\n`, { validate: false });
    return r.ast.roadmapEntries.filter(isSwimlaneDeclaration);
}

describe('hasScheduleLoop through a break', () => {
    const loops: Array<[string, string]> = [
        [
            'a self reference with after:',
            'swimlane s\n  item a duration:1w\n    break after:a duration:1w',
        ],
        [
            'a self reference with before:',
            'swimlane s\n  item a duration:1w\n    break after:1w before:a',
        ],
        [
            'after:<enclosing group>',
            'swimlane s\n  group g\n    item a duration:1w\n      break after:g duration:1w\n    item b duration:1w',
        ],
        [
            'a lane-order loop closed by a break before:',
            'swimlane s\n  item a duration:1w\n    break after:1w before:b\n  item b duration:1w',
        ],
        [
            'a lane-order loop closed by a break after:',
            'swimlane s\n  item a duration:1w\n    break after:b duration:1w\n  item b duration:1w',
        ],
    ];
    for (const [name, body] of loops) {
        it(name, async () => {
            const lanes = await lanesOf(body);
            expect(hasScheduleLoop(lanes)).toBe(true);
            expect(findCycles(buildDependencyGraph(lanes))).toHaveLength(1);
        });
    }

    it('a forward reference to a later swimlane is no loop', async () => {
        const lanes = await lanesOf(
            'swimlane s\n  item a duration:1w\n    break after:b duration:1w\n    break after:1w before:c\nswimlane t\n  item b duration:1w\n  item c duration:1w',
        );
        expect(hasScheduleLoop(lanes)).toBe(false);
        expect(findCycles(buildDependencyGraph(lanes))).toEqual([]);
    });

    it('a reference to a swimlane waits for its end, so a lane that waits on the item closes a loop', async () => {
        // x -> t closes x -> t -> x through the lane's `after:x`.
        for (const key of ['after:t duration:1w', 'after:1w before:t']) {
            const lanes = await lanesOf(
                `swimlane s\n  item x duration:4w\n    break ${key}\nswimlane t after:x\n  item z duration:1w`,
            );
            expect(hasScheduleLoop(lanes)).toBe(true);
            expect(findCycles(buildDependencyGraph(lanes))).not.toEqual([]);
        }
    });

    it('a reference to an independent swimlane is no loop', async () => {
        for (const key of ['after:t duration:1w', 'after:1w before:t']) {
            const lanes = await lanesOf(
                `swimlane s\n  item x duration:4w\n    break ${key}\nswimlane t\n  item z duration:1w`,
            );
            expect(hasScheduleLoop(lanes)).toBe(false);
            expect(findCycles(buildDependencyGraph(lanes))).toEqual([]);
        }
    });

    it('before:<enclosing> is not a loop (BK7 reports it)', async () => {
        const lanes = await lanesOf(
            'swimlane s\n  group g\n    item a duration:1w\n      break after:1w before:g\n    item b duration:1w',
        );
        expect(hasScheduleLoop(lanes)).toBe(false);
    });

    it('an item before: that closes a loop through lane order stays soft; a break before: does not', async () => {
        const soft = await lanesOf(
            'swimlane s\n  item a duration:1w before:b\n  item b duration:1w',
        );
        expect(hasScheduleLoop(soft)).toBe(false);
        const hard = await lanesOf(
            'swimlane s\n  item a duration:1w\n    break after:1w before:b\n  item b duration:1w',
        );
        expect(hasScheduleLoop(hard)).toBe(true);
    });

    it('offsets and dates are no references', async () => {
        const lanes = await lanesOf(
            'swimlane s\n  item a duration:4w\n    break after:2w duration:1w\n    break after:25% before:2026-03-02\n  item b duration:1w',
        );
        const graph = buildDependencyGraph(lanes);
        expect(graph.nodes.every((n) => !('id' in n))).toBe(true);
        expect(hasScheduleLoop(lanes)).toBe(false);
    });
});
