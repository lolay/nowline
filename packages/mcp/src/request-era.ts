// Which protocol era a request belongs to, and the client capabilities it
// declares.
//
// The SDK marks era on the server instance, not on the request, and
// `serveStdio` does not backfill `getClientCapabilities()` on a 2026-07-28
// connection (it returns `undefined` there). So the two questions the tool
// handlers ask, "may I send this client a request?" and "does this client
// render MCP Apps?", are answered from the request itself.
//
// A 2026-07-28 request carries `io.modelcontextprotocol/protocolVersion` and
// `io.modelcontextprotocol/clientCapabilities` in its `_meta` envelope
// (`ctx.mcpReq.envelope`); a 2025 request carries neither.
//
// Spec: specs/mcp.md "Path roots" and "Optional MCP Apps UI variant".

import {
    CLIENT_CAPABILITIES_META_KEY,
    type ClientCapabilities,
    type McpServer,
    PROTOCOL_VERSION_META_KEY,
    type ServerContext,
} from '@modelcontextprotocol/server';

/** Whether `ctx` belongs to a 2026-07-28 request (it carries the per-request protocol version). */
export function isModernRequest(ctx: ServerContext): boolean {
    return typeof envelopeOf(ctx)?.[PROTOCOL_VERSION_META_KEY] === 'string';
}

// The SDK types the envelope by its known keys, not by the exported key constants.
function envelopeOf(ctx: ServerContext): Record<string, unknown> | undefined {
    return ctx.mcpReq.envelope as Record<string, unknown> | undefined;
}

/**
 * The client capabilities that apply to this request. A 2026-07-28 request
 * carries its own declaration and nothing else counts (servers must not infer
 * capabilities from earlier requests). A 2025 request uses the value from the
 * connection's `initialize`.
 */
export function requestClientCapabilities(
    server: McpServer,
    ctx: ServerContext,
): ClientCapabilities | undefined {
    if (isModernRequest(ctx)) {
        return envelopeOf(ctx)?.[CLIENT_CAPABILITIES_META_KEY] as ClientCapabilities | undefined;
    }
    return server.server.getClientCapabilities();
}
