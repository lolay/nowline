// `export_roadmap_file`: the app-only tool the preview's Download calls
// (specs/mcp.md § Download from the preview). It returns one embedded file for
// the view to hand to the host, with `export_roadmap`'s bytes for the same
// source, and a host that honours `_meta.ui.visibility` never shows it to the model.

import type { Client } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { previewActions } from '../src/preview-actions.js';
import { type Connected, connectEra, ERAS } from './support/connect.js';

const SOURCE = [
    'nowline v1',
    '',
    'roadmap launch "Launch" start:2026-07-01 scale:2w',
    '',
    'swimlane web "Web"',
    '  item a "Design" duration:3w',
    '  item b "Build" duration:2w after:a',
].join('\n');

// The file name each format is saved under: `<roadmap id><extension>`.
const FORMATS = [
    { format: 'pdf', file: 'launch.pdf', mime: 'application/pdf', text: false },
    { format: 'png', file: 'launch.png', mime: 'image/png', text: false },
    { format: 'svg', file: 'launch.svg', mime: 'image/svg+xml', text: true },
    {
        format: 'pptx',
        file: 'launch.pptx',
        mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        text: false,
    },
    {
        format: 'xlsx',
        file: 'launch.xlsx',
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        text: false,
    },
    { format: 'html', file: 'launch.html', mime: 'text/html', text: true },
    { format: 'mermaid', file: 'launch.md', mime: 'text/markdown', text: true },
    { format: 'msproj', file: 'launch.xml', mime: 'application/xml', text: true },
] as const;

type Block = { type: string; [key: string]: unknown };
type ToolResult = { content?: Block[]; isError?: boolean; structuredContent?: unknown };

/** What a host that honours `_meta.ui.visibility` lists for the model: the default is both. */
function modelVisible(tools: { name: string; _meta?: Record<string, unknown> }[]): string[] {
    return tools
        .filter((t) => {
            const visibility = (t._meta?.ui as { visibility?: string[] } | undefined)?.visibility;
            return visibility === undefined || visibility.includes('model');
        })
        .map((t) => t.name);
}

/** The bytes `export_roadmap` returned for a format, from whichever block carries them. */
function exportedBytes(result: ToolResult): Buffer {
    const block = result.content?.find((b) => ['resource', 'image', 'text'].includes(b.type));
    if (!block) throw new Error('no file block');
    if (block.type === 'image') return Buffer.from(block.data as string, 'base64');
    if (block.type === 'text') return Buffer.from(block.text as string, 'utf-8');
    const resource = block.resource as { blob?: string; text?: string };
    return resource.blob !== undefined
        ? Buffer.from(resource.blob, 'base64')
        : Buffer.from(resource.text ?? '', 'utf-8');
}

async function callTool(client: Client, name: string, args: Record<string, unknown>) {
    return (await client.callTool({ name, arguments: args })) as ToolResult;
}

describe.each(ERAS)('export_roadmap_file (%s)', (era) => {
    let connected: Connected;
    let client: Client;

    beforeAll(async () => {
        connected = await connectEra(era);
        client = connected.client;
    });

    afterAll(async () => {
        await connected.close();
    });

    it('is hidden from the model and callable by the app', async () => {
        const { tools } = await client.listTools();
        const tool = tools.find((t) => t.name === 'export_roadmap_file');
        expect(tool?._meta?.ui).toEqual({ visibility: ['app'] });
        expect(modelVisible(tools as never)).not.toContain('export_roadmap_file');
        // Every other tool stays in front of the model.
        expect(modelVisible(tools as never)).toContain('export_roadmap');
        expect(modelVisible(tools as never)).toContain('render_roadmap');
    });

    it('takes the source and a format and nothing else', async () => {
        const { tools } = await client.listTools();
        const schema = tools.find((t) => t.name === 'export_roadmap_file')?.inputSchema as {
            properties: Record<string, { enum?: string[] }>;
            required?: string[];
            additionalProperties?: unknown;
        };
        expect(Object.keys(schema.properties).sort()).toEqual(['format', 'source']);
        expect([...(schema.required ?? [])].sort()).toEqual(['format', 'source']);
        expect([...(schema.properties.format?.enum ?? [])].sort()).toEqual(
            FORMATS.map((f) => f.format).sort(),
        );
        // Strict: a stray `path` or `output` is refused, not ignored.
        expect(schema.additionalProperties).toBe(false);
        const refused = await callTool(client, 'export_roadmap_file', {
            source: SOURCE,
            format: 'svg',
            path: '/etc/passwd',
        }).catch((err) => ({ isError: true, content: [{ type: 'text', text: String(err) }] }));
        expect(refused.isError).toBe(true);
    });

    it('is offered every format the preview lists, and no other', async () => {
        // The strip's list (preview-actions.ts), the view's known ids (ui/payload.ts) and this
        // tool's enum are three copies of one list: this ties the list to the tool.
        const download = previewActions(SOURCE).find((a) => a.kind === 'download');
        const listed =
            download?.kind === 'download'
                ? download.formats.map((f) => f.id).filter((id) => id !== 'nowline')
                : [];
        const { tools } = await client.listTools();
        const schema = tools.find((t) => t.name === 'export_roadmap_file')?.inputSchema as {
            properties: { format: { enum: string[] } };
        };
        expect([...listed].sort()).toEqual([...schema.properties.format.enum].sort());
        expect([...listed].sort()).toEqual(FORMATS.map((f) => f.format).sort());
    });

    it.each(FORMATS)('returns $format as one embedded file named $file', async (f) => {
        const result = await callTool(client, 'export_roadmap_file', {
            source: SOURCE,
            format: f.format,
        });
        expect(result.isError).not.toBe(true);
        expect(result.content).toHaveLength(1);
        const [block] = result.content ?? [];
        expect(block?.type).toBe('resource');
        const resource = block?.resource as {
            uri: string;
            mimeType: string;
            blob?: string;
            text?: string;
        };
        expect(resource.uri).toBe(`file:///${f.file}`);
        expect(resource.mimeType).toBe(f.mime);
        expect(typeof (f.text ? resource.text : resource.blob)).toBe('string');
        expect(f.text ? resource.blob : resource.text).toBeUndefined();
    });

    it.each(FORMATS)('returns the bytes export_roadmap returns for $format', async (f) => {
        const viaFile = await callTool(client, 'export_roadmap_file', {
            source: SOURCE,
            format: f.format,
        });
        const viaExport = await callTool(client, 'export_roadmap', {
            source: SOURCE,
            format: f.format,
            delivery: 'inline',
        });
        expect(viaExport.isError).not.toBe(true);
        const fileBlock = viaFile.content?.[0]?.resource as { blob?: string; text?: string };
        const fileBytes =
            fileBlock.blob !== undefined
                ? Buffer.from(fileBlock.blob, 'base64')
                : Buffer.from(fileBlock.text ?? '', 'utf-8');
        expect(fileBytes.length).toBeGreaterThan(0);
        expect(fileBytes.equals(exportedBytes(viaExport))).toBe(true);
    });

    it('refuses a source with errors the way export_roadmap does', async () => {
        const bad = 'nowline v1\n\nroadmap r "R"\n\nswimlane s "S"\n  item a "A" after:nope\n';
        const viaFile = await callTool(client, 'export_roadmap_file', {
            source: bad,
            format: 'svg',
        });
        const viaExport = await callTool(client, 'export_roadmap', { source: bad, format: 'svg' });
        expect(viaFile.isError).toBe(true);
        expect(viaFile.content).toEqual(viaExport.content);
    });
});

describe('export_roadmap_file in hosted mode', () => {
    let connected: Connected;

    beforeAll(async () => {
        connected = await connectEra('2025', { server: { localFiles: false } });
    });

    afterAll(async () => {
        await connected.close();
    });

    it('is listed, app-only, with the same two inputs', async () => {
        const { tools } = await connected.client.listTools();
        const tool = tools.find((t) => t.name === 'export_roadmap_file');
        expect(tool?._meta?.ui).toEqual({ visibility: ['app'] });
        const schema = tool?.inputSchema as { properties: object };
        expect(Object.keys(schema.properties).sort()).toEqual(['format', 'source']);
    });

    it('returns an embedded file', async () => {
        const result = await callTool(connected.client, 'export_roadmap_file', {
            source: SOURCE,
            format: 'pdf',
        });
        expect(result.isError).not.toBe(true);
        const resource = result.content?.[0]?.resource as { uri: string };
        expect(resource.uri).toBe('file:///launch.pdf');
    });
});
