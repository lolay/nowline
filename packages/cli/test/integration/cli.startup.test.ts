import { existsSync, promises as fs } from 'node:fs';
import nodeModule from 'node:module';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { examplesDir, packageRoot, runCliBuilt, withTempDir } from '../helpers.js';

// Every CLI run pays for the modules it loads, and the integration suite
// spawns the CLI hundreds of times. src/main.ts imports each command's
// handler only when that command runs; these tests fail if a static import
// brings the MCP server SDK (or every handler) back into a render or a
// --version. A resolve hook, loaded through NODE_OPTIONS, prints every module
// URL the child resolves.

const hasBuild = existsSync(path.join(packageRoot, 'dist', 'index.js'));
// module.registerHooks arrived in Node 22.15.
const hasHooks = typeof (nodeModule as { registerHooks?: unknown }).registerHooks === 'function';

const HOOK = `import { registerHooks } from 'node:module';
registerHooks({
    resolve(specifier, context, nextResolve) {
        const result = nextResolve(specifier, context);
        process.stderr.write('LOADED ' + result.url + '\\n');
        return result;
    },
});
`;

async function loadedModules(args: string[]): Promise<string[]> {
    return withTempDir(async (dir) => {
        const hook = path.join(dir, 'hook.mjs');
        await fs.writeFile(hook, HOOK);
        const r = await runCliBuilt(args, {
            cwd: dir,
            // A file URL: --import reads a Windows path as a bare specifier.
            env: { NODE_OPTIONS: `--import=${pathToFileURL(hook).href}` },
        });
        expect(r.exitCode, r.stderr).toBe(0);
        return r.stderr
            .split('\n')
            .filter((l) => l.startsWith('LOADED '))
            .map((l) => l.slice('LOADED '.length));
    });
}

describe.skipIf(!hasBuild || !hasHooks)('CLI startup loads only what the command needs', () => {
    it('a render loads the renderer but not the MCP server SDK or the preview server', async () => {
        const urls = await loadedModules([path.join(examplesDir, 'minimal.nowline'), '-o', '-']);
        expect(urls.some((u) => u.includes('/commands/render.js'))).toBe(true);
        expect(urls.filter((u) => u.includes('@modelcontextprotocol'))).toEqual([]);
        expect(urls.filter((u) => /\/commands\/(mcp|serve)\.js$/.test(u))).toEqual([]);
    });

    it('--version loads no command handler', async () => {
        const urls = await loadedModules(['--version']);
        expect(urls.some((u) => u.includes('/dist/main.js'))).toBe(true);
        expect(urls.filter((u) => /\/commands\//.test(u))).toEqual([]);
    });
});
