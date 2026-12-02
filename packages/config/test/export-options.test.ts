import { describe, expect, it } from 'vitest';
import {
    EXPORT_OPTION_SPECS,
    type OptionLayer,
    PDF_ORIENTATIONS,
    rcLayer,
    resolveOptions,
} from '../src/index.js';

type Key = keyof typeof EXPORT_OPTION_SPECS;

const parse = <K extends Key>(key: K, raw: unknown) => EXPORT_OPTION_SPECS[key].parse(raw);

describe('the export-only option specs', () => {
    it('map each option to its .nowlinerc key', () => {
        expect(
            Object.fromEntries(Object.entries(EXPORT_OPTION_SPECS).map(([k, v]) => [k, v.rcKey])),
        ).toStrictEqual({
            orientation: 'pdfOrientation',
            margin: 'pdfMargin',
            defaultFormat: 'defaultFormat',
            fontSans: 'fontSans',
            fontMono: 'fontMono',
            headless: 'headlessFonts',
            useSystemFonts: 'useSystemFonts',
        });
    });

    describe('orientation', () => {
        it('accepts every orientation, case-insensitively', () => {
            for (const orientation of PDF_ORIENTATIONS) {
                expect(parse('orientation', orientation.toUpperCase())).toEqual({
                    ok: true,
                    value: orientation,
                });
            }
        });

        it('reads an empty value as unset', () => {
            expect(parse('orientation', '')).toEqual({ ok: true, value: undefined });
        });

        it('rejects anything else and lists the accepted values', () => {
            expect(parse('orientation', 'sideways')).toEqual({
                ok: false,
                detail: 'must be an orientation',
                expected: PDF_ORIENTATIONS,
            });
            expect(parse('orientation', 3).ok).toBe(false);
        });
    });

    describe('margin', () => {
        it('reads a bare number or numeric string as points', () => {
            expect(parse('margin', 36)).toEqual({ ok: true, value: 36 });
            expect(parse('margin', '36')).toEqual({ ok: true, value: 36 });
            expect(parse('margin', '0.5')).toEqual({ ok: true, value: 0.5 });
        });

        it('converts a length with a unit to points', () => {
            expect(parse('margin', '1in')).toEqual({ ok: true, value: 72 });
            expect(parse('margin', '36pt')).toEqual({ ok: true, value: 36 });
        });

        it('reads an empty value as unset', () => {
            expect(parse('margin', '')).toEqual({ ok: true, value: undefined });
        });

        it('rejects a value that is not a length', () => {
            expect(parse('margin', 'wide').ok).toBe(false);
            expect(parse('margin', -5).ok).toBe(false);
            expect(parse('margin', true).ok).toBe(false);
        });
    });

    describe('the lenient keys', () => {
        it('read a string as written and ignore any other type', () => {
            for (const key of ['defaultFormat', 'fontSans', 'fontMono'] as const) {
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

    it('resolve over a flag layer ahead of the rc, naming the rc key on error', () => {
        const flags: OptionLayer<Key> = {
            source: (key) => ({ kind: 'flag', name: `--${key}` }),
            values: { orientation: 'landscape' },
        };
        const rc = rcLayer(
            { pdfOrientation: 'portrait', pdfMargin: 'wide', headlessFonts: true },
            EXPORT_OPTION_SPECS,
        );
        const { values, errors } = resolveOptions(EXPORT_OPTION_SPECS, [flags, rc]);
        expect(values).toEqual({ orientation: 'landscape', headless: true });
        expect(errors).toEqual([
            {
                key: 'margin',
                source: { kind: 'rc', key: 'pdfMargin' },
                raw: 'wide',
                detail: expect.any(String),
            },
        ]);
    });
});
