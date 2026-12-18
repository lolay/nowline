// `pageBreak` starts a new page or slide at each listed swimlane of a pdf or pptx
// export (specs/paged-export.md D6, specs/mcp.md): `export_roadmap` takes it as an
// array of swimlane ids, `[]` clears the config file's `page-break:`, and the ids
// reach the kernel, which checks them against the roadmap's lanes. Page counts are
// the kernel's and the CLI's tests, so none here counts pages. Every error is an
// input error.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Client } from '@modelcontextprotocol/client';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { NO_CONFIG_FILE } from '../src/config-file.js';
import { InputRequiredError } from '../src/diagnostics.js';
import { resolveMcpPageBreak } from '../src/options.js';
import { type Connected, connectEra } from './support/connect.js';

// Lanes `plugin`, `docs` and `support`, as tests/partner-multi.nowline.
const SOURCE = [
    'nowline v1',
    '',
    'roadmap partner "Partner" start:2026-01-05 scale:1w',
    '',
    'anchor kickoff date:2026-01-05',
    '',
    'swimlane plugin "Plugin"',
    '  item plugin-alpha "Plugin alpha" duration:4w after:kickoff',
    '',
    'swimlane docs "Docs"',
    '  item docs-draft "Docs draft" duration:2w after:kickoff',
    '',
    'swimlane support "Support"',
    '  item support-training "Support training" duration:1w after:docs-draft',
].join('\n');

const UNKNOWN =
    'names a swimlane the roadmap does not have: "docz"; the swimlane ids are: plugin, docs, support';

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

const ENV_KEYS = ['HOME', 'USERPROFILE', 'XDG_CONFIG_HOME', 'APPDATA'] as const;
let savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};
let home: string;
let root: string;
let connected: Connected;
let client: Client;

beforeAll(async () => {
    // Point the user config directory at an empty one so a developer's own file can't leak in.
    home = mkdtempSync(path.join(os.tmpdir(), 'nowline-mcp-break-home-'));
    savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
    process.env.HOME = home;
    process.env.USERPROFILE = home;
    process.env.XDG_CONFIG_HOME = path.join(home, '.config');
    process.env.APPDATA = path.join(home, '.config');
    root = mkdtempSync(path.join(os.tmpdir(), 'nowline-mcp-break-root-'));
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

function exportRoadmap(format: string, extra: Record<string, unknown> = {}) {
    return client.callTool({
        name: 'export_roadmap',
        arguments: {
            source: SOURCE,
            format,
            now: '2026-02-09',
            delivery: 'file',
            ...extra,
        },
    });
}

function writeConfig(text: string): void {
    const file = path.join(root, '.config', 'nowline.yaml');
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
}

const AUTO = { pdf: { pages: 'auto' } };

describe('@nowline/mcp: pageBreak', () => {
    it('reaches the kernel: a valid id exports, an unknown one lists the valid ids', async () => {
        for (const [format, extra] of [
            ['pptx', {}],
            ['pdf', AUTO],
        ] as const) {
            const ok = await exportRoadmap(format, { ...extra, pageBreak: ['docs', 'support'] });
            expect(ok.isError, textOf(ok)).toBeFalsy();
            const bad = errorOf(await exportRoadmap(format, { ...extra, pageBreak: ['docz'] }));
            expect(bad.code).toBe('NL.MCP.INPUT');
            expect(bad.message).toBe(`--page-break ${UNKNOWN}`);
        }
    });

    it('allows the first lane and repeated ids', async () => {
        const result = await exportRoadmap('pptx', { pageBreak: ['plugin', 'docs', 'docs'] });
        expect(result.isError, textOf(result)).toBeFalsy();
    });

    it('takes an empty list as no page break', async () => {
        expect((await exportRoadmap('pptx', { pageBreak: [] })).isError).toBeFalsy();
        // No ids: a pdf with one page is fine.
        expect((await exportRoadmap('pdf', { pageBreak: [] })).isError).toBeFalsy();
    });

    it('is an input error for a format that holds no pages, naming the ones that do', async () => {
        for (const format of ['svg', 'png', 'html', 'xlsx', 'msproj', 'mermaid']) {
            const error = errorOf(await exportRoadmap(format, { pageBreak: ['docs'] }));
            expect(error.code).toBe('NL.MCP.INPUT');
            expect(error.message).toBe(`--page-break applies to pdf and pptx, not ${format}.`);
        }
    });

    it('treats an empty list as unset for a format that holds no pages', async () => {
        expect((await exportRoadmap('svg', { pageBreak: [] })).isError).toBeFalsy();
        expect((await exportRoadmap('xlsx', { pageBreak: [] })).isError).toBeFalsy();
    });

    it('rejects an empty id at the schema, and a string where an array is expected', async () => {
        expect((await exportRoadmap('pptx', { pageBreak: ['docs', ''] })).isError).toBe(true);
        expect((await exportRoadmap('pptx', { pageBreak: 'docs' })).isError).toBe(true);
    });

    it('needs pdf.pages auto: pages 1, or no page count, is an input error', async () => {
        const unset = errorOf(await exportRoadmap('pdf', { pageBreak: ['docs'] }));
        expect(unset.code).toBe('NL.MCP.INPUT');
        expect(unset.message).toBe('--page-break needs pdf.pages auto for pdf.');
        const one = errorOf(await exportRoadmap('pdf', { pageBreak: ['docs'], pdf: { pages: 1 } }));
        expect(one.message).toBe('--page-break needs pdf.pages auto for pdf.');
        writeConfig('pdf:\n  pages: 1\n');
        expect(errorOf(await exportRoadmap('pdf', { pageBreak: ['docs'] })).message).toBe(
            '--page-break needs config pdf.pages auto for pdf.',
        );
    });

    it('is an input error for a content-sized page, naming the source of each value', async () => {
        const arg = errorOf(
            await exportRoadmap('pptx', { pageBreak: ['docs'], pptx: { pageSize: 'content' } }),
        );
        expect(arg.code).toBe('NL.MCP.INPUT');
        expect(arg.message).toBe(
            '--page-break needs a fixed page size, not pptx.pageSize content.',
        );
        writeConfig('pptx:\n  page-size: content\n');
        expect(errorOf(await exportRoadmap('pptx', { pageBreak: ['docs'] })).message).toBe(
            '--page-break needs a fixed page size, not config pptx.page-size content.',
        );
    });

    it('is an argument of export_roadmap only: render_roadmap returns one svg', async () => {
        const { tools } = await client.listTools();
        const properties = (name: string) =>
            Object.keys(
                (tools.find((tool) => tool.name === name)?.inputSchema.properties ?? {}) as object,
            );
        expect(properties('export_roadmap')).toContain('pageBreak');
        expect(properties('render_roadmap')).not.toContain('pageBreak');
    });
});

describe('@nowline/mcp: page-break in the config file under --root', () => {
    it('reads the key for pdf and pptx, as a list or a string, and checks the ids', async () => {
        writeConfig('page-break: [docs, support]\n');
        expect((await exportRoadmap('pptx')).isError).toBeFalsy();
        writeConfig('page-break: "docs,support"\npdf:\n  pages: auto\n');
        expect((await exportRoadmap('pdf')).isError).toBeFalsy();
        writeConfig('page-break: [docz]\n');
        const error = errorOf(await exportRoadmap('pptx'));
        expect(error.code).toBe('NL.MCP.INPUT');
        expect(error.message).toBe(`config page-break ${UNKNOWN}`);
    });

    it('lets the argument win, and an empty list clear the file value', async () => {
        writeConfig('page-break: [docz]\n');
        expect((await exportRoadmap('pptx', { pageBreak: ['docs'] })).isError).toBeFalsy();
        expect((await exportRoadmap('pptx', { pageBreak: [] })).isError).toBeFalsy();
    });

    it('leaves a config key with no pdf page count as a stored preference', async () => {
        writeConfig('page-break: [docs]\n');
        expect((await exportRoadmap('pdf')).isError).toBeFalsy();
    });

    it('does not read the key for a format that holds no pages, bad or not', async () => {
        writeConfig('page-break: [docz]\n');
        expect((await exportRoadmap('svg')).isError).toBeFalsy();
        writeConfig('page-break: ["", docs]\n');
        expect((await exportRoadmap('svg')).isError).toBeFalsy();
        expect((await exportRoadmap('xlsx')).isError).toBeFalsy();
    });

    it('names the key and the file for a bad value', async () => {
        writeConfig('page-break: ["", docs]\n');
        const error = errorOf(await exportRoadmap('pptx'));
        expect(error.code).toBe('NL.MCP.INPUT');
        expect(error.message).toContain('Invalid config page-break');
        expect(error.message).toContain('nowline.yaml');
    });
});

describe('resolveMcpPageBreak', () => {
    it('is undefined when nothing sets it', () => {
        expect(resolveMcpPageBreak('pdf', {}, {}, NO_CONFIG_FILE).pageBreak).toBeUndefined();
        expect(resolveMcpPageBreak('svg', {}, {}, NO_CONFIG_FILE)).toEqual({ sources: {} });
    });

    it('reads the ids, dropping repeats', () => {
        const { pageBreak } = resolveMcpPageBreak('pptx', {
            pageBreak: ['docs', 'docs', 'support'],
        });
        expect(pageBreak).toEqual(['docs', 'support']);
    });

    it('throws the shared format message for an explicit list on a format that holds no pages', () => {
        expect(() => resolveMcpPageBreak('svg', { pageBreak: ['docs'] })).toThrow(
            InputRequiredError,
        );
        expect(() => resolveMcpPageBreak('svg', { pageBreak: ['docs'] })).toThrow(
            '--page-break applies to pdf and pptx, not svg.',
        );
    });

    it('names the ids by their flag when the argument gave them, by their key from the file', () => {
        expect(resolveMcpPageBreak('pptx', { pageBreak: ['docs'] }, {}).sources.pageBreak).toEqual({
            kind: 'argument',
            name: '--page-break',
        });
        const file = { ...NO_CONFIG_FILE, config: { 'page-break': ['docs'] } };
        expect(resolveMcpPageBreak('pptx', {}, {}, file).sources.pageBreak).toEqual({
            kind: 'rc',
            key: 'page-break',
        });
    });

    it('names the page size and the page count by their sources', () => {
        const content = {
            pageSize: { kind: 'content' as const },
            pageSizeSource: { kind: 'rc' as const, key: 'pptx.page-size' },
        };
        expect(() => resolveMcpPageBreak('pptx', { pageBreak: ['docs'] }, content)).toThrow(
            '--page-break needs a fixed page size, not config pptx.page-size content.',
        );
        expect(() => resolveMcpPageBreak('pdf', { pageBreak: ['docs'] }, { pages: 1 })).toThrow(
            '--page-break needs pdf.pages auto for pdf.',
        );
        const file = { ...NO_CONFIG_FILE, config: { pdf: { pages: 1 } } };
        expect(() =>
            resolveMcpPageBreak('pdf', { pageBreak: ['docs'] }, { pages: 1 }, file),
        ).toThrow('--page-break needs config pdf.pages auto for pdf.');
        expect(() =>
            resolveMcpPageBreak(
                'pdf',
                { pageBreak: ['docs'], pdf: { pages: 1 } },
                { pages: 1 },
                file,
            ),
        ).toThrow('--page-break needs pdf.pages auto for pdf.');
    });
});

describe('@nowline/mcp: get_capabilities', () => {
    it('lists the formats that take pageBreak, beside splitFormats', async () => {
        const result = await client.callTool({ name: 'get_capabilities', arguments: {} });
        const caps = result.structuredContent as {
            pageBreakFormats: string[];
            splitFormats: string[];
        };
        expect(caps.pageBreakFormats).toEqual(['pdf', 'pptx']);
        expect(caps.splitFormats).toEqual(['pdf', 'pptx']);
    });
});
