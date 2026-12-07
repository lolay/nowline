// MCP renders on the bundled DejaVu pair on every surface
// (specs/export-determinism.md): `headless: true` outranks NOWLINE_FONT_SANS
// and NOWLINE_FONT_MONO, so an operator's env cannot change a canonical export.

import { mkdtempSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { BUNDLED_MONO_PATH } from '@nowline/export-core/fonts/node';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMcpServer } from '../src/server.js';

const SOURCE = [
    'nowline v1',
    '',
    'roadmap fonts "Fonts" start:2025-01-06 scale:1w',
    '',
    'swimlane lane "Lane"',
    '  item foo "Foo Item" duration:1w',
].join('\n');

let tmpDir: string;
let client: Client;
let serverTransport: InMemoryTransport;
let clientTransport: InMemoryTransport;

beforeAll(async () => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), 'nowline-mcp-font-env-'));
    const server = createMcpServer({ allowedRoot: tmpDir });
    [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    client = new Client({ name: 'test-client', version: '1.0.0' });
    await client.connect(clientTransport);
});

afterAll(async () => {
    await clientTransport.close().catch(() => undefined);
    await serverTransport.close().catch(() => undefined);
    rmSync(tmpDir, { recursive: true, force: true });
});

async function renderPng(): Promise<string> {
    const result = await client.callTool({
        name: 'render_roadmap',
        arguments: { source: SOURCE, format: 'png', now: '2025-01-08', preview: false },
    });
    expect(result.isError).toBeFalsy();
    const image = result.content.find((c) => c.type === 'image') as
        | { type: 'image'; data: string }
        | undefined;
    expect(image).toBeDefined();
    return image?.data ?? '';
}

describe('@nowline/mcp: bundled fonts despite NOWLINE_FONT_*', () => {
    it('renders the same PNG with NOWLINE_FONT_SANS and NOWLINE_FONT_MONO set', async () => {
        const before = {
            sans: process.env.NOWLINE_FONT_SANS,
            mono: process.env.NOWLINE_FONT_MONO,
        };
        const unset = await renderPng();
        try {
            // The mono face as the sans font: it would change the glyphs if it applied.
            process.env.NOWLINE_FONT_SANS = BUNDLED_MONO_PATH;
            process.env.NOWLINE_FONT_MONO = BUNDLED_MONO_PATH;
            const withEnv = await renderPng();
            expect(withEnv).toBe(unset);
        } finally {
            for (const [name, value] of [
                ['NOWLINE_FONT_SANS', before.sans],
                ['NOWLINE_FONT_MONO', before.mono],
            ] as const) {
                if (value === undefined) delete process.env[name];
                else process.env[name] = value;
            }
        }
    });
});
