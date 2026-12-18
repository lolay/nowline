import { describe, expect, it } from 'vitest';
import {
    BACKGROUND_SPEC,
    BACKGROUNDS,
    EXPORT_OPTION_SPECS,
    FROM_SPEC,
    minTextSizeSpec,
    type OptionLayer,
    PAGE_BREAK_SPEC,
    PDF_ORIENTATIONS,
    PDF_PAGES,
    pageOptionSpecs,
    rcLayer,
    resolveOptions,
    SPLIT_SPEC,
    UNTIL_SPEC,
} from '../src/index.js';

type Key = keyof typeof EXPORT_OPTION_SPECS;

const parse = <K extends Key>(key: K, raw: unknown) => EXPORT_OPTION_SPECS[key].parse(raw);
const PDF = pageOptionSpecs('pdf');
const PPTX = pageOptionSpecs('pptx');
const parsePage = (key: 'orientation' | 'margin', raw: unknown) =>
    (key === 'orientation' ? PDF.orientation?.parse : PDF.margin.parse)?.(raw);

describe('the export-only option specs', () => {
    it('map each option to its kebab-case config key, named as its flag', () => {
        expect(
            Object.fromEntries(Object.entries(EXPORT_OPTION_SPECS).map(([k, v]) => [k, v.rcKey])),
        ).toStrictEqual({
            format: 'format',
            fontSans: 'font-sans',
            fontMono: 'font-mono',
            headless: 'headless',
            useSystemFonts: 'use-system-fonts',
        });
    });

    it('read the page options from the format block', () => {
        const keys = (specs: object) =>
            Object.fromEntries(
                Object.entries(specs).map(([k, v]) => [k, (v as { rcKey?: string }).rcKey]),
            );
        expect(keys(PDF)).toStrictEqual({
            pageSize: 'pdf.page-size',
            orientation: 'pdf.orientation',
            margin: 'pdf.margin',
            pages: 'pdf.pages',
        });
        expect(keys(PPTX)).toStrictEqual({ pageSize: 'pptx.page-size', margin: 'pptx.margin' });
    });

    describe('orientation', () => {
        it('accepts every orientation, case-insensitively', () => {
            for (const orientation of PDF_ORIENTATIONS) {
                expect(parsePage('orientation', orientation.toUpperCase())).toEqual({
                    ok: true,
                    value: orientation,
                });
            }
        });

        it('reads an empty value as unset', () => {
            expect(parsePage('orientation', '')).toEqual({ ok: true, value: undefined });
        });

        it('rejects anything else and lists the accepted values', () => {
            expect(parsePage('orientation', 'sideways')).toEqual({
                ok: false,
                detail: 'must be an orientation',
                expected: PDF_ORIENTATIONS,
            });
            expect(parsePage('orientation', 3).ok).toBe(false);
        });
    });

    describe('pages', () => {
        const parsePages = (raw: unknown) => PDF.pages?.parse(raw);

        it('takes 1 as a number (YAML, MCP) or a string (the flag), and auto in any case', () => {
            expect(parsePages(1)).toEqual({ ok: true, value: 1 });
            expect(parsePages('1')).toEqual({ ok: true, value: 1 });
            expect(parsePages('auto')).toEqual({ ok: true, value: 'auto' });
            expect(parsePages('AUTO')).toEqual({ ok: true, value: 'auto' });
        });

        it('reads an empty value as unset', () => {
            expect(parsePages('')).toEqual({ ok: true, value: undefined });
        });

        it('rejects any other count and lists the accepted values', () => {
            for (const raw of [2, '2', 0, 'all', true]) {
                expect(parsePages(raw), String(raw)).toEqual({
                    ok: false,
                    detail: 'must be 1 or auto',
                    expected: PDF_PAGES,
                });
            }
        });

        it('is PDF only', () => {
            expect(PPTX.pages).toBeUndefined();
        });
    });

    describe('min-text-size', () => {
        const parse = (raw: unknown) => minTextSizeSpec('pptx').parse(raw);
        const expected = 'a size in points from 1 to 24, like 8 or 7.5pt';

        it('is read from the format block', () => {
            expect(minTextSizeSpec('pdf').rcKey).toBe('pdf.min-text-size');
            expect(minTextSizeSpec('pptx').rcKey).toBe('pptx.min-text-size');
        });

        it('takes points as a number (YAML, MCP) or a string, with or without pt', () => {
            expect(parse(8)).toEqual({ ok: true, value: 8 });
            expect(parse(7.5)).toEqual({ ok: true, value: 7.5 });
            expect(parse('8')).toEqual({ ok: true, value: 8 });
            expect(parse('7.5pt')).toEqual({ ok: true, value: 7.5 });
            expect(parse('1')).toEqual({ ok: true, value: 1 });
            expect(parse('24PT')).toEqual({ ok: true, value: 24 });
        });

        it('reads an empty value as unset', () => {
            expect(parse('')).toEqual({ ok: true, value: undefined });
        });

        it('rejects a size outside 1 to 24 or no size at all', () => {
            for (const raw of [0, 25, '0.5', '30', 'big', '8px', '-3', true, Number.NaN]) {
                expect(parse(raw), String(raw)).toEqual({ ok: false, detail: expected });
            }
        });
    });

    describe('margin', () => {
        const all = (points: number) => ({
            top: points,
            right: points,
            bottom: points,
            left: points,
        });

        it('reads a bare number or numeric string as points on every side', () => {
            expect(parsePage('margin', 36)).toEqual({ ok: true, value: all(36) });
            expect(parsePage('margin', '36')).toEqual({ ok: true, value: all(36) });
            expect(parsePage('margin', '0.5')).toEqual({ ok: true, value: all(0.5) });
            expect(parsePage('margin', 0)).toEqual({ ok: true, value: all(0) });
        });

        it('converts a length with a unit to points', () => {
            expect(parsePage('margin', '1in')).toEqual({ ok: true, value: all(72) });
            expect(parsePage('margin', '36pt')).toEqual({ ok: true, value: all(36) });
            expect(parsePage('margin', '48px')).toEqual({ ok: true, value: all(36) });
        });

        it('reads 1 to 4 lengths in CSS order', () => {
            expect(parsePage('margin', '1in,0.5in')).toEqual({
                ok: true,
                value: { top: 72, right: 36, bottom: 72, left: 36 },
            });
            expect(parsePage('margin', '1in, 0.5in, 0, 12pt')).toEqual({
                ok: true,
                value: { top: 72, right: 36, bottom: 0, left: 12 },
            });
        });

        it('takes a named margin for pptx only', () => {
            expect(PPTX.margin.parse('title-and-content')).toEqual({
                ok: true,
                value: 'title-and-content',
            });
            expect(parsePage('margin', 'blank')).toEqual({
                ok: false,
                detail: 'blank is a PowerPoint margin; pdf takes 1 to 4 lengths (0.5in, or 1in,0.5in)',
            });
        });

        it('reads an empty value as unset', () => {
            expect(parsePage('margin', '')).toEqual({ ok: true, value: undefined });
        });

        it('rejects a value that is not a length', () => {
            expect(parsePage('margin', 'wide').ok).toBe(false);
            expect(parsePage('margin', -5).ok).toBe(false);
            expect(parsePage('margin', true).ok).toBe(false);
        });
    });

    describe('the lenient keys', () => {
        it('read a string as written and ignore any other type', () => {
            for (const key of ['format', 'fontSans', 'fontMono'] as const) {
                expect(parse(key, 'pdf')).toEqual({ ok: true, value: 'pdf' });
                expect(parse(key, 3)).toEqual({ ok: true, value: undefined });
            }
        });

        it('turn a switch on only for a literal true', () => {
            for (const key of ['headless', 'useSystemFonts'] as const) {
                expect(parse(key, true)).toEqual({ ok: true, value: true });
                expect(parse(key, 'true')).toEqual({ ok: true, value: undefined });
                expect(parse(key, false)).toEqual({ ok: true, value: undefined });
            }
        });
    });

    it('resolve over a flag layer ahead of the config, naming the config key on error', () => {
        type PageKey = keyof typeof PDF;
        const flags: OptionLayer<PageKey> = {
            source: (key) => ({ kind: 'flag', name: `--${key}` }),
            values: { orientation: 'landscape' },
        };
        const config = {
            pdf: { orientation: 'portrait', margin: 'wide' },
            pptx: { margin: '1in' },
        };
        const { values, errors } = resolveOptions(PDF, [flags, rcLayer(config, PDF)]);
        expect(values).toEqual({ orientation: 'landscape' });
        expect(errors).toEqual([
            {
                key: 'margin',
                source: { kind: 'rc', key: 'pdf.margin' },
                raw: 'wide',
                detail: expect.any(String),
            },
        ]);
        // The pptx block is read only for pptx.
        expect(resolveOptions(PPTX, [rcLayer(config, PPTX)]).values).toEqual({
            margin: { top: 72, right: 72, bottom: 72, left: 72 },
        });
    });

    describe('page size, per format', () => {
        it('reads the PDF grammar for pdf and the slide grammar for pptx', () => {
            expect(PDF.pageSize.parse('a4')).toEqual({
                ok: true,
                value: { kind: 'preset', name: 'a4' },
            });
            expect(PPTX.pageSize.parse('16:9')).toEqual({
                ok: true,
                value: { kind: 'ratio', width: 16, height: 9 },
            });
            expect(PPTX.pageSize.parse('google')).toEqual({
                ok: true,
                value: { kind: 'preset', name: 'google' },
            });
            expect(PPTX.pageSize.parse(1.5)).toEqual({
                ok: true,
                value: { kind: 'ratio', width: 1.5, height: 1 },
            });
            expect(PPTX.pageSize.parse('')).toEqual({ ok: true, value: undefined });
        });

        it("names the format and lists its forms for a value that is the other format's", () => {
            expect(PPTX.pageSize.parse('letter')).toEqual({
                ok: false,
                detail: 'for pptx',
                expected: [
                    'widescreen (16:9)',
                    'standard (4:3)',
                    '16:10',
                    'google',
                    'a ratio like 3:2',
                    'WxH with a unit',
                    'content',
                ],
            });
            expect(PDF.pageSize.parse('16:9')).toMatchObject({ ok: false, detail: 'for pdf' });
        });

        it('keeps the slide limit as a detail', () => {
            expect(PPTX.pageSize.parse('60x10in')).toEqual({
                ok: false,
                detail: 'the slide would be 60x10in; each side must be 1 to 56 in',
            });
        });
    });

    it('read the renamed top-level keys', () => {
        const config = { format: 'pdf', 'font-sans': 'dejavu', headless: true, fontSans: 'sf' };
        const { values } = resolveOptions(EXPORT_OPTION_SPECS, [
            rcLayer(config, EXPORT_OPTION_SPECS),
        ]);
        expect(values).toEqual({ format: 'pdf', fontSans: 'dejavu', headless: true });
    });
});

describe('UNTIL_SPEC', () => {
    const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

    it('reads the `until` key', () => {
        expect(UNTIL_SPEC.rcKey).toBe('until');
    });

    it('parses a real YYYY-MM-DD day, or the Date YAML makes of one, as UTC midnight', () => {
        expect(UNTIL_SPEC.parse('2027-06-30')).toEqual({ ok: true, value: day('2027-06-30') });
        expect(UNTIL_SPEC.parse(day('2027-06-30'))).toEqual({
            ok: true,
            value: day('2027-06-30'),
        });
        expect(UNTIL_SPEC.parse('2028-02-29')).toEqual({ ok: true, value: day('2028-02-29') });
    });

    it('reads `-` as unset (null) and empty as unset', () => {
        expect(UNTIL_SPEC.parse('-')).toEqual({ ok: true, value: null });
        expect(UNTIL_SPEC.parse('')).toEqual({ ok: true, value: undefined });
    });

    it('rejects anything but a real calendar day', () => {
        for (const bad of [
            'soon',
            '2026-02-30',
            '2027-02-29',
            '2026-1-5',
            '2026-01-15T09:00:00Z',
            20260115,
            true,
        ]) {
            expect(UNTIL_SPEC.parse(bad), String(bad)).toEqual({
                ok: false,
                detail: 'must be YYYY-MM-DD, a real calendar date',
            });
        }
    });
});

describe('FROM_SPEC', () => {
    const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

    it('reads the `from` key', () => {
        expect(FROM_SPEC.rcKey).toBe('from');
    });

    it('parses a day as UNTIL_SPEC does: a string, or the Date YAML makes of one, as UTC midnight', () => {
        expect(FROM_SPEC.parse('2027-07-01')).toEqual({ ok: true, value: day('2027-07-01') });
        expect(FROM_SPEC.parse(day('2027-07-01'))).toEqual({
            ok: true,
            value: day('2027-07-01'),
        });
        expect(FROM_SPEC.parse('2028-02-29')).toEqual({ ok: true, value: day('2028-02-29') });
    });

    it('reads `-` as unset (null) and empty as unset', () => {
        expect(FROM_SPEC.parse('-')).toEqual({ ok: true, value: null });
        expect(FROM_SPEC.parse('')).toEqual({ ok: true, value: undefined });
    });

    it('rejects anything but a real calendar day', () => {
        for (const bad of ['soon', '2026-02-30', '2027-02-29', '2026-1-5', 20260115, true]) {
            expect(FROM_SPEC.parse(bad), String(bad)).toEqual({
                ok: false,
                detail: 'must be YYYY-MM-DD, a real calendar date',
            });
        }
    });
});

describe('SPLIT_SPEC', () => {
    const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
    const DETAIL = 'must be dates YYYY-MM-DD, comma-separated';

    it('reads the `split` key', () => {
        expect(SPLIT_SPEC.rcKey).toBe('split');
    });

    it('parses a comma-separated string, spaces around the commas allowed, as UTC midnight', () => {
        expect(SPLIT_SPEC.parse('2027-05-01,2027-09-01')).toEqual({
            ok: true,
            value: [day('2027-05-01'), day('2027-09-01')],
        });
        expect(SPLIT_SPEC.parse('2027-05-01 , 2027-09-01')).toEqual({
            ok: true,
            value: [day('2027-05-01'), day('2027-09-01')],
        });
        expect(SPLIT_SPEC.parse('2028-02-29')).toEqual({ ok: true, value: [day('2028-02-29')] });
    });

    it('parses a list of strings and Dates, and a bare Date YAML makes of one date', () => {
        expect(SPLIT_SPEC.parse(['2027-05-01', day('2027-09-01')])).toEqual({
            ok: true,
            value: [day('2027-05-01'), day('2027-09-01')],
        });
        expect(SPLIT_SPEC.parse(day('2027-05-01'))).toEqual({
            ok: true,
            value: [day('2027-05-01')],
        });
    });

    it('does not order the dates: the surface checks that', () => {
        expect(SPLIT_SPEC.parse('2027-09-01,2027-05-01')).toEqual({
            ok: true,
            value: [day('2027-09-01'), day('2027-05-01')],
        });
    });

    it('reads `-` as unset (null), and empty and an empty list as unset', () => {
        expect(SPLIT_SPEC.parse('-')).toEqual({ ok: true, value: null });
        expect(SPLIT_SPEC.parse('')).toEqual({ ok: true, value: undefined });
        expect(SPLIT_SPEC.parse([])).toEqual({ ok: true, value: undefined });
    });

    it('rejects anything but real calendar days, one by one', () => {
        for (const bad of [
            'soon',
            '2027-02-29',
            '2027-5-1',
            '2027-05-01,',
            ',2027-05-01',
            '2027-05-01,soon',
            ['2027-05-01', 'soon'],
            ['2027-05-01', '-'],
            ['2027-05-01', ''],
            20270501,
            true,
        ]) {
            expect(SPLIT_SPEC.parse(bad), String(bad)).toEqual({ ok: false, detail: DETAIL });
        }
    });
});

describe('PAGE_BREAK_SPEC', () => {
    const DETAIL = 'must be swimlane ids, comma-separated';

    it('reads the top-level `page-break` key, not one under a format block', () => {
        expect(PAGE_BREAK_SPEC.rcKey).toBe('page-break');
    });

    it('parses a comma-separated string, spaces around the commas allowed', () => {
        expect(PAGE_BREAK_SPEC.parse('docs,support')).toEqual({
            ok: true,
            value: ['docs', 'support'],
        });
        expect(PAGE_BREAK_SPEC.parse('docs , support')).toEqual({
            ok: true,
            value: ['docs', 'support'],
        });
        expect(PAGE_BREAK_SPEC.parse('docs')).toEqual({ ok: true, value: ['docs'] });
    });

    it('parses a YAML list, and a single bare id', () => {
        expect(PAGE_BREAK_SPEC.parse(['docs', 'support'])).toEqual({
            ok: true,
            value: ['docs', 'support'],
        });
    });

    it('drops a repeated id and keeps the first occurrence in place', () => {
        expect(PAGE_BREAK_SPEC.parse('docs,support,docs')).toEqual({
            ok: true,
            value: ['docs', 'support'],
        });
    });

    it('reads `-` as unset (null), and empty and an empty list as unset', () => {
        expect(PAGE_BREAK_SPEC.parse('-')).toEqual({ ok: true, value: null });
        expect(PAGE_BREAK_SPEC.parse('')).toEqual({ ok: true, value: undefined });
        expect(PAGE_BREAK_SPEC.parse([])).toEqual({ ok: true, value: undefined });
        expect(PAGE_BREAK_SPEC.parse(undefined)).toEqual({ ok: true, value: undefined });
    });

    it('rejects an empty id, or one that is not a string', () => {
        for (const bad of ['docs,', ',docs', 'docs,,support', ['docs', ''], ['docs', 3], 3, true]) {
            expect(PAGE_BREAK_SPEC.parse(bad), String(bad)).toEqual({ ok: false, detail: DETAIL });
        }
    });

    it('lets a flag clear the config value, as `--split -` does', () => {
        const flag = { source: () => ({ kind: 'flag', name: '--page-break' }) as const };
        const rc = rcLayer({ 'page-break': ['docs'] }, { pageBreak: PAGE_BREAK_SPEC });
        const specs = { pageBreak: PAGE_BREAK_SPEC };
        const cleared = resolveOptions(specs, [{ ...flag, values: { pageBreak: '-' } }, rc]);
        expect(cleared.values.pageBreak).toBeNull();
        const kept = resolveOptions(specs, [{ ...flag, values: {} }, rc]);
        expect(kept.values.pageBreak).toEqual(['docs']);
        expect(kept.sources.pageBreak).toEqual({ kind: 'rc', key: 'page-break' });
    });
});

describe('BACKGROUND_SPEC', () => {
    it('is read from the `background` key', () => {
        expect(BACKGROUND_SPEC.rcKey).toBe('background');
    });

    it('takes theme and none, in any case', () => {
        expect(BACKGROUND_SPEC.parse('none')).toEqual({ ok: true, value: 'none' });
        expect(BACKGROUND_SPEC.parse('Theme')).toEqual({ ok: true, value: 'theme' });
    });

    it('reads an empty value as unset', () => {
        expect(BACKGROUND_SPEC.parse('')).toEqual({ ok: true, value: undefined });
    });

    it('names the accepted values for anything else', () => {
        for (const raw of ['transparent', 'white', true, 0]) {
            expect(BACKGROUND_SPEC.parse(raw)).toEqual({
                ok: false,
                detail: 'must be a background',
                expected: BACKGROUNDS,
            });
        }
    });
});
