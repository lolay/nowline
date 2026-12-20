// `--share-url` and the `share-url` config key: where share links open. The
// template rule lives in @nowline/config; this covers the layering (flag, then
// config file, then default), the startup refusal, both link surfaces, and the
// hosted mode, which reads no config file.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { DEFAULT_SHARE_URL } from '@nowline/config';
import { DEFAULT_SHARE_BASE } from '@nowline/share-link';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NO_CONFIG_FILE } from '../src/config-file.js';
import { InputRequiredError } from '../src/diagnostics.js';
import { createMcpServer } from '../src/server.js';
import {
    checkShareUrlFlag,
    InvalidShareUrlError,
    resolveShareOption,
    shareOptionFor,
    startupShareUrl,
} from '../src/share-url.js';
import { mcpServerOptions, startMcpServer } from '../src/start.js';
import { PREVIEW_META_KEY } from '../src/ui/payload.js';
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
const UI_CAPABILITIES = {
    extensions: { [MCP_UI_EXTENSION]: { mimeTypes: ['text/html;profile=mcp-app'] } },
};

const FLAG_URL = 'https://flag.example.test/nowline/open#text={text}';
const FILE_URL = 'https://file.example.test/open?data={text}';
const ENV_URL = 'https://env.example.test/open#text={text}';

// A developer's own ~/.config/nowline.yaml must not leak in.
const ENV_KEYS = ['HOME', 'USERPROFILE', 'XDG_CONFIG_HOME', 'APPDATA'] as const;
let savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};
let home: string;
let withConfig: string;

beforeAll(() => {
    home = mkdtempSync(path.join(os.tmpdir(), 'nowline-share-home-'));
    savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
    for (const key of ['HOME', 'USERPROFILE'] as const) process.env[key] = home;
    process.env.XDG_CONFIG_HOME = path.join(home, '.config');
    process.env.APPDATA = path.join(home, '.config');
    withConfig = mkdtempSync(path.join(os.tmpdir(), 'nowline-share-root-'));
    mkdirSync(path.join(withConfig, '.config'), { recursive: true });
    writeFileSync(path.join(withConfig, '.config', 'nowline.yaml'), `share-url: "${FILE_URL}"\n`);
});

afterAll(() => {
    for (const key of ENV_KEYS) {
        if (savedEnv[key] === undefined) delete process.env[key];
        else process.env[key] = savedEnv[key];
    }
    rmSync(home, { recursive: true, force: true });
    rmSync(withConfig, { recursive: true, force: true });
});

describe('checkShareUrlFlag', () => {
    it('returns a good template unchanged', () => {
        expect(checkShareUrlFlag(FLAG_URL)).toBe(FLAG_URL);
    });

    it.each([
        [
            'https://app.example.test/open',
            /--share-url must contain \{text\} exactly once \(found 0\)/,
        ],
        [
            'https://app.example.test/#text={text}&x={text}',
            /--share-url must contain \{text\} exactly once \(found 2\)/,
        ],
        ['http://app.example.test/#text={text}', /--share-url must be an absolute https URL/],
        ['', /--share-url must contain \{text\} exactly once/],
    ])('refuses %j', (raw, message) => {
        expect(() => checkShareUrlFlag(raw)).toThrow(InvalidShareUrlError);
        expect(() => checkShareUrlFlag(raw)).toThrow(message);
    });
});

describe('resolveShareOption', () => {
    const fileWith = (config: Record<string, unknown>) => ({
        config,
        path: '/r/.config/nowline.yaml',
    });

    it('defaults to the production Free app', () => {
        expect(resolveShareOption(undefined, NO_CONFIG_FILE)).toEqual(
            shareOptionFor(DEFAULT_SHARE_URL),
        );
        expect(DEFAULT_SHARE_URL).toBe(`${DEFAULT_SHARE_BASE}#text={text}`);
    });

    it('reads the config key below the flag', () => {
        const file = fileWith({ 'share-url': FILE_URL });
        expect(resolveShareOption(undefined, file)).toEqual(shareOptionFor(FILE_URL));
        expect(resolveShareOption(FLAG_URL, file)).toEqual(shareOptionFor(FLAG_URL));
    });

    it('treats an empty key as unset', () => {
        expect(resolveShareOption(undefined, fileWith({ 'share-url': null }))).toEqual(
            shareOptionFor(DEFAULT_SHARE_URL),
        );
    });

    it('names the file for a bad key, and a flag outranks a bad key', () => {
        const bad = fileWith({ 'share-url': 'http://x.test/#text={text}' });
        expect(() => resolveShareOption(undefined, bad)).toThrow(InputRequiredError);
        expect(() => resolveShareOption(undefined, bad)).toThrow(
            '/r/.config/nowline.yaml: share-url must be an absolute https URL once {text} is replaced.',
        );
        expect(resolveShareOption(FLAG_URL, bad)).toEqual(shareOptionFor(FLAG_URL));
    });
});

describe('startup', () => {
    it('mcpServerOptions carries a checked flag and omits an absent one', () => {
        expect(mcpServerOptions(undefined)).not.toHaveProperty('shareUrl');
        expect(
            mcpServerOptions(undefined, undefined, undefined, undefined, FLAG_URL),
        ).toMatchObject({ shareUrl: FLAG_URL });
    });

    it('mcpServerOptions takes NOWLINE_SHARE_URL below the flag', () => {
        const env = { NOWLINE_SHARE_URL: ENV_URL };
        expect(
            mcpServerOptions(undefined, undefined, undefined, undefined, undefined, env),
        ).toMatchObject({ shareUrl: ENV_URL });
        expect(
            mcpServerOptions(undefined, undefined, undefined, undefined, FLAG_URL, env),
        ).toMatchObject({ shareUrl: FLAG_URL });
        expect(
            mcpServerOptions(undefined, undefined, undefined, undefined, undefined, {
                NOWLINE_SHARE_URL: '',
            }),
        ).not.toHaveProperty('shareUrl');
    });

    it('refuses a bad NOWLINE_SHARE_URL naming the variable, unless the flag outranks it', () => {
        const env = { NOWLINE_SHARE_URL: 'http://x.test/#text={text}' };
        expect(() => startupShareUrl(undefined, env)).toThrow(InvalidShareUrlError);
        expect(() => startupShareUrl(undefined, env)).toThrow(
            'NOWLINE_SHARE_URL must be an absolute https URL once {text} is replaced (got http://x.test/#text={text}).',
        );
        expect(startupShareUrl(FLAG_URL, env)).toBe(FLAG_URL);
    });

    it('refuses a bad template before binding anything', async () => {
        await expect(
            startMcpServer({ shareUrl: 'http://x.test/#text={text}' }),
        ).rejects.toBeInstanceOf(InvalidShareUrlError);
        await expect(
            startMcpServer({ port: '6789', shareUrl: 'https://x.test/open' }),
        ).rejects.toBeInstanceOf(InvalidShareUrlError);
    });

    it('createMcpServer refuses one too', () => {
        expect(() => createMcpServer({ shareUrl: 'https://x.test/open' })).toThrow(
            InvalidShareUrlError,
        );
    });
});

describe.each(ERAS)('share links follow the share URL (%s)', (era: Era) => {
    const shareUrlOf = async (
        connect: Parameters<typeof connectEra>[1],
    ): Promise<{ url: string; stripHref: string | undefined }> => {
        const { client, close } = await connectEra(era, connect);
        try {
            const shared = await client.callTool({
                name: 'share_roadmap',
                arguments: { source: SOURCE },
            });
            expect(shared.isError).toBeFalsy();
            const rendered = await client.callTool({
                name: 'render_roadmap',
                arguments: { source: SOURCE, format: 'svg', now: '2025-01-15' },
            });
            const meta = rendered._meta?.[PREVIEW_META_KEY] as
                | { actions: { id: string; href?: string }[] }
                | undefined;
            return {
                url: (shared.structuredContent as { shareUrl: string }).shareUrl,
                stripHref: meta?.actions.find((a) => a.id === 'nowline')?.href,
            };
        } finally {
            await close();
        }
    };

    it('uses the default when nothing is set', async () => {
        const { url, stripHref } = await shareUrlOf({
            server: { allowedRoot: home },
            capabilities: UI_CAPABILITIES,
        });
        expect(url.startsWith(`${DEFAULT_SHARE_BASE}#text=`)).toBe(true);
        expect(stripHref).toBe(url);
    });

    it('uses the flag for the tool and the strip, with a path in it', async () => {
        const { url, stripHref } = await shareUrlOf({
            server: { allowedRoot: home, shareUrl: FLAG_URL },
            capabilities: UI_CAPABILITIES,
        });
        expect(url.startsWith('https://flag.example.test/nowline/open#text=')).toBe(true);
        expect(stripHref).toBe(url);
    });

    it('uses NOWLINE_SHARE_URL over a project config file, below the flag', async () => {
        const fromEnv = await shareUrlOf({
            server: mcpServerOptions(withConfig, undefined, undefined, undefined, undefined, {
                NOWLINE_SHARE_URL: ENV_URL,
            }),
            capabilities: UI_CAPABILITIES,
        });
        expect(fromEnv.url.startsWith('https://env.example.test/open#text=')).toBe(true);
        expect(fromEnv.stripHref).toBe(fromEnv.url);

        const fromFlag = await shareUrlOf({
            server: mcpServerOptions(withConfig, undefined, undefined, undefined, FLAG_URL, {
                NOWLINE_SHARE_URL: ENV_URL,
            }),
            capabilities: UI_CAPABILITIES,
        });
        expect(fromFlag.url.startsWith('https://flag.example.test/nowline/open#text=')).toBe(true);
    });

    it('uses the config key when there is no flag', async () => {
        const { url, stripHref } = await shareUrlOf({
            server: { allowedRoot: withConfig },
            capabilities: UI_CAPABILITIES,
        });
        expect(url.startsWith('https://file.example.test/open?data=')).toBe(true);
        expect(stripHref).toBe(url);
    });

    it('lets the flag beat the config key', async () => {
        const { url } = await shareUrlOf({
            server: { allowedRoot: withConfig, shareUrl: FLAG_URL },
        });
        expect(url.startsWith('https://flag.example.test/nowline/open#text=')).toBe(true);
    });

    it('ignores the config key in the hosted mode', async () => {
        const original = process.cwd();
        process.chdir(withConfig);
        try {
            const { url } = await shareUrlOf({ server: { localFiles: false } });
            expect(url.startsWith(`${DEFAULT_SHARE_BASE}#text=`)).toBe(true);
            const flagged = await shareUrlOf({ server: { localFiles: false, shareUrl: FLAG_URL } });
            expect(flagged.url.startsWith('https://flag.example.test/nowline/open#text=')).toBe(
                true,
            );
        } finally {
            process.chdir(original);
        }
    });

    it('share_roadmap ignores a config problem that is not about share-url', async () => {
        const broken = mkdtempSync(path.join(os.tmpdir(), 'nowline-share-broken-'));
        mkdirSync(path.join(broken, '.config'), { recursive: true });
        writeFileSync(path.join(broken, '.config', 'nowline.yaml'), 'pdfPageSize: a4\n');
        const { client, close } = await connectEra(era, { server: { allowedRoot: broken } });
        try {
            const result = await client.callTool({
                name: 'share_roadmap',
                arguments: { source: SOURCE },
            });
            expect(result.isError).toBeFalsy();
            const { shareUrl } = result.structuredContent as { shareUrl: string };
            expect(shareUrl.startsWith(`${DEFAULT_SHARE_BASE}#text=`)).toBe(true);
        } finally {
            await close();
            rmSync(broken, { recursive: true, force: true });
        }
    });

    it('reports a bad config key as an input error from share_roadmap', async () => {
        const bad = mkdtempSync(path.join(os.tmpdir(), 'nowline-share-bad-'));
        mkdirSync(path.join(bad, '.config'), { recursive: true });
        writeFileSync(
            path.join(bad, '.config', 'nowline.yaml'),
            'share-url: "https://x.test/open"\n',
        );
        const { client, close } = await connectEra(era, { server: { allowedRoot: bad } });
        try {
            const result = await client.callTool({
                name: 'share_roadmap',
                arguments: { source: SOURCE },
            });
            expect(result.isError).toBe(true);
            expect(JSON.stringify(result.content)).toContain(
                'share-url must contain {text} exactly once (found 0)',
            );
        } finally {
            await close();
            rmSync(bad, { recursive: true, force: true });
        }
    });
});
