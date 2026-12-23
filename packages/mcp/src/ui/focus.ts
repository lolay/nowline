// Release keyboard focus after a pointer press in the in-chat preview.
//
// Claude shows "Typing goes to <server>, not Claude" once a view inside its
// iframe has focus. Pressing a toolbar button or a strip action focuses that
// button, and the iframe as a whole takes focus from the host's composer, so
// the next keystroke goes to the widget. When a pointer interaction ends, give
// focus back: blur the active element, unless it is somewhere to type; and when
// the press was on a control (a toolbar button, a menu row, a strip action),
// hand the frame's focus to the host window too (`Window.focus()` is one of the
// few calls an opaque-origin iframe may make on its parent). A press on the
// canvas (a pan, a click) leaves the frame's focus alone and the viewport
// focused, so the diagram's keyboard shortcuts work after it. A keyboard user
// who Tabs to a control is not affected: only a pointer press releases focus.

/// <reference lib="dom" />

/** Whether `el` is a place to type, which keeps focus. */
export function isTextEntry(el: Element | null): boolean {
    if (!el) return false;
    const tag = (el.tagName ?? '').toUpperCase();
    if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (tag === 'INPUT') {
        const type = ((el as HTMLInputElement).type ?? 'text').toLowerCase();
        // A checkbox or a button-type input takes no typing.
        return !['button', 'checkbox', 'radio', 'submit', 'reset', 'image', 'range'].includes(type);
    }
    return (el as HTMLElement).isContentEditable === true;
}

/**
 * After each pointer press-and-release, once the click's own handlers have run,
 * blur the active element unless it is a text entry, and give the frame's focus
 * to the host. Returns a function that removes the listener.
 */
export function releaseFocusAfterPointer(doc: Document, win: Window): () => void {
    const onPointerUp = (event: Event): void => {
        const onControl = Boolean(
            (event.target as Element | null)?.closest?.('button, a, select, [role="button"]'),
        );
        // After the click handlers: a control that opens a field and focuses it
        // keeps that field.
        setTimeout(() => {
            const active = doc.activeElement;
            if (isTextEntry(active)) return;
            // The preview's keys act only while its viewport is focused, so a
            // press off the controls leaves it that way.
            if (!onControl && active?.matches?.('.nl-preview-root .viewport')) return;
            if (active && active !== doc.body) (active as HTMLElement).blur?.();
            if (!onControl) return;
            try {
                win.parent?.focus();
            } catch {
                /* a host that forbids it keeps the frame's focus */
            }
        }, 0);
    };
    doc.addEventListener('pointerup', onPointerUp, true);
    return () => doc.removeEventListener('pointerup', onPointerUp, true);
}
