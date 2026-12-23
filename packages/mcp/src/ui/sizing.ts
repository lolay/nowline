// Height policy for the in-chat preview iframe. Pure (no DOM, no SDK) so the
// rules are unit-tested; `entry.ts` feeds it measurements and reports the result.

/**
 * Floor for the diagram's area inline, in px: what the zoom toolbar needs and
 * nothing for the menus. Measured in the shell: the toolbar is 27 px tall and
 * sits 8 px from the top, so with 8 px under it the area is 43 px; this rounds
 * up. No room is kept for an open menu: the shell clamps a menu that doesn't
 * fit to the frame and scrolls it, and a reader who wants the menus at full
 * size presses Expand (the frame never grows by itself). The e2e leg measures
 * the toolbar against this, so a taller toolbar fails there.
 */
export const MIN_HEIGHT_PX = 44;
/** Cap when the host advertises no `containerDimensions.maxHeight`. */
export const DEFAULT_MAX_HEIGHT_PX = 640;
/** Height before the first paint, so the host has something non-zero to size. */
export const PREPAINT_HEIGHT_PX = 360;

/** The slice of the host context sizing reads. */
export interface HostSizing {
    displayMode?: string;
    containerDimensions?: { height?: number; maxHeight?: number };
    /** The iframe's own viewport height: the fill height when the host gives none. */
    viewportHeight: number;
}

export interface SizingInput {
    host: HostSizing;
    /** The diagram's viewBox, or null before the first paint. */
    natural: { w: number; h: number } | null;
    /** The iframe's content width. */
    width: number;
    /**
     * Height of what sits under the diagram (the strip), 0 when there is none.
     * The floor and the aspect describe the diagram's area; the strip is added
     * to them, and counts against the host's limit.
     */
    chrome?: number;
}

/**
 * Whether the host hands the view a space to fill, not just a ceiling: the
 * fullscreen display mode, or a fixed `containerDimensions.height` (a side pane).
 */
export function fillHeight(host: HostSizing): number | null {
    const fixed = host.containerDimensions?.height;
    if (typeof fixed === 'number' && fixed > 0) return Math.round(fixed);
    if (host.displayMode === 'fullscreen') {
        const ceiling = host.containerDimensions?.maxHeight;
        const space = typeof ceiling === 'number' && ceiling > 0 ? ceiling : host.viewportHeight;
        return space > 0 ? Math.round(space) : null;
    }
    return null;
}

/**
 * What a finger on the diagram does. Inline, the view sits in a chat that
 * scrolls, so one finger is the chat's; fullscreen, the diagram has them all.
 */
export function gesturesFor(displayMode: string | undefined): 'full' | 'cooperative' {
    return displayMode === 'fullscreen' ? 'full' : 'cooperative';
}

/**
 * The height to report: fill the space a pane or fullscreen gives; otherwise
 * the diagram at the view's width (`width × h ÷ w`), never below the toolbar's
 * floor and never above the host's limit, plus the strip under it.
 */
export function desiredHeight({ host, natural, width, chrome = 0 }: SizingInput): number {
    const fill = fillHeight(host);
    if (fill !== null) return Math.max(fill, 1);

    const limit = host.containerDimensions?.maxHeight;
    // The diagram's area: never below the floor, whatever the host's limit.
    const cap = Math.max(
        (typeof limit === 'number' && limit > 0 ? Math.round(limit) : DEFAULT_MAX_HEIGHT_PX) -
            chrome,
        MIN_HEIGHT_PX,
    );
    if (!natural || width <= 0) {
        // Pre-paint, or a diagnostics-only state: a modest non-zero height.
        return Math.min(Math.max(PREPAINT_HEIGHT_PX, MIN_HEIGHT_PX), cap) + chrome;
    }
    const fit = Math.ceil(natural.h * (width / natural.w));
    return Math.min(Math.max(fit, MIN_HEIGHT_PX), cap) + chrome;
}
