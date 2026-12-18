// `until` stops a drawn render at a date (specs/render-cutoff.md D5 to D7):
// `render_roadmap` and `export_roadmap` take it as a `YYYY-MM-DD` string like
// `now`, the config file's `until:` is read for the drawn formats only, and a
// date before the roadmap's start or a format that isn't drawn is an input
// error. A cutoff before every item's start is a notice, not an error.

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
    'roadmap until-test "Until Test" start:2025-01-06 scale:1w',
    '',
    'swimlane lane "Lane"',
    '  item early "Early" duration:4w after:2025-02-03',
    '  item late "Later" duration:4w after:early',
    '  item last "Last" duration:4w after:late',
].join('\n');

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
    home = mkdtempSync(path.join(os.tmpdir(), 'nowline-mcp-until-home-'));
    savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
    process.env.HOME = home;
    process.env.USERPROFILE = home;
    process.env.XDG_CONFIG_HOME = path.join(home, '.config');
    process.env.APPDATA = path.join(home, '.config');
    root = mkdtempSync(path.join(os.tmpdir(), 'nowline-mcp-until-root-'));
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

function render(extra: Record<string, unknown> = {}) {
    return client.callTool({
        name: 'render_roadmap',
        arguments: {
            source: SOURCE,
            format: 'svg',
            now: '2025-01-08',
            preview: false,
            ...extra,
        },
    });
}

function exportRoadmap(format: string, extra: Record<string, unknown> = {}) {
    return client.callTool({
        name: 'export_roadmap',
        arguments: { source: SOURCE, format, now: '2025-01-08', ...extra },
    });
}

function svgWidth(svg: string): number {
    const match = /<svg[^>]*\swidth="([\d.]+)"/.exec(svg);
    expect(match, 'svg width').not.toBeNull();
    return Number(match?.[1]);
}

describe('@nowline/mcp: until', () => {
    it('render_roadmap cuts the drawing at the date', async () => {
        const full = await render();
        const cut = await render({ until: '2025-02-14' });
        expect(cut.isError, textOf(cut)).toBeFalsy();
        expect(textOf(cut)).not.toBe(textOf(full));
        expect(svgWidth(textOf(cut))).toBeLessThan(svgWidth(textOf(full)));
    });

    it('export_roadmap cuts the drawing at the date', async () => {
        const full = await exportRoadmap('svg');
        const cut = await exportRoadmap('svg', { until: '2025-02-14' });
        expect(cut.isError, textOf(cut)).toBeFalsy();
        expect(svgWidth(textOf(cut))).toBeLessThan(svgWidth(textOf(full)));
    });

    it('a date on or after the natural end changes nothing', async () => {
        const full = await render();
        expect(textOf(await render({ until: '2030-01-01' }))).toBe(textOf(full));
    });

    it('cuts every drawn format', async () => {
        for (const format of ['png', 'pdf', 'pptx', 'html']) {
            const result = await exportRoadmap(format, { until: '2025-02-14' });
            expect(result.isError, `${format}: ${textOf(result)}`).toBeFalsy();
        }
    });

    it('is an input error for a format that is not drawn, naming the drawn ones', async () => {
        for (const format of ['xlsx', 'msproj', 'mermaid']) {
            const error = errorOf(await exportRoadmap(format, { until: '2025-02-14' }));
            expect(error.code).toBe('NL.MCP.INPUT');
            expect(error.message).toBe(
                `--until applies to svg, png, pdf, pptx and html, not ${format}.`,
            );
        }
    });

    it('treats "-" as unset for a format that is not drawn', async () => {
        expect((await exportRoadmap('xlsx', { until: '-' })).isError).toBeFalsy();
    });

    it('rejects a malformed date at the schema', async () => {
        const result = await render({ until: '2025-13-40x' });
        expect(result.isError).toBe(true);
    });

    it('rejects a date that is not on the calendar', async () => {
        const error = errorOf(await render({ until: '2025-02-30' }));
        expect(error.code).toBe('NL.MCP.INPUT');
        expect(error.message).toContain('Invalid until "2025-02-30"');
        expect(error.message).toContain('YYYY-MM-DD');
    });

    it('is an input error for a date before the roadmap start, from both tools', async () => {
        for (const result of [
            await render({ until: '2024-12-01' }),
            await exportRoadmap('svg', { until: '2024-12-01' }),
        ]) {
            const error = errorOf(result);
            expect(error.code).toBe('NL.MCP.INPUT');
            expect(error.message).toBe(
                "--until 2024-12-01 is before the roadmap's start, 2025-01-06",
            );
        }
    });

    it('reports a cutoff before every item as a notice, not an error', async () => {
        const rendered = await render({ until: '2025-01-13' });
        const exported = await exportRoadmap('svg', { until: '2025-01-13' });
        for (const result of [rendered, exported]) {
            expect(result.isError, textOf(result)).toBeFalsy();
            expect(textOf(result)).toContain("before every item's start");
            const structured = result.structuredContent as { notices?: string[] };
            expect(structured.notices?.[0]).toBe(
                "--until 2025-01-13 is before every item's start; only the axis and lanes are drawn.",
            );
        }
    });

    it('gives no notice when something is drawn', async () => {
        const result = await render({ until: '2025-02-14' });
        expect((result.structuredContent as { notices?: string[] }).notices).toBeUndefined();
    });
});

describe('@nowline/mcp: until from the config file under --root', () => {
    function writeConfig(text: string): void {
        const file = path.join(root, '.config', 'nowline.yaml');
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, text);
    }

    it('reads the config key for a drawn format, bare or quoted', async () => {
        const explicit = textOf(await render({ until: '2025-02-14' }));
        writeConfig('until: 2025-02-14\n');
        expect(textOf(await render())).toBe(explicit);
        writeConfig('until: "2025-02-14"\n');
        expect(textOf(await render())).toBe(explicit);
    });

    it('lets the argument win, and "-" clear the file value', async () => {
        const full = textOf(await render());
        writeConfig('until: 2025-02-14\n');
        expect(textOf(await render({ until: '-' }))).toBe(full);
        const other = textOf(await render({ until: '2025-03-14' }));
        expect(other).not.toBe(full);
        expect(other).not.toBe(textOf(await render()));
    });

    it('carries the resolved cutoff in the in-chat preview payload', async () => {
        const payloadOf = (result: ToolResult) =>
            JSON.parse(
                textOf(result)
                    .split('\n')
                    .find((line) => line.includes('"kind":"nowline.preview"')) ?? '{}',
            ) as { kind?: string; until?: string };
        const fromArg = payloadOf(await render({ preview: true, until: '2025-02-14' }));
        expect(fromArg.kind).toBe('nowline.preview');
        expect(fromArg.until).toBe('2025-02-14');
        writeConfig('until: 2025-03-14\n');
        expect(payloadOf(await render({ preview: true })).until).toBe('2025-03-14');
        expect(payloadOf(await render({ preview: true, until: '-' })).until).toBeUndefined();
    });

    it('does not read the key for a format that is not drawn', async () => {
        writeConfig('until: 2025-02-14\n');
        expect((await exportRoadmap('xlsx')).isError).toBeFalsy();
    });

    it('names the key and the file for a bad value', async () => {
        writeConfig('until: soon\n');
        const error = errorOf(await render());
        expect(error.code).toBe('NL.MCP.INPUT');
        expect(error.message).toContain('Invalid config until "soon"');
        expect(error.message).toContain('nowline.yaml');
    });

    it('ignores a bad key for a format that is not drawn', async () => {
        writeConfig('until: soon\n');
        expect((await exportRoadmap('xlsx')).isError).toBeFalsy();
    });
});

describe('resolveMcpWindow until', () => {
    it('is undefined when nothing sets it', () => {
        expect(resolveMcpWindow('svg', {}, NO_CONFIG_FILE).window.until).toBeUndefined();
    });

    it('reads the day as UTC midnight', () => {
        expect(resolveMcpWindow('png', { until: '2025-02-14' }).window.until?.toISOString()).toBe(
            '2025-02-14T00:00:00.000Z',
        );
    });

    it('throws the shared format message for an explicit date on a format that is not drawn', () => {
        expect(() => resolveMcpWindow('xlsx', { until: '2025-02-14' })).toThrow(InputRequiredError);
    });
});

describe('@nowline/mcp: get_capabilities', () => {
    it('lists the formats that take until', async () => {
        const result = await client.callTool({ name: 'get_capabilities', arguments: {} });
        const caps = result.structuredContent as { untilFormats: string[] };
        expect(caps.untilFormats).toEqual(['svg', 'png', 'pdf', 'pptx', 'html']);
    });
});
