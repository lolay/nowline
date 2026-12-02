// A swimlane id in a break's `after:` or `before:` is a schedule reference like a
// group's (specs/break.md BK7): `after:<lane>` stops the work when the lane's last
// work ends, `before:<lane>` resumes it when the lane's first work starts. Both
// engines honour it; naming the lane the item sits in is an error.

import { type ItemDeclaration, isItemDeclaration } from '@nowline/core';
import { trackNodes } from '@nowline/core/internal';
import { describe, expect, it } from 'vitest';
import { breakRefLookup, breakStatusOf } from '../src/break-inputs.js';
import {
    layoutRoadmap,
    type PositionedItem,
    type PositionedRoadmap,
    type PositionedTrackChild,
    scheduleRoadmap,
} from '../src/index.js';
import { AFTER_SWIMLANE, BEFORE_SWIMLANE, FULL_HEADER } from './break-roadmaps.js';
import { parseAndResolve, parseAndResolveFiles } from './helpers.js';

const TODAY = new Date(Date.UTC(2026, 0, 5));

function placed(children: PositionedTrackChild[], out = new Map<string, PositionedItem>()) {
    for (const child of children) {
        if (child.kind === 'item') {
            if (child.id) out.set(child.id, child);
        } else placed(child.children, out);
    }
    return out;
}

function dayOf(date: Date | undefined): number {
    if (!date) throw new Error('no date');
    return (date.getTime() - TODAY.getTime()) / 86_400_000;
}

function dayAt(model: PositionedRoadmap, x: number): number {
    const { originX, pixelsPerDay } = model.timeline;
    return Math.round(((x - originX) / pixelsPerDay) * 100) / 100;
}

// Work stretches as [start day, end day] in both engines, and the item's end.
const CASES: Array<[string, string, Array<[number, number]>, number]> = [
    [
        'after:<swimlane>',
        AFTER_SWIMLANE,
        [
            [0, 21],
            [28, 35],
        ],
        35,
    ],
    [
        'before:<swimlane>',
        BEFORE_SWIMLANE,
        [
            [0, 7],
            [14, 35],
        ],
        35,
    ],
];

describe('a swimlane id in a break is honoured in both engines', () => {
    it.each(CASES)('%s', async (_name, source, stretches, end) => {
        const { file, resolved } = await parseAndResolve(source);
        const errors = (file.$document?.diagnostics ?? []).filter((d) => d.severity === 1);
        expect(errors).toEqual([]);

        const item = [...trackNodes(resolved.content.swimlanes.values())].find(
            (n): n is ItemDeclaration => isItemDeclaration(n) && n.name === 'x',
        ) as ItemDeclaration;
        const status = breakStatusOf(item, undefined, breakRefLookup(resolved.content, undefined));
        expect(status.errored.size).toBe(0);

        const s = scheduleRoadmap(file, resolved, { today: TODAY });
        const scheduled = s.items.get('x');
        expect(scheduled?.stretches?.map((st) => [dayOf(st.start), dayOf(st.end)])).toEqual(
            stretches,
        );
        expect(dayOf(scheduled?.end)).toBe(end);

        const model = layoutRoadmap(file, resolved, { theme: 'light', today: TODAY });
        const x = placed(model.swimlanes.flatMap((l) => l.children)).get('x')!;
        // A drawn stretch is inset from its dates by a fraction of a day, so round.
        expect(
            x.stretches?.map((st) => [
                Math.round(dayAt(model, st.x)),
                Math.round(dayAt(model, st.x + st.width)),
            ]),
        ).toEqual(stretches);
        expect(dayAt(model, x.dateSpan.endX)).toBe(end);
    });

    it('inside an isolated region, resolves the region’s own lane', async () => {
        const { file, resolved } = await parseAndResolveFiles({
            'main.nowline': `nowline v1

include "./team.nowline" roadmap:isolate

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane main "Main"
  item m1 "Main work" duration:1w
`,
            'team.nowline': AFTER_SWIMLANE,
        });
        const region = resolved.content.isolatedRegions[0];
        const item = [...trackNodes(region.content.swimlanes.values())].find(
            (n): n is ItemDeclaration => isItemDeclaration(n) && n.name === 'x',
        ) as ItemDeclaration;
        const status = breakStatusOf(item, undefined, breakRefLookup(region.content, undefined));
        expect(status.errored.size).toBe(0);
        const s = scheduleRoadmap(file, resolved, { today: TODAY });
        expect(s.byNode.get(item)?.stretches).toHaveLength(2);
    });
});

describe('a break naming the lane the item sits in is an error', () => {
    const SELF = `${FULL_HEADER}
swimlane s "S"
  item x "X" duration:4w
    break after:1w before:s
`;

    it('before:<own lane> is NL.E1205 enclosing, and the break collapses', async () => {
        const { file, resolved } = await parseAndResolve(SELF);
        const errors = (file.$document?.diagnostics ?? []).filter((d) => d.severity === 1);
        expect(errors.map((d) => d.data)).toEqual([expect.objectContaining({ code: 'NL.E1205' })]);
        expect(errors[0].message).toContain('which contains "x"');
        const s = scheduleRoadmap(file, resolved, { today: TODAY });
        expect(s.items.get('x')?.stretches).toBeUndefined();
    });

    it('after:<own lane> is a circular dependency', async () => {
        const { file } = await parseAndResolve(
            `${FULL_HEADER}\nswimlane s "S"\n  item x "X" duration:4w\n    break after:s duration:1w\n`,
        );
        const messages = (file.$document?.diagnostics ?? []).map((d) => d.message);
        expect(messages.some((m) => m.startsWith('Circular dependency'))).toBe(true);
    });
});
