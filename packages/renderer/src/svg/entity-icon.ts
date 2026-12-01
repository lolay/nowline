// Paint an entity's `icon:` (layout's `EntityIcon`) in its slot
// (specs/rendering.md "Entity icons"). A library icon is an inline `<svg>`
// from the curated library, drawn `size` px square in `currentColor`; a
// text icon (a `symbol`'s `unicode:`, an inline literal, `×`) is a `<text>`
// at `size` px whose baseline sits where a library icon's bottom would
// rest on a line of text.

import type { EntityIcon, LaneOwnerIcon, OwnerKind } from '@nowline/layout';
import { BUILTIN_ICON_SVG } from './icons.js';
import { escAttr, num, textTag } from './xml.js';

/** Where a text icon's baseline sits below the icon's top, as a fraction of its size. */
const TEXT_ICON_BASELINE_FRACTION = 0.85;

/**
 * The markup for `icon` with its top-left at (`x`, `top`), `size` px
 * square, in `color`. Empty for no icon, and for a library name the
 * library has no drawing for (layout only hands over names it has).
 */
export function entityIconMarkup(
    icon: EntityIcon | undefined,
    x: number,
    top: number,
    size: number,
    color: string,
    fontFamily: string,
): string {
    if (!icon) return '';
    if (icon.kind === 'text') {
        return textTag(
            {
                x: num(x),
                y: num(top + size * TEXT_ICON_BASELINE_FRACTION),
                'font-family': fontFamily,
                'font-size': size,
                fill: color,
            },
            icon.text,
        );
    }
    const glyph = BUILTIN_ICON_SVG[icon.name];
    if (!glyph) return '';
    return `<svg x="${num(x)}" y="${num(top)}" width="${num(size)}" height="${num(size)}" viewBox="${glyph.viewBox}" style="color:${escAttr(color)}" aria-hidden="true">${glyph.body}</svg>`;
}

/**
 * The top of an icon of `size` px that leads text whose baseline is
 * `baselineY`: it sits on the baseline's x-height band, as the lane tab's
 * owner glyph does.
 */
export function iconTopForBaseline(baselineY: number, size: number): number {
    return baselineY - size * TEXT_ICON_BASELINE_FRACTION;
}

/**
 * An icon's colour: the text colour of its slot, or the slot's theme colour
 * when the text is hidden (`text:none`), so the icon still draws alone.
 */
export function iconInk(textColor: string | undefined, themeColor: string): string {
    return textColor === undefined || textColor === 'none' ? themeColor : textColor;
}

/**
 * The glyph that leads an owner's name (a lane tab's, a container header's, the roadmap header's):
 * the owner's `icon:` when it sets one, else a person or people glyph by
 * what the owner names, and nothing for `icon:none`.
 */
export function ownerGlyphMarkup(
    icon: LaneOwnerIcon | undefined,
    ownerKind: OwnerKind | undefined,
    x: number,
    baselineY: number,
    size: number,
    ink: string,
    fontFamily: string,
): string {
    if (icon?.kind === 'none') return '';
    const glyph: EntityIcon = icon ?? {
        kind: 'svg',
        name: ownerKind === 'person' ? 'person' : 'people',
    };
    return entityIconMarkup(glyph, x, iconTopForBaseline(baselineY, size), size, ink, fontFamily);
}
