import { describe, expect, it } from 'vitest';
import {
    BLANK_MARGIN_PT,
    MarginParseError,
    PPTX_MARGIN_NAMES,
    parseMargin,
    resolveMargin,
} from '../src/margins.js';
import {
    fitContent,
    PageSizeParseError,
    parsePageSize,
    presetDimensions,
    presetNames,
    resolvePage,
    validateMargin,
} from '../src/pdf-page.js';
import {
    namedMarginFractions,
    parsePageSizeFor,
    parsePptxPageSize,
    pptxSlideSize,
    slideLayoutsFor,
    toPdfPageSize,
    toPptxPageSize,
} from '../src/pptx-page.js';
import type { MarginSides, PageSize, PdfLength, PptxPageSize } from '../src/types.js';
import { lengthToPoints } from '../src/units.js';

// specs/paged-export.md D5: one length grammar, format-aware page sizes, and
// margins of 1 to 4 lengths or a named PowerPoint margin.

const IN = 72;

/** A parsed size as points: the PDF preset table, or the slide geometry. */
function sizePoints(format: 'pdf' | 'pptx', input: string): [number, number] | 'content' {
    const size = parsePageSizeFor(format, input);
    if (size.kind === 'content') return 'content';
    if (format === 'pptx') {
        const slide = pptxSlideSize(size as Exclude<PptxPageSize, { kind: 'content' }>);
        return [slide.widthPt, slide.heightPt];
    }
    if (size.kind === 'preset') {
        const { widthPt, heightPt } = presetDimensions(size.name as never);
        return [widthPt, heightPt];
    }
    if (size.kind === 'custom') return [lengthToPoints(size.width), lengthToPoints(size.height)];
    throw new Error(`unexpected ${size.kind}`);
}

function sides(top: number, right: number, bottom: number, left: number): MarginSides {
    return { top, right, bottom, left };
}

describe('D5 forms', () => {
    // [input, width pt, height pt]; `content` has no size.
    const PDF: [string, number, number][] = [
        ['letter', 612, 792],
        ['LEGAL', 612, 1008],
        ['tabloid', 792, 1224],
        ['ledger', 1224, 792],
        ['8.5x11in', 612, 792],
        ['8.5inx11in', 612, 792],
        ['612x792pt', 612, 792],
        ['816x1056px', 612, 792],
        ['816pxx1056px', 612, 792],
    ];
    it.each(PDF)('pdf --page-size %s is %s x %s pt', (input, w, h) => {
        expect(sizePoints('pdf', input)).toEqual([w, h]);
    });

    it('pdf takes content, the ISO presets and metric WxH', () => {
        expect(sizePoints('pdf', 'content')).toBe('content');
        expect(sizePoints('pdf', ' Content ')).toBe('content');
        for (const name of presetNames()) expect(parsePageSize(name).kind).toBe('preset');
        const [w, h] = sizePoints('pdf', '210x297mm') as [number, number];
        expect(w).toBeCloseTo(595.276, 3);
        expect(h).toBeCloseTo(841.89, 2);
    });

    const PPTX: [string, number, number][] = [
        ['widescreen', 960, 540],
        ['16:9', 960, 540],
        ['standard', 720, 540],
        ['4:3', 720, 540],
        ['16:10', 864, 540],
        ['google', 720, 405],
        ['GOOGLE', 720, 405],
        ['3:2', 810, 540],
        ['3:4', 405, 540],
        ['1.5', 810, 540],
        ['1', 540, 540],
        ['2.35:1', 1269, 540],
        ['10x7.5in', 720, 540],
        ['13.333x7.5in', 13.333 * IN, 540],
        ['7.5x10in', 540, 720],
        ['1280x720px', 960, 540],
    ];
    it.each(PPTX)('pptx --page-size %s is %s x %s pt', (input, w, h) => {
        const [width, height] = sizePoints('pptx', input) as [number, number];
        expect(width).toBeCloseTo(w, 9);
        expect(height).toBeCloseTo(h, 9);
    });

    it('16:9 and 4:3 are exactly widescreen and standard, so the default slide is 12,192,000 EMU wide', () => {
        expect(sizePoints('pptx', '16:9')).toEqual([960, 540]);
        expect(sizePoints('pptx', '4:3')).toEqual([720, 540]);
        expect(960 * 12700).toBe(12_192_000);
    });

    it('pptx takes content, and keeps the ratio as written', () => {
        expect(parsePptxPageSize('content')).toEqual({ kind: 'content' });
        expect(parsePptxPageSize('3:2')).toEqual({ kind: 'ratio', width: 3, height: 2 });
        expect(parsePptxPageSize('1.43')).toEqual({ kind: 'ratio', width: 1.43, height: 1 });
        expect(parsePptxPageSize('Widescreen')).toEqual({ kind: 'preset', name: 'widescreen' });
    });

    it('only google follows Google Slides layouts', () => {
        expect(slideLayoutsFor(parsePptxPageSize('google'))).toBe('google');
        expect(slideLayoutsFor(parsePptxPageSize('10x5.625in'))).toBe('office');
        expect(slideLayoutsFor(parsePptxPageSize('16:9'))).toBe('office');
    });

    const MARGINS: [string, MarginSides][] = [
        ['0.5in', sides(36, 36, 36, 36)],
        ['36', sides(36, 36, 36, 36)],
        ['0', sides(0, 0, 0, 0)],
        ['0in', sides(0, 0, 0, 0)],
        ['48px', sides(36, 36, 36, 36)],
        ['1in,0.5in', sides(72, 36, 72, 36)],
        ['1in, 0.5in', sides(72, 36, 72, 36)],
        ['1in,0.5in,0.75in', sides(72, 36, 54, 36)],
        ['1in,0.5in,0.75in,0.25in', sides(72, 36, 54, 18)],
        ['1in 0.5in', sides(72, 36, 72, 36)],
        ['1in 0.5in 0.75in 0.25in', sides(72, 36, 54, 18)],
        ['72pt,0.5in,96px,0', sides(72, 36, 72, 0)],
        ['  0.5IN  ', sides(36, 36, 36, 36)],
    ];
    it.each(MARGINS)('--margin %s', (input, expected) => {
        expect(parseMargin(input, 'pdf')).toEqual(expected);
        expect(parseMargin(input, 'pptx')).toEqual(expected);
    });

    it('a number is points on every side', () => {
        expect(parseMargin(36, 'pdf')).toEqual(sides(36, 36, 36, 36));
        expect(parseMargin(0, 'pptx')).toEqual(sides(0, 0, 0, 0));
    });

    it('pptx takes the named margins, case-insensitively', () => {
        for (const name of PPTX_MARGIN_NAMES) {
            expect(parseMargin(name, 'pptx')).toBe(name);
            expect(parseMargin(name.toUpperCase(), 'pptx')).toBe(name);
        }
    });
});

describe('everything main accepted parses to the same points', () => {
    // Frozen copies of main's parsers at 93d9c821: `parsePageSize` in
    // export-core and `parseMargin` in @nowline/config, so this test keeps
    // checking compatibility however the live code changes.
    const MAIN_UNITS: Record<string, number> = { pt: 1, in: 72, mm: 72 / 25.4, cm: 72 / 2.54 };
    const MAIN_PRESETS: Record<string, [number, number]> = Object.fromEntries(
        presetNames().map((name) => {
            const { widthPt, heightPt } = presetDimensions(name);
            return [name, [widthPt, heightPt]];
        }),
    );
    function mainLength(text: string): number {
        const match = /^(-?\d+(?:\.\d+)?)([a-z]+)$/i.exec(text.trim());
        if (!match) throw new Error('no');
        const unit = match[2].toLowerCase();
        const value = Number(match[1]);
        if (!(unit in MAIN_UNITS) || value <= 0) throw new Error('no');
        return value * MAIN_UNITS[unit];
    }
    function mainPageSize(input: string): [number, number] | 'content' {
        const lower = input.trim().toLowerCase();
        if (lower === 'content') return 'content';
        if (lower in MAIN_PRESETS) return MAIN_PRESETS[lower];
        const match = /^(\d+(?:\.\d+)?)([a-z]+)?x(\d+(?:\.\d+)?)([a-z]+)$/i.exec(lower);
        if (!match) throw new Error('no');
        const [, w, wUnit, h, hUnit] = match;
        if (wUnit !== undefined && wUnit !== hUnit) throw new Error('no');
        return [mainLength(`${w}${hUnit}`), mainLength(`${h}${hUnit}`)];
    }
    function mainMargin(raw: string | number): number {
        if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) return raw;
        const text = String(raw);
        if (/^\d+(?:\.\d+)?$/.test(text)) return Number(text);
        return mainLength(text);
    }

    const PAGE_SIZES = [
        ...presetNames(),
        ...presetNames().map((name) => name.toUpperCase()),
        'content',
        'CONTENT',
        ' letter ',
        '8.5x11in',
        '8.5X11IN',
        '8.5inx11in',
        '11x17in',
        '210x297mm',
        '210mmx297mm',
        '297x420mm',
        '21x29.7cm',
        '21cmx29.7cm',
        '612x792pt',
        '595.28x841.89pt',
        '13.333x7.5in',
        '10x7.5in',
        '56x56in',
        '1x1in',
    ];
    it.each(PAGE_SIZES)('pdf --page-size %s', (input) => {
        expect(sizePoints('pdf', input)).toEqual(mainPageSize(input));
    });

    it.each(PAGE_SIZES.filter((size) => /x/i.test(size) || /content/i.test(size)))(
        'pptx --page-size %s (WxH and content; pptx took no other forms that remain)',
        (input) => {
            expect(sizePoints('pptx', input)).toEqual(mainPageSize(input));
        },
    );

    const MARGIN_INPUTS: (string | number)[] = [
        '36',
        '0',
        '0.5',
        '12.75',
        '36pt',
        '0.5in',
        '0.5IN',
        '1in',
        '12mm',
        '12.7mm',
        '1cm',
        '2.54cm',
        ' 0.5in ',
        36,
        0,
        12.5,
    ];
    it.each(MARGIN_INPUTS)('--margin %s', (input) => {
        const points = mainMargin(input);
        for (const format of ['pdf', 'pptx'] as const) {
            expect(parseMargin(input, format)).toEqual(sides(points, points, points, points));
        }
    });
});

describe('named margins', () => {
    const slide = (input: string) => {
        const size = parsePptxPageSize(input) as Exclude<PptxPageSize, { kind: 'content' }>;
        return { page: pptxSlideSize(size), layouts: slideLayoutsFor(size) };
    };
    const inches = (m: MarginSides) => ({
        top: m.top / IN,
        right: m.right / IN,
        bottom: m.bottom / IN,
        left: m.left / IN,
    });

    it('blank is 0.5 in on every side at every size', () => {
        for (const size of ['16:9', '4:3', 'google', '3:2', '20x10in']) {
            const { page, layouts } = slide(size);
            expect(resolveMargin('blank', page, layouts)).toEqual(sides(36, 36, 36, 36));
        }
        expect(BLANK_MARGIN_PT).toBe(36);
    });

    it('16:9 matches the PowerPoint deck, in EMU', () => {
        const { page, layouts } = slide('16:9');
        const emu = (m: MarginSides) => [m.top, m.right, m.bottom, m.left].map((v) => v * 12700);
        const tc = emu(resolveMargin('title-and-content', page, layouts));
        expect(tc.map(Math.round)).toEqual([1_825_625, 838_200, 681_037, 838_200]);
        const to = emu(resolveMargin('title-only', page, layouts));
        expect(to.map(Math.round)).toEqual([1_690_688, 838_200, 501_650, 838_200]);
        // D5's inches: 2.00 / 0.92 / 0.74 and 1.85 / 0.92 / 0.55.
        const tcIn = inches(resolveMargin('title-and-content', page, layouts));
        expect(tcIn.top).toBeCloseTo(2.0, 2);
        expect(tcIn.left).toBeCloseTo(0.92, 2);
        expect(tcIn.bottom).toBeCloseTo(0.74, 2);
        const toIn = inches(resolveMargin('title-only', page, layouts));
        expect(toIn.top).toBeCloseTo(1.85, 2);
        expect(toIn.bottom).toBeCloseTo(0.55, 2);
    });

    it('4:3 uses the same fractions: 628,650 EMU from each side of 9,144,000', () => {
        const { page, layouts } = slide('4:3');
        const margin = resolveMargin('title-and-content', page, layouts);
        expect(Math.round(margin.left * 12700)).toBe(628_650);
        expect(Math.round(margin.right * 12700)).toBe(628_650);
        expect(margin.top).toBeCloseTo((1_825_625 / 6_858_000) * 540, 9);
        expect(margin.bottom).toBeCloseTo((681_037 / 6_858_000) * 540, 9);
    });

    it('google uses Google Slides layouts, in EMU', () => {
        const { page, layouts } = slide('google');
        expect(layouts).toBe('google');
        const emu = (m: MarginSides) =>
            [m.top, m.right, m.bottom, m.left].map((v) => Math.round(v * 12700));
        expect(emu(resolveMargin('title-and-content', page, layouts))).toEqual([
            1_152_475, 311_700, 574_625, 311_700,
        ]);
        expect(emu(resolveMargin('title-only', page, layouts))).toEqual([
            1_017_725, 311_700, 480_283, 311_700,
        ]);
    });

    it('a 10x5.625in slide that is not named google uses the PowerPoint fractions', () => {
        const { page, layouts } = slide('10x5.625in');
        const margin = resolveMargin('title-only', page, layouts);
        expect(margin.left).toBeCloseTo((838_200 / 12_192_000) * 720, 9);
    });

    it('exposes the fractions', () => {
        expect(namedMarginFractions('title-and-content', 'office').left).toBeCloseTo(0.06875, 9);
        expect(namedMarginFractions('title-only', 'google').top).toBeCloseTo(0.1979, 4);
    });

    it('sides pass through', () => {
        const m = sides(1, 2, 3, 4);
        expect(resolveMargin(m, { widthPt: 100, heightPt: 100 })).toBe(m);
    });
});

describe('four-sided page geometry', () => {
    const letter: PageSize = { kind: 'preset', name: 'letter' };

    it('a content page adds each side', () => {
        const page = resolvePage({
            pageSize: { kind: 'content' },
            orientation: 'auto',
            contentWidthPt: 100,
            contentHeightPt: 50,
            margin: sides(10, 20, 30, 40),
        });
        expect([page.widthPt, page.heightPt]).toEqual([160, 90]);
        const fit = fitContent({
            page,
            contentWidthPt: 100,
            contentHeightPt: 50,
            margin: sides(10, 20, 30, 40),
        });
        expect(fit).toEqual({ factor: 1, offsetX: 40, offsetY: 10 });
    });

    it('a fixed page centers the content inside the margins', () => {
        const page = resolvePage({
            pageSize: toPdfPageSize(letter),
            orientation: 'portrait',
            contentWidthPt: 100,
            contentHeightPt: 100,
            margin: sides(72, 36, 0, 0),
        });
        const fit = fitContent({
            page,
            contentWidthPt: 100,
            contentHeightPt: 100,
            margin: sides(72, 36, 0, 0),
        });
        expect(fit.factor).toBe(1);
        expect(fit.offsetX).toBe(0 + (612 - 36 - 100) / 2);
        expect(fit.offsetY).toBe(72 + (792 - 72 - 100) / 2);
    });

    it('one-value margins give the bits they always did', () => {
        for (const name of presetNames()) {
            const page = resolvePage({
                pageSize: { kind: 'preset', name },
                orientation: 'auto',
                contentWidthPt: 1234.5,
                contentHeightPt: 678.9,
                margin: 36,
            });
            const fit = fitContent({
                page,
                contentWidthPt: 1234.5,
                contentHeightPt: 678.9,
                margin: sides(36, 36, 36, 36),
            });
            // main: printable = page − 2 × margin; offset = margin + (printable − scaled) / 2.
            const pw = page.widthPt - 2 * 36;
            const ph = page.heightPt - 2 * 36;
            const factor = Math.min(pw / 1234.5, ph / 678.9, 1);
            expect(fit.factor).toBe(factor);
            expect(fit.offsetX).toBe(36 + (pw - 1234.5 * factor) / 2);
            expect(fit.offsetY).toBe(36 + (ph - 678.9 * factor) / 2);
        }
    });

    it('validateMargin checks each axis on its own', () => {
        const page = { widthPt: 612, heightPt: 792 };
        expect(() => validateMargin(sides(0, 306, 0, 305), page)).not.toThrow();
        expect(() => validateMargin(sides(0, 306, 0, 306), page)).toThrow(
            'margins (top 0, right 306, bottom 0, left 306 pt) consume the entire 612x792pt page',
        );
        expect(() => validateMargin(sides(400, 0, 392, 0), page)).toThrow(/consume the entire/);
        expect(() => validateMargin(306, page)).toThrow(
            'margin 306pt consumes the entire 612x792pt page',
        );
        expect(() => validateMargin(sides(-1, 0, 0, 0), page)).toThrow(/non-negative/);
    });
});

describe('errors', () => {
    const PDF_FORMS =
        'Expected letter (default), legal, tabloid, ledger, a1-a5, b3-b5, content, or WxH with a unit (8.5x11in, 210x297mm).';
    const PPTX_FORMS =
        'Expected widescreen (16:9), standard (4:3), 16:10, google, a ratio like 3:2, WxH with a unit, or content.';

    it.each(['16:9', '1.43', 'widescreen', 'google', 'standard', 'huge', '8.5'])(
        'pdf rejects %s, listing the PDF forms',
        (input) => {
            expect(() => parsePageSize(input)).toThrow(
                `invalid page size "${input}" for pdf. ${PDF_FORMS}`,
            );
        },
    );

    it.each(['letter', 'A4', 'ledger', 'huge', '16/9'])(
        'pptx rejects %s, listing the pptx forms',
        (input) => {
            expect(() => parsePptxPageSize(input)).toThrow(
                `invalid page size "${input}" for pptx. ${PPTX_FORMS}`,
            );
        },
    );

    it('carries the format and forms on the error', () => {
        try {
            parsePptxPageSize('letter');
            expect.fail('expected throw');
        } catch (err) {
            expect(err).toBeInstanceOf(PageSizeParseError);
            expect((err as PageSizeParseError).format).toBe('pptx');
            expect((err as PageSizeParseError).forms?.[0]).toBe('widescreen (16:9)');
        }
    });

    it('keeps the 1 to 56 in slide limit', () => {
        expect(() => parsePptxPageSize('60x10in')).toThrow(
            'invalid page size "60x10in" for pptx: the slide would be 60x10in; each side must be 1 to 56 in',
        );
        expect(() => parsePptxPageSize('8:1')).toThrow(
            /would be 60x7.5in; each side must be 1 to 56 in/,
        );
        expect(() => parsePptxPageSize('0.1')).toThrow(/each side must be 1 to 56 in/);
        expect(parsePptxPageSize('56x56in').kind).toBe('custom');
        expect(parsePptxPageSize('7.4:1').kind).toBe('ratio');
    });

    it('rejects a ratio with a zero side', () => {
        expect(() => parsePptxPageSize('0:9')).toThrow(/both sides of a ratio must be positive/);
        expect(() => parsePptxPageSize('16:0')).toThrow(/both sides of a ratio must be positive/);
    });

    it('keeps the mixed-unit and length errors', () => {
        expect(() => parsePageSize('8.5inx11mm')).toThrow(/mixed units/);
        expect(() => parsePptxPageSize('10inx7.5mm')).toThrow(/mixed units/);
        expect(() => parsePageSize('8.5x11em')).toThrow(/unknown unit "em"/);
        expect(() => parsePageSize('0x11in')).toThrow(/must be positive/);
    });

    it('converts a parsed size across formats only when it is a form of both', () => {
        const ratio: PageSize = { kind: 'ratio', width: 16, height: 9 };
        expect(() => toPdfPageSize(ratio)).toThrow(/for pdf\. Expected letter/);
        expect(() => toPdfPageSize({ kind: 'preset', name: 'google' })).toThrow(/"google" for pdf/);
        expect(() => toPptxPageSize({ kind: 'preset', name: 'a4' })).toThrow(/"a4" for pptx/);
        const custom: PageSize = {
            kind: 'custom',
            width: { value: 10, unit: 'in' } as PdfLength,
            height: { value: 7.5, unit: 'in' } as PdfLength,
        };
        expect(toPdfPageSize(custom)).toBe(custom);
        expect(toPptxPageSize(custom)).toBe(custom);
    });

    const MARGIN_ERRORS: [string, 'pdf' | 'pptx', string][] = [
        ['title-only', 'pdf', 'title-only is a PowerPoint margin; pdf takes 1 to 4 lengths'],
        ['blank', 'pdf', 'blank is a PowerPoint margin'],
        ['1in,1in,1in,1in,1in', 'pdf', 'expected 1 to 4 lengths, got 5'],
        ['1in,,1in', 'pdf', 'empty length between commas'],
        ['1in,', 'pdf', 'empty length between commas'],
        ['-1in', 'pdf', 'invalid length "-1in": must not be negative'],
        ['1in,-2pt', 'pdf', 'invalid length "-2pt": must not be negative'],
        ['36em', 'pdf', 'unknown unit "em"; expected one of pt, in, mm, cm, px'],
        [
            'wide',
            'pdf',
            'invalid length "wide": expected a number with a unit (pt, in, mm, cm, px) or a bare number of points',
        ],
        [
            'title',
            'pptx',
            'invalid length "title": expected a number with a unit (pt, in, mm, cm, px) or a bare number of points; PowerPoint also takes blank, title-and-content, title-only',
        ],
        ['', 'pdf', 'empty margin'],
        ['1in,0.5in 0.75in', 'pdf', 'invalid length "0.5in 0.75in"'],
    ];
    it.each(MARGIN_ERRORS)('--margin %j for %s: %s', (input, format, message) => {
        expect(() => parseMargin(input, format)).toThrow(MarginParseError);
        expect(() => parseMargin(input, format)).toThrow(message);
    });

    it('rejects a negative or non-finite number', () => {
        expect(() => parseMargin(-1, 'pdf')).toThrow(/non-negative number of points/);
        expect(() => parseMargin(Number.NaN, 'pptx')).toThrow(/non-negative number of points/);
    });
});
