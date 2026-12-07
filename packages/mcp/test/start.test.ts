// startMcpServer is the one start path for `npx @nowline/mcp` and
// `nowline --mcp` (r1.f15). These cover the decisions it owns; the CLI's
// integration suite checks the CLI reaches it.

import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import * as path from 'node:path';
import { PassThrough } from 'node:stream';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { describe, expect, it } from 'vitest';
import { InvalidPortError, mcpServerOptions, parsePort, startMcpServer } from '../src/start.js';

const pkgVersion = (
    JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf-8')) as {
        version: string;
    }
).version;

describe('parsePort', () => {
    it('accepts 1 through 65535', () => {
        expect(parsePort('1')).toBe(1);
        expect(parsePort('6789')).toBe(6789);
        expect(parsePort('65535')).toBe(65535);
    });

    it.each(['0', '65536', '-1', 'abc', '', '12abc', '1.5', '0x10'])('rejects %j', (raw) => {
        expect(() => parsePort(raw)).toThrow(InvalidPortError);
    });
});

describe('mcpServerOptions', () => {
    it('marks an explicit root as configured and expands it', () => {
        expect(mcpServerOptions('~/roadmaps')).toEqual({
            allowedRoot: path.join(homedir(), 'roadmaps'),
            rootConfigured: true,
            version: pkgVersion,
        });
    });

    it('treats a missing or blank root as unconfigured', () => {
        for (const root of [undefined, '', '   ']) {
            expect(mcpServerOptions(root)).toMatchObject({
                allowedRoot: undefined,
                rootConfigured: false,
            });
        }
    });

    it('leaves skills on unless told otherwise', () => {
        expect(mcpServerOptions(undefined)).not.toHaveProperty('skills');
        expect(mcpServerOptions(undefined, undefined, true)).not.toHaveProperty('skills');
        expect(mcpServerOptions(undefined, undefined, false)).toMatchObject({ skills: false });
    });

    it('reports the package version unless one is given', () => {
        expect(mcpServerOptions(undefined).version).toBe(pkgVersion);
        expect(mcpServerOptions(undefined, '9.9.9').version).toBe('9.9.9');
    });
});

describe('startMcpServer', () => {
    it('rejects a bad port before binding anything', async () => {
        await expect(startMcpServer({ port: 'nope' })).rejects.toBeInstanceOf(InvalidPortError);
    });
});

/** Reads newline-delimited JSON messages the server writes. */
function readMessages(out: PassThrough): { next: () => Promise<Record<string, unknown>> } {
    let buffered = '';
    const queue: Record<string, unknown>[] = [];
    const waiting: ((m: Record<string, unknown>) => void)[] = [];
    out.setEncoding('utf-8');
    out.on('data', (chunk: string) => {
        buffered += chunk;
        for (let nl = buffered.indexOf('\n'); nl >= 0; nl = buffered.indexOf('\n')) {
            const message = JSON.parse(buffered.slice(0, nl)) as Record<string, unknown>;
            buffered = buffered.slice(nl + 1);
            const waiter = waiting.shift();
            if (waiter) waiter(message);
            else queue.push(message);
        }
    });
    return {
        next: () =>
            new Promise((resolve) => {
                const message = queue.shift();
                if (message) resolve(message);
                else waiting.push(resolve);
            }),
    };
}

describe('startMcpServer over stdio', () => {
    it.each([
        [
            '2025 initialize',
            {
                jsonrpc: '2.0',
                id: 1,
                method: 'initialize',
                params: {
                    protocolVersion: '2025-11-25',
                    capabilities: {},
                    clientInfo: { name: 'start-test', version: '0.0.0' },
                },
            },
        ],
        [
            '2026-07-28 server/discover',
            {
                jsonrpc: '2.0',
                id: 1,
                method: 'server/discover',
                params: {
                    _meta: {
                        'io.modelcontextprotocol/protocolVersion': '2026-07-28',
                        'io.modelcontextprotocol/clientInfo': {
                            name: 'start-test',
                            version: '0.0.0',
                        },
                        'io.modelcontextprotocol/clientCapabilities': {},
                    },
                },
            },
        ],
    ])('answers a %s and resolves when stdin ends', async (_name, request) => {
        const stdin = new PassThrough();
        const stdout = new PassThrough();
        const replies = readMessages(stdout);
        let stopped = false;
        const done = startMcpServer({ stdio: { stdin, stdout } }).then(() => {
            stopped = true;
        });

        stdin.write(`${JSON.stringify(request)}\n`);
        const reply = await replies.next();
        expect(reply.id).toBe(1);
        expect(reply.error).toBeUndefined();
        expect(JSON.stringify(reply)).toContain('"nowline"');
        expect(stopped).toBe(false);

        stdin.end();
        await done;
        expect(stopped).toBe(true);
    });
});

describe('startMcpServer skills', () => {
    const discover = {
        jsonrpc: '2.0',
        id: 1,
        method: 'server/discover',
        params: {
            _meta: {
                'io.modelcontextprotocol/protocolVersion': '2026-07-28',
                'io.modelcontextprotocol/clientInfo': { name: 'start-test', version: '0.0.0' },
                'io.modelcontextprotocol/clientCapabilities': {},
            },
        },
    };

    it.each([
        ['by default', undefined, true],
        ['with skills: true', true, true],
        ['not with skills: false', false, false],
    ])('serves the Skills extension %s', async (_name, skills, declared) => {
        const stdin = new PassThrough();
        const stdout = new PassThrough();
        const replies = readMessages(stdout);
        const done = startMcpServer({ stdio: { stdin, stdout }, skills });

        stdin.write(`${JSON.stringify(discover)}\n`);
        const reply = (await replies.next()) as {
            result: { capabilities: { extensions?: Record<string, unknown> } };
        };
        expect(
            'io.modelcontextprotocol/skills' in (reply.result.capabilities.extensions ?? {}),
        ).toBe(declared);

        stdin.end();
        await done;
    });
});

/** A port nothing is listening on (briefly; fine for a test). */
async function freePort(): Promise<number> {
    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const { port } = probe.address() as { port: number };
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    return port;
}

describe('startMcpServer over HTTP', () => {
    it('serves both eras without asking for roots, and stops on SIGTERM', async () => {
        const port = await freePort();
        let listening: (url: string) => void = () => {};
        const up = new Promise<string>((resolve) => {
            listening = resolve;
        });
        const done = startMcpServer({ port: String(port), onListening: listening });
        const url = new URL(await up);

        let asked = 0;
        const clients = [undefined, { mode: { pin: '2026-07-28' } }].map((negotiation) => {
            const client = new Client(
                { name: 'start-http-test', version: '0.0.0' },
                {
                    capabilities: { roots: {} },
                    ...(negotiation ? { versionNegotiation: negotiation } : {}),
                },
            );
            client.setRequestHandler('roots/list', async () => {
                asked++;
                return { roots: [{ uri: 'file:///definitely/not/here' }] };
            });
            return client;
        });
        try {
            for (const client of clients) {
                await client.connect(new StreamableHTTPClientTransport(url));
                const result = await client.callTool({
                    name: 'read_roadmap',
                    arguments: {
                        path: path.join(process.cwd(), 'nowline-mcp-cwd-probe-missing.nowline'),
                    },
                });
                const text = (result.content as { text: string }[])[0].text;
                expect((JSON.parse(text) as { error: { code: string } }).error.code).toBe(
                    'NL.MCP.NOT_FOUND',
                );
            }
            expect(asked).toBe(0);
        } finally {
            // Stop the listener and its signal handlers even when an assertion failed.
            await Promise.all(clients.map((c) => c.close().catch(() => {})));
            process.emit('SIGTERM');
            await done;
        }
    });
});
