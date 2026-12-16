// Shared drawing primitives: the typography and stroke helpers every layer of
// the SVG renderer draws with, plus the rectangle frame and the box
// intersection the item, wave and non-working-band layers share. Nothing here
// knows about a particular roadmap element.

import type { BoundingBox, ResolvedStyle } from '@nowline/layout';
import { CORNER_RADIUS_PX, TEXT_SIZE_PX } from '@nowline/layout';
import type { FontFamilies } from './render.js';
import { num, tag } from './xml.js';

// `TEXT_SIZE_PX`, `CORNER_RADIUS_PX`, `FONT_STACK` come from
// `@nowline/layout` (themes/shared) so a typography or radius change
// flows from one place to both layout and renderer.
//
// `WEIGHT_NUM` lives here only because no DSL `weight` table exists in
// shared yet. If/when it does, hoist this alongside `FONT_STACK`.
export const WEIGHT_NUM: Record<string, number> = {
    thin: 100,
    light: 300,
    normal: 400,
    bold: 700,
};

// `style.textSize` is `SizeBucket` which includes `'full'`; the shared
// `TEXT_SIZE_PX` table only carries the size buckets (no `'full'` —
// that's a corner-radius-only value). Widen the lookup so a stray
// `'full'` falls through to the `?? 14` fallback instead of compiling.
function textSizePx(bucket: ResolvedStyle['textSize']): number {
    return (TEXT_SIZE_PX as Record<string, number>)[bucket] ?? 14;
}

export function fontAttrs(
    style: ResolvedStyle,
    fonts: FontFamilies,
    overrideSize?: number,
): Record<string, string | number> {
    return {
        'font-family': fonts[style.font],
        'font-size': overrideSize ?? textSizePx(style.textSize),
        'font-weight': WEIGHT_NUM[style.weight] ?? 400,
        'font-style': style.italic ? 'italic' : 'normal',
        fill: style.text,
    };
}

export function strokeDash(style: ResolvedStyle): string | undefined {
    if (style.border === 'dashed') return '4 3';
    if (style.border === 'dotted') return '1 3';
    return undefined;
}

export function rectFrame(
    x: number,
    y: number,
    w: number,
    h: number,
    style: ResolvedStyle,
    extra: Record<string, string | number | undefined | null | boolean> = {},
): string {
    // The radius is a maximum: a frame narrower than two radii, such as a
    // short bar drawn at its true width, rounds into a pill, then a line.
    const rx = Math.min(CORNER_RADIUS_PX[style.cornerRadius] ?? 4, h / 2, w / 2);
    return tag('rect', {
        x: num(x),
        y: num(y),
        width: num(w),
        height: num(h),
        rx: num(rx),
        ry: num(rx),
        fill: style.bg === 'none' ? 'transparent' : style.bg,
        stroke: style.fg,
        'stroke-width': 1,
        'stroke-dasharray': strokeDash(style) ?? null,
        ...extra,
    });
}

/**
 * A bar as a closed path, each end rounded to `r` or square: the shape of an
 * item stretch, whose side that faces a gap is square (specs/break.md §7).
 * Draws the same outline as `rectFrame`'s `<rect>` when both ends are round.
 */
export function endsPath(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    ends: { left: boolean; right: boolean },
): string {
    const rl = ends.left ? r : 0;
    const rr = ends.right ? r : 0;
    const arc = (radius: number, ex: number, ey: number): string =>
        radius > 0 ? ` A${num(radius)} ${num(radius)} 0 0 1 ${num(ex)} ${num(ey)}` : '';
    return (
        `M${num(x + rl)} ${num(y)}` +
        ` H${num(x + w - rr)}` +
        arc(rr, x + w, y + rr) +
        ` V${num(y + h - rr)}` +
        arc(rr, x + w - rr, y + h) +
        ` H${num(x + rl)}` +
        arc(rl, x, y + h - rl) +
        ` V${num(y + rl)}` +
        arc(rl, x + rl, y) +
        ' Z'
    );
}

/**
 * One stretch of an item with a real gap, as `rectFrame` draws a plain bar
 * but as a `<path>` whose gap-facing sides are square. `ends` says which of
 * the stretch's two ends are the item's own (rounded); the other faces a gap.
 */
export function stretchFrame(
    x: number,
    y: number,
    w: number,
    h: number,
    style: ResolvedStyle,
    ends: { left: boolean; right: boolean },
    extra: Record<string, string | number | undefined | null | boolean> = {},
): string {
    const r = Math.min(CORNER_RADIUS_PX[style.cornerRadius] ?? 4, h / 2, w / 2);
    return tag('path', {
        d: endsPath(x, y, w, h, r, ends),
        fill: style.bg === 'none' ? 'transparent' : style.bg,
        stroke: style.fg,
        'stroke-width': 1,
        'stroke-dasharray': strokeDash(style) ?? null,
        ...extra,
    });
}

/** `a ∩ b`, or undefined when they do not overlap. */
export function intersectBox(a: BoundingBox, b: BoundingBox): BoundingBox | undefined {
    const x1 = Math.max(a.x, b.x);
    const y1 = Math.max(a.y, b.y);
    const x2 = Math.min(a.x + a.width, b.x + b.width);
    const y2 = Math.min(a.y + a.height, b.y + b.height);
    if (x2 <= x1 || y2 <= y1) return undefined;
    return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

/**
 * The open stroke of a box cut on the right (specs/render-cutoff.md D4): the
 * top edge, the left side (its corners rounded to `r` when `leftRound`) and
 * the bottom edge, with nothing on the right. It runs from the top-right
 * corner round to the bottom-right one.
 */
export function openRightPath(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    leftRound = true,
): string {
    const rl = leftRound ? r : 0;
    const arc = (ex: number, ey: number): string =>
        rl > 0 ? ` A${num(rl)} ${num(rl)} 0 0 0 ${num(ex)} ${num(ey)}` : '';
    return (
        `M${num(x + w)} ${num(y)}` +
        ` H${num(x + rl)}` +
        arc(x, y + rl) +
        ` V${num(y + h - rl)}` +
        arc(x + rl, y + h) +
        ` H${num(x + w)}`
    );
}

/** A box's fill with the right corners square and no stroke at all. */
export function openRightFillPath(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    leftRound = true,
): string {
    return `${openRightPath(x, y, w, h, r, leftRound)} Z`;
}

/**
 * A bar cut on the right, as `rectFrame` draws a whole one: its fill with
 * square right corners and no stroke, then the open stroke (top, left,
 * bottom) over it. `leftRound` is false for a stretch that faces a gap on
 * the left. The fill carries `extra` (the shadow filter).
 */
export function openRightFrame(
    x: number,
    y: number,
    w: number,
    h: number,
    style: ResolvedStyle,
    leftRound: boolean,
    extra: Record<string, string | number | undefined | null | boolean> = {},
): string {
    const r = Math.min(CORNER_RADIUS_PX[style.cornerRadius] ?? 4, h / 2, w / 2);
    return (
        tag('path', {
            d: openRightFillPath(x, y, w, h, r, leftRound),
            fill: style.bg === 'none' ? 'transparent' : style.bg,
            stroke: 'none',
            ...extra,
        }) +
        tag('path', {
            d: openRightPath(x, y, w, h, r, leftRound),
            fill: 'none',
            stroke: style.fg,
            'stroke-width': 1,
            'stroke-dasharray': strokeDash(style) ?? null,
        })
    );
}

/**
 * A plain rectangle cut on the right (a container body, a lane band, an
 * overrun tint): `fill` attributes on a square-cornered closed path with no
 * stroke, and when `stroke` is given its open stroke over it.
 */
export function openRightRect(
    x: number,
    y: number,
    w: number,
    h: number,
    fill: Record<string, string | number | null>,
    stroke?: Record<string, string | number | null>,
): string {
    const d = openRightPath(x, y, w, h, 0);
    return (
        tag('path', { d: `${d} Z`, ...fill, stroke: 'none' }) +
        (stroke ? tag('path', { d, fill: 'none', ...stroke }) : '')
    );
}

/** Which sides of a windowed box the cut leaves open (`data-cut`'s left, right or both). */
export interface OpenSides {
    left: boolean;
    right: boolean;
}

/** `data-cut` for a shape open on `open`'s sides: `left`, `right` or `both`; null for neither. */
export function cutAttr(open: OpenSides): 'left' | 'right' | 'both' | null {
    if (open.left && open.right) return 'both';
    if (open.left) return 'left';
    if (open.right) return 'right';
    return null;
}

/**
 * The open stroke of a box cut on the left or on both sides
 * (specs/render-from.md D6): the mirror of `openRightPath`. Cut on the left
 * only it runs from the top-left corner along the top, round the right side
 * (its corners rounded to `r` when `rightRound`) and back along the bottom to
 * the cut. Cut on both it is the top and the bottom edge, two separate lines.
 */
export function openLeftPath(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    open: OpenSides,
    rightRound = true,
): string {
    if (open.right)
        return `M${num(x)} ${num(y)} H${num(x + w)} M${num(x)} ${num(y + h)} H${num(x + w)}`;
    const rr = rightRound ? r : 0;
    const arc = (ex: number, ey: number): string =>
        rr > 0 ? ` A${num(rr)} ${num(rr)} 0 0 1 ${num(ex)} ${num(ey)}` : '';
    return (
        `M${num(x)} ${num(y)}` +
        ` H${num(x + w - rr)}` +
        arc(x + w, y + rr) +
        ` V${num(y + h - rr)}` +
        arc(x + w - rr, y + h) +
        ` H${num(x)}`
    );
}

/**
 * A plain rectangle open on `open`'s sides (a container body, a lane band, a
 * region's tint): the generalisation of `openRightRect` to the left and to
 * both. Open on the right alone it is `openRightRect` byte for byte.
 */
export function openRect(
    x: number,
    y: number,
    w: number,
    h: number,
    fill: Record<string, string | number | null>,
    stroke: Record<string, string | number | null> | undefined,
    open: OpenSides,
): string {
    if (!open.left && !open.right) {
        return tag('rect', {
            x: num(x),
            y: num(y),
            width: num(w),
            height: num(h),
            ...fill,
            ...(stroke ?? {}),
        });
    }
    if (!open.left) return openRightRect(x, y, w, h, fill, stroke);
    const d = openLeftPath(x, y, w, h, 0, open);
    return (
        tag('path', {
            d: `M${num(x)} ${num(y)} H${num(x + w)} V${num(y + h)} H${num(x)} Z`,
            ...fill,
            stroke: 'none',
        }) + (stroke ? tag('path', { d, fill: 'none', ...stroke }) : '')
    );
}

/**
 * A bar cut on the left or on both sides, as `openRightFrame` draws one cut
 * on the right: the fill with square corners on every open side and no
 * stroke, then the open stroke over it. `round` says which of the bar's own
 * ends are rounded (a stretch that faces a gap is square). Open on the right
 * alone it is `openRightFrame`.
 */
export function openFrame(
    x: number,
    y: number,
    w: number,
    h: number,
    style: ResolvedStyle,
    open: OpenSides,
    round: OpenSides,
    extra: Record<string, string | number | undefined | null | boolean> = {},
): string {
    if (!open.left) return openRightFrame(x, y, w, h, style, round.left, extra);
    const r = Math.min(CORNER_RADIUS_PX[style.cornerRadius] ?? 4, h / 2, w / 2);
    const rightRound = round.right && !open.right;
    return (
        tag('path', {
            d: endsPath(x, y, w, h, r, { left: false, right: rightRound }),
            fill: style.bg === 'none' ? 'transparent' : style.bg,
            stroke: 'none',
            ...extra,
        }) +
        tag('path', {
            d: openLeftPath(x, y, w, h, r, open, rightRound),
            fill: 'none',
            stroke: style.fg,
            'stroke-width': 1,
            'stroke-dasharray': strokeDash(style) ?? null,
        })
    );
}
