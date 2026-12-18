// The strip under the in-chat preview: one row, three slots, small muted text.
//
//   start   (Download, in a later change)   center   (Expand)   end   (Nowline link)
//
// The strip draws the actions the tool result lists (`PreviewPayload.actions`)
// and owns nothing else: it assumes no caller and no tier, so a result for a
// signed-in caller can list one more action (a Save) and this module draws it
// unchanged. An action's slot says where it sits; its `kind` says what a press
// does (open a link, ask the host for a display mode). Kinds this view doesn't
// know never get this far (`parseStripActions` drops them).
//
// `entry.ts` owns mounting and sizing and feeds this module the host's state.

/// <reference lib="dom" />

import type { StripAction, StripSlot } from './payload.js';

/** Height of the strip row, in px: part of the iframe height `sizing.ts` reports. */
export const STRIP_HEIGHT_PX = 32;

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
 * fullscreen, nor in fullscreen.
 */
export function visibleBySlot(
    actions: readonly StripAction[],
    available: readonly string[],
    current: string | undefined,
): Record<StripSlot, StripAction[]> {
    const out: Record<StripSlot, StripAction[]> = { start: [], center: [], end: [] };
    for (const action of actions) {
        if (
            action.kind === 'display-mode' &&
            (!available.includes(action.mode) || action.mode === current)
        ) {
            continue;
        }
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
    return action.kind === 'display-mode' ? '\u2304 ' : '';
}

function buildAction(action: StripAction, host: StripHost): HTMLElement {
    if (action.kind === 'link') {
        const a = document.createElement('a');
        a.className = 'strip-action';
        a.href = action.href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.dataset.action = action.id;
        a.innerHTML = MARK_SVG;
        const label = document.createElement('span');
        label.textContent = `${action.label} \u2197`;
        a.appendChild(label);
        // The sandbox has no popups: the host opens it. When the host can't, the
        // anchor's own default stands.
        a.addEventListener('click', (event) => {
            if (host.openLink(action.href)) event.preventDefault();
        });
        return a;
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
        const bySlot = visibleBySlot(current, host.availableDisplayModes(), host.displayMode());
        let any = false;
        for (const name of ['start', 'center', 'end'] as const) {
            slots[name].replaceChildren(...bySlot[name].map((a) => buildAction(a, host)));
            any = any || bySlot[name].length > 0;
        }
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
