// The marker layer: anchors, milestones and the cut lines they drop through the
// chart body, with the diamonds and labels that sit in the marker row.

import type {
    AuthoredStyle,
    MarkerFootnoteRun,
    PositionedAnchor,
    PositionedMilestone,
    Theme,
} from '@nowline/layout';
import {
    ACCENT_DASH_PATTERN,
    drawnShadow,
    ENTITY_ICON_GAP_PX,
    MARKER_FOOTNOTE_BASELINE_ABOVE_CENTER_PX,
    MARKER_FOOTNOTE_FONT_SIZE_PX,
    MARKER_FOOTNOTE_GAP_PX,
    MARKER_LABEL_ICON_PX,
} from '@nowline/layout';
import { authoredTextAttrs, type FootnoteInks, footnoteRunMarkup } from './authored.js';
import { entityIconMarkup, iconInk, iconTopForBaseline } from './entity-icon.js';
import type { FontFamilies } from './render.js';
import { fillCover, type ShadowSink, shadowCopies, shadowGroup, shadowSink } from './shadow.js';
import { escText, num, tag } from './xml.js';

/**
 * The dash a marker's cut line takes from its `border:` (specs/rendering.md
 * "Styles on vocabulary and markers"): `solid` draws none, `dashed` and
 * `dotted` their pattern; unset keeps the marker's own `fallback`.
 */
function cutLineDash(
    border: AuthoredStyle['border'],
    fallback: string,
    patterns: { dashed: string; dotted: string },
): string | null {
    if (border === undefined) return fallback;
    if (border === 'solid') return null;
    return patterns[border];
}

const ANCHOR_CUT_DASH = '1 3';
const ANCHOR_CUT_DASHES = { dashed: '4 3', dotted: ANCHOR_CUT_DASH };
const MILESTONE_CUT_DASHES = { dashed: ACCENT_DASH_PATTERN, dotted: '1 4' };

/** The diamond of half-diagonal `size` at (`cx`, `cy`), as a closed path. */
function diamondPath(cx: number, cy: number, size: number): string {
    return `M${num(cx)} ${num(cy - size)} L${num(cx + size)} ${num(cy)} L${num(cx)} ${num(cy + size)} L${num(cx - size)} ${num(cy)} Z`;
}

/** Adds a diamond's shadow copies to `sink`: each grows `grow` px outward, a diamond's half-diagonal by `grow` * sqrt 2. */
function castDiamondShadow(
    sink: ShadowSink | null,
    cx: number,
    cy: number,
    size: number,
    strokeWidth: number,
    fill: string,
): void {
    if (sink === null) return;
    sink.copies.push(
        shadowCopies(
            sink.kind,
            (grow, dx, dy) => diamondPath(cx + dx, cy + dy, size + grow * Math.SQRT2),
            { cover: fillCover(fill), strokeWidth },
        ),
    );
}

export function renderAnchor(
    a: PositionedAnchor,
    palette: Theme,
    fonts: FontFamilies,
    inks: FootnoteInks,
): string {
    const size = a.radius;
    const cx = a.center.x;
    const cy = a.center.y;
    const fill = a.authored?.bg ?? palette.anchorDiamond.fill;
    const stroke = a.authored?.fg ?? palette.anchorDiamond.stroke;
    const shadow = shadowSink(drawnShadow(a.authored?.shadow));
    castDiamondShadow(shadow, cx, cy, size, 1.25, fill);
    const diamond = tag('path', {
        d: diamondPath(cx, cy, size),
        fill,
        stroke,
        'stroke-width': 1.25,
        'data-shadow': shadow?.kind,
    });
    const labelColor = palette.anchorDiamond.label;
    // For left-flipped labels, anchor the text at its RIGHT edge using
    // `text-anchor: end`. The layout's `labelBox.width` is intentionally
    // pessimistic (0.58 em/char) so positioning by the box's left edge
    // would leave a visible gap between the actual text right edge and
    // the diamond. End-anchoring lets the browser size the glyph run
    // exactly and put the rightmost glyph 6 px from the diamond — same
    // rhythm the right-side labels already get from start-anchoring at
    // `diamondRight + 6`.
    const { iconMarkup, textX: labelX } = markerLabelIcon(
        a,
        iconInk(a.authored?.text, labelColor),
        fonts,
    );
    const labelAttrs: Record<string, string | number | null | undefined> = {
        x: num(labelX),
        y: num(cy + 4),
        'font-family': fonts.sans,
        'font-size': 10,
        fill: labelColor,
        ...authoredTextAttrs(a.authored, fonts),
    };
    if (a.labelSide === 'left') labelAttrs['text-anchor'] = 'end';
    const label = markerLabel(labelAttrs, a.title, a.footnoteRun, inks);
    return (
        shadowGroup(shadow) +
        tag(
            'g',
            { 'data-layer': 'anchor', 'data-id': a.id ?? null },
            hiddenDateTitle(a.hiddenDate) + diamond + iconMarkup + label,
        )
    );
}

export function renderAnchorCutLine(a: PositionedAnchor, palette: Theme): string {
    const stroke = a.authored?.fg ?? palette.anchorDiamond.cutLine;
    return tag('line', {
        x1: num(a.center.x),
        y1: num(a.center.y + a.radius + 1),
        x2: num(a.center.x),
        y2: num(a.cutBottomY),
        stroke,
        'stroke-width': 1,
        'stroke-dasharray': cutLineDash(a.authored?.border, ANCHOR_CUT_DASH, ANCHOR_CUT_DASHES),
    });
}

export function renderMilestone(
    m: PositionedMilestone,
    palette: Theme,
    fonts: FontFamilies,
    inks: FootnoteInks,
): string {
    const cx = m.center.x;
    const cy = m.center.y;
    const r = m.radius;
    const overrun = palette.milestoneDiamond.cutLineOverrun;
    const shadow = shadowSink(drawnShadow(m.authored?.shadow));
    // The milestone's own diamond takes its `bg` fill and `fg` outline; the
    // overrun diamond on a missed date keeps the theme's overrun colour.
    const diamond = (x: number, fill: string, stroke: string = fill): string => {
        castDiamondShadow(shadow, x, cy, r, 1, fill);
        return tag('path', {
            d: diamondPath(x, cy, r),
            fill,
            stroke,
            'stroke-width': 1,
            'data-shadow': shadow?.kind,
        });
    };
    const ownFill = m.authored?.bg ?? palette.milestoneDiamond.fill;
    const ownStroke = m.authored?.fg ?? ownFill;
    // An overrun dated milestone paints its diamond in the overrun colour
    // (specs/rendering.md, Milestones). When it slipped, that diamond marks
    // the missed date and a dotted span runs on to a second diamond, in the
    // normal colour, where it lands; the label sits there. When it did not
    // slip (the two diamonds would meet), the label is red too.
    const slipX = m.slip?.x;
    let flag: string;
    if (slipX !== undefined) {
        flag =
            diamond(cx, overrun) +
            tag('path', {
                d: `M${num(cx + r)} ${num(cy)} H${num(slipX - r)}`,
                fill: 'none',
                stroke: overrun,
                'stroke-width': 1.1,
                'stroke-dasharray': '3 3',
                'stroke-linecap': 'round',
            }) +
            diamond(slipX, ownFill, ownStroke);
    } else {
        flag = m.isOverrun ? diamond(cx, overrun) : diamond(cx, ownFill, ownStroke);
    }
    const overrunLabel = m.isOverrun && slipX === undefined;
    const labelColor = overrunLabel ? overrun : palette.milestoneDiamond.label;
    // See renderAnchor — left-flipped labels use `text-anchor: end` so
    // the visual right edge sits at `diamondLeft - 6`, matching the
    // 6 px rhythm of right-side labels.
    // An overrun label keeps the overrun colour, its icon too.
    const { iconMarkup, textX: labelX } = markerLabelIcon(
        m,
        overrunLabel ? overrun : iconInk(m.authored?.text, labelColor),
        fonts,
    );
    const labelAttrs: Record<string, string | number | null | undefined> = {
        x: num(labelX),
        y: num(cy + 4),
        'font-family': fonts.sans,
        'font-size': 10,
        'font-weight': 600,
        fill: labelColor,
        ...authoredTextAttrs(m.authored, fonts),
    };
    // An overrun label keeps the overrun colour: it marks the slip.
    if (overrunLabel) labelAttrs.fill = overrun;
    if (m.labelSide === 'left') labelAttrs['text-anchor'] = 'end';
    const label = markerLabel(labelAttrs, m.title, m.footnoteRun, inks);
    return (
        shadowGroup(shadow) +
        tag(
            'g',
            { 'data-layer': 'milestone', 'data-id': m.id ?? null },
            hiddenDateTitle(m.hiddenDate) + flag + iconMarkup + label,
        )
    );
}

/**
 * A marker's `icon:` and where its label text starts. The icon sits between
 * the diamond and the text: at the label box's left end when the label is
 * on the right, at its right end when the label flips left (the text,
 * end-anchored, stops one gap short of it). Without an icon the text takes
 * the box's start, or its end when flipped, as before.
 */
function markerLabelIcon(
    marker: PositionedAnchor | PositionedMilestone,
    ink: string,
    fonts: FontFamilies,
): { iconMarkup: string; textX: number } {
    const box = marker.labelBox;
    const left = marker.labelSide === 'left';
    const textX = left ? box.x + box.width : box.x;
    if (!marker.icon) return { iconMarkup: '', textX };
    const size = MARKER_LABEL_ICON_PX;
    const lead = size + ENTITY_ICON_GAP_PX;
    const iconX = left ? box.x + box.width - size : box.x;
    const top = iconTopForBaseline(marker.center.y + MARKER_LABEL_BASELINE_BELOW_CENTER_PX, size);
    return {
        iconMarkup: entityIconMarkup(marker.icon, iconX, top, size, ink, fonts.sans),
        textX: left ? textX - lead : textX + lead,
    };
}

/** Baseline of a marker label below the marker's centre. */
const MARKER_LABEL_BASELINE_BELOW_CENTER_PX = 4;

/**
 * A marker's label, with its footnote run as a superscript `<tspan>` right
 * after the text (specs/rendering.md § Footnotes): the browser sets it past
 * the real glyphs, and a left-flipped (end-anchored) label ends with it.
 * Layout widened `labelBox` by the run, so the pack already made room.
 */
function markerLabel(
    attrs: Record<string, string | number | null | undefined>,
    title: string,
    footnoteRun: MarkerFootnoteRun | undefined,
    inks: FootnoteInks,
): string {
    if (!footnoteRun) return title ? tag('text', attrs, escText(title)) : '';
    const superscript = tag(
        'tspan',
        {
            dx: MARKER_FOOTNOTE_GAP_PX,
            dy: -(MARKER_LABEL_BASELINE_BELOW_CENTER_PX + MARKER_FOOTNOTE_BASELINE_ABOVE_CENTER_PX),
            'font-size': MARKER_FOOTNOTE_FONT_SIZE_PX,
            'font-weight': 700,
        },
        footnoteRunMarkup(footnoteRun.text, inks),
    );
    return tag('text', attrs, escText(title) + superscript);
}

/**
 * A marker dated on a day the axis hides sits at the next working day's
 * x, so its own date rides along as a native tooltip, the way
 * `renderInlineDatePin` titles its glyph (specs/working-calendar.md
 * §7.4). Empty for a working-day date.
 */
function hiddenDateTitle(hiddenDate: string | undefined): string {
    return hiddenDate === undefined ? '' : `<title>${escText(hiddenDate)}</title>`;
}

export function renderMilestoneCutLine(
    m: PositionedMilestone,
    idPrefix: string,
    palette: Theme,
): string {
    // A slipped milestone's cut line drops from where it lands, in the
    // normal colour; one that overran without slipping keeps the red line.
    const cutX = m.slip?.x ?? m.center.x;
    const stroke =
        m.isOverrun && m.slip === undefined
            ? palette.milestoneDiamond.cutLineOverrun
            : (m.authored?.fg ?? palette.milestoneDiamond.cutLineNormal);
    const parts: string[] = [];
    // A milestone on a wave boundary draws no cut line: the boundary
    // already marks that instant (specs/waves.md §9.2).
    if (!m.onWaveBoundary) {
        parts.push(
            tag('line', {
                x1: num(cutX),
                y1: num(m.center.y + m.radius + 1),
                x2: num(cutX),
                y2: num(m.cutBottomY),
                stroke,
                'stroke-width': 2,
                'stroke-dasharray': cutLineDash(
                    m.authored?.border,
                    ACCENT_DASH_PATTERN,
                    MILESTONE_CUT_DASHES,
                ),
                'stroke-linecap': 'round',
            }),
        );
    }
    if (m.slackArrows && m.slackArrows.length > 0) {
        // Only a floating milestone draws slack arrows, in ink; a dated one
        // slips instead.
        for (const arrow of m.slackArrows) {
            parts.push(
                tag('path', {
                    d: `M${num(arrow.x)} ${num(arrow.y)} H${num(m.center.x - 6)}`,
                    fill: 'none',
                    stroke: palette.milestoneDiamond.slack,
                    'stroke-width': 1.1,
                    'stroke-dasharray': '3 3',
                    'stroke-linecap': 'round',
                    'marker-end': `url(#${idPrefix}-arrow-dark)`,
                }),
            );
        }
    }
    return parts.join('');
}
