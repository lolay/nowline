// Live-preview controller — Layer 2 of the preview stack.
//
//   Layer 0: mountPreview()          — imperative viewport (preview-shell)
//   Layer 1: applyRenderResult() etc — shared convention (preview-shell)
//   Layer 2: mountLivePreview()      — this file; owns the render→apply loop
//
// Everything is injectable so any consumer can override the render engine
// (remote renderer, test stub), the apply policy (custom empty-state), or
// add a pre-render gate (e.g. LSP errors that should preempt render).
// The raw PreviewHandle is always exposed so callers can call zoom/fit/etc.
// directly without the controller modelling each command.

import {
    renderSource as defaultRenderSource,
    type RenderOptions,
    type RenderResult,
} from '@nowline/browser';
import {
    type DiagnosticRow,
    dateToWindowBound,
    applyRenderResult as defaultApply,
    type MountPreviewOptions,
    mountPreview,
    type NonWorkingOverride,
    type NowOverride,
    nonWorkingOverrideToDisplay,
    nowOverrideToToday,
    type PreviewHandle,
    type ThemeOverride,
    themeOverrideToDiagramTheme,
    type ViewBaseline,
    type ViewOptionsOverrides,
    type WindowBound,
    windowBoundToDate,
} from '@nowline/preview-shell';

/**
 * Options forwarded to every `renderSource` call (view-state fields managed
 * internally). `from` and `until` are the window's *baseline*: the preview
 * toolbar's From and Until rows show them until the reader picks other dates,
 * and a reader's choice replaces them in the renders it triggers (the host's
 * own `renderOptions` are not rewritten).
 */
export type LiveRenderOptions = Omit<RenderOptions, 'theme' | 'today' | 'showLinks' | 'nonWorking'>;

/** Signature for an injectable render function. */
export type RenderFn = (source: string, opts: RenderOptions) => Promise<RenderResult>;

/** Signature for an injectable apply policy. */
export type ApplyFn = (handle: PreviewHandle, result: RenderResult) => void;

export interface MountLivePreviewOptions
    extends Omit<MountPreviewOptions, 'onViewOptions' | 'viewBaseline' | 'onModeChange'> {
    /** Source string to render on mount (may be omitted for late-set callers). */
    source?: string;
    /**
     * Seed view-state (theme, now, nonWorking, showLinks). The shell toolbar
     * reflects these. `nonWorking` `'file'` (or omitted) leaves the choice to
     * the file's own key.
     */
    initialView?: {
        theme?: ThemeOverride;
        now?: NowOverride;
        nonWorking?: NonWorkingOverride;
        showLinks?: boolean;
    };
    /**
     * Static render options threaded into every render call. `from` and
     * `until` seed the toolbar's From and Until rows; the reader's override
     * wins over them (a cleared row draws with no bound).
     */
    renderOptions?: LiveRenderOptions;
    /**
     * Custom render function. Default: `renderSource` from `@nowline/browser`.
     * Override with a remote renderer, a worker proxy, or a test stub.
     */
    render?: RenderFn;
    /**
     * Custom apply policy. Default: `applyRenderResult` from `@nowline/preview-shell`.
     * Override to change how results map onto the shell (e.g. custom empty-state).
     */
    apply?: ApplyFn;
    /**
     * Gate called before each render. Return a `DiagnosticRow[]` to show those
     * rows directly and skip the render (e.g. LSP errors that preempt a valid
     * output). Return `null` or `undefined` to let the normal render proceed.
     */
    beforeRender?: () => DiagnosticRow[] | null | undefined;
    /**
     * Forwarded from the shell's `onViewOptions` after the controller updates
     * its internal view state and schedules a re-render.
     */
    onViewOptions?: (overrides: ViewOptionsOverrides) => void;
    /** Debounce delay applied to `setSource()` calls, in ms. Default: `0` (no debounce). */
    debounceMs?: number;
}

export interface LivePreviewHandle {
    /** The raw shell handle. Use directly for zoom, fit, mode, etc. */
    handle: PreviewHandle;
    /** Replace the rendered source and trigger a re-render. An empty source clears the diagram. */
    setSource(source: string): void;
    /**
     * Update static render options (locale, width, the `from` and `until`
     * baseline, etc.) and re-render. A From or Until the reader chose in the
     * toolbar stays until the baseline is reset.
     */
    setRenderOptions(opts: LiveRenderOptions): void;
    /**
     * The options the diagram on screen is drawn with: the baseline from
     * `renderOptions` and `initialView` with the reader's choices in the toolbar
     * applied (an `auto` theme resolved to the chrome's light or dark). A host
     * that makes a file of this roadmap (a download) passes these on, so the file
     * matches what the reader sees.
     */
    getRenderOptions(): RenderOptions;
    /** Dispose the controller and the underlying shell. */
    dispose(): void;
}

/**
 * Mount a live-preview controller.
 *
 * ```ts
 * const lp = mountLivePreview(rootEl, { source, initialView: { theme: 'dark' } });
 * lp.setSource(updatedSource);         // re-render on edit
 * lp.handle.fitPage();                 // direct shell access
 * lp.dispose();
 * ```
 *
 * All entry points are injectable — see `MountLivePreviewOptions.render`,
 * `.apply`, and `.beforeRender`. This function lives in `@nowline/preview`
 * (not in `@nowline/preview-shell`) so importing `mountPreview` alone never
 * drags in `@nowline/browser` at runtime.
 */
export function mountLivePreview(
    rootEl: HTMLElement,
    opts: MountLivePreviewOptions = {},
): LivePreviewHandle {
    const {
        source: initialSource = '',
        initialView,
        renderOptions: initialRenderOpts = {},
        render: renderFn = defaultRenderSource,
        apply: applyFn = defaultApply,
        beforeRender,
        onViewOptions: callerOnViewOptions,
        debounceMs = 0,
        ...passThroughOpts
    } = opts;

    // Live view state — mutated by the toolbar's onViewOptions callback.
    const viewState = {
        theme: (initialView?.theme ?? 'auto') as ThemeOverride,
        now: (initialView?.now ?? 'today') as NowOverride,
        nonWorking: (initialView?.nonWorking ?? 'file') as NonWorkingOverride,
        showLinks: initialView?.showLinks !== false,
    };

    // The reader's From and Until, by field: absent means no override (the
    // baseline in `renderOpts` applies), `null` means the reader cleared it.
    const windowOverride: { from?: WindowBound; until?: WindowBound } = {};

    let renderOpts: LiveRenderOptions = initialRenderOpts;
    let currentSource: string = initialSource;
    // Set by a source, spent by the clear that follows it: an empty source clears
    // the diagram once, and with no source yet the shell keeps its placeholder.
    let needsClear = initialSource !== '';
    // Renders can finish out of order. A pass may replace what an earlier one
    // put on screen, never what a later one did.
    let passes = 0;
    let shownPass = 0;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;
    let booted = false;
    let currentMode: 'light' | 'dark' = 'dark';

    const viewBaseline: ViewBaseline = {
        theme: viewState.theme,
        now: viewState.now,
        nonWorking: viewState.nonWorking,
        showLinks: viewState.showLinks,
        from: dateToWindowBound(initialRenderOpts.from),
        until: dateToWindowBound(initialRenderOpts.until),
    };

    const handle = mountPreview(rootEl, {
        ...passThroughOpts,
        viewBaseline,
        onModeChange(mode) {
            if (mode === currentMode) return;
            currentMode = mode;
            if (booted && viewState.theme === 'auto') scheduleRender(false);
        },
        onViewOptions(overrides: ViewOptionsOverrides) {
            if (overrides.theme !== undefined) viewState.theme = overrides.theme;
            if (overrides.now !== undefined) viewState.now = overrides.now;
            if (overrides.nonWorking !== undefined) viewState.nonWorking = overrides.nonWorking;
            if (overrides.showLinks !== undefined) viewState.showLinks = overrides.showLinks;
            // The shell posts every overridden field each time, so what it sends is the
            // whole set: a field it no longer carries (after a reset) is no override.
            delete windowOverride.from;
            delete windowOverride.until;
            if (overrides.from !== undefined) windowOverride.from = overrides.from;
            if (overrides.until !== undefined) windowOverride.until = overrides.until;
            callerOnViewOptions?.(overrides);
            scheduleRender(false);
        },
    });

    function buildRenderOpts(): RenderOptions {
        const diagramTheme =
            viewState.theme === 'auto' ? currentMode : themeOverrideToDiagramTheme(viewState.theme);
        return {
            ...renderOpts,
            theme: diagramTheme,
            today: nowOverrideToToday(viewState.now),
            from:
                'from' in windowOverride ? windowBoundToDate(windowOverride.from) : renderOpts.from,
            until:
                'until' in windowOverride
                    ? windowBoundToDate(windowOverride.until)
                    : renderOpts.until,
            nonWorking: nonWorkingOverrideToDisplay(viewState.nonWorking),
            showLinks: viewState.showLinks,
        };
    }

    async function doRender(): Promise<void> {
        // Yield one microtask so the caller can call dispose() synchronously
        // after mount and have it take effect before the first render starts.
        await Promise.resolve();
        if (disposed) return;
        const pass = ++passes;
        if (!currentSource && needsClear) {
            needsClear = false;
            shownPass = pass;
            handle.setSvg('');
        }
        const gate = beforeRender?.();
        if (gate !== null && gate !== undefined) {
            shownPass = pass;
            handle.setDiagnostics(gate);
            return;
        }
        if (!currentSource) return;
        // Claims the preview for this pass, unless a later one has it.
        const mayShow = (): boolean => {
            if (disposed || pass < shownPass) return false;
            shownPass = pass;
            return true;
        };
        try {
            const result = await renderFn(currentSource, buildRenderOpts());
            if (mayShow()) {
                applyFn(handle, result);
                booted = true;
            }
        } catch (err) {
            if (mayShow()) {
                handle.setFatal(err instanceof Error ? err.message : String(err));
            }
        }
    }

    function scheduleRender(debounce: boolean): void {
        if (disposed) return;
        if (debounceMs > 0 && debounce) {
            if (debounceTimer !== null) clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => {
                debounceTimer = null;
                void doRender();
            }, debounceMs);
        } else {
            void doRender();
        }
    }

    // Kick off initial render.
    scheduleRender(false);

    return {
        handle,
        setSource(source: string): void {
            currentSource = source;
            if (source) needsClear = true;
            scheduleRender(debounceMs > 0);
        },
        setRenderOptions(newOpts: LiveRenderOptions): void {
            renderOpts = newOpts;
            handle.setViewBaseline(
                { from: dateToWindowBound(newOpts.from), until: dateToWindowBound(newOpts.until) },
                false,
            );
            scheduleRender(false);
        },
        getRenderOptions: buildRenderOpts,
        dispose(): void {
            if (disposed) return;
            disposed = true;
            if (debounceTimer !== null) clearTimeout(debounceTimer);
            handle.dispose();
        },
    };
}
