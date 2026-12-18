// `from` starts a drawn render at a date (specs/render-from.md D3, D7 to D9):
// `render_roadmap` and `export_roadmap` take it as a `YYYY-MM-DD` string like
// `until`, the config file's `from:` is read for the drawn formats only, and a
// date after the roadmap's end or after `until`, or a format that isn't drawn,
// is an input error. A window that leaves out every item is a notice.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Client } from '@modelcontextprotocol/client';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { NO_CONFIG_FILE } from '../src/config-file.js';
import { InputRequiredError } from '../src/diagnostics.js';
import { resolveMcpWindow } from '../src/options.js';
import { type Connected, connectEra } from './support/connect.js';

const SOURCE = [
    'nowline v1',
    '',
    'roadmap from-test "From Test" start:2025-01-06 scale:1w',
    '',
    'swimlane lane "Lane"',
    '  item early "Early" duration:4w after:2025-02-03',
    '  item late "Later" duration:4w after:early',
    '  item last "Last" duration:4w after:late',
].join('\n');

// The same, with a milestone far to the right so the axis outlives every item.
const SOURCE_WITH_MILESTONE = `${SOURCE}\n\nmilestone ship "Ship" date:2025-06-30\n`;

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
    home = mkdtempSync(path.join(os.tmpdir(), 'nowline-mcp-from-home-'));
    savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
    process.env.HOME = home;
    process.env.USERPROFILE = home;
    process.env.XDG_CONFIG_HOME = path.join(home, '.config');
    process.env.APPDATA = path.join(home, '.config');
    root = mkdtempSync(path.join(os.tmpdir(), 'nowline-mcp-from-root-'));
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

function render(extra: Record<string, unknown> = {}, source = SOURCE) {
    return client.callTool({
        name: 'render_roadmap',
        arguments: { source, format: 'svg', now: '2025-01-08', preview: false, ...extra },
    });
}

function exportRoadmap(format: string, extra: Record<string, unknown> = {}, source = SOURCE) {
    return client.callTool({
        name: 'export_roadmap',
        arguments: { source, format, now: '2025-01-08', ...extra },
    });
}

function svgWidth(svg: string): number {
    const match = /<svg[^>]*\swidth="([\d.]+)"/.exec(svg);
    expect(match, 'svg width').not.toBeNull();
    return Number(match?.[1]);
}

describe('@nowline/mcp: from', () => {
    it('render_roadmap starts the drawing at the date', async () => {
        const full = await render();
        const cut = await render({ from: '2025-03-10' });
        expect(cut.isError, textOf(cut)).toBeFalsy();
        expect(textOf(cut)).toContain('data-cut="left"');
        expect(textOf(full)).not.toContain('data-cut="left"');
        expect(svgWidth(textOf(cut))).toBeLessThan(svgWidth(textOf(full)));
    });

    it('export_roadmap starts the drawing at the date', async () => {
        const full = await exportRoadmap('svg');
        const cut = await exportRoadmap('svg', { from: '2025-03-10' });
        expect(cut.isError, textOf(cut)).toBeFalsy();
        expect(svgWidth(textOf(cut))).toBeLessThan(svgWidth(textOf(full)));
    });

    it('a date on or before the roadmap start changes nothing', async () => {
        const full = await render();
        expect(textOf(await render({ from: '2025-01-06' }))).toBe(textOf(full));
        expect(textOf(await render({ from: '2020-01-01' }))).toBe(textOf(full));
    });

    it('draws a window with until, and a piece agrees with the whole where they overlap', async () => {
        const window = await render({ from: '2025-02-03', until: '2025-03-14' });
        expect(window.isError, textOf(window)).toBeFalsy();
        const svg = textOf(window);
        expect(svg).toContain('data-cut="left"');
        expect(svg).toContain('data-cut="right"');
    });

    it('starts every drawn format at the date', async () => {
        for (const format of ['png', 'pdf', 'pptx', 'html']) {
            const result = await exportRoadmap(format, { from: '2025-03-10' });
            expect(result.isError, `${format}: ${textOf(result)}`).toBeFalsy();
        }
    });

    it('is an input error for a format that is not drawn, naming the drawn ones', async () => {
        for (const format of ['xlsx', 'msproj', 'mermaid']) {
            const error = errorOf(await exportRoadmap(format, { from: '2025-03-10' }));
            expect(error.code).toBe('NL.MCP.INPUT');
            expect(error.message).toBe(
                `--from applies to svg, png, pdf, pptx and html, not ${format}.`,
            );
        }
    });

    it('treats "-" as unset for a format that is not drawn', async () => {
        expect((await exportRoadmap('xlsx', { from: '-' })).isError).toBeFalsy();
    });

    it('rejects a malformed date at the schema', async () => {
        expect((await render({ from: '2025-13-40x' })).isError).toBe(true);
    });

    it('rejects a date that is not on the calendar', async () => {
        const error = errorOf(await render({ from: '2025-02-30' }));
        expect(error.code).toBe('NL.MCP.INPUT');
        expect(error.message).toContain('Invalid from "2025-02-30"');
        expect(error.message).toContain('YYYY-MM-DD');
    });

    it("is an input error for a date after the roadmap's end, from both tools", async () => {
        for (const result of [
            await render({ from: '2026-01-01' }),
            await exportRoadmap('svg', { from: '2026-01-01' }),
        ]) {
            const error = errorOf(result);
            expect(error.code).toBe('NL.MCP.INPUT');
            expect(error.message).toMatch(
                /^--from 2026-01-01 is after the roadmap's end, \d{4}-\d{2}-\d{2}$/,
            );
        }
    });

    it('is an input error for a date after until, from both tools', async () => {
        for (const result of [
            await render({ from: '2025-03-10', until: '2025-02-14' }),
            await exportRoadmap('svg', { from: '2025-03-10', until: '2025-02-14' }),
        ]) {
            const error = errorOf(result);
            expect(error.code).toBe('NL.MCP.INPUT');
            expect(error.message).toBe('--from 2025-03-10 is after --until 2025-02-14');
        }
    });

    it('reports a window that leaves out every item as a notice, not an error', async () => {
        const rendered = await render({ from: '2025-06-01' }, SOURCE_WITH_MILESTONE);
        const exported = await exportRoadmap('svg', { from: '2025-06-01' }, SOURCE_WITH_MILESTONE);
        for (const result of [rendered, exported]) {
            expect(result.isError, textOf(result)).toBeFalsy();
            expect(textOf(result)).toContain("after every item's end");
            const structured = result.structuredContent as { notices?: string[] };
            expect(structured.notices?.[0]).toBe(
                "--from 2025-06-01 is after every item's end; only the axis and lanes are drawn.",
            );
        }
    });

    it('gives no notice when something is drawn', async () => {
        const result = await render({ from: '2025-03-10' });
        expect((result.structuredContent as { notices?: string[] }).notices).toBeUndefined();
    });
});

describe('@nowline/mcp: from in the config file under --root', () => {
    function writeConfig(text: string): void {
        const file = path.join(root, '.config', 'nowline.yaml');
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, text);
    }

    it('reads the config key for a drawn format, bare or quoted', async () => {
        const explicit = textOf(await render({ from: '2025-03-10' }));
        writeConfig('from: 2025-03-10\n');
        expect(textOf(await render())).toBe(explicit);
        writeConfig('from: "2025-03-10"\n');
        expect(textOf(await render())).toBe(explicit);
    });

    it('lets the argument win, and "-" clear the file value', async () => {
        const full = textOf(await render());
        writeConfig('from: 2025-03-10\n');
        expect(textOf(await render({ from: '-' }))).toBe(full);
        const other = textOf(await render({ from: '2025-02-10' }));
        expect(other).not.toBe(full);
        expect(other).not.toBe(textOf(await render()));
    });

    it('carries the resolved start bound in the in-chat preview payload', async () => {
        const payloadOf = (result: ToolResult) =>
            JSON.parse(
                textOf(result)
                    .split('\n')
                    .find((line) => line.includes('"kind":"nowline.preview"')) ?? '{}',
            ) as { kind?: string; from?: string };
        const fromArg = payloadOf(await render({ preview: true, from: '2025-02-14' }));
        expect(fromArg.kind).toBe('nowline.preview');
        expect(fromArg.from).toBe('2025-02-14');
        writeConfig('from: 2025-03-14\n');
        expect(payloadOf(await render({ preview: true })).from).toBe('2025-03-14');
        expect(payloadOf(await render({ preview: true, from: '-' })).from).toBeUndefined();
    });

    it('does not read the key for a format that is not drawn', async () => {
        writeConfig('from: 2025-03-10\n');
        expect((await exportRoadmap('xlsx')).isError).toBeFalsy();
    });

    it('names the key and the file for a bad value', async () => {
        writeConfig('from: soon\n');
        const error = errorOf(await render());
        expect(error.code).toBe('NL.MCP.INPUT');
        expect(error.message).toContain('Invalid config from "soon"');
        expect(error.message).toContain('nowline.yaml');
    });

    it('ignores a bad key for a format that is not drawn', async () => {
        writeConfig('from: soon\n');
        expect((await exportRoadmap('xlsx')).isError).toBeFalsy();
    });

    it('names the config key when a file value is after the cutoff', async () => {
        writeConfig('from: 2025-03-10\n');
        const error = errorOf(await render({ until: '2025-02-14' }));
        expect(error.code).toBe('NL.MCP.INPUT');
        expect(error.message).toBe('config from 2025-03-10 is after --until 2025-02-14');
    });

    it("names the config key when a file value is after the roadmap's end, from both tools", async () => {
        writeConfig('from: 2026-01-01\n');
        for (const result of [await render(), await exportRoadmap('svg')]) {
            const error = errorOf(result);
            expect(error.code).toBe('NL.MCP.INPUT');
            expect(error.message).toMatch(
                /^config from 2026-01-01 is after the roadmap's end, \d{4}-\d{2}-\d{2}$/,
            );
        }
        // An argument over the file's value is the call's own, so it is named as one.
        const argument = errorOf(await render({ from: '2026-02-01' }));
        expect(argument.message).toMatch(/^--from 2026-02-01 is after the roadmap's end/);
    });

    it('names the config key for a file until before the roadmap start', async () => {
        writeConfig('until: 2024-06-01\n');
        const error = errorOf(await render());
        expect(error.message).toMatch(/^config until 2024-06-01 is before the roadmap's start/);
        const argument = errorOf(await render({ until: '2024-06-01' }));
        expect(argument.message).toMatch(/^--until 2024-06-01 is before the roadmap's start/);
    });

    it('lets a file from and an until argument make a window', async () => {
        writeConfig('from: 2025-02-03\n');
        const svg = textOf(await render({ until: '2025-03-14' }));
        expect(svg).toContain('data-cut="left"');
        expect(svg).toContain('data-cut="right"');
    });
});

describe('resolveMcpWindow', () => {
    it('is empty when nothing sets it', () => {
        expect(resolveMcpWindow('svg', {}, NO_CONFIG_FILE)).toEqual({ window: {}, sources: {} });
    });

    it('reads each day as UTC midnight', () => {
        const { window } = resolveMcpWindow('png', { from: '2025-02-14', until: '2025-03-14' });
        expect(window.from?.toISOString()).toBe('2025-02-14T00:00:00.000Z');
        expect(window.until?.toISOString()).toBe('2025-03-14T00:00:00.000Z');
    });

    it('throws the shared format message for an explicit date on a format that is not drawn', () => {
        expect(() => resolveMcpWindow('xlsx', { from: '2025-02-14' })).toThrow(InputRequiredError);
        expect(() => resolveMcpWindow('xlsx', { until: '2025-02-14' })).toThrow(InputRequiredError);
    });

    it('throws when from is after until', () => {
        expect(() => resolveMcpWindow('svg', { from: '2025-03-14', until: '2025-02-14' })).toThrow(
            '--from 2025-03-14 is after --until 2025-02-14',
        );
    });

    it('names a value the call gave as its flag and one from the file as the config key', () => {
        const file = { ...NO_CONFIG_FILE, config: { from: '2025-02-03', until: '2025-04-04' } };
        expect(resolveMcpWindow('svg', { from: '2025-03-10' }, file).sources).toEqual({
            from: { kind: 'argument', name: '--from' },
            until: { kind: 'rc', key: 'until' },
        });
        expect(resolveMcpWindow('svg', { until: '2025-03-10' }, file).sources).toEqual({
            from: { kind: 'rc', key: 'from' },
            until: { kind: 'argument', name: '--until' },
        });
        // `-` clears the file's value, so there is none to name.
        expect(resolveMcpWindow('svg', { from: '-' }, file).window.from).toBeUndefined();
    });

    it('names the config key when a file value is after the other bound', () => {
        const file = { ...NO_CONFIG_FILE, config: { from: '2025-03-14' } };
        expect(() => resolveMcpWindow('svg', { until: '2025-02-14' }, file)).toThrow(
            'config from 2025-03-14 is after --until 2025-02-14',
        );
        const both = { ...NO_CONFIG_FILE, config: { from: '2025-03-14', until: '2025-02-14' } };
        expect(() => resolveMcpWindow('svg', {}, both)).toThrow(
            'config from 2025-03-14 is after config until 2025-02-14',
        );
    });
});

describe('@nowline/mcp: get_capabilities', () => {
    it('lists the formats that take from', async () => {
        const result = await client.callTool({ name: 'get_capabilities', arguments: {} });
        const caps = result.structuredContent as { fromFormats: string[]; untilFormats: string[] };
        expect(caps.fromFormats).toEqual(['svg', 'png', 'pdf', 'pptx', 'html']);
        expect(caps.untilFormats).toEqual(['svg', 'png', 'pdf', 'pptx', 'html']);
    });
});
