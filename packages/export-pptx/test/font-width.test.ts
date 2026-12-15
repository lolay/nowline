import { describe, expect, it } from 'vitest';
import { fontTextWidth } from '../src/font-width.js';

describe('fontTextWidth', () => {
    it('measures ASCII in Arial regular and bold', () => {
        // n 1139, o 1139, w 1479 (regular); n 1251, o 1251, w 1593 (bold)
        expect(fontTextWidth('now', 2048, false, false)).toBe(3757);
        expect(fontTextWidth('now', 2048, true, false)).toBe(4095);
    });

    it('measures Latin-1 and the punctuation the renderer draws', () => {
        // é 1139, × 1196, … 2048, → 2048
        expect(fontTextWidth('é×…→', 2048, false, false)).toBe(1139 + 1196 + 2048 + 2048);
    });

    it('counts a character the tables lack as 1 em', () => {
        expect(fontTextWidth('日本', 10, false, false)).toBe(20);
        expect(fontTextWidth('😀', 10, false, false)).toBe(10);
    });

    it('counts combining marks, joiners and variation selectors as 0', () => {
        // e + combining acute; man ZWJ woman ZWJ girl; heart + VS16
        expect(fontTextWidth('e\u0301', 2048, false, false)).toBe(1139);
        expect(fontTextWidth('\u{1F468}\u200D\u{1F469}\u200D\u{1F467}', 10, false, false)).toBe(30);
        expect(fontTextWidth('\u2764\uFE0F', 10, false, false)).toBe(10);
    });

    it('measures monospace at 0.6 em whatever the weight', () => {
        expect(fontTextWidth('Wi', 10, true, true)).toBeCloseTo(12, 10);
    });

    it('scales with font size', () => {
        expect(fontTextWidth('Hello', 20, false, false)).toBeCloseTo(
            2 * fontTextWidth('Hello', 10, false, false),
            10,
        );
    });
});
