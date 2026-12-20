// Paged export through the CLI (specs/paged-export.md D1, D6, D11): `--pages`
// and the `pdf: pages:` key split a tall roadmap onto several PDF pages, and a
// pptx export splits on its own when one slide would print text below 8 pt.
// `--min-text-size` and the `min-text-size` keys move those floors
// (specs/paged-export-refinements.md Q2, Q3).

import { existsSync, promises as fs } from 'node:fs';
import * as path from 'node:path';
import { inflateRawSync } from 'node:zlib';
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
// Splits as both formats, and moves with the floor.
const PAGED_TALL = path.join(repoRoot, 'tests', 'paged-tall.nowline');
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

/** The text of the pptx's slide parts, in slide order (the zip's entries are deflated). */
function slideTexts(bytes: Buffer): string[] {
    const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    const count = bytes.readUInt16LE(end + 10);
    let at = bytes.readUInt32LE(end + 16);
    const found: Array<{ n: number; text: string }> = [];
    for (let i = 0; i < count; i++) {
        const method = bytes.readUInt16LE(at + 10);
        const size = bytes.readUInt32LE(at + 20);
        const nameLen = bytes.readUInt16LE(at + 28);
        const extraLen = bytes.readUInt16LE(at + 30);
        const commentLen = bytes.readUInt16LE(at + 32);
        const local = bytes.readUInt32LE(at + 42);
        const name = bytes.toString('utf8', at + 46, at + 46 + nameLen);
        at += 46 + nameLen + extraLen + commentLen;
        const m = /^ppt\/slides\/slide(\d+)\.xml$/.exec(name);
        if (!m) continue;
        const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
        const data = bytes.subarray(start, start + size);
        found.push({
            n: Number(m[1]),
            text: (method === 8 ? inflateRawSync(data) : data).toString('utf8'),
        });
    }
    return found.sort((a, b) => a.n - b.n).map((f) => f.text);
}

/** The footnote numbers each slide draws ("Note N" titles), in slide order. */
function footnotesPerSlide(slides: string[]): number[][] {
    return slides.map((xml) =>
        [...xml.matchAll(/<a:t>Note (\d+)<\/a:t>/g)].map((m) => Number(m[1])),
    );
}

/** The most common font size on the slides, in points: the 10 px label's. */
function labelSizePt(slides: string[]): number {
    const counts = new Map<string, number>();
    for (const xml of slides) {
        for (const m of xml.matchAll(/ sz="(\d+)"/g)) {
            counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
        }
    }
    const [size] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    return Number(size) / 100;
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
        expect(r.stderr).toBe(
            'pdf: split into 2 pages to keep labels at 6 pt; --min-text-size 5 keeps one page\n',
        );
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
        // A width-limited export that splits prints one line: the split and why.
        expect(r.stderr).toMatch(
            /^pdf: split into \d+ pages; labels draw at [\d.]+ pt, below the 6 pt floor, because the roadmap is [\d,]+ px wide; try a wider --page-size, --orientation landscape, or --width\n$/,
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
            'nowline: --pages applies to pdf only; PowerPoint export always splits when the text would fall below the floor (--min-text-size, default 8 pt).\n',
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

    it('prints one notice naming the slide count, not a second width line (m1.s1)', async () => {
        // Pinned `--now`: the timeline's width, and so the count, follows today's date.
        const r = await render(
            [
                PAGED_TALL,
                '--now',
                '2026-12-18',
                '-f',
                'pptx',
                '--page-size',
                'google',
                '--margin',
                'title-only',
            ],
            'deck.pptx',
        );
        expect(r.exitCode, r.stderr).toBe(0);
        const lines = r.stderr.split('\n').filter((line) => line.startsWith('pptx:'));
        expect(lines).toHaveLength(1);
        expect(lines[0]).toMatch(/^pptx: split into 3 slides; labels draw at /);
        expect(slideCount(r.bytes as Buffer)).toBe(3);
    });

    it('says which --min-text-size keeps one slide, and it does', async () => {
        const base = await render([TALL, ...NOW, '-f', 'pptx'], 'deck.pptx');
        const keep =
            /^pptx: split into (\d+) slides to keep labels at 8 pt; --min-text-size (\d+) keeps one slide\n$/.exec(
                base.stderr,
            );
        expect(keep, base.stderr).not.toBeNull();
        expect(slideCount(base.bytes as Buffer)).toBe(Number(keep?.[1]));
        const one = await render(
            [TALL, ...NOW, '-f', 'pptx', '--min-text-size', keep?.[2] ?? ''],
            'one.pptx',
        );
        expect(one.exitCode, one.stderr).toBe(0);
        expect(slideCount(one.bytes as Buffer)).toBe(1);
        expect(one.stderr).toBe('');
    });

    it('keeps a small roadmap on one slide', async () => {
        const r = await render([SMALL, ...NOW, '-f', 'pptx'], 'deck.pptx');
        expect(r.exitCode, r.stderr).toBe(0);
        expect(slideCount(r.bytes as Buffer)).toBe(1);
    });
});

describeBuilt('--min-text-size (requires `pnpm build`)', () => {
    const MIN_TEXT_SIZE_RANGE = 'Expected a size in points from 1 to 24, like 8 or 7.5pt.\n';

    it('a higher pptx floor gives more slides than the default', async () => {
        const base = await render([PAGED_TALL, ...NOW, '-f', 'pptx'], 'base.pptx');
        const raised = await render(
            [PAGED_TALL, ...NOW, '-f', 'pptx', '--min-text-size', '10'],
            'raised.pptx',
        );
        expect(base.exitCode, base.stderr).toBe(0);
        expect(raised.exitCode, raised.stderr).toBe(0);
        expect(slideCount(raised.bytes as Buffer)).toBeGreaterThan(
            slideCount(base.bytes as Buffer),
        );
    });

    it('takes the unit form, and a decimal', async () => {
        const bare = await render(
            [PAGED_TALL, ...NOW, '-f', 'pptx', '--min-text-size', '10'],
            'bare.pptx',
        );
        const unit = await render(
            [PAGED_TALL, ...NOW, '-f', 'pptx', '--min-text-size', '10pt'],
            'unit.pptx',
        );
        const decimal = await render(
            [PAGED_TALL, ...NOW, '-f', 'pptx', '--min-text-size', '7.5'],
            'decimal.pptx',
        );
        expect(unit.exitCode, unit.stderr).toBe(0);
        expect(decimal.exitCode, decimal.stderr).toBe(0);
        expect(slideCount(unit.bytes as Buffer)).toBe(slideCount(bare.bytes as Buffer));
    });

    // 3 pt keeps this one page; the default 6 pt takes two (4 pt took two as well
    // once the attribution mark left its band, which made the page shorter).
    it('a lower PDF floor with --pages auto gives fewer pages', async () => {
        const base = await render([PAGED_TALL, ...NOW, '-f', 'pdf', '--pages', 'auto'], 'a.pdf');
        const lowered = await render(
            [PAGED_TALL, ...NOW, '-f', 'pdf', '--pages', 'auto', '--min-text-size', '3'],
            'b.pdf',
        );
        expect(base.exitCode, base.stderr).toBe(0);
        expect(lowered.exitCode, lowered.stderr).toBe(0);
        expect(pdfPageCount(lowered.bytes as Buffer)).toBeLessThan(
            pdfPageCount(base.bytes as Buffer),
        );
    });

    it('is a usage error with a format that does not page (exit 2)', async () => {
        const r = await render([PAGED_TALL, '-f', 'svg', '--min-text-size', '8'], 'out.svg');
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toBe(
            'nowline: --min-text-size applies to pdf and pptx output, not svg.\n',
        );
        expect(r.bytes).toBeUndefined();
    });

    it('rejects a value outside 1 to 24 or that is no size (exit 2)', async () => {
        const high = await render([PAGED_TALL, '-f', 'pptx', '--min-text-size', '30'], 'deck.pptx');
        expect(high.exitCode).toBe(2);
        expect(high.stderr).toBe(`nowline: invalid --min-text-size "30". ${MIN_TEXT_SIZE_RANGE}`);
        expect(high.bytes).toBeUndefined();
        const word = await render(
            [PAGED_TALL, '-f', 'pdf', '--pages', 'auto', '--min-text-size', 'big'],
            'out.pdf',
        );
        expect(word.exitCode).toBe(2);
        expect(word.stderr).toBe(`nowline: invalid --min-text-size "big". ${MIN_TEXT_SIZE_RANGE}`);
    });

    it('is a usage error with PDF when --pages is not auto (exit 2)', async () => {
        const unset = await render([PAGED_TALL, '-f', 'pdf', '--min-text-size', '8'], 'a.pdf');
        expect(unset.exitCode).toBe(2);
        expect(unset.stderr).toBe(
            'nowline: --min-text-size applies to pdf with --pages auto, and to pptx.\n',
        );
        expect(unset.bytes).toBeUndefined();
        const one = await render(
            [PAGED_TALL, '-f', 'pdf', '--pages', '1', '--min-text-size', '8'],
            'b.pdf',
        );
        expect(one.exitCode).toBe(2);
        // A config pdf: pages: auto lets the flag apply.
        const viaConfig = await render(
            [PAGED_TALL, ...NOW, '-f', 'pdf', '--min-text-size', '4'],
            'c.pdf',
            'pdf:\n  pages: auto\n',
        );
        expect(viaConfig.exitCode, viaConfig.stderr).toBe(0);
    });

    it('reads pptx: min-text-size from the config file, and the flag wins over it', async () => {
        const base = await render([PAGED_TALL, ...NOW, '-f', 'pptx'], 'base.pptx');
        const fromFile = await render(
            [PAGED_TALL, ...NOW, '-f', 'pptx'],
            'file.pptx',
            'pptx:\n  min-text-size: 10\n',
        );
        expect(fromFile.exitCode, fromFile.stderr).toBe(0);
        expect(slideCount(fromFile.bytes as Buffer)).toBeGreaterThan(
            slideCount(base.bytes as Buffer),
        );
        const flag = await render(
            [PAGED_TALL, ...NOW, '-f', 'pptx', '--min-text-size', '8'],
            'flag.pptx',
            'pptx:\n  min-text-size: 10\n',
        );
        expect(flag.exitCode, flag.stderr).toBe(0);
        expect(slideCount(flag.bytes as Buffer)).toBe(slideCount(base.bytes as Buffer));
    });

    it('leaves a pdf: min-text-size config key unused when PDF stays one page', async () => {
        const base = await render([PAGED_TALL, ...NOW, '-f', 'pdf'], 'a.pdf');
        const r = await render(
            [PAGED_TALL, ...NOW, '-f', 'pdf'],
            'b.pdf',
            'pdf:\n  min-text-size: 12\n',
        );
        expect(r.exitCode, r.stderr).toBe(0);
        expect((r.bytes as Buffer).equals(base.bytes as Buffer)).toBe(true);
    });

    it('names the config key for a bad min-text-size', async () => {
        const r = await render([SMALL, '-f', 'pptx'], 'deck.pptx', 'pptx:\n  min-text-size: 99\n');
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toContain(
            `nowline: invalid config pptx.min-text-size "99". ${MIN_TEXT_SIZE_RANGE}`,
        );
    });

    it('a top-level min-text-size is an error naming both blocks (exit 2)', async () => {
        const r = await render([SMALL, '-f', 'pptx'], 'deck.pptx', 'min-text-size: 10\n');
        expect(r.exitCode).toBe(2);
        expect(r.stderr).toContain('min-text-size goes under pdf: or pptx:.');
    });

    it('--print-config documents both keys and shows the flag as their source', async () => {
        const run = (args: string[]) =>
            withTempDir(async (dir) =>
                runCliBuilt(['--print-config', ...args], { cwd: dir, env: isolatedEnv(dir) }),
            );
        const documented = await run([]);
        expect(documented.exitCode, documented.stderr).toBe(0);
        expect(documented.stdout).toContain('#   min-text-size: 6\n');
        expect(documented.stdout).toContain('#   min-text-size: 8\n');
        expect(documented.stdout).toContain('Flag: --min-text-size.');
        const effective = await run(['effective', '-f', 'pptx', '--min-text-size', '7.5pt']);
        expect(effective.exitCode, effective.stderr).toBe(0);
        expect(effective.stdout).toContain('  min-text-size: 7.5  # flag --min-text-size\n');
        expect(effective.stdout).toContain('  min-text-size: 6  # default\n');
        // With no -f the PDF block is only a candidate, so a flag for PowerPoint is no error.
        const unpinned = await run(['effective', '--min-text-size', '9']);
        expect(unpinned.exitCode, unpinned.stderr).toBe(0);
        expect(unpinned.stdout).toContain('  min-text-size: 9  # flag --min-text-size\n');
    });
});

describeBuilt('footnotes across slides (requires `pnpm build`)', () => {
    const PPTX_NOW = ['--now', '2026-01-05'];
    const FOOTNOTE_RUNS = path.join(repoRoot, 'tests', 'footnote-runs.nowline');
    const PLATFORM = path.join(examplesDir, 'platform-2026.nowline');

    it('flows footnote-runs entries 1-8 onto slide 2 and 9-13 onto slide 3, at the same text size', async () => {
        const r = await render(
            [FOOTNOTE_RUNS, ...PPTX_NOW, '-f', 'pptx', '--margin', 'title-and-content'],
            'deck.pptx',
        );
        expect(r.exitCode, r.stderr).toBe(0);
        const slides = slideTexts(r.bytes as Buffer);
        expect(slides).toHaveLength(3);
        expect(footnotesPerSlide(slides)).toEqual([
            [],
            [1, 2, 3, 4, 5, 6, 7, 8],
            [9, 10, 11, 12, 13],
        ]);
        // Footnotes place entries after the scale is chosen; they never move the text size.
        expect(labelSizePt(slides)).toBe(8.33);
    });

    it('keeps platform-2026 at 3 slides and its text size', async () => {
        const r = await render(
            [PLATFORM, ...PPTX_NOW, '-f', 'pptx', '--margin', 'title-and-content'],
            'deck.pptx',
        );
        expect(r.exitCode, r.stderr).toBe(0);
        const slides = slideTexts(r.bytes as Buffer);
        // Four slides (8.25 pt) before the attribution mark left its 23 px band;
        // the lanes then fit three at 8.08 pt, the floor's 8 pt a little above.
        expect(slides).toHaveLength(3);
        expect(labelSizePt(slides)).toBe(8.08);
        // At that size footnote 1 does not fit beside the last lane slide, so both stay on slide 3.
        const titles = slides.map((xml) =>
            ['Vendor dependency', 'Team capacity risk'].filter((t) => xml.includes(t)),
        );
        expect(titles).toEqual([[], [], ['Vendor dependency', 'Team capacity risk']]);
    });
});
