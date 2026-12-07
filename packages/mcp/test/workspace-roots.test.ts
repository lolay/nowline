// Client roots (specs/mcp.md "Shared tool contract"): without --root, the
// server resolves paths against the roots a client advertises, follows
// notifications/roots/list_changed, and falls back to process.cwd() when the
// client has no roots.
//
// Every case runs through `serveStdio`, the entry nowline-mcp uses. On 2025 the
// server pushes `roots/list`; on 2026-07-28 it may not, and asks by multi
// round-trip instead (the tool call returns `input_required`, the client
// answers and retries).

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Client } from '@modelcontextprotocol/client';
import {
    CLIENT_CAPABILITIES_META_KEY,
    McpServer,
    PROTOCOL_VERSION_META_KEY,
    type ServerContext,
} from '@modelcontextprotocol/server';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createWorkspaceRoots, rootsFromUris } from '../src/workspace-roots.js';
import { connectEra, type Era, requestsSent } from './support/connect.js';

const MINIMAL = [
    'nowline v1',
    '',
    'roadmap r "Roots" start:2025-01-06 scale:1w',
    '',
    'swimlane lane "Lane"',
    '  item foo "Foo" duration:1w',
].join('\n');

/** A `.nowline` path in process.cwd() that does not exist. */
const CWD_PROBE = () => path.join(process.cwd(), 'nowline-mcp-cwd-probe-missing.nowline');

let base: string;
let rootA: string;
let rootB: string;
let outside: string;

beforeAll(() => {
    base = mkdtempSync(path.join(os.tmpdir(), 'nowline-mcp-roots-'));
    rootA = path.join(base, 'a');
    rootB = path.join(base, 'b');
    outside = path.join(base, 'outside');
    for (const dir of [rootA, rootB, outside]) mkdirSync(dir);
    writeFileSync(path.join(rootA, 'alpha.nowline'), MINIMAL, 'utf-8');
    writeFileSync(path.join(rootB, 'beta.nowline'), MINIMAL, 'utf-8');
    writeFileSync(path.join(outside, 'gamma.nowline'), MINIMAL, 'utf-8');
});

afterAll(() => {
    rmSync(base, { recursive: true, force: true });
});

// ---- Fake clients -----------------------------------------------------------

interface FakeClient {
    client: Client;
    /** How many times the client's roots/list handler ran. */
    listCalls: () => number;
    /** Every message the server wrote to the wire. */
    sent: () => readonly import('@modelcontextprotocol/client').JSONRPCMessage[];
    setRoots: (uris: string[]) => void;
    close: () => Promise<void>;
}

const open: FakeClient[] = [];

afterEach(async () => {
    await Promise.all(open.splice(0).map((c) => c.close()));
});

async function connect(
    era: Era,
    opts: {
        roots?: string[];
        advertiseRoots: boolean;
        allowedRoot?: string;
        failRootsList?: boolean;
    },
): Promise<FakeClient> {
    let uris = opts.roots ?? [];
    let calls = 0;
    const { client, sent, close } = await connectEra(era, {
        server: { allowedRoot: opts.allowedRoot },
        capabilities: opts.advertiseRoots ? { roots: { listChanged: true } } : {},
        prepare: (c) => {
            if (!opts.advertiseRoots) return;
            c.setRequestHandler('roots/list', async () => {
                calls++;
                if (opts.failRootsList) throw new Error('roots unavailable');
                return { roots: uris.map((uri) => ({ uri })) };
            });
        },
    });
    const fake: FakeClient = {
        client,
        listCalls: () => calls,
        sent: () => sent,
        setRoots: (next) => {
            uris = next;
        },
        close,
    };
    open.push(fake);
    return fake;
}

function fileUri(p: string): string {
    return pathToFileURL(p).href;
}

async function listPaths(client: Client, directory?: string): Promise<string[]> {
    const result = await client.callTool({
        name: 'list_roadmaps',
        arguments: directory === undefined ? {} : { directory },
    });
    expect(result.isError).toBeFalsy();
    return (result.structuredContent as { paths: string[] }).paths;
}

async function readPath(client: Client, p: string) {
    return client.callTool({ name: 'read_roadmap', arguments: { path: p } });
}

function errorCode(result: Awaited<ReturnType<Client['callTool']>>): string {
    const text = (result.content as { type: string; text: string }[])[0].text;
    return (JSON.parse(text) as { error: { code: string } }).error.code;
}

// ---- Client that advertises roots -------------------------------------------

describe('2025 client with the roots capability', () => {
    it('resolves relative paths and the default list directory against the first root', async () => {
        const { client, listCalls } = await connect('2025', {
            advertiseRoots: true,
            roots: [fileUri(rootA), fileUri(rootB)],
        });

        expect(await listPaths(client)).toEqual([path.join(rootA, 'alpha.nowline')]);

        const read = await readPath(client, 'alpha.nowline');
        expect(read.isError).toBeFalsy();
        expect((read.structuredContent as { path: string }).path).toBe(
            path.join(rootA, 'alpha.nowline'),
        );

        // Asked once, then cached.
        expect(listCalls()).toBe(1);
    });

    it('allows paths inside any root and rejects paths outside all of them', async () => {
        const { client } = await connect('2025', {
            advertiseRoots: true,
            roots: [fileUri(rootA), fileUri(rootB)],
        });

        const inB = await readPath(client, path.join(rootB, 'beta.nowline'));
        expect(inB.isError).toBeFalsy();
        expect(await listPaths(client, rootB)).toEqual([path.join(rootB, 'beta.nowline')]);

        const viaRelative = await readPath(client, path.join('..', 'b', 'beta.nowline'));
        expect(viaRelative.isError).toBeFalsy();

        const out = await readPath(client, path.join(outside, 'gamma.nowline'));
        expect(out.isError).toBe(true);
        expect(errorCode(out)).toBe('NL.MCP.OUT_OF_ROOT');
    });

    it('creates files in the first root', async () => {
        const { client } = await connect('2025', { advertiseRoots: true, roots: [fileUri(rootA)] });
        const result = await client.callTool({
            name: 'create_roadmap',
            arguments: { path: 'created.nowline', source: MINIMAL },
        });
        expect(result.isError).toBeFalsy();
        expect((result.structuredContent as { path: string }).path).toBe(
            path.join(rootA, 'created.nowline'),
        );
        rmSync(path.join(rootA, 'created.nowline'));
    });

    it('re-reads roots after notifications/roots/list_changed', async () => {
        const fake = await connect('2025', { advertiseRoots: true, roots: [fileUri(rootA)] });
        expect(await listPaths(fake.client)).toEqual([path.join(rootA, 'alpha.nowline')]);

        fake.setRoots([fileUri(rootB)]);
        await fake.client.sendRootsListChanged();
        // The server handles messages in order, so a ping round trip
        // guarantees the notification has been processed.
        await fake.client.ping();

        expect(await listPaths(fake.client)).toEqual([path.join(rootB, 'beta.nowline')]);
        const stale = await readPath(fake.client, path.join(rootA, 'alpha.nowline'));
        expect(stale.isError).toBe(true);
        expect(errorCode(stale)).toBe('NL.MCP.OUT_OF_ROOT');
        expect(fake.listCalls()).toBe(2);
    });

    it('falls back to cwd when the client lists no roots', async () => {
        const { client, listCalls } = await connect('2025', { advertiseRoots: true, roots: [] });
        // Inside the cwd root, a missing file is NOT_FOUND, not OUT_OF_ROOT.
        const read = await readPath(client, CWD_PROBE());
        expect(errorCode(read)).toBe('NL.MCP.NOT_FOUND');
        expect(listCalls()).toBe(1);
    });

    it('falls back to cwd when roots/list fails', async () => {
        const { client } = await connect('2025', {
            advertiseRoots: true,
            roots: [fileUri(rootA)],
            failRootsList: true,
        });
        // Inside the cwd root, a missing file is NOT_FOUND, not OUT_OF_ROOT.
        const read = await readPath(client, CWD_PROBE());
        expect(errorCode(read)).toBe('NL.MCP.NOT_FOUND');
    });

    it('never asks the client when an explicit root is configured', async () => {
        const { client, listCalls } = await connect('2025', {
            advertiseRoots: true,
            roots: [fileUri(rootB)],
            allowedRoot: rootA,
        });
        expect(await listPaths(client)).toEqual([path.join(rootA, 'alpha.nowline')]);
        const inB = await readPath(client, path.join(rootB, 'beta.nowline'));
        expect(inB.isError).toBe(true);
        expect(listCalls()).toBe(0);
    });
});

// ---- Client without roots ---------------------------------------------------

describe('2025 client without the roots capability', () => {
    it('resolves paths against process.cwd()', async () => {
        const { client } = await connect('2025', { advertiseRoots: false });
        // Inside the cwd root, a missing file is NOT_FOUND, not OUT_OF_ROOT.
        const read = await readPath(client, CWD_PROBE());
        expect(errorCode(read)).toBe('NL.MCP.NOT_FOUND');

        const out = await readPath(client, path.join(rootA, 'alpha.nowline'));
        expect(out.isError).toBe(true);
        expect(errorCode(out)).toBe('NL.MCP.OUT_OF_ROOT');
    });
});

// ---- 2026-07-28 client ------------------------------------------------------

describe('2026-07-28 client', () => {
    /** `roots/list` requests the server pushed; there must never be one. */
    const pushed = (fake: FakeClient) => requestsSent(fake.sent(), 'roots/list');

    it('is asked by multi round-trip, once, and resolves against the first root', async () => {
        const fake = await connect('2026', {
            advertiseRoots: true,
            roots: [fileUri(rootA), fileUri(rootB)],
        });

        expect(await listPaths(fake.client)).toEqual([path.join(rootA, 'alpha.nowline')]);
        const read = await readPath(fake.client, 'alpha.nowline');
        expect(read.isError).toBeFalsy();
        expect((read.structuredContent as { path: string }).path).toBe(
            path.join(rootA, 'alpha.nowline'),
        );
        const inB = await readPath(fake.client, path.join(rootB, 'beta.nowline'));
        expect(inB.isError).toBeFalsy();
        const out = await readPath(fake.client, path.join(outside, 'gamma.nowline'));
        expect(errorCode(out)).toBe('NL.MCP.OUT_OF_ROOT');

        // Four path-needing calls, one answer: it is cached for the instance.
        expect(fake.listCalls()).toBe(1);
        expect(pushed(fake)).toHaveLength(0);
    });

    it('never asks when an explicit root is configured', async () => {
        const fake = await connect('2026', {
            advertiseRoots: true,
            roots: [fileUri(rootB)],
            allowedRoot: rootA,
        });
        expect(await listPaths(fake.client)).toEqual([path.join(rootA, 'alpha.nowline')]);
        const inB = await readPath(fake.client, path.join(rootB, 'beta.nowline'));
        expect(inB.isError).toBe(true);
        expect(fake.listCalls()).toBe(0);
        expect(pushed(fake)).toHaveLength(0);
    });

    it('resolves against cwd when the client does not declare roots', async () => {
        const fake = await connect('2026', { advertiseRoots: false });
        const read = await readPath(fake.client, CWD_PROBE());
        expect(errorCode(read)).toBe('NL.MCP.NOT_FOUND');
        const out = await readPath(fake.client, path.join(rootA, 'alpha.nowline'));
        expect(errorCode(out)).toBe('NL.MCP.OUT_OF_ROOT');
        expect(pushed(fake)).toHaveLength(0);
    });

    it('resolves against cwd when the client lists no usable root', async () => {
        const fake = await connect('2026', {
            advertiseRoots: true,
            roots: ['https://example.com/repo'],
        });
        const read = await readPath(fake.client, CWD_PROBE());
        expect(errorCode(read)).toBe('NL.MCP.NOT_FOUND');
        expect(fake.listCalls()).toBe(1);
        // Settled: a second call does not ask again.
        await readPath(fake.client, CWD_PROBE());
        expect(fake.listCalls()).toBe(1);
    });

    it('does not follow a roots change: the answer lasts for the connection', async () => {
        const fake = await connect('2026', { advertiseRoots: true, roots: [fileUri(rootA)] });
        expect(await listPaths(fake.client)).toEqual([path.join(rootA, 'alpha.nowline')]);
        fake.setRoots([fileUri(rootB)]);
        expect(await listPaths(fake.client)).toEqual([path.join(rootA, 'alpha.nowline')]);
        expect(fake.listCalls()).toBe(1);
    });
});

// ---- Calls that read no file -------------------------------------------------

describe.each(['2025', '2026'] as const)(
    '%s client, convert to nowline from inline source',
    (era) => {
        it('never asks for roots', async () => {
            // The JSON AST comes from a client without roots, so producing it asks nobody.
            const plain = await connect(era, { advertiseRoots: false });
            const toJson = await plain.client.callTool({
                name: 'convert_roadmap',
                arguments: { source: MINIMAL, to: 'json' },
            });
            expect(toJson.isError).toBeFalsy();
            const ast = (toJson.structuredContent as { result: string }).result;

            const fake = await connect(era, { advertiseRoots: true, roots: [fileUri(rootA)] });
            const result = await fake.client.callTool({
                name: 'convert_roadmap',
                arguments: { source: ast, to: 'nowline' },
            });
            expect(result.isError).toBeFalsy();
            expect((result.structuredContent as { result: string }).result).toContain('nowline v1');
            expect(fake.listCalls()).toBe(0);
        });
    },
);

// ---- Untrusted roots answers -------------------------------------------------

describe('2026-07-28 roots answer the SDK does not validate', () => {
    /** A 2026-07-28 tool-call context declaring `roots`, optionally carrying a retry's answer. */
    function modernCtx(inputResponses?: Record<string, unknown>): ServerContext {
        return {
            mcpReq: {
                envelope: {
                    [PROTOCOL_VERSION_META_KEY]: '2026-07-28',
                    [CLIENT_CAPABILITIES_META_KEY]: { roots: {} },
                },
                inputResponses,
            },
        } as unknown as ServerContext;
    }

    function rootsFor() {
        return createWorkspaceRoots(new McpServer({ name: 't', version: '0' }), undefined);
    }

    it('skips entries without a string uri and keeps the usable ones', async () => {
        const roots = rootsFor();
        const answer = { roots: { roots: [null, 7, { uri: 5 }, { uri: fileUri(rootA) }] } };
        await expect(roots(modernCtx(answer))).resolves.toEqual({
            primary: rootA,
            allowed: [rootA],
        });
        // Cached: the next call doesn't ask again.
        await expect(roots(modernCtx())).resolves.toEqual({ primary: rootA, allowed: [rootA] });
    });

    it('settles on cwd when no entry is usable, and does not ask again', async () => {
        const roots = rootsFor();
        const cwd = path.resolve(process.cwd());
        await expect(roots(modernCtx({ roots: { roots: [null] } }))).resolves.toEqual({
            primary: cwd,
            allowed: [cwd],
        });
        await expect(roots(modernCtx())).resolves.toEqual({ primary: cwd, allowed: [cwd] });
    });
});

// ---- URI conversion ---------------------------------------------------------

describe('rootsFromUris', () => {
    it('keeps file:// roots in order, drops other schemes, and collapses duplicates', () => {
        expect(
            rootsFromUris([
                'https://example.com/repo',
                fileUri(rootB),
                fileUri(rootA),
                fileUri(rootB),
                'not a uri',
            ]),
        ).toEqual({ primary: rootB, allowed: [rootB, rootA] });
    });

    it('returns undefined when no file:// root remains', () => {
        expect(rootsFromUris([])).toBeUndefined();
        expect(rootsFromUris(['https://example.com/repo'])).toBeUndefined();
    });
});
