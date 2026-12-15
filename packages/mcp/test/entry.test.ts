// `npx @nowline/mcp` is dist/index.js: it parses its own flags, so the flags
// are checked through the built entry point. Skipped when the package isn't
// built (`make test` builds first).

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const entry = fileURLToPath(new URL('../dist/index.js', import.meta.url));
const describeBuilt = existsSync(entry) ? describe : describe.skip;

/** Starts the entry, sends one request, returns the first reply and stops it. */
function firstReply(args: string[], request: object): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [entry, ...args], {
            stdio: ['pipe', 'pipe', 'pipe'],
        });
        let out = '';
        let err = '';
        const timer = setTimeout(() => {
            child.kill('SIGTERM');
            reject(new Error(`no reply from ${entry}: ${err}`));
        }, 15000);
        child.stderr.on('data', (d: Buffer) => {
            err += d.toString();
        });
        child.stdout.on('data', (d: Buffer) => {
            out += d.toString();
            const nl = out.indexOf('\n');
            if (nl === -1) return;
            clearTimeout(timer);
            child.stdin.end();
            resolve(JSON.parse(out.slice(0, nl)) as Record<string, unknown>);
        });
        child.on('error', reject);
        child.stdin.write(`${JSON.stringify(request)}\n`);
    });
}

const initialize = {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'entry-test', version: '0.0.0' },
    },
};

describeBuilt('npx @nowline/mcp flags (requires a build)', () => {
    it.each([
        [[], true],
        [['--no-skills'], false],
        [['--no-local-files'], false],
    ])('%j declares the Skills extension: %s', async (flags, declared) => {
        const reply = (await firstReply(flags, initialize)) as {
            result: { capabilities: { extensions?: Record<string, unknown> } };
        };
        const extensions = reply.result.capabilities.extensions ?? {};
        expect('io.modelcontextprotocol/skills' in extensions).toBe(declared);
    });

    it.each([
        [[], true],
        [['--no-local-files'], false],
    ])('%j gives file-delivery guidance in its instructions: %s', async (flags, guided) => {
        const reply = (await firstReply(flags, initialize)) as {
            result: { instructions?: string };
        };
        expect(/configured folder/.test(reply.result.instructions ?? '')).toBe(guided);
    });
});
