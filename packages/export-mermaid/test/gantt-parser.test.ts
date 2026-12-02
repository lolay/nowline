// Runs Mermaid's own gantt parser (`gantt.jison` plus `ganttDb`) on the export,
// so a task name the lexer would read as a statement, a comment or a field
// separator fails here rather than in someone's rendered chart. `mermaid` is a
// pinned devDependency and loads in Node with no DOM, with one gap: Mermaid
// sanitizes the `title` statement with DOMPurify, which needs a DOM, so the
// chart is parsed without its title line (`chartOf`). The title is checked as
// text instead and is the one line this file leaves to the escaper's own tests.
import mermaid from 'mermaid';
import { beforeAll, describe, expect, it } from 'vitest';
import { exportMermaid } from '../src/index.js';
import { buildExportInputs } from './helpers.js';

interface ParsedTask {
    id: string;
    task: string;
    section: string;
}

interface ParsedGantt {
    tasks: ParsedTask[];
}

// Mermaid stores an entity code (`#58;`) as a placeholder until render time and
// decodes it then. This undoes that, so a test can compare the name as drawn.
function decodeEntities(s: string): string {
    return s.replace(/ﬂ°°(u?)(\w+)¶ß/g, (_m, unicode: string, code: string) =>
        String.fromCodePoint(unicode ? Number.parseInt(code, 16) : Number(code)),
    );
}

async function parseGantt(text: string): Promise<ParsedGantt> {
    const diagram = await mermaid.mermaidAPI.getDiagramFromText(text);
    const db = diagram.db as unknown as { getTasks(): ParsedTask[] };
    return {
        tasks: db.getTasks().map((t) => ({
            id: t.id,
            task: decodeEntities(t.task).trim(),
            section: decodeEntities(t.section),
        })),
    };
}

/** The chart in the export's fenced block, without its `title` line. */
function chartOf(markdown: string): string {
    const match = /```mermaid\n([\s\S]*?)\n```/.exec(markdown);
    if (!match) throw new Error('no mermaid block in the export');
    expect(match[1]).toContain('\n    title Release plan\n');
    return match[1].replace(/^ {4}title .*\n/m, '');
}

async function exportChart(body: string): Promise<string> {
    const inputs = await buildExportInputs(`nowline v1

roadmap r "Release plan" start:2026-01-05

${body}`);
    return chartOf(exportMermaid(inputs));
}

describe('exportMermaid: the export under Mermaid gantt parser', () => {
    beforeAll(async () => {
        // Diagram types register on first use; load gantt before the first
        // `getDiagramFromText`.
        await mermaid.parse('gantt\n    A :a, 2026-01-05, 1d\n');
    });

    it('does not read the raw names the escaper exists for as tasks', async () => {
        // Guards the harness: the parser must reject what escapeTaskName
        // prevents (a `Title` statement even throws here, with no DOM for its
        // sanitizer), or the assertions below prove nothing.
        const head = 'gantt\n    dateFormat YYYY-MM-DD\n    section S\n';
        for (const name of ['Section 508 audit', 'Title IX training', '5% canary']) {
            const tasks = await parseGantt(`${head}    ${name} :a, 2026-01-05, 1w\n`).then(
                (parsed) => parsed.tasks,
                () => [],
            );
            expect(tasks, name).toEqual([]);
        }
        await expect(
            parseGantt(`${head}    Plan: ship, then watch :a, 2026-01-05, 1w\n`),
        ).rejects.toThrow();
    });

    it('keeps every hostile task name as one task with its name and id intact', async () => {
        const names = [
            'Section 508 audit',
            'Title IX training',
            'Call center migration',
            'Click through rates',
            'Includes review',
            '2026-01-05 kickoff',
            '5% canary',
            '%% note',
            'Fix #123 regression',
            '#1 priority',
            'Plan: ship, then watch',
            ':leading colon',
            'trailing comma,',
            'Config %%{init: {"theme": "dark"}}%% note',
            'a %% b',
            'Callback plan',
            'accDescription of work',
            'href "x" link',
        ];
        const body = `swimlane s "S"\n${names
            .map((n, i) => `  item i${i} "${n.replace(/"/g, '\\"')}" duration:1w`)
            .join('\n')}\n`;
        const parsed = await parseGantt(await exportChart(body));

        expect(parsed.tasks.map((t) => t.task)).toEqual(names);
        expect(parsed.tasks.map((t) => t.id)).toEqual(names.map((_n, i) => `i${i}`));
        expect(new Set(parsed.tasks.map((t) => t.section))).toEqual(new Set(['s']));
    });

    it('keeps an `after` chain resolvable when the names carry colons and commas', async () => {
        const parsed = await parseGantt(
            await exportChart(`swimlane s "S"
  item a "Design: API, v2" duration:1w
  item b "Build: API, v2" duration:1w after:a
milestone m "Ship: API, v2" after:b
`),
        );
        const byId = new Map(parsed.tasks.map((t) => [t.id, t]));
        expect([...byId.keys()]).toEqual(['a', 'b', 'm']);
        expect(byId.get('b')?.task).toBe('Build: API, v2');
        expect(byId.get('m')?.task).toBe('Ship: API, v2');
    });
});
