// `--page-break` through the built CLI (specs/cli.md, "Starting pages at swimlanes"):
// the ids reach the kernel (an unknown one fails listing the valid ones, a valid
// one exits 0), pdf and pptx take it, the config key is read for those two formats
// only, `-` clears a config value, a pdf needs `--pages auto`, and every error is
// a usage error (exit 2). The last block counts the slides and pages the ids make
// (m4.s2). Every run pins `--now`: the count depends on the date (specs/paged-export.md D2).

import { existsSync, promises as fs } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageRoot, repoRoot, runCliBuilt, withTempDir } from '../helpers.js';

const distEntry = path.join(packageRoot, 'dist', 'index.js');
const describeBuilt = existsSync(distEntry) ? describe : describe.skip;

// Lanes `plugin`, `docs` and `support`.
const SOURCE_PATH = path.join(repoRoot, 'tests', 'partner-multi.nowline');
const NOW = ['--now', '2026-02-09'];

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
    options: { config?: string } = {},
): Promise<{ exitCode: number; stderr: string; stdout: string; out?: Buffer }> {
    return withTempDir(async (dir) => {
        await fs.copyFile(SOURCE_PATH, path.join(dir, 'r.nowline'));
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
            stdout: r.stdout,
            out: file && existsSync(file) ? await fs.readFile(file) : undefined,
        };
    });
}

const UNKNOWN =
    'nowline: --page-break names a swimlane the roadmap does not have: "docz"; the swimlane ids are: plugin, docs, support';

describeBuilt('--page-break (requires `pnpm build`)', () => {
    it('accepts the lanes of the roadmap with pptx, and with pdf --pages auto', async () => {
        const pptx = await run(['--page-break', 'docs,support', '-f', 'pptx', '-o', 'r.pptx']);
        const pdf = await run([
            '--pages',
            'auto',
            '--page-break',
            'docs,support',
            '-f',
            'pdf',
            '-o',
            'r.pdf',
        ]);
        for (const r of [pptx, pdf]) expect(r.exitCode, r.stderr).toBe(0);
        expect(pptx.out?.length).toBeGreaterThan(0);
    });

    it('allows the first lane, a repeated id and spaces after the commas', async () => {
        const r = await run(['--page-break', 'plugin, docs,docs', '-f', 'pptx', '-o', 'r.pptx']);
        expect(r.exitCode, r.stderr).toBe(0);
    });

    it('rejects an id the roadmap does not have, listing the swimlane ids', async () => {
        for (const [format, extra] of [
            ['pptx', []],
            ['pdf', ['--pages', 'auto']],
        ] as const) {
            const r = await run([
                ...extra,
                '--page-break',
                'docs,docz',
                '-f',
                format,
                '-o',
                `r.${format}`,
            ]);
            expect(r.exitCode, format).toBe(2);
            expect(r.stderr, format).toContain(UNKNOWN);
            expect(r.out).toBeUndefined();
        }
    });

    it('takes the config key as a list or one string, and names it in an unknown-id error', async () => {
        const list = await run(['-f', 'pptx', '-o', 'a.pptx'], {
            config: 'page-break:\n  - docs\n  - support\n',
        });
        const text = await run(['-f', 'pptx', '-o', 'b.pptx'], {
            config: 'page-break: docs,support\n',
        });
        for (const r of [list, text]) expect(r.exitCode, r.stderr).toBe(0);
        const bad = await run(['-f', 'pptx', '-o', 'c.pptx'], { config: 'page-break: [docz]\n' });
        expect(bad.exitCode).toBe(2);
        expect(bad.stderr).toContain(
            'nowline: config page-break names a swimlane the roadmap does not have: "docz"; the swimlane ids are: plugin, docs, support',
        );
    });

    it('lets the flag win over the config key, and `-` clear it', async () => {
        const config = { config: 'page-break: [docz]\n' };
        const flagged = await run(['--page-break', 'docs', '-f', 'pptx', '-o', 'f.pptx'], config);
        const cleared = await run(['--page-break', '-', '-f', 'pptx', '-o', 'c.pptx'], config);
        expect(flagged.exitCode, flagged.stderr).toBe(0);
        expect(cleared.exitCode, cleared.stderr).toBe(0);
    });

    it('does not read the config key for a format that holds no pages, bad or not', async () => {
        for (const value of ['[docs]', '[docz]', '[docs, ""]']) {
            const r = await run(['-f', 'svg', '-o', 'r.svg'], { config: `page-break: ${value}\n` });
            expect(r.exitCode, r.stderr).toBe(0);
            expect(String(r.out)).toContain('<svg');
        }
    });

    it('lets `--page-break -` through with a format that holds no pages', async () => {
        const r = await run(['--page-break', '-', '-f', 'svg', '-o', 'r.svg']);
        expect(r.exitCode, r.stderr).toBe(0);
    });

    it.each(['svg', 'png', 'html', 'xlsx', 'msproj', 'mermaid', 'json'])(
        'refuses an explicit --page-break with %s, naming the formats that hold pages',
        async (format) => {
            const r = await run(['--page-break', 'docs', '-f', format, '-o', `r.${format}`]);
            expect(r.exitCode).toBe(2);
            expect(r.stderr).toContain(
                `nowline: --page-break applies to pdf and pptx, not ${format}.`,
            );
            expect(r.out).toBeUndefined();
        },
    );

    it('rejects an empty id with exit 2', async () => {
        for (const bad of ['docs,', ',docs', 'docs,,support']) {
            const r = await run(['--page-break', bad, '-f', 'pptx', '-o', 'r.pptx']);
            expect(r.exitCode, bad).toBe(2);
            expect(r.stderr, bad).toContain(
                'nowline: --page-break must be swimlane ids, comma-separated',
            );
        }
    });

    it('needs --pages auto for a pdf, as the flag or in the config', async () => {
        const one = await run(['--pages', '1', '--page-break', 'docs', '-f', 'pdf', '-o', 'r.pdf']);
        expect(one.exitCode).toBe(2);
        expect(one.stderr).toContain('nowline: --page-break needs --pages auto for pdf.');
        const unset = await run(['--page-break', 'docs', '-f', 'pdf', '-o', 'r.pdf']);
        expect(unset.exitCode).toBe(2);
        expect(unset.stderr).toContain('nowline: --page-break needs --pages auto for pdf.');
        const config = await run(['--page-break', 'docs', '-f', 'pdf', '-o', 'r.pdf'], {
            config: 'pdf:\n  pages: 1\n',
        });
        expect(config.exitCode).toBe(2);
        expect(config.stderr).toContain(
            'nowline: --page-break needs config pdf.pages auto for pdf.',
        );
        const auto = await run(['--page-break', 'docs', '-f', 'pdf', '-o', 'r.pdf'], {
            config: 'pdf:\n  pages: auto\n',
        });
        expect(auto.exitCode, auto.stderr).toBe(0);
    });

    it('treats a config page-break with no pdf page count as a stored preference', async () => {
        const r = await run(['-f', 'pdf', '-o', 'r.pdf'], { config: 'page-break: [docs]\n' });
        expect(r.exitCode, r.stderr).toBe(0);
        const one = await run(['-f', 'pdf', '-o', 'r.pdf'], {
            config: 'page-break: [docs]\npdf:\n  pages: 1\n',
        });
        expect(one.exitCode).toBe(2);
        expect(one.stderr).toContain(
            'nowline: config page-break needs config pdf.pages auto for pdf.',
        );
    });

    it('refuses a content page size, which cannot start new pages', async () => {
        const words = 'nowline: --page-break needs a fixed page size, not --page-size content.';
        const pdf = await run([
            '--pages',
            'auto',
            '--page-size',
            'content',
            '--page-break',
            'docs',
            '-f',
            'pdf',
            '-o',
            'r.pdf',
        ]);
        expect(pdf.exitCode).toBe(2);
        expect(pdf.stderr).toContain(words);
        const pptx = await run([
            '--page-size',
            'content',
            '--page-break',
            'docs',
            '-f',
            'pptx',
            '-o',
            'r.pptx',
        ]);
        expect(pptx.exitCode).toBe(2);
        expect(pptx.stderr).toContain(words);
    });

    it('lists the key in --print-config effective, and `--page-break -` shows it cleared', async () => {
        await withTempDir(async (dir) => {
            await fs.mkdir(path.join(dir, '.config'), { recursive: true });
            await fs.writeFile(
                path.join(dir, '.config', 'nowline.yaml'),
                'page-break: [docs, support]\n',
            );
            const effective = ['--print-config', 'effective'];
            const shown = await runCliBuilt(effective, { cwd: dir, env: isolatedEnv(dir) });
            expect(shown.exitCode, shown.stderr).toBe(0);
            expect(shown.stdout).toContain('page-break: [docs, support]  # file\n');
            const cleared = await runCliBuilt([...effective, '--page-break', '-'], {
                cwd: dir,
                env: isolatedEnv(dir),
            });
            expect(cleared.exitCode, cleared.stderr).toBe(0);
            expect(cleared.stdout).toContain('# page-break is not set');
            expect(cleared.stdout).toContain('# flag --page-break');
        });
    });
});

/** The slide parts of a pptx, read from the zip's (uncompressed) entry names. */
function slideCount(bytes: Buffer | undefined): number {
    const names = (bytes ?? Buffer.alloc(0))
        .toString('latin1')
        .matchAll(/ppt\/slides\/slide(\d+)\.xml/g);
    return new Set([...names].map((match) => match[1])).size;
}

/** The page objects of a PDF: `/Type /Page`, not the `/Type /Pages` tree. */
function pdfPageCount(bytes: Buffer | undefined): number {
    return (
        (bytes ?? Buffer.alloc(0)).toString('latin1').match(/\/Type\s*\/Page(?![A-Za-z])/g)
            ?.length ?? 0
    );
}

describeBuilt('--page-break makes pages (requires `pnpm build`)', () => {
    const deck = ['--page-size', 'google', '--margin', 'title-only'];

    it('pptx: 2 slides without it, 3 with docs and support, each lane starting one', async () => {
        const plain = await run([...deck, '-f', 'pptx', '-o', 'r.pptx']);
        expect(plain.exitCode, plain.stderr).toBe(0);
        expect(slideCount(plain.out)).toBe(2);
        const broken = await run([
            ...deck,
            '--page-break',
            'docs,support',
            '-f',
            'pptx',
            '-o',
            'r.pptx',
        ]);
        expect(broken.exitCode, broken.stderr).toBe(0);
        expect(slideCount(broken.out)).toBe(3);
        // The one notice counts the forced slides.
        const notices = broken.stderr.split('\n').filter((line) => line.startsWith('pptx:'));
        expect(notices).toEqual(['pptx: split into 3 slides at the --page-break swimlanes']);
    });

    it('pptx: the first lane alone changes nothing', async () => {
        const plain = await run([...deck, '-f', 'pptx', '-o', 'r.pptx']);
        const first = await run([...deck, '--page-break', 'plugin', '-f', 'pptx', '-o', 'r.pptx']);
        expect(slideCount(first.out)).toBe(2);
        expect(first.out?.equals(plain.out as Buffer)).toBe(true);
    });

    it('pdf --pages auto: a page for each listed lane that would otherwise share one', async () => {
        const plain = await run(['--pages', 'auto', '-f', 'pdf', '-o', 'r.pdf']);
        expect(pdfPageCount(plain.out)).toBe(1);
        const broken = await run([
            '--pages',
            'auto',
            '--page-break',
            'docs,support',
            '-f',
            'pdf',
            '-o',
            'r.pdf',
        ]);
        expect(broken.exitCode, broken.stderr).toBe(0);
        expect(pdfPageCount(broken.out)).toBe(3);
    });

    it('a config page-break key breaks pages, and the flag `-` clears it', async () => {
        const config = { config: 'page-break: [docs, support]\n' };
        const fromConfig = await run([...deck, '-f', 'pptx', '-o', 'r.pptx'], config);
        expect(slideCount(fromConfig.out)).toBe(3);
        const cleared = await run(
            [...deck, '--page-break', '-', '-f', 'pptx', '-o', 'r.pptx'],
            config,
        );
        expect(slideCount(cleared.out)).toBe(2);
    });
});
