import { scheduleRoadmap } from '@nowline/layout';
import { describe, expect, it } from 'vitest';
import { exportMermaid } from '../src/index.js';
import { buildExportInputs } from './helpers.js';

// `after:` a group or a parallel (specs/scheduler-unification.md, Known open
// gaps). Neither is a Mermaid task, and Mermaid starts a task whose `after`
// names an unknown id on the day the chart renders, so the exporter writes
// the tasks that end the container: a group's last child, every parallel
// track. Mermaid's `after a b` starts at the latest of them.
//
// A lane item that follows a parallel chains the same way: after every
// track's end, not just the last track's, so a long first track holds it.
//
// Declared `after:` joins the lane chain instead of replacing it: engine C
// starts an item at `max(prevEnd, ...after)`, and so does a group's or a
// parallel's own `after:` for its first children.

const FIXTURE = `nowline v1

roadmap containers "Containers" start:2026-03-02

swimlane build "Build"
  parallel p "P"
    item fast "Fast" duration:1w
    group slow "Slow"
      item s1 "S1" duration:1w
      item s2 "S2" duration:3w
    item mid "Mid" duration:2w

swimlane polish "Polish"
  group g "G"
    item g1 "G1" duration:1w
    parallel q "Q"
      item q1 "Q1" duration:1w
      item "Q Two" duration:2w

swimlane follow "Follow"
  item wait-p "Wait P" duration:1w after:p

swimlane later "Later"
  item wait-g "Wait G" duration:1w after:g

swimlane last "Last"
  item wait-both "Wait Both" duration:1w after:[g, mid]

swimlane chain "Chain"
  item c0 "C0" duration:1w
  parallel cp "CP"
    item long "Long" duration:4w
    group cg "CG"
      item cg1 "CG1" duration:1w
      item cg2 "CG2" duration:1w
    item short "Short" duration:1w
  item after-cp "After CP" duration:1w

swimlane inner "Inner"
  group ig "IG"
    parallel ip "IP"
      item i-long "I Long" duration:3w
      item i-short "I Short" duration:1w
    item i-next "I Next" duration:1w

swimlane outer "Outer"
  group og "OG"
    item o0 "O0" duration:1w
    parallel op "OP"
      item o-long "O Long" duration:3w
      item o-short "O Short" duration:1w
  item o-after "O After" duration:1w

swimlane source "Source"
  item k "K" duration:1w

swimlane own "Own"
  item own-long "Own Long" duration:4w
  item own-x "Own X" duration:1w after:k

swimlane post "Post"
  parallel pp "PP"
    item pp-long "PP Long" duration:3w
    item pp-short "PP Short" duration:1w
  item pp-x "PP X" duration:1w after:k

swimlane boxed "Boxed"
  item b0 "B0" duration:1w
  group bg "BG" after:pp
    item bg1 "BG1" duration:1w
    item bg2 "BG2" duration:1w

swimlane boxed-par "Boxed Par"
  item b1 "B1" duration:1w
  parallel bp "BP" after:own-long
    item bp1 "BP1" duration:1w
    item bp2 "BP2" duration:2w

swimlane dated "Dated"
  group dg "DG" after:[2026-04-06, k]
    item dg1 "DG1" duration:1w

milestone mp "MP" after:p
milestone mg "MG" after:g
`;

const STATUS_KEYWORDS = new Set(['done', 'active', 'crit', 'milestone']);

interface MermaidTask {
    id: string;
    start: string;
    days: number;
}

/** Every `id, start, duration` task line of the gantt block. */
function parseTasks(md: string): MermaidTask[] {
    const out: MermaidTask[] = [];
    for (const line of md.split('\n')) {
        const m = /^ {4}[^:]* :(.*)$/.exec(line);
        if (!m) continue;
        const fields = m[1].split(',').map((f) => f.trim());
        while (fields.length > 0 && STATUS_KEYWORDS.has(fields[0])) fields.shift();
        if (fields.length !== 3) continue;
        out.push({ id: fields[0], start: fields[1], days: Number.parseFloat(fields[2]) });
    }
    return out;
}

/** Every id named in an `after` start token. */
function afterIds(tasks: readonly MermaidTask[]): string[] {
    return tasks.flatMap((t) => (t.start.startsWith('after ') ? t.start.slice(6).split(' ') : []));
}

describe('exportMermaid — after: a group or a parallel', () => {
    it('references only declared task ids', async () => {
        const tasks = parseTasks(exportMermaid(await buildExportInputs(FIXTURE)));
        const declared = new Set(tasks.map((t) => t.id));
        expect(afterIds(tasks).filter((id) => !declared.has(id))).toEqual([]);
    });

    it("expands a parallel to every track's end and a group to its last child's", async () => {
        const tasks = parseTasks(exportMermaid(await buildExportInputs(FIXTURE)));
        const startOf = (id: string) => tasks.find((t) => t.id === id)!.start;
        expect(startOf('wait-p')).toBe('after fast s2 mid');
        expect(startOf('mp')).toBe('after fast s2 mid');
        // g's last child is the parallel q: its tracks, an unnamed one by slug.
        expect(startOf('wait-g')).toBe('after q1 q-two');
        expect(startOf('mg')).toBe('after q1 q-two');
        expect(startOf('wait-both')).toBe('after q1 q-two mid');
    });

    it("chains a lane item after a parallel to every track's end", async () => {
        const tasks = parseTasks(exportMermaid(await buildExportInputs(FIXTURE)));
        const startOf = (id: string) => tasks.find((t) => t.id === id)!.start;
        // Each track still starts from the lane cursor on entry.
        expect(startOf('long')).toBe('after c0');
        expect(startOf('cg1')).toBe('after c0');
        expect(startOf('short')).toBe('after c0');
        // A group track ends at its last child.
        expect(startOf('after-cp')).toBe('after long cg2 short');
        // A parallel inside a group, followed in the group and in the lane.
        expect(startOf('i-next')).toBe('after i-long i-short');
        expect(startOf('o-after')).toBe('after o-long o-short');
    });

    it('keeps the lane chain when an item declares its own after:', async () => {
        const tasks = parseTasks(exportMermaid(await buildExportInputs(FIXTURE)));
        const startOf = (id: string) => tasks.find((t) => t.id === id)!.start;
        expect(startOf('own-x')).toBe('after k own-long');
        // Right after a parallel: every track's end, not only the declared id.
        expect(startOf('pp-x')).toBe('after k pp-long pp-short');
        // A lane leader has no chain, so its `after:` stands alone.
        expect(startOf('wait-p')).toBe('after fast s2 mid');
    });

    it("joins a group's or a parallel's own after: to its first children", async () => {
        const tasks = parseTasks(exportMermaid(await buildExportInputs(FIXTURE)));
        const startOf = (id: string) => tasks.find((t) => t.id === id)!.start;
        expect(startOf('bg1')).toBe('after b0 pp-long pp-short');
        expect(startOf('bg2')).toBe('after bg1');
        // Every track of the parallel starts from the joined entry.
        expect(startOf('bp1')).toBe('after b1 own-long');
        expect(startOf('bp2')).toBe('after b1 own-long');
        // An inline date names no task, so only the id joins.
        expect(startOf('dg1')).toBe('after k');
    });

    it("starts the dependents on engine C's day, the date the xlsx export writes", async () => {
        const inputs = await buildExportInputs(FIXTURE);
        const tasks = parseTasks(exportMermaid(inputs));
        const schedule = scheduleRoadmap(inputs.ast, inputs.resolved, { today: inputs.today });
        const { working } = schedule.calendar;
        // Mermaid's own reading, in working days (the chart excludes weekends):
        // a date starts on its day, `after a b` at the latest end it names.
        const byId = new Map(tasks.map((t) => [t.id, t]));
        const end = (t: MermaidTask): number => start(t) + t.days;
        const start = (t: MermaidTask): number =>
            t.start.startsWith('after ')
                ? Math.max(...afterIds([t]).map((id) => end(byId.get(id)!)))
                : working.workingIndexOf(schedule.startDate, new Date(`${t.start}T00:00:00Z`));
        const mermaidDate = (id: string) =>
            working.dateAtWorkingIndex(schedule.startDate, start(byId.get(id)!)).toISOString();
        for (const id of [
            'wait-p',
            'wait-g',
            'wait-both',
            'after-cp',
            'i-next',
            'o-after',
            'own-x',
            'pp-x',
            'bg1',
            'bg2',
            'bp1',
            'bp2',
        ]) {
            expect(mermaidDate(id)).toBe(schedule.items.get(id)!.start.toISOString());
        }
        for (const id of ['mp', 'mg']) {
            expect(mermaidDate(id)).toBe(schedule.milestones.get(id)!.toISOString());
        }
        expect(mermaidDate('wait-p')).toBe('2026-03-30T00:00:00.000Z');
        // c0's week plus the four-week first track, not the one-week last one.
        expect(mermaidDate('after-cp')).toBe('2026-04-06T00:00:00.000Z');
        // The four-week item before it, not k's one week.
        expect(mermaidDate('own-x')).toBe('2026-03-30T00:00:00.000Z');
        expect(mermaidDate('pp-x')).toBe('2026-03-23T00:00:00.000Z');
        // The group waits for pp's three weeks, past b0's one.
        expect(mermaidDate('bg1')).toBe('2026-03-23T00:00:00.000Z');
        // The parallel waits for own-long's four weeks, past b1's one.
        expect(mermaidDate('bp1')).toBe('2026-03-30T00:00:00.000Z');
    });
});

describe('exportMermaid — a parallel nested in a parallel', () => {
    const NESTED = `nowline v1

roadmap nested "Nested" start:2026-03-02

swimlane source "Source"
  item x "X" duration:2w

swimlane build "Build"
  item k0 "K0" duration:1w
  parallel outer
    item a "A" duration:1w
    parallel inner after:x
      item b "B" duration:2w
      item c "C" duration:3w
  item join "Join" duration:1w
`;

    it("writes the inner block's tracks from the outer entry and its own after:", async () => {
        const tasks = parseTasks(exportMermaid(await buildExportInputs(NESTED)));
        const byId = new Map(tasks.map((t) => [t.id, t]));
        expect(byId.get('a')?.start).toBe('after k0');
        for (const id of ['b', 'c']) expect(byId.get(id)?.start).toBe('after k0 x');
        expect(byId.get('join')?.start.split(' ').slice(1).sort()).toEqual(['a', 'b', 'c']);
    });
});
