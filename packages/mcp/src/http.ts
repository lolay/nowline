// Streamable HTTP request handler shared by `npx @nowline/mcp --port` and
// `nowline --mcp --port`.
//
// The server is stateless (no session IDs): `createMcpHandler` asks the
// factory for a fresh McpServer on every request, so one HTTP client's messages
// can never reach another's. It serves both protocol eras. A 2026-07-28
// request (it carries the per-request `_meta` envelope) goes to the SDK's
// modern path, which also checks the `Mcp-Method` and `Mcp-Name` headers
// against the body. Everything else is a 2025 request, served statelessly
// (`legacy: 'stateless'`, the SDK default): no `initialize` is needed, and GET
// and DELETE get 405.
//
// Binding 127.0.0.1 keeps other machines out but not a web page the user has
// open: by DNS rebinding, a page can send requests that reach this socket with
// its own name in Host and Origin. Stateless mode needs no `initialize`, so one
// such POST could call any tool. Every request is checked against the
// localhost names and the port this server listens on before the SDK sees it.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { toNodeHandler } from '@modelcontextprotocol/node';
import {
    createMcpHandler,
    localhostAllowedHostnames,
    type McpServer,
    validateHostHeader,
    validateOriginHeader,
} from '@modelcontextprotocol/server';

const LOCALHOST_NAMES = localhostAllowedHostnames();

/** The request handler plus `close`, which ends the streams a 2026-07-28 client may hold open. */
export type McpHttpRequestHandler = ((
    req: IncomingMessage,
    res: ServerResponse,
) => Promise<void>) & {
    close: () => Promise<void>;
};

/**
 * Builds the SDK handler once. Call `close()` before closing the Node server:
 * a modern client can keep a `subscriptions/listen` stream open, and
 * `http.Server.close()` waits for it.
 */
export function createMcpHttpHandler(
    createServer: () => McpServer,
    opts: { onerror?: (error: Error) => void } = {},
): McpHttpRequestHandler {
    // Rejected requests (a header that doesn't match the body, an unsupported
    // revision) and handler failures reach the client only as a status code;
    // `onerror` is where the server side gets to see them.
    const mcp = createMcpHandler(createServer, { onerror: opts.onerror });
    const serve = toNodeHandler(mcp, { onerror: opts.onerror });
    const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
        const rejection = localRequestRejection(req);
        if (rejection !== undefined) {
            res.writeHead(403, { 'Content-Type': 'application/json' }).end(
                JSON.stringify({
                    jsonrpc: '2.0',
                    error: { code: -32000, message: rejection },
                    id: null,
                }),
            );
            return;
        }
        await serve(req, res);
    };
    return Object.assign(handle, { close: () => mcp.close() });
}

/**
 * Why the request must be refused, or `undefined` when it may proceed.
 *
 * Host must name localhost, 127.0.0.1 or [::1] with this server's port. Origin
 * may be absent (MCP clients that aren't browsers don't send one); when present
 * it must be `http://` on one of those names and the same port.
 */
function localRequestRejection(req: IncomingMessage): string | undefined {
    const port = String(req.socket.localPort);

    const host = req.headers.host;
    const hostResult = validateHostHeader(host, LOCALHOST_NAMES);
    if (!hostResult.ok) return hostResult.message;
    if (effectivePort(`http://${host}`) !== port) return `Invalid Host: ${host}`;

    const origin = req.headers.origin;
    const originResult = validateOriginHeader(origin, LOCALHOST_NAMES);
    if (!originResult.ok) return originResult.message;
    if (origin) {
        const url = new URL(origin);
        if (url.protocol !== 'http:' || effectivePort(origin) !== port) {
            return `Invalid Origin: ${origin}`;
        }
    }
    return undefined;
}

function effectivePort(url: string): string {
    const parsed = new URL(url);
    return parsed.port || (parsed.protocol === 'https:' ? '443' : '80');
}
