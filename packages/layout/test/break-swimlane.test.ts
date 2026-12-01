// A swimlane id in a break's `after:` or `before:` is NL.E1205 `swimlane`
// (specs/break.md BK7, decision 51). Nothing schedules against a lane, so the
// break is errored on the layout path and collapses in both engines, and the
// lane's own `after:` is no circular dependency through it.

import { type ItemDeclaration, isItemDeclaration } from '@nowline/core';
import { trackNodes } from '@nowline/core/internal';
import { describe, expect, it } from 'vitest';
import { breakRefLookup, breakStatusOf } from '../src/break-inputs.js';
import {
    layoutRoadmap,
    type PositionedItem,
    type PositionedTrackChild,
    scheduleRoadmap,
} from '../src/index.js';
import { AFTER_SWIMLANE, BEFORE_SWIMLANE } from './break-roadmaps.js';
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

const CASES: Array<[string, string]> = [
    ['after:<swimlane>', AFTER_SWIMLANE],
    ['before:<swimlane>', BEFORE_SWIMLANE],
];

describe('a swimlane id in a break collapses it in both engines', () => {
    it.each(CASES)('%s: errored, collapsed in C and A, one plain bar', async (_name, source) => {
        const { file, resolved } = await parseAndResolve(source);
        const errors = (file.$document?.diagnostics ?? []).filter((d) => d.severity === 1);
        expect(errors.map((d) => d.data)).toEqual([expect.objectContaining({ code: 'NL.E1205' })]);
        expect(errors[0].message).toContain('refers to swimlane "t"');

        const item = [...trackNodes(resolved.content.swimlanes.values())].find(
            (n): n is ItemDeclaration => isItemDeclaration(n) && n.name === 'x',
        ) as ItemDeclaration;
        const status = breakStatusOf(item, undefined, breakRefLookup(resolved.content, undefined));
        expect(status.errored.size).toBe(1);

        const s = scheduleRoadmap(file, resolved, { today: TODAY });
        expect(s.items.get('x')?.stretches).toBeUndefined();
        expect(s.items.get('x')?.breakWindows).toBeUndefined();
        expect(s.items.get('x')?.days).toBe(28);

        const model = await layoutRoadmap(file, resolved, { theme: 'light', today: TODAY });
        const x = placed(model.swimlanes.flatMap((l) => l.children)).get('x')!;
        expect(x.stretches).toBeUndefined();
    });

    it('the lane after:x is not reported as a loop', async () => {
        const { file } = await parseAndResolve(AFTER_SWIMLANE);
        const messages = (file.$document?.diagnostics ?? []).map((d) => d.message);
        expect(messages.some((m) => m.startsWith('Circular dependency'))).toBe(false);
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
        expect(status.errored.size).toBe(1);
        const s = scheduleRoadmap(file, resolved, { today: TODAY });
        expect(s.byNode.get(item)?.stretches).toBeUndefined();
    });
});
