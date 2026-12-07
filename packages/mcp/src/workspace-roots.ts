// Where the server's file tools resolve paths.
//
// An explicit root (`--root`, or `allowedRoot` from an embedder) always wins
// and the client is never asked. Without one, the server asks a client that
// advertises the MCP `roots` capability for its roots, because a harness may
// start the server somewhere other than the project (a plugin cache, the app
// bundle). A client without roots, an empty or non-`file://` list, or a failed
// `roots/list` falls back to `process.cwd()`. `askClient: false` (the
// stateless HTTP server) skips the question on both protocol eras.
//
// How the client is asked depends on the era of the request:
//
// - 2025: the server sends `roots/list` itself, once, and caches the answer
//   until `notifications/roots/list_changed`.
// - 2026-07-28: roots are deprecated and a server may not send requests of its
//   own. The tool handler returns an `input_required` result carrying a
//   `roots/list` request; the client answers it and retries the call with the
//   answer in `inputResponses`. The answer is cached for the life of the
//   instance (one stdio process, one client). A retry whose answer is missing,
//   declined or unusable resolves to cwd instead of asking again.
//
// Multiple roots: every root is allowed, and relative paths resolve against
// the first.
//
// Spec: specs/mcp.md "Path roots".

import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    type InputRequiredResult,
    inputRequired,
    inputResponse,
    type McpServer,
    type ServerContext,
} from '@modelcontextprotocol/server';
import { isModernRequest, requestClientCapabilities } from './request-era.js';

export interface WorkspaceRoots {
    /** Relative paths resolve against this root; `list_roadmaps` and default export output use it. */
    readonly primary: string;
    /** Every root a path may land in. Always contains `primary`. */
    readonly allowed: readonly string[];
}

/** Bounds a `roots/list` round trip so a client that never answers can't hang a tool call. */
const LIST_ROOTS_TIMEOUT_MS = 5_000;

export function staticRoots(root: string): WorkspaceRoots {
    const abs = path.resolve(root);
    return { primary: abs, allowed: [abs] };
}

/**
 * Converts a `roots/list` result to filesystem roots. Non-`file://` and
 * malformed URIs are skipped; duplicates collapse. Returns `undefined` when
 * nothing usable remains.
 */
export function rootsFromUris(uris: readonly string[]): WorkspaceRoots | undefined {
    const paths: string[] = [];
    for (const uri of uris) {
        let abs: string;
        try {
            if (!uri.startsWith('file:')) continue;
            abs = path.resolve(fileURLToPath(uri));
        } catch {
            continue;
        }
        if (!paths.includes(abs)) paths.push(abs);
    }
    return paths.length > 0 ? { primary: paths[0], allowed: paths } : undefined;
}

export interface WorkspaceRootsOptions {
    /** Ask the client for roots when no root is configured. Defaults to true. */
    askClient?: boolean;
}

/**
 * Returns a function yielding the current roots for `server`, or, on a
 * 2026-07-28 request that must ask the client first, the `input_required`
 * result the tool handler returns as is. With `configuredRoot` set the result
 * is fixed; otherwise it follows the client's roots as described above. Never
 * rejects.
 */
export function createWorkspaceRoots(
    server: McpServer,
    configuredRoot: string | undefined,
    opts: WorkspaceRootsOptions = {},
): (ctx: ServerContext) => Promise<WorkspaceRoots | InputRequiredResult> {
    if (configuredRoot !== undefined) {
        const fixed = staticRoots(configuredRoot);
        return async () => fixed;
    }
    if (opts.askClient === false) {
        return async () => staticRoots(process.cwd());
    }

    // 2025 connections only: the instance is one connection, so this is per connection.
    let legacyCache: Promise<WorkspaceRoots> | undefined;
    server.server.setNotificationHandler('notifications/roots/list_changed', () => {
        legacyCache = undefined;
    });

    // 2026-07-28: filled from the first usable answer (or the fallback after a bad one).
    let modernCache: WorkspaceRoots | undefined;

    async function fetchLegacyRoots(): Promise<WorkspaceRoots> {
        const fallback = staticRoots(process.cwd());
        if (!server.server.getClientCapabilities()?.roots) return fallback;
        try {
            const { roots } = await server.server.listRoots(undefined, {
                timeout: LIST_ROOTS_TIMEOUT_MS,
            });
            return rootsFromUris(roots.map((r) => r.uri)) ?? fallback;
        } catch {
            return fallback;
        }
    }

    function modernRoots(ctx: ServerContext): WorkspaceRoots | InputRequiredResult {
        if (modernCache) return modernCache;
        const fallback = staticRoots(process.cwd());
        // The request's own declaration; never the connection's.
        if (!requestClientCapabilities(server, ctx)?.roots) return fallback;

        const responses = ctx.mcpReq.inputResponses;
        if (responses === undefined) {
            return inputRequired({ inputRequests: { roots: inputRequired.listRoots() } });
        }
        // This is the retry. Whatever it carries settles the question, so a
        // client that declines or answers badly can't loop us.
        // The answer is client data the SDK does not validate: keep only entries
        // with a string `uri`, so a malformed one settles on cwd like any other.
        const view = inputResponse(responses, 'roots');
        const uris = view.kind === 'roots' ? view.roots.flatMap(rootUri) : [];
        modernCache = rootsFromUris(uris) ?? fallback;
        return modernCache;
    }

    return async (ctx) => {
        if (isModernRequest(ctx)) return modernRoots(ctx);
        legacyCache ??= fetchLegacyRoots();
        return legacyCache;
    };
}

/** The `uri` of one entry of an untrusted `roots/list` answer, or nothing when it has none. */
function rootUri(entry: unknown): string[] {
    if (entry === null || typeof entry !== 'object') return [];
    const uri = (entry as { uri?: unknown }).uri;
    return typeof uri === 'string' ? [uri] : [];
}

/** Whether the absolute path `abs` is one of the allowed roots or inside one. */
export function isInsideRoots(abs: string, roots: WorkspaceRoots): boolean {
    return roots.allowed.some((root) => {
        const prefix = root.endsWith(path.sep) ? root : root + path.sep;
        return abs === root || abs.startsWith(prefix);
    });
}
