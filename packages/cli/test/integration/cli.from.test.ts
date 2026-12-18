// `--from` through the built CLI (specs/render-from.md D2, D3, D7, D8): a drawn
// render starts at the date, a format that doesn't draw refuses an explicit
// flag and ignores the config key, `--start` stays the MS Project start date,
// and every error is a usage error (exit 2).

import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageRoot, runCliBuilt, withTempDir } from '../helpers.js';

const distEntry = path.join(packageRoot, 'dist', 'index.js');
const describeBuilt = existsSync(distEntry) ? describe : describe.skip;

// Two items in sequence from 2026-03-02 (a Monday), and a later one on its own
// anchor, so the axis runs to 2026-06-12 and a start bound can land inside it.
const SOURCE = [
    'nowline v1',
    '',
    'roadmap r "R" start:2026-03-02',
    '',
    'anchor later date:2026-06-01',
    '',
    'swimlane a "A"',
    '  item one duration:2w',
    '  item two duration:4w',
    '',
    'swimlane b "B"',
    '  item tail after:later duration:2w',
    '',
].join('\n');
// One early item and a milestone far after it: the axis is long, no item is on it.
const EARLY_ONLY = [
    'nowline v1',
    '',
    'roadmap r "R" start:2026-03-02',
    '',
    'milestone late "Late" date:2026-06-01',
    '',
    'swimlane a "A"',
    '  item one duration:2w',
    '',
].join('\n');
const NOW = ['--now', '2026-03-09'];

function isolatedEnv(dir: string): NodeJS.ProcessEnv {
    return {
        HOME: path.join(dir, 'home'),
        USERPROFILE: path.join(dir, 'home'),
        XDG_CONFIG_HOME: path.join(dir, 'home', '.config'),
        APPDATA: path.join(dir, 'home', '.config'),
    };
}

async function run(
    args: string[],
    options: { config?: string; source?: string } = {},
): Promise<{ exitCode: number; stderr: string; out?: Buffer; dir: string }> {
    return withTempDir(async (dir) => {
        await fs.writeFile(path.join(dir, 'r.nowline'), options.source ?? SOURCE);
        if (options.config !== undefined) {
            await fs.mkdir(path.join(dir, '.config'), { recursive: true });
            await fs.writeFile(path.join(dir, '.config', 'nowline.yaml'), options.config);
        }
        const r = await runCliBuilt(['r.nowline', ...NOW, ...args], {
            cwd: dir,
            env: isolatedEnv(dir),
        });
        const target = args.includes('-o') ? args[args.indexOf('-o') + 1] : undefined;
        const file = target ? path.join(dir, target) : undefined;
        return {
            exitCode: r.exitCode,
            stderr: r.stderr,
            out: file && existsSync(file) ? await fs.readFile(file) : undefined,
            dir,
        };
    });
}

const width = (svg: Buffer | undefined): number =>
    Number(/<svg[^>]* width="([\d.]+)"/.exec(String(svg))?.[1]);

describeBuilt('--from (requires `pnpm build`)', () => {
    it('narrows an svg, and leaves the roadmap alone with no flag', async () => {
        const full = await run(['-o', 'full.svg']);
        const cut = await run(['--from', '2026-03-16', '-o', 'cut.svg']);
        expect(full.exitCode, full.stderr).toBe(0);
        expect(cut.exitCode, cut.stderr).toBe(0);
        expect(cut.stderr).toBe('');
        expect(width(cut.out)).toBeLessThan(width(full.out));
        // The cut line is drawn at the axis start, on the left.
        expect(String(cut.out)).toContain('data-cut="left"');
        expect(String(full.out)).not.toContain('data-cut');
    });

    it.each(['2026-03-02', '2026-01-01'])(
        'is the same render as no --from for %s, on or before the natural start',
        async (from) => {
            const full = await run(['-o', 'full.svg']);
            const same = await run(['--from', from, '-o', 'same.svg']);
            expect(same.exitCode, same.stderr).toBe(0);
            expect(same.stderr).toBe('');
            expect((same.out as Buffer).equals(full.out as Buffer)).toBe(true);
        },
    );

    it('takes the config key, quoted or bare, and the flag wins', async () => {
        const full = await run(['-o', 'full.svg']);
        const quoted = await run(['-o', 'q.svg'], { config: 'from: "2026-03-16"\n' });
        const bare = await run(['-o', 'b.svg'], { config: 'from: 2026-03-16\n' });
        const flagged = await run(['--from', '2026-03-09', '-o', 'f.svg'], {
            config: 'from: 2026-03-23\n',
        });
        const direct = await run(['--from', '2026-03-16', '-o', 'd.svg']);
        expect((quoted.out as Buffer).equals(direct.out as Buffer)).toBe(true);
        expect((bare.out as Buffer).equals(direct.out as Buffer)).toBe(true);
        expect(width(flagged.out)).toBeGreaterThan(width(direct.out));
        expect(width(flagged.out)).toBeLessThan(width(full.out));
    });

    it('`--from -` clears the config key', async () => {
        const full = await run(['-o', 'full.svg']);
        const cleared = await run(['--from', '-', '-o', 'c.svg'], {
            config: 'from: 2026-03-16\n',
        });
        expect((cleared.out as Buffer).equals(full.out as Buffer)).toBe(true);
    });

    it('draws a window with --until, and one day when the two are equal', async () => {
        const full = await run(['-o', 'full.svg']);
        const left = await run(['--from', '2026-03-16', '-o', 'left.svg']);
        const window = await run(['--from', '2026-03-16', '--until', '2026-04-10', '-o', 'w.svg']);
        const day = await run(['--from', '2026-03-16', '--until', '2026-03-16', '-o', 'd.svg']);
        for (const r of [window, day]) expect(r.exitCode, r.stderr).toBe(0);
        expect(width(window.out)).toBeLessThan(width(left.out));
        expect(width(window.out)).toBeLessThan(width(full.out));
        expect(width(day.out)).toBeLessThan(width(window.out));
        expect(String(window.out)).toContain('data-cut="left"');
        expect(String(window.out)).toContain('data-cut="right"');
    });

    it.each(['png', 'pdf', 'pptx', 'html'])('cuts %s', async (format) => {
        const full = await run(['-f', format, '-o', `full.${format}`]);
        const cut = await run(['--from', '2026-03-16', '-f', format, '-o', `cut.${format}`]);
        expect(cut.exitCode, cut.stderr).toBe(0);
        expect((cut.out as Buffer).equals(full.out as Buffer)).toBe(false);
    });

    it.each(['xlsx', 'msproj', 'mermaid', 'json'])(
        'refuses an explicit flag with %s, exit 2, writing nothing',
        async (format) => {
            const r = await run(['--from', '2026-03-16', '-f', format, '-o', `out.${format}`]);
            expect(r.exitCode).toBe(2);
            expect(r.stderr).toContain(
                `nowline: --from applies to svg, png, pdf, pptx and html, not ${format}.`,
            );
            expect(r.out).toBeUndefined();
        },
    );

    it('reports the format error first for a malformed explicit flag with xlsx', async () => {
        const r = await run(['--from', 'soon', '-f', 'xlsx', '-o', 'out.xlsx']);
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toContain(
            'nowline: --from applies to svg, png, pdf, pptx and html, not xlsx.',
        );
    });

    it.each(['xlsx', 'msproj', 'mermaid', 'json'])(
        'ignores the config key for %s, and lets `--from -` through',
        async (format) => {
            const plain = await run(['-f', format, '-o', `plain.${format}`]);
            const keyed = await run(['-f', format, '-o', `keyed.${format}`], {
                config: 'from: 2026-03-16\n',
            });
            expect(keyed.exitCode, keyed.stderr).toBe(0);
            // json echoes the temp source path, which differs per run.
            if (format !== 'json') {
                expect((keyed.out as Buffer).equals(plain.out as Buffer)).toBe(true);
            }
            // Not even a bad one is read.
            const bad = await run(['-f', format, '-o', `bad.${format}`], {
                config: 'from: later\n',
            });
            expect(bad.exitCode, bad.stderr).toBe(0);
            const cleared = await run(['--from', '-', '-f', format, '-o', `c.${format}`]);
            expect(cleared.exitCode, cleared.stderr).toBe(0);
        },
    );

    it('rejects a malformed date with exit 2', async () => {
        for (const bad of ['soon', '2026-02-30']) {
            const r = await run(['--from', bad, '-o', 'x.svg']);
            expect(r.exitCode, bad).toBe(2);
            expect(r.stderr).toContain('nowline: --from must be YYYY-MM-DD, a real calendar date');
            expect(r.out).toBeUndefined();
        }
        const config = await run(['-o', 'x.svg'], { config: 'from: later\n' });
        expect(config.exitCode).toBe(2);
        expect(config.stderr).toContain(
            'nowline: config from must be YYYY-MM-DD, a real calendar date',
        );
    });

    it('rejects a date after the roadmap end with exit 2', async () => {
        const r = await run(['--from', '2026-07-01', '-o', 'x.svg']);
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toContain(
            "nowline: --from 2026-07-01 is after the roadmap's end, 2026-06-12",
        );
        expect(r.stderr).not.toContain('nowline: nowline:');
        expect(r.out).toBeUndefined();
    });

    it('names the config file for a date after the roadmap end that came from it', async () => {
        const r = await run(['-o', 'x.svg'], { config: 'from: 2026-07-01\n' });
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toContain(
            "nowline: config from 2026-07-01 is after the roadmap's end, 2026-06-12",
        );
        expect(r.stderr).not.toContain('--from');
        expect(r.out).toBeUndefined();
    });

    it('rejects a date after --until with exit 2, naming the config file for a value from it', async () => {
        const flags = await run(['--from', '2026-04-01', '--until', '2026-03-20', '-o', 'x.svg']);
        expect(flags.exitCode).toBe(2);
        expect(flags.stderr).toContain('nowline: --from 2026-04-01 is after --until 2026-03-20');
        expect(flags.out).toBeUndefined();
        const config = await run(['--until', '2026-03-20', '-o', 'x.svg'], {
            config: 'from: 2026-04-01\n',
        });
        expect(config.exitCode).toBe(2);
        expect(config.stderr).toContain(
            'nowline: config from 2026-04-01 is after --until 2026-03-20',
        );
        // A flag clears the config value that made the order wrong.
        const cleared = await run(['--from', '-', '--until', '2026-03-20', '-o', 'x.svg'], {
            config: 'from: 2026-04-01\n',
        });
        expect(cleared.exitCode, cleared.stderr).toBe(0);
    });

    it('does not read an out-of-order config pair for a format that does not draw', async () => {
        const r = await run(['-f', 'xlsx', '-o', 'x.xlsx'], {
            config: 'from: 2026-04-01\nuntil: 2026-03-20\n',
        });
        expect(r.exitCode, r.stderr).toBe(0);
    });

    it("says so, and still exits 0 under --strict, when the bound is after every item's end", async () => {
        const r = await run(['--from', '2026-05-01', '--strict', '-o', 'x.svg'], {
            source: EARLY_ONLY,
        });
        expect(r.exitCode, r.stderr).toBe(0);
        expect(r.stderr).toContain(
            "--from 2026-05-01 is after every item's end; only the axis and lanes are drawn.",
        );
        expect(r.out).toBeDefined();
    });

    it('says one thing, not two, when both bounds leave out every item', async () => {
        const r = await run(
            ['--from', '2026-05-01', '--until', '2026-05-20', '--strict', '-o', 'x.svg'],
            { source: EARLY_ONLY },
        );
        expect(r.exitCode, r.stderr).toBe(0);
        expect(r.stderr).toContain(
            '--from 2026-05-01 and --until 2026-05-20 leave out every item; only the axis and lanes are drawn.',
        );
        expect(r.stderr.match(/only the axis and lanes are drawn/g)).toHaveLength(1);
    });

    it('applies the bound on svg with --start, and --start stays the MS Project start date', async () => {
        const plain = await run(['--from', '2026-03-16', '-o', 'plain.svg']);
        const started = await run(['--from', '2026-03-16', '--start', '2026-03-23', '-o', 's.svg']);
        expect(started.exitCode, started.stderr).toBe(0);
        // `--start` is ignored with a drawn format, as it always was.
        expect((started.out as Buffer).equals(plain.out as Buffer)).toBe(true);
        expect(String(started.out)).toContain('data-cut="left"');
        // msproj takes `--start`, and refuses `--from`.
        const msproj = await run([
            '--from',
            '2026-03-16',
            '--start',
            '2026-03-23',
            '-f',
            'msproj',
            '-o',
            'x.xml',
        ]);
        expect(msproj.exitCode).toBe(2);
        expect(msproj.stderr).toContain(
            'nowline: --from applies to svg, png, pdf, pptx and html, not msproj.',
        );
        const onlyStart = await run(['--start', '2026-03-23', '-f', 'msproj', '-o', 'x.xml']);
        expect(onlyStart.exitCode, onlyStart.stderr).toBe(0);
    });

    it('words --from as the first day drawn, and --start as the MS Project start date, in --help', async () => {
        await withTempDir(async (dir) => {
            const r = await runCliBuilt(['--help'], { cwd: dir, env: isolatedEnv(dir) });
            expect(r.exitCode, r.stderr).toBe(0);
            expect(r.stdout).toMatch(/--from <date>\s+First day drawn/);
            expect(r.stdout).toMatch(/--start <date>\s+MS Project start date/);
        });
    });

    it('lists the key in --print-config, with its source', async () => {
        await withTempDir(async (dir) => {
            const env = isolatedEnv(dir);
            const defaults = await runCliBuilt(['--print-config'], { cwd: dir, env });
            expect(defaults.exitCode, defaults.stderr).toBe(0);
            expect(defaults.stdout).toContain('# from: "2027-07-01"');
            expect(defaults.stdout).toContain('the first day drawn');
            const flagged = await runCliBuilt(
                ['--print-config', 'effective', '--from', '2027-07-01'],
                { cwd: dir, env },
            );
            expect(flagged.exitCode, flagged.stderr).toBe(0);
            expect(flagged.stdout).toContain("from: '2027-07-01'  # flag --from");
            await fs.mkdir(path.join(dir, '.config'), { recursive: true });
            await fs.writeFile(path.join(dir, '.config', 'nowline.yaml'), 'from: 2027-07-01\n');
            const filed = await runCliBuilt(['--print-config', 'effective'], { cwd: dir, env });
            expect(filed.stdout).toContain("from: '2027-07-01'  # file");
            const cleared = await runCliBuilt(['--print-config', 'effective', '--from', '-'], {
                cwd: dir,
                env,
            });
            expect(cleared.stdout).toContain('# from is not set');
        });
    });
});

async function pickPort(): Promise<number> {
    return new Promise((resolve) => {
        const srv = http.createServer();
        srv.listen(0, () => {
            const addr = srv.address();
            const port = typeof addr === 'object' && addr ? addr.port : 0;
            srv.close(() => resolve(port));
        });
    });
}

async function fetchText(url: string): Promise<string> {
    return new Promise((resolve, reject) => {
        http.get(url, (res) => {
            let data = '';
            res.setEncoding('utf-8');
            res.on('data', (chunk: string) => {
                data += chunk;
            });
            res.on('end', () => resolve(data));
            res.on('error', reject);
        }).on('error', reject);
    });
}

async function served(dir: string, extra: string[]): Promise<{ svg: string; stderr: string }> {
    const source = path.join(dir, 'r.nowline');
    await fs.writeFile(source, SOURCE);
    const port = await pickPort();
    const child: ChildProcess = spawn(
        process.execPath,
        [distEntry, '--serve', source, ...NOW, '--port', String(port), ...extra],
        {
            cwd: dir,
            env: { ...process.env, ...isolatedEnv(dir), FORCE_COLOR: '0', NO_COLOR: '1' },
            stdio: ['ignore', 'pipe', 'pipe'],
        },
    );
    let stderr = '';
    child.stderr?.on('data', (d: Buffer) => {
        stderr += d.toString('utf-8');
    });
    try {
        const start = Date.now();
        for (;;) {
            try {
                const svg = await fetchText(`http://127.0.0.1:${port}/svg`);
                // The first build may still be running: an empty shell has no <svg width.
                if (/<svg[^>]* width="/.test(svg)) return { svg, stderr };
            } catch {
                // not listening yet
            }
            if (Date.now() - start > 8000) throw new Error(`serve never answered: ${stderr}`);
            await new Promise((r) => setTimeout(r, 100));
        }
    } finally {
        child.kill('SIGTERM');
        await new Promise((r) => setTimeout(r, 150));
        child.kill('SIGKILL');
    }
}

describeBuilt('--serve with --from (requires `pnpm build`)', () => {
    it('serves the cut svg', async () => {
        await withTempDir(async (dir) => {
            const full = await served(dir, []);
            const cut = await served(dir, ['--from', '2026-03-16']);
            const w = (svg: string) => Number(/<svg[^>]* width="([\d.]+)"/.exec(svg)?.[1]);
            expect(w(cut.svg)).toBeLessThan(w(full.svg));
            expect(cut.svg).toContain('data-cut="left"');
        });
    }, 30000);

    it('exits 2 on a bad date, or one after --until, at start-up', async () => {
        await withTempDir(async (dir) => {
            await fs.writeFile(path.join(dir, 'r.nowline'), SOURCE);
            const bad = await runCliBuilt(['--serve', 'r.nowline', '--from', 'soon'], {
                cwd: dir,
                env: isolatedEnv(dir),
            });
            expect(bad.exitCode).toBe(2);
            expect(bad.stderr).toContain(
                'nowline: --from must be YYYY-MM-DD, a real calendar date',
            );
            const order = await runCliBuilt(
                ['--serve', 'r.nowline', '--from', '2026-04-01', '--until', '2026-03-20'],
                { cwd: dir, env: isolatedEnv(dir) },
            );
            expect(order.exitCode).toBe(2);
            expect(order.stderr).toContain(
                'nowline: --from 2026-04-01 is after --until 2026-03-20',
            );
        });
    });
});
