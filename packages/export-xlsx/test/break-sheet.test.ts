import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scheduleRoadmap } from '@nowline/layout';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { exportXlsx } from '../src/index.js';
import { buildExportInputs, FIXTURE, PINNED_DATE } from './helpers.js';

// Breaks in the XLSX export (specs/break.md §8): the Items sheet's Start, End,
// Duration and Wave, and the Breaks sheet.

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

async function workbook(source: string): Promise<ExcelJS.Workbook> {
    const inputs = await buildExportInputs(source, { today: PINNED_DATE });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await exportXlsx(inputs)));
    return wb;
}

/** A sheet's rows as objects keyed by header. */
function rows(sheet: ExcelJS.Worksheet): Array<Record<string, unknown>> {
    const headers = (sheet.getRow(1).values as unknown[]).slice(1) as string[];
    const out: Array<Record<string, unknown>> = [];
    sheet.eachRow((row, n) => {
        if (n === 1) return;
        const values = (row.values as unknown[]).slice(1);
        out.push(Object.fromEntries(headers.map((h, i) => [h, values[i] ?? ''])));
    });
    return out;
}

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : '');

const SOURCE = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

wave one "One"
wave two "Two"
wave three "Three"

anchor legal date:2026-03-02

swimlane web "Web"
  item search "Search rebuild" duration:6w wave:one
    break after:2w before:two
    break after:1w before:three
  item plain "Plain" duration:1w
swimlane ops "Ops"
  item warehouse "Warehouse" duration:5w
    break after:1w duration:1w
    break after:1w before:legal
    break after:30w duration:2w
  item wallet "Wallet" duration:4w wave:one
    break after:2w before:two
`;

describe('exportXlsx — items with breaks', () => {
    it('writes Start as the first stretch start, End as the last end, Duration as the work', async () => {
        const wb = await workbook(SOURCE);
        const items = rows(wb.getWorksheet('Items')!);
        const search = items.find((r) => r.ID === 'search')!;
        expect(iso(search.Start)).toBe('2026-01-05');
        const inputs = await buildExportInputs(SOURCE, { today: PINNED_DATE });
        const schedule = scheduleRoadmap(inputs.ast, inputs.resolved, { today: PINNED_DATE });
        const scheduled = schedule.items.get('search')!;
        expect(scheduled.stretches).toHaveLength(3);
        expect(iso(search['End (exclusive)'])).toBe(iso(scheduled.stretches!.at(-1)!.end));
        expect(search.Duration).toBe(42);
        // End - Start exceeds Duration: the pauses are elapsed time.
        const span =
            (new Date(iso(search['End (exclusive)'])).getTime() -
                new Date(iso(search.Start)).getTime()) /
            86_400_000;
        expect(span).toBeGreaterThan(42);
    });

    it('lists the distinct waves of the pieces, "; "-joined', async () => {
        const wb = await workbook(SOURCE);
        const items = rows(wb.getWorksheet('Items')!);
        expect(items.find((r) => r.ID === 'search')!.Wave).toBe('one; two; three');
        // A collapsed break that moves membership still lists both waves.
        expect(items.find((r) => r.ID === 'wallet')!.Wave).toBe('one; two');
        // A background item and an item without breaks read as before.
        expect(items.find((r) => r.ID === 'warehouse')!.Wave).toBe('');
        expect(items.find((r) => r.ID === 'plain')!.Wave).toBe('');
    });
});

describe('exportXlsx — the Breaks sheet', () => {
    it('is the last sheet, after Vocabulary, and only with a break', async () => {
        const withVocab = SOURCE.replace('anchor legal', 'label risk "Risk"\n\nanchor legal');
        const wb = await workbook(withVocab);
        const names = wb.worksheets.map((s) => s.name);
        expect(names.at(-1)).toBe('Breaks');
        expect(names.at(-2)).toBe('Labels, Sizes and Statuses');
        expect(names.slice(0, -1)).toEqual(
            (await workbook(withVocab.replace(/\n {4}break .*/g, ''))).worksheets.map(
                (s) => s.name,
            ),
        );
    });

    it('is absent without a break, and the workbook is unchanged by the feature', async () => {
        const wb = await workbook(FIXTURE);
        expect(wb.worksheets.map((s) => s.name)).not.toContain('Breaks');
    });

    it('has the documented columns', async () => {
        const wb = await workbook(SOURCE);
        const sheet = wb.getWorksheet('Breaks')!;
        expect((sheet.getRow(1).values as unknown[]).slice(1)).toEqual([
            'Item ID',
            'Item title',
            'Order',
            'Pause start',
            'Resume',
            'Pause (working days)',
            'After',
            'Before',
            'Duration (as written)',
            'Collapsed',
        ]);
    });

    it('writes one row per break in item order, with its pause and keys', async () => {
        const wb = await workbook(SOURCE);
        const all = rows(wb.getWorksheet('Breaks')!);
        expect(all.map((r) => `${r['Item ID']}#${r.Order}`)).toEqual([
            'search#1',
            'search#2',
            'warehouse#1',
            'warehouse#2',
            'warehouse#3',
            'wallet#1',
        ]);

        const search = all.filter((r) => r['Item ID'] === 'search');
        expect(search[0]['Item title']).toBe('Search rebuild');
        // 2w of work from Jan 5 to Jan 19, then wave two opens on Jan 19 plus the
        // gap to its start: the pause runs from the end of the first stretch to
        // the start of the second.
        expect(iso(search[0]['Pause start'])).toBe('2026-01-19');
        expect(search[0].After).toBe('2w');
        expect(search[0].Before).toBe('two');
        expect(search[0]['Duration (as written)']).toBe('');
        expect(search[0].Collapsed).toBe('no');
        expect(search[1].Collapsed).toBe('no');
        expect(search[1].Before).toBe('three');
        // The pause is the working days between the stop and the resume.
        const inputs = await buildExportInputs(SOURCE, { today: PINNED_DATE });
        const schedule = scheduleRoadmap(inputs.ast, inputs.resolved, { today: PINNED_DATE });
        const stretches = schedule.items.get('search')!.stretches!;
        expect(iso(search[0].Resume)).toBe(iso(stretches[1].start));
        expect(iso(search[1]['Pause start'])).toBe(iso(stretches[1].end));
        expect(iso(search[1].Resume)).toBe(iso(stretches[2].start));
        const days = (a: Date, b: Date) => (b.getTime() - a.getTime()) / 86_400_000;
        expect(search[0]['Pause (working days)']).toBe(days(stretches[0].end, stretches[1].start));

        const warehouse = all.filter((r) => r['Item ID'] === 'warehouse');
        expect(warehouse[0]['Duration (as written)']).toBe('1w');
        expect(warehouse[0]['Pause (working days)']).toBe(7);
        expect(iso(warehouse[0]['Pause start'])).toBe('2026-01-12');
        expect(iso(warehouse[0].Resume)).toBe('2026-01-19');
        expect(warehouse[1].After).toBe('1w');
        expect(warehouse[1].Before).toBe('legal');
        expect(iso(warehouse[1].Resume)).toBe('2026-03-02');
    });

    it('marks a collapsed break yes, with the dates and pause blank', async () => {
        const wb = await workbook(SOURCE);
        const all = rows(wb.getWorksheet('Breaks')!);
        // after:30w is past the end of the 5w of work.
        const never = all.find((r) => r['Item ID'] === 'warehouse' && r.Order === 3)!;
        expect(never.Collapsed).toBe('yes');
        expect(never['Pause start']).toBe('');
        expect(never.Resume).toBe('');
        expect(never['Pause (working days)']).toBe('');
        // The wallet's pause ends where Two opens, so it opens no gap.
        const wallet = all.find((r) => r['Item ID'] === 'wallet')!;
        expect(wallet.Collapsed).toBe('yes');
        expect(wallet['Pause start']).toBe('');
        expect(wallet.After).toBe('2w');
        expect(wallet.Before).toBe('two');
    });

    it('is on engine C dates for examples/breaks.nowline', async () => {
        const file = path.join(REPO, 'examples/breaks.nowline');
        const source = readFileSync(file, 'utf8');
        const inputs = await buildExportInputs(source, { today: PINNED_DATE, sourcePath: file });
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(Buffer.from(await exportXlsx(inputs)));
        const all = rows(wb.getWorksheet('Breaks')!);
        const schedule = scheduleRoadmap(inputs.ast, inputs.resolved, { today: PINNED_DATE });
        const search = schedule.items.get('search')!.stretches!;
        const rowsOf = (id: string) => all.filter((r) => r['Item ID'] === id);
        expect(iso(rowsOf('search')[0]['Pause start'])).toBe(iso(search[0].end));
        expect(iso(rowsOf('search')[1].Resume)).toBe(iso(search[2].start));
        expect(rowsOf('wallet')[0].Collapsed).toBe('yes');
        expect(rowsOf('observability')[0].Collapsed).toBe('no');
    });

    it('is deterministic', async () => {
        const inputs = await buildExportInputs(SOURCE, { today: PINNED_DATE });
        const a = await exportXlsx(inputs);
        const b = await exportXlsx(inputs);
        expect(createHash('sha256').update(a).digest('hex')).toBe(
            createHash('sha256').update(b).digest('hex'),
        );
    });
});

// `default item` (specs/dsl.md § Defaults) meets breaks: the Items row of a
// split item reads the default's status, labels and capacity.
describe('exportXlsx — default item on an item with breaks', () => {
    const DEFAULTED = `nowline v1

config

default item status:at-risk labels:[x] capacity:2

roadmap r "R" start:2026-01-05 scale:1w calendar:full

label x "X"
size l effort:8w

swimlane a "A"
  item work "Work" size:l
    break after:50% duration:1w
  item own "Own" duration:4w status:done labels:[]
    break after:1w duration:1w
`;

    it('lists the default status, labels and capacity-divided duration on the Items row', async () => {
        const wb = await workbook(DEFAULTED);
        const items = rows(wb.getWorksheet('Items')!);
        const work = items.find((r) => r.ID === 'work')!;
        const own = items.find((r) => r.ID === 'own')!;
        expect(work.Status).toBe('at-risk');
        expect(work.Labels).toBe('x');
        // 8w of effort at the default capacity of 2 is 4w of work.
        expect(work.Duration).toBe(28);
        expect(own.Status).toBe('done');
        expect(own.Labels).toBe('');
    });

    it('resolves the break offsets against the capacity-divided work', async () => {
        const wb = await workbook(DEFAULTED);
        const work = rows(wb.getWorksheet('Breaks')!).find((r) => r['Item ID'] === 'work')!;
        // 50% of 4w stops after 2w: the pause runs 01-19 to 01-26.
        expect(iso(work['Pause start'])).toBe('2026-01-19');
        expect(iso(work.Resume)).toBe('2026-01-26');
        expect(work.Collapsed).toBe('no');
    });
});

describe('exportXlsx — a pause over the start', () => {
    // `break after:v duration:3d` on `w` stops where `v` ends, which is where `w`
    // would start: no work precedes the pause, so it delays `w` and opens no gap.
    const OVER_START = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:business

swimlane a "A"
  item v "V" duration:2w
  item w "W" duration:2w
    break after:v duration:3d
    break after:30w duration:1w
`;

    it('lists the pause with its dates and Collapsed: no, though the item has one stretch', async () => {
        const wb = await workbook(OVER_START);
        const all = rows(wb.getWorksheet('Breaks')!);
        const pause = all.find((r) => r['Item ID'] === 'w' && r.Order === 1)!;
        // v ends on Monday 01-19; w would start then and is delayed three working days.
        expect(iso(pause['Pause start'])).toBe('2026-01-19');
        expect(iso(pause.Resume)).toBe('2026-01-22');
        expect(pause['Pause (working days)']).toBe(3);
        expect(pause.Collapsed).toBe('no');
        // The second break is past the work: it still reads as collapsed.
        const past = all.find((r) => r['Item ID'] === 'w' && r.Order === 2)!;
        expect(past.Collapsed).toBe('yes');
        expect(past['Pause start']).toBe('');
        // The item itself starts at the resume.
        const w = rows(wb.getWorksheet('Items')!).find((r) => r.ID === 'w')!;
        expect(iso(w.Start)).toBe('2026-01-22');
    });

    it('exposes breakWindows from the scheduler for an item with a single stretch', async () => {
        const inputs = await buildExportInputs(OVER_START, { today: PINNED_DATE });
        const w = scheduleRoadmap(inputs.ast, inputs.resolved, { today: PINNED_DATE }).items.get(
            'w',
        )!;
        expect(w.stretches).toBeUndefined();
        expect(w.breakWindows?.map((win) => win?.overStart)).toEqual([true, undefined]);
    });
});

describe('exportXlsx — a pause starts on the first working day not worked', () => {
    const WEEKDAYS = `nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:business

swimlane a "A"
  item work "Work" duration:4w
    break after:1w duration:2w
`;

    it('starts the pause on the Monday after work that stopped on a Friday', async () => {
        const wb = await workbook(WEEKDAYS);
        const pause = rows(wb.getWorksheet('Breaks')!)[0];
        // Work ran Mon 01-05 to Fri 01-09; the exclusive end is Saturday 01-10.
        expect(iso(pause['Pause start'])).toBe('2026-01-12');
        expect(iso(pause.Resume)).toBe('2026-01-26');
        expect(pause['Pause (working days)']).toBe(10);
    });

    it('is unchanged on a full calendar', async () => {
        const wb = await workbook(WEEKDAYS.replace('calendar:business', 'calendar:full'));
        const pause = rows(wb.getWorksheet('Breaks')!)[0];
        expect(iso(pause['Pause start'])).toBe('2026-01-12');
        expect(iso(pause.Resume)).toBe('2026-01-26');
        expect(pause['Pause (working days)']).toBe(14);
    });
});

describe('exportXlsx — the Wave column lists the waves the work is in', () => {
    it('does not list a wave a break names after all the work', async () => {
        const wb = await workbook(`nowline v1

roadmap r "R" start:2026-01-05 scale:1w calendar:full

wave foundations "Foundations"
wave launch "Launch"

swimlane a "A"
  item x "X" duration:4w wave:foundations
    break after:10w before:launch
  item y "Y" duration:2w wave:launch
`);
        const items = rows(wb.getWorksheet('Items')!);
        expect(items.find((r) => r.ID === 'x')!.Wave).toBe('foundations');
    });
});
