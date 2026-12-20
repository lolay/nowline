// Node-only helpers for hosts that read roadmap assets from disk. Kept off the
// kernel's main entry (`@nowline/export`), which stays browser-safe: import
// these from `@nowline/export/node`.

import { promises as fs } from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import type { AssetResolver } from '@nowline/renderer';
import type { HostEnv } from './index.js';
import { guessMime } from './mime.js';

export { guessMime };

/** Whether `p` is `root` or inside it, by path segments (`/a/bc` is not inside `/a/b`). */
export function isWithin(root: string, p: string): boolean {
    const rel = path.relative(root, p);
    return (
        rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel))
    );
}

/**
 * Read the asset `ref` names, which must lie inside `root`: `ref` resolves
 * against `root`, and the file read is the real path of that, so a symlink
 * inside `root` cannot reach a file outside it. A `ref` that names somewhere
 * outside `root` as written (`../x`, an absolute path elsewhere) is refused
 * without touching the disk. Throws `Asset <ref> escapes asset-root <root>`
 * for either; a missing file or an unreadable root surfaces the filesystem's
 * own error. The check and the read are two steps, so a link swapped between
 * them is not caught: the root must not be writable by whoever is untrusted.
 */
export async function readAssetUnder(root: string, ref: string): Promise<Uint8Array> {
    const lexicalRoot = path.resolve(root);
    const escapes = () => new Error(`Asset ${ref} escapes asset-root ${root}`);
    const abs = path.resolve(lexicalRoot, ref);
    if (!isWithin(lexicalRoot, abs)) throw escapes();
    const [realRoot, real] = await Promise.all([fs.realpath(lexicalRoot), fs.realpath(abs)]);
    if (!isWithin(realRoot, real)) throw escapes();
    const bytes = await fs.readFile(real);
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** An `AssetResolver` that reads under `root` with `readAssetUnder` and names the MIME type by extension. */
export function createAssetResolver(root: string): AssetResolver {
    return async (ref: string) => ({
        bytes: await readAssetUnder(root, ref),
        mime: guessMime(ref),
    });
}

/** What `bun-entry.mjs` stashes for a compiled binary: the embedded `resvg.wasm`'s virtual path. */
interface BunWasmGlobals {
    __RESVG_WASM_PATH__?: string;
    Bun?: { file(path: string): { arrayBuffer(): Promise<ArrayBuffer> } };
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/**
 * The `resvg.wasm` bytes, from the first place that has them:
 *
 * 1. `globalThis.__RESVG_WASM_PATH__`, set by the CLI's Bun entry in a compiled
 *    binary, where the file lives in Bun's virtual filesystem and only
 *    `Bun.file` reads it. `nowline --mcp` runs in that binary too.
 * 2. `wasmUrl`, the `resvg.wasm` a package ships beside its build output (the
 *    CLI's `dist/resvg.wasm`), when the caller names one and it exists.
 * 3. The `@resvg/resvg-wasm` package, resolved from this module: the plain-Node
 *    path, and the one the `.mcpb` bundle takes (it keeps the package external).
 */
export function loadResvgWasm(wasmUrl?: URL): Promise<ArrayBuffer> {
    // The kernel asks before every png and `initPngWasm` drops the bytes once the module is
    // initialised, so without a cache each png re-reads 2.4 MB (a copy per png in the compiled
    // binary, two on plain Node). A rejection is not kept: the next png tries again.
    const key = `${(globalThis as BunWasmGlobals).__RESVG_WASM_PATH__ ?? ''}\0${wasmUrl?.href ?? ''}`;
    let read = resvgWasmReads.get(key);
    if (read === undefined) {
        const started = readResvgWasm(wasmUrl);
        read = started;
        resvgWasmReads.set(key, started);
        started.catch(() => {
            if (resvgWasmReads.get(key) === started) resvgWasmReads.delete(key);
        });
    }
    return read;
}

/** What {@link loadResvgWasm} has read, by where it looked: the Bun path and `wasmUrl`. */
const resvgWasmReads = new Map<string, Promise<ArrayBuffer>>();

async function readResvgWasm(wasmUrl?: URL): Promise<ArrayBuffer> {
    const globals = globalThis as BunWasmGlobals;
    if (globals.__RESVG_WASM_PATH__ && globals.Bun) {
        return globals.Bun.file(globals.__RESVG_WASM_PATH__).arrayBuffer();
    }
    if (wasmUrl) {
        try {
            return toArrayBuffer(await fs.readFile(wasmUrl));
        } catch (err) {
            if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
        }
    }
    const entry = createRequire(import.meta.url).resolve('@resvg/resvg-wasm');
    return toArrayBuffer(await fs.readFile(path.join(path.dirname(entry), 'index_bg.wasm')));
}

export interface NodeHostEnvOptions {
    /** Read an include or source file as UTF-8; a host that confines reads does so here. */
    readSource(absPath: string): Promise<string>;
    /** Read a binary asset (logo, icon) a roadmap references. */
    readAsset(ref: string): Promise<Uint8Array>;
    /** A `resvg.wasm` the host's package ships, tried after the compiled binary's and before `@resvg/resvg-wasm`. */
    wasmUrl?: URL;
}

/**
 * The Node `HostEnv` the CLI and the MCP server share. Each supplies the file
 * reads its own policy allows; the wasm loader, which must find `resvg.wasm`
 * in a plain Node install, a compiled binary and the `.mcpb` bundle alike, is
 * written once here.
 */
export function createNodeHostEnv(options: NodeHostEnvOptions): HostEnv {
    return {
        readSource: options.readSource,
        readAsset: options.readAsset,
        loadWasm: () => loadResvgWasm(options.wasmUrl),
    };
}
