// Shadows without SVG filters. A filter costs the png rasterizer most of its
// time on a roadmap with many shapes, so a shadow is a few black copies of the
// shape, offset and grown, drawn just before it (specs/rendering.md § Shadows).
//
// `hard` is one copy at `SHADOW_PARAMS.hard`'s offset and opacity, the same
// pixels the filter drew. `subtle` stacks three copies, each grown a pixel
// more and fainter than the last, fitted to the 1.5 px blur at 0.2 it
// replaces: the same tint under the bottom edge, a touch crisper at the rim.
// `soft` draws as `subtle` and `none` draws nothing (`drawnShadow`, in layout).

import { type DrawnShadow, SHADOW_PARAMS } from '@nowline/layout';
import { num, tag } from './xml.js';

interface Layer {
    /** Pixels the copy grows past the shape's outer edge, on every side. */
    grow: number;
    opacity: number;
}

// Outermost first: where copies overlap their opacities compound, so the
// rim is darkest and the fringe fades out.
const LAYERS: Record<DrawnShadow, Layer[]> = {
    subtle: [
        { grow: 2, opacity: 0.03 },
        { grow: 1, opacity: 0.05 },
        { grow: 0, opacity: 0.06 },
    ],
    hard: [{ grow: 0, opacity: SHADOW_PARAMS.hard.opacity }],
};

/** How much of the shadow a shape's fill hides: all of it, some, or (no fill) none. */
export type FillCover = 'opaque' | 'translucent' | 'none';

/** What `color` (a shape's `fill`) hides of the shadow beneath it. */
export function fillCover(color: string): FillCover {
    if (color === 'none' || color === 'transparent') return 'none';
    // `#rgba` and `#rrggbbaa`: opaque only when the alpha digits are full.
    if (/^#[0-9a-f]{4}$/i.test(color)) return /f$/i.test(color) ? 'opaque' : 'translucent';
    if (/^#[0-9a-f]{8}$/i.test(color)) return /ff$/i.test(color) ? 'opaque' : 'translucent';
    return 'opaque';
}

/** A shape's outline `grow` px outward on every side, moved by (`dx`, `dy`). */
export type ShadowPath = (grow: number, dx: number, dy: number) => string;

/**
 * A box and its corner radius, grown `grow` px on every side and moved by
 * (`dx`, `dy`). A side the window cuts (`open`) neither grows nor moves, so a
 * shadow never reaches past the cut (specs/render-cutoff.md: nothing is drawn
 * outside the window).
 */
export function growBox(
    box: { x: number; y: number; width: number; height: number; r: number },
    grow: number,
    dx: number,
    dy: number,
    open: { left: boolean; right: boolean } = { left: false, right: false },
): { x: number; y: number; w: number; h: number; r: number } {
    const left = open.left ? box.x : box.x - grow + dx;
    const right = open.right ? box.x + box.width : box.x + box.width + grow + dx;
    return {
        x: left,
        y: box.y - grow + dy,
        // A shrunk box is never narrower than a line.
        w: Math.max(0, right - left),
        h: Math.max(0, box.height + 2 * grow),
        // A square corner stays square as it grows.
        r: box.r > 0 ? Math.max(0, box.r + grow) : 0,
    };
}

// How far inside the shape's outline the hole of an opaque shape's shadow
// ring starts: under the shape's own paint, so its antialiased edge never
// shows.
const RING_INSET_PX = 0.5;

/**
 * Where a shape's shadow copies go: a shape draws into the sink it is given
 * (and names `kind` in `data-shadow`), and its layer emits them as one group
 * ahead of its own group (`shadowGroup`), never inside it, so a layer's markup
 * still opens with its own element.
 */
export interface ShadowSink {
    kind: DrawnShadow;
    copies: string[];
}

/** A sink for `kind`, or null when nothing is drawn. */
export function shadowSink(kind: DrawnShadow | null): ShadowSink | null {
    return kind === null ? null : { kind, copies: [] };
}

/** The copies a layer's sinks gathered, as one `<g data-layer="shadow">` to draw before the layer's group. */
export function shadowGroup(...sinks: Array<ShadowSink | null>): string {
    const copies = sinks.flatMap((sink) => sink?.copies ?? []);
    return copies.length === 0 ? '' : tag('g', { 'data-layer': 'shadow' }, copies.join(''));
}

/**
 * The shadow's copies, as paths to draw before the shape. `outline` is the
 * shape's outline at its stroke's centre line.
 * A shape with a fill casts a copy grown past its stroke (half `strokeWidth`);
 * a shape with none casts only its stroke's outline, as the filter did. The
 * shape's own opaque fill hides everything inside its outline, so such a
 * copy is only a ring (an even-odd path with the shape's outline cut out),
 * which costs the rasterizer the ring's area, not the whole shape's.
 */
export function shadowCopies(
    kind: DrawnShadow,
    outline: ShadowPath,
    { cover = 'opaque', strokeWidth = 1 }: { cover?: FillCover; strokeWidth?: number } = {},
): string {
    const { dx, dy } = SHADOW_PARAMS[kind];
    return LAYERS[kind]
        .map(({ grow, opacity }) => {
            if (cover === 'none') {
                return tag('path', {
                    d: outline(0, dx, dy),
                    fill: 'none',
                    stroke: '#000',
                    'stroke-opacity': num(opacity),
                    'stroke-width': num(strokeWidth + 2 * grow),
                });
            }
            const outer = outline(grow + strokeWidth / 2, dx, dy);
            return cover === 'opaque'
                ? tag('path', {
                      d: `${outer}${outline(-RING_INSET_PX, 0, 0)}`,
                      'fill-opacity': num(opacity),
                      'fill-rule': 'evenodd',
                  })
                : tag('path', { d: outer, 'fill-opacity': num(opacity) });
        })
        .join('');
}
