// The preview webview's bootstrap. The shell's keys act only while its viewport
// has focus, so opening a preview must focus it. The entry runs in a browser-like
// process; the few globals it touches are stubbed here, and the shell with them.

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@nowline/preview-shell', () => ({
    mountPreview: () => ({
        setDefaultFit: () => {},
        setShowMinimap: () => {},
        setViewBaseline: () => {},
    }),
}));

describe('preview webview', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('focuses the viewport on open, with no ring until the reader Tabs', async () => {
        const viewport = { style: { outline: '' }, focus: vi.fn() };
        const root = { querySelector: (s: string) => (s === '.viewport' ? viewport : null) };
        const listeners = new Map<string, (event: unknown) => void>();
        vi.stubGlobal('acquireVsCodeApi', () => ({ postMessage: () => {} }));
        vi.stubGlobal('document', { getElementById: () => root });
        vi.stubGlobal('window', {
            addEventListener: (type: string, fn: (event: unknown) => void) =>
                listeners.set(type, fn),
        });

        await import('../src/preview/webview/entry.js');
        listeners.get('message')?.({ data: { type: 'init' } });

        expect(viewport.focus).toHaveBeenCalledOnce();
        expect(viewport.style.outline).toBe('none');
        listeners.get('keydown')?.({ key: 'Tab' });
        expect(viewport.style.outline).toBe('');
    });
});
