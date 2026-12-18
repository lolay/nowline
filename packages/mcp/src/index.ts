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

import { MCP_VERSION } from './generated/version.js';
import { InvalidPortError, InvalidShareUrlError, startMcpServer } from './start.js';

function parseArgs(argv: string[]): {
    root?: string;
    port?: string;
    skills: boolean;
    localFiles: boolean;
    shareUrl?: string;
    help: boolean;
    version: boolean;
} {
    const args = argv.slice(2);
    let root: string | undefined;
    let port: string | undefined;
    let skills = true;
    let localFiles = true;
    let shareUrl: string | undefined;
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
        } else if (args[i] === '--share-url') {
            // A missing value (the end, or another flag next) is an empty one, which startup
            // refuses: a typo'd deploy command must not quietly serve production links.
            shareUrl = i + 1 < args.length && !args[i + 1].startsWith('--') ? args[++i] : '';
        } else if (args[i].startsWith('--share-url=')) {
            // `nowline --mcp` (Node's parseArgs) takes this form, so this entry must too: an
            // ignored flag would serve production links, which the case above refuses to do.
            shareUrl = args[i].slice('--share-url='.length);
        } else if (args[i] === '-h' || args[i] === '--help') {
            help = true;
        } else if (args[i] === '--version' || args[i] === '-v') {
            version = true;
        }
    }
    return { root, port, skills, localFiles, shareUrl, help, version };
}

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
