// `--until` through the built CLI (specs/render-cutoff.md D2, D5, D6): a drawn
// render stops at the date, a format that doesn't draw refuses an explicit
// flag and ignores the config key, and every error is a usage error (exit 2).

import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageRoot, runCliBuilt, withTempDir } from '../helpers.js';

const distEntry = path.join(packageRoot, 'dist', 'index.js');
const describeBuilt = existsSync(distEntry) ? describe : describe.skip;

// Two items in sequence from 2026-03-02 (a Monday), and a later one on its own
// anchor, so a cutoff can land before every item and after the start.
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
const LATE_ONLY = [
    'nowline v1',
    '',
    'roadmap r "R" start:2026-03-02',
    '',
    'anchor later date:2026-06-01',
    '',
    'swimlane a "A"',
    '  item tail after:later duration:2w',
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

describeBuilt('--until (requires `pnpm build`)', () => {
    it('narrows an svg, and leaves the roadmap alone with no flag', async () => {
        const full = await run(['-o', 'full.svg']);
        const cut = await run(['--until', '2026-03-20', '-o', 'cut.svg']);
        expect(full.exitCode, full.stderr).toBe(0);
        expect(cut.exitCode, cut.stderr).toBe(0);
        expect(cut.stderr).toBe('');
        expect(width(cut.out)).toBeLessThan(width(full.out));
    });

    it('is the same render as `--until` on a date past the end', async () => {
        const full = await run(['-o', 'full.svg']);
        const far = await run(['--until', '2030-01-01', '-o', 'far.svg']);
        expect((far.out as Buffer).equals(full.out as Buffer)).toBe(true);
    });

    it('takes the config key, quoted or bare, and the flag wins', async () => {
        const full = await run(['-o', 'full.svg']);
        const quoted = await run(['-o', 'q.svg'], { config: 'until: "2026-03-20"\n' });
        const bare = await run(['-o', 'b.svg'], { config: 'until: 2026-03-20\n' });
        const flagged = await run(['--until', '2026-04-20', '-o', 'f.svg'], {
            config: 'until: 2026-03-20\n',
        });
        const direct = await run(['--until', '2026-03-20', '-o', 'd.svg']);
        expect((quoted.out as Buffer).equals(direct.out as Buffer)).toBe(true);
        expect((bare.out as Buffer).equals(direct.out as Buffer)).toBe(true);
        expect(width(flagged.out)).toBeGreaterThan(width(direct.out));
        expect(width(flagged.out)).toBeLessThan(width(full.out));
    });

    it('`--until -` clears the config key', async () => {
        const full = await run(['-o', 'full.svg']);
        const cleared = await run(['--until', '-', '-o', 'c.svg'], {
            config: 'until: 2026-03-20\n',
        });
        expect((cleared.out as Buffer).equals(full.out as Buffer)).toBe(true);
    });

    it.each(['png', 'pdf', 'pptx', 'html'])('cuts %s', async (format) => {
        const full = await run(['-f', format, '-o', `full.${format}`]);
        const cut = await run(['--until', '2026-03-20', '-f', format, '-o', `cut.${format}`]);
        expect(cut.exitCode, cut.stderr).toBe(0);
        expect((cut.out as Buffer).equals(full.out as Buffer)).toBe(false);
    });

    it.each(['xlsx', 'msproj', 'mermaid', 'json'])(
        'refuses an explicit flag with %s, exit 2, writing nothing',
        async (format) => {
            const r = await run(['--until', '2026-03-20', '-f', format, '-o', `out.${format}`]);
            expect(r.exitCode).toBe(2);
            expect(r.stderr).toContain(
                `nowline: --until applies to svg, png, pdf, pptx and html, not ${format}.`,
            );
            expect(r.out).toBeUndefined();
        },
    );

    it.each(['xlsx', 'msproj', 'mermaid', 'json'])(
        'ignores the config key for %s',
        async (format) => {
            const plain = await run(['-f', format, '-o', `plain.${format}`]);
            const keyed = await run(['-f', format, '-o', `keyed.${format}`], {
                config: 'until: 2026-03-20\n',
            });
            expect(keyed.exitCode, keyed.stderr).toBe(0);
            // json echoes the temp source path, which differs per run.
            if (format !== 'json') {
                expect((keyed.out as Buffer).equals(plain.out as Buffer)).toBe(true);
            }
            // Not even a bad one is read.
            const bad = await run(['-f', format, '-o', `bad.${format}`], {
                config: 'until: later\n',
            });
            expect(bad.exitCode, bad.stderr).toBe(0);
        },
    );

    it('rejects a malformed date with exit 2', async () => {
        for (const bad of ['soon', '2026-02-30']) {
            const r = await run(['--until', bad, '-o', 'x.svg']);
            expect(r.exitCode, bad).toBe(2);
            expect(r.stderr).toContain('nowline: --until must be YYYY-MM-DD, a real calendar date');
            expect(r.out).toBeUndefined();
        }
    });

    it('rejects a date before the roadmap start with exit 2', async () => {
        const r = await run(['--until', '2026-01-01', '-o', 'x.svg']);
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toContain(
            "nowline: --until 2026-01-01 is before the roadmap's start, 2026-03-02",
        );
        expect(r.stderr).not.toContain('nowline: nowline:');
        expect(r.out).toBeUndefined();
    });

    it('names the config file for a date before the roadmap start that came from it', async () => {
        const r = await run(['-o', 'x.svg'], { config: 'until: 2026-01-01\n' });
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toContain(
            "nowline: config until 2026-01-01 is before the roadmap's start, 2026-03-02",
        );
        expect(r.stderr).not.toContain('--until');
        expect(r.out).toBeUndefined();
        // A flag over the config value is named as the flag.
        const flag = await run(['--until', '2025-12-01', '-o', 'x.svg'], {
            config: 'until: 2026-01-01\n',
        });
        expect(flag.stderr).toContain(
            "nowline: --until 2025-12-01 is before the roadmap's start, 2026-03-02",
        );
    });

    it('says so, and still exits 0 under --strict, when the cutoff is before every item', async () => {
        const r = await run(['--until', '2026-03-10', '--strict', '-o', 'x.svg'], {
            source: LATE_ONLY,
        });
        expect(r.exitCode, r.stderr).toBe(0);
        expect(r.stderr).toContain(
            "--until 2026-03-10 is before every item's start; only the axis and lanes are drawn.",
        );
        expect(r.out).toBeDefined();
    });

    it('lists the key in --print-config, with its source', async () => {
        await withTempDir(async (dir) => {
            const env = isolatedEnv(dir);
            const defaults = await runCliBuilt(['--print-config'], { cwd: dir, env });
            expect(defaults.exitCode, defaults.stderr).toBe(0);
            expect(defaults.stdout).toContain('# until: "2027-06-30"');
            const flagged = await runCliBuilt(
                ['--print-config', 'effective', '--until', '2027-06-30'],
                { cwd: dir, env },
            );
            expect(flagged.exitCode, flagged.stderr).toBe(0);
            expect(flagged.stdout).toContain("until: '2027-06-30'  # flag --until");
            await fs.mkdir(path.join(dir, '.config'), { recursive: true });
            await fs.writeFile(path.join(dir, '.config', 'nowline.yaml'), 'until: 2027-06-30\n');
            const filed = await runCliBuilt(['--print-config', 'effective'], { cwd: dir, env });
            expect(filed.stdout).toContain("until: '2027-06-30'  # file");
            const cleared = await runCliBuilt(['--print-config', 'effective', '--until', '-'], {
                cwd: dir,
                env,
            });
            expect(cleared.stdout).toContain('# until is not set');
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

describeBuilt('--serve with --until (requires `pnpm build`)', () => {
    it('serves the cut svg', async () => {
        await withTempDir(async (dir) => {
            const full = await served(dir, []);
            const cut = await served(dir, ['--until', '2026-03-20']);
            const w = (svg: string) => Number(/<svg[^>]* width="([\d.]+)"/.exec(svg)?.[1]);
            expect(w(cut.svg)).toBeLessThan(w(full.svg));
        });
    }, 30000);

    it('exits 2 on a bad date at start-up', async () => {
        await withTempDir(async (dir) => {
            await fs.writeFile(path.join(dir, 'r.nowline'), SOURCE);
            const r = await runCliBuilt(['--serve', 'r.nowline', '--until', 'soon'], {
                cwd: dir,
                env: isolatedEnv(dir),
            });
            expect(r.exitCode).toBe(2);
            expect(r.stderr).toContain('nowline: --until must be YYYY-MM-DD, a real calendar date');
        });
    });
});
