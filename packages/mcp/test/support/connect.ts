// Connects a real MCP client to the server through `serveStdio`, the entry
// `nowline-mcp` uses, over an in-memory pair. Running a suite once per era
// keeps the 2026-07-28 path from rotting behind the 2025 one.
//
// - `2025`: the SDK client's default (`initialize` handshake).
// - `2026`: the client pins `2026-07-28`, so `connect()` fails if the server
//   would only answer on 2025, and a silent fallback can't pass a suite.

import {
    Client,
    type ClientCapabilities,
    InMemoryTransport,
    type JSONRPCMessage,
} from '@modelcontextprotocol/client';
import type { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { expect } from 'vitest';
import { createMcpServer, type McpServerOptions } from '../../src/server.js';

export const ERAS = ['2025', '2026'] as const;
export type Era = (typeof ERAS)[number];

export interface ConnectOptions {
    /** Options for `createMcpServer`; ignored when `factory` is given. */
    server?: McpServerOptions;
    /** Builds the server for each instance the entry asks for. */
    factory?: () => McpServer;
    /** Capabilities the client declares (on 2026, in every request). */
    capabilities?: ClientCapabilities;
    /** Runs before `connect`: register request handlers here. */
    prepare?: (client: Client) => void;
}

export interface Connected {
    client: Client;
    /** Every message the server wrote to the wire, in order. */
    sent: JSONRPCMessage[];
    close: () => Promise<void>;
}

export async function connectEra(era: Era, opts: ConnectOptions = {}): Promise<Connected> {
    const factory = opts.factory ?? (() => createMcpServer(opts.server));
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    const sent: JSONRPCMessage[] = [];
    const send = serverTransport.send.bind(serverTransport);
    serverTransport.send = async (message, options) => {
        sent.push(message);
        return send(message, options);
    };
    const handle = serveStdio(factory, { transport: serverTransport });

    const client = new Client(
        { name: `test-client-${era}`, version: '1.0.0' },
        {
            ...(opts.capabilities ? { capabilities: opts.capabilities } : {}),
            ...(era === '2026' ? { versionNegotiation: { mode: { pin: '2026-07-28' } } } : {}),
        },
    );
    opts.prepare?.(client);
    const close = async () => {
        await client.close().catch(() => {});
        await handle.close().catch(() => {});
        await clientTransport.close().catch(() => {});
    };

    try {
        await client.connect(clientTransport);
        if (era === '2026') {
            expect(client.getDiscoverResult(), 'the connection must be 2026-07-28').toBeDefined();
        } else {
            expect(client.getDiscoverResult(), 'the connection must be 2025').toBeUndefined();
        }
    } catch (err) {
        await close();
        throw err;
    }

    return { client, sent, close };
}

/** The server-to-client requests (not notifications or responses) in `sent`, by method. */
export function requestsSent(sent: readonly JSONRPCMessage[], method: string): JSONRPCMessage[] {
    return sent.filter((m) => 'method' in m && 'id' in m && m.method === method);
}
