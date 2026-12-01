// The drawn form of a `link:` on an entity other than an item (the roadmap
// line, a swimlane, a footnote): the item's tile colour family and href.
// `parseLinkIcon` drops a disallowed scheme, so no caller can draw one.

import { parseLinkIcon } from './nodes/item-measure.js';
import type { LinkTarget } from './types.js';

/** Item tile, plus the gap (px) between a title and the tile that follows it. */
export const TITLE_LINK_TILE_GAP_PX = 6;

/** The link `raw` draws as; undefined without one or for a disallowed scheme. */
export function resolveLinkTarget(raw: string | undefined): LinkTarget | undefined {
    const { icon, href } = parseLinkIcon(raw);
    if (icon === 'none' || href === undefined) return undefined;
    return { icon, href };
}

/** Most re-wraps `wrapBeforeTile` tries before it settles. */
const MAX_TILE_REWRAPS = 20;

/**
 * Lines of a linked title, wrapped so the tile after the last line stays
 * inside `width`. `wrap(budget)` wraps the title to a budget with the
 * caller's usual estimate; `lastLineWidth` is the estimate the tile is
 * placed by, which can run wider (capitals, a `mono` font). When the last
 * line plus `tileSpan` would pass `width`, the budget shrinks by the
 * overshoot and the title wraps again. A single word wider than the room
 * stays whole, as `wrapText` never splits one, so the tile may still pass
 * the edge then.
 */
export function wrapBeforeTile(
    width: number,
    tileSpan: number,
    wrap: (budget: number) => string[],
    lastLineWidth: (line: string) => number,
): string[] {
    let budget = width - tileSpan;
    let lines = wrap(budget);
    for (let i = 0; i < MAX_TILE_REWRAPS && budget > 0; i++) {
        const last = lines[lines.length - 1] ?? '';
        const overshoot = lastLineWidth(last) + tileSpan - width;
        if (overshoot <= 0) break;
        budget -= Math.max(overshoot, 1);
        lines = wrap(budget);
    }
    return lines;
}
