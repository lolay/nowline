import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ItemDeclaration, NowlineFile } from '@nowline/core';
import { type RoadmapSchedule, scheduleRoadmap } from '@nowline/layout';
import { describe, expect, it } from 'vitest';
import { exportMermaid } from '../src/index.js';
import { buildExportInputs, SIMPLE_FIXTURE } from './helpers.js';

// An item with a gap becomes one Gantt task per stretch (specs/break.md §8).

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const TODAY = new Date(Date.UTC(2026, 1, 9));

async function exportSource(source: string, sourcePath?: string) {
    const inputs = await buildExportInputs(source, { today: TODAY, sourcePath });
    const schedule = scheduleRoadmap(inputs.ast, inputs.resolved, { today: TODAY });
    return { inputs, schedule, md: exportMermaid(inputs) };
}

/** The gantt task lines of `md`, `Title :status, id, start, duration` split into fields. */
function taskLines(md: string): Array<{ title: string; id: string; start: string; days: number }> {
    const out: Array<{ title: string; id: string; start: string; days: number }> = [];
    for (const line of md.split('\n')) {
        const m = /^ {4}(.+?) :(.*)$/.exec(line);
        if (!m || line.startsWith('    section') || line.startsWith('    title')) continue;
        const fields = m[2].split(',').map((f) => f.trim());
        if (fields[0] === 'milestone') continue;
        const [id, start, duration] = fields.slice(-3);
        out.push({ title: m[1], id, start, days: Number.parseFloat(duration) });
    }
    return out;
}

/** Every item in lane order, as the export writes them. */
function itemsInOrder(ast: NowlineFile): ItemDeclaration[] {
    const out: ItemDeclaration[] = [];
    const walk = (nodes: readonly { $type: string }[]): void => {
        for (const node of nodes) {
            if (node.$type === 'ItemDeclaration') out.push(node as ItemDeclaration);
            else if (node.$type === 'GroupBlock' || node.$type === 'ParallelBlock') {
                walk((node as unknown as { content: { $type: string }[] }).content);
            }
        }
    };
    for (const entry of ast.roadmapEntries) {
        if (entry.$type === 'SwimlaneDeclaration') walk(entry.content);
    }
    return out;
}

/**
 * Mermaid's own scheduling, enough of it to check an export: a task starts
 * on its `YYYY-MM-DD` or at the latest end of the tasks it is `after`, and
 * lasts its days in working days. Returns each task's start and end as
 * working-day indices from the project start, by id.
 */
function mermaidDays(md: string, schedule: RoadmapSchedule): Map<string, [number, number]> {
    const { working } = schedule.calendar;
    const dayOf = (iso: string): number =>
        working.workingIndexOf(schedule.startDate, new Date(`${iso}T00:00:00Z`));
    const spans = new Map<string, [number, number]>();
    const lines: Array<{ id: string; start: string; days: number }> = [];
    for (const line of md.split('\n')) {
        const m = /^ {4}(.+?) :(.*)$/.exec(line);
        if (!m || /^ {4}(section|title)/.test(line)) continue;
        const fields = m[2].split(',').map((f) => f.trim());
        const [id, start, duration] = fields.slice(-3);
        lines.push({ id, start, days: Number.parseFloat(duration) });
    }
    // Tasks may name later ids in `after`, so settle in passes.
    for (let pass = 0; pass < lines.length + 1; pass++) {
        for (const { id, start, days } of lines) {
            let from: number;
            if (start.startsWith('after ')) {
                const ends = start
                    .slice(6)
                    .split(' ')
                    .map((dep) => spans.get(dep)?.[1] ?? 0);
                from = Math.max(...ends);
            } else {
                from = dayOf(start);
            }
            spans.set(id, [from, from + days]);
        }
    }
    return spans;
}

const iso = (d: Date): string => d.toISOString().slice(0, 10);

/** Every part of every item, and each item's successor, starts where engine C starts it. */
function expectEngineCDates(md: string, ast: NowlineFile, schedule: RoadmapSchedule): void {
    const { working } = schedule.calendar;
    const spans = mermaidDays(md, schedule);
    const dateOf = (index: number): string =>
        iso(working.dateAtWorkingIndex(schedule.startDate, index));
    const tasks = taskLines(md);
    // The non-milestone task lines after the Waves and Anchors sections are the items'.
    let cursor = 0;
    for (const item of itemsInOrder(ast)) {
        const scheduled = schedule.byNode.get(item)!;
        const parts = scheduled.stretches ?? [{ start: scheduled.start, days: scheduled.days }];
        parts.forEach((part, k) => {
            const task = tasks[cursor + k];
            expect(task, `${item.name} part ${k + 1}`).toBeDefined();
            expect(dateOf(spans.get(task.id)![0]), `${item.name} part ${k + 1} start`).toBe(
                iso(part.start),
            );
        });
        cursor += parts.length;
    }
    expect(cursor).toBe(tasks.length);
}

describe('exportMermaid — items with breaks', () => {
    it('writes one task per stretch, titled (k/N), with ids {id}-1 to {id}-N', async () => {
        const { md } = await exportSource(
            readFileSync(path.join(REPO, 'tests/break-anchors.nowline'), 'utf8'),
        );
        expect(md).toContain('Warehouse migration (1/3) :active, warehouse-1, 2026-01-05, 14d');
        expect(md).toContain('Warehouse migration (2/3) :active, warehouse-2, 2026-02-23, 14d');
        expect(md).toContain('Warehouse migration (3/3) :active, warehouse-3, 2026-04-13, 7d');
        expect(md).not.toMatch(/, warehouse,/);
    });

    it('starts the first part as the item would, and later parts on engine C dates', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane a "A"
  item gate "Gate" duration:1w
  item work "Work" duration:4w after:gate
    break after:1w duration:2w
`;
        const { md } = await exportSource(source);
        expect(md).toContain('Work (1/2) :work-1, after gate, 7d');
        expect(md).toContain('Work (2/2) :work-2, 2026-02-02, 21d');
    });

    it('resolves the item id to its last part for after and the lane chain', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane a "A"
  item split "Split" duration:4w
    break after:1w duration:1w
  item next "Next" duration:1w
swimlane b "B"
  item other "Other" duration:1w after:split
  group g "G"
    item inside "Inside" duration:1w
  item tail "Tail" duration:1w after:g
`;
        const { md } = await exportSource(source);
        expect(md).toContain('Next :next, after split-2, ');
        expect(md).toContain('Other :other, after split-2, ');
        expect(md).not.toMatch(/after split[ ,]/);
    });

    it('chains a group and a parallel after an item with a gap through its last part', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane a "A"
  group g "G"
    item one "One" duration:2w
      break after:1w duration:1w
  item tail "Tail" duration:1w after:g
swimlane b "B"
  parallel p "P"
    item p1 "P1" duration:2w
      break after:1w duration:1w
    item p2 "P2" duration:1w
  item join "Join" duration:1w
`;
        const { md } = await exportSource(source);
        expect(md).toContain('Tail :tail, after one-2, ');
        expect(md).toContain('Join :join, after p1-2 p2, ');
    });

    it('counts each pause once as break-fixed, absent when zero', async () => {
        const anchors = await exportSource(
            readFileSync(path.join(REPO, 'tests/break-anchors.nowline'), 'utf8'),
        );
        // Warehouse has two pauses.
        expect(anchors.md).toContain('break-fixed (2)');
        const plain = await exportSource(SIMPLE_FIXTURE);
        expect(plain.md).not.toContain('break-fixed');
    });

    it('carries the status on every part and drops owner and description once per item', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

person sam "Sam"

swimlane a "A"
  item x "X" duration:4w status:done owner:sam
    description "Notes"
    break after:1w duration:1w
    break after:1w duration:1w
`;
        const { md } = await exportSource(source);
        expect(md.match(/:done, x-\d/g)).toHaveLength(3);
        expect(md).toContain('%% owner (1), description (1), break-fixed (2)');
    });

    it('keeps part ids clear of other items', async () => {
        const source = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane a "A"
  item "Plan"  duration:4w
    break after:1w duration:1w
  item "Plan 1" duration:1w
  item "Plan" duration:1w
`;
        const { md } = await exportSource(source);
        const ids = taskLines(md).map((t) => t.id);
        expect(new Set(ids).size).toBe(ids.length);
    });

    it('exports a file without a gap exactly as before', async () => {
        const plain = await exportSource(SIMPLE_FIXTURE);
        expect(plain.md).not.toMatch(/\(\d\/\d\)/);
        // A break that stops at the end of the work collapses: one plain task,
        // the same output as the item with no break at all.
        const source = (breakLine: string) => `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

swimlane a "A"
  item x "X" duration:2w
${breakLine}  item y "Y" duration:1w
`;
        const collapsed = await exportSource(source('    break after:2w duration:1w\n'));
        const none = await exportSource(source(''));
        expect(collapsed.md).toBe(none.md);
        expect(collapsed.md).toContain('X :x, 2026-01-05, 14d');
        expect(collapsed.md).not.toContain('break-fixed');
    });

    // A pause over the item's start delays the item and opens no gap: no part to
    // carry the delay, so the first task takes engine C's date (specs/break.md §8).
    describe('a pause over the start', () => {
        const OVER_START = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:business

swimlane a "A"
  item v "V" duration:2w
  item w "W" duration:2w
    break after:v duration:3d
  item x "X" duration:1w
`;

        it('starts the item where engine C does, not right after its predecessor', async () => {
            const { md, schedule, inputs } = await exportSource(OVER_START);
            const w = schedule.items.get('w')!;
            // 2026-01-19 is v's end; the pause pushes w three working days on.
            expect(iso(w.start)).toBe('2026-01-22');
            expect(md).toContain('W :w, 2026-01-22, 10d');
            expect(md).not.toContain('W :w, after v');
            expectEngineCDates(md, inputs.ast, schedule);
            // X still follows W.
            expect(md).toContain('X :x, after w, 5d');
        });

        it('counts the fixed pause as break-fixed', async () => {
            const { md } = await exportSource(OVER_START);
            expect(md).toContain('break-fixed (1)');
        });

        it('leaves an item with no pause over its start as it was', async () => {
            const plain = await exportSource(
                OVER_START.replace('    break after:v duration:3d\n', ''),
            );
            expect(plain.md).toContain('W :w, after v, 10d');
            expect(plain.md).not.toContain('break-fixed');
        });

        it('tests/break-collapse.nowline: every item lands on engine C dates', async () => {
            const file = path.join(REPO, 'tests/break-collapse.nowline');
            const { inputs, schedule, md } = await exportSource(readFileSync(file, 'utf8'), file);
            expectEngineCDates(md, inputs.ast, schedule);
        });
    });

    for (const rel of ['examples/breaks.nowline', 'tests/break-anchors.nowline']) {
        it(`${rel}: every part, and what follows, lands on engine C's dates`, async () => {
            const file = path.join(REPO, rel);
            const { inputs, schedule, md } = await exportSource(readFileSync(file, 'utf8'), file);
            expectEngineCDates(md, inputs.ast, schedule);
        });
    }
});

// `default item` (specs/dsl.md § Defaults) meets breaks: the status and the
// capacity the default supplies reach every part of a split item.
describe('exportMermaid — default item on an item with breaks', () => {
    const SOURCE = `nowline v1

config

default item status:done labels:[x] capacity:2

roadmap r "R" start:2026-01-05 scale:1w calendar:full

label x "X"
size l effort:8w

swimlane a "A"
  item work "Work" size:l
    break after:2w duration:1w
  item own "Own" duration:2w status:in-progress labels:[]
    break after:1w duration:1w
`;

    it('gives every part the default status, and counts the default labels once per item', async () => {
        const { md } = await exportSource(SOURCE);
        expect(md).toContain('Work (1/2) :done, work-1,');
        expect(md).toContain('Work (2/2) :done, work-2,');
        expect(md).toContain('Own (1/2) :active, own-1,');
        expect(md).toContain('Own (2/2) :active, own-2,');
        // `labels:` once for `work`; `own` opts out with `labels:[]`.
        expect(md).toMatch(/labels \(1\)/);
    });

    it('splits the 8w of effort at the default capacity: 4w of work, stops after 2w', async () => {
        const { md, inputs, schedule } = await exportSource(SOURCE);
        expect(md).toContain('Work (1/2) :done, work-1, 2026-01-05, 14d');
        expect(md).toContain('Work (2/2) :done, work-2, 2026-01-26, 14d');
        expect(
            taskLines(md)
                .filter((t) => t.id.startsWith('work-'))
                .map((t) => t.days),
        ).toEqual([14, 14]);
        expectEngineCDates(md, inputs.ast, schedule);
    });
});

// A break can move an item wholly into a later wave without a visible gap.
describe('exportMermaid — a break that moves a whole item into a later wave', () => {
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

    it("writes one task on engine C's dates, after the wave it is in", async () => {
        const { md, inputs, schedule } = await exportSource(SOURCE);
        expect(schedule.items.get('x')!.waves).toEqual(['two']);
        expect(schedule.items.get('x')!.stretches).toBeUndefined();
        const xs = taskLines(md).filter((t) => t.id === 'x');
        expect(xs).toHaveLength(1);
        expectEngineCDates(md, inputs.ast, schedule);
        expect(md).toContain(
            `:milestone, one, ${schedule.waves!.get('one')!.end.toISOString().slice(0, 10)}`,
        );
    });
});

// Part ids are generated; explicit ids stay as written (specs/break.md decision 49).
describe('exportMermaid — part ids that collide with explicit ids', () => {
    const HEAD = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

`;
    const SPLIT = `  item plan "Plan" duration:4w
    break after:2w duration:2w
`;
    const OTHER = '  item plan-1 "Other" duration:1w\n';
    const NEXT = '  item next "Next" duration:1w after:plan-1\n';
    const ids = (md: string): string[] => taskLines(md).map((t) => t.id);

    async function check(body: string) {
        const { md } = await exportSource(`${HEAD}${body}`);
        expect(new Set(ids(md)).size).toBe(ids(md).length);
        return { md };
    }

    it('moves the parts, not the explicit id, when declared first', async () => {
        const { md } = await check(`swimlane a "A"\n${SPLIT}${OTHER}${NEXT}`);
        expect(md).toContain('Plan (1/2) :plan-part1,');
        expect(md).toContain('Plan (2/2) :plan-part2,');
        expect(md).toContain('Other :');
        expect(md).toMatch(/Other :(?:[^\n]*, )?plan-1,/);
        expect(md).toMatch(/Next :[^\n]*after plan-1\b/);
    });

    it('moves the parts when the explicit id is declared first', async () => {
        const { md } = await check(`swimlane a "A"\n${OTHER}${SPLIT}${NEXT}`);
        expect(md).toContain('Plan (1/2) :plan-part1,');
        expect(md).toMatch(/Other :(?:[^\n]*, )?plan-1,/);
    });

    it('resolves after:plan to the last allocated part', async () => {
        const { md } = await check(
            `swimlane a "A"\n${SPLIT}${OTHER}  item z "Z" duration:1w after:plan\n`,
        );
        expect(md).toMatch(/Z :[^\n]*after plan-part2\b/);
    });

    it('avoids a wave id and a milestone id', async () => {
        const { md } = await check(
            `wave plan-1 "W"\nwave plan-part1 "W2"\nswimlane a "A"\n  item plan "Plan" duration:4w wave:plan-1\n    break after:2w duration:2w\nmilestone plan-part2 "M" after:plan\n`,
        );
        expect(md).toMatch(/Plan \(1\/2\) :[^\n]*plan-part_1,/);
        expect(ids(md).filter((i) => i === 'plan-part_1')).toHaveLength(1);
    });

    it('keeps {id}-k when nothing collides', async () => {
        const { md } = await check(`swimlane a "A"\n${SPLIT}`);
        expect(md).toContain('Plan (1/2) :plan-1,');
        expect(md).toContain('Plan (2/2) :plan-2,');
    });
});
