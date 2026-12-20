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

/** Runs the entry to completion and returns how it ended. */
function runToExit(
    args: string[],
    env: NodeJS.ProcessEnv = process.env,
): Promise<{ code: number | null; stdout: string; stderr: string }> {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [entry, ...args], {
            stdio: ['ignore', 'pipe', 'pipe'],
            env,
        });
        let stdout = '';
        let stderr = '';
        const timer = setTimeout(() => {
            child.kill('SIGTERM');
            reject(new Error(`${entry} did not exit: ${stderr}`));
        }, 15000);
        child.stdout.on('data', (d: Buffer) => {
            stdout += d.toString();
        });
        child.stderr.on('data', (d: Buffer) => {
            stderr += d.toString();
        });
        child.on('error', reject);
        child.on('close', (code) => {
            clearTimeout(timer);
            resolve({ code, stdout, stderr });
        });
    });
}

describeBuilt('npx @nowline/mcp flags (requires a build)', () => {
    it.each([
        ['http://app.example.test/open#text={text}', /must be an absolute https URL/],
        ['https://app.example.test/open', /exactly once \(found 0\)/],
        ['https://app.example.test/open#text={text}&again={text}', /exactly once \(found 2\)/],
    ])('--share-url %j is refused at startup', async (url, message) => {
        const { code, stderr } = await runToExit(['--share-url', url]);
        expect(code).toBe(1);
        expect(stderr).toMatch(message);
    });

    it('--share-url with no value is refused rather than ignored', async () => {
        const { code, stderr } = await runToExit(['--share-url']);
        expect(code).toBe(1);
        expect(stderr).toMatch(/--share-url must /);
    });

    it('--share-url followed by another flag does not swallow it', async () => {
        const { code, stderr } = await runToExit(['--share-url', '--no-local-files']);
        expect(code).toBe(1);
        expect(stderr).toMatch(
            /--share-url must contain \{text\} exactly once \(found 0\) \(got \)/,
        );
    });

    // `nowline --mcp` accepts the `=` form; the standalone entry once dropped it and served
    // production links.
    it.each([
        ['http://app.example.test/open#text={text}', /--share-url must be an absolute https URL/],
        ['https://app.example.test/open', /--share-url must contain \{text\} exactly once/],
        ['', /--share-url must contain \{text\} exactly once \(found 0\) \(got \)/],
    ])('--share-url=%j is refused at startup, not ignored', async (url, message) => {
        const { code, stderr } = await runToExit([`--share-url=${url}`]);
        expect(code).toBe(1);
        expect(stderr).toMatch(message);
    });

    it('--share-url=<template> starts the server', async () => {
        const reply = (await firstReply(
            ['--share-url=https://app.example.test/open#text={text}'],
            initialize,
        )) as { result?: unknown };
        expect(reply.result).toBeDefined();
    });

    it('NOWLINE_SHARE_URL is checked at startup and names the variable', async () => {
        const { code, stderr } = await runToExit([], {
            ...process.env,
            NOWLINE_SHARE_URL: 'http://app.example.test/open#text={text}',
        });
        expect(code).toBe(1);
        expect(stderr).toMatch(/NOWLINE_SHARE_URL must be an absolute https URL/);
    });

    it('--port=<bad> is refused at startup, not ignored', async () => {
        const { code, stderr } = await runToExit(['--port=not-a-port']);
        expect(code).toBe(1);
        expect(stderr).toMatch(/port/i);
    });

    it('--share-url <template> starts the server', async () => {
        const reply = (await firstReply(
            ['--share-url', 'https://app.example.test/open#text={text}'],
            initialize,
        )) as { result?: unknown };
        expect(reply.result).toBeDefined();
    });

    it('--help lists --share-url', async () => {
        const { code, stdout } = await runToExit(['--help']);
        expect(code).toBe(0);
        expect(stdout).toContain('--share-url <url>');
    });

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

    it('local instructions render every file by path, with no export_roadmap_file', async () => {
        const reply = (await firstReply([], initialize)) as {
            result: { instructions?: string };
        };
        const text = reply.result.instructions ?? '';
        expect(text).toContain('by `path`');
        expect(text).not.toContain('view-only');
        expect(text).not.toContain('export_roadmap_file');
    });

    it('hosted instructions render every file by source, with no path or export_roadmap_file', async () => {
        const reply = (await firstReply(['--no-local-files'], initialize)) as {
            result: { instructions?: string };
        };
        const text = reply.result.instructions ?? '';
        expect(text).toContain('by `source` (hosted mode has no `path`)');
        expect(text).not.toContain('view-only');
        expect(text).not.toContain('export_roadmap_file');
    });
});
