// Where `default item` lines (specs/dsl.md § Defaults) meet breaks
// (specs/break.md): the default's `status:`, `labels:` and `capacity:` reach an
// item with breaks as they reach any item, and a break line itself takes no
// defaults. Every file starts on Monday 2026-01-05 with `calendar:full`.

import { describe, expect, it } from 'vitest';
import {
    layoutRoadmap,
    type PositionedItem,
    type PositionedRoadmap,
    type PositionedTrackChild,
    type RoadmapSchedule,
    scheduleRoadmap,
} from '../src/index.js';
import { parseAndResolve } from './helpers.js';

const TODAY = new Date(Date.UTC(2026, 0, 5));
const iso = (d: Date): string => d.toISOString().slice(0, 10);

async function scheduleOf(source: string): Promise<RoadmapSchedule> {
    const { file, resolved } = await parseAndResolve(source);
    return scheduleRoadmap(file, resolved, { today: TODAY });
}

function collectItems(children: PositionedTrackChild[], out: PositionedItem[]): void {
    for (const child of children) {
        if (child.kind === 'item') out.push(child);
        else collectItems(child.children, out);
    }
}

async function itemsById(source: string): Promise<Map<string, PositionedItem>> {
    const { file, resolved } = await parseAndResolve(source);
    const model: PositionedRoadmap = layoutRoadmap(file, resolved, { theme: 'light' });
    const items: PositionedItem[] = [];
    for (const lane of model.swimlanes) collectItems(lane.children, items);
    return new Map(items.map((item) => [item.id ?? '', item]));
}

const HEADER = `nowline v1

config

default item status:at-risk labels:[platform] capacity:2

roadmap r "R" start:2026-01-05 scale:1w calendar:full

label platform "Platform"
size l effort:8w
`;

describe('default item capacity on an item with breaks', () => {
    // `size l` is 8w of effort; at the default `capacity:2` the bar is 4w of work.
    const SOURCE = `${HEADER}
swimlane a "A"
  item sized "Sized" size:l
    break after:50% duration:1w
  item own "Own" size:l capacity:1
    break after:50% duration:1w
`;

    it('divides a sized item by the default capacity before breaks resolve', async () => {
        const s = await scheduleOf(SOURCE);
        const sized = s.items.get('sized');
        expect(sized?.days).toBe(28);
        // 50% of the 4w of work is 2w: two stretches of 2w around a 1w pause.
        expect(sized?.stretches?.map((t) => [iso(t.start), iso(t.end), t.days])).toEqual([
            ['2026-01-05', '2026-01-19', 14],
            ['2026-01-26', '2026-02-09', 14],
        ]);
        expect(sized?.breakWindows?.map((w) => w && [iso(w.start), iso(w.end), w.days])).toEqual([
            ['2026-01-19', '2026-01-26', 7],
        ]);
    });

    it("keeps the item's own capacity whole", async () => {
        const s = await scheduleOf(SOURCE);
        const own = s.items.get('own');
        // Capacity 1: 8w of work, so the 50% stop is after 4w.
        expect(own?.days).toBe(56);
        expect(own?.stretches?.map((t) => t.days)).toEqual([28, 28]);
    });

    it('moves a break offset that is a percent with the default capacity', async () => {
        const without = await scheduleOf(SOURCE.replace(/^default item .*$/m, ''));
        // Without the default, `sized` is 8w of work and stops after 4w.
        expect(without.items.get('sized')?.stretches?.map((t) => t.days)).toEqual([28, 28]);
        expect(without.items.get('sized')?.days).toBe(56);
    });

    it('draws each stretch at the default capacity bar time', async () => {
        const sized = (await itemsById(SOURCE)).get('sized');
        expect(sized?.capacity?.value).toBe(2);
        expect(sized?.stretches).toHaveLength(2);
        // Equal work in each stretch, so equal bars.
        const [first, second] = sized?.stretches ?? [];
        expect(second.width).toBeCloseTo(first.width, 5);
    });
});

describe('default item status and labels on an item with breaks', () => {
    const SOURCE = `${HEADER}
swimlane a "A"
  item plain "Plain" duration:4w
    break after:1w duration:1w
  item own "Own" duration:4w status:done labels:[]
    break after:1w duration:1w
`;

    it('carries the default status and chips on the item that has stretches', async () => {
        const plain = (await itemsById(SOURCE)).get('plain');
        expect(plain?.stretches).toHaveLength(2);
        expect(plain?.status).toBe('at-risk');
        expect(plain?.labelChips.map((chip) => chip.text)).toEqual(['Platform']);
    });

    it("keeps the item's own status and its labels:[] opt-out", async () => {
        const own = (await itemsById(SOURCE)).get('own');
        expect(own?.stretches).toHaveLength(2);
        expect(own?.status).toBe('done');
        expect(own?.labelChips).toEqual([]);
    });

    it('takes no default on the break line itself', async () => {
        // `status:` is ignored on a break (NL.E1201, a warning) whatever the
        // default says: the break stands with its two pause keys.
        const s = await scheduleOf(`${HEADER}
swimlane a "A"
  item plain "Plain" duration:4w
    break after:1w duration:1w status:done
`);
        expect(s.items.get('plain')?.stretches).toHaveLength(2);
        expect(s.items.get('plain')?.days).toBe(28);
    });
});

describe('unsetting a defaulted key on an item with breaks', () => {
    const SOURCE = `${HEADER}
swimlane a "A" owner:none
  item unset "Unset" size:l status:none labels:none capacity:none owner:none
    break after:50% duration:1w
`;

    it('draws the stretches as if the default never named the key', async () => {
        const unset = (await itemsById(SOURCE)).get('unset');
        expect(unset?.stretches).toHaveLength(2);
        expect(unset?.status).toBe('planned');
        expect(unset?.labelChips).toEqual([]);
        expect(unset?.capacity).toBeNull();
        expect(unset?.owner).toBeUndefined();
    });

    it('schedules the work at capacity 1 once capacity:none unsets the default', async () => {
        const unset = (await scheduleOf(SOURCE)).items.get('unset');
        // 8w of effort at capacity 1, not the default 2.
        expect(unset?.days).toBe(56);
        expect(unset?.stretches?.map((t) => t.days)).toEqual([28, 28]);
    });
});
