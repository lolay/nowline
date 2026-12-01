import { describe, expect, it, vi } from 'vitest';
import { minutesToMsProjDuration } from '../src/duration.js';
import { exportMsProjXml } from '../src/index.js';
import { buildExportInputs, SIMPLE_FIXTURE } from './helpers.js';

const STARTED_FIXTURE = `nowline v1

roadmap started "Started" start:2026-03-02

swimlane build "Build"
  item design "Design" duration:1w
  item ship "Ship" duration:3d after:design

milestone launch "Launch" date:2026-03-16 after:[ship]
`;

describe('exportMsProjXml — basic structure', () => {
    it('emits a well-formed XML prologue + Project root', async () => {
        const inputs = await buildExportInputs(SIMPLE_FIXTURE);
        const xml = exportMsProjXml(inputs, { onLossy: () => {} });
        expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>')).toBe(
            true,
        );
        expect(xml).toContain('<Project xmlns="http://schemas.microsoft.com/project">');
        expect(xml.endsWith('</Project>')).toBe(true);
    });

    it('emits the Standard calendars block with fixed UIDs', async () => {
        const inputs = await buildExportInputs(SIMPLE_FIXTURE);
        const xml = exportMsProjXml(inputs, { onLossy: () => {} });
        expect(xml).toContain('<Calendars>');
        expect(xml).toContain('<Name>Standard</Name>');
        expect(xml).toContain('<UID>1</UID>');
        expect(xml).toContain('<UID>2</UID>');
        expect(xml).toContain('<IsBaseCalendar>1</IsBaseCalendar>');
    });

    it('every Task has a UID', async () => {
        const inputs = await buildExportInputs(SIMPLE_FIXTURE);
        const xml = exportMsProjXml(inputs, { onLossy: () => {} });
        const tasks = xml.match(/<Task>[\s\S]*?<\/Task>/g) ?? [];
        expect(tasks.length).toBeGreaterThan(0);
        for (const task of tasks) {
            expect(task).toMatch(/<UID>\d+<\/UID>/);
        }
    });

    it('milestones get Milestone=1 + Duration=PT0', async () => {
        const inputs = await buildExportInputs(SIMPLE_FIXTURE);
        const xml = exportMsProjXml(inputs, { onLossy: () => {} });
        const tasks = xml.match(/<Task>[\s\S]*?<\/Task>/g) ?? [];
        const doneTask = tasks.find((t) => t.includes('<Name>Done</Name>'));
        expect(doneTask).toBeDefined();
        expect(doneTask!).toContain('<Milestone>1</Milestone>');
        expect(doneTask!).toContain('<Duration>PT0H0M0S</Duration>');
    });

    it('swimlanes become summary tasks', async () => {
        const inputs = await buildExportInputs(SIMPLE_FIXTURE);
        const xml = exportMsProjXml(inputs, { onLossy: () => {} });
        const tasks = xml.match(/<Task>[\s\S]*?<\/Task>/g) ?? [];
        const lane = tasks.find((t) => t.includes('<Name>Build</Name>'));
        expect(lane).toBeDefined();
        expect(lane!).toContain('<Summary>1</Summary>');
    });

    it('items inside swimlanes get OutlineLevel ≥ 2', async () => {
        const inputs = await buildExportInputs(SIMPLE_FIXTURE);
        const xml = exportMsProjXml(inputs, { onLossy: () => {} });
        const tasks = xml.match(/<Task>[\s\S]*?<\/Task>/g) ?? [];
        const design = tasks.find((t) => t.includes('<Name>Design</Name>'));
        expect(design).toBeDefined();
        expect(design!).toMatch(/<OutlineLevel>2<\/OutlineLevel>/);
    });

    it('after-dependencies become PredecessorLink Type=1 (FS)', async () => {
        const inputs = await buildExportInputs(SIMPLE_FIXTURE);
        const xml = exportMsProjXml(inputs, { onLossy: () => {} });
        expect(xml).toContain('<PredecessorLink>');
        expect(xml).toContain('<Type>1</Type>');
    });

    it('milestone predecessors come from after: not depends:', async () => {
        // The "Done" milestone has after:[ship]; its PredecessorLink must
        // resolve to the UID for the "Ship" task, not be empty.
        const inputs = await buildExportInputs(SIMPLE_FIXTURE);
        const xml = exportMsProjXml(inputs, { onLossy: () => {} });
        const tasks = xml.match(/<Task>[\s\S]*?<\/Task>/g) ?? [];
        const doneTask = tasks.find((t) => t.includes('<Name>Done</Name>'));
        expect(doneTask).toBeDefined();
        // "Done" milestone must carry a PredecessorLink (from after:[ship]).
        expect(doneTask!).toContain('<PredecessorLink>');
    });

    it('owners become Resources + Assignments', async () => {
        const inputs = await buildExportInputs(SIMPLE_FIXTURE);
        const xml = exportMsProjXml(inputs, { onLossy: () => {} });
        expect(xml).toContain('<Resources>');
        expect(xml).toContain('<Name>Sam Chen</Name>');
        expect(xml).toContain('<Assignments>');
    });
});

describe('exportMsProjXml — determinism', () => {
    it('two calls produce identical bytes', async () => {
        const inputs = await buildExportInputs(SIMPLE_FIXTURE, {
            today: new Date('2026-01-05T00:00:00Z'),
        });
        const a = exportMsProjXml(inputs, { onLossy: () => {} });
        const b = exportMsProjXml(inputs, { onLossy: () => {} });
        expect(a).toBe(b);
    });

    it('respects an explicit startDate', async () => {
        const inputs = await buildExportInputs(SIMPLE_FIXTURE);
        const xml = exportMsProjXml(inputs, { startDate: '2026-06-15', onLossy: () => {} });
        expect(xml).toContain('<StartDate>2026-06-15T08:00:00</StartDate>');
    });

    it('defaults StartDate to the roadmap start:, the same anchor as its tasks', async () => {
        const inputs = await buildExportInputs(STARTED_FIXTURE);
        const xml = exportMsProjXml(inputs, { onLossy: () => {} });
        expect(xml).toContain('<StartDate>2026-03-02T08:00:00</StartDate>');
        const starts = [...xml.matchAll(/<Start>(\d{4}-\d{2}-\d{2})T/g)].map((m) => m[1]);
        expect(starts.length).toBeGreaterThan(0);
        for (const start of starts) {
            expect(start >= '2026-03-02').toBe(true);
        }
    });

    it('defaults StartDate to today when the roadmap has no start:', async () => {
        const inputs = await buildExportInputs(SIMPLE_FIXTURE, {
            today: new Date('2026-04-06T00:00:00Z'),
        });
        const xml = exportMsProjXml(inputs, { onLossy: () => {} });
        expect(xml).toContain('<StartDate>2026-04-06T08:00:00</StartDate>');
    });

    it('an explicit startDate wins over the roadmap start:', async () => {
        const inputs = await buildExportInputs(STARTED_FIXTURE);
        const xml = exportMsProjXml(inputs, { startDate: '2026-06-15', onLossy: () => {} });
        expect(xml).toContain('<StartDate>2026-06-15T08:00:00</StartDate>');
        expect(xml).not.toContain('<StartDate>2026-03-02');
    });

    it('rejects malformed startDate', async () => {
        const inputs = await buildExportInputs(SIMPLE_FIXTURE);
        expect(() =>
            exportMsProjXml(inputs, { startDate: 'not-a-date', onLossy: () => {} }),
        ).toThrow();
    });
});

describe('exportMsProjXml — lossy summary', () => {
    it('reports labels + description drops via the onLossy hook', async () => {
        const inputs = await buildExportInputs(SIMPLE_FIXTURE);
        const sink = vi.fn();
        exportMsProjXml(inputs, { onLossy: sink });
        expect(sink).toHaveBeenCalledTimes(1);
        const message = sink.mock.calls[0][0] as string;
        expect(message).toContain('nowline: msproj export dropped');
        expect(message).toContain('labels');
    });

    it('does NOT call onLossy when nothing was dropped', async () => {
        const fixture = `nowline v1

roadmap clean "Clean"

swimlane work "Work"
  item simple "Simple" duration:1w
`;
        const inputs = await buildExportInputs(fixture);
        const sink = vi.fn();
        exportMsProjXml(inputs, { onLossy: sink });
        expect(sink).not.toHaveBeenCalled();
    });
});

describe('duration mapping', () => {
    it('minutesToMsProjDuration formats as PT<m>M0S', () => {
        expect(minutesToMsProjDuration(480)).toBe('PT480M0S');
        expect(minutesToMsProjDuration(0)).toBe('PT0M0S');
    });
});

describe('exportMsProjXml — explicit line breaks in titles (lolay/nowline#60)', () => {
    // `\n` in a DSL string is a real newline once parsed. MS Project task names are
    // single-line, so each break collapses to one space instead of leaving a raw LF
    // inside <Name>.
    const BREAK_FIXTURE = `nowline v1

roadmap r "R" start:2026-04-06

swimlane lane "Lane"
  item tech "Technology\\nSelection" duration:2w
  item "Title only\\n\\nno id" duration:1w
`;

    it('collapses a line break in a task name to a single space', async () => {
        const inputs = await buildExportInputs(BREAK_FIXTURE);
        const xml = exportMsProjXml(inputs, { onLossy: () => {} });
        expect(xml).toContain('<Name>Technology Selection</Name>');
        expect(xml).toContain('<Name>Title only no id</Name>');
    });

    it('leaves no raw line feed inside any <Name> element', async () => {
        const inputs = await buildExportInputs(BREAK_FIXTURE);
        const xml = exportMsProjXml(inputs, { onLossy: () => {} });
        for (const m of xml.matchAll(/<Name>([\s\S]*?)<\/Name>/g)) {
            expect(m[1]).not.toMatch(/[\r\n]/);
        }
    });

    it('keeps a literal backslash-n (the DSL escape "\\\\n") as two characters', async () => {
        const fixture = BREAK_FIXTURE.replace('Technology\\nSelection', 'Plan A\\\\nB');
        const inputs = await buildExportInputs(fixture);
        const xml = exportMsProjXml(inputs, { onLossy: () => {} });
        expect(xml).toContain('<Name>Plan A\\nB</Name>');
    });
});

// `link:` and the `description` directive travel as MS Project's own Hyperlink
// and Notes fields on every task and resource the exporter writes; owners of
// milestones, anchors, groups and waves become Assignments like a lane's.
describe('exportMsProjXml — link, notes and owners', () => {
    const SOURCE = `nowline v1

roadmap r "R" start:2026-01-05

person sam "Sam" link:https://example.com/sam
  description "Lead"
team web "Web"
  description "Frontend"
  person sam
anchor kick "Kickoff" date:2026-01-12 owner:sam link:https://example.com/k
wave w1 "One" owner:web
  description "First wave"

swimlane lane "Lane" link:https://example.com/lane
  description "The lane"
  item a "A" duration:1w wave:w1 link:https://example.com/a?x=1&y=2
    description "Item text"
  group g "G" owner:sam
    description "The group"
    item b "B" duration:1w
  parallel p "P"
    description "Not a task"
    item c "C" duration:1w
    item d "D" duration:1w

milestone m "M" date:2026-02-02 owner:web
  description "Ship"
`;

    const task = (xml: string, name: string): string => {
        const start = xml.indexOf(`<Name>${name}</Name>`);
        expect(start).toBeGreaterThan(-1);
        return xml.slice(xml.lastIndexOf('<Task>', start), xml.indexOf('</Task>', start));
    };
    const resource = (xml: string, name: string): string => {
        const start = xml.indexOf(`<Name>${name}</Name>`, xml.indexOf('<Resources>'));
        return xml.slice(xml.lastIndexOf('<Resource>', start), xml.indexOf('</Resource>', start));
    };
    const uidOf = (block: string): string => /<UID>(\d+)<\/UID>/.exec(block)?.[1] ?? '';

    it('writes Hyperlink and Notes on items, lanes, groups, milestones, anchors and waves', async () => {
        const xml = exportMsProjXml(await buildExportInputs(SOURCE), { onLossy: () => {} });
        expect(task(xml, 'A')).toContain(
            '<Hyperlink>https://example.com/a?x=1&amp;y=2</Hyperlink>\n      <HyperlinkAddress>https://example.com/a?x=1&amp;y=2</HyperlinkAddress>\n      <Notes>Item text</Notes>',
        );
        expect(task(xml, 'Lane')).toContain(
            '<HyperlinkAddress>https://example.com/lane</HyperlinkAddress>',
        );
        expect(task(xml, 'Lane')).toContain('<Notes>The lane</Notes>');
        expect(task(xml, 'G')).toContain('<Notes>The group</Notes>');
        expect(task(xml, 'M')).toContain('<Notes>Ship</Notes>');
        expect(task(xml, 'Kickoff')).toContain(
            '<HyperlinkAddress>https://example.com/k</HyperlinkAddress>',
        );
        expect(task(xml, 'One (wave end)')).toContain('<Notes>First wave</Notes>');
        expect(task(xml, 'B')).not.toContain('<Notes>');
    });

    it('keeps Hyperlink and Notes ahead of PredecessorLink', async () => {
        const xml = exportMsProjXml(await buildExportInputs(SOURCE), { onLossy: () => {} });
        const g = task(xml, 'G');
        expect(g.indexOf('<Notes>')).toBeLessThan(g.indexOf('<PredecessorLink>'));
    });

    it('writes Hyperlink after Name and Notes after CalendarUID on resources', async () => {
        const xml = exportMsProjXml(await buildExportInputs(SOURCE), { onLossy: () => {} });
        const sam = resource(xml, 'Sam');
        expect(sam).toMatch(
            /<Name>Sam<\/Name>\s*<Hyperlink>https:\/\/example.com\/sam<\/Hyperlink>\s*<HyperlinkAddress>https:\/\/example.com\/sam<\/HyperlinkAddress>\s*<CalendarUID>\d+<\/CalendarUID>\s*<Notes>Lead<\/Notes>/,
        );
        expect(resource(xml, 'Web')).toContain('<Notes>Frontend</Notes>');
    });

    it('assigns the owners of milestones, anchors, groups and waves', async () => {
        const xml = exportMsProjXml(await buildExportInputs(SOURCE), { onLossy: () => {} });
        const sam = uidOf(resource(xml, 'Sam'));
        const web = uidOf(resource(xml, 'Web'));
        const assignments = [
            ...xml.matchAll(/<TaskUID>(\d+)<\/TaskUID>\s*<ResourceUID>(\d+)<\/ResourceUID>/g),
        ].map((m) => `${m[1]}:${m[2]}`);
        for (const [name, owner] of [
            ['Kickoff', sam],
            ['G', sam],
            ['M', web],
            ['One (wave end)', web],
        ]) {
            expect(assignments).toContain(`${uidOf(task(xml, name))}:${owner}`);
        }
    });

    // specs/dsl.md § Defaults: a default line's `owner:` assigns the lanes,
    // groups, milestones and anchors that set none; a parallel's has no task
    // and a default item `labels:` has no field, so both count as drops.
    it('assigns and counts the owners and labels that default lines supply', async () => {
        const src = `nowline v1

config

default item labels:[x]
default swimlane owner:web
default group owner:sam
default parallel owner:sam
default milestone owner:web
default anchor owner:sam

roadmap r "R" start:2026-01-05

person sam "Sam"
team web "Web"
label x "X"
anchor kick "Kickoff" date:2026-01-05

swimlane lane "Lane"
  item a "A" duration:1w
  group g "G"
    item b "B" duration:1w
  parallel p "P"
    item c "C" duration:1w
    item d "D" duration:1w
swimlane own "Own" owner:sam
  item e "E" duration:1w labels:[]

milestone m "M" after:a
`;
        const sink = vi.fn();
        const xml = exportMsProjXml(await buildExportInputs(src), { onLossy: sink });
        const sam = uidOf(resource(xml, 'Sam'));
        const web = uidOf(resource(xml, 'Web'));
        const assignments = [
            ...xml.matchAll(/<TaskUID>(\d+)<\/TaskUID>\s*<ResourceUID>(\d+)<\/ResourceUID>/g),
        ].map((m) => `${m[1]}:${m[2]}`);
        expect(assignments.sort()).toEqual(
            [
                ['Lane', web],
                ['G', sam],
                ['Own', sam],
                ['M', web],
                ['Kickoff', sam],
            ]
                .map(([name, owner]) => `${uidOf(task(xml, name))}:${owner}`)
                .sort(),
        );
        expect(sink).toHaveBeenCalledWith(
            'nowline: msproj export dropped 2 feature kinds: labels (4), owner (1)',
        );
    });

    // specs/dsl.md § Defaults, "Unsetting a key": `owner:none` assigns no
    // resource and is not counted as a dropped owner.
    it('assigns nothing for an unset owner', async () => {
        const src = `nowline v1

config

default swimlane owner:web
default group owner:sam
default milestone owner:web

roadmap r "R" start:2026-01-05 owner:none

person sam "Sam"
team web "Web"

swimlane lane "Lane" owner:none
  item a "A" duration:1w owner:none
  group g "G" owner:none
    item b "B" duration:1w
swimlane kept "Kept"
  item c "C" duration:1w

milestone m "M" after:a owner:none
`;
        const sink = vi.fn();
        const xml = exportMsProjXml(await buildExportInputs(src), { onLossy: sink });
        const web = uidOf(resource(xml, 'Web'));
        const assignments = [
            ...xml.matchAll(/<TaskUID>(\d+)<\/TaskUID>\s*<ResourceUID>(\d+)<\/ResourceUID>/g),
        ].map((m) => `${m[1]}:${m[2]}`);
        expect(assignments).toEqual([`${uidOf(task(xml, 'Kept'))}:${web}`]);
        expect(sink).not.toHaveBeenCalled();
    });

    it('drops a parallel link and owner and a non-web link, and counts them', async () => {
        const src = `nowline v1

roadmap r "R" start:2026-01-05

person sam "Sam"

swimlane lane "Lane"
  item a "A" duration:1w link:"javascript:alert(1)"
  parallel p "P" link:https://example.com/p owner:sam
    item c "C" duration:1w
    item d "D" duration:1w
`;
        const sink = vi.fn();
        const xml = exportMsProjXml(await buildExportInputs(src), { onLossy: sink });
        expect(xml).not.toContain('javascript:');
        expect(xml).not.toContain('<Hyperlink>');
        expect(xml).not.toContain('<Assignment>');
        expect(sink).toHaveBeenCalledWith(
            'nowline: msproj export dropped 2 feature kinds: link (2), owner (1)',
        );
    });

    it('counts the roadmap line link, description and owner as dropped', async () => {
        const src = `nowline v1

roadmap r "R" start:2026-01-05 owner:sam link:https://example.com/r
  description "Why"

person sam "Sam"

swimlane lane "Lane"
  item a "A" duration:1w
`;
        const sink = vi.fn();
        const xml = exportMsProjXml(await buildExportInputs(src), { onLossy: sink });
        expect(xml).not.toContain('https://example.com/r');
        expect(sink).toHaveBeenCalledWith(
            'nowline: msproj export dropped 3 feature kinds: description (1), link (1), owner (1)',
        );
    });

    it('reports a parallel description as dropped, and nothing else', async () => {
        const sink = vi.fn();
        exportMsProjXml(await buildExportInputs(SOURCE), { onLossy: sink });
        expect(sink).toHaveBeenCalledWith(
            'nowline: msproj export dropped 1 feature kinds: description (1)',
        );
    });
});
