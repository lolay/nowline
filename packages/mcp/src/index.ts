#!/usr/bin/env node
// @nowline/mcp — entry point for `npx @nowline/mcp`.
//
// Parses --root, --port, and --version flags and hands them to
// startMcpServer (start.ts), which `nowline --mcp` calls too. Transports:
//   stdio  (default)                  standard MCP stdio transport
//   http   (--port <N>)               Streamable HTTP transport on localhost:<N>
//
// Usage:
//   npx @nowline/mcp [--root <path>] [--port <N>] [--no-skills] [--no-local-files] [--share-origin <origin>] [--version]
//
// Spec: specs/mcp.md.

import { MCP_VERSION } from './generated/version.js';
import { InvalidPortError, InvalidShareOriginError, startMcpServer } from './start.js';

function parseArgs(argv: string[]): {
    root?: string;
    port?: string;
    skills: boolean;
    localFiles: boolean;
    shareOrigin?: string;
    help: boolean;
    version: boolean;
} {
    const args = argv.slice(2);
    let root: string | undefined;
    let port: string | undefined;
    let skills = true;
    let localFiles = true;
    let shareOrigin: string | undefined;
    let help = false;
    let version = false;
    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--root' && i + 1 < args.length) {
            root = args[++i];
        } else if (args[i] === '--port' && i + 1 < args.length) {
            port = args[++i];
        } else if (args[i] === '--no-skills') {
            skills = false;
        } else if (args[i] === '--no-local-files') {
            localFiles = false;
        } else if (args[i] === '--share-origin') {
            // A missing value is an empty one, which startup refuses: a typo'd deploy command
            // must not quietly serve production links.
            shareOrigin = i + 1 < args.length ? args[++i] : '';
        } else if (args[i] === '-h' || args[i] === '--help') {
            help = true;
        } else if (args[i] === '--version' || args[i] === '-v') {
            version = true;
        }
    }
    return { root, port, skills, localFiles, shareOrigin, help, version };
}

const { root, port, skills, localFiles, shareOrigin, help, version } = parseArgs(process.argv);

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
            '  --share-origin <https-origin>',
            '                  Where share links open: an https origin (scheme, host,',
            '                  optional port; no path). Defaults to https://free.nowline.io.',
            '  --version, -v   Print version and exit.',
            '  --help, -h      Show this help.',
            '',
        ].join('\n'),
    );
    process.exit(0);
}

try {
    await startMcpServer({ root, port, skills, localFiles, shareOrigin });
} catch (err) {
    if (!(err instanceof InvalidPortError || err instanceof InvalidShareOriginError)) throw err;
    process.stderr.write(`nowline-mcp: ${err.message}\n`);
    process.exit(1);
}
