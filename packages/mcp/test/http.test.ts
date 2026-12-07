// Streamable HTTP transport tests for @nowline/mcp.
//
// The stdio and in-memory suites can't catch transport-lifetime bugs: a
// stateless HTTP server sees one request per JSON-RPC message, so reusing a
// server or transport across requests only fails from the second request on.

import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as path from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMcpHttpHandler, type McpHttpRequestHandler } from '../src/http.js';
import { createMcpServer } from '../src/server.js';

let httpServer: Server;
let handler: McpHttpRequestHandler;
let url: URL;
let port: number;

beforeAll(async () => {
    handler = createMcpHttpHandler(() => createMcpServer({ clientRoots: false }));
    httpServer = createServer(handler);
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    ({ port } = httpServer.address() as AddressInfo);
    url = new URL(`http://127.0.0.1:${port}/`);
});

afterAll(async () => {
    await handler.close();
    httpServer.closeAllConnections();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
});

async function connectClient(): Promise<Client> {
    const client = new Client({ name: 'http-test', version: '0.0.0' });
    await client.connect(new StreamableHTTPClientTransport(url));
    return client;
}

describe('createMcpHttpHandler', () => {
    it('serves more than one request from the same client', async () => {
        const client = await connectClient();
        try {
            const first = await client.listTools();
            const second = await client.listTools();
            expect(first.tools.length).toBeGreaterThan(0);
            expect(second.tools.map((t) => t.name)).toEqual(first.tools.map((t) => t.name));
        } finally {
            await client.close();
        }
    });

    it('serves concurrent clients independently', async () => {
        const clients = await Promise.all([connectClient(), connectClient(), connectClient()]);
        try {
            const results = await Promise.all(clients.map((c) => c.listTools()));
            for (const result of results) {
                expect(result.tools.length).toBeGreaterThan(0);
            }
        } finally {
            await Promise.all(clients.map((c) => c.close()));
        }
    });
});

interface RawResponse {
    status: number;
    body: string;
}

// fetch() forbids setting Host, so the header checks go through node:http.
function postToolsList(headers: Record<string, string>): Promise<RawResponse> {
    return postJson({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, headers);
}

function postJson(message: unknown, headers: Record<string, string>): Promise<RawResponse> {
    const body = JSON.stringify(message);
    return new Promise((resolve, reject) => {
        const req = request(
            {
                host: '127.0.0.1',
                port,
                method: 'POST',
                path: '/',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json, text/event-stream',
                    ...headers,
                },
            },
            (res) => {
                let text = '';
                res.setEncoding('utf-8');
                res.on('data', (chunk: string) => {
                    text += chunk;
                });
                res.on('end', () => resolve({ status: res.statusCode ?? 0, body: text }));
            },
        );
        req.on('error', reject);
        req.end(body);
    });
}

describe('createMcpHttpHandler Host and Origin checks', () => {
    it.each([
        ['127.0.0.1', () => `127.0.0.1:${port}`],
        ['localhost', () => `localhost:${port}`],
        ['[::1]', () => `[::1]:${port}`],
    ])('serves a request with Host %s and the listening port', async (_name, host) => {
        const res = await postToolsList({ Host: host() });
        expect(res.status).toBe(200);
        expect(res.body).toContain('"tools"');
    });

    it('serves a request with a localhost Origin on the listening port', async () => {
        const res = await postToolsList({
            Host: `localhost:${port}`,
            Origin: `http://localhost:${port}`,
        });
        expect(res.status).toBe(200);
        expect(res.body).toContain('"tools"');
    });

    it.each([
        ['a foreign name', () => `rebind.example:${port}`],
        ['a foreign name without a port', () => 'rebind.example'],
        ['localhost on another port', () => `localhost:${port + 1}`],
    ])('refuses a request whose Host is %s', async (_name, host) => {
        const res = await postToolsList({ Host: host() });
        expect(res.status).toBe(403);
        expect(res.body).not.toContain('"tools"');
    });

    it.each([
        ['a foreign site', () => 'http://rebind.example'],
        ['localhost on another port', () => `http://localhost:${port + 1}`],
        ['https on localhost', () => `https://localhost:${port}`],
        ['the opaque null origin', () => 'null'],
    ])('refuses a request whose Origin is %s', async (_name, origin) => {
        const res = await postToolsList({ Host: `127.0.0.1:${port}`, Origin: origin() });
        expect(res.status).toBe(403);
        expect(res.body).not.toContain('"tools"');
    });
});

// A 2026-07-28 request names its protocol version and client in the body's
// `_meta` envelope and repeats the version and method in headers.
const MODERN_TOOLS_LIST = {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/list',
    params: {
        _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientInfo': { name: 'raw-test', version: '0.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
        },
    },
};

describe('createMcpHttpHandler on protocol 2026-07-28', () => {
    const headers = () => ({
        Host: `127.0.0.1:${port}`,
        'MCP-Protocol-Version': '2026-07-28',
        'Mcp-Method': 'tools/list',
    });

    it('serves a request that carries the standard headers', async () => {
        const res = await postJson(MODERN_TOOLS_LIST, headers());
        expect(res.status).toBe(200);
        expect(res.body).toContain('"tools"');
    });

    it('rejects a request without the Mcp-Method header', async () => {
        const { 'Mcp-Method': _omitted, ...withoutMethod } = headers();
        const res = await postJson(MODERN_TOOLS_LIST, withoutMethod);
        expect(res.status).toBeGreaterThanOrEqual(400);
        expect(res.status).toBeLessThan(500);
        expect(res.body).not.toContain('"tools"');
    });

    it('rejects a request whose Mcp-Method names another method', async () => {
        const res = await postJson(MODERN_TOOLS_LIST, { ...headers(), 'Mcp-Method': 'tools/call' });
        expect(res.status).toBeGreaterThanOrEqual(400);
        expect(res.status).toBeLessThan(500);
    });

    it('still refuses a foreign Host before the SDK sees the request', async () => {
        const res = await postJson(MODERN_TOOLS_LIST, {
            ...headers(),
            Host: `rebind.example:${port}`,
        });
        expect(res.status).toBe(403);
        expect(res.body).not.toContain('"tools"');
    });

    it('serves a pinned 2026-07-28 client through the SDK client', async () => {
        const client = new Client(
            { name: 'http-test-2026', version: '0.0.0' },
            { versionNegotiation: { mode: { pin: '2026-07-28' } } },
        );
        await client.connect(new StreamableHTTPClientTransport(url));
        try {
            expect(client.getDiscoverResult()).toBeDefined();
            expect((await client.listTools()).tools.length).toBeGreaterThan(0);
        } finally {
            await client.close();
        }
    });
});

describe('createMcpHttpHandler roots', () => {
    // `--port` is stateless: it never asks the client for roots, on either era.
    // Without --root, paths resolve against cwd, where a missing file is
    // NOT_FOUND; outside every root it would be OUT_OF_ROOT.
    it.each([
        ['2025', undefined],
        ['2026', { mode: { pin: '2026-07-28' } }],
    ] as const)(
        'resolves against cwd for a %s client that declares roots',
        async (_era, negotiation) => {
            let asked = 0;
            const client = new Client(
                { name: 'http-roots-test', version: '0.0.0' },
                {
                    capabilities: { roots: {} },
                    ...(negotiation ? { versionNegotiation: negotiation } : {}),
                },
            );
            client.setRequestHandler('roots/list', async () => {
                asked++;
                return { roots: [{ uri: 'file:///definitely/not/here' }] };
            });
            await client.connect(new StreamableHTTPClientTransport(url));
            try {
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
                expect(asked).toBe(0);
            } finally {
                await client.close();
            }
        },
    );
});
