// Framework-agnostic preview viewport mounted into a host element.
// Lifted from `packages/vscode-extension/src/preview/shell-html.ts`'s
// inline SCRIPT body and translated from a VS Code-coupled IIFE into
// a TypeScript module with an imperative API.
//
// The mount supplies its own DOM, CSS class scoping, zoom/pan logic,
// minimap, and diagnostic table. Consumers feed SVG strings + diagnostic
// rows in via the returned handle and receive user interactions (jump
// to source, save, copy, view-options changes) via callback options —
// no `acquireVsCodeApi()`, no `postMessage`, no host coupling.

import type { DiagnosticRow } from '@nowline/browser';
import type { ThemeName } from '@nowline/layout';
import { buildViewport } from './markup.js';
import { PREVIEW_SHELL_CSS } from './styles.js';

/**
 * Diagram render theme. `'auto'` resolves to the current Mode's
 * light/dark. `'grayscale'` is a fully available theme (`'greyscale'`
 * is accepted as an alias).
 */
export type ThemeOverride = 'auto' | ThemeName | 'greyscale';

/** The diagram themes the Theme dropdown offers unless the host narrows them. */
const DEFAULT_THEMES: ThemeName[] = ['light', 'dark', 'grayscale'];

/**
 * Now-line override. `'today'` and `'hide'` are the named sentinels;
 * any `'YYYY-MM-DD'` date string is also valid.
 */
export type NowOverride = 'today' | 'hide' | (string & {});

/**
 * Non-working-days display override. `'file'` means "no override": the
 * file's own `default roadmap non-working:` key applies, then `hide`. It is
 * the dropdown's default and plays the role the theme dropdown's `'auto'`
 * does. `'hide'` and `'show'` override the file.
 */
export type NonWorkingOverride = 'file' | 'hide' | 'show';

/**
 * A bound of the drawn window (From or Until) as the shell carries it: a
 * `'YYYY-MM-DD'` date, or `null` for "no bound" (the row reads Start or End).
 * In an override, `null` is the reader's explicit Clear, which is not the same
 * as an absent field ("no override": the baseline applies).
 */
export type WindowBound = string | null;

export type InitialFit = 'fitPage' | 'fitWidth' | 'actual';

/**
 * Locator info posted when the user clicks a diagnostic row. `file`
 * carries the absolute fs path from the originating DiagnosticRow;
 * `line` and `column` are 1-based to match VS Code's Problems panel.
 */
export interface DiagnosticGoto {
    file: string;
    line: number;
    column: number;
}

/**
 * Save / copy request payload. The shell rasterizes PNG via
 * `<canvas>`; consumers receive the bytes and decide where they go.
 */
export interface ExportRequest {
    format: 'svg' | 'png';
    body: string | Uint8Array;
}

/**
 * View-options overrides emitted when the user changes Theme, Now, From,
 * Until, or Show-links in the more-menu. Only explicitly chosen fields are
 * present; consumers merge with their option-resolution chain. `from` and
 * `until` are `'YYYY-MM-DD'` dates, or `null` when the reader cleared the
 * bound even though the baseline has one (an absent field means no override).
 */
export interface ViewOptionsOverrides {
    theme?: ThemeOverride;
    now?: NowOverride;
    nonWorking?: NonWorkingOverride;
    showLinks?: boolean;
    from?: WindowBound;
    until?: WindowBound;
}

/**
 * Baseline view state pushed by the consumer (e.g. when settings
 * change). The shell uses these to pre-fill menu checkmarks without
 * claiming the option as user-overridden.
 */
export interface ViewBaseline {
    theme?: ThemeOverride;
    /** `'today'` | `'hide'` | `'YYYY-MM-DD'` | legacy `'auto'` / `'none'` values are accepted. */
    now?: NowOverride | 'auto' | 'none' | string;
    nonWorking?: NonWorkingOverride;
    showLinks?: boolean;
    /** `'YYYY-MM-DD'`, or `null` for "no start bound"; shown as the From row's value. */
    from?: WindowBound;
    /** `'YYYY-MM-DD'`, or `null` for "no end bound"; shown as the Until row's value. */
    until?: WindowBound;
}

export interface MountPreviewOptions {
    initialFit?: InitialFit;
    showMinimap?: boolean;
    /**
     * Initial view-menu baseline. Consumers can omit and push later
     * with `handle.setViewBaseline(...)`.
     */
    viewBaseline?: ViewBaseline;
    /**
     * Color scheme for the chrome (toolbar, menus, minimap).
     * `'system'` (default) auto-detects: VS Code webview via `<body>`
     * class; browser via `prefers-color-scheme`. Never affects the
     * diagram theme.
     */
    mode?: 'light' | 'dark' | 'system';
    /**
     * Whether to show the Theme row in the more-menu.
     * Defaults to `'show'`.
     */
    themeControl?: 'show' | 'hide';
    /**
     * What a finger on the diagram does. `'full'` (default): one finger pans
     * the diagram, two zoom and pan it. `'cooperative'`, for a preview inside a
     * page that scrolls: one finger scrolls the page around the diagram (with a
     * hint to use two), two zoom and pan it. That needs a coarse primary pointer
     * (a phone or tablet); a touchscreen laptop behaves as `'full'`. Mouse,
     * wheel, trackpad and keys work the same in both.
     */
    gestures?: 'full' | 'cooperative';
    /**
     * Whether to show Format / Copy / Export in the more-menu.
     * Defaults to `'show'`. Hide in sandboxed hosts (e.g. MCP Apps)
     * where clipboard/download are unreliable and export is tool-owned.
     */
    exportControls?: 'show' | 'hide';
    /**
     * Cap the more-menu's height at the room the preview root leaves it, and
     * scroll inside it past that. Off by default: the panel is left to grow so
     * the calendar that pops out of it is never clipped, which suits a preview
     * with room. A host whose frame can be short (an inline chat widget) turns
     * it on, so an open menu scrolls in the frame instead of running past it.
     */
    clampMoreMenu?: boolean;
    /**
     * Diagram themes available in the Theme dropdown. **Auto** is
     * always prepended. Defaults to `['light', 'dark', 'grayscale']`.
     */
    availableThemes?: string[];
    /**
     * Locale used for date formatting in the Now, From and Until pickers.
     * Defaults to `navigator.language`.
     */
    locale?: string;
    onGoto?: (loc: DiagnosticGoto) => void;
    onOpenProblems?: () => void;
    onSave?: (req: ExportRequest) => void;
    onCopy?: (req: ExportRequest) => void;
    /**
     * Called when the user invokes "Copy as SVG". The host copies the
     * canonical export (the kernel's portable SVG) to its own clipboard; the
     * shell writes nothing. The preview's SVG pins a bundled font family, so
     * the string the shell holds is not what `nowline -f svg` emits. When
     * absent, the shell copies its own SVG through `navigator.clipboard`.
     */
    onCopySvg?: () => void;
    /**
     * Called when the user invokes "Copy as PNG" and `ClipboardItem` is
     * available. The shell passes the returned `Promise<Blob>` directly to
     * `ClipboardItem` so async kernel rasterization (WASM) runs inside the
     * user gesture — no separate clipboard-permission window needed. When
     * absent, the shell rasterizes via `<canvas>` (non-canonical quick-grab).
     */
    onCopyPng?: () => Promise<Blob>;
    /**
     * Fired when the browser's `navigator.clipboard.write` is
     * unavailable during a copy-PNG action. Consumers pass the bytes
     * to a host-side fallback.
     */
    onCopyPngFallback?: (body: Uint8Array) => void;
    onViewOptions?: (overrides: ViewOptionsOverrides) => void;
    onFatal?: (message: string) => void;
    /**
     * Fired whenever the resolved chrome color scheme changes (initial mount,
     * `setMode`, VS Code body-class mutation, or `prefers-color-scheme` change).
     * Never affects the diagram theme directly — consumers use this to drive
     * `'auto'` diagram theme resolution.
     */
    onModeChange?: (mode: 'light' | 'dark') => void;
}

export interface PreviewHandle {
    /** Replace the diagram with new SVG markup. An empty string clears it. */
    setSvg(svg: string): void;
    /** Switch to the diagnostics overlay; dims any prior SVG. */
    setDiagnostics(rows: DiagnosticRow[]): void;
    /** Show a one-row diagnostics overlay with the supplied message. */
    setFatal(message: string): void;
    /** Re-skin view-menu baselines without claiming user overrides. */
    setViewBaseline(baseline: ViewBaseline, resetOverrides?: boolean): void;
    /** Update the default fit used by the next first-render. */
    setDefaultFit(fit: InitialFit): void;
    /** Toggle minimap behaviour from the host. */
    setShowMinimap(show: boolean): void;
    /**
     * Switch the chrome color scheme. `'system'` re-detects from the
     * host environment; `'light'`/`'dark'` pin explicitly.
     */
    setMode(mode: 'light' | 'dark' | 'system'): void;
    /** Change what a finger on the diagram does (see `MountPreviewOptions.gestures`). */
    setGestures(gestures: 'full' | 'cooperative'): void;
    /**
     * Replace the list of selectable diagram themes. **Auto** is
     * always prepended. Rebuilds the Theme dropdown immediately.
     */
    setAvailableThemes(themes: string[]): void;
    /**
     * Update the locale used for date formatting in the Now, From and Until pickers.
     */
    setLocale(locale: string): void;
    fitPage(): void;
    fitWidth(): void;
    actualSize(): void;
    getZoom(): number;
    setZoom(scale: number): void;
    /** Current resolved chrome color scheme (`'light'` or `'dark'`). */
    getMode(): 'light' | 'dark';
    /** Remove all listeners + DOM and detach the shell from the root element. */
    dispose(): void;
}

interface InternalState {
    svgString: string | null;
    scale: number;
    naturalWidth: number;
    naturalHeight: number;
    defaultFit: InitialFit;
    activeFit: 'fitPage' | 'fitWidth' | 'manual';
    /**
     * True once the user has manually zoomed, panned, or used zoom buttons.
     * Drives the resize focal-point strategy.
     */
    isDirty: boolean;
    lastViewportWidth: number;
    lastViewportHeight: number;
    showMinimap: boolean;
    firstRender: boolean;
    /** Resolved chrome color scheme — set by mode resolution, never by diagram theme. */
    mode: 'light' | 'dark';
    locale: string;
    export: { format: 'svg' | 'png' };
    view: {
        theme: ThemeOverride;
        now: NowOverride;
        nonWorking: NonWorkingOverride;
        showLinks: boolean;
        from: WindowBound;
        until: WindowBound;
        overridden: {
            theme: boolean;
            now: boolean;
            nonWorking: boolean;
            showLinks: boolean;
            from: boolean;
            until: boolean;
        };
    };
}

/** The window rows of the More menu; From and Until share one picker and one rule. */
type WindowKey = 'from' | 'until';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The window row a diagnostic row marks, by its code (the browser pipeline's
 * layout errors for a window it cannot draw). `after-cutoff` names both rows:
 * the shell marks the one the reader changed last, or both when it can't tell.
 */
const WINDOW_ERROR_ROWS: Record<string, WindowKey | 'both'> = {
    'start-bound-after-end': 'from',
    'cutoff-before-start': 'until',
    'start-bound-after-cutoff': 'both',
};

/** How far a pair of fingers moves before it is a pinch and not a tap or a resting hand. */
const PINCH_SLOP_PX = 8;
/** How far one finger moves before it is a drag and not a tap. */
const DRAG_SLOP_PX = 10;
/** How long the use-two-fingers hint stays after the drag that asked for it. */
const HINT_MS = 1500;
/** How far one arrow key press scrolls where the shell scrolls for the browser. */
const ARROW_STEP_PX = 40;
const ARROW_DIRECTIONS: Record<string, [number, number] | undefined> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
};

/** Safari's trackpad and touch pinch event; no other engine has it, and neither does lib.dom. */
type SafariGestureEvent = Event & { scale: number; clientX: number; clientY: number };

/** Two fingers' spread and midpoint, in client coordinates. */
interface FingerPair {
    dist: number;
    x: number;
    y: number;
}

let stylesheetMounted = false;

/**
 * Last chrome position saved after a drag, shared across all shells in
 * this JS session. Persists for the lifetime of the page.
 */
let savedChromePosition: { left: number; top: number } | null = null;

function ensureStylesheet(doc: Document): void {
    if (stylesheetMounted) return;
    // A CSP-restricted consumer (e.g. the VS Code webview, whose
    // `style-src` is nonce-only with no `'unsafe-inline'`) pre-injects
    // this stylesheet into the host HTML with a nonce, marked by the
    // `data-nl-preview-shell` attribute. A second `<style>` created here
    // would carry no nonce and be refused by the CSP, leaving the
    // toolbar unstyled — so defer to the host-provided copy when present.
    if (doc.querySelector('style[data-nl-preview-shell]')) {
        stylesheetMounted = true;
        return;
    }
    const style = doc.createElement('style');
    style.setAttribute('data-nl-preview-shell', '');
    style.textContent = PREVIEW_SHELL_CSS;
    doc.head?.appendChild(style);
    stylesheetMounted = true;
}

export function mountPreview(
    rootEl: HTMLElement,
    options: MountPreviewOptions = {},
): PreviewHandle {
    ensureStylesheet(rootEl.ownerDocument);

    const els = buildViewport(rootEl);
    const doc = rootEl.ownerDocument;
    const win = doc.defaultView ?? globalThis;

    const state: InternalState = {
        svgString: null,
        scale: 1,
        naturalWidth: 0,
        naturalHeight: 0,
        defaultFit: options.initialFit ?? 'fitPage',
        activeFit: options.initialFit === 'fitWidth' ? 'fitWidth' : 'fitPage',
        isDirty: false,
        lastViewportWidth: 0,
        lastViewportHeight: 0,
        showMinimap: options.showMinimap !== false,
        firstRender: true,
        mode: 'dark',
        locale: options.locale ?? (typeof navigator !== 'undefined' ? navigator.language : 'en'),
        export: { format: 'svg' },
        view: {
            theme: 'auto',
            now: 'today',
            nonWorking: 'file',
            showLinks: true,
            from: null,
            until: null,
            overridden: {
                theme: false,
                now: false,
                nonWorking: false,
                showLinks: false,
                from: false,
                until: false,
            },
        },
    };

    const cleanups: Array<() => void> = [];
    function on<T extends Event>(
        target: EventTarget,
        type: string,
        handler: (e: T) => void,
        opts?: AddEventListenerOptions | boolean,
    ): void {
        target.addEventListener(type, handler as EventListener, opts);
        cleanups.push(() => target.removeEventListener(type, handler as EventListener, opts));
    }

    // ===== Mode resolution =====
    function resolveSystemMode(): 'light' | 'dark' {
        const body = doc.body;
        if (body) {
            if (
                body.classList.contains('vscode-dark') ||
                body.classList.contains('vscode-high-contrast-dark')
            )
                return 'dark';
            if (
                body.classList.contains('vscode-light') ||
                body.classList.contains('vscode-high-contrast-light') ||
                body.classList.contains('vscode-high-contrast')
            )
                return 'light';
        }
        if (typeof win.matchMedia === 'function') {
            return win.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
        }
        return 'dark';
    }

    function applyMode(resolved: 'light' | 'dark'): void {
        state.mode = resolved;
        rootEl.setAttribute('data-nl-mode', resolved);
        options.onModeChange?.(resolved);
    }

    const rawMode = options.mode ?? 'system';
    applyMode(rawMode === 'system' ? resolveSystemMode() : rawMode);

    if (rawMode === 'system') {
        if (typeof MutationObserver !== 'undefined' && doc.body) {
            const bodyObs = new MutationObserver(() => applyMode(resolveSystemMode()));
            bodyObs.observe(doc.body, { attributes: true, attributeFilter: ['class'] });
            cleanups.push(() => bodyObs.disconnect());
        }
        const mq =
            typeof win.matchMedia === 'function'
                ? win.matchMedia('(prefers-color-scheme: dark)')
                : null;
        if (mq) {
            const onMqChange = (): void => {
                const body = doc.body;
                const hasVsCode =
                    body &&
                    (body.classList.contains('vscode-dark') ||
                        body.classList.contains('vscode-light') ||
                        body.classList.contains('vscode-high-contrast') ||
                        body.classList.contains('vscode-high-contrast-dark') ||
                        body.classList.contains('vscode-high-contrast-light'));
                if (!hasVsCode) applyMode(mq.matches ? 'dark' : 'light');
            };
            mq.addEventListener('change', onMqChange);
            cleanups.push(() => mq.removeEventListener('change', onMqChange));
        }
    }

    // ===== Floating UI fade =====
    let fadeTimer: ReturnType<typeof setTimeout> | null = null;

    function showFloatingUI(): void {
        els.chrome.classList.remove('faded');
        els.minimap.classList.remove('faded');
        if (fadeTimer) clearTimeout(fadeTimer);
        fadeTimer = setTimeout(() => {
            els.chrome.classList.add('faded');
            els.minimap.classList.add('faded');
        }, 2000);
    }

    on(doc, 'mousemove', showFloatingUI);
    showFloatingUI();

    // ===== Collapse / restore =====
    // « collapses the toolbar to a translucent puck (just the drag grip
    // + a » restore arrow); » expands it back to the full toolbar.
    on(els.collapseBtn, 'click', (e: MouseEvent) => {
        e.stopPropagation();
        closeAllMenus();
        els.chrome.classList.add('collapsed');
        repositionChrome();
    });
    on(els.restoreBtn, 'click', (e: MouseEvent) => {
        e.stopPropagation();
        els.chrome.classList.remove('collapsed');
        repositionChrome();
    });

    // ===== Toolbar positioning + drag =====
    // The chrome defaults to the upper-right corner and tracks it on
    // resize (`chromePinnedRight`). Once dragged it becomes free-floating
    // and is merely clamped back into view. Either way the position is
    // always expressed as explicit `left`/`top` so a narrowing viewport
    // shifts the toolbar left instead of squishing the row.
    let chromePinnedRight = savedChromePosition === null;

    let chromeDragStart: {
        pointerX: number;
        pointerY: number;
        chromeLeft: number;
        chromeTop: number;
    } | null = null;

    function getGutter(): number {
        const val = getComputedStyle(rootEl).getPropertyValue('--nl-preview-gutter').trim();
        return parseInt(val, 10) || 8;
    }

    function repositionChrome(): void {
        const g = getGutter();
        const cw = els.chrome.offsetWidth;
        const ch = els.chrome.offsetHeight;
        const maxLeft = Math.max(g, rootEl.clientWidth - cw - g);
        const maxTop = Math.max(g, rootEl.clientHeight - ch - g);
        let left: number;
        let top: number;
        if (chromePinnedRight) {
            left = rootEl.clientWidth - cw - g;
            top = g;
        } else {
            left = parseInt(els.chrome.style.left, 10);
            top = parseInt(els.chrome.style.top, 10);
            if (Number.isNaN(left)) left = savedChromePosition?.left ?? g;
            if (Number.isNaN(top)) top = savedChromePosition?.top ?? g;
        }
        els.chrome.style.right = 'auto';
        els.chrome.style.left = `${Math.max(g, Math.min(left, maxLeft))}px`;
        els.chrome.style.top = `${Math.max(g, Math.min(top, maxTop))}px`;
    }

    function ensureChromeLeftTopAnchoring(): void {
        if (els.chrome.style.left !== '') return;
        els.chrome.style.right = 'auto';
        els.chrome.style.left = `${els.chrome.offsetLeft}px`;
        els.chrome.style.top = `${els.chrome.offsetTop}px`;
    }

    on<PointerEvent>(els.toolbarHandle, 'pointerdown', (e) => {
        e.preventDefault();
        chromePinnedRight = false;
        ensureChromeLeftTopAnchoring();
        chromeDragStart = {
            pointerX: e.clientX,
            pointerY: e.clientY,
            chromeLeft: parseInt(els.chrome.style.left, 10) || 0,
            chromeTop: parseInt(els.chrome.style.top, 10) || 0,
        };
        els.chrome.classList.add('dragging');
        els.toolbarHandle.setPointerCapture(e.pointerId);
    });

    on<PointerEvent>(els.toolbarHandle, 'pointermove', (e) => {
        if (!chromeDragStart) return;
        const dx = e.clientX - chromeDragStart.pointerX;
        const dy = e.clientY - chromeDragStart.pointerY;
        const rawLeft = chromeDragStart.chromeLeft + dx;
        const rawTop = chromeDragStart.chromeTop + dy;
        const g = getGutter();
        const maxLeft = Math.max(g, rootEl.clientWidth - els.chrome.offsetWidth - g);
        const maxTop = Math.max(g, rootEl.clientHeight - els.chrome.offsetHeight - g);
        els.chrome.style.left = `${Math.max(g, Math.min(rawLeft, maxLeft))}px`;
        els.chrome.style.top = `${Math.max(g, Math.min(rawTop, maxTop))}px`;
    });

    function endChromeDrag(): void {
        if (!chromeDragStart) return;
        chromeDragStart = null;
        els.chrome.classList.remove('dragging');
        savedChromePosition = {
            left: parseInt(els.chrome.style.left, 10) || 0,
            top: parseInt(els.chrome.style.top, 10) || 0,
        };
    }

    on<PointerEvent>(els.toolbarHandle, 'pointerup', endChromeDrag);
    on<PointerEvent>(els.toolbarHandle, 'pointercancel', () => {
        chromeDragStart = null;
        els.chrome.classList.remove('dragging');
    });

    // ===== Transform =====
    function applyTransform(): void {
        const w = Math.max(1, Math.round(state.naturalWidth * state.scale));
        const h = Math.max(1, Math.round(state.naturalHeight * state.scale));
        els.canvas.style.width = `${w}px`;
        els.canvas.style.height = `${h}px`;
        els.zoomReset.textContent = `${Math.round(state.scale * 100)}%`;
        updateMinimapRect();
        updateMinimapVisibility();
    }

    function clampScale(s: number): number {
        if (s < 0.05) return 0.05;
        if (s > 20) return 20;
        return s;
    }

    function setScale(newScale: number, anchorX?: number, anchorY?: number): void {
        const clamped = clampScale(newScale);
        if (anchorX === undefined || anchorY === undefined || state.scale === 0) {
            state.scale = clamped;
            applyTransform();
            return;
        }
        const ratio = clamped / state.scale;
        const newScrollX = (els.viewport.scrollLeft + anchorX) * ratio - anchorX;
        const newScrollY = (els.viewport.scrollTop + anchorY) * ratio - anchorY;
        state.scale = clamped;
        applyTransform();
        els.viewport.scrollLeft = newScrollX;
        els.viewport.scrollTop = newScrollY;
    }

    function fitPageScale(): number {
        const sx = els.viewport.clientWidth / state.naturalWidth;
        const sy = els.viewport.clientHeight / state.naturalHeight;
        return Math.min(sx, sy);
    }

    function fitWidthScale(): number {
        return els.viewport.clientWidth / state.naturalWidth;
    }

    function activeFitScale(): number {
        return state.activeFit === 'fitWidth' ? fitWidthScale() : fitPageScale();
    }

    function fitPage(): void {
        if (!state.naturalWidth || !state.naturalHeight) return;
        state.activeFit = 'fitPage';
        state.isDirty = false;
        setScale(fitPageScale());
        els.viewport.scrollLeft = 0;
        els.viewport.scrollTop = 0;
    }

    function fitWidth(): void {
        if (!state.naturalWidth) return;
        state.activeFit = 'fitWidth';
        state.isDirty = false;
        setScale(fitWidthScale());
        els.viewport.scrollLeft = 0;
        els.viewport.scrollTop = 0;
    }

    function actualSize(): void {
        state.activeFit = 'manual';
        state.isDirty = true;
        setScale(1);
    }

    function applyDefaultFit(): void {
        if (state.defaultFit === 'fitWidth') fitWidth();
        else if (state.defaultFit === 'actual') actualSize();
        else fitPage();
    }

    function reapplyActiveFit(): void {
        const newW = els.viewport.clientWidth;
        const newH = els.viewport.clientHeight;

        if (state.isDirty) {
            const oldW = state.lastViewportWidth || newW;
            const oldH = state.lastViewportHeight || newH;
            if (state.scale > 0 && (oldW !== newW || oldH !== newH)) {
                const cx = (els.viewport.scrollLeft + oldW / 2) / state.scale;
                const cy = (els.viewport.scrollTop + oldH / 2) / state.scale;
                els.viewport.scrollLeft = Math.max(0, cx * state.scale - newW / 2);
                els.viewport.scrollTop = Math.max(0, cy * state.scale - newH / 2);
            }
        } else if (state.activeFit === 'fitPage') {
            fitPage();
        } else if (state.activeFit === 'fitWidth') {
            fitWidth();
        }

        state.lastViewportWidth = newW;
        state.lastViewportHeight = newH;
    }

    // ===== Render handling =====
    function extractNaturalSize(svgEl: SVGSVGElement): void {
        let w = 0;
        let h = 0;
        if (svgEl.viewBox?.baseVal?.width) {
            w = svgEl.viewBox.baseVal.width;
            h = svgEl.viewBox.baseVal.height;
        }
        if (!w && svgEl.width?.baseVal?.value) {
            w = svgEl.width.baseVal.value;
        }
        if (!h && svgEl.height?.baseVal?.value) {
            h = svgEl.height.baseVal.value;
        }
        svgEl.removeAttribute('width');
        svgEl.removeAttribute('height');
        if (!svgEl.getAttribute('viewBox') && w && h) {
            svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);
        }
        svgEl.style.width = '100%';
        svgEl.style.height = '100%';
        state.naturalWidth = w || 800;
        state.naturalHeight = h || 600;
    }

    // Tracks the deferred first-fit frame so dispose() can cancel it.
    let firstFitRaf: number | null = null;

    /** No diagram: nothing to fit, export or map, and no rows about the old one. */
    function clearDiagram(): void {
        state.svgString = null;
        state.naturalWidth = 0;
        state.naturalHeight = 0;
        els.canvas.innerHTML = '';
        els.canvas.style.width = '';
        els.canvas.style.height = '';
        els.minimapCanvas.innerHTML = '';
        updateMinimapVisibility();
        markWindowRows([]);
        populateDiagnostics([]);
        showSvgMode();
    }

    function setSvg(svgString: string): void {
        if (!svgString) {
            clearDiagram();
            return;
        }
        state.svgString = svgString;
        els.canvas.innerHTML = svgString;
        const svgEl = els.canvas.querySelector('svg') as SVGSVGElement | null;
        if (!svgEl) return;
        extractNaturalSize(svgEl);
        // A fresh diagram means the window drew: no row is in error any more.
        markWindowRows([]);
        rebuildMinimap(svgString);
        if (state.firstRender) {
            applyDefaultFit();
            state.firstRender = false;
            // The synchronous fit above can run before the viewport's CSS
            // dimensions settle (e.g. inside a flex container still being laid
            // out), and no resize event fires to correct it afterwards. Re-fit
            // once on the next frame, but only if the measured size actually
            // changed and the user hasn't taken manual control — so the common
            // already-correct case does no redundant work.
            const fitW = els.viewport.clientWidth;
            const fitH = els.viewport.clientHeight;
            firstFitRaf = win.requestAnimationFrame(() => {
                firstFitRaf = null;
                if (state.isDirty) return;
                const sizeChanged =
                    els.viewport.clientWidth !== fitW || els.viewport.clientHeight !== fitH;
                if (sizeChanged) applyDefaultFit();
            });
        } else if (!state.isDirty && state.activeFit !== 'manual' && els.viewport.clientWidth) {
            // Still in a fit mode: keep a diagram that changed size (a host
            // loading another document, an edit widening the timeline) fitted,
            // as a viewport resize does. Only the scale moves, anchored at the
            // top-left, so a reader scrolled down a fit-width view stays put
            // and a height-only change in fit-width does nothing. A manual
            // zoom or pan opts out.
            setScale(activeFitScale(), 0, 0);
        } else {
            applyTransform();
        }
        showSvgMode();
    }

    function showSvgMode(): void {
        els.empty.classList.add('hidden');
        els.canvas.classList.remove('dimmed');
        els.diagnostics.classList.remove('show');
    }

    function showDiagnosticsMode(rows: DiagnosticRow[]): void {
        els.empty.classList.add('hidden');
        markWindowRows(rows);
        populateDiagnostics(rows);
        // Dim the (now stale) diagram only when an error blocked a fresh
        // render. Warnings accompany a valid diagram — setDiagnostics([])
        // or an all-warning list should never veil the canvas.
        const hasError = rows.some((r) => r.severity === 'error');
        if (state.svgString && hasError) {
            els.canvas.classList.add('dimmed');
        } else {
            els.canvas.classList.remove('dimmed');
        }
        els.diagnostics.classList.toggle('show', rows.length > 0);
    }

    function showFatal(message: string): void {
        const fakeRow: DiagnosticRow = {
            severity: 'error',
            code: 'preview-error',
            message,
            file: '',
            line: 1,
            column: 1,
        };
        showDiagnosticsMode([fakeRow]);
    }

    // ===== Diagnostics table =====
    function populateDiagnostics(rows: DiagnosticRow[]): void {
        let errors = 0;
        let warnings = 0;
        for (const r of rows) {
            if (r.severity === 'warning') warnings++;
            else errors++;
        }
        let summary = '';
        if (errors) summary += `${errors}${errors === 1 ? ' error' : ' errors'}`;
        if (errors && warnings) summary += ', ';
        if (warnings) summary += `${warnings}${warnings === 1 ? ' warning' : ' warnings'}`;
        if (!summary) summary = 'No problems';
        els.diagSummary.textContent = summary;
        els.diagSummary.className = 'diag-summary';
        if (!errors && warnings) els.diagSummary.classList.add('warn-only');
        if (!errors && !warnings) els.diagSummary.classList.add('clean');

        // Hide Open Problems link when there are no issues
        els.openProblems.hidden = errors + warnings === 0;

        const tbody = els.diagTbody;
        while (tbody.firstChild) tbody.removeChild(tbody.firstChild);

        for (const r of rows) {
            const tr = doc.createElement('tr');
            tr.dataset.file = r.file || '';
            tr.dataset.line = String(r.line);
            tr.dataset.column = String(r.column);

            const sevTd = doc.createElement('td');
            sevTd.className = `sev-cell ${r.severity === 'warning' ? 'sev-warning' : 'sev-error'}`;
            sevTd.textContent = r.severity === 'warning' ? '\u26A0' : '!';
            tr.appendChild(sevTd);

            const locTd = doc.createElement('td');
            locTd.className = 'loc-cell';
            locTd.textContent = `Ln ${r.line}, ${r.column}`;
            tr.appendChild(locTd);

            const codeTd = doc.createElement('td');
            codeTd.className = 'code-cell';
            const pill = doc.createElement('span');
            pill.className = 'code-pill';
            pill.textContent = r.code;
            codeTd.appendChild(pill);
            tr.appendChild(codeTd);

            const msgTd = doc.createElement('td');
            msgTd.className = 'msg-cell';
            msgTd.textContent = r.message;
            if (r.suggestion) {
                const sg = doc.createElement('span');
                sg.className = 'suggestion';
                sg.textContent = `Did you mean '${r.suggestion}'?`;
                msgTd.appendChild(sg);
            }
            tr.appendChild(msgTd);
            tbody.appendChild(tr);
        }
    }

    on(els.diagTbody, 'click', (e: Event) => {
        const target = e.target as HTMLElement | null;
        const tr = target?.closest('tr') as HTMLTableRowElement | null;
        if (!tr) return;
        options.onGoto?.({
            file: tr.dataset.file ?? '',
            line: Number.parseInt(tr.dataset.line ?? '1', 10) || 1,
            column: Number.parseInt(tr.dataset.column ?? '1', 10) || 1,
        });
    });

    on(els.openProblems, 'click', (e: Event) => {
        e.preventDefault();
        options.onOpenProblems?.();
    });

    // ===== Minimap =====
    function rebuildMinimap(svgString: string): void {
        if (!els.minimapCanvas) return;
        els.minimapCanvas.innerHTML = svgString;
        const svgEl = els.minimapCanvas.querySelector('svg');
        if (svgEl) {
            svgEl.removeAttribute('width');
            svgEl.removeAttribute('height');
            if (state.naturalWidth && state.naturalHeight && !svgEl.getAttribute('viewBox')) {
                svgEl.setAttribute('viewBox', `0 0 ${state.naturalWidth} ${state.naturalHeight}`);
            }
            svgEl.setAttribute('preserveAspectRatio', 'xMidYMid meet');
        }
        const maxW = 120;
        const maxH = 90;
        if (state.naturalWidth && state.naturalHeight) {
            const ratio = state.naturalWidth / state.naturalHeight;
            let w = maxW;
            let h = maxW / ratio;
            if (h > maxH) {
                h = maxH;
                w = maxH * ratio;
            }
            els.minimap.style.width = `${Math.round(w)}px`;
            (els.minimapCanvas as HTMLElement).style.height = `${Math.round(h)}px`;
        }
    }

    function updateMinimapRect(): void {
        if (els.minimap.classList.contains('hidden')) return;
        const totalW = state.naturalWidth * state.scale;
        const totalH = state.naturalHeight * state.scale;
        if (!totalW || !totalH) return;
        const miniW = els.minimapCanvas.clientWidth;
        const miniH = els.minimapCanvas.clientHeight;
        const rectW = Math.min(1, els.viewport.clientWidth / totalW) * miniW;
        const rectH = Math.min(1, els.viewport.clientHeight / totalH) * miniH;
        const rectX = (els.viewport.scrollLeft / totalW) * miniW;
        const rectY = (els.viewport.scrollTop / totalH) * miniH;
        els.minimapRect.style.left = `${els.minimapCanvas.offsetLeft + rectX}px`;
        els.minimapRect.style.top = `${els.minimapCanvas.offsetTop + rectY}px`;
        els.minimapRect.style.width = `${rectW}px`;
        els.minimapRect.style.height = `${rectH}px`;
    }

    function updateMinimapVisibility(): void {
        if (!state.showMinimap) {
            els.minimap.classList.add('hidden');
            return;
        }
        const totalW = state.naturalWidth * state.scale;
        const totalH = state.naturalHeight * state.scale;
        const fits =
            totalW <= els.viewport.clientWidth + 1 && totalH <= els.viewport.clientHeight + 1;
        if (fits) {
            els.minimap.classList.add('hidden');
        } else {
            els.minimap.classList.remove('hidden');
        }
    }

    function panToMinimapPoint(clientX: number, clientY: number): void {
        const rect = els.minimapCanvas.getBoundingClientRect();
        const x = (clientX - rect.left) / rect.width;
        const y = (clientY - rect.top) / rect.height;
        const totalW = state.naturalWidth * state.scale;
        const totalH = state.naturalHeight * state.scale;
        els.viewport.scrollLeft = Math.max(0, x * totalW - els.viewport.clientWidth / 2);
        els.viewport.scrollTop = Math.max(0, y * totalH - els.viewport.clientHeight / 2);
    }

    let miniPointer: number | null = null;
    on<PointerEvent>(els.minimapCanvas, 'pointerdown', (e) => {
        // A second finger is part of a pinch, not a place to jump to.
        if (!e.isPrimary) return;
        miniPointer = e.pointerId;
        panToMinimapPoint(e.clientX, e.clientY);
        e.preventDefault();
    });
    on<PointerEvent>(doc, 'pointermove', (e) => {
        if (e.pointerId !== miniPointer) return;
        panToMinimapPoint(e.clientX, e.clientY);
        // A dragging finger sends no mousemove, which is what holds off the fade.
        showFloatingUI();
    });
    const endMinimapDrag = (e: PointerEvent): void => {
        if (e.pointerId === miniPointer) miniPointer = null;
    };
    on<PointerEvent>(doc, 'pointerup', endMinimapDrag);
    on<PointerEvent>(doc, 'pointercancel', endMinimapDrag);

    on(els.viewport, 'scroll', updateMinimapRect);

    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    function handleResize(): void {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
            resizeTimer = null;
            reapplyActiveFit();
            updateMinimapRect();
            updateMinimapVisibility();
            repositionChrome();
        }, 50);
    }

    on(win, 'resize', handleResize);

    if (typeof ResizeObserver !== 'undefined') {
        const ro = new ResizeObserver(handleResize);
        ro.observe(els.viewport);
        cleanups.push(() => ro.disconnect());
    }

    // ===== Wheel zoom =====
    /**
     * A cooperative preview on a touch-first screen hides the viewport's
     * overflow (styles.ts), which also takes the browser's scrolling from a
     * trackpad, wheel or arrow key on that screen. The shell does it instead.
     */
    function scrollsFromScript(): boolean {
        return gestures === 'cooperative' && win.matchMedia?.('(pointer: coarse)').matches === true;
    }

    /** False at an edge, where the scroll is left to the page. */
    function scrollDiagram(dx: number, dy: number): boolean {
        const { scrollLeft, scrollTop } = els.viewport;
        els.viewport.scrollLeft += dx;
        els.viewport.scrollTop += dy;
        return els.viewport.scrollLeft !== scrollLeft || els.viewport.scrollTop !== scrollTop;
    }

    on(
        els.viewport,
        'wheel',
        (e: WheelEvent) => {
            if (!(e.ctrlKey || e.metaKey)) {
                if (!scrollsFromScript()) return;
                // deltaMode 1 counts lines, 2 counts pages.
                const unit =
                    e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? els.viewport.clientHeight : 1;
                const sideways = e.shiftKey && !e.deltaX;
                const dx = (sideways ? e.deltaY : e.deltaX) * unit;
                const dy = sideways ? 0 : e.deltaY * unit;
                if (scrollDiagram(dx, dy)) e.preventDefault();
                return;
            }
            e.preventDefault();
            state.activeFit = 'manual';
            state.isDirty = true;
            const rect = els.viewport.getBoundingClientRect();
            const anchorX = e.clientX - rect.left;
            const anchorY = e.clientY - rect.top;
            const factor = Math.exp(-e.deltaY * 0.01);
            setScale(state.scale * factor, anchorX, anchorY);
        },
        { passive: false },
    );

    // ===== Touch and trackpad gestures =====
    // One finger is left to the browser: it scrolls the viewport in 'full', and
    // the page around it in 'cooperative' (styles.ts). Two fingers are ours.
    let gestures: 'full' | 'cooperative' = 'full';
    /** The fingers down on the viewport: where each is, and where it landed. */
    const fingers = new Map<number, { x: number; y: number; downX: number; downY: number }>();
    /** The first two fingers as they were when they became a pair. */
    let pairStart: FingerPair | null = null;
    /** A pair that has moved: what it started with. `x`, `y` are diagram units. */
    let pinch: { dist: number; scale: number; x: number; y: number } | null = null;
    /** Two fingers have been down since the last first press. */
    let multiFinger = false;
    let hintTimer: ReturnType<typeof setTimeout> | null = null;

    function hideHint(): void {
        if (hintTimer) clearTimeout(hintTimer);
        hintTimer = null;
        els.gestureHint.hidden = true;
    }

    /** One finger dragged where it takes two. */
    function showHint(): void {
        if (gestures !== 'cooperative' || multiFinger || !state.svgString) return;
        hideHint();
        els.gestureHint.hidden = false;
        hintTimer = setTimeout(hideHint, HINT_MS);
    }

    function setGestures(next: 'full' | 'cooperative'): void {
        gestures = next;
        rootEl.setAttribute('data-nl-gestures', next);
        if (next === 'full') hideHint();
    }
    setGestures(options.gestures ?? 'full');

    function fingerPair(): FingerPair | null {
        const [a, b] = fingers.values();
        if (!a || !b) return null;
        return { dist: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }

    /** A finger arrived or left: measure from the pair there is now, so nothing jumps. */
    function pairFingers(): void {
        pinch = null;
        pairStart = fingerPair();
    }

    function movePinch(): void {
        const now = fingerPair();
        if (!now || !pairStart || !state.naturalWidth) return;
        const rect = els.viewport.getBoundingClientRect();
        if (!pinch) {
            const still =
                Math.abs(now.dist - pairStart.dist) < PINCH_SLOP_PX &&
                Math.hypot(now.x - pairStart.x, now.y - pairStart.y) < PINCH_SLOP_PX;
            if (still) return;
            state.activeFit = 'manual';
            state.isDirty = true;
            // The spread and midpoint are those the pair formed with: the two
            // fingers report one at a time, and measuring between the reports
            // would read a pan as a zoom. The scroll and scale are read now, so
            // a re-fit for a resize in between is kept.
            const x = pairStart.x - rect.left - els.canvas.offsetLeft;
            const y = pairStart.y - rect.top - els.canvas.offsetTop;
            pinch = {
                dist: Math.max(pairStart.dist, 1),
                scale: state.scale,
                x: (els.viewport.scrollLeft + x) / state.scale,
                y: (els.viewport.scrollTop + y) / state.scale,
            };
        }
        // The diagram point the fingers hold stays under their midpoint.
        setScale((pinch.scale * now.dist) / pinch.dist);
        els.viewport.scrollLeft =
            pinch.x * state.scale + els.canvas.offsetLeft - (now.x - rect.left);
        els.viewport.scrollTop = pinch.y * state.scale + els.canvas.offsetTop - (now.y - rect.top);
    }

    on<PointerEvent>(
        doc,
        'pointerdown',
        (e) => {
            showFloatingUI();
            if (!e.isPrimary) {
                miniPointer = null;
                return;
            }
            multiFinger = false;
            // A first finger means no other is down: drop any whose lift never came
            // (its target was redrawn away).
            if (e.pointerType === 'touch') {
                fingers.clear();
                pairFingers();
            }
        },
        true,
    );
    on<PointerEvent>(els.viewport, 'pointerdown', (e) => {
        if (e.pointerType !== 'touch') return;
        const { clientX: x, clientY: y } = e;
        fingers.set(e.pointerId, { x, y, downX: x, downY: y });
        pairFingers();
        if (fingers.size > 1) {
            multiFinger = true;
            hideHint();
        }
    });
    on<PointerEvent>(els.viewport, 'pointermove', (e) => {
        const finger = fingers.get(e.pointerId);
        if (!finger) return;
        finger.x = e.clientX;
        finger.y = e.clientY;
        if (fingers.size > 1) movePinch();
        else if (Math.hypot(finger.x - finger.downX, finger.y - finger.downY) > DRAG_SLOP_PX) {
            showHint();
        }
    });
    function liftFinger(e: PointerEvent): void {
        if (!fingers.delete(e.pointerId)) return;
        pairFingers();
    }
    on<PointerEvent>(els.viewport, 'pointerup', liftFinger);
    on<PointerEvent>(els.viewport, 'pointercancel', (e) => {
        // The browser takes a finger's drag to scroll the page, often before it
        // has moved far enough for pointermove to say so.
        if (fingers.has(e.pointerId) && fingers.size === 1) showHint();
        liftFinger(e);
    });
    // A pinch must not also press what was under a finger (a link in the diagram).
    // `detail` is 0 for a click from the keyboard, which is let through.
    on<MouseEvent>(
        els.viewport,
        'click',
        (e) => {
            if (!multiFinger || e.detail === 0) return;
            e.preventDefault();
            e.stopPropagation();
        },
        true,
    );

    // Contacts on the screen, wherever they are: not zero means Safari's gesture
    // events below come from fingers (iOS), not a trackpad. A browser that has
    // taken a drag to scroll cancels the pointers but goes on counting touches.
    let touches = 0;
    const countTouches = (e: TouchEvent): void => {
        touches = e.touches.length;
        // When the first finger moved before the second landed, the browser has
        // cancelled it and no pointer event reports the second.
        if (touches > 1) hideHint();
    };
    for (const type of ['touchstart', 'touchend', 'touchcancel']) {
        on(doc, type, countTouches, { passive: true });
    }
    on<TouchEvent>(
        els.viewport,
        'touchmove',
        (e) => {
            countTouches(e);
            // `touch-action` still allows panning, which a browser may do with
            // two fingers as well, taking the pointers with it.
            if (fingers.size > 1 && e.cancelable) e.preventDefault();
        },
        { passive: false },
    );

    // Safari reports a trackpad pinch as gesture events, not as Ctrl+wheel.
    let gestureStartScale: number | null = null;
    on<SafariGestureEvent>(els.viewport, 'gesturestart', (e) => {
        // Also stops Safari zooming the page.
        e.preventDefault();
        // On iOS the pointer pinch above already zooms.
        gestureStartScale = touches > 0 || fingers.size > 0 ? null : state.scale;
    });
    on<SafariGestureEvent>(els.viewport, 'gesturechange', (e) => {
        e.preventDefault();
        if (gestureStartScale === null) return;
        state.activeFit = 'manual';
        state.isDirty = true;
        const rect = els.viewport.getBoundingClientRect();
        setScale(gestureStartScale * e.scale, e.clientX - rect.left, e.clientY - rect.top);
    });
    on<SafariGestureEvent>(els.viewport, 'gestureend', (e) => {
        e.preventDefault();
        gestureStartScale = null;
    });

    // ===== Spacebar pan + keyboard fit presets =====
    let spaceDown = false;
    let dragOrigin: { x: number; y: number; sx: number; sy: number } | null = null;
    // Keys belong to the focused viewport: on a host page, Space still presses
    // the page's own buttons and types in its fields.
    on(els.viewport, 'keydown', (e: KeyboardEvent) => {
        // Ctrl+0, Cmd+1 and the like are the browser's or the host's.
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === ' ') {
            // Auto-repeats too, or the focused viewport scrolls while Space is held.
            e.preventDefault();
            if (spaceDown) return;
            spaceDown = true;
            els.viewport.style.cursor = 'grab';
        } else if (e.key === '1') {
            fitPage();
        } else if (e.key === '2') {
            actualSize();
        } else if (e.key === '3') {
            fitWidth();
        } else if (e.key === '0') {
            fitPage();
        } else {
            const arrow = ARROW_DIRECTIONS[e.key];
            if (!arrow || !scrollsFromScript()) return;
            if (scrollDiagram(arrow[0] * ARROW_STEP_PX, arrow[1] * ARROW_STEP_PX)) {
                e.preventDefault();
            }
        }
    });
    // A mouse press on the toolbar leaves focus where it was, so the keys still
    // work after a zoom button.
    on(els.chrome, 'mousedown', (e: MouseEvent) => e.preventDefault());
    on(doc, 'keyup', (e: KeyboardEvent) => {
        if (e.key === ' ') {
            spaceDown = false;
            els.viewport.style.cursor = '';
        }
    });
    on(els.viewport, 'mousedown', (e: MouseEvent) => {
        if (!spaceDown) return;
        state.isDirty = true;
        dragOrigin = {
            x: e.clientX,
            y: e.clientY,
            sx: els.viewport.scrollLeft,
            sy: els.viewport.scrollTop,
        };
        els.viewport.style.cursor = 'grabbing';
        e.preventDefault();
    });
    on(doc, 'mousemove', (e: MouseEvent) => {
        if (!dragOrigin) return;
        els.viewport.scrollLeft = dragOrigin.sx - (e.clientX - dragOrigin.x);
        els.viewport.scrollTop = dragOrigin.sy - (e.clientY - dragOrigin.y);
    });
    on(doc, 'mouseup', () => {
        if (dragOrigin) {
            dragOrigin = null;
            els.viewport.style.cursor = spaceDown ? 'grab' : '';
        }
    });

    // ===== Toolbar buttons =====
    on(els.zoomOut, 'click', () => {
        state.activeFit = 'manual';
        state.isDirty = true;
        setScale(state.scale / 1.1);
    });
    on(els.zoomIn, 'click', () => {
        state.activeFit = 'manual';
        state.isDirty = true;
        setScale(state.scale * 1.1);
    });
    on(els.zoomReset, 'click', actualSize);
    on(els.fitWidth, 'click', fitWidth);
    on(els.fitPage, 'click', fitPage);

    // ===== Menu state helpers =====
    function closeSubMenus(): void {
        els.formatMenu.hidden = true;
        els.themeMenu.hidden = true;
        els.nowPicker.hidden = true;
        els.fromPicker.hidden = true;
        els.untilPicker.hidden = true;
        els.nonWorkingMenu.hidden = true;
        els.linksMenu.hidden = true;
    }

    function closeAllMenus(): void {
        els.moreMenu.hidden = true;
        closeSubMenus();
    }

    /**
     * Keep a just-opened flyout (more-menu, a sub-dropdown, or the
     * calendar) inside the preview root + gutters. `defaultSide` is the
     * edge the panel is anchored to in CSS; if opening that way would
     * spill past the opposite gutter the panel is flipped, then any
     * residual horizontal overflow is nudged back with a transform and
     * excess height is capped with an internal scroll.
     *
     * `clampVertical` is off for the more-menu unless the host asked for
     * `clampMoreMenu`, so capping its height never clips the calendar that
     * pops out of it where there is room.
     */
    function placeFlyout(
        panel: HTMLElement,
        defaultSide: 'left' | 'right',
        clampVertical = true,
        minRoom = 80,
    ): void {
        panel.classList.remove('flip');
        panel.style.maxHeight = '';
        panel.style.overflowY = '';
        panel.style.transform = '';

        const root = rootEl.getBoundingClientRect();
        // Skip when the host hasn't laid out yet (e.g. happy-dom tests).
        if (root.width === 0 && root.height === 0) return;
        const g = getGutter();

        let box = panel.getBoundingClientRect();
        const fitsWidth = box.width <= root.width - 2 * g;
        if (fitsWidth && defaultSide === 'left' && box.right > root.right - g) {
            panel.classList.add('flip');
        } else if (fitsWidth && defaultSide === 'right' && box.left < root.left + g) {
            panel.classList.add('flip');
        }

        box = panel.getBoundingClientRect();
        let dx = 0;
        if (box.right > root.right - g) dx = root.right - g - box.right;
        if (box.left + dx < root.left + g) dx = root.left + g - box.left;
        if (dx !== 0) panel.style.transform = `translateX(${Math.round(dx)}px)`;

        if (clampVertical) {
            box = panel.getBoundingClientRect();
            const avail = root.bottom - g - box.top;
            if (box.height > avail && avail > minRoom) {
                // `max-height` sizes the content box: take the panel's own padding
                // and border out of it, or the panel ends past the room it was given.
                const cs = rootEl.ownerDocument.defaultView?.getComputedStyle(panel);
                const px = (v: string | undefined): number => Number.parseFloat(v ?? '') || 0;
                const own =
                    cs && cs.boxSizing !== 'border-box'
                        ? px(cs.paddingTop) +
                          px(cs.paddingBottom) +
                          px(cs.borderTopWidth) +
                          px(cs.borderBottomWidth)
                        : 0;
                panel.style.maxHeight = `${Math.max(Math.round(avail - own), 0)}px`;
                panel.style.overflowY = 'auto';
            }
        }
    }

    on(doc, 'click', closeAllMenus);
    on(els.moreMenu, 'click', (e: Event) => e.stopPropagation());

    // ===== More-menu toggle =====
    on(els.moreToggle, 'click', (e: MouseEvent) => {
        e.stopPropagation();
        const opening = els.moreMenu.hidden;
        closeAllMenus();
        if (opening) {
            els.moreMenu.hidden = false;
            // A host that asked for the clamp has a short frame by design: scroll a menu in
            // whatever room there is (a row or two), not only where there is plenty.
            placeFlyout(els.moreMenu, 'right', options.clampMoreMenu === true, 36);
        }
    });

    // ===== Format dropdown =====
    on(els.formatToggle, 'click', (e: MouseEvent) => {
        e.stopPropagation();
        const opening = els.formatMenu.hidden;
        closeSubMenus();
        if (opening) {
            els.formatMenu.hidden = false;
            placeFlyout(els.formatMenu, 'left');
        }
    });

    on(els.formatMenu, 'click', (e: Event) => {
        e.stopPropagation();
        const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.format-opt');
        if (!btn) return;
        const value = btn.getAttribute('data-value') as 'svg' | 'png' | null;
        if (!value) return;
        state.export.format = value;
        refreshFormatToggle();
        els.formatMenu.hidden = true;
    });

    function refreshFormatToggle(): void {
        els.formatToggle.textContent = `${state.export.format.toUpperCase()} \u25be`;
        for (const btn of Array.from(
            els.formatMenu.querySelectorAll<HTMLButtonElement>('.format-opt'),
        )) {
            btn.setAttribute(
                'data-active',
                (btn.getAttribute('data-value') === state.export.format).toString(),
            );
        }
    }

    // ===== Copy / export actions =====
    on(els.copyAction, 'click', () => {
        closeAllMenus();
        void handleExportAction(`copy-${state.export.format}`);
    });

    on(els.exportAction, 'click', () => {
        closeAllMenus();
        void handleExportAction(`save-${state.export.format}`);
    });

    async function handleExportAction(action: string): Promise<void> {
        if (!state.svgString) return;
        try {
            if (action === 'save-svg') {
                options.onSave?.({ format: 'svg', body: state.svgString });
            } else if (action === 'copy-svg') {
                if (options.onCopySvg) {
                    options.onCopySvg();
                    return;
                }
                try {
                    await win.navigator.clipboard.writeText(state.svgString);
                } catch (err) {
                    options.onFatal?.(`Copy SVG failed: ${(err as Error).message}`);
                }
            } else if (action === 'save-png') {
                const blob = await rasterizePng();
                const buf = await blob.arrayBuffer();
                options.onSave?.({ format: 'png', body: new Uint8Array(buf) });
            } else if (action === 'copy-png') {
                const ClipboardItemCtor = (win as typeof window).ClipboardItem as
                    | typeof ClipboardItem
                    | undefined;
                if (typeof ClipboardItemCtor === 'undefined' || !win.navigator.clipboard?.write) {
                    // ClipboardItem not supported: canvas rasterize + host fallback.
                    const blob = await rasterizePng();
                    const buf = await blob.arrayBuffer();
                    options.onCopyPngFallback?.(new Uint8Array(buf));
                    return;
                }
                // ClipboardItem supported: prefer canonical kernel blob (Promise form
                // keeps the user gesture alive across async WASM rasterization); fall
                // back to canvas quick-grab when no canonical provider is supplied.
                const pngPromise = options.onCopyPng ? options.onCopyPng() : rasterizePng();
                try {
                    await win.navigator.clipboard.write([
                        new ClipboardItemCtor({ 'image/png': pngPromise }),
                    ]);
                } catch {
                    const blob = await pngPromise;
                    const buf = await blob.arrayBuffer();
                    options.onCopyPngFallback?.(new Uint8Array(buf));
                }
            }
        } catch (err) {
            options.onFatal?.(`PNG render failed: ${(err as Error).message}`);
        }
    }

    function rasterizePng(): Promise<Blob> {
        return new Promise<Blob>((resolve, reject) => {
            if (!state.svgString) {
                reject(new Error('No diagram to rasterize.'));
                return;
            }
            const blob = new Blob([state.svgString], { type: 'image/svg+xml;charset=utf-8' });
            const url = (win as typeof window).URL.createObjectURL(blob);
            const img = new (win as typeof window).Image();
            img.onload = () => {
                try {
                    const dpr = (win as typeof window).devicePixelRatio || 1;
                    const w = state.naturalWidth || img.naturalWidth || 800;
                    const h = state.naturalHeight || img.naturalHeight || 600;
                    const canvas = doc.createElement('canvas');
                    canvas.width = Math.max(1, Math.round(w * dpr));
                    canvas.height = Math.max(1, Math.round(h * dpr));
                    const ctx = canvas.getContext('2d');
                    if (!ctx) throw new Error('2D canvas context unavailable.');
                    ctx.scale(dpr, dpr);
                    ctx.drawImage(img, 0, 0, w, h);
                    (win as typeof window).URL.revokeObjectURL(url);
                    canvas.toBlob((out) => {
                        if (out) resolve(out);
                        else reject(new Error('canvas.toBlob returned null.'));
                    }, 'image/png');
                } catch (err) {
                    (win as typeof window).URL.revokeObjectURL(url);
                    reject(err);
                }
            };
            img.onerror = () => {
                (win as typeof window).URL.revokeObjectURL(url);
                reject(new Error('Failed to load SVG into <img> for rasterization.'));
            };
            img.src = url;
        });
    }

    // ===== Theme dropdown =====
    function buildThemeMenu(themes: string[]): void {
        els.themeMenu.innerHTML = '';

        const autoLi = doc.createElement('li');
        const autoBtn = doc.createElement('button');
        autoBtn.className = 'btn theme-opt';
        autoBtn.setAttribute('data-value', 'auto');
        autoBtn.textContent = 'Auto';
        autoLi.appendChild(autoBtn);
        els.themeMenu.appendChild(autoLi);

        for (const theme of themes) {
            const li = doc.createElement('li');
            const btn = doc.createElement('button');
            btn.className = 'btn theme-opt';
            btn.setAttribute('data-value', theme);
            const chip = doc.createElement('code');
            chip.className = 'code-chip';
            chip.textContent = theme;
            btn.appendChild(chip);
            li.appendChild(btn);
            els.themeMenu.appendChild(li);
        }

        refreshThemeToggle();
    }

    on(els.themeToggle, 'click', (e: MouseEvent) => {
        e.stopPropagation();
        const opening = els.themeMenu.hidden;
        closeSubMenus();
        if (opening) {
            els.themeMenu.hidden = false;
            placeFlyout(els.themeMenu, 'left');
        }
    });

    on(els.themeMenu, 'click', (e: Event) => {
        e.stopPropagation();
        const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.theme-opt');
        if (!btn) return;
        const value = btn.getAttribute('data-value');
        if (!value) return;
        state.view.theme = value as ThemeOverride;
        state.view.overridden.theme = true;
        refreshThemeToggle();
        els.themeMenu.hidden = true;
        postViewOverrides();
    });

    function refreshThemeToggle(): void {
        if (state.view.theme === 'auto') {
            els.themeToggle.textContent = `Auto \u25be`;
        } else {
            els.themeToggle.innerHTML = '';
            const chip = doc.createElement('code');
            chip.className = 'code-chip';
            chip.textContent = state.view.theme;
            els.themeToggle.appendChild(chip);
            els.themeToggle.appendChild(doc.createTextNode(` \u25be`));
        }
        for (const btn of Array.from(
            els.themeMenu.querySelectorAll<HTMLButtonElement>('.theme-opt'),
        )) {
            btn.setAttribute(
                'data-active',
                (btn.getAttribute('data-value') === state.view.theme).toString(),
            );
        }
    }

    // ===== Calendar pickers (Now, From, Until) =====
    // One calendar serves the three date rows. Now's footer offers Today and
    // None; From's and Until's offer Clear (no bound). Each row owns its own
    // flyout element so it opens beside its own toggle.
    type PickerKey = 'now' | WindowKey;

    const pickers: Record<PickerKey, HTMLElement> = {
        now: els.nowPicker,
        from: els.fromPicker,
        until: els.untilPicker,
    };

    let calendarYear = new Date().getFullYear();
    let calendarMonth = new Date().getMonth();

    function selectedDate(key: PickerKey): string | null {
        const value = key === 'now' ? state.view.now : state.view[key];
        return value !== null && ISO_DATE.test(value) ? value : null;
    }

    function buildCalendar(key: PickerKey): void {
        const picker = pickers[key];
        // Only the open flyout holds day buttons, so a lookup never lands on
        // a hidden calendar's cells.
        for (const other of Object.values(pickers)) {
            if (other !== picker) other.innerHTML = '';
        }
        picker.innerHTML = '';
        const year = calendarYear;
        const month = calendarMonth;
        const selected = selectedDate(key);

        const nav = doc.createElement('div');
        nav.className = 'cal-nav';

        const prevBtn = doc.createElement('button');
        prevBtn.className = 'btn cal-nav-btn';
        prevBtn.textContent = '\u2039';
        prevBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            calendarMonth--;
            if (calendarMonth < 0) {
                calendarMonth = 11;
                calendarYear--;
            }
            buildCalendar(key);
        });

        const heading = doc.createElement('span');
        heading.className = 'cal-heading';
        heading.textContent = new Intl.DateTimeFormat(state.locale, {
            month: 'long',
            year: 'numeric',
        }).format(new Date(year, month, 1));

        const nextBtn = doc.createElement('button');
        nextBtn.className = 'btn cal-nav-btn';
        nextBtn.textContent = '\u203a';
        nextBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            calendarMonth++;
            if (calendarMonth > 11) {
                calendarMonth = 0;
                calendarYear++;
            }
            buildCalendar(key);
        });

        nav.appendChild(prevBtn);
        nav.appendChild(heading);
        nav.appendChild(nextBtn);
        picker.appendChild(nav);

        const grid = doc.createElement('div');
        grid.className = 'cal-grid';

        for (const d of ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']) {
            const cell = doc.createElement('span');
            cell.className = 'cal-dow';
            cell.textContent = d;
            grid.appendChild(cell);
        }

        const firstDow = new Date(year, month, 1).getDay();
        const daysInMonth = new Date(year, month + 1, 0).getDate();

        for (let i = 0; i < firstDow; i++) {
            const empty = doc.createElement('span');
            empty.className = 'cal-empty';
            grid.appendChild(empty);
        }

        const now = new Date();
        const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

        for (let d = 1; d <= daysInMonth; d++) {
            const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            const btn = doc.createElement('button');
            btn.className = 'btn cal-day';
            btn.textContent = String(d);
            if (dateStr === todayStr) btn.classList.add('is-today');
            if (selected === dateStr) btn.classList.add('is-selected');
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (key === 'now') applyNow(dateStr);
                else applyWindow(key, dateStr);
            });
            grid.appendChild(btn);
        }

        picker.appendChild(grid);

        const footer = doc.createElement('div');
        footer.className = 'cal-footer';

        if (key === 'now') {
            const todayBtnEl = doc.createElement('button');
            todayBtnEl.className = 'btn cal-footer-btn';
            todayBtnEl.textContent = 'Today';
            todayBtnEl.addEventListener('click', (e) => {
                e.stopPropagation();
                applyNow('today');
            });

            const noneBtnEl = doc.createElement('button');
            noneBtnEl.className = 'btn cal-footer-btn';
            noneBtnEl.textContent = 'None';
            noneBtnEl.addEventListener('click', (e) => {
                e.stopPropagation();
                applyNow('hide');
            });

            footer.appendChild(todayBtnEl);
            footer.appendChild(noneBtnEl);
        } else {
            const clearBtnEl = doc.createElement('button');
            clearBtnEl.className = 'btn cal-footer-btn cal-clear';
            clearBtnEl.textContent = 'Clear';
            clearBtnEl.addEventListener('click', (e) => {
                e.stopPropagation();
                applyWindow(key, null);
            });
            footer.appendChild(clearBtnEl);
        }
        picker.appendChild(footer);
    }

    function applyNow(value: NowOverride): void {
        state.view.now = value;
        state.view.overridden.now = true;
        refreshNowToggle();
        els.nowPicker.hidden = true;
        postViewOverrides();
    }

    /** Choose a bound (or Clear it, with `null`): the override the host re-renders with. */
    function applyWindow(key: WindowKey, value: WindowBound): void {
        state.view[key] = value;
        state.view.overridden[key] = true;
        lastWindowEdit = key;
        refreshWindowToggles();
        pickers[key].hidden = true;
        postViewOverrides();
    }

    on(els.nowToggle, 'click', (e: MouseEvent) => {
        e.stopPropagation();
        const opening = els.nowPicker.hidden;
        closeSubMenus();
        if (opening) {
            buildCalendar('now');
            els.nowPicker.hidden = false;
            placeFlyout(els.nowPicker, 'left');
        }
    });

    for (const key of ['from', 'until'] as const) {
        const toggle = key === 'from' ? els.fromToggle : els.untilToggle;
        on(toggle, 'click', (e: MouseEvent) => {
            e.stopPropagation();
            const opening = pickers[key].hidden;
            closeSubMenus();
            if (opening) {
                // Open on the bound's own month so a chosen date is in view; an
                // unset bound opens on the other bound's month, else today's, not
                // wherever another picker was last paged to.
                const other = key === 'from' ? 'until' : 'from';
                const current = selectedDate(key) ?? selectedDate(other);
                if (current) {
                    calendarYear = Number(current.slice(0, 4));
                    calendarMonth = Number(current.slice(5, 7)) - 1;
                } else {
                    const today = new Date();
                    calendarYear = today.getFullYear();
                    calendarMonth = today.getMonth();
                }
                buildCalendar(key);
                pickers[key].hidden = false;
                placeFlyout(pickers[key], 'left');
            }
        });
    }

    function refreshNowToggle(): void {
        let label: string;
        if (state.view.now === 'today') {
            label = 'Today';
        } else if (state.view.now === 'hide') {
            label = 'None';
        } else {
            label = formatDay(state.view.now);
        }
        els.nowLabel.textContent = label;
    }

    function formatDay(value: string): string {
        try {
            return new Intl.DateTimeFormat(state.locale, { dateStyle: 'medium' }).format(
                new Date(`${value}T00:00:00`),
            );
        } catch {
            return value;
        }
    }

    // ===== Window rows (From / Until) =====
    // The row value is the baseline until the reader overrides it; an unset
    // bound reads Start (From) or End (Until).
    let lastWindowEdit: WindowKey | null = null;

    function refreshWindowToggles(): void {
        els.fromLabel.textContent = state.view.from === null ? 'Start' : formatDay(state.view.from);
        els.untilLabel.textContent =
            state.view.until === null ? 'End' : formatDay(state.view.until);
    }

    /**
     * Mark the row a window error names, or clear every mark. The shell finds
     * the row in the host's diagnostic rows (by their codes) rather than being
     * told, so every host that applies a render result gets it for free; the
     * stale diagram stays put and dimmed under the rows.
     */
    function markWindowRows(rows: DiagnosticRow[]): void {
        const marked = new Set<WindowKey>();
        for (const row of rows) {
            const target = WINDOW_ERROR_ROWS[row.code];
            if (target === 'from' || target === 'until') {
                marked.add(target);
            } else if (target === 'both') {
                if (lastWindowEdit) marked.add(lastWindowEdit);
                else {
                    marked.add('from');
                    marked.add('until');
                }
            }
        }
        for (const [key, row, toggle] of [
            ['from', els.fromRow, els.fromToggle],
            ['until', els.untilRow, els.untilToggle],
        ] as const) {
            const invalid = marked.has(key);
            row.classList.toggle('invalid', invalid);
            if (invalid) toggle.setAttribute('aria-invalid', 'true');
            else toggle.removeAttribute('aria-invalid');
        }
    }

    // ===== Non-working days dropdown =====
    on(els.nonWorkingToggle, 'click', (e: MouseEvent) => {
        e.stopPropagation();
        const opening = els.nonWorkingMenu.hidden;
        closeSubMenus();
        if (opening) {
            els.nonWorkingMenu.hidden = false;
            placeFlyout(els.nonWorkingMenu, 'left');
        }
    });

    on(els.nonWorkingMenu, 'click', (e: Event) => {
        e.stopPropagation();
        const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.nonworking-opt');
        if (!btn) return;
        const value = btn.getAttribute('data-value');
        if (value !== 'file' && value !== 'hide' && value !== 'show') return;
        state.view.nonWorking = value;
        state.view.overridden.nonWorking = true;
        refreshNonWorkingToggle();
        els.nonWorkingMenu.hidden = true;
        postViewOverrides();
    });

    function refreshNonWorkingToggle(): void {
        const label = { file: 'File', hide: 'Hide', show: 'Show' }[state.view.nonWorking];
        els.nonWorkingToggle.textContent = `${label} \u25be`;
        for (const btn of Array.from(
            els.nonWorkingMenu.querySelectorAll<HTMLButtonElement>('.nonworking-opt'),
        )) {
            btn.setAttribute(
                'data-active',
                (btn.getAttribute('data-value') === state.view.nonWorking).toString(),
            );
        }
    }

    // ===== Show-links dropdown =====
    on(els.linksToggle, 'click', (e: MouseEvent) => {
        e.stopPropagation();
        const opening = els.linksMenu.hidden;
        closeSubMenus();
        if (opening) {
            els.linksMenu.hidden = false;
            placeFlyout(els.linksMenu, 'left');
        }
    });

    on(els.linksMenu, 'click', (e: Event) => {
        e.stopPropagation();
        const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.links-opt');
        if (!btn) return;
        const value = btn.getAttribute('data-value');
        if (value === null) return;
        state.view.showLinks = value === 'true';
        state.view.overridden.showLinks = true;
        refreshLinksToggle();
        els.linksMenu.hidden = true;
        postViewOverrides();
    });

    function refreshLinksToggle(): void {
        els.linksToggle.textContent = `${state.view.showLinks ? 'Yes' : 'No'} \u25be`;
        for (const btn of Array.from(
            els.linksMenu.querySelectorAll<HTMLButtonElement>('.links-opt'),
        )) {
            btn.setAttribute(
                'data-active',
                (
                    btn.getAttribute('data-value') === (state.view.showLinks ? 'true' : 'false')
                ).toString(),
            );
        }
    }

    // ===== View-options helpers =====
    function postViewOverrides(): void {
        const overrides: ViewOptionsOverrides = {};
        if (state.view.overridden.theme) overrides.theme = state.view.theme;
        if (state.view.overridden.now) overrides.now = state.view.now;
        if (state.view.overridden.nonWorking) overrides.nonWorking = state.view.nonWorking;
        if (state.view.overridden.showLinks) overrides.showLinks = state.view.showLinks;
        if (state.view.overridden.from) overrides.from = state.view.from;
        if (state.view.overridden.until) overrides.until = state.view.until;
        options.onViewOptions?.(overrides);
    }

    function refreshAll(): void {
        refreshThemeToggle();
        refreshNowToggle();
        refreshWindowToggles();
        refreshNonWorkingToggle();
        refreshLinksToggle();
        refreshFormatToggle();
    }

    // ===== Theme control visibility =====
    if (options.themeControl === 'hide') {
        const themeRow = els.themeMenu.closest<HTMLElement>('.theme-control-row');
        if (themeRow) themeRow.style.display = 'none';
    }

    // ===== Export control visibility =====
    if (options.exportControls === 'hide') {
        const formatRow = els.formatMenu.closest<HTMLElement>('.format-control-row');
        if (formatRow) formatRow.style.display = 'none';
        const actionRow = els.copyAction.closest<HTMLElement>('.action-row');
        if (actionRow) actionRow.style.display = 'none';
        const exportDivider = els.moreMenu.querySelector<HTMLElement>('.export-divider');
        if (exportDivider) exportDivider.style.display = 'none';
    }

    // ===== Apply initial theme menu + baselines =====
    buildThemeMenu(options.availableThemes ?? DEFAULT_THEMES);

    if (options.viewBaseline) {
        applyBaseline(state, options.viewBaseline, true);
    }
    refreshAll();
    updateMinimapVisibility();
    // Anchor the toolbar explicitly (default: upper-right) so resize
    // shifts it left rather than the CSS `right` anchor squishing it.
    repositionChrome();

    // ===== Imperative API =====
    return {
        setSvg,
        setDiagnostics: showDiagnosticsMode,
        setFatal: showFatal,
        setViewBaseline(baseline, resetOverrides = false) {
            applyBaseline(state, baseline, resetOverrides);
            // A reset forgets which bound the reader edited last, so a window error
            // from the baseline marks the row it names (or both), not an old edit.
            if (resetOverrides) lastWindowEdit = null;
            refreshAll();
        },
        setDefaultFit(fit) {
            state.defaultFit = fit;
        },
        setShowMinimap(show) {
            state.showMinimap = show;
            updateMinimapVisibility();
        },
        setMode(mode) {
            const resolved = mode === 'system' ? resolveSystemMode() : mode;
            applyMode(resolved);
        },
        setGestures,
        setAvailableThemes(themes) {
            buildThemeMenu(themes);
        },
        setLocale(locale) {
            state.locale = locale;
            refreshNowToggle();
            refreshWindowToggles();
        },
        fitPage,
        fitWidth,
        actualSize,
        getZoom() {
            return state.scale;
        },
        setZoom(scale) {
            state.activeFit = 'manual';
            state.isDirty = true;
            setScale(scale);
        },
        getMode() {
            return state.mode;
        },
        dispose() {
            if (fadeTimer) clearTimeout(fadeTimer);
            if (resizeTimer) clearTimeout(resizeTimer);
            hideHint();
            if (firstFitRaf !== null) win.cancelAnimationFrame(firstFitRaf);
            for (const c of cleanups) c();
            cleanups.length = 0;
            rootEl.classList.remove('nl-preview-root');
            rootEl.removeAttribute('data-nl-mode');
            rootEl.removeAttribute('data-nl-gestures');
            rootEl.innerHTML = '';
        },
    };
}

function applyBaseline(
    state: InternalState,
    baseline: ViewBaseline,
    resetOverrides: boolean,
): void {
    // A reset gives every field back to the baseline first, so what follows
    // applies to the fields the reader had overridden too.
    if (resetOverrides) {
        state.view.overridden = {
            theme: false,
            now: false,
            nonWorking: false,
            showLinks: false,
            from: false,
            until: false,
        };
    }
    if (baseline.theme && !state.view.overridden.theme) {
        state.view.theme = baseline.theme;
    }
    if (baseline.now !== undefined && !state.view.overridden.now) {
        if (baseline.now === 'none' || baseline.now === 'hide') {
            state.view.now = 'hide';
        } else if (typeof baseline.now === 'string' && ISO_DATE.test(baseline.now)) {
            state.view.now = baseline.now;
        } else {
            state.view.now = 'today';
        }
    }
    if (baseline.nonWorking !== undefined && !state.view.overridden.nonWorking) {
        state.view.nonWorking = baseline.nonWorking;
    }
    if (baseline.showLinks !== undefined && !state.view.overridden.showLinks) {
        state.view.showLinks = baseline.showLinks !== false;
    }
    // A bound is a date or nothing: `null`, and anything that isn't a date, is "no bound".
    for (const key of ['from', 'until'] as const) {
        const value = baseline[key];
        if (value !== undefined && !state.view.overridden[key]) {
            state.view[key] = typeof value === 'string' && ISO_DATE.test(value) ? value : null;
        }
    }
}

/**
 * Test-only helper. Clears the module-level latch that prevents the
 * stylesheet from being mounted twice. Vitest reuses module instances
 * across tests, so without this every test after the first one would
 * skip writing the stylesheet into the test document.
 */
export function __resetPreviewShellStylesheetForTests(): void {
    stylesheetMounted = false;
}
