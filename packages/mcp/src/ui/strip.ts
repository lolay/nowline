// The strip under the in-chat preview: one row, three slots, small muted text.
//
//   start   (Download)   center   (Expand)   end   (Nowline link)
//
// The strip draws the actions the tool result lists (`PreviewPayload.actions`)
// and owns nothing else: it assumes no caller and no tier, so a result for a
// signed-in caller can list one more action (a Save) and this module draws it
// unchanged. An action's slot says where it sits; its `kind` says what a press
// does (open a link, ask the host for a display mode, open the Download list).
// Kinds this view doesn't know never get this far (`parseStripActions` drops
// them).
//
// `entry.ts` owns mounting and sizing and feeds this module the host's state.

/// <reference lib="dom" />

import type { DownloadFormat, StripAction, StripSlot } from './payload.js';

/** Height of the strip row, in px: part of the iframe height `sizing.ts` reports. */
export const STRIP_HEIGHT_PX = 32;

/** How a download ended. */
export interface DownloadOutcome {
    done: boolean;
    /** Why the export didn't finish, when its own error said. */
    reason?: string;
}

/** What the strip needs from the host, so it never touches the SDK directly. */
export interface StripHost {
    /** Open a link through the host (the iframe's sandbox has no popups); false when it can't. */
    openLink(url: string): boolean;
    /** Ask the host to change the display mode. */
    requestDisplayMode(mode: 'inline' | 'fullscreen' | 'pip'): void;
    /** The modes the host offers, from its context (empty when it says nothing). */
    availableDisplayModes(): readonly string[];
    /** The mode the view is in now. */
    displayMode(): string | undefined;
    /** Whether the host takes files from the view (`downloadFile`, and tool calls to make them). */
    canDownload(): boolean;
    /**
     * Make `format` and hand it to the host to save. Resolves `done: true` when the
     * host took it; otherwise it didn't finish (refused, cancelled, failed), with
     * `reason` when the export itself said why. Never rejects.
     */
    download(format: DownloadFormat): Promise<DownloadOutcome>;
}

export interface StripHandle {
    /** Replace the actions drawn; an empty list hides the strip. */
    update(actions: StripAction[]): void;
    /** Re-read the host's state (display modes changed) and redraw. */
    refresh(): void;
    /** Match the chrome palette of the preview ('light' | 'dark'). */
    setMode(mode: 'light' | 'dark' | undefined): void;
    /** The row's height now: 0 while hidden. */
    height(): number;
}

/**
 * The actions the strip should draw for the host's current state, grouped by
 * slot. A display-mode action shows only while the host offers its mode and the
 * view isn't already in it, so "Expand" never shows on a host that can't
 * fullscreen, nor in fullscreen. A download action shows as itself while the
 * host takes downloads, as a link to its `href` where it doesn't, and not at all
 * where it doesn't and has no `href`.
 */
export function visibleBySlot(
    actions: readonly StripAction[],
    available: readonly string[],
    current: string | undefined,
    canDownload = true,
): Record<StripSlot, StripAction[]> {
    const out: Record<StripSlot, StripAction[]> = { start: [], center: [], end: [] };
    for (const action of actions) {
        if (
            action.kind === 'display-mode' &&
            (!available.includes(action.mode) || action.mode === current)
        ) {
            continue;
        }
        if (action.kind === 'download' && !canDownload && !action.href) continue;
        out[action.slot].push(action);
    }
    return out;
}

// The Nowline mark: the red now-line bar and diamond (branding/favicon.svg).
const MARK_SVG =
    '<svg class="strip-mark" viewBox="6 0 20 32" width="10" height="16" aria-hidden="true" focusable="false">' +
    '<rect x="14.5" y="1" width="3" height="30" rx="1.5" fill="#e53e3e"/>' +
    '<polygon points="16,7 25,16 16,25 7,16" fill="#e53e3e"/></svg>';

const STRIP_CSS = `
.nl-strip {
    box-sizing: border-box; height: ${STRIP_HEIGHT_PX}px; flex: none;
    display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 8px;
    padding: 0 10px; border-top: 1px solid var(--nl-strip-border);
    background: var(--nl-strip-bg); color: var(--nl-strip-fg);
    font: 12px/1 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    --nl-strip-bg: #ffffff; --nl-strip-fg: #717171; --nl-strip-border: rgba(0,0,0,0.13);
    --nl-strip-hover: rgba(0,0,0,0.06); --nl-strip-focus: #3794ff;
}
.nl-strip[data-nl-mode="dark"] {
    --nl-strip-bg: #1e1e1e; --nl-strip-fg: #9a9a9a; --nl-strip-border: rgba(255,255,255,0.11);
    --nl-strip-hover: rgba(255,255,255,0.08);
}
.nl-strip[hidden] { display: none; }
.nl-strip .strip-slot { display: flex; align-items: center; gap: 4px; min-width: 0; }
.nl-strip .strip-slot.start { justify-self: start; }
.nl-strip .strip-slot.center { justify-self: center; }
.nl-strip .strip-slot.end { justify-self: end; }
.nl-strip .strip-action {
    display: inline-flex; align-items: center; gap: 5px; margin: 0; padding: 4px 6px;
    border: 0; border-radius: 4px; background: none; color: inherit; font: inherit;
    text-decoration: none; cursor: pointer; white-space: nowrap;
}
.nl-strip .strip-action:hover { background: var(--nl-strip-hover); }
.nl-strip .strip-action:focus-visible { outline: 2px solid var(--nl-strip-focus); outline-offset: -2px; }
.nl-strip .strip-menu-wrap { position: relative; display: inline-flex; }
.nl-strip .strip-menu {
    position: absolute; left: 0; bottom: calc(100% + 6px); z-index: 1000; min-width: 150px;
    box-sizing: border-box; max-height: calc(100vh - ${STRIP_HEIGHT_PX + 12}px); overflow-y: auto;
    margin: 0; padding: 4px; border: 1px solid var(--nl-strip-border); border-radius: 6px;
    background: var(--nl-strip-bg); box-shadow: 0 4px 14px rgba(0,0,0,0.18);
}
.nl-strip .strip-menu[hidden] { display: none; }
.nl-strip .strip-menu-item {
    display: block; width: 100%; box-sizing: border-box; margin: 0; padding: 4px 8px;
    border: 0; border-radius: 4px; background: none; color: inherit; font: inherit;
    text-align: left; cursor: pointer; white-space: nowrap; line-height: 16px;
}
.nl-strip .strip-menu-item:hover { background: var(--nl-strip-hover); }
.nl-strip .strip-menu-item:focus-visible { outline: 2px solid var(--nl-strip-focus); outline-offset: -2px; }
.nl-strip .strip-status { padding: 0 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`;

function injectStyle(): void {
    if (document.getElementById('nl-strip-style')) return;
    const style = document.createElement('style');
    style.id = 'nl-strip-style';
    style.textContent = STRIP_CSS;
    document.head.appendChild(style);
}

function actionGlyph(action: StripAction): string {
    // A leading glyph says what a press does; the label stays the accessible name.
    if (action.kind === 'display-mode') return '\u2304 ';
    return action.kind === 'download' ? '\u2913 ' : '';
}

/** How long a "didn't finish" note stays beside Download. */
const STATUS_MS = 5000;

function buildLink(
    id: string,
    text: string,
    href: string,
    host: StripHost,
    mark: boolean,
): HTMLElement {
    const a = document.createElement('a');
    a.className = 'strip-action';
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.dataset.action = id;
    if (mark) a.innerHTML = MARK_SVG;
    const label = document.createElement('span');
    label.textContent = text;
    a.appendChild(label);
    // The sandbox has no popups: the host opens it. When the host can't, the
    // anchor's own default stands.
    a.addEventListener('click', (event) => {
        if (host.openLink(href)) event.preventDefault();
    });
    return a;
}

/**
 * The Download button and the format list that pops up above it. `onStatus`
 * shows a note beside it (a download that didn't finish).
 */
function buildDownload(
    action: Extract<StripAction, { kind: 'download' }>,
    host: StripHost,
    onStatus: (text: string) => void,
    closers: Array<() => void>,
    state: { busy: boolean },
): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'strip-menu-wrap';

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'strip-action';
    button.dataset.action = action.id;
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', 'false');
    button.textContent = `${actionGlyph(action)}${action.label}`;

    const menu = document.createElement('div');
    menu.className = 'strip-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', action.label);
    menu.hidden = true;

    const items: HTMLButtonElement[] = [];

    const close = (returnFocus = false): void => {
        if (menu.hidden) return;
        menu.hidden = true;
        button.setAttribute('aria-expanded', 'false');
        if (returnFocus) button.focus();
    };
    closers.push(close);

    const pick = async (format: DownloadFormat): Promise<void> => {
        // Back to the button, so a keyboard user keeps their place in the strip.
        close(true);
        // One request at a time: `state` outlives a redraw of the strip, so a host
        // context change while the host's dialog is open can't start a second.
        if (state.busy) return;
        state.busy = true;
        button.setAttribute('aria-busy', 'true');
        onStatus('');
        const outcome = await host.download(format);
        state.busy = false;
        button.removeAttribute('aria-busy');
        if (!outcome.done) onStatus(outcome.reason ?? "The download didn't finish.");
    };

    for (const format of action.formats) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'strip-menu-item';
        item.setAttribute('role', 'menuitem');
        item.dataset.format = format.id;
        item.textContent = format.label;
        item.addEventListener('click', () => void pick(format));
        items.push(item);
        menu.appendChild(item);
    }

    button.addEventListener('click', () => {
        if (!menu.hidden) {
            close();
            return;
        }
        // One list open at a time.
        for (const other of closers) if (other !== close) other();
        menu.hidden = false;
        button.setAttribute('aria-expanded', 'true');
    });
    // The keyboard: Down opens and moves through the list, Escape closes.
    button.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            close();
            return;
        }
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        event.preventDefault();
        if (menu.hidden) button.click();
        (event.key === 'ArrowDown' ? items[0] : items[items.length - 1])?.focus();
    });
    menu.addEventListener('keydown', (event) => {
        const at = items.indexOf(document.activeElement as HTMLButtonElement);
        if (event.key === 'Escape') {
            event.preventDefault();
            close(true);
        } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            items[(at + 1) % items.length]?.focus();
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            items[(at - 1 + items.length) % items.length]?.focus();
        } else if (event.key === 'Tab') {
            close();
        }
    });

    wrap.append(button, menu);
    return wrap;
}

function buildAction(
    action: StripAction,
    host: StripHost,
    onStatus: (text: string) => void,
    closers: Array<() => void>,
    state: { busy: boolean },
): HTMLElement {
    if (action.kind === 'link') {
        return buildLink(action.id, `${action.label} \u2197`, action.href, host, true);
    }
    if (action.kind === 'download') {
        // A host that takes no downloads: the same button opens the share link,
        // where the Free app exports.
        if (!host.canDownload() && action.href) {
            return buildLink(
                action.id,
                `${actionGlyph(action)}${action.label}`,
                action.href,
                host,
                false,
            );
        }
        return buildDownload(action, host, onStatus, closers, state);
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'strip-action';
    b.dataset.action = action.id;
    b.textContent = `${actionGlyph(action)}${action.label}`;
    b.addEventListener('click', () => host.requestDisplayMode(action.mode));
    return b;
}

/** Mount the strip into `el` (an empty block under the preview root). */
export function mountStrip(el: HTMLElement, host: StripHost): StripHandle {
    injectStyle();
    el.classList.add('nl-strip');
    el.hidden = true;
    let current: StripAction[] = [];
    // The open Download lists' closers, and the note beside Download.
    let closers: Array<() => void> = [];
    const downloadState = { busy: false };
    let statusTimer: ReturnType<typeof setTimeout> | undefined;
    const status = document.createElement('span');
    status.className = 'strip-status';
    status.setAttribute('role', 'status');
    const onStatus = (text: string): void => {
        clearTimeout(statusTimer);
        status.textContent = text;
        if (text) statusTimer = setTimeout(() => (status.textContent = ''), STATUS_MS);
    };
    // A press anywhere else in the view closes the list.
    document.addEventListener(
        'pointerdown',
        (event) => {
            const target = event.target as Element | null;
            if (target?.closest?.('.strip-menu-wrap')) return;
            for (const close of closers) close();
        },
        true,
    );

    const slots: Record<StripSlot, HTMLElement> = {
        start: document.createElement('div'),
        center: document.createElement('div'),
        end: document.createElement('div'),
    };
    for (const name of ['start', 'center', 'end'] as const) {
        slots[name].className = `strip-slot ${name}`;
        el.appendChild(slots[name]);
    }

    function draw(): void {
        const bySlot = visibleBySlot(
            current,
            host.availableDisplayModes(),
            host.displayMode(),
            host.canDownload(),
        );
        closers = [];
        let any = false;
        for (const name of ['start', 'center', 'end'] as const) {
            slots[name].replaceChildren(
                ...bySlot[name].map((a) => buildAction(a, host, onStatus, closers, downloadState)),
            );
            any = any || bySlot[name].length > 0;
        }
        // The note sits beside Download, at the start.
        if (bySlot.start.length > 0) slots.start.appendChild(status);
        el.hidden = !any;
    }

    return {
        update(actions) {
            current = actions;
            draw();
        },
        refresh: draw,
        setMode(mode) {
            if (mode) el.setAttribute('data-nl-mode', mode);
            else el.removeAttribute('data-nl-mode');
        },
        height: () => (el.hidden ? 0 : STRIP_HEIGHT_PX),
    };
}
