// MCP Apps preview-widget regression leg (headless Chromium via Playwright).
//
// Reproduces the exact environment a web MCP host (Claude Desktop) loads the
// nowline live preview into — an opaque-origin `sandbox="allow-scripts"`
// iframe under a strict CSP — and drives the real ext-apps handshake through
// the official AppBridge + PostMessageTransport (ui/initialize → initialized
// → tool-input → tool-result → size-changed).
//
// The guarded regression: the widget used to be `height:100%` everywhere with
// the SDK's default autoResize, which measures documentElement at `max-content`
// and collapsed to height 0 — so the host shrank the iframe to nothing (blank
// preview, no console error, invisible in every log). See specs/mcp.md
// § "Debugging MCP apps on Claude Desktop". This leg locks the fix: the widget
// must report a non-zero height and actually paint, under CSP, whether or not
// the host advertises containerDimensions.
//
// Excluded from `make ci` / `make test` (needs a browser). Run it via
// `make mcp-app-e2e`, which builds @nowline/mcp and installs Chromium first.

/// <reference lib="dom" />

import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import * as esbuild from 'esbuild';
import { type Browser, chromium, type Frame, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { HostContextChange, ToolCallParams } from './support/mcp-app-host-bridge.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Loaded at runtime (dynamic import) from @nowline/mcp's built artifact so tsc
// never resolves a sibling package's dist across the project graph.
let PREVIEW_HTML: string;
let bridgeBundle: string;
// The `_meta` the server returns with the strip's actions, built by the real
// `previewResultMeta` so the test can't drift from what the server lists.
let RESULT_META: Record<string, unknown>;
let STRIP_ACTIONS: { id: string; kind: string; href?: string }[];

// Mirror the sizing constants in packages/mcp/src/ui/sizing.ts.
const MIN_HEIGHT_PX = 44;
const DEFAULT_MAX_HEIGHT_PX = 640;
const PREPAINT_HEIGHT_PX = 360;

const SOURCE = [
    'nowline v1',
    '',
    'roadmap r "Repro" start:2026-07-01 scale:2w',
    '',
    'swimlane web "Web"',
    '  item a "Design" duration:3w',
    '  item b "Build" duration:2w after:a',
].join('\n');

const LEAN = JSON.stringify({
    kind: 'nowline.preview',
    source: SOURCE,
    theme: 'light',
    now: '2026-07-05',
    locale: 'en-US',
});
const ARGS = { source: SOURCE, theme: 'light', now: '2026-07-05' };

// A strict CSP representative of a sandboxed MCP view: inline script/style (the
// bundle is one inline <script>), data:/blob: images and fonts, no network, and
// crucially NO 'unsafe-eval' / 'wasm-unsafe-eval'.
const STRICT_CSP =
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; " +
    "img-src data: blob:; font-src data:; connect-src 'none'; base-uri 'none'";

// Forward uncaught iframe errors through console so page.on('console') sees them.
const INSTRUMENT = `<script>
window.addEventListener('error', function(e){ console.error('[WIDGET-ERROR]', e.message); });
window.addEventListener('unhandledrejection', function(e){
  var r = e.reason; console.error('[WIDGET-REJECT]', (r && (r.stack||r.message)) || String(r));
});
</script>`;

function widgetHtml(csp: string | null): string {
    let html = PREVIEW_HTML.replace('<head>', `<head>\n${INSTRUMENT}`);
    if (csp) {
        html = html.replace(
            '<head>',
            `<head>\n<meta http-equiv="Content-Security-Policy" content="${csp}">`,
        );
    }
    return html;
}

const HOST_SHELL = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<iframe id="f" sandbox="allow-scripts" style="width:900px;height:0px;border:0;display:block"></iframe>
</body></html>`;

// The same host as a phone page: it honours a viewport width (so a pinch can
// zoom it) and has a screenful of chat above and below the view (so it scrolls).
const TOUCH_HOST_SHELL = HOST_SHELL.replace(
    '<meta charset="utf-8">',
    '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
)
    .replace('<body>', '<body style="margin:0"><div style="height:300px"></div>')
    .replace('</body>', '<div style="height:2000px"></div></body>');

interface WidgetResult {
    docHeight: number;
    rootChildren: number;
    hasSvg: boolean;
    svgHeight: number;
    svgTheme: string | null;
    rootWidth: number;
    viewBox: { w: number; h: number } | null;
    reportedHeights: number[];
    rootHeight: number;
    /** Top of the diagram's canvas, from the top of the frame. */
    canvasTop: number;
    strip: {
        shown: boolean;
        height: number;
        top: number;
        /** The visible actions, left to right: `data-action` and visible text. */
        items: { id: string; text: string; slot: string; href: string | null }[];
        overflows: boolean;
    };
    /** The iframe's `document.activeElement` after `interact`: tag and `data-probe`. */
    active: { tag: string; probe: string | null; frameFocused: boolean };
    displayModeRequests: string[];
    openedLinks: string[];
    /** `tools/call` requests the widget made through the host. */
    toolCalls: ToolCallParams[];
    /** `ui/download-file` requests the widget made: each file's uri, MIME type and body kind. */
    downloads: {
        uri: string;
        mimeType: string;
        body: 'text' | 'blob' | 'none';
        text?: string;
        /** The file's body as the host got it: base64 for a blob, else the text. */
        data?: string;
    }[][];
    appCapabilities: { availableDisplayModes?: string[] } | undefined;
    /** Lowest edge of the open More menu and its Non-working list; 0 unless `openMenu`. */
    menuBottom: number;
    errors: string[];
}

interface RenderWidgetOptions {
    csp: string | null;
    containerDimensions: { height?: number; maxHeight?: number; maxWidth?: number } | null;
    displayMode?: 'inline' | 'fullscreen';
    /** The modes the host offers; omitted, the host says nothing. */
    availableDisplayModes?: ('inline' | 'fullscreen')[];
    /** Drive the widget with real pointer input after the first paint. */
    interact?: (ctx: { page: Page; frame: Frame }) => Promise<void>;
    /** Press one of the strip's actions after the first paint. */
    press?: 'expand' | 'nowline' | 'download';
    /** The host advertises `downloadFile` and saves what it is handed. */
    downloadFile?: boolean;
    /** The host answers `ui/download-file` with `isError`, as when the user cancels. */
    refuseDownload?: boolean;
    /** Pushed to the host context after the first paint (a pane opening, fullscreen). */
    afterPaint?: HostContextChange;
    /** Open the More menu and its deepest option list before measuring. */
    openMenu?: boolean;
    /** Iframe width in px; the host shell's default is 900. */
    frameWidth?: number;
    args?: Record<string, unknown>;
    leanPayload?: string;
    /** The tool result's `_meta` (the strip's actions). */
    resultMeta?: Record<string, unknown>;
    hostTheme?: 'light' | 'dark';
    /** A phone: a touch screen, a coarse pointer and a page that zooms and scrolls. */
    touch?: boolean;
}

/** Expected fit-width content height for a viewBox at a given width, clamped. */
function expectedHeight(viewBox: { w: number; h: number }, width: number, cap: number): number {
    const fit = Math.ceil(viewBox.h * (width / viewBox.w));
    return Math.min(Math.max(fit, MIN_HEIGHT_PX), Math.max(cap, MIN_HEIGHT_PX));
}

let browser: Browser;
// The real server the widget's tool calls run on, as a host proxies them.
let mcpClient: Client;
let closeServer: () => Promise<void>;

beforeAll(async () => {
    const serverUrl = new URL('../../mcp/dist/server.js', import.meta.url);
    const { createMcpServer } = (await import(serverUrl.href)) as {
        createMcpServer: () => { connect: (t: InMemoryTransport) => Promise<void> };
    };
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await createMcpServer().connect(serverTransport);
    mcpClient = new Client({ name: 'e2e-host', version: '0.0.0' });
    await mcpClient.connect(clientTransport);
    closeServer = async () => {
        await clientTransport.close().catch(() => undefined);
        await serverTransport.close().catch(() => undefined);
    };

    const previewUrl = new URL('../../mcp/dist/preview-html.js', import.meta.url);
    const { previewHtml } = (await import(previewUrl.href)) as { previewHtml: () => string };
    PREVIEW_HTML = previewHtml();
    const actionsUrl = new URL('../../mcp/dist/preview-actions.js', import.meta.url);
    const { previewActions, previewResultMeta } = (await import(actionsUrl.href)) as {
        previewActions: (
            source: string,
            share?: unknown,
            roadmapId?: string,
        ) => typeof STRIP_ACTIONS;
        previewResultMeta: (
            source: string,
            share?: unknown,
            roadmapId?: string,
        ) => Record<string, unknown>;
    };
    // The roadmap's id is `r`: the server names the saved source after it.
    STRIP_ACTIONS = previewActions(SOURCE, undefined, 'r');
    RESULT_META = previewResultMeta(SOURCE, undefined, 'r');

    const bridgeEntry = path.join(__dirname, 'support/mcp-app-host-bridge.ts');
    const result = await esbuild.build({
        entryPoints: [bridgeEntry],
        bundle: true,
        format: 'iife',
        platform: 'browser',
        target: 'es2022',
        write: false,
        logLevel: 'silent',
    });
    bridgeBundle = result.outputFiles[0]?.text ?? '';
    if (!bridgeBundle) {
        throw new Error(`failed to bundle AppBridge host harness from ${bridgeEntry}`);
    }

    browser = await chromium.launch({ headless: true });
}, 120_000);

afterAll(async () => {
    await browser?.close();
    await closeServer?.();
});

async function renderWidget(options: RenderWidgetOptions): Promise<WidgetResult> {
    const {
        csp,
        containerDimensions,
        args = ARGS,
        leanPayload = LEAN,
        resultMeta,
        hostTheme = 'light',
        displayMode,
        afterPaint,
        frameWidth,
        openMenu = false,
        availableDisplayModes,
        press,
        interact,
        downloadFile,
        refuseDownload,
        touch = false,
    } = options;
    const page = await browser.newPage(
        touch ? { hasTouch: true, isMobile: true, viewport: { width: 400, height: 700 } } : {},
    );
    const errors: string[] = [];
    page.on('console', (msg) => {
        const t = msg.text();
        if (/\[WIDGET-ERROR\]|\[WIDGET-REJECT\]|Content Security Policy|Refused to/.test(t)) {
            errors.push(t);
        }
    });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

    await page.exposeFunction('__callTool', (params: ToolCallParams) => mcpClient.callTool(params));
    await page.setContent(touch ? TOUCH_HOST_SHELL : HOST_SHELL, { waitUntil: 'load' });
    await page.addScriptTag({ content: bridgeBundle });

    await page.evaluate(
        async ({
            html,
            args: toolArgs,
            leanPayload: lean,
            meta,
            dims,
            theme,
            mode,
            width,
            modes,
            download,
            refuse,
        }) => {
            const iframe = document.getElementById('f') as HTMLIFrameElement;
            if (width) iframe.style.width = `${width}px`;
            await window.__startNowlineBridge(iframe, {
                args: toolArgs,
                leanPayload: lean,
                resultMeta: meta,
                containerDimensions: dims,
                theme,
                displayMode: mode,
                availableDisplayModes: modes,
                downloadFile: download,
                refuseDownload: refuse,
            });
            iframe.srcdoc = html;
            await window.__awaitNowlineBridge();
        },
        {
            html: widgetHtml(csp),
            args,
            leanPayload,
            meta: resultMeta,
            dims: containerDimensions,
            theme: hostTheme,
            mode: displayMode,
            width: frameWidth,
            modes: availableDisplayModes,
            download: downloadFile,
            refuse: refuseDownload,
        },
    );
    await page.waitForTimeout(3000);
    if (press) {
        const pressed = page.frames().find((fr) => fr !== page.mainFrame());
        await pressed?.evaluate((id) => {
            (document.querySelector(`[data-action="${id}"]`) as HTMLElement | null)?.click();
        }, press);
        await page.waitForTimeout(800);
    }
    const widgetFrame = page.frames().find((fr) => fr !== page.mainFrame());
    if (interact && widgetFrame) {
        await interact({ page, frame: widgetFrame });
        await page.waitForTimeout(300);
    }
    const active = widgetFrame
        ? await widgetFrame.evaluate(() => ({
              tag: document.activeElement?.tagName ?? '',
              probe: document.activeElement?.getAttribute('data-probe') ?? null,
              // Whether the frame still holds the keyboard: a blur alone leaves it true, only
              // handing focus to the host window (`parent.focus()`) makes it false.
              frameFocused: document.hasFocus(),
          }))
        : { tag: '', probe: null, frameFocused: false };
    if (afterPaint) {
        await page.evaluate((change) => window.__setNowlineHostContext(change), afterPaint);
        await page.waitForTimeout(800);
    }

    const frame = page.frames().find((fr) => fr !== page.mainFrame());
    let menuBottom = 0;
    if (frame && openMenu) {
        menuBottom = await frame.evaluate(() => {
            const bottom = (el: Element | null): number =>
                el && !(el as HTMLElement).hidden ? el.getBoundingClientRect().bottom : 0;
            (document.querySelector('.more-toggle') as HTMLElement).click();
            const panel = bottom(document.querySelector('.more-menu'));
            (document.querySelector('.nonworking-toggle') as HTMLElement).click();
            const list = bottom(document.querySelector('.nonworking-menu'));
            return Math.max(panel, list);
        });
    }
    const dom = frame
        ? await frame.evaluate(() => {
              const root = document.getElementById('nl-preview-root');
              // The diagram's own svg: the shell's hidden menu icons are svgs too.
              const svg = document.querySelector(
                  '#nl-preview-root .canvas > svg',
              ) as SVGSVGElement | null;
              const vb = svg?.viewBox?.baseVal;
              return {
                  docHeight: Math.round(document.documentElement.getBoundingClientRect().height),
                  rootChildren: root ? root.childElementCount : -1,
                  hasSvg: !!svg,
                  svgHeight: svg ? Math.round(svg.getBoundingClientRect().height) : 0,
                  rootHeight: root ? Math.round(root.getBoundingClientRect().height) : 0,
                  canvasTop: Math.round(
                      document.querySelector('#nl-preview-root .canvas')?.getBoundingClientRect()
                          .top ?? -1,
                  ),
                  strip: (() => {
                      const el = document.getElementById('nl-strip');
                      const box = el?.getBoundingClientRect();
                      const shown = !!el && !el.hidden && !!box && box.height > 0;
                      return {
                          shown,
                          height: shown && box ? Math.round(box.height) : 0,
                          top: shown && box ? Math.round(box.top) : 0,
                          items: shown
                              ? Array.from(el.querySelectorAll<HTMLElement>('[data-action]')).map(
                                    (a) => ({
                                        id: a.dataset.action ?? '',
                                        text: (a.textContent ?? '').trim(),
                                        slot:
                                            a.closest('.strip-slot')?.className.split(' ')[1] ?? '',
                                        href: a.getAttribute('href'),
                                    }),
                                )
                              : [],
                          overflows: !!el && el.scrollWidth > el.clientWidth,
                      };
                  })(),
                  svgTheme: svg?.getAttribute('data-theme') ?? null,
                  rootWidth: root ? Math.round(root.getBoundingClientRect().width) : 0,
                  viewBox:
                      vb && vb.width > 0 && vb.height > 0 ? { w: vb.width, h: vb.height } : null,
              };
          })
        : {
              docHeight: 0,
              rootChildren: -1,
              hasSvg: false,
              svgHeight: 0,
              rootHeight: 0,
              canvasTop: -1,
              strip: { shown: false, height: 0, top: 0, items: [], overflows: false },
              svgTheme: null,
              rootWidth: 0,
              viewBox: null,
          };
    const reportedHeights = (
        await page.evaluate(() => (window as unknown as { __sizes: { height?: number }[] }).__sizes)
    ).map((s) => s.height ?? 0);

    const host = await page.evaluate(() => ({
        displayModeRequests: window.__displayModeRequests,
        openedLinks: window.__openedLinks,
        toolCalls: window.__toolCalls,
        downloads: window.__downloads.map(({ contents }) =>
            (
                contents as {
                    resource?: { uri: string; mimeType: string; text?: string; blob?: string };
                }[]
            ).map((c) => ({
                uri: c.resource?.uri ?? '',
                mimeType: c.resource?.mimeType ?? '',
                body: (c.resource?.text !== undefined
                    ? 'text'
                    : c.resource?.blob !== undefined
                      ? 'blob'
                      : 'none') as 'text' | 'blob' | 'none',
                text: c.resource?.text,
                data: c.resource?.blob ?? c.resource?.text,
            })),
        ),
        appCapabilities: window.__appCapabilities as { availableDisplayModes?: string[] },
    }));
    await page.close();
    return { ...dom, ...host, active, reportedHeights, menuBottom, errors };
}

type Point = { x: number; y: number };

/**
 * Real touch input, through the browser's own hit testing and gesture
 * recognition: the fingers land one after another, move in straight lines
 * together, then lift.
 */
async function swipe(page: Page, fingers: { from: Point; to: Point }[]): Promise<void> {
    const cdp = await page.context().newCDPSession(page);
    const steps = 12;
    const at = (step: number) =>
        fingers.map(({ from, to }, id) => ({
            id,
            x: from.x + ((to.x - from.x) * step) / steps,
            y: from.y + ((to.y - from.y) * step) / steps,
        }));
    for (let down = 1; down <= fingers.length; down++) {
        await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchStart',
            touchPoints: at(0).slice(0, down),
        });
    }
    for (let step = 1; step <= steps; step++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(step) });
        await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    // Momentum and the scroll it drives outlive the finger.
    await page.waitForTimeout(500);
}

/** Two fingers spreading apart around `mid`, from `from` px to `to` px. */
function spread(mid: Point, from: number, to: number): { from: Point; to: Point }[] {
    return [-1, 1].map((side) => ({
        from: { x: mid.x + (side * from) / 2, y: mid.y },
        to: { x: mid.x + (side * to) / 2, y: mid.y },
    }));
}

/** What a gesture can move: the diagram (inside the view) and the page around it. */
async function gestureState(page: Page, frame: Frame) {
    const inside = await frame.evaluate(() => {
        const viewport = document.querySelector('.viewport') as HTMLElement;
        const hint = document.querySelector('.gesture-hint') as HTMLElement;
        return {
            gestures: document.getElementById('nl-preview-root')?.getAttribute('data-nl-gestures'),
            width: (document.querySelector('.canvas') as HTMLElement).getBoundingClientRect().width,
            left: viewport.scrollLeft,
            top: viewport.scrollTop,
            hint: hint && getComputedStyle(hint).display !== 'none' ? hint.textContent : '',
        };
    });
    const outside = await page.evaluate(() => ({
        pageScale: window.visualViewport?.scale ?? 0,
        pageTop: window.scrollY,
    }));
    return { ...inside, ...outside };
}

/** A point in the view's frame, as a fraction of its box, in page coordinates. */
async function pointInView(page: Page, fx: number, fy: number): Promise<Point> {
    const box = await page.locator('#f').boundingBox();
    if (!box) throw new Error('the view has no box');
    return { x: box.x + box.width * fx, y: box.y + box.height * fy };
}

describe('MCP Apps live preview in a Claude-like sandboxed iframe', () => {
    it('paints and sizes to the diagram (not the container) under strict CSP with a tall maxHeight', async () => {
        // Generous container: the regression is that the iframe must NOT fill it
        // and bury the diagram below the fold — it tracks the diagram height.
        const r = await renderWidget({
            csp: STRICT_CSP,
            containerDimensions: { maxHeight: 900, maxWidth: 760 },
        });
        expect(r.errors, r.errors.join('\n')).toEqual([]);
        expect(r.rootChildren).toBeGreaterThan(0);
        expect(r.hasSvg).toBe(true);
        expect(r.viewBox, 'diagram viewBox not found').not.toBeNull();

        // Every reported size-changed height is > 0 (the height-0 collapse guard).
        expect(r.reportedHeights.length).toBeGreaterThan(0);
        expect(Math.min(...r.reportedHeights)).toBeGreaterThan(0);

        // The iframe height tracks the diagram's fit-width height, not the 900px
        // container — so the diagram is NOT pushed below the fold.
        const want = expectedHeight(r.viewBox!, r.rootWidth, 900);
        expect(Math.abs(r.docHeight - want)).toBeLessThanOrEqual(2);
        expect(r.docHeight).toBeLessThan(900);

        // The diagram fills the iframe (no large empty band): the SVG occupies
        // essentially the whole content height.
        expect(r.svgHeight).toBeGreaterThan(r.docHeight * 0.9);
    }, 60_000);

    it('caps at the default max and still sizes to content when the host advertises no dimensions', async () => {
        const r = await renderWidget({ csp: null, containerDimensions: null });
        expect(r.errors, r.errors.join('\n')).toEqual([]);
        expect(r.rootChildren).toBeGreaterThan(0);
        expect(r.hasSvg).toBe(true);
        expect(r.viewBox, 'diagram viewBox not found').not.toBeNull();
        expect(Math.min(...r.reportedHeights)).toBeGreaterThan(0);

        const want = expectedHeight(r.viewBox!, r.rootWidth, DEFAULT_MAX_HEIGHT_PX);
        expect(Math.abs(r.docHeight - want)).toBeLessThanOrEqual(2);
        expect(r.docHeight).toBeLessThanOrEqual(DEFAULT_MAX_HEIGHT_PX);
        expect(r.svgHeight).toBeGreaterThan(r.docHeight * 0.9);
    }, 60_000);

    it('auto theme follows host dark mode (svg data-theme=dark)', async () => {
        const autoLean = JSON.stringify({
            kind: 'nowline.preview',
            source: SOURCE,
            now: '2026-07-05',
            locale: 'en-US',
        });
        const autoArgs = { source: SOURCE, now: '2026-07-05' };
        const r = await renderWidget({
            csp: null,
            containerDimensions: null,
            args: autoArgs,
            leanPayload: autoLean,
            hostTheme: 'dark',
        });
        expect(r.errors, r.errors.join('\n')).toEqual([]);
        expect(r.hasSvg).toBe(true);
        expect(r.svgTheme).toBe('dark');
    }, 60_000);

    it('sizes a short roadmap to its aspect, and an open More menu scrolls inside the frame', async () => {
        const oneItem = [
            'nowline v1',
            '',
            'roadmap r "Short" start:2026-07-01 scale:2w',
            '',
            'swimlane web "Web"',
            '  item a "Design" duration:3w',
        ].join('\n');
        let toolbar = { top: 0, bottom: 0 };
        let menu = { bottom: 0, overflowY: '', scrolls: false };
        const r = await renderWidget({
            csp: null,
            containerDimensions: { maxHeight: 900, maxWidth: 900 },
            args: { source: oneItem, now: '2026-07-05' },
            leanPayload: JSON.stringify({
                kind: 'nowline.preview',
                source: oneItem,
                now: '2026-07-05',
                locale: 'en-US',
            }),
            frameWidth: 360,
            interact: async ({ frame }) => {
                toolbar = await frame.evaluate(() => {
                    const b = (
                        document.querySelector('.toolbar') as HTMLElement
                    ).getBoundingClientRect();
                    return { top: b.top, bottom: b.bottom };
                });
                menu = await frame.evaluate(() => {
                    (document.querySelector('.more-toggle') as HTMLElement).click();
                    const panel = document.querySelector('.more-menu') as HTMLElement;
                    return {
                        bottom: panel.getBoundingClientRect().bottom,
                        overflowY: getComputedStyle(panel).overflowY,
                        scrolls: panel.scrollHeight > panel.clientHeight,
                    };
                });
            },
        });
        expect(r.errors, r.errors.join('\n')).toEqual([]);
        expect(r.viewBox, 'diagram viewBox not found').not.toBeNull();
        // One lane in a 360 px frame: the frame is the diagram's aspect, not a floor for the menus.
        const fit = Math.ceil(r.viewBox!.h * (r.rootWidth / r.viewBox!.w));
        expect(fit).toBeLessThan(240);
        expect(r.docHeight).toBe(Math.max(fit, MIN_HEIGHT_PX));
        // The diagram sits at the top; the rest of the frame is plain background.
        expect(r.canvasTop).toBe(0);
        // The floor holds the toolbar with its margins: measured here, so a taller one fails.
        expect(toolbar.bottom + toolbar.top).toBeLessThanOrEqual(MIN_HEIGHT_PX);
        // The open menu does not grow the frame: it is clamped to it and scrolls inside.
        expect(menu.bottom).toBeGreaterThan(0);
        expect(menu.bottom).toBeLessThanOrEqual(r.docHeight);
        expect(menu.overflowY).toBe('auto');
        expect(menu.scrolls).toBe(true);
    }, 60_000);

    it('scrolls the More menu in a flat roadmap whose frame leaves little room under the toolbar', async () => {
        // A long axis in one lane draws wide and flat: the frame is its aspect (no menu floor).
        // 34 weeks keeps the frame above the ~72 px where the menu has no room at all; the
        // attribution mark no longer adds a band under the lane, so 40 weeks fell below it.
        const flat = [
            'nowline v1',
            '',
            'roadmap r "Flat" start:2026-01-05 scale:1w',
            '',
            'swimlane web "Web"',
            '  item a "Design" duration:34w',
        ].join('\n');
        let menu = { bottom: 0, overflowY: '', scrolls: false };
        const r = await renderWidget({
            csp: null,
            containerDimensions: { maxHeight: 900, maxWidth: 900 },
            args: { source: flat, now: '2026-07-05' },
            leanPayload: JSON.stringify({
                kind: 'nowline.preview',
                source: flat,
                now: '2026-07-05',
                locale: 'en-US',
            }),
            frameWidth: 760,
            interact: async ({ frame }) => {
                menu = await frame.evaluate(() => {
                    (document.querySelector('.more-toggle') as HTMLElement).click();
                    const panel = document.querySelector('.more-menu') as HTMLElement;
                    return {
                        bottom: panel.getBoundingClientRect().bottom,
                        overflowY: getComputedStyle(panel).overflowY,
                        scrolls: panel.scrollHeight > panel.clientHeight,
                    };
                });
            },
        });
        expect(r.errors, r.errors.join('\n')).toEqual([]);
        // Flat enough that under 80 px is left under the toolbar for the menu (below about 72 px of frame there is none, and Expand is the way).
        expect(r.docHeight).toBeLessThan(35 + 80 + 8);
        expect(menu.bottom).toBeLessThanOrEqual(r.docHeight);
        expect(menu.overflowY).toBe('auto');
        expect(menu.scrolls).toBe(true);
    }, 60_000);

    it('fills the host height in fullscreen, not the diagram height', async () => {
        const r = await renderWidget({
            csp: null,
            displayMode: 'fullscreen',
            containerDimensions: { height: 700, maxWidth: 900 },
        });
        expect(r.errors, r.errors.join('\n')).toEqual([]);
        expect(r.hasSvg).toBe(true);
        expect(r.docHeight).toBe(700);
        expect(r.reportedHeights.at(-1)).toBe(700);
    }, 60_000);

    it('re-measures a fullscreen frame whose height changes alone, when the host gives no dimensions', async () => {
        // The root's height is pinned to what the view last reported, so only a window resize
        // says the frame it fills got taller or shorter. The shell's own re-fit on a resize also
        // mutates the canvas today and so re-measures; the view's `resize` listener keeps this
        // from resting on that side effect (this case cannot tell the two apart).
        const r = await renderWidget({
            csp: null,
            displayMode: 'fullscreen',
            containerDimensions: null,
            interact: async ({ page }) => {
                await page.evaluate(() => {
                    (document.getElementById('f') as HTMLIFrameElement).style.height = '520px';
                });
                await page.waitForTimeout(500);
            },
        });
        expect(r.errors, r.errors.join('\n')).toEqual([]);
        expect(r.docHeight).toBe(520);
        expect(r.reportedHeights.at(-1)).toBe(520);
    }, 60_000);

    it('sizes a source with errors at the pre-paint height, not from a hidden menu icon', async () => {
        // No diagram paints, so the only svgs in the frame are the shell's hidden icons (16 px
        // square): measuring one would make the frame a full-width square, up to the cap.
        const invalid = SOURCE.replace('duration:3w', 'duration:nope');
        const r = await renderWidget({
            csp: null,
            containerDimensions: { maxHeight: 900, maxWidth: 900 },
            resultMeta: RESULT_META,
            args: { source: invalid, now: '2026-07-05' },
            leanPayload: JSON.stringify({
                kind: 'nowline.preview',
                source: invalid,
                now: '2026-07-05',
                locale: 'en-US',
            }),
        });
        expect(r.errors, r.errors.join('\n')).toEqual([]);
        expect(r.hasSvg).toBe(false);
        expect(r.strip.shown).toBe(true);
        expect(r.docHeight).toBe(PREPAINT_HEIGHT_PX + r.strip.height);
    }, 60_000);

    it('fills a fixed container height (a side pane) while inline', async () => {
        const r = await renderWidget({
            csp: null,
            containerDimensions: { height: 520, maxWidth: 900 },
        });
        expect(r.errors, r.errors.join('\n')).toEqual([]);
        expect(r.docHeight).toBe(520);
    }, 60_000);

    it('re-runs on a host context change: inline, then fullscreen, then back', async () => {
        const toFullscreen = await renderWidget({
            csp: null,
            containerDimensions: { maxHeight: 900, maxWidth: 900 },
            afterPaint: { displayMode: 'fullscreen', containerDimensions: { height: 760 } },
        });
        expect(toFullscreen.errors, toFullscreen.errors.join('\n')).toEqual([]);
        expect(toFullscreen.reportedHeights[0]).toBeLessThan(760);
        expect(toFullscreen.docHeight).toBe(760);

        const back = await renderWidget({
            csp: null,
            displayMode: 'fullscreen',
            containerDimensions: { height: 760, maxWidth: 900 },
            afterPaint: { displayMode: 'inline', containerDimensions: { maxHeight: 900 } },
        });
        expect(back.errors, back.errors.join('\n')).toEqual([]);
        expect(back.docHeight).toBeLessThan(760);
        expect(back.docHeight).toBeGreaterThanOrEqual(MIN_HEIGHT_PX);
    }, 90_000);

    describe('touch', () => {
        const phone = (extra: Partial<RenderWidgetOptions>) =>
            renderWidget({
                csp: STRICT_CSP,
                containerDimensions: { maxHeight: 900, maxWidth: 400 },
                frameWidth: 400,
                touch: true,
                ...extra,
            });
        type State = Awaited<ReturnType<typeof gestureState>>;

        it('inline, one finger scrolls the page and two zoom and pan the diagram', async () => {
            const seen: Record<string, State> = {};
            const r = await phone({
                interact: async ({ page, frame }) => {
                    seen.start = await gestureState(page, frame);
                    const mid = await pointInView(page, 0.5, 0.5);
                    await swipe(page, spread(mid, 60, 180));
                    seen.pinched = await gestureState(page, frame);
                    // Up and left: upwards the page could scroll, so the browser must not.
                    await swipe(
                        page,
                        spread(mid, 100, 100).map(({ from }) => ({
                            from,
                            to: { x: from.x - 60, y: from.y - 40 },
                        })),
                    );
                    seen.panned = await gestureState(page, frame);
                    // Upwards, as a reader scrolling the chat: the diagram could take it too.
                    await swipe(page, [{ from: mid, to: { x: mid.x - 40, y: mid.y - 120 } }]);
                    seen.dragged = await gestureState(page, frame);
                },
            });
            expect(r.errors, r.errors.join('\n')).toEqual([]);
            const { start, pinched, panned, dragged } = seen;
            expect(start.gestures).toBe('cooperative');
            expect(start.pageScale).toBe(1);
            // Three times the spread.
            expect(pinched.width).toBeGreaterThan(start.width * 2.5);
            expect(pinched.pageScale).toBe(1);
            expect(pinched.pageTop).toBe(start.pageTop);
            expect(pinched.hint).toBe('');
            expect(panned.left - pinched.left).toBeGreaterThan(30);
            expect(panned.top).toBeGreaterThan(pinched.top);
            expect(panned.width).toBeCloseTo(pinched.width, 0);
            expect(panned.pageScale).toBe(1);
            expect(panned.pageTop).toBe(start.pageTop);
            expect(dragged.pageTop).toBeGreaterThan(panned.pageTop + 50);
            expect(dragged.left).toBe(panned.left);
            expect(dragged.top).toBe(panned.top);
            expect(dragged.hint).toBe('Use two fingers to move the diagram');
        }, 60_000);

        it('fullscreen, one finger pans the diagram and the minimap drags it', async () => {
            const seen: Record<string, State> = {};
            const r = await phone({
                interact: async ({ page, frame }) => {
                    await page.evaluate(() =>
                        window.__setNowlineHostContext({
                            displayMode: 'fullscreen',
                            containerDimensions: { height: 300, maxWidth: 400 },
                        }),
                    );
                    await page.waitForTimeout(800);
                    seen.start = await gestureState(page, frame);
                    const mid = await pointInView(page, 0.5, 0.5);
                    await swipe(page, spread(mid, 40, 240));
                    seen.pinched = await gestureState(page, frame);
                    await swipe(page, [{ from: mid, to: { x: mid.x - 80, y: mid.y } }]);
                    seen.dragged = await gestureState(page, frame);
                    // Long enough for the minimap to fade: a finger still gets it.
                    await page.waitForTimeout(2500);
                    const map = await frame.locator('.minimap-canvas').boundingBox();
                    if (!map) throw new Error('no minimap');
                    const y = map.y + map.height / 2;
                    await swipe(page, [
                        { from: { x: map.x + 8, y }, to: { x: map.x + map.width - 8, y } },
                    ]);
                    seen.mapped = await gestureState(page, frame);
                },
            });
            expect(r.errors, r.errors.join('\n')).toEqual([]);
            const { start, pinched, dragged, mapped } = seen;
            expect(start.gestures).toBe('full');
            expect(pinched.width).toBeGreaterThan(start.width * 2);
            expect(pinched.pageScale).toBe(1);
            expect(dragged.left - pinched.left).toBeGreaterThan(30);
            expect(dragged.hint).toBe('');
            expect(dragged.pageTop).toBe(start.pageTop);
            expect(mapped.left).toBeGreaterThan(dragged.left + 100);
            expect(mapped.pageTop).toBe(start.pageTop);
            expect(mapped.pageScale).toBe(1);
        }, 60_000);
    });

    describe('the strip under the diagram', () => {
        const withStrip = (extra: Partial<RenderWidgetOptions> = {}) =>
            renderWidget({
                csp: STRICT_CSP,
                containerDimensions: { maxHeight: 900, maxWidth: 900 },
                resultMeta: RESULT_META,
                availableDisplayModes: ['inline', 'fullscreen'],
                ...extra,
            });

        it('renders one row under the diagram: Download left, Expand centred, the Nowline link right', async () => {
            const r = await withStrip();
            expect(r.errors, r.errors.join('\n')).toEqual([]);
            expect(r.strip.shown).toBe(true);
            expect(r.strip.items.map((i) => [i.id, i.slot])).toEqual([
                ['download', 'start'],
                ['expand', 'center'],
                ['nowline', 'end'],
            ]);
            // The strip sits directly under the diagram and the frame is the
            // diagram plus the strip, with nothing else added.
            expect(r.strip.top).toBe(r.rootHeight);
            expect(r.docHeight).toBe(r.rootHeight + r.strip.height);
            const want = expectedHeight(r.viewBox!, r.rootWidth, 900 - r.strip.height);
            expect(Math.abs(r.rootHeight - want)).toBeLessThanOrEqual(2);
            expect(r.strip.height).toBeGreaterThan(0);
        }, 60_000);

        it('links to the share link for the current source, opened through the host', async () => {
            const expected = STRIP_ACTIONS.find((a) => a.id === 'nowline')?.href ?? '';
            expect(expected).toMatch(/^https:\/\/free\.nowline\.io\/open#text=/);
            const r = await withStrip({ press: 'nowline' });
            const link = r.strip.items.find((i) => i.id === 'nowline');
            expect(link?.href).toBe(expected);
            expect(link?.text).toContain('Nowline');
            expect(r.openedLinks).toEqual([expected]);
        }, 60_000);

        it('Expand asks the host for fullscreen when it offers it, and the view then fills it', async () => {
            const r = await withStrip({ press: 'expand' });
            expect(r.displayModeRequests).toEqual(['fullscreen']);
            expect(r.docHeight).toBe(700);
            expect(r.rootHeight).toBe(700 - r.strip.height);
            // In fullscreen the action has done its job: Download and the link are left.
            expect(r.strip.items.map((i) => i.id)).toEqual(['download', 'nowline']);
        }, 60_000);

        it('hides Expand when the host does not offer fullscreen, and when it says nothing', async () => {
            for (const modes of [['inline' as const], undefined]) {
                const r = await withStrip({ availableDisplayModes: modes });
                expect(r.strip.items.map((i) => i.id)).toEqual(['download', 'nowline']);
            }
        }, 60_000);

        it('declares the display modes it lays out for', async () => {
            const r = await withStrip();
            expect(r.appCapabilities?.availableDisplayModes).toEqual(['inline', 'fullscreen']);
        }, 60_000);

        it('fits at 360 px', async () => {
            const r = await withStrip({ frameWidth: 360 });
            expect(r.strip.shown).toBe(true);
            expect(r.strip.overflows).toBe(false);
            expect(r.strip.items).toHaveLength(3);
        }, 60_000);

        describe('Download', () => {
            // The file each format is saved under, and its MIME type.
            const FILES = [
                ['pdf', 'r.pdf', 'application/pdf'],
                ['png', 'r.png', 'image/png'],
                ['svg', 'r.svg', 'image/svg+xml'],
                [
                    'pptx',
                    'r.pptx',
                    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
                ],
                [
                    'xlsx',
                    'r.xlsx',
                    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                ],
                ['html', 'r.html', 'text/html'],
                ['mermaid', 'r.md', 'text/markdown'],
                ['msproj', 'r.xml', 'application/xml'],
                ['nowline', 'r.nowline', 'text/plain'],
            ] as const;

            /** Open the Download list and pick `format`, then wait for the host to be handed the file. */
            async function pick(ctx: { page: Page; frame: Frame }, format: string) {
                const before = await ctx.page.evaluate(() => window.__downloads.length);
                await ctx.frame.evaluate(() =>
                    (document.querySelector('[data-action="download"]') as HTMLElement).click(),
                );
                await ctx.frame.evaluate(
                    (f) => (document.querySelector(`[data-format="${f}"]`) as HTMLElement).click(),
                    format,
                );
                await ctx.page.waitForFunction((n) => window.__downloads.length > n, before, {
                    timeout: 30_000,
                });
            }

            it('opens a list of every format above its button, inside the frame', async () => {
                let list:
                    | { formats: string[]; labels: string[]; top: number; bottom: number }
                    | undefined;
                let buttonTop = 0;
                await withStrip({
                    downloadFile: true,
                    interact: async ({ frame }) => {
                        const probe = await frame.evaluate(() => {
                            const button = document.querySelector(
                                '[data-action="download"]',
                            ) as HTMLElement;
                            button.click();
                            const menu = document.querySelector('.strip-menu') as HTMLElement;
                            const box = menu.getBoundingClientRect();
                            const items = Array.from(
                                menu.querySelectorAll<HTMLElement>('[data-format]'),
                            );
                            return {
                                formats: items.map((i) => i.dataset.format ?? ''),
                                labels: items.map((i) => i.textContent ?? ''),
                                top: box.top,
                                bottom: box.bottom,
                                buttonTop: button.getBoundingClientRect().top,
                                expanded: button.getAttribute('aria-expanded'),
                            };
                        });
                        expect(probe.expanded).toBe('true');
                        list = probe;
                        buttonTop = probe.buttonTop;
                    },
                });
                expect(list?.formats).toEqual(FILES.map(([format]) => format));
                expect(list?.labels).toEqual([
                    'PDF',
                    'PNG',
                    'SVG',
                    'PowerPoint',
                    'Excel',
                    'HTML',
                    'Mermaid',
                    'MS Project',
                    '.nowline',
                ]);
                // Pops up above the button, and none of it is clipped by the frame.
                expect(list!.bottom).toBeLessThanOrEqual(buttonTop);
                expect(list!.top).toBeGreaterThanOrEqual(0);
            }, 60_000);

            it('shows Download as "⤓ Download" in the strip, and closes the list on Escape or an outside press', async () => {
                const states: boolean[] = [];
                const r = await withStrip({
                    downloadFile: true,
                    interact: async ({ page, frame }) => {
                        const open = () =>
                            frame.evaluate(
                                () =>
                                    !(document.querySelector('.strip-menu') as HTMLElement).hidden,
                            );
                        await frame.evaluate(() =>
                            (
                                document.querySelector('[data-action="download"]') as HTMLElement
                            ).click(),
                        );
                        states.push(await open());
                        await frame.evaluate(() =>
                            document
                                .querySelector('.strip-menu')
                                ?.dispatchEvent(
                                    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
                                ),
                        );
                        states.push(await open());
                        await frame.evaluate(() =>
                            (
                                document.querySelector('[data-action="download"]') as HTMLElement
                            ).click(),
                        );
                        states.push(await open());
                        await frame.evaluate(() =>
                            document
                                .getElementById('nl-preview-root')
                                ?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })),
                        );
                        states.push(await open());
                        void page;
                    },
                });
                expect(r.strip.items.find((i) => i.id === 'download')?.text).toBe(
                    '\u2913 Download',
                );
                expect(states).toEqual([true, false, true, false]);
            }, 60_000);

            it.each(FILES)(
                'hands %s to the host as %s with its MIME type, where the host saves files',
                async (format, fileName, mimeType) => {
                    const r = await withStrip({
                        downloadFile: true,
                        interact: (ctx) => pick(ctx, format),
                    });
                    expect(r.errors, r.errors.join('\n')).toEqual([]);
                    expect(r.downloads).toHaveLength(1);
                    const [file, ...more] = r.downloads[0] ?? [];
                    expect(more).toEqual([]);
                    expect(file?.uri).toBe(`file:///${fileName}`);
                    expect(file?.mimeType).toBe(mimeType);
                    if (format === 'nowline') {
                        // The source itself, with no call to the server.
                        expect(file?.text).toBe(SOURCE);
                        expect(r.toolCalls).toEqual([]);
                    } else {
                        expect(file?.body).toBe(
                            ['svg', 'html', 'mermaid', 'msproj'].includes(format) ? 'text' : 'blob',
                        );
                        // What the preview shows rides along: its theme and now-line, and the
                        // window (none here, `-`) for a format that draws a date axis.
                        const windowed = ['svg', 'png', 'pdf', 'pptx', 'html'].includes(format);
                        expect(r.toolCalls).toEqual([
                            {
                                name: 'export_roadmap_file',
                                arguments: {
                                    source: SOURCE,
                                    format,
                                    theme: 'light',
                                    now: '2026-07-05',
                                    ...(windowed ? { from: '-', until: '-' } : {}),
                                },
                            },
                        ]);
                    }
                    // Nothing opened: the save went to the host's own dialog.
                    expect(r.openedLinks).toEqual([]);
                },
                90_000,
            );

            it('says so when the host did not save the file', async () => {
                let note = '';
                const r = await withStrip({
                    downloadFile: true,
                    refuseDownload: true,
                    interact: async (ctx) => {
                        await pick(ctx, 'svg');
                        await ctx.page.waitForTimeout(300);
                        note = await ctx.frame.evaluate(
                            () => document.querySelector('.strip-status')?.textContent ?? '',
                        );
                    },
                });
                expect(r.downloads).toHaveLength(1);
                expect(note).toBe("The download didn't finish.");
            }, 90_000);

            it('carries the theme and the date window the reader chose, and the file matches', async () => {
                // From is the baseline; the reader switches the theme and sets Until in the toolbar.
                const lean = JSON.stringify({
                    kind: 'nowline.preview',
                    source: SOURCE,
                    theme: 'light',
                    now: '2026-07-05',
                    from: '2026-07-06',
                    locale: 'en-US',
                });
                const r = await withStrip({
                    downloadFile: true,
                    leanPayload: lean,
                    interact: async (ctx) => {
                        await ctx.frame.evaluate(() => {
                            const click = (sel: string) =>
                                (document.querySelector(sel) as HTMLElement).click();
                            click('.more-toggle');
                            click('.theme-toggle');
                            click('.theme-opt[data-value="dark"]');
                            click('.until-toggle');
                            const day = Array.from(
                                document.querySelectorAll<HTMLElement>('.cal-day'),
                            ).find((b) => b.textContent === '31');
                            day?.click();
                        });
                        await ctx.page.waitForTimeout(1500);
                        await pick(ctx, 'pdf');
                    },
                });
                const call = r.toolCalls[0];
                expect(call?.arguments).toEqual({
                    source: SOURCE,
                    format: 'pdf',
                    theme: 'dark',
                    now: '2026-07-05',
                    from: '2026-07-06',
                    until: '2026-07-31',
                });
                // The file the host got is export_roadmap's for those options.
                const direct = (await mcpClient.callTool({
                    name: 'export_roadmap',
                    arguments: { ...call?.arguments, delivery: 'inline' },
                })) as { content: { resource?: { blob?: string } }[] };
                expect(r.downloads[0]?.[0]?.data).toBe(direct.content[0]?.resource?.blob);
                expect(r.downloads[0]?.[0]?.data?.length ?? 0).toBeGreaterThan(100);
            }, 120_000);

            it('says why when the roadmap cannot be exported, and sends the host nothing', async () => {
                const broken = SOURCE.replace('after:a', 'after:nope');
                let note = '';
                const r = await withStrip({
                    downloadFile: true,
                    args: { source: broken, now: '2026-07-05' },
                    leanPayload: JSON.stringify({
                        kind: 'nowline.preview',
                        source: broken,
                        now: '2026-07-05',
                        locale: 'en-US',
                    }),
                    interact: async (ctx) => {
                        await ctx.frame.evaluate(() =>
                            (
                                document.querySelector('[data-action="download"]') as HTMLElement
                            ).click(),
                        );
                        await ctx.frame.evaluate(() =>
                            (document.querySelector('[data-format="svg"]') as HTMLElement).click(),
                        );
                        await ctx.page.waitForFunction(() => window.__toolCalls.length > 0, null, {
                            timeout: 30_000,
                        });
                        await ctx.page.waitForTimeout(500);
                        note = await ctx.frame.evaluate(
                            () => document.querySelector('.strip-status')?.textContent ?? '',
                        );
                    },
                });
                expect(r.toolCalls).toHaveLength(1);
                expect(r.downloads).toEqual([]);
                // The tool's message, not the JSON envelope it travels in.
                expect(note).toBe(
                    `Couldn't export: after: reference "nope" does not resolve to any declared entity in this file.`,
                );
            }, 90_000);

            it('opens the share link instead where the host does not save files', async () => {
                const expected = STRIP_ACTIONS.find((a) => a.id === 'nowline')?.href ?? '';
                const r = await withStrip({ press: 'download' });
                const download = r.strip.items.find((i) => i.id === 'download');
                expect(download?.href).toBe(expected);
                expect(download?.text).toBe('\u2913 Download');
                expect(r.openedLinks).toEqual([expected]);
                expect(r.downloads).toEqual([]);
                expect(r.toolCalls).toEqual([]);
            }, 60_000);
        });

        it('draws no strip when the result lists no actions', async () => {
            const r = await renderWidget({
                csp: null,
                containerDimensions: { maxHeight: 900, maxWidth: 900 },
            });
            expect(r.strip.shown).toBe(false);
            expect(r.docHeight).toBe(r.rootHeight);
        }, 60_000);
    });

    describe('keyboard focus after a pointer press', () => {
        /** A real mouse click on the widget's element (the toolbar auto-reveals on hover). */
        async function click({ page, frame }: { page: Page; frame: Frame }, selector: string) {
            const frameBox = await (await page.$('#f'))!.boundingBox();
            const target = await frame.evaluate((sel) => {
                const r = document.querySelector(sel)?.getBoundingClientRect();
                return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
            }, selector);
            expect(target, `${selector} not found`).not.toBeNull();
            await page.mouse.move(frameBox!.x + target!.x, frameBox!.y + target!.y);
            await page.mouse.down();
            await page.mouse.up();
        }

        // A function: RESULT_META is built in beforeAll, after this block runs.
        const common = () => ({
            csp: null,
            containerDimensions: { maxHeight: 900, maxWidth: 900 },
            resultMeta: RESULT_META,
            availableDisplayModes: ['inline' as const, 'fullscreen' as const],
        });

        it('leaves nothing focused after a press on a toolbar button', async () => {
            const r = await renderWidget({
                ...common(),
                interact: async (ctx) => {
                    await click(ctx, '.more-toggle');
                },
            });
            expect(r.errors, r.errors.join('\n')).toEqual([]);
            expect(r.active.tag).toBe('BODY');
            // The blur alone leaves BODY active in a frame that still holds the keyboard
            // ("Typing goes to <server>"); handing focus to the host is what lets go of it.
            expect(r.active.frameFocused).toBe(false);
        }, 60_000);

        it('keeps the More menu open after a press on its toggle', async () => {
            const r = await renderWidget({
                ...common(),
                interact: async (ctx) => {
                    await click(ctx, '.more-toggle');
                    const open = await ctx.frame.evaluate(
                        () => !(document.querySelector('.more-menu') as HTMLElement).hidden,
                    );
                    expect(open).toBe(true);
                },
            });
            expect(r.active.tag).toBe('BODY');
        }, 60_000);

        it('leaves the frame focused after a press on the diagram, so its shortcuts keep working', async () => {
            let before = '';
            let after = '';
            let focused = '';
            await renderWidget({
                ...common(),
                interact: async (ctx) => {
                    const zoom = () =>
                        ctx.frame.evaluate(
                            () => document.querySelector('.zoom-reset')?.textContent ?? '',
                        );
                    await click(ctx, '#nl-preview-root svg');
                    // Past the release, which runs on a timeout after the press.
                    await ctx.frame.evaluate(() => new Promise((done) => setTimeout(done, 50)));
                    // Zoom away from 100%, so `2` has something to change.
                    await ctx.frame.evaluate(() =>
                        (document.querySelector('.zoom-in') as HTMLElement).click(),
                    );
                    before = await zoom();
                    await ctx.page.keyboard.press('2');
                    after = await zoom();
                    focused = await ctx.frame.evaluate(
                        () => document.activeElement?.className ?? '',
                    );
                },
            });
            expect(focused).toBe('viewport');
            expect(before).not.toBe('100%');
            expect(after).toBe('100%');
        }, 60_000);

        it('leaves nothing focused after a press on a strip action', async () => {
            const r = await renderWidget({
                ...common(),
                interact: async (ctx) => {
                    await click(ctx, '[data-action="nowline"]');
                },
            });
            expect(r.openedLinks).toHaveLength(1);
            expect(r.active.tag).toBe('BODY');
            expect(r.active.frameFocused).toBe(false);
        }, 60_000);

        it('keeps focus in a text field the user is typing in', async () => {
            const r = await renderWidget({
                ...common(),
                interact: async (ctx) => {
                    // The shell has no text field today; any a later change adds must keep focus.
                    await ctx.frame.evaluate(() => {
                        const input = document.createElement('input');
                        input.type = 'text';
                        input.setAttribute('data-probe', 'field');
                        input.style.cssText = 'position:fixed;left:40px;top:80px;z-index:99';
                        document.body.appendChild(input);
                    });
                    await click(ctx, '[data-probe="field"]');
                },
            });
            expect(r.active).toMatchObject({ tag: 'INPUT', probe: 'field' });
        }, 60_000);

        it('leaves a keyboard-focused control alone', async () => {
            const r = await renderWidget({
                ...common(),
                interact: async ({ frame }) => {
                    await frame.evaluate(() =>
                        (document.querySelector('[data-action="nowline"]') as HTMLElement).focus(),
                    );
                },
            });
            expect(r.active.tag).toBe('A');
        }, 60_000);
    });
});
