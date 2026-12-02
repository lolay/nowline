import { promises as fs, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAssetResolver, guessMime, readAssetUnder } from '../src/node.js';

/**
 * Whether this OS lets an unprivileged process create a file symlink.
 * Windows refuses without Developer Mode; directory junctions need no privilege.
 */
function canSymlinkFiles(): boolean {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'nowline-symprobe-'));
    try {
        writeFileSync(path.join(dir, 'target'), '');
        symlinkSync(path.join(dir, 'target'), path.join(dir, 'link'));
        return true;
    } catch {
        return false;
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}
const FILE_SYMLINKS = canSymlinkFiles();

// <tmp>/
//   project/            the asset root
//     sub/x.png
//     logo.png
//   project-evil/x.png  a sibling that has the root's name as a prefix
//   secret.png          outside the root
let tmp: string;
let root: string;

const text = (b: Uint8Array) => new TextDecoder().decode(b);

beforeEach(async () => {
    tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-assets-')));
    root = path.join(tmp, 'project');
    await fs.mkdir(path.join(root, 'sub'), { recursive: true });
    await fs.mkdir(path.join(tmp, 'project-evil'));
    await fs.writeFile(path.join(root, 'logo.png'), 'logo');
    await fs.writeFile(path.join(root, 'sub', 'x.png'), 'inside');
    await fs.writeFile(path.join(tmp, 'project-evil', 'x.png'), 'sibling');
    await fs.writeFile(path.join(tmp, 'secret.png'), 'secret');
});

afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
});

describe('readAssetUnder', () => {
    it('reads a file under the root', async () => {
        expect(text(await readAssetUnder(root, 'sub/x.png'))).toBe('inside');
        expect(text(await readAssetUnder(root, './logo.png'))).toBe('logo');
    });

    it('refuses ../ out of the root', async () => {
        await expect(readAssetUnder(root, '../secret.png')).rejects.toThrow(/escapes asset-root/);
    });

    it('refuses an absolute path outside the root', async () => {
        await expect(readAssetUnder(root, path.join(tmp, 'secret.png'))).rejects.toThrow(
            /escapes asset-root/,
        );
    });

    it('refuses a sibling directory that has the root as a name prefix', async () => {
        await expect(readAssetUnder(root, '../project-evil/x.png')).rejects.toThrow(
            /escapes asset-root/,
        );
    });

    it.skipIf(!FILE_SYMLINKS)('refuses a symlink that points outside the root', async () => {
        await fs.symlink(path.join(tmp, 'secret.png'), path.join(root, 'link.png'));
        await expect(readAssetUnder(root, 'link.png')).rejects.toThrow(/escapes asset-root/);
    });

    it('refuses a path through a symlinked directory that points outside the root', async () => {
        await fs.symlink(path.join(tmp, 'project-evil'), path.join(root, 'dir'), 'junction');
        await expect(readAssetUnder(root, 'dir/x.png')).rejects.toThrow(/escapes asset-root/);
    });

    it.skipIf(!FILE_SYMLINKS)('accepts a symlink that stays inside the root', async () => {
        await fs.symlink(path.join(root, 'sub', 'x.png'), path.join(root, 'alias.png'));
        expect(text(await readAssetUnder(root, 'alias.png'))).toBe('inside');
    });

    it('accepts a root that is itself a symlink', async () => {
        const viaLink = path.join(tmp, 'root-link');
        await fs.symlink(root, viaLink, 'junction');
        expect(text(await readAssetUnder(viaLink, 'sub/x.png'))).toBe('inside');
    });

    it('reports a missing file as the filesystem does, not as an escape', async () => {
        await expect(readAssetUnder(root, 'nope.png')).rejects.toMatchObject({ code: 'ENOENT' });
    });
});

describe('createAssetResolver', () => {
    it('returns the bytes and the MIME type of the ref', async () => {
        const asset = await createAssetResolver(root)('sub/x.png');
        expect(text(asset.bytes)).toBe('inside');
        expect(asset.mime).toBe('image/png');
    });

    it.skipIf(!FILE_SYMLINKS)('refuses what readAssetUnder refuses', async () => {
        await fs.symlink(path.join(tmp, 'secret.png'), path.join(root, 'link.png'));
        await expect(createAssetResolver(root)('link.png')).rejects.toThrow(/escapes asset-root/);
    });
});

describe('guessMime', () => {
    it.each([
        ['a.svg', 'image/svg+xml'],
        ['a.PNG', 'image/png'],
        ['a.jpg', 'image/jpeg'],
        ['a.jpeg', 'image/jpeg'],
        ['a.webp', 'image/webp'],
        ['a.gif', 'application/octet-stream'],
        ['noext', 'application/octet-stream'],
    ])('%s is %s', (ref, mime) => {
        expect(guessMime(ref)).toBe(mime);
    });
});
