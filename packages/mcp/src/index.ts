#!/usr/bin/env node
// @nowline/mcp — entry point for `npx @nowline/mcp`.
//
// Parses --root, --port, and --version flags and hands them to
// startMcpServer (start.ts), which `nowline --mcp` calls too. Transports:
//   stdio  (default)                  standard MCP stdio transport
//   http   (--port <N>)               Streamable HTTP transport on localhost:<N>
//
// Usage:
//   npx @nowline/mcp [--root <path>] [--port <N>] [--no-skills] [--no-local-files] [--share-url <url>] [--version]
// The environment variable NOWLINE_SHARE_URL sets the share URL below --share-url.
//
// Spec: specs/mcp.md.

import { parseArgs } from './args.js';
import { MCP_VERSION } from './generated/version.js';
import { InvalidPortError, InvalidShareUrlError, startMcpServer } from './start.js';

const { root, port, skills, localFiles, shareUrl, help, version } = parseArgs(process.argv);

if (version) {
    process.stdout.write(`${MCP_VERSION}\n`);
    process.exit(0);
}

if (help) {
    process.stdout.write(
        [
            'Usage: npx @nowline/mcp [options]',
            '',
            'Start the Nowline MCP server.',
            '',
            'Options:',
            '  --root <path>   Allowed root for file operations. Defaults to the',
            "                  client's MCP roots, else cwd.",
            '  --port <N>      Listen on localhost:<N> using Streamable HTTP transport.',
            '                  When omitted, uses stdio transport (default).',
            '  --no-skills     Do not serve the roadmap Agent Skill through MCP. The',
            '                  Nowline plugin passes this; it has its own copy.',
            '  --no-local-files',
            '                  Hosted mode: no file tools, no path or output arguments,',
            '                  every export returned inline, no Agent Skill.',
            '  --share-url <url>',
            '                  Where share links open: an https URL template with {text}',
            '                  once, which becomes the encoded roadmap. Also --share-url=<url>.',
            "                  Order: this flag, NOWLINE_SHARE_URL, the config file's",
            '                  share-url key. Defaults to',
            '                  https://free.nowline.io/open#text={text}.',
            '  --version, -v   Print version and exit.',
            '  --help, -h      Show this help.',
            '',
        ].join('\n'),
    );
    process.exit(0);
}

try {
    await startMcpServer({ root, port, skills, localFiles, shareUrl });
} catch (err) {
    if (!(err instanceof InvalidPortError || err instanceof InvalidShareUrlError)) throw err;
    process.stderr.write(`nowline-mcp: ${err.message}\n`);
    process.exit(1);
}
