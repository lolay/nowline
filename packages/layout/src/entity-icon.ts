// The `icon:` style key (specs/dsl.md style table; specs/rendering.md
// "Entity icons"): what an entity's resolved `icon` draws, and the slot
// geometry every entity shares.
//
// Every entity that takes `style:` has a slot for its icon: an item's
// title, a swimlane's frame tab, a group's or parallel's header, a label
// chip, an anchor's or milestone's label, a footnote's panel entry, the
// roadmap header's title, a wave's strip label, a status's dot, and a
// size's, person's or team's token where it shows. The icon leads the text
// it sits next to and takes its colour.

import type { SymbolDeclaration } from '@nowline/core';
import { BUILTIN_ICON_NAMES } from '@nowline/core/internal';
import { symbolUnicode } from './capacity.js';
import type { EntityIcon } from './types.js';

/**
 * Library names the renderer draws as SVG: every built-in `icon:` name
 * except `none` (draws nothing) and `multiplier` (the `×` character). The
 * renderer's `BUILTIN_ICON_SVG` holds a drawing for each (a renderer test
 * holds the two in step).
 */
export const ENTITY_ICON_SVG_NAMES: ReadonlySet<string> = new Set(
    BUILTIN_ICON_NAMES.filter((name) => name !== 'none' && name !== 'multiplier'),
);

/** Gap (px) between an icon and the text it leads. */
export const ENTITY_ICON_GAP_PX = 4;

/**
 * What a resolved `icon:` value draws: a library icon as SVG, a `symbol`'s
 * `unicode:` or an inline literal as text, `multiplier` as `×`. Undefined
 * for `none` (the default) and an unset value, which draw and reserve
 * nothing.
 */
export function resolveEntityIcon(
    icon: string | undefined,
    symbols: ReadonlyMap<string, SymbolDeclaration>,
): EntityIcon | undefined {
    if (icon === undefined || icon === '' || icon === 'none') return undefined;
    if (ENTITY_ICON_SVG_NAMES.has(icon)) return { kind: 'svg', name: icon };
    if (icon === 'multiplier') return { kind: 'text', text: '×' };
    const symbol = symbols.get(icon);
    if (symbol) return { kind: 'text', text: symbolUnicode(symbol) ?? icon };
    return { kind: 'text', text: icon };
}

/**
 * The lines of a wrapping title whose first line an icon leads, like an
 * emoji and a space (`leadPx`, icon and gap). The whole title on one line
 * when it fits beside the icon; else the icon alone on line 1 (`''`) and
 * the whole title on line 2 when it fits there; else `wrap`'s word wrap
 * with line 1 narrowed by the icon. Without an icon (`leadPx` 0) it is
 * `wrap` at the full first-line width, unchanged.
 */
export function wrapLedByIcon(
    text: string,
    leadPx: number,
    firstWidth: number,
    width: number,
    measure: (line: string) => number,
    wrap: (firstLineWidth: number) => string[],
): string[] {
    if (leadPx <= 0) return wrap(firstWidth);
    const textWidth = measure(text);
    if (textWidth + leadPx <= firstWidth) return [text];
    if (textWidth <= width) return ['', text];
    return wrap(Math.max(0, firstWidth - leadPx));
}

/**
 * Width (px) an icon of `size` px adds ahead of the text it leads: the
 * icon and the gap after it. A text icon is budgeted one em, as a library
 * icon is drawn one em square.
 */
export function entityIconLeadPx(icon: EntityIcon | undefined, size: number): number {
    return icon ? size + ENTITY_ICON_GAP_PX : 0;
}
