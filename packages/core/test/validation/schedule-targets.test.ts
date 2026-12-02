// Schedule targets (r3.f3, r3.f4): the ids `after:` and `before:` can name
// and have the schedule read. A declared person, team, label, size, status,
// footnote or the roadmap is not one: NL.W0709 on an entity's reference,
// NL.E1205 `not-schedulable` on a break's.

import { describe, expect, it } from 'vitest';
import { declarations } from '../../src/language/ast-walk.js';
import { isScheduleTarget } from '../../src/language/schedule-target.js';
import { parse } from '../helpers.js';
import { check } from './wave-fixtures.js';

const HEAD = [
    'nowline v1',
    '',
    'roadmap r "R" start:2026-01-05 scale:1w',
    '',
    'person sam "Sam"',
    'team ops "Ops"',
    'label sec "Security"',
    'size big effort:1w',
    'status wip "WIP"',
    'anchor go date:2026-02-02',
    'footnote note "Note" on:go',
    '',
].join('\n');

const NON_TARGETS: Array<[string, string]> = [
    ['sam', 'person'],
    ['ops', 'team'],
    ['sec', 'label'],
    ['big', 'size'],
    ['wip', 'status'],
    ['note', 'footnote'],
    ['r', 'roadmap'],
];

describe('isScheduleTarget', () => {
    it('is true for item, group, parallel, swimlane, milestone, anchor and wave only', async () => {
        const { ast } = await parse(
            [
                'nowline v1',
                'roadmap r "R" start:2026-01-05',
                'person sam "Sam"',
                'anchor go date:2026-02-02',
                'wave w1',
                'milestone ms "MS" date:2026-03-02',
                'swimlane s',
                '  group g',
                '    item a duration:1w',
                '  parallel p',
                '    item b duration:1w',
                '',
            ].join('\n'),
        );
        const types = new Map<string, boolean>();
        for (const node of declarations(ast, { roadmap: true })) {
            types.set(node.$type, isScheduleTarget(node));
        }
        expect([...types]).toEqual([
            ['RoadmapDeclaration', false],
            ['PersonDeclaration', false],
            ['AnchorDeclaration', true],
            ['WaveDeclaration', true],
            ['MilestoneDeclaration', true],
            ['SwimlaneDeclaration', true],
            ['GroupBlock', true],
            ['ItemDeclaration', true],
            ['ParallelBlock', true],
        ]);
        expect(isScheduleTarget(undefined)).toBe(false);
    });
});

describe('NL.W0709: after:/before: naming an id nothing schedules against (r3.f4)', () => {
    it.each(NON_TARGETS)('after:%s (%s) on an item warns', async (id, type) => {
        const ds = await check(
            `${HEAD}swimlane s\n  item a duration:1w\n  item b duration:1w after:${id}\n`,
        );
        const found = ds.filter((d) => d.code === 'NL.W0709');
        expect(found.map((d) => d.line)).toEqual([14]);
        expect(found[0].message).toBe(
            `after:${id} on item "b" names ${type} "${id}", which nothing schedules against, so the after: has no effect and the exports leave it out. Name an item, group, parallel, swimlane, milestone, anchor or wave, or a date.`,
        );
    });

    it('covers before: and every entity that takes a reference', async () => {
        const ds = await check(
            `${HEAD}swimlane s after:sam\n  group g before:ops\n    item a duration:1w\n  parallel p after:sec\n    item c duration:1w\nmilestone ms "MS" after:wip\n`,
        );
        expect(ds.filter((d) => d.code === 'NL.W0709').map((d) => d.line)).toEqual([
            12, 13, 15, 17,
        ]);
    });

    it('stays silent for schedule targets, dates, lists of targets and unresolved ids', async () => {
        const ds = await check(
            `${HEAD}wave w1\nswimlane s\n  item a duration:1w wave:w1\n  item b duration:1w after:[a, go, 2026-03-02]\n  item c duration:1w after:s before:w1\n  item d duration:1w after:nope\n`,
        );
        expect(ds.filter((d) => d.code === 'NL.W0709')).toEqual([]);
    });

    it('is a warning: the file still validates with no error', async () => {
        const ds = await check(`${HEAD}swimlane s\n  item b duration:1w after:sam\n`);
        expect(ds.filter((d) => d.severity === 'error')).toEqual([]);
    });
});

describe('NL.E1205 not-schedulable: a break naming a non-target (r3.f3)', () => {
    it.each(NON_TARGETS)('break after:%s (%s) is an error', async (id, type) => {
        const ds = await check(
            `${HEAD}swimlane s\n  item a duration:4w\n    break after:${id} duration:1w\n`,
        );
        const found = ds.filter((d) => d.code === 'NL.E1205');
        expect(found).toHaveLength(1);
        expect(found[0].message).toBe(
            `after:${id} on a break of "a" names ${type} "${id}", which nothing schedules against, so the break cannot read when it happens. Use an item, group, parallel, swimlane, milestone, anchor or wave, or a date.`,
        );
    });

    it('before: reports too; a list element is a warning, pointed at', async () => {
        const ds = await check(
            `${HEAD}swimlane s\n  item a duration:4w\n    break after:1w before:sam\n  item b duration:4w\n    break after:[go, ops] duration:1w\n`,
        );
        // A sole non-target term is the error; one among others is dropped with NL.W0711.
        expect(ds.filter((d) => d.code === 'NL.E1205').map((d) => d.line)).toEqual([14]);
        expect(ds.filter((d) => d.code === 'NL.W0711').map((d) => d.line)).toEqual([16]);
    });

    it('a swimlane, anchor and item stay valid', async () => {
        const ds = await check(
            `${HEAD}swimlane t\n  item z duration:1w\nswimlane s\n  item a duration:4w\n    break after:t duration:1w\n  item b duration:4w\n    break after:go duration:1w\n`,
        );
        expect(ds.filter((d) => d.code === 'NL.E1205')).toEqual([]);
    });
});

describe('an id declared as both a non-target and a target', () => {
    it('draws no NL.W0709: the schedule target wins', async () => {
        const ds = await check(
            `${HEAD}swimlane s\n  item sam duration:1w\n  item b duration:1w after:sam\n`,
        );
        expect(ds.filter((d) => d.code === 'NL.W0709')).toEqual([]);
    });
});
