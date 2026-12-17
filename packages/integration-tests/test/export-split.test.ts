// `RenderInputs.split` at the kernel (specs/render-from.md D12): the dates become
// pieces that meet, each starting a new page or slide of one pdf or pptx at one
// scale; every validation names the date that broke it; a piece with no items is
// a notice; and a piece draws what the same `from` and `until` draw on their own.

import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { createNowlineServices } from '@nowline/core';
import {
    type ExportFormat,
    exportDocument,
    type RenderInputs,
    type RenderWindow,
    SPLIT_FORMATS,
    SplitError,
    splitFormatMessage,
    splitWindows,
} from '@nowline/export';
import { stageRoadmap } from '@nowline/renderer';
import { describe, expect, it, vi } from 'vitest';
import { canonicalFonts, createNodeHost } from '../determinism/node-surface.js';

// The paged exporters, wrapped and not replaced: the real ones still run, and the
// test reads what the kernel handed them (the page SVGs in order, the one scale).
const pagedCalls = vi.hoisted(() => ({
    pdf: [] as Array<{ svgs: string | readonly string[]; options: Record<string, unknown> }>,
    pptx: [] as Array<{ svgs: string | readonly string[]; options: Record<string, unknown> }>,
}));

vi.mock('../../export-pdf/dist/index.js', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../export-pdf/dist/index.js')>();
    return {
        ...actual,
        exportPdf: vi.fn((inputs: never, svgs: string | readonly string[], options: never) => {
            pagedCalls.pdf.push({ svgs, options });
            return actual.exportPdf(inputs, svgs, options);
        }),
    };
});

vi.mock('../../export-pptx/dist/index.js', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../export-pptx/dist/index.js')>();
    return {
        ...actual,
        exportPptx: vi.fn((inputs: never, svgs: string | readonly string[], options: never) => {
            pagedCalls.pptx.push({ svgs, options });
            return actual.exportPptx(inputs, svgs, options);
        }),
    };
});

const SOURCE_PATH = path.resolve('/nowline-split/split.nowline');

/** Two lanes of 4-week items, a year long (the axis ends 2027-01-08), so three pieces differ a lot. */
function yearSource(): string {
    const lane = (id: string, name: string, prefix: string): string =>
        [
            `swimlane ${id} "${name}"`,
            ...Array.from(
                { length: 13 },
                (_, i) => `  item ${prefix}${i + 1} "${name} ${i + 1}" duration:4w`,
            ),
        ].join('\n');
    return `nowline v1

roadmap r "Year" start:2026-01-05

${lane('a', 'Alpha', 'a')}

${lane('b', 'Beta', 'b')}
`;
}

const SOURCE = yearSource();
const TODAY = new Date(Date.UTC(2026, 0, 12));
const day = (y: number, m: number, d: number): Date => new Date(Date.UTC(y, m - 1, d));
const iso = (date: Date): string => date.toISOString().slice(0, 10);

/** The first day of the second and the third piece. */
const SPLIT = [day(2026, 3, 30), day(2026, 9, 28)];
/** The three pieces those dates make, as separate `from` and `until` renders. */
const PIECES: RenderWindow[] = [
    { until: day(2026, 3, 29) },
    { from: day(2026, 3, 30), until: day(2026, 9, 27) },
    { from: day(2026, 9, 28) },
];

async function inputs(extra: Partial<RenderInputs> = {}): Promise<RenderInputs> {
    return {
        sourcePath: SOURCE_PATH,
        today: TODAY,
        locale: 'en-US',
        theme: 'light',
        fonts: await canonicalFonts(),
        pngScale: 1,
        ...extra,
    };
}

const host = createNodeHost(path.dirname(SOURCE_PATH));
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

async function errorOf(run: () => Promise<unknown>): Promise<unknown> {
    return run().then(
        () => undefined,
        (e: unknown) => e,
    );
}

/** The sentence a `SplitError` carries, or the failure if the error is something else. */
async function splitSentence(extra: Partial<RenderInputs>, source = SOURCE): Promise<string> {
    const err = await errorOf(async () => exportDocument(source, 'pdf', await inputs(extra), host));
    if (!(err instanceof SplitError)) throw new Error(`expected a SplitError, got ${String(err)}`);
    return err.sentence;
}

/** Which sides of the window a page draws a cut line on. */
function cutOf(svg: string): 'none' | 'right' | 'left' | 'both' {
    const lines = svg.match(/<line [^>]*data-layer="cut"[^>]*>/g) ?? [];
    const left = lines.some((line) => line.includes('data-cut="left"'));
    const right = lines.some((line) => !line.includes('data-cut="left"'));
    return left && right ? 'both' : left ? 'left' : right ? 'right' : 'none';
}

/** The width of an item's bar, from its group's first rect. */
function barWidth(svg: string, id: string): number {
    const found = new RegExp(
        `data-id="${id}" data-layer="item"><rect [^>]*? width="([\\d.]+)"`,
    ).exec(svg);
    if (!found) throw new Error(`no bar for ${id}`);
    return Number(found[1]);
}

function svgOf(svgs: string | readonly string[]): string[] {
    return typeof svgs === 'string' ? [svgs] : [...svgs];
}

function svgWidth(svg: string): number {
    return Number(/<svg[^>]* width="([\d.]+)"/.exec(svg)?.[1]);
}

/** The number of slides in a pptx, from its zip directory. */
function slideCount(bytes: Uint8Array): number {
    const buf = Buffer.from(bytes);
    const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    const count = buf.readUInt16LE(end + 10);
    let at = buf.readUInt32LE(end + 16);
    let slides = 0;
    for (let i = 0; i < count; i++) {
        const nameLen = buf.readUInt16LE(at + 28);
        const extraLen = buf.readUInt16LE(at + 30);
        const commentLen = buf.readUInt16LE(at + 32);
        const name = buf.toString('utf8', at + 46, at + 46 + nameLen);
        at += 46 + nameLen + extraLen + commentLen;
        if (/^ppt\/slides\/slide\d+\.xml$/.test(name)) slides++;
    }
    return slides;
}

describe('splitWindows', () => {
    it('makes pieces that meet: each date starts a piece, from and until bound the set', () => {
        expect(splitWindows(SPLIT)).toEqual(PIECES);
        const bounded = splitWindows(SPLIT, { from: day(2026, 2, 1), until: day(2026, 10, 31) });
        expect(bounded.map((w) => [w.from && iso(w.from), w.until && iso(w.until)])).toEqual([
            ['2026-02-01', '2026-03-29'],
            ['2026-03-30', '2026-09-27'],
            ['2026-09-28', '2026-10-31'],
        ]);
    });

    it('draws a split equal to until as a last piece of one day', () => {
        const [, last] = splitWindows([day(2026, 5, 1)], { until: day(2026, 5, 1) });
        expect(last.from && iso(last.from)).toBe('2026-05-01');
        expect(last.until && iso(last.until)).toBe('2026-05-01');
    });
});

describe('split: pieces in one file', () => {
    it('puts each piece on its own slide of one pptx, in order, at one scale', async () => {
        pagedCalls.pptx.length = 0;
        const bytes = await exportDocument(
            SOURCE,
            'pptx',
            await inputs({ split: SPLIT, minTextSize: 1 }),
            host,
        );
        expect(pagedCalls.pptx).toHaveLength(1);
        const pages = svgOf(pagedCalls.pptx[0].svgs);
        // The floor is out of the way (1 pt), so no piece pages again: a slide each.
        expect(pages.map(cutOf)).toEqual(['right', 'both', 'left']);
        expect(slideCount(bytes)).toBe(3);
        expect(typeof pagedCalls.pptx[0].options.pagedScale).toBe('number');
    }, 60_000);

    it('puts each piece on its own page of one pdf', async () => {
        pagedCalls.pdf.length = 0;
        const bytes = await exportDocument(SOURCE, 'pdf', await inputs({ split: SPLIT }), host);
        expect(Buffer.from(bytes).subarray(0, 5).toString()).toBe('%PDF-');
        expect(pagedCalls.pdf).toHaveLength(1);
        const pages = svgOf(pagedCalls.pdf[0].svgs);
        expect(pages.map(cutOf)).toEqual(['right', 'both', 'left']);
        expect(typeof pagedCalls.pdf[0].options.pagedScale).toBe('number');
    }, 60_000);

    it('lets from and until bound the whole set', async () => {
        pagedCalls.pptx.length = 0;
        await exportDocument(
            SOURCE,
            'pptx',
            await inputs({
                split: [day(2026, 5, 4)],
                from: day(2026, 2, 2),
                until: day(2026, 10, 30),
                minTextSize: 1,
            }),
            host,
        );
        const pages = svgOf(pagedCalls.pptx[0].svgs);
        // Two pieces, each cut on both sides: February to April, May to October.
        expect(pages.map(cutOf)).toEqual(['both', 'both']);
    }, 60_000);

    it('draws each piece as the same from and until draw it on their own', async () => {
        pagedCalls.pptx.length = 0;
        await exportDocument(SOURCE, 'pptx', await inputs({ split: SPLIT, minTextSize: 1 }), host);
        const pages = svgOf(pagedCalls.pptx[0].svgs);
        expect(pages).toHaveLength(3);
        for (const [i, piece] of PIECES.entries()) {
            const alone = text(
                await exportDocument(SOURCE, 'svg', await inputs({ ...piece }), host),
            );
            expect(pages[i]).toBe(alone);
        }
    }, 60_000);

    it('gives a one-day last piece when a split equals until', async () => {
        pagedCalls.pptx.length = 0;
        await exportDocument(
            SOURCE,
            'pptx',
            await inputs({
                split: [day(2026, 5, 4)],
                until: day(2026, 5, 4),
                minTextSize: 1,
            }),
            host,
        );
        const pages = svgOf(pagedCalls.pptx[0].svgs);
        expect(pages).toHaveLength(2);
        expect(pages.map(cutOf)).toEqual(['right', 'both']);
        // One day is far narrower than the piece before it.
        expect(svgWidth(pages[1])).toBeLessThan(svgWidth(pages[0]));
    }, 60_000);

    /** A piece drawn on its own, as `from` and `until` draw it. */
    const aloneSvg = async (piece: RenderWindow, width?: number): Promise<string> =>
        text(await exportDocument(SOURCE, 'svg', await inputs({ ...piece, width }), host));

    it('keeps one pixels-per-day across the pieces under --width, set by the longest', async () => {
        const width = 900;
        const alone = async (piece: RenderWindow): Promise<number> =>
            svgWidth(
                text(await exportDocument(SOURCE, 'svg', await inputs({ ...piece, width }), host)),
            );
        const separate = [await alone(PIECES[0]), await alone(PIECES[1]), await alone(PIECES[2])];

        pagedCalls.pptx.length = 0;
        await exportDocument(
            SOURCE,
            'pptx',
            await inputs({ split: SPLIT, width, minTextSize: 1 }),
            host,
        );
        const together = svgOf(pagedCalls.pptx[0].svgs).map(svgWidth);

        // Alone, every piece is fitted to the width. Together the longest is
        // fitted and the others keep its density, so they come out narrower.
        const longest = separate.indexOf(Math.max(...separate));
        expect(together[1]).toBeCloseTo(separate[1], 5);
        expect(longest).toBe(1);
        expect(together[0]).toBeLessThan(separate[0]);
        expect(together[2]).toBeLessThan(separate[2]);
        // A week is the same width in every piece: a whole 4-week item (a2, a5 and a11
        // lie wholly inside the three pieces) is one bar width in each, and alone they
        // differ.
        const pages = svgOf(pagedCalls.pptx[0].svgs);
        const bars = [
            barWidth(pages[0], 'a2'),
            barWidth(pages[1], 'a5'),
            barWidth(pages[2], 'a11'),
        ];
        expect(new Set(bars).size).toBe(1);
        const aloneBars = [
            barWidth(await aloneSvg(PIECES[0], width), 'a2'),
            barWidth(await aloneSvg(PIECES[1], width), 'a5'),
            barWidth(await aloneSvg(PIECES[2], width), 'a11'),
        ];
        expect(new Set(aloneBars).size).toBeGreaterThan(1);
        // The longest piece keeps the bar it would have alone.
        expect(bars[1]).toBe(aloneBars[1]);
    }, 120_000);

    it('lays a piece out at a given pixels-per-day', async () => {
        const services = createNowlineServices();
        const model = async (pixelsPerDay?: number) => {
            const result = await stageRoadmap({
                source: SOURCE,
                sourcePath: SOURCE_PATH,
                services,
                readSource: (p) => fs.readFile(p, 'utf-8'),
                layout: { ...(await inputs({ width: 900 })), ...PIECES[0], pixelsPerDay },
            });
            if (result.kind !== 'staged') throw new Error('did not stage');
            return result.model;
        };
        const fitted = await model();
        const fixed = await model(1.5);
        expect(fixed.timeline.pixelsPerDay).toBe(1.5);
        expect(fitted.timeline.pixelsPerDay).not.toBe(1.5);
    });
});

describe('split: the formats', () => {
    it('lists pdf and pptx', () => {
        expect(SPLIT_FORMATS).toEqual(['pdf', 'pptx']);
    });

    it.each(['svg', 'png', 'html', 'xlsx', 'msproj', 'mermaid', 'json'] as const)(
        'refuses %s',
        async (format: ExportFormat) => {
            const err = await errorOf(async () =>
                exportDocument(SOURCE, format, await inputs({ split: SPLIT }), host),
            );
            expect(err).toBeInstanceOf(TypeError);
            expect((err as Error).message).toBe(`@nowline/export: ${splitFormatMessage(format)}`);
            expect(splitFormatMessage(format)).toBe(
                `--split applies to pdf and pptx, not ${format}.`,
            );
        },
    );

    it('ignores an empty list', async () => {
        const svg = text(await exportDocument(SOURCE, 'svg', await inputs({ split: [] }), host));
        const plain = text(await exportDocument(SOURCE, 'svg', await inputs(), host));
        expect(svg).toBe(plain);
    });

    it('refuses a content-sized page, which holds one window', async () => {
        await expect(
            exportDocument(
                SOURCE,
                'pdf',
                await inputs({ split: SPLIT, pageSize: 'content' }),
                host,
            ),
        ).rejects.toThrow(/content-sized page holds one window/);
    });

    it('refuses split beside a hand-built windows list', async () => {
        await expect(
            exportDocument(SOURCE, 'pdf', await inputs({ split: SPLIT }), host, PIECES),
        ).rejects.toThrow(/inputs\.split and windows/);
    });
});

describe('split: validation', () => {
    it('refuses dates out of order, and repeats', async () => {
        expect(await splitSentence({ split: [day(2026, 9, 28), day(2026, 3, 30)] })).toBe(
            '--split dates must be ascending with no repeats; 2026-03-30 follows 2026-09-28',
        );
        expect(await splitSentence({ split: [day(2026, 3, 30), day(2026, 3, 30)] })).toBe(
            '--split dates must be ascending with no repeats; 2026-03-30 follows 2026-03-30',
        );
    });

    it('refuses a from that is not before the first split', async () => {
        expect(await splitSentence({ split: SPLIT, from: day(2026, 3, 30) })).toBe(
            '--from 2026-03-30 must be before the first --split date, 2026-03-30',
        );
        expect(await splitSentence({ split: SPLIT, from: day(2026, 4, 1) })).toBe(
            '--from 2026-04-01 must be before the first --split date, 2026-03-30',
        );
    });

    it('refuses an until before the last split, and allows one equal to it', async () => {
        expect(await splitSentence({ split: SPLIT, until: day(2026, 9, 27) })).toBe(
            '--until 2026-09-27 must be on or after the last --split date, 2026-09-28',
        );
        await expect(
            exportDocument(
                SOURCE,
                'pptx',
                await inputs({ split: SPLIT, until: day(2026, 9, 28), minTextSize: 1 }),
                host,
            ),
        ).resolves.toBeInstanceOf(Uint8Array);
    }, 60_000);

    it('refuses a split after the roadmap end, saying the last day', async () => {
        expect(await splitSentence({ split: [day(2026, 3, 30), day(2027, 2, 1)] })).toBe(
            "--split 2027-02-01 is after the roadmap's end, 2027-01-08",
        );
    });

    it('refuses a split on or before the roadmap start', async () => {
        expect(await splitSentence({ split: [day(2026, 1, 5), day(2026, 3, 30)] })).toBe(
            "--split 2026-01-05 is on or before the roadmap's start, 2026-01-05",
        );
        expect(await splitSentence({ split: [day(2025, 12, 1)] })).toBe(
            "--split 2025-12-01 is on or before the roadmap's start, 2026-01-05",
        );
    });

    it('checks the dates before parsing or laying anything out', async () => {
        // A source that would not parse: the date error still comes first.
        expect(
            await splitSentence({ split: [day(2026, 9, 28), day(2026, 3, 30)] }, 'not a roadmap'),
        ).toMatch(/must be ascending/);
    });
});

describe('split: a piece with no items', () => {
    /** One early item, then a late milestone that keeps the axis long. */
    const LATE = `nowline v1

roadmap r "Late" start:2026-01-05

swimlane a "Alpha"
  item a1 "Early" duration:4w

milestone m1 "Launch" date:2026-12-01
`;

    it('says so through onNotice, not as an error, naming the piece', async () => {
        const notices: string[] = [];
        pagedCalls.pptx.length = 0;
        const bytes = await exportDocument(
            LATE,
            'pptx',
            await inputs({
                split: [day(2026, 5, 4), day(2026, 9, 7)],
                minTextSize: 1,
                strict: true,
                onNotice: (message) => notices.push(message),
            }),
            host,
        );
        expect(bytes).toBeInstanceOf(Uint8Array);
        // The first piece holds the item; the other two hold none.
        expect(notices).toContain(
            '--split piece 2026-05-04 to 2026-09-06 has no items; only the axis and lanes are drawn.',
        );
        expect(notices.filter((n) => n.includes('has no items'))).toHaveLength(2);
        // No unsplit wording: a piece is not a `--from` or `--until` that cuts everything.
        expect(
            notices.some(
                (n) => n.includes('leave out every item') || n.includes('after every item'),
            ),
        ).toBe(false);
        expect(slideCount(bytes)).toBe(3);
    }, 60_000);

    it('does not say it for a roadmap with no items at all', async () => {
        const notices: string[] = [];
        await exportDocument(
            `nowline v1\n\nroadmap r "Empty" start:2026-01-05\n\nswimlane a "Alpha"\n\nmilestone m "End" date:2026-12-01\n`,
            'pptx',
            await inputs({
                split: [day(2026, 5, 4)],
                minTextSize: 1,
                onNotice: (message) => notices.push(message),
            }),
            host,
        );
        expect(notices.filter((n) => n.includes('has no items'))).toEqual([]);
    }, 60_000);
});
