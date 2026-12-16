// `RenderInputs.from` at the kernel (specs/render-from.md D3, D7, D8, D11):
// the drawn formats start at the date, the others refuse it, a bound after the
// cutoff or the axis's end is a typed error, one after every item is a notice,
// a stage laid out without it isn't exported with it, and the paged path takes
// a list of windows into one pdf or pptx under one scale.

import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { createNowlineServices } from '@nowline/core';
import {
    describeStartBoundAfterCutoff,
    describeStartBoundAfterEnd,
    type ExportFormat,
    exportDocument,
    exportStaged,
    exportStagedWindows,
    type RenderInputs,
    type RenderWindow,
    StartBoundAfterCutoffError,
    StartBoundAfterEndError,
    UNTIL_FORMATS,
    untilFormatMessage,
    WINDOW_FORMATS,
    windowFormatMessage,
} from '@nowline/export';
import { planPages } from '@nowline/export-core';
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

const SOURCE_PATH = path.resolve('/nowline-from/from.nowline');

/** Two lanes of 4-week items, a year long, so a window narrows the axis a lot. */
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

const FROM = new Date(Date.UTC(2026, 5, 1));
const TODAY = new Date(Date.UTC(2026, 0, 12));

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

async function svgWidth(extra: Partial<RenderInputs>, source = SOURCE): Promise<number> {
    const svg = text(await exportDocument(source, 'svg', await inputs(extra), host));
    return Number(/<svg[^>]* width="([\d.]+)"/.exec(svg)?.[1]);
}

async function errorOf(run: () => Promise<unknown>): Promise<unknown> {
    return run().then(
        () => undefined,
        (e: unknown) => e,
    );
}

describe('the window formats', () => {
    it('keeps UNTIL_FORMATS as the one list and words each option', () => {
        expect(UNTIL_FORMATS).toBe(WINDOW_FORMATS);
        expect([...WINDOW_FORMATS]).toEqual(['svg', 'png', 'pdf', 'pptx', 'html']);
        expect(windowFormatMessage('from', 'xlsx')).toBe(
            '--from applies to svg, png, pdf, pptx and html, not xlsx.',
        );
        expect(windowFormatMessage('until', 'xlsx')).toBe(untilFormatMessage('xlsx'));
        expect(untilFormatMessage('xlsx')).toBe(
            '--until applies to svg, png, pdf, pptx and html, not xlsx.',
        );
    });
});

describe('RenderInputs.from', () => {
    it('narrows the svg canvas, and --until beside it narrows it further', async () => {
        const full = await svgWidth({});
        const from = await svgWidth({ from: FROM });
        const window = await svgWidth({ from: FROM, until: new Date(Date.UTC(2026, 7, 31)) });
        expect(from).toBeLessThan(full);
        expect(window).toBeLessThan(from);
    });

    // One test per format: a windowed and a plain render each, so a slow runner
    // (macOS CI) stays inside the per-test budget.
    it.each([...WINDOW_FORMATS])(
        'starts %s at the date',
        async (format) => {
            const bytes = await exportDocument(SOURCE, format, await inputs({ from: FROM }), host);
            const plain = await exportDocument(SOURCE, format, await inputs(), host);
            expect(bytes.length).toBeGreaterThan(0);
            expect(Buffer.from(bytes).equals(Buffer.from(plain))).toBe(false);
        },
        30_000,
    );

    it('is byte-identical to no start bound on or before the natural start', async () => {
        const plain = await exportDocument(SOURCE, 'svg', await inputs(), host);
        for (const from of [new Date(Date.UTC(2026, 0, 5)), new Date(Date.UTC(2025, 5, 1))]) {
            const same = await exportDocument(SOURCE, 'svg', await inputs({ from }), host);
            expect(text(same)).toBe(text(plain));
        }
    });

    it.each(['xlsx', 'msproj', 'mermaid', 'json'] as ExportFormat[])(
        'refuses %s, naming the drawn formats',
        async (format) => {
            await expect(
                exportDocument(SOURCE, format, await inputs({ from: FROM }), host),
            ).rejects.toThrow(`--from applies to svg, png, pdf, pptx and html, not ${format}.`);
            // `nowline` is no ExportFormat the kernel exports, but a surface can
            // pass any string through the format gate's message.
            expect(windowFormatMessage('from', format)).toBe(
                `--from applies to svg, png, pdf, pptx and html, not ${format}.`,
            );
        },
    );

    it('refuses a window in a window-less format through windows too', async () => {
        await expect(
            exportDocument(SOURCE, 'xlsx', await inputs(), host, [{ from: FROM }]),
        ).rejects.toThrow('--from applies to svg, png, pdf, pptx and html, not xlsx.');
        await expect(
            exportDocument(SOURCE, 'svg', await inputs(), host, [{ from: FROM }, { until: FROM }]),
        ).rejects.toThrow(/several windows fill the pages of pdf and pptx, not svg/);
    });

    it('throws StartBoundAfterEndError after the roadmap end, saying the last day', async () => {
        const err = await errorOf(async () =>
            exportDocument(
                SOURCE,
                'svg',
                await inputs({ from: new Date(Date.UTC(2028, 2, 1)) }),
                host,
            ),
        );
        expect(err).toBeInstanceOf(StartBoundAfterEndError);
        const message = describeStartBoundAfterEnd(err as StartBoundAfterEndError);
        // 26 weeks of 2 x 13 four-week items from Monday 2026-01-05 end Sunday 2027-01-03.
        expect(message).toMatch(/^--from 2028-03-01 is after the roadmap's end, 20\d\d-\d\d-\d\d$/);
        expect(message).toBe(
            `--from 2028-03-01 is after the roadmap's end, ${(err as StartBoundAfterEndError).end.toISOString().slice(0, 10)}`,
        );
    });

    it('throws StartBoundAfterCutoffError before parsing or layout', async () => {
        const from = new Date(Date.UTC(2026, 6, 1));
        const until = new Date(Date.UTC(2026, 5, 30));
        // A source that fails validation: the bound check comes first.
        for (const source of [SOURCE, 'not a roadmap']) {
            const err = await errorOf(async () =>
                exportDocument(source, 'svg', await inputs({ from, until }), host),
            );
            expect(err).toBeInstanceOf(StartBoundAfterCutoffError);
            expect(describeStartBoundAfterCutoff(err as StartBoundAfterCutoffError)).toBe(
                '--from 2026-07-01 is after --until 2026-06-30',
            );
        }
        // Equal bounds draw one day.
        const day = await exportDocument(
            SOURCE,
            'svg',
            await inputs({ from: FROM, until: FROM }),
            host,
        );
        expect(day.length).toBeGreaterThan(0);
        // The windows list is checked the same way.
        const listed = await errorOf(async () =>
            exportDocument(SOURCE, 'pdf', await inputs(), host, [{ from, until }]),
        );
        expect(listed).toBeInstanceOf(StartBoundAfterCutoffError);
    });

    describe('the every-item notice', () => {
        // Four items end by early March; a milestone keeps the axis running to December.
        const LATE = `nowline v1

roadmap r "Late" start:2026-01-05

milestone ship "Ship" date:2026-12-01

swimlane a "A"
  item one duration:4w
  item two duration:4w
`;

        it('goes through onNotice only, so strict leaves it alone', async () => {
            const notices: string[] = [];
            const warnings: string[] = [];
            await exportDocument(
                LATE,
                'svg',
                await inputs({
                    from: new Date(Date.UTC(2026, 10, 1)),
                    strict: true,
                    onNotice: (m) => notices.push(m),
                    onWarning: (m) => warnings.push(m),
                }),
                host,
            );
            expect(notices).toEqual([
                "--from 2026-11-01 is after every item's end; only the axis and lanes are drawn.",
            ]);
            expect(warnings).toEqual([]);

            const quiet: string[] = [];
            await exportDocument(
                SOURCE,
                'svg',
                await inputs({ from: FROM, onNotice: (m) => quiet.push(m) }),
                host,
            );
            expect(quiet).toEqual([]);
        });

        it('says one notice, naming both bounds, when the pair leaves out every item', async () => {
            const notices: string[] = [];
            await exportDocument(
                LATE,
                'svg',
                await inputs({
                    from: new Date(Date.UTC(2026, 9, 1)),
                    until: new Date(Date.UTC(2026, 10, 30)),
                    onNotice: (m) => notices.push(m),
                }),
                host,
            );
            expect(notices).toEqual([
                '--from 2026-10-01 and --until 2026-11-30 leave out every item; only the axis and lanes are drawn.',
            ]);
        });

        it('keeps the until notice when only until cuts', async () => {
            const notices: string[] = [];
            await exportDocument(
                `nowline v1

roadmap r "Early" start:2026-01-05

anchor later date:2026-03-02

swimlane a "A"
  item first after:later duration:2w
`,
                'svg',
                await inputs({
                    until: new Date(Date.UTC(2026, 0, 15)),
                    onNotice: (m) => notices.push(m),
                }),
                host,
            );
            expect(notices).toEqual([
                "--until 2026-01-15 is before every item's start; only the axis and lanes are drawn.",
            ]);
        });
    });

    it('refuses a stage laid out without it, and one with a different date', async () => {
        const services = createNowlineServices();
        const stage = async (from?: Date) => {
            const base = await inputs(from ? { from } : {});
            const result = await stageRoadmap({
                source: SOURCE,
                sourcePath: SOURCE_PATH,
                services,
                readSource: (p) => fs.readFile(p, 'utf-8'),
                layout: base,
            });
            if (result.kind !== 'staged') throw new Error('did not stage');
            return result;
        };
        const plain = await stage();
        const windowed = await stage(FROM);
        await expect(
            exportStaged(plain, 'svg', await inputs({ from: FROM }), host),
        ).rejects.toThrow(/different from/);
        await expect(
            exportStaged(
                windowed,
                'svg',
                await inputs({ from: new Date(Date.UTC(2026, 5, 2)) }),
                host,
            ),
        ).rejects.toThrow(/different from/);
        await expect(exportStaged(windowed, 'svg', await inputs(), host)).rejects.toThrow(
            /different from/,
        );
        await expect(
            exportStaged(windowed, 'svg', await inputs({ from: FROM }), host),
        ).resolves.toBeInstanceOf(Uint8Array);
        expect(windowed.model.cut?.left).toBeDefined();
        expect(plain.model.cut).toBeUndefined();

        // Paging reads the windowed model unchanged: its width fit is no smaller
        // (width only, as `split: false` asks, so the height of a model never counts).
        const pageFit = (width: number, height: number) =>
            planPages({
                format: 'pptx',
                contentWidthPx: width,
                contentHeightPx: height,
                printableWidthPt: 720,
                printableHeightPt: 400,
                ptPerPx: 0.75,
                split: false,
                countPages: () => 1,
            });
        expect(pageFit(windowed.model.width, windowed.model.height).scale).toBeGreaterThanOrEqual(
            pageFit(plain.model.width, plain.model.height).scale,
        );
        expect(windowed.model.width).toBeLessThan(plain.model.width);
    });
});

// ---- Several windows, one file (D11) -----------------------------------------

/** Three pieces that meet: the first quarter, the middle of the year, the tail. */
const THREE: RenderWindow[] = [
    { until: new Date(Date.UTC(2026, 2, 29)) },
    { from: new Date(Date.UTC(2026, 2, 30)), until: new Date(Date.UTC(2026, 8, 27)) },
    { from: new Date(Date.UTC(2026, 8, 28)) },
];

/** Which sides of the window a page draws a cut line on (`data-layer="cut"`; the left one says so). */
function cutOf(svg: string): 'none' | 'right' | 'left' | 'both' {
    const lines = svg.match(/<line [^>]*data-layer="cut"[^>]*>/g) ?? [];
    const left = lines.some((line) => line.includes('data-cut="left"'));
    const right = lines.some((line) => !line.includes('data-cut="left"'));
    return left && right ? 'both' : left ? 'left' : right ? 'right' : 'none';
}

function svgOf(svgs: string | readonly string[]): string[] {
    return typeof svgs === 'string' ? [svgs] : [...svgs];
}

function pageWidth(svg: string): number {
    return Number(/<svg[^>]* width="([\d.]+)"/.exec(svg)?.[1]);
}

/** The zip entry names of a pptx, in order. */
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

describe('windows: several pieces in one file', () => {
    it('puts a hand-built three-window list into one pptx under one scale, in order', async () => {
        pagedCalls.pptx.length = 0;
        const bytes = await exportDocument(
            SOURCE,
            'pptx',
            await inputs({ minTextSize: 1 }),
            host,
            THREE,
        );
        expect(pagedCalls.pptx).toHaveLength(1);
        const { svgs, options } = pagedCalls.pptx[0];
        const pages = svgOf(svgs);
        // The floor is out of the way (1 pt), so no window splits: a page each.
        expect(pages).toHaveLength(3);
        expect(slideCount(bytes)).toBe(3);
        // Window order: cut on the right only, on both sides, on the left only.
        expect(pages.map(cutOf)).toEqual(['right', 'both', 'left']);
        // Each page is as wide as its own window, so they differ.
        const widths = pages.map(pageWidth);
        expect(new Set(widths).size).toBe(3);

        // One scale: the smallest any window needs on its own.
        const mod = await vi.importActual<typeof import('../../export-pptx/dist/index.js')>(
            '../../export-pptx/dist/index.js',
        );
        const area = mod.slideGeometry({});
        if (!area) throw new Error('no slide area');
        const heights = pages.map((svg) => Number(/<svg[^>]* height="([\d.]+)"/.exec(svg)?.[1]));
        const own = pages.map((_, i) =>
            Math.min(
                area.printableWidthPt / (widths[i] * 0.75),
                area.printableHeightPt / (heights[i] * 0.75),
            ),
        );
        expect(Math.min(...own)).toBeLessThan(Math.max(...own));
        expect(options.pagedScale).toBeCloseTo(Math.min(...own), 9);
    }, 60_000);

    it('puts the same list into one pdf under one scale, in order', async () => {
        pagedCalls.pdf.length = 0;
        const bytes = await exportDocument(SOURCE, 'pdf', await inputs(), host, THREE);
        expect(Buffer.from(bytes).subarray(0, 5).toString()).toBe('%PDF-');
        expect(pagedCalls.pdf).toHaveLength(1);
        const { svgs, options } = pagedCalls.pdf[0];
        const pages = svgOf(svgs);
        // `pages` is not 'auto', so no window splits: a page each, in window order.
        expect(pages.map(cutOf)).toEqual(['right', 'both', 'left']);
        const widths = pages.map(pageWidth);
        expect(new Set(widths).size).toBe(3);

        // One scale: the smallest any window needs on its own (PDF never enlarges).
        const mod = await vi.importActual<typeof import('../../export-pdf/dist/index.js')>(
            '../../export-pdf/dist/index.js',
        );
        const heights = pages.map((svg) => Number(/<svg[^>]* height="([\d.]+)"/.exec(svg)?.[1]));
        // The widest window sets the page; its size is what the scale fits.
        const widest = widths.indexOf(Math.max(...widths));
        const area = mod.pdfPageGeometry(
            { width: widths[widest], height: heights[widest] },
            { pageSize: undefined },
        );
        const own = pages.map((_, i) =>
            Math.min(1, area.printableWidthPt / widths[i], area.printableHeightPt / heights[i]),
        );
        expect(Math.min(...own)).toBeLessThan(Math.max(...own));
        expect(options.pagedScale).toBeCloseTo(Math.min(...own), 9);
    }, 60_000);

    it('pages a pdf under pages:auto, each window at the one scale', async () => {
        pagedCalls.pdf.length = 0;
        // A small page, so the windows must shrink or split.
        await exportDocument(
            SOURCE,
            'pdf',
            await inputs({ pages: 'auto', pageSize: 'a5', orientation: 'portrait' }),
            host,
            THREE,
        );
        const { svgs, options } = pagedCalls.pdf[0];
        const pages = svgOf(svgs);
        expect(pages.length).toBeGreaterThanOrEqual(3);
        const sides = pages.map(cutOf);
        expect(sides[0]).toBe('right');
        expect(sides[sides.length - 1]).toBe('left');
        expect(typeof options.pagedScale).toBe('number');
        expect(options.pagedScale as number).toBeGreaterThan(0);
        // Window order holds across every page the windows take.
        const rank = { none: -1, right: 0, both: 1, left: 2 } as const;
        const ranks = sides.map((side) => rank[side]);
        expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
        expect(new Set(sides)).toEqual(new Set(['right', 'both', 'left']));
    }, 60_000);

    it.each(['pdf', 'pptx'] as const)(
        'draws a list of one window byte for byte as from and until do (%s)',
        async (format) => {
            const bounds = { from: THREE[1].from, until: THREE[1].until };
            const direct = await exportDocument(
                SOURCE,
                format,
                await inputs({ ...bounds, pages: 'auto' }),
                host,
            );
            const listed = await exportDocument(
                SOURCE,
                format,
                await inputs({ pages: 'auto' }),
                host,
                [bounds],
            );
            expect(Buffer.from(listed).equals(Buffer.from(direct))).toBe(true);

            // And the unwindowed render goes through the same list of one.
            const plain = await exportDocument(
                SOURCE,
                format,
                await inputs({ pages: 'auto' }),
                host,
            );
            const plainListed = await exportDocument(
                SOURCE,
                format,
                await inputs({ pages: 'auto' }),
                host,
                [{}],
            );
            expect(Buffer.from(plainListed).equals(Buffer.from(plain))).toBe(true);
        },
        60_000,
    );

    it('takes staged windows through exportStagedWindows and checks each against its window', async () => {
        const services = createNowlineServices();
        const stage = async (window: RenderWindow) => {
            const result = await stageRoadmap({
                source: SOURCE,
                sourcePath: SOURCE_PATH,
                services,
                readSource: (p) => fs.readFile(p, 'utf-8'),
                layout: { ...(await inputs()), ...window },
            });
            if (result.kind !== 'staged') throw new Error('did not stage');
            return result;
        };
        const stages = [await stage(THREE[0]), await stage(THREE[1])];
        const bytes = await exportStagedWindows(
            stages,
            'pptx',
            await inputs({ minTextSize: 1 }),
            host,
            THREE.slice(0, 2),
        );
        expect(slideCount(bytes)).toBe(2);
        // A stage that doesn't belong to its window, and a count that doesn't match.
        await expect(
            exportStagedWindows(stages, 'pptx', await inputs(), host, [THREE[1], THREE[0]]),
        ).rejects.toThrow(/different (from|until)/);
        await expect(
            exportStagedWindows(stages, 'pptx', await inputs(), host, THREE.slice(0, 1)),
        ).rejects.toThrow(/one staged roadmap per window/);
    }, 60_000);

    it('refuses several windows on a content-sized page', async () => {
        await expect(
            exportDocument(SOURCE, 'pdf', await inputs({ pageSize: 'content' }), host, THREE),
        ).rejects.toThrow(/content-sized page holds one window/);
    });
});

// ---- Paging reads the windowed model -----------------------------------------

describe('planPages on a windowed model', () => {
    it('gives a width fit no smaller than the full model', async () => {
        const services = createNowlineServices();
        const model = async (window: RenderWindow) => {
            const result = await stageRoadmap({
                source: SOURCE,
                sourcePath: SOURCE_PATH,
                services,
                readSource: (p) => fs.readFile(p, 'utf-8'),
                layout: { ...(await inputs()), ...window },
            });
            if (result.kind !== 'staged') throw new Error('did not stage');
            return result.model;
        };
        // Width fit only (`split: false`, one page), as the corpus check does.
        const widthFit = (m: Awaited<ReturnType<typeof model>>, format: 'pdf' | 'pptx') =>
            planPages({
                format,
                contentWidthPx: m.width,
                contentHeightPx: m.height,
                printableWidthPt: 720,
                printableHeightPt: 4000,
                ptPerPx: format === 'pdf' ? 1 : 0.75,
                maxScale: format === 'pdf' ? 1 : undefined,
                split: false,
                countPages: () => 1,
            }).scale;
        const full = await model({});
        for (const window of THREE) {
            const piece = await model(window);
            expect(piece.width).toBeLessThan(full.width);
            for (const format of ['pdf', 'pptx'] as const) {
                expect(widthFit(piece, format)).toBeGreaterThanOrEqual(widthFit(full, format));
            }
        }
    });
});
