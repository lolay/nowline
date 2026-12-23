// Bootstrap script bundled into the preview webview. Wires the
// framework-agnostic `@nowline/preview-shell` to VS Code's host
// transport (`acquireVsCodeApi().postMessage` + `window.message`
// events). The host's existing postMessage protocol (init / svg /
// diagnostics / configChange / windowBaseline / fatal in; goto / openProblems / save /
// copySvg / copyPngFallback / fatal / viewOptions out) is preserved verbatim so
// `extension.ts` and `preview-panel.ts` keep working unchanged.

// Webview entry runs in the browser-like webview process, not Node.
// Pull in the DOM lib types only here (rest of the extension is Node).
/// <reference lib="dom" />

import {
    type DiagnosticRow,
    mountPreview,
    type NonWorkingOverride,
    type PreviewHandle,
    type ThemeOverride,
} from '@nowline/preview-shell';

interface VsCodeApi {
    postMessage(msg: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

interface InitMessage {
    type: 'init';
    defaultFit?: 'fitPage' | 'fitWidth' | 'actual';
    showMinimap?: boolean;
    theme?: ThemeOverride;
    now?: string;
    nonWorking?: NonWorkingOverride;
    showLinks?: boolean;
    locale?: string;
}

interface ConfigChangeMessage {
    type: 'configChange';
    defaultFit?: 'fitPage' | 'fitWidth' | 'actual';
    showMinimap?: boolean;
    theme?: ThemeOverride;
    now?: string;
    nonWorking?: NonWorkingOverride;
    showLinks?: boolean;
    locale?: string;
}

/**
 * What the More menu's From and Until rows read before the reader chooses: the
 * settings' and the config file's window (`null` for no bound). A row the
 * reader already chose keeps the reader's date.
 */
interface WindowBaselineMessage {
    type: 'windowBaseline';
    from: string | null;
    until: string | null;
}

interface SvgMessage {
    type: 'svg';
    body: string;
}

interface DiagnosticsMessage {
    type: 'diagnostics';
    rows: DiagnosticRow[];
}

interface FatalMessage {
    type: 'fatal';
    message: string;
}

type IncomingMessage =
    | InitMessage
    | ConfigChangeMessage
    | WindowBaselineMessage
    | SvgMessage
    | DiagnosticsMessage
    | FatalMessage;

/**
 * The shell's keys act only while its viewport has focus: take it on open, so
 * `1` / `2` / `3` / `0` work without a click. No ring for focus nobody asked
 * for; Tabbing back to the viewport shows it.
 */
function focusViewport(root: HTMLElement): void {
    const viewport = root.querySelector<HTMLElement>('.viewport');
    if (!viewport) return;
    viewport.style.outline = 'none';
    window.addEventListener('keydown', (e: KeyboardEvent) => {
        if (e.key === 'Tab') viewport.style.outline = '';
    });
    viewport.focus({ preventScroll: true });
}

function bootstrap(): void {
    const vscode = acquireVsCodeApi();
    const root = document.getElementById('nl-preview-root');
    if (!root) {
        console.error('preview-shell webview: #nl-preview-root missing');
        return;
    }

    // Deferred until the `init` message so `locale` can be passed at
    // construction time. In practice `init` always arrives before any
    // `svg` / `diagnostics` messages; optional chaining guards the rest.
    let handle: PreviewHandle | undefined;

    window.addEventListener('message', (e: MessageEvent) => {
        const msg = e.data as IncomingMessage | undefined;
        if (!msg || typeof msg !== 'object') return;
        switch (msg.type) {
            case 'init': {
                handle = mountPreview(root, {
                    themeControl: 'show',
                    locale: msg.locale,
                    onGoto: (loc) => {
                        vscode.postMessage({
                            type: 'goto',
                            file: loc.file,
                            line: loc.line,
                            column: loc.column,
                        });
                    },
                    onOpenProblems: () => {
                        vscode.postMessage({ type: 'openProblems' });
                    },
                    onSave: (req) => {
                        vscode.postMessage({ type: 'save', format: req.format, body: req.body });
                    },
                    onCopySvg: () => {
                        // The host re-renders through the export kernel and writes
                        // `vscode.env.clipboard`; the preview's own SVG pins a font.
                        vscode.postMessage({ type: 'copySvg' });
                    },
                    onCopy: (req) => {
                        // PNG copies that need a host fallback flow through
                        // `onCopyPngFallback`. This callback isn't expected to fire
                        // in the current shell, but is wired for completeness in
                        // case future actions want host-side copy support.
                        vscode.postMessage({ type: 'save', format: req.format, body: req.body });
                    },
                    onCopyPngFallback: (body) => {
                        vscode.postMessage({ type: 'copyPngFallback', body });
                    },
                    onViewOptions: (overrides) => {
                        vscode.postMessage({ type: 'viewOptions', overrides });
                    },
                    onFatal: (message) => {
                        vscode.postMessage({ type: 'fatal', message });
                    },
                });
                focusViewport(root);
                if (msg.defaultFit) handle.setDefaultFit(msg.defaultFit);
                if (msg.showMinimap !== undefined) handle.setShowMinimap(!!msg.showMinimap);
                handle.setViewBaseline(
                    {
                        theme: msg.theme,
                        now: msg.now,
                        nonWorking: msg.nonWorking,
                        showLinks: msg.showLinks,
                    },
                    /* resetOverrides */ true,
                );
                break;
            }
            case 'configChange': {
                if (!handle) return;
                if (msg.defaultFit) handle.setDefaultFit(msg.defaultFit);
                if (msg.showMinimap !== undefined) handle.setShowMinimap(!!msg.showMinimap);
                if (msg.locale) handle.setLocale(msg.locale);
                handle.setViewBaseline(
                    {
                        theme: msg.theme,
                        now: msg.now,
                        nonWorking: msg.nonWorking,
                        showLinks: msg.showLinks,
                    },
                    /* resetOverrides */ false,
                );
                break;
            }
            case 'windowBaseline':
                handle?.setViewBaseline(
                    { from: msg.from, until: msg.until },
                    /* resetOverrides */ false,
                );
                break;
            case 'svg':
                handle?.setSvg(msg.body);
                break;
            case 'diagnostics':
                handle?.setDiagnostics(msg.rows ?? []);
                break;
            case 'fatal':
                handle?.setFatal(msg.message ?? 'Unknown error.');
                break;
        }
    });
}

bootstrap();
