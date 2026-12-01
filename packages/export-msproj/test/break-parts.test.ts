import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scheduleRoadmap } from '@nowline/layout';
import { describe, expect, it } from 'vitest';
import { exportMsProjXml } from '../src/index.js';
import { itemsInTaskOrder, msProjectStarts, parseTasks, startMismatches } from './forward-pass.js';
import { buildExportInputs } from './helpers.js';

// An item with a gap is one task per stretch, linked finish-to-start with the
// pause as lag (specs/break.md §8).

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const TODAY = new Date(Date.UTC(2026, 1, 9));
const iso = (d: Date): string => d.toISOString().slice(0, 10);

async function exportSource(source: string, sourcePath?: string) {
    const inputs = await buildExportInputs(source, { today: TODAY, sourcePath });
    const lossy: string[] = [];
    const xml = exportMsProjXml(inputs, { onLossy: (m) => lossy.push(m) });
    const schedule = scheduleRoadmap(inputs.ast, inputs.resolved, { today: inputs.today });
    const tasks = parseTasks(xml);
    const task = (name: string) => {
        const found = tasks.find((t) => t.name === name);
        if (!found) throw new Error(`no task ${name}`);
        return found;
    };
    return { inputs, xml, schedule, tasks, task, lossy };
}

const SPLIT = `nowline v1

roadmap split "Split" start:2026-01-05 scale:1w calendar:full

person sam "Sam"

swimlane a "A"
  item gate "Gate" duration:1w
  group g "G"
    item work "Work" duration:6w owner:sam link:"https://example.com/work" after:gate
      description "Search work"
      break after:1w duration:2w
      break after:2w duration:1w
  item next "Next" duration:1w
swimlane b "B"
  item other "Other" duration:1w after:work
`;

describe('exportMsProjXml — an unset default key on an item with breaks', () => {
    // MS Project has no label field, so a label the item ends up with is a drop.
    const source = (labelsValue: string) => `nowline v1

config

default item labels:[x]

roadmap r "R" start:2026-01-05 scale:1w calendar:full

label x "X"

swimlane a "A"
  item work "Work" duration:4w${labelsValue}
    break after:1w duration:1w
`;

    it('counts the default labels as dropped on an item that keeps them', async () => {
        const { lossy, tasks } = await exportSource(source(''));
        expect(tasks.filter((t) => t.name.startsWith('Work '))).toHaveLength(2);
        expect(lossy.join('\n')).toContain('labels');
    });

    it('drops nothing when the item says labels:none', async () => {
        const { lossy, tasks } = await exportSource(source(' labels:none'));
        expect(tasks.filter((t) => t.name.startsWith('Work '))).toHaveLength(2);
        expect(lossy.join('\n')).not.toContain('labels');
    });
});

describe('exportMsProjXml — items with breaks', () => {
    it('writes one task per stretch, named (part k of N), at the item outline level', async () => {
        const { tasks, task } = await exportSource(SPLIT);
        const parts = tasks.filter((t) => t.name.startsWith('Work '));
        expect(parts.map((t) => t.name)).toEqual([
            'Work (part 1 of 3)',
            'Work (part 2 of 3)',
            'Work (part 3 of 3)',
        ]);
        for (const p of parts) expect(p.outlineLevel).toBe(task('Gate').outlineLevel + 1);
        expect(tasks.some((t) => t.name === 'Work')).toBe(false);
        // 1w, 2w, then the last 3w of the 6w of work (full calendar: 7 days a week).
        expect(parts.map((t) => t.workingDays)).toEqual([7, 14, 21]);
    });

    it('links part k+1 to part k with the pause as lag, and nothing else', async () => {
        const { xml, task } = await exportSource(SPLIT);
        const p1 = task('Work (part 1 of 3)');
        const p2 = task('Work (part 2 of 3)');
        const p3 = task('Work (part 3 of 3)');
        expect(p2.preds).toEqual([p1.uid]);
        expect(p3.preds).toEqual([p2.uid]);
        // 2w and 1w pauses, in 8-hour days: tenths of a minute, format 7 (days).
        expect(p2.lags.get(p1.uid)).toBe(14);
        expect(p3.lags.get(p2.uid)).toBe(7);
        expect(xml).toContain('<LinkLag>67200</LinkLag>');
        expect(xml).toContain('<LagFormat>7</LagFormat>');
    });

    it("puts the item's own predecessors on the first part and links to the item to the last", async () => {
        const { task } = await exportSource(SPLIT);
        expect(task('Work (part 1 of 3)').preds).toEqual([task('Gate').uid]);
        // A link to the item, by `after:` or by the lane, reads the last part.
        expect(task('Other').preds).toEqual([task('Work (part 3 of 3)').uid]);
        // Next follows the group, whose summary task finishes with its last part.
        expect(task('Next').preds).toEqual([task('G').uid]);
    });

    it('carries owner, link and description on every part', async () => {
        const { xml, tasks } = await exportSource(SPLIT);
        const parts = tasks.filter((t) => t.name.startsWith('Work '));
        const body = (uid: number) =>
            xml.split('<Task>').find((chunk) => chunk.includes(`<UID>${uid}</UID>`))!;
        for (const p of parts) {
            expect(body(p.uid)).toContain('<HyperlinkAddress>https://example.com/work');
            expect(body(p.uid)).toContain('<Notes>Search work</Notes>');
        }
        const assignments = [...xml.matchAll(/<TaskUID>(\d+)<\/TaskUID>/g)].map((m) =>
            Number(m[1]),
        );
        expect(assignments.sort()).toEqual(parts.map((p) => p.uid).sort());
    });

    it('counts each pause once as break-fixed, absent when zero', async () => {
        const { lossy } = await exportSource(SPLIT);
        expect(lossy.join('\n')).toContain('break-fixed (2)');
        const plain = await exportSource(SPLIT.replace(/ {6}break .*\n/g, ''));
        expect(plain.lossy.join('\n')).not.toContain('break-fixed');
    });

    it('exports an item whose breaks all collapse exactly as an item without them', async () => {
        const source = (breakLine: string) => `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane a "A"
  item x "X" duration:2w
${breakLine}  item y "Y" duration:1w
`;
        const collapsed = await exportSource(source('    break after:2w duration:1w\n'));
        const none = await exportSource(source(''));
        expect(collapsed.xml).toBe(none.xml);
        expect(collapsed.tasks.some((t) => t.name.includes('(part'))).toBe(false);
    });

    it('holds each part of a waved item by its own wave, and each wave end by its parts', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

wave one "One"
wave two "Two"
wave three "Three"

swimlane a "A"
  item base "Base" duration:2w wave:one
  item split "Split" duration:4w wave:one
    break after:2w before:two
    break after:1w before:three
  item last "Last" duration:1w wave:three
`;
        const { tasks, task } = await exportSource(source);
        const one = task('One (wave end)');
        const two = task('Two (wave end)');
        const p1 = task('Split (part 1 of 3)');
        const p2 = task('Split (part 2 of 3)');
        const p3 = task('Split (part 3 of 3)');
        expect(p1.preds).toContain(task('Base').uid);
        expect(p2.preds).toEqual(expect.arrayContaining([p1.uid, one.uid]));
        expect(p3.preds).toEqual(expect.arrayContaining([p2.uid, two.uid]));
        expect(one.preds).toEqual(expect.arrayContaining([task('Base').uid, p1.uid]));
        expect(one.preds).not.toContain(p2.uid);
        expect(two.preds).toContain(p2.uid);
        expect(two.preds).not.toContain(p3.uid);
        expect(tasks.at(-1)!.name).toBe('Three (wave end)');
    });

    it('cuts a stretch that crosses a wave, so every wave opens on engine C dates', async () => {
        // One collapses into Two at 5w (the first break), then a real gap
        // before Three (the second): the first stretch runs through the One to
        // Two boundary. One task for it would hold Two's opening to the end of
        // the stretch, 2w late.
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

wave one "One"
wave two "Two"
wave three "Three"

swimlane a "A"
  item x "X" duration:9w wave:one
    break after:5w before:two
    break after:2w before:three
swimlane b "B"
  item y "Y" duration:3w wave:two
  item z "Z" duration:1w wave:three
`;
        const { tasks, task, xml, inputs, schedule, lossy } = await exportSource(source);
        const x = schedule.items.get('x')!;
        expect(x.stretches).toHaveLength(2);
        // Parts: One's 5w, Two's 2w (touching), then Three's 2w after the gap.
        expect(tasks.filter((t) => t.name.startsWith('X ')).map((t) => t.workingDays)).toEqual([
            35, 14, 14,
        ]);
        const [p1, p2, p3] = [1, 2, 3].map((k) => task(`X (part ${k} of 3)`));
        expect(p2.lags.size).toBe(0);
        expect(p3.lags.get(p2.uid)).toBeGreaterThan(0);
        expect(p3.preds).toEqual(expect.arrayContaining([p2.uid, task('Two (wave end)').uid]));
        expect(task('One (wave end)').preds).toContain(p1.uid);
        expect(task('One (wave end)').preds).not.toContain(p2.uid);
        // Only the real pause is a fixed break.
        expect(lossy.join('\n')).toContain('break-fixed (1)');
        expect(startMismatches(xml, inputs.ast, schedule)).toEqual([]);
        // Each wave closes where engine C closes it.
        const { working } = schedule.calendar;
        const dayOf = (d: Date) => working.workingIndexOf(schedule.startDate, d);
        const starts = msProjectStarts(tasks, (iso) =>
            working.workingIndexOf(schedule.startDate, new Date(`${iso}T00:00:00Z`)),
        );
        for (const id of ['one', 'two', 'three']) {
            const end = task(`${id[0].toUpperCase()}${id.slice(1)} (wave end)`);
            expect(starts.get(end.uid), `wave ${id} end`).toBe(dayOf(schedule.waves!.get(id)!.end));
        }
    });

    describe('a break that moves a whole item into a later wave without a gap', () => {
        const SOURCE = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

wave one "One"
wave two "Two"

swimlane a "A"
  item x "X" duration:2w wave:one
    break duration:10w before:two
swimlane b "B"
  item y "Y" duration:1w wave:one
  item z "Z" duration:1w wave:two
`;

        it('makes the plain task a member of the wave its work is in, on engine C dates', async () => {
            const { tasks, task, xml, inputs, schedule } = await exportSource(SOURCE);
            const x = schedule.items.get('x')!;
            expect(x.waves).toEqual(['two']);
            expect(x.stretches).toBeUndefined();
            expect(tasks.filter((t) => t.name.startsWith('X'))).toHaveLength(1);
            const xt = task('X');
            expect(task('One (wave end)').preds).not.toContain(xt.uid);
            expect(task('Two (wave end)').preds).toContain(xt.uid);
            expect(xt.preds).toContain(task('One (wave end)').uid);
            expect(startMismatches(xml, inputs.ast, schedule)).toEqual([]);
        });
    });

    describe('a break that names a wave the schedule never enters', () => {
        // The wave comes after all the work (`tail`'s Build, specs/break.md
        // decision 46): the scheduler emits no work in it, so the cuts come from
        // `ScheduledItem.waves` and no part is assigned to Build.
        it('does not cut or assign a part for it (tail of break-collapse)', async () => {
            const source = readFileSync(path.join(REPO, 'tests/break-collapse.nowline'), 'utf8');
            const { tasks, task, schedule, xml, inputs } = await exportSource(source);
            expect(schedule.items.get('tail')!.waves).toEqual(['foundations']);
            expect(tasks.some((t) => t.name.startsWith('Tail hold (part'))).toBe(false);
            expect(task('Tail hold').workingDays).toBe(21);
            expect(startMismatches(xml, inputs.ast, schedule)).toEqual([]);
        });

        it('cuts only at the real gap when a later break names a dead wave', async () => {
            const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

wave one "One"
wave two "Two"
wave three "Three"

swimlane a "A"
  item x "X" duration:6w wave:one
    break after:2w duration:2w
    break after:6w before:three
swimlane b "B"
  item y "Y" duration:2w wave:two
`;
            const { tasks, schedule, xml, inputs } = await exportSource(source);
            const x = schedule.items.get('x')!;
            expect(x.waves).toEqual(['one']);
            expect(x.stretches).toHaveLength(2);
            const parts = tasks.filter((t) => t.name.startsWith('X (part'));
            expect(parts.map((t) => t.workingDays)).toEqual([14, 28]);
            expect(startMismatches(xml, inputs.ast, schedule)).toEqual([]);
        });
    });

    describe('a pause over the start', () => {
        // The pause covers the item's start: it opens no gap, so there is no part
        // to carry the delay. The item starts no earlier than engine C's date.
        const OVER_START = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:business

swimlane a "A"
  item v "V" duration:2w
  item w "W" duration:2w
    break after:v duration:3d
  item x "X" duration:1w
swimlane b "B"
  item lead "Lead" duration:2w
    break before:2w duration:1w
`;

        it('constrains the delayed item to start no earlier than engine C does', async () => {
            const { xml, task, inputs, schedule, lossy } = await exportSource(OVER_START);
            expect(iso(schedule.items.get('w')!.start)).toBe('2026-01-22');
            expect(task('W').notBefore).toBe('2026-01-22');
            // A lane-first item has no predecessor to carry a lag; it is constrained too.
            expect(task('Lead').notBefore).toBe(iso(schedule.items.get('lead')!.start));
            expect(task('V').notBefore).toBeUndefined();
            expect(task('X').notBefore).toBeUndefined();
            expect(xml).toContain('<ConstraintType>4</ConstraintType>');
            expect(startMismatches(xml, inputs.ast, schedule)).toEqual([]);
            expect(lossy.join('\n')).toContain('break-fixed (2)');
        });

        it('exports an item with no pause over its start without a constraint', async () => {
            const plain = await exportSource(OVER_START.replace(/ {4}break .*\n/g, ''));
            expect(plain.xml).not.toContain('ConstraintType');
            expect(plain.lossy.join('\n')).not.toContain('break-fixed');
        });

        it('constrains the first part of an item that also has a gap', async () => {
            const { task, tasks, xml, inputs, schedule } = await exportSource(`nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:business

swimlane a "A"
  item v "V" duration:2w
  item w "W" duration:4w
    break after:v duration:3d
    break after:1w duration:1w
`);
            const parts = tasks.filter((t) => t.name.startsWith('W '));
            expect(parts).toHaveLength(2);
            expect(task('W (part 1 of 2)').notBefore).toBe(
                iso(schedule.items.get('w')!.stretches![0].start),
            );
            expect(task('W (part 2 of 2)').notBefore).toBeUndefined();
            expect(startMismatches(xml, inputs.ast, schedule)).toEqual([]);
        });
    });

    for (const rel of ['examples/breaks.nowline', 'tests/break-anchors.nowline']) {
        it(`${rel}: every part, and what follows, starts where engine C starts it`, async () => {
            const file = path.join(REPO, rel);
            const { xml, inputs, schedule, tasks } = await exportSource(
                readFileSync(file, 'utf8'),
                file,
            );
            expect(tasks.some((t) => /\(part \d+ of \d+\)/.test(t.name))).toBe(true);
            expect(startMismatches(xml, inputs.ast, schedule)).toEqual([]);
            // Each item with a gap ends, in MS Project, where engine C ends it.
            const { working } = schedule.calendar;
            const starts = msProjectStarts(tasks, (iso) =>
                working.workingIndexOf(schedule.startDate, new Date(`${iso}T00:00:00Z`)),
            );
            let checked = 0;
            for (const item of itemsInTaskOrder(inputs.ast)) {
                const scheduled = schedule.byNode.get(item)!;
                if (!scheduled.stretches) continue;
                const count = scheduled.stretches.length;
                const lastPart = tasks.find(
                    (t) => t.name === `${item.title} (part ${count} of ${count})`,
                );
                expect(lastPart).toBeDefined();
                const end = starts.get(lastPart!.uid)! + lastPart!.workingDays;
                expect(working.workingIndexOf(schedule.startDate, scheduled.end)).toBe(end);
                checked++;
            }
            expect(checked).toBeGreaterThan(0);
        });
    }

    it('splits a gapless item at the wave it crosses, so later waves open on engine C dates', async () => {
        // specs/break.md Example 2: the first 5w are the last work in Foundations.
        const file = path.join(REPO, 'examples/breaks.nowline');
        const { tasks, task, xml, inputs, schedule } = await exportSource(
            readFileSync(file, 'utf8'),
            file,
        );
        expect(task('Wallet integration (part 1 of 2)').workingDays).toBe(35);
        expect(task('Wallet integration (part 2 of 2)').workingDays).toBe(28);
        expect(tasks.some((t) => t.name === 'Wallet integration')).toBe(false);
        expect(task('Wallet integration (part 2 of 2)').lags.size).toBe(0);
        expect(startMismatches(xml, inputs.ast, schedule)).toEqual([]);
    });
});

// `default item` (specs/dsl.md § Defaults) meets breaks: the capacity the
// default supplies sizes the work the parts split, and a default `labels:` is
// one dropped feature per item, not one per part.
describe('exportMsProjXml — default item on an item with breaks', () => {
    const SOURCE = `nowline v1

config

default item status:done labels:[x] capacity:2

roadmap r "R" start:2026-01-05 scale:1w calendar:full

label x "X"
size l effort:8w

swimlane a "A"
  item work "Work" size:l
    break after:2w duration:1w
  item next "Next" duration:1w
`;

    it('splits the capacity-divided work, and counts the default labels once', async () => {
        const { tasks, task, lossy, inputs, xml, schedule } = await exportSource(SOURCE);
        // 8w of effort at `capacity:2` is 4w of work: 2w, then 2w (full calendar).
        expect(task('Work (part 1 of 2)').workingDays).toBe(14);
        expect(task('Work (part 2 of 2)').workingDays).toBe(14);
        expect(tasks.filter((t) => t.name.startsWith('Work ')).length).toBe(2);
        expect(startMismatches(xml, inputs.ast, schedule)).toEqual([]);
        expect(lossy.join('\n')).toContain('labels (2)');
        expect(lossy.join('\n')).toContain('break-fixed (1)');
    });
});
