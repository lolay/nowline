// The one way to start the Nowline MCP server, shared by `npx @nowline/mcp`
// and `nowline --mcp`. Both entry points only parse their own flags and call
// startMcpServer, so `--root`, `--port` and the reported version mean the same
// thing in each (r1.f15: the CLI once built its own server without
// `rootConfigured`, so binary exports came back inline instead of saved).
//
// Spec: specs/mcp.md.

import { createServer } from 'node:http';
import type { Readable, Writable } from 'node:stream';
import { StdioServerTransport, serveStdio } from '@modelcontextprotocol/server/stdio';
import { MCP_VERSION } from './generated/version.js';
import { createMcpHttpHandler } from './http.js';
import { expandRootPath } from './root-path.js';
import { createMcpServer, type McpServerOptions } from './server.js';
import { InvalidShareUrlError, startupShareUrl } from './share-url.js';

export { InvalidShareUrlError };

export interface StartMcpServerOptions {
    /**
     * `--root` as the user typed it. Expanded with {@link expandRootPath}; an
     * empty or blank value counts as absent (client roots, else cwd).
     */
    root?: string;
    /** `--port` as the user typed it. Absent: stdio. Present: Streamable HTTP on 127.0.0.1. */
    port?: string;
    /** Serve the bundled skill through the Skills extension. Defaults to true; `--no-skills` passes false. */
    skills?: boolean;
    /**
     * Run without local file access (the hosted mode). Defaults to true; `--no-local-files` passes false.
     * Registers no file tools, takes no `path` or `output`, returns every export inline, and never asks
     * the client for roots.
     */
    localFiles?: boolean;
    /**
     * `--share-url` as the user typed it: the URL template share links open (`{text}` once, https).
     * Absent: `NOWLINE_SHARE_URL`, else the config file's `share-url`, else the production Free
     * app. Rejects with {@link InvalidShareUrlError} before binding anything.
     */
    shareUrl?: string;
    /** `serverInfo.version`. Defaults to the @nowline/mcp package version. */
    version?: string;
    /** The streams stdio serves over. Defaults to the process's own; tests pass a pair. */
    stdio?: { stdin: Readable; stdout: Writable };
    /** Called once the HTTP listener is up. Defaults to a line on stderr. */
    onListening?: (url: string) => void;
}

/** A `--port` value that isn't an integer from 1 to 65535. */
export class InvalidPortError extends Error {
    constructor(public readonly value: string) {
        super(`--port must be a number between 1 and 65535 (got ${value}).`);
        this.name = 'InvalidPortError';
    }
}

/** Parses `--port`, throwing {@link InvalidPortError} unless it is a whole number from 1 to 65535. */
export function parsePort(raw: string): number {
    const trimmed = raw.trim();
    const port = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new InvalidPortError(raw);
    }
    return port;
}

/**
 * The {@link createMcpServer} options for a given `--root`, version, `--no-skills`,
 * `--no-local-files` and `--share-url` (else `NOWLINE_SHARE_URL`, read from `env`).
 */
export function mcpServerOptions(
    root: string | undefined,
    version?: string,
    skills?: boolean,
    localFiles?: boolean,
    shareUrl?: string,
    env: Readonly<Record<string, string | undefined>> = process.env,
): McpServerOptions {
    const startupShare = startupShareUrl(shareUrl, env);
    // Expand mcpb tokens (${HOME}, ~, env vars) so a literal default from the
    // .mcpb directory picker resolves to a real path.
    const allowedRoot = expandRootPath(root);
    return {
        allowedRoot,
        rootConfigured: allowedRoot !== undefined,
        version: version ?? MCP_VERSION,
        ...(skills === false ? { skills: false } : {}),
        ...(localFiles === false ? { localFiles: false } : {}),
        ...(startupShare !== undefined ? { shareUrl: startupShare } : {}),
    };
}

/** Out-of-band server errors go to stderr: on stdio, stdout is the protocol. */
function logError(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`nowline-mcp: ${message}\n`);
}

/**
 * The stdio wire with a `closed` promise. `serveStdio` owns `onclose` (it
 * assigns it), so the way to learn the connection ended is to override
 * `close()`: stdin EOF runs the transport's own handler, which calls it.
 */
class ClosingStdioTransport extends StdioServerTransport {
    readonly closed: Promise<void>;
    #resolveClosed!: () => void;

    constructor(stdio?: { stdin: Readable; stdout: Writable }) {
        super(stdio?.stdin, stdio?.stdout);
        this.closed = new Promise<void>((resolve) => {
            this.#resolveClosed = resolve;
        });
    }

    override async close(): Promise<void> {
        await super.close();
        this.#resolveClosed();
    }
}

/**
 * Starts the server and resolves when it stops: for stdio, when the client
 * closes stdin; for HTTP, after SIGINT or SIGTERM closes the listener.
 * Rejects with {@link InvalidPortError} before binding anything when `port` is bad.
 */
export async function startMcpServer(opts: StartMcpServerOptions = {}): Promise<void> {
    const port = opts.port === undefined ? undefined : parsePort(opts.port);
    const serverOptions = mcpServerOptions(
        opts.root,
        opts.version,
        opts.skills,
        opts.localFiles,
        opts.shareUrl,
    );

    // One factory per transport. Nothing it builds differs by protocol era (the
    // tool handlers read the era from each request); the two differ in one
    // option: HTTP is stateless and never asks the client for roots.
    const factory = () => createMcpServer(serverOptions);
    const httpFactory = () => createMcpServer({ ...serverOptions, clientRoots: false });

    if (port === undefined) {
        // serveStdio picks the era from the connection's first message and
        // serves 2025 and 2026-07-28 clients alike.
        const wire = new ClosingStdioTransport(opts.stdio);
        serveStdio(factory, { transport: wire, onerror: logError });
        await wire.closed;
        return;
    }

    // Streamable HTTP, one server per request (see http.ts).
    const handler = createMcpHttpHandler(httpFactory, { onerror: logError });
    const httpServer = createServer(handler);
    const onListening =
        opts.onListening ??
        ((url: string) =>
            process.stderr.write(`nowline-mcp: Streamable HTTP listening on ${url}\n`));

    await new Promise<void>((resolve, reject) => {
        // Stop accepting, let 2025 requests in flight finish, and drop idle
        // keep-alive sockets. A 2026-07-28 client can hold a
        // `subscriptions/listen` stream open indefinitely, which would keep
        // httpServer.close() waiting, so closing the handler ends those (and
        // aborts any 2026 exchange still running).
        const stop = () => {
            httpServer.close();
            httpServer.closeIdleConnections();
            handler.close().catch(logError);
        };
        httpServer.once('error', reject);
        httpServer.once('close', () => {
            process.off('SIGINT', stop);
            process.off('SIGTERM', stop);
            resolve();
        });
        httpServer.listen(port, '127.0.0.1', () => {
            httpServer.off('error', reject);
            process.on('SIGINT', stop);
            process.on('SIGTERM', stop);
            onListening(`http://127.0.0.1:${port}`);
        });
    });
}
