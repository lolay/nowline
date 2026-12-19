// Shared drawing primitives: the typography and stroke helpers every layer of
// the SVG renderer draws with, plus the rectangle frame and the box
// intersection the item, wave and non-working-band layers share. Nothing here
// knows about a particular roadmap element.

import type { BoundingBox, ResolvedStyle } from '@nowline/layout';
import { CORNER_RADIUS_PX, TEXT_SIZE_PX } from '@nowline/layout';
import type { FontFamilies } from './render.js';
import { fillCover, growBox, type ShadowSink, shadowCopies } from './shadow.js';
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

/**
 * Adds the shadow copies of a box drawn by `draw` (a closed outline at a given
 * position, size and corner radius) to `sink`. Defaults to a bar rounded on
 * the `ends` that are its own. A side the window cuts (`open`) casts no shadow
 * past the cut.
 */
export function castBoxShadow(
    sink: ShadowSink | null,
    box: { x: number; y: number; width: number; height: number; r: number },
    ends: { left: boolean; right: boolean },
    fill: string,
    {
        draw = (x, y, w, h, r) => endsPath(x, y, w, h, r, ends),
        strokeDraw = draw,
        open = { left: false, right: false },
    }: {
        draw?: BoxPath;
        /** The outline a shape with no fill casts: its stroke, open on the cut sides. */
        strokeDraw?: BoxPath;
        open?: OpenSides;
    } = {},
): void {
    if (sink === null) return;
    const cover = fillCover(fill);
    const outline = cover === 'none' ? strokeDraw : draw;
    sink.copies.push(
        shadowCopies(
            sink.kind,
            (grow, dx, dy) => {
                const g = growBox(box, grow, dx, dy, open);
                return outline(g.x, g.y, g.w, g.h, g.r);
            },
            { cover },
        ),
    );
}

type BoxPath = (x: number, y: number, w: number, h: number, r: number) => string;

export function rectFrame(
    x: number,
    y: number,
    w: number,
    h: number,
    style: ResolvedStyle,
    shadow: ShadowSink | null = null,
): string {
    // The radius is a maximum: a frame narrower than two radii, such as a
    // short bar drawn at its true width, rounds into a pill, then a line.
    const rx = Math.min(CORNER_RADIUS_PX[style.cornerRadius] ?? 4, h / 2, w / 2);
    castBoxShadow(
        shadow,
        { x, y, width: w, height: h, r: rx },
        { left: true, right: true },
        style.bg,
    );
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
        'data-shadow': shadow?.kind,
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
    shadow: ShadowSink | null = null,
): string {
    const r = Math.min(CORNER_RADIUS_PX[style.cornerRadius] ?? 4, h / 2, w / 2);
    castBoxShadow(shadow, { x, y, width: w, height: h, r }, ends, style.bg);
    return tag('path', {
        d: endsPath(x, y, w, h, r, ends),
        fill: style.bg === 'none' ? 'transparent' : style.bg,
        stroke: style.fg,
        'stroke-width': 1,
        'stroke-dasharray': strokeDash(style) ?? null,
        'data-shadow': shadow?.kind,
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
