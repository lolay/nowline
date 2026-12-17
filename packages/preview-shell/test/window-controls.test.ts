import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    __resetPreviewShellStylesheetForTests,
    type DiagnosticRow,
    dateToWindowBound,
    mountPreview,
    type PreviewHandle,
    windowBoundToDate,
} from '../src/index.js';

// The From and Until rows of the More menu (specs/render-from.md D10): the
// baseline is the row's value until the reader chooses; choosing is an
// override the host re-renders with; Clear is a `null` override, which is not
// the same as no override; Reset returns to the baseline; a window the layout
// refuses leaves the last good diagram and marks the row.

const SAMPLE_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><rect width="800" height="600" fill="#333"/></svg>';

function windowError(code: string, message = 'refused'): DiagnosticRow {
    return {
        severity: 'error',
        code,
        message,
        file: '/workspace/sample.nowline',
        line: 1,
        column: 1,
    };
}

function mountRoot(): HTMLElement {
    const root = document.createElement('div');
    root.style.width = '600px';
    root.style.height = '400px';
    document.body.appendChild(root);
    return root;
}

function text(root: HTMLElement, selector: string): string {
    return root.querySelector(selector)?.textContent ?? '';
}

/** Open the More menu and one of the date rows' calendars. */
function openPicker(root: HTMLElement, row: 'now' | 'from' | 'until'): void {
    root.querySelector<HTMLButtonElement>('.more-toggle')?.click();
    root.querySelector<HTMLButtonElement>(`.${row}-toggle`)?.click();
}

function clickDay(root: HTMLElement, day: number): void {
    const btn = Array.from(root.querySelectorAll<HTMLButtonElement>('.cal-day')).find(
        (b) => b.textContent === String(day),
    );
    expect(btn).toBeDefined();
    btn?.click();
}

function clickFooter(root: HTMLElement, label: string): void {
    const btn = Array.from(root.querySelectorAll<HTMLButtonElement>('.cal-footer-btn')).find(
        (b) => b.textContent === label,
    );
    expect(btn).toBeDefined();
    btn?.click();
}

describe('preview shell: From and Until rows', () => {
    let handle: PreviewHandle | undefined;

    beforeEach(() => {
        document.head.innerHTML = '';
        document.body.innerHTML = '';
        __resetPreviewShellStylesheetForTests();
    });

    afterEach(() => {
        handle?.dispose();
        handle = undefined;
        document.body.innerHTML = '';
        vi.restoreAllMocks();
    });

    it('renders both rows under Now, unset reading Start and End', () => {
        const root = mountRoot();
        handle = mountPreview(root, { locale: 'en-US' });
        const labels = Array.from(root.querySelectorAll('.more-menu .more-label')).map(
            (el) => el.textContent,
        );
        const now = labels.indexOf('Now:');
        expect(now).toBeGreaterThan(-1);
        expect(labels.slice(now, now + 3)).toEqual(['Now:', 'From:', 'Until:']);
        expect(text(root, '.from-label')).toBe('Start');
        expect(text(root, '.until-label')).toBe('End');
    });

    it('shows the baseline as each row value until the reader overrides it', () => {
        const root = mountRoot();
        const onViewOptions = vi.fn();
        handle = mountPreview(root, {
            locale: 'en-US',
            onViewOptions,
            viewBaseline: { from: '2026-02-16', until: '2026-03-15' },
        });
        expect(text(root, '.from-label')).toBe('Feb 16, 2026');
        expect(text(root, '.until-label')).toBe('Mar 15, 2026');
        // A baseline is not an override: nothing was posted.
        expect(onViewOptions).not.toHaveBeenCalled();
    });

    it('treats a baseline that is not a date as no bound', () => {
        const root = mountRoot();
        handle = mountPreview(root, {
            locale: 'en-US',
            viewBaseline: { from: 'soon', until: null },
        });
        expect(text(root, '.from-label')).toBe('Start');
        expect(text(root, '.until-label')).toBe('End');
    });

    it('opens the calendar on the baseline date and re-renders through onViewOptions when a day is chosen', () => {
        const root = mountRoot();
        const onViewOptions = vi.fn();
        handle = mountPreview(root, {
            locale: 'en-US',
            onViewOptions,
            viewBaseline: { from: '2026-02-16', until: '2026-03-15' },
        });
        openPicker(root, 'from');
        expect(text(root, '.from-picker .cal-heading')).toBe('February 2026');
        expect(root.querySelector('.from-picker .cal-day.is-selected')?.textContent).toBe('16');
        clickDay(root, 20);
        expect(onViewOptions).toHaveBeenCalledTimes(1);
        // Only the field the reader chose is in the override.
        expect(onViewOptions.mock.calls[0][0]).toEqual({ from: '2026-02-20' });
        expect(text(root, '.from-label')).toBe('Feb 20, 2026');
        expect(root.querySelector<HTMLElement>('.from-picker')?.hidden).toBe(true);
        // Until keeps showing its baseline.
        expect(text(root, '.until-label')).toBe('Mar 15, 2026');
    });

    it('carries both overrides once both rows were chosen', () => {
        const root = mountRoot();
        const onViewOptions = vi.fn();
        handle = mountPreview(root, {
            locale: 'en-US',
            onViewOptions,
            viewBaseline: { from: '2026-02-16', until: '2026-03-15' },
        });
        openPicker(root, 'from');
        clickDay(root, 18);
        openPicker(root, 'until');
        expect(text(root, '.until-picker .cal-heading')).toBe('March 2026');
        clickDay(root, 10);
        expect(onViewOptions).toHaveBeenCalledTimes(2);
        expect(onViewOptions.mock.calls[1][0]).toEqual({ from: '2026-02-18', until: '2026-03-10' });
    });

    it('offers only one open calendar at a time, with day cells for the open one', () => {
        const root = mountRoot();
        handle = mountPreview(root, { locale: 'en-US' });
        openPicker(root, 'now');
        root.querySelector<HTMLButtonElement>('.from-toggle')?.click();
        expect(root.querySelector<HTMLElement>('.now-picker')?.hidden).toBe(true);
        expect(root.querySelector<HTMLElement>('.from-picker')?.hidden).toBe(false);
        expect(root.querySelectorAll('.cal-day').length).toBeGreaterThan(27);
        expect(root.querySelectorAll('.now-picker:not(.from-picker) .cal-day').length).toBe(0);
    });

    it("opens an unset bound on the other bound's month, else today's, not the last month paged to", () => {
        const root = mountRoot();
        handle = mountPreview(root, {
            locale: 'en-US',
            viewBaseline: { until: '2026-03-15' },
        });
        // Page the Now calendar away first, so a stale month would show.
        openPicker(root, 'now');
        root.querySelector<HTMLButtonElement>('.cal-nav-btn')?.click();
        root.querySelector<HTMLButtonElement>('.from-toggle')?.click();
        expect(text(root, '.from-picker .cal-heading')).toBe('March 2026');

        // Neither bound set: today's month.
        handle.setViewBaseline({ until: null }, false);
        root.querySelector<HTMLButtonElement>('.from-toggle')?.click();
        root.querySelector<HTMLButtonElement>('.from-toggle')?.click();
        const today = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(
            new Date(),
        );
        expect(text(root, '.from-picker .cal-heading')).toBe(today);
    });

    it('Clear posts a null override, distinct from no override, and the row reads Start', () => {
        const root = mountRoot();
        const onViewOptions = vi.fn();
        handle = mountPreview(root, {
            locale: 'en-US',
            onViewOptions,
            viewBaseline: { from: '2026-02-16', until: '2026-03-15' },
        });
        openPicker(root, 'from');
        clickFooter(root, 'Clear');
        expect(onViewOptions).toHaveBeenCalledTimes(1);
        const posted = onViewOptions.mock.calls[0][0] as Record<string, unknown>;
        expect(posted).toEqual({ from: null });
        expect('until' in posted).toBe(false);
        expect(text(root, '.from-label')).toBe('Start');

        openPicker(root, 'until');
        clickFooter(root, 'Clear');
        expect(onViewOptions.mock.calls[1][0]).toEqual({ from: null, until: null });
        expect(text(root, '.until-label')).toBe('End');
    });

    it("a baseline pushed later does not undo the reader's override", () => {
        const root = mountRoot();
        handle = mountPreview(root, {
            locale: 'en-US',
            viewBaseline: { from: '2026-02-16' },
        });
        openPicker(root, 'from');
        clickDay(root, 20);
        handle.setViewBaseline({ from: '2026-04-01', until: '2026-05-01' });
        // From stays the reader's; Until had no override, so it follows.
        expect(text(root, '.from-label')).toBe('Feb 20, 2026');
        expect(text(root, '.until-label')).toBe('May 1, 2026');
    });

    it('Reset returns both rows to the baseline and stops posting them', () => {
        const root = mountRoot();
        const onViewOptions = vi.fn();
        handle = mountPreview(root, {
            locale: 'en-US',
            onViewOptions,
            viewBaseline: { from: '2026-02-16', until: '2026-03-15' },
        });
        openPicker(root, 'from');
        clickDay(root, 20);
        openPicker(root, 'until');
        clickFooter(root, 'Clear');
        expect(text(root, '.until-label')).toBe('End');

        handle.setViewBaseline({ from: '2026-02-16', until: '2026-03-15' }, true);
        expect(text(root, '.from-label')).toBe('Feb 16, 2026');
        expect(text(root, '.until-label')).toBe('Mar 15, 2026');

        // The overrides are gone: a later choice carries only itself.
        onViewOptions.mockClear();
        openPicker(root, 'until');
        clickDay(root, 12);
        expect(onViewOptions.mock.calls[0][0]).toEqual({ until: '2026-03-12' });
    });

    it('leaves Now as it was: the From picker does not touch it', () => {
        const root = mountRoot();
        const onViewOptions = vi.fn();
        handle = mountPreview(root, { locale: 'en-US', onViewOptions });
        openPicker(root, 'from');
        clickDay(root, 3);
        expect(text(root, '.now-label')).toBe('Today');
        expect(onViewOptions.mock.calls[0][0]).not.toHaveProperty('now');
    });

    describe('an invalid window', () => {
        function rowsInError(root: HTMLElement): string[] {
            return ['from', 'until'].filter((key) =>
                root.querySelector(`.${key}-row`)?.classList.contains('invalid'),
            );
        }

        it('keeps the last good render, dims it and marks the From row', () => {
            const root = mountRoot();
            handle = mountPreview(root, { locale: 'en-US' });
            handle.setSvg(SAMPLE_SVG);
            expect(rowsInError(root)).toEqual([]);

            handle.setDiagnostics([windowError('start-bound-after-end')]);

            // The diagram is still there, under the error.
            expect(root.querySelector('.canvas svg')).not.toBeNull();
            expect(root.querySelector('.canvas')?.classList.contains('dimmed')).toBe(true);
            expect(root.querySelector('.diagnostics')?.classList.contains('show')).toBe(true);
            expect(rowsInError(root)).toEqual(['from']);
            expect(root.querySelector('.from-toggle')?.getAttribute('aria-invalid')).toBe('true');
            expect(root.querySelector('.until-toggle')?.hasAttribute('aria-invalid')).toBe(false);
        });

        it('marks the Until row when the cutoff is before the roadmap start', () => {
            const root = mountRoot();
            handle = mountPreview(root, { locale: 'en-US' });
            handle.setSvg(SAMPLE_SVG);
            handle.setDiagnostics([windowError('cutoff-before-start')]);
            expect(rowsInError(root)).toEqual(['until']);
        });

        it('marks the row the reader just changed when From is after Until', () => {
            const root = mountRoot();
            handle = mountPreview(root, {
                locale: 'en-US',
                viewBaseline: { from: '2026-02-16', until: '2026-03-15' },
            });
            handle.setSvg(SAMPLE_SVG);
            openPicker(root, 'until');
            clickDay(root, 1);
            handle.setDiagnostics([windowError('start-bound-after-cutoff')]);
            expect(rowsInError(root)).toEqual(['until']);
        });

        it("forgets the reader's last edit on a reset, so a baseline window error marks both rows", () => {
            const root = mountRoot();
            handle = mountPreview(root, {
                locale: 'en-US',
                viewBaseline: { from: '2026-05-16', until: '2026-03-15' },
            });
            openPicker(root, 'until');
            clickDay(root, 1);
            handle.setViewBaseline({ from: '2026-05-16', until: '2026-03-15' }, true);
            handle.setDiagnostics([windowError('start-bound-after-cutoff')]);
            expect(rowsInError(root)).toEqual(['from', 'until']);
        });

        it('marks both rows when From is after Until and the reader changed neither', () => {
            const root = mountRoot();
            handle = mountPreview(root, {
                locale: 'en-US',
                viewBaseline: { from: '2026-05-16', until: '2026-03-15' },
            });
            handle.setDiagnostics([windowError('start-bound-after-cutoff')]);
            expect(rowsInError(root)).toEqual(['from', 'until']);
        });

        it('clears the mark when the next render draws', () => {
            const root = mountRoot();
            handle = mountPreview(root, { locale: 'en-US' });
            handle.setSvg(SAMPLE_SVG);
            handle.setDiagnostics([windowError('start-bound-after-end')]);
            expect(rowsInError(root)).toEqual(['from']);
            handle.setSvg(SAMPLE_SVG);
            expect(rowsInError(root)).toEqual([]);
            expect(root.querySelector('.canvas')?.classList.contains('dimmed')).toBe(false);
            expect(root.querySelector('.from-toggle')?.hasAttribute('aria-invalid')).toBe(false);
        });

        it('marks no row for an error that is not about the window', () => {
            const root = mountRoot();
            handle = mountPreview(root, { locale: 'en-US' });
            handle.setSvg(SAMPLE_SVG);
            handle.setDiagnostics([windowError('parse-error')]);
            expect(rowsInError(root)).toEqual([]);
        });
    });
});

describe('window bound helpers', () => {
    it('turns a bound into a UTC-midnight Date and back', () => {
        const date = windowBoundToDate('2026-02-16');
        expect(date?.toISOString()).toBe('2026-02-16T00:00:00.000Z');
        expect(dateToWindowBound(date)).toBe('2026-02-16');
    });

    it('treats no bound, and a string that names no real day, as no Date', () => {
        expect(windowBoundToDate(null)).toBeUndefined();
        expect(windowBoundToDate(undefined)).toBeUndefined();
        expect(windowBoundToDate('2026-02-30')).toBeUndefined();
        expect(windowBoundToDate('February')).toBeUndefined();
        expect(dateToWindowBound(undefined)).toBeNull();
    });
});
