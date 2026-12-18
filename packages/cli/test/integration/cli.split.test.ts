// `--split` through the built CLI (specs/render-from.md D12): a pdf or pptx is
// cut into pieces in one file, each date the first day of a new piece; the
// config key is read for those two formats only, a format that holds no pages
// refuses an explicit flag, and every error is a usage error (exit 2).

import { existsSync, promises as fs } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageRoot, runCliBuilt, withTempDir } from '../helpers.js';

const distEntry = path.join(packageRoot, 'dist', 'index.js');
const describeBuilt = existsSync(distEntry) ? describe : describe.skip;

// Four items in sequence from 2027-03-01: the axis runs to about 2028-02.
const SOURCE = [
    'nowline v1',
    '',
    'roadmap r "R" start:2027-03-01',
    '',
    'swimlane a "A"',
    '  item one duration:2m',
    '  item two duration:3m',
    '  item three duration:3m',
    '  item four duration:3m',
    '',
].join('\n');
// One early item and a milestone far after it: a piece after the item has none.
const EARLY_ONLY = [
    'nowline v1',
    '',
    'roadmap r "R" start:2027-03-01',
    '',
    'milestone late "Late" date:2027-09-01',
    '',
    'swimlane a "A"',
    '  item one duration:2w',
    '',
].join('\n');
const NOW = ['--now', '2027-03-02'];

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
): Promise<{ exitCode: number; stderr: string; out?: Buffer }> {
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
        };
    });
}

/** The page objects of a PDF: `/Type /Page`, not the `/Type /Pages` tree. */
function pdfPageCount(bytes: Buffer | undefined): number {
    return String(bytes?.toString('latin1')).match(/\/Type\s*\/Page(?![A-Za-z])/g)?.length ?? 0;
}

/** The slide parts of a pptx, read from the zip's entry names. */
function slideCount(bytes: Buffer | undefined): number {
    const names = String(bytes?.toString('latin1')).matchAll(/ppt\/slides\/slide(\d+)\.xml/g);
    return new Set([...names].map((match) => match[1])).size;
}

const THREE = '2027-05-01,2027-09-01';

describeBuilt('--split (requires `pnpm build`)', () => {
    it('writes one page per piece into one pdf, and one page without --split', async () => {
        const whole = await run(['-f', 'pdf', '-o', 'whole.pdf']);
        const two = await run(['--split', '2027-08-01', '-f', 'pdf', '-o', 'two.pdf']);
        const three = await run(['--split', THREE, '-f', 'pdf', '-o', 'three.pdf']);
        for (const r of [whole, two, three]) expect(r.exitCode, r.stderr).toBe(0);
        expect(pdfPageCount(whole.out)).toBe(1);
        expect(pdfPageCount(two.out)).toBe(2);
        expect(pdfPageCount(three.out)).toBe(3);
        expect(two.stderr).toBe('');
    });

    it('writes one slide per piece into one pptx', async () => {
        const r = await run(['--split', '2027-08-01', '-f', 'pptx', '-o', 'two.pptx']);
        expect(r.exitCode, r.stderr).toBe(0);
        expect(slideCount(r.out)).toBe(2);
    });

    it('prints one split notice for the whole export, counting every slide (m1.s1)', async () => {
        // Fourteen lanes are too tall for one slide at 8 pt, so each piece splits too.
        const lanes = Array.from(
            { length: 14 },
            (_, i) =>
                `swimlane l${i} "Lane ${i}"\n  item a${i} duration:2m\n  item b${i} duration:3m\n`,
        );
        const source = ['nowline v1', '', 'roadmap r "R" start:2027-03-01', '', ...lanes].join(
            '\n',
        );
        const r = await run(['--split', '2027-05-15', '-f', 'pptx', '-o', 'tall.pptx'], { source });
        expect(r.exitCode, r.stderr).toBe(0);
        const lines = r.stderr.split('\n').filter((line) => line.startsWith('pptx: split into'));
        expect(lines).toHaveLength(1);
        const count = /^pptx: split into (\d+) slides to keep labels at 8 pt$/.exec(lines[0]);
        expect(count, lines[0]).not.toBeNull();
        expect(Number(count?.[1])).toBe(slideCount(r.out));
        expect(slideCount(r.out)).toBeGreaterThan(2);
    });

    it('has --from and --until bound the whole set', async () => {
        const r = await run([
            '--from',
            '2027-04-01',
            '--until',
            '2027-10-31',
            '--split',
            THREE,
            '-f',
            'pdf',
            '-o',
            'b.pdf',
        ]);
        expect(r.exitCode, r.stderr).toBe(0);
        expect(pdfPageCount(r.out)).toBe(3);
    });

    it('takes the config key as a list, as one comma-separated string, or as a bare date', async () => {
        const list = await run(['-f', 'pdf', '-o', 'a.pdf'], {
            config: 'split:\n  - 2027-05-01\n  - "2027-09-01"\n',
        });
        const text = await run(['-f', 'pdf', '-o', 'b.pdf'], {
            config: `split: "${THREE}"\n`,
        });
        const one = await run(['-f', 'pdf', '-o', 'c.pdf'], { config: 'split: 2027-08-01\n' });
        for (const r of [list, text, one]) expect(r.exitCode, r.stderr).toBe(0);
        expect(pdfPageCount(list.out)).toBe(3);
        expect(pdfPageCount(text.out)).toBe(3);
        expect(pdfPageCount(one.out)).toBe(2);
    });

    it('lets the flag win over the config key, and `-` clear it', async () => {
        const config = { config: `split: "${THREE}"\n` };
        const flagged = await run(['--split', '2027-08-01', '-f', 'pdf', '-o', 'f.pdf'], config);
        const cleared = await run(['--split', '-', '-f', 'pdf', '-o', 'c.pdf'], config);
        expect(pdfPageCount(flagged.out)).toBe(2);
        expect(cleared.exitCode, cleared.stderr).toBe(0);
        expect(pdfPageCount(cleared.out)).toBe(1);
    });

    it('does not read the config key for a format that holds no pages, bad or not', async () => {
        for (const split of [`"${THREE}"`, '"later"', '["2027-09-01", "2027-05-01"]']) {
            const r = await run(['-f', 'svg', '-o', 'r.svg'], { config: `split: ${split}\n` });
            expect(r.exitCode, r.stderr).toBe(0);
            expect(String(r.out)).toContain('<svg');
        }
    });

    it('lets `--split -` through with a format that holds no pages', async () => {
        const r = await run(['--split', '-', '-f', 'svg', '-o', 'r.svg']);
        expect(r.exitCode, r.stderr).toBe(0);
    });

    it.each(['svg', 'png', 'html', 'xlsx', 'msproj', 'mermaid', 'json'])(
        'refuses an explicit --split with %s, naming the formats that hold pages',
        async (format) => {
            const r = await run(['--split', '2027-05-01', '-f', format, '-o', `r.${format}`]);
            expect(r.exitCode).toBe(2);
            expect(r.stderr).toContain(`nowline: --split applies to pdf and pptx, not ${format}.`);
            expect(r.out).toBeUndefined();
        },
    );

    it('rejects a malformed date with exit 2', async () => {
        for (const bad of [
            'soon',
            '2027-02-30',
            '2027-5-1',
            '2027-05-01,',
            '2027-05-01;2027-09-01',
        ]) {
            const r = await run(['--split', bad, '-f', 'pdf', '-o', 'r.pdf']);
            expect(r.exitCode, bad).toBe(2);
            expect(r.stderr, bad).toContain(
                'nowline: --split must be dates YYYY-MM-DD, comma-separated',
            );
        }
        const config = await run(['-f', 'pdf', '-o', 'r.pdf'], { config: 'split: later\n' });
        expect(config.exitCode).toBe(2);
        expect(config.stderr).toContain(
            'nowline: config split must be dates YYYY-MM-DD, comma-separated',
        );
    });

    it('rejects dates out of order, or repeated, naming the one that does not follow', async () => {
        const out = await run(['--split', '2027-09-01,2027-05-01', '-f', 'pdf', '-o', 'r.pdf']);
        expect(out.exitCode).toBe(2);
        expect(out.stderr).toContain(
            'nowline: --split dates must be ascending with no repeats; 2027-05-01 follows 2027-09-01',
        );
        const repeat = await run(['--split', '2027-05-01,2027-05-01', '-f', 'pdf', '-o', 'r.pdf']);
        expect(repeat.exitCode).toBe(2);
        expect(repeat.stderr).toContain(
            'nowline: --split dates must be ascending with no repeats; 2027-05-01 follows 2027-05-01',
        );
        const config = await run(['-f', 'pdf', '-o', 'r.pdf'], {
            config: 'split: [2027-09-01, 2027-05-01]\n',
        });
        expect(config.exitCode).toBe(2);
        expect(config.stderr).toContain(
            'nowline: config split dates must be ascending with no repeats; 2027-05-01 follows 2027-09-01',
        );
    });

    it('rejects a --from that is not before the first date, naming the config file for a value from it', async () => {
        const flag = await run([
            '--from',
            '2027-05-01',
            '--split',
            THREE,
            '-f',
            'pdf',
            '-o',
            'r.pdf',
        ]);
        expect(flag.exitCode).toBe(2);
        expect(flag.stderr).toContain(
            'nowline: --from 2027-05-01 must be before the first --split date, 2027-05-01',
        );
        const config = await run(['--split', THREE, '-f', 'pdf', '-o', 'r.pdf'], {
            config: 'from: 2027-06-01\n',
        });
        expect(config.exitCode).toBe(2);
        expect(config.stderr).toContain(
            'nowline: config from 2027-06-01 must be before the first --split date, 2027-05-01',
        );
        const split = await run(['--from', '2027-05-01', '-f', 'pdf', '-o', 'r.pdf'], {
            config: `split: "${THREE}"\n`,
        });
        expect(split.stderr).toContain(
            'nowline: --from 2027-05-01 must be before the first config split date, 2027-05-01',
        );
    });

    it('rejects an --until before the last date, and accepts one on it', async () => {
        const before = await run([
            '--until',
            '2027-08-31',
            '--split',
            THREE,
            '-f',
            'pdf',
            '-o',
            'r.pdf',
        ]);
        expect(before.exitCode).toBe(2);
        expect(before.stderr).toContain(
            'nowline: --until 2027-08-31 must be on or after the last --split date, 2027-09-01',
        );
        const config = await run(['--split', THREE, '-f', 'pdf', '-o', 'r.pdf'], {
            config: 'until: 2027-08-31\n',
        });
        expect(config.exitCode).toBe(2);
        expect(config.stderr).toContain(
            'nowline: config until 2027-08-31 must be on or after the last --split date, 2027-09-01',
        );
        const on = await run([
            '--until',
            '2027-09-01',
            '--split',
            THREE,
            '-f',
            'pdf',
            '-o',
            'r.pdf',
        ]);
        expect(on.exitCode, on.stderr).toBe(0);
        expect(pdfPageCount(on.out)).toBe(3);
    });

    it.each(['pdf', 'pptx'])(
        'refuses a content page size with %s, by flag or by config',
        async (format) => {
            const flag = await run([
                '--split',
                THREE,
                '--page-size',
                'content',
                '-f',
                format,
                '-o',
                `r.${format}`,
            ]);
            expect(flag.exitCode).toBe(2);
            expect(flag.stderr).toContain(
                'nowline: --split needs a fixed page size, not --page-size content.',
            );
            const config = await run(['--split', THREE, '-f', format, '-o', `r.${format}`], {
                config: `${format}:\n  page-size: content\n`,
            });
            expect(config.exitCode).toBe(2);
            expect(config.stderr).toContain(
                `nowline: --split needs a fixed page size, not config ${format}.page-size content.`,
            );
            // Both from the config file: each is named as it was set.
            const both = await run(['-f', format, '-o', `r.${format}`], {
                config: `split: "${THREE}"\n${format}:\n  page-size: content\n`,
            });
            expect(both.exitCode).toBe(2);
            expect(both.stderr).toContain(
                `nowline: config split needs a fixed page size, not config ${format}.page-size content.`,
            );
            // A config split with a flag page size names the split's source only.
            const split = await run(['--page-size', 'content', '-f', format, '-o', `r.${format}`], {
                config: `split: "${THREE}"\n`,
            });
            expect(split.exitCode).toBe(2);
            expect(split.stderr).toContain(
                'nowline: config split needs a fixed page size, not --page-size content.',
            );
            // Without a split, a content page is as it always was.
            const alone = await run(['--page-size', 'content', '-f', format, '-o', `r.${format}`]);
            expect(alone.exitCode, alone.stderr).toBe(0);
        },
    );

    it("rejects a date outside the roadmap, in the kernel's words, with exit 2", async () => {
        const after = await run(['--split', '2029-05-01', '-f', 'pdf', '-o', 'r.pdf']);
        expect(after.exitCode).toBe(2);
        expect(after.stderr).toMatch(
            /nowline: --split 2029-05-01 is after the roadmap's end, \d{4}-\d{2}-\d{2}/,
        );
        const before = await run(['--split', '2020-05-01', '-f', 'pdf', '-o', 'r.pdf']);
        expect(before.exitCode).toBe(2);
        expect(before.stderr).toContain(
            "nowline: --split 2020-05-01 is on or before the roadmap's start, 2027-03-01",
        );
        expect(after.out).toBeUndefined();
    });

    it('names the config file for a date outside the roadmap that came from it', async () => {
        const after = await run(['-f', 'pdf', '-o', 'r.pdf'], { config: 'split: 2029-05-01\n' });
        expect(after.exitCode).toBe(2);
        expect(after.stderr).toMatch(
            /nowline: config split 2029-05-01 is after the roadmap's end, \d{4}-\d{2}-\d{2}/,
        );
        const before = await run(['-f', 'pdf', '-o', 'r.pdf'], { config: 'split: 2020-05-01\n' });
        expect(before.exitCode).toBe(2);
        expect(before.stderr).toContain(
            "nowline: config split 2020-05-01 is on or before the roadmap's start, 2027-03-01",
        );
    });

    it('says so, and still exits 0, for a piece that holds no items', async () => {
        const r = await run(['--split', '2027-05-01', '-f', 'pdf', '-o', 'r.pdf'], {
            source: EARLY_ONLY,
        });
        expect(r.exitCode, r.stderr).toBe(0);
        expect(r.stderr).toContain('--split piece 2027-05-01 to 2027-09-');
        expect(r.stderr).toContain('has no items; only the axis and lanes are drawn.');
        expect(pdfPageCount(r.out)).toBe(2);
    });

    it('keeps the include policy: --no-includes refuses an include even though the pieces are staged by the kernel', async () => {
        const source = `nowline v1\n\ninclude "./child.nowline"\n\n${SOURCE.replace('nowline v1\n\n', '')}`;
        await withTempDir(async (dir) => {
            await fs.writeFile(
                path.join(dir, 'child.nowline'),
                'swimlane c "C"\n  item x duration:1w\n',
            );
            await fs.writeFile(path.join(dir, 'r.nowline'), source);
            const args = ['r.nowline', ...NOW, '--split', '2027-08-01', '-f', 'pdf', '-o', 'r.pdf'];
            const env = isolatedEnv(dir);
            const allowed = await runCliBuilt(args, { cwd: dir, env });
            expect(allowed.exitCode, allowed.stderr).toBe(0);
            await fs.rm(path.join(dir, 'r.pdf'));
            const refused = await runCliBuilt([...args, '--no-includes'], { cwd: dir, env });
            expect(refused.exitCode).not.toBe(0);
            expect(existsSync(path.join(dir, 'r.pdf'))).toBe(false);
        });
    });

    it('writes nothing on --dry-run', async () => {
        const r = await run(['--split', THREE, '--dry-run', '-f', 'pdf', '-o', 'r.pdf']);
        expect(r.exitCode, r.stderr).toBe(0);
        expect(r.out).toBeUndefined();
    });

    it('words --split in --help', async () => {
        await withTempDir(async (dir) => {
            const r = await runCliBuilt(['--help'], { cwd: dir, env: isolatedEnv(dir) });
            expect(r.stdout).toContain('--split <dates>');
            expect(r.stdout).toContain('the first');
            expect(r.stdout).toContain('Config: split. Use --split - to clear it.');
        });
    });

    it('lists the key in --print-config, beside from and until, with its source', async () => {
        await withTempDir(async (dir) => {
            const env = isolatedEnv(dir);
            const defaults = await runCliBuilt(['--print-config'], { cwd: dir, env });
            expect(defaults.exitCode, defaults.stderr).toBe(0);
            expect(defaults.stdout).toContain('# split: ["2027-05-01", "2027-09-01"]');
            expect(defaults.stdout.indexOf('# until:')).toBeLessThan(
                defaults.stdout.indexOf('# split:'),
            );
            const flagged = await runCliBuilt(['--print-config', 'effective', '--split', THREE], {
                cwd: dir,
                env,
            });
            expect(flagged.exitCode, flagged.stderr).toBe(0);
            expect(flagged.stdout).toMatch(/split: .*2027-05-01,2027-09-01.*# flag --split/);
            await fs.mkdir(path.join(dir, '.config'), { recursive: true });
            await fs.writeFile(
                path.join(dir, '.config', 'nowline.yaml'),
                'split: [2027-05-01, 2027-09-01]\n',
            );
            const filed = await runCliBuilt(['--print-config', 'effective'], { cwd: dir, env });
            expect(filed.stdout).toContain("split: ['2027-05-01', '2027-09-01']  # file");
            const cleared = await runCliBuilt(['--print-config', 'effective', '--split', '-'], {
                cwd: dir,
                env,
            });
            expect(cleared.stdout).toContain('# split is not set');
        });
    });
});
