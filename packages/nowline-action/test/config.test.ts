import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Config discovery (specs/paged-export.md D2, D4): the action looks for a
// config file once, at the repo root, and passes it as --config to every
// render, so markdown-mode renders (run from each markdown file's directory)
// still read the repo's file. The CLI is mocked; each render's working
// directory and the real argument list are captured.

const renders = vi.hoisted(() => [] as Array<{ cwd?: string; argv: string[] }>);

vi.mock('../src/cli.js', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../src/cli.js')>();
    return {
        ...actual,
        ensureCli: vi.fn(async () => '0.0.0-test'),
        renderOnce: vi.fn(async (args: import('../src/cli.js').RenderArgs) => {
            renders.push({ cwd: args.cwd, argv: actual.buildRenderArgs(args) });
            await fs.mkdir(path.dirname(args.output), { recursive: true });
            await fs.writeFile(args.output, `<svg>${args.stdin ?? args.input}</svg>`, 'utf-8');
        }),
    };
});

import { resolveConfigInput } from '../src/config.js';
import { runFileMode } from '../src/file-mode.js';
import { parseInputs } from '../src/inputs.js';
import { runMarkdownMode } from '../src/markdown-mode.js';

const BLOCK = ['# Doc', '', '```nowline', 'nowline v1', '', 'roadmap r "R"', '```', ''].join('\n');

const INPUT_KEYS = ['INPUT_MODE', 'INPUT_INPUT', 'INPUT_OUTPUT', 'INPUT_CONFIG', 'INPUT_NOW'];

/** The value of `--config=<path>`, or undefined when the render got none. */
function configArg(argv: readonly string[]): string | undefined {
    const arg = argv.find((a) => a.startsWith('--config='));
    return arg?.slice('--config='.length);
}

describe('config discovery', () => {
    let repo: string;
    let docs: string;
    let originalCwd: string;
    let originalXdg: string | undefined;

    beforeEach(async () => {
        renders.length = 0;
        originalCwd = process.cwd();
        originalXdg = process.env.XDG_CONFIG_HOME;
        repo = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-action-cfg-')));
        docs = path.join(repo, 'docs', 'guide');
        await fs.mkdir(docs, { recursive: true });
        await fs.writeFile(path.join(docs, 'roadmap.md'), BLOCK, 'utf-8');
        process.chdir(repo);
        for (const key of INPUT_KEYS) delete process.env[key];
        process.env.INPUT_NOW = '-';
    });

    afterEach(async () => {
        process.chdir(originalCwd);
        for (const key of INPUT_KEYS) delete process.env[key];
        if (originalXdg === undefined) delete process.env.XDG_CONFIG_HOME;
        else process.env.XDG_CONFIG_HOME = originalXdg;
        await fs.rm(repo, { recursive: true, force: true });
    });

    async function writeFile(rel: string, contents = 'theme: dark\n'): Promise<string> {
        const abs = path.join(repo, rel);
        await fs.mkdir(path.dirname(abs), { recursive: true });
        await fs.writeFile(abs, contents, 'utf-8');
        return abs;
    }

    async function runMarkdown() {
        process.env.INPUT_MODE = 'markdown';
        const inputs = await resolveConfigInput(parseInputs(), repo);
        return runMarkdownMode(inputs);
    }

    it('passes a repo-root .config/nowline.yaml to markdown renders in a subdirectory', async () => {
        const config = await writeFile('.config/nowline.yaml');

        const result = await runMarkdown();

        expect(result).toMatchObject({ rendered: 1, failed: 0 });
        expect(renders).toHaveLength(1);
        expect(renders[0].cwd).toBe(docs);
        expect(configArg(renders[0].argv)).toBe(config);
    });

    it('prefers .config/nowline/config.yaml at the repo root', async () => {
        const config = await writeFile('.config/nowline/config.yaml');
        await writeFile('.config/nowline.yaml');

        await runMarkdown();

        expect(configArg(renders[0].argv)).toBe(config);
    });

    it('passes the found file in file mode too', async () => {
        const config = await writeFile('.config/nowline.yaml');
        await writeFile('roadmap.nowline', 'nowline v1\n');
        process.env.INPUT_MODE = 'file';
        process.env.INPUT_INPUT = 'roadmap.nowline';
        process.env.INPUT_OUTPUT = 'roadmap.svg';

        const result = await runFileMode(await resolveConfigInput(parseInputs(), repo));

        expect(result.failed).toBe(0);
        expect(configArg(renders[0].argv)).toBe(config);
    });

    it('lets the config input win over a repo-root file', async () => {
        await writeFile('.config/nowline.yaml');
        const explicit = await writeFile('ci/nowline.yaml');
        process.env.INPUT_CONFIG = 'ci/nowline.yaml';

        await runMarkdown();

        expect(configArg(renders[0].argv)).toBe(explicit);
    });

    it('fails the run when the config input names a missing file', async () => {
        process.env.INPUT_MODE = 'markdown';
        process.env.INPUT_CONFIG = 'ci/missing.yaml';

        await expect(resolveConfigInput(parseInputs(), repo)).rejects.toThrow(
            `config: ${path.join(repo, 'ci', 'missing.yaml')} does not exist`,
        );
    });

    it('passes nothing when the repo root has no config file', async () => {
        // Only the repo root is searched: a file beside the markdown, or in
        // the user directory, is left to each render's own lookup.
        await writeFile('docs/guide/.config/nowline.yaml');
        const xdg = path.join(repo, 'xdg');
        await writeFile('xdg/nowline.yaml');
        process.env.XDG_CONFIG_HOME = xdg;

        const result = await runMarkdown();

        expect(result.failed).toBe(0);
        expect(renders).toHaveLength(1);
        expect(renders[0].argv.some((a) => a.startsWith('--config'))).toBe(false);
    });

    it('fails on a .yml config name at the repo root, as the CLI would', async () => {
        await writeFile('.config/nowline.yml');
        process.env.INPUT_MODE = 'markdown';

        await expect(resolveConfigInput(parseInputs(), repo)).rejects.toThrow(
            /only \.yaml is read/,
        );
    });
});
