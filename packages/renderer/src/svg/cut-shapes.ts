// The shapes of a window's open sides (specs/render-cutoff.md D4,
// specs/render-from.md D6): bars, bodies and bands cut at a date draw without
// the stroke on the side the cut opens. Only a render windowed by `until` or
// `from` reaches them, so the embed's bundle replaces this module
// (`stub-renderer-cut-shapes` in `packages/embed/scripts/bundle.mjs`); keep
// every export a cut-only caller needs here and `cutAttr` (which every shape
// calls) in `primitives.ts`.

import type { ResolvedStyle } from '@nowline/layout';
import { CORNER_RADIUS_PX } from '@nowline/layout';
import { castBoxShadow, endsPath, type OpenSides, strokeDash } from './primitives.js';
import type { ShadowSink } from './shadow.js';
import { num, tag } from './xml.js';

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
 * the left. The shadow is cast by the fill's outline, drawn first.
 */
export function openRightFrame(
    x: number,
    y: number,
    w: number,
    h: number,
    style: ResolvedStyle,
    leftRound: boolean,
    shadow: ShadowSink | null = null,
): string {
    const r = Math.min(CORNER_RADIUS_PX[style.cornerRadius] ?? 4, h / 2, w / 2);
    castBoxShadow(
        shadow,
        { x, y, width: w, height: h, r },
        { left: leftRound, right: false },
        style.bg,
        {
            draw: (gx, gy, gw, gh, gr) => openRightFillPath(gx, gy, gw, gh, gr, leftRound),
            strokeDraw: (gx, gy, gw, gh, gr) => openRightPath(gx, gy, gw, gh, gr, leftRound),
            open: { left: false, right: true },
        },
    );
    return (
        tag('path', {
            d: openRightFillPath(x, y, w, h, r, leftRound),
            fill: style.bg === 'none' ? 'transparent' : style.bg,
            stroke: 'none',
            'data-shadow': shadow?.kind,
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
    shadow: ShadowSink | null = null,
): string {
    if (!open.left) return openRightFrame(x, y, w, h, style, round.left, shadow);
    const r = Math.min(CORNER_RADIUS_PX[style.cornerRadius] ?? 4, h / 2, w / 2);
    const rightRound = round.right && !open.right;
    castBoxShadow(
        shadow,
        { x, y, width: w, height: h, r },
        { left: false, right: rightRound },
        style.bg,
        {
            strokeDraw: (gx, gy, gw, gh, gr) => openLeftPath(gx, gy, gw, gh, gr, open, rightRound),
            open,
        },
    );
    return (
        tag('path', {
            d: endsPath(x, y, w, h, r, { left: false, right: rightRound }),
            fill: style.bg === 'none' ? 'transparent' : style.bg,
            stroke: 'none',
            'data-shadow': shadow?.kind,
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
