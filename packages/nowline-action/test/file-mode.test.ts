import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RenderArgs } from '../src/cli.js';

const calls = vi.hoisted(() => [] as RenderArgs[]);
const RENDERED_AT = vi.hoisted(() => new Date('2021-06-15T12:00:00Z'));

vi.mock('../src/cli.js', () => ({
    ensureCli: vi.fn(async () => '0.0.0-test'),
    renderOnce: vi.fn(async (args: RenderArgs) => {
        calls.push(args);
        await fs.writeFile(args.output, `<!-- mock ${args.format}/${args.theme} -->\n`, 'utf-8');
        await fs.utimes(args.output, RENDERED_AT, RENDERED_AT);
    }),
}));

import { runFileMode } from '../src/file-mode.js';
import type { ActionInputs } from '../src/inputs.js';
import { buildOutputs } from '../src/outputs.js';

const BASE: ActionInputs = {
    mode: 'file',
    input: 'roadmap.nowline',
    output: 'roadmap.svg',
    files: '**/*.md',
    outputDir: '.nowline/',
    format: 'svg',
    theme: 'light',
    extraArgs: [],
};

let workdir: string;
let originalCwd: string;

beforeEach(async () => {
    calls.length = 0;
    originalCwd = process.cwd();
    workdir = await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-action-file-test-'));
    process.chdir(workdir);
});

afterEach(async () => {
    process.chdir(originalCwd);
    await fs.rm(workdir, { recursive: true, force: true });
});

describe('runFileMode: non-working', () => {
    it('passes nonWorking through to the CLI call when set', async () => {
        await runFileMode({ ...BASE, nonWorking: 'show' });
        expect(calls).toHaveLength(1);
        expect(calls[0].nonWorking).toBe('show');
    });

    it('leaves nonWorking undefined when the input is unset', async () => {
        await runFileMode(BASE);
        expect(calls).toHaveLength(1);
        expect(calls[0].nonWorking).toBeUndefined();
    });
});

describe('runFileMode: theme', () => {
    it('passes an unset theme through, so the CLI applies the config file theme', async () => {
        await runFileMode({ ...BASE, theme: undefined });
        expect(calls).toHaveLength(1);
        expect(calls[0].theme).toBeUndefined();
    });

    it('passes an explicit theme through', async () => {
        await runFileMode({ ...BASE, theme: 'dark' });
        expect(calls[0].theme).toBe('dark');
    });
});

describe('runFileMode: changed-files', () => {
    it('lists the output when it did not exist before', async () => {
        const result = await runFileMode(BASE);

        expect(result).toEqual({ rendered: 1, failed: 0, changedFiles: ['roadmap.svg'] });
        expect(buildOutputs(result).changed).toBe('true');
        expect(await fs.readFile('roadmap.svg', 'utf-8')).toBe('<!-- mock svg/light -->\n');
    });

    it('lists nothing on a second identical render', async () => {
        await runFileMode(BASE);
        const result = await runFileMode(BASE);

        expect(result).toEqual({ rendered: 1, failed: 0, changedFiles: [] });
        expect(buildOutputs(result)['changed-files']).toBe('');
        expect(buildOutputs(result).changed).toBe('false');
    });

    it('does not rewrite an unchanged output', async () => {
        await runFileMode(BASE);
        const past = new Date('2020-01-01T00:00:00Z');
        await fs.utimes('roadmap.svg', past, past);

        await runFileMode(BASE);

        expect((await fs.stat('roadmap.svg')).mtime.getTime()).toBe(past.getTime());
    });

    it('overwrites and lists an output whose bytes differ', async () => {
        await fs.writeFile('roadmap.svg', 'stale', 'utf-8');

        const result = await runFileMode(BASE);

        expect(result.changedFiles).toEqual(['roadmap.svg']);
        expect(await fs.readFile('roadmap.svg', 'utf-8')).toBe('<!-- mock svg/light -->\n');
    });

    it("gives a replaced output the rendered file's timestamps", async () => {
        await fs.writeFile('roadmap.svg', 'stale', 'utf-8');

        await runFileMode(BASE);

        expect((await fs.stat('roadmap.svg')).mtime.getTime()).toBe(RENDERED_AT.getTime());
    });

    it('leaves the existing output untouched when the render fails', async () => {
        const { renderOnce } = await import('../src/cli.js');
        vi.mocked(renderOnce).mockRejectedValueOnce(new Error('boom'));
        await fs.writeFile('roadmap.svg', 'previous', 'utf-8');

        const result = await runFileMode(BASE);

        expect(result).toEqual({ rendered: 0, failed: 1, changedFiles: [] });
        expect(await fs.readFile('roadmap.svg', 'utf-8')).toBe('previous');
    });
});

describe('runFileMode: formats', () => {
    it('renders a pdf through the CLI and lists it in changed-files', async () => {
        const result = await runFileMode({ ...BASE, output: 'docs-roadmap.pdf', format: 'pdf' });

        expect(calls).toHaveLength(1);
        expect(calls[0].format).toBe('pdf');
        expect(result).toEqual({ rendered: 1, failed: 0, changedFiles: ['docs-roadmap.pdf'] });
        expect(buildOutputs(result)['changed-files']).toBe('docs-roadmap.pdf');
    });

    it('passes the format and page flags to the CLI call', async () => {
        await runFileMode({
            ...BASE,
            output: 'r.pdf',
            format: 'pdf',
            flags: { 'page-size': 'letter', pages: 'auto' },
        });
        expect(calls[0].format).toBe('pdf');
        expect(calls[0].flags).toEqual({ 'page-size': 'letter', pages: 'auto' });
    });
});

describe('runFileMode: the output is never the input', () => {
    const SOURCE = '# a comment the printer would drop\nnowline v1\n';

    beforeEach(async () => {
        await fs.writeFile('roadmap.nowline', SOURCE, 'utf-8');
    });

    async function expectRefused(output: string, format: ActionInputs['format'] = 'nowline') {
        const { ensureCli } = await import('../src/cli.js');
        vi.mocked(ensureCli).mockClear();
        await expect(runFileMode({ ...BASE, output, format })).rejects.toThrow(
            "output resolves to the input file roadmap.nowline; the action won't overwrite its own source. Choose another output path.",
        );
        expect(calls).toHaveLength(0);
        expect(ensureCli).not.toHaveBeenCalled();
        expect(await fs.readFile('roadmap.nowline', 'utf-8')).toBe(SOURCE);
    }

    it('refuses an output equal to the input, whatever the format', async () => {
        await expectRefused('roadmap.nowline', 'nowline');
        await expectRefused('roadmap.nowline', 'svg');
        await expectRefused('./roadmap.nowline', 'json');
    });

    it('refuses a symlink to the input', async () => {
        await fs.symlink('roadmap.nowline', 'link.nowline');
        await expectRefused('link.nowline');
    });

    it('refuses a hard link to the input', async () => {
        await fs.link('roadmap.nowline', 'hard.nowline');
        await expectRefused('hard.nowline');
    });

    it('renders a json input to a new .nowline output', async () => {
        await fs.writeFile('roadmap.json', '{}', 'utf-8');
        const result = await runFileMode({
            ...BASE,
            input: 'roadmap.json',
            output: 'converted.nowline',
            format: 'nowline',
        });
        expect(result).toEqual({ rendered: 1, failed: 0, changedFiles: ['converted.nowline'] });
        expect(calls[0].format).toBe('nowline');
        expect(await fs.readFile('roadmap.nowline', 'utf-8')).toBe(SOURCE);
    });

    it('lets an output that does not exist yet through', async () => {
        const result = await runFileMode({ ...BASE, output: 'other.svg' });
        expect(result.failed).toBe(0);
    });
});

describe('runFileMode: now and args', () => {
    it('passes now and extra args through to the CLI call', async () => {
        await runFileMode({ ...BASE, now: '-', extraArgs: ['--width', '1200'] });
        expect(calls).toHaveLength(1);
        expect(calls[0].now).toBe('-');
        expect(calls[0].extraArgs).toEqual(['--width', '1200']);
        expect(calls[0].input).toBe('roadmap.nowline');
        // The render goes to a temp file under the same name, then is copied in.
        expect(path.basename(calls[0].output)).toBe('roadmap.svg');
    });

    it('leaves now undefined when the input is unset', async () => {
        await runFileMode(BASE);
        expect(calls[0].now).toBeUndefined();
    });
});
