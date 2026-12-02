// Node-only helpers for hosts that read roadmap assets from disk. Kept off the
// kernel's main entry (`@nowline/export`), which stays browser-safe: import
// these from `@nowline/export/node`.

import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import type { AssetResolver } from '@nowline/renderer';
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
