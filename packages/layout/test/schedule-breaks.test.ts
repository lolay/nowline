// Engine C's dates for items with breaks (specs/break.md §4.1, §6, §12 m2.s3).
//
// The acceptance files (W, A, P, F) are fixed by the spec's worked examples and
// held as literal dates; the cases after them are derived by hand from the
// rules and justified in comments. Every `calendar:full` file starts on Monday
// 2026-01-05 with `scale:1w`, and ends are exclusive.

import { describe, expect, it } from 'vitest';
import { type RoadmapSchedule, scheduleRoadmap } from '../src/index.js';
import {
    BACKGROUND_AFTER_WAVE,
    BAD_DURATION,
    BUSINESS,
    CAPACITY,
    ERRORED,
    FILE_A,
    FILE_F,
    FILE_F_SWAPPED,
    FILE_P,
    FILE_W,
    FILE_W_NO_WALLET_BREAK,
    FORWARD_IN_PARALLEL,
    FULL_HEADER,
    IN_GROUP,
    IN_PARALLEL,
    LOOP,
    SWIMLANE_AFTER,
    WAVED_CHAIN,
    WINDOW_OVER_START,
} from './break-roadmaps.js';
import { parseAndResolve } from './helpers.js';

const TODAY = new Date(Date.UTC(2026, 0, 5));
const iso = (d: Date): string => d.toISOString().slice(0, 10);

async function scheduleOf(source: string): Promise<RoadmapSchedule> {
    const { file, resolved } = await parseAndResolve(source);
    return scheduleRoadmap(file, resolved, { today: TODAY });
}

/** `[start, end]` of a named item, as dates. */
function hull(s: RoadmapSchedule, id: string): [string, string] {
    const item = s.items.get(id);
    if (!item) throw new Error(`no item ${id}`);
    return [iso(item.start), iso(item.end)];
}

/** The stretches of a named item, as `[start, end]` dates; undefined without a gap. */
function stretches(s: RoadmapSchedule, id: string): Array<[string, string]> | undefined {
    return s.items.get(id)?.stretches?.map((t) => [iso(t.start), iso(t.end)]);
}

describe('file W: breaks across waves', () => {
    it('moves each wave window as the pieces say', async () => {
        const s = await scheduleOf(FILE_W);
        const win = (id: string): [string, string] => {
            const w = s.waves?.get(id);
            if (!w) throw new Error(`no wave ${id}`);
            return [iso(w.start), iso(w.end)];
        };
        expect(win('foundations')).toEqual(['2026-01-05', '2026-02-09']);
        expect(win('build')).toEqual(['2026-02-09', '2026-03-23']);
        expect(win('launch')).toEqual(['2026-03-23', '2026-04-20']);
        expect(win('harden')).toEqual(['2026-04-20', '2026-05-11']);
    });

    it('draws search as three stretches, one per wave, 42 days of work', async () => {
        const s = await scheduleOf(FILE_W);
        expect(stretches(s, 'search')).toEqual([
            ['2026-01-05', '2026-01-19'],
            ['2026-03-23', '2026-04-06'],
            ['2026-04-20', '2026-05-04'],
        ]);
        expect(hull(s, 'search')).toEqual(['2026-01-05', '2026-05-04']);
        expect(s.items.get('search')?.days).toBe(42);
        expect(s.items.get('search')?.stretches?.map((t) => [t.days, t.wave])).toEqual([
            [14, 'foundations'],
            [14, 'launch'],
            [14, 'harden'],
        ]);
    });

    it('keeps wallet one run that crosses the Foundations and Build boundary', async () => {
        const s = await scheduleOf(FILE_W);
        // The break opens no gap (the first 5w end exactly when Foundations
        // closes), so there are no stretches, yet the last 4w are Build's.
        expect(s.items.get('wallet')?.stretches).toBeUndefined();
        expect(hull(s, 'wallet')).toEqual(['2026-01-05', '2026-03-09']);
        expect(s.items.get('wallet')?.days).toBe(63);
        // Build's last member is payments (03-23), so wallet does not extend it;
        // Foundations ends where wallet's first piece does.
        expect(iso(s.waves!.get('foundations')!.end)).toBe('2026-02-09');
        expect(s.waves!.get('foundations')?.memberCount).toBe(3);
        expect(s.waves!.get('build')?.memberCount).toBe(2); // payments and wallet
    });

    it('places the store and extends no wave for the background item', async () => {
        const s = await scheduleOf(FILE_W);
        expect(hull(s, 'store')).toEqual(['2026-03-23', '2026-04-20']);
        expect(stretches(s, 'obs')).toEqual([
            ['2026-01-05', '2026-01-26'],
            ['2026-03-23', '2026-04-13'],
        ]);
        expect(hull(s, 'obs')).toEqual(['2026-01-05', '2026-04-13']);
        // Background work is no member of any wave.
        for (const w of s.waves!.values()) {
            expect(w.heldBy).not.toBe('obs');
        }
        expect(s.items.get('obs')?.stretches?.every((t) => t.wave === undefined)).toBe(true);
    });

    it('without wallet’s break Foundations runs to 03-09: the membership move', async () => {
        const s = await scheduleOf(FILE_W_NO_WALLET_BREAK);
        expect(hull(s, 'wallet')).toEqual(['2026-01-05', '2026-03-09']);
        expect(iso(s.waves!.get('foundations')!.end)).toBe('2026-03-09');
        expect(iso(s.waves!.get('foundations')!.start)).toBe('2026-01-05');
        // Everything after it moves with Foundations' end.
        expect(iso(s.waves!.get('build')!.start)).toBe('2026-03-09');
    });
});

describe('file A: breaks resumed by anchors', () => {
    it('resumes on each anchor, counting the work from the previous resume', async () => {
        const s = await scheduleOf(FILE_A);
        expect(stretches(s, 'warehouse')).toEqual([
            ['2026-01-05', '2026-01-19'],
            ['2026-02-23', '2026-03-09'],
            ['2026-04-13', '2026-04-20'],
        ]);
        expect(hull(s, 'warehouse')).toEqual(['2026-01-05', '2026-04-20']);
        expect(s.items.get('warehouse')?.days).toBe(35);
    });

    it('follows the item’s end in the lane and for after:', async () => {
        const s = await scheduleOf(FILE_A);
        expect(hull(s, 'dashboards')).toEqual(['2026-04-20', '2026-05-04']);
        expect(hull(s, 'report')).toEqual(['2026-04-20', '2026-04-27']);
    });
});

describe('file P: every valid pair', () => {
    it.each([
        ['migrate', ['2026-01-05', '2026-01-19'], ['2026-02-09', '2026-02-23']],
        ['vendor', ['2026-01-05', '2026-02-02'], ['2026-02-23', '2026-03-09']],
        ['audit', ['2026-01-05', '2026-01-12'], ['2026-01-26', '2026-02-16']],
        ['reports', ['2026-01-05', '2026-01-19'], ['2026-01-26', '2026-02-09']],
        ['tail', ['2026-01-05', '2026-01-26'], ['2026-02-09', '2026-02-16']],
    ])('%s', async (id, first, second) => {
        const s = await scheduleOf(FILE_P);
        expect(stretches(s, id)).toEqual([first, second]);
        expect(hull(s, id)).toEqual([first[0], second[1]]);
    });

    it('never: a break past the end of the work collapses', async () => {
        const s = await scheduleOf(FILE_P);
        expect(s.items.get('never')?.stretches).toBeUndefined();
        expect(hull(s, 'never')).toEqual(['2026-01-05', '2026-02-02']);
    });
});

describe('file F: a forward reference from a break', () => {
    const expectForward = (s: RoadmapSchedule): void => {
        expect(hull(s, 'p')).toEqual(['2026-02-02', '2026-02-16']);
        expect(stretches(s, 'x')).toEqual([
            ['2026-01-05', '2026-01-12'],
            ['2026-02-02', '2026-02-23'],
        ]);
    };

    it('settles x on the later lane’s p', async () => {
        expectForward(await scheduleOf(FILE_F));
    });

    it('gives the same dates with the lanes swapped', async () => {
        expectForward(await scheduleOf(FILE_F_SWAPPED));
    });
});

describe('calendar:business: breaks count working days', () => {
    // 2026-01-05 is a Monday; working-day index 0. Index 5 is Monday 01-12, 6
    // Tuesday 01-13, 10 Monday 01-19. An exclusive end is the day after the
    // last working day, so a Mon-Wed run ends on Thursday.

    it('counts a pause in working days, across a weekend', async () => {
        const s = await scheduleOf(BUSINESS);
        // 3d of work (Mon-Wed, ends Thu 01-08), a pause of 3 working days
        // (Thu, Fri, Mon: resume index 6 = Tuesday 01-13; calendar days would
        // resume on Sunday), then the last 2d (Tue, Wed) end on Thursday 01-15.
        expect(stretches(s, 'pause')).toEqual([
            ['2026-01-05', '2026-01-08'],
            ['2026-01-13', '2026-01-15'],
        ]);
        expect(s.items.get('pause')?.days).toBe(5);
    });

    it('resumes a weekend date on the next working day', async () => {
        const s = await scheduleOf(BUSINESS);
        // `before:2026-01-17` is a Saturday: it counts as Monday 01-19 (NL.I1008
        // applies to a break's date as to an item's). Work: 5 days to Friday
        // 01-09 (end Saturday 01-10), then 5 days from Monday 01-19 to Friday
        // 01-23 (end Saturday 01-24).
        expect(stretches(s, 'weekend')).toEqual([
            ['2026-01-05', '2026-01-10'],
            ['2026-01-19', '2026-01-24'],
        ]);
    });
});

describe('break windows: where each pause starts and ends', () => {
    const windows = (s: RoadmapSchedule, id: string) =>
        s.items
            .get(id)
            ?.breakWindows?.map(
                (w) => w && ([iso(w.start), iso(w.end), w.days, w.overStart] as const),
            );

    it('starts a pause on the first working day not worked, not the Saturday', async () => {
        const s = await scheduleOf(BUSINESS);
        // `weekend`: five days of work Mon 01-05 to Fri 01-09 (the stretch ends,
        // exclusive, on Saturday 01-10). The pause starts Monday 01-12, the first
        // working day not worked, and runs to Monday 01-19: five working days.
        expect(windows(s, 'weekend')).toEqual([['2026-01-12', '2026-01-19', 5, false]]);
        // `pause`: Mon-Wed worked, so Thursday is the first day not worked.
        expect(windows(s, 'pause')).toEqual([['2026-01-08', '2026-01-13', 3, false]]);
    });

    it('is unchanged on a full calendar', async () => {
        const s = await scheduleOf(`${FULL_HEADER}
swimlane a "A"
  item x duration:4w
    break after:1w duration:2w
`);
        expect(windows(s, 'x')).toEqual([['2026-01-12', '2026-01-26', 14, false]]);
    });

    it('records a pause over the start on an item with a single stretch', async () => {
        const s = await scheduleOf(WINDOW_OVER_START);
        expect(s.items.get('q')?.stretches).toBeUndefined();
        // The stop (01-26 minus 1w) is the item's start, 01-19.
        expect(windows(s, 'q')).toEqual([['2026-01-19', '2026-01-26', 7, true]]);
    });

    it('lists none for an item whose breaks all collapse', async () => {
        const s = await scheduleOf(`${FULL_HEADER}
swimlane a "A"
  item x duration:3w
    break after:10w duration:1w
`);
        expect(s.items.get('x')?.breakWindows).toBeUndefined();
    });
});

describe('ScheduledItem.waves: the waves the scheduled work is in', () => {
    it('lists each wave the pieces are in, in order', async () => {
        const s = await scheduleOf(FILE_W);
        expect(s.items.get('search')?.waves).toEqual(['foundations', 'launch', 'harden']);
        // A collapsed break that moves membership still puts work in both waves.
        expect(s.items.get('wallet')?.waves).toEqual(['foundations', 'build']);
        // Background work is in none, and an item without breaks carries no list.
        expect(s.items.get('obs')?.waves).toEqual([]);
        expect(s.items.get('auth')?.waves).toBeUndefined();
    });

    it('does not list a wave a break names after all the work', async () => {
        const s = await scheduleOf(`${FULL_HEADER}
wave foundations "Foundations"
wave launch "Launch"

swimlane a "A"
  item x duration:4w wave:foundations
    break after:10w before:launch
  item y duration:2w wave:launch
`);
        expect(s.items.get('x')?.waves).toEqual(['foundations']);
    });
});

describe('capacity: an offset is bar time, not effort', () => {
    it('counts after:1w as 1w of the 2w bar, and a percent of that bar', async () => {
        const s = await scheduleOf(CAPACITY);
        // effort 4w / capacity 2 = 2w of bar time (14 days). `after:1w` is 1w of
        // bar time (effort would make it 0.5w of bar), and 50% is 1w of it too.
        const expected = [
            ['2026-01-05', '2026-01-12'],
            ['2026-01-19', '2026-01-26'],
        ];
        expect(stretches(s, 'literal')).toEqual(expected);
        expect(stretches(s, 'percent')).toEqual(expected);
        expect(s.items.get('literal')?.days).toBe(14);
    });
});

describe('breaks inside containers', () => {
    it('ends a group at its last child’s end, which follows the paused item', async () => {
        const s = await scheduleOf(IN_GROUP);
        // first: 01-05..01-12, a 1w pause, 01-19..01-26; second follows at
        // 01-26..02-02, which is the group's end.
        expect(stretches(s, 'first')).toEqual([
            ['2026-01-05', '2026-01-12'],
            ['2026-01-19', '2026-01-26'],
        ]);
        expect(hull(s, 'second')).toEqual(['2026-01-26', '2026-02-02']);
        expect(hull(s, 'later')).toEqual(['2026-02-02', '2026-02-09']);
    });

    it('ends a parallel at its latest track, the paused one here', async () => {
        const s = await scheduleOf(IN_PARALLEL);
        // x: 1w, a 2w pause (01-12..01-26), then 2w to 02-09. y ends 02-02.
        expect(stretches(s, 'x')).toEqual([
            ['2026-01-05', '2026-01-12'],
            ['2026-01-26', '2026-02-09'],
        ]);
        expect(hull(s, 'y')).toEqual(['2026-01-05', '2026-02-02']);
        // The parallel ends at 02-09, where z (the lane's next child) and
        // `after:p` both start.
        expect(hull(s, 'z')).toEqual(['2026-02-09', '2026-02-16']);
        expect(hull(s, 'w')).toEqual(['2026-02-09', '2026-02-16']);
    });
});

describe('a window over the start, and a background after:<wave>', () => {
    it('delays the start to the resume when the pause covers it', async () => {
        const s = await scheduleOf(WINDOW_OVER_START);
        // The stop (01-26 minus 1w = 01-19) is the start, so no work precedes
        // it: the first stretch begins at the resume, 01-26 (§4.2).
        expect(s.items.get('q')?.stretches).toBeUndefined();
        expect(hull(s, 'q')).toEqual(['2026-01-26', '2026-02-09']);
    });

    it('reads after:<wave> on an unwaved item as the wave’s end', async () => {
        const s = await scheduleOf(BACKGROUND_AFTER_WAVE);
        // Build ends 01-19. bg works 2w (01-05..01-19), stops when build
        // closes, pauses 1w and works the last 2w: 01-26..02-09.
        expect(stretches(s, 'bg')).toEqual([
            ['2026-01-05', '2026-01-19'],
            ['2026-01-26', '2026-02-09'],
        ]);
    });
});

describe('errored breaks resolve as collapsed', () => {
    it('collapses breaks with a validator error', async () => {
        const { file, resolved } = await parseAndResolve(ERRORED);
        const errors = (file.$document?.diagnostics ?? []).filter((d) => d.severity === 1);
        expect(errors.length).toBeGreaterThanOrEqual(4);
        const s = scheduleRoadmap(file, resolved, { today: TODAY });
        for (const id of ['toofew', 'sized', 'splits', 'zero']) {
            expect(s.items.get(id)?.stretches, id).toBeUndefined();
            expect(hull(s, id), id).toEqual(['2026-01-05', '2026-01-26']);
        }
    });
});

describe('a break whose duration: is not one valid literal', () => {
    it('collapses and moves no wave, malformed or a list', async () => {
        const s = await scheduleOf(BAD_DURATION);
        // `duration:wat` reads as no pause, not as a zero-length one that still
        // moves `malformed` into Launch.
        expect(s.items.get('malformed')?.stretches).toBeUndefined();
        expect(hull(s, 'malformed')).toEqual(['2026-01-05', '2026-01-26']);
        expect(s.items.get('malformed')?.waves).toEqual(['foundations']);
        // A list-valued `duration:` is no pause either: the item stays whole.
        expect(s.items.get('listed')?.stretches).toBeUndefined();
        expect(hull(s, 'listed')).toEqual(['2026-01-05', '2026-01-26']);
    });
});

describe('a loop through a break’s reference', () => {
    it('walks once, collapses the break and leaves the error to the validator', async () => {
        const { file, resolved } = await parseAndResolve(LOOP);
        // y follows x in the lane and x's break resumes at y's start: rule 25.
        const messages = (file.$document?.diagnostics ?? []).map((d) => d.message);
        expect(messages.some((m) => /circular dependency/i.test(m))).toBe(true);
        const s = scheduleRoadmap(file, resolved, { today: TODAY });
        expect(s.items.get('x')?.stretches).toBeUndefined();
        expect(hull(s, 'x')).toEqual(['2026-01-05', '2026-01-19']);
        expect(hull(s, 'y')).toEqual(['2026-01-19', '2026-01-26']);
    });

    it('records no spans for the looped scope, so engine A reads no look-ahead', async () => {
        const { file, resolved } = await parseAndResolve(LOOP);
        const s = scheduleRoadmap(file, resolved, { today: TODAY });
        expect(s.spansByContent.get(resolved.content)).toBeUndefined();
    });
});

describe('forward references into a later parallel track', () => {
    it('settles a break between two tracks of the same parallel', async () => {
        const s = await scheduleOf(FORWARD_IN_PARALLEL);
        // p2 (1w after 01-12) ends 01-19 and p3 (2w after 02-02) starts 02-02:
        // x does 2w, stops when p2 ends, resumes when p3 starts and does the rest.
        expect(hull(s, 'p2')).toEqual(['2026-01-12', '2026-01-19']);
        expect(hull(s, 'p3')).toEqual(['2026-02-02', '2026-02-16']);
        expect(stretches(s, 'x')).toEqual([
            ['2026-01-05', '2026-01-19'],
            ['2026-02-02', '2026-02-16'],
        ]);
    });
});

describe('a waved chain of breaks', () => {
    it('moves a waved item to the wave its break names and holds it there', async () => {
        const s = await scheduleOf(WAVED_CHAIN);
        // `first` does 1w in A (01-05..01-12), so A closes 01-12 and B opens
        // then. Its break names B but opens no gap (the resume is B's start,
        // where the work already is), so the other 1w is B's too. `other`
        // starts at B's start, works 1w, pauses 1w and works the last 2w to
        // 02-09, which closes B; C then opens and `second` runs 02-09..02-23.
        expect(iso(s.waves!.get('a')!.end)).toBe('2026-01-12');
        expect(stretches(s, 'other')).toEqual([
            ['2026-01-12', '2026-01-19'],
            ['2026-01-26', '2026-02-09'],
        ]);
        expect(iso(s.waves!.get('b')!.end)).toBe('2026-02-09');
        expect(hull(s, 'second')).toEqual(['2026-02-09', '2026-02-23']);
    });
});

describe('a swimlane after: delays an item with breaks', () => {
    it('starts the first stretch at the lane floor and counts offsets from there', async () => {
        const s = await scheduleOf(SWIMLANE_AFTER);
        // `base` ends 2026-01-19, the lane's floor. x works 1w, pauses 1w, then 3w;
        // y follows x's end.
        expect(stretches(s, 'x')).toEqual([
            ['2026-01-19', '2026-01-26'],
            ['2026-02-02', '2026-02-23'],
        ]);
        expect(hull(s, 'x')).toEqual(['2026-01-19', '2026-02-23']);
        expect(hull(s, 'y')).toEqual(['2026-02-23', '2026-03-02']);
    });
});

describe('items without a gap are untouched', () => {
    it('gives an item whose breaks all collapse the dates it has without them', async () => {
        const withBreak = await scheduleOf(`${FULL_HEADER}
swimlane a "A"
  item x duration:3w
    break after:10w duration:1w
  item y duration:1w
`);
        const plain = await scheduleOf(`${FULL_HEADER}
swimlane a "A"
  item x duration:3w
  item y duration:1w
`);
        for (const id of ['x', 'y']) {
            expect(withBreak.items.get(id)).toEqual(plain.items.get(id));
        }
    });
});

describe('one AST scheduled with and without its wave plan', () => {
    // The break status (each piece's wave) reads the plan, so a result cached
    // for one call must not leak into the other.
    const dated = (s: RoadmapSchedule) =>
        [...s.items.entries()].map(([id, it]) => [id, iso(it.start), iso(it.end)]);

    it('schedules with waves and then with plan: null, as a fresh parse does', async () => {
        const { file, resolved } = await parseAndResolve(FILE_W);
        const withWaves = scheduleRoadmap(file, resolved, { today: TODAY });
        expect(stretches(withWaves, 'wallet')).toBeUndefined();
        const flat = scheduleRoadmap(file, resolved, { today: TODAY, plan: null });
        const fresh = await parseAndResolve(FILE_W);
        const expected = scheduleRoadmap(fresh.file, fresh.resolved, { today: TODAY, plan: null });
        expect(dated(flat)).toEqual(dated(expected));
        // And the waved answer is unchanged by the call in between.
        expect(dated(scheduleRoadmap(file, resolved, { today: TODAY }))).toEqual(dated(withWaves));
    });

    it('schedules with plan: null and then with waves, keeping the wave moves', async () => {
        const { file, resolved } = await parseAndResolve(FILE_W);
        scheduleRoadmap(file, resolved, { today: TODAY, plan: null });
        const withWaves = scheduleRoadmap(file, resolved, { today: TODAY });
        const fresh = await parseAndResolve(FILE_W);
        const expected = scheduleRoadmap(fresh.file, fresh.resolved, { today: TODAY });
        expect(dated(withWaves)).toEqual(dated(expected));
        // Wallet's break moves Build: Build opens where wallet's first piece ends.
        expect(iso(withWaves.waves!.get('build')!.start)).toBe('2026-02-09');
    });
});
