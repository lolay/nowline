// The hosted mode (`localFiles: false`, `--no-local-files`): the server has no
// file tools, takes no `path` or `output`, and returns every export inline.
// Spec: specs/mcp.md § Hosted mode.

import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Client } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mcpServerOptions } from '../src/start.js';
import { type Connected, connectEra, ERAS } from './support/connect.js';

const MINIMAL = [
    'nowline v1',
    '',
    'roadmap hosted-test "Hosted Test" start:2025-01-06 scale:1w',
    '',
    'swimlane lane "Lane"',
    '  item foo "Foo" duration:1w',
].join('\n');

const FILE_TOOLS = [
    'read_roadmap',
    'create_roadmap',
    'update_roadmap',
    'delete_roadmap',
    'list_roadmaps',
];
const PATH_TOOLS = [
    'validate_roadmap',
    'render_roadmap',
    'export_roadmap',
    'convert_roadmap',
    'share_roadmap',
];

type Tool = Awaited<ReturnType<Client['listTools']>>['tools'][number];

function properties(tool: Tool): string[] {
    return Object.keys((tool.inputSchema.properties ?? {}) as Record<string, unknown>);
}

describe('--no-local-files option plumbing', () => {
    it('is on by default and off only for an explicit false', () => {
        expect(mcpServerOptions(undefined).localFiles).toBeUndefined();
        expect(mcpServerOptions(undefined, undefined, undefined, true).localFiles).toBeUndefined();
        expect(mcpServerOptions(undefined, undefined, undefined, false).localFiles).toBe(false);
    });
});

describe.each(ERAS)('@nowline/mcp hosted mode (%s)', (era) => {
    let connected: Connected;
    let client: Client;
    let tools: Tool[];
    let cwd: string;
    let previousCwd: string;

    beforeAll(async () => {
        // The server resolves nothing against cwd here; an empty one proves no
        // tool writes there.
        previousCwd = process.cwd();
        cwd = mkdtempSync(path.join(os.tmpdir(), 'nowline-hosted-'));
        writeFileSync(path.join(cwd, 'secret.nowline'), MINIMAL);
        process.chdir(cwd);
        connected = await connectEra(era, { server: { localFiles: false } });
        client = connected.client;
        tools = (await client.listTools()).tools;
    });

    afterAll(async () => {
        await connected.close();
        process.chdir(previousCwd);
        rmSync(cwd, { recursive: true, force: true });
    });

    const tool = (name: string): Tool => {
        const found = tools.find((t) => t.name === name);
        if (!found) throw new Error(`no tool ${name}`);
        return found;
    };

    it('registers no file tool and keeps the other 15', () => {
        const names = tools.map((t) => t.name);
        for (const name of FILE_TOOLS) expect(names).not.toContain(name);
        expect(names).toHaveLength(15);
        expect(names).toContain('validate_roadmap');
        expect(names).toContain('get_reference');
    });

    it('drops `path` from every tool that took one', () => {
        for (const name of PATH_TOOLS) {
            expect(properties(tool(name)), name).not.toContain('path');
            expect(properties(tool(name)), name).toContain(
                name === 'convert_roadmap' ? 'to' : 'source',
            );
        }
    });

    it('drops `output` and offers only inline delivery', () => {
        expect(properties(tool('render_roadmap'))).not.toContain('output');
        const exportProps = properties(tool('export_roadmap'));
        expect(exportProps).not.toContain('output');
        expect(exportProps).toContain('delivery');
        const delivery = (
            tool('export_roadmap').inputSchema.properties as Record<string, { enum?: string[] }>
        ).delivery;
        expect(delivery.enum).toEqual(['inline']);
    });

    it('marks every tool read-only, since none can write a file', () => {
        for (const t of tools) {
            expect(t.annotations?.readOnlyHint, t.name).toBe(true);
            expect(t.annotations?.destructiveHint, t.name).toBeUndefined();
        }
    });

    it('server instructions carry no file-delivery guidance', () => {
        const instructions = client.getInstructions() ?? '';
        expect(instructions).toContain('render_roadmap');
        expect(instructions).not.toMatch(/auto-saved|configured folder|`output`|delivery:"file"/);
    });

    it('server instructions point at the preview Download and render every file by source', () => {
        const instructions = client.getInstructions() ?? '';
        expect(instructions).not.toContain('view-only');
        expect(instructions).toContain("preview's Download button");
        expect(instructions).toContain(
            'Render every `.nowline` file you write or are given, by `source`',
        );
        expect(instructions).not.toContain('export_roadmap_file');
    });

    it('render_roadmap describes the preview Download, not a view-only preview', () => {
        const description = tool('render_roadmap').description ?? '';
        expect(description).not.toContain('view-only');
        expect(description).toContain("preview's Download button");
    });

    it('rejects a `path` argument at the input schema', async () => {
        for (const name of PATH_TOOLS.filter((n) => n !== 'convert_roadmap')) {
            const args: Record<string, unknown> = {
                source: MINIMAL,
                path: 'secret.nowline',
                ...(name === 'export_roadmap' ? { format: 'svg' } : {}),
            };
            const rejected = await client
                .callTool({ name, arguments: args })
                .then((r) => r.isError === true)
                .catch(() => true);
            expect(rejected, name).toBe(true);
        }
    });

    it('rejects `output` and `delivery:"file"`', async () => {
        const output = await client
            .callTool({
                name: 'export_roadmap',
                arguments: { source: MINIMAL, format: 'svg', output: 'x.svg' },
            })
            .then((r) => r.isError === true)
            .catch(() => true);
        expect(output).toBe(true);
        const file = await client
            .callTool({
                name: 'export_roadmap',
                arguments: { source: MINIMAL, format: 'pdf', delivery: 'file' },
            })
            .then((r) => r.isError === true)
            .catch(() => true);
        expect(file).toBe(true);
    });

    it('returns a PDF inline and writes nothing', async () => {
        const result = await client.callTool({
            name: 'export_roadmap',
            arguments: { source: MINIMAL, format: 'pdf', now: '2025-01-15' },
        });
        expect(result.isError).toBeFalsy();
        const resource = result.content.find((c) => c.type === 'resource');
        expect(resource).toBeDefined();
        const blob = (resource as { resource: { mimeType: string; blob: string } }).resource;
        expect(blob.mimeType).toBe('application/pdf');
        expect(Buffer.from(blob.blob, 'base64').subarray(0, 4).toString()).toBe('%PDF');
        const structured = result.structuredContent as { path?: string; bytes?: number };
        expect(structured.path).toBeUndefined();
        expect(structured.bytes).toBeGreaterThan(0);
        expect(readdirSync(process.cwd())).toEqual(['secret.nowline']);
    });

    it('returns a pptx inline', async () => {
        const result = await client.callTool({
            name: 'export_roadmap',
            arguments: { source: MINIMAL, format: 'pptx', now: '2025-01-15' },
        });
        expect(result.isError).toBeFalsy();
        const resource = result.content.find((c) => c.type === 'resource') as
            | { resource: { mimeType: string; blob: string } }
            | undefined;
        expect(resource?.resource.mimeType).toContain('presentationml');
        expect(
            Buffer.from(resource?.resource.blob ?? '', 'base64')
                .subarray(0, 2)
                .toString(),
        ).toBe('PK');
        expect(readdirSync(process.cwd())).not.toContain('hosted-test.pptx');
    });

    it('returns a share link for `source`', async () => {
        const result = await client.callTool({
            name: 'share_roadmap',
            arguments: { source: MINIMAL },
        });
        expect(result.isError).toBeFalsy();
        expect((result.structuredContent as { shareUrl: string }).shareUrl).toMatch(/^https:\/\//);
    });

    it('still validates and renders source', async () => {
        const validated = await client.callTool({
            name: 'validate_roadmap',
            arguments: { source: MINIMAL },
        });
        expect((validated.structuredContent as { ok: boolean }).ok).toBe(true);
        const rendered = await client.callTool({
            name: 'render_roadmap',
            arguments: { source: MINIMAL, now: '2025-01-15' },
        });
        expect(rendered.isError).toBeFalsy();
        expect(JSON.stringify(rendered.content)).toContain('<svg');
    });

    it('refuses an include instead of reading the host filesystem', async () => {
        const withInclude = MINIMAL.replace(
            'roadmap hosted-test',
            'include "./secret.nowline" roadmap:isolate\n\nroadmap hosted-test',
        );
        const result = await client.callTool({
            name: 'validate_roadmap',
            arguments: { source: withInclude },
        });
        const structured = result.structuredContent as {
            ok: boolean;
            diagnostics: { code: string }[];
        };
        expect(structured.ok, JSON.stringify(structured)).toBe(false);
        expect(structured.diagnostics.some((d) => d.code === 'NL.E0209')).toBe(true);
    });

    it('does not read a logo file from the host filesystem', async () => {
        writeFileSync(
            path.join(cwd, 'logo.svg'),
            '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><desc>HOST-FILE-MARKER</desc></svg>',
        );
        const withLogo = MINIMAL.replace(
            'roadmap hosted-test "Hosted Test"',
            'roadmap hosted-test "Hosted Test" logo:"./logo.svg"',
        );
        const result = await client.callTool({
            name: 'render_roadmap',
            arguments: { source: withLogo, now: '2025-01-15', preview: false },
        });
        // The roadmap still draws, without the logo.
        expect(result.isError).toBeFalsy();
        const text = JSON.stringify(result.content);
        expect(text).toContain('<svg');
        expect(text).not.toContain('HOST-FILE-MARKER');
        expect(text).not.toContain('<image');
    });

    it('reports paths under a made-up root, never the working directory', async () => {
        const result = await client.callTool({
            name: 'validate_roadmap',
            arguments: { source: 'nowline v1\n\n@@@@' },
        });
        const text = JSON.stringify(result);
        expect(text).toContain('unnamed.nowline');
        expect(text).not.toContain(cwd);
        const json = await client.callTool({
            name: 'convert_roadmap',
            arguments: { source: MINIMAL, to: 'json' },
        });
        expect(JSON.stringify(json)).not.toContain(cwd);
    });
});

describe.each(ERAS)('@nowline/mcp default mode keeps its file tools (%s)', (era) => {
    it('still lists every file tool and the `path` argument', async () => {
        const connected = await connectEra(era);
        try {
            const { tools } = await connected.client.listTools();
            const names = tools.map((t) => t.name);
            for (const name of FILE_TOOLS) expect(names).toContain(name);
            const render = tools.find((t) => t.name === 'render_roadmap');
            expect(render && properties(render)).toContain('path');
            expect(render && properties(render)).toContain('output');
        } finally {
            await connected.close();
        }
    });
});
