import { describe, expect, it } from 'vitest';
import {
    EXPORT_OPTION_SPECS,
    type OptionLayer,
    PDF_ORIENTATIONS,
    pageOptionSpecs,
    rcLayer,
    resolveOptions,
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

    describe('margin', () => {
        it('reads a bare number or numeric string as points', () => {
            expect(parsePage('margin', 36)).toEqual({ ok: true, value: 36 });
            expect(parsePage('margin', '36')).toEqual({ ok: true, value: 36 });
            expect(parsePage('margin', '0.5')).toEqual({ ok: true, value: 0.5 });
        });

        it('converts a length with a unit to points', () => {
            expect(parsePage('margin', '1in')).toEqual({ ok: true, value: 72 });
            expect(parsePage('margin', '36pt')).toEqual({ ok: true, value: 36 });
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
        expect(resolveOptions(PPTX, [rcLayer(config, PPTX)]).values).toEqual({ margin: 72 });
    });

    it('read the renamed top-level keys', () => {
        const config = { format: 'pdf', 'font-sans': 'dejavu', headless: true, fontSans: 'sf' };
        const { values } = resolveOptions(EXPORT_OPTION_SPECS, [
            rcLayer(config, EXPORT_OPTION_SPECS),
        ]);
        expect(values).toEqual({ format: 'pdf', fontSans: 'dejavu', headless: true });
    });
});
