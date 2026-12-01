// Drawing an entity's authored style (`AuthoredStyle`, from layout's
// `resolveAuthoredStyle`) over the theme's own tokens: the text attributes
// of a styled run, an item's styled meta line, and the colour each
// footnote's `fg` gives its superscript numbers (specs/rendering.md
// "Styles on vocabulary and markers").

import type {
    AuthoredStyle,
    MetaRun,
    OwnerIcon,
    OwnerKind,
    PositionedRoadmap,
} from '@nowline/layout';
import { FOOTNOTE_RUN_SEPARATOR } from '@nowline/layout';
import { BUILTIN_ICON_SVG, CAPACITY_ICON_SVG } from './icons.js';
import { WEIGHT_NUM } from './primitives.js';
import type { FontFamilies } from './render.js';
import { escAttr, escText, num, tag, textTag } from './xml.js';

/**
 * The text attributes an authored style sets: `text` as the fill, `font`,
 * `weight` and `italic`. Keys the style leaves out are left out, so the
 * enclosing element's attributes apply.
 */
export function authoredTextAttrs(
    style: AuthoredStyle | undefined,
    fonts: FontFamilies,
): Record<string, string | number> {
    const attrs: Record<string, string | number> = {};
    if (!style) return attrs;
    if (style.text !== undefined) attrs.fill = style.text;
    if (style.font !== undefined) attrs['font-family'] = fonts[style.font];
    if (style.weight !== undefined) attrs['font-weight'] = WEIGHT_NUM[style.weight] ?? 400;
    if (style.italic !== undefined) attrs['font-style'] = style.italic ? 'italic' : 'normal';
    return attrs;
}

/**
 * The glyph that leads an owner name, `size` px, with its left edge at `x`
 * and the name's baseline at `baselineY`: the person or people glyph for
 * `kind`, or what the owner's style `icon:` draws in its place (a library
 * icon, a text glyph, or nothing). Lifted onto the text's x-height. `ink`
 * colours it.
 */
export function ownerGlyphMarkup(opts: {
    x: number;
    baselineY: number;
    size: number;
    ink: string;
    kind: OwnerKind | undefined;
    icon: OwnerIcon | undefined;
    fonts: FontFamilies;
}): string {
    const { x, baselineY, size, ink, kind, icon, fonts } = opts;
    if (icon?.kind === 'none') return '';
    if (icon?.kind === 'text') {
        return textTag(
            {
                x: num(x),
                y: num(baselineY),
                'font-family': fonts.sans,
                'font-size': size,
                fill: ink,
            },
            icon.text,
        );
    }
    const glyph =
        (icon?.kind === 'svg' ? BUILTIN_ICON_SVG[icon.name] : undefined) ??
        CAPACITY_ICON_SVG[kind === 'person' ? 'person' : 'people'];
    return `<svg x="${num(x)}" y="${num(baselineY - size * 0.85)}" width="${num(size)}" height="${num(size)}" viewBox="${glyph.viewBox}" style="color:${escAttr(ink)}" aria-hidden="true">${glyph.body}</svg>`;
}

/**
 * The inner markup of an item's meta text: the escaped text, or one
 * `<tspan>` per styled run when layout cut it into runs. A run that has to
 * clear a token's icon (`MetaRun.x`) starts at `x` plus that offset; the
 * icons themselves are drawn beside the `<text>`.
 */
export function metaTextMarkup(
    metaText: string,
    runs: readonly MetaRun[] | undefined,
    fonts: FontFamilies,
    x = 0,
): string {
    if (!runs) return escText(metaText);
    return runs
        .map((run) => {
            if (run.text === '') return '';
            const attrs: Record<string, string | number> = run.style
                ? authoredTextAttrs(run.style, fonts)
                : {};
            if (run.x !== undefined) attrs.x = num(x + run.x);
            return run.style || run.x !== undefined
                ? tag('tspan', attrs, escText(run.text))
                : escText(run.text);
        })
        .join('');
}

/** Each footnote number whose footnote sets `fg`, to that colour. */
export type FootnoteInks = ReadonlyMap<string, string>;

/** The footnote inks of a roadmap: from its footnote panel's entries. */
export function footnoteInks(model: Pick<PositionedRoadmap, 'footnotes'>): FootnoteInks {
    const inks = new Map<string, string>();
    for (const entry of model.footnotes.entries) {
        const fg = entry.authored?.fg;
        if (fg !== undefined) inks.set(String(entry.number), fg);
    }
    return inks;
}

/**
 * The inner markup of a footnote run (`"1,4"`, `"1,2,+"`): the escaped
 * text, with each number whose footnote sets `fg` in a `<tspan>` of that
 * colour. A run with no such number is plain text, as before.
 */
export function footnoteRunMarkup(text: string, inks: FootnoteInks): string {
    if (inks.size === 0) return escText(text);
    const parts = text.split(FOOTNOTE_RUN_SEPARATOR);
    if (!parts.some((p) => inks.has(p))) return escText(text);
    return parts
        .map((p) => {
            const ink = inks.get(p);
            return ink === undefined ? escText(p) : tag('tspan', { fill: ink }, escText(p));
        })
        .join(escText(FOOTNOTE_RUN_SEPARATOR));
}
