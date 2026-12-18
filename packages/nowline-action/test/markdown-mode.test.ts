import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const renderCalls = vi.hoisted(() => [] as Array<{ nonWorking?: 'hide' | 'show' }>);
const nowCalls = vi.hoisted(() => [] as Array<{ now?: string; extraArgs?: readonly string[] }>);
const flagCalls = vi.hoisted(
    () => [] as Array<Record<string, string | true | undefined> | undefined>,
);
const baseCalls = vi.hoisted(
    () => [] as Array<{ input: string; stdin?: string; cwd?: string; theme?: string }>,
);

vi.mock('../src/cli.js', () => ({
    ensureCli: vi.fn(async () => '0.0.0-test'),
    renderOnce: vi.fn(
        async (args: {
            input: string;
            output: string;
            format: 'svg' | 'png';
            stdin?: string;
            cwd?: string;
            theme?: Theme;
            nonWorking?: 'hide' | 'show';
            now?: string;
            extraArgs?: readonly string[];
            flags?: Record<string, string | true | undefined>;
        }) => {
            flagCalls.push(args.flags);
            renderCalls.push({ nonWorking: args.nonWorking });
            baseCalls.push({
                input: args.input,
                stdin: args.stdin,
                cwd: args.cwd,
                theme: args.theme,
            });
            nowCalls.push({ now: args.now, extraArgs: args.extraArgs });
            await fs.mkdir(path.dirname(args.output), { recursive: true });
            const source = args.stdin ?? (await fs.readFile(args.input, 'utf-8'));
            await fs.writeFile(
                args.output,
                `<!-- mock ${args.format}/${args.theme} -->\n${source}`,
                'utf-8',
            );
        },
    ),
}));

import type { Theme } from '../src/inputs.js';
import { runMarkdownMode } from '../src/markdown-mode.js';
import { buildOutputs } from '../src/outputs.js';

const MARKDOWN_FIXTURE = [
    '# Roadmap',
    '',
    '```nowline',
    'a -> b',
    '```',
    '',
    'Middle paragraph.',
    '',
    '```nowline',
    'c -> d',
    '```',
    '',
].join('\n');

describe('runMarkdownMode', () => {
    let workdir: string;
    let originalCwd: string;

    beforeEach(async () => {
        renderCalls.length = 0;
        baseCalls.length = 0;
        flagCalls.length = 0;
        originalCwd = process.cwd();
        workdir = await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-action-test-'));
        process.chdir(workdir);
        await fs.writeFile(path.join(workdir, 'roadmap.md'), MARKDOWN_FIXTURE, 'utf-8');
    });

    afterEach(async () => {
        process.chdir(originalCwd);
        await fs.rm(workdir, { recursive: true, force: true });
    });

    it('renders every block, edits the markdown, and lists changed paths', async () => {
        const result = await runMarkdownMode({
            mode: 'markdown',
            files: '**/*.md',
            outputDir: '.nowline/',
            format: 'svg',
            theme: 'light',
            extraArgs: [],
        });

        expect(result.rendered).toBe(2);
        expect(result.failed).toBe(0);

        const updated = await fs.readFile(path.join(workdir, 'roadmap.md'), 'utf-8');
        expect(updated).toContain('<!-- nowline:auto-rendered -->');
        expect(updated).toContain('<!-- nowline:auto-rendered-end -->');
        expect(updated).toContain('![Nowline roadmap](.nowline/nowline-');
        expect(updated).toContain('Middle paragraph.');

        const renderedFiles = result.changedFiles.filter((f) => f.startsWith('.nowline/'));
        expect(renderedFiles).toHaveLength(2);
        for (const f of renderedFiles) {
            expect(f).toMatch(/\.nowline\/nowline-[0-9a-f]{12}\.svg$/);
            const stat = await fs.stat(path.join(workdir, f));
            expect(stat.isFile()).toBe(true);
        }
        expect(result.changedFiles).toContain('roadmap.md');
    });

    it("mirrors a markdown file's directory under the output directory", async () => {
        await fs.mkdir(path.join(workdir, 'docs', 'guide'), { recursive: true });
        await fs.writeFile(
            path.join(workdir, 'docs', 'guide', 'plan.md'),
            MARKDOWN_FIXTURE,
            'utf-8',
        );

        const result = await runMarkdownMode({
            mode: 'markdown',
            files: '**/*.md',
            outputDir: '.nowline/',
            format: 'svg',
            theme: 'light',
            extraArgs: [],
        });

        expect(result).toMatchObject({ rendered: 4, failed: 0 });
        const images = result.changedFiles.filter((f) => f.endsWith('.svg')).sort();
        expect(images).toHaveLength(4);
        const nested = images.filter((f) => f.startsWith('.nowline/docs/guide/'));
        const root = images.filter((f) => /^\.nowline\/nowline-[0-9a-f]{12}\.svg$/.test(f));
        expect(nested).toHaveLength(2);
        expect(root).toHaveLength(2);
        // Same block text, same slug, but one image per directory.
        expect(nested.map((f) => path.posix.basename(f)).sort()).toEqual(
            root.map((f) => path.posix.basename(f)).sort(),
        );

        const plan = await fs.readFile(path.join(workdir, 'docs', 'guide', 'plan.md'), 'utf-8');
        expect(plan).toContain('![Nowline roadmap](../../.nowline/docs/guide/nowline-');
        const top = await fs.readFile(path.join(workdir, 'roadmap.md'), 'utf-8');
        expect(top).toContain('![Nowline roadmap](.nowline/nowline-');
    });

    it('fails the blocks of a markdown file outside the repository root', async () => {
        const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-action-outside-'));
        try {
            await fs.writeFile(path.join(outside, 'far.md'), MARKDOWN_FIXTURE, 'utf-8');
            const pattern = path.relative(workdir, path.join(outside, '*.md')).split(path.sep);

            const result = await runMarkdownMode({
                mode: 'markdown',
                files: pattern.join('/'),
                outputDir: '.nowline/',
                format: 'svg',
                theme: 'light',
                extraArgs: [],
            });

            expect(result).toMatchObject({ rendered: 0, failed: 2, changedFiles: [] });
            expect(await fs.readFile(path.join(outside, 'far.md'), 'utf-8')).toBe(MARKDOWN_FIXTURE);
        } finally {
            await fs.rm(outside, { recursive: true, force: true });
        }
    });

    // Symlinks need Developer Mode or admin on Windows runners.
    it.skipIf(process.platform === 'win32')(
        'fails a markdown symlink that points outside the repository root',
        async () => {
            const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-action-outside-'));
            try {
                await fs.writeFile(path.join(outside, 'far.md'), MARKDOWN_FIXTURE, 'utf-8');
                await fs.symlink(path.join(outside, 'far.md'), path.join(workdir, 'link.md'));

                const result = await runMarkdownMode({
                    mode: 'markdown',
                    files: 'link.md',
                    outputDir: '.nowline/',
                    format: 'svg',
                    theme: 'light',
                    extraArgs: [],
                });

                expect(result).toMatchObject({ rendered: 0, failed: 2, changedFiles: [] });
                expect(await fs.readFile(path.join(outside, 'far.md'), 'utf-8')).toBe(
                    MARKDOWN_FIXTURE,
                );
            } finally {
                await fs.rm(outside, { recursive: true, force: true });
            }
        },
    );

    it.skipIf(process.platform === 'win32')(
        'renders a file reached through a symlinked directory once, under its real directory',
        async () => {
            await fs.mkdir(path.join(workdir, 'docs', 'v2'), { recursive: true });
            await fs.rename(
                path.join(workdir, 'roadmap.md'),
                path.join(workdir, 'docs', 'v2', 'roadmap.md'),
            );
            await fs.symlink('v2', path.join(workdir, 'docs', 'latest'), 'dir');
            const inputs = {
                mode: 'markdown',
                files: '**/*.md',
                outputDir: '.nowline/',
                format: 'svg',
                theme: 'light',
                extraArgs: [],
            } as const;

            const first = await runMarkdownMode(inputs);

            expect(first).toMatchObject({ rendered: 2, failed: 0 });
            expect(first.changedFiles.sort()).toEqual(
                expect.arrayContaining(['docs/v2/roadmap.md']),
            );
            for (const f of first.changedFiles.filter((f) => f.endsWith('.svg'))) {
                expect(f).toMatch(/^\.nowline\/docs\/v2\/nowline-[0-9a-f]{12}\.svg$/);
            }
            const second = await runMarkdownMode(inputs);
            expect(second).toMatchObject({ rendered: 2, failed: 0, changedFiles: [] });
        },
    );

    it('is idempotent on a second run with no source changes', async () => {
        await runMarkdownMode({
            mode: 'markdown',
            files: '**/*.md',
            outputDir: '.nowline/',
            format: 'svg',
            theme: 'light',
            extraArgs: [],
        });
        const after1 = await fs.readFile(path.join(workdir, 'roadmap.md'), 'utf-8');

        const result2 = await runMarkdownMode({
            mode: 'markdown',
            files: '**/*.md',
            outputDir: '.nowline/',
            format: 'svg',
            theme: 'light',
            extraArgs: [],
        });
        const after2 = await fs.readFile(path.join(workdir, 'roadmap.md'), 'utf-8');

        expect(after2).toBe(after1);
        expect(result2.rendered).toBe(2);
        expect(result2.failed).toBe(0);
        expect(result2.changedFiles).toEqual([]);
        expect(buildOutputs(result2).changed).toBe('false');
    });

    it('lists only the image whose render changed', async () => {
        const inputs = {
            mode: 'markdown',
            files: '**/*.md',
            outputDir: '.nowline/',
            format: 'svg',
            theme: 'light',
        } as const;
        const first = await runMarkdownMode(inputs);
        const [stale] = first.changedFiles.filter((f) => f.startsWith('.nowline/'));
        await fs.writeFile(path.join(workdir, stale), 'stale', 'utf-8');

        const second = await runMarkdownMode(inputs);

        expect(second.changedFiles).toEqual([stale]);
        expect(buildOutputs(second).changed).toBe('true');
    });

    it('returns zero counts when the glob matches no files', async () => {
        await fs.rm(path.join(workdir, 'roadmap.md'));

        const result = await runMarkdownMode({
            mode: 'markdown',
            files: '**/*.md',
            outputDir: '.nowline/',
            format: 'svg',
            theme: 'light',
            extraArgs: [],
        });

        expect(result).toEqual({ rendered: 0, failed: 0, changedFiles: [] });
    });

    it('skips markdown files that contain no nowline blocks', async () => {
        await fs.writeFile(path.join(workdir, 'roadmap.md'), '# nothing here\n', 'utf-8');

        const result = await runMarkdownMode({
            mode: 'markdown',
            files: '**/*.md',
            outputDir: '.nowline/',
            format: 'svg',
            theme: 'light',
            extraArgs: [],
        });

        expect(result.rendered).toBe(0);
        expect(result.failed).toBe(0);
        expect(result.changedFiles).toEqual([]);
    });

    it('passes nonWorking through to every block render when set', async () => {
        await runMarkdownMode({
            mode: 'markdown',
            files: '**/*.md',
            outputDir: '.nowline/',
            format: 'svg',
            theme: 'light',
            extraArgs: [],
            nonWorking: 'show',
        });
        expect(renderCalls).toEqual([{ nonWorking: 'show' }, { nonWorking: 'show' }]);
    });

    it('renders every block with no-includes, keeping the other flag inputs', async () => {
        await runMarkdownMode({
            mode: 'markdown',
            files: '**/*.md',
            outputDir: '.nowline/',
            format: 'svg',
            extraArgs: [],
            flags: { width: '900', 'no-includes': undefined },
        });
        expect(flagCalls).toEqual([
            { width: '900', 'no-includes': true },
            { width: '900', 'no-includes': true },
        ]);
    });

    it('leaves nonWorking undefined for every block when the input is unset', async () => {
        await runMarkdownMode({
            mode: 'markdown',
            files: '**/*.md',
            outputDir: '.nowline/',
            format: 'svg',
            theme: 'light',
            extraArgs: [],
        });
        expect(renderCalls).toEqual([{ nonWorking: undefined }, { nonWorking: undefined }]);
    });

    it('passes now and extra args through to every block render', async () => {
        nowCalls.length = 0;
        await runMarkdownMode({
            mode: 'markdown',
            files: '**/*.md',
            outputDir: '.nowline/',
            format: 'svg',
            theme: 'light',
            now: '-',
            extraArgs: ['--width', '1200'],
        });
        expect(nowCalls).toEqual([
            { now: '-', extraArgs: ['--width', '1200'] },
            { now: '-', extraArgs: ['--width', '1200'] },
        ]);
    });

    it('renders each block from stdin with the markdown file directory as the working directory', async () => {
        const docs = path.join(workdir, 'docs', 'deep');
        await fs.mkdir(docs, { recursive: true });
        await fs.rename(path.join(workdir, 'roadmap.md'), path.join(docs, 'roadmap.md'));

        await runMarkdownMode({
            mode: 'markdown',
            files: '**/*.md',
            outputDir: '.nowline/',
            format: 'svg',
            extraArgs: [],
        });

        const realDocs = await fs.realpath(docs);
        expect(baseCalls).toEqual([
            { input: '-', stdin: 'a -> b', cwd: realDocs, theme: undefined },
            { input: '-', stdin: 'c -> d', cwd: realDocs, theme: undefined },
        ]);
        // Nothing is left in the markdown file's directory but the markdown.
        expect(await fs.readdir(docs)).toEqual(['roadmap.md']);
    });

    it('passes an explicit theme through to every block render', async () => {
        await runMarkdownMode({
            mode: 'markdown',
            files: '**/*.md',
            outputDir: '.nowline/',
            format: 'svg',
            theme: 'dark',
            extraArgs: [],
        });
        expect(baseCalls.map((c) => c.theme)).toEqual(['dark', 'dark']);
    });
});

describe('markdown mode: format', () => {
    afterEach(() => {
        delete process.env.INPUT_MODE;
        delete process.env.INPUT_FORMAT;
    });

    it('rejects pdf at input parsing, before the CLI is installed', async () => {
        const { ensureCli } = await import('../src/cli.js');
        const { parseInputs } = await import('../src/inputs.js');
        vi.mocked(ensureCli).mockClear();
        process.env.INPUT_MODE = 'markdown';
        process.env.INPUT_FORMAT = 'pdf';

        expect(() => parseInputs()).toThrow(
            'markdown mode embeds each block as an image, so format must be "svg" or "png" (got "pdf"). Render pdf from a .nowline file in file mode.',
        );
        expect(ensureCli).not.toHaveBeenCalled();
    });

    it('accepts png', async () => {
        const { parseInputs } = await import('../src/inputs.js');
        process.env.INPUT_MODE = 'markdown';
        process.env.INPUT_FORMAT = 'png';
        expect(parseInputs().format).toBe('png');
    });
});
