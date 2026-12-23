// Browser entry bundled into the MCP Apps in-chat live preview.
//
// The MCP host loads a pre-declared ui:// HTML resource and hydrates it via the
// ext-apps handshake. The widget mounts from the earliest signal available:
//   1. ontoolinput  — the LLM's tool arguments, delivered before the server runs.
//      This is the primary, fast path for the common inline-`source` case and
//      mirrors the official ext-apps examples (e.g. mermaid-mcp-app), which paint
//      from tool input rather than waiting on the result notification.
//   2. ontoolresult — the lean { kind: 'nowline.preview', source, … } payload the
//      server returns. Authoritative: it carries the resolved `source` even when
//      the caller passed `path:` instead of `source:`, so it reconciles the input
//      render and covers hosts that never deliver ontoolinput.
// A #nl-preview-data JSON <script> fallback remains for the /widget-preview dev
// shim and non-handshake degradation.
//
// Mirrors packages/vscode-extension/src/preview/webview/entry.ts; this entry
// owns the render (no host editor feeding it SVG), so theme / now / show-links
// and From / Until changes re-render in-place. The tool's `from` and `until`
// are the More menu's From and Until baseline; a reader's choice there re-renders
// here only and leaves the model's next tool call alone.

// Runs in a browser-like iframe, not Node. Pull in the DOM lib only here
// (the rest of @nowline/mcp is Node) — mirrors the VS Code webview entry.
/// <reference lib="dom" />

// Injected by bundle-ui.mjs at build time from package.json; not a runtime import.
declare const __MCP_VERSION__: string;

import { App } from '@modelcontextprotocol/ext-apps';
import { normalizeThemeName } from '@nowline/layout';
import { type LivePreviewHandle, mountLivePreview } from '@nowline/preview';
import type { NowOverride, ThemeOverride } from '@nowline/preview-shell';
import { releaseFocusAfterPointer } from './focus.js';
import {
    type DownloadFormat,
    type DownloadView,
    exportViewArguments,
    needsRemount,
    type PreviewPayload,
    parsePreviewFromArguments,
    parsePreviewFromContent,
    parseStripActionsFromMeta,
    toFromDate,
    toNonWorkingOverride,
    toNowOverride,
    toUntilDate,
} from './payload.js';
import { desiredHeight, gesturesFor, type HostSizing } from './sizing.js';
import { mountStrip, type StripHandle } from './strip.js';
import { toolErrorMessage } from './tool-error.js';

function readPayload(): PreviewPayload | undefined {
    const el = document.getElementById('nl-preview-data');
    if (!el?.textContent) return undefined;
    try {
        return JSON.parse(el.textContent) as PreviewPayload;
    } catch {
        return undefined;
    }
}

/** Coerce a raw theme token from the payload to the shell's ThemeOverride. */
function toThemeOverride(theme: string | undefined): ThemeOverride {
    return (theme !== undefined ? normalizeThemeName(theme) : undefined) ?? 'auto';
}

let mounted = false;
let mountedPayload: PreviewPayload | undefined;
let live: LivePreviewHandle | undefined;
let strip: StripHandle | undefined;

function hostTheme(app: App): 'light' | 'dark' | undefined {
    return app.getHostContext()?.theme;
}

function mountFromPayload(payload: PreviewPayload, app: App): void {
    const root = document.getElementById('nl-preview-root');
    if (!root || typeof payload.source !== 'string') {
        return;
    }

    // Idempotent across the ontoolinput → ontoolresult sequence: the result
    // notification normally repeats what the input already mounted, so skip it.
    // A result that differs in any field it can set (the `source` a `path:`
    // resolved to, the theme, width or window the config file supplied, or a
    // re-invocation on the same iframe) tears down the prior mount first.
    if (mounted) {
        if (!needsRemount(mountedPayload, payload)) {
            return;
        }
        live?.dispose();
        live = undefined;
        (root as HTMLElement).replaceChildren();
    }

    live = mountLivePreview(root as HTMLElement, {
        source: payload.source,
        mode: hostTheme(app) ?? 'system',
        initialView: {
            theme: toThemeOverride(payload.theme),
            now: toNowOverride(payload.now) as NowOverride,
            nonWorking: toNonWorkingOverride(payload.nonWorking),
            showLinks: payload.showLinks !== false,
        },
        renderOptions: {
            width: payload.width,
            locale: payload.locale,
            from: toFromDate(payload.from),
            until: toUntilDate(payload.until),
        },
        themeControl: 'show',
        exportControls: 'hide',
        // A short inline frame: an open menu scrolls in it, it doesn't run past it.
        clampMoreMenu: true,
        gestures: gesturesFor(app.getHostContext()?.displayMode),
        locale: payload.locale,
        // Inline chat widget: fill the width and take the diagram's natural
        // height (reportHeight sizes the iframe to match), rather than fitPage
        // which centers a width-constrained diagram and leaves empty space.
        initialFit: payload.initialFit ?? 'fitWidth',
        showMinimap: payload.showMinimap,
    });
    mounted = true;
    mountedPayload = payload;
}

// Sizing for a size-to-content host (Claude Desktop), which sizes the iframe
// from our ui/notifications/size-changed. The shell is a fill-the-container
// layout (html / body / #nl-preview-root are height:100%) with no intrinsic
// height, so the ext-apps SDK's default autoResize — which measures
// documentElement at `max-content` — collapses to 0 and the host shrinks the
// iframe to nothing (blank, no console error). We disable autoResize and report
// a height ourselves (the policy is in sizing.ts): the diagram at fit-width,
// floored at what the zoom toolbar needs and capped at the host's limit; or,
// in fullscreen or a fixed-height side pane, the space the host gives. User
// zoom does not resize the iframe (the report is viewBox-based, scale-free).
// VS Code / embed own their panel height and never mount this entry.

/**
 * viewBox aspect of the rendered diagram, or null before the first paint. Only the canvas's own
 * svg counts: the shell's hidden menu icons are svgs too (a 16 px viewBox), and they are all
 * there is while the canvas is empty (a first render with errors, or before the first paint).
 */
function diagramNaturalSize(): { w: number; h: number } | null {
    const svg = document.querySelector('#nl-preview-root .canvas > svg') as SVGSVGElement | null;
    const vb = svg?.viewBox?.baseVal;
    return vb && vb.width > 0 && vb.height > 0 ? { w: vb.width, h: vb.height } : null;
}

let lastReportedHeight = -1;

function currentHeight(app: App): number {
    const ctx = app.getHostContext();
    return desiredHeight({
        host: {
            displayMode: ctx?.displayMode,
            containerDimensions: ctx?.containerDimensions as HostSizing['containerDimensions'],
            viewportHeight: window.innerHeight,
        },
        natural: diagramNaturalSize(),
        width: document.documentElement.clientWidth || 0,
        chrome: strip?.height() ?? 0,
    });
}

function reportHeight(app: App): void {
    const height = currentHeight(app);
    if (height === lastReportedHeight) return;
    lastReportedHeight = height;
    // Concrete base for the height:100% chain (so the fill layout paints) and the
    // height the host should give the iframe.
    document.documentElement.style.height = `${height}px`;
    void app.sendSizeChanged({ height });
}

function watchSize(app: App): void {
    const root = document.getElementById('nl-preview-root');
    if (!root) return;
    let scheduled = false;
    const trigger = (): void => {
        if (scheduled) return;
        scheduled = true;
        requestAnimationFrame(() => {
            scheduled = false;
            reportHeight(app);
        });
    };
    // Re-measure when the diagram (re)renders into the canvas…
    if (typeof MutationObserver !== 'undefined') {
        new MutationObserver(trigger).observe(root, { childList: true, subtree: true });
    }
    // …and keep the strip's palette on the preview's (the shell sets it on the root).
    const syncMode = (): void => {
        const mode = root.getAttribute('data-nl-mode');
        strip?.setMode(mode === 'light' || mode === 'dark' ? mode : undefined);
    };
    if (typeof MutationObserver !== 'undefined') {
        new MutationObserver(syncMode).observe(root, {
            attributes: true,
            attributeFilter: ['data-nl-mode'],
        });
    }
    syncMode();
    // …and when the host changes our width.
    if (typeof ResizeObserver !== 'undefined') {
        new ResizeObserver(trigger).observe(root);
    }
    // The root's height is pinned to what we last reported, so it sees only width. A fill height
    // (fullscreen with no dimensions from the host) is the window's, and only a resize says it moved.
    window.addEventListener('resize', trigger);
}

/** The tool Download calls: app-only, one embedded file per call (specs/mcp.md). */
const EXPORT_TOOL = 'export_roadmap_file';

/** A person's confirmation outlasts the SDK's 60 s default; the host sets no limit. */
const DOWNLOAD_TIMEOUT_MS = 600_000;

/** What `downloadContents` makes: the files to hand the host, or why there are none. */
type DownloadContents =
    | { files: Parameters<App['downloadFile']>[0]['contents'] }
    | { reason?: string };

/** The note's room: a tool's own error text, cut to fit beside the button. */
const REASON_MAX = 140;

/** The file to save for `format` of `source`, as the contents of a `ui/download-file`. */
async function downloadContents(
    app: App,
    source: string,
    format: DownloadFormat,
    view: DownloadView,
): Promise<DownloadContents> {
    if (format.id === 'nowline') {
        return {
            files: [
                {
                    type: 'resource',
                    resource: {
                        uri: `file:///${format.fileName ?? 'roadmap.nowline'}`,
                        mimeType: 'text/plain',
                        text: source,
                    },
                },
            ],
        };
    }
    // The call returns to this view, so the file never enters the model's context.
    // An export can take a while (fonts, a large roadmap): wait as long as a person
    // might take to confirm the save, not the SDK's 60 s.
    const result = await app.callServerTool(
        {
            name: EXPORT_TOOL,
            arguments: { source, format: format.id, ...exportViewArguments(view, format) },
        },
        { timeout: DOWNLOAD_TIMEOUT_MS },
    );
    if (result.isError) {
        const text = result.content.find((block) => block.type === 'text');
        const message = text && 'text' in text ? toolErrorMessage(text.text) : '';
        return { reason: message ? `Couldn't export: ${message.slice(0, REASON_MAX)}` : undefined };
    }
    const files = result.content.filter((block) => block.type === 'resource');
    return files.length > 0 ? { files } : {};
}

async function bootstrap(): Promise<void> {
    // autoResize:false — see the sizing block above.
    // availableDisplayModes: the modes this view lays out for (it fills a pane or
    // fullscreen, see sizing.ts); the host's own list is in its context.
    const app = new App(
        { name: 'NowlinePreview', version: __MCP_VERSION__ },
        { availableDisplayModes: ['inline', 'fullscreen'] },
        { autoResize: false },
    );
    const stripEl = document.getElementById('nl-strip');
    if (stripEl) {
        strip = mountStrip(stripEl, {
            openLink: (url) => {
                // The sandbox has no popups: without the host's help the anchor's own
                // default is all there is, so say it wasn't handled.
                if (!app.getHostCapabilities()?.openLinks) return false;
                app.openLink({ url }).catch(() => undefined);
                return true;
            },
            requestDisplayMode: (mode) => {
                app.requestDisplayMode({ mode }).catch(() => undefined);
            },
            availableDisplayModes: () => app.getHostContext()?.availableDisplayModes ?? [],
            displayMode: () => app.getHostContext()?.displayMode,
            // Saving a file needs the host's `downloadFile`, and its proxying of the
            // tool call that makes it.
            canDownload: () => {
                const caps = app.getHostCapabilities();
                return Boolean(caps?.downloadFile && caps.serverTools);
            },
            download: async (format) => {
                const source = mountedPayload?.source;
                if (source === undefined) return { done: false };
                try {
                    const made = await downloadContents(
                        app,
                        source,
                        format,
                        live?.getRenderOptions() ?? {},
                    );
                    if (!('files' in made)) return { done: false, reason: made.reason };
                    const { isError } = await app.downloadFile(
                        { contents: made.files },
                        { timeout: DOWNLOAD_TIMEOUT_MS },
                    );
                    return { done: !isError };
                } catch {
                    return { done: false };
                }
            },
        });
    }

    // Primary path: paint from the LLM's tool arguments the moment they arrive,
    // before the server finishes rendering. Mirrors the official ext-apps examples.
    app.ontoolinput = ({ arguments: args }) => {
        const payload = parsePreviewFromArguments(args as Record<string, unknown> | undefined);
        if (payload) mountFromPayload(payload, app);
    };

    // Authoritative path: the server-resolved lean preview payload. Reconciles the
    // input render and covers the `path:`-only case and hosts without ontoolinput.
    app.ontoolresult = ({ content, isError, _meta }) => {
        if (isError) return;
        // What the strip offers comes with the result's _meta and nowhere else; a
        // result without it offers nothing, so a stale list never outlives its roadmap.
        strip?.update(parseStripActionsFromMeta(_meta));
        reportHeight(app);
        const payload = parsePreviewFromContent(content);
        if (payload) mountFromPayload(payload, app);
    };

    // Re-report when the host changes our width / available height / theme.
    app.onhostcontextchanged = () => {
        live?.handle.setMode(hostTheme(app) ?? 'system');
        live?.handle.setGestures(gesturesFor(app.getHostContext()?.displayMode));
        strip?.refresh();
        reportHeight(app);
    };

    await app.connect();
    // A press on a control must not leave the frame holding the keyboard (see focus.ts).
    releaseFocusAfterPointer(document, window);
    strip?.refresh();
    watchSize(app);
    reportHeight(app);

    if (!mounted) {
        const fallback = readPayload();
        if (fallback) mountFromPayload(fallback, app);
    }
}

void bootstrap();
