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
