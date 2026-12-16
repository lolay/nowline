// Paged export through the CLI (specs/paged-export.md D1, D6, D11): `--pages`
// and the `pdf: pages:` key split a tall roadmap onto several PDF pages, and a
// pptx export splits on its own when one slide would print text below 8 pt.

import { existsSync, promises as fs } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { examplesDir, packageRoot, repoRoot, runCliBuilt, withTempDir } from '../helpers.js';

const distEntry = path.join(packageRoot, 'dist', 'index.js');
const describeBuilt = existsSync(distEntry) ? describe : describe.skip;

// Tall enough to split as a letter PDF at the 6 pt floor (two pages), and
// narrow enough that the width never binds at this `--now`.
const TALL = path.join(repoRoot, 'tests', 'size-and-capacity.nowline');
// Wide: one page's width already puts labels below the floor.
const WIDE = path.join(examplesDir, 'long.nowline');
const SMALL = path.join(examplesDir, 'minimal.nowline');
const NOW = ['--now', '2026-02-09'];

/** A home and user config directory inside `dir`, so the machine's own config never leaks in. */
function isolatedEnv(dir: string): NodeJS.ProcessEnv {
    return {
        HOME: path.join(dir, 'home'),
        USERPROFILE: path.join(dir, 'home'),
        XDG_CONFIG_HOME: path.join(dir, 'home', '.config'),
        APPDATA: path.join(dir, 'home', '.config'),
    };
}

/** The page objects of a PDF: `/Type /Page`, not the `/Type /Pages` tree. */
function pdfPageCount(bytes: Buffer): number {
    return bytes.toString('latin1').match(/\/Type\s*\/Page(?![A-Za-z])/g)?.length ?? 0;
}

/** The slide parts of a pptx, read from the zip's (uncompressed) entry names. */
function slideCount(bytes: Buffer): number {
    const names = bytes.toString('latin1').matchAll(/ppt\/slides\/slide(\d+)\.xml/g);
    return new Set([...names].map((match) => match[1])).size;
}

async function render(
    args: string[],
    out: string,
    config?: string,
): Promise<{ exitCode: number; stderr: string; bytes?: Buffer }> {
    return withTempDir(async (dir) => {
        if (config !== undefined) {
            await fs.mkdir(path.join(dir, '.config'), { recursive: true });
            await fs.writeFile(path.join(dir, '.config', 'nowline.yaml'), config);
        }
        const r = await runCliBuilt([...args, '-o', out], { cwd: dir, env: isolatedEnv(dir) });
        const file = path.join(dir, out);
        const bytes = existsSync(file) ? await fs.readFile(file) : undefined;
        return { exitCode: r.exitCode, stderr: r.stderr, bytes };
    });
}

describeBuilt('--pages with -f pdf (requires `pnpm build`)', () => {
    it('--pages auto writes a tall roadmap on several pages', async () => {
        const r = await render([TALL, ...NOW, '-f', 'pdf', '--pages', 'auto'], 'out.pdf');
        expect(r.exitCode, r.stderr).toBe(0);
        expect(r.stderr).toBe('');
        expect(pdfPageCount(r.bytes as Buffer)).toBe(2);
    });

    it('--pages 1, and no --pages, keep one page with the same bytes', async () => {
        const one = await render([TALL, ...NOW, '-f', 'pdf', '--pages', '1'], 'one.pdf');
        const unset = await render([TALL, ...NOW, '-f', 'pdf'], 'unset.pdf');
        expect(one.exitCode, one.stderr).toBe(0);
        expect(unset.exitCode, unset.stderr).toBe(0);
        expect(pdfPageCount(one.bytes as Buffer)).toBe(1);
        expect((unset.bytes as Buffer).equals(one.bytes as Buffer)).toBe(true);
    });

    it('--pages auto keeps a roadmap that reads on one page on one page', async () => {
        const r = await render([SMALL, ...NOW, '-f', 'pdf', '--pages', 'auto'], 'out.pdf');
        expect(r.exitCode, r.stderr).toBe(0);
        expect(pdfPageCount(r.bytes as Buffer)).toBe(1);
    });

    it('says why when the width, not the height, keeps text below the floor', async () => {
        const r = await render([WIDE, ...NOW, '-f', 'pdf', '--pages', 'auto'], 'out.pdf');
        expect(r.exitCode, r.stderr).toBe(0);
        expect(r.stderr).toMatch(
            /^pdf: labels draw at [\d.]+ pt, below the 6 pt floor, because the roadmap is [\d,]+ px wide; try a wider --page-size, --orientation landscape, or --width\n$/,
        );
    });

    it('rejects any count but 1 and auto (exit 2)', async () => {
        const r = await render([SMALL, '-f', 'pdf', '--pages', '2'], 'out.pdf');
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toBe('nowline: invalid --pages "2". Expected 1 or auto.\n');
        expect(r.bytes).toBeUndefined();
    });

    it('reads pdf: pages: auto from the config file, and the flag wins over it', async () => {
        const fromFile = await render(
            [TALL, ...NOW, '-f', 'pdf'],
            'out.pdf',
            'pdf:\n  pages: auto\n',
        );
        expect(fromFile.exitCode, fromFile.stderr).toBe(0);
        expect(pdfPageCount(fromFile.bytes as Buffer)).toBe(2);
        const flag = await render(
            [TALL, ...NOW, '-f', 'pdf', '--pages', '1'],
            'out.pdf',
            'pdf:\n  pages: auto\n',
        );
        expect(flag.exitCode, flag.stderr).toBe(0);
        expect(pdfPageCount(flag.bytes as Buffer)).toBe(1);
        // YAML gives `1` as a number.
        const one = await render([TALL, ...NOW, '-f', 'pdf'], 'out.pdf', 'pdf:\n  pages: 1\n');
        expect(one.exitCode, one.stderr).toBe(0);
        expect(pdfPageCount(one.bytes as Buffer)).toBe(1);
    });

    it('names the config key for a bad pdf: pages', async () => {
        const r = await render([SMALL, '-f', 'pdf'], 'out.pdf', 'pdf:\n  pages: all\n');
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toContain('nowline: invalid config pdf.pages "all". Expected 1 or auto.');
    });
});

describeBuilt('--pages with other formats (requires `pnpm build`)', () => {
    it('is a usage error with -f pptx, which always splits (exit 2)', async () => {
        const r = await render([TALL, '-f', 'pptx', '--pages', 'auto'], 'deck.pptx');
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toBe(
            'nowline: --pages applies to pdf only; PowerPoint export always splits when the text would fall below 8 pt.\n',
        );
        expect(r.bytes).toBeUndefined();
    });

    it('is a usage error with a format that does not page (exit 2)', async () => {
        const r = await render([TALL, '-f', 'png', '--pages', 'auto'], 'out.png');
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toBe('nowline: --pages applies to pdf output, not png.\n');
        expect(r.bytes).toBeUndefined();
    });

    it('a pptx config ignores pdf: pages', async () => {
        const r = await render([SMALL, '-f', 'pptx'], 'deck.pptx', 'pdf:\n  pages: auto\n');
        expect(r.exitCode, r.stderr).toBe(0);
        expect(slideCount(r.bytes as Buffer)).toBe(1);
    });
});

describeBuilt('multi-slide pptx (requires `pnpm build`)', () => {
    it('splits a tall roadmap onto several slides', async () => {
        const r = await render([TALL, ...NOW, '-f', 'pptx'], 'deck.pptx');
        expect(r.exitCode, r.stderr).toBe(0);
        expect(slideCount(r.bytes as Buffer)).toBeGreaterThan(1);
    });

    it('keeps a small roadmap on one slide', async () => {
        const r = await render([SMALL, ...NOW, '-f', 'pptx'], 'deck.pptx');
        expect(r.exitCode, r.stderr).toBe(0);
        expect(slideCount(r.bytes as Buffer)).toBe(1);
    });
});
