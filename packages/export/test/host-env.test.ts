import { promises as fs, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeHostEnv, loadResvgWasm } from '../src/node.js';

const globals = globalThis as { __RESVG_WASM_PATH__?: string; Bun?: unknown };

async function packageWasm(): Promise<Uint8Array> {
    const entry = createRequire(import.meta.url).resolve('@resvg/resvg-wasm');
    return new Uint8Array(await fs.readFile(path.join(path.dirname(entry), 'index_bg.wasm')));
}

function bytesOf(buffer: ArrayBuffer): Uint8Array {
    return new Uint8Array(buffer);
}

describe('loadResvgWasm', () => {
    let dir: string;
    beforeEach(() => {
        dir = mkdtempSync(path.join(os.tmpdir(), 'nowline-wasm-'));
    });
    afterEach(() => {
        rmSync(dir, { recursive: true, force: true });
        delete globals.__RESVG_WASM_PATH__;
        delete globals.Bun;
    });

    it('falls back to the @resvg/resvg-wasm package', async () => {
        expect(bytesOf(await loadResvgWasm())).toEqual(await packageWasm());
    });

    it('prefers a wasm beside the caller over the package', async () => {
        const file = path.join(dir, 'resvg.wasm');
        writeFileSync(file, new Uint8Array([0, 97, 115, 109]));
        const loaded = bytesOf(await loadResvgWasm(pathToFileURL(file)));
        expect(Array.from(loaded)).toEqual([0, 97, 115, 109]);
    });

    it('skips a missing sibling wasm and uses the package', async () => {
        const missing = pathToFileURL(path.join(dir, 'nope.wasm'));
        expect(bytesOf(await loadResvgWasm(missing))).toEqual(await packageWasm());
    });

    // Each png asks again and the PNG module drops the bytes once initialised, so a loader that
    // reads nothing back would re-read 2.4 MB per png.
    it('reads the wasm once per place, and tries again after a failed read', async () => {
        const file = path.join(dir, 'resvg.wasm');
        writeFileSync(file, new Uint8Array([0, 97, 115, 109]));
        const url = pathToFileURL(file);
        const first = await loadResvgWasm(url);
        writeFileSync(file, new Uint8Array([9, 9, 9]));
        // The file changed on disk; the cached read still answers.
        expect(await loadResvgWasm(url)).toBe(first);

        // A read that fails (a directory where the file should be) is not kept.
        const later = path.join(dir, 'later.wasm');
        mkdirSync(later);
        const laterUrl = pathToFileURL(later);
        await expect(loadResvgWasm(laterUrl)).rejects.toMatchObject({ code: 'EISDIR' });
        rmSync(later, { recursive: true });
        writeFileSync(later, new Uint8Array([1, 2]));
        expect(Array.from(bytesOf(await loadResvgWasm(laterUrl)))).toEqual([1, 2]);
    });

    it("reads a compiled binary's embedded wasm through Bun.file, ahead of everything else", async () => {
        // In a bun-compiled binary neither the sibling file nor the package is
        // on disk; only the path the Bun entry stashed is readable, via Bun.file.
        const embedded = new Uint8Array([1, 2, 3, 4]);
        globals.__RESVG_WASM_PATH__ = '/$bunfs/root/resvg.wasm';
        globals.Bun = {
            file: (p: string) => {
                expect(p).toBe('/$bunfs/root/resvg.wasm');
                return { arrayBuffer: async () => embedded.buffer };
            },
        };
        const sibling = path.join(dir, 'resvg.wasm');
        writeFileSync(sibling, new Uint8Array([9]));
        const loaded = bytesOf(await loadResvgWasm(pathToFileURL(sibling)));
        expect(Array.from(loaded)).toEqual([1, 2, 3, 4]);
    });
});

describe('createNodeHostEnv', () => {
    it('passes the caller its file reads and supplies the wasm loader', async () => {
        const env = createNodeHostEnv({
            readSource: async (p) => `source:${p}`,
            readAsset: async () => new Uint8Array([7]),
        });
        expect(await env.readSource('/a.nowline')).toBe('source:/a.nowline');
        expect(Array.from(await env.readAsset('x.png'))).toEqual([7]);
        expect(bytesOf(await env.loadWasm())).toEqual(await packageWasm());
    });
});
