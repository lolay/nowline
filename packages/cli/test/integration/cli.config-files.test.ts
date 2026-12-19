import { existsSync, promises as fs } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageRoot, runCliBuilt, withTempDir } from '../helpers.js';

// specs/paged-export.md D2, D3, D11: the config file lookup, the removed
// `.nowlinerc`, `--config`, `-v`, `--print-config` and `--init-config`.

const distEntry = path.join(packageRoot, 'dist', 'index.js');
const describeBuilt = existsSync(distEntry) ? describe : describe.skip;

const SAMPLE = 'nowline v1\n\nroadmap r "R"\n\nswimlane a "A"\n  item x duration:1w\n';

/** Write `files` (relative paths) under `dir`, creating directories. */
async function writeFiles(dir: string, files: Record<string, string>): Promise<void> {
    for (const [name, text] of Object.entries(files)) {
        await fs.mkdir(path.dirname(path.join(dir, name)), { recursive: true });
        await fs.writeFile(path.join(dir, name), text);
    }
}

/**
 * A home and user config directory inside `dir`, so the machine's own never
 * leak in. `APPDATA` (the Windows user directory) and `XDG_CONFIG_HOME` both
 * name `home/.config`, so the tests expect one user directory on every platform.
 */
function isolatedEnv(dir: string): NodeJS.ProcessEnv {
    return {
        HOME: path.join(dir, 'home'),
        USERPROFILE: path.join(dir, 'home'),
        XDG_CONFIG_HOME: path.join(dir, 'home', '.config'),
        APPDATA: path.join(dir, 'home', '.config'),
        LC_ALL: '',
        LC_MESSAGES: '',
        LANG: '',
    };
}

async function run(
    files: Record<string, string>,
    args: string[],
    options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
) {
    return withTempDir(async (dir) => {
        await writeFiles(dir, files);
        const result = await runCliBuilt(args, {
            cwd: path.join(dir, options.cwd ?? ''),
            env: { ...isolatedEnv(dir), ...options.env },
        });
        return { ...result, dir };
    });
}

describeBuilt('the config file lookup (requires `pnpm build`)', () => {
    it('reads .config/nowline.yaml in the working directory', async () => {
        const r = await run({ 'r.nowline': SAMPLE, '.config/nowline.yaml': 'theme: dark\n' }, [
            'r.nowline',
            '-o',
            '-',
        ]);
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toContain('data-theme="dark"');
    });

    it("ignores a config beside the input when it isn't in the working directory", async () => {
        const r = await run(
            { 'docs/r.nowline': SAMPLE, 'docs/.config/nowline.yaml': 'theme: dark\n' },
            ['docs/r.nowline', '-o', '-'],
        );
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toContain('data-theme="light"');
    });

    it('prefers .config/nowline/config.yaml and warns about nowline.yaml', async () => {
        const r = await run(
            {
                'r.nowline': SAMPLE,
                '.config/nowline/config.yaml': 'theme: dark\n',
                '.config/nowline.yaml': 'theme: grayscale\n',
            },
            ['r.nowline', '-o', '-'],
        );
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toContain('data-theme="dark"');
        expect(r.stderr).toMatch(/^warning: .*nowline\.yaml is ignored; using .*config\.yaml\.\n$/);
    });

    it('falls back to the user config directory', async () => {
        const r = await run(
            { 'r.nowline': SAMPLE, 'home/.config/nowline/config.yaml': 'theme: dark\n' },
            ['r.nowline', '-o', '-'],
        );
        expect(r.stdout).toContain('data-theme="dark"');
    });

    it('--config reads only the named file, and a missing one is an input error', async () => {
        const r = await run(
            {
                'r.nowline': SAMPLE,
                'ci.yaml': 'theme: grayscale\n',
                '.config/nowline.yaml': 'theme: dark\n',
            },
            ['r.nowline', '-o', '-', '--config', 'ci.yaml'],
        );
        expect(r.stdout).toContain('data-theme="grayscale"');
        const missing = await run({ 'r.nowline': SAMPLE }, ['r.nowline', '--config', 'nope.yaml']);
        expect(missing.exitCode).toBe(2);
        expect(missing.stderr).toBe('nowline: --config nope.yaml: no such file.\n');
    });

    it('resolves a relative asset-root against the project root from a subdirectory', async () => {
        const logo =
            '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>';
        const r = await run(
            {
                'docs/r.nowline': SAMPLE.replace('roadmap r "R"', 'roadmap r "R" logo:"logo.svg"'),
                'assets/logo.svg': logo,
                '.config/nowline.yaml': 'asset-root: assets\n',
            },
            ['r.nowline', '-o', '-', '--config', '../.config/nowline.yaml', '--strict'],
            { cwd: 'docs' },
        );
        expect(r.exitCode, r.stderr).toBe(0);
        expect(r.stdout).toContain('data-layer="logo"');
    });

    it('-v names the file used and any it shadows', async () => {
        const r = await run(
            {
                'r.nowline': SAMPLE,
                '.config/nowline.yaml': 'theme: dark\n',
                'home/.config/nowline.yaml': 'theme: light\n',
            },
            ['r.nowline', '-o', '-', '-v'],
        );
        expect(r.stderr).toContain(
            `nowline: config=${path.join(r.dir, '.config', 'nowline.yaml')}\n`,
        );
        expect(r.stderr).toContain(
            `nowline: config-shadowed=${path.join(r.dir, 'home', '.config', 'nowline.yaml')}\n`,
        );
        const none = await run({ 'r.nowline': SAMPLE }, ['r.nowline', '-o', '-', '-v']);
        expect(none.stderr).toContain('nowline: config=none\n');
    });
});

describeBuilt('removed config files (requires `pnpm build`)', () => {
    it('a .nowlinerc beside or above the input is an input error naming the new file', async () => {
        for (const rc of ['.nowlinerc', 'docs/.nowlinerc']) {
            const r = await run({ 'docs/r.nowline': SAMPLE, [rc]: 'theme: dark\n' }, [
                'docs/r.nowline',
                '-o',
                '-',
            ]);
            expect(r.exitCode).toBe(2);
            expect(r.stderr).toBe(
                `nowline: ${path.join(r.dir, rc)} is no longer read. Move its settings to .config/nowline.yaml with kebab-case keys (nowline --print-config shows them all), then delete it.\n`,
            );
        }
    });

    it('a ~/.nowlinerc is an input error too', async () => {
        const r = await run({ 'r.nowline': SAMPLE, 'home/.nowlinerc': '{}' }, [
            'r.nowline',
            '-o',
            '-',
        ]);
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toContain('.nowlinerc is no longer read.');
    });

    it('a .yml at a searched name is an input error naming the .yaml path', async () => {
        const r = await run({ 'r.nowline': SAMPLE, '.config/nowline.yml': 'theme: dark\n' }, [
            'r.nowline',
            '-o',
            '-',
        ]);
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toBe(
            `nowline: ${path.join(r.dir, '.config', 'nowline.yml')}: rename it to ${path.join(r.dir, '.config', 'nowline.yaml')}; only .yaml is read.\n`,
        );
    });
});

describeBuilt('--print-config and --init-config (requires `pnpm build`)', () => {
    it('--print-config prints the commented defaults file', async () => {
        const r = await run({}, ['--print-config']);
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toMatch(/^# Nowline config, generated by nowline /);
        expect(r.stdout).toContain('# format: svg\n');
        expect(r.stdout).toContain('# pdf:\n');
        expect(r.stdout).toContain('#   page-size: letter\n');
    });

    it('--print-config does not trip over an old .nowlinerc: it is the migration tool', async () => {
        const r = await run({ '.nowlinerc': 'theme: dark\n' }, ['--print-config']);
        expect(r.exitCode).toBe(0);
    });

    it('--print-config effective names each value and its source', async () => {
        const r = await run({ '.config/nowline.yaml': 'width: 900\npdf:\n  page-size: a4\n' }, [
            '--print-config',
            'effective',
            '-t',
            'dark',
        ]);
        expect(r.exitCode, r.stderr).toBe(0);
        expect(r.stdout).toContain(
            `# Config file: ${path.join(r.dir, '.config', 'nowline.yaml')}\n`,
        );
        expect(r.stdout).toContain('theme: dark  # flag --theme\n');
        expect(r.stdout).toContain('width: 900  # file\n');
        expect(r.stdout).toContain('format: svg  # default\n');
        expect(r.stdout).toContain('pdf:\n  page-size: a4  # file\n');
    });

    it('--print-config effective names the share URL and its source, and checks it', async () => {
        const url = 'https://app.example.test/open#text={text}';
        const byDefault = await run({}, ['--print-config', 'effective']);
        expect(byDefault.stdout).toContain(
            'share-url: https://free.nowline.io/open#text={text}  # default\n',
        );
        const config = { '.config/nowline.yaml': `share-url: "${url}"\n` };
        const fromFile = await run(config, ['--print-config', 'effective']);
        expect(fromFile.stdout).toContain(`share-url: ${url}  # file\n`);
        const flagged = await run(config, [
            '--print-config',
            'effective',
            '--share-url',
            'https://other.example.test/o#text={text}',
        ]);
        expect(flagged.stdout).toContain(
            'share-url: https://other.example.test/o#text={text}  # flag --share-url\n',
        );
        const bad = await run(
            { '.config/nowline.yaml': 'share-url: "http://x.test/#text={text}"\n' },
            ['--print-config', 'effective'],
        );
        expect(bad.exitCode).toBe(2);
        expect(bad.stderr).toBe(
            'nowline: config share-url must be an absolute https URL once {text} is replaced.\n',
        );
    });

    it('--print-config effective ranks NOWLINE_SHARE_URL between the flag and the file', async () => {
        const fromEnvUrl = 'https://env.example.test/open#text={text}';
        const config = {
            '.config/nowline.yaml': 'share-url: "https://file.example.test/open#text={text}"\n',
        };
        const env = { NOWLINE_SHARE_URL: fromEnvUrl };
        const fromEnv = await run(config, ['--print-config', 'effective'], { env });
        expect(fromEnv.stdout).toContain(`share-url: ${fromEnvUrl}  # env NOWLINE_SHARE_URL\n`);
        const flagged = await run(
            config,
            [
                '--print-config',
                'effective',
                '--share-url',
                'https://flag.example.test/o#text={text}',
            ],
            { env },
        );
        expect(flagged.stdout).toContain(
            'share-url: https://flag.example.test/o#text={text}  # flag --share-url\n',
        );
        const bad = await run(config, ['--print-config', 'effective'], {
            env: { NOWLINE_SHARE_URL: 'http://x.test/#text={text}' },
        });
        expect(bad.exitCode).toBe(2);
        expect(bad.stderr).toBe(
            'nowline: NOWLINE_SHARE_URL must be an absolute https URL once {text} is replaced.\n',
        );
    });

    it('--print-config effective runs the checks a render runs', async () => {
        const r = await run({ '.config/nowline.yaml': 'defaultFormat: pdf\n' }, [
            '--print-config',
            'effective',
        ]);
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toContain('renamed keys: defaultFormat is now format.');
        const bad = await run({}, ['--print-config', 'effective', '-t', 'sepia']);
        expect(bad.exitCode).toBe(2);
    });

    it('--print-config effective shows pptx defaults and a page flag under the formats that take it', async () => {
        const defaults = await run({}, ['--print-config', 'effective']);
        expect(defaults.exitCode, defaults.stderr).toBe(0);
        expect(defaults.stdout).toContain('pptx:\n  page-size: widescreen  # default\n');
        expect(defaults.stdout).toContain('  margin: blank  # default\n');

        // With no -f, `16:9` is a slide size only and `letter` a PDF size only.
        const ratio = await run({}, ['--print-config', 'effective', '--page-size', '16:9']);
        expect(ratio.exitCode, ratio.stderr).toBe(0);
        expect(ratio.stdout).toContain('pdf:\n  page-size: letter  # default\n');
        expect(ratio.stdout).toContain("pptx:\n  page-size: '16:9'  # flag --page-size\n");
        const letter = await run({}, ['--print-config', 'effective', '--page-size', 'letter']);
        expect(letter.exitCode, letter.stderr).toBe(0);
        expect(letter.stdout).toContain('pptx:\n  page-size: widescreen  # default\n');

        // A value neither format takes is reported; with -f pptx a PDF preset is too.
        const huge = await run({}, ['--print-config', 'effective', '--page-size', 'huge']);
        expect(huge.exitCode).toBe(2);
        expect(huge.stderr).toContain('nowline: invalid --page-size "huge" for pdf.');
        const pinned = await run({}, [
            '--print-config',
            'effective',
            '-f',
            'pptx',
            '--page-size',
            'letter',
        ]);
        expect(pinned.exitCode).toBe(2);
        expect(pinned.stderr).toContain('nowline: invalid --page-size "letter" for pptx.');
    });

    it('--print-config takes only "effective"', async () => {
        const r = await run({}, ['--print-config', 'all']);
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toBe(
            'nowline: --print-config takes no argument, or "effective" (got "all").\n',
        );
    });

    it('--init-config writes the user file by default, creating its directory', async () => {
        const r = await run({}, ['--init-config']);
        const target = path.join(r.dir, 'home', '.config', 'nowline', 'config.yaml');
        expect(r.exitCode, r.stderr).toBe(0);
        expect(r.stdout).toBe(`wrote ${target}\n`);
    });

    it('--init-config writes a given path, and never overwrites', async () => {
        await withTempDir(async (dir) => {
            const env = isolatedEnv(dir);
            const first = await runCliBuilt(['--init-config', '.config/nowline.yaml'], {
                cwd: dir,
                env,
            });
            const target = path.join(dir, '.config', 'nowline.yaml');
            expect(first.stdout).toBe(`wrote ${target}\n`);
            const text = await fs.readFile(target, 'utf-8');
            expect(text).toContain('# theme: light');
            // The written file loads as a config that changes nothing.
            await fs.writeFile(path.join(dir, 'r.nowline'), SAMPLE);
            const render = await runCliBuilt(['r.nowline', '-o', '-'], { cwd: dir, env });
            expect(render.exitCode, render.stderr).toBe(0);
            const again = await runCliBuilt(['--init-config', '.config/nowline.yaml'], {
                cwd: dir,
                env,
            });
            expect(again.exitCode).toBe(3);
            expect(again.stderr).toBe(`nowline: ${target} already exists; not overwriting it.\n`);
            expect(await fs.readFile(target, 'utf-8')).toBe(text);
        });
    });
});
