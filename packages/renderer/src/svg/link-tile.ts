// The link tile: a coloured square with a white outbound-arrow glyph, the
// same for every link kind (linear / github / jira / generic differ only
// in tile colour). An item bar, a swimlane frame tab, the roadmap header
// and a footnote entry all draw it for their `link:`.

import { isAllowedLink } from '@nowline/core';
import { ITEM_LINK_ICON_TILE_SIZE_PX, type LinkIconKind, type Theme } from '@nowline/layout';
import { num, tag } from './xml.js';

/** The tile and its glyph, top-left at (`x`, `y`). */
export function linkTileMarkup(x: number, y: number, icon: LinkIconKind, palette: Theme): string {
    const tileColor: Record<string, string> = {
        linear: '#5e6ad2',
        github: '#0f172a',
        jira: '#0052cc',
        generic: palette.item.linkIconFg,
    };
    const tile = tileColor[icon] ?? tileColor.generic;
    const tileSize = ITEM_LINK_ICON_TILE_SIZE_PX;
    const tileRect = tag('rect', {
        x: num(x),
        y: num(y),
        width: tileSize,
        height: tileSize,
        rx: 2,
        ry: 2,
        fill: tile,
    });
    const glyph = tag('path', {
        d: `M${num(x + 4)} ${num(y + 10)} L${num(x + 10)} ${num(y + 4)} M${num(x + 6)} ${num(y + 4)} H${num(x + 10)} V${num(y + 8)}`,
        stroke: '#ffffff',
        fill: 'none',
        'stroke-width': 1.1,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
    });
    return tileRect + glyph;
}

/**
 * `rel` on every `<a target="_blank">` the renderer writes. `noopener` stops
 * the new tab reaching `window.opener`; `noreferrer` also keeps the
 * embedding page's address out of the Referer header.
 */
export const LINK_REL = 'noopener noreferrer';

/**
 * `inner` inside an `<a>` that opens `href` in a new tab. Defence in depth
 * behind NL.E0414 and layout's `parseLinkIcon`: only an http(s) or
 * mailto: URL becomes a live href; anything else returns `inner` bare.
 */
export function linkAnchor(href: string | undefined, inner: string): string {
    return href && isAllowedLink(href)
        ? tag('a', { href, target: '_blank', rel: LINK_REL }, inner)
        : inner;
}
