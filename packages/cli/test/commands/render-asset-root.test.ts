import { promises as fs, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { HostEnv } from '@nowline/export';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseArgv } from '../../src/cli/args.js';
import { renderHandler } from '../../src/commands/render.js';
import { CliError, ExitCode } from '../../src/io/exit-codes.js';
import { withTempDir } from '../helpers.js';

// Capture the host the CLI hands the export kernel, so a test can ask it to
// read an asset and see which directory it resolves against. The real
// implementation still runs.
const hosts = vi.hoisted(() => [] as HostEnv[]);

vi.mock('@nowline/export', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@nowline/export')>();
    return {
        ...actual,
        exportStaged: (...args: Parameters<typeof actual.exportStaged>) => {
            hosts.push(args[3]);
            return actual.exportStaged(...args);
        },
    };
});

const SAMPLE = 'nowline v1\n\nroadmap r "R"\n\nswimlane a "A"\n  item x duration:1w\n';

afterEach(() => {
    hosts.length = 0;
});

/**
 * Lay out a project: `<dir>/.config/nowline.yaml`, the roadmap in `<dir>/roadmaps/`, and
 * a marker file in each directory an asset root could name. Renders from
 * `<dir>`, or from `cwd` under it, and returns what the kernel's host reads for
 * `marker.txt`, which names the directory it resolved to.
 */
async function assetRootUsed(options: {
    rc?: string;
    flags?: (dir: string) => string[];
    cwd?: string;
}): Promise<string> {
    let used = '';
    await withTempDir(async (dir) => {
        for (const sub of ['roadmaps', 'assets', 'flagged', 'work/flagged']) {
            await fs.mkdir(path.join(dir, sub), { recursive: true });
            await fs.writeFile(path.join(dir, sub, 'marker.txt'), sub);
        }
        const sample = path.join(dir, 'roadmaps', 'sample.nowline');
        await fs.writeFile(sample, SAMPLE);
        if (options.rc !== undefined) {
            await fs.mkdir(path.join(dir, '.config'), { recursive: true });
            await fs.writeFile(path.join(dir, '.config', 'nowline.yaml'), options.rc);
        }
        const flags = options.flags?.(dir) ?? [];
        const cwd = path.join(dir, options.cwd ?? '.');
        const args = parseArgv([path.relative(cwd, sample), '--dry-run', ...flags]);
        await renderHandler({ args, cwd });
        const bytes = await hosts[0].readAsset('marker.txt');
        used = new TextDecoder().decode(bytes);
    });
    return used;
}

describe('render: rc asset-root', () => {
    it('reads from the input directory when neither the flag nor the rc sets it', async () => {
        expect(await assetRootUsed({ rc: 'theme: dark\n' })).toBe('roadmaps');
    });

    it('resolves a relative config value against the config root', async () => {
        // The rc is in <dir>, the input in <dir>/roadmaps, `assets` is <dir>/assets.
        expect(await assetRootUsed({ rc: 'asset-root: assets\n' })).toBe('assets');
    });

    it('resolves a relative config value against the config root from another directory', async () => {
        const used = await assetRootUsed({
            rc: 'asset-root: assets\n',
            flags: (dir) => ['--config', path.join(dir, '.config', 'nowline.yaml')],
            cwd: 'work',
        });
        expect(used).toBe('assets');
    });

    it('accepts an absolute rc value', async () => {
        await withTempDir(async (dir) => {
            await fs.mkdir(path.join(dir, 'abs'), { recursive: true });
            await fs.writeFile(path.join(dir, 'abs', 'marker.txt'), 'abs');
            await fs.writeFile(path.join(dir, 'sample.nowline'), SAMPLE);
            await fs.mkdir(path.join(dir, '.config'), { recursive: true });
            await fs.writeFile(
                path.join(dir, '.config', 'nowline.yaml'),
                `asset-root: ${JSON.stringify(path.join(dir, 'abs'))}\n`,
            );
            const args = parseArgv(['sample.nowline', '--dry-run']);
            await renderHandler({ args, cwd: dir });
            const bytes = await hosts[0].readAsset('marker.txt');
            expect(new TextDecoder().decode(bytes)).toBe('abs');
        });
    });

    it('lets --asset-root override the rc value', async () => {
        const used = await assetRootUsed({
            rc: 'asset-root: assets\n',
            flags: (dir) => ['--asset-root', path.join(dir, 'flagged')],
        });
        expect(used).toBe('flagged');
    });

    it('resolves a relative --asset-root against the working directory, not the rc', async () => {
        // `--config` keeps the config root at <dir> while the working directory is
        // <dir>/work, and both hold a `flagged`.
        const used = await assetRootUsed({
            rc: 'asset-root: assets\n',
            flags: (dir) => [
                '--config',
                path.join(dir, '.config', 'nowline.yaml'),
                '--asset-root',
                'flagged',
            ],
            cwd: 'work',
        });
        expect(used).toBe('work/flagged');
    });

    it('lets a valid flag hide a bad rc value', async () => {
        const used = await assetRootUsed({
            rc: 'asset-root: 5\n',
            flags: (dir) => ['--asset-root', path.join(dir, 'flagged')],
        });
        expect(used).toBe('flagged');
    });

    it('rejects a non-string rc value as a usage error naming the key', async () => {
        const failure = await assetRootUsed({ rc: 'asset-root: 5\n' }).then(
            () => undefined,
            (err: unknown) => err,
        );
        expect(failure).toBeInstanceOf(CliError);
        expect((failure as CliError).exitCode).toBe(ExitCode.InputError);
        expect((failure as CliError).message).toBe(
            'nowline: invalid config asset-root "5". Must be a directory path.',
        );
    });
});

describe('render: the asset root confines assets', () => {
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
    const SVG =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 10"><rect width="40" height="10" fill="#c00"/></svg>';
    const withLogo = (logo: string) =>
        SAMPLE.replace('roadmap r "R"', `roadmap r "R" logo:"${logo}"`);

    /** Render `logo` from `<dir>/project/` (secret.svg and a sibling `project-evil/` sit beside it). */
    async function renderWithLogo(
        logo: string,
        setup: (project: string, dir: string) => Promise<void> = async () => {},
    ): Promise<string> {
        let svg = '';
        await withTempDir(async (rawDir) => {
            const dir = await fs.realpath(rawDir);
            const project = path.join(dir, 'project');
            await fs.mkdir(project);
            await fs.mkdir(path.join(dir, 'project-evil'));
            await fs.writeFile(path.join(dir, 'secret.svg'), SVG);
            await fs.writeFile(path.join(dir, 'project-evil', 'logo.svg'), SVG);
            await fs.writeFile(path.join(project, 'logo.svg'), SVG);
            await fs.writeFile(path.join(project, 'plan.nowline'), withLogo(logo));
            await setup(project, dir);
            const out = path.join(dir, 'out.svg');
            const args = parseArgv([path.join('project', 'plan.nowline'), '-o', out]);
            await renderHandler({ args, cwd: dir });
            svg = await fs.readFile(out, 'utf-8');
        });
        return svg;
    }

    const LOGO = 'data-layer="logo"';

    it('embeds a logo under the root', async () => {
        expect(await renderWithLogo('logo.svg')).toContain(LOGO);
    });

    it.skipIf(!FILE_SYMLINKS)('embeds a symlink that stays inside the root', async () => {
        const svg = await renderWithLogo('alias.svg', async (project) => {
            await fs.symlink(path.join(project, 'logo.svg'), path.join(project, 'alias.svg'));
        });
        expect(svg).toContain(LOGO);
    });

    it('refuses ../ out of the root', async () => {
        expect(await renderWithLogo('../secret.svg')).not.toContain(LOGO);
    });

    it('refuses an absolute path outside the root', async () => {
        const svg = await renderWithLogo('placeholder.svg', async (project, dir) => {
            await fs.writeFile(
                path.join(project, 'plan.nowline'),
                // Forward slashes: a backslash is a string escape in the DSL.
                withLogo(path.join(dir, 'secret.svg').split(path.sep).join('/')),
            );
        });
        expect(svg).not.toContain(LOGO);
    });

    it('refuses a sibling directory that has the root as a name prefix', async () => {
        expect(await renderWithLogo('../project-evil/logo.svg')).not.toContain(LOGO);
    });

    it.skipIf(!FILE_SYMLINKS)('refuses a symlink that points outside the root', async () => {
        const svg = await renderWithLogo('link.svg', async (project, dir) => {
            await fs.symlink(path.join(dir, 'secret.svg'), path.join(project, 'link.svg'));
        });
        expect(svg).not.toContain(LOGO);
    });
});
