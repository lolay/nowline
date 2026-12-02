import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    defaultInitOutputPath,
    defaultRenderOutputPath,
    initNameHasIncompatibleExtension,
    isSameFile,
    resolveRenderOutputPath,
} from '../../src/cli/output-path.js';
import { CliError, ExitCode } from '../../src/io/exit-codes.js';

describe('default render output path (always cwd)', () => {
    it('uses input basename + canonical extension in cwd', () => {
        const out = defaultRenderOutputPath({
            inputArg: '/tmp/foo.nowline',
            isStdin: false,
            format: 'pdf',
            cwd: '/work',
        });
        expect(out).toBe(path.join('/work', 'foo.pdf'));
    });

    it('strips input extension before composing the default name', () => {
        const out = defaultRenderOutputPath({
            inputArg: 'roadmap.json',
            isStdin: false,
            format: 'svg',
            cwd: '/work',
        });
        expect(out).toBe(path.join('/work', 'roadmap.svg'));
    });

    it('uses roadmap.<format> for stdin', () => {
        const out = defaultRenderOutputPath({
            inputArg: '-',
            isStdin: true,
            format: 'svg',
            cwd: '/work',
        });
        expect(out).toBe(path.join('/work', 'roadmap.svg'));
    });
});

describe('default init output path', () => {
    it('appends .nowline when no extension', () => {
        expect(defaultInitOutputPath({ name: 'my-project', cwd: '/work' })).toBe(
            path.join('/work', 'my-project.nowline'),
        );
    });

    it('preserves .nowline extension as-is', () => {
        expect(defaultInitOutputPath({ name: 'my-project.nowline', cwd: '/work' })).toBe(
            path.join('/work', 'my-project.nowline'),
        );
    });

    it('defaults to roadmap.nowline when no name given', () => {
        expect(defaultInitOutputPath({ cwd: '/work' })).toBe(path.join('/work', 'roadmap.nowline'));
    });
});

describe('init name extension validation', () => {
    it('rejects non-.nowline extensions', () => {
        expect(initNameHasIncompatibleExtension('foo.txt')).toBe(true);
        expect(initNameHasIncompatibleExtension('foo.json')).toBe(true);
    });

    it('accepts .nowline and bare names', () => {
        expect(initNameHasIncompatibleExtension('foo.nowline')).toBe(false);
        expect(initNameHasIncompatibleExtension('foo')).toBe(false);
        expect(initNameHasIncompatibleExtension('my-project')).toBe(false);
    });
});

describe('resolveRenderOutputPath', () => {
    it('returns stdout sentinel when isStdout', () => {
        const r = resolveRenderOutputPath({
            outputArg: '-',
            isStdout: true,
            inputArg: 'foo.nowline',
            isStdin: false,
            format: 'svg',
            cwd: '/work',
        });
        expect(r).toEqual({ path: '-', isStdout: true });
    });

    it('auto-adds extension for -o without extension', () => {
        const r = resolveRenderOutputPath({
            outputArg: 'report',
            isStdout: false,
            inputArg: 'foo.nowline',
            isStdin: false,
            format: 'pdf',
            cwd: '/work',
        });
        expect(r).toEqual({ path: 'report.pdf', isStdout: false });
    });

    it('preserves explicit -o path even with mismatched extension', () => {
        const r = resolveRenderOutputPath({
            outputArg: 'foo.txt',
            isStdout: false,
            inputArg: 'foo.nowline',
            isStdin: false,
            format: 'pdf',
            cwd: '/work',
        });
        expect(r).toEqual({ path: 'foo.txt', isStdout: false });
    });

    it('falls back to default <input-base>.<format> in cwd when no -o', () => {
        const r = resolveRenderOutputPath({
            outputArg: undefined,
            isStdout: false,
            inputArg: '/tmp/foo.nowline',
            isStdin: false,
            format: 'svg',
            cwd: '/work',
        });
        expect(r.path).toBe(path.join('/work', 'foo.svg'));
        expect(r.isStdout).toBe(false);
    });
});

describe('isSameFile', () => {
    it('is true for the same path and a relative spelling', async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-same-'));
        try {
            const a = path.join(dir, 'a.nowline');
            await fs.writeFile(a, 'x');
            expect(await isSameFile(a, a)).toBe(true);
            expect(await isSameFile(a, path.join(dir, '.', 'a.nowline'))).toBe(true);
        } finally {
            await fs.rm(dir, { recursive: true, force: true });
        }
    });

    // Creating a symlink needs a privilege Windows CI does not always grant.
    it.skipIf(process.platform === 'win32')('is true for a symlink and a hard link', async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-same-'));
        try {
            const a = path.join(dir, 'a.nowline');
            await fs.writeFile(a, 'x');
            await fs.symlink(a, path.join(dir, 'sym.nowline'));
            await fs.link(a, path.join(dir, 'hard.nowline'));
            expect(await isSameFile(a, path.join(dir, 'sym.nowline'))).toBe(true);
            expect(await isSameFile(a, path.join(dir, 'hard.nowline'))).toBe(true);
        } finally {
            await fs.rm(dir, { recursive: true, force: true });
        }
    });

    it('is false for a different file and for a missing output', async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-same-'));
        try {
            const a = path.join(dir, 'a.nowline');
            await fs.writeFile(a, 'x');
            await fs.writeFile(path.join(dir, 'b.nowline'), 'x');
            expect(await isSameFile(a, path.join(dir, 'b.nowline'))).toBe(false);
            expect(await isSameFile(a, path.join(dir, 'missing.nowline'))).toBe(false);
        } finally {
            await fs.rm(dir, { recursive: true, force: true });
        }
    });

    // POSIX reports ENOTDIR for a path under a regular file; Windows says ENOENT.
    it.skipIf(process.platform === 'win32')(
        'fails closed with an OutputError when the output cannot be resolved',
        async () => {
            const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-same-'));
            try {
                const a = path.join(dir, 'a.nowline');
                await fs.writeFile(a, 'x');
                const err = await isSameFile(a, path.join(a, 'child.nowline')).catch((e) => e);
                expect(err).toBeInstanceOf(CliError);
                expect((err as CliError).exitCode).toBe(ExitCode.OutputError);
            } finally {
                await fs.rm(dir, { recursive: true, force: true });
            }
        },
    );
});
