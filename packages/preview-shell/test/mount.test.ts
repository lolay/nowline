import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    __resetPreviewShellStylesheetForTests,
    type DiagnosticRow,
    mountPreview,
} from '../src/index.js';

const SAMPLE_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><rect width="800" height="600" fill="#333"/></svg>';

const SAMPLE_DIAGNOSTIC: DiagnosticRow = {
    severity: 'error',
    code: 'parse-error',
    message: 'Unexpected token',
    file: '/workspace/sample.nowline',
    line: 12,
    column: 4,
};

function mountRoot(): HTMLElement {
    const root = document.createElement('div');
    root.style.width = '600px';
    root.style.height = '400px';
    document.body.appendChild(root);
    return root;
}

/**
 * happy-dom doesn't compute layout, so `clientWidth` / `clientHeight`
 * default to 0 on the synthetic viewport — fitPage / fitWidth then
 * collapse to the minimum scale clamp. Tests that exercise fit logic
 * stub the dimensions after mount so the math behaves as if the
 * viewport were laid out.
 */
function stubViewportDims(root: HTMLElement, width: number, height: number): void {
    const viewport = root.querySelector('.viewport') as HTMLElement;
    Object.defineProperty(viewport, 'clientWidth', { configurable: true, value: width });
    Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: height });
}

describe('mountPreview', () => {
    beforeEach(() => {
        document.head.innerHTML = '';
        document.body.innerHTML = '';
        __resetPreviewShellStylesheetForTests();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it('mounts the preview shell stylesheet exactly once across multiple mounts', () => {
        const a = mountRoot();
        const b = mountRoot();
        mountPreview(a);
        mountPreview(b);
        const styles = document.head.querySelectorAll('style[data-nl-preview-shell]');
        expect(styles.length).toBe(1);
    });

    it('defers to a host-injected stylesheet instead of adding a second (CSP-safe path)', () => {
        // A CSP-restricted consumer (the VS Code webview, whose
        // `style-src` is nonce-only) serves the shell CSS from its host
        // HTML with a nonce under the `data-nl-preview-shell` marker.
        // mountPreview must not append its own non-nonced copy, which
        // the CSP would refuse — leaving the toolbar unstyled.
        const hostStyle = document.createElement('style');
        hostStyle.setAttribute('data-nl-preview-shell', '');
        hostStyle.setAttribute('nonce', 'host-nonce');
        document.head.appendChild(hostStyle);

        mountPreview(mountRoot());

        const styles = document.head.querySelectorAll('style[data-nl-preview-shell]');
        expect(styles.length).toBe(1);
        expect(styles[0]).toBe(hostStyle);
    });

    it('renders the viewport scaffolding (toolbar, viewport, diagnostics) into the root', () => {
        const root = mountRoot();
        mountPreview(root);
        expect(root.classList.contains('nl-preview-root')).toBe(true);
        expect(root.querySelector('.viewport')).not.toBeNull();
        expect(root.querySelector('.canvas')).not.toBeNull();
        expect(root.querySelector('.chrome')).not.toBeNull();
        expect(root.querySelector('.diagnostics')).not.toBeNull();
        expect(root.querySelector('.minimap')).not.toBeNull();
    });

    it('minimap has no manual dismiss control', () => {
        const root = mountRoot();
        mountPreview(root);
        expect(root.querySelector('.minimap')).not.toBeNull();
        expect(root.querySelector('.minimap-close')).toBeNull();
    });

    it('setSvg injects markup into the canvas and switches to svg mode', () => {
        const root = mountRoot();
        const handle = mountPreview(root);
        handle.setSvg(SAMPLE_SVG);
        const canvas = root.querySelector('.canvas');
        expect(canvas?.querySelector('svg')).not.toBeNull();
        const empty = root.querySelector('.empty');
        expect(empty?.classList.contains('hidden')).toBe(true);
        const diagnostics = root.querySelector('.diagnostics');
        expect(diagnostics?.classList.contains('show')).toBe(false);
    });

    it('setDiagnostics switches to the diagnostics overlay and populates the table', () => {
        const root = mountRoot();
        const handle = mountPreview(root);
        handle.setDiagnostics([SAMPLE_DIAGNOSTIC]);
        const diagnostics = root.querySelector('.diagnostics');
        expect(diagnostics?.classList.contains('show')).toBe(true);
        const rows = root.querySelectorAll('.diag-table tbody tr');
        expect(rows.length).toBe(1);
        const summary = root.querySelector('.diag-summary');
        expect(summary?.textContent).toContain('1 error');
    });

    it('clicking a diagnostic row fires onGoto with parsed line/column', () => {
        const root = mountRoot();
        const onGoto = vi.fn();
        const handle = mountPreview(root, { onGoto });
        handle.setDiagnostics([SAMPLE_DIAGNOSTIC]);
        const row = root.querySelector<HTMLTableRowElement>('.diag-table tbody tr');
        expect(row).not.toBeNull();
        row?.click();
        expect(onGoto).toHaveBeenCalledWith({
            file: '/workspace/sample.nowline',
            line: 12,
            column: 4,
        });
    });

    it('clicking the open-problems link fires onOpenProblems', () => {
        const root = mountRoot();
        const onOpenProblems = vi.fn();
        const handle = mountPreview(root, { onOpenProblems });
        handle.setDiagnostics([SAMPLE_DIAGNOSTIC]);
        const link = root.querySelector<HTMLAnchorElement>('.open-problems');
        link?.click();
        expect(onOpenProblems).toHaveBeenCalledTimes(1);
    });

    it('setZoom + getZoom round-trip the requested scale', () => {
        const root = mountRoot();
        const handle = mountPreview(root);
        handle.setSvg(SAMPLE_SVG);
        handle.setZoom(1.5);
        expect(handle.getZoom()).toBeCloseTo(1.5, 5);
    });

    it('fitPage and fitWidth produce different zoom levels for a non-square SVG', () => {
        // 800x600 SVG into 600x400 viewport: fitPage min(0.75, 0.667) = 0.667,
        // fitWidth = 0.75.
        const root = mountRoot();
        const handle = mountPreview(root);
        handle.setSvg(SAMPLE_SVG);
        stubViewportDims(root, 600, 400);
        handle.fitPage();
        const pageZoom = handle.getZoom();
        handle.fitWidth();
        const widthZoom = handle.getZoom();
        expect(widthZoom).toBeGreaterThan(pageZoom);
    });

    it('clamps zoom to the minimum scale floor', () => {
        const root = mountRoot();
        const handle = mountPreview(root);
        handle.setSvg(SAMPLE_SVG);
        handle.setZoom(0.001);
        expect(handle.getZoom()).toBeGreaterThanOrEqual(0.05);
    });

    it('dispose removes the shell DOM and detaches listeners', () => {
        const root = mountRoot();
        const handle = mountPreview(root);
        handle.setSvg(SAMPLE_SVG);
        expect(root.querySelector('.viewport')).not.toBeNull();
        handle.dispose();
        expect(root.classList.contains('nl-preview-root')).toBe(false);
        expect(root.innerHTML).toBe('');
    });

    it('Export SVG action fires onSave with the current SVG body', () => {
        const root = mountRoot();
        const onSave = vi.fn();
        const handle = mountPreview(root, { onSave });
        handle.setSvg(SAMPLE_SVG);
        // Default format is svg; clicking export-action fires save-svg
        const btn = root.querySelector<HTMLButtonElement>('.export-action');
        btn?.click();
        expect(onSave).toHaveBeenCalledTimes(1);
        const call = onSave.mock.calls[0][0];
        expect(call.format).toBe('svg');
        expect(call.body).toBe(SAMPLE_SVG);
    });

    it('view-options dropdown selection fires onViewOptions with only the overridden field', () => {
        const root = mountRoot();
        const onViewOptions = vi.fn();
        const handle = mountPreview(root, { onViewOptions });
        handle.setSvg(SAMPLE_SVG);
        // Open the more-menu, open the theme sub-menu, click light.
        const moreToggle = root.querySelector<HTMLButtonElement>('.more-toggle');
        moreToggle?.click();
        const themeToggle = root.querySelector<HTMLButtonElement>('.theme-toggle');
        themeToggle?.click();
        const lightBtn = root.querySelector<HTMLButtonElement>('.theme-opt[data-value="light"]');
        lightBtn?.click();
        expect(onViewOptions).toHaveBeenCalledTimes(1);
        expect(onViewOptions.mock.calls[0][0]).toEqual({ theme: 'light' });
    });

    // ===== Non-working days dropdown (m2p phase 4) =====

    function openNonWorkingMenu(root: HTMLElement): void {
        root.querySelector<HTMLButtonElement>('.more-toggle')?.click();
        root.querySelector<HTMLButtonElement>('.nonworking-toggle')?.click();
    }

    it('offers three non-working options, File, Hide and Show, with File first', () => {
        const root = mountRoot();
        mountPreview(root);
        const opts = Array.from(root.querySelectorAll<HTMLButtonElement>('.nonworking-opt'));
        expect(opts.map((b) => b.getAttribute('data-value'))).toEqual(['file', 'hide', 'show']);
        expect(opts.map((b) => b.textContent?.trim())).toEqual(['File', 'Hide', 'Show']);
        expect(root.querySelector('.nonworking-toggle')?.textContent).toContain('File');
    });

    it('choosing Show fires onViewOptions with only { nonWorking: "show" }', () => {
        const root = mountRoot();
        const onViewOptions = vi.fn();
        mountPreview(root, { onViewOptions });
        openNonWorkingMenu(root);
        root.querySelector<HTMLButtonElement>('.nonworking-opt[data-value="show"]')?.click();
        expect(onViewOptions).toHaveBeenCalledTimes(1);
        expect(onViewOptions.mock.calls[0][0]).toEqual({ nonWorking: 'show' });
        expect(root.querySelector('.nonworking-toggle')?.textContent).toContain('Show');
        expect(root.querySelector<HTMLElement>('.nonworking-menu')?.hidden).toBe(true);
    });

    it('choosing File after Show fires { nonWorking: "file" }', () => {
        const root = mountRoot();
        const onViewOptions = vi.fn();
        mountPreview(root, { onViewOptions });
        openNonWorkingMenu(root);
        root.querySelector<HTMLButtonElement>('.nonworking-opt[data-value="show"]')?.click();
        root.querySelector<HTMLButtonElement>('.nonworking-toggle')?.click();
        root.querySelector<HTMLButtonElement>('.nonworking-opt[data-value="file"]')?.click();
        expect(onViewOptions.mock.calls[1][0]).toEqual({ nonWorking: 'file' });
    });

    it('a baseline nonWorking sets the checkmark but does not set overridden', () => {
        const root = mountRoot();
        const onViewOptions = vi.fn();
        const handle = mountPreview(root, { onViewOptions });
        handle.setViewBaseline({ nonWorking: 'show' });
        const active = root.querySelector('.nonworking-opt[data-active="true"]');
        expect(active?.getAttribute('data-value')).toBe('show');
        expect(onViewOptions).not.toHaveBeenCalled();

        // Another override does not drag the baseline along with it.
        root.querySelector<HTMLButtonElement>('.more-toggle')?.click();
        root.querySelector<HTMLButtonElement>('.theme-toggle')?.click();
        root.querySelector<HTMLButtonElement>('.theme-opt[data-value="light"]')?.click();
        expect(onViewOptions).toHaveBeenCalledTimes(1);
        expect(onViewOptions.mock.calls[0][0]).toEqual({ theme: 'light' });
    });

    it('a new baseline replaces the old one until the user has chosen', () => {
        const root = mountRoot();
        const handle = mountPreview(root, { onViewOptions: vi.fn() });
        handle.setViewBaseline({ nonWorking: 'show' });
        handle.setViewBaseline({ nonWorking: 'hide' });
        expect(
            root.querySelector('.nonworking-opt[data-active="true"]')?.getAttribute('data-value'),
        ).toBe('hide');
        openNonWorkingMenu(root);
        root.querySelector<HTMLButtonElement>('.nonworking-opt[data-value="show"]')?.click();
        handle.setViewBaseline({ nonWorking: 'hide' });
        expect(
            root.querySelector('.nonworking-opt[data-active="true"]')?.getAttribute('data-value'),
        ).toBe('show');
    });

    it('opening another sub-menu closes the non-working menu', () => {
        const root = mountRoot();
        mountPreview(root);
        openNonWorkingMenu(root);
        expect(root.querySelector<HTMLElement>('.nonworking-menu')?.hidden).toBe(false);
        root.querySelector<HTMLButtonElement>('.theme-toggle')?.click();
        expect(root.querySelector<HTMLElement>('.nonworking-menu')?.hidden).toBe(true);
    });

    it('keyboard preset 1 triggers fitPage', () => {
        const root = mountRoot();
        const handle = mountPreview(root);
        handle.setSvg(SAMPLE_SVG);
        stubViewportDims(root, 600, 400);
        handle.setZoom(2);
        const event = new KeyboardEvent('keydown', { key: '1', bubbles: true });
        root.querySelector('.viewport')?.dispatchEvent(event);
        // fitPage on 800x600 in 600x400 viewport → min(0.75, 0.667) ≈ 0.667
        expect(handle.getZoom()).toBeLessThan(2);
    });

    it('keyboard preset 3 triggers fitWidth', () => {
        const root = mountRoot();
        const handle = mountPreview(root);
        handle.setSvg(SAMPLE_SVG);
        stubViewportDims(root, 600, 400);
        handle.setZoom(0.1);
        const event = new KeyboardEvent('keydown', { key: '3', bubbles: true });
        root.querySelector('.viewport')?.dispatchEvent(event);
        expect(handle.getZoom()).toBeGreaterThan(0.1);
    });

    it.each(['ctrlKey', 'metaKey', 'altKey'])('leaves a key held with %s alone', (modifier) => {
        const root = mountRoot();
        const handle = mountPreview(root);
        handle.setSvg(SAMPLE_SVG);
        stubViewportDims(root, 600, 400);
        handle.setZoom(2);
        for (const key of ['0', '1', '2', '3', ' ']) {
            const event = new KeyboardEvent('keydown', {
                key,
                bubbles: true,
                cancelable: true,
                [modifier]: true,
            });
            root.querySelector('.viewport')?.dispatchEvent(event);
            expect(handle.getZoom()).toBe(2);
            expect(event.defaultPrevented).toBe(false);
        }
    });

    it('setFatal renders a single error row even without prior SVG', () => {
        const root = mountRoot();
        const handle = mountPreview(root);
        handle.setFatal('Boom — pipeline crashed');
        const rows = root.querySelectorAll('.diag-table tbody tr');
        expect(rows.length).toBe(1);
        const cell = rows[0].querySelector('.msg-cell');
        expect(cell?.textContent).toContain('Boom — pipeline crashed');
    });

    it('setViewBaseline updates the menu checkmarks without claiming user override', () => {
        const root = mountRoot();
        const onViewOptions = vi.fn();
        const handle = mountPreview(root, { onViewOptions });
        handle.setViewBaseline({ theme: 'dark' });
        const activeTheme = root.querySelector('.theme-opt[data-active="true"]');
        expect(activeTheme?.getAttribute('data-value')).toBe('dark');
        // Baseline propagation must NOT fire the override callback —
        // that would create a feedback loop with the consumer's option
        // resolver.
        expect(onViewOptions).not.toHaveBeenCalled();
    });

    // ===== Conditional open-problems visibility =====

    it('open-problems link is hidden when setDiagnostics receives zero rows', () => {
        const root = mountRoot();
        const handle = mountPreview(root);
        handle.setDiagnostics([]);
        const openProblems = root.querySelector<HTMLAnchorElement>('.open-problems')!;
        expect(openProblems.hidden).toBe(true);
        handle.dispose();
    });

    it('open-problems link is visible when diagnostics contain at least one error', () => {
        const root = mountRoot();
        const handle = mountPreview(root);
        handle.setDiagnostics([SAMPLE_DIAGNOSTIC]);
        const openProblems = root.querySelector<HTMLAnchorElement>('.open-problems')!;
        expect(openProblems.hidden).toBe(false);
        handle.dispose();
    });

    it('open-problems link is visible when diagnostics contain only warnings', () => {
        const root = mountRoot();
        const handle = mountPreview(root);
        const warnRow: DiagnosticRow = { ...SAMPLE_DIAGNOSTIC, severity: 'warning' };
        handle.setDiagnostics([warnRow]);
        const openProblems = root.querySelector<HTMLAnchorElement>('.open-problems')!;
        expect(openProblems.hidden).toBe(false);
        handle.dispose();
    });

    // ===== Now-override date passthrough =====

    function openNowPicker(root: HTMLElement): void {
        root.querySelector<HTMLButtonElement>('.more-toggle')?.click();
        root.querySelector<HTMLButtonElement>('.now-toggle')?.click();
    }

    it('calendar Today button fires onViewOptions with now: "today"', () => {
        const root = mountRoot();
        const onViewOptions = vi.fn();
        const handle = mountPreview(root, { onViewOptions });
        openNowPicker(root);
        const todayBtn = Array.from(
            root.querySelectorAll<HTMLButtonElement>('.cal-footer-btn'),
        ).find((b) => b.textContent === 'Today');
        expect(todayBtn).not.toBeNull();
        todayBtn?.click();
        expect(onViewOptions).toHaveBeenCalledTimes(1);
        expect(onViewOptions.mock.calls[0][0]).toEqual({ now: 'today' });
        handle.dispose();
    });

    it('calendar None button fires onViewOptions with now: "hide"', () => {
        const root = mountRoot();
        const onViewOptions = vi.fn();
        const handle = mountPreview(root, { onViewOptions });
        openNowPicker(root);
        const noneBtn = Array.from(
            root.querySelectorAll<HTMLButtonElement>('.cal-footer-btn'),
        ).find((b) => b.textContent === 'None');
        expect(noneBtn).not.toBeNull();
        noneBtn?.click();
        expect(onViewOptions).toHaveBeenCalledTimes(1);
        expect(onViewOptions.mock.calls[0][0]).toEqual({ now: 'hide' });
        handle.dispose();
    });

    it('calendar day click fires onViewOptions with a YYYY-MM-DD date string', () => {
        const root = mountRoot();
        const onViewOptions = vi.fn();
        const handle = mountPreview(root, { onViewOptions });
        openNowPicker(root);
        const dayBtn = root.querySelector<HTMLButtonElement>('.cal-day');
        expect(dayBtn).not.toBeNull();
        dayBtn?.click();
        expect(onViewOptions).toHaveBeenCalledTimes(1);
        const { now } = onViewOptions.mock.calls[0][0] as { now: string };
        expect(now).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        handle.dispose();
    });

    // ===== Clamp-on-resize math =====

    it('repositionChrome keeps the toolbar within the gutter-inset bounds after resize', () => {
        vi.useFakeTimers();
        const root = mountRoot();
        const handle = mountPreview(root);

        const chrome = root.querySelector<HTMLElement>('.chrome')!;

        // Stub layout dimensions that happy-dom cannot compute
        Object.defineProperty(root, 'clientWidth', { configurable: true, value: 400 });
        Object.defineProperty(root, 'clientHeight', { configurable: true, value: 300 });
        Object.defineProperty(chrome, 'offsetWidth', { configurable: true, value: 80 });
        Object.defineProperty(chrome, 'offsetHeight', { configurable: true, value: 40 });

        // Position chrome far outside the container
        chrome.style.left = '9999px';
        chrome.style.top = '9999px';

        // handleResize is debounced at 50 ms; advance past it
        window.dispatchEvent(new Event('resize'));
        vi.advanceTimersByTime(100);

        const gutter = 8; // parseInt('') || 8 when CSS var is unset
        const left = parseInt(chrome.style.left, 10);
        const top = parseInt(chrome.style.top, 10);
        const maxLeft = 400 - 80 - gutter; // 312
        const maxTop = 300 - 40 - gutter; // 252

        expect(left).toBeGreaterThanOrEqual(gutter);
        expect(left).toBeLessThanOrEqual(maxLeft);
        expect(top).toBeGreaterThanOrEqual(gutter);
        expect(top).toBeLessThanOrEqual(maxTop);

        handle.dispose();
    });

    it('shifts the right-pinned toolbar left as the viewport narrows (no squish)', () => {
        vi.useFakeTimers();
        const root = mountRoot();
        const handle = mountPreview(root);
        const chrome = root.querySelector<HTMLElement>('.chrome')!;

        Object.defineProperty(chrome, 'offsetWidth', { configurable: true, value: 200 });
        Object.defineProperty(chrome, 'offsetHeight', { configurable: true, value: 40 });

        Object.defineProperty(root, 'clientWidth', { configurable: true, value: 1000 });
        Object.defineProperty(root, 'clientHeight', { configurable: true, value: 600 });
        window.dispatchEvent(new Event('resize'));
        vi.advanceTimersByTime(100);
        const wideLeft = parseInt(chrome.style.left, 10);

        // Narrow the viewport: the toolbar must move left, not shrink.
        Object.defineProperty(root, 'clientWidth', { configurable: true, value: 500 });
        window.dispatchEvent(new Event('resize'));
        vi.advanceTimersByTime(100);
        const narrowLeft = parseInt(chrome.style.left, 10);

        expect(narrowLeft).toBeLessThan(wideLeft);
        expect(narrowLeft).toBeGreaterThanOrEqual(8);

        handle.dispose();
    });

    // ===== Fit-width button =====

    it('clicking the fit-width button widens an under-fit diagram (distinct from fit-page)', () => {
        const root = mountRoot();
        const handle = mountPreview(root);
        handle.setSvg(SAMPLE_SVG);
        stubViewportDims(root, 600, 400);

        root.querySelector<HTMLButtonElement>('.fit-page')?.click();
        const pageZoom = handle.getZoom();
        root.querySelector<HTMLButtonElement>('.fit-width')?.click();
        const widthZoom = handle.getZoom();

        // 800x600 into 600x400: fitWidth (0.75) > fitPage (0.667).
        expect(widthZoom).toBeGreaterThan(pageZoom);
        handle.dispose();
    });

    // ===== Fit follows a resized diagram =====

    const WIDE_SVG =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 300"><rect width="1200" height="300"/></svg>';

    it('re-fits when a later SVG has a different size and the user has not zoomed', () => {
        // A host renders a placeholder first, then the real document: the
        // second diagram must be fitted, not shown at the first one's scale.
        const root = mountRoot();
        const handle = mountPreview(root, { initialFit: 'fitWidth' });
        stubViewportDims(root, 600, 400);
        handle.setSvg(SAMPLE_SVG);
        expect(handle.getZoom()).toBeCloseTo(600 / 800, 5);

        handle.setSvg(WIDE_SVG);
        expect(handle.getZoom()).toBeCloseTo(600 / 1200, 5);
        handle.dispose();
    });

    it('re-fits a resized diagram in fitPage mode too', () => {
        const root = mountRoot();
        const handle = mountPreview(root);
        stubViewportDims(root, 600, 400);
        handle.setSvg(SAMPLE_SVG);
        handle.setSvg(WIDE_SVG);
        // 1200x300 into 600x400: min(0.5, 1.333) = 0.5.
        expect(handle.getZoom()).toBeCloseTo(0.5, 5);
        handle.dispose();
    });

    it('keeps the scroll position when a fit-width diagram only grows taller', () => {
        // Wheel scrolling does not count as taking manual control, so a
        // re-fit must not jump a reader back to the top on every edit.
        const TALL_SVG =
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 2400"><rect width="800" height="2400"/></svg>';
        const TALLER_SVG =
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 2600"><rect width="800" height="2600"/></svg>';
        const root = mountRoot();
        const handle = mountPreview(root, { initialFit: 'fitWidth' });
        stubViewportDims(root, 600, 400);
        handle.setSvg(TALL_SVG);
        const viewport = root.querySelector<HTMLElement>('.viewport')!;
        viewport.scrollTop = 500;

        handle.setSvg(TALLER_SVG);
        expect(handle.getZoom()).toBeCloseTo(600 / 800, 5);
        expect(viewport.scrollTop).toBe(500);
        handle.dispose();
    });

    it('keeps a manual zoom when a later SVG has a different size', () => {
        const root = mountRoot();
        const handle = mountPreview(root, { initialFit: 'fitWidth' });
        stubViewportDims(root, 600, 400);
        handle.setSvg(SAMPLE_SVG);
        root.querySelector<HTMLButtonElement>('.zoom-in')?.click();
        const manual = handle.getZoom();

        handle.setSvg(WIDE_SVG);
        expect(handle.getZoom()).toBeCloseTo(manual, 5);
        handle.dispose();
    });

    // ===== Dim / overlay regression (shell-fix) =====

    it('setDiagnostics([]) does not dim the canvas and hides the overlay', () => {
        const root = mountRoot();
        const handle = mountPreview(root);
        handle.setSvg(SAMPLE_SVG);
        handle.setDiagnostics([]);
        const canvas = root.querySelector<HTMLElement>('.canvas')!;
        const diagnostics = root.querySelector<HTMLElement>('.diagnostics')!;
        expect(canvas.classList.contains('dimmed')).toBe(false);
        expect(diagnostics.classList.contains('show')).toBe(false);
        handle.dispose();
    });

    it('setDiagnostics with only warnings does not dim the canvas', () => {
        const root = mountRoot();
        const handle = mountPreview(root);
        handle.setSvg(SAMPLE_SVG);
        const warnRow: DiagnosticRow = { ...SAMPLE_DIAGNOSTIC, severity: 'warning' };
        handle.setDiagnostics([warnRow]);
        const canvas = root.querySelector<HTMLElement>('.canvas')!;
        const diagnostics = root.querySelector<HTMLElement>('.diagnostics')!;
        expect(canvas.classList.contains('dimmed')).toBe(false);
        expect(diagnostics.classList.contains('show')).toBe(true);
        handle.dispose();
    });

    it('setDiagnostics with an error after setSvg dims the canvas', () => {
        const root = mountRoot();
        const handle = mountPreview(root);
        handle.setSvg(SAMPLE_SVG);
        handle.setDiagnostics([SAMPLE_DIAGNOSTIC]);
        const canvas = root.querySelector<HTMLElement>('.canvas')!;
        const diagnostics = root.querySelector<HTMLElement>('.diagnostics')!;
        expect(canvas.classList.contains('dimmed')).toBe(true);
        expect(diagnostics.classList.contains('show')).toBe(true);
        handle.dispose();
    });

    it('setDiagnostics([error]) without a prior setSvg does not dim the canvas', () => {
        const root = mountRoot();
        const handle = mountPreview(root);
        handle.setDiagnostics([SAMPLE_DIAGNOSTIC]);
        const canvas = root.querySelector<HTMLElement>('.canvas')!;
        expect(canvas.classList.contains('dimmed')).toBe(false);
        handle.dispose();
    });

    // ===== Collapse / restore =====

    it('collapse button adds the collapsed class; restore removes it', () => {
        const root = mountRoot();
        const handle = mountPreview(root);
        const chrome = root.querySelector<HTMLElement>('.chrome')!;

        expect(chrome.classList.contains('collapsed')).toBe(false);
        root.querySelector<HTMLButtonElement>('.collapse-btn')?.click();
        expect(chrome.classList.contains('collapsed')).toBe(true);
        root.querySelector<HTMLButtonElement>('.restore-btn')?.click();
        expect(chrome.classList.contains('collapsed')).toBe(false);

        handle.dispose();
    });

    // ===== Export control visibility =====

    it('shows Format and Copy/Export rows in the more-menu by default', () => {
        const root = mountRoot();
        const handle = mountPreview(root);
        const formatRow = root.querySelector<HTMLElement>('.format-control-row');
        const actionRow = root.querySelector<HTMLElement>('.action-row');
        const exportDivider = root.querySelector<HTMLElement>('.export-divider');
        expect(formatRow?.style.display).not.toBe('none');
        expect(actionRow?.style.display).not.toBe('none');
        expect(exportDivider?.style.display).not.toBe('none');
        handle.dispose();
    });

    it('exportControls hide removes Format, Copy/Export, and the export divider', () => {
        const root = mountRoot();
        const handle = mountPreview(root, { exportControls: 'hide' });
        const formatRow = root.querySelector<HTMLElement>('.format-control-row');
        const actionRow = root.querySelector<HTMLElement>('.action-row');
        const exportDivider = root.querySelector<HTMLElement>('.export-divider');
        expect(formatRow?.style.display).toBe('none');
        expect(actionRow?.style.display).toBe('none');
        expect(exportDivider?.style.display).toBe('none');
        // View-option rows remain visible.
        expect(root.querySelector<HTMLElement>('.theme-control-row')?.style.display).not.toBe(
            'none',
        );
        expect(root.querySelector<HTMLElement>('.now-toggle')).not.toBeNull();
        expect(root.querySelector<HTMLElement>('.links-toggle')).not.toBeNull();
        handle.dispose();
    });

    // ===== Mode resolution + onModeChange =====

    it('onModeChange fires on init and getMode returns the resolved mode', () => {
        const onModeChange = vi.fn();
        const root = mountRoot();
        const handle = mountPreview(root, { mode: 'dark', onModeChange });
        expect(onModeChange).toHaveBeenCalledWith('dark');
        expect(handle.getMode()).toBe('dark');
        handle.dispose();
    });

    it('setMode fires onModeChange and updates getMode', () => {
        const onModeChange = vi.fn();
        const root = mountRoot();
        const handle = mountPreview(root, { mode: 'light', onModeChange });
        onModeChange.mockClear();
        handle.setMode('dark');
        expect(onModeChange).toHaveBeenCalledWith('dark');
        expect(handle.getMode()).toBe('dark');
        handle.dispose();
    });

    it('prefers-color-scheme change fires onModeChange when mode is system', () => {
        const onModeChange = vi.fn();
        const mql = {
            matches: false,
            media: '(prefers-color-scheme: dark)',
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
        };
        vi.spyOn(window, 'matchMedia').mockReturnValue(mql as unknown as MediaQueryList);

        const root = mountRoot();
        const handle = mountPreview(root, { mode: 'system', onModeChange });
        expect(onModeChange).toHaveBeenCalledWith('light');
        expect(handle.getMode()).toBe('light');

        onModeChange.mockClear();
        mql.matches = true;
        const changeHandler = mql.addEventListener.mock.calls.find((c) => c[0] === 'change')?.[1] as
            | (() => void)
            | undefined;
        expect(changeHandler).toBeTypeOf('function');
        changeHandler?.();
        expect(onModeChange).toHaveBeenCalledWith('dark');
        expect(handle.getMode()).toBe('dark');
        handle.dispose();
    });
});

describe('Copy SVG', () => {
    function mountWithSvg(options: Parameters<typeof mountPreview>[1]) {
        const root = mountRoot();
        const handle = mountPreview(root, options);
        handle.setSvg(SAMPLE_SVG);
        const copy = root.querySelector<HTMLButtonElement>('.copy-action');
        if (!copy) throw new Error('copy action missing');
        return { handle, copy };
    }

    function stubClipboard(): ReturnType<typeof vi.fn> {
        const writeText = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(window.navigator, 'clipboard', {
            configurable: true,
            value: { writeText },
        });
        return writeText;
    }

    it('hands the copy to the host and writes nothing itself when onCopySvg is set', async () => {
        const writeText = stubClipboard();
        const onCopySvg = vi.fn();
        const { handle, copy } = mountWithSvg({ onCopySvg });
        copy.click();
        await Promise.resolve();
        expect(onCopySvg).toHaveBeenCalledTimes(1);
        expect(writeText).not.toHaveBeenCalled();
        handle.dispose();
    });

    it('copies its own SVG through navigator.clipboard without the hook', async () => {
        const writeText = stubClipboard();
        const { handle, copy } = mountWithSvg({});
        copy.click();
        await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith(SAMPLE_SVG));
        handle.dispose();
    });
});

describe('mountPreview on a host page: keys', () => {
    beforeEach(() => {
        document.head.innerHTML = '';
        document.body.innerHTML = '';
        __resetPreviewShellStylesheetForTests();
    });

    function setup() {
        const button = document.createElement('button');
        document.body.appendChild(button);
        const root = mountRoot();
        const handle = mountPreview(root);
        stubViewportDims(root, 400, 300);
        handle.setSvg(SAMPLE_SVG);
        const viewport = root.querySelector('.viewport') as HTMLElement;
        return { button, root, handle, viewport };
    }

    /** Press `key` on `target`; returns whether its default was prevented. */
    function press(target: Element, key: string): boolean {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        return event.defaultPrevented;
    }

    it('leaves Space and the fit keys alone outside the viewport', () => {
        const { button, handle, viewport } = setup();
        handle.setZoom(2);
        for (const target of [button, document.body]) {
            expect(press(target, ' ')).toBe(false);
            press(target, '1');
        }
        expect(viewport.style.cursor).toBe('');
        expect(handle.getZoom()).toBe(2);
    });

    it('takes Space and the fit keys while the viewport has focus', () => {
        const { handle, viewport } = setup();
        expect(viewport.tabIndex).toBe(0);
        handle.setZoom(2);
        press(viewport, '1');
        expect(handle.getZoom()).toBe(0.5);
        expect(press(viewport, ' ')).toBe(true);
        expect(viewport.style.cursor).toBe('grab');
        // Auto-repeat is prevented too, or the focused viewport would scroll.
        expect(press(viewport, ' ')).toBe(true);
        viewport.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true }));
        expect(viewport.style.cursor).toBe('');
    });

    it('does not move focus on a mouse press on the toolbar', () => {
        const { root } = setup();
        const zoomIn = root.querySelector('.zoom-in') as HTMLElement;
        const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        zoomIn.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
    });
});

describe('mountPreview: the diagnostics panel follows the mode', () => {
    beforeEach(() => {
        document.head.innerHTML = '';
        document.body.innerHTML = '';
        __resetPreviewShellStylesheetForTests();
    });

    type Rgba = [number, number, number, number];

    function parseColor(value: string): Rgba {
        const short = value.replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i, '#$1$1$2$2$3$3');
        const hex = /^#([0-9a-f]{6})$/i.exec(short)?.[1];
        if (hex) {
            const n = Number.parseInt(hex, 16);
            return [n >> 16, (n >> 8) & 255, n & 255, 1];
        }
        const parts = /^rgba?\(([^)]+)\)$/.exec(value)?.[1]?.split(',').map(Number);
        if (!parts) throw new Error(`unreadable color "${value}"`);
        return [parts[0], parts[1], parts[2], parts[3] ?? 1];
    }

    /** WCAG contrast of `fg` on `panel` composited over the preview's background. */
    function contrast(fg: string, panel: string, behind: string): number {
        const [r, g, b, a] = parseColor(panel);
        const base = parseColor(behind);
        const bg = [r, g, b].map((c, i) => c * a + base[i] * (1 - a));
        const luminance = (rgb: number[]): number => {
            const [x, y, z] = rgb.map((c) => {
                const s = c / 255;
                return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * x + 0.7152 * y + 0.0722 * z;
        };
        const l1 = luminance(parseColor(fg).slice(0, 3));
        const l2 = luminance(bg);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }

    function styles(mode: 'light' | 'dark') {
        const root = mountRoot();
        const handle = mountPreview(root, { mode });
        handle.setDiagnostics([SAMPLE_DIAGNOSTIC, { ...SAMPLE_DIAGNOSTIC, severity: 'warning' }]);
        const color = (selector: string): string =>
            getComputedStyle(root.querySelector(selector) as HTMLElement).color;
        return {
            color,
            panel: getComputedStyle(root.querySelector('.diagnostics') as HTMLElement)
                .backgroundColor,
            behind: getComputedStyle(root).backgroundColor,
        };
    }

    it.each(['light', 'dark'] as const)('reads at 4.5:1 or better in %s mode', (mode) => {
        const { color, panel, behind } = styles(mode);
        for (const selector of [
            '.msg-cell',
            '.loc-cell',
            '.diag-summary',
            '.sev-error',
            '.sev-warning',
            '.open-problems',
        ]) {
            expect(contrast(color(selector), panel, behind), selector).toBeGreaterThanOrEqual(4.5);
        }
    });

    it("keeps a host's own --nl-preview-* tokens in both modes", () => {
        const host = document.createElement('style');
        host.textContent =
            ':root { --nl-preview-widget-bg: #010203; --nl-preview-error: #040506; }';
        mountPreview(mountRoot());
        document.head.appendChild(host);
        for (const mode of ['light', 'dark'] as const) {
            const { color, panel } = styles(mode);
            expect(panel).toBe('#010203');
            expect(color('.sev-error')).toBe('#040506');
        }
    });
});

describe('mountPreview: setSvg with an empty string', () => {
    beforeEach(() => {
        document.head.innerHTML = '';
        document.body.innerHTML = '';
        __resetPreviewShellStylesheetForTests();
    });

    it('clears the diagram, its minimap and the rows about it', () => {
        const root = mountRoot();
        const handle = mountPreview(root);
        stubViewportDims(root, 400, 300);
        handle.setSvg(SAMPLE_SVG);
        handle.setZoom(3);
        handle.setDiagnostics([SAMPLE_DIAGNOSTIC]);
        handle.setSvg('');
        expect(root.querySelector('.canvas svg')).toBeNull();
        expect(root.querySelector('.minimap-canvas svg')).toBeNull();
        expect(root.querySelector('.minimap')?.classList.contains('hidden')).toBe(true);
        expect(root.querySelector('.diagnostics')?.classList.contains('show')).toBe(false);
        expect(root.querySelector('.canvas')?.classList.contains('dimmed')).toBe(false);
        expect(root.querySelectorAll('.diag-table tbody tr')).toHaveLength(0);
    });
});

type Gestures = 'full' | 'cooperative';

/**
 * A preview of the 800 x 600 sample in a 400 x 300 viewport. happy-dom has no
 * layout, so the viewport and the canvas sit at 0,0 and scroll is not clamped:
 * the gesture arithmetic reads straight off the client coordinates.
 */
function setupGestures(gestures?: Gestures) {
    const root = mountRoot();
    const handle = mountPreview(root, gestures ? { gestures } : {});
    stubViewportDims(root, 400, 300);
    handle.setSvg(SAMPLE_SVG);
    const q = <T extends Element = HTMLElement>(selector: string): T =>
        root.querySelector(selector) as unknown as T;
    const viewport = q('.viewport');
    return { root, handle, viewport, hint: q('.gesture-hint'), q };
}

/** One pointer event; pointer 1 is the first finger down (the primary one). */
function pointer(
    target: EventTarget,
    type: 'down' | 'move' | 'up' | 'cancel',
    pointerId: number,
    x = 0,
    y = 0,
    pointerType = 'touch',
): void {
    target.dispatchEvent(
        new PointerEvent(`pointer${type}`, {
            bubbles: true,
            cancelable: true,
            pointerId,
            pointerType,
            isPrimary: pointerId === 1,
            clientX: x,
            clientY: y,
        }),
    );
}

/** Two fingers down, 100 px apart around (150, 100). */
function startPinch(viewport: HTMLElement): void {
    pointer(viewport, 'down', 1, 100, 100);
    pointer(viewport, 'down', 2, 200, 100);
}

function resetShell(): void {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    __resetPreviewShellStylesheetForTests();
}

describe.each(['full', 'cooperative'] as const)('mountPreview: two fingers, %s', (gestures) => {
    beforeEach(resetShell);
    afterEach(() => vi.useRealTimers());

    it('zooms around the midpoint and moves the diagram as the midpoint moves', () => {
        const { handle, viewport } = setupGestures(gestures);
        handle.setZoom(1);
        startPinch(viewport);
        // Twice as far apart (100 to 200), midpoint from 150 to 200.
        pointer(viewport, 'move', 2, 300, 100);
        expect(handle.getZoom()).toBe(2);
        // The point held, (150, 100) at 100%, is now (300, 200) and sits under (200, 100).
        expect(viewport.scrollLeft).toBe(100);
        expect(viewport.scrollTop).toBe(100);
    });

    it('pans without zooming when both fingers move together', () => {
        const { handle, viewport } = setupGestures(gestures);
        handle.setZoom(2);
        viewport.scrollLeft = 300;
        viewport.scrollTop = 200;
        startPinch(viewport);
        // Along the line between them, one report at a time: the spread is
        // 120 px between the two, and 100 again after both.
        pointer(viewport, 'move', 1, 80, 100);
        pointer(viewport, 'move', 2, 180, 100);
        expect(handle.getZoom()).toBe(2);
        const from = { left: viewport.scrollLeft, top: viewport.scrollTop };
        pointer(viewport, 'move', 1, 50, 70);
        pointer(viewport, 'move', 2, 150, 70);
        expect(handle.getZoom()).toBe(2);
        expect(viewport.scrollLeft - from.left).toBe(30);
        expect(viewport.scrollTop - from.top).toBe(30);
    });

    it('stops at the zoom limits', () => {
        const { handle, viewport } = setupGestures(gestures);
        handle.setZoom(1);
        startPinch(viewport);
        pointer(viewport, 'move', 2, 100_000, 100);
        expect(handle.getZoom()).toBe(20);
        pointer(viewport, 'move', 2, 101, 100);
        expect(handle.getZoom()).toBe(0.05);
    });
});

describe('mountPreview: fingers', () => {
    beforeEach(resetShell);
    afterEach(() => vi.useRealTimers());

    function resize(root: HTMLElement, width: number, height: number): void {
        vi.useFakeTimers();
        stubViewportDims(root, width, height);
        window.dispatchEvent(new Event('resize'));
        vi.advanceTimersByTime(60);
    }

    it('leaves the fit on after a two-finger tap', () => {
        const { root, handle, viewport } = setupGestures();
        pointer(viewport, 'down', 1, 100, 100);
        pointer(viewport, 'down', 2, 200, 100);
        pointer(viewport, 'move', 2, 203, 102);
        pointer(viewport, 'up', 1);
        pointer(viewport, 'up', 2);
        expect(handle.getZoom()).toBe(0.5);
        resize(root, 800, 600);
        expect(handle.getZoom()).toBe(1);
    });

    it('is not re-fitted by a resize during a pinch', () => {
        const { root, handle, viewport } = setupGestures();
        startPinch(viewport);
        pointer(viewport, 'move', 2, 300, 100);
        const zoom = handle.getZoom();
        expect(zoom).toBe(1);
        // A re-fit to this size would be 200%.
        resize(root, 1600, 1200);
        expect(handle.getZoom()).toBe(zoom);
    });

    it('measures from the fit a resize made before the fingers moved', () => {
        const { root, handle, viewport } = setupGestures();
        pointer(viewport, 'down', 1, 100, 100);
        pointer(viewport, 'down', 2, 200, 100);
        resize(root, 800, 600);
        pointer(viewport, 'move', 2, 300, 100);
        expect(handle.getZoom()).toBe(2);
    });

    it("keeps the browser's own pinch zoom off the viewport, and only there", () => {
        const { root, viewport } = setupGestures();
        expect(getComputedStyle(viewport).touchAction).toBe('pan-x pan-y');
        expect(getComputedStyle(root).touchAction).not.toBe('pan-x pan-y');
    });

    it('leaves one finger to the browser', () => {
        const { handle, viewport } = setupGestures();
        pointer(viewport, 'down', 1, 100, 100);
        pointer(viewport, 'move', 1, 300, 250);
        expect(handle.getZoom()).toBe(0.5);
        expect(viewport.scrollLeft).toBe(0);
        const move = new TouchEvent('touchmove', { bubbles: true, cancelable: true });
        viewport.dispatchEvent(move);
        expect(move.defaultPrevented).toBe(false);
    });

    it('keeps the browser from panning with two', () => {
        const { viewport } = setupGestures();
        pointer(viewport, 'down', 1, 100, 100);
        pointer(viewport, 'down', 2, 200, 100);
        const move = new TouchEvent('touchmove', { bubbles: true, cancelable: true });
        viewport.dispatchEvent(move);
        expect(move.defaultPrevented).toBe(true);
    });

    it.each(['up', 'cancel'] as const)(
        'ends the pinch on a finger %s, and starts afresh',
        (end) => {
            const { handle, viewport } = setupGestures();
            handle.setZoom(1);
            startPinch(viewport);
            pointer(viewport, 'move', 2, 300, 100);
            pointer(viewport, end, 2, 300, 100);
            pointer(viewport, 'move', 1, 20, 100);
            expect(handle.getZoom()).toBe(2);
            // A new second finger pairs from where it lands: no jump.
            pointer(viewport, 'down', 3, 120, 100);
            pointer(viewport, 'move', 3, 123, 100);
            expect(handle.getZoom()).toBe(2);
            pointer(viewport, 'move', 3, 220, 100);
            expect(handle.getZoom()).toBe(4);
        },
    );

    it('ignores a third finger, and takes it up without a jump when one of two lifts', () => {
        const { handle, viewport } = setupGestures();
        handle.setZoom(1);
        startPinch(viewport);
        pointer(viewport, 'down', 3, 100, 300);
        pointer(viewport, 'move', 3, 390, 290);
        pointer(viewport, 'move', 3, 100, 300);
        expect(handle.getZoom()).toBe(1);
        // The first two still pinch; then one of them goes.
        pointer(viewport, 'move', 2, 250, 100);
        expect(handle.getZoom()).toBe(1.5);
        pointer(viewport, 'up', 2);
        pointer(viewport, 'move', 3, 100, 303);
        expect(handle.getZoom()).toBe(1.5);
        // Fingers 1 and 3 are now the pair: 200 px apart, then 400.
        pointer(viewport, 'move', 3, 100, 500);
        expect(handle.getZoom()).toBe(3);
    });

    it('does not pinch with a finger that started on the toolbar or the minimap', () => {
        const { handle, viewport, q } = setupGestures();
        handle.setZoom(1);
        for (const elsewhere of [q('.chrome'), q('.minimap-canvas')]) {
            pointer(elsewhere, 'down', 1, 100, 100);
            pointer(viewport, 'down', 2, 200, 100);
            pointer(viewport, 'move', 2, 220, 100);
            pointer(viewport, 'move', 2, 340, 100);
            expect(handle.getZoom()).toBe(1);
            pointer(viewport, 'up', 2);
            pointer(elsewhere, 'up', 1);
        }
    });

    it('drops a finger whose lift never arrived when the next first finger lands', () => {
        const { handle, viewport, q } = setupGestures();
        handle.setZoom(1);
        pointer(viewport, 'down', 1, 100, 100);
        // A redraw took the finger's target away; its pointerup is never heard.
        pointer(q('.chrome'), 'down', 1, 10, 10);
        pointer(viewport, 'down', 2, 200, 100);
        pointer(viewport, 'move', 2, 220, 100);
        pointer(viewport, 'move', 2, 340, 100);
        expect(handle.getZoom()).toBe(1);
    });

    it('swallows the click a gesture ends in, and no later one', () => {
        const { viewport, q } = setupGestures();
        const target = q('.canvas rect');
        const clicked = vi.fn();
        target.addEventListener('click', clicked);
        const click = (detail: number): MouseEvent => {
            const event = new MouseEvent('click', { bubbles: true, cancelable: true, detail });
            target.dispatchEvent(event);
            return event;
        };
        startPinch(viewport);
        pointer(viewport, 'up', 2);
        pointer(viewport, 'up', 1);
        expect(click(1).defaultPrevented).toBe(true);
        expect(clicked).not.toHaveBeenCalled();
        // Enter on a focused link is not the gesture's click.
        click(0);
        expect(clicked).toHaveBeenCalledTimes(1);
        // Nor is the next tap's.
        pointer(viewport, 'down', 1, 100, 100);
        pointer(viewport, 'up', 1);
        expect(click(1).defaultPrevented).toBe(false);
        expect(clicked).toHaveBeenCalledTimes(2);
    });
});

describe('mountPreview: the use-two-fingers hint', () => {
    beforeEach(resetShell);
    afterEach(() => vi.useRealTimers());

    function drag(viewport: HTMLElement): void {
        pointer(viewport, 'down', 1, 100, 100);
        pointer(viewport, 'move', 1, 100, 140);
    }

    it('shows when one finger drags a cooperative preview, then goes', () => {
        const { viewport, hint } = setupGestures('cooperative');
        vi.useFakeTimers();
        pointer(viewport, 'down', 1, 100, 100);
        pointer(viewport, 'move', 1, 102, 103);
        expect(hint.hidden).toBe(true);
        pointer(viewport, 'move', 1, 100, 140);
        expect(hint.hidden).toBe(false);
        expect(hint.textContent).toBe('Use two fingers to move the diagram');
        pointer(viewport, 'up', 1);
        vi.advanceTimersByTime(1500);
        expect(hint.hidden).toBe(true);
    });

    it('shows when the browser takes the drag to scroll the page', () => {
        const { viewport, hint } = setupGestures('cooperative');
        pointer(viewport, 'down', 1, 100, 100);
        pointer(viewport, 'cancel', 1, 100, 100);
        expect(hint.hidden).toBe(false);
    });

    it('goes when a second finger lands, and stays away as the fingers lift', () => {
        const { viewport, hint } = setupGestures('cooperative');
        drag(viewport);
        pointer(viewport, 'down', 2, 200, 100);
        expect(hint.hidden).toBe(true);
        pointer(viewport, 'up', 2);
        pointer(viewport, 'move', 1, 100, 300);
        pointer(viewport, 'cancel', 1);
        expect(hint.hidden).toBe(true);
    });

    it('goes when only the touches report the second finger', () => {
        const { viewport, hint } = setupGestures('cooperative');
        // The first finger moved first, so the browser cancelled it.
        drag(viewport);
        pointer(viewport, 'cancel', 1);
        const touchstart = new TouchEvent('touchstart', { bubbles: true });
        Object.defineProperty(touchstart, 'touches', { value: { length: 2 } });
        viewport.dispatchEvent(touchstart);
        expect(hint.hidden).toBe(true);
    });

    it('never shows in full mode, which is the default', () => {
        const { root, viewport, hint } = setupGestures();
        expect(root.getAttribute('data-nl-gestures')).toBe('full');
        drag(viewport);
        pointer(viewport, 'cancel', 1);
        expect(hint.hidden).toBe(true);
    });

    it('follows setGestures', () => {
        const { root, handle, viewport, hint } = setupGestures('full');
        handle.setGestures('cooperative');
        expect(root.getAttribute('data-nl-gestures')).toBe('cooperative');
        drag(viewport);
        expect(hint.hidden).toBe(false);
        handle.setGestures('full');
        expect(root.getAttribute('data-nl-gestures')).toBe('full');
        expect(hint.hidden).toBe(true);
        handle.dispose();
        expect(root.hasAttribute('data-nl-gestures')).toBe(false);
    });
});

describe("mountPreview: Safari's gesture events", () => {
    beforeEach(resetShell);

    function gesture(target: Element, phase: 'start' | 'change' | 'end', scale: number): Event {
        const event = new Event(`gesture${phase}`, { bubbles: true, cancelable: true });
        Object.assign(event, { scale, clientX: 100, clientY: 50 });
        target.dispatchEvent(event);
        return event;
    }

    function touch(target: Element, type: 'start' | 'end', contacts: number): void {
        const touches = Array.from({ length: contacts }, () => ({}) as Touch);
        const event = new TouchEvent(`touch${type}`, { bubbles: true });
        Object.defineProperty(event, 'touches', { value: touches });
        target.dispatchEvent(event);
    }

    it('zooms with a trackpad pinch, around the pointer, and keeps the page unzoomed', () => {
        const { handle, viewport } = setupGestures();
        handle.setZoom(1);
        expect(gesture(viewport, 'start', 1).defaultPrevented).toBe(true);
        expect(gesture(viewport, 'change', 1.5).defaultPrevented).toBe(true);
        // `scale` counts from the start of the gesture, not from the last event.
        gesture(viewport, 'change', 2);
        expect(handle.getZoom()).toBe(2);
        expect(viewport.scrollLeft).toBe(100);
        expect(viewport.scrollTop).toBe(50);
        expect(gesture(viewport, 'end', 2).defaultPrevented).toBe(true);
        gesture(viewport, 'change', 4);
        expect(handle.getZoom()).toBe(2);
    });

    it('leaves a pinch by fingers to the pointers (iOS sends both)', () => {
        const { handle, viewport } = setupGestures();
        handle.setZoom(1);
        startPinch(viewport);
        gesture(viewport, 'start', 1);
        gesture(viewport, 'change', 3);
        expect(handle.getZoom()).toBe(1);
    });

    it('leaves it too when the browser has taken the pointers to scroll', () => {
        const { handle, viewport } = setupGestures();
        handle.setZoom(1);
        touch(viewport, 'start', 2);
        gesture(viewport, 'start', 1);
        expect(gesture(viewport, 'change', 3).defaultPrevented).toBe(true);
        expect(handle.getZoom()).toBe(1);
        touch(viewport, 'end', 0);
        gesture(viewport, 'start', 1);
        gesture(viewport, 'change', 3);
        expect(handle.getZoom()).toBe(3);
    });
});

describe('mountPreview: the minimap', () => {
    beforeEach(resetShell);
    afterEach(() => vi.useRealTimers());

    /** At 200% the diagram is 1600 x 1200; the map is 120 x 90. */
    function setup() {
        const s = setupGestures();
        s.handle.setZoom(2);
        const map = s.q('.minimap-canvas');
        vi.spyOn(map, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 120, 90));
        const at = () => [s.viewport.scrollLeft, s.viewport.scrollTop];
        return { ...s, map, at };
    }

    it.each(['touch', 'mouse'])('drags the view by %s, off the map too', (type) => {
        const { map, at } = setup();
        pointer(map, 'down', 1, 60, 45, type);
        expect(at()).toEqual([600, 450]);
        pointer(document.body, 'move', 1, 90, 45, type);
        expect(at()).toEqual([1000, 450]);
        pointer(document.body, 'up', 1, 90, 45, type);
        pointer(document.body, 'move', 1, 30, 45, type);
        expect(at()).toEqual([1000, 450]);
    });

    it('stops on a cancelled finger', () => {
        const { map, at } = setup();
        pointer(map, 'down', 1, 60, 45);
        pointer(map, 'cancel', 1);
        pointer(map, 'move', 1, 90, 45);
        expect(at()).toEqual([600, 450]);
    });

    it('takes one finger: a second neither jumps the view nor drags on', () => {
        const { map, at } = setup();
        pointer(map, 'down', 1, 60, 45);
        pointer(map, 'down', 2, 90, 45);
        expect(at()).toEqual([600, 450]);
        pointer(map, 'move', 1, 30, 45);
        pointer(map, 'move', 2, 30, 45);
        expect(at()).toEqual([600, 450]);
    });

    it('stays unfaded while a finger drags it', () => {
        vi.useFakeTimers();
        const { map, q } = setup();
        pointer(map, 'down', 1, 60, 45);
        vi.advanceTimersByTime(1900);
        pointer(map, 'move', 1, 90, 45);
        vi.advanceTimersByTime(1900);
        expect(q('.minimap').classList.contains('faded')).toBe(false);
    });
});

describe('mountPreview: wheel and arrow keys in a cooperative preview', () => {
    beforeEach(resetShell);

    function mountOn(pointer: 'coarse' | 'fine', gestures: 'full' | 'cooperative') {
        vi.spyOn(window, 'matchMedia').mockImplementation(
            (query) =>
                ({
                    matches: query === '(pointer: coarse)' && pointer === 'coarse',
                    addEventListener: () => {},
                    removeEventListener: () => {},
                }) as unknown as MediaQueryList,
        );
        const root = mountRoot();
        mountPreview(root, { gestures }).setSvg(SAMPLE_SVG);
        return root.querySelector('.viewport') as HTMLElement;
    }

    function wheel(viewport: HTMLElement, init: WheelEventInit): WheelEvent {
        const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
        // happy-dom drops the modifier and mode fields of a WheelEvent's init.
        for (const key of ['shiftKey', 'deltaMode'] as const) {
            Object.defineProperty(event, key, {
                value: init[key] ?? (key === 'shiftKey' ? false : 0),
            });
        }
        viewport.dispatchEvent(event);
        return event;
    }

    function press(viewport: HTMLElement, key: string): KeyboardEvent {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        viewport.dispatchEvent(event);
        return event;
    }

    it('scrolls the diagram by wheel where the screen is touch-first', () => {
        const viewport = mountOn('coarse', 'cooperative');
        const event = wheel(viewport, { deltaX: 30, deltaY: 50 });
        expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([30, 50]);
        expect(event.defaultPrevented).toBe(true);
    });

    it('turns a Shift wheel sideways, and counts lines as pixels', () => {
        const viewport = mountOn('coarse', 'cooperative');
        wheel(viewport, { deltaY: 3, deltaMode: 1, shiftKey: true });
        expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([48, 0]);
    });

    it('scrolls the diagram by arrow key', () => {
        const viewport = mountOn('coarse', 'cooperative');
        const right = press(viewport, 'ArrowRight');
        press(viewport, 'ArrowDown');
        expect([viewport.scrollLeft, viewport.scrollTop]).toEqual([40, 40]);
        expect(right.defaultPrevented).toBe(true);
    });

    it.each([
        ['fine', 'cooperative'],
        ['coarse', 'full'],
    ] as const)('leaves both to the browser (%s pointer, %s)', (pointer, gestures) => {
        const viewport = mountOn(pointer, gestures);
        const scrolled = wheel(viewport, { deltaY: 50 });
        const pressed = press(viewport, 'ArrowDown');
        expect(viewport.scrollTop).toBe(0);
        expect(scrolled.defaultPrevented || pressed.defaultPrevented).toBe(false);
    });
});
