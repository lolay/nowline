// `split` cuts a pdf or pptx export into pieces in one file (specs/render-from.md
// D12): `export_roadmap` takes it as an array of `YYYY-MM-DD` strings, each the
// first day of a new piece, and `render_roadmap` returns one svg, so it does
// not. The config file's `split:` is read for pdf and pptx only, and every
// error is an input error in the MCP's own words.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Client } from '@modelcontextprotocol/client';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { NO_CONFIG_FILE } from '../src/config-file.js';
import { InputRequiredError } from '../src/diagnostics.js';
import { resolveMcpSplit } from '../src/options.js';
import { type Connected, connectEra } from './support/connect.js';

const SOURCE = [
    'nowline v1',
    '',
    'roadmap split-test "Split Test" start:2025-01-06 scale:1w',
    '',
    'swimlane lane "Lane"',
    '  item early "Early" duration:4w after:2025-02-03',
    '  item late "Later" duration:4w after:early',
    '  item last "Last" duration:4w after:late',
].join('\n');

// The same, with a milestone far to the right so a late piece holds no item.
const SOURCE_WITH_MILESTONE = `${SOURCE}\n\nmilestone ship "Ship" date:2025-06-30\n`;

const SPLIT = ['2025-02-10', '2025-03-10'];

type ToolResult = Awaited<ReturnType<Client['callTool']>>;

function textOf(result: ToolResult): string {
    return result.content
        .filter((c) => c.type === 'text')
        .map((c) => (c as { text: string }).text)
        .join('\n');
}

function errorOf(result: ToolResult): { code: string; message: string } {
    expect(result.isError).toBe(true);
    return (JSON.parse(textOf(result)) as { error: { code: string; message: string } }).error;
}

/** The file a binary export wrote under the root. */
function writtenBytes(result: ToolResult): Buffer {
    expect(result.isError, textOf(result)).toBeFalsy();
    const structured = result.structuredContent as { path?: string };
    expect(structured.path).toBeDefined();
    return readFileSync(structured.path as string);
}

/** The page objects of a PDF: `/Type /Page`, not the `/Type /Pages` tree. */
function pdfPages(bytes: Buffer): number {
    return bytes.toString('latin1').match(/\/Type\s*\/Page(?![A-Za-z])/g)?.length ?? 0;
}

/** The slide parts of a pptx, read from the zip's entry names. */
function slides(bytes: Buffer): number {
    const names = bytes.toString('latin1').matchAll(/ppt\/slides\/slide(\d+)\.xml/g);
    return new Set([...names].map((match) => match[1])).size;
}

const ENV_KEYS = ['HOME', 'USERPROFILE', 'XDG_CONFIG_HOME', 'APPDATA'] as const;
let savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};
let home: string;
let root: string;
let connected: Connected;
let client: Client;

beforeAll(async () => {
    // Point the user config directory at an empty one so a developer's own file can't leak in.
    home = mkdtempSync(path.join(os.tmpdir(), 'nowline-mcp-split-home-'));
    savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
    process.env.HOME = home;
    process.env.USERPROFILE = home;
    process.env.XDG_CONFIG_HOME = path.join(home, '.config');
    process.env.APPDATA = path.join(home, '.config');
    root = mkdtempSync(path.join(os.tmpdir(), 'nowline-mcp-split-root-'));
    connected = await connectEra('2025', { server: { allowedRoot: root } });
    client = connected.client;
});

afterAll(async () => {
    await connected?.close();
    for (const key of ENV_KEYS) {
        if (savedEnv[key] === undefined) delete process.env[key];
        else process.env[key] = savedEnv[key];
    }
    rmSync(home, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
});

afterEach(() => {
    rmSync(path.join(root, '.config'), { recursive: true, force: true });
});

function exportRoadmap(format: string, extra: Record<string, unknown> = {}, source = SOURCE) {
    return client.callTool({
        name: 'export_roadmap',
        arguments: { source, format, now: '2025-01-08', delivery: 'file', ...extra },
    });
}

function writeConfig(text: string): void {
    const file = path.join(root, '.config', 'nowline.yaml');
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
}

describe('@nowline/mcp: split', () => {
    it('writes one page per piece into one pdf, and one page without it', async () => {
        const whole = writtenBytes(await exportRoadmap('pdf'));
        const pieces = writtenBytes(await exportRoadmap('pdf', { split: SPLIT }));
        expect(pdfPages(whole)).toBe(1);
        expect(pdfPages(pieces)).toBe(3);
    });

    it('writes one slide per piece into one pptx', async () => {
        const pieces = writtenBytes(await exportRoadmap('pptx', { split: ['2025-02-10'] }));
        expect(slides(pieces)).toBe(2);
    });

    it('lets from and until bound the whole set', async () => {
        const result = await exportRoadmap('pdf', {
            split: SPLIT,
            from: '2025-01-20',
            until: '2025-04-04',
        });
        expect(pdfPages(writtenBytes(result))).toBe(3);
    });

    it('takes an empty list as no split', async () => {
        expect(pdfPages(writtenBytes(await exportRoadmap('pdf', { split: [] })))).toBe(1);
    });

    it('is an input error for a format that holds no pages, naming the ones that do', async () => {
        for (const format of ['svg', 'png', 'html', 'xlsx', 'msproj', 'mermaid']) {
            const error = errorOf(await exportRoadmap(format, { split: SPLIT }));
            expect(error.code).toBe('NL.MCP.INPUT');
            expect(error.message).toBe(`--split applies to pdf and pptx, not ${format}.`);
        }
    });

    it('treats an empty list as unset for a format that holds no pages', async () => {
        expect((await exportRoadmap('svg', { split: [] })).isError).toBeFalsy();
        expect((await exportRoadmap('xlsx', { split: [] })).isError).toBeFalsy();
    });

    it('rejects a malformed date at the schema', async () => {
        expect((await exportRoadmap('pdf', { split: ['2025-13-40x'] })).isError).toBe(true);
        expect((await exportRoadmap('pdf', { split: '2025-02-10' })).isError).toBe(true);
    });

    it('rejects a date that is not on the calendar, naming the argument', async () => {
        const error = errorOf(await exportRoadmap('pdf', { split: ['2025-02-30'] }));
        expect(error.code).toBe('NL.MCP.INPUT');
        expect(error.message).toContain('Invalid split "2025-02-30"');
        expect(error.message).toContain('must be dates YYYY-MM-DD, comma-separated');
    });

    it('is an input error for dates out of order or repeated, naming the one that does not follow', async () => {
        const out = errorOf(await exportRoadmap('pdf', { split: ['2025-03-10', '2025-02-10'] }));
        expect(out.code).toBe('NL.MCP.INPUT');
        expect(out.message).toBe(
            '--split dates must be ascending with no repeats; 2025-02-10 follows 2025-03-10',
        );
        const repeat = errorOf(await exportRoadmap('pdf', { split: ['2025-02-10', '2025-02-10'] }));
        expect(repeat.message).toBe(
            '--split dates must be ascending with no repeats; 2025-02-10 follows 2025-02-10',
        );
    });

    it('is an input error for a from on or after the first date, or an until before the last', async () => {
        const from = errorOf(await exportRoadmap('pdf', { split: SPLIT, from: '2025-02-10' }));
        expect(from.code).toBe('NL.MCP.INPUT');
        expect(from.message).toBe(
            '--from 2025-02-10 must be before the first --split date, 2025-02-10',
        );
        const until = errorOf(await exportRoadmap('pdf', { split: SPLIT, until: '2025-03-09' }));
        expect(until.code).toBe('NL.MCP.INPUT');
        expect(until.message).toBe(
            '--until 2025-03-09 must be on or after the last --split date, 2025-03-10',
        );
    });

    it("is an input error for a date outside the roadmap, in the kernel's words", async () => {
        const after = errorOf(await exportRoadmap('pdf', { split: ['2026-01-01'] }));
        expect(after.code).toBe('NL.MCP.INPUT');
        expect(after.message).toMatch(
            /^--split 2026-01-01 is after the roadmap's end, \d{4}-\d{2}-\d{2}$/,
        );
        const before = errorOf(await exportRoadmap('pdf', { split: ['2024-06-01'] }));
        expect(before.message).toBe(
            "--split 2024-06-01 is on or before the roadmap's start, 2025-01-06",
        );
    });

    it('is an input error for a content-sized page, by argument or by config file', async () => {
        const arg = errorOf(
            await exportRoadmap('pdf', { split: SPLIT, pdf: { pageSize: 'content' } }),
        );
        expect(arg.code).toBe('NL.MCP.INPUT');
        expect(arg.message).toBe('--split needs a fixed page size, not pdf.pageSize content.');
        const pptx = errorOf(
            await exportRoadmap('pptx', { split: SPLIT, pptx: { pageSize: 'content' } }),
        );
        expect(pptx.message).toBe('--split needs a fixed page size, not pptx.pageSize content.');
        writeConfig('pdf:\n  page-size: content\n');
        expect(errorOf(await exportRoadmap('pdf', { split: SPLIT })).message).toBe(
            '--split needs a fixed page size, not config pdf.page-size content.',
        );
        writeConfig('pptx:\n  page-size: content\n');
        expect(errorOf(await exportRoadmap('pptx', { split: SPLIT })).message).toBe(
            '--split needs a fixed page size, not config pptx.page-size content.',
        );
    });

    it('names a config split that cannot make its pieces as the config key', async () => {
        writeConfig('split: [2025-03-10, 2025-02-10]\n');
        const order = errorOf(await exportRoadmap('pdf'));
        expect(order.code).toBe('NL.MCP.INPUT');
        expect(order.message).toBe(
            'config split dates must be ascending with no repeats; 2025-02-10 follows 2025-03-10',
        );
        writeConfig('split: [2026-01-01]\n');
        expect(errorOf(await exportRoadmap('pdf')).message).toMatch(
            /^config split 2026-01-01 is after the roadmap's end, \d{4}-\d{2}-\d{2}$/,
        );
        writeConfig('split: [2024-06-01]\n');
        expect(errorOf(await exportRoadmap('pdf')).message).toBe(
            "config split 2024-06-01 is on or before the roadmap's start, 2025-01-06",
        );
    });

    it('names a bound beside a config split by where each came from', async () => {
        writeConfig('split: [2025-02-10, 2025-03-10]\n');
        expect(errorOf(await exportRoadmap('pdf', { from: '2025-02-10' })).message).toBe(
            '--from 2025-02-10 must be before the first config split date, 2025-02-10',
        );
        expect(errorOf(await exportRoadmap('pdf', { until: '2025-03-09' })).message).toBe(
            '--until 2025-03-09 must be on or after the last config split date, 2025-03-10',
        );
        writeConfig('from: 2025-02-10\nsplit: [2025-02-10, 2025-03-10]\n');
        expect(errorOf(await exportRoadmap('pdf')).message).toBe(
            'config from 2025-02-10 must be before the first config split date, 2025-02-10',
        );
        writeConfig('until: 2025-03-09\nsplit: [2025-02-10, 2025-03-10]\n');
        expect(errorOf(await exportRoadmap('pdf')).message).toBe(
            'config until 2025-03-09 must be on or after the last config split date, 2025-03-10',
        );
    });

    it('names a content-sized page by argument beside a config split', async () => {
        writeConfig('split: [2025-02-10, 2025-03-10]\n');
        expect(errorOf(await exportRoadmap('pdf', { pdf: { pageSize: 'content' } })).message).toBe(
            'config split needs a fixed page size, not pdf.pageSize content.',
        );
        writeConfig('split: [2025-02-10, 2025-03-10]\npptx:\n  page-size: content\n');
        expect(errorOf(await exportRoadmap('pptx')).message).toBe(
            'config split needs a fixed page size, not config pptx.page-size content.',
        );
    });

    it('reports a piece with no items as a notice, not an error', async () => {
        const result = await exportRoadmap('pdf', { split: ['2025-05-15'] }, SOURCE_WITH_MILESTONE);
        expect(result.isError, textOf(result)).toBeFalsy();
        const structured = result.structuredContent as { notices?: string[] };
        expect(structured.notices?.[0]).toMatch(
            /^--split piece 2025-05-15 to \d{4}-\d{2}-\d{2} has no items; only the axis and lanes are drawn\.$/,
        );
        expect(textOf(result)).toContain('has no items');
    });

    it('gives no notice when every piece draws something', async () => {
        const result = await exportRoadmap('pdf', { split: SPLIT });
        expect((result.structuredContent as { notices?: string[] }).notices).toBeUndefined();
    });

    it('is an argument of export_roadmap only: render_roadmap returns one svg', async () => {
        const { tools } = await client.listTools();
        const properties = (name: string) =>
            Object.keys(
                (tools.find((tool) => tool.name === name)?.inputSchema.properties ?? {}) as object,
            );
        expect(properties('export_roadmap')).toContain('split');
        expect(properties('render_roadmap')).not.toContain('split');
    });
});

describe('@nowline/mcp: split in the config file under --root', () => {
    it('reads the key for pdf and pptx, as a list or a string', async () => {
        writeConfig('split: [2025-02-10, 2025-03-10]\n');
        expect(pdfPages(writtenBytes(await exportRoadmap('pdf')))).toBe(3);
        writeConfig('split: "2025-02-10,2025-03-10"\n');
        expect(pdfPages(writtenBytes(await exportRoadmap('pdf')))).toBe(3);
        writeConfig('split: 2025-02-10\n');
        expect(slides(writtenBytes(await exportRoadmap('pptx')))).toBe(2);
    });

    it('lets the argument win, and an empty list clear the file value', async () => {
        writeConfig('split: [2025-02-10, 2025-03-10]\n');
        expect(pdfPages(writtenBytes(await exportRoadmap('pdf', { split: ['2025-02-10'] })))).toBe(
            2,
        );
        expect(pdfPages(writtenBytes(await exportRoadmap('pdf', { split: [] })))).toBe(1);
    });

    it('does not read the key for a format that holds no pages, bad or not', async () => {
        writeConfig('split: [2025-02-10]\n');
        expect((await exportRoadmap('svg')).isError).toBeFalsy();
        writeConfig('split: soon\n');
        expect((await exportRoadmap('svg')).isError).toBeFalsy();
        expect((await exportRoadmap('xlsx')).isError).toBeFalsy();
    });

    it('names the key and the file for a bad value', async () => {
        writeConfig('split: soon\n');
        const error = errorOf(await exportRoadmap('pdf'));
        expect(error.code).toBe('NL.MCP.INPUT');
        expect(error.message).toContain('Invalid config split "soon"');
        expect(error.message).toContain('nowline.yaml');
    });
});

describe('resolveMcpSplit', () => {
    it('is undefined when nothing sets it', () => {
        expect(resolveMcpSplit('pdf', {}, {}, NO_CONFIG_FILE)).toEqual({ sources: {} });
        expect(resolveMcpSplit('svg', {}, {}, NO_CONFIG_FILE)).toEqual({ sources: {} });
    });

    it('reads each day as UTC midnight', () => {
        const { split } = resolveMcpSplit('pptx', { split: ['2025-02-10', '2025-03-10'] });
        expect(split?.map((day) => day.toISOString())).toEqual([
            '2025-02-10T00:00:00.000Z',
            '2025-03-10T00:00:00.000Z',
        ]);
    });

    it('throws the shared format message for an explicit list on a format that holds no pages', () => {
        expect(() => resolveMcpSplit('svg', { split: ['2025-02-10'] })).toThrow(InputRequiredError);
        expect(() => resolveMcpSplit('svg', { split: ['2025-02-10'] })).toThrow(
            '--split applies to pdf and pptx, not svg.',
        );
    });

    it('names the split by its flag when the argument gave it, and its page size by its source', () => {
        const page = {
            pageSize: { kind: 'content' as const },
            pageSizeSource: { kind: 'argument' as const, name: 'pdf.pageSize' },
        };
        expect(() => resolveMcpSplit('pdf', { split: ['2025-02-10'] }, page)).toThrow(
            '--split needs a fixed page size, not pdf.pageSize content.',
        );
        expect(resolveMcpSplit('pdf', { split: ['2025-02-10'] }, {}).sources.split).toEqual({
            kind: 'argument',
            name: '--split',
        });
    });

    it('names a config split and a config page size by their config keys', () => {
        const file = { ...NO_CONFIG_FILE, config: { split: ['2025-02-10'] } };
        expect(resolveMcpSplit('pdf', {}, {}, file).sources).toEqual({
            split: { kind: 'rc', key: 'split' },
        });
        expect(() =>
            resolveMcpSplit(
                'pdf',
                {},
                {
                    pageSize: { kind: 'content' },
                    pageSizeSource: { kind: 'rc', key: 'pdf.page-size' },
                },
                file,
            ),
        ).toThrow('config split needs a fixed page size, not config pdf.page-size content.');
    });
});

describe('@nowline/mcp: get_capabilities', () => {
    it('lists the formats that take split, beside fromFormats', async () => {
        const result = await client.callTool({ name: 'get_capabilities', arguments: {} });
        const caps = result.structuredContent as {
            splitFormats: string[];
            fromFormats: string[];
        };
        expect(caps.splitFormats).toEqual(['pdf', 'pptx']);
        expect(caps.fromFormats).toEqual(['svg', 'png', 'pdf', 'pptx', 'html']);
    });
});
