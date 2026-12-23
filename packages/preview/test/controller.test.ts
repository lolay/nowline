import type { RenderOptions, RenderResult } from '@nowline/browser';
import type { DiagnosticRow } from '@nowline/preview-shell';
import {
    __resetPreviewShellStylesheetForTests,
    applyRenderResult as defaultApply,
    mountPreview,
} from '@nowline/preview-shell';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type LiveRenderOptions, mountLivePreview } from '../src/index.js';

const SAMPLE_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><rect width="800" height="600" fill="#333"/></svg>';

const ERROR_ROW: DiagnosticRow = {
    severity: 'error',
    code: 'parse-error',
    message: 'Unexpected token',
    file: '/src/roadmap.nowline',
    line: 1,
    column: 1,
};
const WARNING_ROW: DiagnosticRow = {
    severity: 'warning',
    code: 'render-warning',
    message: 'Unused label',
    file: '/src/roadmap.nowline',
    line: 5,
    column: 1,
};

const SVG_RESULT: RenderResult = { kind: 'svg', svg: SAMPLE_SVG, warnings: [] };
const ERROR_RESULT: RenderResult = { kind: 'diagnostics', diagnostics: [ERROR_ROW] };
const WARN_SVG_RESULT: RenderResult = { kind: 'svg', svg: SAMPLE_SVG, warnings: [WARNING_ROW] };

function mountRoot(): HTMLElement {
    const root = document.createElement('div');
    root.style.width = '600px';
    root.style.height = '400px';
    document.body.appendChild(root);
    return root;
}

describe('mountLivePreview', () => {
    beforeEach(() => {
        document.head.innerHTML = '';
        document.body.innerHTML = '';
        __resetPreviewShellStylesheetForTests();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    // ===== Default render path =====

    it('calls the injected render fn with the initial source', async () => {
        const render = vi.fn().mockResolvedValue(SVG_RESULT);
        const root = mountRoot();
        mountLivePreview(root, { source: 'roadmap v1 ...', render });
        // flush the microtask queue
        await vi.waitUntil(() => render.mock.calls.length > 0);
        expect(render).toHaveBeenCalledOnce();
        expect(render.mock.calls[0][0]).toBe('roadmap v1 ...');
    });

    it('does not call render when source is empty', async () => {
        const render = vi.fn().mockResolvedValue(SVG_RESULT);
        const root = mountRoot();
        mountLivePreview(root, { source: '', render });
        await new Promise((r) => setTimeout(r, 10));
        expect(render).not.toHaveBeenCalled();
    });

    it('applies SVG to the handle for a successful render', async () => {
        const render = vi.fn().mockResolvedValue(SVG_RESULT);
        const root = mountRoot();
        mountLivePreview(root, { source: 'roadmap v1 ...', render });
        await vi.waitUntil(() => render.mock.calls.length > 0);
        // slight settling time for the async apply
        await new Promise((r) => setTimeout(r, 10));
        const canvas = root.querySelector('.canvas');
        expect(canvas).not.toBeNull();
        // An SVG result means the canvas should show content, not diagnostics
        const diagnostics = root.querySelector('.diagnostics');
        expect(diagnostics?.classList.contains('show')).toBe(false);
    });

    it('applies a diagnostics result via the default apply path', async () => {
        const render = vi.fn().mockResolvedValue(ERROR_RESULT);
        const root = mountRoot();
        mountLivePreview(root, { source: 'roadmap v1 ...', render });
        await vi.waitUntil(() => render.mock.calls.length > 0);
        await new Promise((r) => setTimeout(r, 10));
        // A diagnostics-kind result routes through setDiagnostics, not setSvg
        const diagnostics = root.querySelector('.diagnostics');
        expect(diagnostics?.classList.contains('show')).toBe(true);
    });

    // ===== Injected render fn =====

    it('uses the injected render fn instead of the default', async () => {
        const render = vi.fn().mockResolvedValue(SVG_RESULT);
        const root = mountRoot();
        mountLivePreview(root, { source: 'roadmap v1 title: Stub', render });
        await vi.waitUntil(() => render.mock.calls.length > 0);
        expect(render).toHaveBeenCalledOnce();
        // The default renderSource should NOT have been imported/called — verified
        // by the fact that the injected fn was used (integration guard)
        const [_src, opts] = render.mock.calls[0] as [string, LiveRenderOptions];
        expect(typeof opts).toBe('object');
    });

    it('forwards renderOptions to the render fn', async () => {
        const render = vi.fn().mockResolvedValue(SVG_RESULT);
        const root = mountRoot();
        mountLivePreview(root, {
            source: 'roadmap v1 ...',
            render,
            renderOptions: { width: 1920, locale: 'de-DE' },
        });
        await vi.waitUntil(() => render.mock.calls.length > 0);
        const [_src, opts] = render.mock.calls[0] as [string, LiveRenderOptions];
        expect(opts.width).toBe(1920);
        expect(opts.locale).toBe('de-DE');
    });

    it('passes view state (theme, now, showLinks) through to the render fn', async () => {
        const render = vi.fn().mockResolvedValue(SVG_RESULT);
        const root = mountRoot();
        mountLivePreview(root, {
            source: 'roadmap v1 ...',
            render,
            initialView: { theme: 'dark', now: 'hide', showLinks: false },
        });
        await vi.waitUntil(() => render.mock.calls.length > 0);
        const [_src, opts] = render.mock.calls[0] as [string, LiveRenderOptions];
        expect((opts as { theme?: unknown }).theme).toBe('dark');
        expect((opts as { today?: unknown }).today).toBeNull();
        expect((opts as { showLinks?: unknown }).showLinks).toBe(false);
    });

    // ===== Custom apply policy =====

    it('uses the injected apply fn instead of the default', async () => {
        const render = vi.fn().mockResolvedValue(SVG_RESULT);
        const apply = vi.fn();
        const root = mountRoot();
        const lp = mountLivePreview(root, { source: 'roadmap v1 ...', render, apply });
        await vi.waitUntil(() => render.mock.calls.length > 0);
        await new Promise((r) => setTimeout(r, 10));
        expect(apply).toHaveBeenCalledOnce();
        expect(apply.mock.calls[0][0]).toBe(lp.handle);
        expect(apply.mock.calls[0][1]).toEqual(SVG_RESULT);
    });

    it('custom apply receives warnings-alongside-svg result unchanged', async () => {
        const render = vi.fn().mockResolvedValue(WARN_SVG_RESULT);
        const apply = vi.fn();
        const root = mountRoot();
        mountLivePreview(root, { source: 'roadmap v1 ...', render, apply });
        await vi.waitUntil(() => render.mock.calls.length > 0);
        await new Promise((r) => setTimeout(r, 10));
        // custom apply receives the raw RenderResult — it decides what to do
        expect(apply.mock.calls[0][1]).toEqual(WARN_SVG_RESULT);
    });

    // ===== beforeRender gate =====

    it('beforeRender returning rows short-circuits render', async () => {
        const render = vi.fn().mockResolvedValue(SVG_RESULT);
        const root = mountRoot();
        mountLivePreview(root, {
            source: 'roadmap v1 ...',
            render,
            beforeRender: () => [ERROR_ROW],
        });
        // Give microtasks time to settle
        await new Promise((r) => setTimeout(r, 20));
        expect(render).not.toHaveBeenCalled();
        // The gate rows should have been shown in the diagnostics table
        const diagnostics = root.querySelector('.diagnostics');
        expect(diagnostics?.classList.contains('show')).toBe(true);
    });

    it('beforeRender returning null lets the render proceed', async () => {
        const render = vi.fn().mockResolvedValue(SVG_RESULT);
        const root = mountRoot();
        mountLivePreview(root, {
            source: 'roadmap v1 ...',
            render,
            beforeRender: () => null,
        });
        await vi.waitUntil(() => render.mock.calls.length > 0);
        expect(render).toHaveBeenCalledOnce();
    });

    // ===== setSource =====

    it('setSource triggers a re-render with the new source', async () => {
        const render = vi.fn().mockResolvedValue(SVG_RESULT);
        const root = mountRoot();
        const lp = mountLivePreview(root, { render });
        await new Promise((r) => setTimeout(r, 5));
        lp.setSource('roadmap v1 new source');
        await vi.waitUntil(() => render.mock.calls.length > 0);
        expect(render).toHaveBeenCalledOnce();
        expect(render.mock.calls[0][0]).toBe('roadmap v1 new source');
    });

    it('setRenderOptions triggers a re-render with merged options', async () => {
        const render = vi.fn().mockResolvedValue(SVG_RESULT);
        const root = mountRoot();
        const lp = mountLivePreview(root, { source: 'roadmap v1 ...', render });
        await vi.waitUntil(() => render.mock.calls.length > 0);
        lp.setRenderOptions({ width: 2560 });
        await vi.waitUntil(() => render.mock.calls.length > 1);
        const [_src, opts] = render.mock.calls[1] as [string, LiveRenderOptions];
        expect((opts as { width?: unknown }).width).toBe(2560);
    });

    // ===== Empty source =====

    it('clears the diagram when the source is emptied', async () => {
        const render = vi.fn().mockResolvedValue(WARN_SVG_RESULT);
        const root = mountRoot();
        const lp = mountLivePreview(root, { source: 'roadmap v1 ...', render });
        await vi.waitUntil(() => root.querySelector('.canvas svg'));
        lp.setSource('');
        await vi.waitUntil(() => !root.querySelector('.canvas svg'));
        expect(root.querySelector('.diagnostics')?.classList.contains('show')).toBe(false);
        expect(render).toHaveBeenCalledOnce();
    });

    it('does not let a render still running redraw a cleared diagram', async () => {
        let finish: (result: RenderResult) => void = () => {};
        const render = vi.fn(
            () =>
                new Promise<RenderResult>((resolve) => {
                    finish = resolve;
                }),
        );
        const root = mountRoot();
        const lp = mountLivePreview(root, { source: 'roadmap v1 ...', render });
        await vi.waitUntil(() => render.mock.calls.length > 0);
        lp.setSource('');
        await new Promise((r) => setTimeout(r, 5));
        finish(SVG_RESULT);
        await new Promise((r) => setTimeout(r, 5));
        expect(root.querySelector('.canvas svg')).toBeNull();
    });

    it('never lets an older render replace a newer one', async () => {
        const finish: Record<string, (label: string) => void> = {};
        const render = vi.fn(
            (source: string) =>
                new Promise<RenderResult>((resolve) => {
                    finish[source] = (label) =>
                        resolve({
                            kind: 'svg',
                            svg: `<svg viewBox="0 0 80 60" data-label="${label}"></svg>`,
                            warnings: [],
                        });
                }),
        );
        const root = mountRoot();
        const label = () => root.querySelector('.canvas svg')?.getAttribute('data-label') ?? null;
        const lp = mountLivePreview(root, { source: 'one', render });
        await vi.waitUntil(() => finish.one);
        lp.setSource('two');
        await vi.waitUntil(() => finish.two);
        lp.setSource('three');
        await vi.waitUntil(() => finish.three);
        // An earlier one still shows while a later one is on its way.
        finish.one?.('one');
        await vi.waitUntil(() => label() === 'one');
        finish.three?.('three');
        await vi.waitUntil(() => label() === 'three');
        finish.two?.('two');
        await new Promise((r) => setTimeout(r, 5));
        expect(label()).toBe('three');
    });

    it('clears once, leaving rows the host shows while the source stays empty', async () => {
        const render = vi.fn().mockResolvedValue(SVG_RESULT);
        const root = mountRoot();
        const lp = mountLivePreview(root, { source: 'roadmap v1 ...', render });
        await vi.waitUntil(() => root.querySelector('.canvas svg'));
        lp.setSource('');
        await vi.waitUntil(() => !root.querySelector('.canvas svg'));
        lp.handle.setDiagnostics([ERROR_ROW]);
        lp.setRenderOptions({ width: 2560 });
        await new Promise((r) => setTimeout(r, 5));
        expect(root.querySelector('.diagnostics')?.classList.contains('show')).toBe(true);
    });

    it('keeps the placeholder while there has been no source', async () => {
        const root = mountRoot();
        const lp = mountLivePreview(root, { render: vi.fn() });
        lp.setSource('');
        await new Promise((r) => setTimeout(r, 5));
        expect(root.querySelector('.empty')?.classList.contains('hidden')).toBe(false);
    });

    // ===== dispose =====

    it('dispose prevents further render calls', async () => {
        const render = vi.fn().mockResolvedValue(SVG_RESULT);
        const root = mountRoot();
        const lp = mountLivePreview(root, { source: 'roadmap v1 ...', render });
        lp.dispose();
        lp.setSource('roadmap v1 different source');
        await new Promise((r) => setTimeout(r, 20));
        expect(render).not.toHaveBeenCalled();
    });

    // ===== Error handling =====

    it('render errors are surfaced via setFatal', async () => {
        const render = vi.fn().mockRejectedValue(new Error('render crashed'));
        const root = mountRoot();
        mountLivePreview(root, { source: 'roadmap v1 ...', render });
        await vi.waitUntil(() => render.mock.calls.length > 0);
        await new Promise((r) => setTimeout(r, 10));
        // setFatal surfaces the error as a diagnostics row, hiding the empty state
        const empty = root.querySelector('.empty');
        expect(empty?.classList.contains('hidden')).toBe(true);
        const diagnostics = root.querySelector('.diagnostics');
        expect(diagnostics?.classList.contains('show')).toBe(true);
    });

    // ===== Escape-hatch guard: mountPreview usable standalone =====

    it('forwards exportControls to mountPreview', () => {
        const root = mountRoot();
        mountLivePreview(root, {
            source: 'roadmap v1 ...',
            render: vi.fn().mockResolvedValue(SVG_RESULT),
            exportControls: 'hide',
        });
        const formatRow = root.querySelector<HTMLElement>('.format-control-row');
        const actionRow = root.querySelector<HTMLElement>('.action-row');
        expect(formatRow?.style.display).toBe('none');
        expect(actionRow?.style.display).toBe('none');
    });

    it('mountPreview primitive works without mountLivePreview or renderSource', () => {
        const root = mountRoot();
        const handle = mountPreview(root);
        // Set SVG directly — no render engine needed
        handle.setSvg(SAMPLE_SVG);
        const canvas = root.querySelector('.canvas');
        expect(canvas).not.toBeNull();
        // Set diagnostics directly
        handle.setDiagnostics([ERROR_ROW]);
        const diagnostics = root.querySelector('.diagnostics');
        expect(diagnostics?.classList.contains('show')).toBe(true);
        handle.dispose();
    });

    // ===== Auto theme follows shell mode =====

    it('auto theme resolves to the shell mode on first render', async () => {
        const render = vi.fn().mockResolvedValue(SVG_RESULT);
        const root = mountRoot();
        mountLivePreview(root, {
            source: 'roadmap v1 ...',
            render,
            mode: 'dark',
            initialView: { theme: 'auto' },
        });
        await vi.waitUntil(() => render.mock.calls.length > 0);
        const [_src, opts] = render.mock.calls[0] as [string, LiveRenderOptions];
        expect((opts as { theme?: unknown }).theme).toBe('dark');
    });

    it('auto theme re-renders when shell mode changes', async () => {
        const render = vi.fn().mockResolvedValue(SVG_RESULT);
        const root = mountRoot();
        const lp = mountLivePreview(root, {
            source: 'roadmap v1 ...',
            render,
            mode: 'dark',
            initialView: { theme: 'auto' },
        });
        await vi.waitUntil(() => render.mock.calls.length > 0);
        await new Promise((r) => setTimeout(r, 10));
        lp.handle.setMode('light');
        await vi.waitUntil(() => render.mock.calls.length > 1);
        const [_src, opts] = render.mock.calls[1] as [string, LiveRenderOptions];
        expect((opts as { theme?: unknown }).theme).toBe('light');
    });

    it('explicit theme ignores shell mode changes', async () => {
        const render = vi.fn().mockResolvedValue(SVG_RESULT);
        const root = mountRoot();
        const lp = mountLivePreview(root, {
            source: 'roadmap v1 ...',
            render,
            mode: 'dark',
            initialView: { theme: 'light' },
        });
        await vi.waitUntil(() => render.mock.calls.length > 0);
        await new Promise((r) => setTimeout(r, 10));
        lp.handle.setMode('light');
        await new Promise((r) => setTimeout(r, 20));
        expect(render.mock.calls.length).toBe(1);
        expect((render.mock.calls[0][1] as { theme?: unknown }).theme).toBe('light');
    });
});

// The non-working display (m2p phase 4). Precedence: the toolbar choice, then
// the surface's own option, then the file's `default roadmap non-working:` key,
// then hide. 'file' is the toolbar's "no override" and maps to undefined, as
// the theme dropdown's 'auto' does.
describe('mountLivePreview: the non-working display', () => {
    const LAYER = 'data-layer="non-working"';
    const BODY = `roadmap biz "Business" start:2026-01-05 scale:1w calendar:business
swimlane eng "Engineering"
  item w1 "W1" duration:1w
  item w2 "W2" duration:1w
`;
    const PLAIN = `nowline v1\n\n${BODY}`;
    const FILE_SHOW = `nowline v1\n\nconfig\n\ndefault roadmap non-working:show\n\n${BODY}`;

    beforeEach(() => {
        document.head.innerHTML = '';
        document.body.innerHTML = '';
        __resetPreviewShellStylesheetForTests();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    /** Mount with the real browser pipeline and capture every result it renders. */
    async function renderedSvg(
        source: string,
        initialView?: { nonWorking?: 'file' | 'hide' | 'show' },
    ): Promise<string> {
        const results: RenderResult[] = [];
        mountLivePreview(mountRoot(), {
            source,
            initialView,
            renderOptions: { diagnosticLevel: 'error' },
            apply: (_handle, result) => {
                results.push(result);
            },
        });
        await vi.waitUntil(() => results.length > 0, { timeout: 5000 });
        const result = results[0];
        if (result.kind !== 'svg') throw new Error('expected an svg result');
        return result.svg;
    }

    it('initialView nonWorking show adds the non-working layer', async () => {
        expect(await renderedSvg(PLAIN, { nonWorking: 'show' })).toContain(LAYER);
    });

    it('a file key show with no option has the layer (unset stays undefined)', async () => {
        expect(await renderedSvg(FILE_SHOW)).toContain(LAYER);
        expect(await renderedSvg(FILE_SHOW, { nonWorking: 'file' })).toContain(LAYER);
    });

    it('a file key show with the option hide has no layer', async () => {
        expect(await renderedSvg(FILE_SHOW, { nonWorking: 'hide' })).not.toContain(LAYER);
    });

    it('passes nonWorking undefined to the render fn for file, and the value otherwise', async () => {
        const render = vi.fn().mockResolvedValue(SVG_RESULT);
        mountLivePreview(mountRoot(), { source: PLAIN, render });
        await vi.waitUntil(() => render.mock.calls.length > 0);
        const first = render.mock.calls[0][1] as RenderOptions;
        expect(first.nonWorking).toBeUndefined();

        const render2 = vi.fn().mockResolvedValue(SVG_RESULT);
        mountLivePreview(mountRoot(), {
            source: PLAIN,
            render: render2,
            initialView: { nonWorking: 'show' },
        });
        await vi.waitUntil(() => render2.mock.calls.length > 0);
        expect((render2.mock.calls[0][1] as RenderOptions).nonWorking).toBe('show');
    });

    it('choosing Show in the toolbar re-renders with nonWorking show', async () => {
        const render = vi.fn().mockResolvedValue(SVG_RESULT);
        const root = mountRoot();
        const onViewOptions = vi.fn();
        mountLivePreview(root, { source: PLAIN, render, onViewOptions });
        await vi.waitUntil(() => render.mock.calls.length === 1);

        root.querySelector<HTMLButtonElement>('.more-toggle')?.click();
        root.querySelector<HTMLButtonElement>('.nonworking-toggle')?.click();
        root.querySelector<HTMLButtonElement>('.nonworking-opt[data-value="show"]')?.click();

        await vi.waitUntil(() => render.mock.calls.length === 2);
        expect((render.mock.calls[1][1] as RenderOptions).nonWorking).toBe('show');
        expect(onViewOptions).toHaveBeenCalledWith({ nonWorking: 'show' });

        // Back to File: the file's own key applies again.
        root.querySelector<HTMLButtonElement>('.nonworking-toggle')?.click();
        root.querySelector<HTMLButtonElement>('.nonworking-opt[data-value="file"]')?.click();
        await vi.waitUntil(() => render.mock.calls.length === 3);
        expect((render.mock.calls[2][1] as RenderOptions).nonWorking).toBeUndefined();
    });
});

// The window (specs/render-from.md D10): `from` and `until` in `renderOptions`
// are the baseline the toolbar's From and Until rows show; choosing a date
// re-renders with it and Clear re-renders with no bound.
describe('mountLivePreview: the From and Until rows', () => {
    const BODY = `nowline v1

roadmap biz "Business" start:2026-01-05 scale:1w
swimlane eng "Engineering"
  item w1 "W1" duration:1w
  item w2 "W2" duration:1w
  item w3 "W3" duration:1w
`;
    const utc = (iso: string): Date => new Date(`${iso}T00:00:00Z`);

    beforeEach(() => {
        document.head.innerHTML = '';
        document.body.innerHTML = '';
        __resetPreviewShellStylesheetForTests();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    function pick(root: HTMLElement, row: 'from' | 'until', day: number): void {
        root.querySelector<HTMLButtonElement>('.more-toggle')?.click();
        root.querySelector<HTMLButtonElement>(`.${row}-toggle`)?.click();
        const btn = Array.from(root.querySelectorAll<HTMLButtonElement>('.cal-day')).find(
            (b) => b.textContent === String(day),
        );
        btn?.click();
    }

    function clear(root: HTMLElement, row: 'from' | 'until'): void {
        root.querySelector<HTMLButtonElement>('.more-toggle')?.click();
        root.querySelector<HTMLButtonElement>(`.${row}-toggle`)?.click();
        root.querySelector<HTMLButtonElement>('.cal-clear')?.click();
    }

    it('shows the renderOptions window as the row values and renders with it', async () => {
        const render = vi.fn().mockResolvedValue(SVG_RESULT);
        const root = mountRoot();
        mountLivePreview(root, {
            source: BODY,
            render,
            locale: 'en-US',
            renderOptions: { from: utc('2026-01-12'), until: utc('2026-01-26') },
        });
        await vi.waitUntil(() => render.mock.calls.length === 1);
        expect(root.querySelector('.from-label')?.textContent).toBe('Jan 12, 2026');
        expect(root.querySelector('.until-label')?.textContent).toBe('Jan 26, 2026');
        const opts = render.mock.calls[0][1] as RenderOptions;
        expect(opts.from).toEqual(utc('2026-01-12'));
        expect(opts.until).toEqual(utc('2026-01-26'));
    });

    it('choosing From re-renders with that date and leaves Until on its baseline', async () => {
        const render = vi.fn().mockResolvedValue(SVG_RESULT);
        const root = mountRoot();
        const onViewOptions = vi.fn();
        mountLivePreview(root, {
            source: BODY,
            render,
            onViewOptions,
            locale: 'en-US',
            renderOptions: { from: utc('2026-01-12'), until: utc('2026-01-26') },
        });
        await vi.waitUntil(() => render.mock.calls.length === 1);

        pick(root, 'from', 14);
        await vi.waitUntil(() => render.mock.calls.length === 2);
        const opts = render.mock.calls[1][1] as RenderOptions;
        expect(opts.from).toEqual(utc('2026-01-14'));
        expect(opts.until).toEqual(utc('2026-01-26'));
        expect(onViewOptions).toHaveBeenCalledWith({ from: '2026-01-14' });
    });

    it('Clear re-renders with no bound though the baseline has one', async () => {
        const render = vi.fn().mockResolvedValue(SVG_RESULT);
        const root = mountRoot();
        mountLivePreview(root, {
            source: BODY,
            render,
            locale: 'en-US',
            renderOptions: { from: utc('2026-01-12'), until: utc('2026-01-26') },
        });
        await vi.waitUntil(() => render.mock.calls.length === 1);

        clear(root, 'until');
        await vi.waitUntil(() => render.mock.calls.length === 2);
        const opts = render.mock.calls[1][1] as RenderOptions;
        expect(opts.until).toBeUndefined();
        expect(opts.from).toEqual(utc('2026-01-12'));
        expect(root.querySelector('.until-label')?.textContent).toBe('End');
    });

    it('a new baseline from setRenderOptions moves a row the reader has not touched', async () => {
        const render = vi.fn().mockResolvedValue(SVG_RESULT);
        const root = mountRoot();
        const lp = mountLivePreview(root, {
            source: BODY,
            render,
            locale: 'en-US',
            renderOptions: { from: utc('2026-01-12') },
        });
        await vi.waitUntil(() => render.mock.calls.length === 1);

        pick(root, 'from', 14);
        await vi.waitUntil(() => render.mock.calls.length === 2);

        lp.setRenderOptions({ from: utc('2026-01-19'), until: utc('2026-01-26') });
        await vi.waitUntil(() => render.mock.calls.length === 3);
        // The reader's From stays; Until had no override and follows the baseline.
        const opts = render.mock.calls[2][1] as RenderOptions;
        expect(opts.from).toEqual(utc('2026-01-14'));
        expect(opts.until).toEqual(utc('2026-01-26'));
        expect(root.querySelector('.from-label')?.textContent).toBe('Jan 14, 2026');
        expect(root.querySelector('.until-label')?.textContent).toBe('Jan 26, 2026');
    });

    it('a window the pipeline refuses keeps the last render and marks the row', async () => {
        const root = mountRoot();
        const results: RenderResult[] = [];
        mountLivePreview(root, {
            source: BODY,
            locale: 'en-US',
            renderOptions: { from: utc('2026-01-12'), until: utc('2026-01-26') },
            apply: (handle, result) => {
                results.push(result);
                defaultApply(handle, result);
            },
        });
        await vi.waitUntil(() => results.length === 1, { timeout: 5000 });
        expect(results[0].kind).toBe('svg');

        // Until before From: the real layout refuses it.
        pick(root, 'until', 8);
        await vi.waitUntil(() => results.length === 2, { timeout: 5000 });
        expect(results[1].kind).toBe('diagnostics');
        expect(root.querySelector('.canvas svg')).not.toBeNull();
        expect(root.querySelector('.canvas')?.classList.contains('dimmed')).toBe(true);
        expect(root.querySelector('.until-row')?.classList.contains('invalid')).toBe(true);
        expect(root.querySelector('.from-row')?.classList.contains('invalid')).toBe(false);

        // A date that draws again clears the mark.
        pick(root, 'until', 22);
        await vi.waitUntil(() => results.length === 3, { timeout: 5000 });
        expect(results[2].kind).toBe('svg');
        expect(root.querySelector('.until-row')?.classList.contains('invalid')).toBe(false);
    });
});

describe('mountLivePreview: getRenderOptions', () => {
    const BODY = `nowline v1

roadmap biz "Business" start:2026-01-05 scale:1w
swimlane eng "Engineering"
  item w1 "W1" duration:1w
  item w2 "W2" duration:1w
  item w3 "W3" duration:1w
`;
    const utc = (iso: string): Date => new Date(`${iso}T00:00:00Z`);

    beforeEach(() => {
        document.head.innerHTML = '';
        document.body.innerHTML = '';
        __resetPreviewShellStylesheetForTests();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    it('returns what the diagram on screen is drawn with, the reader choices included', async () => {
        const render = vi.fn().mockResolvedValue(SVG_RESULT);
        const root = mountRoot();
        const live = mountLivePreview(root, {
            source: BODY,
            render,
            locale: 'en-US',
            initialView: { theme: 'dark', now: '2026-01-14' },
            renderOptions: { from: utc('2026-01-12'), until: utc('2026-01-26') },
        });
        await vi.waitUntil(() => render.mock.calls.length === 1);
        expect(live.getRenderOptions()).toMatchObject({
            theme: 'dark',
            today: '2026-01-14',
            from: utc('2026-01-12'),
            until: utc('2026-01-26'),
        });

        // The reader picks another Until and Show: the next call carries them.
        root.querySelector<HTMLButtonElement>('.more-toggle')?.click();
        root.querySelector<HTMLButtonElement>('.until-toggle')?.click();
        Array.from(root.querySelectorAll<HTMLButtonElement>('.cal-day'))
            .find((b) => b.textContent === '22')
            ?.click();
        root.querySelector<HTMLButtonElement>('.nonworking-toggle')?.click();
        root.querySelector<HTMLButtonElement>('.nonworking-opt[data-value="show"]')?.click();
        await vi.waitUntil(() => render.mock.calls.length === 3);
        const now = live.getRenderOptions();
        expect(now.until).toEqual(utc('2026-01-22'));
        expect(now.nonWorking).toBe('show');
        // It is what the last render got.
        expect(now).toEqual(render.mock.calls[2][1]);
    });

    it('resolves an auto theme to the chrome scheme', async () => {
        const render = vi.fn().mockResolvedValue(SVG_RESULT);
        const live = mountLivePreview(mountRoot(), { source: BODY, render, mode: 'dark' });
        await vi.waitUntil(() => render.mock.calls.length === 1);
        expect(live.getRenderOptions().theme).toBe('dark');
    });
});
