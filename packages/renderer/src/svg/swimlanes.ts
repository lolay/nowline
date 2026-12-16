// The swimlane layers: the lane background tint and tri-state utilization
// underline, the lane frame tab and badges, and the group and parallel
// containers that wrap a lane's items.

import type {
    BoundingBox,
    PositionedGroup,
    PositionedParallel,
    PositionedSwimlane,
    PositionedTrackChild,
    Theme,
} from '@nowline/layout';
import {
    CONTAINER_BODY_FILL_OPACITY,
    CONTAINER_HEADER_FOOTNOTE_FONT_SIZE_PX,
    CONTAINER_HEADER_ICON_PX,
    CONTAINER_HEADER_OWNER_GLYPH_PX,
    CONTAINER_HEADER_TITLE_BASELINE_PX,
    CONTAINER_HEADER_TITLE_FONT_SIZE_PX,
    CONTAINER_MAX_FILLED_DEPTH,
    CONTAINER_NESTED_BODY_FILL_OPACITY,
    CONTAINER_OVERRUN_CAPTION_FONT_SIZE_PX,
    containerBracketEndsX,
    containerBracketLineY,
    containerHeaderIconX,
    containerHeaderOwnerTextX,
    containerHeaderOwnerX,
    containerHeaderTitleX,
    FRAME_TAB_HEIGHT_PX,
    FRAME_TAB_LABEL_BASELINE_OFFSET_PX,
    FRAME_TAB_OWNER_GLYPH_PX,
    FRAME_TAB_TITLE_ICON_PX,
    footnoteRunText,
} from '@nowline/layout';
import {
    authoredTextAttrs,
    type FootnoteInks,
    footnoteRunMarkup,
    ownerGlyphMarkup,
} from './authored.js';
import { openRect, openRightRect } from './cut-shapes.js';
import { entityIconMarkup, iconInk, iconTopForBaseline } from './entity-icon.js';
import { hasAfterPin, renderCapacitySuffix, renderInlineDatePins, renderItem } from './item.js';
import { linkAnchor, linkTileMarkup } from './link-tile.js';
import { cutAttr, fontAttrs, type OpenSides } from './primitives.js';
import type { FontFamilies, RenderOptions } from './render.js';
import { num, tag, textTag } from './xml.js';

/**
 * A group or parallel, drawn above and around its content
 * (specs/true-width-layout.md §3.3): a body shaded with the container's `bg`
 * spanning exactly its dates, a header bracket over those dates, a seam in
 * from each end (solid for a group, dashed for a parallel by default;
 * `bracket:` styles it), the
 * title at the container's start with any inline-date glyphs beside it,
 * footnote superscripts at the right end of the title row, then the
 * children. A wave-only group draws only its children.
 *
 * `depth` is the container's nesting depth inside its lane, 1 for a
 * top-level container. A nested body takes a lighter tint, and bodies deeper
 * than `CONTAINER_MAX_FILLED_DEPTH` are outlined instead of filled, so tints
 * never compound three deep (§8 O4).
 */
function renderContainer(
    c: PositionedGroup | PositionedParallel,
    depth: number,
    options: RenderOptions,
    idPrefix: string,
    palette: Theme,
    fonts: FontFamilies,
    inks: FootnoteInks,
): string {
    const parts: string[] = [];
    const isDrawn = !(c.kind === 'group' && c.waveOnly);
    // A render cut at a date opens the body and the bracket on the right, and
    // on the left when it starts at one.
    const open: OpenSides = { left: c.cutLeft === true, right: c.cutRight === true };
    const isOpen = open.left || open.right;
    if (isDrawn) {
        const bodyY = c.box.y + c.headerHeight;
        const bodyHeight = c.box.height - c.headerHeight;
        if (c.style.bg !== 'none') {
            const isFilled = depth <= CONTAINER_MAX_FILLED_DEPTH;
            const fillOpacity = isFilled
                ? depth === 1
                    ? CONTAINER_BODY_FILL_OPACITY
                    : CONTAINER_NESTED_BODY_FILL_OPACITY
                : null;
            parts.push(
                isOpen
                    ? openRect(
                          c.box.x,
                          bodyY,
                          c.box.width,
                          bodyHeight,
                          {
                              fill: isFilled ? c.style.bg : 'none',
                              'fill-opacity': fillOpacity,
                          },
                          isFilled
                              ? undefined
                              : { stroke: c.style.bg, 'stroke-opacity': 0.6, 'stroke-width': 1 },
                          open,
                      )
                    : tag('rect', {
                          x: num(c.box.x),
                          y: num(bodyY),
                          width: num(c.box.width),
                          height: num(bodyHeight),
                          fill: isFilled ? c.style.bg : 'none',
                          'fill-opacity': fillOpacity,
                          stroke: isFilled ? null : c.style.bg,
                          'stroke-opacity': isFilled ? null : 0.6,
                          'stroke-width': isFilled ? null : 1,
                      }),
            );
        }
        // A `before:` overrun fills the body from the cap to the end in the
        // item tail's colours, under the children so every bar stays
        // readable (specs/rendering.md "Before Constraints").
        if (c.overrun) {
            const overrunWidth = c.box.x + c.box.width - c.overrun.x;
            parts.push(
                isOpen
                    ? openRect(
                          c.overrun.x,
                          bodyY,
                          overrunWidth,
                          bodyHeight,
                          { fill: palette.item.overflowTailFill },
                          {
                              stroke: palette.item.overflowTailStroke,
                              'stroke-width': 1,
                          },
                          { left: open.left && c.overrun.x <= c.box.x, right: open.right },
                      )
                    : tag('rect', {
                          x: num(c.overrun.x),
                          y: num(bodyY),
                          width: num(overrunWidth),
                          height: num(bodyHeight),
                          fill: palette.item.overflowTailFill,
                          stroke: palette.item.overflowTailStroke,
                          'stroke-width': 1,
                      }),
            );
        }
        // The title and the bracket share one ink, the header's: a group's
        // `fg`, a parallel's bracket stroke. The title sits on the lane band,
        // never on the body, so a `text:` colour chosen to read on `bg`
        // (white on a filled chiclet, before the header) would vanish.
        const ink = c.kind === 'group' ? c.style.fg : palette.parallel.bracketStroke;
        if (c.headerHeight > 0 && c.style.bracket !== 'none') {
            const lineY = containerBracketLineY(c.box.y, c.headerHeight);
            // Each end sits a seam inside the dates, so two containers that
            // abut on a row show two brackets.
            const ends = containerBracketEndsX(c.box);
            const { x0 } = ends;
            // Open on the right, the bracket runs to the cut with no end tick;
            // open on the left, it starts at the cut with no hook.
            const x1 = open.right ? c.box.x + c.box.width : ends.x1;
            const rightTick = open.right ? '' : ` V${num(bodyY)}`;
            const leftHook = open.left
                ? `M${num(c.box.x)} ${num(lineY)}`
                : `M${num(x0)} ${num(bodyY)} V${num(lineY)}`;
            parts.push(
                tag('path', {
                    d: `${leftHook} H${num(x1)}${rightTick}`,
                    fill: 'none',
                    stroke: ink,
                    'stroke-width': 1.2,
                    'stroke-dasharray': c.style.bracket === 'dashed' ? '3 2' : null,
                }),
            );
            // Past the cap the bracket turns the tail's stroke colour, solid.
            // A container late from its start (the cap at or before its left
            // edge) turns red whole, its left end tick included.
            if (c.overrun) {
                const lateFromStart = c.overrun.x <= c.box.x;
                const lateStart = lateFromStart
                    ? leftHook
                    : `M${num(Math.max(c.overrun.x, open.left ? c.box.x : x0))} ${num(lineY)}`;
                parts.push(
                    tag('path', {
                        d: `${lateStart} H${num(x1)}${rightTick}`,
                        fill: 'none',
                        stroke: palette.item.overflowTailStroke,
                        'stroke-width': 1.2,
                    }),
                );
            }
        }
        // The container's own `icon:` takes the label's slot, the title one
        // icon and gap further on, both in the header's ink.
        const hasIcon = c.icon !== undefined;
        if (c.icon && c.headerHeight > 0) {
            parts.push(
                entityIconMarkup(
                    c.icon,
                    containerHeaderIconX(c.box.x, hasAfterPin(c.inlineDatePins)),
                    iconTopForBaseline(
                        c.box.y + CONTAINER_HEADER_TITLE_BASELINE_PX,
                        CONTAINER_HEADER_ICON_PX,
                    ),
                    CONTAINER_HEADER_ICON_PX,
                    ink,
                    fonts[c.style.font],
                ),
            );
        }
        if (c.title && c.headerHeight > 0) {
            parts.push(
                textTag(
                    {
                        // Past the `after:` glyph when there is one; layout
                        // clamps the `before:` glyph past this text.
                        x: num(
                            containerHeaderTitleX(c.box.x, hasAfterPin(c.inlineDatePins), hasIcon),
                        ),
                        y: num(c.box.y + CONTAINER_HEADER_TITLE_BASELINE_PX),
                        ...fontAttrs(c.style, fonts, CONTAINER_HEADER_TITLE_FONT_SIZE_PX),
                        'font-weight': 600,
                        fill: ink,
                    },
                    c.title,
                ),
            );
        }
        // The owner follows the title in the header's ink, a person or
        // people glyph first, as in a swimlane's frame tab.
        if (c.owner !== undefined && c.headerHeight > 0) {
            const hasAfter = hasAfterPin(c.inlineDatePins);
            const ownerX = containerHeaderOwnerX(c.box.x, hasAfter, c.title, c.style.font, hasIcon);
            const baselineY = c.box.y + CONTAINER_HEADER_TITLE_BASELINE_PX;
            // The owner's own `text` colours the name and its glyph in place
            // of the header's ink; its `font`, `weight` and `italic` set the
            // name, which is regular and in the container's font otherwise.
            // An icon that outlives `text:none` takes the header's ink.
            const glyphInk = iconInk(c.ownerStyle?.text, ink);
            parts.push(
                ownerGlyphMarkup({
                    x: ownerX,
                    baselineY,
                    size: CONTAINER_HEADER_OWNER_GLYPH_PX,
                    ink: glyphInk,
                    kind: c.ownerKind,
                    icon: c.ownerIcon,
                    fonts,
                }),
            );
            // A name `text:none` hides leaves its icon alone.
            if (c.owner !== '')
                parts.push(
                    textTag(
                        {
                            x: num(containerHeaderOwnerTextX(ownerX, c.ownerStyle)),
                            y: num(baselineY),
                            ...fontAttrs(c.style, fonts, CONTAINER_HEADER_TITLE_FONT_SIZE_PX),
                            // Regular, as layout reserves it, whatever `weight:`
                            // the container's title takes.
                            'font-weight': 400,
                            fill: ink,
                            ...authoredTextAttrs(c.ownerStyle, fonts),
                        },
                        c.owner,
                    ),
                );
        }
        if (c.overrun?.caption) {
            const { text, rightX, baselineY } = c.overrun.caption;
            parts.push(
                textTag(
                    {
                        x: num(rightX),
                        y: num(baselineY),
                        'font-family': fonts.sans,
                        'font-size': CONTAINER_OVERRUN_CAPTION_FONT_SIZE_PX,
                        'font-weight': 700,
                        fill: palette.item.overflowCaption,
                        'text-anchor': 'end',
                    },
                    text,
                ),
            );
        }
        // The glyphs sit in the header's title row, never on a child, so
        // painting them before the children is safe.
        parts.push(renderInlineDatePins(c.inlineDatePins, c.style.fg));
        // Footnote run in the header's ink, the title's colour: an indicator
        // takes the text colour of the surface it sits on, as on an item bar.
        if (c.headerFootnotes) {
            const { text, rightX, baselineY } = c.headerFootnotes;
            parts.push(
                tag(
                    'text',
                    {
                        x: num(rightX),
                        y: num(baselineY),
                        'font-family': fonts.sans,
                        'font-size': CONTAINER_HEADER_FOOTNOTE_FONT_SIZE_PX,
                        'font-weight': 700,
                        fill: ink,
                        'text-anchor': 'end',
                    },
                    footnoteRunMarkup(text, inks),
                ),
            );
        }
    }
    for (const child of c.children) {
        parts.push(renderTrackChild(child, options, idPrefix, palette, fonts, inks, depth));
    }
    return tag(
        'g',
        { 'data-layer': c.kind, 'data-id': c.id ?? null, 'data-cut': cutAttr(open) },
        parts.join(''),
    );
}

function renderTrackChild(
    c: PositionedTrackChild,
    options: RenderOptions,
    idPrefix: string,
    palette: Theme,
    fonts: FontFamilies,
    inks: FootnoteInks,
    parentDepth = 0,
): string {
    if (c.kind === 'item') return renderItem(c, options, idPrefix, palette, fonts, inks);
    return renderContainer(c, parentDepth + 1, options, idPrefix, palette, fonts, inks);
}

// Renders only the swimlane's background tint rect. Emitted before the
// chart-body grid lines so those lines visibly span the full chart width.
// The frame tab (chiclet at top-left) and item content are emitted later,
// in renderSwimlaneContent, so they appear on top of the grid.
// Tri-state lane utilization underline. Painted along the bottom edge of
// the band when the lane has `capacity:` AND at least one item contributing
// load AND has not opted out of every color band via `utilization-*-at:none`.
// Geometry per specs/rendering.md § Lane utilization underline:
//   - height: 2px (matches the milestone-line stroke weight)
//   - y: flush with the bottom edge of the band, fully inside it
//   - x: aligned to the segment boundaries the layout already pre-coalesced
// One <rect> per coalesced segment; classification → palette token mapping
// is the only renderer-side decision.
const LANE_UTILIZATION_HEIGHT_PX = 2;

function utilizationColor(classification: 'green' | 'yellow' | 'red', palette: Theme): string {
    switch (classification) {
        case 'green':
            return palette.swimlane.utilizationOk;
        case 'yellow':
            return palette.swimlane.utilizationWarn;
        case 'red':
            return palette.swimlane.utilizationOver;
    }
}

function renderLaneUtilization(s: PositionedSwimlane, palette: Theme): string {
    if (!s.utilization || s.utilization.segments.length === 0) return '';
    const y = s.box.y + s.box.height - LANE_UTILIZATION_HEIGHT_PX;
    const rects = s.utilization.segments.map((seg) => {
        const width = seg.endX - seg.startX;
        if (width <= 0) return '';
        return tag('rect', {
            x: num(seg.startX),
            y: num(y),
            width: num(width),
            height: LANE_UTILIZATION_HEIGHT_PX,
            fill: utilizationColor(seg.classification, palette),
            'data-utilization': seg.classification,
            'data-load': num(seg.load),
        });
    });
    return tag(
        'g',
        {
            'data-layer': 'lane-utilization',
            'data-id': s.id ?? null,
        },
        rects.join(''),
    );
}

export function renderSwimlaneBg(
    s: PositionedSwimlane,
    palette: Theme,
    /** The left cut line's x, when the render starts at a date: an overrun tint that starts there is open on the left. */
    cutLeftX?: number,
): string {
    const tint = s.bandIndex % 2 === 0 ? palette.swimlane.rowTintEven : palette.swimlane.rowTintOdd;
    const borderColor = palette.swimlane.border;
    const open = s.cutRight === true;
    return tag(
        'g',
        { 'data-layer': 'swimlane-bg', 'data-id': s.id ?? null, 'data-cut': open ? 'right' : null },
        (open
            ? // A lane cut at a date has no right edge of its own: the cut line marks it.
              openRightRect(
                  s.box.x,
                  s.box.y,
                  s.box.width,
                  s.box.height,
                  { fill: tint },
                  { stroke: borderColor, 'stroke-width': 1 },
              )
            : tag('rect', {
                  x: num(s.box.x),
                  y: num(s.box.y),
                  width: num(s.box.width),
                  height: num(s.box.height),
                  fill: tint,
                  stroke: borderColor,
                  'stroke-width': 1,
              })) + renderOverrunTint(s.overflowBox, palette, open, cutLeftX),
    );
}

/**
 * A lane's `before:` overrun: the item tail's fill and stroke over the late
 * part of its band, painted before the grid and the children so it sits
 * behind them, as a group's or parallel's overrun fills its body
 * (specs/rendering.md "Before Constraints"). Empty when there is no overrun.
 */
export function renderOverrunTint(
    box: BoundingBox | undefined,
    palette: Theme,
    /** The lane is cut at a date: the tint's right edge is left open. */
    openRight = false,
    /** The left cut line's x: a tint that starts there has no left edge of its own. */
    cutLeftX?: number,
): string {
    if (!box) return '';
    const openLeft = cutLeftX !== undefined && box.x <= cutLeftX + 1e-6;
    if (openRight || openLeft)
        return openRect(
            box.x,
            box.y,
            box.width,
            box.height,
            { fill: palette.item.overflowTailFill },
            { stroke: palette.item.overflowTailStroke, 'stroke-width': 1 },
            { left: openLeft, right: openRight },
        );
    return tag('rect', {
        x: num(box.x),
        y: num(box.y),
        width: num(box.width),
        height: num(box.height),
        fill: palette.item.overflowTailFill,
        stroke: palette.item.overflowTailStroke,
        'stroke-width': 1,
    });
}

export function renderSwimlane(
    s: PositionedSwimlane,
    options: RenderOptions,
    idPrefix: string,
    palette: Theme,
    fonts: FontFamilies,
    inks: FootnoteInks,
    /** A paged export's continuation: the tab's outline is dashed with this pattern. */
    tabDash?: string,
): string {
    const tabFill = palette.swimlane.tabFill;
    const tabStroke = palette.swimlane.tabStroke;
    const tabText = palette.swimlane.tabText;
    const ownerText = palette.swimlane.ownerText;
    const footnoteColor = palette.swimlane.footnoteIndicator;
    const parts: string[] = [];
    // Frame-tab chiclet at the top-left of the band, auto-sized to fit
    // title, owner, capacity badge and footnote indicators. Layout sized it
    // (`PositionedSwimlane.tab`, the same rectangle it reserved for the
    // row packer) and placed each element inside it; this only draws.
    const tab = s.tab;
    if (tab) {
        const LANE_BADGE_FONT_SIZE_PX = 10;
        const footnoteIndicatorText =
            s.footnoteIndicators.length > 0 ? footnoteRunText(s.footnoteIndicators) : '';
        const tabH = FRAME_TAB_HEIGHT_PX;
        const tabY = s.box.y + 10;
        const labelY = tabY + FRAME_TAB_LABEL_BASELINE_OFFSET_PX;
        parts.push(
            tag('rect', {
                x: num(tab.tabX),
                y: num(tabY),
                width: num(tab.tabW),
                height: num(tabH),
                rx: 4,
                ry: 4,
                fill: tabFill,
                stroke: tabStroke,
                'stroke-width': 1,
                'stroke-dasharray': tabDash ?? null,
            }),
        );
        // The lane's own `icon:` leads its title, in the title's colour.
        if (s.icon && tab.iconX !== undefined) {
            parts.push(
                entityIconMarkup(
                    s.icon,
                    tab.iconX,
                    iconTopForBaseline(labelY, FRAME_TAB_TITLE_ICON_PX),
                    FRAME_TAB_TITLE_ICON_PX,
                    tabText,
                    fonts[s.style.font],
                ),
            );
        }
        const titleText = textTag(
            {
                x: num(tab.titleX),
                y: num(labelY),
                'font-family': fonts[s.style.font],
                'font-size': 12,
                'font-weight': 600,
                fill: tabText,
            },
            s.title,
        );
        // A linked lane's title and the tile after it open the link together.
        // Layout reserved the tile's slot either way; `noLinks` leaves it empty.
        parts.push(
            s.link && !options.noLinks
                ? linkAnchor(
                      s.link.href,
                      titleText + linkTileMarkup(s.link.x, s.link.y, s.link.icon, palette),
                  )
                : titleText,
        );
        if (s.owner !== undefined) {
            // A person or people glyph leads the owner name, lifted onto
            // the text's x-height like the capacity badge's glyph. The
            // owner's own style colours both and sets the name's font; its
            // `icon:` replaces the glyph, and outlives a `text:none` that
            // hides the name (`owner` is then `''`), in the theme's colour.
            parts.push(
                ownerGlyphMarkup({
                    x: tab.ownerX,
                    baselineY: labelY,
                    size: FRAME_TAB_OWNER_GLYPH_PX,
                    ink: iconInk(s.ownerStyle?.text, ownerText),
                    kind: s.ownerKind,
                    icon: s.ownerIcon,
                    fonts,
                }),
            );
            if (s.owner !== '') {
                parts.push(
                    textTag(
                        {
                            x: num(tab.ownerTextX),
                            y: num(labelY),
                            'font-family': fonts[s.style.font],
                            'font-size': 10,
                            fill: ownerText,
                            ...authoredTextAttrs(s.ownerStyle, fonts),
                        },
                        s.owner,
                    ),
                );
            }
        }
        if (s.capacity) {
            // Re-uses the same `renderCapacitySuffix` helper that paints
            // item-level suffixes (m6) so multiplier / built-in SVG /
            // inline literal / dereferenced-custom-glyph paths stay
            // consistent across both contexts.
            parts.push(
                renderCapacitySuffix(
                    s.capacity,
                    tab.badgeX,
                    labelY,
                    LANE_BADGE_FONT_SIZE_PX,
                    fonts[s.style.font],
                    ownerText,
                ),
            );
        }
        if (footnoteIndicatorText) {
            parts.push(
                tag(
                    'text',
                    {
                        x: num(tab.footnoteRightX),
                        y: num(tabY + 14),
                        'font-family': fonts.sans,
                        'font-size': LANE_BADGE_FONT_SIZE_PX,
                        'font-weight': 700,
                        fill: footnoteColor,
                        'text-anchor': 'end',
                    },
                    footnoteRunMarkup(footnoteIndicatorText, inks),
                ),
            );
        }
    }
    for (const c of s.children) {
        parts.push(renderTrackChild(c, options, idPrefix, palette, fonts, inks));
    }
    // m13: tri-state utilization underline along the band's bottom edge.
    // Painted after items so it overlays any item that happens to extend
    // to the band's bottom; under cut-lines / now-line which run as
    // separate top-level passes.
    parts.push(renderLaneUtilization(s, palette));
    return tag('g', { 'data-layer': 'swimlane', 'data-id': s.id ?? null }, parts.join(''));
}
