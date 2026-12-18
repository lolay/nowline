// Which focused element keeps focus after a pointer press (`ui/focus.ts`). The
// real press-and-release is driven in the AppBridge e2e leg.

import { describe, expect, it } from 'vitest';
import { isTextEntry } from '../src/ui/focus.js';

const el = (tagName: string, extra: Record<string, unknown> = {}) =>
    ({ tagName, isContentEditable: false, ...extra }) as unknown as Element;

describe('isTextEntry', () => {
    it('keeps focus in a place to type', () => {
        expect(isTextEntry(el('INPUT', { type: 'text' }))).toBe(true);
        expect(isTextEntry(el('INPUT', { type: 'date' }))).toBe(true);
        expect(isTextEntry(el('TEXTAREA'))).toBe(true);
        expect(isTextEntry(el('SELECT'))).toBe(true);
        expect(isTextEntry(el('DIV', { isContentEditable: true }))).toBe(true);
    });

    it('releases focus from a control that takes no typing', () => {
        expect(isTextEntry(el('BUTTON'))).toBe(false);
        expect(isTextEntry(el('A'))).toBe(false);
        expect(isTextEntry(el('INPUT', { type: 'checkbox' }))).toBe(false);
        expect(isTextEntry(el('INPUT', { type: 'button' }))).toBe(false);
        expect(isTextEntry(null)).toBe(false);
    });
});
