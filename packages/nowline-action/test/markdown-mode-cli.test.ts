import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Markdown mode against the built CLI (the Action shells out to `nowline` on
// PATH; a shim stands in for the npm install). Only the install step is
// mocked. Skipped when the CLI is not built, like the other built-CLI tests,
// and on Windows, where the shim is a shell script.

vi.mock('../src/cli.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../src/cli.js')>()),
    ensureCli: vi.fn(async () => '0.0.0-test'),
}));

import { resolveConfigInput } from '../src/config.js';
import { runFileMode } from '../src/file-mode.js';
import { runMarkdownMode } from '../src/markdown-mode.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.resolve(HERE, '..', '..', 'cli', 'dist', 'index.js');
const describeBuilt = existsSync(CLI) && process.platform !== 'win32' ? describe : describe.skip;

const PARTNER = [
    'nowline v1',
    '',
    'roadmap partner "Partner" start:2026-01-05 scale:1w',
    '',
    'anchor kickoff date:2026-01-05',
    '',
    'swimlane plugin "Plugin"',
    '  item plugin-alpha "Plugin alpha" duration:4w after:kickoff',
    '',
].join('\n');

const SINGLE_BLOCK = [
    'nowline v1',
    '',
    'roadmap r "R" start:2026-01-05 scale:1w',
    '',
    'anchor kickoff date:2026-01-05',
    '',
    'swimlane a "A"',
    '  item one "One" duration:2w after:kickoff',
].join('\n');

const INCLUDE_BLOCK = [
    'nowline v1',
    '',
    'include "./partner.nowline" roadmap:isolate',
    '',
    'roadmap r "R" start:2026-01-05 scale:1w',
    '',
    'anchor kickoff date:2026-01-05',
    '',
    'swimlane a "A"',
    '  item one "One" duration:2w after:kickoff',
].join('\n');

// The renderer inlines the logo, so its one distinctive fill marks it in the output.
const LOGO_MARK = 'fill="#e11d48"';
const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40"><rect width="40" height="40" ${LOGO_MARK}/></svg>`;
const LOGO_BLOCK = [
    'nowline v1',
    '',
    'roadmap r "R" start:2026-01-05 scale:1w logo:"./logo.svg"',
    '',
    'swimlane a "A"',
    '  item one "One" duration:2w',
].join('\n');

function fence(source: string): string {
    return ['# Doc', '', '```nowline', source, '```', ''].join('\n');
}

/** The CLI's own render of the block, as if it sat in `cwd`: the expected bytes. */
function cliRender(source: string, cwd: string, theme?: string): string {
    const out = path.join(os.tmpdir(), `nowline-action-expected-${process.pid}.svg`);
    const args = [CLI, '-', '-o', out, '-f', 'svg', '--now', '-'];
    if (theme) args.push('-t', theme);
    try {
        const run = spawnSync(process.execPath, args, { cwd, input: source, encoding: 'utf-8' });
        expect(run.status, run.stderr).toBe(0);
        return readFileSync(out, 'utf-8');
    } finally {
        rmSync(out, { force: true });
    }
}

// Each test spawns the built CLI several times: on a loaded 5-core runner a
// test takes up to ~10 s, past vitest's 5 s default. 30 s matches the cli and
// mcp suites' testTimeout.
describeBuilt('markdown mode against the built CLI', { timeout: 30_000 }, () => {
    let shimDir: string;
    let workdir: string;
    let docs: string;
    let originalCwd: string;
    let originalPath: string | undefined;

    beforeAll(async () => {
        shimDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-action-shim-'));
        const shim = path.join(shimDir, 'nowline');
        const quote = (p: string) => `'${p.replaceAll("'", "'\\''")}'`;
        await fs.writeFile(
            shim,
            `#!/bin/sh\nexec ${quote(process.execPath)} ${quote(CLI)} "$@"\n`,
            'utf-8',
        );
        await fs.chmod(shim, 0o755);
    });

    afterAll(async () => {
        await fs.rm(shimDir, { recursive: true, force: true });
    });

    beforeEach(async () => {
        originalCwd = process.cwd();
        originalPath = process.env.PATH;
        process.env.PATH = `${shimDir}${path.delimiter}${originalPath ?? ''}`;
        workdir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-action-md-')));
        docs = path.join(workdir, 'docs');
        await fs.mkdir(docs);
        process.chdir(workdir);
    });

    afterEach(async () => {
        process.chdir(originalCwd);
        if (originalPath === undefined) delete process.env.PATH;
        else process.env.PATH = originalPath;
        await fs.rm(workdir, { recursive: true, force: true });
    });

    async function run(source: string, theme?: 'light' | 'dark') {
        await fs.writeFile(path.join(docs, 'roadmap.md'), fence(source), 'utf-8');
        const inputs = await resolveConfigInput(
            {
                mode: 'markdown',
                files: '**/*.md',
                outputDir: '.nowline/',
                format: 'svg',
                theme,
                now: '-',
                flags: {},
                extraArgs: [],
            },
            workdir,
        );
        const result = await runMarkdownMode(inputs);
        const [image] = result.changedFiles.filter((f) => f.endsWith('.svg'));
        const svg = image ? await fs.readFile(path.join(workdir, image), 'utf-8') : undefined;
        return { result, svg };
    }

    /** Write `theme: dark` to `<dir>/.config/nowline.yaml`. */
    async function writeDarkConfig(dir: string): Promise<void> {
        await fs.mkdir(path.join(dir, '.config'), { recursive: true });
        await fs.writeFile(path.join(dir, '.config', 'nowline.yaml'), 'theme: dark\n', 'utf-8');
    }

    it("applies the repo's config file theme to a block in a subdirectory", async () => {
        // The markdown is in docs/, where the CLI's own lookup finds no
        // .config/: the action passes the repo-root file as --config.
        await writeDarkConfig(workdir);
        const { result, svg } = await run(SINGLE_BLOCK);

        expect(result.failed).toBe(0);
        expect(svg).toBe(cliRender(SINGLE_BLOCK, workdir, 'dark'));
        expect(svg).not.toBe(cliRender(SINGLE_BLOCK, workdir, 'light'));
    });

    it('lets an explicit theme input override the config file theme', async () => {
        await writeDarkConfig(workdir);
        const { result, svg } = await run(SINGLE_BLOCK, 'light');

        expect(result.failed).toBe(0);
        expect(svg).toBe(cliRender(SINGLE_BLOCK, workdir, 'light'));
    });

    it('renders with the CLI default theme when neither input nor config sets one', async () => {
        const { result, svg } = await run(SINGLE_BLOCK);

        expect(result.failed).toBe(0);
        expect(svg).toBe(cliRender(SINGLE_BLOCK, workdir));
        expect(svg).toBe(cliRender(SINGLE_BLOCK, workdir, 'light'));
    });

    it('fails a block that uses include, as the embed does, and renders nothing for it', async () => {
        await fs.writeFile(path.join(docs, 'partner.nowline'), PARTNER, 'utf-8');
        const logged: string[] = [];
        const spy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
            logged.push(String(chunk));
            return true;
        });
        try {
            const { result, svg } = await run(INCLUDE_BLOCK);

            expect(result).toMatchObject({ rendered: 0, failed: 1, changedFiles: [] });
            expect(svg).toBeUndefined();
        } finally {
            spy.mockRestore();
        }
        expect(logged.join('')).toContain('Includes are not supported in this context');
        expect(await fs.readFile(path.join(docs, 'roadmap.md'), 'utf-8')).toBe(
            fence(INCLUDE_BLOCK),
        );
    });

    it("draws a logo beside the markdown file, resolved against the file's directory", async () => {
        await fs.writeFile(path.join(docs, 'logo.svg'), LOGO, 'utf-8');
        const { result, svg } = await run(LOGO_BLOCK);

        expect(result).toMatchObject({ rendered: 1, failed: 0 });
        expect(svg).toContain(LOGO_MARK);
    });

    it('leaves only the markdown and the image behind', async () => {
        await run(SINGLE_BLOCK);

        expect((await fs.readdir(docs)).sort()).toEqual(['roadmap.md']);
    });

    it('keeps identical blocks under different config files in separate images', async () => {
        // Regression: the slug is the block text alone, so before images were
        // kept per directory the second file overwrote the first's image.
        const dark = path.join(workdir, 'dark');
        const light = path.join(workdir, 'light');
        await fs.mkdir(dark);
        await fs.mkdir(light);
        // The repo root has no config file, so the action passes no --config
        // and each render's own lookup finds dark/.config/ or nothing.
        await writeDarkConfig(dark);
        await fs.writeFile(path.join(dark, 'a.md'), fence(SINGLE_BLOCK), 'utf-8');
        await fs.writeFile(path.join(light, 'b.md'), fence(SINGLE_BLOCK), 'utf-8');
        const inputs = await resolveConfigInput(
            {
                mode: 'markdown',
                files: '**/*.md',
                outputDir: '.nowline/',
                format: 'svg',
                now: '-',
                flags: {},
                extraArgs: [],
            },
            workdir,
        );
        expect(inputs.flags.config).toBeUndefined();

        const first = await runMarkdownMode(inputs);

        expect(first).toMatchObject({ rendered: 2, failed: 0 });
        const images = first.changedFiles.filter((f) => f.endsWith('.svg')).sort();
        expect(images).toHaveLength(2);
        const [darkImage, lightImage] = images;
        expect(darkImage).toMatch(/^\.nowline\/dark\/nowline-[0-9a-f]{12}\.svg$/);
        expect(lightImage).toMatch(/^\.nowline\/light\/nowline-[0-9a-f]{12}\.svg$/);
        expect(await fs.readFile(path.join(workdir, darkImage), 'utf-8')).toBe(
            cliRender(SINGLE_BLOCK, dark, 'dark'),
        );
        expect(await fs.readFile(path.join(workdir, lightImage), 'utf-8')).toBe(
            cliRender(SINGLE_BLOCK, light, 'light'),
        );
        expect(await fs.readFile(path.join(dark, 'a.md'), 'utf-8')).toContain(`(../${darkImage})`);
        expect(await fs.readFile(path.join(light, 'b.md'), 'utf-8')).toContain(
            `(../${lightImage})`,
        );

        // A second run changes nothing: no image flip-flops between the files.
        const second = await runMarkdownMode(inputs);
        expect(second).toMatchObject({ rendered: 2, failed: 0, changedFiles: [] });
    });

    it("applies the repo's config file theme in file mode too when the theme input is unset", async () => {
        await writeDarkConfig(workdir);
        await fs.writeFile(path.join(workdir, 'roadmap.nowline'), SINGLE_BLOCK, 'utf-8');

        const result = await runFileMode(
            await resolveConfigInput(
                {
                    mode: 'file',
                    input: 'roadmap.nowline',
                    output: 'roadmap.svg',
                    files: '**/*.md',
                    outputDir: '.nowline/',
                    format: 'svg',
                    now: '-',
                    flags: {},
                    extraArgs: [],
                },
                workdir,
            ),
        );

        expect(result.failed).toBe(0);
        const svg = await fs.readFile(path.join(workdir, 'roadmap.svg'), 'utf-8');
        expect(svg).toBe(cliRender(SINGLE_BLOCK, workdir, 'dark'));
    });
});
