// Which focused element keeps focus after a pointer press (`ui/focus.ts`). The
// real press-and-release is driven in the AppBridge e2e leg.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isTextEntry, releaseFocusAfterPointer } from '../src/ui/focus.js';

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

describe('releaseFocusAfterPointer', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    /** A document and window that record the listener, the blur and the hand-off to the host. */
    function setup(active: Element | null) {
        const handlers: ((event: Event) => void)[] = [];
        const body = el('BODY');
        const doc = {
            body,
            activeElement: active ?? body,
            addEventListener: (_type: string, fn: (event: Event) => void) => handlers.push(fn),
            removeEventListener: () => undefined,
        } as unknown as Document;
        const focus = vi.fn();
        const win = { parent: { focus } } as unknown as Window;
        releaseFocusAfterPointer(doc, win);
        const press = (onControl: boolean) => {
            handlers[0]?.({
                target: { closest: () => (onControl ? {} : null) },
            } as unknown as Event);
            vi.runAllTimers();
        };
        return { press, focus };
    }

    it('hands the frame focus to the host after a press on a control, so typing leaves the server', () => {
        const blur = vi.fn();
        const { press, focus } = setup(el('BUTTON', { blur }));
        press(true);
        expect(blur).toHaveBeenCalledOnce();
        expect(focus).toHaveBeenCalledOnce();
    });

    it('leaves the frame focus alone after a press on the canvas, so its shortcuts keep working', () => {
        const { press, focus } = setup(el('DIV'));
        press(false);
        expect(focus).not.toHaveBeenCalled();
    });

    /** The preview's viewport, as the only element that matches its selector. */
    const viewport = (blur: () => void) =>
        el('DIV', { blur, matches: (s: string) => s === '.nl-preview-root .viewport' });

    it('keeps the diagram focused after a press on the canvas, so its keys act', () => {
        const blur = vi.fn();
        const { press } = setup(viewport(blur));
        press(false);
        expect(blur).not.toHaveBeenCalled();
    });

    it('releases the diagram after a press on a control', () => {
        const blur = vi.fn();
        const { press, focus } = setup(viewport(blur));
        press(true);
        expect(blur).toHaveBeenCalledOnce();
        expect(focus).toHaveBeenCalledOnce();
    });

    it('keeps a text field focused and hands nothing over', () => {
        const blur = vi.fn();
        const { press, focus } = setup(el('INPUT', { type: 'text', blur }));
        press(true);
        expect(blur).not.toHaveBeenCalled();
        expect(focus).not.toHaveBeenCalled();
    });
});
