// `--share-origin`: where share links open. One rule (src/share-origin.ts), two
// link surfaces (the share_roadmap result and the preview strip's Nowline
// link), and a startup refusal for anything but an https origin.

import { DEFAULT_SHARE_BASE } from '@nowline/share-link';
import { describe, expect, it } from 'vitest';
import { createMcpServer } from '../src/server.js';
import {
    DEFAULT_SHARE_ORIGIN,
    InvalidShareOriginError,
    parseShareOrigin,
    shareBaseFor,
} from '../src/share-origin.js';
import { mcpServerOptions, startMcpServer } from '../src/start.js';
import { connectEra, ERAS, type Era } from './support/connect.js';

const SOURCE = [
    'nowline v1',
    '',
    'roadmap smoke-test "Smoke Test" start:2025-01-06 scale:1w',
    '',
    'swimlane test-lane "Test Lane"',
    '  item foo "Foo Item" duration:1w',
].join('\n');
const MCP_UI_EXTENSION = 'io.modelcontextprotocol/ui';

describe('parseShareOrigin', () => {
    it.each([
        ['https://app.example.test', 'https://app.example.test'],
        ['https://app.example.test/', 'https://app.example.test'],
        ['https://app.example.test:8443', 'https://app.example.test:8443'],
        ['  https://app.example.test  ', 'https://app.example.test'],
        ['HTTPS://App.Example.Test', 'https://app.example.test'],
    ])('accepts %j', (raw, origin) => {
        expect(parseShareOrigin(raw)).toBe(origin);
    });

    it.each([
        'http://app.example.test',
        'ftp://app.example.test',
        'app.example.test',
        'https://app.example.test/open',
        'https://app.example.test/some/path',
        'https://app.example.test?x=1',
        'https://app.example.test/?',
        'https://app.example.test#frag',
        'https://user:pw@app.example.test',
        'javascript:alert(1)',
        '',
        '   ',
    ])('refuses %j', (raw) => {
        expect(() => parseShareOrigin(raw)).toThrow(InvalidShareOriginError);
    });

    it('says what a valid origin is', () => {
        expect(() => parseShareOrigin('http://x.test')).toThrow(
            /--share-origin must be an https origin/,
        );
    });
});

describe('shareBaseFor', () => {
    it('appends /open to an origin and defaults to the production Free app', () => {
        expect(shareBaseFor('https://app.example.test')).toBe('https://app.example.test/open');
        expect(shareBaseFor(undefined)).toBe(DEFAULT_SHARE_BASE);
        expect(shareBaseFor(DEFAULT_SHARE_ORIGIN)).toBe(DEFAULT_SHARE_BASE);
    });
});

describe('startup', () => {
    it('mcpServerOptions carries a normalised origin and omits an absent one', () => {
        expect(mcpServerOptions(undefined, undefined, undefined, undefined)).not.toHaveProperty(
            'shareOrigin',
        );
        expect(
            mcpServerOptions(
                undefined,
                undefined,
                undefined,
                undefined,
                'https://app.example.test/',
            ),
        ).toMatchObject({ shareOrigin: 'https://app.example.test' });
    });

    it('refuses a non-https origin before binding anything', async () => {
        await expect(
            startMcpServer({ shareOrigin: 'http://app.example.test' }),
        ).rejects.toBeInstanceOf(InvalidShareOriginError);
        await expect(
            startMcpServer({ port: '6789', shareOrigin: 'https://app.example.test/open' }),
        ).rejects.toBeInstanceOf(InvalidShareOriginError);
    });

    it('createMcpServer refuses one too', () => {
        expect(() => createMcpServer({ shareOrigin: 'http://app.example.test' })).toThrow(
            InvalidShareOriginError,
        );
    });
});

describe.each(ERAS)('share links follow the share origin (%s)', (era: Era) => {
    it('share_roadmap opens the configured origin', async () => {
        const { client, close } = await connectEra(era, {
            server: { shareOrigin: 'https://app.example.test:8443' },
        });
        try {
            const result = await client.callTool({
                name: 'share_roadmap',
                arguments: { source: SOURCE },
            });
            expect(result.isError).toBeFalsy();
            const { shareUrl } = result.structuredContent as { shareUrl: string };
            expect(shareUrl.startsWith('https://app.example.test:8443/open#text=')).toBe(true);
        } finally {
            await close();
        }
    });

    it('share_roadmap keeps the production origin by default', async () => {
        const { client, close } = await connectEra(era);
        try {
            const result = await client.callTool({
                name: 'share_roadmap',
                arguments: { source: SOURCE },
            });
            const { shareUrl } = result.structuredContent as { shareUrl: string };
            expect(shareUrl.startsWith(`${DEFAULT_SHARE_BASE}#text=`)).toBe(true);
        } finally {
            await close();
        }
    });

    it("the preview strip's Nowline link opens the configured origin", async () => {
        const { client, close } = await connectEra(era, {
            server: { shareOrigin: 'https://app.example.test' },
            capabilities: {
                extensions: { [MCP_UI_EXTENSION]: { mimeTypes: ['text/html;profile=mcp-app'] } },
            },
        });
        try {
            const result = await client.callTool({
                name: 'render_roadmap',
                arguments: { source: SOURCE, format: 'svg', now: '2025-01-15' },
            });
            const block = result.content.find(
                (c) =>
                    c.type === 'text' && 'text' in c && c.text.includes('"kind":"nowline.preview"'),
            ) as { text: string } | undefined;
            const preview = JSON.parse(block?.text ?? '{}') as {
                actions: { id: string; href?: string }[];
            };
            const link = preview.actions.find((a) => a.id === 'nowline');
            expect(link?.href?.startsWith('https://app.example.test/open#text=')).toBe(true);
        } finally {
            await close();
        }
    });
});
