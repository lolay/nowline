import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildRenderArgs } from '../src/cli.js';
import { FLAG_INPUTS } from '../src/flags.js';
import { checkPageInputs, type Format, readFlagInputs } from '../src/inputs.js';

// The flag table drives both the CLI arguments and the parity lint
// (specs/paged-export.md D4).

const BASE = { input: 'roadmap.nowline', output: 'roadmap.svg', format: 'svg' } as const;
const HEAD = ['roadmap.nowline', '-o', 'roadmap.svg', '-f', 'svg'];

describe('buildRenderArgs: flag inputs', () => {
    it('adds nothing for unset or empty inputs', () => {
        expect(buildRenderArgs({ ...BASE, flags: {} })).toEqual(HEAD);
        expect(buildRenderArgs({ ...BASE, flags: { width: '', 'font-sans': undefined } })).toEqual(
            HEAD,
        );
    });

    it('passes a value input as --<input> <value>', () => {
        expect(buildRenderArgs({ ...BASE, flags: { width: '1600' } })).toEqual([
            ...HEAD,
            '--width=1600',
        ]);
    });

    it('passes a switch that is on as a bare flag', () => {
        expect(buildRenderArgs({ ...BASE, flags: { 'no-links': true } })).toEqual([
            ...HEAD,
            '--no-links',
        ]);
    });

    it('appends flags in table order, before the extra args', () => {
        const args = buildRenderArgs({
            ...BASE,
            theme: 'dark',
            now: '-',
            flags: { 'font-mono': '/fonts/m.ttf', headless: true, width: '900' },
            extraArgs: ['--verbose'],
        });
        expect(args).toEqual([
            ...HEAD,
            '--theme=dark',
            '--now=-',
            '--width=900',
            '--headless',
            '--font-mono=/fonts/m.ttf',
            '--verbose',
        ]);
    });

    it('wires every table input to the flag of the same name', () => {
        const flags = Object.fromEntries(
            FLAG_INPUTS.map(({ input, kind }) => [input, kind === 'switch' ? true : 'v']),
        );
        const args = buildRenderArgs({ ...BASE, flags });
        for (const { input, kind } of FLAG_INPUTS) {
            if (input === 'theme' || input === 'non-working' || input === 'now') continue;
            expect(args).toContain(kind === 'switch' ? `--${input}` : `--${input}=v`);
        }
    });
});

describe('buildRenderArgs: from', () => {
    it('passes --from <date> only when set, before --until', () => {
        expect(buildRenderArgs({ ...BASE, flags: { from: '2027-07-01' } })).toEqual([
            ...HEAD,
            '--from=2027-07-01',
        ]);
        expect(buildRenderArgs({ ...BASE, flags: { from: '-' } })).toEqual([...HEAD, '--from=-']);
        expect(buildRenderArgs({ ...BASE, flags: { from: '' } })).toEqual(HEAD);
        expect(
            buildRenderArgs({ ...BASE, flags: { until: '2027-12-31', from: '2027-07-01' } }),
        ).toEqual([...HEAD, '--from=2027-07-01', '--until=2027-12-31']);
    });

    it('checkPageInputs refuses it with a format that does not draw, naming the ones that do', () => {
        for (const format of ['svg', 'png', 'pdf', 'pptx', 'html'] as const) {
            expect(() => checkPageInputs(format, { from: '2026-02-01' })).not.toThrow();
        }
        for (const format of ['xlsx', 'msproj', 'mermaid', 'json', 'nowline'] as const) {
            expect(() => checkPageInputs(format, { from: '2026-02-01' })).toThrow(
                `from applies to svg, png, pdf, pptx and html, not ${format}.`,
            );
        }
        expect(() => checkPageInputs('xlsx', { from: '-' })).not.toThrow();
    });

    it('leaves `start` (the MS Project start date) to msproj: it never makes from an error', () => {
        expect(() => checkPageInputs('msproj', { start: '2027-07-01' })).not.toThrow();
        expect(() =>
            checkPageInputs('svg', { start: '2027-07-01', from: '2027-07-01' }),
        ).not.toThrow();
    });
});

describe('buildRenderArgs: split', () => {
    it('passes --split <dates> only when set, after --until', () => {
        expect(buildRenderArgs({ ...BASE, flags: { split: '2027-05-01,2027-09-01' } })).toEqual([
            ...HEAD,
            '--split=2027-05-01,2027-09-01',
        ]);
        expect(buildRenderArgs({ ...BASE, flags: { split: '-' } })).toEqual([...HEAD, '--split=-']);
        expect(buildRenderArgs({ ...BASE, flags: { split: '' } })).toEqual(HEAD);
        expect(
            buildRenderArgs({ ...BASE, flags: { split: '2027-05-01', until: '2027-12-31' } }),
        ).toEqual([...HEAD, '--until=2027-12-31', '--split=2027-05-01']);
    });

    it('checkPageInputs refuses it with a format that holds no pages, naming the ones that do', () => {
        for (const format of ['pdf', 'pptx'] as const) {
            expect(() => checkPageInputs(format, { split: '2027-05-01' })).not.toThrow();
        }
        for (const format of ['svg', 'png', 'html', 'xlsx', 'msproj', 'mermaid', 'json'] as const) {
            expect(() => checkPageInputs(format, { split: '2027-05-01' })).toThrow(
                `split applies to pdf and pptx, not ${format}.`,
            );
        }
        expect(() => checkPageInputs('svg', { split: '-' })).not.toThrow();
        expect(() => checkPageInputs('svg', { split: '' })).not.toThrow();
    });
});

describe('buildRenderArgs: page-break', () => {
    it('passes --page-break <ids> only when set, after --split', () => {
        expect(buildRenderArgs({ ...BASE, flags: { 'page-break': 'docs,support' } })).toEqual([
            ...HEAD,
            '--page-break=docs,support',
        ]);
        expect(buildRenderArgs({ ...BASE, flags: { 'page-break': '-' } })).toEqual([
            ...HEAD,
            '--page-break=-',
        ]);
        expect(buildRenderArgs({ ...BASE, flags: { 'page-break': '' } })).toEqual(HEAD);
        expect(
            buildRenderArgs({ ...BASE, flags: { 'page-break': 'docs', split: '2027-05-01' } }),
        ).toEqual([...HEAD, '--split=2027-05-01', '--page-break=docs']);
    });

    it('checkPageInputs refuses it with a format that holds no pages, naming the ones that do', () => {
        for (const format of ['pdf', 'pptx'] as const) {
            expect(() => checkPageInputs(format, { 'page-break': 'docs' })).not.toThrow();
        }
        for (const format of ['svg', 'png', 'html', 'xlsx', 'msproj', 'mermaid', 'json'] as const) {
            expect(() => checkPageInputs(format, { 'page-break': 'docs' })).toThrow(
                `page-break applies to pdf and pptx, not ${format}.`,
            );
        }
        expect(() => checkPageInputs('svg', { 'page-break': '-' })).not.toThrow();
        expect(() => checkPageInputs('svg', { 'page-break': '' })).not.toThrow();
    });

    it('checkPageInputs refuses a pdf with pages 1, and leaves an empty pages to the CLI', () => {
        expect(() => checkPageInputs('pdf', { 'page-break': 'docs', pages: '1' })).toThrow(
            'page-break needs pages auto for pdf.',
        );
        expect(() => checkPageInputs('pdf', { 'page-break': 'docs', pages: 'auto' })).not.toThrow();
        expect(() => checkPageInputs('pdf', { 'page-break': 'docs' })).not.toThrow();
        expect(() => checkPageInputs('pdf', { 'page-break': '-', pages: '1' })).not.toThrow();
        expect(() => checkPageInputs('pptx', { 'page-break': 'docs' })).not.toThrow();
    });
});

describe('buildRenderArgs: until', () => {
    it('passes --until <date> only when set', () => {
        expect(buildRenderArgs({ ...BASE, flags: { until: '2027-06-30' } })).toEqual([
            ...HEAD,
            '--until=2027-06-30',
        ]);
        expect(buildRenderArgs({ ...BASE, flags: { until: '-' } })).toEqual([...HEAD, '--until=-']);
        expect(buildRenderArgs({ ...BASE, flags: { until: '' } })).toEqual(HEAD);
        expect(buildRenderArgs({ ...BASE, flags: {} })).toEqual(HEAD);
    });

    it('checkPageInputs refuses it with a format that does not draw, naming the ones that do', () => {
        for (const format of ['svg', 'png', 'pdf', 'pptx', 'html'] as const) {
            expect(() => checkPageInputs(format, { until: '2026-02-01' })).not.toThrow();
        }
        for (const format of ['xlsx', 'msproj', 'mermaid', 'json', 'nowline'] as const) {
            expect(() => checkPageInputs(format, { until: '2026-02-01' })).toThrow(
                `until applies to svg, png, pdf, pptx and html, not ${format}.`,
            );
        }
        expect(() => checkPageInputs('xlsx', { until: '-' })).not.toThrow();
        expect(() => checkPageInputs('xlsx', {})).not.toThrow();
    });
});

describe('buildRenderArgs: page and start inputs', () => {
    const PAGE = {
        'page-size': 'a4',
        orientation: 'landscape',
        margin: '36',
        pages: 'auto',
        'min-text-size': '7',
        start: '2026-01-05',
    };

    it('passes the five inputs after the existing flags, in table order', () => {
        const args = buildRenderArgs({
            ...BASE,
            format: 'pdf',
            flags: { ...PAGE, width: '900', headless: true },
        });
        expect(args).toEqual([
            'roadmap.nowline',
            '-o',
            'roadmap.svg',
            '-f',
            'pdf',
            '--width=900',
            '--headless',
            '--page-size=a4',
            '--orientation=landscape',
            '--margin=36',
            '--pages=auto',
            '--min-text-size=7',
            '--start=2026-01-05',
        ]);
    });

    it('passes none of them when empty, so the config file block applies', () => {
        const args = buildRenderArgs({
            ...BASE,
            format: 'pdf',
            flags: {
                'page-size': '',
                orientation: undefined,
                margin: '',
                pages: '',
                'min-text-size': '',
                start: '',
            },
        });
        expect(args).toEqual(['roadmap.nowline', '-o', 'roadmap.svg', '-f', 'pdf']);
    });
});

// The action's page checks against the CLI's own exit-2 cases, run through
// `nowline --dry-run`. `start` is the CLI's to check, so it is not compared.
const CLI = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    '..',
    'cli',
    'dist',
    'index.js',
);
const describeBuilt = existsSync(CLI) ? describe : describe.skip;

describeBuilt('page inputs against the CLI', () => {
    let dir: string;
    beforeEach(async () => {
        dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-page-parity-'));
        await fs.writeFile(
            path.join(dir, 'r.nowline'),
            'nowline v1\n\nroadmap r "R" start:2026-01-05 scale:1w\n\nswimlane a "A"\n  item one "One" duration:2w\n',
        );
    });
    afterEach(async () => {
        await fs.rm(dir, { recursive: true, force: true });
    });

    const FLAG_NAMES = [
        'page-size',
        'orientation',
        'margin',
        'pages',
        'min-text-size',
        'from',
        'until',
        'split',
        'page-break',
        'background',
    ];
    const CASES: [Format, Record<string, string>][] = [
        ['svg', {}],
        ['svg', { 'page-size': 'letter' }],
        ['png', { orientation: 'landscape' }],
        ['xlsx', { margin: '36' }],
        ['html', { pages: 'auto' }],
        ['pdf', {}],
        ['pdf', { 'page-size': 'a4', orientation: 'landscape', margin: '36', pages: 'auto' }],
        ['pdf', { 'page-size': 'huge' }],
        ['pdf', { orientation: 'sideways' }],
        ['pdf', { margin: 'wide' }],
        ['pdf', { margin: '1in 2in' }],
        ['pdf', { pages: '1' }],
        ['pdf', { pages: '2' }],
        ['pptx', {}],
        ['pptx', { 'page-size': '16:9', margin: 'blank' }],
        ['pptx', { 'page-size': 'letter' }],
        ['pptx', { margin: 'wide' }],
        ['pptx', { orientation: 'landscape' }],
        ['pptx', { pages: 'auto' }],
        ['svg', { 'min-text-size': '8' }],
        ['xlsx', { 'min-text-size': '8' }],
        ['pdf', { pages: 'auto', 'min-text-size': '7' }],
        ['pdf', { pages: '1', 'min-text-size': '7' }],
        ['pdf', { pages: 'auto', 'min-text-size': '30' }],
        ['pdf', { pages: 'auto', 'min-text-size': 'big' }],
        ['pptx', { 'min-text-size': '10' }],
        ['pptx', { 'min-text-size': '0' }],
        ['svg', { until: '2026-02-01' }],
        ['pdf', { until: '2026-02-01' }],
        ['pptx', { until: '2026-02-01' }],
        ['html', { until: '2026-02-01' }],
        ['xlsx', { until: '2026-02-01' }],
        ['msproj', { until: '2026-02-01' }],
        ['mermaid', { until: '2026-02-01' }],
        ['json', { until: '2026-02-01' }],
        ['xlsx', { until: '-' }],
        ['svg', { from: '2026-02-01' }],
        ['pdf', { from: '2026-02-01' }],
        ['pptx', { from: '2026-02-01' }],
        ['html', { from: '2026-02-01' }],
        ['xlsx', { from: '2026-02-01' }],
        ['msproj', { from: '2026-02-01' }],
        ['mermaid', { from: '2026-02-01' }],
        ['json', { from: '2026-02-01' }],
        ['xlsx', { from: '-' }],
        ['pdf', { split: '2026-01-12' }],
        ['pdf', { split: '2026-01-12,2026-01-14' }],
        ['pptx', { split: '2026-01-12' }],
        ['svg', { split: '2026-01-12' }],
        ['png', { split: '2026-01-12' }],
        ['html', { split: '2026-01-12' }],
        ['xlsx', { split: '2026-01-12' }],
        ['msproj', { split: '2026-01-12' }],
        ['json', { split: '2026-01-12' }],
        ['svg', { split: '-' }],
        ['pdf', { 'page-break': 'a', pages: 'auto' }],
        ['pdf', { 'page-break': 'a', pages: '1' }],
        ['pptx', { 'page-break': 'a' }],
        ['svg', { 'page-break': 'a' }],
        ['png', { 'page-break': 'a' }],
        ['html', { 'page-break': 'a' }],
        ['xlsx', { 'page-break': 'a' }],
        ['msproj', { 'page-break': 'a' }],
        ['json', { 'page-break': 'a' }],
        ['svg', { 'page-break': '-' }],
        ['svg', { background: 'none' }],
        ['png', { background: 'none' }],
        ['pptx', { background: 'none' }],
        ['pdf', { background: 'none' }],
        ['html', { background: 'none' }],
        ['xlsx', { background: 'none' }],
        ['json', { background: 'none' }],
        ['pdf', { background: 'theme' }],
        ['xlsx', { background: 'theme' }],
    ];

    it.each(CASES)('agrees with the CLI on %s %j', (format, flags) => {
        const argv = [path.join(dir, 'r.nowline'), '--dry-run', '-f', format];
        for (const name of FLAG_NAMES) if (flags[name]) argv.push(`--${name}`, flags[name]);
        const cliRejects = spawnSync(process.execPath, [CLI, ...argv], { cwd: dir }).status === 2;
        let actionRejects = false;
        try {
            checkPageInputs(format, flags);
        } catch {
            actionRejects = true;
        }
        expect(actionRejects).toBe(cliRejects);
    });
});

describe('readFlagInputs', () => {
    const KEYS = FLAG_INPUTS.map(({ input }) => `INPUT_${input.toUpperCase()}`);
    const ROOT = path.resolve('/repo');
    const set = (values: Record<string, string>) => {
        for (const [key, value] of Object.entries(values)) {
            process.env[`INPUT_${key.toUpperCase()}`] = value;
        }
    };

    beforeEach(() => {
        for (const key of KEYS) delete process.env[key];
    });
    afterEach(() => {
        for (const key of KEYS) delete process.env[key];
    });

    it('returns nothing when no flag input is set', () => {
        expect(readFlagInputs(ROOT)).toEqual({});
    });

    it('reads switches as true, false as unset, and rejects anything else', () => {
        set({ strict: 'true', headless: 'TRUE', 'no-links': 'false' });
        expect(readFlagInputs(ROOT)).toEqual({ strict: true, headless: true });
        set({ strict: 'yes' });
        expect(() => readFlagInputs(ROOT)).toThrow('strict must be "true" or "false" (got "yes")');
    });

    it('resolves path inputs against the repo root, not the markdown directory', () => {
        set({
            config: 'ci/nowline.yaml',
            'asset-root': 'docs/assets',
            'include-root': '/abs/includes',
        });
        expect(readFlagInputs(ROOT)).toEqual({
            config: path.join(ROOT, 'ci', 'nowline.yaml'),
            'asset-root': path.join(ROOT, 'docs', 'assets'),
            'include-root': path.resolve('/abs/includes'),
        });
    });

    it('resolves a font path but passes an alias as written', () => {
        set({ 'font-sans': 'fonts/Inter.ttf', 'font-mono': 'dejavu' });
        expect(readFlagInputs(ROOT)).toEqual({
            'font-sans': path.join(ROOT, 'fonts', 'Inter.ttf'),
            'font-mono': 'dejavu',
        });
    });

    it('leaves values to the CLI to check', () => {
        set({ width: 'wide', locale: 'fr-CA' });
        expect(readFlagInputs(ROOT)).toEqual({ width: 'wide', locale: 'fr-CA' });
    });

    it('skips theme, non-working and now, which have their own readers', () => {
        set({ theme: 'dark', 'non-working': 'show', now: '-' });
        expect(readFlagInputs(ROOT)).toEqual({});
    });
});

// The lint itself, run on copies of its three inputs with one defect each.
describe('check-flag-parity.mjs', () => {
    const HERE = path.dirname(fileURLToPath(import.meta.url));
    const SCRIPT = path.resolve(HERE, '..', 'scripts', 'check-flag-parity.mjs');
    const SOURCES = {
        argv: path.resolve(HERE, '..', '..', 'cli', 'src', 'cli', 'argv-options.ts'),
        formats: path.resolve(HERE, '..', '..', 'cli', 'src', 'cli', 'formats.ts'),
        flags: path.resolve(HERE, '..', 'src', 'flags.ts'),
        action: path.resolve(HERE, '..', 'action.yml'),
    };
    let dir: string;

    beforeEach(async () => {
        dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-parity-'));
    });
    afterEach(async () => {
        await fs.rm(dir, { recursive: true, force: true });
    });

    async function run(edit: Partial<Record<keyof typeof SOURCES, (text: string) => string>>) {
        const args: string[] = [];
        for (const [key, source] of Object.entries(SOURCES) as [keyof typeof SOURCES, string][]) {
            const text = await fs.readFile(source, 'utf-8');
            const copy = path.join(dir, path.basename(source));
            await fs.writeFile(copy, edit[key] ? edit[key](text) : text, 'utf-8');
            args.push(`--${key}`, copy);
        }
        return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf-8' });
    }

    it('passes on the repo as it is', async () => {
        const result = await run({});
        expect(result.status, result.stderr).toBe(0);
    });

    it('fails when the CLI gains a flag with no input or exception', async () => {
        const result = await run({
            argv: (text) =>
                text.replace(
                    "locale: { type: 'string' },",
                    "locale: { type: 'string' },\n    'brand-new': { type: 'string' },",
                ),
        });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('--brand-new has no action input');
    });

    it('fails on an exception for a flag the CLI no longer has', async () => {
        const result = await run({
            argv: (text) => text.replace("    verbose: { type: 'boolean', short: 'v' },\n", ''),
        });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('exception --verbose is stale: the CLI has no such flag.');
    });

    it('fails on an exception for a flag that now has an input', async () => {
        const result = await run({
            flags: (text) =>
                text.replace(
                    "    { input: 'width', kind: 'value' },",
                    "    { input: 'width', kind: 'value' },\n    { input: 'quiet', kind: 'switch' },",
                ),
            action: (text) =>
                text.replace(
                    '    args:\n',
                    "    quiet:\n        description: 'x'\n        required: false\n    args:\n",
                ),
        });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('exception --quiet is stale: it has an input.');
    });

    it('fails on an action.yml input nothing wires', async () => {
        const result = await run({
            action: (text) =>
                text.replace(
                    '    args:\n',
                    "    shiny:\n        description: 'x'\n        required: false\n    args:\n",
                ),
        });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('action.yml input "shiny" isn\'t in src/flags.ts');
    });

    it('fails when the CLI gains a format the action has not placed', async () => {
        const result = await run({
            formats: (text) =>
                text.replace("    'nowline',\n];", "    'nowline',\n    'brand-new',\n];"),
        });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('format "brand-new" is neither rendered nor excepted');
    });

    it('fails when the action lists a format the CLI does not write', async () => {
        const result = await run({
            flags: (text) => text.replace("    'xlsx',\n", ''),
            formats: (text) => text.replace("    'xlsx',\n", ''),
        });
        expect(result.status, result.stderr).toBe(0);
        const stale = await run({
            formats: (text) => text.replace("    'xlsx',\n", ''),
        });
        expect(stale.status).toBe(1);
        expect(stale.stderr).toContain(
            'FILE_MODE_FORMATS lists "xlsx", which the CLI doesn\'t write.',
        );
    });

    it('fails when a format is dropped from file mode without an exception', async () => {
        const result = await run({ flags: (text) => text.replace("    'xlsx',\n", '') });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('format "xlsx" is neither rendered nor excepted');
    });

    it('accepts a format exception with a reason, and rejects one without', async () => {
        const dropped = (reason: string) => (text: string) =>
            text
                .replace("    'xlsx',\n", '')
                .replace(
                    'FORMAT_EXCEPTIONS: Readonly<Record<string, string>> = {}',
                    `FORMAT_EXCEPTIONS: Readonly<Record<string, string>> = { xlsx: '${reason}' }`,
                );
        expect((await run({ flags: dropped('no spreadsheet') })).status).toBe(0);
        const blank = await run({ flags: dropped('') });
        expect(blank.status).toBe(1);
        expect(blank.stderr).toContain('format exception "xlsx" needs a one-line reason.');
    });

    it('fails when a markdown format is not a file-mode format', async () => {
        const result = await run({
            flags: (text) =>
                text.replace(
                    "MARKDOWN_FORMATS: readonly string[] = ['svg', 'png']",
                    "MARKDOWN_FORMATS: readonly string[] = ['svg', 'gif']",
                ),
        });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(
            'MARKDOWN_FORMATS lists "gif", which file mode doesn\'t render.',
        );
    });

    it('fails on a table input action.yml lacks', async () => {
        const result = await run({
            action: (text) => text.replace(/ {4}width:\n(?: {8}.*\n)+/, ''),
        });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(
            'src/flags.ts lists "width", but action.yml has no such input.',
        );
    });
});
