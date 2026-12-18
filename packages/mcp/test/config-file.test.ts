// The config file under the server's root (specs/paged-export.md D2, D8):
// `export_roadmap` and `render_roadmap` read it on every call, below the tool
// arguments and above the defaults. The hosted mode never reads one, and a
// `.nowlinerc` or a removed key is the tool's input error.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Client } from '@modelcontextprotocol/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { NO_CONFIG_FILE, readMcpConfig } from '../src/config-file.js';
import { InputRequiredError } from '../src/diagnostics.js';
import { resolveMcpOptions, resolveMcpPageOptions } from '../src/options.js';
import { type Connected, connectEra } from './support/connect.js';

const MINIMAL = [
    'nowline v1',
    '',
    'roadmap config-test "Config Test" start:2025-01-06 scale:1w',
    '',
    'swimlane lane "Lane"',
    '  item foo "Foo" duration:1w',
].join('\n');

type ToolResult = Awaited<ReturnType<Client['callTool']>>;

function textOf(result: ToolResult): string {
    return result.content
        .filter((c) => c.type === 'text')
        .map((c) => (c as { text: string }).text)
        .join('\n');
}

// The user config directory and home are pointed at an empty directory, so a
// developer's own `~/.config/nowline.yaml` or `~/.nowlinerc` can't leak in.
const ENV_KEYS = ['HOME', 'USERPROFILE', 'XDG_CONFIG_HOME', 'APPDATA'] as const;
let savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};
let home: string;

beforeAll(() => {
    home = mkdtempSync(path.join(os.tmpdir(), 'nowline-mcp-home-'));
    savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
    process.env.HOME = home;
    process.env.USERPROFILE = home;
    process.env.XDG_CONFIG_HOME = path.join(home, '.config');
    // The Windows user directory, the same one, so the fallback test holds there too.
    process.env.APPDATA = path.join(home, '.config');
});

afterAll(() => {
    for (const key of ENV_KEYS) {
        if (savedEnv[key] === undefined) delete process.env[key];
        else process.env[key] = savedEnv[key];
    }
    rmSync(home, { recursive: true, force: true });
});

function writeConfig(dir: string, text: string): string {
    const file = path.join(dir, '.config', 'nowline.yaml');
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
    return file;
}

describe('readMcpConfig', () => {
    let root: string;

    beforeEach(() => {
        root = mkdtempSync(path.join(os.tmpdir(), 'nowline-mcp-config-'));
    });

    afterEach(() => {
        rmSync(root, { recursive: true, force: true });
    });

    it('is empty when the root and the user directory have no file', async () => {
        expect(await readMcpConfig(root)).toEqual(NO_CONFIG_FILE);
    });

    it('reads <root>/.config/nowline.yaml', async () => {
        const file = writeConfig(root, 'theme: dark\npdf:\n  page-size: a4\n');
        expect(await readMcpConfig(root)).toEqual({
            config: { theme: 'dark', pdf: { 'page-size': 'a4' } },
            path: file,
        });
    });

    it('falls back to the user config file', async () => {
        const file = path.join(home, '.config', 'nowline.yaml');
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, 'width: 900\n');
        try {
            expect(await readMcpConfig(root)).toEqual({ config: { width: 900 }, path: file });
        } finally {
            rmSync(file);
        }
    });

    it('refuses a .nowlinerc under the root with the CLI text', async () => {
        const rc = path.join(root, '.nowlinerc');
        writeFileSync(rc, 'theme: dark\n');
        await expect(readMcpConfig(root)).rejects.toThrow(InputRequiredError);
        await expect(readMcpConfig(root)).rejects.toThrow(
            `${rc} is no longer read. Move its settings to .config/nowline.yaml with kebab-case keys (nowline --print-config shows them all), then delete it.`,
        );
    });

    it('refuses a removed key, naming the file', async () => {
        const file = writeConfig(root, 'pdfPageSize: a4\n');
        await expect(readMcpConfig(root)).rejects.toThrow(
            `${file}: renamed keys: pdfPageSize is now pdf: page-size. Run nowline --print-config to see every key.`,
        );
    });

    it('refuses a .yml at a searched name', async () => {
        mkdirSync(path.join(root, '.config'), { recursive: true });
        writeFileSync(path.join(root, '.config', 'nowline.yml'), 'theme: dark\n');
        await expect(readMcpConfig(root)).rejects.toThrow(
            /rename it to .*nowline\.yaml; only \.yaml is read\.$/,
        );
    });
});

describe('resolveMcpOptions and resolveMcpPageOptions over a config file', () => {
    const file = {
        config: { theme: 'dark', width: 900, pdf: { 'page-size': 'a4', margin: '1in' } },
        path: '/repo/.config/nowline.yaml',
    };

    it('takes theme and width from the file', () => {
        const resolved = resolveMcpOptions({}, undefined, file);
        expect(resolved.options.theme).toBe('dark');
        expect(resolved.options.width).toBe(900);
        // A theme the file chose is a choice, so the preview uses it too.
        expect(resolved.theme).toBe('dark');
    });

    it('lets an argument win over the file', () => {
        const resolved = resolveMcpOptions({ theme: 'light', width: 1200 }, undefined, file);
        expect(resolved.options.theme).toBe('light');
        expect(resolved.options.width).toBe(1200);
    });

    it("takes the export format's page block from the file, under the argument block", () => {
        expect(resolveMcpPageOptions('pdf', {}, file)).toEqual({
            pageSize: { kind: 'preset', name: 'a4' },
            pageSizeSource: { kind: 'rc', key: 'pdf.page-size' },
            margin: { top: 72, right: 72, bottom: 72, left: 72 },
        });
        expect(resolveMcpPageOptions('pdf', { pdf: { pageSize: 'letter' } }, file)).toEqual({
            pageSize: { kind: 'preset', name: 'letter' },
            pageSizeSource: { kind: 'argument', name: 'pdf.pageSize' },
            margin: { top: 72, right: 72, bottom: 72, left: 72 },
        });
        // The pdf block is not read for pptx.
        expect(resolveMcpPageOptions('pptx', {}, file)).toEqual({});
    });

    it('takes pdf.pages from the file, under the argument', () => {
        const paged = { config: { pdf: { pages: 'auto' } }, path: file.path };
        expect(resolveMcpPageOptions('pdf', {}, paged)).toEqual({ pages: 'auto' });
        expect(resolveMcpPageOptions('pdf', { pdf: { pages: 1 } }, paged)).toEqual({ pages: 1 });
        // YAML gives 1 as a number.
        const one = { config: { pdf: { pages: 1 } }, path: file.path };
        expect(resolveMcpPageOptions('pdf', {}, one)).toEqual({ pages: 1 });
        expect(() =>
            resolveMcpPageOptions(
                'pdf',
                {},
                { config: { pdf: { pages: 'all' } }, path: file.path },
            ),
        ).toThrow(`Invalid config pdf.pages "all" in ${file.path}`);
    });

    it('names the config key and file for a bad value', () => {
        expect(() =>
            resolveMcpOptions({}, undefined, { config: { theme: 'neon' }, path: file.path }),
        ).toThrow(`Invalid config theme "neon" in ${file.path}. Expected one of:`);
        expect(() =>
            resolveMcpPageOptions(
                'pdf',
                {},
                { config: { pdf: { margin: 'wide' } }, path: file.path },
            ),
        ).toThrow(`Invalid config pdf.margin "wide" in ${file.path}:`);
    });
});

describe('@nowline/mcp reads the config file under its root', () => {
    let root: string;
    let connected: Connected;
    let client: Client;

    beforeAll(async () => {
        root = mkdtempSync(path.join(os.tmpdir(), 'nowline-mcp-root-'));
        connected = await connectEra('2025', {
            server: { allowedRoot: root },
        });
        client = connected.client;
    });

    afterAll(async () => {
        await connected?.close();
        rmSync(root, { recursive: true, force: true });
    });

    afterEach(() => {
        rmSync(path.join(root, '.config'), { recursive: true, force: true });
        rmSync(path.join(root, '.nowlinerc'), { force: true });
    });

    async function call(name: string, args: Record<string, unknown>): Promise<ToolResult> {
        return client.callTool({
            name,
            arguments: { source: MINIMAL, now: '2025-01-15', ...args },
        });
    }

    async function exportBytes(args: Record<string, unknown>): Promise<Buffer> {
        const result = await call('export_roadmap', args);
        expect(result.isError, textOf(result)).toBeFalsy();
        const block = result.content.find((c) => c.type === 'resource') as
            | { resource: { blob: string } }
            | undefined;
        expect(block).toBeDefined();
        return Buffer.from(block!.resource.blob, 'base64');
    }

    it('applies theme and pdf page-size from .config/nowline.yaml to an export', async () => {
        const plain = await exportBytes({ format: 'pdf' });
        const explicit = await exportBytes({
            format: 'pdf',
            theme: 'dark',
            pdf: { pageSize: 'a4' },
        });
        expect(explicit.equals(plain)).toBe(false);
        // Read on each call: written after the server started.
        writeConfig(root, 'theme: dark\npdf:\n  page-size: a4\n');
        expect((await exportBytes({ format: 'pdf' })).equals(explicit)).toBe(true);
    });

    it('lets tool arguments override the file', async () => {
        const plain = await exportBytes({ format: 'pdf' });
        writeConfig(root, 'theme: dark\npdf:\n  page-size: a4\n');
        const overridden = await exportBytes({
            format: 'pdf',
            theme: 'light',
            pdf: { pageSize: 'letter' },
        });
        expect(overridden.equals(plain)).toBe(true);
    });

    it('applies the file theme to render_roadmap', async () => {
        const svgOf = async (args: Record<string, unknown>) => {
            const result = await call('render_roadmap', { format: 'svg', preview: false, ...args });
            expect(result.isError, textOf(result)).toBeFalsy();
            return textOf(result);
        };
        const dark = await svgOf({ theme: 'dark' });
        expect(dark).not.toBe(await svgOf({}));
        writeConfig(root, 'theme: dark\n');
        expect(await svgOf({})).toBe(dark);
    });

    it('is an input error when a .nowlinerc is under the root', async () => {
        const rc = path.join(root, '.nowlinerc');
        writeFileSync(rc, 'theme: dark\n');
        for (const name of ['export_roadmap', 'render_roadmap']) {
            const result = await call(name, { format: name === 'export_roadmap' ? 'pdf' : 'svg' });
            expect(result.isError).toBe(true);
            const { error } = JSON.parse(textOf(result)) as {
                error: { code: string; message: string };
            };
            expect(error.code).toBe('NL.MCP.INPUT');
            expect(error.message).toBe(
                `${rc} is no longer read. Move its settings to .config/nowline.yaml with kebab-case keys (nowline --print-config shows them all), then delete it.`,
            );
        }
    });
});

describe('@nowline/mcp hosted mode reads no config file', () => {
    let cwd: string;
    let previousCwd: string;
    let connected: Connected;
    let client: Client;
    const userFile = () => path.join(home, '.config', 'nowline.yaml');

    beforeAll(async () => {
        previousCwd = process.cwd();
        cwd = mkdtempSync(path.join(os.tmpdir(), 'nowline-mcp-hosted-config-'));
        process.chdir(cwd);
        connected = await connectEra('2025', { server: { localFiles: false } });
        client = connected.client;
    });

    afterAll(async () => {
        await connected?.close();
        process.chdir(previousCwd);
        rmSync(cwd, { recursive: true, force: true });
        rmSync(userFile(), { force: true });
    });

    async function exportBytes(args: Record<string, unknown>): Promise<Buffer> {
        const result = await client.callTool({
            name: 'export_roadmap',
            arguments: { source: MINIMAL, now: '2025-01-15', format: 'pdf', ...args },
        });
        expect(result.isError, textOf(result)).toBeFalsy();
        const block = result.content.find((c) => c.type === 'resource') as
            | { resource: { blob: string } }
            | undefined;
        return Buffer.from(block!.resource.blob, 'base64');
    }

    it('ignores a config file in the cwd and the user directory, and a .nowlinerc', async () => {
        const plain = await exportBytes({});
        writeConfig(cwd, 'theme: dark\npdf:\n  page-size: a4\n');
        mkdirSync(path.dirname(userFile()), { recursive: true });
        writeFileSync(userFile(), 'theme: dark\npdf:\n  page-size: a4\n');
        writeFileSync(path.join(cwd, '.nowlinerc'), 'theme: dark\n');
        expect((await exportBytes({})).equals(plain)).toBe(true);
        expect((await exportBytes({ theme: 'dark', pdf: { pageSize: 'a4' } })).equals(plain)).toBe(
            false,
        );
    });
});
