import { describe, expect, it } from 'vitest';
import { LengthParseError, lengthToPoints, parseLength, pointsToLength } from '../src/units.js';

describe('lengthToPoints', () => {
    it('treats pt as identity', () => {
        expect(lengthToPoints({ value: 36, unit: 'pt' })).toBe(36);
    });

    it('converts inches at 72 pt/in', () => {
        expect(lengthToPoints({ value: 1, unit: 'in' })).toBe(72);
        expect(lengthToPoints({ value: 8.5, unit: 'in' })).toBe(612);
    });

    it('converts mm at 72/25.4 pt/mm', () => {
        expect(lengthToPoints({ value: 25.4, unit: 'mm' })).toBeCloseTo(72, 9);
    });

    it('converts cm at 72/2.54 pt/cm', () => {
        expect(lengthToPoints({ value: 2.54, unit: 'cm' })).toBeCloseTo(72, 9);
    });
});

describe('pointsToLength', () => {
    it('round-trips with lengthToPoints for every unit', () => {
        for (const unit of ['pt', 'in', 'mm', 'cm', 'px'] as const) {
            const original = { value: 12.5, unit };
            const pts = lengthToPoints(original);
            const back = pointsToLength(pts, unit);
            expect(back.value).toBeCloseTo(original.value, 9);
            expect(back.unit).toBe(unit);
        }
    });
});

describe('parseLength', () => {
    it('parses canonical examples', () => {
        expect(parseLength('36pt')).toEqual({ value: 36, unit: 'pt' });
        expect(parseLength('0.5in')).toEqual({ value: 0.5, unit: 'in' });
        expect(parseLength('10mm')).toEqual({ value: 10, unit: 'mm' });
        expect(parseLength('1cm')).toEqual({ value: 1, unit: 'cm' });
    });

    it('is case-insensitive on the unit', () => {
        expect(parseLength('36PT')).toEqual({ value: 36, unit: 'pt' });
        expect(parseLength('0.5In')).toEqual({ value: 0.5, unit: 'in' });
    });

    it('trims surrounding whitespace', () => {
        expect(parseLength('  10mm  ')).toEqual({ value: 10, unit: 'mm' });
    });

    it('rejects empty input', () => {
        expect(() => parseLength('')).toThrow(LengthParseError);
        expect(() => parseLength('   ')).toThrow(LengthParseError);
    });

    it('rejects missing unit with a targeted error', () => {
        try {
            parseLength('36');
            expect.fail('expected throw');
        } catch (err) {
            expect(err).toBeInstanceOf(LengthParseError);
            expect((err as Error).message).toContain('missing unit');
        }
    });

    it('rejects unknown units', () => {
        expect(() => parseLength('36em')).toThrow(/unknown unit/);
        expect(() => parseLength('36pc')).toThrow(
            /unknown unit "pc"; expected one of pt, in, mm, cm, px/,
        );
    });

    it('parses px at 96 per inch (0.75 pt)', () => {
        expect(parseLength('48px')).toEqual({ value: 48, unit: 'px' });
        expect(lengthToPoints(parseLength('96px'))).toBe(72);
        expect(lengthToPoints({ value: 1, unit: 'px' })).toBe(0.75);
    });

    it('takes zero and bare numbers only when asked (margins do)', () => {
        expect(() => parseLength('0in')).toThrow(/positive/);
        expect(parseLength('0in', { allowZero: true })).toEqual({ value: 0, unit: 'in' });
        expect(parseLength('0', { allowZero: true, allowBareNumber: true })).toEqual({
            value: 0,
            unit: 'pt',
        });
        expect(parseLength('36', { allowBareNumber: true })).toEqual({ value: 36, unit: 'pt' });
        expect(() => parseLength('0', { allowBareNumber: true })).toThrow(/positive/);
        expect(() => parseLength('-1in', { allowZero: true })).toThrow(/must not be negative/);
    });

    it('rejects non-numeric values', () => {
        expect(() => parseLength('abcpt')).toThrow(LengthParseError);
    });

    it('rejects zero and negative values', () => {
        expect(() => parseLength('0pt')).toThrow(/positive/);
        expect(() => parseLength('-5pt')).toThrow(/positive/);
    });
});
