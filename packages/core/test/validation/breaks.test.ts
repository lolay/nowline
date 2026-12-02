// Break validation rules (specs/break.md §5): BK2 to BK7 with their exact messages,
// the cascade rules, BK8 (a break's references are edges of its item, so a loop
// through one is the circular-dependency error), the inline-date and reference
// rules that apply to a break, and every valid pair of §3.4.

import { describe, expect, it } from 'vitest';
import { check, type Diag } from './wave-fixtures.js';

const HEAD = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w

wave foundations "Foundations"
wave build "Build"
wave launch "Launch"

anchor legal date:2026-02-23
milestone ship "Ship" date:2026-04-01
milestone floaty "Floaty" after:legal

`;
// HEAD is 12 lines; the first line of a body is line 13.
const FIRST = 13;

function codes(ds: Diag[]): string[] {
    return ds.map((d) => d.code ?? 'uncoded');
}

// Diagnostics of a body of swimlane lines, as `code@line`.
async function run(...lines: string[]): Promise<Diag[]> {
    return check(`${HEAD}${lines.join('\n')}\n`);
}

const at = (ds: Diag[]): string[] => ds.map((d) => `${d.code ?? 'uncoded'}@${d.line}`);

const CIRCULAR = /^Circular dependency detected/;

describe('BK2 NL.E1200: exactly two of after:, before:, duration:', () => {
    it('too-few with no key', async () => {
        const ds = await run('swimlane s', '  item a duration:4w', '    break');
        expect(at(ds)).toEqual([`NL.E1200@${FIRST + 2}`]);
        expect(ds[0].message).toBe(
            'A break needs exactly two of after:, before: and duration: to fix its window; this one has 0. Add two of after:, before: or duration:.',
        );
    });

    it('too-few with one key names the keys it lacks', async () => {
        const ds = await run('swimlane s', '  item a duration:4w', '    break after:2w');
        expect(at(ds)).toEqual([`NL.E1200@${FIRST + 2}`]);
        expect(ds[0].message).toBe(
            'A break needs exactly two of after:, before: and duration: to fix its window; this one has 1. Add one of before: or duration:.',
        );
    });

    it('too-many with all three', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:1w duration:1w before:2w',
        );
        expect(at(ds)).toEqual([`NL.E1200@${FIRST + 2}`]);
        expect(ds[0].message).toBe(
            'A break takes exactly two of after:, before: and duration:; this one has all three. Remove one: two already fix the window.',
        );
    });

    it('repeated key is reported once, not as a count', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:1w after:2w duration:1w',
        );
        expect(at(ds)).toEqual([`NL.E1200@${FIRST + 2}`]);
        expect(ds[0].message).toBe(
            'A break takes each of after:, before: and duration: at most once; this one repeats after:. Remove the extra after:.',
        );
    });
});

describe('BK3 NL.E1201: no other key', () => {
    it('size', async () => {
        const ds = await run('swimlane s', '  item a duration:4w', '    break size:2w duration:1w');
        // `size:` is ignored (NL.E1201, a warning), which leaves one pause key: "too few"
        // reports beside it. The value `2w` is not an id (no NL.E0401).
        expect(at(ds)).toEqual([`NL.E1200@${FIRST + 2}`, `NL.E1201@${FIRST + 2}`]);
        expect(ds.find((d) => d.code === 'NL.E1201')?.severity).toBe('warning');
        expect(ds.find((d) => d.code === 'NL.E1201')?.message).toBe(
            '"size:" is not allowed on a break: a pause has no effort. Keep the work on the item and give the pause a length with duration:.',
        );
    });

    it('wave', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break wave:build after:1w duration:1w',
        );
        expect(at(ds)).toEqual([`NL.E1201@${FIRST + 2}`]);
        expect(ds[0].message).toBe(
            '"wave:" is not allowed on a break. To resume in a later wave, use before:<wave>: the pause ends when that wave opens.',
        );
    });

    it('other keys, with no NL.W0700 and no value check on them', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break status:done owner:sam labels:[x] remaining:30% capacity:2 link:nope after:1w duration:1w',
        );
        expect(codes(ds)).toEqual(Array(6).fill('NL.E1201'));
        expect(ds.map((d) => d.message)).toEqual(
            ['status', 'owner', 'labels', 'remaining', 'capacity', 'link'].map(
                (k) =>
                    `"${k}:" is not allowed on a break; only after:, before: and duration: describe a pause.`,
            ),
        );
    });

    it('an unknown key is E1201 and nothing else', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break bogus:1 after:1w duration:1w',
        );
        expect(at(ds)).toEqual([`NL.E1201@${FIRST + 2}`]);
    });

    it('a disallowed key is ignored, so it does not make up the pair: "too few" beside it', async () => {
        const ds = await run('swimlane s', '  item a duration:4w', '    break size:2w after:1w');
        expect(codes(ds)).toEqual(['NL.E1200', 'NL.E1201']);
    });

    it('a disallowed key does not hide "too many"', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break size:2w after:1w before:legal duration:1w',
        );
        expect(codes(ds)).toEqual(['NL.E1200', 'NL.E1201']);
    });
});

describe('BK4 NL.E1202: invalid pairs', () => {
    it('two-splits: two offsets', async () => {
        const ds = await run('swimlane s', '  item a duration:4w', '    break after:1w before:2w');
        expect(at(ds)).toEqual([`NL.E1202@${FIRST + 2}`]);
        expect(ds[0].message).toBe(
            "after:1w and before:2w are both offsets into the item's work, so they name two split points. Give one a date, an anchor, a milestone or a wave, or use duration:.",
        );
    });

    it('two-splits with percents', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:25% before:20%',
        );
        expect(codes(ds)).toEqual(['NL.E1202']);
    });

    it('two-stops: before:<offset> with after:<ref>', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break before:1w after:legal',
        );
        expect(at(ds)).toEqual([`NL.E1202@${FIRST + 2}`]);
        expect(ds[0].message).toBe(
            'before:1w and after:legal both say when the pause starts. Pair before:<offset> with duration:, or after:<reference> with before:<reference>.',
        );
    });

    it('two-stops: a list is a reference', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break before:1w after:[legal, ship]',
        );
        expect(codes(ds)).toEqual(['NL.E1202']);
        expect(ds[0].message).toContain('after:[legal, ship]');
    });
});

describe('BK5 NL.E1203: value limits', () => {
    it('zero duration', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:1w duration:0w',
        );
        expect(at(ds)).toEqual([`NL.E1203@${FIRST + 2}`]);
        expect(ds[0].message).toBe(
            '0w is not a valid break duration: a pause or offset must be longer than zero.',
        );
    });

    it('zero offset, either key', async () => {
        const a = await run('swimlane s', '  item a duration:4w', '    break after:0d duration:1w');
        expect(a.map((d) => d.message)).toEqual([
            '0d is not a valid break after: a pause or offset must be longer than zero.',
        ]);
        const b = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break before:0w duration:1w',
        );
        expect(b.map((d) => d.message)).toEqual([
            '0w is not a valid break before: a pause or offset must be longer than zero.',
        ]);
    });

    it('percent out of range', async () => {
        const over = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:150% duration:1w',
        );
        expect(at(over)).toEqual([`NL.E1203@${FIRST + 2}`]);
        expect(over[0].message).toBe(
            '150% is not a valid break after: a percent must be above 0% and at most 100%.',
        );
        const zero = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break before:0% duration:1w',
        );
        expect(zero.map((d) => d.message)).toEqual([
            '0% is not a valid break before: a percent must be above 0% and at most 100%.',
        ]);
    });

    it('100% is the largest allowed percent', async () => {
        expect(
            await run('swimlane s', '  item a duration:4w', '    break after:100% duration:1w'),
        ).toEqual([]);
    });

    it('an offset inside a list, at its element, with no NL.E0302 for it', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:[2w, legal] duration:1w',
        );
        expect(at(ds)).toEqual([`NL.E1203@${FIRST + 2}`]);
        expect(ds[0].message).toBe(
            '2w is not a valid break after: an offset cannot be one element of a list.',
        );
        expect(ds[0]).toMatchObject({ severity: 'error' });
    });

    it('a list with an offset skips the pair rules', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break before:1w after:[2w, legal]',
        );
        expect(codes(ds)).toEqual(['NL.E1203']);
    });

    it('a list-valued duration is one error on the list, and nothing else', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:1w duration:[1w, 2w]',
        );
        expect(at(ds)).toEqual([`NL.E1203@${FIRST + 2}`]);
        expect(ds[0].message).toBe(
            '[1w, 2w] is not a valid break duration: a duration is a single value, not a list.',
        );
        expect(ds[0]).toMatchObject({ severity: 'error' });
    });

    it('a list-valued duration skips the pair and wave rules', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w wave:launch',
            '    break duration:[1w] before:build',
        );
        expect(at(ds)).toEqual([`NL.E1203@${FIRST + 2}`]);
        expect(ds[0].message).toBe(
            '[1w] is not a valid break duration: a duration is a single value, not a list.',
        );
    });

    it('a malformed duration before a wave adds no wave error to NL.E0400', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w wave:launch',
            '    break duration:wat before:build',
        );
        expect(codes(ds)).toEqual(['NL.E0400']);
    });

    it('a malformed duration keeps the duration-pattern error alone', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:1w duration:50%',
        );
        expect(codes(ds)).toEqual(['NL.E0400']);
    });
});

describe('BK6 NL.E1204: wave order', () => {
    it('not-later: a named wave that is not after the current one', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w wave:launch',
            '    break after:2w before:build',
        );
        expect(at(ds)).toEqual([`NL.E1204@${FIRST + 2}`]);
        expect(ds[0].message).toBe(
            'Break on "a" names wave "build", but the work before it is in wave "launch". Name a later wave, or remove the wave from before:.',
        );
    });

    it('not-later: the same wave is not later', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w wave:build',
            '    break after:2w before:build',
        );
        expect(codes(ds)).toEqual(['NL.E1204']);
    });

    it('not-later: the current wave moves with each valid break', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:6w wave:foundations',
            '    break after:2w before:launch',
            '    break after:2w before:build',
        );
        expect(at(ds)).toEqual([`NL.E1204@${FIRST + 3}`]);
        expect(ds[0].message).toContain('the work before it is in wave "launch"');
    });

    it('a break that errs does not advance the current wave', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:6w wave:build',
            '    break after:1w before:foundations',
            '    break after:1w before:launch',
        );
        expect(at(ds)).toEqual([`NL.E1204@${FIRST + 2}`]);
    });

    it('a break errored under BK2 to BK5 does not advance the current wave', async () => {
        // The first break's `after:0w` is NL.E1203; layout treats it as errored, so
        // the second break still starts from `foundations`, and `build` is later.
        const ds = await run(
            'swimlane s',
            '  item a duration:6w wave:foundations',
            '    break after:0w before:launch',
            '    break after:1w before:build',
        );
        expect(at(ds)).toEqual([`NL.E1203@${FIRST + 2}`]);
    });

    it('a before: list names its earliest declared wave', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:6w wave:build',
            '    break after:1w before:[launch, foundations]',
        );
        expect(codes(ds)).toEqual(['NL.E1204']);
        expect(ds[0].message).toContain('names wave "foundations"');
    });

    it('a later wave in the list is fine when it is the earliest', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:6w wave:foundations',
            '    break after:1w before:[launch, build]',
        );
        expect(ds).toEqual([]);
    });

    it('after-wave: after:<wave> on a waved item', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w wave:foundations',
            '    break after:build duration:1w',
        );
        expect(at(ds)).toEqual([`NL.E1204@${FIRST + 2}`]);
        expect(ds[0].message).toBe(
            'after:build on a break of "a" is not allowed because "a" is in wave "foundations". Use an offset such as after:2w.',
        );
    });

    it('after-wave names the wave current at that break', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:6w wave:foundations',
            '    break after:1w before:build',
            '    break after:launch duration:1w',
        );
        expect(codes(ds)).toEqual(['NL.E1204']);
        expect(ds[0].message).toContain('"a" is in wave "build"');
    });

    it('container-wave: a group that gives the wave', async () => {
        const ds = await run(
            'swimlane s',
            '  group wave:foundations',
            '    item a duration:4w',
            '      break after:2w before:build',
            '    item b duration:1w',
        );
        expect(at(ds)).toEqual([`NL.E1204@${FIRST + 3}`]);
        expect(ds[0].message).toBe(
            'Break on "a" names wave "build", but "a" takes wave "foundations" from its enclosing group. Put wave: on the item instead of the group.',
        );
    });

    it('container-wave: a parallel, and a group nested in it', async () => {
        const ds = await run(
            'swimlane s',
            '  parallel wave:foundations',
            '    group',
            '      item a duration:4w',
            '        break after:2w before:build',
            '      item c duration:1w',
            '    item b duration:1w',
        );
        expect(codes(ds)).toEqual(['NL.E1204']);
        expect(ds[0].message).toBe(
            'Break on "a" names wave "build", but "a" takes wave "foundations" from its enclosing group. Put wave: on the item instead of the group.',
        );
        const ds2 = await run(
            'swimlane s',
            '  parallel wave:foundations',
            '    item a duration:4w',
            '      break after:2w before:build',
            '    item b duration:1w',
        );
        expect(ds2[0].message).toContain('from its enclosing parallel block.');
    });

    it('a container wave does not forbid a break that names no wave', async () => {
        const ds = await run(
            'swimlane s',
            '  group wave:foundations',
            '    item a duration:4w',
            '      break after:2w before:legal',
            '    item b duration:1w',
        );
        expect(ds).toEqual([]);
    });

    describe('waved and unwaved matrix', () => {
        const cases: Array<{ name: string; item: string; brk: string; expected: string[] }> = [
            {
                name: 'unwaved, before:<wave>',
                item: 'item a duration:4w',
                brk: 'break after:2w before:launch',
                expected: [],
            },
            {
                name: 'unwaved, after:<wave>',
                item: 'item a duration:4w',
                brk: 'break after:build duration:1w',
                expected: [],
            },
            {
                name: 'unwaved, after:<wave> + before:<wave>',
                item: 'item a duration:4w',
                brk: 'break after:foundations before:launch',
                expected: [],
            },
            {
                name: 'waved, before:<later wave>',
                item: 'item a duration:4w wave:foundations',
                brk: 'break after:2w before:launch',
                expected: [],
            },
            {
                name: 'waved, before:<same wave>',
                item: 'item a duration:4w wave:build',
                brk: 'break after:2w before:build',
                expected: ['NL.E1204'],
            },
            {
                name: 'waved, before:<earlier wave>',
                item: 'item a duration:4w wave:build',
                brk: 'break after:2w before:foundations',
                expected: ['NL.E1204'],
            },
            {
                name: 'waved, after:<wave>',
                item: 'item a duration:4w wave:build',
                brk: 'break after:foundations duration:1w',
                expected: ['NL.E1204'],
            },
            {
                name: 'waved, after:<wave> + before:<later wave>: both errors',
                item: 'item a duration:4w wave:foundations',
                brk: 'break after:foundations before:launch',
                expected: ['NL.E1204'],
            },
            {
                name: 'waved, offset and date',
                item: 'item a duration:4w wave:foundations',
                brk: 'break after:2w before:2026-03-02',
                expected: [],
            },
            {
                name: 'waved, after:<anchor> + before:<milestone>',
                item: 'item a duration:4w wave:foundations',
                brk: 'break after:legal before:ship',
                expected: [],
            },
        ];
        for (const c of cases) {
            it(c.name, async () => {
                const ds = await run('swimlane s', `  ${c.item}`, `    ${c.brk}`);
                expect(codes(ds)).toEqual(c.expected);
            });
        }
    });
});

describe('BK7 NL.E1205: references a break cannot take', () => {
    it('floating-milestone on after:', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:floaty duration:1w',
        );
        expect(at(ds)).toEqual([`NL.E1205@${FIRST + 2}`]);
        expect(ds[0].message).toBe(
            'after:floaty on a break of "a" refers to milestone "floaty", which has no date. Floating milestones are placed after all work, so a break cannot read when it happens. Use a dated milestone, an anchor, a date or a wave.',
        );
    });

    it('floating-milestone on before:, in every roadmap (no waves needed)', async () => {
        const src = [
            'nowline v1',
            '',
            'roadmap r "R" start:2026-01-05 scale:1w',
            '',
            'anchor legal date:2026-02-23',
            'milestone floaty "Floaty" after:legal',
            '',
            'swimlane s',
            '  item a duration:4w',
            '    break after:1w before:floaty',
            '',
        ].join('\n');
        const ds = await check(src);
        expect(at(ds)).toEqual(['NL.E1205@10']);
        expect(ds[0].message).toContain('before:floaty on a break of "a"');
    });

    it('floating-milestone inside a list points at the element', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:[legal, floaty] duration:1w',
        );
        expect(codes(ds)).toEqual(['NL.E1205']);
    });

    it('a dated milestone, an anchor and a wave are fine', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:ship before:legal',
            '  item b duration:4w',
            '    break after:legal before:launch',
        );
        expect(ds).toEqual([]);
    });

    it('swimlane: after:<swimlane> and before:<swimlane> are valid references', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:t duration:1w',
            '    break after:1w before:t',
            'swimlane t',
            '  item b duration:1w',
        );
        expect(codes(ds)).toEqual([]);
    });

    it('swimlane: a lane that waits on the item closes a loop through the break', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:t duration:1w',
            'swimlane t after:a',
            '  item b duration:1w',
        );
        expect(ds.map((d) => d.message)).toEqual([
            expect.stringMatching(/^Circular dependency detected: .*/),
        ]);
    });

    it("swimlane: before:<the item's own lane> is enclosing, as for a group", async () => {
        const ds = await run('swimlane s', '  item a duration:4w', '    break after:1w before:s');
        expect(codes(ds)).toEqual(['NL.E1205']);
        expect(ds[0].message).toContain('refers to "s", which contains "a"');
    });

    it('swimlane inside a list is valid, as the anchor beside it is', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:[legal, t] duration:1w',
            'swimlane t',
            '  item b duration:1w',
        );
        expect(codes(ds)).toEqual([]);
    });

    it("an item's own after:<swimlane> stays silent, unchanged by BK7", async () => {
        const src = [
            'nowline v1',
            '',
            'roadmap r "R" start:2026-01-05 scale:1w',
            '',
            'swimlane s',
            '  item a duration:4w',
            'swimlane t',
            '  item b duration:1w after:s',
            '',
        ].join('\n');
        expect(await check(src)).toEqual([]);
    });

    it('enclosing: before:<group> that contains the item', async () => {
        const ds = await run(
            'swimlane s',
            '  group g "G"',
            '    item a duration:4w',
            '      break after:1w before:g',
            '    item b duration:1w',
        );
        expect(at(ds)).toEqual([`NL.E1205@${FIRST + 3}`]);
        expect(ds[0].message).toBe(
            'before:g on a break of "a" refers to "g", which contains "a". It starts no later than "a", so the pause would end before it began. Use a date, an anchor, a milestone, a wave or work outside "g".',
        );
    });

    it('enclosing: before:<parallel>, and an outer container of a nested one', async () => {
        const ds = await run(
            'swimlane s',
            '  parallel p',
            '    group g',
            '      item a duration:4w',
            '        break after:1w before:p',
            '      item c duration:1w',
            '    item b duration:1w',
        );
        expect(codes(ds)).toEqual(['NL.E1205']);
        expect(ds[0].message).toContain('refers to "p", which contains "a"');
    });

    it('before:<a container that does not enclose the item> is fine', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:1w before:g',
            'swimlane t',
            '  group g',
            '    item b duration:1w',
            '    item c duration:1w',
        );
        expect(ds).toEqual([]);
    });

    it('an unresolved reference is NL.E0302 only', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:nowhere duration:1w',
            '    break after:1w before:[legal, missing]',
        );
        expect(at(ds)).toEqual([`NL.E0302@${FIRST + 2}`, `NL.E0302@${FIRST + 3}`]);
        expect(ds[0].message).toBe(
            'after: reference "nowhere" does not resolve to any declared entity in this file.',
        );
    });
});

describe('BK8: a break reference is an edge of its item (circular dependency)', () => {
    const onlyCircular = (ds: Diag[]): void => {
        expect(ds).toHaveLength(1);
        expect(ds[0].code).toBeUndefined();
        expect(ds[0].message).toMatch(CIRCULAR);
    };

    it('a self reference with after:', async () => {
        const ds = await run('swimlane s', '  item a duration:4w', '    break after:a duration:1w');
        onlyCircular(ds);
        expect(ds[0].message).toBe('Circular dependency detected: a → a.');
    });

    it('a self reference with before:', async () => {
        const ds = await run('swimlane s', '  item a duration:4w', '    break after:1w before:a');
        onlyCircular(ds);
        expect(ds[0].message).toBe('Circular dependency detected: a → a.');
    });

    it('after:<enclosing group>', async () => {
        const ds = await run(
            'swimlane s',
            '  group g',
            '    item a duration:4w',
            '      break after:g duration:1w',
            '    item b duration:1w',
        );
        onlyCircular(ds);
    });

    it('after:<enclosing parallel>', async () => {
        const ds = await run(
            'swimlane s',
            '  parallel p',
            '    item a duration:4w',
            '      break after:p duration:1w',
            '    item b duration:1w',
        );
        onlyCircular(ds);
    });

    it('a lane-order loop closed through a break before:', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:1w before:b',
            '  item b duration:2w',
        );
        onlyCircular(ds);
        expect(ds[0].message).toBe(
            'Circular dependency detected: a → b → a (b follows a in swimlane "s").',
        );
    });

    it('a lane-order loop closed through a break after:', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:b duration:1w',
            '  item b duration:2w',
        );
        onlyCircular(ds);
    });

    it('a loop across items through two breaks', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:b duration:1w',
            'swimlane t',
            '  item b duration:4w',
            '    break after:a duration:1w',
        );
        onlyCircular(ds);
    });

    it('a reference to work in a later swimlane is no loop and no diagnostic', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:b duration:1w',
            '    break after:1w before:c',
            'swimlane t',
            '  item b duration:2w',
            '  item c duration:2w',
        );
        expect(ds).toEqual([]);
    });

    it('a reference to work in a later parallel track is no loop', async () => {
        const ds = await run(
            'swimlane s',
            '  parallel',
            '    item a duration:4w',
            '      break after:b duration:1w',
            '    item b duration:2w',
        );
        expect(ds).toEqual([]);
    });

    it('a reference to later work of the same lane is a loop (the later work follows the item)', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:b duration:1w',
            '  item b duration:2w',
        );
        onlyCircular(ds);
    });

    it('an offset names nothing and makes no edge', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:2w duration:1w',
        );
        expect(ds).toEqual([]);
    });
});

describe('cascade control', () => {
    it('a break that fails BK2 skips BK4 to BK6', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w wave:launch',
            // BK6 not-later and BK4 two-splits would both apply to a pair.
            '    break after:1w before:build duration:1w',
            '    break before:build',
            '    break after:launch',
        );
        expect(at(ds)).toEqual([
            `NL.E1200@${FIRST + 2}`,
            `NL.E1200@${FIRST + 3}`,
            `NL.E1200@${FIRST + 4}`,
        ]);
    });

    it('BK3 does not skip the pair rules', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break wave:build after:1w before:2w',
        );
        expect(codes(ds)).toEqual(['NL.E1202', 'NL.E1201']);
    });

    it('BK7 still runs when BK2 fails', async () => {
        const ds = await run('swimlane s', '  item a duration:4w', '    break after:floaty');
        expect(codes(ds).sort()).toEqual(['NL.E1200', 'NL.E1205']);
    });

    it('NL.W0700 and the entity-key checks never fire on a break key', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:1w duration:1w bg:blue',
        );
        expect(codes(ds)).toEqual(['NL.E1201']);
        expect(ds.some((d) => d.code === 'NL.W0700' || d.code === 'NL.E0804')).toBe(false);
    });

    it('a valid break next to a broken one is unaffected', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:6w',
            '    break after:2w duration:1w',
            '    break after:1w',
        );
        expect(at(ds)).toEqual([`NL.E1200@${FIRST + 3}`]);
    });
});

describe('valid pairs (specs/break.md §3.4) give no diagnostic', () => {
    const pairs: Array<[string, string]> = [
        ['after:<offset> + duration:', 'break after:2w duration:1w'],
        ['after:<percent> + duration:', 'break after:50% duration:1w'],
        ['after:<offset> + before:<ref>', 'break after:2w before:legal'],
        ['after:<offset> + before:<date>', 'break after:2w before:2026-03-02'],
        ['after:<offset> + before:<wave>', 'break after:2w before:launch'],
        ['before:<offset> + duration:', 'break before:1w duration:1w'],
        ['before:<percent> + duration:', 'break before:20% duration:1w'],
        ['after:<ref> + duration:', 'break after:legal duration:1w'],
        ['after:<date> + duration:', 'break after:2026-02-02 duration:3w'],
        ['after:<item> + duration:', 'break after:other duration:1w'],
        ['after:<ref> + before:<ref>', 'break after:legal before:ship'],
        ['after:<list> + before:<list>', 'break after:[legal, other] before:[ship, launch]'],
        ['duration: + before:<ref>', 'break duration:2w before:legal'],
        ['duration: + before:<date>', 'break duration:2w before:2026-02-16'],
    ];
    for (const [name, line] of pairs) {
        it(name, async () => {
            const ds = await run(
                'swimlane s',
                '  item a duration:6w',
                `    ${line}`,
                'swimlane t',
                '  item other duration:1w',
            );
            expect(ds).toEqual([]);
        });
    }

    it('a description then several breaks', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:6w wave:foundations',
            '    description "Worked in stretches"',
            '    break after:2w before:launch',
            '    break after:2w duration:1w',
        );
        expect(ds).toEqual([]);
    });

    it('the examples of specs/break.md §9 are clean', async () => {
        const ds = await check(`nowline v1

roadmap r "R" start:2026-01-05 scale:1w

wave foundations "Foundations"
wave build "Build"
wave launch "Launch"
wave harden "Harden"

anchor legal date:2026-02-23
anchor freeze date:2026-04-13

swimlane web "Web"
  item search "Search rebuild" duration:6w wave:foundations status:in-progress
    break after:2w before:launch
    break after:2w before:harden
swimlane pay "Pay"
  item wallet "Wallet integration" duration:9w wave:foundations status:in-progress
    break after:5w before:build
swimlane data "Data"
  item warehouse "Warehouse migration" duration:5w status:in-progress owner:data
    break after:2w before:legal
    break after:2w before:freeze
  item obs "Observability rollout" duration:6w status:in-progress
    break after:3w before:launch
  item migrate "Data migration" duration:4w
    break after:2w duration:3w
  item vendor "Vendor onboarding" duration:6w
    break after:2026-02-02 duration:3w
  item audit "Audit prep" duration:4w
    break duration:2w before:2026-01-26
`);
        expect(ds.filter((d) => d.severity === 'error')).toEqual([]);
    });

    it('spec §9 Example 6 reports each variant on its own line', async () => {
        const ds = await check(`nowline v1

roadmap r "R" start:2026-01-05 scale:1w

wave foundations "Foundations"
wave build "Build"
wave launch "Launch"

milestone next-ship "Next ship" after:build

swimlane s
  item a duration:4w wave:launch
    break after:2w before:build
    break after:launch duration:1w
    break after:1w before:1w
    break after:1w duration:1w before:2w
    break size:2w duration:1w
    break after:1w before:next-ship
`);
        expect(at(ds)).toEqual([
            'NL.E1204@13',
            'NL.E1204@14',
            'NL.E1202@15',
            'NL.E1200@16',
            'NL.E1200@17',
            'NL.E1201@17',
            'NL.E1205@18',
        ]);
    });
});

describe('inline dates and references on a break', () => {
    it('NL.E0410: more than one date in a direction', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:1w before:[2026-02-02, 2026-02-09]',
        );
        expect(at(ds)).toEqual([`NL.E0410@${FIRST + 2}`]);
    });

    it('NL.E0413: a date before the roadmap start', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:1w before:2025-12-01',
        );
        // The dropped date leaves the break one term (`after:1w`), so NL.E1200 too.
        expect(at(ds)).toEqual([`NL.E1200@${FIRST + 2}`, `NL.E0413@${FIRST + 2}`]);
    });

    it('NL.E0412: a date needs the roadmap start:', async () => {
        const ds = await check(
            'nowline v1\n\nroadmap r "R"\n\nswimlane s\n  item a duration:4w\n    break after:2026-02-02 duration:1w\n',
        );
        expect(at(ds)).toEqual(['NL.E0412@7']);
    });

    it('NL.E0405: a date that is not a real day', async () => {
        const ds = await run(
            'swimlane s',
            '  item a duration:4w',
            '    break after:2026-02-30 duration:1w',
        );
        expect(at(ds)).toEqual([`NL.E0405@${FIRST + 2}`]);
    });
});
