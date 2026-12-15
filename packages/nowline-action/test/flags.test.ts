import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildRenderArgs } from '../src/cli.js';
import { FLAG_INPUTS } from '../src/flags.js';
import { readFlagInputs } from '../src/inputs.js';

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
            '--width',
            '1600',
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
            '--theme',
            'dark',
            '--now',
            '-',
            '--width',
            '900',
            '--headless',
            '--font-mono',
            '/fonts/m.ttf',
            '--verbose',
        ]);
    });

    it('wires every table input to the flag of the same name', () => {
        const flags = Object.fromEntries(
            FLAG_INPUTS.map(({ input, kind }) => [input, kind === 'switch' ? true : 'v']),
        );
        const args = buildRenderArgs({ ...BASE, flags });
        for (const { input } of FLAG_INPUTS) {
            if (input === 'theme' || input === 'non-working' || input === 'now') continue;
            expect(args).toContain(`--${input}`);
        }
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
            argv: (text) => text.replace("    start: { type: 'string' },\n", ''),
        });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('exception --start is stale: the CLI has no such flag.');
    });

    it('fails on an exception for a flag that now has an input', async () => {
        const result = await run({
            flags: (text) =>
                text.replace(
                    "    { input: 'width', kind: 'value' },",
                    "    { input: 'width', kind: 'value' },\n    { input: 'margin', kind: 'value' },",
                ),
            action: (text) =>
                text.replace(
                    '    args:\n',
                    "    margin:\n        description: 'x'\n        required: false\n    args:\n",
                ),
        });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('exception --margin is stale: it has an input.');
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
