import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { buildRenderArgs } from '../src/cli.js';

// The Action adds `--non-working` only when the input is set, because a CLI
// older than the display option rejects an unknown flag. "Unset" is
// undefined, so a file's own `default roadmap non-working:` key still applies.

const BASE = {
    input: 'roadmap.nowline',
    output: 'roadmap.svg',
    format: 'svg',
    theme: 'light',
} as const;

describe('buildRenderArgs', () => {
    it('builds the legacy argument list when nonWorking is unset', () => {
        expect(buildRenderArgs(BASE)).toEqual([
            'roadmap.nowline',
            '-o',
            'roadmap.svg',
            '-f',
            'svg',
            '--theme=light',
        ]);
    });

    it('never mentions --theme when the theme is unset, so a config file theme applies', () => {
        const args = buildRenderArgs({ ...BASE, theme: undefined });
        expect(args).not.toContain('--theme');
        expect(args).toEqual(['roadmap.nowline', '-o', 'roadmap.svg', '-f', 'svg']);
    });

    it('passes --theme when the theme is given, so it overrides a config file theme', () => {
        expect(buildRenderArgs({ ...BASE, theme: 'dark' }).slice(-1)).toEqual(['--theme=dark']);
    });

    it('never mentions --non-working when it is unset', () => {
        expect(buildRenderArgs({ ...BASE, nonWorking: undefined })).not.toContain('--non-working');
    });

    it('appends --non-working show when set to show', () => {
        expect(buildRenderArgs({ ...BASE, nonWorking: 'show' })).toEqual([
            'roadmap.nowline',
            '-o',
            'roadmap.svg',
            '-f',
            'svg',
            '--theme=light',
            '--non-working=show',
        ]);
    });

    it('appends --non-working hide when set to hide, so it overrides a file key', () => {
        const args = buildRenderArgs({ ...BASE, nonWorking: 'hide' });
        expect(args.slice(-1)).toEqual(['--non-working=hide']);
    });

    it('never mentions --now when it is unset', () => {
        expect(buildRenderArgs(BASE)).not.toContain('--now');
    });

    it('passes --now verbatim, - included', () => {
        expect(buildRenderArgs({ ...BASE, now: '-' }).slice(-1)).toEqual(['--now=-']);
        expect(buildRenderArgs({ ...BASE, now: '2026-01-15' }).slice(-1)).toEqual([
            '--now=2026-01-15',
        ]);
    });

    it('passes a value that starts with - as part of its flag, one argument', () => {
        const args = buildRenderArgs({ ...BASE, flags: { timezone: '-05:00', from: '-' } });
        expect(args).toContain('--timezone=-05:00');
        expect(args).toContain('--from=-');
        expect(args).not.toContain('-05:00');
    });

    it('appends extra args after every flag the Action sets, so they win', () => {
        const args = buildRenderArgs({
            ...BASE,
            nonWorking: 'show',
            now: '-',
            extraArgs: ['-t', 'dark', '--width', '1200'],
        });
        expect(args.slice(6)).toEqual([
            '--non-working=show',
            '--now=-',
            '-t',
            'dark',
            '--width',
            '1200',
        ]);
    });
});

// The same three assertions against the built CLI, when it is present: the
// arguments the Action builds produce the layer exactly as the plan says.
const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.resolve(HERE, '..', '..', 'cli', 'dist', 'index.js');
const describeBuilt = existsSync(CLI) ? describe : describe.skip;

describeBuilt('buildRenderArgs against the built CLI', () => {
    const BODY = [
        'roadmap r "R" start:2026-01-05 scale:1w calendar:business',
        '',
        'swimlane a "A"',
        '  item w1 "W1" duration:1w',
        '  item w2 "W2" duration:1w',
        '',
    ].join('\n');
    const PLAIN = `nowline v1\n\n${BODY}`;
    const FILE_SHOW = `nowline v1\n\nconfig\n\ndefault roadmap non-working:show\n\n${BODY}`;
    const LAYER = 'data-layer="non-working"';

    async function render(source: string, nonWorking?: 'hide' | 'show'): Promise<string> {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-action-cli-'));
        try {
            const input = path.join(dir, 'roadmap.nowline');
            const output = path.join(dir, 'roadmap.svg');
            await fs.writeFile(input, source, 'utf-8');
            const args = buildRenderArgs({
                input,
                output,
                format: 'svg',
                theme: 'light',
                nonWorking,
            });
            const run = spawnSync(process.execPath, [CLI, ...args, '--now', '-'], {
                encoding: 'utf-8',
            });
            expect(run.status, run.stderr).toBe(0);
            return await fs.readFile(output, 'utf-8');
        } finally {
            await fs.rm(dir, { recursive: true, force: true });
        }
    }

    it('renders with timezone -05:00, a value the CLI reads as a flag when passed apart', async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-action-tz-'));
        try {
            const input = path.join(dir, 'roadmap.nowline');
            const output = path.join(dir, 'roadmap.svg');
            await fs.writeFile(input, PLAIN, 'utf-8');
            const args = buildRenderArgs({
                input,
                output,
                format: 'svg',
                flags: { timezone: '-05:00', now: '2026-01-12' },
            });
            const run = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf-8' });
            expect(run.status, run.stderr).toBe(0);
            await expect(fs.stat(output)).resolves.toBeTruthy();
        } finally {
            await fs.rm(dir, { recursive: true, force: true });
        }
    });

    it('show adds the non-working layer', async () => {
        expect(await render(PLAIN, 'show')).toContain(LAYER);
    });

    it('a file key show with the input unset has the layer', async () => {
        expect(await render(FILE_SHOW)).toContain(LAYER);
    });

    it('a file key show with hide has no layer', async () => {
        expect(await render(FILE_SHOW, 'hide')).not.toContain(LAYER);
    });
});
